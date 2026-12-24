/**
 * One small tileable texture that stands in for the noise the sea shader used to compute in every pixel:
 *  - R, G: slopes of a wind-blown sea (sum of short waves that mostly run with the wind),
 *  - B, A: two fields of soft value noise, NOISE_CELLS cells across.
 * Mipmaps smooth it with distance, so the far sea no longer flickers.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import { rng } from './layout';

export const NOISE_CELLS = 32;

/** Pure, so it can be tested: RGBA bytes of a size × size tile. */
export function seaNoise(size = 256): Uint8Array {
  const rand = rng(90210);
  const TAU = Math.PI * 2;
  // Sine by table: phases are whole steps of the tile, so waves wrap without a seam.
  const sine = Float32Array.from({ length: size }, (_, i) => Math.cos((i / size) * TAU));
  const waves = Array.from({ length: 54 }, () => {
    const k = 2 + 26 * rand() ** 1.7;
    const spread = (rand() + rand() + rand() - 1.5) * 1.5;
    const a = 0.35 + spread;
    const kx = Math.round(Math.cos(a) * k);
    const ky = Math.round(Math.sin(a) * k);
    const len = Math.hypot(kx, ky) || 1;
    const amp = 1 / len ** 0.55;
    return { kx, ky, sx: (kx / len) * amp, sy: (ky / len) * amp, ph: Math.floor(rand() * size) };
  });
  const rms = Math.sqrt(waves.reduce((s, w) => s + (w.sx ** 2 + w.sy ** 2) / 2, 0));
  const lattice = () => Float32Array.from({ length: NOISE_CELLS * NOISE_CELLS }, () => rand());
  const fields = [lattice(), lattice()];
  const value = (g: Float32Array, x: number, y: number) => {
    const fx = (x / size) * NOISE_CELLS;
    const fy = (y / size) * NOISE_CELLS;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const at = (i: number, j: number) => g[(j % NOISE_CELLS) * NOISE_CELLS + (i % NOISE_CELLS)];
    const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ux;
    const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ux;
    return a + (b - a) * uy;
  };
  const data = new Uint8Array(size * size * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let sx = 0;
      let sy = 0;
      for (const w of waves) {
        const i = (((w.kx * x + w.ky * y + w.ph) % size) + size) % size;
        sx += w.sx * sine[i];
        sy += w.sy * sine[i];
      }
      const o = (y * size + x) * 4;
      data[o] = byte(0.5 + (sx / rms) * 0.16); // ±3 sigma fits
      data[o + 1] = byte(0.5 + (sy / rms) * 0.16);
      data[o + 2] = byte(value(fields[0], x, y));
      data[o + 3] = byte(value(fields[1], x, y));
    }
  return data;
}

export function seaNoiseTexture(size = 256) {
  const tex = new DataTexture(seaNoise(size), size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
