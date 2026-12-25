// Draws the sea chart of the loading screen (public/boot-chart.svg) from the real island layout: hand-tinted, inked with
// uneven pen lines, the island names in IM Fell English (SIL OFL 1.1) turned into outlines so no font has to load first.
// The middle of the chart (0, 0) is where the ship starts: index.html puts it exactly over the waiting 3D ship.
// Run after moving or renaming an island: node scripts/make-boot-chart.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import opentype from 'opentype.js';
import { runnerImport } from 'vite';

const { module: world } = await runnerImport('./src/layout.ts');
const { ISLAND_SHAPES, KRAKEN, rng, SHAPE_SAMPLES, SPAWN, ZONES } = world;

const OUT = 'public/boot-chart.svg';
const VIEW = { x: -300, y: -290, w: 600, h: 485 }; // index.html places the picture by these numbers
const FONT = 'node_modules/@fontsource/im-fell-english/files/im-fell-english-latin-400-italic.woff';

const INK = '#33241a';
const PAPER = '#f6f0e2';
const RED = '#a8321f';
const C = { sea: '#6fb7b3', deep: '#3f8f98', land: '#b7c184', leaf: '#6f9a55', sand: '#ecd9a4', clay: '#c96a45', ochre: '#dba63f', stone: '#cfc4ad', wood: '#b98a56', blue: '#3f7285', kraken: '#c9705a' };

const rand = rng(1907);
const near = (v, by) => v + (rand() - 0.5) * 2 * by;

// ---------------------------------------------------------------- pen

/** Everything is written ten times larger, in whole numbers: that keeps the file small. */
const n = (v) => Math.round(v * 10);
/** While an island is being drawn: everything on it is enlarged this much around its middle. */
let zoom = { k: 1, x: 0, y: 0 };
const place = ([x, y]) => [zoom.x + (x - zoom.x) * zoom.k, zoom.y + (y - zoom.y) * zoom.k];
const poly = (pts, close = false) => `M${pts.map((p) => place(p).map(n).join(' ')).join('L')}${close ? 'Z' : ''}`;

