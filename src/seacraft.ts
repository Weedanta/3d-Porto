/**
 * Things afloat, modelled up close: the jukung with its fisherman, the barrels, the drifting bottles and the whale.
 * They wear the same baked textures as the ship (craft.ts, surfaces.ts).
 */
import { Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bamboo, board, closeSeam, driftwood, fin, hide, hoop, horn, iron, lashing, linen, loft, mirrored, paintedWood, pole, scaleUV, tint, tube, turned, V } from './craft';
import { mergeStatic } from './merge';
import { QUALITY } from './quality';
import { cloth, dress } from './surfaces';
import { lit, noise2, shadows } from './world';

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const solid = (geo: BufferGeometry, mat: Material, color: string) => new Mesh(tint(geo, color), mat);
/** Cloth and skin so small that the weave would only flicker. */
const smooth = <T extends BufferGeometry>(geo: T) => scaleUV(geo, 0.02, 0.02, 0.3, 0.3);

// ---------------------------------------------------------------- jukung

const HULL = 3.1;
const sheer = (s: number) => 0.3 + Math.abs(s) ** 3 * (s < 0 ? 0.56 : 0.44);
const keel = (s: number) => -0.5 + Math.abs(s) ** 3.2 * 0.72;
const beamAt = (s: number) => 0.4 * Math.max(0, 1 - Math.abs(s) ** 2.4) ** 0.75 + 0.02;

/** Open hull: `skin` 0 is the outside; the inside sits a board's thickness further in and ends at the floor. */
function hullSide(inside: boolean) {
  // Fractions of the depth, doubled where one colour ends and the next begins.
  const down = inside ? [0, 0.2, 0.45, 0.66, 0.76] : [0, 0.11, 0.115, 0.34, 0.345, 0.5, 0.505, 0.7, 0.85, 0.95, 1];
  const N = QUALITY.lite ? 18 : 28;
  const rows: Vector3[][] = [];
  for (let i = 0; i <= N; i++) {
    const s = -1 + (2 * i) / N;
    const b = beamAt(s) - (inside ? 0.045 : 0);
    const side = down.map((f) => V(Math.max(0.004, b) * Math.max(0, 1 - f ** 2.6) ** 0.62, lerp(sheer(s), keel(s), f), s * HULL));
    const left = side.map((p) => V(-p.x, p.y, p.z));
    // Clockwise for the outside, the other way around for the inside, so both face the eye.
    rows.push(inside ? [...left, ...side.reverse()] : [...side, ...left.reverse()]);
  }
  const bands = ['#f4eee0', '#f4eee0', '#2a7fab', '#2a7fab', '#e9b64a', '#e9b64a', '#b23a2a', '#a13427', '#8a3024', '#7a2d22', '#6d2a20'];
  const n = down.length;
  return loft(
    rows,
    (_i, j, p) => [p.z * 0.42, (j < n ? j : 2 * n - 1 - j) * (inside ? 0.05 : 0.055) + (j < n ? 0 : 0.5)],
    (_i, j) => (inside ? '#d9b98c' : bands[j < n ? j : 2 * n - 1 - j]),
  );
}

/** A triangular sail in strips that bellies out; `odd` picks every other strip. */
function sailCloth(odd: boolean) {
  const STRIPS = 7;
  const COLS = QUALITY.lite ? 2 : 3;
  const ROWS = QUALITY.lite ? 6 : 10;
  const at = (a: number, k: number) => {
    const x = lerp(3.05, 2.1, k) * a;
    const y = 0.05 + lerp(0.27, 2.9, k) * a;
    return V(x, y, 0.34 * Math.sin(k * Math.PI) * Math.sin(Math.min(1, a * 0.86) * Math.PI) ** 0.8);
  };
  const parts: BufferGeometry[] = [];
  for (let i = odd ? 1 : 0; i < STRIPS; i += 2) {
    const rows = Array.from({ length: COLS + 1 }, (_, c) => Array.from({ length: ROWS + 1 }, (_, r) => at((i + c / COLS) / STRIPS, r / ROWS)));
    const geo = loft(rows, (_i, _j, p) => [p.x * 0.85, p.y * 0.85]);
    // Normals of the whole sail, so strips meet without a crease.
    const nor = geo.attributes.normal;
    rows.flat().forEach((_, k) => {
      const a = (i + Math.floor(k / (ROWS + 1)) / COLS) / STRIPS;
      const r = (k % (ROWS + 1)) / ROWS;
      const u = at(Math.min(1, a + 0.01), r).sub(at(Math.max(0.001, a - 0.01), r));
      const v = at(Math.max(0.02, a), Math.min(1, r + 0.01)).sub(at(Math.max(0.02, a), Math.max(0, r - 0.01)));
      const n = u.cross(v).normalize();
      if (n.z < 0) n.negate();
      nor.setXYZ(k, n.x, n.y, n.z);
    });
    parts.push(geo);
  }
  return mergeGeometries(parts)!;
}

