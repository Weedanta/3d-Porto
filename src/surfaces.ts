/**
 * Surface textures baked in Blender (scripts/blender/bake_textures.py): tileable colour and normal maps.
 * Every material starts with its canvas texture, and swaps to the baked maps once both images have arrived. The game
 * waits for them only a moment (surfacesReady). If they fail to load, the canvas version simply stays.
 */
import { DoubleSide, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';

/** Grass, sand, rock and limestone are near-white multipliers for vertex colours; the others carry their full colour. */
export type SurfaceName = 'grass' | 'sand' | 'rock' | 'brick' | 'stone' | 'planks' | 'thatch' | 'rooftile' | 'bark' | 'limestone' | 'paint' | 'carving' | 'paintwood' | 'bamboo' | 'whaleskin' | 'sailcloth' | 'iron';

export interface Surface {
  map: Texture;
  normal: Texture;
}

const loader = new TextureLoader();
const cache = new Map<SurfaceName, Promise<Surface>>();

/** A colour image from public/tex that does not tile. */
export function loadImage(file: string): Promise<Texture> {
  return loader.loadAsync(`/tex/${file}.webp`).then((t) => {
    t.colorSpace = SRGBColorSpace;
    return t;
  });
}

function image(file: string) {
  return loader.loadAsync(`/tex/${file}.webp`).then((t) => {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8; // clamped to what the GPU supports
    return t;
  });
}

export function loadSurface(name: SurfaceName): Promise<Surface> {
  let s = cache.get(name);
  if (!s) {
    s = Promise.all([image(name), image(`${name}-n`)]).then(([map, normal]) => {
      map.colorSpace = SRGBColorSpace;
      return { map, normal };
    });
    cache.set(name, s);
  }
  return s;
}

/** Resolves once every surface asked for so far is on its materials, or after `patience` ms on a slow connection. */
export async function surfacesReady(patience: number) {
  await Promise.race([Promise.allSettled(cache.values()), new Promise((r) => setTimeout(r, patience))]);
  await new Promise((r) => setTimeout(r, 0)); // the materials take them over right after
}

export interface SurfaceOptions {
  /** Strength of the normal map. */
  relief?: number;
  /** Colour multiplied over the baked map; leave it out to show the map as baked. */
  tint?: string;
  /** Texture repeats per metre for `texturize`. Without it, `texturize` leaves the model's own UVs alone. */
  density?: number;
}

/** Gives a material its baked surface as soon as it has loaded, and returns the same material. */
export function dress(mat: MeshLambertMaterial, name: SurfaceName, { relief = 0.8, tint = '#ffffff', density }: SurfaceOptions = {}) {
  mat.userData.baked = name; // its look changes later: never treat it as equal to another material (merge.ts)
  if (density) mat.userData.density = density;
  loadSurface(name).then(
    ({ map, normal }) => {
      mat.map = map;
      mat.normalMap = normal;
      mat.normalScale.setScalar(relief);
      mat.color.set(tint);
      mat.needsUpdate = true;
    },
    () => {}, // offline or blocked: keep the canvas texture
  );
  return mat;
}

/** Makes thin things (cloth, leaves) pass on some of the light that falls on their far side. Use on the fragment shader. */
export const letLightThrough = (fragmentShader: string, amount: number) =>
  fragmentShader.replace(
    '#include <emissivemap_fragment>',
    `#include <emissivemap_fragment>
    totalEmissiveRadiance += diffuseColor.rgb * ${amount.toFixed(2)};`,
  );

/** Painted steel: chips and rust runs keep their own colour whatever colour the paint is. */
export const paintedSteel = (options: SurfaceOptions = {}, vertexColors = false) =>
  painted(dress(new MeshLambertMaterial({ vertexColors }), 'paint', { density: 0.45, relief: 0.8, ...options }), 0.1, 0.4);

/** Tints only the paint: what is as brown as `from`..`to` (red minus blue) is bare rust or wood and stays as baked. */
export function painted(mat: MeshLambertMaterial, from: number, to: number) {
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <color_fragment>',
      `vec3 bare = diffuseColor.rgb;
      float rust = smoothstep(${from.toFixed(2)}, ${to.toFixed(2)}, bare.r - bare.b);
      #include <color_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, bare, rust * 0.85);`,
    );
  };
  mat.customProgramCacheKey = () => `painted${from}`;
  return mat;
}

/** Cloth that ripples from the hoist (x = 0) outwards and lets light through. Works on instanced and single meshes. */
export function cloth(mat: MeshLambertMaterial, time: { value: number }) {
  mat.side = DoubleSide;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uClothTime = time;
    s.vertexShader = ('uniform float uClothTime;\n' + s.vertexShader)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        float clothPhase = position.x * 5.2 - uClothTime * 6.5 + position.y * 1.1;
        #ifdef USE_INSTANCING
          clothPhase += instanceMatrix[3].x + instanceMatrix[3].z;
        #endif
        float clothSwing = 0.12 * smoothstep(0.0, 0.9, position.x);
        objectNormal = normalize(objectNormal + vec3(-clothSwing * 5.2 * cos(clothPhase), 0.0, 0.0));`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.z += clothSwing * sin(clothPhase);');
    s.fragmentShader = letLightThrough(s.fragmentShader, 0.34);
  };
  mat.customProgramCacheKey = () => 'cloth';
  return mat;
}
