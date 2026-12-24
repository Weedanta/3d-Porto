/**
 * The ship's cannons and the barrels to practise on. Fire picks the side by itself: the broadside that has something
 * worth hitting gets a little aim assist, otherwise both sides let go.
 */
import { Color, InstancedMesh, Object3D, SphereGeometry } from 'three';
import { iron } from './craft';
import { splashAt, type Particles } from './particles';
import { QUALITY } from './quality';
import { barrelParts } from './seacraft';
import type { CircleCollider } from './sim';
import type { WaveSample } from './water';

export const RELOAD = 1.1;
const GRAVITY = 9.8;
const SPEED = 25; // metres per second over the water
const RANGE = 42;
/** Near enough for the visitor to see what the guns would hit. */
const CLOSE = 30;
const ARC = Math.cos((55 * Math.PI) / 180);
const MUZZLES = [-0.7, 0.35];

export interface Aim {
  x: number;
  z: number;
  /** Height of the water it floats on (0 when unknown). */
  y?: number;
}

/** Launch speed (up and flat) that brings a ball fired from height `h` down to the water `d` metres away. */
export function lob(d: number, h: number) {
  const t = Math.max(0.12, d / SPEED);
  return { flat: d / t, up: 0.5 * GRAVITY * t - h / t, time: t };
}

/**
 * What each broadside aims at, `[left, right]`: the closest target abeam and in range, or null. When neither side has
 * one, both fire straight out.
 */
export function pickTargets(boat: { x: number; z: number; heading: number }, targets: readonly Aim[]): [Aim | null, Aim | null] {
  const best: [Aim | null, Aim | null] = [null, null];
  const dist = [RANGE, RANGE];
  const rx = Math.cos(boat.heading);
  const rz = -Math.sin(boat.heading);
  for (const t of targets) {
    const dx = t.x - boat.x;
    const dz = t.z - boat.z;
    const d = Math.hypot(dx, dz);
    const side = dx * rx + dz * rz;
    const i = side < 0 ? 0 : 1;
    if (d < 3 || d >= dist[i] || Math.abs(side) / d < ARC) continue;
    best[i] = t;
    dist[i] = d;
  }
  return best;
}

export interface Shot {
  kind: 'water' | 'land' | 'barrel' | 'kraken';
  x: number;
  z: number;
}

interface Hooks {
  /** Distance to the nearest shore; negative on land. */
  shore(x: number, z: number): number;
  krakenAt(x: number, z: number, y: number): boolean;
}

const SMOKE = new Color('#e9e6df');
const FIRE = new Color('#ffb23e');
const WOOD = new Color('#a5713d');
const DUST = new Color('#cbb68c');
const BALLS = 12;

