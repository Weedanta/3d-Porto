/**
 * Places and things that no mission points at: a sea temple, a wreck, a fishing fleet, a whale, drifting bottles and
 * the barrels to shoot at. Everything is procedural; still parts are merged, repeated ones are instanced.
 * The boats, bottles and the whale themselves are modelled in seacraft.ts.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshPhongMaterial,
  Object3D,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { board, closeSeam, driftwood, grained, hoop, iron, linen, loft, paintedWood, scaleUV, timber, tint, V } from './craft';
import { BOTTLE_SPOTS, JUKUNG_BOATS, PLACES, PURA_SHAPE, rng, WRECK_PARTS } from './layout';
import { mergeStatic } from './merge';
import { splashAt, type Particles } from './particles';
import { QUALITY } from './quality';
import type { BlobCollider, CircleCollider } from './sim';
import { bottleParts, jukungModel, whaleModel } from './seacraft';
import { dress } from './surfaces';
import type { WaveSample } from './water';
import { brickMaterial, islandMesh, IslandSurface, lit, materials, rockGeometry, shadows, SMALL_SHADOWS, noise2, stoneMaterial, tedung, texturize, thatchRoof, torch } from './world';

type Sea = (x: number, z: number) => WaveSample;

export const PURA_COLLIDER: BlobCollider = { x: PLACES.pura.x, z: PLACES.pura.z, radii: PURA_SHAPE };
export const WRECK_COLLIDERS: CircleCollider[] = WRECK_PARTS.map((p) => ({ x: PLACES.wreck.x + p.x, z: PLACES.wreck.z + p.z, r: p.r }));
export const JUKUNG_COLLIDERS: CircleCollider[] = JUKUNG_BOATS.map((b) => ({ x: PLACES.jukung.x + b.x, z: PLACES.jukung.z + b.z, r: 1.7 }));

// ---------------------------------------------------------------- Pura Segara

/** Black, grey and white checkered cloth (poleng) that wraps holy things in Bali, woven thread by thread. */
function polengMaterial() {
  const N = 256;
  const c = Object.assign(document.createElement('canvas'), { width: N, height: N });
  const g = c.getContext('2d')!;
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const cx = (x >> 5) & 1;
      const cy = (y >> 5) & 1;
      const base = cx && cy ? 30 : cx || cy ? 118 : 232; // where dark threads cross dark ones it is black
      const thread = (x + y) & 2 ? 1 : 0.84;
      const wear = 0.86 + 0.28 * noise2((x / N) * 9, (y / N) * 9, 5, 9);
      const v = Math.min(255, (base + 8) * thread * wear);
      const k = (y * N + x) * 4;
      img.data[k] = v;
      img.data[k + 1] = v * 0.975;
      img.data[k + 2] = v * 0.93;
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  const mat = new MeshLambertMaterial({ map: t, side: DoubleSide });
  mat.userData.baked = 'poleng'; // keeps its own UVs
  return mat;
}

/** Cloth tied around a square pillar: pleats that open towards the hem. */
function wrapCloth(half: number, height: number) {
  const N = 72;
  const rows = Array.from({ length: 6 }, (_, i) => {
    const k = i / 5;
    return Array.from({ length: N + 1 }, (_, j) => {
      const a = (j / N) * Math.PI * 2;
      const box = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.86;
      const r = half * box * (1.03 + 0.1 * (1 - k)) + (0.006 + 0.028 * (1 - k)) * Math.sin(j * 1.396);
      return V(-Math.cos(a) * r, (k - 0.5) * height + 0.012 * (1 - k) * Math.sin(j * 0.7), Math.sin(a) * r);
    });
  });
  return closeSeam(loft(rows, (i, j) => [(j / N) * 5, (i / 5) * height * 2]), N + 1);
}

/** Roofs of black sugar-palm fibre: the thatch without its yellow. */
function ijukMaterial() {
  const mat = dress(new MeshLambertMaterial({ color: '#3a3533', flatShading: true }), 'thatch', { relief: 1.5 });
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      #ifdef USE_MAP
        diffuseColor.rgb = pow(vec3(dot(diffuseColor.rgb, vec3(0.45, 0.45, 0.1))), vec3(1.5)) * vec3(0.52, 0.47, 0.45);
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => 'ijuk';
  return mat;
}

