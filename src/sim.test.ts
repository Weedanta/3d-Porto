import { describe, expect, it } from 'vitest';
import {
  BOAT,
  blobRadius,
  boatVelocity,
  isOverboard,
  shoveBoat,
  collideBoat,
  createBoat,
  FIXED_DT,
  joystickToControls,
  prefersTouchUI,
  stepBoat,
  wrapAngle,
  type Controls,
} from './sim';

const run = (controls: Controls, seconds: number, boat = createBoat()) => {
  for (let t = 0; t < seconds; t += FIXED_DT) stepBoat(boat, controls, FIXED_DT);
  return boat;
};
const W: Controls = { throttle: 1, steer: 0, boost: false };

describe('stepBoat', () => {
  it('W moves the boat toward -Z (screen up) at heading 0', () => {
    const b = run(W, 1);
    expect(b.z).toBeLessThan(-3);
    expect(Math.abs(b.x)).toBeLessThan(1e-6);
  });

  it('reaches most of top speed within ~1 second and never exceeds it', () => {
    const b = run(W, 1);
    expect(b.u).toBeGreaterThan(BOAT.maxSpeed * 0.7);
    run(W, 10, b);
    expect(b.u).toBeLessThanOrEqual(BOAT.maxSpeed + 1e-9);
  });

  it('boost raises top speed, and speed bleeds off smoothly when boost ends', () => {
    const b = run({ ...W, boost: true }, 4);
    expect(b.u).toBeGreaterThan(BOAT.maxSpeed * 1.3);
    const before = b.u;
    stepBoat(b, W, FIXED_DT);
    expect(b.u).toBeLessThan(before);
    expect(before - b.u).toBeLessThan(1); // no snap
  });

  it('A (steer +1) turns left, i.e. heading increases', () => {
    const b = run({ throttle: 1, steer: 1, boost: false }, 0.5);
    expect(b.heading).toBeGreaterThan(0.2);
  });

  it('can still turn a little while stationary', () => {
    const b = run({ throttle: 0, steer: -1, boost: false }, 0.5);
    expect(b.heading).toBeLessThan(-0.1);
    expect(Math.hypot(b.x, b.z)).toBeLessThan(1e-6);
  });

  it('reverse is capped and steering is mirrored when reversing', () => {
    const b = run({ throttle: -1, steer: 0, boost: false }, 3);
    expect(b.u).toBeGreaterThanOrEqual(-BOAT.maxSpeed * BOAT.reverseFactor - 1e-9);
    const h0 = b.heading;
    run({ throttle: -1, steer: 1, boost: false }, 0.3, b);
    expect(b.heading).toBeLessThan(h0);
  });

  it('coasts to a stop without input', () => {
    const b = run(W, 2);
    run({ throttle: 0, steer: 0, boost: false }, 10, b);
    expect(Math.abs(b.u)).toBeLessThan(0.05);
  });
});

describe('collideBoat', () => {
  it('pushes the boat out of a rock and reports the impact', () => {
    const b = createBoat(0, 0);
    b.u = 10; // heading 0 → moving toward -Z
    const impact = collideBoat(b, [{ x: 0, z: -2, r: 1 }], 100);
    expect(impact).toBeCloseTo(10);
    expect(b.z).toBeCloseTo(-2 + 1 + BOAT.radius);
    expect(b.u).toBeLessThan(0); // bounced back
  });

  it('keeps the boat inside the world edge', () => {
    const b = createBoat(0, -99.5);
    b.u = 5;
    collideBoat(b, [], 100);
    expect(Math.hypot(b.x, b.z)).toBeLessThanOrEqual(100 - BOAT.radius + 1e-9);
  });

  it('collides with an organic (blob) outline using the radius in that direction', () => {
    // radius 4 toward +x (angle 0), 8 everywhere else
    const radii = Array.from({ length: 64 }, (_, i) => (i === 0 ? 4 : 8));
    const near = createBoat(5, 0); // inside the bulge-free side → touching the 4-unit lobe
    collideBoat(near, [{ x: 0, z: 0, radii }], 100);
    expect(near.x).toBeCloseTo(4 + BOAT.radius);
    const clear = createBoat(0, 10); // radius 8 + boat 1.4 = 9.4 < 10
    collideBoat(clear, [{ x: 0, z: 0, radii }], 100);
    expect(clear.z).toBe(10);
  });

  it('blobRadius interpolates and wraps around', () => {
    const radii = [2, 4, 6, 8];
    expect(blobRadius(radii, 0)).toBe(2);
    expect(blobRadius(radii, Math.PI / 4)).toBeCloseTo(3);
    expect(blobRadius(radii, -Math.PI / 4)).toBeCloseTo(5); // between 8 and 2
  });

  it('ignores colliders that are not touching', () => {
    const b = createBoat();
    b.u = 3;
    expect(collideBoat(b, [{ x: 10, z: 10, r: 1 }], 100)).toBe(0);
    expect(b.u).toBe(3);
  });
});

