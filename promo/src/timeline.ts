// The cut: which captured shot plays when, and the cards and sounds on top. Frame numbers are at 30 fps.
// Race, kraken and overboard timings come from the capture's per-frame state (public/shots/meta.json).
import meta from '../public/shots/meta.json';

type State = { phase: string; next: number; time: number; result: number | null; sinking: number };
const M = meta as unknown as Record<string, { frames: number; states: State[] }>;
const states = (shot: string) => M[shot]?.states ?? [];

export interface Clip {
  shot: string;
  /** First source frame. */
  src: number;
  /** Length in output frames. */
  len: number;
  /** Source frames per output frame (2 = double speed). */
  speed?: number;
  /** Freeze on the first frame instead of playing. */
  hold?: boolean;
}

const race = states('race');
const raceStart = Math.max(0, race.findIndex((s) => s.phase === 'racing'));
const raceEnd = race.findIndex((s) => s.phase === 'finished');
export const RACE_RESULT = raceEnd >= 0 ? race[raceEnd].result ?? 0 : 0;
const sink = Math.max(30, states('overboard').findIndex((s) => s.sinking > 0));
const RACE_FAST = 210;
const raceFast = raceEnd > 0 ? (raceEnd - 12 - raceStart) / RACE_FAST : 1.8;

export const CLIPS: Clip[] = [
  { shot: 'hook', src: 0, len: 84 },
  { shot: 'cruise', src: 0, len: 108 },
  { shot: 'panel-projects', src: 12, len: 54 },
  { shot: 'panel-career', src: 12, len: 48 },
  { shot: 'panel-skills', src: 12, len: 48 },
  { shot: 'panel-contact', src: 12, len: 54 },
  { shot: 'dolphins', src: 0, len: 63 },
  { shot: 'kraken', src: 30, len: 90 },
  { shot: 'overboard', src: Math.max(0, sink - 45), len: 96 },
  { shot: 'race', src: raceStart, len: 36, hold: true },
  { shot: 'race', src: raceStart, len: RACE_FAST, speed: raceFast },
  { shot: 'race', src: Math.max(0, raceEnd - 12), len: 60 },
  { shot: 'race', src: Math.max(0, raceEnd + 44), len: 108, speed: 0.7 }, // slow drift; ends before the ship re-crosses the start
  { shot: 'controls', src: 0, len: 120 },
  { shot: 'finale', src: 0, len: 134 },
  { shot: 'finale', src: 133, len: 80, hold: true },
];

/** Start frame of each clip in the output. */
export const STARTS = CLIPS.reduce<number[]>((a, c, i) => [...a, i ? a[i - 1] + CLIPS[i - 1].len : 0], []);
export const TOTAL = STARTS[STARTS.length - 1] + CLIPS[CLIPS.length - 1].len;
export const at = (i: number) => STARTS[i];