/** A smooth line through the points (Catmull-Rom as cubics, relative coordinates). */
function smooth(line, close = false) {
  const pts = line.map(place);
  const N = pts.length;
  const at = (i) => (close ? pts[(i + N) % N] : pts[Math.max(0, Math.min(N - 1, i))]);
  let [px, py] = [n(pts[0][0]), n(pts[0][1])];
  const start = `M${px} ${py}c`;
  const parts = [];
  for (let i = 0; i < (close ? N : N - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const q = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(n);
    parts.push(q.map((v, k) => v - (k % 2 ? py : px)).join(' '));
    [px, py] = [q[4], q[5]];
  }
  return start + parts.join(' ').replace(/ -/g, '-') + (close ? 'z' : '');
}

const lerp = (a, b, t) => a + (b - a) * t;
/** Evenly spaced points along a corner-to-corner line. */
function along(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 1; j <= k; j++) out.push([lerp(a[0], b[0], j / k), lerp(a[1], b[1], j / k)]);
  }
  return out;
}
/** Both edges of a line whose width changes along the way. */
function ribbon(pts, width) {
  const N = pts.length;
  const [left, right] = [[], []];
  pts.forEach((p, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(N - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const w = width(i / (N - 1)) / 2;
    const [nx, ny] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    left.push([p[0] + nx * w, p[1] + ny * w]);
    right.push([p[0] - nx * w, p[1] - ny * w]);
  });
  return [left, right];
}
const band = ([l, r]) => smooth([...l, ...r.slice().reverse()], true);
/** One pen stroke: thin where it starts and ends, and never quite even. */
const stroke = (pts, w) => band(ribbon(pts, (t) => w * (0.3 + 0.7 * Math.max(0, Math.sin(Math.PI * t)) ** 0.45) * near(1, 0.18)));

// ---------------------------------------------------------------- sheet

const out = [];
let last = null;
/** Adds a path; neighbours that look the same become one. */
function add(look, d) {
  if (last?.look === look) last.d += d;
  else out.push((last = { look, d }));
}
const fill = (d, color, opacity = 1) => add(`fill="${color}"${opacity < 1 ? ` opacity="${opacity}"` : ''}`, d);
const line = (d, w = 0.2, color = INK, opacity = 1) => add(`fill="none" stroke="${color}" stroke-width="${(w * 10).toFixed(1)}"${opacity < 1 ? ` opacity="${opacity}"` : ''}`, d);
const ink = (pts, w = 0.42) => fill(stroke(pts, w), INK);
/** A closed shape: tint first (a little off the line, like a hurried brush), then the pen. */
function shape(pts, color, w = 0.38, tint = 0.85) {
  fill(poly(pts, true), PAPER);
  if (color) fill(poly(pts.map(([x, y]) => [x + 0.18, y + 0.12]), true), color, tint);
  for (let i = 0; i < pts.length; i++) ink(along([pts[i], pts[(i + 1) % pts.length]], 2), w);
}
/** Puts points drawn around 0, 0 at x, y. `m` = -1 mirrors them. */
const put = (x, y, s, pts, m = 1) => pts.map(([a, b]) => [x + m * a * s, y + b * s]);

// ---------------------------------------------------------------- symbols (all stand on x, y)

function palm(x, y, s = 1, lean = 1) {
  const top = [x + lean * 1.9 * s, y - 7.4 * s];
  const trunk = [[x, y], [x + lean * 0.2 * s, y - 2.6 * s], [x + lean * 0.8 * s, y - 5.2 * s], top];
  fill(stroke(trunk, 1.05 * s), C.wood);
  ink(trunk.map(([a, b]) => [a - 0.38 * s, b]), 0.24);
  ink(trunk.map(([a, b]) => [a + 0.38 * s, b]), 0.3);
  for (const a of [-2.75, -2.15, -1.35, -0.7, -0.1, 0.45, -3.35]) {
    const l = near(4.6, 0.5) * s;
    const spot = (t) => [top[0] + Math.cos(a) * l * t, top[1] + Math.sin(a) * l * 0.62 * t + t * t * 2.7 * s];
    const leaf = [0, 0.33, 0.66, 1].map(spot);
    fill(band(ribbon(leaf, (t) => 1.45 * s * Math.sin(Math.PI * (0.12 + t * 0.88)))), C.leaf);
    ink(leaf, 0.26);
    for (let k = 1; k < 5; k++) {
      const [px, py] = spot(k / 5);
      line(poly([[px, py], [px + Math.cos(a) * 0.35 * s, py + 1.05 * s]]), 0.14);
    }
  }
}

function hill(x, y, w, h, tint = C.land) {
  const rough = (pts) => pts.map(([a, b]) => [near(a, 0.22), near(b, 0.18)]);
  const top = [x + near(-0.04, 0.05) * w, y - h];
  const left = rough(along([[x - w / 2, y], [x - w * 0.3, y - h * 0.36], [x - w * 0.16, y - h * 0.62], top], 1.6));
  const right = rough(along([top, [x + w * 0.12, y - h * 0.74], [x + w * 0.24, y - h * 0.42], [x + w / 2, y]], 1.6));
  const ridge = rough(along([top, [x + w * 0.02, y - h * 0.7], [x - w * 0.05, y - h * 0.45], [x + w * 0.03, y - h * 0.14]], 1.2));
  fill(smooth([...left, ...right]) + 'z', PAPER);
  fill(smooth([...left, ...right]) + 'z', tint, 0.55);
  fill(smooth([...ridge, ...right.slice().reverse()], true), C.deep, 0.22);
  // Shade: strokes that fall away from the ridge on the side the sun does not reach
  for (let i = 1; i < 10; i++) {
    const a = ridge[Math.floor((i / 10) * (ridge.length - 1))];
    const b = right[Math.min(right.length - 1, Math.floor((i / 10 + 0.12) * (right.length - 1)))];
    const e = near(0.72, 0.16);
    line(poly([a, [lerp(a[0], b[0], e), lerp(a[1], b[1], e) + h * 0.06]]), 0.17);
  }
  ink(left, 0.46);
  ink(right, 0.62);
  ink(ridge, 0.3);
}

function bush(x, y, s = 1) {
  for (const [a, b, r] of [[-1.5, -0.7, 1.1], [0, -1.6, 1.4], [1.6, -0.8, 1.15]]) {
    const c = Array.from({ length: 9 }, (_, i) => [x + (a + Math.cos((i / 9) * 6.283) * r * near(1, 0.09)) * s, y + (b + Math.sin((i / 9) * 6.283) * r * near(1, 0.09)) * s]);
    fill(smooth(c, true), C.leaf);
    line(smooth(c, true), 0.24);
  }
  for (let i = 0; i < 4; i++) line(poly([[x + (0.4 + i * 0.6) * s, y - (1.5 - i * 0.22) * s], [x + (0.9 + i * 0.5) * s, y - (0.3 - i * 0.05) * s]]), 0.15);
}

/** Candi bentar: the split gate at the entrance of a Balinese temple. */
function gate(x, y, s = 1) {
  for (const m of [-1, 1]) {
    shape(put(x, y, s, [[0.7, 0], [0.7, -9.4], [1.5, -8.6], [1.5, -7.4], [2.4, -7], [2.4, -5.6], [3.4, -5.2], [3.4, -3.6], [4.5, -3.2], [4.5, -1.4], [5.4, -1], [5.4, 0]], m), C.clay, 0.32);
    for (const [b, c] of [[2.3, -6.3], [3.3, -4.4], [4.4, -2.3], [5.2, -0.7]]) line(poly(put(x, y, s, [[0.9, c], [b, c]], m)), 0.16);
  }
  shape(put(x, y, s, [[-1.6, 0.9], [1.6, 0.9], [1, 0], [-1, 0]]), C.stone, 0.26);
}

/** Meru: a shrine with roof upon roof of black palm fibre. */
function meru(x, y, s = 1) {
  shape(put(x, y, s, [[-2.2, 0], [2.2, 0], [1.9, -1.4], [-1.9, -1.4]]), C.stone, 0.3);
  let w = 3.6;
  let h = -1.4;
  for (let i = 0; i < 5; i++) {
    shape(put(x, y, s, [[-w * 0.36, h], [w * 0.36, h], [w * 0.36, h - 0.9], [-w * 0.36, h - 0.9]]), C.clay, 0.24);
    h -= 0.9;
    shape(put(x, y, s, [[-w, h + 0.3], [w, h + 0.3], [w * 0.42, h - 1.25], [-w * 0.42, h - 1.25]]), '#7b6750', 0.3);
    for (let k = -3; k <= 3; k++) line(poly(put(x, y, s, [[k * w * 0.13, h - 1.1], [k * w * 0.27, h + 0.15]])), 0.13);
    h -= 1.25;
    w *= 0.8;
  }
  ink(put(x, y, s, [[0, h], [0, h - 0.9], [0, h - 1.8]]), 0.4);
}

function house(x, y, s = 1, roof = C.clay) {
  shape(put(x, y, s, [[-2, 0], [2, 0], [2, -2.2], [-2, -2.2]]), C.sand, 0.28);
  shape(put(x, y, s, [[-2.8, -2], [2.8, -2], [1.5, -4.3], [-1.5, -4.3]]), roof, 0.34);
  for (let k = -2; k <= 2; k++) line(poly(put(x, y, s, [[k * 0.62, -4.1], [k * 1.08, -2.1]])), 0.14);
  fill(poly(put(x, y, s, [[-0.5, 0], [0.5, 0], [0.5, -1.4], [-0.5, -1.4]]), true), INK);
}

function lighthouse(x, y, s = 1) {
  const w = (t) => lerp(2.1, 1.25, t);
  for (let i = 0; i < 5; i++) {
    const [a, b] = [i / 5, (i + 1) / 5];
    shape(put(x, y, s, [[-w(a), -a * 10], [w(a), -a * 10], [w(b), -b * 10], [-w(b), -b * 10]]), i % 2 ? null : RED, 0.28, 0.8);
  }
  for (let i = 0; i < 9; i++) line(poly(put(x, y, s, [[0.75, -(i * 1.1 + 0.4)], [1.75 - i * 0.07, -(i * 1.1 + 0.2)]])), 0.15);
  shape(put(x, y, s, [[-1.9, -10], [1.9, -10], [1.9, -10.6], [-1.9, -10.6]]), C.stone, 0.26);
  shape(put(x, y, s, [[-1, -10.6], [1, -10.6], [1, -12.6], [-1, -12.6]]), C.ochre, 0.26);
  shape(put(x, y, s, [[-1.6, -12.6], [1.6, -12.6], [0, -14.6]]), RED, 0.32);
  for (const m of [-1, 1]) for (const a of [-0.34, -0.06, 0.22]) line(poly(put(x, y, s, [[2.4, -11.6 + a * 1.6], [near(6.4, 0.7), -11.6 + a * 6]], m)), 0.2, C.ochre);
}

function crate(x, y, w, h) {
  shape([[x, y], [x + w, y], [x + w, y - h], [x, y - h]], C.wood, 0.3, 0.7);
  line(poly([[x + 0.3, y - 0.3], [x + w - 0.3, y - h + 0.3]]) + poly([[x, y - h * 0.5], [x + w, y - h * 0.5]]), 0.17);
}
function barrel(x, y, s = 1) {
  shape(put(x, y, s, [[-1, 0], [-1.35, -1.5], [-1, -3], [1, -3], [1.35, -1.5], [1, 0]]), C.clay, 0.28, 0.6);
  line(poly(put(x, y, s, [[-1.2, -0.8], [1.2, -0.8]])) + poly(put(x, y, s, [[-1.2, -2.2], [1.2, -2.2]])), 0.24);
}
function crane(x, y, s = 1) {
  ink(along(put(x, y, s, [[0, 0], [0, -9]]), 2), 0.8);
  ink(along(put(x, y, s, [[-2, -6.6], [7, -11]]), 2), 0.62);
  line(poly(put(x, y, s, [[0, -9], [6.6, -10.8], [6.6, -5.4]])) + poly(put(x, y, s, [[-1.6, 0], [0, -3], [1.6, 0]])), 0.2);
  crate(x + 5.2 * s, y - 3 * s, 2.7 * s, 2.3 * s);
}
function flag(x, y, h, color) {
  ink([[x, y], [x, y - h / 2], [x, y - h]], 0.42);
  const p = smooth(put(x, y - h, 1, [[0, 0], [2.2, 0.55], [4.6, -0.1], [4.4, 2.5], [2.2, 3], [0, 2.5]]), true);
  fill(p, color);
  line(p, 0.26);
}

// ---------------------------------------------------------------- chart

// Tint: loose washes over open water, so the sheet is not one flat colour
const blot = (x, y, rx, ry, lumps = 13, rough = 0.12) =>
  smooth(Array.from({ length: lumps }, (_, i) => {
    const a = (i / lumps) * Math.PI * 2;
    const k = near(1, rough);
    return [x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k];
  }), true);
for (const [x, y, rx, ry, o] of [[-236, -30, 215, 190, 0.7], [240, 10, 215, 200, 0.7], [0, 176, 260, 128, 0.55], [0, -250, 300, 150, 0.55]]) {
  fill(blot(x, y, rx, ry, 17, 0.04), 'url(#wash)', o);
  last = null; // each its own path: the gradient spans one wash
}

// The web of rhumb lines old sea charts were drawn on: sixteen points on a ring, winds in black, half winds in green, quarters in red
{
  const node = (i) => [Math.sin((i / 16) * Math.PI * 2) * 188, -Math.cos((i / 16) * Math.PI * 2) * 188];
  const webs = [[INK, ''], ['#3f7a4c', ''], [RED, '']];
  for (let i = 0; i < 16; i++)
    for (const [step, web] of [[8, 0], [6, 1], [7, 2], [5, 2], [4, 0]]) {
      if (step === 8 && i > 7) continue;
      const [a, b] = [node(i), node(i + step)];
      const [dx, dy] = [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2];
      webs[web][1] += poly([[a[0] - dx, a[1] - dy], [b[0] + dx, b[1] + dy]]);
    }
  for (const [color, d] of webs) line(d, 0.13, color, 0.3);
}

// Islands. The two north of the start lie behind the title logo unless the screen is tall: they only show when the picture
// is asked for as boot-chart.svg#tall (the first one) or #taller (both), see index.html.
const BEHIND_LOGO = { profile: 'a', achievements: 'b' };
const SWELL = 1.78; // drawn larger than they are, as on any chart worth stealing
const isles = ZONES.map((z) => ({ id: z.id, label: z.label, x: z.x - SPAWN.x, y: z.z - SPAWN.z, r: z.r * SWELL, radii: ISLAND_SHAPES[z.id].map((r) => r * SWELL) }));
const coast = (z, grow, wob = 0) =>
  Array.from({ length: SHAPE_SAMPLES / 2 }, (_, i) => {
    const a = (i / (SHAPE_SAMPLES / 2)) * Math.PI * 2;
    const r = near(z.radii[i * 2] + grow, wob);
    return [z.x + Math.cos(a) * r, z.y + Math.sin(a) * r * 0.86];
  });

const ground = (z) => {
  for (const [grow, wob, o] of [[11, 1.2, 0.16], [7, 0.8, 0.2], [3.4, 0.5, 0.26]]) fill(smooth(coast(z, grow, wob), true), C.sea, o);
  // Engraver's shading: level strokes running out from both shores
  const edge = coast(z, 0);
  let shore = '';
  for (let y = z.y - z.r; y < z.y + z.r; y += 0.95) {
    const xs = edge.flatMap((a, i) => {
      const b = edge[(i + 1) % edge.length];
      return a[1] <= y !== b[1] <= y ? [lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1]))] : [];
    });
    if (xs.length < 2) continue;
    const [l, r] = [Math.min(...xs), Math.max(...xs)];
    shore += poly([[l - 0.5, y], [l - near(3.2, 1.3), y]]) + poly([[r + 0.5, y], [r + near(3.2, 1.3), y]]);
  }
  line(shore, 0.15, C.blue, 0.8);
  fill(smooth(edge, true), C.sand);
  fill(smooth(coast(z, -2.6, 0.5), true), C.land);
  ink([...edge, edge[0]].map(([x, y]) => [near(x, 0.12), near(y, 0.12)]), 0.6);
};

