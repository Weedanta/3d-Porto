import { describe, expect, it } from 'vitest';
import { APPROACH_DIST, approachPoint, buildMarkers, content, markerFromHash, nearestMarker, validateLayout, zoneEntry } from './layout';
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
