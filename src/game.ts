import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  TorusGeometry,
  SphereGeometry,
  Vector2,
  MathUtils,
  MeshLambertMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  CanvasTexture,
  Float32BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Soundtrack } from './audio';
import { createCannons, type Aim } from './cannons';
import { BARRELS_NEEDED, CaptainLog, type Discovery, type DiscoveryId } from './discoveries';
import { cannonIcon, drawFlag, flagIcon, fullIcon, photoIcon, shrinkIcon, skyIcons, stormIcon, tentacleIcon, trophyIcon, viewIcons, watchIcon, waveIcon } from './icons';
import { isFullscreen, onFullscreenChange, toggleFullscreen } from './fullscreen';
import { createArrow, createDolphins, createKraken, createRaceCourse, createStormWall, STORM_START } from './fun';
import { Input } from './input';
import {
  approachPoint,
  buildMarkers,
  content,
  createRace,
  KRAKEN,
  PLACE_CLEARANCE,
  PLACES,
  placeAt,
  RACE_BOARD,
  TRIGGER_RADIUS,
  RACE_IDS,
  RACES,
  raceStart,
  stepRace,
  ISLAND_SHAPES,
  MARKER_RADIUS,
  markerFromHash,
  nearestMarker,
  rng,
  SPAWN,
  WORLD_RADIUS,
  zoneEntry,
  ZONES,
  type Marker,
  type ZoneId,
} from './layout';
import { BOAT, boatVelocity, collideBoat, createBoat, FIXED_DT, isOverboard, shoveBoat, stepBoat, type BlobCollider, type CircleCollider, wrapAngle } from './sim';
import { FramePacer, QUALITY, ResolutionGovernor } from './quality';
import { paintedSteel, surfacesReady } from './surfaces';
import { loadChartFont } from './parchment';
import { UI } from './ui';
import { buildMissions, Missions, type MissionCtx, type MissionMode } from './missions';
import { fetchLeaderboard, leaderboardOnline, shortName, submitTime } from './leaderboard';
import { createRaceOffice } from './raceOffice';
import type { RaceId } from './layout';
import { FOG, SUN_DIR } from './air';
import { bindLook, CameraRig, isView, nextView, type View } from './camera';
import { Daytime, nextPhase, PHASES, type Phase } from './daytime';
import { createFireflies, createLamps } from './lamps';
import { seaNoiseTexture } from './noise';
import { createParticles } from './particles';
import { PhotoMode } from './photo';
import { createPlaces, JUKUNG_COLLIDERS, PURA_COLLIDER, WRECK_COLLIDERS } from './places';
import { createReflection, reflective } from './reflection';
import { buildShoreField, createWater, damping, waveSample, type WaveSample } from './water';
import { buildWorld, createBlobShadow, createMonument, createShip, createSky, texturize, createWake, wind } from './world';

const NO_CONTROLS = { throttle: 0, steer: 0, boost: false };

function scatterRocks(count: number, avoid: readonly { x: number; z: number; r?: number }[]): CircleCollider[] {
  const rand = rng(17);
  const rocks: CircleCollider[] = [];
  let guard = 0;
  while (rocks.length < count && guard++ < 2000) {
    const a = rand() * Math.PI * 2;
    const d = 25 + rand() * (WORLD_RADIUS - 40);
    const r = 1.2 + rand() * 2.2;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const clear =
      Math.hypot(x - SPAWN.x, z - SPAWN.z) > 18 &&
      Math.hypot(x - KRAKEN.x, z - KRAKEN.z) > 24 &&
      Math.hypot(x - RACE_BOARD.x, z - RACE_BOARD.z) > 14 &&
      ZONES.every((i) => Math.hypot(x - i.x, z - i.z) > i.r + r + 9) &&
      avoid.every((m) => Math.hypot(x - m.x, z - m.z) > r + Math.max(9, m.r ?? 0)) &&
      rocks.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + r + 6);
    if (clear) rocks.push({ x, z, r });
  }
  return rocks;
}

/** Open water for the barrels: the first one floats next to the start, so the cannons have something to do at once. */
function barrelSpots(count: number, avoid: readonly { x: number; z: number; r?: number }[]): Aim[] {
  const rand = rng(4242);
  const spots: Aim[] = [{ x: SPAWN.x + 17, z: SPAWN.z - 5 }];
  let guard = 0;
  while (spots.length < count && guard++ < 3000) {
    const a = rand() * Math.PI * 2;
    const d = 30 + rand() * 92;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (ZONES.every((i) => Math.hypot(x - i.x, z - i.z) > i.r + 7) && avoid.every((m) => Math.hypot(x - m.x, z - m.z) > (m.r ?? 0) + 6) && spots.every((s) => Math.hypot(x - s.x, z - s.z) > 26)) spots.push({ x, z });
  }
  return spots;
}

/**
 * Content markers as real navigation light buoys: a round float (antifouling below the waterline, a white
 * reflective band), a steel lattice tower and a lantern on top. Float, tower and lens take the marker's colour
 * (Marker.color: the section colour, or a per-item "buoyColor" from content.json). Five instanced draw calls.
 */
