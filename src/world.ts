/**
 * Procedural art for Banyuning. Every model is built from code and starts with textures painted on a canvas;
 * the big surfaces (ground, rock, brick, stone, boards, thatch) then get tileable maps baked in Blender.
 * Look: hand-made low-poly with grain, organic island outlines, foliage made of many small instanced leaves
 * (one draw call per kind), soft real-time shadows and an original cartoon sailing ship.
 */
import {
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
import { ISLAND_SHAPES, rng, ZONES, type ZoneId } from './layout';
import type { LampSpec } from './lamps';
import { mergeStatic } from './merge';
import { createClouds } from './clouds';
import { QUALITY } from './quality';
import { blobRadius, type CircleCollider } from './sim';
import { cloth, dress, letLightThrough, loadSurface } from './surfaces';
import { AIR_GLSL, AIR_UNIFORMS } from './air';
import { lighthouse } from './lighthouse';
import type { Sky } from './daytime';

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

function sway(mat: Material, amount: number, soft = false) {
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
    if (soft) {
      // Leaves keep the bush's own normals on both faces, and glow a little when the sun is behind them.
      shader.fragmentShader = letLightThrough(shader.fragmentShader, 0.12).replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\n vec3 normal = normalize(vNormal);\n vec3 nonPerturbedNormal = normal;',
      );
    }
  };
  mat.customProgramCacheKey = () => `sway${amount}${soft}`;
  return mat;
}

// ---------------------------------------------------------------- shared materials

export const lambert = (color: string, flat = true) => new MeshLambertMaterial({ color, flatShading: flat });

export const brickMaterial = () => dress(new MeshLambertMaterial({ color: '#c0603f', map: textures().grain }), 'brick', { density: 0.75, relief: 0.9 });
export const stoneMaterial = () => dress(new MeshLambertMaterial({ color: '#a39d8e', map: textures().grain }), 'stone', { density: 0.5, relief: 0.9 });

/** GLSL: samples a tiling texture from the three sides, so steep faces are not smeared. `w` are the side weights. */
const TRIPLANAR = /* glsl */ `
  vec3 sides(vec3 n) {
    vec3 w = pow(abs(n), vec3(4.0));
    return w / (w.x + w.y + w.z);
  }
  vec3 triplanar(sampler2D tex, vec3 p, vec3 w) {
    return texture2D(tex, p.zy).rgb * w.x + texture2D(tex, p.xz).rgb * w.y + texture2D(tex, p.xy).rgb * w.z;
  }
  vec3 triplanarBump(sampler2D tex, vec3 p, vec3 w) {
    vec2 a = texture2D(tex, p.zy).xy * 2.0 - 1.0;
    vec2 b = texture2D(tex, p.xz).xy * 2.0 - 1.0;
    vec2 c = texture2D(tex, p.xy).xy * 2.0 - 1.0;
    return vec3(0.0, a.y, a.x) * w.x + vec3(b.x, 0.0, b.y) * w.y + vec3(c.xy, 0.0) * w.z;
  }
`;

/** Boulders: vertex colours times the baked rock, with the grass texture where they are mossy. */
function rockMaterial(grain: Texture) {
  const mat = new MeshLambertMaterial({ vertexColors: true, map: grain });
  Promise.all([loadSurface('rock'), loadSurface('grass')]).then(
    ([rock, grass]) => {
      const uniforms = { uRock: { value: rock.map }, uRockN: { value: rock.normal }, uGrass: { value: grass.map } };
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, uniforms);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;').replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 rockPos = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            rockPos = instanceMatrix * rockPos;
          #endif
          vRockPos = (modelMatrix * rockPos).xyz;`,
        );
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\nuniform sampler2D uRock, uRockN, uGrass;\nvarying vec3 vRockPos;\n${TRIPLANAR}`)
          .replace('#include <map_fragment>', '')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 side = sides(normalize(vNormal) * mat3(viewMatrix));
            float mossy = smoothstep(0.01, 0.08, vColor.g - max(vColor.r, vColor.b));
            vec3 rockTex = triplanar(uRock, vRockPos * 0.3, side) * 1.25;
            diffuseColor.rgb *= mix(rockTex, triplanar(uGrass, vRockPos * 0.5, side) * 1.3, mossy * 0.8);`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            'normal = normalize(normal + mat3(viewMatrix) * triplanarBump(uRockN, vRockPos * 0.3, side) * (1.0 - 0.6 * mossy));',
          );
      };
      mat.customProgramCacheKey = () => 'rock';
      mat.needsUpdate = true;
    },
    () => {}, // keep the plain rock
  );
  return mat;
}

/**
 * The island ground. Grass, sand and rock each have their own baked texture; the shader blends them per pixel and
 * lets grass tufts break up the border with the beach. Until the maps arrive it shows vertex colours with grain.
 */
function groundMaterial(grain: Texture) {
  const mat = new MeshLambertMaterial({ vertexColors: true, map: grain });
  Promise.all([loadSurface('grass'), loadSurface('sand'), loadSurface('rock')]).then(
    ([grass, sand, rock]) => {
      const uniforms = {
        uGrass: { value: grass.map },
        uGrassN: { value: grass.normal },
        uSand: { value: sand.map },
        uSandN: { value: sand.normal },
        uRock: { value: rock.map },
        uRockN: { value: rock.normal },
      };
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, uniforms);
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 aGrass;\nattribute vec3 aSand;\nattribute vec2 aLayers;\nvarying vec3 vGrass;\nvarying vec3 vSand;\nvarying vec2 vLayers;\nvarying vec3 vGroundPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrass = aGrass; vSand = aSand; vLayers = aLayers;\nvGroundPos = (modelMatrix * vec4(position, 1.0)).xyz;');
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uGrass, uGrassN, uSand, uSandN, uRock, uRockN;
            varying vec3 vGrass, vSand;
            varying vec2 vLayers;
            varying vec3 vGroundPos;
            #define vGround vGroundPos.xz
            ${TRIPLANAR}
            // A second, rotated and larger copy of the same texture hides the repeats.
            vec3 twoScale(sampler2D tex, vec2 p, float k) {
              return mix(texture2D(tex, p).rgb, texture2D(tex, vec2(p.y, -p.x) * 0.37 + 0.21).rgb, k);
            }`,
          )
          .replace('#include <map_fragment>', '')
          .replace(
            '#include <color_fragment>',
            `vec3 grassTex = twoScale(uGrass, vGround * 0.42, 0.4);
            vec3 sandTex = twoScale(uSand, vGround * 0.2, 0.2);
            vec3 side = sides(normalize(vNormal) * mat3(viewMatrix));
            vec3 rockTex = triplanar(uRock, vGroundPos * 0.26, side);
            // Bright blades reach further out over the sand than the shade between them.
            float beach = smoothstep(0.42, 0.58, vLayers.x + (0.62 - grassTex.g) * 0.7 * (1.0 - abs(vLayers.x * 2.0 - 1.0)));
            float cliff = smoothstep(0.35, 0.65, vLayers.y + (rockTex.g - 0.7) * 0.6) * (1.0 - beach);
            vec3 ground = mix(vGrass * grassTex * 1.3, vSand * sandTex * 1.12, beach);
            diffuseColor.rgb *= mix(ground, vGrass * rockTex * 1.2, cliff);`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `vec3 bump = mix(texture2D(uGrassN, vGround * 0.42).xyz * vec3(0.55, 0.55, 1.0) + vec3(0.225, 0.225, 0.0), texture2D(uSandN, vGround * 0.2).xyz, beach);
            bump = bump * 2.0 - 1.0;
            vec3 push = mix(vec3(bump.x, 0.0, bump.y), triplanarBump(uRockN, vGroundPos * 0.26, side), cliff);
            normal = normalize(normal + mat3(viewMatrix) * push);`,
          );
      };
      mat.customProgramCacheKey = () => 'ground';
      mat.needsUpdate = true;
    },
    () => {}, // keep the plain ground
  );
  return mat;
}