const type = readFileSync(FONT);
const font = opentype.parse(type.buffer.slice(type.byteOffset, type.byteOffset + type.byteLength));
const on = (id, draw) => {
  const z = isles.find((i) => i.id === id);
  if (BEHIND_LOGO[id]) out.push((last = { open: BEHIND_LOGO[id] }));
  ground(z);
  zoom = { k: SWELL / 1.42, x: z.x, y: z.y };
  draw(z.x, z.y);
  zoom = { k: 1, x: 0, y: 0 };
  // The name, as the printer would have set it
  const low = Math.max(...coast(z, 0).map((p) => p[1]));
  const name = font.getPath(z.label, (z.x - font.getAdvanceWidth(z.label, 6.4) / 2) * 10, (low + 7.2) * 10, 64);
  add(`fill="${INK}" stroke="${PAPER}" stroke-width="13" paint-order="stroke"`, name.toPathData(0));
  if (BEHIND_LOGO[id]) out.push((last = { close: true }));
};
on('projects', (x, y) => {
  hill(x + 4.5, y - 1, 15, 13.5);
  hill(x - 5, y + 0.5, 12, 8.6);
  palm(x - 9.5, y + 5.5, 0.9, -1);
  house(x + 0.5, y + 7, 1);
  bush(x + 8.6, y + 5.4, 0.95);
  palm(x + 11.5, y + 7.5, 0.74, 1);
});
on('skills', (x, y) => {
  hill(x - 3, y - 2, 11, 7.6);
  crate(x + 2, y + 2.4, 3.3, 2.7);
  crate(x + 0.4, y + 5.6, 4, 3.4);
  crate(x + 4.6, y + 5.8, 3.3, 2.8);
  barrel(x - 2.2, y + 6, 0.95);
  palm(x - 6.6, y + 5.6, 0.92, -1);
});
on('profile', (x, y) => {
  bush(x - 8.4, y + 2.4, 1);
  gate(x, y + 4.4, 1.12);
  palm(x - 7.8, y + 6.6, 0.86, -1);
  palm(x + 8, y + 6, 0.9, 1);
});
on('achievements', (x, y) => {
  hill(x + 4, y + 0.6, 10, 7);
  meru(x - 2.6, y + 5, 0.86);
  palm(x + 6.6, y + 6, 0.8, 1);
});
on('career', (x, y) => {
  hill(x - 4.4, y - 1.4, 13, 7.4);
  house(x - 6.4, y + 5, 0.98);
  house(x - 0.6, y + 5.8, 0.92, C.blue);
  crane(x + 6, y + 6, 0.82);
});
on('contact', (x, y) => {
  bush(x - 5.4, y + 3.2, 0.95);
  lighthouse(x + 1.6, y + 3.6, 1.02);
  palm(x - 3.6, y + 6.4, 0.7, -1);
});
on('games', (x, y) => {
  hill(x + 3.4, y - 1, 12, 7);
  flag(x - 6.2, y + 5.4, 11, RED);
  flag(x + 0.4, y + 6.6, 8.6, C.ochre);
  palm(x + 8.2, y + 5.6, 0.86, 1);
});