export function createCannons(spots: readonly Aim[], hooks: Hooks) {
  const balls = new InstancedMesh(new SphereGeometry(0.17, 14, 10), iron(), BALLS);
  balls.castShadow = true;
  balls.frustumCulled = false;
  const live = Array.from({ length: BALLS }, () => ({ on: false, carry: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));

  // Red barrels with a white band, lying low in the water.
  const barrels = barrelParts().map((b) => new InstancedMesh(b.geometry, b.material, spots.length));
  const state = spots.map((s) => ({ ...s, y: 0, gone: 0, k: 1 }));
  const colliders: CircleCollider[] = spots.map((s) => ({ ...s, r: 0.75 }));
  const o = new Object3D();
  const group = new Object3D();
  group.add(balls, ...barrels);
  for (const b of barrels) {
    b.castShadow = true;
    b.frustumCulled = false;
    b.receiveShadow = true;
  }
  let reload = 0;

  return {
    group,
    barrels: state,
    colliders,
    get ready() {
      return reload <= 0;
    },
    /** Whether something worth a broadside lies abeam, close by. */
    aimed(boat: { x: number; z: number; heading: number }, extra: readonly Aim[]): boolean {
      return pickTargets(boat, [...extra, ...state.filter((b) => !b.gone)]).some((t) => t && Math.hypot(t.x - boat.x, t.z - boat.z) < CLOSE);
    },
    /** Fires if the crew has reloaded. Returns how many balls left. */
    fire(boat: { x: number; z: number; heading: number }, vel: { x: number; z: number }, deck: number, extra: readonly Aim[], particles: Particles): number {
      if (reload > 0) return 0;
      reload = RELOAD;
      const fx = -Math.sin(boat.heading);
      const fz = -Math.cos(boat.heading);
      const rx = Math.cos(boat.heading);
      const rz = -Math.sin(boat.heading);
      const aims = pickTargets(boat, [...extra, ...state.filter((b) => !b.gone)]);
      const any = aims[0] || aims[1];
      let n = 0;
      for (const side of [-1, 1]) {
        const aim = aims[side < 0 ? 0 : 1];
        if (any && !aim) continue;
        for (const m of MUZZLES) {
          const ball = live.find((b) => !b.on);
          if (!ball) continue;
          n++;
          const x = boat.x + rx * side * 1.45 - fx * m;
          const z = boat.z + rz * side * 1.45 - fz * m;
          const y = deck + 0.75;
          let dx = rx * side;
          let dz = rz * side;
          let d = 27;
          if (aim) {
            dx = aim.x - x;
            dz = aim.z - z;
            d = Math.hypot(dx, dz) || 1;
            dx /= d;
            dz /= d;
          }
          const shot = lob(d, y - (aim?.y ?? 0));
          // The second ball strays a little, so a broadside looks like one.
          const stray = aim ? (m < 0 ? 0 : 0.03) : (Math.random() - 0.5) * 0.12;
          Object.assign(ball, {
            // A well-aimed ball skims over the wave crests on its way, so it does not drown short of the target.
            on: true, carry: aim ? shot.time : 0, x, y, z,
            vx: (dx - dz * stray) * shot.flat + (aim ? 0 : vel.x), vy: shot.up, vz: (dz + dx * stray) * shot.flat + (aim ? 0 : vel.z),
          });
          for (let i = 0; i < (QUALITY.lite ? 7 : 16); i++) {
            const s = 2 + Math.random() * 7;
            particles.spawn({
              x: x + dx * 0.3, y, z: z + dz * 0.3, vx: dx * s + (Math.random() - 0.5) * 1.6, vy: 0.4 + Math.random() * 1.2, vz: dz * s + (Math.random() - 0.5) * 1.6,
              life: 0.9 + Math.random() * 0.9, size: 0.35, grow: 1.5, drag: 3, gravity: -0.3, color: SMOKE, alpha: 0.55,
            });
          }
          for (let i = 0; i < 5; i++)
            particles.spawn({ x: x + dx * 0.4, y, z: z + dz * 0.4, vx: dx * (6 + i * 3), vz: dz * (6 + i * 3), vy: Math.random(), life: 0.13, size: 0.6, grow: 2, color: FIRE, glow: true });
        }
      }
      return n;
    },
    update(dt: number, t: number, sea: (x: number, z: number) => WaveSample, particles: Particles): Shot[] {
      reload = Math.max(0, reload - dt);
      const hits: Shot[] = [];
      live.forEach((b, i) => {
        if (b.on) {
          b.carry -= dt;
          b.vy -= GRAVITY * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.z += b.vz * dt;
          const water = sea(b.x, b.z).h;
          const barrel = b.y < water + 1.6 ? state.find((s) => !s.gone && Math.hypot(s.x - b.x, s.z - b.z) < 1.35) : undefined;
          if (barrel) {
            b.on = false;
            barrel.gone = 24;
            hits.push({ kind: 'barrel', x: barrel.x, z: barrel.z });
            splashAt(particles, barrel.x, water, barrel.z, 0.8);
            for (let k = 0; k < (QUALITY.lite ? 12 : 24); k++) {
              const a = Math.random() * 6.28;
              const s = 2 + Math.random() * 5;
              particles.spawn({ x: barrel.x, y: water + 0.5, z: barrel.z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 3 + Math.random() * 5, life: 1 + Math.random() * 0.5, size: 0.16 + Math.random() * 0.2, gravity: 11, color: WOOD });
            }
          } else if (hooks.krakenAt(b.x, b.z, b.y)) {
            b.on = false;
            hits.push({ kind: 'kraken', x: b.x, z: b.z });
            splashAt(particles, b.x, b.y, b.z, 1);
          } else if (b.y < water && b.carry <= 0) {
            b.on = false;
            const land = hooks.shore(b.x, b.z) < 0;
            hits.push({ kind: land ? 'land' : 'water', x: b.x, z: b.z });
            if (!land) splashAt(particles, b.x, water, b.z, 0.7);
          } else if (b.y < 1.9 && hooks.shore(b.x, b.z) < -1.2) {
            // Buried itself in a beach.
            b.on = false;
            hits.push({ kind: 'land', x: b.x, z: b.z });
            for (let k = 0; k < 14; k++) {
              const a = Math.random() * 6.28;
              particles.spawn({ x: b.x, y: b.y, z: b.z, vx: Math.cos(a) * 1.6, vz: Math.sin(a) * 1.6, vy: 1.5 + Math.random() * 3, life: 0.9, size: 0.35, grow: 0.9, gravity: 7, color: DUST, alpha: 0.8 });
            }
          }
        }
        o.position.set(b.x, b.y, b.z);
        o.rotation.set(0, 0, 0);
        o.scale.setScalar(b.on ? 1 : 1e-4);
        o.updateMatrix();
        balls.setMatrixAt(i, o.matrix);
      });
      balls.instanceMatrix.needsUpdate = true;
      state.forEach((s, i) => {
        if (s.gone) s.gone = Math.max(0, s.gone - dt);
        s.k += ((s.gone ? 0 : 1) - s.k) * (s.gone ? 1 : 1 - Math.exp(-4 * dt));
        colliders[i].x = s.gone ? 1e5 : s.x;
        const w = sea(s.x, s.z);
        s.y = w.h;
        o.position.set(s.x, w.h + 0.12 - (1 - s.k) * 1.5, s.z);
        o.rotation.set(Math.PI / 2 - 0.25 + Math.sin(t * 1.2 + i) * 0.12, Math.sin(t * 0.5 + i * 2) * 0.3 + i, Math.sin(t * 0.8 + i) * 0.35, 'YXZ');
        o.scale.setScalar(Math.max(1e-4, s.k));
        o.updateMatrix();
        for (const b of barrels) b.setMatrixAt(i, o.matrix);
      });
      for (const b of barrels) b.instanceMatrix.needsUpdate = true;
      return hits;
    },
  };
}
