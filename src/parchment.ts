/**
 * The game's paper: panels and cards as torn sheets of an old sea chart. The paper is painted on a canvas at the size of the panel
 * (torn fibres, stains, folds), so the edge stays sharp at every size and nothing has to be downloaded for it.
 * `treasureMap` draws the chart at the end of a panel: the real islands, a dashed course and an X on this place.
 */
import fellUrl from '@fontsource/im-fell-english/files/im-fell-english-latin-400-normal.woff2?url';
import { ISLAND_SHAPES, rng, SHAPE_SAMPLES, SPAWN, ZONES } from './layout';

/** How far the canvas reaches past the panel: room for the ragged edge and its shadow. */
const PAD = 30;
const TILE = 256;

let fontAsked = false;
/**
 * Old printing type for the headings (IM Fell English, SIL OFL). Fetched once the game has loaded, so it holds nothing up.
 * Its own figures are left out: the 0 and 1 read as letters, so counts and times come from the next font in the stack.
 */
export function loadChartFont() {
  if (fontAsked || typeof FontFace === 'undefined') return;
  fontAsked = true;
  new FontFace('IM Fell English', `url(${fellUrl})`, { display: 'swap', unicodeRange: 'U+20-2F, U+3A-FF, U+2000-20CF' }).load().then(
    (f) => document.fonts.add(f),
    () => {}, // the serif fallback stays
  );
}

/** Tileable value noise in 0..1, `cells` lumps across the tile. */
function noise(cells: number, rand: () => number, out: Float32Array, weight: number) {
  const grid = Float32Array.from({ length: cells * cells }, rand);
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < TILE; y++) {
    const gy = (y / TILE) * cells;
    const y0 = Math.floor(gy);
    const fy = ease(gy - y0);
    const r0 = (y0 % cells) * cells;
    const r1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < TILE; x++) {
      const gx = (x / TILE) * cells;
      const x0 = Math.floor(gx);
      const fx = ease(gx - x0);
      const x1 = (x0 + 1) % cells;
      const a = grid[r0 + x0] + (grid[r0 + x1] - grid[r0 + x0]) * fx;
      const b = grid[r1 + x0] + (grid[r1 + x1] - grid[r1 + x0]) * fx;
      out[y * TILE + x] += (a + (b - a) * fy) * weight;
    }
  }
}

/** Two transparent grey tiles: soft blotches (drawn large) and fine grain with fibres (drawn 1:1). */
function makeTiles() {
  const rand = rng(77);
  const tile = (alpha: (i: number) => number, light: boolean) => {
    const c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d')!;
    const img = g.createImageData(TILE, TILE);
    for (let i = 0; i < TILE * TILE; i++) {
      const a = alpha(i);
      const up = light && a < 0; // lighter flecks as well as darker ones
      img.data.set(up ? [255, 255, 255, -a * 255] : [112, 104, 90, a * 75], i * 4);
    }
    g.putImageData(img, 0, 0);
    return { canvas: c, g };
  };
  const soft = new Float32Array(TILE * TILE);
  noise(4, rand, soft, 0.5);
  noise(9, rand, soft, 0.3);
  noise(23, rand, soft, 0.2);
  const fine = new Float32Array(TILE * TILE);
  noise(64, rand, fine, 0.45);
  noise(128, rand, fine, 0.55);
  const blotch = tile((i) => Math.max(0, soft[i] - 0.42) * 0.95, false).canvas;
  const grain = tile((i) => (fine[i] - 0.5) * 0.3 + (rand() - 0.5) * 0.09, true);
  // Pulp fibres and specks pressed into the sheet
  for (let i = 0; i < 90; i++) {
    const [x, y, a] = [rand() * TILE, rand() * TILE, rand() * 6.28];
    const l = 3 + rand() * 8;
    grain.g.strokeStyle = rand() < 0.55 ? `rgba(96,88,74,${0.06 + rand() * 0.1})` : 'rgba(255,255,255,.4)';
    grain.g.lineWidth = 0.6;
    grain.g.beginPath();
    grain.g.moveTo(x, y);
    grain.g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rand() * 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    grain.g.stroke();
  }
  return { blotch, grain: grain.canvas };
}
let tiles: ReturnType<typeof makeTiles> | null = null;

