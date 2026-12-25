/**
 * The loading screen: a little ship sails a dashed course across the sea chart to the red X. How far it is, is how much has
 * loaded. Then the chart tears in two and the real ship lies in the very same spot.
 * Building the world keeps the page busy for up to a second at a time, so every leg is handed to the browser in one go
 * (transform and opacity only): the ship sails on while the page itself cannot draw.
 */

/** The course in chart units, 0, 0 being the X (scripts/make-boot-chart.mjs draws the chart around it). */
const COURSE: readonly (readonly [number, number])[] = [[-73, 6], [-61, 19], [-45, 20], [-32, 7], [-20, -6], [-9, -6], [0, 0]];
/** Milliseconds for the whole course at full sail, and how lazily the ship drifts on while the next part is loading. */
const FULL_SAIL = 1300;
const DRIFT = 2600;

export interface Leg { from: number; to: number; cap: number; sail: number }

/** The next leg: at full sail to `progress`, then drifting on ever slower, so the ship never lies still and never arrives early. */
export function planLeg(at: number, progress: number): Leg {
  const to = Math.max(at, Math.min(1, progress));
  return { from: at, to, cap: to + (1 - to) * 0.35, sail: Math.min(500, (to - at) * FULL_SAIL) };
}

/** How far along the course (0..1) the ship is, `ms` into a leg. */
export function legAt({ from, to, cap, sail }: Leg, ms: number): number {
  if (ms <= 0) return from;
  if (ms < sail) return from + (to - from) * (ms / sail);
  return to + (cap - to) * (1 - Math.exp(-(ms - sail) / DRIFT));
}

/** When a leg passes `s` (milliseconds), or null if it never gets there. */
export function legReaches({ from, to, cap, sail }: Leg, s: number): number | null {
  if (s <= from) return 0;
  if (s <= to) return ((s - from) / (to - from)) * sail;
  return s < cap ? sail - DRIFT * Math.log(1 - (s - to) / (cap - to)) : null;
}

/** The course as a smooth line: `at(0..1)` gives the point and the direction there in degrees. */
export function plotCourse() {
  const mark = (i: number) => COURSE[Math.max(0, Math.min(COURSE.length - 1, i))];
  const line: { x: number; y: number; d: number }[] = [];
  for (let i = 0; i < (COURSE.length - 1) * 24 + 1; i++) {
    const [k, t] = [Math.floor(i / 24), (i % 24) / 24];
    const spline = (axis: 0 | 1) => {
      const [a, b, c, d] = [mark(k - 1)[axis], mark(k)[axis], mark(k + 1)[axis], mark(k + 2)[axis]];
      return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
    };
    const [x, y, last] = [spline(0), spline(1), line[i - 1]];
    line.push({ x, y, d: last ? last.d + Math.hypot(x - last.x, y - last.y) : 0 });
  }
  const length = line[line.length - 1].d;
  const at = (s: number) => {
    const d = Math.max(0, Math.min(1, s)) * length;
    const i = Math.max(1, line.findIndex((p) => p.d >= d));
    const [a, b] = [line[i - 1], line[i]];
    const t = (d - a.d) / (b.d - a.d);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, turn: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
  };
  return { length, at };
}

