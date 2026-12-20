# Wedanta Banyuning

A portfolio you sail through. Instead of scrolling a page, you steer a small ship around a group of islands. Each island holds part of my work: About, Projects, Career, Skills, Achievements and Contact. Sail up to a buoy and open it to read the details.

Classic site: [baguswedanta.com](https://baguswedanta.com)

## What's in it

- **Sailing:** WASD or the arrow keys on a computer. On phones and tablets, a joystick and touch buttons. The game picks the controls from how you touch the screen, not from how wide it is.
- **Content buoys:** light buoys float around each island. Press `E`, or tap the anchor, to open a panel with the details. Links are shareable, so `/#projects/kawal` opens that project directly.
- **Map and fast travel:** press `M` or click the minimap.
- **Races:** a race office floats next to the Mini-games island. It has two courses: a short lap around the island and a longer tour through Banyuning. Best times are saved in the browser.
- **The sea:** dolphins swim alongside you in open water. A kraken sleeps to the north-east. If you sail past the edge of the map, your ship sinks and comes back to the start.
- **Sound:** lo-fi music and ocean sounds, made in the browser while you play.

## How it stays light

Every model is built in code when the page loads, so there are no 3D model files and no audio files. Small textures are drawn on a canvas. The big surfaces (grass, sand, rock, brick, stone, limestone, boards, thatch, roof tiles, palm bark, painted steel, carved stone) and the storm clouds are baked in Blender to small WebP files. They load in the background: the game starts with its canvas textures and swaps when the baked ones arrive. The loading screen is plain HTML and CSS, so it shows before any JavaScript arrives. The 3D part is then loaded on demand.

| Piece | Size (gzip) |
| --- | --- |
| `index.html` with the boot screen | ~5 KB |
| Entry script | ~2 KB |
| Game and Three.js | ~249 KB |
| Baked textures and storm clouds (WebP, loaded in the background) | ~480 KB |

## Stack

- [Three.js](https://threejs.org) for rendering, with custom shaders for the water
- TypeScript and [Vite](https://vite.dev), with no UI framework
- [Vitest](https://vitest.dev) for unit tests (physics, layout, races)
- Static hosting on Vercel, with no backend

## Run it locally

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # unit tests
npm run build     # type-check and production build into dist/
```

Add `?debug` to the URL to show an FPS counter.

Phones and tablets get a light version: fewer leaves, a coarser far sea, shadows redrawn every second frame, and a resolution that drops by itself when the game runs slowly. `?quality=lite` or `?quality=full` overrides the choice on any device.

## Baking the textures

The images in `public/tex` come from two scripts that run in [Blender](https://www.blender.org) 5.3:

```bash
blender -b -P scripts/blender/bake_textures.py            # all surfaces
blender -b -P scripts/blender/bake_textures.py -- grass   # only one
blender -b -P scripts/blender/bake_clouds.py              # the storm clouds
```

Sun direction, haze and fog colour are set in [`src/air.ts`](src/air.ts).

## Editing the content

All text lives in [`src/content/content.json`](src/content/content.json): profile, projects, experience, skills, achievements and contact. Buoys are placed around their islands automatically, so adding a project only takes a new entry.

- Section colours for the buoys are set in `SECTION_COLOR` in [`src/layout.ts`](src/layout.ts).
- To give one project or job its own colour, add `"buoyColor": "#1e88e5"` to its entry.
- The skill crates on Skill Cargo are listed in `CARGO` in [`src/world.ts`](src/world.ts).

## Project layout

```
index.html          boot screen and HUD styles
src/main.ts         boot, loading progress, start
src/game.ts         scene, loop, camera, buoys, races, panels
src/world.ts        islands, plants, landmarks, ship, monument
src/water.ts        sea shader and wave sampling
src/air.ts          sun direction, haze and fog shared by everything
src/surfaces.ts     loads the textures baked in Blender
src/clouds.ts       sky clouds: heaps of lit 3D puffs, drawn in one shader
src/quality.ts      full and light version, automatic resolution
src/fun.ts          race gates, dolphins, kraken, race office
src/sim.ts          boat physics and collisions
src/layout.ts       content types, island map, marker and race layout
src/ui.ts           panels, map, HUD
src/input.ts        keyboard, joystick and touch buttons
src/audio.ts        generative music and sound effects
src/icons.ts        hand-drawn SVG icons
```

## Deploy

Push to a Git repository connected to Vercel. `vercel.json` builds with `npm run build` and serves `dist/`, with long cache headers on hashed assets.

---

Made by [Bagus Wedanta](https://baguswedanta.com).