let mats: ReturnType<typeof makeMaterials> | null = null;
export const materials = () => (mats ??= makeMaterials());

function makeMaterials() {
  const t = textures();
  return {
    island: groundMaterial(t.grain),
    rock: rockMaterial(t.grain),
    leaf: sway(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 0.05, true),
    bushCore: lambert('#2a5a2e', false),
    bloom: sway(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 0.05, true),
    frond: sway(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 0.035),
    trunk: dress(new MeshLambertMaterial({ vertexColors: true, map: t.grain, color: '#a08c70' }), 'bark', { relief: 1.1 }),
    tuft: sway(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 0.06),
    nut: lambert('#ffffff', false),
    wood: new MeshLambertMaterial({ map: t.wood }),
    planks: dress(new MeshLambertMaterial({ map: t.wood }), 'planks'),
    thatch: dress(new MeshLambertMaterial({ map: t.thatch, flatShading: true }), 'thatch', { relief: 1.2 }),
    clay: lambert('#a8593a'),
    brick: brickMaterial(),
    stone: stoneMaterial(),
    white: lambert('#f6f1e6'),
    red: lambert('#d8432f'),
    gold: lambert('#f2c230'),
    gilt: new MeshLambertMaterial({ color: '#f0b83a', emissive: '#5a3a08' }),
    dark: lambert('#2b3a42'),
    umbrella: new MeshLambertMaterial({ map: t.umbrella, side: DoubleSide, flatShading: true }),
    checker: new MeshLambertMaterial({ map: t.checker, side: DoubleSide }),
    lamp: new MeshBasicMaterial({ color: '#fff1a8' }),
    flame: new MeshBasicMaterial({ color: '#ffb347' }),
  };
}

// ---------------------------------------------------------------- geometry helpers

/** A cylinder spanning two points (spars, posts). */
export function beam(a: Vector3, b: Vector3, r: number, mat: Material, segments = 5) {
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
    if (mat.userData.baked && !mat.userData.density) return; // wears a baked texture with its own UVs
    if (!(mat instanceof MeshLambertMaterial) || (mat.map && mat.map !== grain && !mat.userData.density)) return;
    // Baked surfaces bring their own colour: their vertices only carry the mottling.
    if (!base.has(mat)) base.set(mat, mat.userData.density ? new Color('#ffffff') : mat.color.clone());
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
    const d = (mat.userData.density as number) ?? density;
    for (let i = 0; i < p.count; i++) {
      w.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      n.fromBufferAttribute(nor, i).transformDirection(m.matrixWorld);
      const ax = Math.abs(n.x);
      const ay = Math.abs(n.y);
      const az = Math.abs(n.z);
      if (ay >= ax && ay >= az) uv.push(w.x * d, w.z * d);
      else if (ax >= az) uv.push(w.z * d, w.y * d);
      else uv.push(w.x * d, w.y * d);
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
    l.vertexColors = true;
    if (!l.userData.density) {
      l.color.set('#ffffff');
      l.map = grain;
    }
    l.needsUpdate = true;
  }
}

/** The light version leaves out the shadows of parts smaller than this (metres). */
export const SMALL_SHADOWS = { minShadow: QUALITY.lite ? 0.6 : 0 };

export function shadows<T extends Object3D>(o: T, cast = true, receive = false): T {
  o.traverse((c) => {
    c.castShadow = cast;
    c.receiveShadow = receive;
  });
  return o;
}

/**
 * A boulder: a lumpy ball with its sides split off along random planes, edges worn round, mossy where it faces up,
 * a wet dark band and sand at the waterline.
 */
