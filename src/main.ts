/**
 * Entry: keeps the inline boot screen updated, lazy-loads the 3D game (Three.js lives in that chunk),
 * shows the waiting 3D scene, then on the first key/tap starts the reveal (ship grows, ring sweeps out).
 */
import { createVoyage } from './voyage';

const boot = document.getElementById('boot')!;
const text = document.getElementById('boot-text')!;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const CLASSIC_URL = 'https://baguswedanta.com';

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function showFallback(reason: string) {
  boot.classList.remove('ready');
  boot.classList.add('failed');
  text.innerHTML = `${reason}<br /><a href="${CLASSIC_URL}">Open the classic site</a>`;
}

function waitForFirstInput(): Promise<void> {
  return new Promise((resolve) => {
    const go = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey)) return; // allow browser shortcuts
      removeEventListener('keydown', go);
      removeEventListener('pointerdown', go);
      resolve();
    };
    addEventListener('keydown', go);
    addEventListener('pointerdown', go);
  });
}

async function run() {
  if (!hasWebGL2()) return showFallback('Your browser cannot run the 3D experience.');
  const voyage = createVoyage(boot);
  voyage.to(0.15);

  const { createGame } = await import('./game');
  voyage.to(0.5);
  const game = await createGame(canvas, hud, voyage.to);

  if (new URLSearchParams(location.search).has('promo')) {
    // Promo capture: start at once and hide the HUD chrome (panels, toasts and the race timer stay).
    const css = 'html.promo #nameplate,html.promo #corner,html.promo #prompt,html.promo #hint,html.promo #touch,html.promo .touch{display:none!important}';
    document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
    document.documentElement.classList.add('loaded', 'promo', 'sailing');
    hud.inert = false;
    game.start();
    boot.remove();
    return;
  }
  // The ship reaches the X, and the chart tears open over the 3D scene: the same ship, waiting in its ring.
  await voyage.land();
  text.textContent = game.input.isTouchUI() ? 'Tap to set sail' : 'Press any key to set sail';
  document.documentElement.classList.add('loaded');
  boot.classList.add('ready');
  void voyage.tear();
  await waitForFirstInput();

  document.documentElement.classList.add('sailing');
  hud.inert = false;
  game.start();
  setTimeout(() => boot.remove(), 1500);
  // First visit: game-style button prompts (tour.ts) take over from the controls hint.
  if (localStorage.getItem('banyuning:hints')) {
    setTimeout(() => document.getElementById('hint')?.classList.add('hidden'), 8000);
    return;
  }
  document.getElementById('hint')?.classList.add('hidden');
  await new Promise((r) => setTimeout(r, 1400));
  const { runHints } = await import('./tour');
  await runHints(game.input.isTouchUI());
  localStorage.setItem('banyuning:hints', '1');
}

run().catch((err) => {
  console.error(err);
  showFallback('Something went wrong while loading.');
});
