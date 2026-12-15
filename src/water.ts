/**
 * Sea: four directional waves (same maths on CPU and GPU so the boat rides the rendered surface),
 * a distance-to-shore field baked once at load (shallows, shore foam, calmer water near land),
 * sun glitter, fresnel, caustics, cloud shadows and wind ripples. One draw call.
 */
import { Color, DataTexture, LinearFilter, Mesh, PlaneGeometry, RedFormat, ShaderMaterial, UnsignedByteType, Vector3 } from 'three';
import { blobRadius, type BlobCollider, type CircleCollider } from './sim';

/** Distances are stored up to this many metres (8 bits → ~0.1 m steps). */
export const SHORE_RANGE = 24;

/** Rock distances are stretched by this factor so their halo is a ring, not a lagoon. */
const ROCK_SCALE = 2.4;

export const SUN_DIR = new Vector3(30, 60, 20).normalize();

export interface ShoreField {
  size: number;
  extent: number;
  data: Uint8Array;
  texture: DataTexture;
  /** Approximate distance (m) from (x, z) to the nearest shore or rock, capped at SHORE_RANGE. */
  distance(x: number, z: number): number;
}

export function buildShoreField(blobs: readonly BlobCollider[], circles: readonly CircleCollider[], extent: number, size = 384): ShoreField {
  const data = new Uint8Array(size * size);
  const cell = (2 * extent) / size;
  const maxR = blobs.map((b) => Math.max(...b.radii));
  for (let j = 0; j < size; j++) {
    const z = -extent + (j + 0.5) * cell;
    for (let i = 0; i < size; i++) {
      const x = -extent + (i + 0.5) * cell;
      let d = SHORE_RANGE;
      for (let k = 0; k < blobs.length; k++) {
        const b = blobs[k];
        const dx = x - b.x;
        const dz = z - b.z;
        const dist = Math.hypot(dx, dz);
        if (dist - maxR[k] >= d) continue;
        d = Math.min(d, dist - blobRadius(b.radii, Math.atan2(dz, dx)));
      }
      for (const c of circles) {
        // Rocks are small: their shallows and calm water reach less far than an island's.
        const dist = (Math.hypot(x - c.x, z - c.z) - c.r) * ROCK_SCALE;
        if (dist < d) d = dist;
      }
      data[j * size + i] = Math.round(Math.min(1, Math.max(0, d / SHORE_RANGE)) * 255);
    }
  }
  const texture = new DataTexture(data, size, size, RedFormat, UnsignedByteType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;

  const at = (i: number, j: number) => data[Math.min(size - 1, Math.max(0, j)) * size + Math.min(size - 1, Math.max(0, i))];
  return {
    size,
    extent,
    data,
    texture,
    distance(x, z) {
      const u = (x + extent) / cell - 0.5;
      const v = (z + extent) / cell - 0.5;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const fu = u - i;
      const fv = v - j;
      const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fu;
      const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fu;
      return ((a + (b - a) * fv) / 255) * SHORE_RANGE;
    },
  };
}

// ---------------------------------------------------------------- waves

const WAVES = [
  { dir: [0.94, 0.34], len: 34, amp: 0.42, phase: 0 },
  { dir: [-0.37, 0.93], len: 21, amp: 0.27, phase: 1.3 },
  { dir: [0.62, -0.78], len: 11, amp: 0.12, phase: 2.1 },
  { dir: [-0.97, -0.24], len: 6.5, amp: 0.06, phase: 0.7 },
].map(({ dir, len, amp, phase }) => {
  const k = (2 * Math.PI) / len;
  const n = Math.hypot(dir[0], dir[1]);
  return { kx: (dir[0] / n) * k, kz: (dir[1] / n) * k, amp, w: Math.sqrt(9.8 * k) * 0.55, phase };
});

export const WAVE_MAX = WAVES.reduce((s, w) => s + w.amp, 0);

/** Waves calm down near land (same formula as the vertex shader). */
export const damping = (shoreDistance: number) => {
  const t = Math.min(1, Math.max(0, shoreDistance / 18));
  return 0.35 + 0.65 * t * t * (3 - 2 * t);
};

export interface WaveSample {
  h: number;
  /** Surface slope along x and z. */
  sx: number;
  sz: number;
}

export function waveSample(x: number, z: number, t: number, damp: number, out: WaveSample = { h: 0, sx: 0, sz: 0 }): WaveSample {
  let h = 0;
  let sx = 0;
  let sz = 0;
  for (const w of WAVES) {
    const ph = w.kx * x + w.kz * z + w.w * t + w.phase;
    h += w.amp * Math.sin(ph);
    const c = w.amp * Math.cos(ph);
    sx += c * w.kx;
    sz += c * w.kz;
  }
  out.h = h * damp;
  out.sx = sx * damp;
  out.sz = sz * damp;
  return out;
}

const f = (n: number) => n.toFixed(5);
const WAVE_GLSL = WAVES.map(
  (w) => `ph = ${f(w.kx)} * p.x + ${f(w.kz)} * p.y + ${f(w.w)} * t + ${f(w.phase)};
    h += ${f(w.amp)} * sin(ph);
    d += ${f(w.amp)} * cos(ph) * vec2(${f(w.kx)}, ${f(w.kz)});`,
).join('\n    ');

// ---------------------------------------------------------------- material

export const WATER_COLORS = {
  deep: '#14627f',
  mid: '#1f86a0',
  shallow: '#3fd0c6',
  sand: '#a9e3cf',
  foam: '#f4fbf6',
  sky: '#cdeef2',
};

export function createWater(field: ShoreField, fog: { color: string; near: number; far: number }) {
  const geo = new PlaneGeometry(420, 420, 210, 210);
  geo.rotateX(-Math.PI / 2);
  const uniforms = {
    uTime: { value: 0 },
    uShore: { value: field.texture },
    uExtent: { value: field.extent },
    uDeep: { value: new Color(WATER_COLORS.deep) },
    uMid: { value: new Color(WATER_COLORS.mid) },
    uShallow: { value: new Color(WATER_COLORS.shallow) },
    uSand: { value: new Color(WATER_COLORS.sand) },
    uFoam: { value: new Color(WATER_COLORS.foam) },
    uSky: { value: new Color(WATER_COLORS.sky) },
    uFog: { value: new Color(fog.color) },
    uFogNear: { value: fog.near },
    uFogFar: { value: fog.far },
    uSunDir: { value: SUN_DIR.clone() },
    /** Intro reveal: (centre x, centre z, radius). Shallows and shore foam only exist inside it. */
    uReveal: { value: new Vector3(0, 0, 1e5) },
  };
  const mat = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uShore;
      uniform float uExtent;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDepth;
      varying float vH;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec2 p = w.xz;
        float t = uTime;
        float sd = texture2D(uShore, p / (2.0 * uExtent) + 0.5).r * ${SHORE_RANGE.toFixed(1)};
        float damp = 0.35 + 0.65 * smoothstep(0.0, 18.0, sd);
        float h = 0.0;
        float ph;
        vec2 d = vec2(0.0);
        ${WAVE_GLSL}
        h *= damp;
        d *= damp;
        w.y += h;
        vWorld = w.xyz;
        vH = h;
        vNormalW = normalize(vec3(-d.x, 1.0, -d.y));
        vec4 mv = viewMatrix * w;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uShore;
      uniform float uExtent;
      uniform vec3 uDeep, uMid, uShallow, uSand, uFoam, uSky, uFog, uSunDir;
      uniform float uFogNear, uFogFar;
      uniform vec3 uReveal;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDepth;
      varying float vH;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }

      void main() {
        vec2 p = vWorld.xz;
        float t = uTime;
        float sd = texture2D(uShore, p / (2.0 * uExtent) + 0.5).r * ${SHORE_RANGE.toFixed(1)};
        // Land not revealed yet: open water there (no shallows, no foam).
        float inside = 1.0 - smoothstep(uReveal.z - 6.0, uReveal.z + 2.0, distance(p, uReveal.xy));
        sd = mix(${SHORE_RANGE.toFixed(1)}, sd, inside);

        // Wind ripples: two scrolling noise layers bend the normal (cheap finite differences).
        vec2 q1 = p * 0.33 + vec2(t * 0.22, t * 0.1);
        vec2 q2 = p * 0.85 - vec2(t * 0.16, -t * 0.27);
        float n1 = noise(q1);
        float n2 = noise(q2);
        vec2 g = vec2(noise(q1 + vec2(0.2, 0.0)) - n1, noise(q1 + vec2(0.0, 0.2)) - n1) * 0.9
               + vec2(noise(q2 + vec2(0.2, 0.0)) - n2, noise(q2 + vec2(0.0, 0.2)) - n2) * 0.45;
        vec3 N = normalize(vNormalW + vec3(-g.x, 0.0, -g.y));
        vec3 V = normalize(cameraPosition - vWorld);

        // Depth colour: deep blue, lighter on crests, turquoise shallows, sand showing through at the beach.
        float shallow = 1.0 - smoothstep(0.0, 14.0, sd);
        vec3 col = mix(uDeep, uMid, clamp(0.25 + vH * 0.6, 0.0, 1.0));
        col = mix(col, uShallow, shallow);
        col = mix(col, uSand, (1.0 - smoothstep(0.0, 3.5, sd)) * 0.6);

        // Caustics in the shallows.
        float c = noise(p * 0.55 + t * 0.18) + noise(p * 0.8 - t * 0.14 + 3.7);
        c = pow(1.0 - abs(c - 1.0), 7.0);
        col += c * shallow * 0.14;

        // Slow cloud shadows drifting over the sea.
        float cloud = smoothstep(0.55, 0.8, noise(p * 0.018 + vec2(t * 0.012, t * 0.006)) * 0.7 + noise(p * 0.05 + t * 0.01) * 0.3);
        col *= 1.0 - cloud * 0.16;

        // Light: diffuse, fresnel towards the sky, sun glitter.
        float diff = clamp(dot(N, uSunDir), 0.0, 1.0);
        col *= 0.74 + 0.36 * diff;
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
        col = mix(col, uSky, fres * 0.5);
        vec3 R = reflect(-uSunDir, N);
        float spec = pow(clamp(dot(R, V), 0.0, 1.0), 140.0);
        col += vec3(1.0, 0.96, 0.85) * spec * 1.6 * (1.0 - cloud * 0.8);

        // Foam: broken shoreline, bands rolling in, whitecaps on the highest crests.
        float fn = noise(p * 1.3 + t * 0.4) * 0.6 + noise(p * 3.1 - t * 0.6) * 0.4;
        float shore = 1.0 - smoothstep(0.0, 0.9 + fn * 1.4, sd);
        float bands = smoothstep(0.78, 0.96, sin(sd * 1.7 - t * 2.1 + fn * 2.2) * 0.5 + 0.5) * (1.0 - smoothstep(1.2, 6.0, sd));
        float ridge = 1.0 - abs(noise(p * 0.9 + vec2(t * 0.35, -t * 0.2)) * 2.0 - 1.0); // thin streaks, not blobs
        float crest = smoothstep(0.6, 0.8, vH) * smoothstep(0.86, 0.97, ridge) * (0.5 + 0.5 * fn);
        float foam = clamp(shore + bands * 0.75 + crest * 0.45, 0.0, 1.0);
        col = mix(col, uFoam, foam);

        col = mix(col, uFog, smoothstep(uFogNear, uFogFar, vDepth));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    uniforms,
    /** Keeps the finite water plane under the camera; snapped to the grid so vertices do not swim. */
    follow(x: number, z: number) {
      const step = 2;
      mesh.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step);
    },
  };
}
