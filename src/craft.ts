/**
 * Building blocks for detailed props: lofted shapes, tubes and boards that carry their own UVs in metres and a colour
 * per vertex, so they can wear the textures baked in Blender (surfaces.ts). Everything of one material merges into
 * one draw call.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  LatheGeometry,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { dress, painted } from './surfaces';

export const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

type Shade = string | ((x: number, y: number, z: number) => string | Color);

/** Colour per vertex: one colour, or picked from the position. */
export function tint<T extends BufferGeometry>(geo: T, shade: Shade): T {
  const p = geo.attributes.position;
  const c = new Color();
  const out: number[] = [];
  if (typeof shade === 'string') c.set(shade);
  for (let i = 0; i < p.count; i++) {
    if (typeof shade !== 'string') c.set(shade(p.getX(i), p.getY(i), p.getZ(i)));
    out.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new Float32BufferAttribute(out, 3));
  return geo;
}

/** Multiplies and shifts the UVs. */
export function scaleUV<T extends BufferGeometry>(geo: T, u: number, v: number, du = 0, dv = 0): T {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u + du, uv.getY(i) * v + dv);
  return geo;
}

/** Surface through rows of points. `uv` and `color` get the row, the column and the point. */
export function loft(rows: Vector3[][], uv: (i: number, j: number, p: Vector3) => [number, number], color?: (i: number, j: number, p: Vector3) => string | Color): BufferGeometry {
  const n = rows[0].length;
  const pos: number[] = [];
  const tex: number[] = [];
  const idx: number[] = [];
  const col: number[] = [];
  const c = new Color();
  rows.forEach((row, i) =>
    row.forEach((p, j) => {
      pos.push(p.x, p.y, p.z);
      tex.push(...uv(i, j, p));
      if (color) c.set(color(i, j, p)), col.push(c.r, c.g, c.b);
      if (i && j) {
        const a = (i - 1) * n + j - 1;
        idx.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
      }
    }),
  );
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(tex, 2));
  if (color) geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth shading across the seam of a closed shape: the first and last column share their normals. */
export function closeSeam<T extends BufferGeometry>(geo: T, columns: number): T {
  const n = geo.attributes.normal;
  for (let a = 0; a < n.count; a += columns) {
    const b = a + columns - 1;
    const v = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
  return geo;
}

/** The same shape on the other side (x turned around), still facing outwards. */
export function mirrored(geo: BufferGeometry): BufferGeometry {
  const g = geo.clone();
  for (const a of [g.attributes.position, g.attributes.normal]) for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const k = idx.getX(i);
    idx.setX(i, idx.getX(i + 1));
    idx.setX(i + 1, k);
  }
  return g;
}

/** A horn or beak: a round section that follows the points and changes its radius from start to end. */
export function horn(points: Vector3[], radius: (s: number) => number, density: number, squash = 1, sides = 10): BufferGeometry {
  const curve = new CatmullRomCurve3(points);
  const N = 9;
  const frames = curve.computeFrenetFrames(N);
  const len = curve.getLength();
  const rows = Array.from({ length: N + 1 }, (_, i) => {
    const at = curve.getPointAt(i / N);
    const r = radius(i / N);
    return Array.from({ length: sides + 1 }, (_, j) => {
      const a = (j / sides) * Math.PI * 2;
      const p = at.clone().addScaledVector(frames.normals[i], Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r);
      p.x = at.x + (p.x - at.x) * squash;
      return p;
    });
  });
  return closeSeam(loft(rows, (i, j) => [(i / N) * len * density, (j / sides) * 0.5]), sides + 1);
}

/** Surface of revolution with UVs in metres: u around, v up. Repeat a height with a new radius for a hard edge. */
export function turned(profile: readonly (readonly [number, number])[], segments: number, density: number): BufferGeometry {
  const geo = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  const widest = Math.max(...profile.map(([r]) => r));
  const round = Math.max(1, Math.round(widest * Math.PI * 2 * density)); // whole tiles, so the seam closes
  for (let i = 0; i < p.count; i++) uv.setXY(i, uv.getX(i) * round, p.getY(i) * density);
  return geo;
}

/** Round pole or rope through points; v runs along it, `perMetre` tiles a metre. */
export function tube(points: Vector3[], r: number, perMetre: number, { sides = 8, steps = points.length * 4, around = 1, shift = 0 } = {}): BufferGeometry {
  const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.4);
  const geo = new TubeGeometry(curve, points.length === 2 ? 1 : steps, r, sides);
  const len = curve.getLength();
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * around, uv.getX(i) * len * perMetre + shift);
  return geo;
}

/** A tube with rounded ends. */
export function pole(points: Vector3[], r: number, perMetre: number, mat: Material, options: Parameters<typeof tube>[3] = {}): Mesh[] {
  const ends = [points[0], points[points.length - 1]].map((p) => {
    const m = new Mesh(scaleUV(new SphereGeometry(r, options.sides ?? 8, 5), 0.5, 0.08, 0, 0.2), mat);
    m.position.copy(p);
    return m;
  });
  return [new Mesh(tube(points, r, perMetre, options), mat), ...ends];
}

