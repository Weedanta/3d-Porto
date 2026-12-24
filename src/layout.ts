/**
 * World layout + content → markers. Pure (no DOM, no Three.js) and unit-tested.
 * Adding a project or job only means editing content.json: markers are placed automatically.
 */
import data from './content/content.json';

// ---------------------------------------------------------------- content types

export type LinkKind = 'live' | 'github' | 'video' | 'other';
export interface Link { label: string; url: string; kind: LinkKind }
export interface Experience { id: string; org: string; role: string; location: string; start: string; end?: string; description?: string; bullets: string[]; tech: string[]; buoyColor?: string }
export interface Project { id: string; title: string; summary: string; description?: string; highlights?: string[]; tech: string[]; links: Link[]; featured: boolean; year?: number; image?: string; buoyColor?: string }
export interface Content {
  profile: { fullName: string; name: string; headline: string; role: string; bio: string[]; location: string; easterEggs: string[] };
  education: { school: string; program: string; start: string; end?: string; gpa?: string }[];
  experience: Experience[];
  projects: Project[];
  skills: { group: 'tools' | 'hard' | 'soft' | 'language'; items: string[] }[];
  achievements: { title: string; issuer: string; year?: number; url?: string }[];
  github: { contributionsLastYear: number; longestStreak: number };
  contact: { email: string; github: string; linkedin: string; cvUrl: string };
  bottles: { id: string; message: string }[];
}

export const content = data as Content;

// ---------------------------------------------------------------- world

export const WORLD_RADIUS = 160;
export const SPAWN = { x: 0, z: 10, heading: 0 };

export type Section = 'profile' | 'experience' | 'projects' | 'skills' | 'achievements' | 'contact';
export type ZoneId = 'profile' | 'projects' | 'skills' | 'achievements' | 'career' | 'contact' | 'games';

export interface Zone { id: ZoneId; label: string; x: number; z: number; r: number }

/** The islands of the map. */
export const ZONES: readonly Zone[] = [
  { id: 'profile', label: 'About', x: 0, z: -50, r: 11 },
  { id: 'projects', label: 'Project Isles', x: 68, z: -28, r: 13 },
  { id: 'skills', label: 'Skill Cargo', x: -68, z: -28, r: 10 },
  { id: 'achievements', label: 'Achievements', x: 0, z: -112, r: 10 },
  { id: 'career', label: 'Career Harbor', x: 0, z: 62, r: 11 },
  { id: 'contact', label: 'Contact', x: 72, z: 60, r: 9 },
  { id: 'games', label: 'Mini-games', x: -72, z: 60, r: 11 },
];

const zone = (id: ZoneId) => ZONES.find((z) => z.id === id)!;

/** Deterministic PRNG (mulberry32) so the world looks the same on every visit. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SHAPE_SAMPLES = 64;

/**
 * Organic island outline: a sum of random harmonics, scaled so the radius stays within [0.62r, r].
 * zone.r is therefore the island's maximum extent, which keeps marker placement valid.
 */
export function islandShape(r: number, seed: number, wobble = 1): number[] {
  const rand = rng(seed);
  const waves = [2, 3, 4, 5, 7].map((k) => ({ k, a: (0.4 + rand() * 0.6) / k, p: rand() * Math.PI * 2 }));
  const raw = Array.from({ length: SHAPE_SAMPLES }, (_, i) => {
    const t = (i / SHAPE_SAMPLES) * Math.PI * 2;
    return waves.reduce((s, w) => s + w.a * Math.sin(w.k * t + w.p), 0);
  });
  const max = Math.max(...raw.map(Math.abs)) || 1;
  return raw.map((v) => r * (0.81 + 0.19 * wobble * (v / max)));
}

/** Outline of every content island, keyed by zone. */
export const ISLAND_SHAPES = Object.fromEntries(ZONES.map((z, i) => [z.id, islandShape(z.r, 101 + i * 37)])) as Record<ZoneId, number[]>;

export interface Marker {
  /** URL hash key: "contact", "projects/kawal" */
  key: string;
  section: Section;
  id?: string;
  title: string;
  zone: ZoneId;
  x: number;
  z: number;
  featured: boolean;
  /** Buoy paint (float, tower, lantern lens): the section colour unless the item sets "buoyColor". */
  color: string;
}

/**
 * Buoy colour per section. Change a whole section here, or give one project / job its own colour with
 * "buoyColor": "#rrggbb" in content.json.
 */