export interface Card {
  text: string;
  from: number;
  len: number;
  /** 'big' punchline, 'tag' section label, 'small' sub-line. */
  kind?: 'big' | 'tag' | 'small';
  y?: number;
  tilt?: number;
  color?: string;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export const CARDS: Card[] = [
  { text: 'STOP SCROLLING.', from: 1, len: 35, y: 0.3, tilt: -4, color: '#ffd23f' },
  { text: 'This is my CV.', from: 37, len: 47, y: 0.34, tilt: 3 },
  { text: 'My whole portfolio…', from: at(1) + 2, len: 50, y: 0.3, tilt: 2, kind: 'small' },
  { text: 'a GAME you can sail.', from: at(1) + 48, len: 60, y: 0.36, tilt: -3, color: '#f2a13a' },
  { text: 'PROJECTS', from: at(2) + 6, len: 46, kind: 'tag', y: 0.1, color: '#f2a13a' },
  { text: 'CAREER', from: at(3) + 4, len: 42, kind: 'tag', y: 0.1, color: '#5fc7c0' },
  { text: 'SKILLS', from: at(4) + 4, len: 42, kind: 'tag', y: 0.1, color: '#ffd23f' },
  { text: 'SAY HI', from: at(5) + 4, len: 48, kind: 'tag', y: 0.1, color: '#d8432f' },
  { text: 'Mostly peaceful.', from: at(6) + 6, len: 56, y: 0.36, tilt: 2 },
  { text: 'Mostly.', from: at(7) + 40, len: 50, y: 0.3, tilt: -6, color: '#d8432f' },
  { text: "Don't sail off the map.", from: at(8) + 30, len: 66, y: 0.36, tilt: 3 },
  { text: 'Beat the clock', from: at(9), len: 36, kind: 'small', y: 0.24 },
  { text: `NEW BEST ${fmt(RACE_RESULT)}`, from: at(11) + 14, len: 46, y: 0.3, tilt: -3, color: '#ffd23f' },
  { text: 'Desktop or phone.', from: at(13) + 6, len: 110, kind: 'small', y: 0.2 },
  { text: 'Just sail.', from: at(13) + 40, len: 76, y: 0.27, tilt: -2, color: '#f2a13a' },
];

/** Countdown over the frozen start line. */
export const COUNTDOWN = { from: at(9), step: 12 };
export const CONTROLS = { from: at(13), len: CLIPS[13].len };
/** The leaderboard beat after the finish: my time on top, empty rows waiting for a challenger. */
export const BOARD = { from: at(12), len: CLIPS[12].len, time: fmt(RACE_RESULT), rowStep: 7 };
export const END = { from: at(14) + 70 };
/** Small URL pill that rides along from after the hook until the leaderboard. */
export const BADGE = [{ from: at(6), to: at(12) }];
/** Hard white flashes on the cuts that land a beat. */
export const FLASHES = [at(1), at(2), at(6), at(8), at(10), at(12), at(13), at(14)];

// Sound effects for the offline soundtrack: [seconds, method, strength].
const s = (f: number) => f / 30;
const gateFrames = (() => {
  const out: number[] = [];
  for (let i = raceStart + 1; i < (raceEnd > 0 ? raceEnd - 12 : 0); i++) if (race[i].next !== race[i - 1].next) out.push(at(10) + Math.round((i - raceStart) / raceFast));
  return out;
})();
export const SFX: [number, string, number?][] = [
  [s(10), 'splash'],
  [s(52), 'splash'],
  ...[2, 3, 4, 5].map((k) => [s(at(k) + 10), 'chime'] as [number, string]),
  [s(at(7) + 38), 'bump', 1],
  [s(at(7) + 40), 'thunder', 0.7],
  [s(at(8) + 45), 'bump', 0.8],
  [s(at(8) + 40), 'setStorm', 0.9],
  [s(at(9)), 'setStorm', 0],
  ...[0, 1, 2].map((k) => [s(COUNTDOWN.from + k * COUNTDOWN.step), 'bump', 0.5] as [number, string, number]),
  [s(at(10)), 'chime'],
  ...gateFrames.map((f) => [s(f), 'chime'] as [number, string]),
  [s(at(11) + 14), 'chime'],
  [s(at(11) + 16), 'splash'],
  ...[0, 1, 2, 3, 4].map((k) => [s(BOARD.from + 10 + k * BOARD.rowStep), 'bump', 0.35] as [number, string, number]),
  [s(BOARD.from + 10), 'chime'],
  [s(END.from + 30), 'chime'],
];
export const BPM = 96;

/** Voice-over lines (ElevenLabs eleven_v4, voice "Victor - Casual and Friendly" ArXfhUVzPRAarfbwzkDv, one take split on pauses), saved as public/vo/<id>.mp3. Music ducks under each line. */
export const VO: { id: string; text: string; from: number; dur: number }[] = [
  { id: '00', text: 'Stop scrolling. This is my CV.', from: 2, dur: 2.66 },
  { id: '01', text: 'Yep. My whole portfolio... is a game you can sail!', from: at(1) + 2, dur: 3.58 },
  { id: '02', text: 'Projects!', from: at(2) + 10, dur: 0.81 },
  { id: '03', text: 'Career!', from: at(3) + 4, dur: 0.76 },
  { id: '04', text: 'Skills!', from: at(4) + 4, dur: 0.89 },
  { id: '05', text: 'And a way to say hi.', from: at(5) + 4, dur: 1.12 },
  { id: '06', text: "It's mostly peaceful out here.", from: at(6) + 4, dur: 1.46 },
  { id: '07', text: 'Mostly.', from: at(7) + 42, dur: 0.65 },
  { id: '08', text: "Whatever you do... don't sail off the map.", from: at(8) + 2, dur: 2.51 },
  { id: '09', text: 'Now... race me!', from: at(9) + 3, dur: 1.33 },
  { id: '10', text: 'New record!', from: at(11) + 12, dur: 0.81 },
  { id: '13', text: 'Thirteen seconds. Top of the leaderboard... for now.', from: at(12) + 6, dur: 3.32 },
  { id: '11', text: 'Desktop or phone? Just sail.', from: at(13) + 8, dur: 2.25 },
  { id: '12', text: 'Think you can beat me? Get on the board at play dot bagus wedanta dot com.', from: END.from + 4, dur: 4.18 },
];
/** Spoken length in frames, for ducking the music. */
export const voLen = (v: { dur: number }) => Math.round(v.dur * 30);
