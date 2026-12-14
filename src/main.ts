/**
 * Entry: keeps the inline boot screen updated, lazy-loads the 3D game (Three.js lives in that chunk),
 * waits for the first key/tap, then opens the scene with a widening circle.
 */
const boot = document.getElementById('boot')!;
const fill = document.getElementById('boot-fill')!;
const text = document.getElementById('boot-text')!;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const CLASSIC_URL = 'https://baguswedanta.com';

const setProgress = (p: number) => {
  fill.style.transform = `scaleX(${Math.max(0.05, Math.min(1, p))})`;
};

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function showFallback(reason: string) {
  boot.classList.remove('ready');
  text.innerHTML = `${reason}<br /><a href="${CLASSIC_URL}">Open the classic site →</a>`;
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
  setProgress(0.15);
  if (!hasWebGL2()) return showFallback('Your browser cannot run the 3D experience.');

  const { createGame } = await import('./game');
  setProgress(0.5);
  const game = await createGame(canvas, hud, setProgress);

  boot.classList.add('ready');
  text.textContent = game.input.isTouchUI() ? 'Tap to set sail' : 'Press any key to set sail';
  await waitForFirstInput();

  document.documentElement.classList.add('sailing');
  game.start();
  setTimeout(() => boot.remove(), 1500);
  setTimeout(() => document.getElementById('hint')?.classList.add('hidden'), 8000);
}

run().catch((err) => {
  console.error(err);
  showFallback('Something went wrong while loading.');
});
