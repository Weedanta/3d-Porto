import { describe, expect, it } from 'vitest';
import { legAt, legReaches, planLeg, plotCourse } from './voyage';

describe('the voyage of the loading screen', () => {
  it('keeps the ship moving between two reports, but never lets it arrive before everything has loaded', () => {
    const leg = planLeg(0.15, 0.5);
    expect(legAt(leg, 0)).toBe(0.15);
    expect(legAt(leg, leg.sail)).toBeCloseTo(0.5);
    let last = 0;
    for (let ms = 0; ms < 60_000; ms += 100) {
      const s = legAt(leg, ms);
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
    expect(last).toBeGreaterThan(0.5);
    expect(last).toBeLessThan(1);
  });

  it('never sails back when a report comes in lower than where the ship has drifted to', () => {
    const leg = planLeg(0.66, 0.6);
    expect(leg.to).toBe(0.66);
    expect(legAt(leg, 500)).toBeGreaterThan(0.66);
  });

  it('ends on the X, and soon', () => {
    const leg = planLeg(0.2, 1);
    expect(leg.sail).toBeLessThanOrEqual(500);
    expect(legAt(leg, leg.sail)).toBe(1);
    expect(legAt(leg, 99_999)).toBe(1);
  });

  it('knows when the ship passes each dash', () => {
    const leg = planLeg(0.1, 0.5);
    for (const s of [0.2, 0.45, 0.55, 0.62]) expect(legAt(leg, legReaches(leg, s)!)).toBeCloseTo(s);
    expect(legReaches(leg, 0.05)).toBe(0);
    expect(legReaches(leg, 0.9)).toBeNull();
  });

  it('plots a course that runs from the west into the X', () => {
    const { at } = plotCourse();
    expect(at(0).x).toBeCloseTo(-73);
    expect(Math.hypot(at(1).x, at(1).y)).toBeCloseTo(0);
    for (let i = 1; i <= 50; i++) expect(at(i / 50).x).toBeGreaterThan(at((i - 1) / 50).x);
  });
});
