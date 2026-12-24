/**
 * The lighthouse on Contact. A rotating lens throws two beams, back to back and tilted down, so they light a long
 * patch of sea that sweeps around the tower. The light itself is part of the shared air (`beaconLight` in air.ts):
 * the water, the ship and everything else in the beam brighten as it passes.
 */
import { AdditiveBlending, BoxGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIR } from './air';
import { board, cylinder, driftwood, hoop, iron, scaleUV, tint, tube, turned, V } from './craft';
import { dress, painted } from './surfaces';

const LAMP = 6.12;
const REACH = 64; // metres of visible beam
const SPREAD = 0.055; // how much wider per metre
/** The middle of the beam meets the sea this far out. */
const AIM = 46;

/** `ground` is the height of the island under the tower. */
export function lighthouse(ground: number) {
  const down = Math.atan2(ground + LAMP, AIM);
  const g = new Group();
  const wall = painted(dress(new MeshLambertMaterial({ vertexColors: true }), 'paint', { relief: 1 }), 0.1, 0.4);
  const stone = dress(new MeshLambertMaterial({ color: '#a39d8e' }), 'stone', { relief: 1 });
  const metal = iron();
  const wood = driftwood();
  const add = (...m: Mesh[]) => g.add(...m);

  // Stone foot with a step, then the tower: painted plates with a slight waist, weathered towards the ground.
  add(new Mesh(turned([[1.38, -0.6], [1.34, 0.22], [1.28, 0.28], [1.14, 0.28], [1.1, 0.62], [1.04, 0.68], [0.8, 0.68]], 28, 0.6), stone));
  const radius = (y: number) => 0.56 + 0.34 * (1 - (y - 0.66) / 4.8) ** 1.35;
  const bands = [1.55, 2.4, 3.5, 4.3]; // red between each pair
  const heights = new Set([0.66, 5.46, ...bands, ...bands.map((y) => y + 0.012)]);
  for (let y = 0.9; y < 5.4; y += 0.3) heights.add(y);
  const red = new Color('#c0392b');
  const white = new Color('#f3eee2');
  const grime = new Color('#8d8468');
  const c = new Color();
  const tower = turned([...heights].sort((a, b) => a - b).map((y) => [radius(y), y] as const), 36, 0.42);
  tint(tower, (x, y, z) => {
    const isRed = (y > bands[0] + 0.006 && y < bands[1] + 0.006) || (y > bands[2] + 0.006 && y < bands[3] + 0.006);
    const streak = Math.max(0, Math.sin(Math.atan2(z, x) * 7) * Math.sin(Math.atan2(z, x) * 3 + 1));
    const dirt = 0.5 * Math.max(0, 1 - (y - 0.66) / 1.1) + 0.28 * streak * Math.max(0, 1 - (5.46 - y) / 1.6);
    return c.copy(isRed ? red : white).lerp(grime, dirt);
  });
  add(new Mesh(tower, wall));
  // Seams between the plates.
  for (const y of [1.55, 2.4, 3.5, 4.3, 5.1]) add(new Mesh(tint(hoop(radius(y), y, 0.07, 0.022, 36), y > 4.9 ? '#f3eee2' : '#a5362a'), wall));

  // Door up a step: boards, iron straps, a stone frame.
  const door = new Group();
  for (let i = 0; i < 4; i++) {
    const b = board(0.115, 0.95, 0.06, wood, '#8c5b3c', 0.7, i);
    b.position.set(-0.18 + i * 0.12, 0.48, 0);
    door.add(b);
  }
  for (const y of [0.22, 0.74]) {
    const strap = new Mesh(scaleUV(new BoxGeometry(0.46, 0.05, 0.09), 0.5, 0.2), metal);
    strap.position.set(0, y, 0);
    door.add(strap);
  }
  for (const [w, h, x, y] of [[0.13, 1.1, -0.32, 0.5], [0.13, 1.1, 0.32, 0.5], [0.86, 0.16, 0, 1.08]]) {
    const post = new Mesh(scaleUV(new BoxGeometry(w, h, 0.22), w * 0.8, h * 0.6), stone);
    post.position.set(x, y, -0.02);
    door.add(post);
  }
  const step = new Mesh(scaleUV(new BoxGeometry(0.9, 0.34, 0.6), 0.6, 0.3), stone);
  step.position.set(0, -0.2, 0.36);
  door.add(step);
  door.position.set(0, 0.68, radius(1.1) + 0.02);
  g.add(door);

  // Windows climbing around the tower, lit from inside after dark.
  const pane = new MeshLambertMaterial({ color: '#1d2f3a', emissive: '#ffb75a', emissiveIntensity: 0 });
  for (const [a, y] of [[0.9, 2.0], [2.7, 2.95], [4.4, 3.9], [0.3, 3.95]]) {
    const r = radius(y);
    for (const [w, h, d, mat] of [[0.36, 0.52, 0.1, stone], [0.22, 0.38, 0.13, pane]] as const) {
      const m = new Mesh(scaleUV(new BoxGeometry(w, h, d), w, h), mat);
      m.position.set(Math.sin(a) * (r + 0.01), y, Math.cos(a) * (r + 0.01));
      m.rotation.y = a;
      add(m);
    }
  }

  // Gallery on corbels with a railing.
  add(new Mesh(tint(turned([[0.58, 5.2], [0.64, 5.3], [0.9, 5.46], [0.98, 5.46], [0.98, 5.56], [0.5, 5.56]], 36, 0.6), '#f3eee2'), wall));
  const ring = (r: number, y: number, thick: number) => {
    const pts = Array.from({ length: 25 }, (_, i) => V(Math.cos((i / 24) * Math.PI * 2) * r, y, Math.sin((i / 24) * Math.PI * 2) * r));
    return new Mesh(tube(pts, thick, 0.8, { sides: 5, steps: 36 }), metal);
  };
  add(ring(0.93, 5.98, 0.022), ring(0.93, 5.78, 0.013));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const post = new Mesh(cylinder(0.016, 0.016, 0.44, 5), metal);
    post.position.set(Math.cos(a) * 0.93, 5.77, Math.sin(a) * 0.93);
    add(post);
  }

  // Lantern room: glazing bars, glass, and the ribbed lens.
  add(new Mesh(tint(turned([[0.52, 5.56], [0.52, 5.74], [0.48, 5.76]], 24, 0.6), '#c0392b'), wall));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const bar = new Mesh(cylinder(0.02, 0.02, 0.78, 5), metal);
    bar.position.set(Math.cos(a) * 0.49, 6.13, Math.sin(a) * 0.49);
    add(bar);
  }
  const ribs: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14 - 0.5;
    ribs.push([(i % 2 ? 0.3 : 0.25) * Math.sqrt(1 - 2.4 * u * u), LAMP + u * 0.62]);
  }
  const lens = new Mesh(turned(ribs, 20, 1), new MeshBasicMaterial({ color: '#fff0bd' }));
  lens.userData.lamp = { color: '#ffe9a8', size: 5, power: 2.2 };
  const glass = new Mesh(turned([[0.48, 5.76], [0.48, 6.5]], 24, 1), new MeshLambertMaterial({ color: '#cfe9ee', transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide }));
  glass.renderOrder = 4;
  // Dome with ribs, a vent ball and a lightning rod.
  add(lens, new Mesh(tint(turned([[0.6, 6.44], [0.64, 6.5], [0.6, 6.56], [0.5, 6.72], [0.34, 6.88], [0.14, 6.98], [0.05, 7.0]], 24, 0.6), '#b5382a'), wall));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    add(new Mesh(tube([[0.61, 6.56], [0.51, 6.73], [0.35, 6.89], [0.12, 6.99]].map(([r, y]) => V(Math.cos(a) * r, y, Math.sin(a) * r)), 0.016, 0.8, { sides: 4, steps: 6 }), metal));
  }
  const ball = new Mesh(new SphereGeometry(0.1, 12, 8), metal);
  ball.position.y = 7.06;
  const rod = new Mesh(cylinder(0.014, 0.008, 0.6, 5), metal);
  rod.position.y = 7.4;
  add(ball, rod);
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  lens.castShadow = lens.receiveShadow = false;
  add(glass);

  // The beams: soft-edged cones that fade with distance and thin out just above the water.
  const uniforms = { uPower: { value: 0 }, uTime: { value: 0 } };
  const cone = () => scaleUV(turned([[0.2, 0], [0.2 + REACH * SPREAD, REACH]], 40, 1), 1 / REACH, 1 / REACH).rotateZ(-Math.PI / 2 - down);
  const beams = new Mesh(
    mergeGeometries([cone(), cone().rotateY(Math.PI)])!,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vN, vAt;
        varying float vAlong;
        void main() {
          vAlong = uv.y * ${REACH.toFixed(1)};
          vec4 w = modelMatrix * vec4(position, 1.0);
          vAt = w.xyz;
          vN = mat3(modelMatrix) * normal;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPower, uTime;
        varying vec3 vN, vAt;
        varying float vAlong;
        void main() {
          vec3 toEye = cameraPosition - vAt;
          float d = length(toEye);
          float edge = pow(abs(dot(normalize(vN), toEye / d)), 2.2);
          float mist = 0.8 + 0.2 * sin(vAt.x * 0.31 + uTime * 0.6) * sin(vAt.z * 0.27 - uTime * 0.4) * sin(vAt.y * 1.1 + 1.0);
          float a = edge * mist * exp(-vAlong * 0.034) * (1.0 - smoothstep(${(REACH * 0.7).toFixed(1)}, ${REACH.toFixed(1)}, vAlong));
          a *= smoothstep(-0.2, 2.4, vAt.y) * smoothstep(1.0, 9.0, d) * exp(-d * 0.006);
          // Alpha counts in the mirror image of the sea: only where there is light.
          gl_FragColor = vec4(vec3(1.0, 0.9, 0.66), min(1.0, a * 0.62 * uPower));
        }`,
    }),
  );
  beams.renderOrder = 5;
  // Looking straight into the lens: a flash with a thin streak.
  const flash = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uPower;
        varying vec2 vP;
        varying float vK;
        void main() {
          vP = position.xy;
          vec4 at = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec3 eye = normalize(cameraPosition - at.xyz);
          vec3 dir = normalize((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          vK = uPower * exp((abs(dot(normalize(eye.xz), normalize(dir.xz))) - 1.0) * 90.0);
          vec4 mv = viewMatrix * at;
          mv.xy += position.xy * vec2(9.0, 5.0) * (0.4 + 0.6 * vK);
          mv.xyz *= 1.0 - min(0.6, 1.2 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        varying float vK;
        void main() {
          float r = length(vP);
          float a = pow(max(0.0, 1.0 - r), 3.0) * 0.8 + exp(-abs(vP.y) * 46.0) * pow(max(0.0, 1.0 - abs(vP.x)), 2.0) * 0.7;
          gl_FragColor = vec4(vec3(1.0, 0.92, 0.72), min(1.0, a * vK));
        }`,
    }),
  );
  flash.frustumCulled = false;
  flash.renderOrder = 7;

  const pivot = new Group();
  pivot.position.y = LAMP;
  pivot.userData.live = true;
  pivot.add(beams);
  const spark = new Group();
  spark.position.y = LAMP;
  spark.userData.live = true;
  spark.add(flash);
  g.add(pivot, spark);

  const at = new Vector3();
  const dir = new Vector3();
  return {
    group: g,
    update(t: number, night: number) {
      const power = Math.min(1, Math.max(0, (night - 0.12) / 0.5));
      pivot.rotation.y = spark.rotation.y = t * 0.42;
      pivot.visible = spark.visible = power > 0.01;
      uniforms.uPower.value = power;
      uniforms.uTime.value = t;
      pane.emissiveIntensity = 0.9 * power;
      pivot.updateWorldMatrix(true, false);
      at.setFromMatrixPosition(pivot.matrixWorld);
      dir.set(Math.cos(down), -Math.sin(down), 0).transformDirection(pivot.matrixWorld);
      AIR.beacon.set([at.x, at.y, at.z, power]);
      AIR.beaconDir.set([dir.x, dir.y, dir.z]);
    },
  };
}
