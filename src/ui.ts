/**
 * DOM overlays: content panel, map / fast travel and the "press E" prompt.
 * Real HTML so the content is selectable, readable by screen readers and its links work.
 */
import { chartSvg, compassSvg, isPlace, placeHint, POI_HINTS, ZONE_HINTS, zoneReach, type MapFeatures, type PoiId } from './chart';
import { DISCOVERIES, type CaptainLog } from './discoveries';
import { anchorIcon, cannonIcon, closeIcon, downIcon, extIcon, flagIcon, fullIcon, logIcon, mapIcon, menuIcon } from './icons';
import { layOutScraps, Parchment, treasureMap } from './parchment';
import { skillInventory } from './skills';
import { cleanName, fetchLeaderboard, leaderboardOnline, NAME_MAX, playerName, setPlayerName } from './leaderboard';
import { content, ISLAND_SHAPES, RACE_IDS, RACES, SHAPE_SAMPLES, WORLD_RADIUS, ZONES, RACE_BOARD, type Marker, type PlaceId, type RaceId, type ZoneId } from './layout';

/** SVG path of every island outline, in a -WORLD_RADIUS..WORLD_RADIUS viewBox (the map matches the world). */
const islandPaths = () =>
  ZONES.map((z) => {
    const pts = ISLAND_SHAPES[z.id].map((r, i) => {
      const a = (i / SHAPE_SAMPLES) * Math.PI * 2;
      return `${(z.x + Math.cos(a) * r).toFixed(1)},${(z.z + Math.sin(a) * r).toFixed(1)}`;
    });
    return `<path class="map-beach" d="M${pts.join('L')}Z"/>`;
  }).join('');

const chestIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v1H3z" fill="#e0553a"/><path d="M3 11h18v8H3z" fill="#b8482f"/><path d="M3 11h18v2H3z" fill="#ffd23f"/><rect x="10" y="10" width="4" height="5" rx="1" fill="#ffd23f" stroke="#3a2312" stroke-width="1.2"/><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v9H3z" fill="none" stroke="#3a2312" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const compassMini = `<svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M0-8L2.6 0L0 8L-2.6 0Z" fill="currentColor"/><path d="M0-8L2.6 0H-2.6Z" fill="#d8432f"/></svg>`;
const isleIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="17" rx="9" ry="3.5" fill="#f1dba6" stroke="#3a2312" stroke-width="1.5"/><path d="M12 16V8" stroke="#8a5a2b" stroke-width="2" stroke-linecap="round"/><path d="M12 8c-2-2.5-5-2.5-7-1 2.5 0 4.5.5 7 1zm0 0c2-2.5 5-2.5 7-1-2.5 0-4.5.5-7 1zm0 0c-1-3-.5-5 1.5-6.5C12 4 12 6 12 8z" fill="#3e9a4e" stroke="#3a2312" stroke-width="1" stroke-linejoin="round"/></svg>`;
const poiIcon: Record<PoiId, string> = {
  kraken: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20c0-6 2-14 7-14s7 8 7 14" fill="#7a4fb0" stroke="#3a2312" stroke-width="1.5"/><path d="M5 20c-2 0-3-2-2-3m16 3c2 0 3-2 2-3M9 20v2m6-2v2" fill="none" stroke="#3a2312" stroke-width="1.5" stroke-linecap="round"/><circle cx="9.5" cy="12" r="1.6" fill="#ffd23f"/><circle cx="14.5" cy="12" r="1.6" fill="#ffd23f"/></svg>`,
  monument: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="12" width="18" height="7" rx="1.5" fill="#9aa39a" stroke="#3a2312" stroke-width="1.5"/><path d="M6 12V7h3v5m3 0V5h3v7m3 0V8h-2" fill="none" stroke="#d8432f" stroke-width="2" stroke-linejoin="round"/></svg>`,
  office: flagIcon,
  edge: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 14q3-3 6 0t6 0 6 0 4 0M2 19q3-3 6 0t6 0 6 0 4 0" fill="none" stroke="#3a2312" stroke-width="2" stroke-linecap="round"/><path d="M12 3v7m0 0l-3-3m3 3l3-3" fill="none" stroke="#d8432f" stroke-width="2" stroke-linecap="round"/></svg>`,
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d: string) => (d.length === 4 ? d : `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`);
const range = (s: string, e?: string) => (e ? `${fmt(s)} to ${fmt(e)}` : `Since ${fmt(s)}`);
const chips = (items: string[]) => (items.length ? `<ul class="chips">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
const ext = (url: string, label: string, cls = 'btn') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ${extIcon}</a>`;

function render(m: Marker): string {
  const c = content;
  switch (m.section) {
    case 'profile':
      return `<img class="portrait" src="/img/profile.webp" alt="${esc(c.profile.name)}" width="288" height="288" decoding="async" />
        <h2 id="panel-title">${esc(c.profile.headline)}</h2>
        <p class="lead">${esc(c.profile.role)}, based in ${esc(c.profile.location)}</p>
        ${c.profile.bio.map((p) => `<p>${esc(p)}</p>`).join('')}
        <h3>Education</h3>
        ${c.education.map((e) => `<p><b>${esc(e.school)}</b><br>${esc(e.program)} · ${range(e.start, e.end)}${e.gpa ? ` · GPA ${esc(e.gpa)}` : ''}</p>`).join('')}
        ${c.profile.easterEggs.map((t) => `<p class="muted">${esc(t)}</p>`).join('')}`;
    case 'experience': {
      const j = c.experience.find((x) => x.id === m.id)!;
      return `<h2 id="panel-title">${esc(j.role)}</h2>
        <p class="lead">${esc(j.org)}, ${esc(j.location)}</p>
        <p class="muted">${range(j.start, j.end)}</p>
        ${j.description ? `<p>${esc(j.description)}</p>` : ''}
        <ul>${j.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>${chips(j.tech)}`;
    }
    case 'projects': {
      const p = c.projects.find((x) => x.id === m.id)!;
      return `<h2 id="panel-title">${esc(p.title)}</h2>
        <p class="lead">${esc(p.summary)}</p>
        ${p.description && p.description !== p.summary ? `<p>${esc(p.description)}</p>` : ''}
        ${p.highlights?.length ? `<ul>${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}${chips(p.tech)}
        <div class="actions">${p.links.map((l) => ext(l.url, l.label)).join('')}</div>`;
    }
    case 'skills':
      return `<h2 id="panel-title">Skills</h2>
        ${skillInventory(c.skills)}`;
    case 'achievements':
      return `<h2 id="panel-title">Achievements</h2>
        <ul>${c.achievements.map((a) => `<li><b>${esc(a.title)}</b><br><span class="muted">${esc(a.issuer)}${a.year ? ` · ${a.year}` : ''}</span>${a.url ? ` · ${ext(a.url, 'Certificate', 'link')}` : ''}</li>`).join('')}</ul>
        <h3>GitHub</h3>
        <p class="stats"><span><b>${c.github.contributionsLastYear.toLocaleString('en')}</b> contributions last year</span><span><b>${c.github.longestStreak}</b> days, longest streak</span></p>`;
    case 'contact':
      return `<h2 id="panel-title">Let's work together</h2>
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
  /** The captain's log button or L. */
  onOpenLog(): void;
  log: CaptainLog;
  /** Rocks, buoys and landmarks drawn on the big map. */
  map: MapFeatures;
}

export class UI {
  private panel: HTMLElement;
  /** The torn sheet behind the panel. */
  private paper: Parchment;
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
    layOutScraps();
    const pct = (v: number) => `${50 + (v / WORLD_RADIUS) * 50}%`;
    hud.insertAdjacentHTML(
      'beforeend',
      `<div id="nameplate">
         <button class="avatar" type="button" aria-label="Open Bagus Wedanta's profile">
           <img src="/img/profile-256.webp" alt="" width="48" height="48" decoding="async" />
         </button>
         <span class="np-text" aria-label="Treasures found">
           <b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v1H3z" fill="#e0553a"/><path d="M3 11h18v8H3z" fill="#b8482f"/><path d="M3 11h18v2H3z" fill="#ffd23f"/><rect x="10" y="10" width="4" height="5" rx="1" fill="#ffd23f" stroke="#3a2312" stroke-width="1.2"/><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v9H3z" fill="none" stroke="#3a2312" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="np-count">0</span><span class="np-total">/${this.total}</span></b>
           <small>treasures found</small><i class="np-bar"><i></i></i>
         </span>
       </div>
       <div id="corner">
         <button id="minimap" type="button" aria-label="Open the map (M)">
           <svg viewBox="${-WORLD_RADIUS} ${-WORLD_RADIUS} ${WORLD_RADIUS * 2} ${WORLD_RADIUS * 2}" aria-hidden="true">${islandPaths()}</svg>
           <i class="mm-boat" aria-hidden="true"></i><span class="mm-n" aria-hidden="true">N</span>
         </button>
         <div class="corner-btns">
           <button id="btn-menu" class="icon-btn" type="button" aria-expanded="false" aria-controls="topbar" aria-label="Menu">${menuIcon}</button>
           <button id="btn-full" class="icon-btn" type="button" aria-label="Full screen">${fullIcon}</button>
         </div>
         <nav id="topbar" aria-label="Game menu">
           <button id="btn-map" class="icon-btn" type="button" aria-haspopup="dialog" title="Map (M)" data-label="Map">${mapIcon}<kbd>M</kbd></button>
           <button id="btn-log" class="icon-btn" type="button" aria-haspopup="dialog" title="Captain's log (L)" data-label="Captain's log">${logIcon}<i class="ib-count" aria-hidden="true"></i><kbd>L</kbd></button>
           <a id="btn-classic" class="icon-btn" href="https://baguswedanta.com" rel="noopener" title="Classic site" aria-label="Classic site" data-label="Classic site"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10v18H5z" fill="#c98a4b" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="1.3" fill="#3a2312"/><path d="M15 12h6m-3-3 3 3-3 3" stroke="#3a2312" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
         </nav>
       </div>
       <div id="found" role="status" hidden></div>
       <p id="prompt" aria-live="polite" hidden></p>
       <aside id="panel" role="dialog" aria-modal="true" aria-labelledby="panel-title" hidden>
         <button class="close" type="button" aria-label="Close">${closeIcon}</button>
         <div class="panel-body" tabindex="0"></div>
       </aside>
       <div id="map" role="dialog" aria-modal="true" aria-label="Map and fast travel" hidden>
         <div class="map-card">
           <div class="map-head"><h2>Sea chart</h2><span class="map-found"></span><button class="close" type="button" aria-label="Close map">${closeIcon}</button></div>
           <div class="map-sea">
             ${chartSvg(opts.map)}
             ${ZONES.map((z) => `<button type="button" class="map-zone" data-zone="${z.id}" style="left:${pct(z.x)};top:${pct(z.z + zoneReach(z.id) + 1)}">${esc(z.label)}</button>`).join('')}
             <span class="map-you" aria-hidden="true"><svg viewBox="-7 -8 14 16"><path d="M0-7L5.5 6L0 3L-5.5 6Z"/></svg></span>
             ${compassSvg}
           </div>
           <div class="map-hint" aria-live="polite"></div>
         </div>
       </div>`,
    );
    hud.querySelector('#nameplate .avatar')!.addEventListener('click', () => {
      if (this.enabled) this.opts.onOpenProfile();
    });
    this.panel = hud.querySelector('#panel')!;
    this.body = this.panel.querySelector('.panel-body')!;
    this.paper = new Parchment(this.panel);
    this.map = hud.querySelector('#map')!;
    new Parchment(this.map.querySelector('.map-card')!).show('sea chart');
    this.you = hud.querySelector('.map-you')!;
    this.prompt = hud.querySelector('#prompt')!;

    this.panel.querySelector('.close')!.addEventListener('click', () => this.opts.onClosePanel());
    this.map.querySelector('.close')!.addEventListener('click', () => this.toggleMap(false));
    this.map.addEventListener('click', (e) => e.target === this.map && this.toggleMap(false));
    hud.querySelector('#btn-map')!.addEventListener('click', () => this.toggleMap(!this.mapOpen));
    hud.querySelector('#minimap')!.addEventListener('click', () => this.toggleMap(true));
    this.wireMenu(hud.querySelector('#corner')!);
    this.mmBoat = hud.querySelector('.mm-boat')!;
    this.found = hud.querySelector('#found')!;
    this.found.addEventListener('click', () => this.nextNote());
    hud.querySelector<HTMLElement>('#btn-log')!.addEventListener('click', () => this.enabled && this.opts.onOpenLog());
    this.renderLog();
    this.renderExplored();
    this.wireChart();
    // Race office panel: "Sail to start" buttons.
    this.body.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('[data-race]');
      if (b) return this.opts.onRace(b.dataset.race as RaceId);
      const tab = (e.target as Element).closest<HTMLButtonElement>('[data-lb]');
      if (tab) void this.loadBoard(tab.dataset.lb as RaceId);
    });
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.repeat || this.asking) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return; // typing a name
      if (e.code === 'Escape') {
        if (this.mapOpen) this.toggleMap(false);
        else if (this.openKey) this.opts.onClosePanel();
      } else if (e.code === 'KeyM' && !this.openKey) this.toggleMap(!this.mapOpen);
      else if (e.code === 'KeyL') {
        if (this.openKey === 'log') this.opts.onClosePanel();
        else if (!this.openKey) this.opts.onOpenLog();
      }
    });
  }

  openPanel(m: Marker) {
    this.markExplored(m.key);
    this.show(m.key, render(m), m);
  }

  /** The race office on the Mini-games island: pick one of the two courses. */
  openRaces(best: Partial<Record<RaceId, number | null>>) {
    const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
    this.show(
      'races',
      `<h2 id="panel-title">Race Office</h2>
       <p class="lead">Pick a course, sail through every gate in order, beat your best time.</p>
       ${RACE_IDS.map((id) => {
         const r = RACES[id];
         const b = best[id];
         return `<div class="race-card">
           <div><h3>${flagIcon} ${esc(r.name)}</h3>
             <p class="muted">${r.gates.length} gates · ${id === 'lap' ? 'around the Mini-games island' : 'a long tour through Banyuning'}</p>
             <p class="race-best">${b ? `Best ${time(b)}` : 'No time yet'}</p></div>
           <button type="button" class="race-go" data-race="${id}">Sail to start</button>
         </div>`;
       }).join('')}
       <section class="lb" aria-labelledby="lb-title">
         <h3 id="lb-title">Leaderboard</h3>
         <p class="muted">Set a new best time and you can add your name.</p>
         <div class="lb-tabs" role="tablist">${RACE_IDS.map((id) => `<button type="button" role="tab" data-lb="${id}" aria-selected="${id === this.lbCourse}">${esc(RACES[id].name)}</button>`).join('')}</div>
         <ol class="lb-list" aria-live="polite"></ol>
       </section>`,
      RACE_BOARD,
    );
    void this.loadBoard(this.lbCourse);
  }

  // ------------------------------------------------------------------ captain's log

  private found!: HTMLElement;
  private notes: { html: string; cls: string; seconds: number }[] = [];
  private noteTimer = 0;

  /** The captain's log: what has been found, hints for the rest, and every letter read so far. */
  openLog() {
    const { log } = this.opts;
    const letters = content.bottles.filter((b) => log.hasRead(b.id));
    const row = (d: (typeof DISCOVERIES)[number]) => {
      const got = log.has(d.id);
      return `<li class="${got ? 'got' : ''}"><span class="lg-mark" aria-hidden="true">${got ? '★' : '?'}</span><span><b>${got ? esc(d.title) : 'Not found yet'}</b><small>${esc(got ? d.text : d.hint)}</small></span></li>`;
    };
    this.show(
      'log',
      `<h2 id="panel-title">Captain's log</h2>
       <p class="lead">${log.count} of ${log.total} written down.${log.count < log.total ? ' The rest are out there somewhere.' : ' Nothing left to find. What a voyage.'}</p>
       <i class="lg-bar"><i style="transform:scaleX(${log.count / log.total})"></i></i>
       <ul class="lg-list">${DISCOVERIES.filter((d) => log.has(d.id)).map(row).join('')}${DISCOVERIES.filter((d) => !log.has(d.id)).map(row).join('')}</ul>
       <h3>Letters · ${letters.length}/${content.bottles.length}</h3>
       ${letters.length ? letters.map((b) => `<blockquote class="lg-letter">${esc(b.message)}</blockquote>`).join('') : '<p class="muted">Bottles drift between the islands and sparkle a little. Sail over one to read it.</p>'}`,
    );
  }

  /** Banner for something new in the log. Banners wait for each other. */
  announce(kicker: string, title: string, text: string) {
    this.note(`<span class="fd-star" aria-hidden="true">★</span><span class="fd-text"><em>${esc(kicker)}</em><b>${esc(title)}</b><small>${esc(text)}</small></span>`, 'discovery', 5);
  }

  /** A letter from a bottle. Sailing goes on while it is up. */
  letter(message: string, n: number) {
    this.note(`<span class="fd-text"><em>Letter ${n} of ${content.bottles.length}</em><q>${esc(message)}</q></span>`, 'letter', 8);
  }

  private note(html: string, cls: string, seconds: number) {
    this.renderLog();
    this.notes.push({ html, cls, seconds });
    if (this.found.hidden) this.nextNote();
  }

  private nextNote() {
    clearTimeout(this.noteTimer);
    const n = this.notes.shift();
    this.found.hidden = !n;
    if (!n) return;
    this.found.className = n.cls;
    this.found.innerHTML = n.html;
    this.found.classList.remove('show');
    void this.found.offsetWidth; // restart the entrance
    this.found.classList.add('show');
    this.noteTimer = window.setTimeout(() => this.nextNote(), n.seconds * 1000);
  }

  /** Count on the log button, and places on the maps. */
  private renderLog() {
    const { log } = this.opts;
    const badge = document.querySelector<HTMLElement>('#btn-log .ib-count')!;
    badge.textContent = String(log.count);
    badge.hidden = !log.count;
    document.querySelector('#btn-log')!.setAttribute('aria-label', `Captain's log, ${log.count} of ${log.total} found`);
    this.map.querySelectorAll<SVGElement>('.place').forEach((p) => p.classList.toggle('known', log.has(p.dataset.poi as PlaceId)));
  }

  private lbCourse: RaceId = 'lap';
  private lbToken = 0;

  /** Fills the race office leaderboard for one course (top 10 plus your own row). */
  private async loadBoard(course: RaceId) {
    this.lbCourse = course;
    const token = ++this.lbToken;
    const list = this.body.querySelector<HTMLElement>('.lb-list');
    if (!list) return;
    this.body.querySelectorAll<HTMLElement>('[data-lb]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.lb === course)));
    if (!leaderboardOnline) {
      list.innerHTML = '<li class="lb-empty">Leaderboard is offline. Your best times are still saved on this device.</li>';
      return;
    }
    list.innerHTML = '<li class="lb-empty">Loading times…</li>';
    try {
      const rows = await fetchLeaderboard(course);
      if (token !== this.lbToken || this.openKey !== 'races') return;
      const t = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}`;
      list.innerHTML = rows.length
        ? rows
            .map((r, i) => `${i > 0 && r.rank > rows[i - 1].rank + 1 ? '<li class="lb-gap" aria-hidden="true">⋯</li>' : ''}<li class="${r.me ? 'me' : ''}"><span class="lb-rank">${r.rank}</span><span class="lb-who">${esc(r.name)}${r.me ? ' <em>you</em>' : ''}</span><b>${t(r.time_ms)}</b></li>`)
            .join('')
        : '<li class="lb-empty">No times yet. Be the first!</li>';
    } catch {
      if (token === this.lbToken) list.innerHTML = '<li class="lb-empty">Could not reach the leaderboard. Try again later.</li>';
    }
  }

  /** True while the "add to leaderboard?" card is up. */
  asking = false;

  /**
   * After a race with a new best time: asks whether to put it on the leaderboard and under which name.
   * Resolves to the name, or null for "No thanks" / Esc.
   */
  askLeaderboard(course: string, time: string): Promise<string | null> {
    this.asking = true;
    const wrap = document.createElement('div');
    wrap.id = 'lb-ask';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'ask-title');
    wrap.innerHTML = `<form class="ask-card">
        <span class="ask-star" aria-hidden="true">★</span>
        <p class="ask-kicker">${esc(course)}</p>
        <h2 id="ask-title">New best!</h2>
        <b class="ask-time">${esc(time)}</b>
        <label for="ask-name">Put your name on the leaderboard?</label>
        <input id="ask-name" maxlength="${NAME_MAX}" autocomplete="nickname" placeholder="Your name" value="${esc(playerName())}" />
        <small class="ask-count"></small>
        <div class="ask-actions"><button type="button" class="ask-no">No thanks</button><button type="submit" class="ask-yes">Add me!</button></div>
      </form>`;
    document.body.append(wrap);
    new Parchment(wrap.querySelector<HTMLElement>('.ask-card')!).show(course);
    const input = wrap.querySelector<HTMLInputElement>('input')!;
    const yes = wrap.querySelector<HTMLButtonElement>('.ask-yes')!;
    const count = wrap.querySelector<HTMLElement>('.ask-count')!;
    const sync = () => {
      const n = Array.from(input.value).length;
      count.textContent = `${n}/${NAME_MAX}`;
      yes.disabled = !cleanName(input.value);
    };
    sync();
    setTimeout(() => input.focus({ preventScroll: true }), 350);
    input.addEventListener('input', sync);
    return new Promise((resolve) => {
      const done = (name: string | null) => {
        removeEventListener('keydown', onKey, true);
        this.asking = false;
        wrap.classList.add('out');
        setTimeout(() => wrap.remove(), 250);
        resolve(name);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.code === 'Escape') {
          e.stopImmediatePropagation();
          done(null);
        }
      };
      addEventListener('keydown', onKey, true);
      wrap.querySelector('.ask-no')!.addEventListener('click', () => done(null));
      wrap.querySelector('form')!.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = cleanName(input.value);
        if (!name) return;
        setPlayerName(name);
        done(name);
      });
    });
  }

  /** Refreshes the leaderboard if the race office is open (after a new time was sent). */
  refreshBoard(course: RaceId) {
    if (this.openKey === 'races') void this.loadBoard(course);
    else this.lbCourse = course;
  }

  /** `spot`: where this is, for the X on the chart at the end. */
  private show(key: string, html: string, spot?: { x: number; z: number }) {
    if (this.mapOpen) this.toggleMap(false);
    this.lastFocus = document.activeElement;
    this.openKey = key;
    this.body.innerHTML = `<div class="panel-text">${html}</div>${treasureMap(spot)}`;
    this.body.scrollTop = 0;
    this.panel.hidden = false;
    this.paper.show(key);
    this.panel.classList.remove('show');
    void this.panel.offsetWidth; // restart the slide-in transition
    this.panel.classList.add('show');
    this.body.focus({ preventScroll: true }); // so the arrow keys and Page Down scroll the sheet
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
    if (open) {
      this.renderChart();
      this.map.querySelector<HTMLElement>('.close')!.focus({ preventScroll: true });
      this.picked = null;
      this.hintKey = '-';
      this.showHint(null);
    }
    this.opts.onMapToggle(open);
  }

  /** Small screens: one button opens the list of the others. Those that only change the scene leave it open. */
  private wireMenu(corner: HTMLElement) {
    const btn = corner.querySelector<HTMLElement>('#btn-menu')!;
    const set = (open: boolean) => {
      corner.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
    };
    btn.addEventListener('click', () => set(!corner.classList.contains('open')));
    corner.addEventListener('click', (e) => (e.target as Element).closest('#minimap, #btn-map, #btn-log, #btn-photo, #btn-classic') && set(false));
    addEventListener('pointerdown', (e) => !corner.contains(e.target as Node) && set(false), true);
    addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || !corner.classList.contains('open')) return;
      set(false);
      btn.focus();
    });
  }

  // ------------------------------------------------------------------ sea chart

  private hintKey = '';
  /** On touch screens the first tap on an island only selects it; the hint box then offers "Sail here". */
  private picked: ZoneId | null = null;

  private wireChart() {
    const chart = this.map.querySelector('.map-sea')!;
    const noHover = matchMedia('(hover: none)').matches;
    const travel = (zone: ZoneId) => {
      this.toggleMap(false);
      this.opts.onTravel(zone);
    };
    const pick = (zone: ZoneId) => {
      if (noHover && this.picked !== zone) {
        this.picked = zone;
        this.showHint({ zone });
      } else travel(zone);
    };
    chart.addEventListener('click', (e) => {
      const t = e.target as Element;
      const zone = t.closest<HTMLElement | SVGElement>('[data-zone]')?.dataset.zone as ZoneId | undefined;
      if (zone && !t.closest('.buoy')) return pick(zone);
      const buoy = t.closest<SVGElement>('.buoy');
      if (buoy) return pick(buoy.dataset.zone as ZoneId);
      const poi = t.closest<SVGElement>('.poi')?.dataset.poi as PoiId | PlaceId | undefined;
      this.picked = null;
      this.showHint(poi ? { poi } : null);
    });
    const hover = (e: Event) => {
      const t = e.target as Element;
      const buoy = t.closest<SVGElement>('.buoy');
      const zone = (buoy ?? t.closest<HTMLElement | SVGElement>('[data-zone]'))?.dataset.zone as ZoneId | undefined;
      const poi = t.closest<SVGElement>('.poi')?.dataset.poi as PoiId | PlaceId | undefined;
      if (zone) this.showHint({ zone, buoy: buoy?.dataset.key });
      else if (poi) this.showHint({ poi });
      else if (!this.picked) this.showHint(null);
    };
    chart.addEventListener('pointerover', hover);
    chart.addEventListener('focusin', hover);
    chart.addEventListener('pointerleave', () => !this.picked && this.showHint(null));
    this.map.querySelector('.map-hint')!.addEventListener('click', (e) => {
      const go = (e.target as Element).closest<HTMLElement>('[data-go]');
      if (go) travel(go.dataset.go as ZoneId);
    });
  }

  /** Paints which buoys have been opened, and the overall count. */
  private renderChart() {
    this.map.querySelectorAll<SVGElement>('.buoy').forEach((b) => b.classList.toggle('found', this.explored.has(b.dataset.key!)));
    this.map.querySelector('.map-found')!.innerHTML = `${chestIcon}<b>${this.explored.size}</b>/${this.total}`;
  }

  private showHint(h: { zone: ZoneId; buoy?: string } | { poi: PoiId | PlaceId } | null) {
    const key = !h ? '' : 'poi' in h ? `poi:${h.poi}` : `${h.zone}:${h.buoy ?? ''}:${this.picked === h.zone}`;
    if (key === this.hintKey) return;
    this.hintKey = key;
    const box = this.map.querySelector<HTMLElement>('.map-hint')!;
    const zone = h && 'zone' in h ? h.zone : null;
    this.map.querySelectorAll<Element>('[data-zone]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.zone === zone));
    this.map.querySelector('.map-chart')!.classList.toggle('routes-on', zone === 'games' || (!!h && 'poi' in h && h.poi === 'office'));
    if (!h) {
      const left = this.total - this.explored.size;
      box.className = 'map-hint';
      box.innerHTML = `<span class="mh-icon">${compassMini}</span><span class="mh-text"><b>Where to, captain?</b><small>${
        left ? `${left} treasures still out there. Pick an island to sail there.` : 'Every treasure found. Nice sailing!'
      }</small></span>`;
      return;
    }
    if ('poi' in h) {
      const known = isPlace(h.poi) && this.opts.log.has(h.poi);
      const p = isPlace(h.poi) ? placeHint(h.poi, known) : POI_HINTS[h.poi];
      box.className = `map-hint poi-${h.poi}`;
      box.innerHTML = `<span class="mh-icon">${isPlace(h.poi) ? (known ? logIcon : '<b class="mh-q">?</b>') : poiIcon[h.poi]}</span><span class="mh-text"><b>${p.title}</b><small>${p.text}</small></span>`;
      return;
    }
    const z = ZONES.find((q) => q.id === h.zone)!;
    const ms = this.opts.map.markers.filter((m) => m.zone === h.zone);
    const found = ms.filter((m) => this.explored.has(m.key)).length;
    const buoy = h.buoy ? ms.find((m) => m.key === h.buoy) : undefined;
    const pips = ms
      .slice(0, 24)
      .map((m) => `<i class="${this.explored.has(m.key) ? 'got' : ''}" style="--c:${m.color}"></i>`)
      .join('');
    const line = buoy
      ? `${esc(buoy.title)} · ${this.explored.has(buoy.key) ? 'already opened' : 'not opened yet'}`
      : ZONE_HINTS[h.zone];
    const go = this.picked === h.zone ? `<button type="button" class="mh-go" data-go="${h.zone}">Sail here</button>` : '';
    box.className = 'map-hint';
    box.innerHTML = `<span class="mh-icon" style="--c:${ms[0]?.color ?? '#f2a13a'}">${isleIcon}</span>
      <span class="mh-text"><b>${esc(z.label)}<em>${found}/${ms.length} found</em></b><small>${line}</small><span class="mh-pips">${pips}</span></span>${go}`;
  }

  /** Markers the visitor has opened ("treasures found"), kept between visits. */
  private explored = new Set<string>(JSON.parse(localStorage.getItem('explored') || '[]') as string[]);
  private mmBoat!: HTMLElement;

  /** Every treasure (buoy) has been opened: the captain earns the crown. */
  get allFound() {
    return this.explored.size >= this.total;
  }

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
    this.you.style.transform = `rotate(${-heading}rad)`;
  }

  /** Shows "E Open · Kawal" (or "⚓ Kawal" on touch) while the boat is near a marker. */
  setPrompt(m: { key: string; title: string; fire?: boolean } | null) {
    const key = m?.key ?? '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.prompt.hidden = !m;
    this.prompt.classList.toggle('teach', !!m?.fire);
    document.documentElement.classList.toggle('near-marker', !!m && !m.fire);
    if (m) this.prompt.innerHTML = `<kbd class="desk">${m.fire ? 'F' : 'E'}</kbd><span class="touch">${m.fire ? cannonIcon : anchorIcon}</span> ${esc(m.title)}`;
  }
}
