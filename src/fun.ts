/**
 * Things that make the sea fun: the race course (flag gates + guide arrow), a pod of dolphins that
 * joins the boat on open water, and a kraken that rises from its whirlpool when you come too close.
 * Everything is procedural geometry; animation runs on the CPU (few instances) or in the vertex shader.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  type Camera,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GATE_HALF_WIDTH, KRAKEN, rng, WORLD_RADIUS, ZONES, type Gate, type RaceId, type RaceState } from './layout';
import type { CircleCollider } from './sim';
import { AIR_UNIFORMS } from './air';
import { CLOUD_ASPECT, cloudNoise, loadClouds } from './clouds';
import { hide, scaleUV, tint, turned } from './craft';
import { QUALITY } from './quality';
import { cloth, dress, paintedSteel } from './surfaces';
import type { WaveSample } from './water';
import { noise2, texturize } from './world';

type Sea = (x: number, z: number) => WaveSample;
const UP = new Vector3(0, 1, 0);

export interface BoatView {
  x: number;
  z: number;
  heading: number;
  u: number;
}

/** Vertex colours chosen from the vertex position. */
function paint(geo: BufferGeometry, pick: (x: number, y: number, z: number) => string) {
  const p = geo.attributes.position;
  const c = new Color();
  const cols: number[] = [];
  for (let i = 0; i < p.count; i++) {
    c.set(pick(p.getX(i), p.getY(i), p.getZ(i)));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
}

// ---------------------------------------------------------------- race course

const GATE_COLORS = {
  next: new Color('#ffd23f'),
  then: new Color('#f2a13a'),
  done: new Color('#6cc46a'),
  idle: new Color('#fff6e4'),
  start: new Color('#d8432f'),
};

/** Red and white post, 3.8 m: every band is its own piece, so the colours meet in a sharp line. */
function postGeometry() {
  const BANDS = 8;
  const h = 3.8 / BANDS;
  const r = (i: number) => 0.13 - (0.02 * i) / BANDS;
  return mergeGeometries(
    Array.from({ length: BANDS }, (_, i) => {
      const band = new CylinderGeometry(r(i + 1), r(i), h, 8, 1, i < BANDS - 1).translate(0, h * (i + 0.5), 0);
      paint(band, () => (i % 2 ? '#d8432f' : '#f7f2e8'));
      return scaleUV(band, 0.34, 0.21, 0, i * 0.21);
    }),
  )!;
}

/** Swallow-tailed pennant, hoist edge against the post: a canvas sleeve at the hoist and a red stripe. */
function pennantGeometry() {
  // One strip per colour, so the stripe has sharp edges: [from, to, colour, segments] along the length.
  const strips = [
    [0, 0.1, '#c9b48f', 1],
    [0.1, 0.24, '#ffffff', 1],
    [0.24, 0.42, '#e2553f', 2],
    [0.42, 1, '#ffffff', 5],
  ] as const;
  const g = mergeGeometries(
    strips.map(([from, to, colour, segments]) => {
      const strip = new PlaneGeometry((to - from) * 1.5, 0.86, segments, 2).translate((from + to) * 0.75, 0, 0);
      paint(strip, () => colour);
      return scaleUV(strip, to - from, 0.6, from);
    }),
  )!;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const u = x / 1.5;
    const v = Math.abs(y) / 0.43;
    p.setXY(i, 0.08 + x - u * u * (1 - v) * 0.42, y * (1 - u * 0.22)); // tail notch, slight taper
  }
  return g;
}