// Compass rose
{
  const [x, y, R] = [-142, -84, 21];
  const tip = (a, r) => [x + Math.sin(a) * r, y - Math.cos(a) * r];
  const ring = (r) => smooth(Array.from({ length: 40 }, (_, i) => tip((i / 40) * Math.PI * 2, near(r, 0.05))), true);
  fill(ring(R * 0.8), PAPER);
  fill(ring(R * 0.8), C.ochre, 0.28);
  fill(ring(R * 0.56), PAPER);
  line(ring(R * 0.8) + ring(R * 0.76), 0.24);
  line(ring(R * 0.56), 0.2);
  for (let i = 1; i < 64; i += 2) line(poly([tip((i / 64) * Math.PI * 2, R * 0.76), tip((i / 64) * Math.PI * 2, R * (i % 4 === 1 ? 0.7 : 0.73))]), 0.16);
  const star = (turns, long, waist, dark, light) => {
    for (const k of turns) {
      const a = (k / 16) * Math.PI * 2;
      const [p, l, r] = [tip(a, long), tip(a - Math.PI / 8, waist), tip(a + Math.PI / 8, waist)];
      fill(poly([[x, y], p, l], true), dark);
      fill(poly([[x, y], p, r], true), light);
      line(poly([[x, y], l, p, r], true) + poly([[x, y], p]), 0.18);
    }
  };
  star([1, 3, 5, 7, 9, 11, 13, 15], R * 0.62, R * 0.2, C.stone, PAPER);
  star([2, 6, 10, 14], R * 0.86, R * 0.24, C.blue, '#cfe0dc');
  star([0, 4, 8, 12], R * 1.12, R * 0.26, RED, '#f1d9b8');
  // Fleur-de-lis over north
  const fy = y - R * 1.16;
  shape(put(x, fy, 1, [[0, -6.4], [1.2, -3.6], [0.55, -1.2], [-0.55, -1.2], [-1.2, -3.6]]), RED, 0.24);
  for (const m of [-1, 1]) {
    const curl = put(x, fy, 1, [[0.5, -1.2], [1.7, -2.7], [2.9, -3.3], [3.4, -2.3], [2.7, -1.7]], m);
    fill(stroke(curl, 0.95), RED);
    line(smooth(curl), 0.16);
  }
  ink(put(x, fy, 1, [[-1.8, -0.8], [0, -0.9], [1.8, -0.8]]), 0.5);
}

