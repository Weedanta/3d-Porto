/**
 * Procedural art for the archipelago. Every texture is painted on a canvas at load time and every model is
 * built from code, so the world costs 0 KB of image/model downloads.
 * Look: hand-made low-poly with grain, organic island outlines, foliage made of many small instanced leaves
 * (one draw call per kind), soft real-time shadows and a jukung painted like the ones on Bali's beaches.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  type Material,
} from 'three';
import { ISLAND_SHAPES, rng, ZONES, type Zone, type ZoneId } from './layout';
import { blobRadius, type CircleCollider } from './sim';

// ---------------------------------------------------------------- noise

function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 2D value noise in [0, 1]. A period (in lattice cells) makes it tile, for repeating textures. */
export function noise2(x: number, y: number, seed = 0, px = 0, py = px) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wx = (n: number) => (px ? ((n % px) + px) % px : n);
  const wy = (n: number) => (py ? ((n % py) + py) % py : n);
  const a = hash2(wx(xi), wy(yi), seed);
  const b = hash2(wx(xi + 1), wy(yi), seed);
  const c = hash2(wx(xi), wy(yi + 1), seed);
  const d = hash2(wx(xi + 1), wy(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x: number, y: number, seed = 0, octaves = 4, px = 0, py = px) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * f, y * f, seed + i * 31, px * f, py * f);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- textures (painted once, on canvas)

function paint(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

function pixels(ctx: CanvasRenderingContext2D, w: number, h: number, fn: (x: number, y: number, rgba: number[]) => void) {
  const img = ctx.getImageData(0, 0, w, h);
  const px = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      px[0] = img.data[i];
      px[1] = img.data[i + 1];
      px[2] = img.data[i + 2];
      px[3] = img.data[i + 3];
      fn(x, y, px);
      img.data[i] = px[0];
      img.data[i + 1] = px[1];
      img.data[i + 2] = px[2];
      img.data[i + 3] = px[3];
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Cloth weave + seams over vertical colour bands (jukung sails, umbrellas). */
function stripes(colors: string[], w = 128, h = 256, seams = 32) {
  return paint(w, h, (ctx) => {
    const bw = w / colors.length;
    colors.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(Math.floor(i * bw), 0, Math.ceil(bw) + 1, h);
    });
    pixels(ctx, w, h, (x, y, p) => {
      const k = (hash2(x, y, 5) - 0.5) * 22 + (y % seams === 0 ? -26 : 0) + ((x + y) % 2 ? 4 : -4);
      p[0] += k;
      p[1] += k;
      p[2] += k;
    });
  });
}

let cache: ReturnType<typeof makeTextures> | null = null;
const textures = () => (cache ??= makeTextures());

function makeTextures() {
  // Grain: multiplies vertex colours so sand, grass and rock get speckles and soft mottling instead of flat fills.
  const grain = paint(
    256,
    256,
    (ctx) =>
      pixels(ctx, 256, 256, (x, y, p) => {
        const n = fbm(x / 32, y / 32, 7, 4, 8);
        const r = hash2(x, y, 3);
        let v = 0.8 + 0.2 * n;
        if (r < 0.035) v -= 0.16;
        else if (r > 0.97) v += 0.1;
        const g = Math.min(255, v * 255);
        p[0] = g;
        p[1] = g * 0.985;
        p[2] = g * 0.95;
        p[3] = 255;
      }),
    true,
  );

  const leaf = paint(64, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 64, 0, 0);
    g.addColorStop(0, '#c4c4c4');
    g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(32, 2);
    ctx.quadraticCurveTo(64, 30, 32, 62);
    ctx.quadraticCurveTo(0, 30, 32, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(32, 58);
    ctx.stroke();
  });

  const frond = paint(256, 64, (ctx) => {
    ctx.lineCap = 'round';
    for (let x = 6; x < 248; x += 6) {
      const len = 4 + 26 * Math.sin((Math.PI * x) / 256) ** 0.8;
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = x % 12 ? '#ffffff' : '#dfe9d8';
      ctx.beginPath();
      ctx.moveTo(x, 32);
      ctx.lineTo(x + 9, 32 - len);
      ctx.moveTo(x, 32);
      ctx.lineTo(x + 9, 32 + len);
      ctx.stroke();
    }
    ctx.strokeStyle = '#d8cfae';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(256, 32);
    ctx.stroke();
  });

  const wood = paint(
    128,
    128,
    (ctx) =>
      pixels(ctx, 128, 128, (x, y, p) => {
        const plank = Math.floor(y / 32);
        const tone = 0.82 + hash2(plank, 0, 11) * 0.22;
        const n = fbm(x / 16, y / 16, 3 + plank, 3, 8);
        const streak = 0.5 + 0.5 * Math.sin(n * 22 + y * 0.35);
        let v = tone * (0.78 + 0.22 * streak);
        if (y % 32 < 2) v *= 0.45;
        p[0] = 160 * v;
        p[1] = 110 * v;
        p[2] = 66 * v;
        p[3] = 255;
      }),
    true,
  );

  const thatch = paint(
    64,
    64,
    (ctx) =>
      pixels(ctx, 64, 64, (x, y, p) => {
        const v = 0.62 + 0.38 * noise2(x / 2, y / 16, 9, 32, 4) * (0.8 + 0.2 * hash2(x, y, 2));
        p[0] = 214 * v;
        p[1] = 172 * v;
        p[2] = 98 * v;
        p[3] = 255;
      }),
    true,
  );

  const foam = paint(64, 64, (ctx) =>
    pixels(ctx, 64, 64, (x, y, p) => {
      const d = Math.hypot(x - 31.5, y - 31.5) / 32;
      const n = fbm(x / 9, y / 9, 21, 3);
      const a = 1 - smoothstep(0.2, 1, d + (n - 0.5) * 0.55);
      p[0] = p[1] = p[2] = 255;
      p[3] = 255 * a * (0.55 + 0.45 * n);
    }),
  );

  const shadow = paint(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });

  const checker = paint(64, 32, (ctx) => {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 8; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#1b1b1b' : '#f7f3ea';
        ctx.fillRect(x * 8, y * 8, 8, 8);
      }
  });

  return {
    grain,
    leaf,
    frond,
    wood,
    thatch,
    foam,
    shadow,
    checker,
    sail: stripes(['#d8432f', '#f4efe4', '#f2c230', '#f4efe4', '#2f7fb8', '#f4efe4', '#d8432f']),
    umbrella: stripes(['#d8432f', '#f7f0e2', '#d8432f', '#f7f0e2', '#d8432f', '#f7f0e2', '#d8432f', '#f7f0e2'], 128, 32, 1000),
  };
}

