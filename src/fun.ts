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
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { GATE_HALF_WIDTH, KRAKEN, rng, WORLD_RADIUS, ZONES, type Gate, type RaceId, type RaceState } from './layout';
import type { CircleCollider } from './sim';
import type { WaveSample } from './water';
import { texturize } from './world';

type Sea = (x: number, z: number) => WaveSample;
const UP = new Vector3(0, 1, 0);

export interface BoatView {
  x: number;
  z: number;
  heading: number;
  u: number;
}

const lambert = (color: string) => new MeshLambertMaterial({ color, flatShading: true });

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
  idle: new Color('#f4efe6'),
  start: new Color('#d8432f'),
};

/** Flag gates of one course. Colours and light pillars only appear while that course is being raced. */
export function createRaceCourse(id: RaceId, RACE: Gate[]) {
  const n = RACE.length * 2;
  const postGeo = new CylinderGeometry(0.11, 0.13, 3.8, 6, 8);
  postGeo.translate(0, 1.9, 0);
  paint(postGeo, (_x, y) => (Math.floor(y / 0.475) % 2 ? '#d8432f' : '#f7f2e8'));
  const posts = new InstancedMesh(postGeo, new MeshLambertMaterial({ vertexColors: true }), n);
  const floats = new InstancedMesh(new CylinderGeometry(0.45, 0.6, 0.7, 10), lambert('#f4efe6'), n);
  const flagGeo = new PlaneGeometry(1.3, 0.8, 4, 1);
  flagGeo.translate(0.65 + 0.08, 0, 0); // hoist edge against the post
  const flags = new InstancedMesh(flagGeo, new MeshLambertMaterial({ side: DoubleSide }), n);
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
  const beamMat = new MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.28, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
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
          yaw.setFromAxisAngle(UP, g.heading + Math.PI / 2 + Math.sin(t * 3 + k) * 0.35);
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
  const s = new Shape();
  s.moveTo(0, 1.3);
  s.lineTo(1, -0.6);
  s.lineTo(0, -0.05);
  s.lineTo(-1, -0.6);
  s.closePath();
  const geo = new ShapeGeometry(s);
  geo.rotateX(Math.PI / 2); // lies flat, tip towards +z
  const group = new Group();
  const outline = new Mesh(geo, new MeshBasicMaterial({ color: '#17394a', transparent: true, opacity: 0.7, depthWrite: false, side: DoubleSide }));
  outline.scale.setScalar(1.25);
  outline.position.y = -0.02;
  const fill = new Mesh(geo, new MeshBasicMaterial({ color: '#ffd23f', transparent: true, depthWrite: false, side: DoubleSide }));
  group.add(outline, fill);
  outline.renderOrder = 3;
  fill.renderOrder = 4;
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
export function createKraken() {
  const uTime = { value: 0 };
  const geo = new CylinderGeometry(0.12, 0.62, 7, 8, 28);
  geo.translate(0, 3.5, 0);
  // Suckers on the inner side (local -z), stripes along the length.
  paint(geo, (x, y, z) => (z < -0.1 && Math.abs(x) < 0.4 && Math.floor(y * 3) % 2 ? '#f1b1c1' : y < 1 ? '#5a2050' : '#7c3170'));
  const mat = new MeshLambertMaterial({ vertexColors: true });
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
  const skull = new Mesh(new SphereGeometry(2.8, 20, 14), new MeshLambertMaterial({ color: '#6d2a63', flatShading: true }));
  skull.scale.set(1, 0.8, 1.15);
  skull.castShadow = true;
  head.add(skull);
  for (const s of [-1, 1]) {
    const eye = new Mesh(new SphereGeometry(0.5, 12, 8), new MeshBasicMaterial({ color: '#ffd23f' }));
    eye.position.set(s * 1.05, 0.7, -2.6);
    const pupil = new Mesh(new BoxGeometry(0.14, 0.62, 0.1), new MeshBasicMaterial({ color: '#111111' }));
    pupil.position.set(s * 1.05, 0.7, -3.08);
    head.add(eye, pupil);
  }

  texturize(head, 1.2, 0.3, 8);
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

  return {
    group,
    colliders,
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
      awake = dist < 34 || (awake && dist < 46);
      if (awake && !wasAwake) ev.rose = true;
      rise += ((awake ? 1 : 0) - rise) * (1 - Math.exp(-(awake ? 1.2 : 0.6) * dt));
      rising.position.y = -9 * (1 - rise) + sea(KRAKEN.x, KRAKEN.z).h * 0.6 + Math.sin(t * 0.9) * 0.25;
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
/** A little floating raft with a checkered sign: sail up to it to choose a race. Faces +Z (rotate by heading). */
export function createRaceBoard() {
  const g = new Group();
  const wood = new MeshLambertMaterial({ color: '#a8743f' });
  const dark = new MeshLambertMaterial({ color: '#6b4426' });
  const raft = new Mesh(new BoxGeometry(4.2, 0.45, 3.2), wood);
  raft.position.y = 0.15;
  for (let i = -1; i <= 1; i += 2) {
    const log = new Mesh(new CylinderGeometry(0.32, 0.32, 3.4, 10).rotateX(Math.PI / 2), dark);
    log.position.set(i * 1.75, -0.05, 0);
    g.add(log);
  }
  g.add(raft);
  for (const x of [-1.5, 1.5]) {
    const post = new Mesh(new CylinderGeometry(0.12, 0.14, 3.6, 8), dark);
    post.position.set(x, 2.1, -0.6);
    g.add(post);
  }
  // Sign: checkered strip + RACES, drawn on a canvas.
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff4dc';
  ctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#17394a' : '#fff4dc';
    ctx.fillRect(i * 32, j * 32, 32, 32);
  }
  ctx.fillStyle = '#e0553a';
  ctx.font = '900 104px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RACES', 256, 160);
  ctx.strokeStyle = '#17394a';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 242);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const sign = new Mesh(new BoxGeometry(3.6, 1.8, 0.16), [dark, dark, dark, dark, new MeshLambertMaterial({ map: tex }), dark]);
  sign.position.set(0, 3.1, -0.6);
  sign.rotation.x = -0.12;
  g.add(sign);
  // Two little pennants on top.
  for (const [x, col] of [[-1.5, '#ffd23f'], [1.5, '#3cc6bf']] as const) {
    const flag = new Mesh(new PlaneGeometry(0.8, 0.45).translate(0.4, 0, 0), new MeshLambertMaterial({ color: col, side: DoubleSide }));
    flag.position.set(x, 3.75, -0.6);
    flag.name = 'pennant';
    g.add(flag);
  }
  g.traverse((o) => {
    if ((o as Mesh).isMesh) (o as Mesh).castShadow = true;
  });
  texturize(g, 2, 0.24, 6);
  const pennants = g.children.filter((o) => o.name === 'pennant');
  return {
    group: g,
    update(sea: Sea, x: number, z: number, heading: number, t: number) {
      const w = sea(x, z);
      g.position.set(x, w.h, z);
      g.rotation.set(-w.sz * 0.5, heading, w.sx * 0.5, 'YXZ');
      pennants.forEach((p, i) => (p.rotation.y = Math.sin(t * 3 + i * 2) * 0.35));
    },
  };
}

