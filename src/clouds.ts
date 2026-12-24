/**
 * The clouds in the sky. Nothing here is a picture: every cloud is a heap of ten round puffs in 3D, drawn on one card.
 * The shader works out which puff is in front at each pixel and how the sun falls on it, so a cloud has real volume.
 * The heap turns slowly, its puffs swell and sink one by one, and it shows another side as the ship sails past.
 * One draw call for all. (The storm wall in fun.ts still uses the cumulus rendered in Blender.)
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
  Vector4,
} from 'three';
import { AIR_GLSL, AIR_UNIFORMS, SUN_DIR } from './air';
import type { Sky } from './daytime';
import { rng } from './layout';
import { QUALITY } from './quality';
import { loadImage } from './surfaces';

/** Cumulus rendered in Blender (scripts/blender/bake_clouds.py): four clouds in a 2x2 atlas, 512x288 each. */
export const loadClouds = () => loadImage('clouds');
export const CLOUD_ASPECT = 288 / 512;

/** Tileable noise for the cloud shaders: two fields of soft fbm in R and G, round cauliflower heads in B. */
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
  // Heads: every cell holds one dome, small domes sit on the big ones.
  const domes = [9, 20].map((cells) => ({ cells, at: Float32Array.from({ length: cells * cells * 2 }, () => rand()) }));
  const dome = ({ cells, at }: (typeof domes)[number], x: number, y: number) => {
    const ix = Math.floor(x * cells);
    const iy = Math.floor(y * cells);
    let near = 9;
    for (let j = iy - 1; j <= iy + 1; j++)
      for (let i = ix - 1; i <= ix + 1; i++) {
        const k = (((j + cells) % cells) * cells + ((i + cells) % cells)) * 2;
        near = Math.min(near, (i + at[k] - x * cells) ** 2 + (j + at[k + 1] - y * cells) ** 2);
      }
    return Math.max(0, 1 - near);
  };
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
      data[i + 2] = (0.7 * dome(domes[0], x / size, y / size) + 0.3 * dome(domes[1], x / size, y / size)) * 255;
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

const PUFFS = 10;
const SHAPES = 6;

/** Puffs of one cloud, about 2 units wide on a base at y = 0: (x, y, z, radius). A row of big ones, smaller on top. */
function heap(rand: () => number): Vector4[] {
  const tall = 0.7 + rand() * 0.6;
  const lean = (rand() - 0.5) * 0.5; // where the highest part is
  const puffs: Vector4[] = [];
  for (let i = 0; i < 5; i++) {
    const x = -0.74 + i * 0.37 + (rand() - 0.5) * 0.14;
    const mid = 1 - Math.min(1, Math.abs(x - lean) / 1.15);
    const r = 0.2 + 0.2 * mid + rand() * 0.05;
    puffs.push(new Vector4(x, r * 0.62, (i % 2 ? 0.26 : -0.2) + (rand() - 0.5) * 0.2, r));
  }
  for (let i = 0; i < 3; i++) {
    const r = 0.2 + rand() * 0.1;
    puffs.push(new Vector4(lean + (i - 1) * 0.3 + (rand() - 0.5) * 0.12, (i === 1 ? 0.52 : 0.4) * tall + rand() * 0.08, (rand() - 0.5) * 0.36, r));
  }
  // One low in front and one behind, so the heap is as deep as it looks.
  for (const z of [0.6, -0.6]) puffs.push(new Vector4(lean * 0.5 + (rand() - 0.5) * 0.6, 0.17, z, 0.26 + rand() * 0.08));
  return puffs;
}

interface Cloud {
  /** Bearing from the middle of the map, distance, height of the base and half the width, in metres. */
  angle: number;
  dist: number;
  base: number;
  size: number;
  shape: number;
  alpha: number;
  seed: number;
  /** Radians per second along the horizon. */
  drift: number;
}