/** Sea temple on its own rock: a split gate at the landing, a meru with five black roofs, shrines and parasols. */
function createPura() {
  const m = materials();
  // texturize() moves a material's colour into the vertices, so parts that go through it need their own copies.
  const lacquer = paintedWood();
  const carved = dress(new MeshLambertMaterial({ color: '#b9ae98' }), 'carving', { relief: 1 });
  const goldLeaf = dress(new MeshLambertMaterial({ color: '#d9a02c', emissive: '#3a2404' }), 'carving', { relief: 1.3, tint: '#ffb52e' });
  const g = new Group();
  g.position.set(PLACES.pura.x, 0, PLACES.pura.z);
  const surface = new IslandSurface(PLACES.pura, { height: 4.4, rocky: true, palms: 0, bushes: 0, tufts: 0, keepOut: 0 }, 909, PURA_SHAPE);
  g.add(islandMesh(surface));
  const ground = (x: number, z: number) => surface.height(x, z);
  const brick = brickMaterial();
  const stone = stoneMaterial();
  const ijuk = ijukMaterial();
  const box = (w: number, h: number, d: number, mat: MeshLambertMaterial, x: number, y: number, z: number) => {
    const b = new Mesh(new BoxGeometry(w, h, d), mat);
    b.position.set(x, y + h / 2, z);
    return b;
  };
  /** A block with a carved relief around it, `n` ornaments a side. */
  const relief = (w: number, h: number, d: number, n: number, x: number, y: number, z: number, mat = carved) => {
    const b = box(w, h, d, mat, x, y, z);
    scaleUV(b.geometry, n, 1);
    return b;
  };
  const wood = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, seed = 0) => {
    const b = board(w, h, d, lacquer, color, 0.6, seed);
    b.position.set(x, y + h / 2, z);
    return b;
  };

  const building = new Group();
  // Terrace, founded in the rock.
  const top = Math.max(ground(0, 0), ground(1.8, 0), ground(-1.8, 0), ground(0, 1.8), ground(0, -1.8)) + 0.15;
  building.add(box(5.2, 3, 5.2, stone, 0, top - 3, 0), box(4.8, 0.25, 4.8, brick, 0, top, 0));
  const deck = top + 0.25;
  // Meru: stone foot, brick shrine, gilded doors.
  const mz = -0.9;
  building.add(box(2.3, 0.35, 2.3, stone, 0, deck, mz), relief(1.9, 0.5, 1.9, 3, 0, deck + 0.35, mz), box(2.1, 0.14, 2.1, stone, 0, deck + 0.85, mz));
  const hall = deck + 0.99;
  building.add(box(1.25, 1.15, 1.25, brick, 0, hall, mz), relief(0.27, 0.9, 0.1, 1, -0.15, hall + 0.06, mz + 0.64, goldLeaf), relief(0.27, 0.9, 0.1, 1, 0.15, hall + 0.06, mz + 0.64, goldLeaf));
  // Door frame, and a frieze under the roof.
  building.add(wood(0.09, 1.02, 0.17, '#a8352a', -0.34, hall, mz + 0.64, 1), wood(0.09, 1.02, 0.17, '#a8352a', 0.34, hall, mz + 0.64, 2), wood(0.88, 0.1, 0.2, '#a8352a', 0, hall + 1.0, mz + 0.64, 3), relief(1.32, 0.2, 1.32, 5, 0, hall + 0.96, mz));
  for (const [x, z] of [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]]) building.add(timber(V(x, hall, mz + z), V(x * 0.96, hall + 1.3, mz + z * 0.96), 0.075, 0.06, lacquer, '#a8352a', x + z + 3, 10), relief(0.26, 0.2, 0.26, 1, x, hall, mz + z));
  const meru = new Group();
  let y = hall + 1.2;
  for (let i = 0; i < 5; i++) {
    const r = 1.62 * 0.8 ** i;
    const h = r * 0.82;
    const roof = new Mesh(thatchRoof(r, h), ijuk);
    roof.position.set(0, y, mz);
    meru.add(roof);
    if (i < 4) {
      meru.add(wood(r * 0.5, h * 0.62, r * 0.5, '#8e2c22', 0, y + h * 0.5, mz, i));
      // Gilt rafters' ends along the eaves of the next roof.
      meru.add(wood(r * 1.5, 0.05, r * 1.5, '#c98a2a', 0, y + h * 0.88, mz, i + 1));
    }
    y += h * 0.92;
  }
  const spire = new Mesh(new ConeGeometry(0.11, 0.7, 8), m.gilt);
  spire.position.set(0, y + 0.2, mz);
  meru.add(spire);
  // Two small shrines wrapped in poleng cloth.
  const poleng = polengMaterial();
  for (const x of [-1.75, 1.75]) {
    building.add(box(0.62, 0.9, 0.62, stone, x, deck, 0.7), box(0.78, 0.1, 0.78, stone, x, deck + 0.9, 0.7), box(0.42, 0.42, 0.42, brick, x, deck + 1, 0.7));
    const wrap = new Mesh(wrapCloth(0.325, 0.52), poleng);
    wrap.position.set(x, deck + 0.55, 0.7);
    const sash = new Mesh(scaleUV(wrapCloth(0.335, 0.09), 1, 1), linen());
    tint(sash.geometry, '#e2ae38');
    sash.position.set(x, deck + 0.77, 0.7);
    building.add(wrap, sash);
    const hat = new Mesh(thatchRoof(0.42, 0.5), ijuk);
    hat.position.set(x, deck + 1.45, 0.7);
    meru.add(hat);
  }
  // Split gate on the side that looks at the middle of the map (local +z after the turn below).
  for (const s of [-1, 1]) {
    let gy = deck - 0.25;
    for (const [w, h, b] of [[0.95, 0.5, 0], [0.8, 0.8, 1], [0.92, 0.12, 0], [0.62, 0.6, 2], [0.74, 0.1, 0], [0.42, 0.5, 1], [0.2, 0.4, 0]] as const) {
      building.add(b === 2 ? relief(w, h, w * 0.9, 1, s * (0.42 + w / 2), gy, 2.25) : box(w, h, w * 0.9, b ? brick : stone, s * (0.42 + w / 2), gy, 2.25));
      gy += h;
    }
  }
  // Steps down to the water.
  for (let i = 0; i < 9; i++) {
    const z = 2.85 + i * 0.52;
    building.add(box(1.3, 1.6, 0.56, stone, 0, deck - 0.3 - i * 0.36 - 1.6, z));
  }
  texturize(building, 1, 0.2, 31);
  building.add(meru);
  const live = [tedung(-2.2, 1.6, '#f3b92b', '#b3261e'), tedung(2.2, 1.6, '#fbf4e2', '#e0a52c')];
  for (const t of live) {
    t.position.y = deck;
    t.userData.live = true;
    building.add(t);
  }
  for (const [x, z] of [[-1.05, 2.9], [1.05, 2.9], [-2.2, -2.2], [2.2, -2.2]]) building.add(torch(x, z > 2 ? deck - 0.9 : deck, z, z > 2 ? 2 : 1.5));
  shadows(building, true, true);
  building.rotation.y = Math.atan2(-PLACES.pura.x, -PLACES.pura.z); // the gate faces the middle of the map
  g.add(building);
  // Boulders at the foot of the rock.
  const rand = rng(77);
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const r = surface.radius(a) * (0.86 + rand() * 0.16);
    const rock = new Mesh(rockGeometry(40 + (i % 3), 3), m.rock);
    rock.position.set(Math.cos(a) * r, -0.1, Math.sin(a) * r);
    rock.scale.setScalar(0.7 + rand() * 1.1);
    rock.rotation.y = rand() * 6;
    g.add(shadows(rock, true, true));
  }
  mergeStatic(g, SMALL_SHADOWS);
  g.updateMatrixWorld(true);
  const incense = building.localToWorld(V(0, deck + 0.5, 1.2));
  return { group: g, live, incense, peak: y };
}