// ---------------------------------------------------------------- storm wall

/** Where the storm starts to close in (the ship sinks at WORLD_RADIUS). */
export const STORM_START = WORLD_RADIUS - 26;


/** Tileable fbm value noise, two independent fields in R and G, sampled by the cloud shaders. */
function cloudNoise(size = 128) {
  const rand = rng(4242);
  const grid = (cells: number) => Float32Array.from({ length: cells * cells }, () => rand());
  const sample = (g: Float32Array, cells: number, x: number, y: number) => {
    const fx = x * cells;
    const fy = y * cells;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const at = (i: number, j: number) => g[(j % cells) * cells + (i % cells)];
    const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
    const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
    return a + (b - a) * sy;
  };
  const fields = [
    [4, 8, 16, 32],
    [6, 12, 24, 48],
  ].map((sizes) => sizes.map((c) => ({ c, g: grid(c) })));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      fields.forEach((octaves, ch) => {
        let v = 0;
        let amp = 0.5;
        let total = 0;
        for (const { c, g } of octaves) {
          v += sample(g, c, x / size, y / size) * amp;
          total += amp;
          amp *= 0.5;
        }
        data[i + ch] = MathUtils.clamp(((v / total - 0.5) * 1.9 + 0.5) * 255, 0, 255);
      });
      data[i + 3] = 255;
    }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A ring of storm clouds around the edge of the map, in the same low-poly style as the islands:
 * every cloud is a cluster of chunky flat-shaded blobs (white heads, blue-grey bellies), thin mist where
 * the storm starts, a thick bank past the point of no return and a far wall behind it. One instanced draw.
 *
 * Clouds never pop away: a cloud between the camera and the ship turns see-through, so the ship sinks into
 * the storm as more of them stack up in front of it, and a cloud only fades once the camera is inside it.
 * Blobs are drawn back to front every frame so the see-through ones blend over the ones behind.
 */
