import { describe, expect, it } from 'vitest';
import {
  APPROACH_DIST,
  RACE_BOARD,
  approachPoint,
  buildMarkers,
  createRace,
  GATE_RADIUS,
  KRAKEN,
  RACE_IDS,
  RACES,
  RACE_TIMEOUT,
  raceStart,
  stepRace,
  WORLD_RADIUS,
  content,
  ISLAND_SHAPES,
  islandShape,
  markerFromHash,
  nearestMarker,
  SHAPE_SAMPLES,
  SPAWN,
  validateLayout,
  zoneEntry,
  ZONES,
} from './layout';
import { forward } from './sim';

const markers = buildMarkers(content);

describe('content.json', () => {
  it('has unique ids and required fields', () => {
    const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id)).size === list.length;
    expect(ids(content.projects)).toBe(true);
    expect(ids(content.experience)).toBe(true);
    for (const p of content.projects) {
      expect(p.title && p.summary).toBeTruthy();
      for (const l of p.links) expect(l.url).toMatch(/^https:\/\//);
    }
    for (const e of content.experience) expect(e.start).toMatch(/^\d{4}(-\d{2})?$/);
  });

  it('does not publish a phone number', () => {
    expect(JSON.stringify(content)).not.toMatch(/\+?62\d{8,}/);
  });
});

describe('buildMarkers', () => {
  it('creates one marker per project, job and single section', () => {
    expect(markers).toHaveLength(content.projects.length + content.experience.length + 4);
    for (const p of content.projects) expect(markers.some((m) => m.key === `projects/${p.id}`)).toBe(true);
    for (const e of content.experience) expect(markers.some((m) => m.key === `experience/${e.id}`)).toBe(true);
  });

  it('produces a valid layout (no overlaps, inside the world, spawn clear)', () => {
    expect(validateLayout(markers)).toEqual([]);
  });

  it('validateLayout catches overlapping markers', () => {
    const [a] = markers;
    expect(validateLayout([a, { ...a, key: 'copy' }]).length).toBeGreaterThan(0);
  });
});

describe('islandShape', () => {
  it('stays within [0.62r, r] so markers around the island remain valid', () => {
    for (const z of ZONES) {
      const radii = ISLAND_SHAPES[z.id];
      expect(radii).toHaveLength(SHAPE_SAMPLES);
      expect(Math.max(...radii)).toBeLessThanOrEqual(z.r + 1e-9);
      expect(Math.min(...radii)).toBeGreaterThanOrEqual(z.r * 0.62 - 1e-9);
    }
  });

  it('islands are not round and not identical', () => {
    const spread = (r: number[]) => Math.max(...r) - Math.min(...r);
    for (const z of ZONES) expect(spread(ISLAND_SHAPES[z.id])).toBeGreaterThan(z.r * 0.25);
    expect(ISLAND_SHAPES.profile).not.toEqual(ISLAND_SHAPES.projects);
  });

  it('is deterministic', () => {
    expect(islandShape(10, 5)).toEqual(islandShape(10, 5));
  });
});

describe('lookup helpers', () => {
  it('nearestMarker respects the trigger radius', () => {
    const m = markers[0];
    expect(nearestMarker(markers, m.x + 1, m.z)?.key).toBe(m.key);
    expect(nearestMarker(markers, 0, 10)).toBeNull(); // spawn
  });

  it('markerFromHash resolves deep links', () => {
    expect(markerFromHash(markers, '#projects/kawal')?.title).toBe('Kawal');
    expect(markerFromHash(markers, '#contact')?.section).toBe('contact');
    expect(markerFromHash(markers, '#nope')).toBeNull();
    expect(markerFromHash(markers, '')).toBeNull();
  });

  it('approachPoint puts the boat near the marker, bow facing it, and that marker is the nearest', () => {
    for (const m of markers) {
      const a = approachPoint(m);
      const f = forward(a.heading);
      const toMarker = { x: (m.x - a.x) / APPROACH_DIST, z: (m.z - a.z) / APPROACH_DIST };
      expect(Math.hypot(m.x - a.x, m.z - a.z)).toBeCloseTo(APPROACH_DIST);
      expect(f.x * toMarker.x + f.z * toMarker.z).toBeCloseTo(1);
      expect(nearestMarker(markers, a.x, a.z)?.key).toBe(m.key);
    }
  });

  it('every zone except mini-games has an entry marker', () => {
    expect(zoneEntry(markers, 'projects')?.section).toBe('projects');
    expect(zoneEntry(markers, 'career')?.section).toBe('experience');
    expect(zoneEntry(markers, 'games')).toBeNull();
  });
});

