/**
 * Sea: four directional waves (same maths on CPU and GPU so the boat rides the rendered surface),
 * a distance-to-shore field baked once at load (shallows, shore foam, calmer water near land),
 * sun and moon glitter, lantern light on the water, mirrored islands, light shining through the crests, caustics,
 * cloud shadows and wind ripples. One draw call; all noise comes from one small texture (noise.ts).
 */
import { Color, DataTexture, LinearFilter, Matrix4, Mesh, PlaneGeometry, RedFormat, ShaderMaterial, UnsignedByteType, Vector3, type Texture } from 'three';
import { AIR_GLSL, AIR_UNIFORMS, SUN_DIR } from './air';
import type { Sky } from './daytime';
import { NOISE_CELLS } from './noise';
import { QUALITY } from './quality';
import { blobRadius, type BlobCollider, type CircleCollider } from './sim';

/** Distances are stored up to this many metres (8 bits → ~0.1 m steps). */
export const SHORE_RANGE = 24;

/** Rock distances are stretched by this factor so their halo is a ring, not a lagoon. */
const ROCK_SCALE = 2.4;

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
  deep: '#0f5876',
  mid: '#1d7f9b',
  shallow: '#3fd0c6',
  sand: '#a9e3cf',
  foam: '#f4fbf6',
};

/** Lanterns mirrored in the sea at the same time (the nearest ones). */
export const SEA_LAMPS = QUALITY.lite ? 5 : 10;