export const SECTION_COLOR: Record<Section, string> = {
  profile: '#f2a13a',
  experience: '#d8432f',
  projects: '#f6c23a',
  skills: '#5bb85d',
  achievements: '#9a63d1',
  contact: '#2fa8a3',
};

/** Radius of the buoy collider, and how close the boat must be to interact. */
export const MARKER_RADIUS = 0.8;
export const TRIGGER_RADIUS = 6;
export const APPROACH_DIST = 4;

const SINGLE: { section: Section; zone: ZoneId; title: string }[] = [
  { section: 'profile', zone: 'profile', title: 'About me' },
  { section: 'skills', zone: 'skills', title: 'Skills' },
  { section: 'achievements', zone: 'achievements', title: 'Achievements' },
  { section: 'contact', zone: 'contact', title: 'Contact & CV' },
];

/** Puts n points on a circle around a zone, starting on the side that faces the world centre. */
function ring(z: Zone, radius: number, n: number) {
  const start = Math.atan2(-z.z, -z.x); // direction toward the origin
  return Array.from({ length: n }, (_, i) => {
    const a = start + (i / n) * Math.PI * 2;
    return { x: z.x + Math.cos(a) * radius, z: z.z + Math.sin(a) * radius };
  });
}

/** Sort key for "YYYY" / "YYYY-MM". */
const dateKey = (d: string) => (d.length === 4 ? `${d}-00` : d);

export function buildMarkers(c: Content): Marker[] {
  const markers: Marker[] = [];

  for (const s of SINGLE) {
    const [p] = ring(zone(s.zone), zone(s.zone).r + 5, 1);
    markers.push({ key: s.section, section: s.section, title: s.title, zone: s.zone, featured: true, color: SECTION_COLOR[s.section], ...p });
  }

  // Career: a timeline ring, oldest first.
  const jobs = [...c.experience].sort((a, b) => dateKey(a.start).localeCompare(dateKey(b.start)));
  const career = zone('career');
  ring(career, career.r + 7, jobs.length).forEach((p, i) => {
    const j = jobs[i];
    markers.push({ key: `experience/${j.id}`, section: 'experience', id: j.id, title: j.org, zone: 'career', featured: false, color: j.buoyColor ?? SECTION_COLOR.experience, ...p });
  });

  // Projects: featured on the inner ring, the rest on an outer ring.
  const isles = zone('projects');
  const featured = c.projects.filter((p) => p.featured);
  const rest = c.projects.filter((p) => !p.featured);
  const place = (list: Project[], radius: number) =>
    ring(isles, radius, list.length).forEach((p, i) =>
      markers.push({ key: `projects/${list[i].id}`, section: 'projects', id: list[i].id, title: list[i].title, zone: 'projects', featured: list[i].featured, color: list[i].buoyColor ?? SECTION_COLOR.projects, ...p }),
    );
  place(featured, isles.r + 7);
  // Ring gap (11) > approach distance (4) + trigger radius (6): arriving at a buoy never prompts its neighbour.
  place(rest, isles.r + 18);

  return markers;
}

/** Returns human-readable problems; an empty list means the layout is valid. */
export function validateLayout(markers: readonly Marker[]): string[] {
  const errors: string[] = [];
  const keys = new Set<string>();
  for (const m of markers) {
    if (keys.has(m.key)) errors.push(`duplicate marker ${m.key}`);
    keys.add(m.key);
    if (Math.hypot(m.x, m.z) > WORLD_RADIUS - 12) errors.push(`${m.key} is too close to the world edge`);
    for (const z of ZONES) if (Math.hypot(m.x - z.x, m.z - z.z) < z.r + 3) errors.push(`${m.key} overlaps island ${z.id}`);
    if (Math.hypot(m.x - SPAWN.x, m.z - SPAWN.z) < 12) errors.push(`${m.key} blocks the spawn`);
  }
  for (let i = 0; i < markers.length; i++)
    for (let j = i + 1; j < markers.length; j++)
      if (Math.hypot(markers[i].x - markers[j].x, markers[i].z - markers[j].z) < 7) errors.push(`${markers[i].key} and ${markers[j].key} are too close`);
  return errors;
}

export function nearestMarker(markers: readonly Marker[], x: number, z: number, maxDist = TRIGGER_RADIUS): Marker | null {
  let best: Marker | null = null;
  let bestD = maxDist;
  for (const m of markers) {
    const d = Math.hypot(m.x - x, m.z - z);
    if (d <= bestD) {
      best = m;
      bestD = d;
    }
  }
  return best;
}

