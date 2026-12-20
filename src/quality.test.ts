import { describe, expect, it } from 'vitest';
import { FULL, LITE, pickQuality, ResolutionGovernor } from './quality';

describe('pickQuality', () => {
  it('gives touch devices the light version and desktops the full one', () => {
    expect(pickQuality('', true)).toBe(LITE);
    expect(pickQuality('', false)).toBe(FULL);
  });
  it('lets the address override it', () => {
    expect(pickQuality('?quality=full', true)).toBe(FULL);
    expect(pickQuality('?debug&quality=lite', false)).toBe(LITE);
    expect(pickQuality('?quality=nonsense', true)).toBe(LITE);
  });
});

describe('ResolutionGovernor', () => {
  /** Plays `seconds` of a device whose frame time depends on the pixel ratio. */
  const play = (frameTime: (dpr: number) => number, seconds: number) => {
    const g = new ResolutionGovernor(1.5, 1);
    let dpr = 1.5;
    for (let t = 0; t < seconds; ) {
      const dt = frameTime(dpr);
      t += dt;
      dpr = g.sample(dt) ?? dpr;
    }
    return dpr;
  };
  it('leaves a fast device alone', () => expect(play(() => 1 / 60, 30)).toBe(1.5));
  it('lowers the resolution until the game runs well', () => {
    const dpr = play((d) => 0.028 * (d / 1.5) ** 2, 30);
    expect(dpr).toBeCloseTo(1.5 * 0.82);
  });
  it('never goes below the minimum', () => expect(play((d) => 0.09 * (d / 1.5) ** 2, 60)).toBe(1));
  it('restores the sharp picture when pixels are not the problem', () => expect(play(() => 1 / 30, 60)).toBe(1.5));
  it('is not fooled by hitches at the start of a capped game', () => {
    const g = new ResolutionGovernor(1.5, 1);
    let dpr = 1.5;
    for (let i = 0; i < 1200; i++) dpr = g.sample(i < 200 && i % 9 === 0 ? 0.09 : 1 / 30) ?? dpr;
    expect(dpr).toBe(1.5);
  });
  it('ignores a single hitch', () => {
    const g = new ResolutionGovernor(1.5, 1);
    for (let i = 0; i < 16; i++) expect(g.sample(0.1)).toBeNull();
    for (let i = 0; i < 600; i++) expect(g.sample(1 / 60)).toBeNull();
  });
});
