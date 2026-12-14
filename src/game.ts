import {
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { Input } from './input';
import {
  approachPoint,
  buildMarkers,
  content,
  MARKER_RADIUS,
  markerFromHash,
  nearestMarker,
  SPAWN,
  WORLD_RADIUS,
  zoneEntry,
  ZONES,
  type Marker,
  type Section,
  type ZoneId,
} from './layout';
import { BOAT, boatVelocity, collideBoat, createBoat, FIXED_DT, stepBoat, type CircleCollider } from './sim';
import { UI } from './ui';

// ---------------------------------------------------------------- palette & layout (graybox)

const PALETTE = {
  fog: '#a9dde0',
  deep: '#1b6f8c',
  shallow: '#43c2c4',
  foam: '#f4fbf6',
  sand: '#f1d49b',
  grass: '#7fbf5a',
  tree: '#3f8f4a',
  rock: '#8b8f98',
  hull: '#f5efe2',
  trim: '#d8432f',
  wood: '#7a4f2e',
  sail: '#f2a13a',
};

const SECTION_COLOR: Record<Section, string> = {
  profile: '#f2a13a',
  experience: '#d8432f',
  projects: '#f6d743',
  skills: '#5bb85d',
  achievements: '#b678e0',
  contact: '#ffffff',
};

/** Deterministic PRNG so the graybox world looks the same on every visit. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scatterRocks(count: number, avoid: readonly { x: number; z: number }[]): CircleCollider[] {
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
      ZONES.every((i) => Math.hypot(x - i.x, z - i.z) > i.r + r + 9) &&
      avoid.every((m) => Math.hypot(x - m.x, z - m.z) > r + 9) &&
      rocks.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + r + 6);
    if (clear) rocks.push({ x, z, r });
  }
  return rocks;
}

// ---------------------------------------------------------------- water

/** Same function as the GLSL below, so the boat bobs exactly on the rendered surface. */
export function waveHeight(x: number, z: number, t: number): number {
  return 0.25 * Math.sin(0.18 * x + 1.1 * t) + 0.18 * Math.sin(0.23 * z + 0.9 * t + 1.3) + 0.08 * Math.sin(0.5 * (x + z) + 1.7 * t);
}

const MAX_ISLANDS = 12;

function createWater(islands: readonly CircleCollider[]) {
  const geo = new PlaneGeometry(WORLD_RADIUS * 3, WORLD_RADIUS * 3, 160, 160);
  geo.rotateX(-Math.PI / 2);
  const uIslands = Array.from({ length: MAX_ISLANDS }, (_, i) => {
    const c = islands[i];
    return c ? new Vector4(c.x, c.z, c.r, 0) : new Vector4(1e5, 1e5, 0, 0);
  });
  const mat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new Color(PALETTE.deep) },
      uShallow: { value: new Color(PALETTE.shallow) },
      uFoam: { value: new Color(PALETTE.foam) },
      uFog: { value: new Color(PALETTE.fog) },
      uFogNear: { value: 70 },
      uFogFar: { value: 190 },
      uIslands: { value: uIslands },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying float vDepth;
      float wave(vec2 p, float t) {
        return 0.25 * sin(0.18 * p.x + 1.1 * t) + 0.18 * sin(0.23 * p.y + 0.9 * t + 1.3) + 0.08 * sin(0.5 * (p.x + p.y) + 1.7 * t);
      }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.y += wave(w.xz, uTime);
        vWorld = w.xyz;
        vec4 mv = viewMatrix * w;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeep, uShallow, uFoam, uFog;
      uniform float uFogNear, uFogFar;
      uniform vec4 uIslands[${MAX_ISLANDS}];
      varying vec3 vWorld;
      varying float vDepth;
      void main() {
        float d = 1e5;
        for (int i = 0; i < ${MAX_ISLANDS}; i++) {
          d = min(d, length(vWorld.xz - uIslands[i].xy) - uIslands[i].z);
        }
        float shallow = 1.0 - smoothstep(0.0, 16.0, d);
        vec3 col = mix(uDeep, uShallow, shallow * 0.9);
        col += smoothstep(0.3, 0.55, vWorld.y) * 0.08;          // lighter crests
        float rings = step(0.9, sin(d * 1.3 - uTime * 1.8) * 0.5 + 0.5) * (1.0 - smoothstep(1.0, 7.0, d));
        float shore = 1.0 - smoothstep(0.2, 1.6, d);
        col = mix(col, uFoam, clamp(shore + rings * 0.7, 0.0, 1.0));
        gl_FragColor = vec4(mix(col, uFog, smoothstep(uFogNear, uFogFar, vDepth)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new Mesh(geo, mat);
}

// ---------------------------------------------------------------- graybox props

const lambert = (color: string) => new MeshLambertMaterial({ color, flatShading: true });

function createIsland(r: number, seed: number) {
  const g = new Group();
  const sand = new Mesh(new CylinderGeometry(r * 0.92, r, 2.2, 20), lambert(PALETTE.sand));
  sand.position.y = -0.5;
  const grass = new Mesh(new CylinderGeometry(r * 0.62, r * 0.75, 1.2, 16), lambert(PALETTE.grass));
  grass.position.y = 0.9;
  g.add(sand, grass);
  const rand = rng(seed);
  const trees = new InstancedMesh(new ConeGeometry(1, 3.2, 6), lambert(PALETTE.tree), 6);
  const o = new Object3D();
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * r * 0.5;
    const s = 0.7 + rand() * 0.6;
    o.position.set(Math.cos(a) * d, 2.9 * s, Math.sin(a) * d);
    o.scale.setScalar(s);
    o.updateMatrix();
    trees.setMatrixAt(i, o.matrix);
  }
  g.add(trees);
  return g;
}

function createRocks(rocks: readonly CircleCollider[]) {
  const mesh = new InstancedMesh(new IcosahedronGeometry(1, 0), lambert(PALETTE.rock), rocks.length);
  const rand = rng(99);
  const o = new Object3D();
  rocks.forEach((c, i) => {
    o.position.set(c.x, 0, c.z);
    o.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    o.scale.set(c.r * 1.05, c.r * (0.8 + rand() * 0.6), c.r * 1.05);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  return mesh;
}

/** One buoy per marker: two instanced meshes (body + coloured top), so 2 draw calls for all of them. */
function createBuoys(markers: readonly Marker[]) {
  const n = markers.length;
  const body = new InstancedMesh(new CylinderGeometry(0.55, 0.8, 1.6, 8), lambert('#f4efe6'), n);
  const top = new InstancedMesh(new ConeGeometry(0.6, 1.1, 8), new MeshLambertMaterial({ flatShading: true }), n);
  const o = new Object3D();
  const color = new Color();
  markers.forEach((m, i) => {
    const s = m.featured ? 1.25 : 1;
    o.position.set(m.x, 0.4, m.z);
    o.scale.setScalar(s);
    o.updateMatrix();
    body.setMatrixAt(i, o.matrix);
    o.position.y = 0.4 + 1.3 * s;
    o.updateMatrix();
    top.setMatrixAt(i, o.matrix);
    top.setColorAt(i, color.set(SECTION_COLOR[m.section]));
  });
  const group = new Group();
  group.add(body, top);
  return group;
}

/** Graybox jukung: hull, two outriggers (cadik), crossbars, mast and a triangular sail. */
function createJukung() {
  const root = new Group();
  const body = new Group();
  root.add(body);

  const hull = new Mesh(new SphereGeometry(1, 14, 8), lambert(PALETTE.hull));
  hull.scale.set(0.62, 0.42, 2.4);
  const trim = new Mesh(new BoxGeometry(1.0, 0.12, 3.8), lambert(PALETTE.trim));
  trim.position.y = 0.32;
  body.add(hull, trim);

  const wood = lambert(PALETTE.wood);
  for (const side of [-1, 1]) {
    const float = new Mesh(new CylinderGeometry(0.13, 0.13, 3.6, 6), wood);
    float.rotation.x = Math.PI / 2;
    float.position.set(side * 2.1, 0.05, 0);
    body.add(float);
  }
  for (const z of [-0.9, 0.9]) {
    const bar = new Mesh(new BoxGeometry(4.3, 0.08, 0.1), wood);
    bar.position.set(0, 0.5, z);
    body.add(bar);
  }
  const mast = new Mesh(new CylinderGeometry(0.05, 0.06, 3.2, 5), wood);
  mast.position.set(0, 1.9, -0.4);
  body.add(mast);
  const tri = new Shape();
  tri.moveTo(0, 0);
  tri.lineTo(0, 2.8);
  tri.lineTo(1.7, 0.2);
  tri.closePath();
  const sail = new Mesh(new ShapeGeometry(tri), new MeshLambertMaterial({ color: PALETTE.sail, side: DoubleSide }));
  sail.rotation.y = Math.PI / 2 + 0.55; // sail plane runs along the hull, trimmed out so it reads from above
  sail.position.set(0, 0.6, -0.4);
  body.add(sail);

  return { root, body };
}

/** Text lying flat on the water (placeholder until the 3D letters of the M3 reveal). */
function createFloorText(text: string, width: number) {
  const tex = labelTexture(text);
  const mesh = new Mesh(
    new PlaneGeometry(width, width / (tex.image.width / tex.image.height)),
    new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.6;
  return mesh;
}

function createLabel(text: string, scale = 1) {
  const map = labelTexture(text);
  const s = new Sprite(new SpriteMaterial({ map, depthWrite: false }));
  const aspect = map.image.width / map.image.height;
  s.scale.set(4 * aspect * scale, 4 * scale, 1);
  return s;
}

const LABEL_FONT = '700 64px system-ui, sans-serif';

function labelTexture(text: string) {
  const c = document.createElement('canvas');
  const measure = c.getContext('2d')!;
  measure.font = LABEL_FONT;
  // Canvas width follows the text so long titles are not clipped (power of two keeps mipmaps happy).
  c.width = Math.max(512, 2 ** Math.ceil(Math.log2(measure.measureText(text).width + 48)));
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = LABEL_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(16, 60, 78, 0.85)';
  ctx.strokeText(text, c.width / 2, 64);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, c.width / 2, 64);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------- game

export interface Game {
  start(): void;
  input: Input;
}

export async function createGame(canvas: HTMLCanvasElement, hud: HTMLElement, onProgress: (p: number) => void): Promise<Game> {
  const dprCap = Math.min(devicePixelRatio || 1, 2);
  const renderer = new WebGLRenderer({ canvas, antialias: dprCap < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dprCap);
  renderer.setSize(innerWidth, innerHeight, false);

  const scene = new Scene();
  scene.background = new Color(PALETTE.fog);
  scene.fog = new Fog(PALETTE.fog, 70, 190);
  scene.add(new HemisphereLight('#fff6e3', '#2c7590', 1.6));
  const sun = new DirectionalLight('#fff0d4', 1.8);
  sun.position.set(30, 60, 20);
  scene.add(sun);

  const camera = new PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 400);
  onProgress(0.65);

  // World
  const markers = buildMarkers(content);
  const islandColliders: CircleCollider[] = ZONES.map((i) => ({ x: i.x, z: i.z, r: i.r }));
  const rocks = scatterRocks(34, markers);
  const buoyColliders = markers.map((m) => ({ x: m.x, z: m.z, r: MARKER_RADIUS * (m.featured ? 1.25 : 1) }));
  const colliders = [...islandColliders, ...rocks, ...buoyColliders];
  const water = createWater(islandColliders);
  scene.add(water);
  scene.add(createBuoys(markers));
  // Marker titles float above the buoys; only nearby ones are shown.
  const markerLabels = markers.map((m) => {
    const label = createLabel(m.title, m.featured ? 0.5 : 0.4);
    label.position.set(m.x, m.featured ? 4.6 : 3.8, m.z);
    label.visible = false;
    scene.add(label);
    return label;
  });
  ZONES.forEach((i, n) => {
    const island = createIsland(i.r, n + 1);
    island.position.set(i.x, 0, i.z);
    const label = createLabel(i.label, 0.9);
    label.position.set(0, 9, 0);
    island.add(label);
    scene.add(island);
  });
  scene.add(createRocks(rocks));
  const title = createFloorText('BAGUS WEDANTA', 30);
  title.position.x = SPAWN.x;
  title.position.z = SPAWN.z - 13;
  scene.add(title);
  onProgress(0.8);

  const boat = createBoat(SPAWN.x, SPAWN.z, SPAWN.heading);
  const jukung = createJukung();
  scene.add(jukung.root);

  // Camera rig: fixed world orientation, follows with damping and a small look-ahead.
  const OFFSET = new Vector3(0, 30, 24);
  const target = new Vector3(boat.x, 0, boat.z);

  const input = new Input(hud);
  let hop = 0;
  let near: Marker | null = null;
  let running = false;

  /** Moves the boat instantly (behind a short fade) and snaps the camera. */
  const teleport = (x: number, z: number, heading: number) => {
    const html = document.documentElement;
    html.classList.add('fading');
    const apply = () => {
      Object.assign(boat, createBoat(x, z, heading));
      target.set(x, 0, z);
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
    onClosePanel: () => closePanel(),
    onTravel: (id: ZoneId) => {
      const m = zoneEntry(markers, id);
      if (m) return travelTo(m);
      const z = ZONES.find((zz) => zz.id === id)!; // zone without markers yet (mini-games)
      const d = Math.hypot(z.x, z.z) || 1;
      teleport(z.x - (z.x / d) * (z.r + 8), z.z - (z.z / d) * (z.r + 8), Math.atan2(-z.x / d, -z.z / d));
    },
    onMapToggle: (open) => {
      input.enabled = running && !open && !ui.openKey;
      if (open) ui.setBoatOnMap(boat.x, boat.z);
    },
  });

  // Panel open/close keeps the URL hash in sync (#projects/kawal), so links are shareable and Back closes it.
  const openPanel = (m: Marker, pushHistory = true) => {
    ui.openPanel(m);
    input.enabled = false;
    if (pushHistory && location.hash !== `#${m.key}`) history.pushState({ panel: m.key }, '', `#${m.key}`);
  };
  const closePanel = () => {
    if (!ui.openKey) return;
    ui.closePanel();
    input.enabled = running && !ui.mapOpen;
    if (history.state?.panel) history.back();
    else if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  };
  addEventListener('popstate', () => {
    const m = markerFromHash(markers, location.hash);
    if (m) {
      travelTo(m);
      openPanel(m, false);
    } else if (ui.openKey) {
      ui.closePanel();
      input.enabled = running && !ui.mapOpen;
    }
  });

  input.onReset = () => teleport(SPAWN.x, SPAWN.z, SPAWN.heading);
  input.onAction = () => {
    if (near) openPanel(near);
    else hop = hop > 0 ? hop : 1; // a little jump when there is nothing to open
  };

  // Deep link: start right in front of the marker; the panel opens once the scene is revealed.
  const deepLink = markerFromHash(markers, location.hash);
  if (deepLink) travelTo(deepLink);
  let zoom = 1;
  let introZoom = 0.42; // starts close above the jukung, then eases out (a taste of the M3 reveal)
  let shake = 0;

  addEventListener(
    'wheel',
    (e) => {
      zoom = MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.001), 0.6, 1.6);
    },
    { passive: true },
  );

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // Portrait screens see less sideways, so widen the view a bit.
    camera.fov = camera.aspect < 1 ? 52 : 40;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const debug = new URLSearchParams(location.search).has('debug');
  const fpsEl = debug ? hud.appendChild(Object.assign(document.createElement('div'), { id: 'fps' })) : null;
  let frames = 0;
  let fpsTime = 0;

  let time = 0;
  let acc = 0;
  let last = 0;
  let raf = 0;
  let prevU = 0;
  let pitch = 0;

  const update = (dt: number) => {
    time += dt;
    acc += dt;
    let impact = 0;
    while (acc >= FIXED_DT) {
      stepBoat(boat, input.controls(boat.heading), FIXED_DT);
      impact = Math.max(impact, collideBoat(boat, colliders, WORLD_RADIUS));
      acc -= FIXED_DT;
    }
    if (impact > 2) {
      shake = Math.min(1, shake + impact / BOAT.maxSpeed);
      if (input.isTouchUI() && impact > 5) navigator.vibrate?.(25);
    }

    // Boat visuals: bob on the wave, bow up under acceleration, lean into turns, hop on action.
    const accel = (boat.u - prevU) / Math.max(dt, 1e-3);
    prevU = boat.u;
    pitch = MathUtils.lerp(pitch, MathUtils.clamp((boat.u / BOAT.maxSpeed) * 0.06 + accel * 0.004, -0.12, 0.2), 1 - Math.exp(-6 * dt));
    hop = Math.max(0, hop - dt * 2.5);
    const hopY = hop > 0 ? Math.sin((1 - hop) * Math.PI) * 1.2 : 0;
    jukung.root.position.set(boat.x, waveHeight(boat.x, boat.z, time) + 0.1 + hopY, boat.z);
    jukung.root.rotation.y = boat.heading;
    jukung.body.rotation.x = pitch + Math.sin(time * 1.7) * 0.03;
    jukung.body.rotation.z = MathUtils.clamp(boat.angVel * boat.u * 0.012, -0.25, 0.25) + Math.sin(time * 1.3) * 0.03;

    // Camera
    const v = boatVelocity(boat);
    const k = 1 - Math.exp(-5 * dt);
    // With a panel open, shift the view so the boat stays visible beside the side sheet / above the bottom sheet.
    const sheet = innerWidth <= 640;
    const shiftX = ui.openKey && !sheet ? 9 * zoom : 0;
    const shiftZ = ui.openKey && sheet ? 15 * zoom : 0;
    target.x += (boat.x + v.x * 0.45 + shiftX - target.x) * k;
    target.z += (boat.z + v.z * 0.45 + shiftZ - target.z) * k;
    if (running) introZoom += (1 - introZoom) * (1 - Math.exp(-1.6 * dt));
    shake = Math.max(0, shake - dt * 2.5);
    camera.position.copy(OFFSET).multiplyScalar(zoom * introZoom).add(target);
    camera.position.x += (Math.random() - 0.5) * shake * 0.8;
    camera.position.y += (Math.random() - 0.5) * shake * 0.8;
    camera.lookAt(target);

    (water.material as ShaderMaterial).uniforms.uTime.value = time;

    // Markers: prompt for the nearest one, titles for the ones around the boat.
    near = running && !ui.openKey ? nearestMarker(markers, boat.x, boat.z) : null;
    ui.setPrompt(near);
    ui.setBoatOnMap(boat.x, boat.z);
    for (let i = 0; i < markers.length; i++) {
      markerLabels[i].visible = Math.hypot(markers[i].x - boat.x, markers[i].z - boat.z) < 26;
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1); // clamp after hitches/tab switches
    last = now;
    update(dt);
    renderer.render(scene, camera);
    if (fpsEl) {
      frames++;
      fpsTime += dt;
      if (fpsTime > 0.5) {
        fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${renderer.info.render.calls} calls`;
        frames = fpsTime = 0;
      }
    }
  };

  // Stop rendering completely while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!running) return;
    if (document.hidden) cancelAnimationFrame(raf);
    else {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });

  // Warm up shaders and draw one frame now so the start does not stutter.
  update(0);
  renderer.compile(scene, camera);
  renderer.render(scene, camera);
  onProgress(1);

  return {
    input,
    start() {
      if (running) return;
      running = true;
      input.enabled = true;
      ui.enabled = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
      if (deepLink) setTimeout(() => openPanel(deepLink, false), 1600);
    },
  };
}
