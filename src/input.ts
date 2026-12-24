import { anchorIcon, boltIcon, cannonIcon, resetIcon } from './icons';
import { joystickToChase, joystickToControls, prefersTouchUI, type Controls } from './sim';

const UP = new Set(['KeyW', 'ArrowUp']);
const DOWN = new Set(['KeyS', 'ArrowDown']);
const LEFT = new Set(['KeyA', 'ArrowLeft']);
const RIGHT = new Set(['KeyD', 'ArrowRight']);
const BOOST = new Set(['ShiftLeft', 'ShiftRight']);
const DRIVE = new Set([...UP, ...DOWN, ...LEFT, ...RIGHT]);
const PREVENT = new Set([...DRIVE, 'Space']);

const JOY_RADIUS = 56; // px the knob can travel

/** Pointer capture keeps a drag alive when the thumb leaves the element; it can throw for stale pointers. */
function capture(el: Element, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* the drag still works without capture */
  }
}

export function detectTouchUI(): boolean {
  return prefersTouchUI({
    coarse: matchMedia('(pointer: coarse)').matches,
    fine: matchMedia('(any-pointer: fine)').matches,
    maxTouchPoints: navigator.maxTouchPoints || 0,
  });
}

/**
 * Keyboard on desktop, virtual joystick + buttons on phones/tablets.
 * The last input used decides which hints/controls are shown (html.touch-ui).
 */
export class Input {
  onReset?: () => void;
  onAction?: () => void;
  onFire?: () => void;
  enabled = false;

  private keys = new Set<string>();
  private joy = { x: 0, y: 0, id: -1 };
  private boostHeld = false;
  private touchUI = false;

  private base: HTMLElement;
  private knob: HTMLElement;

  constructor(root: HTMLElement) {
    this.setTouchUI(detectTouchUI());

    root.insertAdjacentHTML(
      'beforeend',
      `<div id="joy-zone" aria-hidden="true"><div class="joy-base"><div class="joy-knob"></div></div></div>
       <div id="touch-buttons">
         <button id="btn-fire" class="touch-btn" aria-label="Fire the cannons">${cannonIcon}<small>Fire</small></button>
         <button id="btn-action" class="touch-btn" aria-label="Interact">${anchorIcon}<small>Open</small></button>
         <button id="btn-boost" class="touch-btn" aria-label="Boost">${boltIcon}<small>Boost</small></button>
       </div>
       <button id="btn-reset" class="touch-btn small" aria-label="Reset boat">${resetIcon}</button>`,
    );
    this.base = root.querySelector<HTMLElement>('.joy-base')!;
    this.knob = root.querySelector<HTMLElement>('.joy-knob')!;

    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => document.hidden && this.clear());
    // Any finger on the screen switches to the touch UI (hybrid tablets/laptops).
    addEventListener('pointerdown', (e) => e.pointerType === 'touch' && this.setTouchUI(true), { capture: true });

    this.bindJoystick(root.querySelector<HTMLElement>('#joy-zone')!);
    this.bindHold(root.querySelector('#btn-boost')!, (v) => (this.boostHeld = v));
    this.bindTap(root.querySelector('#btn-action')!, () => this.onAction?.());
    this.bindTap(root.querySelector('#btn-fire')!, () => this.onFire?.());
    this.bindTap(root.querySelector('#btn-reset')!, () => this.onReset?.());
  }

  /**
   * Controls for this physics step. The joystick is absolute on screen, so it needs the ship's heading as seen by the
   * camera; null means the view turns with the ship.
   */
  controls(heading: number | null): Controls {
    if (!this.enabled) return { throttle: 0, steer: 0, boost: false };
    const boost = this.boostHeld || [...BOOST].some((k) => this.keys.has(k));
    if (this.joy.id !== -1) return heading === null ? joystickToChase(this.joy.x, this.joy.y, boost) : joystickToControls(this.joy.x, this.joy.y, heading, boost);
    const has = (set: Set<string>) => [...set].some((k) => this.keys.has(k));
    return {
      throttle: (has(UP) ? 1 : 0) - (has(DOWN) ? 1 : 0),
      steer: (has(LEFT) ? 1 : 0) - (has(RIGHT) ? 1 : 0),
      boost,
    };
  }

  isTouchUI() {
    return this.touchUI;
  }

  private setTouchUI(v: boolean) {
    this.touchUI = v;
    document.documentElement.classList.toggle('touch-ui', v);
  }

  private clear() {
    this.keys.clear();
    this.boostHeld = false;
    this.releaseJoystick();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return; // typing a name, not sailing
    if (PREVENT.has(e.code) && this.enabled) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (DRIVE.has(e.code)) this.setTouchUI(false);
    if (!this.enabled) return;
    if (e.code === 'KeyR') this.onReset?.();
    if (e.code === 'KeyF') this.onFire?.();
    if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') this.onAction?.();
  };

  /** Floating joystick: it appears where the thumb lands inside the left zone. */
  private bindJoystick(zone: HTMLElement) {
    let ox = 0;
    let oy = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (this.joy.id !== -1) return;
      e.preventDefault();
      capture(zone, e.pointerId);
      this.joy.id = e.pointerId;
      ox = e.clientX;
      oy = e.clientY;
      const rect = zone.getBoundingClientRect(); // base is positioned inside the zone, not the viewport
      this.base.style.transform = `translate(${ox - rect.left}px, ${oy - rect.top}px)`;
      this.base.classList.add('active');
      this.moveKnob(0, 0);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joy.id) return;
      let dx = e.clientX - ox;
      let dy = e.clientY - oy;
      const d = Math.hypot(dx, dy);
      if (d > JOY_RADIUS) {
        dx *= JOY_RADIUS / d;
        dy *= JOY_RADIUS / d;
      }
      this.joy.x = dx / JOY_RADIUS;
      this.joy.y = dy / JOY_RADIUS;
      this.moveKnob(dx, dy);
    });
    const end = (e: PointerEvent) => e.pointerId === this.joy.id && this.releaseJoystick();
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
  }

  private releaseJoystick() {
    this.joy.id = -1;
    this.joy.x = this.joy.y = 0;
    this.base.classList.remove('active');
    this.moveKnob(0, 0);
  }

  private moveKnob(dx: number, dy: number) {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private bindHold(el: HTMLElement, set: (v: boolean) => void) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(el, e.pointerId);
      el.classList.add('pressed');
      set(true);
    });
    const up = () => {
      el.classList.remove('pressed');
      set(false);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  private bindTap(el: HTMLElement, fn: () => void) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.enabled) fn();
    });
  }
}