/** Flag gates of one course. Colours and light pillars only appear while that course is being raced. */
export function createRaceCourse(id: RaceId, RACE: Gate[]) {
  const n = RACE.length * 2;
  const posts = new InstancedMesh(postGeometry(), paintedSteel({ relief: 0.5 }, true), n);
  const floatGeo = scaleUV(new CylinderGeometry(0.45, 0.6, 0.7, 14), 1.4, 0.32);
  const floats = new InstancedMesh(floatGeo, paintedSteel({ tint: '#f4efe6' }), n);
  const clothTime = { value: 0 };
  const flags = new InstancedMesh(pennantGeometry(), dress(cloth(new MeshLambertMaterial({ vertexColors: true }), clothTime), 'sailcloth', { relief: 0.6 }), n);
  for (let i = 0; i < n; i++) flags.setColorAt(i, GATE_COLORS.idle);
  posts.castShadow = floats.castShadow = flags.castShadow = true;
  posts.frustumCulled = floats.frustumCulled = flags.frustumCulled = false;

  // Checkered banner over the start/finish gate.
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 16; x++)
    for (let y = 0; y < 2; y++) {
      ctx.fillStyle = (x + y) % 2 ? '#1b1b1b' : '#f7f3ea';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const banner = new Mesh(new BoxGeometry(GATE_HALF_WIDTH * 2, 0.7, 0.08), new MeshBasicMaterial({ map: tex }));

  // Light pillars on the gate to sail through next.
  const beamMat = new MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.28, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true });
  const beamGeo = new CylinderGeometry(0.45, 0.45, 16, 12, 1, true);
  beamGeo.translate(0, 8, 0);
  const beams = [new Mesh(beamGeo, beamMat), new Mesh(beamGeo, beamMat)];

  const group = new Group();
  group.add(posts, floats, flags, banner, ...beams);
  const o = new Object3D();
  const p = new Vector3();
  const tip = new Vector3();
  const tilt = new Quaternion();
  const yaw = new Quaternion();

  const colorFor = (i: number, r: RaceState) => {
    if (r.phase !== 'racing' || r.course !== id) return i === 0 ? GATE_COLORS.start : GATE_COLORS.idle;
    if (i === r.next) return GATE_COLORS.next;
    if (i === (r.next + 1) % RACE.length) return GATE_COLORS.then;
    if (i === 0) return GATE_COLORS.start;
    return r.next === 0 || i < r.next ? GATE_COLORS.done : GATE_COLORS.idle;
  };

  return {
    group,
    update(t: number, sea: Sea, race: RaceState) {
      clothTime.value = t;
      const active = race.phase === 'racing' && race.course === id;
      const target = active ? race.next : -1;
      RACE.forEach((g, i) => {
        const rx = Math.cos(g.heading);
        const rz = -Math.sin(g.heading);
        const col = colorFor(i, race);
        let ySum = 0;
        for (const side of [-1, 1]) {
          const k = i * 2 + (side > 0 ? 1 : 0);
          p.set(g.x + rx * side * GATE_HALF_WIDTH, 0, g.z + rz * side * GATE_HALF_WIDTH);
          const w = sea(p.x, p.z);
          ySum += w.h;
          o.position.set(p.x, w.h, p.z);
          o.rotation.set(-w.sz * 0.6, 0, w.sx * 0.6);
          o.updateMatrix();
          floats.setMatrixAt(k, o.matrix);
          o.position.y = w.h + 0.2;
          o.updateMatrix();
          posts.setMatrixAt(k, o.matrix);
          // Flag hangs from the top of the post, so it leans with the post instead of floating beside it.
          tilt.setFromEuler(o.rotation);
          tip.set(0, 3.35, 0).applyQuaternion(tilt);
          o.position.set(p.x + tip.x, w.h + 0.2 + tip.y, p.z + tip.z);
          yaw.setFromAxisAngle(UP, g.heading + Math.PI / 2 + Math.sin(t * 1.3 + k) * 0.22);
          o.quaternion.copy(tilt).multiply(yaw);
          o.updateMatrix();
          flags.setMatrixAt(k, o.matrix);
          flags.setColorAt(k, col);
          if (i === target) beams[side > 0 ? 1 : 0].position.set(p.x, w.h, p.z);
        }
        if (i === 0) {
          banner.position.set(g.x, ySum / 2 + 3.2, g.z);
          banner.rotation.y = g.heading;
        }
      });
      beams[0].visible = beams[1].visible = active;
      beamMat.opacity = 0.2 + 0.12 * Math.sin(t * 4);
      posts.instanceMatrix.needsUpdate = floats.instanceMatrix.needsUpdate = flags.instanceMatrix.needsUpdate = true;
      if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
    },
  };
}