// ---------------------------------------------------------------- wind (foliage sway in the vertex shader)

export const wind = { value: 0 };

function sway(mat: Material, amount: number) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader =
      'uniform float uWind;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
          float sw = sin(uWind * 1.7 + ph) + 0.5 * sin(uWind * 3.3 + ph * 1.7);
          transformed += vec3(sw, 0.4 * sw, 0.6 * sw) * ${amount.toFixed(3)} * (0.3 + position.x + position.y);
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => `sway${amount}`;
  return mat;
}

// ---------------------------------------------------------------- shared materials

const lambert = (color: string, flat = true) => new MeshLambertMaterial({ color, flatShading: flat });

let mats: ReturnType<typeof makeMaterials> | null = null;
const materials = () => (mats ??= makeMaterials());

function makeMaterials() {
  const t = textures();
  return {
    island: new MeshLambertMaterial({ vertexColors: true, map: t.grain }),
    rock: new MeshLambertMaterial({ vertexColors: true, map: t.grain, flatShading: true }),
    leaf: sway(new MeshLambertMaterial({ map: t.leaf, alphaTest: 0.5, side: DoubleSide }), 0.05),
    frond: sway(new MeshLambertMaterial({ map: t.frond, alphaTest: 0.45, side: DoubleSide, color: '#6fb04e' }), 0.035),
    trunk: new MeshLambertMaterial({ vertexColors: true, map: t.grain }),
    tuft: sway(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 0.06),
    flower: lambert('#ffffff'),
    nut: lambert('#6b4a26'),
    wood: new MeshLambertMaterial({ map: t.wood }),
    thatch: new MeshLambertMaterial({ map: t.thatch, flatShading: true }),
    brick: new MeshLambertMaterial({ color: '#c0603f', map: t.grain, flatShading: true }),
    stone: new MeshLambertMaterial({ color: '#a39d8e', map: t.grain, flatShading: true }),
    white: lambert('#f6f1e6'),
    red: lambert('#d8432f'),
    gold: lambert('#f2c230'),
    dark: lambert('#2b3a42'),
    umbrella: new MeshLambertMaterial({ map: t.umbrella, side: DoubleSide, flatShading: true }),
    checker: new MeshLambertMaterial({ map: t.checker, side: DoubleSide }),
    lamp: new MeshBasicMaterial({ color: '#fff1a8' }),
  };
}

// ---------------------------------------------------------------- geometry helpers

/** A cylinder spanning two points (spars, posts). */
function beam(a: Vector3, b: Vector3, r: number, mat: Material, segments = 5) {
  const d = b.clone().sub(a);
  const m = new Mesh(new CylinderGeometry(r, r, d.length(), segments), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
  m.castShadow = true;
  return m;
}

function shadows<T extends Object3D>(o: T, cast = true, receive = false): T {
  o.traverse((c) => {
    c.castShadow = cast;
    c.receiveShadow = receive;
  });
  return o;
}

/** Irregular rock with mossy tops: displaced icosahedron, darker underneath. */
function rockGeometry(seed: number) {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const cols: number[] = [];
  const v = new Vector3();
  const c = new Color();
  const low = new Color('#5d6168');
  const high = new Color('#b0ada1');
  const moss = new Color('#7f9a56');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 1.1 + v.y * 0.7 + 5, v.z * 1.1 - v.y * 0.6 + 5, seed, 3);
    v.multiplyScalar(0.75 + 0.5 * n);
    v.y *= 0.82;
    p.setXYZ(i, v.x, v.y, v.z);
    c.copy(low).lerp(high, smoothstep(-0.6, 0.55, v.y));
    if (v.y > 0.4 && n > 0.5) c.lerp(moss, 0.55);
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

function trunkGeometry() {
  const g = new CylinderGeometry(0.032, 0.055, 1, 7, 10);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  const cols: number[] = [];
  const a = new Color('#8a6a48');
  const b = new Color('#6e5136');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) + TRUNK_BEND * y * y); // curves away from the island centre
    const c = Math.floor(y * 10) % 2 ? a : b;
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}
const TRUNK_BEND = 0.28;