// ---------------------------------------------------------------- the wreck

/** Board with ragged ends. */
function brokenBoard(w: number, h: number, d: number, color: string, seed: number, rand: () => number) {
  const geo = grained(new BoxGeometry(w, h, d, 6, 3, 1), 0.5, seed);
  const p = geo.attributes.position;
  const ends = [0, 1, 2, 3].map(() => [rand() * 0.22, rand() * 0.22]);
  const across = h > d;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const k = across ? Math.round((p.getY(i) / h + 0.5) * 3) : p.getZ(i) > 0 ? 2 : 0;
    if (Math.abs(x) > w / 2 - 0.01) p.setX(i, x - Math.sign(x) * ends[k][x > 0 ? 0 : 1]);
  }
  return new Mesh(tint(geo, color), driftwood());
}

/** Whatever the sea reaches turns dark and green. Call it once the wreck lies as it will. */
function soak(ship: Group) {
  ship.updateMatrixWorld(true);
  const at = V(0, 0, 0);
  const slime = new Color('#2f3d26');
  const c = new Color();
  ship.traverse((o) => {
    const mesh = o as Mesh;
    const color = mesh.geometry?.attributes.color;
    if (!color) return;
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      at.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      const wet = Math.min(1, Math.max(0, (0.7 - at.y + 0.9 * (noise2(at.x * 1.3 + 40, at.z * 1.3 + at.y + 40, 3) - 0.5)) / 0.9));
      c.fromBufferAttribute(color, i).lerp(slime, wet * 0.7);
      color.setXYZ(i, c.r, c.g, c.b);
    }
  });
}