/** Chevron floating over the boat, pointing at where to go. */
export function createArrow() {
  // A brass compass needle: bevelled to a ridge, half of it red enamel, on a dark bronze back plate.
  const needle = (grow: number, ridge: number, paint: (left: boolean, tail: boolean) => string) => {
    const tip = [0, 0, 1.45 + grow * 1.7];
    const right = [-0.82 - grow, 0, -0.75 - grow];
    const notch = [0, 0, -0.28 - grow * 0.6];
    const left = [0.82 + grow, 0, -0.75 - grow];
    const pos: number[] = [];
    const col: number[] = [];
    const c = new Color();
    for (const side of [1, -1]) {
      const top = [0, ridge * side, 0.12];
      const faces: [number[], number[], boolean, boolean][] = [[left, tip, true, false], [tip, right, false, false], [right, notch, false, true], [notch, left, true, true]];
      for (const [p, q, isLeft, tail] of faces) {
        pos.push(...(side > 0 ? p : q), ...(side > 0 ? q : p), ...top);
        c.set(paint(isLeft, tail));
        for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const group = new Group();
  const mat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: '#5a3c12', emissiveIntensity: 0.55 }); // still readable at night
  const plate = new Mesh(needle(0.13, 0.1, () => '#4a2c12'), mat);
  const body = new Mesh(needle(0, 0.3, (left, tail) => (tail ? '#a8752c' : left ? '#f2c65c' : '#c23a22')), mat);
  group.add(plate, body);
  group.visible = false;
  return {
    group,
    /** Points from (x, z) towards (tx, tz); hidden when `show` is false. */
    update(t: number, x: number, y: number, z: number, tx: number, tz: number, show: boolean) {
      group.visible = show;
      if (!show) return;
      const dx = tx - x;
      const dz = tz - z;
      const d = Math.hypot(dx, dz) || 1;
      group.position.set(x + (dx / d) * 3.4, y + 3 + Math.sin(t * 4) * 0.2, z + (dz / d) * 3.4);
      group.rotation.y = Math.atan2(dx, dz);
    },
  };
}

// ---------------------------------------------------------------- dolphins

/** Smooth noise in [0, 1] for painting the dolphin skin. */
const skinNoise = (x: number, y: number, z: number) =>
  0.5 + 0.25 * Math.sin(x * 9.1 + z * 3.7) * Math.sin(y * 7.3 - z * 5.1) + 0.25 * Math.sin(z * 13.7 + x * 4.3 + y * 2.1);

/**
 * Bottlenose dolphin: one smooth body (head, melon and tail stock shaped from a sphere), countershaded skin
 * (dark back, grey flank with a soft cape line, pale belly, speckles), eyes, curved dorsal fin, flippers, flukes.
 */
function dolphinMesh() {
  const g = new Group();
  const geo = new SphereGeometry(1, 32, 20);
  const p = geo.attributes.position;
  const back = new Color('#3e5f75');
  const flank = new Color('#7d9db1');
  const belly = new Color('#e9eef0');
  const c = new Color();
  const cols: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    // Countershading with a wavy cape line, plus fine speckles.
    const cape = 0.22 + 0.12 * Math.sin(z * 4 + 1) - 0.1 * z;
    c.copy(flank).lerp(back, Math.min(1, Math.max(0, (y - cape) * 4 + 0.5)));
    c.lerp(belly, Math.min(1, Math.max(0, (-0.25 - y) * 4 + 0.5)));
    const k = 0.9 + 0.18 * skinNoise(x, y, z);
    cols.push(c.r * k, c.g * k, c.b * k);
    // Shape: fat front, long tapering tail stock, rounded melon, slightly flattened sides.
    const taper = z > 0 ? 1 - 0.78 * z ** 1.6 : 1 - 0.3 * z * z;
    const melon = z < -0.6 ? 1 + 0.12 * Math.max(0, y) : 1;
    p.setXYZ(i, x * 0.4 * taper, y * 0.42 * taper * melon - 0.06 * z * z, z * 1.6);
  }
  geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const skin = new MeshLambertMaterial({ vertexColors: true });
  const dark = new MeshLambertMaterial({ color: '#3e5f75' });
  g.add(new Mesh(geo, skin));

  // Rostrum (beak) and the smile line.
  const beak = new Mesh(new CylinderGeometry(0.1, 0.16, 0.5, 12), new MeshLambertMaterial({ color: '#8fa9ba' }));
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, -0.08, -1.72);
  g.add(beak);
  for (const s of [-1, 1]) {
    const eye = new Mesh(new SphereGeometry(0.055, 8, 6), new MeshBasicMaterial({ color: '#101820' }));
    eye.position.set(s * 0.25, 0.04, -1.2);
    g.add(eye);
    const pec = new Mesh(new SphereGeometry(0.3, 10, 6), dark);
    pec.scale.set(1, 0.12, 0.45);
    pec.position.set(s * 0.42, -0.22, -0.55);
    pec.rotation.set(0.2, s * -0.5, s * 0.45);
    g.add(pec);
    const fluke = new Mesh(new SphereGeometry(0.42, 12, 6), dark);
    fluke.scale.set(1, 0.08, 0.42);
    fluke.position.set(s * 0.33, 0, 1.68);
    fluke.rotation.y = s * -0.45;
    g.add(fluke);
  }
  // Curved dorsal fin: a swept triangle with thickness.
  const fin = new Shape();
  fin.moveTo(-0.32, 0);
  fin.quadraticCurveTo(-0.05, 0.25, 0.3, 0.62);
  fin.quadraticCurveTo(0.12, 0.25, 0.3, 0);
  fin.closePath();
  const finGeo = new ShapeGeometry(fin, 6);
  const finMesh = new Mesh(finGeo, new MeshLambertMaterial({ color: '#3e5f75', side: DoubleSide }));
  finMesh.rotation.y = -Math.PI / 2; // tip swept back (+z)
  finMesh.position.set(0, 0.32, 0.1);
  g.add(finMesh);
  texturize(g, 2.4, 0.12, 5);
  g.traverse((m) => (m.castShadow = true));
  return g;
}