describe('race courses', () => {
  const markers = buildMarkers(content);
  const all = RACE_IDS.flatMap((id) => RACES[id].gates.map((g) => ({ id, ...g })));

  it.each(RACE_IDS)('%s stays inside the world, clear of islands, buoys, spawn and the kraken', (id) => {
    for (const g of RACES[id].gates) {
      expect(Math.hypot(g.x, g.z)).toBeLessThan(WORLD_RADIUS - 15);
      for (const z of ZONES) expect(Math.hypot(g.x - z.x, g.z - z.z)).toBeGreaterThan(z.r + 8);
      for (const m of markers) expect(Math.hypot(g.x - m.x, g.z - m.z)).toBeGreaterThan(GATE_RADIUS + 3);
      expect(Math.hypot(g.x - KRAKEN.x, g.z - KRAKEN.z)).toBeGreaterThan(60);
    }
  });

  it.each(RACE_IDS)('%s spaces gates so passing one never counts the next', (id) => {
    const g = RACES[id].gates;
    g.forEach((a, i) => {
      const n = g[(i + 1) % g.length];
      expect(Math.hypot(n.x - a.x, n.z - a.z)).toBeGreaterThan(GATE_RADIUS * 2.5);
    });
  });

  it('keeps the two courses apart and the start gates away from the spawn', () => {
    for (const a of all)
      for (const b of all) if (a.id !== b.id) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(GATE_RADIUS * 2.5);
    for (const id of RACE_IDS) expect(Math.hypot(RACES[id].gates[0].x - SPAWN.x, RACES[id].gates[0].z - SPAWN.z)).toBeGreaterThan(40);
  });

  it('the grand tour is clearly longer than the island lap', () => {
    const len = (id: 'lap' | 'grand') =>
      RACES[id].gates.reduce((sum, g, i, arr) => sum + Math.hypot(arr[(i + 1) % arr.length].x - g.x, arr[(i + 1) % arr.length].z - g.z), 0);
    expect(len('grand')).toBeGreaterThan(len('lap') * 1.6);
  });

  it.each(RACE_IDS)('%s runs a full lap: start, every gate in order, finish, best time', (id) => {
    const g = RACES[id].gates;
    const r = createRace();
    expect(stepRace(r, 0, 0, 0.1)).toBeNull();
    expect(stepRace(r, g[0].x, g[0].z, 0.1)).toBe('start');
    expect(r.course).toBe(id);
    expect(stepRace(r, g[3].x, g[3].z, 1)).toBeNull(); // skipping ahead does not count
    for (let i = 1; i < g.length; i++) expect(stepRace(r, g[i].x, g[i].z, 2)).toBe('gate');
    expect(stepRace(r, g[0].x, g[0].z, 2)).toBe('finish');
    expect(r.result).toBeCloseTo(1 + (g.length - 1) * 2 + 2);
    expect(r.best[id]).toBe(r.result);
    expect(r.best[id === 'lap' ? 'grand' : 'lap']).toBeNull();
    expect(stepRace(r, g[0].x, g[0].z, 0.1)).toBeNull(); // must leave the gate first
    stepRace(r, 0, 0, 0.1);
    expect(r.phase).toBe('idle');
  });

  it('gives up after the timeout and keeps the record', () => {
    const r = createRace({ lap: 50 });
    const g = RACES.lap.gates;
    stepRace(r, g[0].x, g[0].z, 0);
    expect(stepRace(r, 0, 0, RACE_TIMEOUT + 1)).toBe('timeout');
    expect(r.best.lap).toBe(50);
  });

  it.each(RACE_IDS)('%s start point sits behind the start gate, facing it', (id) => {
    const s = raceStart(id);
    const g = RACES[id].gates[0];
    expect(Math.hypot(s.x - g.x, s.z - g.z)).toBeCloseTo(12);
    expect(-Math.sin(s.heading) * (g.x - s.x) - Math.cos(s.heading) * (g.z - s.z)).toBeGreaterThan(11);
  });
});

describe('race office', () => {
  it('floats in open water off the Mini-games island, clear of markers and race gates', () => {
    const games = ZONES.find((z) => z.id === 'games')!;
    const d = Math.hypot(RACE_BOARD.x - games.x, RACE_BOARD.z - games.z);
    expect(d).toBeGreaterThan(games.r + 2);
    expect(d).toBeLessThan(games.r + 10);
    for (const m of markers) expect(Math.hypot(m.x - RACE_BOARD.x, m.z - RACE_BOARD.z)).toBeGreaterThan(10);
    for (const id of RACE_IDS)
      for (const g of RACES[id].gates) expect(Math.hypot(g.x - RACE_BOARD.x, g.z - RACE_BOARD.z)).toBeGreaterThan(8);
  });
});

describe('buoy colours', () => {
  it('every marker has a valid hex colour (section default or per-item buoyColor)', () => {
    for (const m of markers) expect(m.color).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
