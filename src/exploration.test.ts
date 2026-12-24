import { describe, expect, it } from 'vitest';
import { nextView, VIEW_ORDER } from './camera';
import { lob, pickTargets } from './cannons';
import { createSkyState, DAY_LENGTH, Daytime, PHASES, phaseAt, skyAt } from './daytime';
import { BARRELS_NEEDED, CaptainLog, DISCOVERIES } from './discoveries';
import { BOTTLE_SPOTS, buildMarkers, content, KRAKEN, PLACE_CLEARANCE, PLACE_IDS, placeAt, PLACES, RACE_IDS, RACES, SPAWN, WORLD_RADIUS, ZONES } from './layout';
import { bearing } from './missions';
import { NOISE_CELLS, seaNoise } from './noise';
import { joystickToChase } from './sim';

const memory = (seed: Record<string, string> = {}) => ({ data: { ...seed }, getItem(k: string) { return this.data[k] ?? null; }, setItem(k: string, v: string) { this.data[k] = v; } });

describe('hidden places', () => {
  const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

  it('stay clear of islands, buoys, race gates, the kraken, the start and the storm', () => {
    for (const p of PLACE_CLEARANCE) {
      const at = `${p.x},${p.z}`;
      for (const z of ZONES) expect(far(p, z), `${at} vs ${z.id}`).toBeGreaterThan(z.r + p.r * 0.8);
      for (const m of buildMarkers(content)) expect(far(p, m), `${at} vs ${m.key}`).toBeGreaterThan(p.r);
      for (const id of RACE_IDS) for (const g of RACES[id].gates) expect(far(p, g), `${at} vs ${id} gate`).toBeGreaterThan(p.r);
      expect(far(p, KRAKEN), `${at} vs kraken`).toBeGreaterThan(20);
      expect(far(p, SPAWN), `${at} vs start`).toBeGreaterThan(p.r + 5);
      expect(Math.hypot(p.x, p.z), at).toBeLessThan(WORLD_RADIUS - 26);
    }
  });

  it('do not overlap each other', () => {
    PLACE_CLEARANCE.forEach((a, i) => PLACE_CLEARANCE.slice(i + 1).forEach((b) => expect(far(a, b), `${a.x},${a.z} vs ${b.x},${b.z}`).toBeGreaterThan(a.r + b.r - 2)));
  });

  it('are discovered from close by only', () => {
    for (const id of PLACE_IDS) expect(placeAt(PLACES[id].x + 5, PLACES[id].z)).toBe(id);
    expect(placeAt(SPAWN.x, SPAWN.z)).toBeNull();
  });

  it('there is a drifting bottle for every message', () => {
    expect(content.bottles).toHaveLength(BOTTLE_SPOTS.length);
    expect(new Set(content.bottles.map((b) => b.id)).size).toBe(content.bottles.length);
  });
});

describe("captain's log", () => {
  it('writes each discovery once and remembers it', () => {
    const store = memory();
    const log = new CaptainLog(['a', 'b'], store);
    expect(log.find('pura')?.title).toBe('Pura Segara');
    expect(log.find('pura')).toBeNull();
    const again = new CaptainLog(['a', 'b'], store);
    expect(again.has('pura')).toBe(true);
    expect(again.count).toBe(1);
  });

  it('the last bottle and the fifth barrel are discoveries', () => {
    const log = new CaptainLog(['a', 'b'], null);
    expect(log.readBottle('a')).toBeNull();
    expect(log.readBottle('nope')).toBeNull();
    expect(log.readBottle('b')?.id).toBe('bottles');
    for (let i = 1; i < BARRELS_NEEDED; i++) expect(log.hitBarrel()).toBeNull();
    expect(log.hitBarrel()?.id).toBe('gunner');
    expect(log.hitBarrel()).toBeNull();
  });

  it('survives broken or outdated storage', () => {
    expect(new CaptainLog([], memory({ 'banyuning:log': '{oops' })).count).toBe(0);
    expect(new CaptainLog([], memory({ 'banyuning:log': '{"found":["gone","kraken"],"bottles":["x"]}' })).count).toBe(1);
  });

  it('has a hint and a text for everything, and an entry for every place', () => {
    expect(new Set(DISCOVERIES.map((d) => d.id)).size).toBe(DISCOVERIES.length);
    for (const d of DISCOVERIES) expect(d.hint && d.text && d.title).toBeTruthy();
    for (const id of PLACE_IDS) expect(DISCOVERIES.some((d) => d.id === id)).toBe(true);
  });
});

