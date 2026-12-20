/**
 * The clouds in the sky. Each one is built from a few cards of Blender-rendered cumulus that slide past each other,
 * and the shader keeps moving and eating away their outline. So a cloud drifts with the wind, swells, frays and
 * slowly turns into another shape, and its edge stays crisp however large it is on screen. One draw call for all.
 */
import {
  Color,
  DataTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
  type Texture,
} from 'three';
import { AIR_GLSL } from './air';
import { rng } from './layout';
import { QUALITY } from './quality';
import { loadImage } from './surfaces';

/** Cumulus rendered in Blender (scripts/blender/bake_clouds.py): four clouds in a 2x2 atlas, 512x288 each. */
export const loadClouds = () => loadImage('clouds');
export const CLOUD_ASPECT = 288 / 512;

/** Tileable fbm value noise, two independent fields in R and G, sampled by the cloud shaders. */
export function cloudNoise(size = 128) {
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
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const SKY = 300; // distance of the cards; they follow the camera, so this only has to be behind everything

interface Card {
  /** Bearing and height above the horizon, in radians. */
  angle: number;
  elev: number;
  size: number;
  cell: number;
  /** Radians per second along the horizon: near clouds pass faster than far ones. */
  drift: number;
  alpha: number;
  seed: number;
  /** How far this card slides around its cloud's centre, as a fraction of its size. */
  slide: number;
}

function layout(): Card[] {
  const rand = rng(71);
  const cards: Card[] = [];
  const ring = (count: number, elev: [number, number], size: [number, number], drift: number, alpha: number, puffs: number) => {
    for (let i = 0; i < count; i++) {
      const angle = ((i + (rand() - 0.5) * 0.7) / count) * Math.PI * 2;
      const up = MathUtils.lerp(...elev, rand());
      const big = MathUtils.lerp(...size, rand());
      const speed = drift * (0.8 + rand() * 0.4);
      // Puffs first, so they sit behind the main body.
      for (let k = puffs; k >= 0; k--) {
        const side = k % 2 ? 1 : -1;
        const s = k ? big * (0.5 + rand() * 0.2) : big;
        cards.push({
          angle: angle + (k ? (side * big * (0.26 + rand() * 0.12)) / SKY : 0),
          elev: up - (k ? (big * (0.02 + rand() * 0.05)) / SKY : 0),
          size: s,
          cell: Math.floor(rand() * 4),
          drift: speed,
          alpha,
          seed: rand(),
          slide: k ? 0.12 : 0.02,
        });
      }
    }
  };
  ring(16, [0.045, 0.1], [26, 58], 0.0035, 0.62, 0);
  ring(9, [0.24, 0.46], [80, 120], 0.009, 0.94, 1); // overhead: portrait screens and the chart see these
  ring(13, [0.095, 0.17], [44, 84], 0.012, 0.96, QUALITY.lite ? 1 : 2);
  return cards;
}

export function createClouds() {
  const cards = layout();
  const plane = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.attributes.position);
  geo.setAttribute('uv', plane.attributes.uv);
  geo.instanceCount = cards.length;
  const attr = (name: string, pick: (c: Card) => number[]) =>
    geo.setAttribute(name, new InstancedBufferAttribute(Float32Array.from(cards.flatMap(pick)), 4));
  attr('aPlace', (c) => [c.angle, c.elev, c.size, c.drift]);
  attr('aLook', (c) => [c.cell, c.alpha, c.seed, c.slide]);

  const uniforms = {
    uAtlas: { value: null as Texture | null },
    uNoise: { value: cloudNoise() },
    uTime: { value: 0 },
    /** Where the ship is: sailing shifts the near clouds a little against the far ones. */
    uShift: { value: 0 },
    uStorm: { value: new Color('#46505b') },
    uStormK: { value: 0 },
  };
  const mat = new ShaderMaterial({
    uniforms,
    defines: QUALITY.lite ? {} : { FINE: '' },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aPlace;
      attribute vec4 aLook;
      uniform float uTime, uShift;
      varying vec2 vUv;
      varying vec2 vCell;
      varying vec3 vDir;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vUv = uv;
        vCell = vec2(mod(aLook.x, 2.0), floor(aLook.x / 2.0));
        vAlpha = aLook.y;
        vSeed = aLook.z;
        float phase = aLook.z * 6.2832;
        // Drift along the horizon; the puffs also slide and swell around the body of their cloud.
        vec2 slide = aLook.w * vec2(sin(uTime * 0.05 + phase), 0.35 * sin(uTime * 0.037 + phase * 2.0));
        float a = aPlace.x + uTime * aPlace.w + uShift * aPlace.w + slide.x * aPlace.z / ${SKY.toFixed(1)};
        float e = aPlace.y + slide.y * aPlace.z / ${SKY.toFixed(1)};
        vec3 c = vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e)) * ${SKY.toFixed(1)};
        float size = aPlace.z * (1.0 + 0.06 * sin(uTime * 0.043 + phase * 3.0));
        vDir = c;
        vec4 mv = modelViewMatrix * vec4(c, 1.0);
        mv.xy += position.xy * vec2(size, size * ${CLOUD_ASPECT.toFixed(4)});
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas, uNoise;
      uniform float uTime, uStormK;
      uniform vec3 uStorm;
      varying vec2 vUv;
      varying vec2 vCell;
      varying vec3 vDir;
      varying float vAlpha;
      varying float vSeed;
      ${AIR_GLSL}
      void main() {
        vec2 p = vUv * vec2(1.0, ${CLOUD_ASPECT.toFixed(4)});
        vec2 seed = vec2(vSeed, vSeed * 7.13);
        // Slow, wide currents push the whole cloud around...
        float ph = vSeed * 40.0;
        vec2 flow = vec2(
          sin(p.y * 9.0 + uTime * 0.05 + ph) + 0.5 * sin(p.x * 11.0 - p.y * 6.0 - uTime * 0.07 + ph * 1.7),
          sin(p.x * 8.0 - uTime * 0.06 + ph * 1.3) + 0.5 * sin(p.x * 15.0 + p.y * 9.0 + uTime * 0.08 + ph)
        );
        vec2 q = clamp(vUv + flow * vec2(0.022, 0.034), 0.012, 0.988);
        vec4 c = texture2D(uAtlas, (q + vCell) * 0.5);
        // ...and small billows climb along its outline and fray it.
        vec2 bp = p * 1.5 + seed * 3.0 + flow * 0.02 + vec2(uTime * 0.003, -uTime * 0.007);
        vec2 billow = texture2D(uNoise, bp).rg;
        float eat = billow.r * 0.62 + 0.08 * sin(uTime * 0.06 + vSeed * 40.0);
        float alpha = smoothstep(eat * 0.7, eat * 0.7 + 0.52, c.a);
        // Keep the card's own border invisible, whatever the currents do.
        vec2 rim = min(vUv, 1.0 - vUv);
        alpha *= smoothstep(0.0, 0.06, min(rim.x, rim.y));
        if (alpha < 0.004) discard;
        vec3 col = c.rgb;
        #ifdef FINE
          // Relief of the billows, lit from the upper left like the rendered cloud.
          float lit = billow.r - texture2D(uNoise, bp + vec2(-0.02, 0.028)).r;
          col *= 1.0 + clamp(lit * 0.5, -0.07, 0.07);
        #endif
        col *= 0.95 + 0.1 * billow.g;
        col = mix(col, uStorm, uStormK * 0.8);
        gl_FragColor = vec4(col, alpha * vAlpha);
        #include <colorspace_fragment>
        // Thin edges near the sun glow.
        float s = max(dot(normalize(vDir), AIR_SUN), 0.0);
        float thin = 1.0 - smoothstep(0.2, 1.0, alpha);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.95, 0.82), (pow(s, 6.0) * 0.35 + pow(s, 14.0) * thin * 0.5) * (1.0 - uStormK));
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.visible = false;
  loadClouds().then(
    (atlas) => {
      uniforms.uAtlas.value = atlas;
      mesh.visible = true;
    },
    () => {}, // no clouds: a clear sky
  );
  return {
    mesh,
    update(dt: number, cameraPos: Vector3) {
      uniforms.uTime.value += dt;
      uniforms.uShift.value = -cameraPos.x * 0.12;
    },
    setStorm(color: Color, k: number) {
      uniforms.uStorm.value.copy(color);
      uniforms.uStormK.value = k;
    },
  };
}