/** One side of the sheet: how deep the tear goes at distance `s` along it. */
function tornSide(length: number, rand: () => number) {
  const wave = (step: number) => {
    const v = Array.from({ length: Math.ceil(length / step) + 2 }, () => rand());
    return (s: number) => {
      const i = Math.floor(s / step);
      const f = s / step - i;
      return v[i] + (v[i + 1] - v[i]) * f * f * (3 - 2 * f);
    };
  };
  const [big, mid, jag] = [wave(70), wave(17), wave(4.5)];
  // A few real rips: a steep notch into the paper
  const rips = Array.from({ length: Math.round(length / 260 + rand()) }, () => ({ at: (0.1 + rand() * 0.8) * length, w: [4 + rand() * 16, 4 + rand() * 16], d: 4 + rand() * 9 }));
  return (s: number) => {
    let d = big(s) * 6 + mid(s) * 3.4 + jag(s) * 2 - 1;
    for (const r of rips) {
      const u = Math.abs(s - r.at) / r.w[s < r.at ? 0 : 1];
      if (u < 1) d += (1 - u) ** 1.4 * r.d;
    }
    return d;
  };
}

/** Closed outline of the torn sheet, pushed `inset` further in with its own small wobble. */
function outline(w: number, h: number, sides: ((s: number) => number)[], corners: number[], inset: number, rand: () => number, k = 1) {
  const p = new Path2D();
  let wob = 0;
  const lens = [w, h, w, h];
  for (let side = 0; side < 4; side++) {
    const len = lens[side];
    const [from, to] = [corners[side], len - corners[(side + 1) % 4]];
    const n = Math.round((to - from) / (2.2 * k));
    for (let i = 0; i <= n; i++) {
      const s = from + (i / n) * (to - from);
      wob += (rand() - 0.5) * 0.9 - wob * 0.12;
      const d = (sides[side](s / k) + (inset ? Math.max(0.4, inset + wob * 1.6) : 0)) * k;
      const [x, y] = side === 0 ? [s, d] : side === 1 ? [w - d, s] : side === 2 ? [w - s, h - d] : [d, h - s];
      if (side || i) p.lineTo(x, y);
      else p.moveTo(x, y);
    }
  }
  p.closePath();
  return p;
}

const hash = (s: string) => [...s].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

/** Paints one torn sheet of w x h. `k` below 1 makes a scrap: finer tears, a tighter worn rim, no folds or stains. */
function paintSheet(g: CanvasRenderingContext2D, w: number, h: number, seed: string, ratio: number, k = 1) {
  tiles ??= makeTiles();
  const rand = rng(hash(seed));
  const sides = [w, h, w, h].map((len) => tornSide(len / k, rand));
  const corners = Array.from({ length: 4 }, () => (11 + rand() * 9) * k); // worn off, always past the deepest tear beside them
  const torn = outline(w, h, sides, corners, 0, rand, k);
  const face = outline(w, h, sides, corners, 2.4, rand, k);

  // The sheet and its shadow. The pale rim is the inside of the paper, bare where it was torn.
  g.save();
  g.shadowColor = 'rgba(12, 22, 34, .5)';
  g.shadowBlur = (k < 1 ? 9 : 20) * ratio;
  g.shadowOffsetY = (k < 1 ? 3 : 7) * ratio;
  g.fillStyle = '#ffffff';
  g.fill(torn);
  g.restore();

  g.save();
  g.clip(torn);
  g.lineWidth = 1.4;
  g.strokeStyle = 'rgba(84, 74, 58, .6)';
  g.stroke(torn);
  g.clip(face);
  const base = g.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#ffffff');
  base.addColorStop(0.5, '#fdfcf9');
  base.addColorStop(1, '#f8f6f0');
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);

  const pattern = (tile: HTMLCanvasElement, scale: number) => {
    const p = g.createPattern(tile, 'repeat')!;
    p.setTransform(new DOMMatrix().translate(rand() * 200, rand() * 200).scale(scale));
    g.fillStyle = p;
    g.fillRect(0, 0, w, h);
  };
  pattern(tiles.blotch, 2.6);
  pattern(tiles.grain, 0.8);

  if (k === 1) {
    stains(g, w, h, rand);
    folds(g, w, h, rand);
  }

  // Handled for years: a little grey towards the edge, so the sheet stays white where the words are
  for (const [width, alpha] of [[84, 0.05], [58, 0.06], [36, 0.08], [20, 0.11], [10, 0.16], [4, 0.24]]) {
    g.lineWidth = width * (k < 1 ? k * 0.9 : 1);
    g.strokeStyle = `rgba(122, 108, 84, ${alpha * 0.5})`;
    g.stroke(face);
  }
  g.restore();
}

