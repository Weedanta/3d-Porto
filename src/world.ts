/**
 * Procedural art for Banyuning. Every texture is painted on a canvas at load time and every model is
 * built from code, so the world costs 0 KB of image/model downloads.
 * Look: hand-made low-poly with grain, organic island outlines, foliage made of many small instanced leaves
 * (one draw call per kind), soft real-time shadows and an original cartoon sailing ship.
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
  BackSide,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import monumentFontData from './content/monument-font.json';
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
    rock: new MeshLambertMaterial({ vertexColors: true, map: t.grain }),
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

/**
 * Gives props the same hand-painted look as the islands: every vertex gets the mesh colour mottled by world-scale
 * noise, and UVs are box-projected at a fixed density so the shared grain texture has the same size everywhere
 * (no stretched or missing grain on spheres, boxes or tubes). Basic (unlit) materials and textured ones are skipped.
 */
export function texturize(root: Object3D, density = 1.4, variation = 0.22, seed = 0) {
  const grain = textures().grain;
  const base = new Map<Material, Color>();
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const mat = m.material as MeshLambertMaterial;
    if (!(mat instanceof MeshLambertMaterial) || (mat.map && mat.map !== grain)) return;
    if (!base.has(mat)) base.set(mat, mat.color.clone());
    meshes.push(m);
  });
  const c = new Color();
  const n = new Vector3();
  for (const m of meshes) {
    const mat = m.material as MeshLambertMaterial;
    const geo = (m.geometry = m.geometry.clone());
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const p = geo.attributes.position;
    const nor = geo.attributes.normal;
    const old = mat.vertexColors ? geo.attributes.color : null;
    const col: number[] = [];
    const uv: number[] = [];
    m.updateWorldMatrix(true, false);
    const w = new Vector3();
    for (let i = 0; i < p.count; i++) {
      w.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      n.fromBufferAttribute(nor, i).transformDirection(m.matrixWorld);
      const ax = Math.abs(n.x);
      const ay = Math.abs(n.y);
      const az = Math.abs(n.z);
      if (ay >= ax && ay >= az) uv.push(w.x * density, w.z * density);
      else if (ax >= az) uv.push(w.z * density, w.y * density);
      else uv.push(w.x * density, w.y * density);
      if (old) c.fromBufferAttribute(old as never, i);
      else c.copy(base.get(mat)!);
      const k = 1 - variation / 2 + variation * fbm(w.x * 0.9 + w.y * 0.5, w.z * 0.9 - w.y * 0.4, seed + 11, 3);
      // light from above reads as sun-bleached, undersides slightly darker (like the island slopes)
      const shade = 0.94 + 0.08 * n.y;
      col.push(c.r * k * shade, c.g * k * shade, c.b * k * shade);
    }
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  }
  for (const mat of base.keys()) {
    const l = mat as MeshLambertMaterial;
    l.color.set('#ffffff');
    l.vertexColors = true;
    l.map = grain;
    l.needsUpdate = true;
  }
}

function shadows<T extends Object3D>(o: T, cast = true, receive = false): T {
  o.traverse((c) => {
    c.castShadow = cast;
    c.receiveShadow = receive;
  });
  return o;
}

/**
 * Irregular rock with mossy tops, painted like the island slopes: finer mesh, mottled stone, moss patches
 * on top, a wet dark band and sand at the waterline, box-projected grain at the island's density.
 */