describe('cannons', () => {
  it('a ball lands where it was aimed', () => {
    for (const d of [6, 20, 40]) {
      const { flat, up, time } = lob(d, 0.9);
      expect(flat * time).toBeCloseTo(d);
      expect(0.9 + up * time - 4.9 * time * time).toBeCloseTo(0);
    }
  });

  it('each broadside picks the closest target abeam', () => {
    const boat = { x: 0, z: 0, heading: 0 }; // facing north (-z), so +x is starboard
    const near = { x: 10, z: 1 };
    expect(pickTargets(boat, [{ x: 25, z: 0 }, near])).toEqual([null, near]);
    expect(pickTargets(boat, [{ x: -12, z: 0 }])[0]).toBeTruthy();
    expect(pickTargets(boat, [{ x: 0, z: -15 }, { x: 80, z: 0 }])).toEqual([null, null]); // dead ahead, out of range
  });
});

describe('time of day', () => {
  it('starts in the phase asked for and skips through all four', () => {
    const day = new Daytime('day');
    const seen = PHASES.map(() => day.skip().id);
    expect(seen).toEqual(['sunset', 'night', 'dawn', 'day']);
    for (const p of PHASES) expect(phaseAt(p.at)).toBe(p.id);
  });

  it('is dark at night, bright by day, and closes the loop', () => {
    const at = (id: string) => skyAt(PHASES.find((p) => p.id === id)!.at, createSkyState());
    expect(at('night').night).toBeGreaterThan(0.9);
    expect(at('day').night).toBe(0);
    expect(skyAt(0, createSkyState()).night).toBeCloseTo(skyAt(DAY_LENGTH - 0.001, createSkyState()).night, 1);
  });
});

describe('camera and steering', () => {
  it('V walks through every view and back', () => {
    let v = VIEW_ORDER[0];
    for (let i = 0; i < VIEW_ORDER.length; i++) v = nextView(v);
    expect(v).toBe(VIEW_ORDER[0]);
  });

  it('the mission arrow turns with the view', () => {
    expect(bearing(0, 0, 0, -10)).toBeCloseTo(0);
    expect(bearing(0, 0, -10, 0, Math.PI / 2)).toBeCloseTo(0); // ship and camera face west: the target is straight up
  });

  it('behind the ship the joystick steers relative to the ship', () => {
    expect(joystickToChase(0, -1, false)).toMatchObject({ throttle: 1 });
    expect(Math.abs(joystickToChase(0, -1, false).steer)).toBeLessThan(1e-6);
    expect(joystickToChase(-1, 0, false).steer).toBeGreaterThan(0); // left
    expect(joystickToChase(0.02, 0.02, false)).toMatchObject({ throttle: 0, steer: 0 });
  });
});

describe('sea noise', () => {
  it('fills four channels and tiles without a seam', () => {
    const size = 64;
    const px = seaNoise(size);
    expect(px).toHaveLength(size * size * 4);
    expect(NOISE_CELLS).toBeTruthy();
    // Neighbours across the edge differ no more than neighbours inside.
    const step = (a: number, b: number) => Math.abs(px[a * 4] - px[b * 4]);
    let inside = 0;
    let seam = 0;
    for (let y = 0; y < size; y++) {
      inside = Math.max(inside, step(y * size + 30, y * size + 31));
      seam = Math.max(seam, step(y * size, y * size + size - 1));
    }
    expect(seam).toBeLessThanOrEqual(inside * 1.6 + 8);
  });
});
