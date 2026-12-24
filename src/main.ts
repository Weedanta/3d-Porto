/**
 * Entry: keeps the inline boot screen updated, lazy-loads the 3D game (Three.js lives in that chunk),
 * shows the waiting 3D scene, then on the first key/tap starts the reveal (ship grows, ring sweeps out).
 */
const boot = document.getElementById('boot')!;
const fill = document.getElementById('boot-fill')!;
const text = document.getElementById('boot-text')!;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const CLASSIC_URL = 'https://baguswedanta.com';

const setProgress = (p: number) => {
  // SVG ring: circumference 2π·44 ≈ 276.5
  fill.style.strokeDashoffset = String(276.5 * (1 - Math.max(0.05, Math.min(1, p))));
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
  setProgress(0.15);
  if (!hasWebGL2()) return showFallback('Your browser cannot run the 3D experience.');

  const { createGame } = await import('./game');
  setProgress(0.5);
  const game = await createGame(canvas, hud, setProgress);

  // The 3D scene (small ship in its ring) fades in behind the start prompt.
  document.documentElement.classList.add('loaded');
  boot.classList.add('ready');
  if (new URLSearchParams(location.search).has('promo')) {
    // Promo capture: start at once and hide the HUD chrome (panels, toasts and the race timer stay).
    const css = 'html.promo #nameplate,html.promo #corner,html.promo #prompt,html.promo #hint,html.promo #touch,html.promo .touch{display:none!important}';
    document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
    document.documentElement.classList.add('promo', 'sailing');
    hud.inert = false;
    game.start();
    boot.remove();
    return;
  }
  text.textContent = game.input.isTouchUI() ? 'Tap to set sail' : 'Press any key to set sail';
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
