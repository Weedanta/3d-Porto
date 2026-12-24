/**
 * Pure simulation code (no DOM, no Three.js): boat physics, collisions,
 * joystick → controls mapping and device detection. Everything here is unit-tested.
 *
 * World: XZ plane, Y up. Camera looks toward -Z, so screen-up = world -Z, screen-right = world +X.
 * Heading h: the boat's bow points along forward(h) = (-sin h, -cos h), which matches a
 * Three.js mesh whose bow faces -Z with rotation.y = h. Increasing h turns left (CCW from above).
 */

export interface Controls {
  /** -1 (reverse) … 1 (full ahead) */
  throttle: number;
  /** -1 (right) … 1 (left) */
  steer: number;
  boost: boolean;
}

export interface BoatState {
  x: number;
  z: number;
  heading: number;
  /** speed along the bow (m/s) */
  u: number;
  /** sideways slip speed (m/s), +right */
  w: number;
  /** yaw rate (rad/s) */
  angVel: number;
}

export const BOAT = {
  radius: 1.4,
  maxSpeed: 14,
  reverseFactor: 0.4,
  boostFactor: 1.6,
  accel: 20,
  brake: 30,
  dragLong: 0.7,
  dragLat: 5,
  turnRate: 2.3,
  /** fraction of turn rate available when stationary (keeps it responsive) */
  idleTurn: 0.35,
  turnResponse: 10,
} as const;

export const FIXED_DT = 1 / 60;

export const forward = (h: number) => ({ x: -Math.sin(h), z: -Math.cos(h) });
export const right = (h: number) => ({ x: Math.cos(h), z: -Math.sin(h) });

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Wraps an angle to [-π, π). */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export function createBoat(x = 0, z = 0, heading = 0): BoatState {
  return { x, z, heading, u: 0, w: 0, angVel: 0 };
}

/** Advances the boat by dt seconds (arcade model, not a simulation). Mutates and returns state. */
export function stepBoat(s: BoatState, c: Controls, dt: number): BoatState {
  const throttle = clamp(c.throttle, -1, 1);
  const steer = clamp(c.steer, -1, 1);
  const boost = c.boost && throttle > 0;
  const top = BOAT.maxSpeed * (boost ? BOAT.boostFactor : 1);

  // Longitudinal: accelerate, brake hard when pushing against the motion, then water drag.
  if (throttle !== 0) {
    const opposing = Math.sign(throttle) !== Math.sign(s.u) && Math.abs(s.u) > 0.5;
    const a = opposing ? BOAT.brake : BOAT.accel * (boost ? BOAT.boostFactor : 1);
    s.u += throttle * a * dt;
  }
  s.u *= Math.exp(-BOAT.dragLong * dt);
  s.w *= Math.exp(-BOAT.dragLat * dt);
  // Soft cap: when boost ends, speed bleeds off smoothly instead of snapping.
  if (s.u > top) s.u = Math.max(top, s.u - BOAT.brake * dt);
  s.u = Math.max(s.u, -BOAT.maxSpeed * BOAT.reverseFactor);

  // Yaw: turn authority grows with speed; reversing flips the steering like a real boat.
  const speedFactor = BOAT.idleTurn + (1 - BOAT.idleTurn) * Math.min(1, Math.abs(s.u) / (BOAT.maxSpeed * 0.5));
  const dir = s.u < -0.5 ? -1 : 1;
  const targetAng = steer * BOAT.turnRate * speedFactor * dir;
  s.angVel += (targetAng - s.angVel) * Math.min(1, BOAT.turnResponse * dt);

  // Rotating the hull while keeping world velocity produces a little slip (drift), damped by dragLat.
  const f0 = forward(s.heading);
  const r0 = right(s.heading);
  const vx = f0.x * s.u + r0.x * s.w;
  const vz = f0.z * s.u + r0.z * s.w;
  s.heading = wrapAngle(s.heading + s.angVel * dt);
  const f1 = forward(s.heading);
  const r1 = right(s.heading);
  s.u = vx * f1.x + vz * f1.z;
  s.w = vx * r1.x + vz * r1.z;

  s.x += vx * dt;
  s.z += vz * dt;
  return s;
}

export function boatVelocity(s: BoatState) {
  const f = forward(s.heading);
  const r = right(s.heading);
  return { x: f.x * s.u + r.x * s.w, z: f.z * s.u + r.z * s.w };
}

// ---------------------------------------------------------------- collisions

export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

/** Star-shaped outline: radii sampled evenly over the angle atan2(dz, dx) ∈ [0, 2π). Used for organic islands. */
export interface BlobCollider {
  x: number;
  z: number;
  radii: readonly number[];
}