function rockGeometry(seed: number, detail = 3) {
  const g = new IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const cols: number[] = [];
  const uvs: number[] = [];
  const v = new Vector3();
  const c = new Color();
  const low = new Color('#5f6168');
  const high = new Color('#aca596');
  const moss = new Color('#6f9a4e');
  const moss2 = new Color('#9cba5f');
  const wet = new Color('#4a4e52');
  const sand = new Color('#d9c79b');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 1.1 + v.y * 0.7 + 5, v.z * 1.1 - v.y * 0.6 + 5, seed, 3);
    v.multiplyScalar(0.75 + 0.5 * n);
    v.y *= 0.82;
    p.setXYZ(i, v.x, v.y, v.z);
    const m = fbm(v.x * 3 + 2, v.z * 3 - v.y * 2, seed + 7, 3);
    c.copy(low).lerp(high, smoothstep(-0.6, 0.55, v.y) * (0.75 + 0.5 * m));
    const mossy = smoothstep(0.2, 0.55, v.y + (m - 0.5) * 0.6);
    c.lerp(new Color().copy(moss).lerp(moss2, m), mossy * 0.85);
    c.lerp(wet, (1 - smoothstep(-0.05, 0.12, v.y)) * 0.6);
    c.lerp(sand, (1 - smoothstep(-0.32, -0.12, v.y)) * 0.5);
    cols.push(c.r, c.g, c.b);
    const ax = Math.abs(v.x);
    const ay = Math.abs(v.y);
    const az = Math.abs(v.z);
    if (ay >= ax && ay >= az) uvs.push(v.x * 0.5, v.z * 0.5);
    else if (ax >= az) uvs.push(v.z * 0.5, v.y * 0.5);
    else uvs.push(v.x * 0.5, v.y * 0.5);
  }
  g.setAttribute('color', new Float32BufferAttribute(cols, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  g.deleteAttribute('normal');
  const smooth = mergeVertices(g, 1e-4);
  smooth.computeVertexNormals();
  return smooth;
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
  skills: { height: 2.1, palms: 2, bushes: 3, tufts: 38, keepOut: 6.2 },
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

// ---------------------------------------------------------------- Skill Cargo: wooden crates stamped with tool logos
/** Top tools shown as cargo crates (simplified marks drawn on a canvas, no image downloads). */
const CARGO = ['TypeScript', 'Go', 'Rust', 'Kotlin', 'PostgreSQL'] as const;
type Cargo = (typeof CARGO)[number];

/** Plank-and-frame crate face with grain; returns the 2D context to stamp on. */
function woodFace(size: number, seed: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = (() => {
    let x = seed * 9301 + 49297;
    return () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  })();
  const planks = 4;
  const h = size / planks;
  for (let i = 0; i < planks; i++) {
    const l = 0.9 + rnd() * 0.18;
    g.fillStyle = `rgb(${Math.round(176 * l)},${Math.round(122 * l)},${Math.round(70 * l)})`;
    g.fillRect(0, i * h, size, h);
    // grain streaks
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = `rgba(90,52,24,${0.08 + rnd() * 0.14})`;
      g.lineWidth = 1 + rnd() * 2;
      const y = i * h + rnd() * h;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(size * 0.3, y + (rnd() - 0.5) * 8, size * 0.7, y + (rnd() - 0.5) * 8, size, y + (rnd() - 0.5) * 6);
      g.stroke();
    }
    // knot
    if (rnd() < 0.5) {
      g.fillStyle = 'rgba(80,44,20,.35)';
      g.beginPath();
      g.ellipse(rnd() * size, i * h + h / 2, 7, 4, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(50,28,12,.55)'; // gap between planks
    g.fillRect(0, i * h, size, 3);
  }
  // Frame battens + nails.
  const f = size * 0.1;
  g.fillStyle = '#7a4d27';
  g.fillRect(0, 0, size, f);
  g.fillRect(0, size - f, size, f);
  g.fillRect(0, 0, f, size);
  g.fillRect(size - f, 0, f, size);
  g.strokeStyle = 'rgba(30,16,6,.5)';
  g.lineWidth = 3;
  g.strokeRect(f, f, size - 2 * f, size - 2 * f);
  g.strokeRect(1.5, 1.5, size - 3, size - 3);
  g.fillStyle = '#3a3a3a';
  for (const [x, y] of [[f / 2, f / 2], [size - f / 2, f / 2], [f / 2, size - f / 2], [size - f / 2, size - f / 2]]) {
    g.beginPath();
    g.arc(x, y, size * 0.014, 0, Math.PI * 2);
    g.fill();
  }
  return { canvas: c, g };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Simplified mark for each tool, centred at (cx, cy) with size s. */
function drawLogo(g: CanvasRenderingContext2D, name: Cargo, cx: number, cy: number, s: number) {
  g.save();
  g.translate(cx - s / 2, cy - s / 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  switch (name) {
    case 'TypeScript':
      roundRect(g, 0, 0, s, s, s * 0.1);
      g.fillStyle = '#3178c6';
      g.fill();
      g.fillStyle = '#fff';
      g.font = `800 ${s * 0.46}px system-ui, sans-serif`;
      g.textAlign = 'right';
      g.textBaseline = 'alphabetic';
      g.fillText('TS', s * 0.92, s * 0.9);
      break;
    case 'Go':
      g.fillStyle = '#00add8';
      g.font = `italic 900 ${s * 0.62}px system-ui, sans-serif`;
      g.fillText('GO', s * 0.6, s * 0.52);
      g.strokeStyle = '#00add8';
      g.lineCap = 'round';
      g.lineWidth = s * 0.045;
      for (const [y, x0, x1] of [[0.36, 0.0, 0.2], [0.5, -0.04, 0.16], [0.64, 0.02, 0.18]]) {
        g.beginPath();
        g.moveTo(s * x0, s * y);
        g.lineTo(s * x1, s * y);
        g.stroke();
      }
      break;
    case 'Rust': {
      const r = s * 0.42;
      g.translate(s / 2, s / 2);
      g.fillStyle = '#1b1b1b';
      g.beginPath();
      const teeth = 16;
      for (let i = 0; i < teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const rr = i % 2 ? r * 0.86 : r;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
      g.fillStyle = '#f0e0c8';
      g.beginPath();
      g.arc(0, 0, r * 0.7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#1b1b1b';
      g.font = `900 ${s * 0.48}px Georgia, serif`;
      g.fillText('R', 0, s * 0.03);
      break;
    }
    case 'Kotlin': {
      const grad = g.createLinearGradient(0, s, s, 0);
      grad.addColorStop(0, '#e44857');
      grad.addColorStop(0.5, '#c711e1');
      grad.addColorStop(1, '#7f52ff');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(s * 0.05, s * 0.05);
      g.lineTo(s * 0.95, s * 0.05);
      g.lineTo(s * 0.5, s * 0.5);
      g.lineTo(s * 0.95, s * 0.95);
      g.lineTo(s * 0.05, s * 0.95);
      g.closePath();
      g.fill();
      break;
    }
    case 'PostgreSQL': {
      // A friendly blue elephant head.
      g.fillStyle = '#336791';
      g.strokeStyle = '#fff';
      g.lineWidth = s * 0.04;
      g.beginPath(); // ear
      g.ellipse(s * 0.3, s * 0.42, s * 0.2, s * 0.26, -0.2, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath(); // head
      g.ellipse(s * 0.56, s * 0.4, s * 0.3, s * 0.28, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.lineCap = 'round';
      g.lineWidth = s * 0.16; // trunk
      g.strokeStyle = '#336791';
      g.beginPath();
      g.moveTo(s * 0.72, s * 0.55);
      g.quadraticCurveTo(s * 0.8, s * 0.82, s * 0.62, s * 0.9);
      g.stroke();
      g.fillStyle = '#fff';
      g.beginPath(); // eye
      g.arc(s * 0.62, s * 0.34, s * 0.045, 0, Math.PI * 2);
      g.fill();
      break;
    }
  }
  g.restore();
}

function cargoTextures(name: Cargo, seed: number) {
  const make = (withLogo: boolean) => {
    const size = 256;
    const { canvas, g } = woodFace(size, seed + (withLogo ? 0 : 7));
    if (withLogo) {
      // Painted label plate, logo, burnt-in name.
      g.fillStyle = 'rgba(250,240,220,.92)';
      roundRect(g, 46, 40, 164, 176, 14);
      g.fill();
      g.strokeStyle = 'rgba(60,34,14,.6)';
      g.lineWidth = 4;
      g.stroke();
      drawLogo(g, name, 128, 112, 104);
      g.fillStyle = '#4a2a12';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 ${name.length > 8 ? 20 : 24}px system-ui, sans-serif`;
      g.fillText(name.toUpperCase(), 128, 190);
    }
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { logo: make(true), plain: make(false) };
}

function crates(): Animated {
  const g = new Group();
  const S = 1.6; // crate size
  // Pyramid stack in front, facing the camera (+Z): three on the ground, two on top.
  const spots: [number, number, number, number][] = [
    [-1.72, 0, 0.1, 0.06],
    [0, 0, 0.25, -0.03],
    [1.72, 0, 0.05, 0.05],
    [-0.86, 1, 0.15, -0.05],
    [0.88, 1, 0.12, 0.07],
  ];
  const box = new BoxGeometry(S, S, S);
  spots.forEach(([x, level, z, rot], i) => {
    const t = cargoTextures(CARGO[i], i + 1);
    const plain = new MeshLambertMaterial({ map: t.plain });
    const logo = new MeshLambertMaterial({ map: t.logo });
    // Box face order: +x, -x, +y, -y, +z, -z. Logo on the front and on the lid (the camera looks down).
    const c = new Mesh(box, [plain, plain, logo, plain, logo, plain]);
    c.position.set(x, S / 2 + level * S, z);
    c.rotation.y = rot;
    g.add(c);
  });
  // A barrel and a loose rope coil to make it feel like a dockside warehouse.
  const barrel = new Mesh(new CylinderGeometry(0.42, 0.42, 1.1, 14), lambert('#93613a', false));
  barrel.position.set(-3.0, 0.55, -0.7);
  const hoop = lambert('#4b4b4b', false);
  for (const y of [0.2, 0.9]) {
    const h = new Mesh(new CylinderGeometry(0.435, 0.435, 0.07, 14), hoop);
    h.position.set(-3.0, y, -0.7);
    g.add(h);
  }
  g.add(barrel);
  texturize(barrel, 2, 0.2, 5);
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
        place(crates(), 0, 0.6, 0); // front faces the camera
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
  group.add(pebbles.build(rockGeometry(4, 1), m.rock));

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
  group.add(seaRockBatch.build(rockGeometry(9, 2), m.rock));

  return { group, peaks, update: (t) => updates.forEach((u) => u(t)) };
}

// ---------------------------------------------------------------- the ship

const rgbOf = (hex: string) => {
  const c = new Color(hex);
  return [c.r * 255, c.g * 255, c.b * 255] as const;
};

/**
 * Hand-painted hull planking, laid out in the hull sphere's UVs (v follows the sphere's height, so every band
 * and plank line is a horizontal strake on the ship): caulked seams, staggered butt joints with nail heads,
 * wood grain, chipped paint showing bare wood, a gilded ornament band and grime towards the waterline.
 */
function hullTexture() {
  const W = 1024;
  const H = 512;
  const row = (y: number) => (Math.acos(y) / Math.PI) * H; // sphere height -> canvas row
  const BANDS: { top: number; col: readonly number[]; kind: 'deck' | 'plank' | 'gold' }[] = [
    { top: 1, col: rgbOf('#9a6a3e'), kind: 'deck' },
    { top: 0.42, col: rgbOf('#f3ead6'), kind: 'plank' },
    { top: 0.3, col: rgbOf('#e9b649'), kind: 'gold' },
    { top: 0.2, col: rgbOf('#1f8a8a'), kind: 'plank' },
    { top: -0.25, col: rgbOf('#f3ead6'), kind: 'plank' },
    { top: -0.33, col: rgbOf('#2b4553'), kind: 'plank' },
  ];
  const bare = rgbOf('#b08458');
  const red = rgbOf('#c0442f');
  const goldTop = row(0.3);
  const goldBot = row(0.2);
  const tex = paint(W, H, (ctx) =>
    pixels(ctx, W, H, (x, y, p) => {
      const sy = Math.cos(((y + 0.5) / H) * Math.PI);
      let b = 0;
      while (b < BANDS.length - 1 && sy < BANDS[b + 1].top) b++;
      const band = BANDS[b];
      const top = row(band.top);
      let col: readonly number[] = band.col;
      let v = 1;
      if (band.kind === 'gold') {
        // Gilded rubbing strake with a painted lozenge frieze (a little Balinese ornament).
        const cy = (goldTop + goldBot) / 2;
        const hh = (goldBot - goldTop) / 2;
        const d = Math.abs((x % 40) - 20) / 20 + Math.abs(y - cy) / (hh * 0.8);
        if (d < 0.5) col = red;
        else if (d < 0.66) v = 0.55;
        if (y - goldTop < 1.5 || goldBot - y < 1.5) v = 0.5;
        v *= 0.92 + 0.12 * fbm(x / 6, y / 6, 4, 2, W / 6, 0);
      } else {
        const plankH = band.kind === 'deck' ? 16 : 11;
        const pi = Math.floor((y - top) / plankH);
        const off = hash2(pi, b, 17) * 190;
        const seg = Math.floor((x + off) / 190);
        const jx = (x + off) % 190;
        const tone = 0.88 + 0.16 * hash2(pi, seg, 23);
        const grainN = fbm(x / 28, y / 5, 5 + b, 3, W / 28, 0);
        v = tone * (0.9 + 0.1 * Math.sin(y * 1.4 + grainN * 14));
        if ((y - top) % plankH < 1.3) v *= 0.5; // caulked seam
        if (jx < 1.6) v *= 0.55; // butt joint
        const ny = (y - top) % plankH;
        if ((Math.abs(jx - 5) < 1.3 || Math.abs(jx - 185) < 1.3) && Math.abs(ny - plankH / 2) < 1.4) v *= 0.45; // nail heads
        if (band.kind === 'plank') {
          // Chipped paint: bare wood shows through in ragged patches, with a pale lifted edge around them.
          const chip = fbm(x / 9, y / 7, 31 + b, 3, W / 9, 0);
          if (chip > 0.73) col = bare;
          else if (chip > 0.7) v *= 1.1;
          // Grime and water stains towards the waterline.
          v *= 1 - 0.22 * smoothstep(0.05, -0.32, sy) * (0.6 + 0.4 * fbm(x / 20, y / 4, 8, 2, W / 20, 0));
        }
      }
      if (hash2(x, y, 41) < 0.03) v *= 0.85;
      p[0] = Math.min(255, col[0] * v);
      p[1] = Math.min(255, col[1] * v);
      p[2] = Math.min(255, col[2] * v);
      p[3] = 255;
    }),
  );
  tex.wrapS = RepeatWrapping;
  return tex;
}

/** Fore-aft deck planks (tiles): tarred seams, staggered butt joints, nail pairs, grain and scuffs. */
function deckTexture() {
  const base = rgbOf('#b07a46');
  return paint(
    256,
    256,
    (ctx) =>
      pixels(ctx, 256, 256, (x, y, p) => {
        const col = Math.floor(x / 32);
        const off = hash2(col, 0, 5) * 256;
        const seg = Math.floor((y + off) / 128);
        const jy = (y + off) % 128;
        const tone = 0.82 + 0.22 * hash2(col, seg, 9);
        const n = fbm(x / 6, y / 40, 13 + col, 3, 256 / 6, 256 / 40);
        let v = tone * (0.86 + 0.14 * Math.sin(x * 0.9 + n * 16));
        if (x % 32 < 2) v *= 0.42;
        if (jy < 1.5) v *= 0.5;
        if ((Math.abs(jy - 5) < 1.4 || Math.abs(jy - 123) < 1.4) && (Math.abs((x % 32) - 10) < 1.4 || Math.abs((x % 32) - 22) < 1.4)) v *= 0.4;
        v *= 0.9 + 0.1 * fbm(x / 30, y / 30, 3, 2, 256 / 30);
        p[0] = base[0] * v;
        p[1] = base[1] * v;
        p[2] = base[2] * v;
        p[3] = 255;
      }),
    true,
  );
}

/** White-washed vertical boards with chipped paint, for the cabin walls. */
function boardTexture() {
  const paintC = rgbOf('#f3ead6');
  const wood = rgbOf('#8a5a32');
  return paint(
    128,
    128,
    (ctx) =>
      pixels(ctx, 128, 128, (x, y, p) => {
        const col = Math.floor(x / 16);
        let c: readonly number[] = paintC;
        let v = 0.9 + 0.1 * hash2(col, 1, 3);
        v *= 0.93 + 0.07 * Math.sin(x * 1.1 + fbm(x / 4, y / 24, 7, 2, 32, 128 / 24) * 10);
        if (x % 16 < 1.5) v *= 0.55;
        const chip = fbm(x / 7, y / 7, 19, 3, 128 / 7);
        if (chip > 0.7) c = wood;
        else if (chip > 0.665) v *= 1.08;
        v *= 1 - 0.18 * (y / 128) ** 3; // dirt at the foot of the wall
        p[0] = Math.min(255, c[0] * v);
        p[1] = Math.min(255, c[1] * v);
        p[2] = Math.min(255, c[2] * v);
        p[3] = 255;
      }),
    true,
  );
}

/** Terracotta roof tiles in overlapping rows, each tile with a rounded, shadowed lower edge. */
function tileTexture() {
  const base = rgbOf('#c75a3a');
  return paint(
    128,
    128,
    (ctx) =>
      pixels(ctx, 128, 128, (x, y, p) => {
        const r = Math.floor(y / 16);
        const tx = (x + (r % 2) * 8) % 16;
        const ty = y % 16;
        const ti = Math.floor((x + (r % 2) * 8) / 16);
        const tone = 0.85 + 0.2 * hash2(ti, r, 7);
        const edge = 12 + 3 * Math.sqrt(Math.max(0, 1 - ((tx - 8) / 8) ** 2)); // rounded tile foot
        let v = tone * (0.8 + 0.2 * (ty / 16)); // lighter towards the overlapping foot
        if (ty > edge) v *= 0.5;
        if (tx < 0.8) v *= 0.6;
        v *= 0.92 + 0.1 * fbm(x / 8, y / 8, 29, 2, 16);
        p[0] = Math.min(255, base[0] * v);
        p[1] = Math.min(255, base[1] * v);
        p[2] = Math.min(255, base[2] * v);
        p[3] = 255;
      }),
    true,
  );
}

/** Naga scales: overlapping emerald scales with dark rims and a gold sheen on each. */
function scaleTexture() {
  const green = rgbOf('#2f9a66');
  const rim = rgbOf('#185c3d');
  const sheen = rgbOf('#e8c45a');
  return paint(
    64,
    64,
    (ctx) =>
      pixels(ctx, 64, 64, (x, y, p) => {
        const r = Math.floor(y / 16);
        const sx = ((x + (r % 2) * 8) % 16) - 8;
        const sy = (y % 16) - 2;
        const d = Math.hypot(sx, sy) / 10;
        let c: readonly number[] = green;
        let v = 1.05 - 0.3 * d;
        if (d > 0.9 && sy > 0) c = rim;
        else if (d < 0.35) {
          c = sheen;
          v = 0.95;
        }
        p[0] = Math.min(255, c[0] * v);
        p[1] = Math.min(255, c[1] * v);
        p[2] = Math.min(255, c[2] * v);
        p[3] = 255;
      }),
    true,
  );
}

/**
 * Canvas sail cloth, painted like a real working sail: woven texture, double-stitched panel seams, a hemmed
 * border with corner patches and grommets, a row of reef points, one old patch, weathering towards the foot,
 * and the owner's logo (the Wedanta Company roundel, /icon-512.png) painted in the middle.
 */
function sailCloth(w: number, h: number) {
  const draw = (ctx: CanvasRenderingContext2D) => {
    const base = rgbOf('#f5ecd6');
    pixels(ctx, w, h, (x, y, p) => {
      const weave = ((x + y) % 2 ? 0.985 : 1.015) * (0.97 + 0.03 * hash2(x >> 1, y >> 1, 4));
      const dirt = 1 - 0.13 * (y / h) ** 2 - 0.08 * fbm(x / 40, y / 40, 12, 3);
      const v = weave * dirt;
      p[0] = base[0] * v;
      p[1] = base[1] * v;
      p[2] = base[2] * v;
      p[3] = 255;
    });
    const stitch = (x0: number, y0: number, x1: number, y1: number) => {
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    // Panel seams: a soft fold shadow and two stitch rows each.
    for (let x = w / 7; x < w - 2; x += w / 7) {
      ctx.fillStyle = 'rgba(120, 90, 50, 0.13)';
      ctx.fillRect(x - 3, 0, 6, h);
      ctx.strokeStyle = 'rgba(110, 80, 45, 0.5)';
      ctx.lineWidth = 1.2;
      stitch(x - 2, 0, x - 2, h);
      stitch(x + 2, 0, x + 2, h);
    }
    // An old patch, sewn on off-square.
    ctx.save();
    ctx.translate(w * 0.17, h * 0.72);
    ctx.rotate(-0.08);
    ctx.fillStyle = '#e6d6b0';
    ctx.fillRect(-26, -20, 52, 40);
    ctx.strokeStyle = 'rgba(110, 80, 45, 0.6)';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(-22, -16, 44, 32);
    ctx.restore();
    // Hem all round, with stitching.
    const hem = Math.round(Math.min(w, h) * 0.05);
    ctx.fillStyle = 'rgba(190, 160, 110, 0.45)';
    ctx.fillRect(0, 0, w, hem);
    ctx.fillRect(0, h - hem, w, hem);
    ctx.fillRect(0, 0, hem, h);
    ctx.fillRect(w - hem, 0, hem, h);
    ctx.strokeStyle = 'rgba(110, 80, 45, 0.55)';
    stitch(hem, hem, w - hem, hem);
    stitch(hem, h - hem, w - hem, h - hem);
    stitch(hem, hem, hem, h - hem);
    stitch(w - hem, hem, w - hem, h - hem);
    // Corner reinforcement patches and brass grommets.
    for (const [cx, cy] of [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ]) {
      const sx = cx ? -1 : 1;
      const sy = cy ? -1 : 1;
      ctx.fillStyle = 'rgba(175, 140, 90, 0.5)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + sx * hem * 4, cy);
      ctx.lineTo(cx, cy + sy * hem * 4);
      ctx.fill();
      ctx.fillStyle = '#b48a3c';
      ctx.beginPath();
      ctx.arc(cx + sx * hem * 0.9, cy + sy * hem * 0.9, hem * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5b4126';
      ctx.beginPath();
      ctx.arc(cx + sx * hem * 0.9, cy + sy * hem * 0.9, hem * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Reef band with little tied rope points.
    const ry = h * 0.2;
    ctx.fillStyle = 'rgba(170, 135, 85, 0.35)';
    ctx.fillRect(0, ry - 4, w, 8);
    ctx.strokeStyle = '#8a6a44';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let x = w / 12; x < w; x += w / 12) {
      ctx.beginPath();
      ctx.moveTo(x, ry - 5);
      ctx.quadraticCurveTo(x + 3, ry + 6, x - 1, ry + 13);
      ctx.stroke();
    }
  };
  const tex = paint(w, h, draw);
  const img = new Image();
  img.onload = () => {
    const ctx = ((tex as CanvasTexture).image as HTMLCanvasElement).getContext('2d')!;
    const r = Math.min(w, h) * 0.3;
    const cx = w / 2;
    const cy = h * 0.55;
    // A painted ring behind the roundel so it reads as an emblem on cloth, not a sticker.
    ctx.fillStyle = '#f2a13a';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    // Let the cloth show through the paint a little.
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#d8c9a8';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    tex.needsUpdate = true;
  };
  img.src = '/icon-512.png';
  return tex;
}

/** A square sail, bellied forward (towards -z) by the wind. */
function squareSail(width: number, height: number, map: Texture) {
  const geo = new PlaneGeometry(width, height, 12, 8);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / (width / 2);
    const v = p.getY(i) / (height / 2);
    p.setZ(i, -(1 - u * u) * (1 - 0.35 * v * v) * width * 0.16);
  }
  geo.computeVertexNormals();
  return new Mesh(geo, new MeshLambertMaterial({ map, side: DoubleSide }));
}

/**
 * Ink outlines (inverted hull): a back-face copy of the mesh with smooth normals, pushed out by `width`.
 * Only the hero ship gets them, so it pops out of the scene like a character in a cartoon cooking game.
 */
const INK = '#1a2c35';
const inkMats = new Map<number, MeshBasicMaterial>();
function addInk(mesh: Mesh, width: number) {
  let mat = inkMats.get(width);
  if (!mat) {
    mat = new MeshBasicMaterial({ color: INK, side: BackSide });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normal * ${width.toFixed(4)};`);
    };
    mat.customProgramCacheKey = () => `ink${width}`;
    inkMats.set(width, mat);
  }
  const g = mesh.geometry.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  const smooth = mergeVertices(g, 1e-3);
  smooth.computeVertexNormals();
  const ink = new Mesh(smooth, mat);
  ink.castShadow = false;
  ink.receiveShadow = false;
  ink.raycast = () => {};
  mesh.add(ink);
}

/**
 * Naga figurehead (the Balinese dragon of temple gates and cremation towers): an S-curved scaly neck with a
 * flame mane, a gilded crowned head with swept-back horns, open jaws, fangs and whiskers. Faces -z.
 */
function naga(inked: (m: Mesh, w: number) => Mesh) {
  const g = new Group();
  const scales = scaleTexture();
  scales.repeat.set(8, 3);
  const skin = new MeshLambertMaterial({ map: scales });
  const gold = new MeshLambertMaterial({ color: '#efc04a' });
  const red = lambert('#d8432f');
  const orange = lambert('#f2a13a');
  const green = new MeshLambertMaterial({ color: '#2f9a66' });
  const white = lambert('#fbf6ea');
  const black = new MeshBasicMaterial({ color: '#141414' });

  // Neck: a tapering tube along an S-curve.
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0.05),
    new Vector3(0, 0.12, -0.25),
    new Vector3(0, 0.32, -0.45),
    new Vector3(0, 0.44, -0.66),
    new Vector3(0, 0.46, -0.82),
  ]);
  const TS = 28;
  const RS = 10;
  const neckGeo = new TubeGeometry(curve, TS, 0.15, RS, false);
  const np = neckGeo.attributes.position;
  const c = new Vector3();
  const q = new Vector3();
  for (let i = 0; i <= TS; i++) {
    curve.getPointAt(i / TS, c);
    const k = 1 - 0.38 * (i / TS);
    for (let j = 0; j <= RS; j++) {
      const idx = i * (RS + 1) + j;
      q.fromBufferAttribute(np, idx).sub(c).multiplyScalar(k).add(c);
      np.setXYZ(idx, q.x, q.y, q.z);
    }
  }
  neckGeo.computeVertexNormals();
  g.add(inked(new Mesh(neckGeo, skin), 0.022));

  // Flame mane down the back of the neck: red fins with orange tips.
  const T = new Vector3();
  for (let i = 1; i <= 7; i++) {
    const s = 0.1 + i * 0.11;
    curve.getPointAt(s, c);
    curve.getTangentAt(s, T);
    const back = new Vector3(0, -T.z, T.y).normalize(); // the side of the curve facing aft/up
    const r = 0.15 * (1 - 0.38 * s);
    const fin = new Mesh(new ConeGeometry(0.06, 0.22 - i * 0.012, 4), i % 2 ? red : orange);
    fin.scale.set(0.45, 1, 1);
    fin.position.copy(c).addScaledVector(back, r + 0.06);
    fin.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), back.clone().addScaledVector(T, -0.6).normalize());
    g.add(fin);
  }

  // Head.
  const head = new Group();
  const skull = new Mesh(new SphereGeometry(0.17, 16, 12), green);
  skull.scale.set(1, 0.85, 1.2);
  const snout = new Mesh(new SphereGeometry(0.12, 14, 10), green);
  snout.scale.set(0.95, 0.65, 1.45);
  snout.position.set(0, -0.01, -0.22);
  const jaw = new Mesh(new SphereGeometry(0.1, 12, 8), green);
  jaw.scale.set(0.85, 0.4, 1.5);
  jaw.position.set(0, -0.12, -0.15);
  jaw.rotation.x = 0.38;
  const mouth = new Mesh(new SphereGeometry(0.085, 10, 8), lambert('#a8322a'));
  mouth.scale.set(0.8, 0.5, 1.3);
  mouth.position.set(0, -0.08, -0.22);
  const tongue = new Mesh(new BoxGeometry(0.04, 0.015, 0.16), red);
  tongue.position.set(0, -0.12, -0.33);
  tongue.rotation.x = 0.35;
  head.add(inked(skull, 0.02), inked(snout, 0.018), inked(jaw, 0.016), mouth, tongue);
  // Gilded brow plate and snout ridge.
  const brow = new Mesh(new BoxGeometry(0.26, 0.04, 0.1), gold);
  brow.position.set(0, 0.1, -0.08);
  brow.rotation.x = -0.25;
  const ridge = new Mesh(new BoxGeometry(0.05, 0.035, 0.22), gold);
  ridge.position.set(0, 0.07, -0.24);
  ridge.rotation.x = 0.12;
  head.add(brow, ridge);
  for (const s of [-1, 1]) {
    const fang = new Mesh(new ConeGeometry(0.018, 0.07, 6), white);
    fang.rotation.x = Math.PI;
    fang.position.set(s * 0.055, -0.08, -0.31);
    const eye = new Mesh(new SphereGeometry(0.05, 12, 8), white);
    eye.position.set(s * 0.1, 0.05, -0.1);
    const pupil = new Mesh(new SphereGeometry(0.026, 8, 6), black);
    pupil.position.set(s * 0.125, 0.055, -0.135);
    const nostril = new Mesh(new SphereGeometry(0.016, 6, 4), black);
    nostril.position.set(s * 0.04, 0.03, -0.38);
    // Horns swept back and up.
    const horn = new Mesh(new ConeGeometry(0.04, 0.34, 8), gold);
    horn.position.set(s * 0.08, 0.17, 0.08);
    horn.rotation.set(1.05, 0, s * -0.25);
    // Ear frills.
    const frill = new Mesh(new ConeGeometry(0.06, 0.2, 4), red);
    frill.scale.set(0.4, 1, 1);
    frill.position.set(s * 0.17, 0.0, 0.06);
    frill.rotation.set(1.2, 0, s * -0.9);
    // Whiskers curling out and back.
    const whisker = new Mesh(
      new TubeGeometry(new CatmullRomCurve3([new Vector3(s * 0.08, -0.02, -0.34), new Vector3(s * 0.2, -0.04, -0.3), new Vector3(s * 0.3, 0.02, -0.18), new Vector3(s * 0.33, 0.1, -0.1)]), 12, 0.011, 4),
      gold,
    );
    head.add(fang, eye, pupil, nostril, inked(horn, 0.012), frill, whisker);
  }
  // Crown (gelungan): five gold spikes with a red jewel.
  for (let i = -2; i <= 2; i++) {
    const spike = new Mesh(new ConeGeometry(0.025, 0.12 - Math.abs(i) * 0.02, 5), gold);
    spike.position.set(i * 0.035, 0.17, -0.02 + Math.abs(i) * 0.02);
    spike.rotation.x = -0.2;
    head.add(spike);
  }
  const jewel = new Mesh(new SphereGeometry(0.03, 10, 8), lambert('#d8432f'));
  jewel.position.set(0, 0.14, -0.1);
  head.add(jewel);

  head.position.copy(curve.getPointAt(1)).add(new Vector3(0, 0.04, -0.05));
  head.rotation.x = 0.12;
  g.add(head);
  return g;
}

/**
 * The player's ship: an original chubby cartoon sloop, painted like a hand-made toy. Teal hull with chipped
 * paint and a gilded strake, a plank deck, railing and rigging, a little stern house with a tiled roof, barrels
 * and rope, cannons, a naga figurehead, two hemmed square sails with the owner's emblem, a crow's nest and the
 * Indonesian flag. Ink outlines make it read clearly against the sea. Bow faces -Z.
 */
export function createShip() {
  const t = textures();
  const root = new Group();
  const body = new Group();
  root.add(body);
  const wood = new MeshLambertMaterial({ color: '#7a4f2c', map: t.grain });
  const dark = new MeshLambertMaterial({ color: '#4a2f1b', map: t.grain });
  const rope = new MeshLambertMaterial({ color: '#3d2a19' });
  const gold = lambert('#e9b649');
  const inks: [Mesh, number][] = [];
  const inked = (m: Mesh, w: number) => {
    inks.push([m, w]);
    return m;
  };

  // Hull: a sphere reshaped into a round-bellied hull, flat deck on top, bow and stern raised.
  const DECK = 0.42;
  const rise = (z: number) => (z < 0 ? 0.35 * z ** 4 : 0.5 * z ** 4); // the stern rises a little more
  const hullShape = (x: number, y: number, z: number) => new Vector3(x * 1.08 * (1 - 0.3 * z * z), Math.min(y, DECK) * 0.95 + rise(z), z * 2.5);
  const ring = Math.sqrt(1 - DECK * DECK);
  /** Deck height and half-width at a deck position (z in world units). */
  const deckAt = (z: number) => {
    const zn = z / 2.5;
    return { y: DECK * 0.95 + rise(zn), half: Math.sqrt(Math.max(0, ring * ring - zn * zn)) * 1.08 * (1 - 0.3 * zn * zn) };
  };
  const hullGeo = new SphereGeometry(1, 48, 24);
  const p = hullGeo.attributes.position;
  const ao: number[] = [];
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // Baked light: darker towards the keel, a bright lip just under the rail (painted-toy look).
    const k = 0.62 + 0.38 * smoothstep(-0.95, 0.3, y) + (y > 0.3 && y < 0.42 ? 0.06 : 0);
    ao.push(k, k, k * 0.98);
    v.copy(hullShape(p.getX(i), y, p.getZ(i)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  hullGeo.setAttribute('color', new Float32BufferAttribute(ao, 3));
  hullGeo.computeVertexNormals();
  body.add(inked(new Mesh(hullGeo, new MeshLambertMaterial({ vertexColors: true, map: hullTexture() })), 0.035));

  // Plank deck: a grid that follows the deck outline and the raised bow and stern.
  {
    const NX = 8;
    const NZ = 40;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= NZ; j++) {
      const z = (-1 + (2 * j) / NZ) * ring * 0.99 * 2.5;
      const d = deckAt(z);
      for (let i = 0; i <= NX; i++) {
        const x = (-1 + (2 * i) / NX) * d.half * 0.985;
        pos.push(x, d.y + 0.012, z);
        uv.push(x * 1.4 + 0.5, z * 0.45);
      }
    }
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i;
        const b = a + NX + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    const deckGeo = new BufferGeometry();
    deckGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    deckGeo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    deckGeo.setIndex(idx);
    deckGeo.computeVertexNormals();
    const deck = new Mesh(deckGeo, new MeshLambertMaterial({ map: deckTexture(), side: DoubleSide }));
    body.add(deck);
  }

  // Railing along the deck edge, with posts.
  const railPts: Vector3[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const q = hullShape(Math.cos(a) * ring * 0.97, DECK, Math.sin(a) * ring * 0.97);
    railPts.push(q);
    if (i % 5 === 0) body.add(beam(q, q.clone().setY(q.y + 0.32), 0.035, dark, 4));
  }
  const rail = new CatmullRomCurve3(railPts.map((q) => q.clone().setY(q.y + 0.32)), true);
  body.add(inked(new Mesh(new TubeGeometry(rail, 80, 0.05, 6, true), dark), 0.018));

  // Stern house: board walls sunk into the deck (no gap underneath), a gabled terracotta roof, round windows
  // facing aft and a door facing forward. Sized to sit inside the deck outline, so nothing hangs over the side.
  const cabin = new Group();
  const CZ = 1.2; // centre, fore-aft
  const CD = 0.82; // depth
  const CW = 2 * Math.min(deckAt(CZ - CD / 2).half, deckAt(CZ + CD / 2).half) - 0.12;
  const floor = deckAt(CZ - CD / 2).y; // the lower (forward) end of the deck under the house
  const WALL = 0.62;
  const boards = boardTexture();
  boards.repeat.set(2, 1);
  const wallMat = new MeshLambertMaterial({ map: boards });
  const walls = new Mesh(new BoxGeometry(CW, WALL + 0.25, CD), wallMat);
  walls.position.y = (WALL - 0.25) / 2;
  cabin.add(inked(walls, 0.025));
  // Corner posts.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const post = new Mesh(new BoxGeometry(0.08, WALL + 0.02, 0.08), dark);
      post.position.set((sx * CW) / 2, WALL / 2, (sz * CD) / 2);
      cabin.add(post);
    }
  // Gable roof: two tiled slabs on a ridge, with board-filled gables.
  const RH = 0.36;
  const slope = Math.atan2(RH, CW / 2 + 0.1);
  const slab = Math.hypot(RH, CW / 2 + 0.1) + 0.06;
  const tiles = tileTexture();
  tiles.repeat.set(2.5, 2);
  const roofMat = new MeshLambertMaterial({ map: tiles });
  for (const s of [-1, 1]) {
    const r = new Mesh(new BoxGeometry(slab, 0.07, CD + 0.28), roofMat);
    r.rotation.z = -s * slope;
    r.position.set((s * slab * Math.cos(slope)) / 2, WALL + RH / 2 + 0.03, 0);
    cabin.add(inked(r, 0.02));
  }
  const gableShape = new Shape([new Vector2(-CW / 2, 0), new Vector2(CW / 2, 0), new Vector2(0, RH)]);
  for (const s of [-1, 1]) {
    const gab = new Mesh(new ShapeGeometry(gableShape), new MeshLambertMaterial({ map: boards, side: DoubleSide }));
    gab.position.set(0, WALL, (s * CD) / 2);
    cabin.add(gab);
  }
  const ridgeBeam = new Mesh(new BoxGeometry(0.07, 0.07, CD + 0.34), dark);
  ridgeBeam.position.y = WALL + RH + 0.04;
  cabin.add(ridgeBeam);
  // Round windows on the stern wall.
  for (const x of [-CW * 0.25, CW * 0.25]) {
    const win = new Mesh(new CircleGeometry(0.11, 16), new MeshBasicMaterial({ color: '#ffd97a' }));
    win.position.set(x, WALL * 0.55, CD / 2 + 0.01);
    const frame = new Mesh(new TorusGeometry(0.12, 0.025, 6, 18), gold);
    frame.position.copy(win.position);
    cabin.add(win, frame);
  }
  // Door with a little porthole, facing the mast.
  const door = new Mesh(new BoxGeometry(0.3, 0.48, 0.04), dark);
  door.position.set(0, 0.24, -CD / 2 - 0.02);
  const doorWin = new Mesh(new CircleGeometry(0.05, 12), new MeshBasicMaterial({ color: '#ffd97a' }));
  doorWin.position.set(0, 0.34, -CD / 2 - 0.045);
  doorWin.rotation.y = Math.PI;
  cabin.add(door, doorWin);
  // Lifebuoys on the side walls, red and white.
  const buoyGeo = new TorusGeometry(0.15, 0.045, 8, 20);
  {
    const bc: number[] = [];
    const bp = buoyGeo.attributes.position;
    const cr = new Color('#d8432f');
    const cw = new Color('#fbf6ea');
    for (let i = 0; i < bp.count; i++) {
      const a = Math.atan2(bp.getY(i), bp.getX(i));
      const col = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 8) % 2 ? cr : cw;
      bc.push(col.r, col.g, col.b);
    }
    buoyGeo.setAttribute('color', new Float32BufferAttribute(bc, 3));
  }
  for (const s of [-1, 1]) {
    const buoy = new Mesh(buoyGeo, new MeshLambertMaterial({ vertexColors: true }));
    buoy.position.set((s * CW) / 2 + s * 0.05, WALL * 0.5, 0);
    buoy.rotation.y = Math.PI / 2;
    cabin.add(inked(buoy, 0.012));
  }
  cabin.position.set(0, floor, CZ);
  // Where the crown floats once every treasure is found: just above the ridge of the house.
  const crownAnchor = new Group();
  crownAnchor.position.set(0, WALL + RH + 0.42, 0);
  cabin.add(crownAnchor);
  body.add(cabin);
  // Stern lantern on a bracket.
  const lanternZ = CZ + CD / 2 + 0.28;
  const lanternBase = deckAt(lanternZ).y + 0.3;
  const lantern = new Mesh(new SphereGeometry(0.11, 12, 8), new MeshBasicMaterial({ color: '#ffd97a' }));
  lantern.position.set(0, lanternBase + 0.62, lanternZ + 0.1);
  const lanternCap = new Mesh(new ConeGeometry(0.13, 0.12, 6), dark);
  lanternCap.position.set(0, lanternBase + 0.76, lanternZ + 0.1);
  body.add(lantern, lanternCap, beam(new Vector3(0, lanternBase, lanternZ), new Vector3(0, lanternBase + 0.82, lanternZ + 0.1), 0.025, dark, 4));

  // Little cannons poking out of both sides.
  for (const side of [-1, 1])
    for (const z of [-0.7, 0.35]) {
      const x = hullShape(side, 0.25, z / 2.5).x * 0.98;
      const barrel = new Mesh(new CylinderGeometry(0.07, 0.09, 0.42, 10), lambert('#2b2b30'));
      barrel.rotation.z = (side * Math.PI) / 2;
      barrel.position.set(x + side * 0.1, 0.42, z);
      const muzzle = new Mesh(new TorusGeometry(0.075, 0.022, 6, 12), gold);
      muzzle.rotation.y = Math.PI / 2;
      muzzle.position.set(x + side * 0.3, 0.42, z);
      const port = new Mesh(new CircleGeometry(0.13, 12), lambert('#173447'));
      port.position.set(x - side * 0.02, 0.42, z);
      port.rotation.y = (side * Math.PI) / 2;
      body.add(port, inked(barrel, 0.015), muzzle);
    }

  // Deck cargo: two hooped barrels, a crate and a coil of rope.
  const staveProfile = Array.from({ length: 9 }, (_, i) => {
    const y = i / 8;
    return new Vector2(0.15 + 0.04 * Math.sin(y * Math.PI), y * 0.4 - 0.2);
  });
  const barrelGeo = new LatheGeometry(staveProfile, 14);
  const barrelMat = new MeshLambertMaterial({ color: '#9a6a3e', map: t.grain });
  const hoopMat = lambert('#3a3a40');
  for (const [x, z] of [
    [0.42, 0.35],
    [-0.45, 0.5],
  ]) {
    const d = deckAt(z);
    const b = new Group();
    b.add(inked(new Mesh(barrelGeo, barrelMat), 0.014));
    const lid = new Mesh(new CircleGeometry(0.15, 14), dark);
    lid.rotation.x = -Math.PI / 2;
    lid.position.y = 0.2;
    b.add(lid);
    for (const y of [-0.12, 0.12]) {
      const hoop = new Mesh(new TorusGeometry(0.18, 0.014, 4, 18), hoopMat);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = y;
      b.add(hoop);
    }
    b.position.set(x, d.y + 0.2, z);
    b.rotation.y = x * 3;
    body.add(b);
  }
  {
    const z = -1.2;
    const d = deckAt(z);
    const crate = new Mesh(new BoxGeometry(0.34, 0.3, 0.34), new MeshLambertMaterial({ map: t.wood }));
    crate.position.set(-0.32, d.y + 0.15, z);
    crate.rotation.y = 0.4;
    body.add(inked(crate, 0.014));
    const coil = new Mesh(new TorusGeometry(0.13, 0.04, 6, 16), lambert('#c9a46a'));
    coil.rotation.x = Math.PI / 2;
    coil.position.set(0.35, d.y + 0.04, z + 0.1);
    body.add(coil);
  }

  // Bowsprit and the naga figurehead.
  const bowTip = hullShape(0, DECK, -1);
  const spritA = new Vector3(0, bowTip.y + 0.15, bowTip.z + 0.3);
  const spritB = new Vector3(0, bowTip.y + 0.78, bowTip.z - 1.15);
  body.add(inked(beam(spritA, spritB, 0.06, wood, 8), 0.015));
  const figure = naga(inked);
  figure.position.set(0, bowTip.y - 0.52, bowTip.z + 0.22);
  body.add(figure);

  // Mast with gilded bands, crow's nest, yards, two square sails and the flag. The sail group turns as the yards are braced.
  const mastZ = -0.35;
  const deckY = deckAt(mastZ).y;
  body.add(inked(beam(new Vector3(0, deckY - 0.05, mastZ), new Vector3(0, deckY + 5, mastZ), 0.09, wood, 10), 0.02));
  for (const y of [0.35, 1.0, 2.75, 3.75]) {
    const band = new Mesh(new CylinderGeometry(0.105, 0.105, 0.06, 10), gold);
    band.position.set(0, deckY + y, mastZ);
    body.add(band);
  }
  const nest = new Mesh(new CylinderGeometry(0.36, 0.28, 0.32, 14, 1, true), new MeshLambertMaterial({ color: '#7a4f2c', map: t.grain, side: DoubleSide }));
  nest.position.set(0, deckY + 4.1, mastZ);
  const nestRim = new Mesh(new TorusGeometry(0.36, 0.03, 6, 20), dark);
  nestRim.rotation.x = Math.PI / 2;
  nestRim.position.set(0, deckY + 4.26, mastZ);
  body.add(inked(nest, 0.018), nestRim);

  // Standing rigging: shrouds from the mast to the rails (behind the sails), and a forestay to the bowsprit.
  const shroudTop = new Vector3(0, deckY + 3.95, mastZ);
  for (const s of [-1, 1])
    for (const dz of [0.15, 0.45, 0.75]) {
      const z = mastZ + dz;
      const d = deckAt(z);
      body.add(beam(shroudTop, new Vector3(s * d.half * 0.95, d.y + 0.32, z), 0.012, rope, 3));
    }
  body.add(beam(new Vector3(0, deckY + 4.85, mastZ), spritB, 0.013, rope, 3));

  const sailMap = sailCloth(512, 384);
  const sails = new Group();
  const lower = squareSail(2.9, 1.7, sailMap);
  lower.position.y = deckY + 1.75;
  const upper = squareSail(2.2, 1.25, sailMap);
  upper.position.y = deckY + 3.3;
  sails.add(lower, upper);
  for (const [y, w] of [
    [deckY + 2.62, 3.1],
    [deckY + 0.95, 3.0],
    [deckY + 3.95, 2.4],
  ] as const) {
    sails.add(inked(beam(new Vector3(-w / 2, y, 0), new Vector3(w / 2, y, 0), 0.045, dark, 6), 0.012));
    for (const s of [-1, 1]) {
      const tip = new Mesh(new SphereGeometry(0.055, 8, 6), gold);
      tip.position.set((s * w) / 2, y, 0);
      sails.add(tip);
    }
  }
  // Indonesian flag (Sang Saka Merah Putih): red over white, 3:2, flying from a staff on top of the mast.
  // The staff carries a gold finial; the cloth is lashed to it along its whole hoist and waves in the wind.
  const staffBase = deckY + 4.95;
  const staffTop = deckY + 6.05;
  sails.add(beam(new Vector3(0, staffBase, 0), new Vector3(0, staffTop, 0), 0.03, dark, 6));
  const finial = new Mesh(new SphereGeometry(0.075, 10, 8), lambert('#e7b43c'));
  finial.position.y = staffTop + 0.05;
  sails.add(finial);
  const flagGeo = new PlaneGeometry(0.96, 0.64, 16, 4).translate(0.48 + 0.03, 0, 0);
  const fpos = flagGeo.attributes.position;
  const fx0 = Float32Array.from({ length: fpos.count }, (_, i) => fpos.getX(i) - 0.03);
  const fy0 = Float32Array.from({ length: fpos.count }, (_, i) => fpos.getY(i));
  /** Cloth in the wind: a travelling wave that grows towards the fly end, the fly end drooping a little. */
  const waveFlag = (time: number) => {
    for (let i = 0; i < fpos.count; i++) {
      const u = fx0[i] / 0.96; // 0 at the staff .. 1 at the fly
      const w = Math.sin(u * 7 - time * 7.5 + fy0[i] * 1.5) * 0.09 * u + Math.sin(u * 3 - time * 3.1) * 0.04 * u;
      fpos.setXYZ(i, 0.03 + fx0[i] * (1 - 0.06 * u * u), fy0[i] - 0.05 * u * u + Math.sin(u * 5 - time * 6) * 0.02 * u, w);
    }
    fpos.needsUpdate = true;
    flagGeo.computeVertexNormals();
  };
  waveFlag(0);
  const flagCanvas = document.createElement('canvas');
  flagCanvas.width = 96;
  flagCanvas.height = 64;
  const fctx = flagCanvas.getContext('2d')!;
  fctx.fillStyle = '#ce1126';
  fctx.fillRect(0, 0, 96, 32);
  fctx.fillStyle = '#fbfbf8';
  fctx.fillRect(0, 32, 96, 32);
  const flagTex = new CanvasTexture(flagCanvas);
  flagTex.colorSpace = SRGBColorSpace;
  const flag = new Mesh(flagGeo, new MeshLambertMaterial({ map: flagTex, side: DoubleSide }));
  flag.position.set(0, staffTop - 0.34, 0);
  sails.add(flag);
  sails.position.z = mastZ;
  body.add(sails);

  texturize(root, 1.6, 0.26, 3);
  shadows(root);
  for (const [m, w] of inks) addInk(m, w);
  return { root, body, sail: sails, waveFlag, crownAnchor };
}

// ---------------------------------------------------------------- sky (same look as the share poster)

/**
 * Soft cartoon cumulus painted on a canvas, exactly like the poster's clouds: shaded puffs lit from the upper
 * left on a blue-grey belly, the lower part tinted by the sea, edges softened.
 */
function cloudTexture(seed: number) {
  const W = 512;
  const H = 288;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const x = W / 2;
  const y = H * 0.56;
  const R0 = 92;
  const jitter = (i: number) => (hash2(i, seed, 61) - 0.5) * 0.22;
  const puffs = [
    [-1.35, 0.25, 0.5],
    [-0.75, -0.05, 0.72],
    [0.0, -0.38, 0.92],
    [0.78, -0.12, 0.74],
    [1.35, 0.22, 0.52],
    [-0.3, 0.28, 0.62],
    [0.5, 0.3, 0.6],
  ].map(([px, py, r], i) => [px + jitter(i), py + jitter(i + 9), r * (1 + jitter(i + 19))]);
  g.filter = 'blur(2px)';
  g.fillStyle = '#bcd6e8';
  g.beginPath();
  g.ellipse(x, y + R0 * 0.42, R0 * 1.75, R0 * 0.42, 0, 0, Math.PI * 2);
  g.fill();
  for (const [px, py, r] of puffs) {
    const cx = x + px * R0;
    const cy = y + py * R0;
    const rr = r * R0;
    const gg = g.createRadialGradient(cx - rr * 0.35, cy - rr * 0.45, rr * 0.08, cx, cy + rr * 0.1, rr * 1.02);
    gg.addColorStop(0, '#ffffff');
    gg.addColorStop(0.55, '#f7fbfd');
    gg.addColorStop(0.85, '#dfecf5');
    gg.addColorStop(1, '#c9deec');
    g.fillStyle = gg;
    g.beginPath();
    g.arc(cx, cy, rr, 0, Math.PI * 2);
    g.fill();
  }
  g.filter = 'none';
  g.globalCompositeOperation = 'source-atop';
  const bel = g.createLinearGradient(0, y - R0 * 0.1, 0, y + R0 * 0.85);
  bel.addColorStop(0, 'rgba(150,190,215,0)');
  bel.addColorStop(1, 'rgba(150,190,215,0.55)');
  g.fillStyle = bel;
  g.fillRect(0, y - R0 * 0.1, W, R0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * The sky dome: deep blue overhead fading through light blue into the fog colour at the horizon (so distant
 * islands and the sea melt into it), with a ring of soft cumulus. It follows the camera, so it is always "far".
 * `setStorm(color, k)` greys it out towards the storm colour.
 */
export function createSky(horizon: string) {
  const uniforms = {
    uTop: { value: new Color('#2f9fe0') },
    uMid: { value: new Color('#7fcdef') },
    uHorizon: { value: new Color(horizon) },
    uStorm: { value: new Color('#46505b') },
    uStormK: { value: 0 },
  };
  const dome = new Mesh(
    new SphereGeometry(380, 32, 16),
    new ShaderMaterial({
      uniforms,
      side: BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uTop, uMid, uHorizon, uStorm; uniform float uStormK; varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
          col = mix(col, uTop, smoothstep(0.16, 0.62, h));
          col = mix(col, uStorm, uStormK);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -2;
  dome.frustumCulled = false;
  const group = new Group();
  group.add(dome);
  const clouds = new Group();
  const tex = [0, 1, 2].map(cloudTexture);
  const mats = tex.map((map) => new SpriteMaterial({ map, fog: false, depthWrite: false, transparent: true }));
  const N = 14;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + (hash2(i, 3, 71) - 0.5) * 0.35;
    const elev = 0.07 + hash2(i, 5, 71) * 0.2; // radians above the horizon
    const dist = 300;
    const s = new Sprite(mats[i % 3]);
    const size = 70 + hash2(i, 7, 71) * 60;
    s.scale.set(size, size * (288 / 512), 1);
    s.position.set(Math.cos(a) * Math.cos(elev) * dist, Math.sin(elev) * dist, Math.sin(a) * Math.cos(elev) * dist);
    s.renderOrder = -1;
    s.userData.sky = true;
    clouds.add(s);
  }
  group.add(clouds);
  const white = new Color('#ffffff');
  return {
    group,
    update(cameraPos: Vector3, dt: number) {
      group.position.copy(cameraPos);
      clouds.rotation.y += dt * 0.004; // slow drift
    },
    setStorm(k: number) {
      uniforms.uStormK.value = k;
      for (const m of mats) m.color.copy(white).lerp(uniforms.uStorm.value, k * 0.8);
    },
  };
}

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

// ---------------------------------------------------------------- name monument

let monumentFontCache: Font | null = null;
/** Cinzel Bold capitals (SIL OFL), pre-converted by scripts/make-monument-font.mjs. */
const monumentFont = () => (monumentFontCache ??= new Font(monumentFontData as never));

/**
 * Paints `text` in the monument font on a canvas, centred on (cx, cy) with capitals `cap` px tall, shrunk to
 * fit `maxW`, letter-spaced like an inscription. `dy` nudges it vertically (for carved shadow/highlight passes).
 */
function inscribe(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, cap: number, maxW: number, dy = 0) {
  const font = monumentFont();
  const em = cap / 0.7;
  const track = 0.12;
  const advance = (ch: string) => ((font.data.glyphs[ch] ?? font.data.glyphs[' ']).ha / 1000 + track) * em;
  let total = 0;
  for (const ch of text) total += advance(ch);
  total -= track * em;
  const k = Math.min(1, maxW / total);
  ctx.save();
  ctx.translate(cx - (total * k) / 2, cy + (cap * k) / 2 + dy);
  ctx.scale(k, -k); // font units are y-up
  ctx.beginPath();
  let pen = 0;
  for (const ch of text) {
    for (const shape of font.generateShapes(ch, em)) {
      for (const path of [shape, ...shape.holes]) {
        path.getPoints(6).forEach((pt, i) => (i ? ctx.lineTo(pen + pt.x, pt.y) : ctx.moveTo(pen + pt.x, pt.y)));
        ctx.closePath();
      }
    }
    pen += advance(ch);
  }
  ctx.fill('evenodd');
  ctx.restore();
}

/**
 * "BAGUS WEDANTA" as chunky block letters (one instanced draw call, sampled from canvas text) standing on a
 * mossy stone plinth in the sea, flanked by two candi-style pillars with lanterns, and a wooden plaque with
 * the role. Letters face +z (towards the camera). Returns colliders so the boat bumps into it.
 */
export function createMonument(name: string, role: string) {
  const t = textures();
  const group = new Group();

  // Inscription lettering like a tugu: Cinzel Bold capitals, extruded with a chiselled bevel. The face is pale
  // limestone, the chamfer is gilded (catches the sun like gold leaf) and the deep sides are warm sandstone.
  const CAP = 2.75; // cap height in world units
  const EM = CAP / 0.7; // Cinzel capitals are ~0.7 em tall
  const plinthTop = 1.15;
  const font = monumentFont();
  const tracking = 0.035; // extra space between letters, in em
  const glyphGeos: BufferGeometry[] = [];
  let pen = 0;
  for (const ch of name.toUpperCase()) {
    const g = font.data.glyphs[ch] ?? font.data.glyphs[' '];
    const shapes = font.generateShapes(ch, EM);
    if (shapes.length) {
      const geo = new ExtrudeGeometry(shapes, { depth: 0.75, curveSegments: 5, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.09, bevelSegments: 1 });
      geo.translate(pen, 0, -0.45);
      glyphGeos.push(geo.index ? geo.toNonIndexed() : geo);
    }
    pen += (g.ha / 1000 + tracking) * EM;
  }
  const lettersGeo = mergeGeometries(glyphGeos)!;
  lettersGeo.deleteAttribute('uv');
  lettersGeo.computeBoundingBox();
  const bb = lettersGeo.boundingBox!;
  lettersGeo.translate(-(bb.min.x + bb.max.x) / 2, plinthTop - bb.min.y + 0.02, 0);
  lettersGeo.computeVertexNormals();
  const width = bb.max.x - bb.min.x;
  {
    const nor = lettersGeo.attributes.normal;
    const face = new Color('#fbf1da');
    const gild = new Color('#e8b54a');
    const side = new Color('#b8875a');
    const col: number[] = [];
    for (let i = 0; i < nor.count; i++) {
      const nz = nor.getZ(i);
      const c = nz > 0.97 ? face : nz > 0.15 ? gild : side;
      col.push(c.r, c.g, c.b);
    }
    lettersGeo.setAttribute('color', new Float32BufferAttribute(col, 3));
  }
  const letters = new Mesh(lettersGeo, new MeshLambertMaterial({ vertexColors: true, map: t.grain }));
  group.add(letters);

  // Plinth: a long stone slab with a mossy top, sitting in the water.
  const plinth = new Mesh(new BoxGeometry(width + 2.4, 2.2, 3.2, 24, 2, 3), new MeshLambertMaterial({ color: '#a39d8e' }));
  plinth.position.y = plinthTop - 1.1;
  const top = new Mesh(new BoxGeometry(width + 2.0, 0.18, 2.8, 24, 1, 3), new MeshLambertMaterial({ color: '#7f9a56' }));
  top.position.y = plinthTop - 0.05;
  group.add(plinth, top);

  // Candi-style pillars with lanterns at both ends.
  const brick = new MeshLambertMaterial({ color: '#c0603f' });
  const stone = new MeshLambertMaterial({ color: '#a39d8e' });
  for (const s of [-1, 1]) {
    const pillar = new Group();
    const tiers: [number, number, Material][] = [
      [1.5, 0.9, stone],
      [1.2, 1.4, brick],
      [1.4, 0.3, stone],
      [1.0, 0.8, brick],
      [1.15, 0.25, stone],
      [0.7, 0.6, brick],
    ];
    let y = 0;
    for (const [w, h, m] of tiers) {
      const b = new Mesh(new BoxGeometry(w, h, w), m);
      b.position.y = y + h / 2;
      pillar.add(b);
      y += h;
    }
    const lamp = new Mesh(new SphereGeometry(0.26, 12, 8), new MeshBasicMaterial({ color: '#ffd97a' }));
    lamp.position.y = y + 0.3;
    const cap = new Mesh(new ConeGeometry(0.42, 0.5, 4), stone);
    cap.position.y = y + 0.8;
    cap.rotation.y = Math.PI / 4;
    pillar.add(lamp, cap);
    pillar.position.set(s * (width / 2 + 2.4), -0.3, 0);
    group.add(pillar);
  }

  // Wooden plaque with the role, leaning in front of the plinth.
  const plaqueTex = paint(1024, 128, (p) => {
    p.fillStyle = '#7a4f2c';
    p.fillRect(0, 0, 1024, 128);
    p.fillStyle = 'rgba(0,0,0,0.14)';
    for (let yy = 0; yy < 128; yy += 32) p.fillRect(0, yy, 1024, 3);
    // Carved letters: a dark cut, a lit lower lip, then the gilded face, all in the monument's Cinzel.
    p.fillStyle = 'rgba(40, 22, 10, 0.75)';
    inscribe(p, role.toUpperCase(), 512, 66, 60, 940, -2);
    p.fillStyle = 'rgba(255, 230, 170, 0.35)';
    inscribe(p, role.toUpperCase(), 512, 66, 60, 940, 2);
    p.fillStyle = '#f3d27a';
    inscribe(p, role.toUpperCase(), 512, 66, 60, 940, 0);
  });
  // Stands clear of the slab (it used to cut into the stone) and well above the waves, on two posts behind it.
  const plaque = new Mesh(new BoxGeometry(11, 1.35, 0.14), [wood(), wood(), wood(), wood(), new MeshLambertMaterial({ map: plaqueTex }), wood()]);
  plaque.position.set(0, plinthTop - 0.1, 2.05);
  plaque.rotation.x = -0.3;
  group.add(plaque);
  for (const s of [-1, 1]) {
    const post = new Mesh(new BoxGeometry(0.26, 2.2, 0.22), wood());
    post.position.set(s * 4.6, plinthTop - 0.68, 2.02);
    post.rotation.x = -0.3;
    group.add(post);
  }

  texturize(group, 1.1, 0.24, 13);
  shadows(group);
  letters.receiveShadow = true;

  // Colliders along the slab and around the pillars.
  const colliders: CircleCollider[] = [];
  for (let x = -width / 2; x <= width / 2 + 0.01; x += 2.2) colliders.push({ x, z: 0, r: 1.7 });
  for (const s of [-1, 1]) colliders.push({ x: s * (width / 2 + 2.4), z: 0, r: 1.2 });
  return { group, colliders, width };

  function wood() {
    return new MeshLambertMaterial({ color: '#7a4f2c' });
  }
}
