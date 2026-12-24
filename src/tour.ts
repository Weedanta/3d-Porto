/**
 * First-visit button prompts, in the style of a co-op cooking game's tutorial: the game keeps running, and a bouncy
 * sticker pops up beside one HUD button at a time ("M · Map: see the whole sea"), with a pulsing ring on the button.
 * Using that button (its key, or a click/tap on it) ticks the prompt off with a "Nice!" and the next one pops in;
 * otherwise it moves on by itself after a few seconds. Prompts wait while the map or a panel is open. Esc stops them.
 */
import { anchorIcon, boltIcon, cannonIcon, flagIcon, fullIcon, logIcon, mapIcon, menuIcon, steerIcon, viewIcons } from './icons';

interface Hint {
  /** Element to point at; none = above the ship, bottom centre. */
  sel?: string;
  /** Keycaps shown on the sticker. */
  keys?: string[];
  /** Icon in place of keycaps (touch). */
  icon?: string;
  title: string;
  text: string;
  /** Key codes that complete the prompt. */
  codes?: string[];
}

const DRIVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

const DESK: Hint[] = [
  { keys: ['W', 'A', 'S', 'D'], title: 'Sail!', text: 'Steer your ship around the islands.', codes: DRIVE },
  { keys: ['F'], title: 'Fire!', text: 'Your ship has cannons. The red barrels had it coming.', codes: ['KeyF'] },
  { sel: '#btn-map', keys: ['M'], title: 'Map', text: 'See the whole sea and jump to any island.', codes: ['KeyM'] },
  { sel: '#btn-menu', icon: menuIcon, title: 'Menu', text: "Captain's log, views, time of day and photo mode." }, // small screens only
  { sel: '#btn-view', keys: ['V'], title: 'Change view', text: 'Follow the ship, look north or see it all from above.', codes: ['KeyV'] },
  { sel: '#btn-sound', icon: '♪', title: 'Music', text: 'Click to turn it on or off.' },
  { keys: ['Shift'], title: 'Full speed!', text: 'Hold it while sailing to go faster.', codes: ['ShiftLeft', 'ShiftRight'] },
  { sel: '#btn-log', keys: ['L'], title: "Captain's log", text: 'Hints for everything hidden out here.', codes: ['KeyL'] },
  { sel: '#nameplate', keys: ['E'], title: 'Treasures', text: 'Sail to a glowing buoy and press E to open it.', codes: ['KeyE'] },
  { sel: '#mission', icon: flagIcon, title: 'First stop', text: 'Follow the yellow arrow to my profile.' },
];

const TOUCH: Hint[] = [
  { sel: '.joy-base', icon: steerIcon, title: 'Sail!', text: 'Drag here to steer.' },
  { sel: '#btn-boost', icon: boltIcon, title: 'Full speed!', text: 'Hold to go faster.' },
  { sel: '#btn-fire', icon: cannonIcon, title: 'Fire!', text: 'Your ship has cannons. Aim at the red barrels.' },
  { sel: '#btn-full', icon: fullIcon, title: 'Full screen', text: 'Tap to sail sideways on the whole screen.' },
  { sel: '#minimap', icon: mapIcon, title: 'Map', text: 'Tap to see the whole sea.' },
  { sel: '#btn-menu', icon: menuIcon, title: 'Menu', text: "Captain's log, views, time of day and photo mode." }, // small screens only
  { sel: '#btn-view', icon: viewIcons.chase, title: 'Change view', text: 'Follow the ship or see it from above.' },
  { sel: '#btn-log', icon: logIcon, title: "Captain's log", text: 'Hints for everything hidden out here.' },
  { sel: '#btn-action', icon: anchorIcon, title: 'Open', text: 'Near a buoy? Tap to open it.' },
  { sel: '#mission', icon: flagIcon, title: 'First stop', text: 'Follow the yellow arrow to my profile.' },
];

const STAY = 6; // seconds a prompt waits before moving on by itself