export function createWater(field: ShoreField, fog: { color: string; near: number; far: number }, noise: Texture, mirror: { texture: Texture; matrix: Matrix4 } | null) {
  // 2 m squares around the ship, wider ones further out, where nobody can tell.
  const [inner, far] = QUALITY.lite ? [48, 6] : [102, 4];
  const line: number[] = [];
  for (let v = -210; v < 210; v += Math.abs(v + 0.5) < inner ? 2 : far) line.push(v);
  line.push(210);
  const geo = new PlaneGeometry(1, 1, line.length - 1, line.length - 1);
  geo.rotateX(-Math.PI / 2);
  const grid = geo.attributes.position;
  for (let i = 0; i < grid.count; i++) grid.setXYZ(i, line[i % line.length], 0, line[Math.floor(i / line.length)]);
  const uniforms = {
    ...AIR_UNIFORMS,
    uTime: { value: 0 },
    uShore: { value: field.texture },
    uNoise: { value: noise },
    uExtent: { value: field.extent },
    uDeep: { value: new Color(WATER_COLORS.deep) },
    uMid: { value: new Color(WATER_COLORS.mid) },
    uShallow: { value: new Color(WATER_COLORS.shallow) },
    uSand: { value: new Color(WATER_COLORS.sand) },
    uFoam: { value: new Color(WATER_COLORS.foam) },
    uSky: { value: new Color() },
    /** Colour of the daylight falling on the sea. */
    uLight: { value: new Color('#ffffff') },
    uNight: { value: 0 },
    uFog: { value: new Color(fog.color) },
    uFogNear: { value: fog.near },
    uFogFar: { value: fog.far },
    uSunDir: { value: SUN_DIR },
    /** Lanterns: position and strength, and their colour. */
    uLamps: { value: new Float32Array(SEA_LAMPS * 4) },
    uLampColors: { value: new Float32Array(SEA_LAMPS * 3) },
    uMirror: { value: mirror?.texture ?? null },
    uMirrorMatrix: { value: mirror?.matrix ?? new Matrix4() },
    /** Intro reveal: (centre x, centre z, radius). Shallows and shore foam only exist inside it. */
    uReveal: { value: new Vector3(0, 0, 1e5) },
  };
  const mat = new ShaderMaterial({
    uniforms,
    defines: { ...(QUALITY.lite ? {} : { FINE: '' }), ...(mirror ? { MIRROR: '' } : {}) },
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
      uniform sampler2D uShore, uNoise;
      uniform float uExtent;
      uniform vec3 uDeep, uMid, uShallow, uSand, uFoam, uSky, uFog, uSunDir, uLight;
      uniform float uFogNear, uFogFar, uNight;
      uniform vec3 uReveal;
      uniform vec4 uLamps[${SEA_LAMPS}];
      uniform vec3 uLampColors[${SEA_LAMPS}];
      #ifdef MIRROR
        uniform sampler2D uMirror;
        uniform mat4 uMirrorMatrix;
      #endif
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDepth;
      varying float vH;
      ${AIR_GLSL}

      #define NOISE(p) texture2D(uNoise, (p) / ${NOISE_CELLS.toFixed(1)}).b
      #define NOISE2(p) texture2D(uNoise, (p) / ${NOISE_CELLS.toFixed(1)}).a
      vec2 ripple(vec2 p) { return (texture2D(uNoise, p).rg - 0.5) * 2.0; }

      void main() {
        vec2 p = vWorld.xz;
        float t = uTime;
        float sd = texture2D(uShore, p / (2.0 * uExtent) + 0.5).r * ${SHORE_RANGE.toFixed(1)};
        // Land not revealed yet: open water there (no shallows, no foam).
        float inside = 1.0 - smoothstep(uReveal.z - 6.0, uReveal.z + 2.0, distance(p, uReveal.xy));
        sd = mix(${SHORE_RANGE.toFixed(1)}, sd, inside);
        float close = 1.0 - smoothstep(15.0, 75.0, vDepth);

        // Wind ripples: layers of the same waves at different sizes and angles, running with the wind. Gusts leave
        // rough and calm patches on the water.
        float gust = 0.6 + 0.8 * smoothstep(0.25, 0.75, NOISE2(p * 0.045 + t * vec2(-0.05, -0.02)));
        vec2 g = ripple(p * 0.038 - t * vec2(0.021, 0.008)) * 0.19;
        g += ripple(mat2(0.83, 0.56, -0.56, 0.83) * p * 0.093 - t * vec2(0.034, -0.012)) * 0.17 * gust;
        #ifdef FINE
          g += ripple(mat2(0.6, -0.8, 0.8, 0.6) * p * 0.29 - t * vec2(0.05, 0.05)) * 0.15 * gust * close;
        #endif
        vec3 N = normalize(vNormalW + vec3(-g.x, 0.0, -g.y));
        vec3 V = normalize(cameraPosition - vWorld);

        // Depth colour: deep blue, lighter on crests, turquoise shallows, sand showing through at the beach.
        float shallow = 1.0 - smoothstep(0.0, 14.0, sd);
        vec3 col = mix(uDeep, uMid, clamp(0.25 + vH * 0.6, 0.0, 1.0));
        col = mix(col, uShallow, shallow);
        col = mix(col, uSand, (1.0 - smoothstep(0.0, 3.5, sd)) * 0.6);

        // Caustics in the shallows.
        float c = NOISE(p * 0.55 + t * 0.18 + g * 1.5) + NOISE2(p * 0.8 - t * 0.14 + 3.7);
        c = pow(1.0 - abs(c - 1.0), 7.0);
        col += c * shallow * 0.16;

        // Slow cloud shadows drifting over the sea.
        float cloud = smoothstep(0.55, 0.8, NOISE(p * 0.018 + vec2(t * 0.012, t * 0.006)) * 0.7 + NOISE2(p * 0.05 + t * 0.01) * 0.3);
        col *= 1.0 - cloud * 0.16;

        // Light: diffuse, and sunlight that shines through the crests when they stand between the sun and the eye.
        float diff = clamp(dot(N, uSunDir), 0.0, 1.0);
        col *= 0.74 + 0.36 * diff;
        float against = max(dot(-V, normalize(vec3(airSun.x, 0.0, airSun.z))), 0.0);
        float through = smoothstep(-0.1, 0.9, vH + (g.x + g.y) * 0.8) * (0.25 + 0.75 * against * against) * (1.0 - shallow);
        col += vec3(0.05, 0.3, 0.27) * through * 0.55 * (1.0 - cloud * 0.5);
        col *= uLight;

        // The sea mirrors the sky: pale at the horizon, blue higher up, warm below the sun.
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 skyCol = mix(uFog, uSky, smoothstep(0.02, 0.45, R.y));
        float toSun = max(dot(normalize(vec3(R.x, R.y * 0.35, R.z)), airSun), 0.0);
        vec3 glow = airGlow.rgb * airGlow.rgb; // display space, roughly undone
        skyCol = mix(skyCol, glow, min(0.8, pow(toSun, 10.0) * 0.5 * airGlow.w));
        float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
        #ifdef MIRROR
          // Islands, the monument and the ship, stretched and broken up by the waves.
          vec4 m = uMirrorMatrix * vec4(p.x + N.x * 5.0, 0.0, p.y + N.z * 5.0, 1.0);
          vec2 mu = m.xy / m.w;
          vec4 image = texture2D(uMirror, mu);
          image.a *= smoothstep(0.0, 0.04, mu.x) * smoothstep(1.0, 0.96, mu.x) * smoothstep(0.0, 0.03, mu.y) * smoothstep(1.0, 0.97, mu.y);
          skyCol = mix(skyCol, image.rgb * image.rgb, image.a * 0.92);
          fres = mix(fres, max(fres, 0.02 + 0.98 * pow(1.0 - clamp(V.y + 0.08, 0.0, 1.0), 4.0)), image.a);
        #else
          vec4 image = vec4(0.0);
        #endif
        col = mix(col, skyCol, fres * 0.86);

        // Glitter: how well each ripple is turned to throw the light at the eye. Far ripples are too small to see,
        // so there they only make the reflection wider.
        float rough = mix(0.02, 0.0045, close);
        vec2 lean = N.xz / N.y;
        vec3 H = normalize(V + airSun);
        vec2 off = H.xz / H.y - lean;
        float glint = exp(-dot(off, off) / rough);
        #ifdef FINE
          // Near the ship a glint breaks up into small sparks instead of one white patch.
          float spark = smoothstep(0.5, 0.74, NOISE(p * vec2(6.0, 9.0) + vec2(t * 1.3, -t * 0.9)) * 0.55 + NOISE2(p * vec2(11.0, 16.0) - vec2(t * 1.1, t * 1.7)) * 0.45);
          glint *= mix(1.0, 0.12 + spark * 1.7, 1.0 - smoothstep(18.0, 60.0, vDepth));
        #endif
        col += glow * (glint * 1.15 + pow(toSun, 70.0) * 0.1) * min(1.3, airGlow.w * 1.15 + 0.35 * uNight * step(0.1, airGlow.w)) * (1.0 - cloud * 0.6) * (1.0 - image.a * 0.8);

        // Lanterns: a trembling streak towards the eye and a soft pool of light around each.
        if (uNight > 0.02) {
          for (int i = 0; i < ${SEA_LAMPS}; i++) {
            vec3 L = uLamps[i].xyz - vWorld;
            float d2 = dot(L, L);
            vec3 l = L * inversesqrt(d2);
            vec3 h = normalize(V + l);
            vec2 o = h.xz / h.y - lean;
            float streak = exp(-dot(o, o) / 0.012) * 22.0 / (22.0 + d2);
            float pool = 0.34 / (1.0 + d2 * 0.16) * max(l.y, 0.0);
            col += uLampColors[i] * (streak * 1.5 + pool) * uLamps[i].w * uNight;
          }
        }

        // Foam: broken shoreline, bands rolling in, whitecaps on the highest crests.
        float fn = NOISE(p * 1.3 + t * 0.4) * 0.6 + NOISE2(p * 3.1 - t * 0.6) * 0.4;
        // Small breakers: each stretch of coast has its own timing, so they arrive as separate arcs and not as a ring.
        // A breaker is dense at its front, leaves a fading lace behind it and ends as a wash that runs up the sand.
        float coast = NOISE(p * 0.2 + 7.0) * 9.0 + NOISE2(p * 0.9) * 0.9;
        float breaker = sd * 1.15 + t * 0.7 + coast;
        float roll = fract(breaker / 6.2832);
        float lace = (1.0 - abs(NOISE(p * 1.7 + g * 4.0 + t * 0.1) * 2.0 - 1.0)) * 0.62 + (1.0 - abs(NOISE2(p * 4.1 - t * 0.15) * 2.0 - 1.0)) * 0.38;
        float front = smoothstep(0.0, 0.05, roll) * pow(1.0 - roll, 3.2);
        float stretch = smoothstep(0.3, 0.62, NOISE(p * 0.13 + vec2(t * 0.03, -t * 0.02)));
        float bands = min(1.0, front * 1.35) * stretch * (1.0 - smoothstep(0.6, 5.2, sd));
        bands = smoothstep(1.0 - bands, 1.45 - bands, lace + 0.12) * smoothstep(0.02, 0.2, bands) * 0.9;
        float wash = 0.75 + 0.5 * sin(t * 0.7 + coast) + fn * 0.9; // the edge breathes in and out
        float shore = 1.0 - smoothstep(0.0, 0.55 + wash, sd);
        shore = max(1.0 - smoothstep(0.35, 0.95, sd), smoothstep(1.0 - shore, 1.35 - shore, lace + 0.1) * smoothstep(0.0, 0.2, shore));
        // Whitecaps: short torn dashes that lie along the crest of the main swell.
        vec2 w = vec2(dot(p, vec2(0.94, 0.34)), dot(p, vec2(-0.34, 0.94)));
        float torn = NOISE(w * vec2(1.5, 0.42) + vec2(-t * 0.5, t * 0.1)) * 0.55 + NOISE2(w * vec2(4.6, 1.9) - vec2(t * 0.7, 0.0)) * 0.3 + fn * 0.15;
        float crest = smoothstep(0.5, 0.85, vH) * smoothstep(0.6, 0.8, torn);
        float foam = clamp(max(shore, bands) + crest * 0.45, 0.0, 1.0);
        col = mix(col, uFoam * uLight, foam * (1.0 - 0.35 * uNight));
        // The lighthouse sweeps the sea: wave faces turned to the lamp catch it, crests glitter.
        float spot = beaconLight(vWorld);
        if (spot > 0.004) {
          vec3 l = normalize(beaconAt.xyz - vWorld);
          vec3 h = normalize(V + l);
          vec2 o = h.xz / h.y - lean;
          col += vec3(1.0, 0.86, 0.6) * spot * (0.16 + 1.0 * max(dot(N, l), 0.0) + 0.9 * exp(-dot(o, o) / 0.04) + 0.5 * foam);
        }
        // Plankton that lights up at night wherever the water is stirred.
        col += vec3(0.01, 0.4, 0.46) * uNight * uNight * (max(bands * 0.6, shore * 0.35) * smoothstep(0.45, 0.95, lace) + crest * 0.25);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        vec3 air = airTint(linearToOutputTexel(vec4(uFog, 1.0)).rgb, -V);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air, airAmount(vDepth, uFogNear, uFogFar, 0.0));
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    uniforms,
    /** Takes over the light of the moment; `storm` 0..1 darkens it. */
    light(sky: Sky, storm: number) {
      uniforms.uLight.value.copy(sky.sea).multiplyScalar(1 - 0.35 * storm);
      uniforms.uSky.value.copy(sky.mid).multiplyScalar(1 - 0.6 * storm);
      uniforms.uNight.value = sky.night;
    },
    /** Keeps the finite water plane under the camera; snapped to the grid so vertices do not swim. */
    follow(x: number, z: number) {
      const step = far;
      mesh.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step);
    },
  };
}