/** Where the boat appears when travelling to a marker: just outside it, bow facing it. */
export function approachPoint(m: Marker) {
  const zc = zone(m.zone);
  let dx = m.x - zc.x;
  let dz = m.z - zc.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  // forward(h) = (-sin h, -cos h) must point from the boat back to the marker (= -dir)
  return { x: m.x + dx * APPROACH_DIST, z: m.z + dz * APPROACH_DIST, heading: Math.atan2(dx, dz) };
}

export function markerFromHash(markers: readonly Marker[], hash: string): Marker | null {
  const key = decodeURIComponent(hash.replace(/^#\/?/, ''));
  return key ? markers.find((m) => m.key === key) ?? null : null;
}

/** First marker of a zone (for the map / fast travel). */
export function zoneEntry(markers: readonly Marker[], id: ZoneId): Marker | null {
  return markers.find((m) => m.zone === id) ?? null;
}

// ---------------------------------------------------------------- race around the Mini-games island

export interface Gate {
  x: number;
  z: number;
  /** Heading (forward(h) = (-sin h, -cos h)) the boat should have when crossing. */
  heading: number;
}

/** Half the gap between a gate's two flag posts. */
export const GATE_HALF_WIDTH = 4.5;
/** How close to a gate's centre counts as passing through it. */
export const GATE_RADIUS = GATE_HALF_WIDTH + 1;
/** Give up on a race after this long (s). */
export const RACE_TIMEOUT = 420;

export type RaceId = 'lap' | 'grand';

/** Short course around the Mini-games island, relative to its centre; the first point is the start/finish gate. */
const LAP: [number, number][] = [
  [20, -22],
  [-2, -32],
  [-26, -28],
  [-38, -8],
  [-30, 14],
  [-36, 32],
  [-12, 36],
  [10, 26],
  [26, 34],
  [34, 12],
  [24, -6],
];

/** Long course through the middle of Banyuning (world coordinates): past Career, out round Achievements, back. */
const GRAND: [number, number][] = [
  [30, 45],
  [28, 12],
  [25, -22],
  [30, -52],
  [26, -95],
  [14, -138],
  [-16, -138],
  [-26, -95],
  [-32, -52],
  [-28, -15],
  [-30, 30],
  [-26, 88],
  [0, 98],
  [26, 88],
];

function gates(pts: { x: number; z: number }[]): Gate[] {
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const next = pts[(i + 1) % pts.length];
    return { ...p, heading: Math.atan2(-(next.x - prev.x), -(next.z - prev.z)) };
  });
}

export const RACES: Record<RaceId, { name: string; gates: Gate[] }> = {
  lap: {
    name: 'Island Lap',
    gates: gates(LAP.map(([x, z]) => ({ x: zone('games').x + x, z: zone('games').z + z }))),
  },
  grand: { name: 'Grand Tour', gates: gates(GRAND.map(([x, z]) => ({ x, z }))) },
};
export const RACE_IDS = Object.keys(RACES) as RaceId[];

/** Where fast travel to a race drops the boat: a little behind its start gate, lined up with it. */
/** Floating race office in front of the Mini-games island (facing the middle of the map). Sail up to it to pick a race. */
export const RACE_BOARD = (() => {
  const z = zone('games');
  const d = Math.hypot(z.x, z.z);
  const dx = -z.x / d;
  const dz = -z.z / d;
  return { x: z.x + dx * (z.r + 5), z: z.z + dz * (z.r + 5), heading: Math.atan2(dx, dz) };
})();

export function raceStart(id: RaceId = 'lap') {
  const s = RACES[id].gates[0];
  const fx = -Math.sin(s.heading);
  const fz = -Math.cos(s.heading);
  return { x: s.x - fx * 12, z: s.z - fz * 12, heading: s.heading };
}

export interface RaceState {
  phase: 'idle' | 'racing' | 'finished';
  /** Course being raced (or last raced). */
  course: RaceId;
  /** Index of the gate to pass next (0 = finish once every checkpoint is done). */
  next: number;
  time: number;
  best: Record<RaceId, number | null>;
  /** Time of the last finished race. */
  result: number | null;
}

export const createRace = (best: Partial<Record<RaceId, number | null>> = {}): RaceState => ({
  phase: 'idle',
  course: 'lap',
  next: 1,
  time: 0,
  best: { lap: best.lap ?? null, grand: best.grand ?? null },
  result: null,
});

