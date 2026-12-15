// Captures the trailer's shots from the real game: starts Vite, opens /?promo at 1080×1920 in Chromium and saves
// each frame as a JPEG in public/shots/<shot>/. Usage: node scripts/capture.mjs [shot ...]
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(here, '..', 'public', 'shots');
const PORT = 5199;
const DT = 1 / 30;

const vite = spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
const stop = () => vite.kill();
process.on('exit', stop);
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch {}
  if (i > 100) throw new Error('vite did not start');
  await new Promise((r) => setTimeout(r, 200));
}

const exe = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1187', 'chrome-win', 'chrome.exe');
const browser = await chromium.launch({ executablePath: existsSync(exe) ? exe : undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
await page.goto(`http://localhost:${PORT}/?promo`);
await page.waitForFunction(() => window.__promo, null, { timeout: 120000 });
await page.evaluate(readFileSync(join(here, 'shots.js'), 'utf8'));
console.log('renderer:', await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?'; }));
// Let the intro reveal finish before any shot.
await page.evaluate((dt) => { for (let i = 0; i < 240; i++) window.__promo.advance(dt); }, DT);

const all = await page.evaluate(() => Object.keys(window.__shots));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : all;
const metaPath = join(out, 'meta.json');
mkdirSync(out, { recursive: true });
const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {};

for (const name of wanted) {
  const dir = join(out, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const spec = await page.evaluate(({ name, dt }) => {
    const s = window.__shots[name];
    s.setup();
    for (let i = 0; i < s.warm; i++) window.__promo.advance(dt);
    return { frames: s.frames, untilFinished: s.untilFinished ?? 0 };
  }, { name, dt: DT });
  const states = [];
  let finishedAt = -1;
  for (let i = 0; i < spec.frames; i++) {
    const st = await page.evaluate(({ name, i, dt }) => { window.__shots[name].frame(i); window.__promo.advance(dt); return window.__shotState(); }, { name, i, dt: DT });
    states.push(st);
    await page.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 90 });
    if (spec.untilFinished && finishedAt < 0 && st.phase === 'finished') finishedAt = i;
    if (finishedAt >= 0 && i >= finishedAt + spec.untilFinished) break;
  }
  meta[name] = { frames: states.length, states };
  writeFileSync(metaPath, JSON.stringify(meta));
  console.log(`${name}: ${states.length} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
await browser.close();
stop();
