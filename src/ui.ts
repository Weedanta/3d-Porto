/**
 * DOM overlays: content panel, map / fast travel and the "press E" prompt.
 * Real HTML so the content is selectable, readable by screen readers and its links work.
 */
import { anchorIcon, closeIcon, downIcon, extIcon, flagIcon } from './icons';
import { content, ISLAND_SHAPES, RACE_IDS, RACES, SHAPE_SAMPLES, WORLD_RADIUS, ZONES, type Marker, type RaceId, type ZoneId } from './layout';

/** SVG path of every island outline, in a -WORLD_RADIUS..WORLD_RADIUS viewBox (the map matches the world). */
const islandPaths = () =>
  ZONES.map((z) => {
    const pts = ISLAND_SHAPES[z.id].map((r, i) => {
      const a = (i / SHAPE_SAMPLES) * Math.PI * 2;
      return `${(z.x + Math.cos(a) * r).toFixed(1)},${(z.z + Math.sin(a) * r).toFixed(1)}`;
    });
    return `<path class="map-beach" d="M${pts.join('L')}Z"/>`;
  }).join('');

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d: string) => (d.length === 4 ? d : `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`);
const range = (s: string, e?: string) => `${fmt(s)} – ${e ? fmt(e) : 'Present'}`;
const chips = (items: string[]) => (items.length ? `<ul class="chips">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
const ext = (url: string, label: string, cls = 'btn') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ${extIcon}</a>`;

function render(m: Marker): string {
  const c = content;
  switch (m.section) {
    case 'profile':
      return `<img class="portrait" src="/img/profile.webp" alt="${esc(c.profile.name)}" width="288" height="288" decoding="async" />
        <p class="kicker">About · ${esc(c.profile.location)}</p>
        <h2 id="panel-title">${esc(c.profile.headline)}</h2>
        <p class="lead">${esc(c.profile.role)}</p>
        ${c.profile.bio.map((p) => `<p>${esc(p)}</p>`).join('')}
        <h3>Education</h3>
        ${c.education.map((e) => `<p><b>${esc(e.school)}</b><br>${esc(e.program)} · ${range(e.start, e.end)}${e.gpa ? ` · GPA ${esc(e.gpa)}` : ''}</p>`).join('')}
        ${c.profile.easterEggs.map((t) => `<p class="muted">${esc(t)}</p>`).join('')}`;
    case 'experience': {
      const j = c.experience.find((x) => x.id === m.id)!;
      return `<p class="kicker">Career · ${range(j.start, j.end)}</p>
        <h2 id="panel-title">${esc(j.role)}</h2>
        <p class="lead">${esc(j.org)} · ${esc(j.location)}</p>
        <ul>${j.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>${chips(j.tech)}`;
    }
    case 'projects': {
      const p = c.projects.find((x) => x.id === m.id)!;
      return `<p class="kicker">Project${p.featured ? ' · Featured' : ''}</p>
        <h2 id="panel-title">${esc(p.title)}</h2>
        <p class="lead">${esc(p.summary)}</p>${chips(p.tech)}
        <div class="actions">${p.links.map((l) => ext(l.url, l.label)).join('')}</div>`;
    }
    case 'skills':
      return `<p class="kicker">Skill Cargo</p><h2 id="panel-title">Skills</h2>
        ${c.skills.map((g) => `<h3>${{ tools: 'Tools & languages', hard: 'Hard skills', soft: 'Soft skills', language: 'Spoken languages' }[g.group]}</h3>${chips(g.items)}`).join('')}`;
    case 'achievements':
      return `<p class="kicker">Treasure</p><h2 id="panel-title">Achievements</h2>
        <ul>${c.achievements.map((a) => `<li><b>${esc(a.title)}</b><br><span class="muted">${esc(a.issuer)}${a.year ? ` · ${a.year}` : ''}</span>${a.url ? ` · ${ext(a.url, 'Certificate', 'link')}` : ''}</li>`).join('')}</ul>
        <h3>GitHub</h3>
        <p class="stats"><span><b>${c.github.contributionsLastYear.toLocaleString('en')}</b> contributions last year</span><span><b>${c.github.longestStreak}</b>-day longest streak</span></p>`;
    case 'contact':
      return `<p class="kicker">Message in a bottle</p><h2 id="panel-title">Let's work together</h2>
        <p class="lead">Open to development, system analysis, or hybrid roles.</p>
        <div class="actions">
          <a class="btn primary" href="${esc(c.contact.cvUrl)}" target="_blank" rel="noopener" data-track="cv">Download CV ${downIcon}</a>
          <a class="btn" href="mailto:${esc(c.contact.email)}">Email</a>
          ${ext(c.contact.linkedin, 'LinkedIn')}${ext(c.contact.github, 'GitHub')}
        </div>`;
  }
}

export interface UIOptions {
  /** Number of markers, for the "treasures found" counter. */
  total: number;
  onClosePanel(): void;
  onTravel(zone: ZoneId): void;
  /** A race was picked at the race office: go to its start line. */
  onRace(id: RaceId): void;
  onMapToggle(open: boolean): void;
  /** The captain's portrait in the HUD was clicked: show the About panel. */
  onOpenProfile(): void;
}

export class UI {
  private panel: HTMLElement;
  private body: HTMLElement;
  private map: HTMLElement;
  private you: HTMLElement;
  private prompt: HTMLElement;
  private lastFocus: Element | null = null;
  private promptKey = '';
  enabled = false;
  openKey: string | null = null;
  mapOpen = false;

  private get total() {
    return this.opts.total;
  }

  constructor(hud: HTMLElement, private opts: UIOptions) {
    const pct = (v: number) => `${50 + (v / WORLD_RADIUS) * 50}%`;
    hud.insertAdjacentHTML(
      'beforeend',
      `<div id="nameplate">
         <button class="avatar" type="button" aria-label="Open Bagus Wedanta's profile">
           <img src="/img/profile-256.webp" alt="" width="48" height="48" decoding="async" />
         </button>
         <span class="np-text" aria-label="Treasures found">
           <b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v1H3z" fill="#e0553a"/><path d="M3 11h18v8H3z" fill="#b8482f"/><path d="M3 11h18v2H3z" fill="#ffd23f"/><rect x="10" y="10" width="4" height="5" rx="1" fill="#ffd23f" stroke="#17394a" stroke-width="1.2"/><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v9H3z" fill="none" stroke="#17394a" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="np-count">0</span><span class="np-total">/${this.total}</span></b>
           <small>treasures found</small><i class="np-bar"><i></i></i>
         </span>
       </div>
       <div id="corner">
         <button id="minimap" type="button" aria-label="Open the map (M)">
           <svg viewBox="${-WORLD_RADIUS} ${-WORLD_RADIUS} ${WORLD_RADIUS * 2} ${WORLD_RADIUS * 2}" aria-hidden="true">${islandPaths()}</svg>
           <i class="mm-boat" aria-hidden="true"></i><span class="mm-n" aria-hidden="true">N</span>
         </button>
         <nav id="topbar">
           <button id="btn-map" class="icon-btn" type="button" aria-haspopup="dialog" title="Map (M)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" fill="#f6e7c4" stroke="#17394a" stroke-width="2" stroke-linejoin="round"/><path d="M9 4v14M15 6v14" stroke="#17394a" stroke-width="2"/><path d="M5 12l2-1 2 2" stroke="#d8432f" stroke-width="1.6" fill="none"/></svg><kbd>M</kbd></button>
           <a id="btn-classic" class="icon-btn" href="https://baguswedanta.com" rel="noopener" title="Classic site" aria-label="Classic site"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10v18H5z" fill="#c98a4b" stroke="#17394a" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="1.3" fill="#17394a"/><path d="M15 12h6m-3-3 3 3-3 3" stroke="#17394a" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
         </nav>
       </div>
       <p id="prompt" aria-live="polite" hidden></p>
       <aside id="panel" role="dialog" aria-modal="true" aria-labelledby="panel-title" hidden>
         <button class="close" type="button" aria-label="Close">${closeIcon}</button>
         <div class="panel-body"></div>
       </aside>
       <div id="map" role="dialog" aria-modal="true" aria-label="Map and fast travel" hidden>
         <div class="map-card">
           <div class="map-head"><h2>Archipelago</h2><button class="close" type="button" aria-label="Close map">${closeIcon}</button></div>
           <div class="map-sea">
             <svg class="map-isles" viewBox="${-WORLD_RADIUS} ${-WORLD_RADIUS} ${WORLD_RADIUS * 2} ${WORLD_RADIUS * 2}" aria-hidden="true">${islandPaths()}</svg>
             ${ZONES.map((z) => `<button type="button" class="map-zone" data-zone="${z.id}" style="left:${pct(z.x)};top:${pct(z.z)}">${esc(z.label)}</button>`).join('')}
             <span class="map-you" aria-hidden="true"></span>
           </div>
           <p class="muted">Pick an island to sail there instantly.</p>
         </div>
       </div>`,
    );
    hud.querySelector('#nameplate .avatar')!.addEventListener('click', () => {
      if (this.enabled) this.opts.onOpenProfile();
    });
    this.panel = hud.querySelector('#panel')!;
    this.body = this.panel.querySelector('.panel-body')!;
    this.map = hud.querySelector('#map')!;
    this.you = hud.querySelector('.map-you')!;
    this.prompt = hud.querySelector('#prompt')!;

    this.panel.querySelector('.close')!.addEventListener('click', () => this.opts.onClosePanel());
    this.map.querySelector('.close')!.addEventListener('click', () => this.toggleMap(false));
    this.map.addEventListener('click', (e) => e.target === this.map && this.toggleMap(false));
    hud.querySelector('#btn-map')!.addEventListener('click', () => this.toggleMap(!this.mapOpen));
    hud.querySelector('#minimap')!.addEventListener('click', () => this.toggleMap(true));
    this.mmBoat = hud.querySelector('.mm-boat')!;
    this.renderExplored();
    this.map.querySelectorAll<HTMLButtonElement>('.map-zone').forEach((b) =>
      b.addEventListener('click', () => {
        this.toggleMap(false);
        this.opts.onTravel(b.dataset.zone as ZoneId);
      }),
    );
    // Race office panel: "Sail to start" buttons.
    this.body.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('[data-race]');
      if (b) this.opts.onRace(b.dataset.race as RaceId);
    });
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.repeat) return;
      if (e.code === 'Escape') {
        if (this.mapOpen) this.toggleMap(false);
        else if (this.openKey) this.opts.onClosePanel();
      } else if (e.code === 'KeyM' && !this.openKey) this.toggleMap(!this.mapOpen);
    });
  }

  openPanel(m: Marker) {
    this.markExplored(m.key);
    this.show(m.key, render(m));
  }

  /** The race office on the Mini-games island: pick one of the two courses. */
  openRaces(best: Partial<Record<RaceId, number | null>>) {
    const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
    this.show(
      'races',
      `<p class="kicker">Mini-games</p>
       <h2 id="panel-title">Race Office</h2>
       <p class="lead">Pick a course, sail through every gate in order, beat your best time.</p>
       ${RACE_IDS.map((id) => {
         const r = RACES[id];
         const b = best[id];
         return `<div class="race-card">
           <div><h3>${flagIcon} ${esc(r.name)}</h3>
             <p class="muted">${r.gates.length} gates · ${id === 'lap' ? 'around the Mini-games island' : 'a long tour through the archipelago'}</p>
             <p class="race-best">${b ? `Best ${time(b)}` : 'No time yet'}</p></div>
           <button type="button" class="race-go" data-race="${id}">Sail to start</button>
         </div>`;
       }).join('')}`,
    );
  }

  private show(key: string, html: string) {
    if (this.mapOpen) this.toggleMap(false);
    this.lastFocus = document.activeElement;
    this.openKey = key;
    this.body.innerHTML = html;
    this.body.scrollTop = 0;
    this.panel.hidden = false;
    this.panel.classList.remove('show');
    void this.panel.offsetWidth; // restart the slide-in transition
    this.panel.classList.add('show');
    this.panel.querySelector<HTMLElement>('.close')!.focus({ preventScroll: true });
  }

  closePanel() {
    if (!this.openKey) return;
    this.openKey = null;
    this.panel.classList.remove('show');
    this.panel.hidden = true;
    (this.lastFocus as HTMLElement | null)?.focus?.({ preventScroll: true });
  }

  toggleMap(open: boolean) {
    if (open === this.mapOpen) return;
    this.mapOpen = open;
    this.map.hidden = !open;
    if (open) this.map.querySelector<HTMLElement>('.map-zone')!.focus();
    this.opts.onMapToggle(open);
  }

  /** Markers the visitor has opened ("treasures found"), kept between visits. */
  private explored = new Set<string>(JSON.parse(localStorage.getItem('explored') || '[]') as string[]);
  private mmBoat!: HTMLElement;

  private renderExplored() {
    const n = this.explored.size;
    document.querySelector('#nameplate .np-count')!.textContent = String(n);
    (document.querySelector('#nameplate .np-bar > i') as HTMLElement).style.transform = `scaleX(${n / this.total})`;
  }

  private markExplored(key: string) {
    if (this.explored.has(key)) return;
    this.explored.add(key);
    localStorage.setItem('explored', JSON.stringify([...this.explored]));
    this.renderExplored();
    const plate = document.querySelector('#nameplate')!;
    plate.classList.remove('bump');
    void (plate as HTMLElement).offsetWidth;
    plate.classList.add('bump');
  }

  setBoatOnMap(x: number, z: number, heading = 0) {
    // Minimap: whole world, north up (the camera never rotates); the arrow points where the bow points.
    this.mmBoat.style.transform = `translate(${(x / WORLD_RADIUS) * 50}cqw, ${(z / WORLD_RADIUS) * 50}cqh) rotate(${-heading}rad)`;
    if (!this.mapOpen) return;
    this.you.style.left = `${50 + (x / WORLD_RADIUS) * 50}%`;
    this.you.style.top = `${50 + (z / WORLD_RADIUS) * 50}%`;
  }

  /** Shows "E Open · Kawal" (or "⚓ Kawal" on touch) while the boat is near a marker. */
  setPrompt(m: { key: string; title: string } | null) {
    const key = m?.key ?? '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.prompt.hidden = !m;
    document.documentElement.classList.toggle('near-marker', !!m);
    if (m) this.prompt.innerHTML = `<kbd class="desk">E</kbd><span class="touch">${anchorIcon}</span> ${esc(m.title)}`;
  }
}