// The kraken, over its lair
{
  const [kx, ky] = [KRAKEN.x - SPAWN.x + 22, KRAKEN.z - SPAWN.z + 14];
  const arm = (x, y, dir, len, bend, curl, w) => {
    const N = 34;
    let [a, px, py] = [-Math.PI / 2 + dir * 0.1, x, y];
    const pts = [[px, py]];
    for (let i = 1; i <= N; i++) {
      a += (dir * (bend + curl * (i / N) ** 3)) / N;
      px += (Math.cos(a) * len) / N;
      py += (Math.sin(a) * len) / N;
      pts.push([px, py]);
    }
    const width = (t) => w * (1 - t) ** 0.8 + 0.35;
    const [l, r] = ribbon(pts, width);
    fill(band([l, r]), PAPER);
    fill(band([l, r]), C.kraken, 0.78);
    // Rings of shade on the back, suckers along the inside of the curl
    const [inner, outer] = dir > 0 ? [l, r] : [r, l];
    for (let i = 1; i < N - 3; i++) {
      const e = near(0.88, 0.16);
      line(poly([outer[i], [lerp(outer[i][0], pts[i][0], e), lerp(outer[i][1], pts[i][1], e) - 0.2]]), 0.15);
      const s = width(i / N) * 0.17;
      if (i % 2 && s > 0.16) {
        const [cx, cy] = [lerp(inner[i][0], pts[i][0], 0.42), lerp(inner[i][1], pts[i][1], 0.42)];
        const dot = smooth([0, 1, 2, 3, 4, 5].map((k) => [cx + Math.cos(k * 1.047) * s, cy + Math.sin(k * 1.047) * s]), true);
        fill(dot, '#f5dcc4');
        line(dot, 0.15);
      }
    }
    ink(l, 0.46);
    ink(r, 0.46);
  };
  for (const [rx, ry, o] of [[34, 9.5, 0.2], [27, 7, 0.26]]) fill(blot(kx, ky + 1, rx, ry, 16, 0.06), C.deep, o);
  arm(kx - 5, ky - 1, -1, 30, 0.5, 11, 4.6);
  arm(kx + 7, ky - 2, 1, 36, 0.2, 12, 5.2);
  arm(kx - 15, ky + 1, 1, 27, -0.5, 13, 4.4);
  arm(kx + 17, ky + 1, -1, 21, -0.7, 13, 3.8);
  arm(kx + 1, ky + 2, 1, 21, 0.7, 11, 4.6);
  for (let i = 0; i < 5; i++)
    for (let k = 0; k < 4; k++) {
      const a = near(0.1 + (k / 4) * 3, 0.2);
      ink([0, 1, 2, 3, 4].map((j) => [kx + Math.cos(a + j * 0.14) * (13 + i * 5), ky + 1.6 + Math.sin(a + j * 0.14) * (2.6 + i * 1.5)]), 0.32);
    }
}