describe('joystickToControls', () => {
  it('dead zone gives no input', () => {
    expect(joystickToControls(0.05, 0.05, 0, true)).toEqual({ throttle: 0, steer: 0, boost: false });
  });

  it('stick up with boat facing up → full throttle, no steer', () => {
    const c = joystickToControls(0, -1, 0, false);
    expect(c.throttle).toBeCloseTo(1);
    expect(c.steer).toBeCloseTo(0);
  });

  it('stick right with boat facing up → steer right (negative)', () => {
    expect(joystickToControls(1, 0, 0, false).steer).toBe(-1);
  });

  it('stick left → steer left (positive)', () => {
    expect(joystickToControls(-1, 0, 0, false).steer).toBe(1);
  });

  it('driving with the joystick ends up heading where the stick points', () => {
    const b = createBoat();
    for (let t = 0; t < 3; t += FIXED_DT) stepBoat(b, joystickToControls(1, 0, b.heading, false), FIXED_DT);
    expect(Math.abs(wrapAngle(b.heading - -Math.PI / 2))).toBeLessThan(0.1);
  });
});

describe('prefersTouchUI', () => {
  it('desktop with a mouse → keyboard', () => {
    expect(prefersTouchUI({ coarse: false, fine: true, maxTouchPoints: 0 })).toBe(false);
  });
  it('phone → joystick', () => {
    expect(prefersTouchUI({ coarse: true, fine: false, maxTouchPoints: 5 })).toBe(true);
  });
  it('tablet with a keyboard/trackpad case still starts with joystick', () => {
    expect(prefersTouchUI({ coarse: true, fine: true, maxTouchPoints: 5 })).toBe(true);
  });
  it('iPad reporting as desktop (no coarse match, touch points, no fine pointer) → joystick', () => {
    expect(prefersTouchUI({ coarse: false, fine: false, maxTouchPoints: 5 })).toBe(true);
  });
  it('touchscreen laptop → keyboard first', () => {
    expect(prefersTouchUI({ coarse: false, fine: true, maxTouchPoints: 10 })).toBe(false);
  });
});

describe('wrapAngle', () => {
  it('wraps into [-π, π)', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(-Math.PI);
    expect(wrapAngle(-Math.PI / 2)).toBeCloseTo(-Math.PI / 2);
    expect(wrapAngle(2 * Math.PI + 0.5)).toBeCloseTo(0.5);
  });
});

describe('overboard and shove', () => {
  it('is overboard only past the world radius', () => {
    expect(isOverboard(createBoat(100, 0), 160)).toBe(false);
    expect(isOverboard(createBoat(120, 120), 160)).toBe(true);
  });

  it('shove sets the world velocity regardless of heading', () => {
    const b = createBoat(0, 0, 1.1);
    shoveBoat(b, 0, 1, 9);
    const v = boatVelocity(b);
    expect(v.x).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(9);
  });
});
