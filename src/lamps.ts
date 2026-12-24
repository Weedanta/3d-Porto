/**
 * Lights of the night: every lantern, torch, window and light buoy gets a soft glow (one instanced draw call), the
 * nearest ones are mirrored in the sea, and two real lights warm up what is around the ship and the closest torch.
 * Fireflies rise from the islands after dark.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';
import { rng } from './layout';
import { QUALITY } from './quality';

/** Put on a mesh as `userData.lamp`. */
export interface LampSpec {
  color: string;
  /** Radius of the glow in metres. */
  size: number;
  /** Brightness, 1 = a lantern. */
  power: number;
}

interface Lamp {
  at: Vector3;
  node: Object3D | null;
  color: Color;
  size: number;
  power: number;
  /** Seconds between flashes of a light buoy; 0 burns steadily (with a flicker). */
  flash: number;
  seed: number;
  now: number;
  dist: number;
  strong: boolean;
}

const MAX = 128;

export function createLamps() {
  const list: Lamp[] = [];
  const plane = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.attributes.position);
  const place = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage);
  const tint = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage);
  geo.setAttribute('aPlace', place);
  geo.setAttribute('aTint', tint);
  geo.instanceCount = 0;
  const glow = new Mesh(
    geo,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace;
        attribute vec3 aTint;
        varying vec2 vP;
        varying vec3 vTint;
        void main() {
          vP = position.xy * 2.0;
          vec4 mv = viewMatrix * vec4(aPlace.xyz, 1.0);
          float d = -mv.z;
          vTint = aTint * exp(-d * 0.007);
          // Far lights stay visible as points; the glow leans towards the eye so walls do not cut it.
          mv.xy += position.xy * aPlace.w * (1.0 + d * 0.006);
          mv.xyz *= 1.0 - min(0.6, 0.5 / d);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        varying vec3 vTint;
        void main() {
          float r = length(vP);
          if (r > 1.0) discard;
          float a = pow(1.0 - r, 2.6) * 0.55 + exp(-r * r * 90.0) * 0.9;
          gl_FragColor = vec4(vTint * a, 1.0);
        }`,
    }),
  );
  glow.frustumCulled = false;
  glow.renderOrder = 6;
  const group = new Group();
  group.add(glow);
  // Real lights cost every material a little, so there are only two, and none in the light version.
  const ship = QUALITY.lite ? null : new PointLight('#ffb765', 0, 17, 1.6);
  const shore = QUALITY.lite ? null : new PointLight('#ffa14d', 0, 24, 1.5);
  if (ship && shore) group.add(ship, shore);
  for (const l of [ship, shore]) l?.layers.enableAll();
  let shoreLamp: Lamp | null = null;
  let shoreK = 0;

  const add = (at: Vector3, spec: LampSpec, node: Object3D | null = null, flash = 0) => {
    if (list.length >= MAX) return null;
    const lamp: Lamp = { at, node, color: new Color(spec.color), size: spec.size, power: spec.power, flash, seed: list.length * 1.37, now: 0, dist: 0, strong: !node && !flash && spec.power >= 1 };
    list.push(lamp);
    return lamp;
  };

  return {
    group,
    add,
    /** Finds the lamps of a finished model. `moving` ones are followed every frame. */
    collect(root: Object3D, moving = false) {
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        const spec = o.userData.lamp as LampSpec | undefined;
        if (spec) add(o.getWorldPosition(new Vector3()), spec, moving ? o : null);
      });
    },
    /** `reach` is how far the intro ring has come: lamps outside it are still off. */
    update(t: number, night: number, eye: Vector3, sea: { uLamps: { value: Float32Array }; uLampColors: { value: Float32Array } }, lantern: Vector3, seen: (x: number, z: number) => boolean) {
      const on = night > 0.02;
      glow.visible = on;
      if (ship && shore) {
        ship.position.copy(lantern);
        ship.intensity = on ? night * 13 * (0.94 + 0.06 * Math.sin(t * 9.1) * Math.sin(t * 5.3)) : 0;
        if (!on) shore.intensity = 0;
      }
      if (!on) return;
      let nearest: Lamp | null = null;
      list.forEach((l, i) => {
        if (l.node) l.node.getWorldPosition(l.at);
        const beat = l.flash ? 0.12 + 0.88 * Math.max(0, Math.sin(((t + l.seed) / l.flash) * Math.PI * 2)) ** 3 : 0.9 + 0.1 * Math.sin(t * 8 + l.seed * 7) * Math.sin(t * 5.1 + l.seed);
        l.now = seen(l.at.x, l.at.z) || l.node ? l.power * beat : 0;
        l.dist = (l.at.x - eye.x) ** 2 + (l.at.z - eye.z) ** 2;
        if (l.strong && (!nearest || l.dist < nearest.dist)) nearest = l;
        place.setXYZW(i, l.at.x, l.at.y, l.at.z, l.size * 2);
        const k = l.now * night;
        tint.setXYZ(i, l.color.r * k, l.color.g * k, l.color.b * k);
      });
      geo.instanceCount = list.length;
      place.needsUpdate = tint.needsUpdate = true;
      if (shore) {
        // Fades out, jumps to the new closest torch, fades in.
        shoreK = Math.max(0, Math.min(1, shoreK + (shoreLamp === nearest ? 0.03 : -0.05)));
        if (shoreK === 0) shoreLamp = nearest;
        if (shoreLamp) shore.position.copy((shoreLamp as Lamp).at).y += 0.5;
        shore.intensity = night * 34 * shoreK * ((shoreLamp as Lamp | null)?.now ?? 0);
      }
      const n = sea.uLamps.value.length / 4;
      const near = [...list].sort((a, b) => a.dist - b.dist);
      for (let i = 0; i < n; i++) {
        const l = near[i];
        if (!l) {
          sea.uLamps.value[i * 4 + 3] = 0;
          continue;
        }
        sea.uLamps.value.set([l.at.x, Math.max(0.6, l.at.y), l.at.z, l.now * (1 - Math.min(1, l.dist / 9000))], i * 4);
        l.color.toArray(sea.uLampColors.value, i * 3);
      }
    },
  };
}

/** A few glowing dots wandering over each island. */
export function createFireflies(places: readonly { x: number; z: number; r: number; y: number }[]) {
  const rand = rng(616);
  const per = QUALITY.lite ? 9 : 22;
  const home: number[] = [];
  const seed: number[] = [];
  for (const p of places)
    for (let i = 0; i < per; i++) {
      const a = rand() * Math.PI * 2;
      const d = p.r * (0.2 + 0.75 * Math.sqrt(rand()));
      home.push(p.x + Math.cos(a) * d, p.y * (1 - 0.6 * (d / p.r)) + 0.5 + rand() * 1.8, p.z + Math.sin(a) * d);
      seed.push(rand());
    }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(home, 3));
  geo.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
  const uniforms = { uTime: { value: 0 }, uNight: { value: 0 }, uScale: { value: 1 } };
  const points = new Points(
    geo,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime, uNight, uScale;
        varying float vA;
        void main() {
          float s = aSeed * 6.2832;
          float t = uTime * (0.35 + 0.3 * aSeed) + s * 9.0;
          vec3 p = position + vec3(sin(t) + 0.6 * sin(t * 1.7 + s), 0.5 * sin(t * 1.3 + s * 3.0), cos(t * 0.9) + 0.6 * cos(t * 2.1 + s)) * 0.9;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float pulse = smoothstep(0.1, 0.9, sin(uTime * (1.1 + aSeed) + s * 5.0) * 0.5 + 0.5);
          vA = pulse * uNight * (1.0 - smoothstep(45.0, 90.0, -mv.z));
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * 0.34 / -mv.z, 2.0, 26.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - r), 2.0) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.85, 1.0, 0.35) * a, 1.0);
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 6;
  return {
    points,
    /** `scale` is the height of the picture in pixels over tan(fov / 2). */
    update(t: number, night: number, scale: number) {
      const k = Math.max(0, (night - 0.5) * 2);
      points.visible = k > 0;
      uniforms.uTime.value = t;
      uniforms.uNight.value = k;
      uniforms.uScale.value = scale;
    },
  };
}