interface Dolphin {
  mesh: Group;
  pos: Vector3;
  vel: Vector3;
  side: number;
  ahead: number;
  phase: number;
  wasOut: boolean;
}

/**
 * A pod of three dolphins. Every so often, while the boat cruises on open water, they come alongside,
 * leap in turn for a while, then peel away.
 */
export function createDolphins(events: { splash(x: number, z: number): void; leap(): void }) {
  const group = new Group();
  const pod: Dolphin[] = [
    { side: -6, ahead: 6, phase: 0 },
    { side: 6.5, ahead: 3, phase: 0.33 },
    { side: -9, ahead: -1, phase: 0.66 },
  ].map((d) => {
    const mesh = dolphinMesh();
    group.add(mesh);
    return { mesh, pos: new Vector3(), vel: new Vector3(), wasOut: false, ...d };
  });
  group.visible = false;
  let cooldown = 10; // first visit soon after setting sail
  let life = -10;
  const away = new Vector3();

  return {
    group,
    get active() {
      return life > 0;
    },
    /** Debug: bring the pod at the next chance. */
    summon() {
      cooldown = 0;
      life = -10;
    },
    update(dt: number, t: number, boat: BoatView, sea: Sea, openWater: boolean) {
      const fx = -Math.sin(boat.heading);
      const fz = -Math.cos(boat.heading);
      const rx = Math.cos(boat.heading);
      const rz = -Math.sin(boat.heading);
      // Close to land the pod gives up and heads back out to sea.
      if (life > 0 && !openWater) life = 0;
      if (life > 0) life -= dt;
      else if (life > -5) life -= dt; // swimming away
      else {
        group.visible = false;
        cooldown -= dt;
        if (cooldown > 0 || Math.abs(boat.u) < 4 || !openWater) return;
        life = 14;
        cooldown = 25 + Math.random() * 25;
        away.set(rx, 0, rz).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
        for (const d of pod) d.pos.set(boat.x + rx * d.side * 1.6 - fx * 10, -2, boat.z + rz * d.side * 1.6 - fz * 10);
        group.visible = true;
      }
      const leaving = life <= 0;
      for (const d of pod) {
        const tx = leaving ? d.pos.x + away.x * 30 + fx * 10 : boat.x + fx * d.ahead + rx * d.side;
        const tz = leaving ? d.pos.z + away.z * 30 + fz * 10 : boat.z + fz * d.ahead + rz * d.side;
        const dx = tx - d.pos.x;
        const dz = tz - d.pos.z;
        const dist = Math.hypot(dx, dz) || 1;
        const speed = Math.min(20, Math.max(Math.abs(boat.u) * 1.05, dist * 1.4));
        const k = 1 - Math.exp(-2.5 * dt);
        d.vel.x += ((dx / dist) * speed - d.vel.x) * k;
        d.vel.z += ((dz / dist) * speed - d.vel.z) * k;
        d.pos.x += d.vel.x * dt;
        d.pos.z += d.vel.z * dt;

        // Leap cycle: out of the water for 40% of it, hidden below the (opaque) surface the rest.
        const cyc = (t * 0.42 + d.phase) % 1;
        // No leaping near islands (shallow water, and it would look like they jump onto the beach).
        const nearLand = ZONES.some((z) => Math.hypot(d.pos.x - z.x, d.pos.z - z.z) < z.r + 16);
        const out = cyc < 0.4 && life > -2.5 && !nearLand;
        const s = cyc / 0.4;
        const surface = sea(d.pos.x, d.pos.z).h;
        d.pos.y = out ? surface - 0.9 + Math.sin(s * Math.PI) * 2.8 : surface - 2.5;
        if (out !== d.wasOut) {
          events.splash(d.pos.x, d.pos.z);
          if (out && Math.random() < 0.4) events.leap();
          d.wasOut = out;
        }
        d.mesh.position.copy(d.pos);
        d.mesh.rotation.set(out ? Math.cos(s * Math.PI) * 0.75 : 0, Math.atan2(-d.vel.x, -d.vel.z), 0, 'YXZ');
      }
    },
  };
}

