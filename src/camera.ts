/**
 * Camera rig. Three views, switched with V: 'chase' (behind the ship, turns with it), 'sail' (low, always looking
 * north: the framing of the share poster) and 'chart' (high, from above). Switching glides along an arc.
 * Drag to look around, wheel or pinch to zoom. Photo mode orbits the ship freely.
 */
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { clamp, wrapAngle } from './sim';

export type View = 'chase' | 'sail' | 'chart';
export const VIEW_ORDER: readonly View[] = ['chase', 'sail', 'chart'];
export const isView = (v: unknown): v is View => VIEW_ORDER.includes(v as View);
export const nextView = (v: View) => VIEW_ORDER[(VIEW_ORDER.indexOf(v) + 1) % VIEW_ORDER.length];

const VIEWS: Record<View, { offset: Vector3; aim: Vector3 }> = {
  chase: { offset: new Vector3(0, 8.4, 19.5), aim: new Vector3(0, 2.3, -6) },
  sail: { offset: new Vector3(0, 9, 20), aim: new Vector3(0, 3, -8) },
  chart: { offset: new Vector3(0, 30, 24), aim: new Vector3(0, 0, 0) },
};

const UP = new Vector3(0, 1, 0);

export interface Follow {
  x: number;
  z: number;
  /** Velocity, for the look-ahead. */
  vx: number;
  vz: number;
  heading: number;
}

export class CameraRig {
  /** Point on the sea that the camera follows. */
  readonly target = new Vector3();
  /** Which way the view is turned; 0 looks north. */
  yaw = 0;
  zoom = 1;
  view: View;
  photo = false;

  private offset = new Vector3();
  private aim = new Vector3();
  private from = { offset: new Vector3(), aim: new Vector3() };
  private glide = 1;
  private look = { yaw: 0, pitch: 0, held: false, rest: 0 };
  private lift = 0;
  private v = new Vector3();

  constructor(private camera: PerspectiveCamera, view: View) {
    this.view = view;
    this.setView(view, true);
  }

  setView(view: View, cut = false) {
    this.view = view;
    this.from.offset.copy(this.offset);
    this.from.aim.copy(this.aim);
    this.glide = cut ? 1 : 0;
    if (cut) {
      this.offset.copy(VIEWS[view].offset);
      this.aim.copy(VIEWS[view].aim);
      this.yaw = 0;
      this.look = { yaw: 0, pitch: 0, held: false, rest: 0 };
    }
  }

  /** Snaps to a new place, e.g. after fast travel. */
  jump(x: number, z: number, heading: number) {
    this.target.set(x, 0, z);
    this.yaw = this.view === 'chase' ? heading : 0;
    this.look.yaw = this.look.pitch = 0;
  }

  hold(held: boolean) {
    this.look.held = held;
    this.look.rest = 0;
  }

  /** Drag in pixels. */
  drag(dx: number, dy: number) {
    this.look.yaw = wrapAngle(this.look.yaw - dx * 0.0055);
    this.look.pitch = clamp(this.look.pitch + dy * 0.0035, -0.42, 0.9);
  }

  scale(k: number) {
    this.zoom = clamp(this.zoom * k, this.photo ? 0.3 : 0.55, 1.7);
  }

  setPhoto(on: boolean) {
    this.photo = on;
    if (on) {
      this.look.pitch = Math.max(this.look.pitch, -0.12);
      this.zoom = Math.min(this.zoom, 0.72);
    } else {
      this.look.yaw = this.look.pitch = 0;
      this.zoom = 1;
    }
  }

  /**
   * `shift` moves the ship out of the way of an open panel (metres to the right and down on screen), `scale` is the
   * intro zoom, `land(x, z)` is 1 over an island and 0 on open water: the camera climbs over land.
   */
  update(dt: number, f: Follow, shift: { x: number; y: number }, scale: number, land: (x: number, z: number) => number) {
    if (this.glide < 1) {
      this.glide = Math.min(1, this.glide + dt / 1.1);
      const e = this.glide * this.glide * (3 - 2 * this.glide);
      const arc = Math.sin(Math.PI * e) * (this.view === 'chart' || this.from.offset.y > 20 ? 4 : 1);
      this.offset.lerpVectors(this.from.offset, VIEWS[this.view].offset, e);
      this.offset.y += arc;
      this.aim.lerpVectors(this.from.aim, VIEWS[this.view].aim, e);
    }
    const speed = Math.hypot(f.vx, f.vz);
    if (!this.photo) {
      const goal = this.view === 'chase' ? f.heading : 0;
      this.yaw = wrapAngle(this.yaw + wrapAngle(goal - this.yaw) * (1 - Math.exp(-(this.view === 'chase' ? 2.4 : 3) * dt)));
      // Let go of the mouse and sail on: the view swings back by itself.
      const look = this.look;
      if (!look.held && (look.yaw || look.pitch)) {
        look.rest += dt * (speed > 2 ? 1 : 0.12);
        if (look.rest > 1.1) {
          const k = Math.exp(-2.2 * dt);
          look.yaw *= k;
          look.pitch *= k;
          if (Math.abs(look.yaw) + Math.abs(look.pitch) < 1e-3) look.yaw = look.pitch = 0;
        }
      }
    }
    const turn = this.yaw + this.look.yaw;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const kc = 1 - Math.exp(-5 * dt);
    const ahead = this.photo ? 0 : 0.45;
    this.target.x += (f.x + f.vx * ahead + shift.x * cos + shift.y * sin - this.target.x) * kc;
    this.target.z += (f.z + f.vz * ahead - shift.x * sin + shift.y * cos - this.target.z) * kc;

    const k = this.zoom * scale;
    const { camera, v } = this;
    const flat = Math.hypot(this.offset.x, this.offset.z);
    const elev = clamp(Math.atan2(this.offset.y, flat) + this.look.pitch, 0.05, 1.5);
    const len = this.offset.length() * k;
    v.set(0, Math.sin(elev) * len, Math.cos(elev) * len).applyAxisAngle(UP, turn);
    const over = land(this.target.x + v.x, this.target.z + v.z);
    this.lift += (over * Math.max(0, 9.5 - v.y) - this.lift) * (1 - Math.exp(-3 * dt));
    camera.position.copy(this.target).add(v);
    camera.position.y = Math.max(1.6, camera.position.y + this.lift);
    // Photo mode looks at the ship itself; the other views look past it. Looking up from low down lifts the aim.
    const a = this.photo ? MathUtils.clamp(this.look.pitch, -1, 0) * -4 + 2.6 : 0;
    if (this.photo) v.set(0, a, 0);
    else v.copy(this.aim).multiplyScalar(k).applyAxisAngle(UP, turn);
    camera.lookAt(v.add(this.target));
  }
}

/** Mouse and touch on the 3D view: drag to look around, wheel or pinch to zoom. */
export function bindLook(el: HTMLElement, rig: CameraRig, enabled: () => boolean) {
  const pts = new Map<number, { x: number; y: number }>();
  const gap = () => {
    const [a, b] = [...pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  el.addEventListener('pointerdown', (e) => {
    if (!enabled()) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* the drag still works without capture */
    }
    rig.hold(true);
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const before = pts.size === 2 ? gap() : 0;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size === 2) rig.scale(before / Math.max(1, gap()));
    else rig.drag(dx, dy);
  });
  const end = (e: PointerEvent) => {
    if (pts.delete(e.pointerId) && !pts.size) rig.hold(false);
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, end);
  addEventListener('wheel', (e) => rig.scale(Math.exp(e.deltaY * 0.001)), { passive: true });
}