export function rockGeometry(seed: number, detail = 3) {
  const rand = rng(seed * 101 + 7);
  const cuts = Array.from({ length: 11 }, () => {
    const a = rand() * Math.PI * 2;
    const y = rand() * 1.5 - 0.5;
    return { n: new Vector3(Math.cos(a), y, Math.sin(a)).normalize(), d: 0.62 + rand() * 0.24 };
  });
  const ball = new IcosahedronGeometry(1, detail);
  ball.deleteAttribute('uv');
  ball.deleteAttribute('normal');
  const g = mergeVertices(ball, 1e-4); // shared vertices, so the normals come out smooth
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const lump = fbm(v.x * 1.1 + v.y * 0.7 + 5, v.z * 1.1 - v.y * 0.6 + 5, seed, 3);
    v.multiplyScalar(0.78 + 0.46 * lump);
    for (const { n, d } of cuts) {
      const over = v.dot(n) - d;
      if (over > 0) v.addScaledVector(n, -over * 0.86);
    }
    v.multiplyScalar(1 + (fbm(v.x * 4 + 9, v.z * 4 + v.y * 5 + 9, seed + 3, 3) - 0.5) * 0.12);
    v.y *= 0.86;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const cols: number[] = [];
  const uvs: number[] = [];
  const c = new Color();
  const low = new Color('#6d6c6e');
  const high = new Color('#b9b1a0');
  const moss = new Color('#6f9a4e');
  const moss2 = new Color('#9cba5f');
  const green = new Color();
  const wet = new Color('#4a4e52');
  const sand = new Color('#d9c79b');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const m = fbm(v.x * 3 + 2, v.z * 3 - v.y * 2, seed + 7, 3);
    c.copy(low).lerp(high, smoothstep(-0.6, 0.55, v.y) * (0.75 + 0.5 * m));
    const up = g.attributes.normal.getY(i);
    const mossy = smoothstep(0.5, 0.85, up + (m - 0.5) * 1.1) * smoothstep(0.1, 0.35, v.y);
    c.lerp(green.copy(moss).lerp(moss2, m), mossy * 0.9);
    c.lerp(wet, (1 - smoothstep(0.1, 0.34, v.y + (m - 0.5) * 0.15)) * 0.65);
    c.lerp(sand, (1 - smoothstep(-0.32, -0.12, v.y)) * 0.5);
    cols.push(c.r, c.g, c.b);
    uvs.push(v.x * 0.5 + v.y * 0.2, v.z * 0.5 + v.y * 0.4); // only for the canvas grain shown while loading
  }
  g.setAttribute('color', new Float32BufferAttribute(cols, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  return g;
}

/** Coconut trunk, 1 m tall: swollen foot, slim neck, curving away from the island centre. */
function trunkGeometry() {
  const g = new CylinderGeometry(1, 1, 1, 8, 10, true);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const cols: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const r = 0.031 + 0.012 * (1 - y) + 0.03 * Math.exp(-y * 16) + 0.007 * smoothstep(0.93, 1, y);
    p.setXYZ(i, p.getX(i) * r + TRUNK_BEND * y * y, y, p.getZ(i) * r);
    uv.setXY(i, uv.getX(i), y * 4.5);
    // Shaded by the crown at the top, by the grass at the foot.
    const k = (0.72 + 0.28 * smoothstep(0, 0.07, y)) * (1 - 0.35 * smoothstep(0.86, 1, y));
    cols.push(k, k, k);
  }
  g.setAttribute('color', new Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}
const TRUNK_BEND = 0.28;

/**
 * One palm frond, 1 m long: an arching rib with two rows of separate, drooping leaflets. Real geometry instead of a
 * cut-out texture, so each leaflet catches its own light and the edges stay crisp.
 */
function frondGeometry() {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const rib = (x: number) => new Vector3(x, 0.2 * x - 0.62 * x * x, 0);
  const ribDark = new Color('#8f9a55');
  const deep = new Color('#4e8136');
  const fresh = new Color('#a3cc63');
  const dry = new Color('#cdb768');
  const c = new Color();
  const ab = new Vector3();
  const ac = new Vector3();
  const tri = (a: Vector3, b: Vector3, d: Vector3, ca: Color, cb: Color, cd: Color) => {
    const n = ab.subVectors(b, a).cross(ac.subVectors(d, a)).normalize();
    const flip = n.y < 0; // every face points up, the back is lit by the double-sided material
    if (flip) n.negate();
    n.y += 0.5; // soften: neighbouring leaflets should not flicker between light and dark
    n.normalize();
    for (const [v, k] of flip ? ([[a, ca], [d, cd], [b, cb]] as const) : ([[a, ca], [b, cb], [d, cd]] as const)) {
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
      col.push(k.r, k.g, k.b);
    }
  };
  // Rib: a flat tapering strip.
  for (let i = 0; i < 5; i++) {
    const a = rib(i / 5);
    const b = rib((i + 1) / 5);
    const wa = 0.014 * (1 - i / 6);
    const wb = 0.014 * (1 - (i + 1) / 6);
    const p = (v: Vector3, z: number) => v.clone().setZ(z).setY(v.y + 0.004);
    tri(p(a, -wa), p(a, wa), p(b, wb), ribDark, ribDark, ribDark);
    tri(p(a, -wa), p(b, wb), p(b, -wb), ribDark, ribDark, ribDark);
  }
  // The light version has fewer, wider leaflets.
  const N = QUALITY.lite ? 14 : 23;
  const wide = QUALITY.lite ? 1.45 : 1;
  for (const side of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      const x = 0.1 + (0.9 * (i + (side > 0 ? 0.5 : 0))) / N;
      const r1 = hash2(i, side, 5);
      const r2 = hash2(i, side, 6);
      const len = (0.1 + 0.3 * Math.sin(Math.PI * Math.min(1, 0.16 + x * 0.8)) ** 0.8) * (0.88 + r1 * 0.24);
      const sweep = 0.45 + x * 0.75 + (r2 - 0.5) * 0.2; // leaflets lean further forward towards the tip
      const dir = new Vector3(Math.sin(sweep), 0, side * Math.cos(sweep));
      const across = new Vector3(Math.cos(sweep), 0, -side * Math.sin(sweep)).multiplyScalar(0.0195 * wide * (1.15 - x * 0.4));
      const base = rib(x);
      const at = (t: number, w: number) => {
        const v = base.clone().addScaledVector(dir, len * t).addScaledVector(across, w);
        v.y += len * (0.12 * t - (0.75 + r1 * 0.35) * t * t);
        return v;
      };
      const root = c.copy(deep).multiplyScalar(0.8 + r2 * 0.2).clone();
      const mid = c.copy(deep).lerp(fresh, 0.35 + r1 * 0.35).clone();
      const tip = c.copy(fresh).lerp(dry, r2 * 0.6).clone();
      // Two triangles per leaflet: there are thousands of them on screen.
      tri(at(0, 0), at(0.4, 1), at(0.4, -1), root, mid, mid);
      tri(at(0.4, -1), at(0.4, 1), at(1, 0), mid, mid, tip);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/**
 * A twig: seven small, folded, rounded leaves fanning out around +z, which points out of the bush. The normals lean the same way,
 * so a whole bush is shaded like one soft volume instead of a pile of cards.
 */
function twigGeometry() {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const rand = rng(31);
  const z = new Vector3(0, 0, 1);
  const LEAVES = 7;
  for (let i = 0; i < LEAVES; i++) {
    const a = i * 2.4;
    const open = i === 0 ? 0.15 : 0.55 + rand() * 0.75; // angle away from the twig
    const dir = new Vector3(Math.cos(a) * Math.sin(open), Math.sin(a) * Math.sin(open), Math.cos(open));
    const side = new Vector3().crossVectors(z, dir).normalize();
    const up = new Vector3().crossVectors(dir, side).normalize();
    const len = 0.3 + rand() * 0.12;
    const root = dir.clone().multiplyScalar(0.03);
    const tip = dir.clone().multiplyScalar(len).addScaledVector(up, -0.05);
    /** A point on the leaf's outline. */
    const edge = (along: number, w: number) => dir.clone().multiplyScalar(len * along).addScaledVector(side, len * w).addScaledVector(up, 0.035 * (1 - along * 0.5));
    const tone = 0.86 + rand() * 0.28;
    for (const [way, lean, shade] of [[-1, -0.35, 0.9], [1, 0.35, 1]] as const) {
      // Both halves are folded along the midrib; each catches the light a little differently.
      const n = z.clone().addScaledVector(dir, 0.6).addScaledVector(side, lean).normalize();
      const low = edge(0.3, way * 0.23);
      const high = edge(0.72, way * 0.2);
      const outline = QUALITY.lite
        ? ([[root, 0.45], [edge(0.45, way * 0.29), 0.95], [tip, 1.1]] as const)
        : ([[root, 0.45], [low, 0.85], [high, 1.02], [root, 0.45], [high, 1.02], [tip, 1.1]] as const);
      for (const [v, k] of outline) {
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        const g = k * tone * shade;
        col.push(g, g, g);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** Five-petalled blossom facing +z, white with a yellow heart; the instance colour tints it. */
function blossomGeometry() {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const at = (da: number, r: number, h: number) => [Math.cos(a + da) * r, Math.sin(a + da) * r, h];
    const heart = at(0, 0, 0.015);
    for (const [v, w] of [[heart, at(-0.5, 0.1, 0.035)], [heart, at(0.5, 0.1, 0.035)]] as const) {
      const tip = at(0, 0.135, 0.02);
      pos.push(...v, ...w, ...tip);
      nor.push(0, 0, 1, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.9, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.9);
      col.push(1, 0.75, 0.25, 1, 1, 1, 1, 1, 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** A clump of grass: blades of different length that bend over under their own weight. */
function tuftGeometry() {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const base = new Color('#3f6f2f');
  const mid = new Color('#7fae4c');
  const tip = new Color('#c9db86');
  const rand = rng(17);
  const BLADES = 11;
  for (let i = 0; i < BLADES; i++) {
    const a = i * 2.4 + rand() * 0.5;
    const h = 0.24 + rand() * 0.26;
    const lean = 0.06 + rand() * 0.2;
    const r = 0.02 + rand() * 0.07;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const at = (out: number, y: number, w: number) => [dx * (r + out) - dz * w, y, dz * (r + out) + dx * w];
    const b0 = at(0, 0, -0.016);
    const b1 = at(0, 0, 0.016);
    const m0 = at(lean * 0.35, h * 0.62, -0.012);
    const m1 = at(lean * 0.35, h * 0.62, 0.012);
    const t = at(lean, h, 0);
    for (const [v, c] of [[b0, base], [b1, base], [m1, mid], [b0, base], [m1, mid], [m0, mid], [m0, mid], [m1, mid], [t, tip]] as const) {
      pos.push(...v);
      col.push(c.r, c.g, c.b);
      nor.push(0, 1, 0); // grass lit like the ground it grows on
    }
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

export interface Style {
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
  sand: new Color('#f8ebcb'),
  sand2: new Color('#eedab0'),
  wet: new Color('#cdb286'),
  under: new Color('#b9a47c'),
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

export class IslandSurface {
  constructor(
    readonly zone: { x: number; z: number },
    readonly style: Style,
    readonly seed: number,
    readonly shape: readonly number[],
  ) {}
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
  /** What the ground is made of here: the two colours, how sandy (0-1) and how rocky (0-1) it is. */
  layers(x: number, z: number, t: number, y: number) {
    const wx = x + this.zone.x;
    const wz = z + this.zone.z;
    const n = fbm(wx * 0.18, wz * 0.18, this.seed + 5, 3);
    const edge = 0.79 + (n - 0.5) * 0.14;
    const grass = new Color().copy(COL.grassDark).lerp(COL.grassLight, fbm(wx * 0.35, wz * 0.35, this.seed + 9, 2));
    grass.lerp(COL.dry, smoothstep(edge - 0.14, edge, t) * 0.55);
    const cliff = this.style.rocky ? smoothstep(2.2, 3.4, y + (n - 0.5) * 1.6) : 0;
    grass.lerp(COL.rock, cliff);
    const sand = new Color().copy(COL.sand).lerp(COL.sand2, noise2(wx * 0.6, wz * 0.6, this.seed + 3));
    sand.lerp(COL.wet, smoothstep(0.93, 1.0, t));
    sand.lerp(COL.under, smoothstep(1.02, 1.12, t));
    return { grass, sand, beach: smoothstep(edge - 0.05, edge + 0.05, t), cliff };
  }
}

export function islandMesh(s: IslandSurface) {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const grass: number[] = [];
  const sand: number[] = [];
  const layers: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  const push = (x: number, z: number, t: number) => {
    const y = s.height(x, z);
    pos.push(x, y, z);
    uv.push((x + s.zone.x) * 0.16, (z + s.zone.z) * 0.16);
    const l = s.layers(x, z, t, y);
    c.copy(l.grass).lerp(l.sand, smoothstep(0.35, 0.65, l.beach));
    col.push(c.r, c.g, c.b);
    l.grass.toArray(grass, grass.length);
    l.sand.toArray(sand, sand.length);
    layers.push(l.beach, l.cliff);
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
  g.setAttribute('aGrass', new Float32BufferAttribute(grass, 3));
  g.setAttribute('aSand', new Float32BufferAttribute(sand, 3));
  g.setAttribute('aLayers', new Float32BufferAttribute(layers, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new Mesh(g, materials().island);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- landmarks (one per island, they make each one recognisable)

export type Animated = { group: Group; update?: (t: number, night: number) => void };

/** Balinese split gate (candi bentar) welcoming visitors to the About island. */
function candiBentar(groundAt: (x: number, z: number) => number): Animated {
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
  // Steps, from the lowest one up: each clears the ground under its whole width and is founded well below it.
  let top = -Infinity;
  for (let i = 2; i >= 0; i--) {
    const z = 1.0 + i * 0.45;
    const soil = [-0.7, 0, 0.7].flatMap((x) => [-0.25, 0.25].map((dz) => groundAt(x, z + dz)));
    top = Math.max(top + 0.13, Math.max(...soil) + 0.1);
    const h = top - Math.min(...soil) + 0.3;
    const step = new Mesh(new BoxGeometry(1.4, h, 0.5), m.stone);
    step.position.set(0, top - h / 2, z);
    g.add(step);
  }
  texturize(g, 1, 0.2, 21);
  // A yellow and a white one, the usual temple pair.
  g.add(gateCarvings(levels));
  const pair = [tedung(-3.35, 0.5, '#f3b92b', '#b3261e'), tedung(3.35, 0.5, '#fbf4e2', '#e0a52c')];
  for (const p of pair) p.userData.live = true;
  g.add(...pair);
  g.add(torch(-1.9, groundAt(-1.9, 2.3) - 0.1, 2.3), torch(1.9, groundAt(1.9, 2.3) - 0.1, 2.3));
  return {
    group: shadows(g, true, true),
    update: (t) => pair.forEach((p, i) => p.rotation.set(Math.sin(t * 1.1 + i * 2) * 0.018, 0, Math.sin(t * 0.9 + i) * 0.025)),
  };
}

/**
 * Carved stone on the split gate: scrollwork panels set into the brick tiers and flame-shaped leaves (the "simbar" of
 * Balinese temples) on the corners of every ledge. One merged mesh. The split faces stay bare, as they should.
 */
function gateCarvings(levels: readonly [number, number, boolean][]) {
  const parts: BufferGeometry[] = [];
  const flame = new Shape();
  flame.moveTo(0, 0);
  flame.lineTo(0.3, 0);
  flame.bezierCurveTo(0.54, 0.04, 0.6, 0.28, 0.43, 0.5);
  flame.bezierCurveTo(0.45, 0.33, 0.37, 0.25, 0.28, 0.27);
  flame.bezierCurveTo(0.32, 0.42, 0.22, 0.56, 0.08, 0.6);
  flame.bezierCurveTo(0.15, 0.46, 0.03, 0.34, 0, 0.3);
  const leaf = new ExtrudeGeometry(flame, { depth: 0.11, bevelEnabled: false, curveSegments: QUALITY.lite ? 3 : 8 }).translate(-0.12, -0.02, -0.055);
  const addLeaf = (x: number, y: number, z: number, dx: number, dz: number, size: number) =>
    parts.push(leaf.clone().scale(size, size, size).rotateY(-Math.atan2(dz, dx)).translate(x, y, z));
  const panel = (w: number, h: number) => {
    const geo = new BoxGeometry(w, h, 0.07);
    const uv = geo.attributes.uv;
    const n = Math.max(1, Math.round(w / h));
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * n);
    return geo.toNonIndexed();
  };
  for (const side of [-1, 1]) {
    let y = 0;
    levels.forEach(([w, h, brick], i) => {
      const x = side * (0.7 + w / 2);
      const depth = w * 0.45;
      if (brick && w > 0.8) {
        for (const face of [-1, 1]) parts.push(panel(w * 0.62, h * 0.6).translate(x, y + h / 2, face * (depth + 0.015)));
        parts.push(panel(w * 0.56, h * 0.6).rotateY(Math.PI / 2).translate(side * (0.7 + w + 0.015), y + h / 2, 0));
      }
      y += h;
      if (i === 0 || (brick && w !== 0.85)) return;
      const size = 0.42 + w * 0.26;
      for (const face of [-1, 1]) {
        addLeaf(side * (0.7 + w - size * 0.3), y, face * (depth - size * 0.3), side, face, size);
        addLeaf(side * (0.7 + size * 0.1), y, face * (depth - size * 0.36), 0, face, size * 0.72);
      }
    });
  }
  const mat = dress(new MeshLambertMaterial({ color: '#b9ae98' }), 'carving', { relief: 1 });
  return new Mesh(mergeGeometries(parts)!, mat);
}

/** Cloth of one tedung: the canopy with its ribs and gilded rim, and the hanging valance (cut-out scallops and fringe). */
function tedungCloth(cloth: string, accent: string) {
  const GOLD = '#e0a52c';
  const PALE = '#ffdf86';
  const lotus = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number) => {
    // Prada motif: a gilded lotus with five petals on a small base.
    ctx.fillStyle = GOLD;
    for (let k = -2; k <= 2; k++) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(k * 0.5);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.62, s * 0.2, s * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = PALE;
    ctx.beginPath();
    ctx.arc(x, y - s * 0.12, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
  };
  const canopy = paint(
    256,
    128,
    (ctx) => {
      ctx.fillStyle = cloth;
      ctx.fillRect(0, 0, 256, 128);
      for (let i = 0; i < 4; i++) {
        // Shade each panel towards its ribs, so the cloth looks stretched between them.
        const g = ctx.createLinearGradient(i * 64, 0, i * 64 + 64, 0);
        g.addColorStop(0, 'rgba(90,50,10,0.38)');
        g.addColorStop(0.16, 'rgba(90,50,10,0)');
        g.addColorStop(0.84, 'rgba(90,50,10,0)');
        g.addColorStop(1, 'rgba(90,50,10,0.38)');
        ctx.fillStyle = g;
        ctx.fillRect(i * 64, 0, 64, 128);
        lotus(ctx, i * 64 + 32, 96, 24);
      }
      ctx.fillStyle = accent;
      ctx.fillRect(0, 106, 256, 8);
      ctx.fillStyle = GOLD;
      ctx.fillRect(0, 114, 256, 14);
      ctx.fillRect(0, 0, 256, 16);
    },
    true,
  );
  const valance = paint(
    256,
    128,
    (ctx) => {
      ctx.clearRect(0, 0, 256, 128);
      for (let i = 0; i < 4; i++) {
        const x = i * 64;
        // Fringe first, then the scalloped cloth over it.
        for (let k = 0; k < 8; k++) {
          const u = (k + 0.5) / 8;
          ctx.fillStyle = k % 2 ? GOLD : PALE;
          ctx.fillRect(x + k * 8, 60, 8, 34 + Math.sin(u * Math.PI) * 28);
        }
        const tongue = (grow: number, fill: string) => {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, 66 + grow);
          ctx.quadraticCurveTo(x + 32, 112 + grow, x + 64, 66 + grow);
          ctx.lineTo(x + 64, 0);
          ctx.fill();
        };
        tongue(6, GOLD);
        tongue(0, accent);
        tongue(-7, cloth);
        lotus(ctx, x + 32, 66, 30);
      }
      ctx.fillStyle = GOLD;
      ctx.fillRect(0, 0, 256, 12);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 12, 256, 6);
      ctx.fillStyle = PALE;
      for (let i = 0; i < 16; i++) ctx.fillRect(i * 16 + 4, 3, 8, 6);
    },
    true,
  );
  const fabric = (map: Texture) => {
    const mat = new MeshLambertMaterial({ map, side: DoubleSide, alphaTest: 0.5 });
    mat.onBeforeCompile = (s) => {
      s.fragmentShader = letLightThrough(s.fragmentShader, 0.22);
    };
    mat.customProgramCacheKey = () => 'tedung';
    return mat;
  };
  return { canopy: fabric(canopy), valance: fabric(valance) };
}

/**
 * Tedung, the ceremonial umbrella that stands in pairs beside a Balinese temple gate: three tiers of cloth with a
 * scalloped, fringed valance, gold tassels, a tall gilded finial and poleng (black and white) cloth round the pole.
 */
export function tedung(x: number, z: number, colour: string, accent: string) {
  const m = materials();
  const g = new Group();
  const mats = tedungCloth(colour, accent);
  const SEG = 16;
  const tiers = [
    { r: 0.86, y: 2.62, rise: 0.34, drop: 0.36 },
    { r: 0.6, y: 3.02, rise: 0.27, drop: 0.28 },
    { r: 0.37, y: 3.34, rise: 0.24, drop: 0.21 },
  ];
  const canopies: BufferGeometry[] = [];
  const valances: BufferGeometry[] = [];
  const gold: BufferGeometry[] = [];
  for (const { r, y, rise, drop } of tiers) {
    // The canopy dips between rim and top like stretched cloth.
    const profile = [0, 0.25, 0.5, 0.75, 1].map((t) => new Vector2(r * (1 - t) + 0.03 * t, rise * (0.72 * t + 0.28 * t * t)));
    const canopy = new LatheGeometry(profile, SEG * 2).translate(0, y, 0);
    const valance = new CylinderGeometry(r, r * 1.05, drop, SEG * 2, 1, true).translate(0, y - drop / 2, 0);
    for (const geo of [canopy, valance]) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (SEG / 4));
    }
    canopies.push(canopy);
    valances.push(valance);
    gold.push(new TorusGeometry(r, 0.016, 5, SEG * 2).rotateX(Math.PI / 2).translate(0, y, 0));
  }
  // Tassels on cords from the widest rim.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const [tx, tz] = [Math.cos(a) * 0.92, Math.sin(a) * 0.92];
    gold.push(new CylinderGeometry(0.008, 0.008, 0.5, 4).translate(tx, 2.37, tz));
    gold.push(new SphereGeometry(0.034, 7, 5).translate(tx, 2.12, tz));
    gold.push(new CylinderGeometry(0.016, 0.042, 0.14, 7).translate(tx, 2.03, tz));
  }
  // Finial: stacked bulbs running out in a spire.
  const finial = [[0.07, 0], [0.11, 0.04], [0.05, 0.09], [0.085, 0.14], [0.085, 0.18], [0.035, 0.24], [0.055, 0.29], [0.02, 0.36], [0.012, 0.5], [0, 0.6]];
  gold.push(new LatheGeometry(finial.map(([r, y]) => new Vector2(r, y)), 10).translate(0, 3.55, 0));
  for (const y of [0.5, 1.15, 2.0]) gold.push(new CylinderGeometry(0.058, 0.058, 0.06, 8).translate(0, y, 0));

  const pole = new Mesh(new CylinderGeometry(0.035, 0.045, 3.6, 8), m.wood);
  pole.position.y = 1.8;
  const poleng = new Mesh(new CylinderGeometry(0.066, 0.085, 0.6, 10, 1, true), m.checker);
  poleng.position.y = 0.82;
  g.add(
    pole,
    poleng,
    new Mesh(mergeGeometries(canopies)!, mats.canopy),
    new Mesh(mergeGeometries(valances)!, mats.valance),
    new Mesh(mergeGeometries(gold)!, m.gilt),
  );
  g.position.set(x, 0, z);
  return g;
}

/** Marks a mesh as a light source: lamps.ts gives it a glow at night. */
export function lit<T extends Object3D>(o: T, spec: LampSpec): T {
  o.userData.lamp = spec;
  return o;
}

/** Bamboo torch (obor). */
export function torch(x: number, y: number, z: number, height = 1.9) {
  const m = materials();
  const g = new Group();
  const pole = new Mesh(new CylinderGeometry(0.05, 0.065, height, 6), m.wood);
  pole.position.y = height / 2;
  const bowl = new Mesh(new CylinderGeometry(0.15, 0.08, 0.2, 8), m.dark);
  bowl.position.y = height + 0.06;
  const flame = lit(new Mesh(new ConeGeometry(0.1, 0.34, 7), m.flame), { color: '#ff9a3c', size: 2.3, power: 1 });
  flame.position.y = height + 0.3;
  g.add(shadows(pole), shadows(bowl), flame);
  g.position.set(x, y, z);
  return g;
}

/** Open Balinese pavilion (bale) with a thatched roof. */
export function bale(w = 2.3) {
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
  const deck = new Mesh(new BoxGeometry(w, 0.18, w), m.planks);
  deck.position.y = 0.55;
  boardUVs(deck.geometry, 0.6);
  const roof = new Mesh(thatchRoof(w * 0.69, 1.4), m.thatch);
  roof.position.y = 1.75;
  // Clay finial (murda) that caps the four thatched slopes.
  const cap = new Mesh(new CylinderGeometry(0.05, 0.17, 0.24, 4, 1), m.clay);
  cap.position.y = 3.2;
  cap.rotation.y = Math.PI / 4;
  const knob = new Mesh(new SphereGeometry(0.075, 8, 6), m.clay);
  knob.position.y = 3.36;
  g.add(deck, roof, cap, knob);
  return shadows(g, true, true);
}

/** Box UVs in metres for planked parts, with the boards running along the longest side. */
function boardUVs(geo: BufferGeometry, density: number) {
  geo.computeBoundingBox();
  const size = geo.boundingBox!.getSize(new Vector3());
  const alongZ = size.z > size.x;
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const long = alongZ ? p.getZ(i) : p.getX(i);
    const wide = alongZ ? p.getX(i) : p.getZ(i);
    // Edges show a thin strip of one board; end grain is too small to matter.
    uv.push(long * density, Math.abs(n.getY(i)) > 0.5 ? wide * density : p.getY(i) * density + 0.12);
  }
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
}

/**
 * Four-sided thatched roof, `r` from the centre to the middle of each eave. UVs follow each slope in metres, so the
 * straw runs straight down every side instead of fanning out, and the eaves have the thickness of real alang-alang.
 */
export function thatchRoof(r: number, h: number) {
  const pos: number[] = [];
  const uv: number[] = [];
  const THICK = 0.16;
  const slope = Math.hypot(r, h);
  const D = 0.55;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const out = new Vector3(Math.sin(a), 0, Math.cos(a));
    const side = new Vector3(Math.cos(a), 0, -Math.sin(a));
    const at = (s: number, o: number, y: number) => out.clone().multiplyScalar(o).addScaledVector(side, s).setY(y);
    const top = at(0, 0, h);
    const l = at(-r, r, 0);
    const rr = at(r, r, 0);
    const li = at(-r * 0.93, r * 0.93, -THICK);
    const ri = at(r * 0.93, r * 0.93, -THICK);
    const inner = at(0, 0, h - THICK * 2);
    const v = (p: Vector3, s: number, t: number) => {
      pos.push(p.x, p.y, p.z);
      uv.push(s * D + k * 0.31, t * D);
    };
    v(top, 0, slope), v(l, -r, 0), v(rr, r, 0);
    v(l, -r, 0), v(li, -r, -THICK), v(ri, r, -THICK);
    v(l, -r, 0), v(ri, r, -THICK), v(rr, r, 0);
    v(inner, 0, slope), v(ri, r, 0), v(li, -r, 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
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

function flagPole(mat: MeshLambertMaterial, height = 3.2): Animated {
  const m = materials();
  const g = new Group();
  const pole = new Mesh(new CylinderGeometry(0.05, 0.06, height, 6), m.white);
  pole.position.y = height / 2;
  const geo = new PlaneGeometry(1.2, 0.75, 10, 1);
  geo.translate(0.6, 0, 0);
  const fabric = cloth(mat.clone(), wind);
  fabric.flatShading = false;
  const flag = new Mesh(geo, fabric);
  flag.position.y = height - 0.4;
  flag.userData.live = true;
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
  update(t: number, night: number): void;
  /** Parts of the world that the sea mirrors. */
  mirrored: Object3D[];
}

export function buildWorld(seaRocks: readonly CircleCollider[]): World {
  const m = materials();
  const group = new Group();
  const updates: ((t: number, night: number) => void)[] = [];
  const mirrored: Object3D[] = [];
  const peaks = {} as Record<ZoneId, number>;

  const leaves = new Batch();
  const cores = new Batch();
  const blooms = new Batch();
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
  const nutGreen = new Color('#8f9a3c');
  const nutBrown = new Color('#8a5c2e');
  const blossom = ['#e85d9e', '#f6f0f4', '#f2a13a', '#f2d54b'];

  ZONES.forEach((zone, zi) => {
    const style = STYLE[zone.id];
    const s = new IslandSurface(zone, style, 101 + zi * 37, ISLAND_SHAPES[zone.id]);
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
      let p = spot(0.45, 0.82);
      // Keep the view from the sea on the temple gate and its umbrellas open.
      const front = Math.atan2(-zone.z, -zone.x);
      for (let k = 0; zone.id === 'profile' && p && Math.cos(p.a - front) > 0.35 && k < 20; k++) p = spot(0.45, 0.82);
      if (!p) continue;
      const H = 4.2 + rand() * 2.2;
      o.position.set(p.wx, p.y - 0.15, p.wz);
      o.rotation.set(0, -p.a + (rand() - 0.5) * 0.7, 0);
      o.scale.setScalar(H);
      o.updateMatrix();
      trunks.add(o.matrix);
      const top = new Vector3(TRUNK_BEND, 1, 0).applyMatrix4(o.matrix);
      const FRONDS = 11;
      for (let f = 0; f < FRONDS; f++) {
        o.position.copy(top);
        // Young fronds stand up in the middle, older ones hang lower; golden-angle steps keep the crown even.
        const age = f / (FRONDS - 1);
        o.rotation.set((rand() - 0.5) * 0.3, f * 2.4 + rand() * 0.4, 0.95 - age * 1.25 + (rand() - 0.5) * 0.2, 'YZX');
        o.scale.setScalar((2.1 + rand() * 0.6) * (0.78 + 0.22 * Math.min(1, age * 2.5)));
        o.updateMatrix();
        c.setHSL(0.22 + rand() * 0.06, 0.28, 0.82 + rand() * 0.1 - age * 0.12);
        if (!QUALITY.lite || f % 5 !== 3) fronds.add(o.matrix, c);
      }
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + rand();
        o.position.copy(top).add(new Vector3(Math.cos(a) * 0.23, -0.14 - rand() * 0.14, Math.sin(a) * 0.23));
        o.rotation.set((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6);
        const size = 0.8 + rand() * 0.3;
        o.scale.set(size, size * 1.18, size);
        o.updateMatrix();
        nuts.add(o.matrix, c.copy(nutGreen).lerp(nutBrown, rand()));
      }
    }

    // Bushes: a few overlapping mounds of leafy twigs around a dark core; some flower (bougainvillea, frangipani).
    for (let i = 0; i < style.bushes; i++) {
      const p = spot(0.2, 0.72);
      if (!p) continue;
      const rb = 0.8 + rand() * 0.9;
      const bloom = rand() < 0.45 ? blossom[Math.floor(rand() * blossom.length)] : null;
      const turn = rand() * Math.PI * 2;
      const mounds = [0, 1, 2].map((k) => {
        const a = turn + (k * Math.PI * 2) / 3 + rand() * 0.6;
        const off = k ? rb * (0.55 + rand() * 0.2) : rb * 0.12;
        const r = rb * (k ? 0.5 + rand() * 0.16 : 0.74);
        const x = p.wx + Math.cos(a) * off;
        const z = p.wz + Math.sin(a) * off;
        // Each mound sits on its own patch of ground, so bushes follow the slope.
        return { at: new Vector3(x, s.height(x - zone.x, z - zone.z) + r * 0.3, z), r };
      });
      for (const mound of mounds) {
        o.position.copy(mound.at);
        o.rotation.set(0, rand() * 6.28, 0);
        o.scale.set(mound.r * 0.86, mound.r * 0.78, mound.r * 0.86);
        o.updateMatrix();
        cores.add(o.matrix);
        const n = Math.round(11 + mound.r * mound.r * 38);
        for (let k = 0; k < n; k++) {
          // Even spread over the dome (golden spiral), then shaken a little.
          const y = 1 - ((k + 0.5) / n) * 1.25;
          const a = k * 2.39996 + rand() * 0.5;
          const ring = Math.sqrt(1 - y * y);
          const d = new Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring);
          const pos = mound.at.clone().add(d.clone().multiplyScalar(mound.r * (0.84 + rand() * 0.16)).setY(d.y * mound.r * 0.86));
          if (mounds.some((other) => other !== mound && pos.distanceTo(other.at) < other.r * 0.78)) continue;
          o.position.copy(pos);
          o.scale.setScalar(1);
          o.rotation.set(0, 0, 0);
          o.lookAt(pos.x + d.x + (rand() - 0.5) * 0.5, pos.y + d.y + 0.25, pos.z + d.z + (rand() - 0.5) * 0.5);
          o.rotateZ(rand() * Math.PI * 2);
          o.scale.setScalar(0.85 + rand() * 0.4);
          o.updateMatrix();
          // Darker towards the ground, fresh growth on top.
          c.copy(leafDark).lerp(leafLight, clamp01(0.3 + d.y * 0.55 + (rand() - 0.5) * 0.3));
          if (!QUALITY.lite) leaves.add(o.matrix, c);
          else if (k % 3) leaves.add(o.matrix.scale(new Vector3(1.2, 1.2, 1.2)), c);
          if (bloom && d.y > -0.1 && rand() < 0.5) {
            o.position.addScaledVector(d, 0.2 + rand() * 0.1);
            o.scale.setScalar(0.9 + rand() * 0.6);
            o.updateMatrix();
            blooms.add(o.matrix, c.set(bloom).offsetHSL(0, 0, (rand() - 0.5) * 0.08));
          }
        }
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
        o.position.y += 0.42 * sc;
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
        place(
          candiBentar((x, z) => ground(x * Math.cos(facing) + z * Math.sin(facing), z * Math.cos(facing) - x * Math.sin(facing)) - ground(0, 0)),
          0,
          0,
          facing,
        );
        break;
      case 'projects':
        for (const [x, z] of [[-0.4, 3.2], [3.4, 1.6], [-4.4, -1.4]]) island.add(torch(x, ground(x, z), z));
        place({ group: bale(2.4) }, -2.2, 1.6, 0.3);
        place({ group: bale(2.0) }, 2.6, -1.8, -0.4);
        break;
      case 'skills':
        place(crates(), 0, 0.6, 0); // front faces the camera
        for (const x of [-3.7, 3.4]) island.add(torch(x, ground(x, 2.4), 2.4));
        break;
      case 'achievements':
        place(flagPole(m.gold, 3.4), 0, 0);
        for (const x of [-1.4, 1.4]) island.add(torch(x, ground(x, 0.7), 0.7, 1.5));
        break;
      case 'career': {
        place({ group: bale(2.4) }, 0, 0, 0.2);
        // A short jetty pointing at the open sea.
        const a = Math.atan2(-zone.z, -zone.x);
        const r0 = s.radius(a) * 0.72;
        const r1 = s.radius(a) * 1.12;
        const jetty = new Group();
        const len = r1 - r0;
        const deck = new Mesh(new BoxGeometry(1.5, 0.14, len), m.planks);
        boardUVs(deck.geometry, 0.6);
        deck.position.set(0, 0.62, len / 2);
        jetty.add(deck);
        for (let k = 0; k <= 3; k++) {
          for (const sx of [-0.65, 0.65]) {
            const post = new Mesh(new CylinderGeometry(0.08, 0.08, 2.4, 6), m.wood);
            post.position.set(sx, -0.4, (k / 3) * len);
            jetty.add(post);
          }
        }
        for (const sx of [-0.68, 0.68]) jetty.add(torch(sx, 0.6, len - 0.15, 1.5));
        jetty.position.set(Math.cos(a) * r0, 0, Math.sin(a) * r0);
        jetty.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
        island.add(shadows(jetty, true, true));
        break;
      }
      case 'contact':
        place(lighthouse(ground(0, 0)), 0, 0);
        break;
      case 'games':
        place(flagPole(m.checker, 3.6), 0, 0);
        island.add(umbrella(2.4, 1.6, 0.12), umbrella(-2.2, -1.4, -0.1));
        island.children.slice(-2).forEach((u) => (u.position.y = ground(u.position.x, u.position.z)));
        for (const [x, z] of [[-2.6, 2.6], [3.4, -0.6]]) island.add(torch(x, ground(x, z), z));
        break;
    }
    mergeStatic(island, SMALL_SHADOWS);
    mirrored.push(island);
    group.add(island);
  });

  const palms = [trunks.build(trunkGeometry(), m.trunk), fronds.build(frondGeometry(), m.frond)];
  group.add(...palms);
  group.add(nuts.build(new SphereGeometry(0.15, 7, 5), m.nut));
  group.add(leaves.build(twigGeometry(), m.leaf, false));
  // The dark cores cast the bushes' shadows; thousands of single leaves would double the cost for the same blur.
  const bushes = cores.build(new IcosahedronGeometry(1, 1), m.bushCore);
  group.add(bushes);
  group.add(blooms.build(blossomGeometry(), m.bloom, false));
  group.add(tufts.build(tuftGeometry(), m.tuft, false));
  group.add(flowers.build(blossomGeometry().rotateX(-Math.PI / 2), m.bloom, false));
  group.add(pebbles.build(rockGeometry(4, 1), m.rock));

  // Rocks in open water, partly submerged.
  const rand = rng(99);
  const seaRockBatches = [new Batch(), new Batch()]; // two different boulders
  for (const r of seaRocks) {
    o.position.set(r.x, -0.25, r.z);
    o.rotation.set(rand() * 0.5, rand() * 6.28, rand() * 0.5);
    o.scale.set(r.r * 1.05, r.r * (0.8 + rand() * 0.6), r.r * 1.05);
    o.updateMatrix();
    seaRockBatches[Math.floor(rand() * 2)].add(o.matrix);
  }
  const boulders = seaRockBatches.map((b, i) => b.build(rockGeometry(i ? 23 : 9, 4), m.rock));
  group.add(...boulders);
  mirrored.push(...palms, bushes, ...boulders);

  return { group, peaks, mirrored, update: (t, night) => updates.forEach((u) => u(t, night)) };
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
  // Canvas lets the sun through: the side in shade glows softly instead of going grey.
  return new Mesh(geo, new MeshLambertMaterial({ map, side: DoubleSide, emissive: '#ffdca0', emissiveMap: map, emissiveIntensity: 0.3 }));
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
  const roofMat = dress(new MeshLambertMaterial({ map: tiles }), 'rooftile', { tint: '#efe2da' });
  for (const s of [-1, 1]) {
    const slabGeo = new BoxGeometry(slab, 0.07, CD + 0.28);
    const sp = slabGeo.attributes.position;
    // Courses run along the ridge, each tile hanging down the slope.
    for (let i = 0; i < sp.count; i++) slabGeo.attributes.uv.setXY(i, sp.getZ(i) * 1.5, -s * sp.getX(i) * 1.5 + sp.getY(i));
    const r = new Mesh(slabGeo, roofMat);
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
    lit(win, { color: '#ffb04a', size: 0.6, power: 0.45 });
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
  crownAnchor.userData.live = true;
  cabin.add(crownAnchor);
  body.add(cabin);
  // Stern lantern on a bracket.
  const lanternZ = CZ + CD / 2 + 0.28;
  const lanternBase = deckAt(lanternZ).y + 0.3;
  const lantern = new Mesh(new SphereGeometry(0.11, 12, 8), new MeshBasicMaterial({ color: '#ffd97a' }));
  lantern.position.set(0, lanternBase + 0.62, lanternZ + 0.1);
  lit(lantern, { color: '#ffb04a', size: 1.9, power: 1.2 });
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
  sails.userData.live = true;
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
  flag.userData.live = true;
  sails.add(flag);
  sails.position.z = mastZ;
  body.add(sails);

  texturize(root, 1.6, 0.26, 3);
  shadows(root);
  for (const [m, w] of inks) addInk(m, w);
  mergeStatic(body, SMALL_SHADOWS);
  // The merged lantern leaves a marker behind; game.ts puts a real light there.
  let lamp: Object3D = crownAnchor;
  body.traverse((o) => ((o.userData.lamp as LampSpec | undefined)?.power ?? 0) > 1 && (lamp = o));
  return { root, body, sail: sails, waveFlag, crownAnchor, lantern: lamp };
}

// ---------------------------------------------------------------- sky (same look as the share poster)

/**
 * The sky dome: deep blue overhead fading into the fog colour at the horizon (so distant islands and the sea melt
 * into it), the sun with its glow, stars, the moon and the odd shooting star at night, and rings of cumulus.
 * It follows the camera, so it is always "far". `storm` greys it out.
 */
export function createSky(noise: Texture) {
  const uniforms = {
    ...AIR_UNIFORMS,
    uTop: { value: new Color() },
    uMid: { value: new Color() },
    uHorizon: { value: new Color() },
    uStorm: { value: new Color('#46505b') },
    uStormK: { value: 0 },
    uNight: { value: 0 },
    uMoon: { value: 0 },
    uTime: { value: 0 },
    uNoise: { value: noise },
  };
  const dome = new Mesh(
    new SphereGeometry(380, 32, 16),
    new ShaderMaterial({
      uniforms,
      side: BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uTop, uMid, uHorizon, uStorm; uniform float uStormK, uNight, uMoon, uTime; uniform sampler2D uNoise; varying vec3 vDir;
        ${AIR_GLSL}
        vec3 hash3(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
          q += dot(q, q.yxz + 33.33);
          return fract((q.xxy + q.yzz) * q.zyx);
        }
        /** One star per cell of a grid on the sky; most cells stay empty or faint. */
        vec3 stars(vec2 p, float px) {
          vec2 cell = floor(p);
          vec3 r = hash3(cell);
          float d = length(fract(p) - 0.2 - 0.6 * r.xy);
          float mag = pow(r.z, 12.0);
          float twinkle = 0.72 + 0.28 * sin(uTime * (1.5 + 3.0 * r.x) + r.y * 40.0);
          vec3 tint = mix(vec3(1.0, 0.86, 0.72), vec3(0.74, 0.86, 1.0), r.y);
          float size = max(0.05 + 0.05 * mag, px);
          return tint * (0.1 + mag * 1.5) * twinkle * (1.0 - smoothstep(size * 0.3, size, d)) * step(0.62, r.z);
        }
        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.17, h));
          col = mix(col, uTop, smoothstep(0.08, 0.6, h));
          col = mix(col, uStorm, uStormK);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb = airTint(gl_FragColor.rgb, dir);
          float s = max(dot(dir, airSun), 0.0);
          float clear = 1.0 - smoothstep(0.0, 0.5, uStormK);
          if (uNight > 0.3 && clear > 0.0) {
            float dark = smoothstep(0.3, 1.0, uNight) * clear * smoothstep(0.0, 0.14, h);
            vec2 p = dir.xz / (1.0 + abs(h)) * 58.0; // stereographic, so stars stay round
            float px = length(fwidth(p));
            // The Milky Way: a ragged band of dust with more stars in it.
            vec3 pole = normalize(vec3(0.55, 0.62, 0.56));
            float across = dot(dir, pole);
            float dust = texture2D(uNoise, p * 0.006).b * 0.6 + texture2D(uNoise, p * 0.02 + 0.4).a * 0.4;
            float band = exp(-across * across * 26.0) * (0.35 + dust);
            vec3 sky = stars(p, px * 1.3) + stars(p.yx * 1.9 + 17.0, px * 1.9 * 1.3) * (0.35 + band);
            sky += mix(vec3(0.13, 0.16, 0.3), vec3(0.32, 0.25, 0.32), dust) * band * 0.75;
            // Now and then a shooting star.
            float turn = floor(uTime / 7.0);
            vec3 r = hash3(vec2(turn, 3.0));
            float life = fract(uTime / 7.0) * 9.0;
            if (life < 1.0) {
              vec2 from = vec2((r.x - 0.5) * 34.0, -20.0 - r.y * 18.0);
              vec2 way = normalize(vec2(r.z - 0.5, 0.35));
              vec2 q = p - from - way * life * 16.0;
              float along = dot(q, way);
              float off = abs(dot(q, vec2(-way.y, way.x)));
              sky += vec3(0.9, 0.95, 1.0) * smoothstep(-7.0, 0.0, along) * step(along, 0.0) * (1.0 - smoothstep(0.0, 0.1 + px, off)) * sin(life * 3.14);
            }
            gl_FragColor.rgb += sky * dark * (1.0 - smoothstep(0.985, 0.999, s) * uMoon);
          }
          // The sun's disc and the bright haze right around it.
          float day = (1.0 - uMoon) * clear;
          gl_FragColor.rgb += airGlow.rgb * (pow(s, 1400.0) * 0.26 + pow(s, 160.0) * 0.12) * day;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(airGlow.rgb, vec3(1.0, 1.0, 0.97), 0.75), smoothstep(0.99955, 0.99975, s) * day * smoothstep(-0.02, 0.0, h));
          // The moon: a disc with its dark seas, a soft halo around it.
          if (uMoon > 0.0) {
            vec3 mr = normalize(cross(vec3(0.0, 1.0, 0.0), airSun));
            vec2 m = vec2(dot(dir, mr), dot(dir, cross(airSun, mr))) / 0.036;
            float disc = (1.0 - smoothstep(0.96, 1.02, length(m))) * step(0.0, s - 0.9);
            float seas = smoothstep(0.42, 0.72, texture2D(uNoise, m * 0.045 + 0.31).b);
            float limb = 0.82 + 0.18 * sqrt(max(0.0, 1.0 - dot(m, m)));
            vec3 moon = mix(vec3(1.0, 0.985, 0.93), vec3(0.76, 0.79, 0.84), seas * 0.75) * limb;
            float up = clear * uMoon;
            gl_FragColor.rgb += vec3(0.55, 0.68, 0.95) * (pow(s, 380.0) * 0.32 + pow(s, 60.0) * 0.12) * up;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, moon, disc * up);
          }
        }`,
    }),
  );
  dome.renderOrder = -2;
  dome.frustumCulled = false;
  const group = new Group();
  group.add(dome);
  const clouds = createClouds();
  group.add(clouds.mesh);
  return {
    group,
    update(cameraPos: Vector3, dt: number, sky: Sky, storm: number) {
      group.position.copy(cameraPos);
      uniforms.uTime.value += dt;
      uniforms.uTop.value.copy(sky.top);
      uniforms.uMid.value.copy(sky.mid);
      uniforms.uHorizon.value.copy(sky.horizon);
      uniforms.uStorm.value.set('#46505b').multiplyScalar(1 - 0.6 * sky.night);
      uniforms.uStormK.value = storm;
      uniforms.uNight.value = sky.night;
      uniforms.uMoon.value = smoothstep(0.93, 1, sky.night) * (sky.seen.x > 0 ? 1 : 0);
      clouds.update(dt, cameraPos, sky, uniforms.uStorm.value, storm);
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
    /** Foam takes the colour of the light; at night it glows with plankton. */
    tint: mat.color,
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
    const face = new Color('#fff4dd');
    const gild = new Color('#f2b93f');
    const side = new Color('#c08f5f');
    const col: number[] = [];
    for (let i = 0; i < nor.count; i++) {
      const nz = nor.getZ(i);
      const c = nz > 0.97 ? face : nz > 0.15 ? gild : side;
      col.push(c.r, c.g, c.b);
    }
    lettersGeo.setAttribute('color', new Float32BufferAttribute(col, 3));
  }
  // The faint emissive stands in for light bounced off the sea: the faces look away from the sun and must stay readable.
  const letters = new Mesh(lettersGeo, dress(new MeshLambertMaterial({ vertexColors: true, map: t.grain, emissive: '#4d4638' }), 'limestone', { density: 0.5, relief: 0.6 }));
  group.add(letters);

  // Plinth: a long stone slab with a mossy top, sitting in the water.
  const plinth = new Mesh(new BoxGeometry(width + 2.4, 2.2, 3.2, 24, 2, 3), stoneMaterial());
  plinth.position.y = plinthTop - 1.1;
  const top = new Mesh(new BoxGeometry(width + 2.0, 0.18, 2.8, 24, 1, 3), dress(new MeshLambertMaterial({ color: '#7f9a56' }), 'grass', { density: 0.6, tint: '#8fa860', relief: 0.5 }));
  top.position.y = plinthTop - 0.05;
  group.add(plinth, top);

  // Candi-style pillars with lanterns at both ends.
  const brick = brickMaterial();
  const stone = stoneMaterial();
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
    lit(lamp, { color: '#ffb04a', size: 3, power: 1.2 });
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
  mergeStatic(group, SMALL_SHADOWS);

  // Colliders along the slab and around the pillars.
  const colliders: CircleCollider[] = [];
  for (let x = -width / 2; x <= width / 2 + 0.01; x += 2.2) colliders.push({ x, z: 0, r: 1.7 });
  for (const s of [-1, 1]) colliders.push({ x: s * (width / 2 + 2.4), z: 0, r: 1.2 });
  return { group, colliders, width };

  function wood() {
    return new MeshLambertMaterial({ color: '#7a4f2c' });
  }
}