// ---------------------------------------------------------------- kraken

export interface KrakenEvent {
  /** It started rising this frame. */
  rose?: boolean;
  /** A tentacle slammed the boat: push it this way (unit vector). */
  slam?: { x: number; z: number };
}

/** Eight tentacles (one instanced draw call, bent in the vertex shader) and a head with yellow eyes. */
/** Cannonballs it takes to send the Kraken home. */
const KRAKEN_HITS = 3;

export function createKraken() {
  const uTime = { value: 0 };
  const sides = QUALITY.lite ? 10 : 18;
  const arm = scaleUV(new CylinderGeometry(0.03, 0.62, 7, sides, 36).translate(0, 3.5, 0), 1, 2.2);
  const plum = new Color('#84407a');
  const night = new Color('#452250');
  const flesh = new Color('#d79aa6');
  const c = new Color();
  tint(arm, (x, y, z) => {
    const r = 0.62 - (0.59 * y) / 7;
    const blotch = noise2(x * 4 + 9, y * 1.7 + z * 3, 6);
    return c.copy(plum).lerp(night, Math.max(0, z / r) * 0.6 + (blotch - 0.4) * 0.8).lerp(flesh, Math.min(1, Math.max(0, (-z / r - 0.35) * 1.8)));
  });
  // Two rows of suckers on the inner side (local -z), smaller towards the tip.
  const suckers: BufferGeometry[] = [];
  const COUNT = QUALITY.lite ? 9 : 15;
  for (let i = 0; i < COUNT; i++) {
    const y = 0.7 + 5.9 * (i / COUNT) ** 0.92;
    const r = 0.62 - (0.59 * y) / 7;
    for (const s of [-1, 1]) {
      const cup = turned([[0, 0.25], [0.45, 0.3], [0.8, 0.62], [1, 0.45], [1.05, 0]], 9, 0.3).scale(r * 0.27, r * 0.24, r * 0.27);
      tint(cup, (x, _y, z) => (Math.hypot(x, z) < r * 0.13 ? '#8a4a5c' : '#ecc3c4'));
      suckers.push(cup.rotateX(-Math.PI / 2).rotateY(s * 0.45).translate(-s * Math.sin(0.45) * r * 0.97, y + (s > 0 ? 0.16 * r : 0), -Math.cos(0.45) * r * 0.97));
    }
  }
  const geo = mergeGeometries([arm, ...suckers])!;
  const mat = dress(new MeshLambertMaterial({ vertexColors: true }), 'whaleskin', { relief: 1.3 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader =
      'uniform float uTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.3;
          float k = position.y / 7.0;
          transformed.z += k * k * (2.0 + 1.3 * sin(uTime * 1.3 + ph));
          transformed.x += k * k * 1.5 * sin(uTime * 2.0 + ph + k * 4.0);
          transformed.z -= pow(k, 4.0) * 2.6 * (0.5 + 0.5 * sin(uTime * 1.05 + ph));
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'kraken';

  const N = 8;
  const RING = 5.4;
  const tentacles = new InstancedMesh(geo, mat, N);
  const o = new Object3D();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.2;
    o.position.set(Math.cos(a) * RING, -0.8, Math.sin(a) * RING);
    o.rotation.set(0, Math.atan2(Math.cos(a), Math.sin(a)), 0); // local +z faces outwards
    o.scale.setScalar(0.85 + (i % 3) * 0.12);
    o.updateMatrix();
    tentacles.setMatrixAt(i, o.matrix);
  }
  tentacles.frustumCulled = false;
  tentacles.castShadow = true;

  const head = new Group();
  head.position.y = 1.1;
  // A lumpy mantle that hangs over the brows; same skin as the arms.
  const mantle = scaleUV(new SphereGeometry(2.8, QUALITY.lite ? 28 : 48, QUALITY.lite ? 20 : 32), 5, 3);
  const mp = mantle.attributes.position;
  for (let i = 0; i < mp.count; i++) {
    const [x, y, z] = [mp.getX(i) / 2.8, mp.getY(i) / 2.8, mp.getZ(i) / 2.8];
    const brow = 0.16 * Math.exp(-((y - 0.42) ** 2) / 0.02) * Math.max(0, -z);
    const k = 1 + brow + 0.1 * (noise2(Math.abs(x) * 5 + 3, y * 5 + z * 4 + 20, 12) - 0.5) + 0.05 * Math.sin(y * 9) * Math.max(0, z);
    mp.setXYZ(i, mp.getX(i) * k, mp.getY(i) * k, mp.getZ(i) * k);
  }
  mantle.computeVertexNormals();
  tint(mantle, (x, y, z) => c.copy(plum).lerp(night, 0.25 + y * 0.2 + (noise2(x + 9, y + z * 0.7 + 9, 7) - 0.5) * 1.3).lerp(flesh, Math.max(0, -y * 0.16)));
  const skull = new Mesh(mantle, hide());
  skull.scale.set(1, 0.8, 1.15);
  skull.castShadow = true;
  head.add(skull);
  // Eyes with a slit like an octopus: amber that darkens towards the rim, under heavy lids.
  const ball = tint(new SphereGeometry(0.62, 48, 32), (x, y, z) => {
    if (z > -0.3 || (Math.abs(y) < 0.085 + 0.03 * Math.cos(x * 9) && Math.abs(x) < 0.36)) return c.set('#120a10');
    const r = Math.hypot(x, y) / 0.55;
    return c.set('#ffdc5a').lerp(plum, Math.max(0, r - 0.55) * 1.6).multiplyScalar(0.88 + 0.16 * Math.sin(Math.atan2(y, x) * 24));
  });
  const lid = tint(scaleUV(new SphereGeometry(0.74, 24, 10, 0, Math.PI * 2, 0, 1.2), 2, 0.6), (_x, y) => c.copy(night).lerp(plum, y));
  for (const s of [-1, 1]) {
    const eye = new Mesh(ball, new MeshBasicMaterial({ vertexColors: true }));
    eye.position.set(s * 1.15, 0.5, -2.72);
    eye.rotation.y = s * -0.22;
    const brow = new Mesh(lid, skull.material);
    brow.position.copy(eye.position);
    brow.rotation.set(0.05, 0, s * 0.32);
    brow.castShadow = true;
    head.add(eye, brow);
  }

  const rising = new Group();
  rising.add(tentacles, head);
  const group = new Group();
  group.position.set(KRAKEN.x, 0, KRAKEN.z);
  group.add(rising);
  rising.position.y = -9;

  // Colliders exist only while it is up; parked far away otherwise.
  const colliders: CircleCollider[] = [{ x: 1e5, z: 1e5, r: 2.6 }, ...Array.from({ length: N }, () => ({ x: 1e5, z: 1e5, r: 0.8 }))];
  let rise = 0;
  let awake = false;
  let cooldown = 0;
  let hits = 0;
  /** Seconds it stays down after losing a fight. */
  let beaten = 0;
  let flinch = 0;

  return {
    group,
    colliders,
    /** A cannonball at this point would hit it. */
    struck(x: number, z: number, y: number) {
      return rise > 0.55 && !beaten && y < 6 && Math.hypot(x - KRAKEN.x, z - KRAKEN.z) < 5.6;
    },
    /** Takes a hit. True when it has had enough and sinks away. */
    hurt() {
      if (beaten) return false;
      flinch = 1;
      if (++hits < KRAKEN_HITS) return false;
      hits = 0;
      beaten = 75;
      return true;
    },
    /** 0 (asleep under the whirlpool) .. 1 (fully risen); the water shader uses it too. */
    get rise() {
      return rise;
    },
    update(dt: number, t: number, boat: BoatView, sea: Sea): KrakenEvent {
      uTime.value = t;
      const ev: KrakenEvent = {};
      const dx = boat.x - KRAKEN.x;
      const dz = boat.z - KRAKEN.z;
      const dist = Math.hypot(dx, dz);
      const wasAwake = awake;
      beaten = Math.max(0, beaten - dt);
      flinch = Math.max(0, flinch - dt * 1.6);
      awake = !beaten && (dist < 34 || (awake && dist < 46));
      if (!awake && !beaten) hits = 0;
      if (awake && !wasAwake) ev.rose = true;
      rise += ((awake ? 1 : 0) - rise) * (1 - Math.exp(-(awake ? 1.2 : 0.6) * dt));
      rising.position.y = -9 * (1 - rise) + sea(KRAKEN.x, KRAKEN.z).h * 0.6 + Math.sin(t * 0.9) * 0.25;
      rising.position.y -= Math.sin(flinch * Math.PI) * 1.6;
      rising.rotation.z = Math.sin(flinch * 22) * flinch * 0.09;
      rising.visible = rise > 0.01;
      head.rotation.y = Math.atan2(-dx, -dz); // eyes (local -z) look at the boat
      const up = rise > 0.6;
      colliders[0].x = up ? KRAKEN.x : 1e5;
      colliders[0].z = up ? KRAKEN.z : 1e5;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 + 0.2;
        colliders[i + 1].x = up ? KRAKEN.x + Math.cos(a) * (RING + 1.5) : 1e5;
        colliders[i + 1].z = up ? KRAKEN.z + Math.sin(a) * (RING + 1.5) : 1e5;
      }
      cooldown -= dt;
      if (rise > 0.85 && dist < 13 && cooldown <= 0) {
        cooldown = 2.4;
        ev.slam = { x: dx / (dist || 1), z: dz / (dist || 1) };
      }
      return ev;
    },
  };
}

