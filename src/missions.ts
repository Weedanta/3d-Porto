/**
 * Missions: a short guided route that takes a new visitor from the start to my profile, then around the other
 * islands. A small card under the nameplate shows where to go next; the guide arrow (game.ts) points the way.
 * Progress is kept between visits.
 */
import { RACE_BOARD, ZONES, type Marker, type ZoneId } from './layout';

export type MissionMode = 'tutorial' | 'play';

/** What the missions look at every frame (game.ts fills it). */
export interface MissionCtx {
  /** Key of the open panel ('profile', 'projects/kawal', 'races', ...). */
  openKey: string | null;
}

export interface Mission {
  id: string;
  title: string;
  /** Where it is, e.g. "About". */
  place: string;
  target: { x: number; z: number };
  done: (c: MissionCtx) => boolean;
}

const zoneLabel = (id: ZoneId) => ZONES.find((z) => z.id === id)!.label;

export function buildMissions(markers: readonly Marker[]): Mission[] {
  const at = (pred: (m: Marker) => boolean) => {
    const m = markers.find(pred);
    return m ? { x: m.x, z: m.z } : { x: 0, z: 0 };
  };
  const profile = at((m) => m.key === 'profile');
  // The project buoy nearest the About island: the natural next stop.
  const project = markers
    .filter((m) => m.section === 'projects')
    .reduce((a, b) => (Math.hypot(b.x - profile.x, b.z - profile.z) < Math.hypot(a.x - profile.x, a.z - profile.z) ? b : a));
  const open = (pred: (k: string) => boolean) => (c: MissionCtx) => !!c.openKey && pred(c.openKey);

  return [
    { id: 'profile', title: 'Visit my profile', place: zoneLabel('profile'), target: profile, done: open((k) => k === 'profile') },
    { id: 'projects', title: 'Open a project', place: zoneLabel('projects'), target: { x: project.x, z: project.z }, done: open((k) => k.startsWith('projects/')) },
    { id: 'skills', title: 'Check my skills', place: zoneLabel('skills'), target: at((m) => m.key === 'skills'), done: open((k) => k === 'skills') },
    { id: 'career', title: "See where I've worked", place: zoneLabel('career'), target: at((m) => m.section === 'experience'), done: open((k) => k.startsWith('experience/')) },
    { id: 'races', title: 'Try a race', place: 'Race Office', target: { x: RACE_BOARD.x, z: RACE_BOARD.z }, done: open((k) => k === 'races') },
    { id: 'contact', title: 'Say hi', place: zoneLabel('contact'), target: at((m) => m.key === 'contact'), done: open((k) => k === 'contact') },
  ];
}

/** Screen angle (radians, 0 = up/north, clockwise) from (x, z) to (tx, tz). `view` is how far the camera is turned. */
export const bearing = (x: number, z: number, tx: number, tz: number, view = 0) => Math.atan2(tx - x, -(tz - z)) + view;

const flag = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4" stroke="#17394a" stroke-width="2.2" stroke-linecap="round"/><path d="M5 4h12l-2.5 4L17 12H5z" fill="#d8432f" stroke="#17394a" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const arrow = `<svg class="ms-arrow" viewBox="-6 -6 12 12" aria-hidden="true"><path d="M0-5L4 4L0 2L-4 4Z" fill="currentColor"/></svg>`;

export class Missions {
  private el: HTMLElement;
  private i = 0;
  private open = true;
  private shown = -1;
  private sub = '';

  constructor(
    hud: HTMLElement,
    private list: Mission[],
    private isTouch: () => boolean,
  ) {
    this.el = hud.appendChild(Object.assign(document.createElement('button'), { id: 'mission', type: 'button', hidden: true }));
    this.el.addEventListener('click', () => {
      this.open = !this.open;
      this.el.classList.toggle('folded', !this.open);
      this.el.setAttribute('aria-expanded', String(this.open));
      this.el.blur();
    });
  }

  /** Shows the card. Folded for returning visitors who did not pick the tutorial. */
  start(mode: MissionMode) {
    this.i = Math.min(this.list.length, Number(localStorage.getItem('banyuning:missions')) || 0);
    this.open = mode === 'tutorial' || this.i === 0;
    this.el.classList.toggle('folded', !this.open);
    this.el.setAttribute('aria-expanded', String(this.open));
    this.el.hidden = this.i >= this.list.length;
  }

  get current(): Mission | null {
    return this.list[this.i] ?? null;
  }

  /** Where the guide arrow should point, or null. */
  get target() {
    return this.open && !this.el.hidden ? (this.current?.target ?? null) : null;
  }

  /** Advances on completion. Returns the finished mission, 'all' after the last one, else null. */
  update(c: MissionCtx, boat: { x: number; z: number }, view = 0): string | null {
    const m = this.current;
    if (!m || this.el.hidden) return null;
    let event: string | null = null;
    if (m.done(c)) {
      this.i++;
      localStorage.setItem('banyuning:missions', String(this.i));
      event = this.i >= this.list.length ? 'all' : m.title;
    }
    this.render(boat, view);
    return event;
  }

  private render(boat: { x: number; z: number }, view: number) {
    const m = this.current;
    if (this.shown !== this.i) {
      this.shown = this.i;
      this.sub = '';
      this.el.innerHTML = m
        ? `${flag}<span class="ms-main"><b>${m.title}</b><small></small></span><span class="ms-count">${this.i + 1}/${this.list.length}</span>`
        : `${flag}<span class="ms-main"><b>All done. Thanks for sailing by!</b></span>`;
      this.el.setAttribute('aria-label', m ? `Next: ${m.title}, at ${m.place}` : 'All missions done');
      if (!m) setTimeout(() => (this.el.hidden = true), 6000);
    }
    if (!m) return;
    // The second line changes as you sail: update it in place.
    const d = Math.hypot(m.target.x - boat.x, m.target.z - boat.z);
    const sub = d < 12 ? (this.isTouch() ? 'Tap ⚓ to open it' : 'Press E to open it') : `${m.place} · ${Math.round(d / 5) * 5} m`;
    const small = this.el.querySelector('small')!;
    if (sub !== this.sub) {
      this.sub = sub;
      small.innerHTML = d < 12 ? sub : `${arrow}${sub}`;
    }
    const a = small.querySelector<SVGElement>('.ms-arrow');
    if (a) a.style.transform = `rotate(${bearing(boat.x, boat.z, m.target.x, m.target.z, view)}rad)`;
  }
}