export function createStormWall() {
  const rand = rng(7331);
  type Cloud = { a: number; r: number; y: number; size: number; drift: number; phase: number; alpha: number };
  type Blob = { cloud: Cloud; ox: number; oy: number; oz: number; s: number; sy: number; tint: number; dist: number };
  const clouds: Cloud[] = [];
  const blobs: Blob[] = [];
  const add = (count: number, rMin: number, rMax: number, sMin: number, sMax: number, yMin: number, yMax: number, tint: number, drift: number) => {
    for (let i = 0; i < count; i++) {
      const cloud: Cloud = {
        a: rand() * Math.PI * 2,
        r: rMin + rand() * (rMax - rMin),
        y: yMin + rand() * (yMax - yMin),
        size: sMin + rand() * (sMax - sMin),
        drift: drift * (0.8 + rand() * 0.4),
        phase: rand() * 6.28,
        alpha: 1,
      };
      clouds.push(cloud);
      // A wide flat base of 3-4 blobs along a random direction, with 1-3 rounder heads on top.
      const yaw = rand() * Math.PI;
      const dx = Math.cos(yaw);
      const dz = Math.sin(yaw);
      const base = 3 + Math.floor(rand() * 2);
      for (let b = 0; b < base; b++) {
        const t = (b / (base - 1) - 0.5) * 2; // -1..1
        const s = cloud.size * (1 - Math.abs(t) * 0.35) * (0.85 + rand() * 0.3);
        blobs.push({ cloud, ox: dx * t * cloud.size * 0.95, oy: 0, oz: dz * t * cloud.size * 0.95, s, sy: 0.62, tint: tint * (0.9 + rand() * 0.12), dist: 0 });
      }
      const heads = 1 + Math.floor(rand() * 3);
      for (let h = 0; h < heads; h++) {
        const t = (rand() - 0.5) * 1.2;
        blobs.push({ cloud, ox: dx * t * cloud.size, oy: cloud.size * (0.4 + rand() * 0.2), oz: dz * t * cloud.size, s: cloud.size * (0.6 + rand() * 0.22), sy: 0.8, tint: tint * (1 + rand() * 0.08), dist: 0 });
      }
    }
  };
  add(55, STORM_START + 7, WORLD_RADIUS - 1, 1.5, 2.6, 0.9, 2.2, 0.96, 0.006); // mist where it starts
  add(95, WORLD_RADIUS + 2, WORLD_RADIUS + 26, 3, 5, 2.5, 5.5, 0.84, 0.0045); // the bank
  add(70, WORLD_RADIUS + 22, WORLD_RADIUS + 58, 5.5, 9, 6, 13, 0.72, 0.003); // far wall

  // One faceted blob, its underside pressed flat, coloured white on top and storm-grey underneath.
  const geo = new SphereGeometry(1, 10, 7);
  const p = geo.attributes.position;
  const colors: number[] = [];
  const top = new Color('#ffffff');
  const belly = new Color('#8fa0b6');
  const c = new Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < -0.25) p.setY(i, -0.25 + (y + 0.25) * 0.25);
    c.copy(belly).lerp(top, MathUtils.smoothstep(y, -0.5, 0.6));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const alpha = new InstancedBufferAttribute(new Float32Array(blobs.length).fill(1), 1);
  geo.setAttribute('aAlpha', alpha);
  const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, depthWrite: false, emissive: new Color('#dfe8ff'), emissiveIntensity: 0.22 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vAlpha;');
  };
  const mesh = new InstancedMesh(geo, mat, blobs.length);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  blobs.forEach((_, i) => mesh.setColorAt(i, top));
  const group = new Group();
  group.add(mesh);

  // Inside the storm: a toon fog over the whole view, in soft banded wisps, thick enough to swallow the ship.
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
          // Three flat bands instead of smooth noise: reads as cartoon cloud, like the islands' flat shading.
          float wisps = floor(clamp(a * 0.65 + b * 0.35, 0.0, 0.999) * 3.0) / 2.0;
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

  const o = new Object3D();
  const tint = new Color();
  const cv = new Vector3();
  const bv = new Vector3();
  const order = blobs.slice();
  return {
    group,
    /**
     * `depth` 0..1 is how far into the storm the ship is; `flash` 0..1 lights the clouds from inside.
     * `fog` is the scene fog colour, for the veil.
     */
    update(t: number, bx: number, bz: number, depth: number, flash: number, fog: { color: Color }, camera: Camera) {
      const view = camera.matrixWorldInverse;
      bv.set(bx, 1.2, bz).applyMatrix4(view);
      for (const cl of clouds) {
        const a = cl.a + t * cl.drift;
        const x = Math.cos(a) * cl.r;
        const z = Math.sin(a) * cl.r;
        const ext = cl.size * 1.7;
        cv.set(x, cl.y, z).applyMatrix4(view);
        // Only melt once the camera is inside the cloud.
        let k = MathUtils.smoothstep(cv.length(), ext * 0.5, ext * 1.5);
        // In front of the ship and over it on screen: see-through instead of hiding it.
        const ahead = MathUtils.smoothstep(cv.z - bv.z, 0, ext * 0.5);
        const side = Math.hypot(cv.x - (bv.x * cv.z) / Math.min(bv.z, -0.01), cv.y - (bv.y * cv.z) / Math.min(bv.z, -0.01));
        k *= 1 - 0.68 * ahead * (1 - MathUtils.smoothstep(side, ext * 0.6, ext * 1.4));
        cl.alpha = k;
      }
      const cam = camera.position;
      for (const b of blobs) {
        const cl = b.cloud;
        const a = cl.a + t * cl.drift;
        const x = Math.cos(a) * cl.r + b.ox;
        const y = cl.y + b.oy + Math.sin(t * 0.4 + cl.phase) * 0.25;
        const z = Math.sin(a) * cl.r + b.oz;
        b.dist = (x - cam.x) ** 2 + (y - cam.y) ** 2 + (z - cam.z) ** 2;
      }
      order.sort((p, q) => q.dist - p.dist); // back to front
      order.forEach((b, i) => {
        const cl = b.cloud;
        const a = cl.a + t * cl.drift;
        const breathe = 1 + Math.sin(t * 0.3 + cl.phase + b.ox) * 0.04;
        o.position.set(Math.cos(a) * cl.r + b.ox, cl.y + b.oy + Math.sin(t * 0.4 + cl.phase) * 0.25, Math.sin(a) * cl.r + b.oz);
        o.scale.set(b.s * breathe, b.s * b.sy * breathe, b.s * breathe);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        mesh.setColorAt(i, tint.setRGB(b.tint * 0.97, b.tint * 0.99, b.tint));
        alpha.setX(i, cl.alpha);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      alpha.needsUpdate = true;
      mat.emissiveIntensity = 0.22 + flash * 0.5;

      const amount = MathUtils.smoothstep(depth, 0.35, 1) * 0.72;
      veil.visible = amount > 0.002;
      veilUniforms.uAmount.value = amount;
      veilUniforms.uTime.value = t;
      veilUniforms.uOffset.value.set(bx, 0, bz);
      veilUniforms.uFlash.value = flash;
      veilUniforms.uColor.value.copy(fog.color).lerp(top, 0.45);
    },
  };
}