/** Damp marks with a darker rim, and the ring of somebody's cup. */
function stains(g: CanvasRenderingContext2D, w: number, h: number, rand: () => number) {
  for (let i = 0; i < 3; i++) {
    const r = 34 + rand() * 60;
    const [x, y] = [rand() < 0.5 ? rand() * 40 : w - rand() * 40, rand() * h];
    const s = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    s.addColorStop(0, 'rgba(120, 108, 86, .02)');
    s.addColorStop(0.86, 'rgba(120, 108, 86, .035)');
    s.addColorStop(0.95, 'rgba(120, 104, 78, .09)');
    s.addColorStop(1, 'rgba(120, 104, 78, 0)');
    g.fillStyle = s;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const [x, y, r] = [w * (0.62 + rand() * 0.25), h * (0.55 + rand() * 0.3), 34 + rand() * 8];
  for (let i = 0; i < 5; i++) {
    const a = rand() * 6.28;
    g.lineWidth = 0.8 + rand() * 2.2;
    g.strokeStyle = `rgba(120, 100, 72, ${0.025 + rand() * 0.035})`;
    g.beginPath();
    g.arc(x + rand() * 1.5, y + rand() * 1.5, r + rand() * 1.5, a, a + 2.5 + rand() * 3);
    g.stroke();
  }
}

/** It was folded to fit a pocket: every fold has a lit side, a shaded side and a worn line between. */
function folds(g: CanvasRenderingContext2D, w: number, h: number, rand: () => number) {
  const fold = (x0: number, y0: number, x1: number, y1: number) => {
    const upright = x0 === x1 || Math.abs(x1 - x0) < Math.abs(y1 - y0);
    const at = upright ? (x0 + x1) / 2 : (y0 + y1) / 2;
    const s = upright ? g.createLinearGradient(at - 20, 0, at + 20, 0) : g.createLinearGradient(0, at - 20, 0, at + 20);
    s.addColorStop(0, 'rgba(90, 82, 68, 0)');
    s.addColorStop(0.49, 'rgba(90, 82, 68, .1)');
    s.addColorStop(0.51, 'rgba(255, 255, 255, .6)');
    s.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = s;
    if (upright) g.fillRect(at - 20, 0, 40, h);
    else g.fillRect(0, at - 20, w, 40);
    g.lineWidth = 0.8;
    g.strokeStyle = 'rgba(150, 142, 126, .3)';
    g.setLineDash([26, 3, 9, 5, 40, 2]);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    g.setLineDash([]);
  };
  const rows = Math.max(1, Math.round(h / 300));
  for (let i = 1; i <= rows; i++) {
    const y = (h * i) / (rows + 1) + (rand() - 0.5) * 14;
    fold(0, y, w, y + (rand() - 0.5) * 2);
  }
  const x = w * (0.48 + rand() * 0.06);
  fold(x, 0, x + (rand() - 0.5) * 2, h);
}

/** Scraps for the small cards: an image CSS stretches from the middle (border-image), so the torn edge keeps its size. */
const SCRAPS = { scrap: [260, 58], sheet: [230, 190], tag: [46, 46], tag2: [46, 46] } as const;
const SCRAP_PAD = 14;

/** Sets --scrap, --sheet, --tag and --tag2 to freshly torn pieces of paper. index.html slices them at 34px, 14px of it shadow. */
export function layOutScraps() {
  for (const [name, [w, h]] of Object.entries(SCRAPS)) {
    const c = document.createElement('canvas');
    c.width = (w + SCRAP_PAD * 2) * 2;
    c.height = (h + SCRAP_PAD * 2) * 2;
    const g = c.getContext('2d')!;
    g.scale(2, 2);
    g.translate(SCRAP_PAD, SCRAP_PAD);
    paintSheet(g, w, h, name, 2, name.startsWith('tag') ? 0.26 : 0.36);
    document.documentElement.style.setProperty(`--${name}`, `url(${c.toDataURL()})`);
  }
}

/** Keeps a torn sheet behind `panel`, repainted whenever its size changes. Each `seed` tears differently. */
export class Parchment {
  private canvas = document.createElement('canvas');
  private seed = '';
  private painted = '';

  constructor(private panel: HTMLElement) {
    this.canvas.className = 'paper';
    this.canvas.setAttribute('aria-hidden', 'true');
    panel.prepend(this.canvas);
    new ResizeObserver(() => this.paint()).observe(panel);
  }

  show(seed: string) {
    this.seed = seed;
    this.paint();
  }

  private paint() {
    const w = this.panel.offsetWidth;
    const h = this.panel.offsetHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const state = `${this.seed}|${w}|${h}|${ratio}`;
    if (!w || !h || state === this.painted) return;
    this.painted = state;
    const { canvas } = this;
    canvas.width = Math.round((w + PAD * 2) * ratio);
    canvas.height = Math.round((h + PAD * 2) * ratio);
    canvas.style.width = `${w + PAD * 2}px`;
    canvas.style.height = `${h + PAD * 2}px`;
    const g = canvas.getContext('2d')!;
    g.scale(ratio, ratio);
    g.translate(PAD, PAD);

    paintSheet(g, w, h, this.seed, ratio);
  }
}

// ---------------------------------------------------------------- the chart at the end of a panel

/** Islands are drawn a little larger than they are, as on any chart worth stealing. */
const SWELL = 1.45;

const isle = (z: (typeof ZONES)[number], grow: number) => {
  const pts = ISLAND_SHAPES[z.id].map((r, i) => {
    const a = (i / SHAPE_SAMPLES) * Math.PI * 2;
    return `${(z.x + Math.cos(a) * (r * SWELL + grow)).toFixed(1)},${(z.z + Math.sin(a) * (r * SWELL + grow)).toFixed(1)}`;
  });
  return `M${pts.join('L')}Z`;
};

const palm = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0C1-4 0-7 2-11"/><path d="M2-11C-1-14-5-13-7-10M2-11C-1-12-4-10-5-7M2-11C5-14 9-13 11-10M2-11C5-12 7-10 8-7M2-11C2-14 4-16 7-16"/></g>`;
const hill = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-7 0L-1-9L3-3L5-6L9 0"/><path d="M-1-9L0-3M1-6L2-2M5-6L6-2"/></g>`;
const waves = [[-104, -104], [-40, -84], [42, -92], [-112, 26], [-34, 26], [36, 6], [104, 24], [-30, 100], [30, 98], [112, -78], [-104, 96]]
  .map(([x, y]) => `<path d="M${x - 7} ${y}q3.5-4 7 0t7 0m-10 4q2.5-3 5 0t5 0"/>`)
  .join('');

/**
 * Hand-inked chart of Banyuning. With `spot`, a dashed course runs from the start to a red X there.
 * Decorative: the sea chart (M) is the one to travel with.
 */
export function treasureMap(spot?: { x: number; z: number }): string {
  let course = '';
  if (spot) {
    const [dx, dz] = [spot.x - SPAWN.x, spot.z - SPAWN.z];
    const len = Math.hypot(dx, dz) || 1;
    const bend = Math.min(Math.abs(dx) < 15 ? 34 : 26, len * 0.3) * (dx * dz > 0 ? -1 : 1);
    const [nx, nz] = [(-dz / len) * bend, (dx / len) * bend];
    const back = Math.abs(dx) < 15 ? 0.9 : -0.7; // straight north or south: swing around the island in between
    const stop = Math.max(0, 1 - 9 / len); // the dashes end just short of the X
    const at = (t: number, k: number) => [SPAWN.x + dx * stop * t + nx * k, SPAWN.z + dz * stop * t + nz * k].map((v) => v.toFixed(1)).join(' ');
    course = `<path class="tm-course" d="M${at(0, 0)}C${at(0.33, 1)} ${at(0.66, back)} ${at(1, 0)}"/>
      <path class="tm-x" d="M${spot.x - 6} ${spot.z - 6.5}q5 6 12.5 12.500M${spot.x + 6.5} ${spot.z - 6}q-7 5-12.5 12"/>`;
  }
  return `<svg class="treasure" viewBox="-130 -138 260 256" aria-hidden="true">
    <defs><filter id="tm-ink" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter></defs>
    <g filter="url(#tm-ink)">
      <g class="tm-rhumb">${Array.from({ length: 16 }, (_, i) => `<path d="M-96 -96L${(-96 + Math.cos((i * Math.PI) / 8) * 340).toFixed(0)} ${(-96 + Math.sin((i * Math.PI) / 8) * 340).toFixed(0)}"/>`).join('')}</g>
      <g class="tm-shore">${ZONES.map((z) => `<path d="${isle(z, 5)}"/><path d="${isle(z, 2.5)}"/>`).join('')}</g>
      <g class="tm-isle">${ZONES.map((z) => `<path d="${isle(z, 0)}"/>`).join('')}</g>
      <g class="tm-ink">${ZONES.map((z, i) => (i % 2 ? hill(z.x - 1, z.z + 4, 0.95) : palm(z.x - 3, z.z + 7, 0.9) + palm(z.x + 5, z.z + 8, 0.62))).join('')}${waves}
        <path d="M84-108c-2-10 12-12 12-2 0 8-8 8-8 16m14 0c0-9-7-9-6-16 2-7 11-4 9 2m-32 14c4-5 7-5 10-1m22 0c3-5 7-5 10 0"/>
        <path d="M-11 13q11 6 22 0l-3 7h-16zM0 14V-6M1-5q9 5 0 14M-1-3q-8 4 0 12"/>
        <g transform="translate(-96 -96)"><circle r="15"/><circle r="12.5"/><path d="M0-24L4-4L24 0L4 4L0 24L-4 4L-24 0L-4-4Z"/><path class="tm-fill" d="M0-24L0 0L4-4ZM24 0L0 0L4 4ZM0 24L0 0L-4 4ZM-24 0L0 0L-4-4Z"/><path d="M-3-28v-7l6 7v-7"/></g>
      </g>
      ${course}
    </g>
  </svg>`;
}
