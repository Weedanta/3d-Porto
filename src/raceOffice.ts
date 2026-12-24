/**
 * The floating Race Office: a chunky wooden raft with two toy-like boards under a string of bunting.
 * Left: the RACES sign. Right: the leaderboard board, which shows the top three captains of one course at a
 * time (it flips between courses). Boards are rounded, bevelled slabs with painted canvas faces, so they sit with
 * the islands' cartoon look instead of reading as flat stickers.
 */
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  type Material,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
} from 'three';
import type { WaveSample } from './water';
import { mergeStatic } from './merge';
import { SMALL_SHADOWS, texturize } from './world';

type Sea = (x: number, z: number) => WaveSample;

const INK = '#17394a';
const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "Segoe UI", system-ui, sans-serif';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Painted plank background with dark seams and a little grain. */
function planks(ctx: CanvasRenderingContext2D, w: number, h: number, rows: number) {
  const ph = h / rows;
  for (let i = 0; i < rows; i++) {
    ctx.fillStyle = i % 2 ? '#c4834a' : '#cf9152';
    ctx.fillRect(0, i * ph, w, ph);
    ctx.strokeStyle = 'rgba(122, 74, 36, .35)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      const y = i * ph + ph * (0.3 + k * 0.22);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y - 4, w * 0.6, y + 5, w, y - 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#7a4a24';
    ctx.fillRect(0, (i + 1) * ph - 3, w, 6);
  }
}

/** Big outlined game lettering: dark drop shadow, thick ink stroke, bright fill. */
function bubbleText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: string, maxW?: number) {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const fit = maxW ? Math.min(1, maxW / ctx.measureText(text).width) : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(fit, 1);
  ctx.lineWidth = size * 0.2;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.strokeText(text, 0, size * 0.08);
  ctx.fillText(text, 0, size * 0.08);
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function checkerFlag(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.rotate(-0.18);
  ctx.fillStyle = INK;
  ctx.fillRect(-4, -s * 0.2, 8, s * 1.3);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    ctx.fillStyle = (i + j) % 2 ? INK : '#fff8ea';
    ctx.fillRect(4 + i * (s / 4), -s * 0.2 + j * (s / 5), s / 4, s / 5);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, -s * 0.2, s, (s / 5) * 3);
  ctx.restore();
}

/** A rounded, bevelled board; the canvas is painted on the front face. */
function slab(w: number, h: number, canvas: HTMLCanvasElement, edge: Material) {
  const r = Math.min(w, h) * 0.12;
  const s = new Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const geo = new ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 6 });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  // Cap UVs are the shape's own coordinates: map them onto 0..1.
  tex.repeat.set(1 / w, 1 / h);
  tex.offset.set(0.5, 0.5);
  const face = new MeshLambertMaterial({ map: tex });
  const mesh = new Mesh(geo, [face, edge]);
  mesh.castShadow = true;
  return { mesh, tex };
}