export function createVoyage(boot: HTMLElement) {
  const ship = boot.querySelector<HTMLElement>('.boat')!;
  const sheet = boot.querySelector<HTMLElement>('.sheet')!;
  const course = plotCourse();
  const units = (v: number) => `calc(var(--u) * ${v.toFixed(2)})`;

  // The dashes, no two pressed down alike. The last one stops short of the X.
  const trail = sheet.querySelector<HTMLElement>('.course')!;
  const dashes: { el: HTMLElement; s: number; shown?: Animation }[] = [];
  for (let d = 1.5; d < course.length - 7; d += 4.3) {
    const s = d / course.length;
    const p = course.at(s);
    const uneven = Math.sin(d * 7.3);
    const el = document.createElement('i');
    el.style.transform = `translate(${units(p.x)}, ${units(p.y)}) rotate(${(p.turn + uneven * 4).toFixed(1)}deg) scaleX(${(1 + uneven * 0.14).toFixed(2)})`;
    trail.append(el);
    dashes.push({ el, s });
  }

  let leg = planLeg(0, 0);
  let since = performance.now();
  let sailing: Animation | undefined;

  /** Sets course for `progress` (0..1). */
  function to(progress: number) {
    const now = performance.now();
    leg = planLeg(legAt(leg, now - since), progress);
    since = now;

    const span = leg.sail + (leg.cap > leg.to ? DRIFT * 4 : 1);
    const HALF = 20; // steps for the stretch at full sail, and as many for the drift
    const frames = Array.from({ length: HALF * 2 + 1 }, (_, i) => {
      const ms = i <= HALF ? (leg.sail * i) / HALF : leg.sail + (span - leg.sail) * ((i - HALF) / HALF) ** 1.6;
      const p = course.at(legAt(leg, ms));
      return { offset: Math.min(1, ms / span), transform: `translate(${units(p.x)}, ${units(p.y)}) rotate(${(p.turn * 0.22).toFixed(1)}deg)` };
    });
    const next = ship.animate(frames, { duration: span, fill: 'both' });
    next.startTime = now; // not when the page gets round to drawing it: the leg has begun
    sailing?.cancel();
    sailing = next;

    for (const dash of dashes) {
      const at = legReaches(leg, dash.s);
      dash.shown?.cancel();
      dash.shown = undefined;
      if (at === 0) dash.el.style.opacity = '1';
      else if (at !== null) {
        dash.shown = dash.el.animate({ opacity: [0, 1] }, { delay: at, duration: 160, fill: 'both' });
        dash.shown.startTime = now;
      }
    }
  }

  /** Sails the rest of the way; resolves on the X. */
  async function land() {
    to(1);
    await new Promise((r) => setTimeout(r, leg.sail + 60));
  }

  /** Tears the chart in two along its middle fold, from the top down, and throws the halves aside. */
  async function tear() {
    ship.animate({ opacity: [1, 0] }, { duration: 320, delay: 120, fill: 'forwards' });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await sheet.animate({ opacity: [1, 0] }, { duration: 500, fill: 'forwards' }).finished;
      return sheet.remove();
    }

    // The dashes are part of the drawing from here on: as separate moving layers they would slow the tear down
    for (const dash of dashes) {
      dash.shown?.cancel();
      dash.el.style.opacity = '1';
    }

    // One ragged line down the middle, shared by both halves
    const STEPS = 64;
    let wander = 0;
    const seam = Array.from({ length: STEPS + 1 }, (_, i) => {
      wander = wander * 0.86 + (Math.random() - 0.5) * 9;
      return { x: wander + (Math.random() - 0.5) * 5, y: (i / STEPS) * 100, thin: 2 + Math.random() * 4, wide: 5 + Math.random() * 8 };
    });
    const line = (shift: (p: (typeof seam)[number]) => number) => seam.map((p) => `calc(50% + ${(p.x + shift(p)).toFixed(1)}px) ${p.y.toFixed(2)}%`);
    const other = sheet.cloneNode(true) as HTMLElement;
    sheet.before(other); // underneath, unseen until the first half is cut
    await other.querySelector('img')!.decode().catch(() => {});
    await Promise.all(
      ([[sheet, -1], [other, 1]] as const).map(([half, side]) => {
        const edge = side < 0 ? '0' : '100%';
        half.classList.add('torn', side < 0 ? 'left' : 'right');
        half.querySelector<HTMLElement>('.face')!.style.clipPath = `polygon(${edge} 0, ${line(() => 0).join(', ')}, ${edge} 100%)`;
        // Where paper tears, its white inside shows: more of it on one side than on the other
        const inside = line((p) => (side < 0 ? -p.thin : p.wide)).reverse();
        half.querySelector<HTMLElement>('.bare')!.style.clipPath = `polygon(${[...line(() => side), ...inside].join(', ')})`;
        return half.animate(
          [
            { transform: 'none', easing: 'cubic-bezier(.3, 0, .3, 1)' },
            { offset: 0.3, transform: `translateX(${side * 0.8}%) rotate(${side * 1.7}deg)`, easing: 'cubic-bezier(.55, 0, .75, .6)' },
            { transform: `translateX(${side * 68}%) rotate(${side * 15}deg)` },
          ],
          { duration: 1250, fill: 'forwards' },
        ).finished;
      }),
    );
    sheet.remove();
    other.remove();
  }

  return { to, land, tear };
}
