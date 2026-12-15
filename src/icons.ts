/**
 * Hand-made inline SVG icons (no emoji, no icon font). Each is sized 1em and coloured by CSS (`.ic`), so they
 * sit inside text like a glyph. Flat shapes with a dark outline, matching the HUD style.
 */
const svg = (body: string, cls = '') => `<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

const OUT = 'stroke="#17394a" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"';

/** Checkered race flag on a pole. */
export const flagIcon = svg(
  `<path d="M5 3v19" ${OUT} fill="none"/>
   <path d="M5.8 4h13.5l-2.2 4.2 2.2 4.3H5.8z" fill="#fff8ea" ${OUT}/>
   <path d="M5.8 4h3.4v2.1H5.8zM12.6 4h3.4v2.1h-3.4zM9.2 6.1h3.4v2.1H9.2zM16 6.1h2.2l-1.1 2.1H16zM5.8 8.2h3.4v2.1H5.8zM12.6 8.2h3.4v2.1h-3.4zM9.2 10.3h3.4v2.2H9.2zM16 10.3h1.1l1.1 2.2H16z" fill="#17394a"/>`,
);

/** Ship's anchor (interact). */
export const anchorIcon = svg(
  `<circle cx="12" cy="4.6" r="2" fill="none" stroke="currentColor" stroke-width="2"/>
   <path d="M12 6.6V20M7.5 10h9M4.5 13.5c.6 4 3.6 6.5 7.5 6.5s6.9-2.5 7.5-6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
   <path d="M3 14.5l1.5-2.5 2.2 2M21 14.5l-1.5-2.5-2.2 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
);

/** Lightning bolt (boost). */
export const boltIcon = svg(`<path d="M13.5 2 5 13.5h6L9.5 22 19 9.5h-6.2z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`);

/** Circular arrow (reset). */
export const resetIcon = svg(
  `<path d="M19 12a7 7 0 1 1-2.05-4.95" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
   <path d="M18.5 3.5v4.4h-4.4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
);

/** Close cross. */
export const closeIcon = svg(`<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`);

/** Arrow pointing up-right (external link), right, and down (download). */
export const extIcon = svg(`<path d="M8 16 16.5 7.5M9.5 7h7.5v7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);
export const rightIcon = svg(`<path d="M4.5 12h14M13 6.5l5.5 5.5-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);
export const downIcon = svg(`<path d="M12 4v13M6.5 11.5 12 17l5.5-5.5M5 20.5h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);

/** Big wave (sank past the edge of the map). */
export const stormIcon = svg(
  `<path d="M7 15a5 5 0 0 1-.6-10A6.5 6.5 0 0 1 18.6 7 4 4 0 0 1 18 15z" fill="#5d6873" ${OUT}/>
   <path d="M12 13l-2.5 5h3l-1.5 4 4.5-6h-3l1.5-3z" fill="#ffd23f" ${OUT}/>`,
);

export const waveIcon = svg(
  `<path d="M2 17c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2v4H2z" fill="#3cc6bf" ${OUT}/>
   <path d="M3 13c0-5 4-9 9-9 3 0 5 1.6 5 4 0 1.8-1.4 3-3 3-1.3 0-2.2-.8-2.2-2" fill="none" stroke="#1f8f8c" stroke-width="2.2" stroke-linecap="round"/>`,
);

/** Trophy (new record). */
export const trophyIcon = svg(
  `<path d="M7 3.5h10v5a5 5 0 0 1-10 0z" fill="#ffd23f" ${OUT}/>
   <path d="M7 5H4v1.5A3.5 3.5 0 0 0 7.5 10M17 5h3v1.5A3.5 3.5 0 0 1 16.5 10" fill="none" ${OUT}/>
   <path d="M12 13.5V17M8.5 20.5h7l-.8-3.5H9.3z" fill="#f2a13a" ${OUT}/>`,
);

/** Stopwatch (time out). */
export const watchIcon = svg(
  `<circle cx="12" cy="13.5" r="7.5" fill="#fff8ea" ${OUT}/>
   <path d="M12 13.5V9.5M10 3h4M12 3v3" fill="none" ${OUT}/>`,
);

/** Kraken tentacle curling out of the water. */
export const tentacleIcon = svg(
  `<path d="M7 21c-1-6 1-10 5-12.5 2.6-1.6 5-1.2 5.6.6.6 1.9-1 3.1-2.6 2.6-1.3-.4-1.2-2 .1-2.1" fill="none" stroke="#7a3e8f" stroke-width="3.4" stroke-linecap="round"/>
   <path d="M7 21c-1-6 1-10 5-12.5 2.6-1.6 5-1.2 5.6.6" fill="none" stroke="#c46ad8" stroke-width="1.4" stroke-linecap="round"/>
   <path d="M2 21.5c2 0 2-1.4 4-1.4s2 1.4 4 1.4 2-1.4 4-1.4 2 1.4 4 1.4 2-1.4 4-1.4" fill="none" stroke="#1f8f8c" stroke-width="1.8" stroke-linecap="round"/>`,
);

/** Draws the checkered flag on a 2D canvas (for 3D sprite labels), top-left at (x, y), height h. */
export function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, h: number) {
  const u = h / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(u, u);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(16, 60, 78, 0.9)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(5, 3);
  ctx.lineTo(5, 22);
  ctx.stroke();
  const cloth = new Path2D('M5.8 4h13.5l-2.2 4.2 2.2 4.3H5.8z');
  ctx.stroke(cloth);
  ctx.fillStyle = '#fff';
  ctx.fill(cloth);
  ctx.save();
  ctx.clip(cloth);
  ctx.fillStyle = '#17394a';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) ctx.fillRect(5.8 + i * 3.4, 4 + j * 2.13, 3.4, 2.13);
  ctx.restore();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(5, 3);
  ctx.lineTo(5, 22);
  ctx.stroke();
  ctx.restore();
}
