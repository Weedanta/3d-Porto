/**
 * Time of day. One clock drives the light, the sky, the haze and the sea, so they always agree. A full day takes ten
 * minutes: a visitor who stays for a while sees the sun go down and the lanterns come on by themselves, and the T key
 * (or the sky button) skips ahead.
 */
import { Color, MathUtils, Vector3 } from 'three';
import { AIR, SUN_DIR } from './air';

export const DAY_LENGTH = 600;

export type Phase = 'dawn' | 'day' | 'sunset' | 'night';
/** Where the button jumps to, in seconds on the clock. */
export const PHASES: { id: Phase; label: string; at: number }[] = [
  { id: 'day', label: 'Day', at: 40 },
  { id: 'sunset', label: 'Sunset', at: 335 },
  { id: 'night', label: 'Night', at: 440 },
  { id: 'dawn', label: 'Sunrise', at: 568 },
];

interface Key {
  at: number;
  /** Sky from the zenith to the horizon (the horizon is also the fog). */
  top: string;
  mid: string;
  horizon: string;
  sun: string;
  sunPower: number;
  /** Fill light from the sky and from the ground. */
  sky: string;
  ground: string;
  fill: number;
  /** Direction of the light, and where the sun or moon stands in the sky. */
  light: [number, number, number];
  seen: [number, number, number];
  glow: string;
  glowPower: number;
  /** Multiplies the sea and everything else that is not lit by lamps. */
  sea: string;
  /** Sunlit and shaded side of the clouds. */
  cloudLit: string;
  cloudShade: string;
  /** 0 by day, 1 at night: stars, lanterns, glowing plankton. */
  night: number;
}

const DAY: Omit<Key, 'at'> = {
  top: '#2c86d8', mid: '#79c1ee', horizon: '#c6e3ec', sun: '#ffe0b0', sunPower: 2.9, sky: '#d3e6ff', ground: '#7d9a78', fill: 1.3,
  light: [-0.7, 0.6, 0.52], seen: [-0.4, 0.092, -0.91], glow: '#ffecc9', glowPower: 1, sea: '#ffffff', cloudLit: '#ffffff', cloudShade: '#ffffff', night: 0,
};
const NIGHT: Omit<Key, 'at'> = {
  top: '#060d2c', mid: '#10265a', horizon: '#2a4a78', sun: '#a9c4ff', sunPower: 1.15, sky: '#6f93e0', ground: '#2c4260', fill: 0.78,
  light: [0.45, 0.62, 0.5], seen: [0.36, 0.17, -0.91], glow: '#9dbcf2', glowPower: 0.42, sea: '#4a6796', cloudLit: '#6f8cc0', cloudShade: '#33456f', night: 1,
};

const KEYS: Key[] = [
  { at: 0, ...DAY, sunPower: 2.7, horizon: '#d3e4e6' },
  { at: 40, ...DAY },
  { at: 225, ...DAY },
  { at: 290, top: '#3f80c6', mid: '#a6c6d6', horizon: '#f5dcb2', sun: '#ffc583', sunPower: 2.95, sky: '#dcdcec', ground: '#8d8a68', fill: 1.12, light: [-0.8, 0.42, 0.45], seen: [-0.38, 0.07, -0.92], glow: '#ffd694', glowPower: 1.25, sea: '#fff0d8', cloudLit: '#fff0d6', cloudShade: '#f2e4e0', night: 0.05 },
  { at: 335, top: '#3a4c93', mid: '#c77f8c', horizon: '#ffb07a', sun: '#ff9550', sunPower: 2.5, sky: '#c3a9d6', ground: '#75626c', fill: 0.98, light: [-0.82, 0.3, 0.36], seen: [-0.33, 0.032, -0.94], glow: '#ffb45e', glowPower: 1.5, sea: '#e3b6ac', cloudLit: '#ffc39a', cloudShade: '#c492ac', night: 0.35 },
  { at: 385, top: '#18215a', mid: '#4d4687', horizon: '#a87398', sun: '#b48ad0', sunPower: 0.7, sky: '#8a86c8', ground: '#40425e', fill: 0.82, light: [-0.6, 0.42, 0.46], seen: [-0.28, -0.08, -0.95], glow: '#e58a8a', glowPower: 0.55, sea: '#7f75a8', cloudLit: '#b58bb4', cloudShade: '#5e5689', night: 0.8 },
  { at: 400, top: '#101846', mid: '#2e3470', horizon: '#6a5c8c', sun: '#9ba2dc', sunPower: 0.5, sky: '#7c88cc', ground: '#363e5a', fill: 0.78, light: [0.1, 0.6, 0.5], seen: [0.42, -0.06, -0.9], glow: '#9d94c8', glowPower: 0.02, sea: '#5f6a9c', cloudLit: '#8a86ba', cloudShade: '#464a7a', night: 0.95 },
  { at: 440, ...NIGHT },
  { at: 520, ...NIGHT, seen: [0.24, 0.2, -0.94] },
  { at: 545, top: '#26407c', mid: '#7a7cae', horizon: '#d9a4a0', sun: '#c8a8c8', sunPower: 0.55, sky: '#a3a6d6', ground: '#4e5468', fill: 0.88, light: [-0.3, 0.5, 0.5], seen: [-0.45, -0.05, -0.89], glow: '#ffb39a', glowPower: 0.1, sea: '#8d8cb0', cloudLit: '#dba9b4', cloudShade: '#75719c', night: 0.7 },
  { at: 568, top: '#4479bc', mid: '#d9b6b4', horizon: '#ffd3aa', sun: '#ffbd8a', sunPower: 2.3, sky: '#cfcfec', ground: '#7d7f78', fill: 1.08, light: [-0.78, 0.34, 0.42], seen: [-0.42, 0.045, -0.905], glow: '#ffcf98', glowPower: 1.35, sea: '#eccfc4', cloudLit: '#ffdcc0', cloudShade: '#cfaebc', night: 0.2 },
  { at: DAY_LENGTH, ...DAY, sunPower: 2.7, horizon: '#d3e4e6' },
];

