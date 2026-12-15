import { describe, expect, it } from 'vitest';
import { buildMarkers, content, SPAWN } from './layout';
import { bearing, buildMissions } from './missions';

describe('missions', () => {
  const markers = buildMarkers(content);
  const missions = buildMissions(markers);

  it('measures bearings with north (-z) up, clockwise', () => {
    expect(bearing(0, 0, 0, -10)).toBeCloseTo(0);
    expect(bearing(0, 0, 10, 0)).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(bearing(0, 0, 0, 10))).toBeCloseTo(Math.PI);
  });

  it('starts by leading from the spawn to the profile, straight ahead', () => {
    const [first] = missions;
    const profile = markers.find((m) => m.key === 'profile')!;
    expect(first.target).toEqual({ x: profile.x, z: profile.z });
    expect(Math.abs(bearing(SPAWN.x, SPAWN.z, profile.x, profile.z))).toBeLessThan(0.5);
    expect(first.done({ openKey: 'skills' })).toBe(false);
    expect(first.done({ openKey: 'profile' })).toBe(true);
  });

  it('every stop is a real place on the map and completes on its own panel', () => {
    const keys = ['profile', 'projects/x', 'skills', 'experience/x', 'races', 'contact'];
    missions.forEach((m, i) => {
      expect(Math.hypot(m.target.x, m.target.z), m.id).toBeGreaterThan(0);
      expect(m.done({ openKey: keys[i] }), m.id).toBe(true);
      expect(m.done({ openKey: null }), m.id).toBe(false);
    });
  });
});