function createWreck() {
  const m = materials();
  const g = new Group();
  g.position.set(PLACES.wreck.x, 0, PLACES.wreck.z);
  const old = driftwood();
  const metal = iron();
  // Bleached, grey and nearly black timber, side by side.
  const TONES = ['#d8c9b2', '#b9ab98', '#a08f7c', '#8b7a68'];
  const ship = new Group();
  const L = 5.6;
  const half = (s: number) => 2.05 * Math.sqrt(Math.max(0, 1 - (s / 6.3) ** 2)) + 0.1;
  const rand = rng(1717);
  /** Point on the hull: `s` along the ship, `a` around it (0 = left rim, π/2 = keel). */
  const at = (s: number, a: number) => V(s, 2.1 - Math.sin(a) * 2.5 + (Math.abs(s) / L) ** 2.5 * 0.9, -Math.cos(a) * half(s));
  const tone = () => TONES[Math.floor(rand() * TONES.length)];
  ship.add(timber(at(-L, Math.PI / 2), at(L, Math.PI / 2), 0.22, 0.2, old, TONES[3], 1, 10));
  const ribs = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
  for (const s of ribs) {
    // Ribs broken off at different heights, more on the side the sea hits.
    const from = 0.02 + rand() * 0.25;
    const to = Math.PI - (0.1 + rand() * (s > 1 ? 0.9 : 0.35));
    const N = 9;
    for (let i = 0; i < N; i++) {
      const a0 = from + ((to - from) * i) / N;
      const a1 = from + ((to - from) * (i + 1.08)) / N;
      {
        // The broken ends are thinner, and splintered.
        const end = i === 0 || i === N - 1;
        const a = at(s, i === 0 ? a1 : a0);
        ship.add(timber(a, at(s, i === 0 ? a0 : a1), 0.15, end ? 0.1 : 0.15, old, TONES[(i + Math.round(s) + 8) % 3 ? 1 : 2], i + s + 6, 8));
        if (end) {
          const tip = at(s, i === 0 ? a0 : a1);
          for (let k = 0; k < 3; k++) {
            const off = V((rand() - 0.5) * 0.13, 0, (rand() - 0.5) * 0.13);
            ship.add(timber(tip.clone().add(off).lerp(a, 0.12), tip.clone().add(off).lerp(a, -0.05 - rand() * 0.2), 0.055, 0.012, old, TONES[k], k + i, 5));
          }
        }
      }
    }
  }
  // Planks that still hold on.
  for (let row = 0; row < 7; row++) {
    const a = 0.34 + row * 0.17;
    for (let k = 0; k < ribs.length - 1; k++) {
      if (rand() < 0.16 + (row < 2 ? 0.3 : 0)) continue;
      const p = at(ribs[k] - 0.05, a);
      const q = at(ribs[k + 1] + 0.05, a);
      const plank = brokenBoard(p.distanceTo(q), 0.36 + rand() * 0.05, 0.075, tone(), k + row * 3, rand);
      plank.position.copy(p).add(q).multiplyScalar(0.5);
      plank.lookAt(plank.position.clone().add(V(0, -Math.sin(a) * 0.9, -Math.cos(a))));
      plank.rotateZ((rand() - 0.5) * 0.12);
      plank.rotateY((rand() - 0.5) * 0.09);
      ship.add(plank);
    }
  }
  // Deck stump, fallen mast, bowsprit.
  for (let i = 0; i < 6; i++) {
    const plank = brokenBoard(2.6 + rand(), 0.08, 0.34, tone(), i, rand);
    plank.position.set(-3 + rand() * 0.4, 1.05, -1 + i * 0.4);
    plank.rotation.y = (rand() - 0.5) * 0.12;
    ship.add(plank);
  }
  ship.add(timber(V(0.6, 0, 0), V(0.88, 3.4, 0.19), 0.21, 0.17, old, TONES[1], 1, 12), timber(V(0.87, 3.3, 0.18), V(0.96, 3.95, 0.3), 0.15, 0.03, old, TONES[0], 2, 6), timber(V(1.2, 3.1, 0.3), V(3.6, 0.3, 5.4), 0.18, 0.12, old, TONES[0], 3, 12), timber(at(L, 0.6).setZ(0), V(L + 2.7, 4.1, 0), 0.15, 0.07, old, TONES[2], 2, 10));
  for (const y of [0.9, 1.9, 2.9]) {
    const band = new Mesh(hoop(0.195 - y * 0.008, 0, 0.1, 0.02, 14), metal);
    band.position.set(0.6 + y * 0.082, y, y * 0.055);
    ship.add(band);
  }
  // A strip of sail still on the fallen yard.
  {
    const COLS = 26;
    const rows = Array.from({ length: 8 }, (_, i) =>
      Array.from({ length: COLS + 1 }, (_, j) => {
        const u = j / COLS;
        const tear = 0.45 + 1.0 * noise2(u * 6 + 2, 3, 15) + 0.35 * Math.abs(Math.sin(j * 2.3));
        const drop = (i / 7) * tear;
        const sway = Math.sin(u * 14 + i * 0.5) * 0.09 * (i / 7);
        const p = V(1.4, 2.8, 0.7).lerp(V(3.3, 0.7, 4.7), u);
        return V(p.x + 0.1 * (i / 7) + sway, p.y - drop - 0.1, p.z - 0.12 * (i / 7) + sway * 0.4);
      }),
    );
    ship.add(new Mesh(loft(rows, (i, j) => [j * 0.09, i * 0.09], (i) => (i > 5 ? '#b5a98e' : '#e6dcc2')), linen()));
  }
  // The chest nobody came back for.
  const chest = new Group();
  for (let i = 0; i < 3; i++)
    for (const [w, d, x, z] of [[0.95, 0.05, 0, 0.29], [0.95, 0.05, 0, -0.29], [0.05, 0.54, 0.45, 0], [0.05, 0.54, -0.45, 0]]) {
      const b = board(w, 0.165, d, old, '#a5683c', 0.7, i + x * 4 + z * 7 + 8);
      b.position.set(x, 0.085 + i * 0.167, z);
      chest.add(b);
    }
  // Lid thrown back: staves over an arch, with the same iron straps.
  const lid = new Group();
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI;
    const b = board(0.95, 0.045, 0.165, old, '#b0713f', 0.7, i);
    b.position.set(0, Math.sin(a) * 0.29, Math.cos(a) * 0.29);
    b.rotation.x = Math.PI / 2 - a;
    lid.add(b);
  }
  for (const x of [-0.3, 0.3]) {
    const strap = new Mesh(hoop(0.31, 0, 0.08, 0.02, 24).rotateZ(Math.PI / 2), metal);
    strap.position.x = x;
    lid.add(strap);
    for (const z of [-0.325, 0.325]) {
      const band = new Mesh(scaleUV(new BoxGeometry(0.08, 0.52, 0.03), 0.1, 0.4), metal);
      band.position.set(x, 0.255, z);
      chest.add(band);
    }
  }
  lid.position.set(0, 0.52, -0.33);
  lid.rotation.x = -1.15;
  chest.add(lid);
  // Coins, heaped up and spilling over the rim.
  const coins: BufferGeometry[] = [new SphereGeometry(0.36, 16, 8, 0, 7, 0, 1.6).scale(1.1, 0.42, 0.68).translate(0, 0.36, 0).toNonIndexed()];
  const o = new Object3D();
  const COINS = QUALITY.lite ? 45 : 90;
  for (let i = 0; i < COINS; i++) {
    const a = rand() * 6.28;
    const r = Math.sqrt(rand());
    const spilled = i > COINS - 12;
    o.position.set(Math.cos(a) * r * 0.42, 0.37 + 0.155 * Math.sqrt(1 - r * r * 0.92), Math.sin(a) * r * 0.25);
    if (spilled) o.position.set(0.1 + rand() * 0.7, 0.02, 0.42 + rand() * 0.4);
    o.rotation.set((rand() - 0.5) * (spilled ? 0.3 : 1.3), a, (rand() - 0.5) * (spilled ? 0.3 : 1.3));
    o.updateMatrix();
    coins.push(new CylinderGeometry(0.052, 0.052, 0.014, 10).applyMatrix4(o.matrix).toNonIndexed());
  }
  const gold = lit(new Mesh(mergeGeometries(coins)!, new MeshPhongMaterial({ color: '#e8a92c', emissive: '#5a3500', specular: '#ffe9a8', shininess: 60 })), { color: '#ffd36a', size: 1.6, power: 0.8 });
  chest.add(gold);
  chest.position.set(-2.9, 1.08, 0.1);
  chest.rotation.y = 0.5;
  ship.add(chest);
  ship.rotation.set(0.32, 0.34, -0.1, 'YXZ');
  ship.position.y = -1.05;
  soak(ship);
  g.add(shadows(ship, true, true));
  WRECK_PARTS.slice(3).forEach((p, i) => {
    const rock = new Mesh(rockGeometry(60 + i, 4), m.rock);
    rock.position.set(p.x, -0.3, p.z);
    rock.scale.set(p.r * 1.05, p.r * 1.25, p.r * 1.05);
    rock.rotation.y = i * 2;
    g.add(shadows(rock, true, true));
  });
  mergeStatic(g, SMALL_SHADOWS);
  return g;
}

