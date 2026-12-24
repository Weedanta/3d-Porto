/**
 * Hand-made inline SVG icons (no emoji, no icon font). Each is sized 1em and coloured by CSS (`.ic`), so they
 * sit inside text like a glyph. Flat shapes with a dark outline, matching the HUD style.
 */
const svg = (body: string, cls = '') => `<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

const OUT = 'stroke="#3a2312" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"';

/** Checkered race flag on a pole. */
export const flagIcon = svg(
  `<path d="M5 3v19" ${OUT} fill="none"/>
   <path d="M5.8 4h13.5l-2.2 4.2 2.2 4.3H5.8z" fill="#fff8ea" ${OUT}/>
   <path d="M5.8 4h3.4v2.1H5.8zM12.6 4h3.4v2.1h-3.4zM9.2 6.1h3.4v2.1H9.2zM16 6.1h2.2l-1.1 2.1H16zM5.8 8.2h3.4v2.1H5.8zM12.6 8.2h3.4v2.1h-3.4zM9.2 10.3h3.4v2.2H9.2zM16 10.3h1.1l1.1 2.2H16z" fill="#3a2312"/>`,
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

/** View button: behind the ship, looking north, from above. */
export const viewIcons = {
  chase:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5v11M12 3.5c4 1.5 5.5 5 5 9.5h-10c-.5-4.5 1-8 5-9.5z" fill="#f6e7c4" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><path d="M5.5 14.5h13l-2.5 4h-8z" fill="#c98a4b" stroke="#3a2312" stroke-width="1.8" stroke-linejoin="round"/><path d="M3 21.5c2-1.5 4-1.5 6 0m6 0c2-1.5 4-1.5 6 0" fill="none" stroke="#1f8f8c" stroke-width="2" stroke-linecap="round"/></svg>',
  sail: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#f6e7c4" stroke="#3a2312" stroke-width="2"/><path d="M12 5l2.2 7H9.8z" fill="#d8432f" stroke="#3a2312" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 19l-2.2-7h4.4z" fill="#3a2312"/></svg>',
  chart:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="#f6e7c4" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="#3cc6bf" stroke="#3a2312" stroke-width="1.8"/></svg>',
};

/** Captain's log, camera, and the sky button (shows the time of day it skips to). */
export const logIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v17H7.5A2.5 2.5 0 0 0 5 21.5z" fill="#b8482f" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><path d="M5 21.5A2.5 2.5 0 0 1 7.5 19H19v3H7.5" fill="#fff8ea" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><path d="M12 6l1.3 2.9 3 .3-2.3 2 .7 3-2.7-1.6-2.7 1.6.7-3-2.3-2 3-.3z" fill="#ffd23f"/></svg>`;
export const mapIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" fill="#f6e7c4" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><path d="M9 4v14M15 6v14" stroke="#3a2312" stroke-width="2"/><path d="M5 12l2-1 2 2" stroke="#d8432f" stroke-width="1.6" fill="none"/></svg>`;
export const menuIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#3a2312" stroke-width="2.8" stroke-linecap="round"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/></svg>`;
const corners = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="#3a2312" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const fullIcon = corners('M4 9V5h5M15 5h5v4M20 15v4h-5M9 19H4v-4');
export const shrinkIcon = corners('M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5');
/** Four arrows (steer). */
export const steerIcon = corners('M12 3v18M3 12h18M9.5 5.5 12 3l2.5 2.5M9.5 18.5 12 21l2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5');
export const photoIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v11H3z" fill="#f6e7c4" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.8" fill="#3cc6bf" stroke="#3a2312" stroke-width="2"/></svg>`;
const rays = '<path d="M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8" stroke="#3a2312" stroke-width="2" stroke-linecap="round"/>';
const lowSun = (c: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16a7 7 0 0 1 14 0z" fill="${c}" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><path d="M2 16h20M5 20h14M12 3.5v3M4.2 7.2l2 2M19.8 7.2l-2 2" stroke="#3a2312" stroke-width="2" stroke-linecap="round"/></svg>`;
export const skyIcons = {
  day: `<svg viewBox="0 0 24 24" aria-hidden="true">${rays}<circle cx="12" cy="12" r="4.8" fill="#ffd23f" stroke="#3a2312" stroke-width="2"/></svg>`,
  sunset: lowSun('#f27a3a'),
  night: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 14.5A8.5 8.5 0 0 1 9.5 4.5a8.5 8.5 0 1 0 10 10z" fill="#ffe9a0" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><path d="M17 4v4M15 6h4" stroke="#3a2312" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  dawn: lowSun('#ffc04a'),
};

/** Cannon with its ball (fire button). */
export const cannonIcon = svg(
  // `--ic-gap` is the colour behind the icon: it cuts the wheel and the barrel's bands out of the gun.
  `<g transform="translate(.4 1.2) rotate(-24 10 11)" fill="currentColor">
     <circle cx=".9" cy="10.7" r="1.3"/><path d="M4.6 6.6C2.6 6.8 1.3 8.6 1.3 10.7s1.3 3.9 3.3 4.1l12.2-1v.9h2.6V6.7h-2.6v.9z"/>
     <path d="M7.4 6v9.2M13.2 6.6v8.2" stroke="var(--ic-gap, #fcfbf7)" stroke-width="1"/>
     <path d="M21.3 10.7h2.2M20.9 7.6l1.7-1.3M20.9 13.8l1.7 1.3" stroke="#ffd23f" stroke-width="1.6" stroke-linecap="round"/>
   </g>
   <circle cx="9.6" cy="17.7" r="5.4" fill="var(--ic-gap, #fcfbf7)"/><circle cx="9.6" cy="17.7" r="3.8" fill="none" stroke="currentColor" stroke-width="1.7"/>
   <path d="M9.6 14.2v7M6.1 17.7h7M7.1 15.2l5 5M12.1 15.2l-5 5" stroke="currentColor" stroke-width=".95"/><circle cx="9.6" cy="17.7" r="1.25" fill="currentColor"/>`,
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
