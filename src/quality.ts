/**
 * Two versions of the world: the full one, and a light one for phones and tablets (fewer leaves, a coarser far sea,
 * cheaper shadows). `?quality=lite` or `?quality=full` in the address overrides the automatic choice.
 */
import { detectTouchUI } from './input';

export interface Quality {
  lite: boolean;
  /** Highest and lowest pixels per CSS pixel; the light version moves between them (see ResolutionGovernor). */
  maxDpr: number;
  minDpr: number;
  shadowMap: number;
  /** Redraw the shadows every n-th frame. */
  shadowEvery: number;
}

export const FULL: Quality = { lite: false, maxDpr: 2, minDpr: 2, shadowMap: 2048, shadowEvery: 1 };
export const LITE: Quality = { lite: true, maxDpr: 1.5, minDpr: 1, shadowMap: 1024, shadowEvery: 2 };

export function pickQuality(search: string, touch: boolean): Quality {
  const wish = new URLSearchParams(search).get('quality');
  if (wish === 'lite') return LITE;
  if (wish === 'full') return FULL;
  return touch ? LITE : FULL;
}

export const QUALITY = typeof window === 'undefined' ? FULL : pickQuality(location.search, detectTouchUI());

const WINDOW = 1.5; // seconds per measurement
const SLOW = 1 / 45; // seconds per frame above which the picture gets smaller
const STEP = 0.82;

/**
 * Lowers the resolution while the game runs slowly. It only goes down, and it takes a step back and stops when a
 * smaller picture did not help: then something else limits the speed, such as a phone that saves power at 30 fps.
 */
export class ResolutionGovernor {
  private time = 0;
  private frames: number[] = [];
  private warmUp = 2; // seconds to ignore: the first frames are always uneven
  private slowWindows = 0;
  private before: { dpr: number; frame: number } | null = null;
  private done = false;

  constructor(private dpr: number, private readonly min: number) {}

  /** Feed the duration of every frame; returns the new pixel ratio when it should change. */
  sample(dt: number): number | null {
    if (this.done) return null;
    if (this.warmUp > 0) {
      this.warmUp -= dt;
      return null;
    }
    this.time += dt;
    this.frames.push(dt);
    if (this.time < WINDOW) return null;
    // The middle value, so a few hitches do not count.
    const frame = this.frames.sort((a, b) => a - b)[this.frames.length >> 1];
    this.time = 0;
    this.frames = [];
    if (this.before) {
      const { dpr, frame: old } = this.before;
      this.before = null;
      if (frame > old * 0.93) {
        this.done = true;
        return (this.dpr = dpr);
      }
    }
    this.slowWindows = frame > SLOW ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2) return null; // one slow moment is only a hitch
    this.slowWindows = 0;
    if (this.dpr <= this.min) {
      this.done = true;
      return null;
    }
    this.before = { dpr: this.dpr, frame };
    const next = this.dpr * STEP;
    return (this.dpr = next < this.min * 1.1 ? this.min : next); // no last step too small to measure
  }
}