function frondGeometry() {
  const g = new PlaneGeometry(1, 0.42, 10, 2);
  g.translate(0.5, 0, 0);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    p.setY(i, 0.18 * x - 0.55 * x * x - Math.abs(z) * 0.35);
  }
  g.computeVertexNormals();
  return g;
}

function tuftGeometry() {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const base = new Color('#3f6f2f');
  const tip = new Color('#b3d874');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const h = 0.45 + (i % 3) * 0.14;
    const lean = 0.18 + (i % 2) * 0.1;
    const bx = Math.cos(a) * 0.05;
    const bz = Math.sin(a) * 0.05;
    const px = -Math.sin(a) * 0.06;
    const pz = Math.cos(a) * 0.06;
    pos.push(bx + px, 0, bz + pz, bx - px, 0, bz - pz, Math.cos(a) * lean, h, Math.sin(a) * lean);
    col.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0); // grass lit like the ground it grows on
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return g;
}

/** Collects instance transforms so every leaf, frond or tuft in the world is a single draw call. */
class Batch {
  readonly matrices: Matrix4[] = [];
  readonly colors: Color[] = [];
  add(m: Matrix4, c?: Color) {
    this.matrices.push(m.clone());
    if (c) this.colors.push(c.clone());
  }
  build(geo: BufferGeometry, mat: Material, cast = true) {
    const mesh = new InstancedMesh(geo, mat, Math.max(1, this.matrices.length));
    mesh.count = this.matrices.length;
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    this.colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

// ---------------------------------------------------------------- islands

interface Style {
  height: number;
  rocky?: boolean;
  palms: number;
  bushes: number;
  tufts: number;
  keepOut: number;
}

const STYLE: Record<ZoneId, Style> = {
  profile: { height: 2.3, palms: 3, bushes: 4, tufts: 46, keepOut: 4.2 },
  projects: { height: 2.7, palms: 5, bushes: 5, tufts: 60, keepOut: 4.8 },
  skills: { height: 2.1, palms: 2, bushes: 3, tufts: 38, keepOut: 2.8 },
  achievements: { height: 6.2, rocky: true, palms: 1, bushes: 3, tufts: 26, keepOut: 1.6 },
  career: { height: 2.0, palms: 2, bushes: 3, tufts: 36, keepOut: 2.6 },
  contact: { height: 2.2, palms: 2, bushes: 3, tufts: 30, keepOut: 2.0 },
  games: { height: 2.2, palms: 3, bushes: 4, tufts: 42, keepOut: 3.4 },
};

/** Beach profile from the grass edge (t = 0.8) down to the sea floor (t = 1.45); t = 1 is the waterline. */
const BEACH: [number, number][] = [
  [0.8, 1.0],
  [0.88, 0.72],
  [0.95, 0.4],
  [1, 0.15],
  [1.08, -0.35],
  [1.22, -1.2],
  [1.45, -2.8],
];
const RINGS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.68, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.06, 1.14, 1.26, 1.45];
const SEG = 96;

const COL = {
  grassDark: new Color('#4f8f3c'),
  grassLight: new Color('#8cc25a'),
  dry: new Color('#b5bd6a'),
  rock: new Color('#8d8a80'),
  sand: new Color('#f1dba6'),
  sand2: new Color('#e4c68c'),
  wet: new Color('#cfae78'),
  under: new Color('#b89e70'),
};

function lerpTable(tab: [number, number][], t: number) {
  if (t <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (t <= tab[i][0]) {
      const [t0, h0] = tab[i - 1];
      const [t1, h1] = tab[i];
      return h0 + ((h1 - h0) * (t - t0)) / (t1 - t0);
    }
  }
  return tab[tab.length - 1][1];
}

class IslandSurface {
  readonly shape: readonly number[];
  constructor(
    readonly zone: Zone,
    readonly style: Style,
    readonly seed: number,
  ) {
    this.shape = ISLAND_SHAPES[zone.id];
  }
  radius(angle: number) {
    return blobRadius(this.shape, angle);
  }
  /** 0 at the centre, 1 at the waterline. */
  t(x: number, z: number) {
    return Math.hypot(x, z) / this.radius(Math.atan2(z, x));
  }
  height(x: number, z: number) {
    const t = this.t(x, z);
    const H = this.style.height;
    const q = t / 0.8;
    const base = t >= 0.8 ? lerpTable(BEACH, t) : 1 + (H - 1) * (1 - q * q);
    const land = 1 - smoothstep(0.6, 0.86, t);
    const hills = (fbm((x + this.zone.x) * 0.12, (z + this.zone.z) * 0.12, this.seed, 3) - 0.5) * (this.style.rocky ? 3.6 : 1.4);
    return base + hills * land;
  }
  color(x: number, z: number, t: number, y: number, out: Color) {
    const wx = x + this.zone.x;
    const wz = z + this.zone.z;
    const n = fbm(wx * 0.18, wz * 0.18, this.seed + 5, 3);
    const edge = 0.79 + (n - 0.5) * 0.14;
    const grass = out.copy(COL.grassDark).lerp(COL.grassLight, fbm(wx * 0.35, wz * 0.35, this.seed + 9, 2));
    grass.lerp(COL.dry, smoothstep(edge - 0.14, edge, t) * 0.55);
    if (this.style.rocky) grass.lerp(COL.rock, smoothstep(2.2, 3.4, y + (n - 0.5) * 1.6));
    const sand = new Color().copy(COL.sand).lerp(COL.sand2, noise2(wx * 0.6, wz * 0.6, this.seed + 3));
    sand.lerp(COL.wet, smoothstep(0.93, 1.0, t));
    sand.lerp(COL.under, smoothstep(1.02, 1.12, t));
    return grass.lerp(sand, smoothstep(edge - 0.015, edge + 0.015, t));
  }
}

function islandMesh(s: IslandSurface) {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  const push = (x: number, z: number, t: number) => {
    const y = s.height(x, z);
    pos.push(x, y, z);
    uv.push((x + s.zone.x) * 0.16, (z + s.zone.z) * 0.16);
    s.color(x, z, t, y, c);
    col.push(c.r, c.g, c.b);
  };
  push(0, 0, 0);
  for (const t of RINGS) {
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const r = s.radius(a) * t;
      push(Math.cos(a) * r, Math.sin(a) * r, t);
    }
  }
  for (let i = 0; i < SEG; i++) idx.push(0, 1 + ((i + 1) % SEG), 1 + i);
  for (let r = 0; r < RINGS.length - 1; r++) {
    const b0 = 1 + r * SEG;
    const b1 = b0 + SEG;
    for (let i = 0; i < SEG; i++) {
      const j = (i + 1) % SEG;
      idx.push(b0 + i, b0 + j, b1 + i, b0 + j, b1 + j, b1 + i);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new Mesh(g, materials().island);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- landmarks (one per island, they make each one recognisable)

type Animated = { group: Group; update?: (t: number) => void };

/** Balinese split gate (candi bentar) welcoming visitors to the About island. */
function candiBentar(): Animated {
  const m = materials();
  const g = new Group();
  const levels: [number, number, boolean][] = [
    [1.9, 0.6, false],
    [1.7, 1.1, true],
    [1.85, 0.2, false],
    [1.45, 0.9, true],
    [1.6, 0.18, false],
    [1.15, 0.8, true],
    [1.3, 0.16, false],
    [0.85, 0.7, true],
    [0.5, 0.6, true],
    [0.22, 0.45, false],
  ];
  for (const side of [-1, 1]) {
    let y = 0;
    for (const [w, h, brick] of levels) {
      const box = new Mesh(new BoxGeometry(w, h, w * 0.9), brick ? m.brick : m.stone);
      box.position.set(side * (0.7 + w / 2), y + h / 2, 0); // the inner faces stay flush: the "split"
      g.add(box);
      y += h;
    }
  }
  for (let i = 0; i < 3; i++) {
    const step = new Mesh(new BoxGeometry(1.4, 0.16 * (3 - i), 0.5), m.stone);
    step.position.set(0, 0.08 * (3 - i), 1.0 + i * 0.45);
    g.add(step);
  }
  for (const side of [-1, 1]) g.add(tedung(side * 3.1, 0.4));
  return { group: shadows(g) };
}

/** Ceremonial umbrella (tedung). */
function tedung(x: number, z: number) {
  const m = materials();
  const g = new Group();
  const pole = new Mesh(new CylinderGeometry(0.04, 0.04, 2.4, 5), m.wood);
  pole.position.y = 1.2;
  const top = new Mesh(new ConeGeometry(0.62, 0.32, 10), m.gold);
  top.position.y = 2.45;
  const skirt = new Mesh(new CylinderGeometry(0.62, 0.62, 0.22, 10, 1, true), m.white);
  skirt.position.y = 2.2;
  g.add(pole, top, skirt);
  g.position.set(x, 0, z);
  return g;
}

function lighthouse(): Animated {
  const m = materials();
  const g = new Group();
  const tower = new Mesh(new CylinderGeometry(0.55, 0.85, 5.2, 14), m.white);
  tower.position.y = 2.6;
  g.add(tower);
  for (const y of [1.4, 3.5]) {
    const r = (yy: number) => 0.85 - (0.3 * yy) / 5.2 + 0.02;
    const band = new Mesh(new CylinderGeometry(r(y + 0.35), r(y - 0.35), 0.7, 14), m.red);
    band.position.y = y;
    g.add(band);
  }
  const gallery = new Mesh(new CylinderGeometry(0.85, 0.85, 0.12, 14), m.dark);
  gallery.position.y = 5.26;
  const lamp = new Mesh(new CylinderGeometry(0.42, 0.42, 0.7, 12), m.lamp);
  lamp.position.y = 5.67;
  const roof = new Mesh(new ConeGeometry(0.62, 0.6, 12), m.red);
  roof.position.y = 6.32;
  const door = new Mesh(new BoxGeometry(0.5, 0.9, 0.1), m.dark);
  door.position.set(0, 0.45, 0.83);
  g.add(gallery, lamp, roof, door);
  shadows(g);
  lamp.castShadow = false;

  const beamGeo = new ConeGeometry(0.9, 8, 18, 1, true);
  beamGeo.translate(0, -4, 0);
  beamGeo.rotateZ(Math.PI / 2);
  const beamMesh = new Mesh(
    beamGeo,
    new MeshBasicMaterial({ color: '#fff3b8', transparent: true, opacity: 0.09, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
  );
  const pivot = new Group();
  pivot.position.y = 5.67;
  pivot.add(beamMesh);
  g.add(pivot);
  return { group: g, update: (t) => (pivot.rotation.y = t * 0.7) };
}

/** Open Balinese pavilion (bale) with a thatched roof. */
function bale(w = 2.3) {
  const m = materials();
  const g = new Group();
  const k = w / 2 - 0.15;
  for (const [x, z] of [
    [-k, -k],
    [k, -k],
    [-k, k],
    [k, k],
  ]) {
    const post = new Mesh(new CylinderGeometry(0.07, 0.08, 1.8, 6), m.wood);
    post.position.set(x, 0.9, z);
    g.add(post);
  }
  const deck = new Mesh(new BoxGeometry(w, 0.18, w), m.wood);
  deck.position.y = 0.55;
  const roof = new Mesh(new ConeGeometry(w * 0.98, 1.4, 4), m.thatch);
  roof.position.y = 2.45;
  roof.rotation.y = Math.PI / 4;
  g.add(deck, roof);
  return shadows(g);
}

function crates(): Animated {
  const m = materials();
  const g = new Group();
  const spots: [number, number, number, number][] = [
    [-0.55, 0, 0.45, 0.2],
    [0.5, 0, 0.5, -0.15],
    [0, 0, -0.55, 0.4],
    [-0.1, 1, 0.1, 0.1],
    [0.9, 0, -0.9, 0.7],
  ];
  for (const [x, level, z, rot] of spots) {
    const c = new Mesh(new BoxGeometry(0.95, 0.95, 0.95), m.wood);
    c.position.set(x, 0.48 + level * 0.95, z);
    c.rotation.y = rot;
    g.add(c);
  }
  for (const [x, z] of [
    [-1.5, -0.5],
    [-1.2, 0.6],
  ]) {
    const barrel = new Mesh(new CylinderGeometry(0.36, 0.36, 0.95, 12), lambert('#93613a'));
    barrel.position.set(x, 0.48, z);
    g.add(barrel);
  }
  return { group: shadows(g) };
}

function flagPole(mat: Material, height = 3.2): Animated {
  const m = materials();
  const g = new Group();
  const pole = new Mesh(new CylinderGeometry(0.05, 0.06, height, 6), m.white);
  pole.position.y = height / 2;
  const geo = new PlaneGeometry(1.2, 0.75, 6, 1);
  geo.translate(0.6, 0, 0);
  const flag = new Mesh(geo, mat);
  flag.position.y = height - 0.4;
  g.add(pole, flag);
  shadows(g);
  return {
    group: g,
    update: (t) => {
      flag.rotation.y = Math.sin(t * 2.6) * 0.25;
    },
  };
}

function umbrella(x: number, z: number, tilt: number) {
  const m = materials();
  const g = new Group();
  const pole = new Mesh(new CylinderGeometry(0.04, 0.04, 2.2, 5), m.white);
  pole.position.y = 1.1;
  const top = new Mesh(new ConeGeometry(1.25, 0.5, 16, 1, true), m.umbrella);
  top.position.y = 2.25;
  g.add(pole, top);
  g.position.set(x, 0, z);
  g.rotation.z = tilt;
  return shadows(g);
}

// ---------------------------------------------------------------- world

export interface World {
  group: Group;
  /** Ground height at each island's centre, for labels. */
  peaks: Record<ZoneId, number>;
  update(t: number): void;
}

export function buildWorld(seaRocks: readonly CircleCollider[]): World {
  const m = materials();
  const group = new Group();
  const updates: ((t: number) => void)[] = [];
  const peaks = {} as Record<ZoneId, number>;

  const leaves = new Batch();
  const trunks = new Batch();
  const fronds = new Batch();
  const nuts = new Batch();
  const tufts = new Batch();
  const flowers = new Batch();
  const pebbles = new Batch();
  const o = new Object3D();
  const c = new Color();
  const leafDark = new Color('#2f6a34');
  const leafLight = new Color('#94cf62');
  const blossom = ['#e85d9e', '#f6f0f4', '#f2a13a', '#f2d54b'];

  ZONES.forEach((zone, zi) => {
    const style = STYLE[zone.id];
    const s = new IslandSurface(zone, style, 101 + zi * 37);
    const rand = rng(500 + zi * 13);
    const island = new Group();
    island.position.set(zone.x, 0, zone.z);
    island.add(islandMesh(s));
    peaks[zone.id] = s.height(0, 0);

    /** Random spot on the island between two radii fractions, away from the landmark. */
    const spot = (tMin: number, tMax: number, avoid = style.keepOut) => {
      for (let tries = 0; tries < 40; tries++) {
        const a = rand() * Math.PI * 2;
        const r = s.radius(a) * (tMin + rand() * (tMax - tMin));
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (Math.hypot(x, z) < avoid) continue;
        return { x, z, y: s.height(x, z), a, wx: x + zone.x, wz: z + zone.z };
      }
      return null;
    };

    // Palms lean out over the beach.
    for (let i = 0; i < style.palms; i++) {
      const p = spot(0.45, 0.82);
      if (!p) continue;
      const H = 4.2 + rand() * 2.2;
      o.position.set(p.wx, p.y - 0.15, p.wz);
      o.rotation.set(0, -p.a + (rand() - 0.5) * 0.7, 0);
      o.scale.setScalar(H);
      o.updateMatrix();
      trunks.add(o.matrix);
      const top = new Vector3(TRUNK_BEND, 1, 0).applyMatrix4(o.matrix);
      for (let f = 0; f < 8; f++) {
        o.position.copy(top);
        o.rotation.set(0, (f / 8) * Math.PI * 2 + rand() * 0.5, 0.2 + rand() * 0.45);
        o.scale.setScalar(2.2 + rand() * 0.8);
        o.updateMatrix();
        fronds.add(o.matrix, c.setHSL(0.27 + rand() * 0.05, 0.45, 0.42 + rand() * 0.1));
      }
      for (let k = 0; k < 3; k++) {
        o.position.copy(top).add(new Vector3((rand() - 0.5) * 0.45, -0.22 - rand() * 0.1, (rand() - 0.5) * 0.45));
        o.rotation.set(0, 0, 0);
        o.scale.setScalar(1);
        o.updateMatrix();
        nuts.add(o.matrix);
      }
    }

    // Bushes made of many small leaves; some flower (bougainvillea, frangipani).
    for (let i = 0; i < style.bushes; i++) {
      const p = spot(0.2, 0.72);
      if (!p) continue;
      const rb = 0.8 + rand() * 0.9;
      const flowering = rand() < 0.35;
      const centre = new Vector3(p.wx, p.y + 0.25 + rb * 0.35, p.wz);
      const n = Math.round(30 + rb * 36);
      for (let k = 0; k < n; k++) {
        const th = rand() * Math.PI * 2;
        const ph = Math.acos(1 - rand() * 1.2);
        const d = new Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph) * 0.8, Math.sin(ph) * Math.sin(th));
        const pos = centre.clone().addScaledVector(d, rb * (0.55 + 0.45 * Math.cbrt(rand())));
        o.position.copy(pos);
        o.scale.setScalar(1);
        o.rotation.set(0, 0, 0);
        o.lookAt(pos.x + d.x, pos.y + d.y, pos.z + d.z);
        o.rotateZ(rand() * Math.PI * 2);
        o.scale.setScalar((0.5 + rand() * 0.35) * (0.8 + rb * 0.25));
        o.updateMatrix();
        c.copy(leafDark).lerp(leafLight, clamp01(0.35 + d.y * 0.6 + (rand() - 0.5) * 0.35));
        if (flowering && rand() < 0.24) c.set(blossom[Math.floor(rand() * blossom.length)]);
        leaves.add(o.matrix, c);
      }
    }

    // Grass tufts with the odd flower, pebbles along the beach.
    for (let i = 0; i < style.tufts; i++) {
      const p = spot(0.08, 0.8, style.keepOut * 0.8);
      if (!p) continue;
      o.position.set(p.wx, p.y - 0.03, p.wz);
      o.rotation.set(0, rand() * Math.PI * 2, 0);
      const sc = 0.8 + rand() * 0.7;
      o.scale.setScalar(sc);
      o.updateMatrix();
      tufts.add(o.matrix, c.setScalar(0.85 + rand() * 0.3));
      if (rand() < 0.22) {
        o.position.y += 0.5 * sc;
        o.scale.setScalar(0.8 + rand() * 0.5);
        o.updateMatrix();
        flowers.add(o.matrix, c.set(blossom[Math.floor(rand() * blossom.length)]));
      }
    }
    for (let i = 0; i < 6 + Math.floor(rand() * 5); i++) {
      const p = spot(0.86, 0.99, 0);
      if (!p) continue;
      o.position.set(p.wx, p.y - 0.05, p.wz);
      o.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      o.scale.setScalar(0.18 + rand() * 0.3);
      o.updateMatrix();
      pebbles.add(o.matrix);
    }

    // Landmark
    const ground = (x: number, z: number) => s.height(x, z) - 0.05;
    const place = (a: Animated, x = 0, z = 0, rotY = 0) => {
      a.group.position.set(x, ground(x, z), z);
      a.group.rotation.y = rotY;
      island.add(a.group);
      if (a.update) updates.push(a.update);
    };
    const facing = Math.atan2(-zone.x, -zone.z); // towards the spawn at the world centre
    switch (zone.id) {
      case 'profile':
        place(candiBentar(), 0, 0, facing);
        break;
      case 'projects':
        place({ group: bale(2.4) }, -2.2, 1.6, 0.3);
        place({ group: bale(2.0) }, 2.6, -1.8, -0.4);
        break;
      case 'skills':
        place(crates(), 0, 0, 0.3);
        break;
      case 'achievements':
        place(flagPole(m.gold, 3.4), 0, 0);
        break;
      case 'career': {
        place({ group: bale(2.4) }, 0, 0, 0.2);
        // A short jetty pointing at the open sea.
        const a = Math.atan2(-zone.z, -zone.x);
        const r0 = s.radius(a) * 0.72;
        const r1 = s.radius(a) * 1.12;
        const jetty = new Group();
        const len = r1 - r0;
        const deck = new Mesh(new BoxGeometry(1.5, 0.14, len), m.wood);
        deck.position.set(0, 0.62, len / 2);
        jetty.add(deck);
        for (let k = 0; k <= 3; k++) {
          for (const sx of [-0.65, 0.65]) {
            const post = new Mesh(new CylinderGeometry(0.08, 0.08, 2.4, 6), m.wood);
            post.position.set(sx, -0.4, (k / 3) * len);
            jetty.add(post);
          }
        }
        jetty.position.set(Math.cos(a) * r0, 0, Math.sin(a) * r0);
        jetty.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
        island.add(shadows(jetty, true, true));
        break;
      }
      case 'contact':
        place(lighthouse(), 0, 0);
        break;
      case 'games':
        place(flagPole(m.checker, 3.6), 0, 0);
        island.add(umbrella(2.4, 1.6, 0.12), umbrella(-2.2, -1.4, -0.1));
        island.children.slice(-2).forEach((u) => (u.position.y = ground(u.position.x, u.position.z)));
        break;
    }
    group.add(island);
  });

  group.add(trunks.build(trunkGeometry(), m.trunk));
  group.add(fronds.build(frondGeometry(), m.frond));
  group.add(nuts.build(new SphereGeometry(0.16, 6, 4), m.nut));
  group.add(leaves.build(new PlaneGeometry(1, 1), m.leaf));
  group.add(tufts.build(tuftGeometry(), m.tuft, false));
  group.add(flowers.build(new IcosahedronGeometry(0.09, 0), m.flower, false));
  group.add(pebbles.build(rockGeometry(4), m.rock));

  // Rocks in open water, partly submerged.
  const rand = rng(99);
  const seaRockBatch = new Batch();
  for (const r of seaRocks) {
    o.position.set(r.x, -0.25, r.z);
    o.rotation.set(rand() * 0.5, rand() * 6.28, rand() * 0.5);
    o.scale.set(r.r * 1.05, r.r * (0.8 + rand() * 0.6), r.r * 1.05);
    o.updateMatrix();
    seaRockBatch.add(o.matrix);
  }
  group.add(seaRockBatch.build(rockGeometry(9), m.rock));

  return { group, peaks, update: (t) => updates.forEach((u) => u(t)) };
}

// ---------------------------------------------------------------- jukung

/**
 * Jukung: painted dugout hull with a swordfish beak, bamboo outriggers on arched crossbeams,
 * a striped triangular sail and a pennant. Bow points to -Z.
 */
export function createJukung() {
  const t = textures();
  const root = new Group();
  const body = new Group();
  root.add(body);

  // Hull: a sphere reshaped into a canoe; the paint bands follow the original latitude.
  const hullGeo = new SphereGeometry(1, 32, 16);
  const p = hullGeo.attributes.position;
  const cols: number[] = [];
  const paint = (y: number) => {
    if (y >= 0.42) return '#8a5a34'; // deck boards
    if (y >= 0.22) return '#f6f1e4';
    if (y >= 0.1) return '#d8432f';
    if (y >= 0.03) return '#f2c230';
    if (y >= -0.08) return '#f6f1e4';
    if (y >= -0.3) return '#1f6b98';
    return '#173447';
  };
  const c = new Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    c.set(paint(y));
    cols.push(c.r, c.g, c.b);
    const yy = Math.min(y, 0.42);
    const rise = z < 0 ? 0.5 * z ** 4 : 0.32 * z ** 4; // bow and stern sweep up, the bow more
    p.setXYZ(i, x * 0.6 * (1 - 0.32 * Math.abs(z)), yy * 0.62 + rise, z * 2.6);
  }
  hullGeo.setAttribute('color', new Float32BufferAttribute(cols, 3));
  hullGeo.computeVertexNormals();
  const hull = new Mesh(hullGeo, new MeshLambertMaterial({ vertexColors: true, map: t.grain }));
  body.add(hull);

  // Eyes on the bow (jukung are painted to "see" the way).
  for (const side of [-1, 1]) {
    const eye = new Group();
    const white = new Mesh(new CircleGeometry(0.13, 12), new MeshBasicMaterial({ color: '#fffdf6' }));
    const pupil = new Mesh(new CircleGeometry(0.065, 10), new MeshBasicMaterial({ color: '#141414' }));
    pupil.position.set(0.02, 0, 0.002);
    eye.add(white, pupil);
    eye.position.set(side * 0.29, 0.33, -1.95);
    eye.rotation.y = side * (Math.PI / 2 - 0.35);
    body.add(eye);
  }

  // Swordfish beak.
  const beak = new Mesh(new ConeGeometry(0.075, 1.2, 6), lambert('#d8432f'));
  beak.rotation.x = -Math.PI / 2 + 0.28;
  beak.position.set(0, 0.68, -2.95);
  body.add(beak);

  // Outriggers (katir) with upturned bows and arched crossbeams (iwa).
  const bamboo = new MeshLambertMaterial({ color: '#d9b866', map: t.grain });
  const wood = lambert('#6e4a2c');
  for (const s of [-1, 1]) {
    const curve = new CatmullRomCurve3([
      new Vector3(s * 2.25, 0.02, 1.9),
      new Vector3(s * 2.25, 0, 0.4),
      new Vector3(s * 2.25, 0.04, -1.1),
      new Vector3(s * 2.25, 0.22, -2.0),
      new Vector3(s * 2.25, 0.58, -2.45),
    ]);
    body.add(new Mesh(new TubeGeometry(curve, 24, 0.1, 6), bamboo));
  }
  for (const z of [-0.95, 0.85]) {
    const arch = new CatmullRomCurve3([
      new Vector3(-2.25, 0.12, z),
      new Vector3(-1.4, 0.72, z),
      new Vector3(0, 0.82, z),
      new Vector3(1.4, 0.72, z),
      new Vector3(2.25, 0.12, z),
    ]);
    body.add(new Mesh(new TubeGeometry(arch, 20, 0.055, 5), wood));
  }

  // Mast, striped sail on two spars, pennant.
  const mastZ = -0.55;
  body.add(beam(new Vector3(0, 0.3, mastZ), new Vector3(0, 3.7, mastZ), 0.055, wood));
  const sailGroup = new Group();
  const A = new Vector3(0, 0.78, -1.45); // tack
  const B = new Vector3(0, 0.92, 1.45); // clew
  const C = new Vector3(0, 4.3, -0.35); // peak
  const sailGeo = new BufferGeometry();
  sailGeo.setAttribute('position', new Float32BufferAttribute([...A.toArray(), ...B.toArray(), ...C.toArray()], 3));
  sailGeo.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 0.35, 1], 2));
  sailGeo.computeVertexNormals();
  const sail = new Mesh(sailGeo, new MeshLambertMaterial({ map: t.sail, side: DoubleSide }));
  sailGroup.add(sail, beam(A, B, 0.04, wood), beam(A, C, 0.045, wood));
  const pennant = new Mesh(new ConeGeometry(0.12, 0.7, 4), lambert('#d8432f'));
  pennant.rotation.z = -Math.PI / 2;
  pennant.position.set(0.35, 4.25, -0.35);
  sailGroup.add(pennant);
  sailGroup.position.z = mastZ + 0.35;
  sailGroup.rotation.y = 0.5; // trimmed out so the sail reads from the camera's angle
  body.add(sailGroup);

  shadows(root);
  return { root, body, sail: sailGroup };
}

