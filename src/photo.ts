/**
 * Photo mode: the HUD steps aside, the camera orbits the ship, and the shutter saves a postcard. Everything happens on
 * the visitor's own device; nothing is uploaded.
 */
import { closeIcon, downIcon, photoIcon } from './icons';

export interface PhotoHooks {
  /** Draws the current frame and returns the canvas while its pixels are still there. */
  capture(): HTMLCanvasElement;
  /** Skips to the next time of day; returns its name. */
  nextTime(): string;
  onShot(): void;
  onClose(): void;
}

const SITE = 'sail.baguswedanta.com';

/** The picture with a paper border and a caption, like a postcard. */
function postcard(source: HTMLCanvasElement) {
  const max = 1920;
  const k = Math.min(1, max / Math.max(source.width, source.height));
  const w = Math.round(source.width * k);
  const h = Math.round(source.height * k);
  const pad = Math.round(Math.min(w, h) * 0.028);
  const foot = Math.round(Math.min(w, h) * 0.085);
  const c = Object.assign(document.createElement('canvas'), { width: w + pad * 2, height: h + pad + foot });
  const g = c.getContext('2d')!;
  g.fillStyle = '#fffaf0';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(source, pad, pad, w, h);
  g.textBaseline = 'middle';
  const y = pad + h + foot / 2;
  g.fillStyle = '#17394a';
  g.font = `italic 700 ${Math.round(foot * 0.4)}px Georgia, serif`;
  g.fillText('Greetings from Banyuning', pad, y);
  g.fillStyle = '#6b8590';
  g.font = `600 ${Math.round(foot * 0.26)}px system-ui, sans-serif`;
  g.textAlign = 'right';
  g.fillText(SITE, pad + w, y);
  return c;
}

export class PhotoMode {
  open = false;
  private bar: HTMLElement;
  private card: HTMLElement;
  private url = '';
  private file: File | null = null;

  constructor(hud: HTMLElement, private hooks: PhotoHooks) {
    hud.insertAdjacentHTML(
      'beforeend',
      `<div id="photo" role="group" aria-label="Photo mode" hidden>
         <p class="ph-tip"><span class="desk">Drag to turn, scroll to zoom</span><span class="touch">Drag to turn, pinch to zoom</span></p>
         <div class="ph-bar">
           <button type="button" class="ph-time">Time of day</button>
           <button type="button" class="ph-snap" aria-label="Take the photo">${photoIcon}</button>
           <button type="button" class="ph-close" aria-label="Leave photo mode">${closeIcon}</button>
         </div>
       </div>
       <div id="postcard" role="dialog" aria-label="Your photo" hidden>
         <img alt="Your photo of Banyuning" />
         <div class="pc-actions"><a class="btn primary" download="banyuning.jpg">Save ${downIcon}</a><button type="button" class="btn pc-share" hidden>Share</button><button type="button" class="btn pc-again">Take another</button></div>
       </div>
       <i id="ph-flash" aria-hidden="true"></i>`,
    );
    this.bar = hud.querySelector('#photo')!;
    this.card = hud.querySelector('#postcard')!;
    const time = this.bar.querySelector<HTMLButtonElement>('.ph-time')!;
    time.addEventListener('click', () => {
      time.textContent = this.hooks.nextTime();
      time.blur();
    });
    this.bar.querySelector('.ph-snap')!.addEventListener('click', () => this.snap());
    this.bar.querySelector('.ph-close')!.addEventListener('click', () => this.toggle(false));
    this.card.querySelector('.pc-again')!.addEventListener('click', () => this.hideCard());
    this.card.querySelector('.pc-share')!.addEventListener('click', () => {
      if (this.file) navigator.share({ files: [this.file], title: 'Greetings from Banyuning' }).catch(() => {}); // closing the share sheet is fine
    });
    // Capture phase: the keys below must not also sail, fire or open the map.
    addEventListener(
      'keydown',
      (e) => {
        if (!this.open || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === 'Tab') return;
        const onButton = (e.target as HTMLElement | null)?.closest?.('#photo button, #postcard a, #postcard button');
        if (onButton && (e.code === 'Enter' || e.code === 'Space')) return;
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (e.code === 'Escape' || e.code === 'KeyP') return this.card.hidden ? this.toggle(false) : this.hideCard();
        if (e.code === 'KeyT') return time.click();
        if ((e.code === 'Space' || e.code === 'Enter') && this.card.hidden) {
          e.preventDefault();
          this.snap();
        }
      },
      true,
    );
  }

  toggle(on: boolean) {
    if (on === this.open) return;
    this.open = on;
    this.bar.hidden = !on;
    document.documentElement.classList.toggle('photo', on);
    this.hideCard();
    if (!on) this.hooks.onClose();
  }

  private hideCard() {
    this.card.hidden = true;
    this.bar.hidden = !this.open;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
    this.file = null;
  }

  private snap() {
    const picture = postcard(this.hooks.capture());
    const flash = document.getElementById('ph-flash')!;
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    this.hooks.onShot();
    picture.toBlob(
      (blob) => {
        if (!blob || !this.open) return;
        this.hideCard();
        this.url = URL.createObjectURL(blob);
        this.file = new File([blob], 'banyuning.jpg', { type: 'image/jpeg' });
        this.card.querySelector('img')!.src = this.url;
        const save = this.card.querySelector<HTMLAnchorElement>('a')!;
        save.href = this.url;
        this.card.querySelector<HTMLElement>('.pc-share')!.hidden = !navigator.canShare?.({ files: [this.file] });
        this.card.hidden = false;
        this.bar.hidden = true;
        save.focus({ preventScroll: true });
      },
      'image/jpeg',
      0.92,
    );
  }
}
