/**
 * Two versions of the world: the full one, and a light one for phones and tablets (fewer leaves, a coarser far sea,
 * cheaper shadows). `?quality=lite` or `?quality=full` in the address overrides the automatic choice.
 */
import { detectTouchUI } from './input';

export interface Quality {
  lite: boolean;
  /** Highest and lowest pixels per CSS pixel; the game moves between them (see ResolutionGovernor). */
  maxDpr: number;
  minDpr: number;
  shadowMap: number;
  /** Redraw the shadows every n-th frame. */
  shadowEvery: number;
}

export const FULL: Quality = { lite: false, maxDpr: 2, minDpr: 0.7, shadowMap: 2048, shadowEvery: 2 };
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
    // Not the slowest ones, so a few hitches do not count; but every third frame being late does.
    const frame = this.frames.sort((a, b) => a - b)[Math.floor(this.frames.length * 0.7)];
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

const TOP_RATE = 150; // frames per second: more is only heat
const EVEN_RATE = 55; // never slows down below this to keep an even pace
const PACE_WINDOW = 90; // frames per measurement

/**
 * Keeps an even pace on fast screens. A steady 72 frames per second looks smoother than one that jumps between 144
 * and 72, so when too many frames come late the game draws on every second (third, ...) refresh of the screen instead.
 */
export class FramePacer {
  /** Draw on every n-th refresh. */
  every = 1;
  private period = 0; // ms between two refreshes of the screen, 0 until measured
  private deltas: number[] = [];
  private lastTick = 0;
  private lastDrawn = 0;
  private frames = 0;
  private late = 0;
  private spent = 0;
  private lateWindows = 0;

  /** Call on every animation frame with its timestamp: whether to draw this time. */
  due(now: number): boolean {
    const delta = now - this.lastTick;
    this.lastTick = now;
    if (!this.period) {
      if (delta > 0 && delta < 100) this.deltas.push(delta);
      if (this.deltas.length >= 60) {
        // A busy page only makes the gaps longer, so the short ones tell the refresh rate.
        this.period = this.deltas.sort((a, b) => a - b)[6];
        while (1000 / (this.period * this.every) > TOP_RATE * 1.03) this.every++;
      }
      this.lastDrawn = now;
      return true;
    }
    const since = now - this.lastDrawn;
    if (since < (this.every - 0.5) * this.period) return false;
    this.lastDrawn = now;
    this.frames++;
    this.spent += since;
    if (since > (this.every + 0.5) * this.period) this.late++;
    if (this.frames >= PACE_WINDOW) {
      this.lateWindows = this.late > this.frames * 0.15 ? this.lateWindows + 1 : 0;
      const slower = Math.max(this.period * (this.every + 1), (this.spent / this.frames) * 1.35); // ms per frame then, at worst
      this.frames = this.late = this.spent = 0;
      if (this.lateWindows >= 2) {
        this.lateWindows = 0;
        if (1000 / slower >= EVEN_RATE) this.every++;
      }
    }
    return true;
  }
}