export type Collider = CircleCollider | BlobCollider;

/** Outline radius of a blob in a direction (linear interpolation between samples). */
export function blobRadius(radii: readonly number[], angle: number): number {
  const n = radii.length;
  const t = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * n;
  const i = Math.floor(t);
  const f = t - i;
  return radii[i % n] * (1 - f) + radii[(i + 1) % n] * f;
}

const RESTITUTION = 0.35;

/**
 * Resolves the boat against static circles/blobs and the circular world edge.
 * Returns the strongest impact speed (m/s) this step, 0 if nothing was hit.
 */
export function collideBoat(s: BoatState, colliders: readonly Collider[], worldRadius: number): number {
  let impact = 0;
  const bounce = (nx: number, nz: number, depth: number) => {
    s.x += nx * depth;
    s.z += nz * depth;
    const v = boatVelocity(s);
    const vn = v.x * nx + v.z * nz;
    if (vn >= 0) return; // already separating
    impact = Math.max(impact, -vn);
    const vx = v.x - (1 + RESTITUTION) * vn * nx;
    const vz = v.z - (1 + RESTITUTION) * vn * nz;
    const f = forward(s.heading);
    const r = right(s.heading);
    s.u = vx * f.x + vz * f.z;
    s.w = vx * r.x + vz * r.z;
  };

  for (const c of colliders) {
    const dx = s.x - c.x;
    const dz = s.z - c.z;
    const r = 'radii' in c ? blobRadius(c.radii, Math.atan2(dz, dx)) : c.r;
    const min = r + BOAT.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2) || 1e-6;
    bounce(dx / d, dz / d, min - d);
  }

  const d = Math.hypot(s.x, s.z);
  const limit = worldRadius - BOAT.radius;
  if (d > limit) bounce(-s.x / d, -s.z / d, d - limit);

  return impact;
}

/** Past the edge of the map the boat is not blocked: it sinks (the game then brings it back to the start). */
export const isOverboard = (s: BoatState, worldRadius: number) => Math.hypot(s.x, s.z) > worldRadius;

/** Sets the boat moving at `speed` along the world direction (nx, nz), e.g. when a tentacle slams it. */
export function shoveBoat(s: BoatState, nx: number, nz: number, speed: number) {
  const f = forward(s.heading);
  const r = right(s.heading);
  s.u = (nx * f.x + nz * f.z) * speed;
  s.w = (nx * r.x + nz * r.z) * speed;
}

// ---------------------------------------------------------------- input mapping

/**
 * The joystick is "absolute": stick direction (screen space, y down) is where the boat should go.
 * jx, jy in [-1, 1]. Returns throttle/steer for stepBoat.
 */
export function joystickToControls(jx: number, jy: number, heading: number, boost: boolean): Controls {
  const mag = Math.min(1, Math.hypot(jx, jy));
  if (mag < 0.12) return { throttle: 0, steer: 0, boost: false };
  // screen (jx, jy) → world (x = jx, z = jy); the heading whose forward equals that direction:
  const desired = Math.atan2(-jx, -jy);
  const diff = wrapAngle(desired - heading);
  return {
    steer: clamp(diff * 2.2, -1, 1),
    // keep some throttle while turning around so the boat swings instead of spinning in place
    throttle: mag * (0.35 + 0.65 * Math.max(0, Math.cos(diff))),
    boost,
  };
}

export interface PointerCaps {
  /** matchMedia('(pointer: coarse)') — the primary pointer is a finger */
  coarse: boolean;
  /** matchMedia('(any-pointer: fine)') — a mouse/trackpad is present */
  fine: boolean;
  maxTouchPoints: number;
}

/**
 * Phones and tablets (including iPadOS, which reports itself as a Mac) start with the joystick.
 * Touch laptops (fine primary pointer) start with the keyboard; touching the screen switches later.
 * Screen width is deliberately ignored.
 */
export function prefersTouchUI(caps: PointerCaps): boolean {
  return caps.coarse || (caps.maxTouchPoints > 0 && !caps.fine);
}

/**
 * Joystick for the view that turns with the ship: sideways steers, up sails, pulling down brakes and reverses.
 * An absolute stick would never settle there, because "down" keeps turning along with the camera.
 */
export function joystickToChase(jx: number, jy: number, boost: boolean): Controls {
  const mag = Math.min(1, Math.hypot(jx, jy));
  if (mag < 0.12) return { throttle: 0, steer: 0, boost: false };
  const back = jy > 0.55;
  return {
    steer: clamp(-jx * 1.15, -1, 1),
    throttle: back ? -mag : mag * (0.5 + 0.5 * Math.max(0, -jy / mag)),
    boost: boost && !back,
  };
}
