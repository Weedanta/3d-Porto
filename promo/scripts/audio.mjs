// Renders the trailer soundtrack: the game's own generative music (faster tempo) with effects placed on the cut.
// Reads timings from src/timeline.ts, renders in the game page (OfflineAudioContext) and writes public/audio.wav.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const bundled = await build({ entryPoints: [join(here, '..', 'src', 'timeline.ts')], bundle: true, format: 'esm', platform: 'node', write: false });
const { SFX, TOTAL, BPM } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const seconds = TOTAL / 30 + 0.5;

const PORT = 5199;
const vite = spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
process.on('exit', () => vite.kill());
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch {}
  if (i > 100) throw new Error('vite did not start');
  await new Promise((r) => setTimeout(r, 200));
}
const exe = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1187', 'chrome-win', 'chrome.exe');
const browser = await chromium.launch({ executablePath: existsSync(exe) ? exe : undefined });
const page = await browser.newPage();
await page.goto(`http://localhost:${PORT}/?promo`);
await page.waitForFunction(() => window.__promo, null, { timeout: 120000 });
const { sr, data } = await page.evaluate(({ seconds, SFX, BPM }) => window.__promo.renderAudio(seconds, SFX, BPM), { seconds, SFX, BPM });
const pcm = Buffer.from(data, 'base64');
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(sr, 24);
h.writeUInt32LE(sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
writeFileSync(join(here, '..', 'public', 'audio.wav'), Buffer.concat([h, pcm]));
console.log(`audio.wav: ${seconds.toFixed(1)} s, ${SFX.length} effects`);
await browser.close();
process.exit(0);