const COLORS = ['top', 'mid', 'horizon', 'sun', 'sky', 'ground', 'glow', 'sea', 'cloudLit', 'cloudShade'] as const;
type ColorName = (typeof COLORS)[number];
const TABLE = KEYS.map((k) => ({
  key: k,
  colors: Object.fromEntries(COLORS.map((c) => [c, new Color(k[c])])) as Record<ColorName, Color>,
  light: new Vector3(...k.light).normalize(),
  seen: new Vector3(...k.seen).normalize(),
}));

export interface Sky extends Record<ColorName, Color> {
  sunPower: number;
  fill: number;
  night: number;
  glowPower: number;
  light: Vector3;
  seen: Vector3;
}

const wrap = (t: number) => ((t % DAY_LENGTH) + DAY_LENGTH) % DAY_LENGTH;

/** The look of the sky at a moment of the day (seconds on the clock). Pure apart from writing to `out`. */
export function skyAt(clock: number, out: Sky): Sky {
  const t = wrap(clock);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].at <= t) i++;
  const a = TABLE[i];
  const b = TABLE[i + 1];
  const k = (t - a.key.at) / (b.key.at - a.key.at);
  for (const c of COLORS) out[c].lerpColors(a.colors[c], b.colors[c], k);
  out.sunPower = MathUtils.lerp(a.key.sunPower, b.key.sunPower, k);
  out.fill = MathUtils.lerp(a.key.fill, b.key.fill, k);
  out.night = MathUtils.lerp(a.key.night, b.key.night, k);
  out.glowPower = MathUtils.lerp(a.key.glowPower, b.key.glowPower, k);
  out.light.lerpVectors(a.light, b.light, k).normalize();
  out.seen.lerpVectors(a.seen, b.seen, k).normalize();
  return out;
}

export const createSkyState = (): Sky =>
  ({ ...Object.fromEntries(COLORS.map((c) => [c, new Color()])), sunPower: 0, fill: 0, night: 0, glowPower: 0, light: new Vector3(), seen: new Vector3() }) as Sky;

/** The phase the clock is in, for the button and the journal. */
export function phaseAt(clock: number): Phase {
  const t = wrap(clock);
  return t < 280 ? 'day' : t < 385 ? 'sunset' : t < 540 ? 'night' : t < 590 ? 'dawn' : 'day';
}

export const nextPhase = (p: Phase) => PHASES[(PHASES.findIndex((q) => q.id === p) + 1) % PHASES.length];

/** The running clock. `skip` glides to the next phase instead of cutting. */
export class Daytime {
  readonly sky = createSkyState();
  clock: number;
  /** Seconds of the day still to be skipped. */
  private rush = 0;
  private rushSpeed = 0;
  frozen = false;

  constructor(start: Phase = 'day') {
    this.clock = PHASES.find((p) => p.id === start)!.at;
    this.apply(0);
  }

  get phase(): Phase {
    return phaseAt(this.clock + this.rush);
  }

  /** Skips to the next phase; returns it. */
  skip() {
    const next = nextPhase(this.phase);
    this.rush = wrap(next.at - this.clock);
    this.rushSpeed = this.rush / 2.6;
    return next;
  }

  update(dt: number, storm: number) {
    if (this.rush > 0) {
      const step = Math.min(this.rush, this.rushSpeed * dt);
      this.rush -= step;
      this.clock = wrap(this.clock + step);
    } else if (!this.frozen) this.clock = wrap(this.clock + dt);
    this.apply(storm);
  }

  private apply(storm: number) {
    const s = skyAt(this.clock, this.sky);
    SUN_DIR.copy(s.light);
    s.seen.toArray(AIR.sun);
    // The air shader works in display space.
    glow.copy(s.glow).convertLinearToSRGB().toArray(AIR.glow);
    AIR.glow[3] = s.glowPower * (1 - storm);
  }
}
const glow = new Color();