function createBuoys(markers: readonly Marker[]) {
  const n = markers.length;
  const ROUND = QUALITY.lite ? 16 : 28;
  const white = new Color('#ffffff');
  const dark = new Color('#4a3a36');
  const slime = new Color('#6f7f52');
  const damp = new Color('#c3c8ae');
  // Float.
  const floatGeo = new LatheGeometry(
    [[0, -0.55], [0.55, -0.5], [0.8, -0.3], [0.84, -0.14], [0.858, -0.02], [0.86, 0.06], [0.84, 0.2], [0.76, 0.29], [0.62, 0.36], [0.3, 0.42], [0, 0.43]].map(([x, y]) => new Vector2(x, y)),
    ROUND,
  );
  const fc: number[] = [];
  const fp = floatGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const y = fp.getY(i);
    const c = y < -0.2 ? dark : y < -0.1 ? slime : y < 0 ? damp : white; // algae and damp around the waterline
    fc.push(c.r, c.g, c.b);
  }
  floatGeo.setAttribute('color', new Float32BufferAttribute(fc, 3));
  floatGeo.computeVertexNormals();
  // Reflective band round the float.
  const bandGeo = new CylinderGeometry(0.875, 0.875, 0.14, ROUND, 1, true).translate(0, 0.08, 0);
  // Lattice tower: four legs, two rings and a small platform, merged.
  const parts: BufferGeometry[] = [];
  const legs = 4;
  for (let k = 0; k < legs; k++) {
    const a = (k / legs) * Math.PI * 2 + Math.PI / 4;
    const b0 = new Vector3(Math.cos(a) * 0.5, 0.36, Math.sin(a) * 0.5);
    const b1 = new Vector3(Math.cos(a) * 0.2, 2.15, Math.sin(a) * 0.2);
    const len = b0.distanceTo(b1);
    const leg = new CylinderGeometry(0.045, 0.055, len, 6);
    const o = new Object3D();
    o.position.copy(b0).add(b1).multiplyScalar(0.5);
    o.lookAt(b1);
    o.rotateX(Math.PI / 2);
    o.updateMatrix();
    leg.applyMatrix4(o.matrix);
    parts.push(leg);
    // Diagonal brace to the next leg.
    const a2 = ((k + 1) / legs) * Math.PI * 2 + Math.PI / 4;
    const c0 = new Vector3(Math.cos(a) * 0.42, 0.7, Math.sin(a) * 0.42);
    const c1 = new Vector3(Math.cos(a2) * 0.3, 1.5, Math.sin(a2) * 0.3);
    const brace = new CylinderGeometry(0.025, 0.025, c0.distanceTo(c1), 5);
    o.position.copy(c0).add(c1).multiplyScalar(0.5);
    o.lookAt(c1);
    o.rotateX(Math.PI / 2);
    o.updateMatrix();
    brace.applyMatrix4(o.matrix);
    parts.push(brace);
  }
  for (const [y, r] of [[1.0, 0.39], [1.75, 0.27]] as const) parts.push(new TorusGeometry(r, 0.035, 5, 20).rotateX(Math.PI / 2).translate(0, y, 0));
  parts.push(new CylinderGeometry(0.34, 0.34, 0.07, 16).translate(0, 2.18, 0));
  const towerGeo = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  // Lantern housing (dark) and the coloured lens that glows a little.
  const lanternGeo = mergeGeometries([
    new CylinderGeometry(0.15, 0.17, 0.16, 12).translate(0, 2.3, 0).toNonIndexed(),
    new CylinderGeometry(0.03, 0.03, 0.26, 6).translate(0.1, 2.5, 0).toNonIndexed(),
    new ConeGeometry(0.2, 0.18, 12).translate(0, 2.73, 0).toNonIndexed(),
  ])!;
  const lensGeo = new CylinderGeometry(0.13, 0.13, 0.26, 12).translate(0, 2.51, 0);

  const floatM = new InstancedMesh(floatGeo, paintedSteel({}, true), n);
  const band = new InstancedMesh(bandGeo, paintedSteel({ tint: '#fbf7ee' }), n);
  const tower = new InstancedMesh(towerGeo, paintedSteel(), n);
  const lantern = new InstancedMesh(lanternGeo, new MeshLambertMaterial({ color: '#2f3438' }), n);
  const lens = new InstancedMesh(lensGeo, new MeshLambertMaterial({ color: '#ffffff', emissive: '#6a5a40' }), n);
  const color = new Color();
  markers.forEach((m, i) => {
    color.set(m.color);
    floatM.setColorAt(i, color);
    tower.setColorAt(i, color);
    lens.setColorAt(i, color);
  });
  const meshes = [floatM, band, tower, lantern, lens];
  for (const mesh of meshes) mesh.castShadow = true;
  const group = new Group();
  group.add(...meshes);
  texturize(group, 2.2, 0.22, 4);
  const o = new Object3D();
  return {
    group,
    /** Where each lantern is; follows the waves. */
    lights: markers.map((m) => new Vector3(m.x, 2.7, m.z)),
    update(sample: (x: number, z: number) => WaveSample, t: number) {
      markers.forEach((m, i) => {
        const s = m.featured ? 1.25 : 1;
        const w = sample(m.x, m.z);
        o.position.set(m.x, w.h + 0.22, m.z);
        o.rotation.set(-w.sz * 0.8 + Math.sin(t * 1.3 + i) * 0.05, i * 0.7, w.sx * 0.8 + Math.cos(t * 1.1 + i) * 0.04, 'XZY');
        o.scale.setScalar(s);
        o.updateMatrix();
        this.lights[i].set(0, 2.51, 0).applyMatrix4(o.matrix);
        for (const mesh of meshes) mesh.setMatrixAt(i, o.matrix);
      });
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Text lying on the water (placeholder until the 3D letters of the M3 reveal). */
function createLabel(text: string, scale = 1, flag = false) {
  const map = labelTexture(text, flag);
  // Drawn last and without depth testing, so island names stay readable in front of clouds and the storm wall.
  const s = new Sprite(new SpriteMaterial({ map, depthWrite: false, depthTest: false }));
  s.renderOrder = 30;
  const aspect = map.image.width / map.image.height;
  s.scale.set(4 * aspect * scale, 4 * scale, 1);
  s.userData.size = s.scale.clone();
  return s;
}

/** Labels shrink when the camera comes close, so a name never fills the screen. `full` is where it has its real size. */
function fitLabel(label: Sprite, eye: Vector3, full: number) {
  if (label.visible) label.scale.copy(label.userData.size as Vector3).multiplyScalar(MathUtils.clamp(eye.distanceTo(label.position) / full, 0.2, 1));
}

const LABEL_FONT = "700 66px 'Palatino Linotype', Palatino, Georgia, serif";

function labelTexture(text: string, flag = false) {
  const c = document.createElement('canvas');
  const measure = c.getContext('2d')!;
  measure.font = LABEL_FONT;
  const icon = flag ? 84 : 0; // room for a hand-drawn checkered flag before the text
  // Canvas width follows the text so long titles are not clipped (power of two keeps mipmaps happy).
  const tw = measure.measureText(text).width;
  c.width = Math.max(512, 2 ** Math.ceil(Math.log2(tw + icon + 48)));
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = LABEL_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(16, 60, 78, 0.85)';
  const cx = c.width / 2 + icon / 2;
  ctx.strokeText(text, cx, 64);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, cx, 64);
  if (flag) drawFlag(ctx, cx - tw / 2 - icon, 24, 80);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** localStorage, or null where the browser blocks it. */
function storage() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- game

export interface Game {
  /** Sets sail. 'tutorial' keeps the mission card unfolded even for returning visitors. */
  start(mode?: MissionMode): void;
  input: Input;
}

export async function createGame(canvas: HTMLCanvasElement, hud: HTMLElement, onProgress: (p: number) => void): Promise<Game> {
  let dpr = Math.min(devicePixelRatio || 1, QUALITY.maxDpr);
  const renderer = new WebGLRenderer({ canvas, antialias: dpr < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('debug'); // asking for errors makes the page wait
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const params = new URLSearchParams(location.search);
  // Promo capture mode (?promo): always the same clear day.
  const promo = params.has('promo');
  const startPhase = params.get('time') as Phase;
  const daytime = new Daytime(PHASES.some((p) => p.id === startPhase) && !promo ? startPhase : 'day');
  daytime.frozen = promo;
  scene.background = new Color(FOG.color);
  scene.fog = new Fog(FOG.color, FOG.near, FOG.far);
  // Blue gradient sky with the sun and soft cumulus; its horizon is the fog colour.
  const noise = seaNoiseTexture(QUALITY.lite ? 128 : 256);
  const sky = createSky(noise);
  scene.add(sky.group);
  const hemi = new HemisphereLight('#d3e6ff', '#7d9a78', 1.3);
  scene.add(hemi);
  const sun = new DirectionalLight('#ffe0b0', 2.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(QUALITY.shadowMap, QUALITY.shadowMap);
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 170 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const camera = new PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 420);
  onProgress(0.6);
  await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint before the heavier bake

  // World
  const markers = buildMarkers(content);
  const islandColliders: BlobCollider[] = [...ZONES.map((z) => ({ x: z.x, z: z.z, radii: ISLAND_SHAPES[z.id] })), PURA_COLLIDER];
  // Keep the race line clear: gates and the midpoints between them.
  const raceLine = RACE_IDS.flatMap((id) =>
    RACES[id].gates.flatMap((g, i, all) => {
      const n = all[(i + 1) % all.length];
      return [g, { x: (g.x + n.x) / 2, z: (g.z + n.z) / 2 }];
    }),
  );
  const rocks = scatterRocks(34, [...markers, ...raceLine, ...PLACE_CLEARANCE]);
  const buoyColliders = markers.map((m) => ({ x: m.x, z: m.z, r: MARKER_RADIUS * (m.featured ? 1.25 : 1) }));
  // Name monument in the sea just ahead of the spawn.
  const monument = createMonument('WEDANTA', content.profile.role);
  monument.group.position.set(SPAWN.x, 0, SPAWN.z - 17);
  const monumentColliders = monument.colliders.map((c) => ({ ...c, x: c.x + SPAWN.x, z: c.z + SPAWN.z - 17 }));
  const kraken = createKraken();
  const storm = createStormWall();
  scene.add(storm.group);
  scene.add(kraken.group);
  const raceOffice = createRaceOffice();
  scene.add(raceOffice.group);
  const raceBoardLabel = createLabel('Races', 1, true);
  raceBoardLabel.position.set(RACE_BOARD.x, 6, RACE_BOARD.z);
  raceBoardLabel.visible = false;
  scene.add(raceBoardLabel);
  let raftYaw = 0;
  const raftColliders: CircleCollider[] = [-2.4, 2.4].map((x) => ({ x: RACE_BOARD.x + x, z: RACE_BOARD.z, r: 2.2 }));
  // Discoveries, the hidden places, and the cannons.
  const log = new CaptainLog(content.bottles.map((b) => b.id), storage());
  const particles = createParticles();
  scene.add(particles.points);
  const bottleTaken = (i: number) => !content.bottles[i] || log.hasRead(content.bottles[i].id);
  const places = createPlaces(bottleTaken);
  scene.add(places.group);
  const cannons = createCannons(barrelSpots(9, [...rocks, ...raceLine, ...PLACE_CLEARANCE, { ...KRAKEN, r: 14 }, { ...RACE_BOARD, r: 8 }]), {
    shore: (x, z) => field.distance(x, z),
    krakenAt: (x, z, y) => kraken.struck(x, z, y),
  });
  scene.add(cannons.group);
  const colliders = [...islandColliders, ...rocks, ...buoyColliders, ...monumentColliders, ...kraken.colliders, ...raftColliders, ...WRECK_COLLIDERS, ...JUKUNG_COLLIDERS, ...cannons.colliders];

  const field = buildShoreField(islandColliders, [...rocks, ...WRECK_COLLIDERS.slice(3), ...monumentColliders.map((c) => ({ ...c, r: c.r * 0.5 }))], WORLD_RADIUS + 40);
  const mirror = QUALITY.lite ? null : createReflection();
  const water = createWater(field, FOG, noise, mirror);
  scene.add(water.mesh);
  onProgress(0.72);
  await new Promise((r) => setTimeout(r, 0));

  const world = buildWorld(rocks);
  scene.add(world.group);
  const buoys = createBuoys(markers);
  scene.add(buoys.group);
  // Marker titles float above the buoys; only nearby ones are shown.
  const markerLabels = markers.map((m) => {
    const label = createLabel(m.title, m.featured ? 0.5 : 0.4);
    label.position.set(m.x, m.featured ? 4.6 : 3.8, m.z);
    label.visible = false;
    scene.add(label);
    return label;
  });
  const zoneLabels = ZONES.map((z) => {
    const label = createLabel(z.label, 0.9);
    label.position.set(z.x, world.peaks[z.id] + 6.5, z.z);
    scene.add(label);
    return label;
  });
  scene.add(monument.group);
  onProgress(0.85);

  const boat = createBoat(SPAWN.x, SPAWN.z, SPAWN.heading);
  const ship = createShip();
  scene.add(ship.root);
  const boatShadow = createBlobShadow();
  scene.add(boatShadow);
  const wake = createWake(260);
  scene.add(wake.mesh);

  // Night: lanterns, torches and light buoys, and what the sea mirrors.
  const lamps = createLamps();
  scene.add(lamps.group);
  lamps.collect(world.group);
  lamps.collect(monument.group);
  lamps.collect(ship.root, true);
  markers.forEach((m, i) => lamps.add(buoys.lights[i], { color: m.color, size: 1.7, power: 1.1 }, null, 2.6 + (i % 5) * 0.35));
  for (const o of places.fixed) lamps.collect(o);
  for (const at of places.lanterns) lamps.add(at, { color: '#ffb04a', size: 1.7, power: 0.95 });
  const lantern = new Vector3();
  const fireflies = createFireflies(ZONES.map((z) => ({ x: z.x, z: z.z, r: z.r * 0.72, y: world.peaks[z.id] * 0.55 })));
  scene.add(fireflies.points);
  if (mirror) for (const o of [...world.mirrored, ...places.mirrored, monument.group, ship.root, hemi, sun]) reflective(o);

  // Race around the Mini-games island, a guide arrow, and dolphins that sometimes swim along.
  const courses = RACE_IDS.map((id) => createRaceCourse(id, RACES[id].gates));
  for (const c of courses) scene.add(c.group);
  // Signs over each start gate, so a visitor who sails by knows what it is.
  const startSigns = RACE_IDS.map((id) => {
    const g = RACES[id].gates[0];
    const sign = createLabel(RACES[id].name, 1.1, true);
    sign.position.set(g.x, 6.2, g.z);
    scene.add(sign);
    return { sign, g };
  });
  const arrow = createArrow();
  scene.add(arrow.group);
  const loadBest = (id: string) => {
    const v = Number(localStorage.getItem(`raceBest:${id}`) ?? (id === 'lap' ? localStorage.getItem('raceBest') : null));
    return v > 0 ? v : null;
  };
  const race = createRace({ lap: loadBest('lap'), grand: loadBest('grand') });

  /** Sea surface (height + slope) at a point, with the same calming near land as the shader. */
  const ws: WaveSample = { h: 0, sx: 0, sz: 0 };
  let time = 0;
  const sea = (x: number, z: number) => waveSample(x, z, time, damping(field.distance(x, z)), ws);
  const seaHeight = (x: number, z: number) => sea(x, z).h;

  // First visit: the view that turns with the ship, unless the visitor asked for less motion.
  const storedView = localStorage.getItem('banyuning:view');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rig = new CameraRig(camera, promo ? 'sail' : isView(storedView) ? storedView : reduceMotion ? 'sail' : 'chase');
  rig.jump(boat.x, boat.z, boat.heading);
  const target = rig.target;
  const overLand = (x: number, z: number) => 1 - MathUtils.smoothstep(field.distance(x, z), 0.5, 5);

  const input = new Input(hud);
  const sound = new Soundtrack();
  const dolphins = createDolphins({
    splash: (x, z) => foamBurst(x, z, 6, 1.6, 0.6),
    leap: () => sound.splash(),
  });
  scene.add(dolphins.group);

  const raceHud = hud.appendChild(Object.assign(document.createElement('div'), { id: 'race', hidden: true }));
  raceHud.setAttribute('aria-live', 'off');
  const toastEl = hud.appendChild(Object.assign(document.createElement('p'), { id: 'toast', hidden: true }));
  toastEl.setAttribute('role', 'status');
  let toastTimer = 0;
  /** Promo capture can mute toasts (e.g. the storm warning mid-race). */
  let promoToasts = true;
  const toast = (html: string, seconds = 2.6) => {
    if (!promoToasts) return;
    toastEl.innerHTML = html;
    toastEl.hidden = false;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth; // restart the pop animation
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toastEl.hidden = true), seconds * 1000);
  };
  const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  let hop = 0;
  let near: Marker | null = null;
  let nearBoard = false;
  let running = false;
  // Promo capture (?promo): no render loop and no HUD chrome. A script drives the ship and the camera frame by
  // frame through window.__promo (see promo/scripts/capture.mjs).
  let promoCtl: ((b: typeof boat, t: number) => { throttle: number; steer: number; boost: boolean }) | null = null;
  let promoRaces = true;
  let promoLabels = true;
  let promoCam: ((cam: PerspectiveCamera, b: typeof boat, t: number) => void) | null = null;

  /** Seconds since the sea swallowed the ship; 0 = afloat. */
  let sinking = 0;
  let rescued = false;

  /** Moves the boat instantly (behind a short fade) and snaps the camera. */
  const teleport = (x: number, z: number, heading: number) => {
    const html = document.documentElement;
    html.classList.add('fading');
    const apply = () => {
      Object.assign(boat, createBoat(x, z, heading));
      rig.jump(x, z, heading);
      // Only now is the ship back on the map: any sooner and the edge would pull it under a second time.
      sinking = 0;
      rescued = false;
      html.classList.remove('fading');
    };
    if (running) setTimeout(apply, 220);
    else apply();
  };
  const travelTo = (m: Marker) => {
    const a = approachPoint(m);
    teleport(a.x, a.z, a.heading);
  };

  const ui = new UI(hud, {
    total: markers.length,
    log,
    onOpenLog: () => {
      if (!running) return;
      ui.openLog();
      sound.chime();
      input.enabled = false;
    },
    map: { rocks, markers, kraken: KRAKEN, monument: { x: SPAWN.x, z: SPAWN.z - 17 }, raceOffice: RACE_BOARD },
    onOpenProfile: () => {
      const m = markers.find((k) => k.key === 'profile');
      if (m && ui.openKey !== m.key) openPanel(m);
    },
    onClosePanel: () => closePanel(),
    onTravel: (id: ZoneId) => {
      if (id === 'games') {
        // In front of the race office, facing it.
        const h = RACE_BOARD.heading;
        return teleport(RACE_BOARD.x - Math.sin(h) * 9, RACE_BOARD.z - Math.cos(h) * 9, h + Math.PI);
      }
      const m = zoneEntry(markers, id);
      if (m) return travelTo(m);
      const z = ZONES.find((zz) => zz.id === id)!; // zone without markers yet (mini-games)
      const d = Math.hypot(z.x, z.z) || 1;
      teleport(z.x - (z.x / d) * (z.r + 8), z.z - (z.z / d) * (z.r + 8), Math.atan2(-z.x / d, -z.z / d));
    },
    onRace: (id) => {
      closePanel();
      const s = raceStart(id);
      teleport(s.x, s.z, s.heading);
    },
    onMapToggle: (open) => {
      input.enabled = running && !open && !ui.openKey;
      if (open) ui.setBoatOnMap(boat.x, boat.z, boat.heading);
    },
  });

  // Leaderboard board on the race office: top three names per course, flipping between courses.
  const leaders: Record<RaceId, string[] | null> = { lap: null, grand: null };
  let boardCourse = 0;
  let boardFlip = 0;
  const paintLeaders = () => {
    const id = RACE_IDS[boardCourse];
    const names = leaders[id];
    raceOffice.paintBoard(RACES[id].name, names ?? [], !leaderboardOnline ? 'Offline' : names && !names.length ? 'Be the first!' : undefined);
  };
  const loadLeaders = (ids: readonly RaceId[] = RACE_IDS) => {
    if (!leaderboardOnline || promo) return paintLeaders();
    for (const id of ids)
      fetchLeaderboard(id, 3).then(
        (rows) => {
          leaders[id] = rows.filter((r) => r.rank <= 3).slice(0, 3).map((r) => shortName(r.name));
          paintLeaders();
        },
        () => {},
      );
  };

  // The crown: once every treasure is found, a golden crown spins above the ship.
  const crown = (() => {
    const g = new Group();
    const gold = new MeshLambertMaterial({ color: '#ffc928', emissive: '#7a4a00', emissiveIntensity: 0.35 });
    const ink = new MeshLambertMaterial({ color: '#17394a' });
    const band = new Mesh(new CylinderGeometry(0.62, 0.55, 0.42, 20, 1, true), gold);
    band.material.side = DoubleSide;
    const rim = new Mesh(new TorusGeometry(0.58, 0.07, 6, 24).rotateX(Math.PI / 2), gold);
    rim.position.y = -0.2;
    g.add(band, rim);
    const gems = ['#d8432f', '#3cc6bf', '#d8432f', '#3cc6bf', '#d8432f'];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new Mesh(new ConeGeometry(0.16, 0.46, 6), gold);
      spike.position.set(Math.cos(a) * 0.6, 0.42, Math.sin(a) * 0.6);
      const ball = new Mesh(new SphereGeometry(0.08, 8, 6), gold);
      ball.position.set(Math.cos(a) * 0.6, 0.68, Math.sin(a) * 0.6);
      const gem = new Mesh(new SphereGeometry(0.09, 8, 6), new MeshLambertMaterial({ color: gems[i], emissive: gems[i], emissiveIntensity: 0.3 }));
      gem.position.set(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62);
      g.add(spike, ball, gem);
    }
    const shadowRing = new Mesh(new TorusGeometry(0.62, 0.035, 4, 24).rotateX(Math.PI / 2), ink);
    shadowRing.position.y = 0.2;
    g.add(shadowRing);
    g.scale.setScalar(0.32);
    g.visible = false;
    return g;
  })();
  ship.crownAnchor.add(crown); // floats over the little house on deck, rocking with the ship
  let crowned = false;

  /** Writes something down in the captain's log and tells the visitor, once. */
  const announce = (d: Discovery | null) => {
    if (!d || promo) return;
    ui.announce(`Captain's log · ${log.count}/${log.total}`, d.title, d.text);
    sound.discover();
    if (input.isTouchUI()) navigator.vibrate?.([20, 40, 20]);
  };
  const discover = (id: DiscoveryId) => {
    if (!promo && !log.has(id)) announce(log.find(id));
  };

  // Missions: the guided route from the start to the profile and the other islands.
  const missions = new Missions(hud, buildMissions(markers), () => input.isTouchUI());
  const missionCtx: MissionCtx = { openKey: null };

  // Sound toggle in the top bar (audio itself starts on the "set sail" gesture).
  const soundBtn = document.createElement('button');
  soundBtn.type = 'button';
  soundBtn.id = 'btn-sound';
  soundBtn.className = 'icon-btn';
  const renderSound = () => {
    soundBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17V5l11-2v12" fill="none" stroke="#3a2312" stroke-width="2.2" stroke-linejoin="round"/><circle cx="6.5" cy="17.5" r="3" fill="#f2a13a" stroke="#3a2312" stroke-width="2"/><circle cx="17.5" cy="15" r="3" fill="#f2a13a" stroke="#3a2312" stroke-width="2"/>${sound.muted ? '<path d="M3 3l18 18" stroke="#d8432f" stroke-width="2.6" stroke-linecap="round"/>' : ''}</svg>`;
    soundBtn.classList.toggle('off', sound.muted);
    soundBtn.setAttribute('aria-pressed', String(!sound.muted));
    soundBtn.title = sound.muted ? 'Turn music on' : 'Turn music off';
    soundBtn.dataset.label = sound.muted ? 'Music off' : 'Music on';
  };
  soundBtn.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    sound.start();
    renderSound();
    soundBtn.blur();
  });
  renderSound();
  hud.querySelector('#btn-classic')?.before(soundBtn);

  // View toggle: sail (behind the ship, sky in view) <-> chart (top-down).
  const viewBtn = document.createElement('button');
  viewBtn.type = 'button';
  viewBtn.id = 'btn-view';
  viewBtn.className = 'icon-btn';
  const VIEW_NAMES: Record<View, string> = { chase: 'Follow the ship', sail: 'Look north', chart: 'From above' };
  const renderView = () => {
    // The button shows the view it switches to.
    const next = nextView(rig.view);
    viewBtn.innerHTML = `${viewIcons[next]}<kbd>V</kbd>`;
    viewBtn.title = `View: ${VIEW_NAMES[next]} (V)`;
    viewBtn.setAttribute('aria-label', viewBtn.title);
    viewBtn.dataset.label = VIEW_NAMES[next];
  };
  const toggleView = () => {
    rig.setView(nextView(rig.view));
    localStorage.setItem('banyuning:view', rig.view);
    toast(VIEW_NAMES[rig.view], 1.2);
    renderView();
  };
  viewBtn.addEventListener('click', () => {
    toggleView();
    viewBtn.blur();
  });
  renderView();
  soundBtn.before(viewBtn);

  // Time of day: the sky runs by itself, this skips ahead to the next part of the day.
  const skyBtn = Object.assign(document.createElement('button'), { type: 'button', id: 'btn-sky', className: 'icon-btn' });
  let skyShown: Phase | null = null;
  const renderSky = () => {
    if (skyShown === daytime.phase) return;
    skyShown = daytime.phase;
    const next = nextPhase(skyShown);
    skyBtn.innerHTML = `${skyIcons[next.id]}<kbd>T</kbd>`;
    skyBtn.title = `Skip to ${next.label.toLowerCase()} (T)`;
    skyBtn.setAttribute('aria-label', skyBtn.title);
    skyBtn.dataset.label = `Skip to ${next.label.toLowerCase()}`;
  };
  const skipTime = () => {
    const label = daytime.skip().label;
    renderSky();
    return label;
  };
  skyBtn.addEventListener('click', () => {
    toast(skipTime(), 1.4);
    skyBtn.blur();
  });
  renderSky();
  soundBtn.before(skyBtn);

  // Photo mode.
  let shot = false;
  const photo = new PhotoMode(hud, {
    capture: () => {
      draw();
      return canvas;
    },
    nextTime: skipTime,
    onShot: () => {
      shot = true;
      sound.shutter();
    },
    onClose: () => {
      rig.setPhoto(false);
      input.enabled = running && !ui.openKey && !ui.mapOpen;
      if (shot) discover('photo');
    },
  });
  const openPhoto = () => {
    if (!running || photo.open || sinking) return;
    if (race.phase === 'racing') return toast(`${flagIcon} Finish the race first`);
    rig.setPhoto(true);
    input.enabled = false;
    photo.toggle(true);
  };
  const photoBtn = Object.assign(document.createElement('button'), { type: 'button', id: 'btn-photo', className: 'icon-btn', title: 'Photo mode (P)', innerHTML: `${photoIcon}<kbd>P</kbd>` });
  photoBtn.setAttribute('aria-label', photoBtn.title);
  photoBtn.dataset.label = 'Photo mode';
  photoBtn.addEventListener('click', () => {
    photoBtn.blur();
    openPhoto();
  });
  soundBtn.before(photoBtn);

  // Full screen, sideways on phones.
  const fullBtn = hud.querySelector<HTMLElement>('#btn-full')!;
  fullBtn.addEventListener('click', async () => {
    fullBtn.blur();
    const now = await toggleFullscreen();
    if (now === 'unsupported') toast(`${innerHeight > innerWidth ? 'Turn your phone sideways for the wide view.<br>' : ''}For full screen, add this page to your <b>Home Screen</b>.`, 5);
  });
  onFullscreenChange(() => {
    fullBtn.innerHTML = isFullscreen() ? shrinkIcon : fullIcon;
    fullBtn.setAttribute('aria-label', isFullscreen() ? 'Leave full screen' : 'Full screen');
  });

  const shortcuts: Record<string, () => void> = { KeyV: toggleView, KeyT: () => toast(skipTime(), 1.4), KeyP: openPhoto };
  addEventListener('keydown', (e) => {
    const run = shortcuts[e.code];
    if (!run || !running || e.repeat || e.ctrlKey || e.metaKey || e.altKey || ui.openKey || ui.mapOpen || ui.asking) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
    run();
  });

  // Panel open/close keeps the URL hash in sync (#projects/kawal), so links are shareable and Back closes it.
  // Only history entries pushed by this page load are ever stepped back over, and Back/Forward never moves the
  // ship: an old "#marker" entry (from before a reload, or from a deep link) must not teleport it.
  const sid = Math.random().toString(36).slice(2);
  const clearHash = () => {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  };
  const openPanel = (m: Marker, pushHistory = true) => {
    const wasOpen = !!ui.openKey;
    ui.openPanel(m);
    sound.chime();
    input.enabled = false;
    if (!pushHistory || location.hash === `#${m.key}`) return;
    if (wasOpen && history.state?.sid === sid) history.replaceState({ panel: m.key, sid }, '', `#${m.key}`);
    else history.pushState({ panel: m.key, sid }, '', `#${m.key}`);
  };
  const closePanel = () => {
    if (!ui.openKey) return;
    const key = ui.openKey;
    ui.closePanel();
    input.enabled = running && !ui.mapOpen;
    if (history.state?.sid === sid && history.state.panel === key) history.back();
    else clearHash();
  };
  addEventListener('popstate', () => {
    // Back (or Forward) only closes an open panel; it never travels.
    if (ui.openKey) {
      ui.closePanel();
      input.enabled = running && !ui.mapOpen;
    }
    if (markerFromHash(markers, location.hash)) clearHash();
  });

  /** Storm darkness near the edge (0 calm .. 1 at the edge), lightning timer and the one-time warning. */
  let stormHeard = 0;
  let flash = 0;
  let stormWarned = false;
  const STORM_COLOR = new Color('#46505b');
  const stormFog = new Color();
  const stormNow = new Color();
  const PLANKTON = new Color('#58e6ff');
  const stormEl = document.createElement('div');
  stormEl.id = 'storm';
  hud.prepend(stormEl);
  /** Sailed into the storm and not back out yet. */
  let brave = false;
  let nightSail = 0;
  let bellClock = 0;
  let bellNote = 3;
  let kick = 0;
  const daylightTint = new Color();
  const krakenAim = () => (kraken.rise > 0.55 ? [KRAKEN] : []);
  input.onFire = () => {
    if (ui.openKey || ui.mapOpen || sinking) return;
    const v = boatVelocity(boat);
    const n = cannons.fire(boat, v, ship.root.position.y, krakenAim(), particles);
    if (!n) return;
    sound.cannon(n);
    shake = Math.min(1, shake + 0.28);
    kick = 1;
    if (input.isTouchUI()) navigator.vibrate?.(20);
  };
  input.onReset = () => {
    brave = false;
    teleport(SPAWN.x, SPAWN.z, SPAWN.heading);
  };
  input.onAction = () => {
    if (ui.openKey || ui.mapOpen) return; // the touch anchor button stays on screen while a panel is open
    if (nearBoard && !near) {
      ui.openRaces(race.best);
      sound.chime();
      input.enabled = false;
    } else if (near) openPanel(near);
    else if (hop <= 0) {
      hop = 1; // a little jump when there is nothing to open
      sound.splash();
    }
  };

  // Deep link: start right in front of the marker; the panel opens once the scene is revealed.
  const deepLink = markerFromHash(markers, location.hash);
  if (deepLink) travelTo(deepLink);
  let introZoom = 0.42; // starts close above the ship, then eases out (a taste of the M3 reveal)
  let shake = 0;

  bindLook(canvas, rig, () => running && !ui.openKey && !ui.mapOpen);

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // Portrait screens see less sideways, so widen the view a bit.
    camera.fov = camera.aspect < 1 ? 52 : 40;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const debug = params.has('debug');
  // Lets testers move the boat and art-direct shots (the share poster) from the console.
  if (debug) Object.assign(window, { __boat: boat, __dolphins: dolphins, __renderer: renderer, __scene: scene, __camera: camera, __daytime: daytime, __rig: rig, __places: places, __cannons: cannons, __log: log, __ui: ui });
  const fpsEl = debug ? hud.appendChild(Object.assign(document.createElement('div'), { id: 'fps' })) : null;
  let frames = 0;
  let fpsTime = 0;

  let acc = 0;
  let last = 0;
  let raf = 0;
  let prevU = 0;
  let pitch = 0;
  let wakeClock = 0;
  let lastSpeed = -1;
  let whirlClock = 0;

  // ---------------------------------------------------------------- intro reveal (Bruno-style)
  // Before the start only the small ship inside a glowing ring is visible on the sea. On start the ship grows,
  // the ring sweeps outwards over the water and everything pops up (with a little overshoot) as it passes.
  const revealCenter = new Vector3(boat.x, 0, boat.z);
  let revealT = -1; // seconds since start; -1 = waiting
  let revealR = 0; // current radius of the ring
  const popEase = (p: number) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    const c = 2.2;
    return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; // easeOutBack
  };
  type Pop = (r: number) => boolean; // returns true once fully shown
  let pops: Pop[] = [];
  const wp = new Vector3();
  const addPops = (root: Object3D) => {
    root.updateMatrixWorld(true);
    for (const child of root.children) {
      if (child instanceof InstancedMesh) {
        const arr = child.instanceMatrix.array as Float32Array;
        const base = arr.slice();
        const n = child.count;
        const d = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          wp.set(base[i * 16 + 12], base[i * 16 + 13], base[i * 16 + 14]).applyMatrix4(child.matrixWorld);
          d[i] = Math.hypot(wp.x - revealCenter.x, wp.z - revealCenter.z);
        }
        pops.push((r) => {
          let done = true;
          for (let i = 0; i < n; i++) {
            const k = popEase((r - d[i]) / 9);
            if (k < 1) done = false;
            const o = i * 16;
            for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) arr[o + j] = base[o + j] * Math.max(k, 1e-4);
          }
          child.instanceMatrix.needsUpdate = true;
          return done;
        });
      } else {
        const s0 = child.scale.clone();
        child.getWorldPosition(wp);
        const d = Math.hypot(wp.x - revealCenter.x, wp.z - revealCenter.z);
        pops.push((r) => {
          const k = popEase((r - d) / 9);
          child.visible = k > 0;
          child.scale.copy(s0).multiplyScalar(Math.max(k, 1e-4));
          return k >= 1;
        });
      }
    }
  };
  addPops(world.group);
  addPops(monument.group);
  const labelRoot = { children: zoneLabels, updateMatrixWorld() {} } as unknown as Object3D;
  addPops(labelRoot);
  addPops({ children: places.fixed, updateMatrixWorld() {} } as unknown as Object3D);
  const revealed = (x: number, z: number) => revealT < 0 ? false : Math.hypot(x - revealCenter.x, z - revealCenter.z) < revealR;
  const lateGroups = [buoys.group, places.moving, cannons.group, ...courses.map((c) => c.group), kraken.group];

  /** A ring that fades to nothing at both rims (additive: black adds nothing). */
  const softRing = (inner: number) => {
    const geo = new RingGeometry(inner, 1, 160, 6).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const shade: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = Math.max(0, Math.sin(((Math.hypot(p.getX(i), p.getZ(i)) - inner) / (1 - inner)) * Math.PI)) ** 1.6;
      shade.push(k, k, k);
    }
    return geo.setAttribute('color', new Float32BufferAttribute(shade, 3));
  };
  const revealRing = new Mesh(
    softRing(0.93),
    new MeshBasicMaterial({ vertexColors: true, color: '#fff6dc', transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
  );
  const revealGlow = new Mesh(
    softRing(0.84),
    new MeshBasicMaterial({ vertexColors: true, color: '#7fe8e0', transparent: true, opacity: 0.12, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
  );
  revealRing.renderOrder = revealGlow.renderOrder = 5;
  scene.add(revealGlow, revealRing);

  const applyReveal = (r: number) => {
    revealR = r;
    water.uniforms.uReveal.value.set(revealCenter.x, revealCenter.z, r > 400 ? 1e5 : r);
    pops = pops.filter((p) => !p(r));
    for (const g of lateGroups) g.visible = r > 30;
  };

  const updateReveal = (dt: number) => {
    if (revealT >= 0) revealT += dt;
    const t = revealT;
    // Ship: small and bobbing while waiting, then grows with a bounce.
    const grow = t < 0 ? 0 : popEase(Math.min(1, t / 0.9));
    ship.root.scale.setScalar(0.38 + 0.62 * grow);
    // Ring radius: hugs the ship while waiting (breathing a little), then accelerates outwards.
    const waitR = 4.2 + Math.sin(time * 2.2) * 0.25;
    const r = t < 0 ? 0 : reduceMotion ? 999 : Math.max(0, t - 0.35) ** 2 * 34;
    if (pops.length || r < 400) applyReveal(r);
    const ringR = Math.max(waitR, r);
    const y = sea(revealCenter.x, revealCenter.z).h + 0.25;
    for (const m of [revealRing, revealGlow]) {
      m.position.set(revealCenter.x, y, revealCenter.z);
      m.scale.setScalar(m === revealGlow ? ringR * 1.02 : ringR);
    }
    const fade = t < 0 ? 1 : 1 - MathUtils.smoothstep(r, 40, 150);
    (revealRing.material as MeshBasicMaterial).opacity = 0.9 * fade;
    (revealGlow.material as MeshBasicMaterial).opacity = 0.12 * fade;
    revealRing.visible = revealGlow.visible = fade > 0.01;
  };

  const foamBurst = (x: number, z: number, n: number, speed: number, alpha: number) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      wake.spawn(x, z, Math.cos(a) * speed, Math.sin(a) * speed, 1.2 + Math.random() * 0.5, 0.9, alpha);
    }
  };

  // The ship moves in fixed steps of 1/60 s, but screens refresh at 60, 144 or 300 Hz. Everything is drawn at a pose
  // between the last two steps; without that the sea seems to stutter past, however fast the game runs.
  const pose = () => ({ x: boat.x, z: boat.z, heading: boat.heading });
  let stepFrom = pose();
  let stepTo = pose();
  let shown = pose();

  const update = (dt: number) => {
    time += dt;
    acc += dt;
    let impact = 0;
    // Back from the drawn pose to the real one, unless something else has moved the ship since.
    if (boat.x === shown.x && boat.z === shown.z && boat.heading === shown.heading) Object.assign(boat, stepTo);
    else stepFrom = pose();
    while (acc >= FIXED_DT) {
      stepFrom = pose();
      stepBoat(boat, sinking ? NO_CONTROLS : promoCtl ? promoCtl(boat, time) : input.controls(rig.view === 'chase' ? null : wrapAngle(boat.heading - rig.yaw)), FIXED_DT);
      impact = Math.max(impact, collideBoat(boat, colliders, Infinity));
      if (ui.openKey || photo.open) {
        // Anchored while a panel is open: the ship eases to a stop instead of drifting away from what you opened.
        const k = Math.exp(-5 * FIXED_DT);
        boat.u *= k;
        boat.w *= k;
        boat.angVel *= k;
      }
      acc -= FIXED_DT;
    }
    stepTo = pose();
    const between = acc / FIXED_DT;
    boat.x = stepFrom.x + (stepTo.x - stepFrom.x) * between;
    boat.z = stepFrom.z + (stepTo.z - stepFrom.z) * between;
    boat.heading = stepFrom.heading + wrapAngle(stepTo.heading - stepFrom.heading) * between;
    shown = pose();
    if (running && !sinking && !promo) {
      missionCtx.openKey = ui.openKey;
      const done = missions.update(missionCtx, boat, rig.yaw);
      if (done) {
        sound.chime();
        toast(done === 'all' ? `${trophyIcon} <b>All missions complete!</b> Banyuning is yours to explore.` : `${flagIcon} Mission complete: <b>${done}</b>`, 3);
      }
    }
    const fx = -Math.sin(boat.heading);
    const fz = -Math.cos(boat.heading);
    const rx = Math.cos(boat.heading);
    const rz = -Math.sin(boat.heading);
    if (impact > 2) {
      shake = Math.min(1, shake + impact / BOAT.maxSpeed);
      sound.bump(impact / BOAT.maxSpeed);
      foamBurst(boat.x + fx * 2.4, boat.z + fz * 2.4, 8, 2 + impact * 0.2, 0.7);
      if (input.isTouchUI() && impact > 5) navigator.vibrate?.(25);
    }

    // Past the edge of the map: the sea swallows the boat, then it is back at the start.
    if (!sinking && running && isOverboard(boat, WORLD_RADIUS)) {
      sinking = 0.001;
      sound.bump(0.8);
      foamBurst(boat.x, boat.z, 16, 2.6, 0.9);
      toast(`${waveIcon} Too far out. The sea pulled you under!`, 3);
      if (race.phase === 'racing') Object.assign(race, { phase: 'idle', next: 1, time: 0 });
    }
    if (sinking) {
      sinking += dt;
      boat.u *= 1 - Math.min(1, dt * 1.5);
      boat.w *= 1 - Math.min(1, dt * 1.5);
      if (Math.random() < 0.3) foamBurst(boat.x + (Math.random() - 0.5) * 2, boat.z + (Math.random() - 0.5) * 2, 3, 0.8, 0.6);
      if (sinking > 2.4 && !rescued) {
        rescued = true;
        teleport(SPAWN.x, SPAWN.z, SPAWN.heading);
      }
    }

    // Race: gates in order around the Mini-games island.
    const ev = running && !sinking && promoRaces ? stepRace(race, boat.x, boat.z, dt) : null;
    if (ev === 'start') {
      sound.chime();
      toast(`${flagIcon} ${RACES[race.course].name}! Sail through the <b>yellow</b> gates`);
    } else if (ev === 'gate') {
      sound.chime();
      foamBurst(boat.x, boat.z, 8, 2.2, 0.7);
    } else if (ev === 'finish') {
      sound.chime();
      discover('race');
      foamBurst(boat.x, boat.z, 20, 3.2, 0.9);
      const best = race.best[race.course]!;
      const record = best === race.result;
      if (record) localStorage.setItem(`raceBest:${race.course}`, String(race.result));
      toast(record ? `${trophyIcon} ${RACES[race.course].name} record: <b>${fmt(race.result!)}</b>` : `${flagIcon} Finished in <b>${fmt(race.result!)}</b> · best ${fmt(best)}`, 4);
      // A new best: offer to put it on the leaderboard (the name is only asked for here, after winning).
      if (record && leaderboardOnline && !promo) {
        const course = race.course;
        const result = race.result!;
        setTimeout(async () => {
          input.enabled = false;
          const name = await ui.askLeaderboard(RACES[course].name, fmt(result));
          input.enabled = running && !ui.openKey && !ui.mapOpen;
          if (!name) return;
          submitTime(course, result, name).then(
            (rank) => {
              toast(`${trophyIcon} You're <b>#${rank}</b> on the ${RACES[course].name} leaderboard!`, 3.5);
              ui.refreshBoard(course);
              boardCourse = RACE_IDS.indexOf(course);
              boardFlip = 0;
              loadLeaders([course]);
            },
            () => toast(`${watchIcon} Could not reach the leaderboard. Try again later.`, 3),
          );
        }, 1400);
      }
    } else if (ev === 'timeout') toast(`${watchIcon} Race timed out`);
    const racing = race.phase === 'racing';
    raceHud.hidden = !racing;
    if (racing) {
      const g = RACES[race.course].gates;
      const gate = race.next === 0 ? g.length : race.next;
      const best = race.best[race.course];
      raceHud.innerHTML = `<span>${RACES[race.course].name}</span><b>${[...fmt(race.time)].map((d) => (d > '/' && d < ':' ? `<i>${d}</i>` : d)).join('')}</b><span>Gate ${gate}/${g.length}</span>${best ? `<span>Best ${fmt(best)}</span>` : ''}`;
    }
    for (const c of courses) c.update(time, sea, race);
    for (const { sign, g } of startSigns) sign.visible = !racing && revealed(g.x, g.z) && Math.hypot(g.x - boat.x, g.z - boat.z) < 45;

    // Kraken: rises from its whirlpool when you come close, slams the boat if you get too close.
    const kev = kraken.update(dt, time, boat, sea);
    if (kev.rose) {
      shake = 1;
      sound.bump(1);
      toast(`${tentacleIcon} The <b>Kraken</b> wakes! Keep your distance, or fight back`, 3);
      discover('kraken');
    }
    if (kev.slam && !sinking) {
      shoveBoat(boat, kev.slam.x, kev.slam.z, 16);
      shake = 1;
      sound.bump(1);
      foamBurst(boat.x, boat.z, 14, 3, 0.9);
      if (input.isTouchUI()) navigator.vibrate?.(60);
    }
    // Its whirlpool: foam spiralling in, visible from a distance while it sleeps.
    const kd = Math.hypot(boat.x - KRAKEN.x, boat.z - KRAKEN.z);
    whirlClock += dt;
    if (kd < 80 && whirlClock > 0.07) {
      whirlClock = 0;
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.random() * 9;
      const sp = 3.2 - kraken.rise * 1.5;
      wake.spawn(KRAKEN.x + Math.cos(a) * r, KRAKEN.z + Math.sin(a) * r, (-Math.sin(a) * sp - Math.cos(a) * 0.9), (Math.cos(a) * sp - Math.sin(a) * 0.9), 2.2, 1.1, 0.55);
    }

    const openWater = Math.min(...ZONES.map((z) => Math.hypot(boat.x - z.x, boat.z - z.z) - z.r)) > 22 && kd > 45 && !racing && !placeAt(boat.x, boat.z);
    dolphins.update(dt, time, boat, sea, openWater && running && !sinking);
    if (dolphins.active) discover('dolphins');

    // Cannonballs in the air, and what they hit.
    for (const hit of cannons.update(dt, time, sea, particles)) {
      if (hit.kind === 'water') {
        sound.splash(0.4);
        foamBurst(hit.x, hit.z, 6, 1.6, 0.7);
      } else if (hit.kind === 'land') sound.bump(0.25);
      else if (hit.kind === 'barrel') {
        sound.crack();
        foamBurst(hit.x, hit.z, 10, 2.4, 0.8);
        const d = log.hitBarrel();
        if (d) announce(d);
        else if (!log.has('gunner') && !promo) toast(`${cannonIcon} Barrel down! <b>${log.barrels}/${BARRELS_NEEDED}</b>`, 1.6);
      } else {
        sound.bump(1);
        shake = Math.min(1, shake + 0.4);
        foamBurst(hit.x, hit.z, 10, 2.6, 0.8);
        if (kraken.hurt()) {
          foamBurst(KRAKEN.x, KRAKEN.z, 24, 5, 1);
          toast(`${tentacleIcon} The Kraken has had <b>enough</b>!`, 3);
          discover('tamer');
        }
      }
    }

    // Hidden places: the temple, the wreck, the fishing fleet, the whale and the bottles.
    const pev = places.update(dt, time, boat, sea, particles);
    const whaleD = Math.hypot(places.whale.position.x - boat.x, places.whale.position.z - boat.z);
    if (pev.breath) sound.breath(1 - whaleD / 75);
    if (pev.slap) sound.splash(1 - whaleD / 90);
    if (running && !sinking && !promo) {
      const here = placeAt(boat.x, boat.z);
      if (here && here !== 'whale') discover(here);
      if (whaleD < 19 && places.whale.visible && places.whale.position.y > -2) discover('whale');
      const bottle = pev.bottle === undefined ? undefined : content.bottles[pev.bottle];
      if (bottle && !log.hasRead(bottle.id)) {
        const d = log.readBottle(bottle.id);
        ui.letter(bottle.message, log.bottlesRead);
        sound.gangsa(4);
        sound.gangsa(6, 0.14);
        foamBurst(boat.x, boat.z, 6, 1.6, 0.6);
        announce(d);
      }
      // Bronze keys drift over from the temple.
      const templeD = Math.hypot(PLACES.pura.x - boat.x, PLACES.pura.z - boat.z);
      bellClock -= dt;
      if (templeD < 75 && bellClock <= 0) {
        bellClock = [0.4, 0.8, 0.8, 1.6, 3.2][Math.floor(Math.random() * 5)];
        bellNote = MathUtils.clamp(bellNote + Math.floor(Math.random() * 5) - 2, 0, 7);
        sound.gangsa(bellNote, 0, 0.7 * (1 - templeD / 75));
      }
    }

    // Storm at the edge of the map: the sky darkens and lightning flashes as a warning before the sea takes the ship.
    const fromCentre = Math.hypot(boat.x, boat.z);
    const stormT = MathUtils.smoothstep(fromCentre, STORM_START, WORLD_RADIUS);
    // The storm is heard before it is seen: wind and a low rumble build up as you sail towards the rim.
    const stormSound = MathUtils.smoothstep(fromCentre, STORM_START - 40, WORLD_RADIUS);
    if (Math.abs(stormSound - stormHeard) > 0.01) {
      stormHeard = stormSound;
      sound.setStorm(stormSound);
    }
    if (running && stormSound > 0.1 && Math.random() < dt * 0.1 * stormSound) sound.thunder(stormSound * 0.55, 0); // far off, unseen
    if (stormT > 0.3 && Math.random() < dt * 0.35 * stormT) {
      flash = 0.18;
      sound.thunder(0.6 + stormT * 0.4, 0.15 + Math.random() * 0.7); // the light first, then the sound
    }
    flash = Math.max(0, flash - dt);
    // Light of the moment: the time of day, darkened by the storm.
    daytime.update(dt, stormT * 0.85);
    const day = daytime.sky;
    renderSky();
    if (day.night > 0.85 && Math.abs(boat.u) > 6 && running) nightSail += dt;
    if (nightSail > 4) discover('night');
    if (stormT > 0.45) brave = true;
    if (sinking) brave = false;
    if (brave && stormT === 0) {
      brave = false;
      discover('storm');
    }
    const daylight = 1 - 0.72 * day.night;
    stormNow.copy(STORM_COLOR).multiplyScalar(daylight * daylight);
    stormFog.copy(day.horizon).lerp(stormNow, stormT * 0.85);
    (scene.background as Color).copy(stormFog);
    const fog = scene.fog as Fog;
    fog.color.copy(stormFog);
    fog.near = FOG.near - stormT * 50;
    fog.far = FOG.far - stormT * 90;
    water.uniforms.uFog.value.copy(stormFog);
    water.uniforms.uFogNear.value = fog.near;
    water.uniforms.uFogFar.value = fog.far;
    water.light(day, stormT);
    hemi.color.copy(day.sky);
    hemi.groundColor.copy(day.ground);
    hemi.intensity = day.fill * (1 - 0.5 * stormT) + (flash > 0 ? 2.2 : 0);
    sun.color.copy(day.sun);
    sun.intensity = day.sunPower * (1 - 0.6 * stormT);
    // Stirred plankton glows at night, so the ship leaves a trail of light.
    wake.tint.copy(day.sea).lerp(PLANKTON, day.night * day.night * 0.8);
    storm.update(time, boat.x, boat.z, stormT, flash > 0 ? 0.6 + flash * 2 : 0, fog, camera, daylight);
    stormEl.style.opacity = String(stormT);
    if (running && !sinking && stormT > 0.05 && !stormWarned) {
      stormWarned = true;
      toast(`${stormIcon} <b>Storm ahead!</b> Turn back, or the sea will take your ship.`, 3.4);
      if (input.isTouchUI()) navigator.vibrate?.([30, 60, 30]);
    }
    if (stormT === 0) stormWarned = false;

    // Boat: ride the wave (height, pitch and roll from the surface slope), bow up under throttle, lean into turns, hop.
    const w = sea(boat.x, boat.z);
    const slopeF = w.sx * fx + w.sz * fz;
    const slopeR = w.sx * rx + w.sz * rz;
    const accel = (boat.u - prevU) / Math.max(dt, 1e-3);
    prevU = boat.u;
    pitch = MathUtils.lerp(pitch, MathUtils.clamp((boat.u / BOAT.maxSpeed) * 0.06 + accel * 0.004, -0.12, 0.2), 1 - Math.exp(-6 * dt));
    const prevHop = hop;
    hop = Math.max(0, hop - dt * 2.5);
    if (prevHop > 0 && hop === 0) foamBurst(boat.x, boat.z, 12, 2.4, 0.8);
    const hopY = hop > 0 ? Math.sin((1 - hop) * Math.PI) * 1.2 : 0;
    const sinkY = sinking ? -sinking * sinking * 1.1 : 0;
    ship.root.position.set(boat.x, w.h + 0.12 + hopY + sinkY, boat.z);
    ship.root.rotation.y = boat.heading;
    ship.body.rotation.x = pitch + Math.atan(slopeF) * 0.9 - sinking * 0.35;
    kick = Math.max(0, kick - dt * 1.8);
    ship.body.rotation.z = MathUtils.clamp(boat.angVel * boat.u * 0.012, -0.25, 0.25) + Math.atan(slopeR) * 0.9 + Math.sin(kick * 9) * kick * 0.07;
    ship.sail.rotation.y = 0.22 + Math.sin(time * 0.9) * 0.04 + MathUtils.clamp(boat.angVel * 0.15, -0.2, 0.2);
    ship.waveFlag(time);
    boatShadow.position.set(boat.x, w.h + 0.16, boat.z);
    boatShadow.rotation.y = boat.heading;
    boatShadow.visible = (hop === 0 || hopY < 0.6) && !sinking;

    // Guide arrow: next gate while racing, the start gate when nearby.
    // Only while racing: a new visitor is left to explore, never pointed at a race.
    // Otherwise it points at the current mission's target while the mission card is open.
    const missionGoal = racing || promo ? null : missions.target;
    const goal = missionGoal ?? RACES[race.course].gates[racing ? race.next : 0];
    const showArrow = running && !sinking && !ui.openKey && !photo.open && (racing || (!!missionGoal && Math.hypot(missionGoal.x - boat.x, missionGoal.z - boat.z) > 10));
    arrow.update(time, boat.x, w.h, boat.z, goal.x, goal.z, showArrow);

    // Wake: foam peeling off the stern and the bow in a V, plus small ripples when drifting.
    const speed = Math.abs(boat.u);
    wakeClock += dt;
    if (wakeClock > 0.05) {
      wakeClock = 0;
      const k = Math.min(1, speed / 8);
      if (speed > 1.2 && !sinking) {
        for (const side of [-1, 1]) {
          const out = 0.8 + speed * 0.07;
          wake.spawn(boat.x - fx * 2.5 + rx * side * 0.4, boat.z - fz * 2.5 + rz * side * 0.4, rx * side * out - fx * 0.4, rz * side * out - fz * 0.4, 2.3, 1.0 + speed * 0.05, 0.6 * k);
          wake.spawn(boat.x + fx * 2.0 + rx * side * 0.5, boat.z + fz * 2.0 + rz * side * 0.5, rx * side * (1.3 + speed * 0.09), rz * side * (1.3 + speed * 0.09), 1.0, 0.7, 0.5 * k);
          wake.spawn(boat.x + fx * 0.6 + rx * side * 1.15, boat.z + fz * 0.6 + rz * side * 1.15, rx * side * 0.6, rz * side * 0.6, 0.8, 0.5, 0.45 * k);
        }
      } else if (Math.random() < 0.08) {
        const side = Math.random() < 0.5 ? -1 : 1;
        wake.spawn(boat.x + rx * side * 1.2, boat.z + rz * side * 1.2, rx * side * 0.3, rz * side * 0.3, 1.8, 0.8, 0.25);
      }
    }
    wake.update(dt, seaHeight);
    const sp = Math.round(Math.min(1, speed / BOAT.maxSpeed) * 50) / 50;
    if (sp !== lastSpeed) {
      sound.setSpeed(sp);
      lastSpeed = sp;
    }

    // Camera
    const v = boatVelocity(boat);
    // With a panel open, shift the view so the boat stays visible beside the side sheet / above the bottom sheet.
    const sheet = innerWidth <= 640;
    const shift = { x: ui.openKey && !sheet ? 9 * rig.zoom : 0, y: ui.openKey && sheet ? 15 * rig.zoom : 0 };
    if (running) introZoom += (1 - introZoom) * (1 - Math.exp(-1.6 * dt));
    shake = Math.max(0, shake - dt * 2.5);
    updateReveal(dt);
    rig.update(dt, { x: boat.x, z: boat.z, vx: v.x, vz: v.z, heading: boat.heading }, shift, introZoom, overLand);
    camera.position.x += (Math.random() - 0.5) * shake * 0.8;
    camera.position.y += (Math.random() - 0.5) * shake * 0.8;
    if (debug) (window as unknown as { __camHook?: (cam: typeof camera, t: number) => void }).__camHook?.(camera, time);
    promoCam?.(camera, boat, time);
    sky.update(camera.position, dt, day, stormT * 0.85);

    // Sun and its shadow frustum follow the view (snapped to whole metres to avoid shimmering).
    const sx = Math.round(target.x);
    const sz = Math.round(target.z);
    sun.position.set(sx + SUN_DIR.x * 90, SUN_DIR.y * 90, sz + SUN_DIR.z * 90);
    sun.target.position.set(sx, 0, sz);

    water.uniforms.uTime.value = time;
    water.follow(target.x, target.z);
    wind.value = time;
    world.update(time, day.night);
    buoys.update(sea, time);
    ship.lantern.getWorldPosition(lantern).y += 1.3;
    lamps.update(time, day.night, camera.position, water.uniforms, lantern, revealed);
    const pxScale = (renderer.domElement.height * 0.5) / Math.tan(MathUtils.degToRad(camera.fov / 2));
    fireflies.update(time, day.night, pxScale);
    particles.update(dt, daylightTint.copy(day.sea).multiplyScalar(1 - 0.35 * stormT), pxScale);

    // Markers: prompt for the nearest one, titles for the ones around the boat.
    near = running && !ui.openKey && !photo.open ? nearestMarker(markers, boat.x, boat.z) : null;
    const boardD = Math.hypot(RACE_BOARD.x - boat.x, RACE_BOARD.z - boat.z);
    nearBoard = running && !ui.openKey && !photo.open && !racing && boardD < TRIGGER_RADIUS + 3;
    // Something to shoot at abeam: the fire button lights up, and until the first hit a prompt says what it does.
    const aimed = running && !sinking && !ui.openKey && !photo.open && !promo && cannons.aimed(boat, krakenAim());
    document.documentElement.classList.toggle('target-near', aimed);
    const teach = aimed && !log.barrels && !log.has('gunner') && !log.has('tamer');
    ui.setPrompt(near ?? (nearBoard ? { key: 'races', title: 'Races' } : teach ? { key: 'fire', title: 'Fire the cannons!', fire: true } : null));
    raftYaw = wrapAngle(raftYaw + wrapAngle(rig.yaw - raftYaw) * (1 - Math.exp(-1.2 * dt))); // the raft swings round to face the camera
    raceOffice.update(sea, RACE_BOARD.x, RACE_BOARD.z, raftYaw, time);
    raftColliders.forEach((c, i) => Object.assign(c, { x: RACE_BOARD.x + Math.cos(raftYaw) * (i ? 2.4 : -2.4), z: RACE_BOARD.z - Math.sin(raftYaw) * (i ? 2.4 : -2.4) }));
    boardFlip += dt;
    if (boardFlip > 7) {
      boardFlip = 0;
      boardCourse = (boardCourse + 1) % RACE_IDS.length;
      if (boardD < 90) paintLeaders();
    }
    // The crown, once every treasure has been found.
    if (!crowned && running && ui.allFound) {
      crowned = true;
      crown.visible = true;
      if (!promo) toast(`${trophyIcon} <b>Every treasure found!</b> You're the king of Banyuning.`, 4);
      discover('crown');
    }
    if (crown.visible) {
      crown.position.set(Math.cos(time * 1.4) * 0.12, Math.sin(time * 2.2) * 0.06, Math.sin(time * 1.4) * 0.12);
      crown.rotation.y = time * 2.2;
      crown.rotation.z = Math.sin(time * 1.3) * 0.12;
    }
    raceBoardLabel.visible = revealed(RACE_BOARD.x, RACE_BOARD.z) && !racing && boardD < 30;
    ui.setBoatOnMap(boat.x, boat.z, boat.heading);
    for (let i = 0; i < markers.length; i++) {
      markerLabels[i].visible = revealed(markers[i].x, markers[i].z) && Math.hypot(markers[i].x - boat.x, markers[i].z - boat.z) < 26;
    }
    // The island's name steps aside for the names of its buoys.
    if (!pops.length) zoneLabels.forEach((l, i) => (l.visible = Math.hypot(ZONES[i].x - boat.x, ZONES[i].z - boat.z) > ZONES[i].r + 11));
    // Photos and promo footage can go without the floating names.
    if (photo.open || (promo && !promoLabels)) for (const l of allLabels) l.visible = false;
    for (const l of allLabels) if (!pops.length || !zoneLabels.includes(l)) fitLabel(l, camera.position, 24);
  };

  const allLabels = [...markerLabels, ...zoneLabels, ...startSigns.map((s) => s.sign), raceBoardLabel];

  // Shadows and the mirror image are half the work of a frame, so they take turns: one frame redraws the shadows, the
  // next one the reflection. The light version has no mirror and skips the shadows of small parts.
  renderer.shadowMap.autoUpdate = false;
  let drawn = 0;
  const draw = () => {
    renderer.shadowMap.needsUpdate = drawn % QUALITY.shadowEvery === 0;
    if (drawn % 2 || !drawn) mirror?.render(renderer, scene, camera);
    drawn++;
    renderer.render(scene, camera);
  };
  if (QUALITY.lite) {
    const size = new Vector3();
    scene.updateMatrixWorld();
    scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.castShadow || (mesh as InstancedMesh).isInstancedMesh) return;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      if (mesh.geometry.boundingSphere!.radius * mesh.getWorldScale(size).x < 0.6) mesh.castShadow = false;
    });
  }
  const governor = new ResolutionGovernor(dpr, Math.min(dpr, QUALITY.minDpr));
  const pacer = new FramePacer();

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!pacer.due(now)) return;
    const dt = Math.min((now - last) / 1000, 0.1); // clamp after hitches/tab switches
    last = now;
    update(dt);
    draw();
    const ratio = running ? governor.sample(dt) : null;
    if (ratio) renderer.setPixelRatio((dpr = ratio));
    if (fpsEl) {
      frames++;
      fpsTime += dt;
      if (fpsTime > 0.5) {
        fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${renderer.info.render.calls} calls · ${Math.round(renderer.info.render.triangles / 1000)}k tris · ${QUALITY.lite ? 'lite' : 'full'} ${dpr.toFixed(2)}x`;
        frames = fpsTime = 0;
      }
    }
  };

  // Stop rendering (and the music) completely while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (running) sound.pause(document.hidden);
    if (document.hidden || promo) cancelAnimationFrame(raf);
    else {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });

  // Get everything ready while the little ship is still on its way across the chart: compile the shaders, then draw the whole world once, hidden and
  // far away things too. Whatever is left for later would freeze the picture right after setting sail.
  update(0);
  loadChartFont(); // in time for the start prompt: swapping it in later would redraw every card under sail
  await surfacesReady(2000); // a texture that comes later has its shaders made all over again
  const compiled = renderer.compileAsync(scene, camera);
  if (!promo) sound.prepare(); // while the graphics driver is busy
  await compiled;
  onProgress(0.94);
  await new Promise((r) => setTimeout(r, 0));
  const skipped: { o: Object3D; visible: boolean; culled: boolean }[] = [];
  scene.traverse((o) => {
    if (o.visible && !o.frustumCulled) return;
    skipped.push({ o, visible: o.visible, culled: o.frustumCulled });
    o.visible = true;
    o.frustumCulled = false;
  });
  draw();
  for (const { o, visible, culled } of skipped) Object.assign(o, { visible, frustumCulled: culled });
  applyReveal(0); // hide the world: only the small ship in its ring shows until the start
  onProgress(1);
  // Render the waiting scene right away (the ship bobs in its ring behind the start prompt).
  last = performance.now();
  if (!promo) raf = requestAnimationFrame(frame);

  if (promo)
    Object.assign(window, {
      __promo: {
        boat, race, markers, RACES, KRAKEN, ZONES, SPAWN, RACE_BOARD, camera,
        get time() { return time; },
        get sinking() { return sinking; },
        advance(dt: number) { update(dt); draw(); },
        setControls(f: typeof promoCtl) { promoCtl = f; },
        setCamera(f: typeof promoCam) { promoCam = f; },
        setRaces(on: boolean) { promoRaces = on; },
        setLabels(on: boolean) { promoLabels = on; },
        setToasts(on: boolean) { promoToasts = on; if (!on) toastEl.hidden = true; },
        teleport(x: number, z: number, heading: number) {
          Object.assign(boat, createBoat(x, z, heading));
          rig.jump(x, z, heading);
          sinking = 0;
        },
        setView(v: View) { rig.setView(v, true); },
        openMarker(key: string) { const m = markers.find((k) => k.key === key); if (m) openPanel(m, false); },
        openRaces() { ui.openRaces(race.best); },
        closePanel() { if (ui.openKey) { ui.closePanel(); input.enabled = true; } },
        hop() { hop = 1; },
        resetRace() { Object.assign(race, { phase: 'idle', next: 1, time: 0 }); },
        setBest(id: 'lap' | 'grand', v: number | null) { race.best[id] = v; },
        renderAudio: (seconds: number, events: [number, string, number?][], bpm: number) => Soundtrack.renderOffline(seconds, events, bpm),
      },
    });

  return {
    input,
    start(mode: MissionMode = 'play') {
      if (running) return;
      running = true;
      if (!promo) missions.start(mode);
      loadLeaders();
      input.enabled = true;
      ui.enabled = true;
      if (!promo) sound.start();
      revealT = 0;
      if (deepLink) setTimeout(() => openPanel(deepLink, false), 1600);
    },
  };
}