// A sea dragon, cousin of the one on the bow of the ship
{
  const [dx, dy] = [-151, 58];
  const scales = (sides) => {
    fill(band(sides), PAPER);
    fill(band(sides), C.leaf, 0.82);
  };
  const arch = (x, w, h, thick) => {
    const pts = Array.from({ length: 17 }, (_, i) => [x - (w / 2) * Math.cos((i / 16) * Math.PI), dy - h * Math.sin((i / 16) * Math.PI)]);
    const sides = ribbon(pts, () => thick);
    const [back, belly] = sides[0][8][1] < sides[1][8][1] ? sides : [sides[1], sides[0]];
    for (let i = 3; i < 14; i += 2) shape([back[i - 1], back[i + 1], [back[i][0] - 0.9, back[i][1] - thick * 0.5]], RED, 0.2);
    scales(sides);
    for (let i = 0; i < 16; i++) line(poly([belly[i], [lerp(belly[i][0], pts[i][0], 1.5), lerp(belly[i][1], pts[i][1], 1.5)]]), 0.16);
    for (const s of sides) ink(s, 0.46);
  };
  arch(dx - 27, 9, 5.5, 2.1);
  arch(dx - 13, 14, 10, 3.4);
  arch(dx + 4, 16, 13, 4.3);
  const tail = put(dx, dy, 1, [[-36, 0], [-37, -4], [-40, -6.5]]);
  fill(stroke(tail, 1.5), C.leaf);
  ink(tail, 0.36);
  shape(put(dx, dy, 1, [[-40, -6.2], [-44.2, -6.4], [-42, -8], [-42.6, -11], [-39.4, -7.6]]), RED, 0.24);
  // Neck
  const neck = along(put(dx, dy, 1, [[21, 0], [18.4, -6], [18.2, -12], [21.4, -17.4], [25.6, -19.4]]), 1.8);
  const sides = ribbon(neck, (t) => lerp(5.4, 3.8, t));
  const [mane, front] = sides[0][5][0] < sides[1][5][0] ? sides : [sides[1], sides[0]];
  for (let i = 2; i < mane.length - 1; i += 2) shape([mane[i - 1], mane[i + 1], [mane[i][0] - 2, mane[i][1] - 1.1]], RED, 0.2);
  scales(sides);
  for (let i = 0; i < front.length - 1; i++) line(poly([front[i], [front[i][0] - 2.1, front[i][1] - 0.3]]), 0.17);
  for (const s of sides) ink(s, 0.46);
  // Head
  const head = (p) => put(dx + 24, dy - 20, 1, p);
  shape(head([[0.5, 3], [4, 3.4], [8.4, 3.2], [9, 2.2], [4.6, 1.6], [2.6, 0.4]]), C.leaf, 0.3, 0.82);
  fill(smooth(head([[2.4, 0.2], [5, 1.2], [8.6, 1.5], [8.6, 0.6], [5, 0.2]]), true), RED);
  const skull = smooth(head([[-1.6, 2.6], [-2.4, -0.6], [-0.6, -2.8], [2.2, -3], [4.4, -1.9], [7.2, -1.8], [9.4, -2.3], [10.3, -1], [9.6, 0.4], [6, 0.2], [3, 0.2], [1.6, 2.2]]), true);
  fill(skull, PAPER);
  fill(skull, C.leaf, 0.82);
  line(skull, 0.4);
  shape(head([[3.6, 0.3], [4.4, 0.3], [4.1, 1.4]]), null, 0.16);
  shape(head([[7.6, 0.4], [8.4, 0.4], [8.1, 1.5]]), null, 0.16);
  shape(head([[-1, -2.4], [-4.6, -5.6], [0.6, -3]]), C.ochre, 0.24);
  shape(head([[0.8, -2.9], [-1.2, -7], [2.4, -3]]), C.ochre, 0.24);
  const eye = smooth(head([[2, -1.7], [2.9, -2], [3.5, -1.4], [2.7, -0.9]]), true);
  fill(eye, PAPER);
  line(eye, 0.2);
  fill(smooth(head([[2.6, -1.7], [3.1, -1.6], [3, -1.1], [2.6, -1.2]]), true), INK);
  ink(head([[9.6, -1.2], [12, -2.6], [14, -1.6], [15.2, -2.8]]), 0.26);
  // Where it breaks the water
  for (const [x, w] of [[-36, 3], [-31.5, 3], [-22.4, 3.4], [-20, 3.4], [-6, 4], [-4, 4], [12, 4.4], [21, 5.4]])
    ink(put(dx + x, dy, 1, [[-w, 0.5], [-w * 0.4, -0.6], [w * 0.4, 0.5], [w, -0.3]]), 0.34);
}

