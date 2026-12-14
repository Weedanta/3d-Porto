import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  CanvasTexture,
  Float32BufferAttribute,
} from 'three';
import { Soundtrack } from './audio';
import { detectTouchUI, Input } from './input';
import {
  approachPoint,
  buildMarkers,
  content,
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
  type Section,
  type ZoneId,
} from './layout';
import { BOAT, boatVelocity, collideBoat, createBoat, FIXED_DT, stepBoat, type BlobCollider, type CircleCollider } from './sim';
import { UI } from './ui';
import { buildShoreField, createWater, damping, SUN_DIR, waveSample, type WaveSample } from './water';
import { buildWorld, createBlobShadow, createJukung, createWake, wind } from './world';

const FOG = { color: '#b9e2e2', near: 80, far: 215 };

const SECTION_COLOR: Record<Section, string> = {
  profile: '#f2a13a',
  experience: '#d8432f',
  projects: '#f6d743',
  skills: '#5bb85d',
  achievements: '#b678e0',
  contact: '#ffffff',
};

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

/** One buoy per marker: striped body + coloured cap, two instanced meshes that bob on the waves. */
function createBuoys(markers: readonly Marker[]) {
  const n = markers.length;
  const bodyGeo = new CylinderGeometry(0.55, 0.8, 1.6, 10);
  const cols: number[] = [];
  const white = new Color('#f4efe6');
  const red = new Color('#d8432f');
  const p = bodyGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const c = p.getY(i) > 0.1 && p.getY(i) < 0.5 ? red : white;
    cols.push(c.r, c.g, c.b);
  }
  bodyGeo.setAttribute('color', new Float32BufferAttribute(cols, 3));
  const body = new InstancedMesh(bodyGeo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }), n);
  const top = new InstancedMesh(new ConeGeometry(0.6, 1.1, 8), new MeshLambertMaterial({ flatShading: true }), n);
  body.castShadow = top.castShadow = true;
  const color = new Color();
  markers.forEach((m, i) => top.setColorAt(i, color.set(SECTION_COLOR[m.section])));
  const group = new Group();
  group.add(body, top);
  const o = new Object3D();
  const up = new Vector3();
  return {
    group,
    update(sample: (x: number, z: number) => WaveSample, t: number) {
      markers.forEach((m, i) => {
        const s = m.featured ? 1.25 : 1;
        const w = sample(m.x, m.z);
        o.position.set(m.x, w.h + 0.25, m.z);
        o.rotation.set(-w.sz * 0.8 + Math.sin(t * 1.3 + i) * 0.04, 0, w.sx * 0.8);
        o.scale.setScalar(s);
        o.updateMatrix();
        body.setMatrixAt(i, o.matrix);
        up.set(0, 1.3 * s, 0).applyEuler(o.rotation);
        o.position.add(up);
        o.updateMatrix();
        top.setMatrixAt(i, o.matrix);
      });
      body.instanceMatrix.needsUpdate = true;
      top.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Text lying on the water (placeholder until the 3D letters of the M3 reveal). */
function createFloorText(text: string, width: number) {
  const tex = labelTexture(text);
  const mesh = new Mesh(
    new PlaneGeometry(width, width / (tex.image.width / tex.image.height)),
    new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 1.0; // above the highest crest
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
  const touch = detectTouchUI();
  const dprCap = Math.min(devicePixelRatio || 1, 2);
  const renderer = new WebGLRenderer({ canvas, antialias: dprCap < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dprCap);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  scene.background = new Color(FOG.color);
  scene.fog = new Fog(FOG.color, FOG.near, FOG.far);
  scene.add(new HemisphereLight('#fff3dc', '#3d8a86', 1.45));
  const sun = new DirectionalLight('#ffe8c2', 2.1);
  sun.castShadow = true;
  const sm = touch ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 170 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const camera = new PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 420);
  onProgress(0.6);
  await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint before the heavier bake

  // World
  const markers = buildMarkers(content);
  const islandColliders: BlobCollider[] = ZONES.map((z) => ({ x: z.x, z: z.z, radii: ISLAND_SHAPES[z.id] }));
  const rocks = scatterRocks(34, markers);
  const buoyColliders = markers.map((m) => ({ x: m.x, z: m.z, r: MARKER_RADIUS * (m.featured ? 1.25 : 1) }));
  const colliders = [...islandColliders, ...rocks, ...buoyColliders];

  const field = buildShoreField(islandColliders, rocks, WORLD_RADIUS + 40);
  const water = createWater(field, FOG);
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
  ZONES.forEach((z) => {
    const label = createLabel(z.label, 0.9);
    label.position.set(z.x, world.peaks[z.id] + 6.5, z.z);
    scene.add(label);
  });
  const title = createFloorText('BAGUS WEDANTA', 30);
  title.position.x = SPAWN.x;
  title.position.z = SPAWN.z - 13;
  scene.add(title);
  onProgress(0.85);

  const boat = createBoat(SPAWN.x, SPAWN.z, SPAWN.heading);
  const jukung = createJukung();
  scene.add(jukung.root);
  const boatShadow = createBlobShadow();
  scene.add(boatShadow);
  const wake = createWake(170);
  scene.add(wake.mesh);

  /** Sea surface (height + slope) at a point, with the same calming near land as the shader. */
  const ws: WaveSample = { h: 0, sx: 0, sz: 0 };
  let time = 0;
  const sea = (x: number, z: number) => waveSample(x, z, time, damping(field.distance(x, z)), ws);
  const seaHeight = (x: number, z: number) => sea(x, z).h;

  // Camera rig: fixed world orientation, follows with damping and a small look-ahead.
  const OFFSET = new Vector3(0, 30, 24);
  const target = new Vector3(boat.x, 0, boat.z);

  const input = new Input(hud);
  const sound = new Soundtrack();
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

  // Sound toggle in the top bar (audio itself starts on the "set sail" gesture).
  const soundBtn = document.createElement('button');
  soundBtn.type = 'button';
  soundBtn.id = 'btn-sound';
  const renderSound = () => {
    soundBtn.textContent = sound.muted ? '♪ Off' : '♪ On';
    soundBtn.setAttribute('aria-pressed', String(!sound.muted));
    soundBtn.title = sound.muted ? 'Turn music on' : 'Turn music off';
  };
  soundBtn.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    sound.start();
    renderSound();
    soundBtn.blur();
  });
  renderSound();
  hud.querySelector('#topbar')?.append(soundBtn);

  // Panel open/close keeps the URL hash in sync (#projects/kawal), so links are shareable and Back closes it.
  const openPanel = (m: Marker, pushHistory = true) => {
    ui.openPanel(m);
    sound.chime();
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
    else if (hop <= 0) {
      hop = 1; // a little jump when there is nothing to open
      sound.splash();
    }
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

  let acc = 0;
  let last = 0;
  let raf = 0;
  let prevU = 0;
  let pitch = 0;
  let wakeClock = 0;
  let lastSpeed = -1;

  const foamBurst = (x: number, z: number, n: number, speed: number, alpha: number) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      wake.spawn(x, z, Math.cos(a) * speed, Math.sin(a) * speed, 1.2 + Math.random() * 0.5, 0.9, alpha);
    }
  };

  const update = (dt: number) => {
    time += dt;
    acc += dt;
    let impact = 0;
    while (acc >= FIXED_DT) {
      stepBoat(boat, input.controls(boat.heading), FIXED_DT);
      impact = Math.max(impact, collideBoat(boat, colliders, WORLD_RADIUS));
      acc -= FIXED_DT;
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
    jukung.root.position.set(boat.x, w.h + 0.12 + hopY, boat.z);
    jukung.root.rotation.y = boat.heading;
    jukung.body.rotation.x = pitch + Math.atan(slopeF) * 0.9;
    jukung.body.rotation.z = MathUtils.clamp(boat.angVel * boat.u * 0.012, -0.25, 0.25) + Math.atan(slopeR) * 0.9;
    jukung.sail.rotation.y = 0.5 + Math.sin(time * 0.9) * 0.04 + MathUtils.clamp(boat.angVel * 0.15, -0.2, 0.2);
    boatShadow.position.set(boat.x, w.h + 0.16, boat.z);
    boatShadow.rotation.y = boat.heading;
    boatShadow.visible = hop === 0 || hopY < 0.6;

    // Wake: foam peeling off the stern and the bow in a V, plus small ripples when drifting.
    const speed = Math.abs(boat.u);
    wakeClock += dt;
    if (wakeClock > 0.05) {
      wakeClock = 0;
      const k = Math.min(1, speed / 8);
      if (speed > 1.2) {
        for (const side of [-1, 1]) {
          const out = 0.8 + speed * 0.07;
          wake.spawn(boat.x - fx * 2.5 + rx * side * 0.4, boat.z - fz * 2.5 + rz * side * 0.4, rx * side * out - fx * 0.4, rz * side * out - fz * 0.4, 2.3, 1.0 + speed * 0.05, 0.6 * k);
          wake.spawn(boat.x + fx * 2.0 + rx * side * 0.5, boat.z + fz * 2.0 + rz * side * 0.5, rx * side * (1.3 + speed * 0.09), rz * side * (1.3 + speed * 0.09), 1.0, 0.7, 0.5 * k);
          wake.spawn(boat.x + fx * 1.6 + rx * side * 2.25, boat.z + fz * 1.6 + rz * side * 2.25, rx * side * 0.6, rz * side * 0.6, 0.8, 0.5, 0.45 * k);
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
    const kc = 1 - Math.exp(-5 * dt);
    // With a panel open, shift the view so the boat stays visible beside the side sheet / above the bottom sheet.
    const sheet = innerWidth <= 640;
    const shiftX = ui.openKey && !sheet ? 9 * zoom : 0;
    const shiftZ = ui.openKey && sheet ? 15 * zoom : 0;
    target.x += (boat.x + v.x * 0.45 + shiftX - target.x) * kc;
    target.z += (boat.z + v.z * 0.45 + shiftZ - target.z) * kc;
    if (running) introZoom += (1 - introZoom) * (1 - Math.exp(-1.6 * dt));
    shake = Math.max(0, shake - dt * 2.5);
    camera.position.copy(OFFSET).multiplyScalar(zoom * introZoom).add(target);
    camera.position.x += (Math.random() - 0.5) * shake * 0.8;
    camera.position.y += (Math.random() - 0.5) * shake * 0.8;
    camera.lookAt(target);

    // Sun and its shadow frustum follow the view (snapped to whole metres to avoid shimmering).
    const sx = Math.round(target.x);
    const sz = Math.round(target.z);
    sun.position.set(sx + SUN_DIR.x * 90, SUN_DIR.y * 90, sz + SUN_DIR.z * 90);
    sun.target.position.set(sx, 0, sz);

    water.uniforms.uTime.value = time;
    water.follow(target.x, target.z);
    wind.value = time;
    world.update(time);
    buoys.update(sea, time);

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
        fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${renderer.info.render.calls} calls · ${Math.round(renderer.info.render.triangles / 1000)}k tris`;
        frames = fpsTime = 0;
      }
    }
  };

  // Stop rendering (and the music) completely while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!running) return;
    sound.pause(document.hidden);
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
      sound.start();
      last = performance.now();
      raf = requestAnimationFrame(frame);
      if (deepLink) setTimeout(() => openPanel(deepLink, false), 1600);
    },
  };
}