/** One jukung: planked hull with a fish-mouth prow, two bamboo outriggers, a striped sail, a fisherman and a lantern. */
export function jukungModel(clothTime: { value: number }) {
  const g = new Group();
  const paint = paintedWood();
  const wood = driftwood();
  const cane = bamboo();
  const fabric = linen();
  g.add(new Mesh(hullSide(false), paint), new Mesh(hullSide(true), wood));
  for (const x of [-1, 1]) {
    const rail = Array.from({ length: 15 }, (_, i) => -0.985 + (1.97 * i) / 14).map((s) => V(x * (beamAt(s) - 0.02), sheer(s) + 0.012, s * HULL));
    g.add(solid(scaleUV(tube(rail, 0.036, 1, { sides: 6, steps: 34 }), 0.12, 0.4), paint, '#9c3426'));
  }
  // Prow: the open mouth of a fish that keeps an eye on the sea; the stern curls up.
  const beak = (pts: Vector3[], r: number, color: string) => g.add(solid(horn(pts, (s) => r * (1 - s) ** 0.7 + 0.012, 0.6, 0.62), paint, color));
  beak([V(0, 0.62, -2.72), V(0, 0.84, -3.12), V(0, 1.2, -3.42), V(0, 1.55, -3.5)], 0.19, '#f4eee0');
  beak([V(0, 0.4, -2.75), V(0, 0.44, -3.2), V(0, 0.6, -3.62)], 0.15, '#2a7fab');
  beak([V(0, 0.55, 2.75), V(0, 0.8, 3.15), V(0, 1.18, 3.3)], 0.16, '#f4eee0');
  for (const x of [-1, 1]) {
    for (const [r, off, color] of [[0.1, 0, '#b23a2a'], [0.078, 0.02, '#fbf8ef'], [0.042, 0.045, '#15181c']] as const) {
      const eye = solid(smooth(new SphereGeometry(r, 12, 8)), fabric, color);
      eye.scale.x = 0.4;
      eye.position.set(x * (0.135 + off), 0.6, -2.66 - off * 0.2);
      eye.rotation.y = x * 0.35;
      g.add(eye);
    }
  }
  for (const [i, z] of [-1.7, 0.25, 1.75].entries()) {
    const thwart = board(beamAt(z / HULL) * 1.9, 0.045, 0.24, wood, '#e0c193', 0.5, i);
    thwart.position.set(0, 0.2, z);
    g.add(thwart);
  }

  // Outriggers: arched arms, long floats, everything tied with rope.
  for (const z of [-1.1, 1.1]) {
    g.add(...pole([V(-1.78, 0.03, z), V(-1.5, 0.3, z), V(-0.8, 0.48, z), V(0, 0.44, z), V(0.8, 0.48, z), V(1.5, 0.3, z), V(1.78, 0.03, z)], 0.048, 0.75, cane, { sides: 7, steps: 16 }));
    for (const x of [-1, 1]) {
      g.add(lashing(V(x * 1.75, 0, z), 0.1, 0.2, V(0, 0, 1), fabric), lashing(V(x * beamAt(z / HULL) * 0.96, 0.42, z), 0.062, 0.18, V(1, 0.05, 0), fabric));
    }
  }
  for (const x of [-1.75, 1.75]) g.add(...pole([V(x, 0.34, -2.75), V(x, 0.03, -1.9), V(x, -0.04, 0), V(x, -0.02, 1.9), V(x, 0.22, 2.55)], 0.085, 0.55, cane, { sides: 9, steps: 14, shift: x }));

  // Mast, boom and yard.
  g.add(...pole([V(0, -0.1, -0.72), V(0, 3.15, -0.45)], 0.058, 0.6, cane), ...pole([V(0, 0.72, -0.9), V(0, 1.1, 2.4)], 0.042, 0.8, cane), ...pole([V(0, 0.62, -0.88), V(0, 3.86, 1.46)], 0.042, 0.8, cane, { shift: 0.4 }));
  g.add(lashing(V(0, 2.02, -0.54), 0.068, 0.2, V(0, 1, 0.08), fabric), lashing(V(0, 0.76, -0.68), 0.068, 0.2, V(0, 1, 0.08), fabric));
  for (const [a, b] of [[V(0, 3.05, -0.46), V(0, 0.66, -2.7)], [V(0, 1.08, 2.3), V(0.1, 0.4, 2.5)]]) g.add(solid(tube([a, b], 0.011, 2, { sides: 4 }), fabric, '#b9a071'));
  const sails = [false, true].map((odd) => {
    const mat = dress(cloth(new MeshLambertMaterial({ color: '#efe5cf' }), clothTime), 'sailcloth', { relief: 0.4, tint: odd ? '#ffffff' : '#fff6e2' });
    mat.userData.perBoat = odd; // these strips take the colour of the boat
    const sail = new Mesh(sailCloth(odd), mat);
    sail.position.set(0, 0.75, -0.75);
    sail.rotation.y = -Math.PI / 2;
    g.add(sail);
    return sail;
  });

  // The fisherman: sarong, faded shirt, arms on the rod, a woven hat.
  const straw = dress(new MeshLambertMaterial({ color: '#cfae68' }), 'thatch', { relief: 0.9 });
  const man = new Group();
  man.position.set(0, 0.22, 1.75);
  const skin = '#8a5634';
  const part = (geo: BufferGeometry, color: string, x = 0, y = 0, z = 0) => {
    const m = solid(geo, fabric, color);
    m.position.set(x, y, z);
    man.add(m);
    return m;
  };
  part(turned([[0.0, 0], [0.27, 0.01], [0.27, 0.12], [0.2, 0.24], [0.17, 0.3]], 14, 1.6), '#7b2f3b').scale.z = 1.25;
  part(turned([[0.165, 0.24], [0.19, 0.36], [0.215, 0.52], [0.2, 0.63], [0.12, 0.7], [0.06, 0.72]], 14, 1.6), '#5b86a0').scale.z = 0.72;
  part(smooth(turned([[0.055, 0.68], [0.055, 0.78]], 8, 1)), skin);
  part(smooth(new SphereGeometry(0.125, 14, 10)), skin, 0, 0.87, -0.01).scale.set(0.92, 1.1, 1);
  part(smooth(new SphereGeometry(0.128, 12, 8, 0, 7, 0, 1.45)), '#1b1714', 0, 0.89, 0.012);
  for (const x of [-1, 1]) {
    const hand = x > 0 ? V(0.2, 0.42, -0.34) : V(-0.06, 0.4, -0.4);
    const elbow = V(x * 0.3, 0.36, -0.1);
    part(tube([V(x * 0.19, 0.61, 0), V(x * 0.27, 0.48, -0.03), elbow], 0.062, 1.5, { sides: 8, steps: 5 }), '#5b86a0');
    part(smooth(tube([elbow, elbow.clone().lerp(hand, 0.5), hand], 0.036, 1, { sides: 7, steps: 5 })), skin);
    part(smooth(new SphereGeometry(0.048, 8, 6)), skin, hand.x, hand.y, hand.z);
    part(smooth(tube([V(x * 0.1, 0.1, -0.1), V(x * 0.15, 0.12, -0.42), V(x * 0.14, -0.06, -0.52)], 0.055, 1, { sides: 7, steps: 6 })), skin);
  }
  const hat = new Mesh(turned([[0.4, 0.93], [0.41, 0.945], [0.28, 1.03], [0.15, 1.13], [0.03, 1.23], [0.0, 1.235]], 20, 1.4), straw);
  man.add(hat);
  g.add(man);
  g.add(...pole([V(-0.08, 0.6, 1.4), V(0.9, 1.25, 0.6), V(1.75, 1.6, -0.1)], 0.014, 0.8, cane, { sides: 5, steps: 6 }));
  g.add(solid(tube([V(1.75, 1.6, -0.1), V(1.78, -0.2, -0.14)], 0.004, 1, { sides: 3 }), fabric, '#e8e4da'));

  // A basket with the catch, a heap of net, and the lamp at the stern.
  const basket = new Mesh(turned([[0.0, 0], [0.15, 0], [0.2, 0.16], [0.19, 0.24], [0.17, 0.23], [0.15, 0.1], [0, 0.09]], 16, 1.6), straw);
  basket.position.set(0, 0.0, 0.85);
  const net = new SphereGeometry(0.3, 20, 12);
  const p = net.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.72 + 0.6 * noise2(p.getX(i) * 9 + 5, p.getZ(i) * 9 + p.getY(i) * 11, 3);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.5, p.getZ(i) * k * 1.7);
  }
  net.computeVertexNormals();
  const heap = solid(scaleUV(net, 1.6, 1.1), fabric, '#4f8d7c');
  heap.position.set(0, 0.12, -1.2);
  g.add(basket, heap);
  const dark = '#2a2c30';
  g.add(...pole([V(0, 0.45, 2.55), V(0, 1.3, 2.6), V(0, 1.42, 2.78)], 0.02, 0.8, cane, { sides: 5, steps: 6 }));
  const lantern = lit(new Mesh(scaleUV(new CylinderGeometry(0.06, 0.07, 0.16, 10), 1, 1), new MeshBasicMaterial({ color: '#ffb347' })), { color: '#ffb04a', size: 1.7, power: 0.95 });
  lantern.position.set(0, 1.18, 2.8);
  const cap = solid(smooth(turned([[0.085, 0.08], [0.1, 0.085], [0.05, 0.14], [0.02, 0.17], [0.0, 0.2]], 10, 1)), fabric, dark);
  const foot = solid(smooth(turned([[0.0, -0.11], [0.09, -0.11], [0.09, -0.08], [0, -0.08]], 10, 1)), fabric, dark);
  for (const m of [cap, foot]) m.position.copy(lantern.position);
  g.add(lantern, cap, foot);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + 0.7;
    const at = V(Math.cos(a) * 0.082, 0, Math.sin(a) * 0.082).add(lantern.position);
    g.add(solid(smooth(tube([at.clone().setY(at.y - 0.1), at.clone().setY(at.y + 0.1)], 0.007, 1, { sides: 4 })), fabric, dark));
  }
  shadows(g, true, true);
  for (const s of sails) s.receiveShadow = false; // thin cloth would shade itself in stripes
  return g;
}