// ---------------------------------------------------------------- fishing fleet

/** Turns a finished model into instances: one draw call per material, however many boats. */
function instanced(model: Group, count: number) {
  mergeStatic(model, SMALL_SHADOWS);
  const meshes: InstancedMesh[] = [];
  const lamps: Vector3[] = [];
  for (const o of model.children) {
    if (o.userData.lamp) lamps.push(o.position.clone());
    const mesh = o as Mesh;
    if (!mesh.isMesh) continue;
    const im = new InstancedMesh(mesh.geometry, mesh.material, count);
    im.castShadow = mesh.castShadow;
    im.receiveShadow = mesh.receiveShadow;
    im.frustumCulled = false;
    meshes.push(im);
  }
  return { meshes, lamps };
}

export interface PlaceEvents {
  /** The whale breathed out here. */
  breath?: { x: number; y: number; z: number };
  /** Its tail hit the water. */
  slap?: boolean;
  /** Index of a bottle the ship has just picked up. */
  bottle?: number;
}

const WHALE_CYCLE = 26;
const MIST = new Color('#eef7fa');
const INCENSE = new Color('#dfe3e6');
const SPARK = new Color('#ffe9a0');

export function createPlaces(bottlesTaken: (i: number) => boolean) {
  const group = new Group();
  const pura = createPura();
  const wreck = createWreck();
  group.add(pura.group, wreck);

  const clothTime = { value: 0 };
  const fleet = instanced(jukungModel(clothTime), JUKUNG_BOATS.length);
  const fleetCasts = fleet.meshes.map((m) => m.castShadow);
  const fleetGroup = new Group();
  fleetGroup.add(...fleet.meshes);
  const sails = ['#c8553d', '#3f86a8', '#dc9f35', '#4d8f6b'].map((c) => new Color(c));
  for (const mesh of fleet.meshes)
    if ((mesh.material as MeshLambertMaterial).userData.perBoat) sails.forEach((c, i) => mesh.setColorAt(i, c));
  /** Lantern of each boat; follows the waves. */
  const lanterns = JUKUNG_BOATS.map((b) => V(PLACES.jukung.x + b.x, 1, PLACES.jukung.z + b.z));

  const whale = whaleModel();
  whale.position.set(PLACES.whale.x, -8, PLACES.whale.z);
  let whaleClock = 0;
  let breaths = 0;
  let slapped = false;

  const bottles = bottleParts().map(({ geometry, material, glass }) => {
    const mesh = new InstancedMesh(geometry, material, BOTTLE_SPOTS.length);
    mesh.castShadow = !glass;
    mesh.frustumCulled = false;
    if (glass) mesh.renderOrder = 3;
    return mesh;
  });
  const still = new Group();
  still.add(...bottles, fleetGroup, whale);
  group.add(still);

  const o = new Object3D();
  const m4 = new Matrix4();
  const turn = new Euler();
  let puffClock = 0;
  let sparkClock = 0;

  return {
    group,
    /** Parts that may pop up in the intro; the rest moves by itself. */
    fixed: [pura.group, wreck],
    moving: still,
    mirrored: [pura.group, wreck, fleetGroup] as Object3D[],
    lanterns,
    puraPeak: pura.peak,
    whale,
    update(dt: number, t: number, boat: { x: number; z: number }, sea: Sea, particles: Particles): PlaceEvents {
      const ev: PlaceEvents = {};
      clothTime.value = t;
      pura.live.forEach((p, i) => p.rotation.set(Math.sin(t * 1.1 + i * 2) * 0.018, 0, Math.sin(t * 0.9 + i) * 0.025));

      // Far away the fleet needs neither its shadows nor, beyond the haze, itself.
      const fleetAway = Math.hypot(boat.x - PLACES.jukung.x, boat.z - PLACES.jukung.z);
      fleetGroup.visible = fleetAway < 175;
      fleet.meshes.forEach((mesh, i) => (mesh.castShadow = fleetCasts[i] && fleetAway < 60));
      JUKUNG_BOATS.forEach((b, i) => {
        const x = PLACES.jukung.x + b.x;
        const z = PLACES.jukung.z + b.z;
        const w = sea(x, z);
        o.position.set(x, w.h + 0.16, z);
        o.rotation.set(-w.sz * 0.8, b.turn + Math.sin(t * 0.13 + i * 1.7) * 0.25, w.sx * 0.8, 'XZY');
        o.updateMatrix();
        for (const mesh of fleet.meshes) mesh.setMatrixAt(i, o.matrix);
        lanterns[i].copy(fleet.lamps[0]).applyMatrix4(o.matrix);
      });
      for (const mesh of fleet.meshes) mesh.instanceMatrix.needsUpdate = true;

      // Whale: circles slowly; up for three breaths, then it bows and lifts its tail for the dive.
      const P = PLACES.whale;
      const near = Math.hypot(boat.x - whale.position.x, boat.z - whale.position.z);
      const a = t * 0.05;
      const wx = P.x + Math.cos(a) * 13;
      const wz = P.z + Math.sin(a) * 13;
      if (near < 7.5 && whaleClock < 13.5) whaleClock = 13.5; // too close: it dives early
      whaleClock += dt;
      if (whaleClock > WHALE_CYCLE) {
        whaleClock = 0;
        breaths = 0;
        slapped = false;
      }
      const c = whaleClock;
      const surface = sea(wx, wz).h;
      const up = c < 2 ? c / 2 : c < 13.5 ? 1 : 0;
      const ease = up * up * (3 - 2 * up);
      const dive = c >= 13.5 ? Math.min(1, (c - 13.5) / 5.5) : 0;
      const bow = Math.sin(Math.min(1, dive * 1.1) * Math.PI);
      whale.position.set(wx, surface - 0.42 - (1 - (dive ? 1 : ease)) * 5 + (dive ? 0 : Math.sin(c * 1.25) * 0.22) - dive * dive * 9.5 + bow * 0.2, wz);
      turn.set(-bow * 0.95 + (dive ? 0 : Math.cos(c * 1.25) * 0.05), Math.atan2(Math.sin(a), -Math.cos(a)), 0, 'YXZ');
      whale.rotation.copy(turn);
      whale.visible = c < 21;
      if (c > 2.4 + breaths * 3.6 && breaths < 3 && c < 12) {
        breaths++;
        const hole = whale.localToWorld(V(0, 1.1, -3.4));
        ev.breath = hole;
        for (let i = 0; i < (QUALITY.lite ? 14 : 34); i++)
          particles.spawn({
            x: hole.x + (Math.random() - 0.5) * 0.3, y: hole.y, z: hole.z + (Math.random() - 0.5) * 0.3,
            vx: (Math.random() - 0.5) * 1.5, vy: 5 + Math.random() * 5.5, vz: (Math.random() - 0.5) * 1.5,
            life: 1.3 + Math.random() * 1.1, size: 0.35, grow: 1.5, gravity: 4.6, drag: 0.9, color: MIST, alpha: 0.5,
          });
      }
      if (!slapped && dive > 0.62) {
        slapped = true;
        ev.slap = near < 60;
        splashAt(particles, wx, surface, wz, 1.6);
      }

      // Bottles.
      BOTTLE_SPOTS.forEach((b, i) => {
        const w = sea(b.x, b.z);
        const taken = bottlesTaken(i);
        o.position.set(b.x, w.h + 0.1, b.z);
        o.rotation.set(1.05 + Math.sin(t * 1.4 + i) * 0.16, i * 1.3 + t * 0.12, Math.cos(t * 1.1 + i * 2) * 0.2, 'YXZ');
        o.scale.setScalar(taken ? 1e-4 : 1.15);
        o.updateMatrix();
        for (const b of bottles) b.setMatrixAt(i, o.matrix);
        if (!taken && Math.hypot(boat.x - b.x, boat.z - b.z) < 3.6) ev.bottle = i;
      });
      o.scale.setScalar(1);
      for (const b of bottles) b.instanceMatrix.needsUpdate = true;
      m4.identity();

      sparkClock += dt;
      if (sparkClock > 0.16) {
        sparkClock = 0;
        BOTTLE_SPOTS.forEach((b, i) => {
          if (bottlesTaken(i) || Math.hypot(boat.x - b.x, boat.z - b.z) > 75 || Math.random() < 0.4) return;
          const r = Math.random() * 0.9;
          const q = Math.random() * 6.28;
          particles.spawn({ x: b.x + Math.cos(q) * r, y: 0.7, z: b.z + Math.sin(q) * r, vy: 1.1 + Math.random(), life: 1.5, size: 0.2, drag: 0.3, color: SPARK, glow: true });
        });
      }
      puffClock += dt;
      if (puffClock > 0.22 && Math.hypot(boat.x - PLACES.pura.x, boat.z - PLACES.pura.z) < 90) {
        puffClock = 0;
        particles.spawn({ x: pura.incense.x, y: pura.incense.y, z: pura.incense.z, vx: 0.35 + Math.random() * 0.2, vy: 0.75, vz: 0.12, life: 5, size: 0.16, grow: 0.3, drag: 0.1, color: INCENSE, alpha: 0.3 });
      }
      return ev;
    },
  };
}