export type RaceEvent = 'start' | 'gate' | 'finish' | 'timeout' | null;

/** Advances the race for a boat at (x, z). Pure, so the whole lap logic is unit-tested. */
export function stepRace(r: RaceState, x: number, z: number, dt: number): RaceEvent {
  const near = (g: Gate) => Math.hypot(g.x - x, g.z - z) < GATE_RADIUS;
  switch (r.phase) {
    case 'idle': {
      const id = RACE_IDS.find((k) => near(RACES[k].gates[0]));
      if (!id) return null;
      Object.assign(r, { phase: 'racing', course: id, next: 1, time: 0, result: null });
      return 'start';
    }
    case 'racing': {
      const g = RACES[r.course].gates;
      r.time += dt;
      if (r.time > RACE_TIMEOUT) {
        Object.assign(r, { phase: 'idle', next: 1, time: 0 });
        return 'timeout';
      }
      if (!near(g[r.next])) return null;
      if (r.next === 0) {
        r.phase = 'finished';
        r.result = r.time;
        const b = r.best[r.course];
        r.best[r.course] = b === null ? r.time : Math.min(b, r.time);
        return 'finish';
      }
      r.next = (r.next + 1) % g.length;
      return 'gate';
    }
    case 'finished': {
      // Ready for another go once the boat has left the start gate.
      const s = RACES[r.course].gates[0];
      if (Math.hypot(s.x - x, s.z - z) > GATE_RADIUS * 2.5) r.phase = 'idle';
      return null;
    }
  }
}

// ---------------------------------------------------------------- sea creatures

/** The kraken's lair in open water, north-east of the Project Isles. */
export const KRAKEN = { x: 100, z: -92, r: 7 };

// ---------------------------------------------------------------- hidden places

export type PlaceId = 'pura' | 'wreck' | 'jukung' | 'whale';

/** Places that no buoy points at. `near` is how close the ship must come to discover one. */
export const PLACES: Record<PlaceId, { x: number; z: number; near: number }> = {
  pura: { x: -100, z: -78, near: 24 },
  wreck: { x: 118, z: 14, near: 19 },
  jukung: { x: 48, z: 104, near: 19 },
  whale: { x: -114, z: -4, near: 27 },
};
export const PLACE_IDS = Object.keys(PLACES) as PlaceId[];

/** Outline of the temple rock. */
export const PURA_SHAPE = islandShape(9, 909, 0.8);

/** Collision circles of the wreck, relative to PLACES.wreck: hull, bow and the rocks that broke it. */
export const WRECK_PARTS = [
  { x: 0, z: 0, r: 2.6 },
  { x: -3.4, z: 1.2, r: 2.2 },
  { x: 3.4, z: -1.2, r: 2.2 },
  { x: 6.4, z: -4.2, r: 2 },
  { x: -6.8, z: 4.4, r: 1.7 },
  { x: 1.6, z: 5.2, r: 1.3 },
] as const;

/** Where the fishing boats lie, relative to PLACES.jukung, and how each is turned. */
export const JUKUNG_BOATS = [
  { x: 0, z: 0, turn: 0.4 },
  { x: 7.5, z: -4.5, turn: 1.1 },
  { x: -7, z: -5.5, turn: -0.5 },
  { x: 2.5, z: 8.5, turn: 2.6 },
] as const;

/** Drifting bottles, in the order of `bottles` in content.json. */
export const BOTTLE_SPOTS = [
  { x: -18, z: 37 },
  { x: 54, z: 20 },
  { x: 112, z: -42 },
  { x: 62, z: -98 },
  { x: -44, z: -96 },
  { x: -112, z: -46 },
  { x: -34, z: 122 },
  { x: 100, z: 84 },
] as const;

/** The undiscovered or known place the ship is at, or null. */
export function placeAt(x: number, z: number): PlaceId | null {
  return PLACE_IDS.find((id) => Math.hypot(PLACES[id].x - x, PLACES[id].z - z) < PLACES[id].near) ?? null;
}

/** Everything the hidden places need kept free of rocks. */
export const PLACE_CLEARANCE: readonly { x: number; z: number; r: number }[] = [
  { ...PLACES.pura, r: 17 },
  { ...PLACES.wreck, r: 15 },
  { ...PLACES.jukung, r: 17 },
  { ...PLACES.whale, r: 22 },
  ...BOTTLE_SPOTS.map((b) => ({ ...b, r: 7 })),
];
