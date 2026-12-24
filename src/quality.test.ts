import { describe, expect, it } from 'vitest';
import { FramePacer, FULL, LITE, pickQuality, ResolutionGovernor } from './quality';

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

describe('FramePacer', () => {
  /** A screen of `hz` with frames that take `work` ms: the gaps between the frames that were drawn. */
  const gaps = (hz: number, work: (i: number) => number, seconds: number) => {
    const p = new FramePacer();
    const out: number[] = [];
    const period = 1000 / hz;
    let drawn = 0;
    for (let tick = 0, i = 0; tick * period < seconds * 1000; ) {
      const now = 5000 + tick * period;
      const due = p.due(now);
      if (due) {
        out.push(now - drawn);
        drawn = now;
      }
      tick += due ? Math.max(1, Math.ceil(work(i++) / period)) : 1; // a long frame misses refreshes
    }
    return { pacer: p, last: out.slice(-100) };
  };
  it('draws every refresh of a normal screen', () => {
    const { pacer, last } = gaps(60, () => 8, 10);
    expect(pacer.every).toBe(1);
    expect(Math.max(...last)).toBeLessThan(17);
  });
  it('uses all of a 144 Hz screen when it can', () => expect(gaps(144, () => 4, 10).pacer.every).toBe(1));
  it('does not chase 300 Hz', () => expect(gaps(300, () => 2, 10).pacer.every).toBe(2));
  it('settles on an even pace when frames keep coming late', () => {
    const { pacer, last } = gaps(144, (i) => (i % 3 ? 5 : 9), 12);
    expect(pacer.every).toBe(2);
    expect(Math.max(...last) - Math.min(...last)).toBeLessThan(0.1);
  });
  it('never halves a 60 Hz screen', () => expect(gaps(60, () => 20, 20).pacer.every).toBe(1));
});
