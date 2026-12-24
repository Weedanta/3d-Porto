/**
 * One pool of soft round particles for everything that puffs, sprays or sparkles: cannon smoke, splashes, the whale's
 * breath, incense, splinters. A single draw call; the maths runs on the CPU only for particles that are alive.
 */
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, ShaderMaterial, UniformsLib, UniformsUtils } from 'three';
import { AIR_UNIFORMS } from './air';
import { QUALITY } from './quality';

export interface Puff {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** Seconds. */
  life: number;
  /** Diameter in metres, and how much it grows per second. */
  size: number;
  grow?: number;
  /** Metres per second², downwards. */
  gravity?: number;
  /** Speed lost per second (0 = none). */
  drag?: number;
  color: Color;
  alpha?: number;
  /** Shines by itself instead of taking the daylight. */
  glow?: boolean;
}

export function createParticles(max = QUALITY.lite ? 260 : 700) {
  const pos = new Float32Array(max * 3);
  const vel = new Float32Array(max * 3);
  const look = new Float32Array(max * 4);
  const size = new Float32Array(max);
  const state = Array.from({ length: max }, () => ({ age: 0, life: 0, size: 0, grow: 0, gravity: 0, drag: 0, alpha: 0, glow: false, r: 0, g: 0, b: 0 }));
  const geo = new BufferGeometry();
  const attr = (name: string, a: Float32Array, n: number) => {
    const b = new BufferAttribute(a, n).setUsage(DynamicDrawUsage);
    geo.setAttribute(name, b);
    return b;
  };
  const aPos = attr('position', pos, 3);
  const aLook = attr('aLook', look, 4);
  const aSize = attr('aSize', size, 1);
  const uniforms = { ...UniformsUtils.clone(UniformsLib.fog), ...AIR_UNIFORMS, uScale: { value: 1 } };
  const points = new Points(
    geo,
    new ShaderMaterial({
      uniforms,
      fog: true,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aLook;
        attribute float aSize;
        uniform float uScale;
        varying vec4 vLook;
        #include <fog_pars_vertex>
        void main() {
          vLook = aLook;
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(uScale * aSize / -mvPosition.z, 1.0, 320.0);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vLook;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float a = 1.0 - smoothstep(0.25, 1.0, length(p));
          if (a * vLook.a < 0.004) discard;
          gl_FragColor = vec4(vLook.rgb * (1.0 - 0.14 * p.y), a * vLook.a);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 7;
  let next = 0;
  let alive = 0;

  return {
    points,
    spawn(p: Puff) {
      const i = next;
      next = (next + 1) % max;
      pos.set([p.x, p.y, p.z], i * 3);
      vel.set([p.vx ?? 0, p.vy ?? 0, p.vz ?? 0], i * 3);
      Object.assign(state[i], {
        age: 0, life: p.life, size: p.size, grow: p.grow ?? 0, gravity: p.gravity ?? 0, drag: p.drag ?? 0, alpha: p.alpha ?? 1, glow: !!p.glow,
        r: p.color.r, g: p.color.g, b: p.color.b,
      });
    },
    /** `light` is the colour of the daylight, `scale` the height of the picture in pixels over tan(fov / 2). */
    update(dt: number, light: Color, scale: number) {
      uniforms.uScale.value = scale;
      const before = alive;
      alive = 0;
      for (let i = 0; i < max; i++) {
        const s = state[i];
        if (s.life <= 0) continue;
        s.age += dt;
        if (s.age >= s.life) {
          s.life = 0;
          look[i * 4 + 3] = 0;
          size[i] = 0;
          continue;
        }
        alive++;
        const k = Math.exp(-s.drag * dt);
        const j = i * 3;
        vel[j] *= k;
        vel[j + 1] = vel[j + 1] * k - s.gravity * dt;
        vel[j + 2] *= k;
        for (let a = 0; a < 3; a++) pos[j + a] += vel[j + a] * dt;
        const t = s.age / s.life;
        size[i] = s.size + s.grow * s.age;
        look[i * 4] = s.glow ? s.r : s.r * light.r;
        look[i * 4 + 1] = s.glow ? s.g : s.g * light.g;
        look[i * 4 + 2] = s.glow ? s.b : s.b * light.b;
        look[i * 4 + 3] = s.alpha * Math.min(1, t * 12) * (1 - t) ** 1.4;
      }
      points.visible = alive > 0;
      if (alive || before) aPos.needsUpdate = aLook.needsUpdate = aSize.needsUpdate = true;
    },
  };
}
export type Particles = ReturnType<typeof createParticles>;

const FOAM = new Color('#f2fbfb');

/** Column of water thrown up by something heavy. */
export function splashAt(p: Particles, x: number, y: number, z: number, power = 1) {
  const n = Math.round((QUALITY.lite ? 12 : 26) * power);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const out = Math.random() ** 1.5 * 2.4 * power;
    p.spawn({
      x: x + Math.cos(a) * 0.2, y: y + 0.1, z: z + Math.sin(a) * 0.2,
      vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: (3.5 + Math.random() * 5.5) * Math.sqrt(power),
      life: 0.8 + Math.random() * 0.6, size: 0.22 + Math.random() * 0.5, grow: 0.7, gravity: 10.5, drag: 0.4, color: FOAM, alpha: 0.8,
    });
  }
}