function layout(): Cloud[] {
  const rand = rng(71);
  const clouds: Cloud[] = [];
  const ring = (count: number, dist: [number, number], elev: [number, number], size: [number, number], alpha: number, drift: number) => {
    for (let i = 0; i < count; i++) {
      const d = MathUtils.lerp(...dist, rand());
      clouds.push({
        angle: ((i + (rand() - 0.5) * 0.7) / count) * Math.PI * 2,
        dist: d,
        base: d * Math.tan(MathUtils.lerp(...elev, rand())),
        size: MathUtils.lerp(...size, rand()),
        shape: Math.floor(rand() * SHAPES),
        alpha,
        seed: rand(),
        drift: drift * (0.7 + rand() * 0.6),
      });
    }
  };
  ring(17, [315, 330], [0.02, 0.06], [18, 34], 0.55, 0.0012); // pale banks on the horizon
  ring(13, [250, 300], [0.07, 0.135], [20, 36], 1, 0.0032);
  ring(9, [250, 290], [0.22, 0.42], [34, 52], 1, 0.0028); // overhead: portrait screens see these
  return clouds.sort((a, b) => b.dist - a.dist); // back to front
}

export function createClouds() {
  const clouds = layout();
  const plane = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.attributes.position);
  geo.instanceCount = clouds.length;
  const attr = (name: string, pick: (c: Cloud) => number[]) =>
    geo.setAttribute(name, new InstancedBufferAttribute(Float32Array.from(clouds.flatMap(pick)), 4));
  attr('aPlace', (c) => [c.angle, c.dist, c.base, c.size]);
  attr('aLook', (c) => [c.shape, c.alpha, c.seed, c.drift]);

  const rand = rng(1207);
  const uniforms = {
    ...AIR_UNIFORMS,
    uLit: { value: new Color() },
    uShade: { value: new Color() },
    uPuffs: { value: Array.from({ length: SHAPES }, () => heap(rand)).flat() },
    uNoise: { value: cloudNoise(256) },
    uTime: { value: 0 },
    uCam: { value: new Vector3() },
    uSun: { value: SUN_DIR },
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
      uniform vec4 uPuffs[${SHAPES * PUFFS}];
      uniform float uTime;
      uniform vec3 uCam, uSun;
      varying vec2 vPos;
      varying vec4 vDir;
      varying vec4 vSun;
      flat varying vec4 vPuff[${PUFFS}];
      void main() {
        float seed = aLook.z * 6.2832;
        float a = aPlace.x + uTime * aLook.w;
        // The sky travels with the camera, but only half way: sailing moves the clouds against each other.
        vec3 c = vec3(cos(a) * aPlace.y - uCam.x * 0.5, aPlace.z, sin(a) * aPlace.y - uCam.z * 0.5);
        // Which side of the heap faces us: it turns by itself and as we pass it.
        float turn = atan(c.x, c.z) + seed + uTime * 0.012;
        float cs = cos(turn), sn = sin(turn);
        int first = int(aLook.x + 0.5) * ${PUFFS};
        for (int i = 0; i < ${PUFFS}; i++) {
          vec4 q = uPuffs[first + i];
          float f = float(i) * 2.4 + seed * 3.0;
          q.xyz += 0.05 * vec3(sin(uTime * 0.11 + f), 0.8 * sin(uTime * 0.14 + f * 1.7), sin(uTime * 0.09 + f * 2.3));
          q.w *= 1.0 + 0.13 * sin(uTime * 0.16 + f * 1.3);
          vPuff[i] = vec4(q.x * cs + q.z * sn, q.y, q.z * cs - q.x * sn, q.w);
        }
        vPos = position.xy * vec2(2.7, 1.75) + vec2(0.0, 0.58);
        vDir = vec4(c, aLook.y);
        vSun = vec4(mat3(viewMatrix) * uSun, aLook.z);
        vec4 mv = modelViewMatrix * vec4(c, 1.0);
        mv.xy += vPos * aPlace.w;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uStormK;
      uniform vec3 uStorm, uLit, uShade;
      varying vec2 vPos;
      varying vec4 vDir;
      varying vec4 vSun;
      flat varying vec4 vPuff[${PUFFS}];
      ${AIR_GLSL}
      // Written out per puff: Direct3D cannot index inputs in a loop. The nearest puff wins, with a soft seam.
      #define PUFF(P) c = P; d = (p - c.xy) / c.w; q = 1.0 - dot(d, d); \\
        if (q > 0.0) { bulge = sqrt(q); w = exp(8.0 * (c.z + c.w * bulge)) * q; N += vec3(d, bulge) * w; weight += w; body += q; }
      void main() {
        vec2 seed = vec2(vSun.w, vSun.w * 7.13);
        // Billows climb slowly through the cloud.
        vec2 rise = vec2(uTime * 0.0015, -uTime * 0.007);
        vec2 n1 = texture2D(uNoise, vPos * 0.22 + seed + rise).rg - 0.5;
        vec2 hp = vPos * 0.42 + seed * 5.0 + rise + n1 * 0.08;
        float head = texture2D(uNoise, hp).b;
        vec2 p = vPos + n1 * 0.12;
        p.y *= p.y < 0.0 ? 2.4 : 1.0; // flat underside
        vec3 N = vec3(0.0);
        float weight = 1e-4;
        float body = 0.0;
        vec4 c;
        vec2 d;
        float q, bulge, w;
        ${Array.from({ length: PUFFS }, (_, i) => `PUFF(vPuff[${i}])`).join('\n        ')}
        // The heads round off the outline too, and fine noise frays it.
        float edge = min(1.0, body * 5.0); // no noise where there is no cloud
        float shape = body * 1.25 + (head - 0.5) * 0.55 * edge;
        #ifdef FINE
          shape += (texture2D(uNoise, vPos * 0.9 + seed * 3.0 + rise * 2.0).r - 0.5) * 0.34 * edge;
        #endif
        float alpha = smoothstep(0.08, 0.62, shape);
        if (alpha < 0.004) discard;
        N /= weight;
        vec2 slope = vec2(texture2D(uNoise, hp + vec2(0.012, 0.0)).b, texture2D(uNoise, hp + vec2(0.0, 0.012)).b) - head;
        N.xy -= slope * 1.7;
        N = normalize(N + vec3(0.0, 0.0, 0.15));
        float sun = dot(N, normalize(vSun.xyz)) * 0.5 + 0.5;
        float lit = smoothstep(0.28, 0.9, sun) * (0.8 + 0.2 * smoothstep(0.1, 0.6, head)); // creases stay darker
        lit *= 0.62 + 0.38 * smoothstep(-0.1, 0.55, vPos.y + n1.g * 0.3); // the base lies in the cloud's own shade
        // Colours in display space, like the fog.
        // On the shaded side the open sky still shows the form: lighter on top and in front, darker in the creases.
        float sky = clamp(0.5 * N.y + 0.45 * N.z + 0.4 * (head - 0.4) + 0.25 * vPos.y, 0.0, 1.0);
        vec3 col = mix(mix(vec3(0.6, 0.69, 0.82), vec3(0.83, 0.89, 0.96), sky), vec3(0.92, 0.95, 0.98), smoothstep(0.0, 0.5, lit));
        col = mix(col, vec3(1.0, 0.99, 0.96), smoothstep(0.4, 0.95, lit));
        col *= mix(uShade, uLit, smoothstep(0.0, 0.75, lit)); // time of day
        col = mix(col, uStorm, uStormK * 0.8);
        // Thin edges glow when the sun stands behind them.
        float s = max(dot(normalize(vDir.xyz), airSun), 0.0);
        float thin = 1.0 - smoothstep(0.1, 1.1, body);
        col = mix(col, mix(airGlow.rgb, vec3(1.0), 0.2), min(1.0, (pow(s, 6.0) * 0.4 + pow(s, 14.0) * thin * 0.5) * airGlow.w));
        gl_FragColor = vec4(col, alpha * vDir.w);
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return {
    mesh,
    update(dt: number, cameraPos: Vector3, sky: Sky, storm: Color, stormK: number) {
      uniforms.uTime.value += dt;
      uniforms.uCam.value.copy(cameraPos);
      // The shader works in display space.
      uniforms.uLit.value.copy(sky.cloudLit).convertLinearToSRGB();
      uniforms.uShade.value.copy(sky.cloudShade).convertLinearToSRGB();
      uniforms.uStorm.value.copy(storm).convertLinearToSRGB();
      uniforms.uStormK.value = stormK;
    },
  };
}
