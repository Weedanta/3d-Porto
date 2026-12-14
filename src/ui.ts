/**
 * DOM overlays: content panel, map / fast travel and the "press E" prompt.
 * Real HTML so the content is selectable, readable by screen readers and its links work.
 */
import { content, ISLAND_SHAPES, SHAPE_SAMPLES, WORLD_RADIUS, ZONES, type Marker, type ZoneId } from './layout';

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
const ext = (url: string, label: string, cls = 'btn') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ↗</a>`;

function render(m: Marker): string {
  const c = content;
  switch (m.section) {
    case 'profile':
      return `<p class="kicker">About · ${esc(c.profile.location)}</p>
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
          <a class="btn primary" href="${esc(c.contact.cvUrl)}" target="_blank" rel="noopener" data-track="cv">Download CV ↓</a>
          <a class="btn" href="mailto:${esc(c.contact.email)}">Email</a>
          ${ext(c.contact.linkedin, 'LinkedIn')}${ext(c.contact.github, 'GitHub')}
        </div>`;
  }
}

export interface UIOptions {
  onClosePanel(): void;
  onTravel(zone: ZoneId): void;
  onMapToggle(open: boolean): void;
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

  constructor(hud: HTMLElement, private opts: UIOptions) {
    const pct = (v: number) => `${50 + (v / WORLD_RADIUS) * 50}%`;
    hud.insertAdjacentHTML(
      'beforeend',
      `<nav id="topbar">
         <button id="btn-map" type="button" aria-haspopup="dialog">Map <kbd>M</kbd></button>
         <a id="btn-classic" href="https://baguswedanta.com" rel="noopener">Classic site</a>
       </nav>
       <p id="prompt" aria-live="polite" hidden></p>
       <aside id="panel" role="dialog" aria-modal="true" aria-labelledby="panel-title" hidden>
         <button class="close" type="button" aria-label="Close">✕</button>
         <div class="panel-body"></div>
       </aside>
       <div id="map" role="dialog" aria-modal="true" aria-label="Map and fast travel" hidden>
         <div class="map-card">
           <div class="map-head"><h2>Archipelago</h2><button class="close" type="button" aria-label="Close map">✕</button></div>
           <div class="map-sea">
             <svg class="map-isles" viewBox="${-WORLD_RADIUS} ${-WORLD_RADIUS} ${WORLD_RADIUS * 2} ${WORLD_RADIUS * 2}" aria-hidden="true">${islandPaths()}</svg>
             ${ZONES.map((z) => `<button type="button" class="map-zone" data-zone="${z.id}" style="left:${pct(z.x)};top:${pct(z.z)}">${esc(z.label)}</button>`).join('')}
             <span class="map-you" aria-hidden="true"></span>
           </div>
           <p class="muted">Pick an island to sail there instantly.</p>
         </div>
       </div>`,
    );
    this.panel = hud.querySelector('#panel')!;
    this.body = this.panel.querySelector('.panel-body')!;
    this.map = hud.querySelector('#map')!;
    this.you = hud.querySelector('.map-you')!;
    this.prompt = hud.querySelector('#prompt')!;

    this.panel.querySelector('.close')!.addEventListener('click', () => this.opts.onClosePanel());
    this.map.querySelector('.close')!.addEventListener('click', () => this.toggleMap(false));
    this.map.addEventListener('click', (e) => e.target === this.map && this.toggleMap(false));
    hud.querySelector('#btn-map')!.addEventListener('click', () => this.toggleMap(!this.mapOpen));
    this.map.querySelectorAll<HTMLButtonElement>('.map-zone').forEach((b) =>
      b.addEventListener('click', () => {
        this.toggleMap(false);
        this.opts.onTravel(b.dataset.zone as ZoneId);
      }),
    );
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.repeat) return;
      if (e.code === 'Escape') {
        if (this.mapOpen) this.toggleMap(false);
        else if (this.openKey) this.opts.onClosePanel();
      } else if (e.code === 'KeyM' && !this.openKey) this.toggleMap(!this.mapOpen);
    });
  }

  openPanel(m: Marker) {
    if (this.mapOpen) this.toggleMap(false);
    this.lastFocus = document.activeElement;
    this.openKey = m.key;
    this.body.innerHTML = render(m);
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

  setBoatOnMap(x: number, z: number) {
    if (!this.mapOpen) return;
    this.you.style.left = `${50 + (x / WORLD_RADIUS) * 50}%`;
    this.you.style.top = `${50 + (z / WORLD_RADIUS) * 50}%`;
  }

  /** Shows "E Open · Kawal" (or "⚓ Kawal" on touch) while the boat is near a marker. */
  setPrompt(m: Marker | null) {
    const key = m?.key ?? '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.prompt.hidden = !m;
    document.documentElement.classList.toggle('near-marker', !!m);
    if (m) this.prompt.innerHTML = `<kbd class="desk">E</kbd><span class="touch">⚓</span> ${esc(m.title)}`;
  }
}