// ---------------------------------------------------------------- barrels

/** Barrel lying on its side (its axis is y, local +z hangs in the water): staves with recessed heads, and iron hoops. */
export function barrelParts(): { geometry: BufferGeometry; material: Material }[] {
  const SIDES = QUALITY.lite ? 16 : 24;
  const R = (y: number) => 0.62 * (1 + 0.17 * (1 - (y / 0.76) ** 2));
  const rim: [number, number][] = [[0, 0.7], [0.56, 0.7], [0.57, 0.76], [0.62, 0.765]];
  const ys = [-0.62, -0.42, -0.196, -0.19, 0, 0.19, 0.196, 0.42, 0.62];
  const geo = turned([...rim.map(([r, y]) => [r, -y] as const), ...ys.map((y) => [R(y), y] as const), ...rim.reverse()], SIDES, 1);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const head = Math.abs(p.getY(i)) > 0.69 && Math.hypot(p.getX(i), p.getZ(i)) < 0.565;
    // Boards run along the barrel; those of the heads run across.
    const around = uv.getX(i) / 4;
    if (head) uv.setXY(i, p.getX(i) * 0.6, p.getZ(i) * 0.9);
    else uv.setXY(i, p.getY(i) * 0.62 + 0.2, around * 4);
  }
  const red = new Color('#b8402c');
  const white = new Color('#efe6d2');
  const slime = new Color('#38452c');
  const c = new Color();
  tint(geo, (x, y, z) => {
    const wet = clamp((z - 0.02 + 0.22 * (noise2(x * 3 + 9, y * 5 + 4, 8) - 0.5)) / 0.3);
    return c.copy(Math.abs(y) < 0.193 ? white : red).lerp(slime, wet * 0.85);
  });
  const hoops = mergeGeometries([-0.62, -0.33, 0.33, 0.62].map((y) => hoop(R(y) - 0.004, y, 0.085, 0.02, SIDES)))!;
  return [{ geometry: geo, material: paintedWood() }, { geometry: hoops, material: iron() }];
}