/** Soft dark ellipse under the boat so it sits in the water instead of floating over it. */
export function createBlobShadow() {
  const mesh = new Mesh(
    new PlaneGeometry(3.4, 6.6).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: textures().shadow, color: '#0b3443', transparent: true, depthWrite: false, opacity: 0.75 }),
  );
  return mesh;
}

/**
 * Wake: pooled foam patches (one instanced draw call). Alpha per instance rides on the instance colour.
 */
export function createWake(max = 120) {
  const mat = new MeshBasicMaterial({ map: textures().foam, transparent: true, depthWrite: false });
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vColor.r; diffuseColor.rgb = diffuse;');
  };
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, max);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const c = new Color(0, 0, 0);
  for (let i = 0; i < max; i++) mesh.setColorAt(i, c);
  mesh.count = 0;
  const P = Array.from({ length: max }, () => ({ x: 0, z: 0, vx: 0, vz: 0, age: 0, life: 0, size: 1, rot: 0, a: 0 }));
  let next = 0;
  const o = new Object3D();
  return {
    mesh,
    spawn(x: number, z: number, vx: number, vz: number, life: number, size: number, alpha: number) {
      const q = P[next];
      next = (next + 1) % max;
      Object.assign(q, { x, z, vx, vz, age: 0, life, size, rot: Math.random() * 6.28, a: alpha });
    },
    update(dt: number, heightAt: (x: number, z: number) => number) {
      let n = 0;
      const drag = Math.exp(-1.4 * dt);
      for (const q of P) {
        if (q.age >= q.life) continue;
        q.age += dt;
        if (q.age >= q.life) continue;
        q.x += q.vx * dt;
        q.z += q.vz * dt;
        q.vx *= drag;
        q.vz *= drag;
        const k = q.age / q.life;
        const alpha = q.a * (1 - k) ** 1.4 * Math.min(1, q.age * 10);
        o.position.set(q.x, heightAt(q.x, q.z) + 0.2, q.z);
        o.rotation.set(0, q.rot + k * 0.6, 0);
        o.scale.setScalar(q.size * (1 + k * 1.4));
        o.updateMatrix();
        mesh.setMatrixAt(n, o.matrix);
        mesh.setColorAt(n, c.setScalar(alpha));
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