// Jukung: the outrigger every Balinese fisherman sails
const jukung = (x, y, s, sail) => {
  const at = (p) => put(x, y, s, p);
  shape(at([[-1.6, -2], [7.4, -4.4], [0.6, -14.6]]), sail, 0.34, 0.85);
  for (const t of [0.25, 0.5, 0.75]) line(poly(at([[lerp(-1.6, 0.6, t), lerp(-2, -14.6, t)], [lerp(7.4, 0.6, t), lerp(-4.4, -14.6, t)]])), 0.3, PAPER);
  const hull = smooth(at([[-7.6, -2.6], [-5.6, -0.6], [0, 0.6], [5.6, -0.6], [8, -3], [5, -1.7], [0, -1.2], [-5, -1.7]]), true);
  fill(hull, C.blue);
  line(hull, 0.34);
  ink(at([[-5.4, 1.9], [0, 2.5], [5.6, 1.9]]), 0.55);
  line(poly(at([[-3, -1], [-3.6, 2.2]])) + poly(at([[3, -1], [3.4, 2.2]])), 0.24);
  ink(at([[-9, 3.4], [-5, 3], [-1, 3.7], [3, 3.1], [8, 3.6]]), 0.28);
};
jukung(148, 26, 1.05, C.clay);
jukung(171, 39, 0.72, C.ochre);
jukung(-34, 112, 0.9, C.ochre);
jukung(-166, -8, 0.8, C.clay);