// ---------------------------------------------------------------- bottles

/** Old sea glass around a rolled letter with a ribbon, closed with cork and wax. */
export function bottleParts(): { geometry: BufferGeometry; material: Material; glass?: boolean }[] {
  const glass = new MeshPhongMaterial({ color: '#6fbf9f', specular: '#ffffff', shininess: 110, transparent: true, opacity: 0.34, depthWrite: false });
  glass.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimGlass = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.2);
      diffuseColor.a = min(1.0, diffuseColor.a + 0.62 * rimGlass + dot(reflectedLight.directSpecular, vec3(0.6)));
      outgoingLight += vec3(0.2, 0.34, 0.3) * rimGlass;
      #include <opaque_fragment>`,
    );
  };
  glass.customProgramCacheKey = () => 'glass';
  const shell = turned([[0, -0.68], [0.2, -0.72], [0.27, -0.74], [0.31, -0.7], [0.325, -0.62], [0.325, 0.1], [0.3, 0.22], [0.22, 0.33], [0.13, 0.42], [0.11, 0.5], [0.11, 0.7], [0.145, 0.72], [0.145, 0.79], [0.11, 0.81]], 24, 1);
  const scroll: Vector3[][] = [];
  for (let i = 0; i <= 34; i++) {
    const a = (i / 34) * Math.PI * 4.4;
    const r = 0.07 + 0.09 * (i / 34);
    scroll.push([V(Math.cos(a) * r, -0.58, Math.sin(a) * r), V(Math.cos(a) * r, 0.26, Math.sin(a) * r)]);
  }
  const inside = [
    tint(loft(scroll, (i, j) => [i * 0.03, j * 0.6]), '#f3e3bb'),
    tint(smooth(new TorusGeometry(0.165, 0.022, 6, 20).rotateX(Math.PI / 2).translate(0, -0.16, 0)), '#c23a2b'),
    tint(smooth(new SphereGeometry(0.045, 8, 6).translate(0.18, -0.16, 0)), '#a52c20'),
    tint(turned([[0, 0.6], [0.1, 0.6], [0.112, 0.86], [0.1, 0.9], [0, 0.9]], 14, 2), '#a9793f'),
    tint(smooth(turned([[0.118, 0.76], [0.122, 0.83], [0.118, 0.89], [0.07, 0.915], [0, 0.92]], 14, 1)), '#8f2a20'),
  ];
  return [{ geometry: mergeGeometries(inside)!, material: linen() }, { geometry: shell, material: glass, glass: true }];
}