// ---------------------------------------------------------------- race office (Mini-games island)
// ---------------------------------------------------------------- storm wall

/** Where the storm starts to close in (the ship sinks at WORLD_RADIUS). */
export const STORM_START = WORLD_RADIUS - 26;


/**
 * A ring of storm clouds around the edge of the map: the same Blender-rendered cumulus as the sky, as upright cards
 * that turn to the camera. Thin mist where the storm starts, a thick bank past the point of no return and a dark
 * wall behind it. One instanced draw.
 *
 * Clouds never pop away: a cloud between the camera and the ship turns see-through, so the ship sinks into
 * the storm as more of them stack up in front of it, and a cloud only fades once the camera is inside it.
 * They are drawn back to front every frame so the see-through ones blend over the ones behind.
 */
export function createStormWall() {
  const rand = rng(7331);
  type Cloud = { a: number; r: number; y: number; size: number; drift: number; phase: number; cell: number; tint: Color; dist: number };
  const clouds: Cloud[] = [];
  const add = (count: number, rMin: number, rMax: number, sMin: number, sMax: number, yMin: number, yMax: number, tint: string, drift: number) => {
    for (let i = 0; i < count; i++) {
      clouds.push({
        a: rand() * Math.PI * 2,
        r: rMin + rand() * (rMax - rMin),
        y: yMin + rand() * (yMax - yMin),
        size: sMin + rand() * (sMax - sMin),
        drift: drift * (0.8 + rand() * 0.4),
        phase: rand() * 6.28,
        cell: Math.floor(rand() * 4),
        tint: new Color(tint).multiplyScalar(0.92 + rand() * 0.14),
        dist: 0,
      });
    }
  };
  add(50, STORM_START + 7, WORLD_RADIUS - 1, 2, 3.4, 0.4, 1.4, '#f4f6f8', 0.006); // mist where it starts
  add(95, WORLD_RADIUS + 2, WORLD_RADIUS + 26, 4.5, 7.5, 1.6, 4.5, '#e2e8ef', 0.0045); // the bank
  add(70, WORLD_RADIUS + 22, WORLD_RADIUS + 58, 8, 13, 5, 12, '#c3cedb', 0.003); // far wall

  const geo = new PlaneGeometry(1, 1);
  const attr = (size: number) => new InstancedBufferAttribute(new Float32Array(clouds.length * size), size);
  const place = attr(4); // centre, width
  const look = attr(4); // tint, alpha
  const cell = attr(2);
  geo.setAttribute('aPlace', place);
  geo.setAttribute('aLook', look);
  geo.setAttribute('aCell', cell);
  const uniforms = { ...UniformsUtils.clone(UniformsLib.fog), ...AIR_UNIFORMS, uAtlas: { value: null as Texture | null }, uFlash: { value: 0 } };
  const mat = new ShaderMaterial({
    uniforms,
    fog: true,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aPlace, aLook;
      attribute vec2 aCell;
      varying vec2 vAtlas;
      varying vec4 vLook;
      varying float vAbove;
      #include <fog_pars_vertex>
      void main() {
        // Cards stand upright but lean a little towards a camera that looks down on them.
        vec3 toCam = cameraPosition - aPlace.xyz;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
        vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(toCam, right)), 0.5));
        vec3 w = aPlace.xyz + (right * position.x + up * (position.y + 0.3) * ${CLOUD_ASPECT.toFixed(4)}) * aPlace.w;
        vAbove = w.y;
        vAtlas = (uv + aCell) * 0.5;
        vLook = aLook;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform float uFlash;
      varying vec2 vAtlas;
      varying vec4 vLook;
      varying float vAbove;
      #include <fog_pars_fragment>
      void main() {
        vec4 c = texture2D(uAtlas, vAtlas);
        // Melt into the sea instead of being cut off by it.
        float a = c.a * vLook.a * smoothstep(-0.2, 1.6, vAbove);
        if (a < 0.004) discard;
        gl_FragColor = vec4(c.rgb * vLook.rgb + uFlash * vec3(0.5, 0.55, 0.7), a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new InstancedMesh(geo, mat, clouds.length);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  loadClouds().then(
    (atlas) => {
      uniforms.uAtlas.value = atlas;
      mesh.visible = true;
    },
    () => {}, // the darkening sky and the veil still announce the storm
  );
  const group = new Group();
  group.add(mesh);

  // Inside the storm: a fog over the whole view, in soft wisps, thick enough to swallow the ship.
  const veilUniforms = {
    uNoise: { value: cloudNoise() },
    uTime: { value: 0 },
    uOffset: { value: new Vector3() },
    uAmount: { value: 0 },
    uColor: { value: new Color('#c3cad3') },
    uFlash: { value: 0 },
  };
  const veil = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: veilUniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime, uAmount, uFlash;
        uniform vec3 uOffset, uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * vec2(1.6, 1.0);
          float a = texture2D(uNoise, p * 0.45 + uOffset.xz * 0.006 + vec2(uTime * 0.012, 0.0)).r;
          float b = texture2D(uNoise, p * 0.9 + uOffset.xz * 0.01 - vec2(0.0, uTime * 0.018)).g;
          // Drifting thick and thin patches with soft edges, like the clouds around them.
          float wisps = smoothstep(0.25, 0.75, a * 0.65 + b * 0.35);
          float edge = smoothstep(0.2, 0.75, length(vUv - 0.5));
          float alpha = uAmount * mix(0.78, 1.0, wisps * 0.6 + edge * 0.4);
          vec3 col = uColor * (0.94 + wisps * 0.1) + uFlash * vec3(0.45, 0.5, 0.65);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
          #include <colorspace_fragment>
        }`,
    }),
  );
  veil.frustumCulled = false;
  veil.renderOrder = 20;
  veil.visible = false;
  group.add(veil);

  const cv = new Vector3();
  const bv = new Vector3();
  const pale = new Color('#ffffff');
  return {
    group,
    /**
     * `depth` 0..1 is how far into the storm the ship is; `flash` 0..1 lights the clouds from inside.
     * `fog` is the scene fog colour, for the veil.
     */
    update(t: number, bx: number, bz: number, depth: number, flash: number, fog: { color: Color }, camera: Camera, daylight = 1) {
      const view = camera.matrixWorldInverse;
      const cam = camera.position;
      bv.set(bx, 1.2, bz).applyMatrix4(view);
      for (const cl of clouds) {
        const a = cl.a + t * cl.drift;
        cl.dist = (Math.cos(a) * cl.r - cam.x) ** 2 + (cl.y - cam.y) ** 2 + (Math.sin(a) * cl.r - cam.z) ** 2;
      }
      const gloom = (1 - 0.55 * depth) * daylight; // pale from afar, dark once you are in it
      clouds.sort((p, q) => q.dist - p.dist); // back to front
      clouds.forEach((cl, i) => {
        const a = cl.a + t * cl.drift;
        const x = Math.cos(a) * cl.r;
        const y = cl.y + Math.sin(t * 0.4 + cl.phase) * 0.25;
        const z = Math.sin(a) * cl.r;
        const ext = cl.size * 1.7;
        cv.set(x, y, z).applyMatrix4(view);
        // Only melt once the camera is inside the cloud.
        let k = MathUtils.smoothstep(cv.length(), ext * 0.5, ext * 1.5);
        // In front of the ship and over it on screen: see-through instead of hiding it.
        const ahead = MathUtils.smoothstep(cv.z - bv.z, 0, ext * 0.5);
        const side = Math.hypot(cv.x - (bv.x * cv.z) / Math.min(bv.z, -0.01), cv.y - (bv.y * cv.z) / Math.min(bv.z, -0.01));
        k *= 1 - 0.68 * ahead * (1 - MathUtils.smoothstep(side, ext * 0.6, ext * 1.4));
        place.setXYZW(i, x, y, z, cl.size * 4.8 * (1 + Math.sin(t * 0.3 + cl.phase) * 0.03));
        look.setXYZW(i, cl.tint.r * gloom, cl.tint.g * gloom, cl.tint.b * gloom, k);
        cell.setXY(i, cl.cell % 2, cl.cell >> 1);
      });
      place.needsUpdate = look.needsUpdate = cell.needsUpdate = true;
      uniforms.uFlash.value = flash * 0.4;

      const amount = MathUtils.smoothstep(depth, 0.35, 1) * 0.72;
      veil.visible = amount > 0.002;
      veilUniforms.uAmount.value = amount;
      veilUniforms.uTime.value = t;
      veilUniforms.uOffset.value.set(bx, 0, bz);
      veilUniforms.uFlash.value = flash;
      veilUniforms.uColor.value.copy(fog.color).lerp(pale, 0.45);
    },
  };
}