export function createRaceOffice() {
  const g = new Group();
  const wood = new MeshLambertMaterial({ color: '#a8743f' });
  const wood2 = new MeshLambertMaterial({ color: '#b98049' });
  const dark = new MeshLambertMaterial({ color: '#6b4426' });
  const ink = new MeshLambertMaterial({ color: INK });

  // Raft: deck of planks on two logs.
  for (let i = -3; i <= 3; i++) {
    const plank = new Mesh(new BoxGeometry(1.02, 0.4, 3.6), i % 2 ? wood : wood2);
    plank.position.set(i * 1.04, 0.18, 0);
    g.add(plank);
  }
  for (const z of [-1.2, 1.2]) {
    const log = new Mesh(new CylinderGeometry(0.34, 0.34, 7.8, 10).rotateZ(Math.PI / 2), dark);
    log.position.set(0, -0.08, z);
    g.add(log);
  }

  // Posts behind the boards, with little ink caps.
  for (const x of [-3.3, -0.75, 0.75, 3.3]) {
    const h = Math.abs(x) > 1 ? 4.5 : 4.2;
    const p = new Mesh(new CylinderGeometry(0.14, 0.17, h, 8), dark);
    p.position.set(x, h / 2 + 0.35, -0.95);
    const cap = new Mesh(new CylinderGeometry(0.22, 0.22, 0.16, 8), ink);
    cap.position.set(x, h + 0.42, -0.95);
    g.add(p, cap);
  }

  const signCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 256 });
  {
    const ctx = signCanvas.getContext('2d')!;
    planks(ctx, 512, 256, 3);
    bubbleText(ctx, 'RACES', 256, 136, 112, '#ffd23f', 330);
    checkerFlag(ctx, 22, 70, 60);
    checkerFlag(ctx, 490, 70, 60, true);
  }
  const sign = slab(2.8, 1.4, signCanvas, dark);
  sign.mesh.position.set(-2.05, 3.05, -0.82);
  sign.mesh.rotation.z = 0.03;
  g.add(sign.mesh);

  const boardCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 600 });
  const board = slab(2.6, 3.05, boardCanvas, dark);
  board.mesh.position.set(2.05, 2.7, -0.82);
  board.mesh.rotation.z = -0.02;
  g.add(board.mesh);

  // Bunting across the top: a sagging string with little triangle flags that sway.
  const colors = ['#d8432f', '#ffd23f', '#3cc6bf', '#fff8ea'].map((c) => new Color(c));
  const tri = new ShapeGeometry(new Shape().moveTo(-0.18, 0).lineTo(0.18, 0).lineTo(0, -0.38));
  const N = 13;
  const flags = new InstancedMesh(tri, new MeshLambertMaterial({ side: DoubleSide }), N);
  flags.userData.live = true;
  flags.frustumCulled = false;
  const pose = new Object3D();
  const sway = (time: number) => {
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      pose.position.set(-3.3 + t * 6.6, 4.85 - Math.sin(t * Math.PI) * 0.35, -0.95);
      pose.rotation.x = Math.sin(time * 2.6 + i * 0.7) * 0.35;
      pose.updateMatrix();
      flags.setMatrixAt(i, pose.matrix);
    }
    flags.instanceMatrix.needsUpdate = true;
  };
  for (let i = 0; i < N; i++) flags.setColorAt(i, colors[i % colors.length]);
  sway(0);
  g.add(flags);

  g.traverse((o) => {
    if ((o as Mesh).isMesh) (o as Mesh).castShadow = true;
  });
  texturize(g, 2, 0.24, 6);
  mergeStatic(g, SMALL_SHADOWS);

  /** Paints the leaderboard face: header, course name, and the top three names. */
  const paintBoard = (course: string, names: (string | undefined)[], status?: string) => {
    const ctx = boardCanvas.getContext('2d')!;
    const W = 512;
    const H = 600;
    ctx.clearRect(0, 0, W, H);
    planks(ctx, W, H, 6);
    // Cream paper pinned to the wood.
    ctx.save();
    ctx.translate(W / 2, 342);
    ctx.rotate(-0.015);
    ctx.fillStyle = 'rgba(23, 57, 74, .35)';
    roundRect(ctx, -204, -150, 420, 316, 26);
    ctx.fill();
    ctx.fillStyle = '#fff8ea';
    roundRect(ctx, -210, -158, 420, 316, 26);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
    // Header ribbon.
    ctx.fillStyle = '#d8432f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    roundRect(ctx, 36, 24, 440, 96, 22);
    ctx.fill();
    ctx.stroke();
    bubbleText(ctx, 'TOP CAPTAINS', 256, 72, 58, '#fff8ea', 396);
    // Course pill.
    ctx.font = `900 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = course.toUpperCase();
    const cw = ctx.measureText(label).width + 44;
    ctx.fillStyle = INK;
    roundRect(ctx, 256 - cw / 2, 136, cw, 46, 23);
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(label, 256, 160);

    const medals = ['#ffd23f', '#dfe6ea', '#e09a5a'];
    for (let i = 0; i < 3; i++) {
      const y = 250 + i * 96;
      ctx.beginPath();
      ctx.arc(110, y, 35, 0, Math.PI * 2);
      ctx.fillStyle = medals[i];
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.font = `900 40px ${FONT}`;
      ctx.fillText(String(i + 1), 110, y + 2);
      const name = names[i];
      ctx.textAlign = 'left';
      ctx.font = `900 ${name ? 44 : 38}px ${FONT}`;
      ctx.fillStyle = name ? INK : '#b9a98a';
      const text = name ?? '- - -';
      const fit = Math.min(1, 290 / ctx.measureText(text).width);
      ctx.save();
      ctx.translate(166, y + 2);
      ctx.scale(fit, 1);
      ctx.fillText(text, 0, 0);
      ctx.restore();
      if (i < 2) {
        ctx.strokeStyle = 'rgba(23, 57, 74, .15)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 10]);
        ctx.beginPath();
        ctx.moveTo(80, y + 48);
        ctx.lineTo(440, y + 48);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (status) {
      ctx.textAlign = 'center';
      ctx.font = `800 26px ${FONT}`;
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.fillStyle = '#fff8ea';
      ctx.strokeText(status, 256, 566);
      ctx.fillText(status, 256, 566);
    }
    board.tex.needsUpdate = true;
  };
  paintBoard('Island Lap', []);

  return {
    group: g,
    paintBoard,
    update(sea: Sea, x: number, z: number, heading: number, t: number) {
      const w = sea(x, z);
      g.position.set(x, w.h, z);
      g.rotation.set(-w.sz * 0.5, heading, w.sx * 0.5, 'YXZ');
      sway(t);
    },
  };
}
