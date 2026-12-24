/**
 * Fewer draw calls. The models are built from many small meshes, which is nice to write and slow to draw. Once a
 * model is finished, `mergeStatic` bakes everything that never moves on its own into one mesh per material.
 *
 * Mark what must stay separate with `userData.live = true` (a sail that turns, a flag that waves): it is kept as a
 * node and merged by itself. A mesh with `userData.lamp` leaves an empty marker behind, so lamps can still be found.
 */
import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Object3D, type InstancedMesh, type Material, type MeshLambertMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Materials that look the same share a key. Shader-patched and baked ones are only ever the same as themselves. */
function materialKey(material: Material): string {
  const m = material as MeshLambertMaterial;
  if (Object.hasOwn(m, 'onBeforeCompile') || m.userData.baked) return m.uuid;
  return [
    m.type, m.color?.getHexString(), m.map?.uuid, m.vertexColors, m.side, m.flatShading, m.transparent, m.opacity, m.blending, m.depthWrite,
    m.depthTest, m.emissive?.getHexString(), m.emissiveIntensity, m.emissiveMap?.uuid, m.fog,
  ].join('|');
}

/** Every geometry gets an index, so indexed and plain ones can be merged with each other. */
function indexed(geo: BufferGeometry, start = 0, count = Infinity): BufferGeometry {
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) g.setAttribute(name, a.clone() as BufferAttribute);
  const total = geo.index ? geo.index.count : geo.attributes.position.count;
  const n = Math.min(count, total - start);
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = geo.index ? geo.index.getX(start + i) : start + i;
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

interface Bucket {
  material: Material;
  cast: boolean;
  receive: boolean;
  order: number;
  parts: BufferGeometry[];
}

export function mergeStatic(root: Object3D, { minShadow = 0 } = {}): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, Bucket>();
  const gone: Mesh[] = [];
  const live: Object3D[] = [];
  const lamps: Object3D[] = [];
  const m4 = new Matrix4();

  const visit = (o: Object3D) => {
    if (o !== root && o.userData.live) {
      live.push(o);
      return;
    }
    const mesh = o as Mesh;
    if (mesh.isMesh && o !== root && !(mesh as InstancedMesh).isInstancedMesh && mesh.visible) {
      m4.multiplyMatrices(toRoot, mesh.matrixWorld);
      if (m4.determinant() > 0) {
        const many = Array.isArray(mesh.material);
        const pieces = many ? mesh.geometry.groups.map((g) => ({ mat: (mesh.material as Material[])[g.materialIndex ?? 0], geo: indexed(mesh.geometry, g.start, g.count) })) : [{ mat: mesh.material as Material, geo: indexed(mesh.geometry) }];
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        const cast = mesh.castShadow && mesh.geometry.boundingSphere!.radius * m4.getMaxScaleOnAxis() >= minShadow;
        for (const { mat, geo } of pieces) {
          geo.applyMatrix4(m4);
          const layout = Object.entries(geo.attributes).map(([n, a]) => `${n}${a.itemSize}`).sort().join();
          const key = `${materialKey(mat)}#${layout}#${cast}#${mesh.receiveShadow}#${mesh.renderOrder}`;
          let b = buckets.get(key);
          if (!b) buckets.set(key, (b = { material: mat, cast, receive: mesh.receiveShadow, order: mesh.renderOrder, parts: [] }));
          b.parts.push(geo);
        }
        if (o.userData.lamp) {
          const mark = new Object3D();
          mark.position.setFromMatrixPosition(m4);
          mark.userData.lamp = o.userData.lamp;
          lamps.push(mark);
        }
        gone.push(mesh);
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(root);

  // Live parts below a mesh that goes away move up to the root, where they already are.
  for (const l of live) if (gone.some((g) => isBelow(l, g))) root.attach(l);
  for (const g of gone) g.parent?.remove(g);
  for (const b of buckets.values()) {
    const mesh = new Mesh(mergeGeometries(b.parts)!, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.renderOrder = b.order;
    root.add(mesh);
    for (const p of b.parts) p.dispose();
  }
  if (lamps.length) root.add(...lamps);
  for (const l of live) mergeStatic(l, { minShadow });
}

function isBelow(o: Object3D, ancestor: Object3D): boolean {
  for (let p = o.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}