/** Box UVs for one board of a board texture (four a tile): the grain (u) runs along the longest side, seams stay off it. */
export function grained<T extends BufferGeometry>(geo: T, density: number, seed = 0): T {
  geo.computeBoundingBox();
  const min = geo.boundingBox!.min.toArray();
  const size = geo.boundingBox!.getSize(V(0, 0, 0)).toArray();
  const long = size.indexOf(Math.max(...size));
  const [a, b] = [0, 1, 2].filter((k) => k !== long);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)];
    const nor = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs);
    const across = nor[a] > nor[b] ? b : a;
    const t = (at[across] - min[across]) / size[across];
    uv.push((nor[long] > 0.7 ? at[a] : at[long]) * density + seed * 0.37, (Math.floor(seed) % 4) * 0.25 + 0.03 + t * 0.19);
  }
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return geo;
}

/** Round timber between two points, cut from one board of the texture. */
export function timber(a: Vector3, b: Vector3, r0: number, r1: number, mat: Material, color: Shade, seed = 0, sides = 8): Mesh {
  const len = a.distanceTo(b);
  const geo = new CylinderGeometry(r1, r0, len, sides);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const around = Math.abs(uv.getX(i) - 0.5) * 2;
    uv.setXY(i, p.getY(i) * 0.5 + seed * 0.37, (Math.floor(seed) % 4) * 0.25 + 0.03 + around * 0.19);
  }
  const m = new Mesh(tint(geo, color), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

export function board(w: number, h: number, d: number, mat: Material, color: Shade, density = 0.5, seed = 0): Mesh {
  return new Mesh(tint(grained(new BoxGeometry(w, h, d), density, seed), color), mat);
}

/** Rope wound around a joint. */
export function lashing(at: Vector3, r: number, length: number, axis: Vector3, mat: Material, color = '#a88e60'): Mesh {
  const turns: [number, number][] = [];
  const n = Math.max(3, Math.round(length / 0.045));
  for (let i = 0; i <= n * 2; i++) turns.push([r * (i % 2 ? 1.16 : 1), -length / 2 + (length * i) / (n * 2)]);
  const m = new Mesh(tint(turned(turns, 9, 1), color), mat);
  m.position.copy(at);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), axis.clone().normalize());
  return m;
}

/** A fin, flipper or fluke: an airfoil lofted from root to tip along +x. `edge(s)` gives [front z, back z, y] at span s. */
export function fin(span: number, thick: number, edge: (s: number) => [number, number, number], density: number, rows = 12): BufferGeometry {
  const M = 14;
  const lines: Vector3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const s = i / rows;
    const [front, back, y] = edge(s);
    const line: Vector3[] = [];
    for (let j = 0; j <= M; j++) {
      const a = (j / M) * Math.PI * 2;
      const c = 0.5 - 0.5 * Math.cos(a);
      const t = -Math.sin(a) * (1 - 0.45 * c) * thick * Math.sqrt(Math.max(0, 1 - s ** 3)) * Math.min(1, (back - front) * 1.6);
      line.push(V(s * span, y + t, front + (back - front) * c));
    }
    lines.push(line);
  }
  return loft(lines, (_i, _j, p) => [p.x * density, p.z * density]);
}

// ---------------------------------------------------------------- shared materials (all take a colour per vertex, except bamboo and iron)

const once = <T>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

/** Painted boards: where the paint has gone the bare wood shows, whatever the colour. */
export const paintedWood = once(() => painted(dress(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 'paintwood', { relief: 0.9 }), 0.05, 0.16));
export const bamboo = once(() => dress(new MeshLambertMaterial({ color: '#d2b36c' }), 'bamboo', { relief: 0.9 }));
export const iron = once(() => dress(new MeshLambertMaterial({ color: '#4a4c50' }), 'iron', { relief: 0.9 }));
export const linen = once(() => dress(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 'sailcloth', { relief: 0.7 }));
export const hide = once(() => dress(new MeshLambertMaterial({ vertexColors: true }), 'whaleskin', { relief: 1 }));

/** Planks that spent years in salt water: the brown is washed out of them. */
export const driftwood = once(() => {
  const mat = dress(new MeshLambertMaterial({ vertexColors: true }), 'planks', { relief: 1.2 });
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.4, 0.45, 0.15))), diffuseColor.rgb, 0.4) * 2.3;`,
    );
  };
  mat.customProgramCacheKey = () => 'driftwood';
  return mat;
});

/** Iron hoop: a flat band around the y axis. */
export function hoop(r: number, y: number, width: number, thick = 0.018, segments = 28): BufferGeometry {
  const h = width / 2;
  return turned([[r, y - h], [r + thick, y - h * 0.8], [r + thick, y + h * 0.8], [r, y + h]], segments, 0.8);
}

export const cylinder = (r0: number, r1: number, h: number, sides = 12) => scaleUV(new CylinderGeometry(r1, r0, h, sides), Math.max(1, Math.round(r0 * 4)), h * 0.6);