export function runHints(touch: boolean): Promise<void> {
  const hints = (touch ? TOUCH : DESK).filter((h) => !h.sel || isShown(document.querySelector(h.sel)));
  const ring = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'hint-ring' }));
  const tag = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'hint-tag', role: 'status' }));
  tag.setAttribute('aria-live', 'polite');
  let i = -1;
  let left = STAY;
  let done = false;
  let raf = 0;
  let last = performance.now();
  let target: HTMLElement | null = null;

  return new Promise((resolve) => {
    const stop = () => {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', onKey);
      removeEventListener('pointerdown', onPointer, true);
      tag.classList.add('out');
      ring.remove();
      setTimeout(() => tag.remove(), 300);
      resolve();
    };
    const show = (n: number) => {
      if (n >= hints.length) return stop();
      i = n;
      done = false;
      left = STAY;
      const h = hints[i];
      target = h.sel ? document.querySelector<HTMLElement>(h.sel) : null;
      const badge = h.keys ? h.keys.map((k) => `<kbd class="${k.length > 1 ? 'wide' : ''}">${k}</kbd>`).join('') : `<span class="hint-icon">${h.icon ?? ''}</span>`;
      tag.innerHTML = `<div class="hint-badge">${badge}</div><div class="hint-words"><b>${h.title}</b><span>${h.text}</span></div>
        <span class="hint-count">${i + 1}/${hints.length}</span><i class="hint-time"><i></i></i>`;
      tag.className = 'hint-tag pop';
      ring.hidden = !target;
      place();
    };
    /** Ticks the prompt off with a little celebration, then the next one. */
    const complete = () => {
      if (done) return;
      done = true;
      tag.classList.add('nice');
      tag.querySelector('.hint-words b')!.textContent = 'Nice!';
      setTimeout(() => show(i + 1), 750);
    };
    function place() {
      const vw = innerWidth;
      const vh = innerHeight;
      const tw = tag.offsetWidth;
      const th = tag.offsetHeight;
      if (!target) {
        tag.dataset.side = 'none';
        // Beside the ship (right of it) so it never hides the ship; centred low on narrow screens.
        const wide = vw > tw * 2 + 200;
        tag.style.left = `${wide ? vw / 2 + 90 : (vw - tw) / 2}px`;
        tag.style.top = `${(wide ? vh * 0.7 : vh * 0.86) - th / 2}px`;
        return;
      }
      const r = target.getBoundingClientRect();
      const pad = 5;
      Object.assign(ring.style, {
        left: `${r.left - pad}px`,
        top: `${r.top - pad}px`,
        width: `${r.width + pad * 2}px`,
        height: `${r.height + pad * 2}px`,
        borderRadius: getComputedStyle(target).borderRadius.includes('50%') ? '50%' : '18px',
      });
      // Above the buttons in the lower half, or the sticker would cover the ones next to it.
      const below = r.top < vh / 2 && r.bottom + 18 + th < vh;
      const x = Math.min(vw - tw - 10, Math.max(10, r.left + r.width / 2 - tw / 2));
      tag.style.left = `${x}px`;
      tag.style.top = `${below ? r.bottom + 18 : r.top - 18 - th}px`;
      tag.dataset.side = below ? 'below' : 'above';
      tag.style.setProperty('--tail', `${Math.min(tw - 24, Math.max(24, r.left + r.width / 2 - x))}px`);
    }
    // Pauses while the map or a panel covers the screen; counts down otherwise.
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const covered = !document.getElementById('map')?.hidden || !document.getElementById('panel')?.hidden || !document.documentElement.classList.contains('sailing');
      tag.classList.toggle('away', covered);
      ring.classList.toggle('away', covered);
      if (covered || done) return;
      place();
      left -= dt;
      tag.querySelector<HTMLElement>('.hint-time > i')!.style.transform = `scaleX(${Math.max(0, left / STAY)})`;
      if (left <= 0) show(i + 1);
    };
    function onKey(e: KeyboardEvent) {
      if (e.repeat || (e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
      if (e.code === 'Escape' && !tag.classList.contains('away')) return stop();
      if (hints[i]?.codes?.includes(e.code)) complete();
    }
    function onPointer(e: PointerEvent) {
      if (target && target.contains(e.target as Node)) complete();
    }
    addEventListener('keydown', onKey);
    addEventListener('pointerdown', onPointer, true);
    tag.addEventListener('click', () => (done ? null : show(i + 1))); // tap the sticker to skip ahead
    show(0);
    raf = requestAnimationFrame(tick);
  });
}

function isShown(el: Element | null): el is HTMLElement {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}