// Scale of leagues, with the navigator's dividers standing on it
const leagues = (x, y) => {
  for (let i = 0; i < 6; i++) shape([[x + i * 7, y], [x + (i + 1) * 7, y], [x + (i + 1) * 7, y - 1.7], [x + i * 7, y - 1.7]], i % 2 ? null : INK, 0.22, 1);
  for (const m of [-1, 1]) {
    const leg = put(x + 21, y, 1, [[0.5, -19], [3.4, -11.5], [7, -2]], m);
    fill(stroke(leg, 1.5), C.ochre);
    line(smooth(leg.map(([a, b]) => [a - 0.42, b])) + smooth(leg.map(([a, b]) => [a + 0.42, b])), 0.2);
  }
  const knob = smooth([0, 1, 2, 3, 4, 5].map((k) => [x + 21 + Math.cos(k * 1.047) * 1.7, y - 20.4 + Math.sin(k * 1.047) * 1.7]), true);
  fill(knob, C.ochre);
  line(knob, 0.3);
};
leagues(142, 80);
leagues(14, 134);

// Small seas, wherever nothing else is drawn
{
  const taken = [...isles.map((z) => [z.x, z.y, z.r + 11]), [-142, -84, 31], [122, -100, 44], [-155, 48, 46], [152, 24, 20], [171, 37, 14], [-34, 108, 16], [-166, -14, 16], [163, 72, 27], [35, 126, 27], [0, 0, 15]];
  const seas = [];
  for (let i = 0; i < 2600 && seas.length < 92; i++) {
    const [x, y] = [VIEW.x + 8 + rand() * (VIEW.w - 16), VIEW.y + 8 + rand() * (VIEW.h - 16)];
    if ([...taken, ...seas].some(([a, b, r]) => Math.hypot(a - x, b - y) < r)) continue;
    if (x > -92 && x < 16 && y > -36 && y < 34) continue; // the course of the ship, and room for its mast
    seas.push([x, y, 21]);
    const m = rand() < 0.5 ? -1 : 1;
    for (const [from, to, dy, w] of [[-5.4, 4.6, 0, 0.34], [-2.6, 5.6, 1.5, 0.28], [-4, 0.8, 2.9, 0.24]])
      ink(put(x, y + dy, 1, Array.from({ length: 9 }, (_, i) => [near(lerp(from, to, i / 8), 0.12), Math.sin(i * 1.7 + dy) * 0.42]), m), w);
  }
}

// X marks the spot
fill(stroke([[-5, -4.6], [-1.6, -1.2], [1.4, 1.4], [5.4, 4.8]], 1.7), RED);
fill(stroke([[5.2, -5], [1.6, -1.4], [-1.8, 1.5], [-5.2, 5]], 1.9), RED);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(VIEW.x)} ${n(VIEW.y)} ${n(VIEW.w)} ${n(VIEW.h)}" stroke-linecap="round" stroke-linejoin="round"><radialGradient id="wash"><stop offset="0" stop-color="${C.sea}"/><stop offset=".45" stop-color="${C.sea}" stop-opacity=".62"/><stop offset="1" stop-color="${C.sea}" stop-opacity="0"/></radialGradient><style>.a,.b{display:none}#tall:target~.a,#taller:target~.a,#taller:target~.b{display:inline}</style><g id="tall"/><g id="taller"/>${out.map(({ look, d, open, close }) => (open ? `<g class="${open}">` : close ? '</g>' : `<path ${look} d="${d}"/>`)).join('')}</svg>\n`;
writeFileSync(OUT, svg);
console.log(`${OUT}: ${(svg.length / 1024).toFixed(0)} KB, ${out.length} paths`);