// ---------------------------------------------------------------- the whale

/** Humpback, 11 m: dark back, pleated pale throat, long knobbly flippers, a small fin and wide flukes. One draw call. */
export function whaleModel() {
  const g = new Group();
  const skin = hide();
  const COLS = QUALITY.lite ? 40 : 72;
  const ROWS = QUALITY.lite ? 30 : 52;
  const back = new Color('#5f7a8d');
  const flank = new Color('#9db4c0');
  const belly = new Color('#eef0ea');
  const groove = new Color('#8fa0a6');
  const c = new Color();
  /** Girth along the body (-1 snout .. 1 tail): a broad blunt head, a slim tail stock. */
  const girth = (z: number) => (z > 0 ? (1 - 0.86 * z ** 1.35) * Math.sqrt(1 - z * z) + 0.13 * z ** 6 : Math.max(0, 1 - z * z) ** 0.4 * (1 - 0.3 * z * z));
  const rows: Vector3[][] = [];
  const unit: Vector3[][] = [];
  for (let i = 0; i <= ROWS; i++) {
    const z = -Math.cos((i / ROWS) * Math.PI);
    const ring = Math.sqrt(Math.max(0, 1 - z * z));
    const full = girth(z);
    const row: Vector3[] = [];
    unit.push([]);
    for (let j = 0; j <= COLS; j++) {
      const a = (j / COLS) * Math.PI * 2;
      const x = Math.sin(a) * ring;
      const y = Math.cos(a) * ring;
      const jaw = z < -0.35 && y < 0 ? 1 + 0.16 * (-0.35 - z) : 1;
      // Throat pleats: every other column sits a little deeper.
      const pleat = clamp((-0.2 - y) * 5) * clamp((0.2 - z) * 4) * (j % 2) * 0.045;
      row.push(V(Math.sin(a) * 1.28 * full * (1 - pleat), Math.cos(a) * 1.22 * full * (z < 0 ? 1 - 0.18 * z * z : 1) * jaw * (1 - pleat) - 0.12 * z * z, z * 5.4));
      unit[i].push(V(x, y, z));
    }
    rows.push(row);
  }
  const body = loft(
    rows,
    (_i, j, p) => [(j / COLS) * 3, p.z * 0.34],
    (i, j) => {
      const { x, y, z } = unit[i][j];
      const patch = noise2(x * 3 + z * 7 + 20, y * 3 + z * 4 + 20, 21);
      c.copy(flank).lerp(back, clamp(y * 1.5 + 0.45 + (patch - 0.5) * 0.9));
      const pale = clamp((-0.16 - y + (patch - 0.5) * 0.5) * 3.4) * (z < 0.3 ? 1 : clamp(1.2 - z * 1.6));
      c.lerp(z < 0.15 && j % 2 ? groove : belly, pale);
      // The line of the mouth, from the snout to below the eye.
      const lip = Math.abs(y - (-0.05 - 0.22 * clamp((z + 0.95) * 2.2)));
      if (z < -0.55) c.multiplyScalar(1 - 0.55 * clamp(1 - lip / 0.055));
      return c;
    },
  );
  g.add(new Mesh(closeSeam(body, COLS + 1), skin));

  const dark = '#66808f';
  const pair = (geo: BufferGeometry, place: (m: Mesh, s: number) => void) => {
    for (const s of [1, -1]) {
      const m = new Mesh(s > 0 ? geo : mirrored(geo), skin);
      place(m, s);
      g.add(m);
    }
  };
  const flipper = fin(3.2, 0.13, (s) => [-0.42 + 0.62 * s ** 1.5 + 0.045 * Math.sin(s * 27) * (1 - s), 0.45 + 0.42 * s ** 1.6 - 0.12 * s, -0.42 * s * s], 0.3, 22);
  tint(flipper, (x, y, z) => c.set('#5d7686').lerp(belly, clamp(0.35 + x * 0.22 + (noise2(x * 2.3 + 3, z * 4 + 6, 4) - 0.5) * 1.2 - y * 0.6)));
  pair(flipper, (m, s) => {
    m.position.set(s * 0.86, -0.5, -2.25);
    m.rotation.set(0.12, s * -0.38, s * -0.2);
  });
  const fluke = fin(2.15, 0.13, (s) => [4.55 + 1.25 * s ** 1.25, 5.62 + 0.42 * Math.sin(s * 2.5) + 0.07 * Math.sin(s * 30) * (1 - s), -0.11 + 0.16 * s * s], 0.3, 18);
  tint(fluke, (x, _y, z) => c.set(dark).lerp(flank, clamp((noise2(x * 2 + 8, z * 2, 9) - 0.35) * 1.5)));
  pair(fluke, () => {});
  const dorsal = new Mesh(tint(fin(0.62, 0.13, (s) => [-0.75 + 1.05 * s ** 0.8, 0.5 + 0.12 * s, 0], 0.3), dark), skin);
  dorsal.rotation.z = Math.PI / 2;
  dorsal.position.set(0, 0.92, 1.45);
  g.add(dorsal);

  const lump = (x: number, y: number, z: number, r: number, color: string, flat = 1) => {
    const m = new Mesh(tint(scaleUV(new SphereGeometry(r, 9, 7), 0.4, 0.2), color), skin);
    m.position.set(x, y, z);
    m.scale.y = flat;
    g.add(m);
  };
  for (const s of [-1, 1]) {
    lump(s * 0.86, -0.12, -3.4, 0.13, '#3b4d5b');
    lump(s * 0.965, -0.12, -3.42, 0.055, '#0d1013');
    lump(s * 0.075, 0.84, -3.05, 0.085, '#4a5f6d', 0.6); // blowhole
  }
  // Knobs on the snout, in three rows, some with barnacles.
  for (let i = 0; i < 18; i++) {
    const row = (i % 3) - 1;
    const z = -4.95 + Math.floor(i / 3) * 0.27;
    const k = girth(z / 5.4);
    const a = row * 0.55;
    lump(Math.sin(a) * 1.28 * k, Math.cos(a) * 1.22 * k * (1 - 0.18 * (z / 5.4) ** 2) - 0.12 * (z / 5.4) ** 2 - 0.035, z, 0.07 + (i % 4) * 0.008, i % 5 ? '#6f8796' : '#dcded2', 0.8);
  }
  mergeStatic(g);
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return g;
}

