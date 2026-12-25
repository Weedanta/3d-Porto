# Wedanta Banyuning

A portfolio you sail through. Instead of scrolling a page, you steer a small ship around a group of islands. Each island holds part of my work: About, Projects, Career, Skills, Achievements and Contact. Sail up to a buoy and open it to read the details.

Classic site: [baguswedanta.com](https://baguswedanta.com)

## What's in it

- **Sailing:** WASD or the arrow keys on a computer. On phones and tablets, a joystick and touch buttons. The game picks the controls from how you touch the screen, not from how wide it is. On small screens the other buttons fold into one menu, and a full screen button turns the game sideways (Android; iPhones do not let a page do that).
- **Content buoys:** light buoys float around each island. Press `E`, or tap the anchor, to open a panel with the details. Links are shareable, so `/#projects/kawal` opens that project directly.
- **Map and fast travel:** press `M` or click the minimap.
- **Races:** a race office floats next to the Mini-games island. It has two courses: a short lap around the island and a longer tour through Banyuning. Best times are saved in the browser.
- **Day and night:** the sky moves from day to sunset, night and dawn. After dark the lanterns, torches and light buoys come on and light the water. Press `T` to skip ahead.
- **Hidden places:** a sea temple, a shipwreck, a fishing fleet and a whale are out there. They show as `?` on the map until you find them. Eight bottles drift around with letters inside.
- **Cannons:** press `F` to fire at the floating barrels, or to fight the kraken. The guns pick the closest target on each side.
- **Captain's log:** press `L` to see the 14 things there are to discover, with a hint for each one you have not found. Progress is saved in the browser.
- **Photo mode:** press `P`, turn the camera, and save the picture as a postcard.
- **Camera:** press `V` to change the view, or drag to look around.
- **The sea:** dolphins swim alongside you in open water. A kraken sleeps to the north-east. If you sail past the edge of the map, your ship sinks and comes back to the start.
- **Sound:** lo-fi music and ocean sounds, made in the browser while you play.

## How it stays light

Every model is built in code when the page loads, so there are no 3D model files and no audio files. Small textures are drawn on a canvas. The big surfaces (grass, sand, rock, brick, stone, limestone, boards, thatch, roof tiles, palm bark, painted steel, carved stone) and the storm clouds are baked in Blender to small WebP files. They load in the background: the game starts with its canvas textures and swaps when the baked ones arrive. The loading screen is plain HTML and CSS with one drawing, so it shows before any JavaScript arrives: a sea chart on which a little ship sails to the red X while the game loads. Then the chart tears in two and the 3D ship lies in the same spot. The 3D part is then loaded on demand.

Parts that never move are merged by material after they are built, so the view from the start takes about 200 draw calls instead of 500. All lamp glows share one draw call, and so do all smoke, splash and spark particles. The mirror image in the sea only exists in the full version.

| Piece | Size (gzip) |
| --- | --- |
| `index.html` with the boot screen and all HUD styles | ~14 KB |
| Sea chart of the loading screen (SVG) | ~110 KB |
| Entry script | ~4 KB |
| Game and Three.js | ~286 KB |
| Baked textures and storm clouds (WebP, loaded in the background) | ~590 KB |

## Stack

- [Three.js](https://threejs.org) for rendering, with custom shaders for the water
- TypeScript and [Vite](https://vite.dev), with no UI framework
- [Vitest](https://vitest.dev) for unit tests (physics, layout, races, discoveries, cannons, time of day)
- Static hosting on Vercel, with no backend

## Run it locally

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # unit tests
npm run build     # type-check and production build into dist/
```

Add `?debug` to the URL to show an FPS counter, and `?time=day`, `sunset`, `night` or `dawn` to choose the starting time.

Phones and tablets get a light version: fewer leaves, a coarser far sea, shadows redrawn every second frame, no mirror image in the sea, and a resolution that drops by itself when the game runs slowly. `?quality=lite` or `?quality=full` overrides the choice on any device.

## Baking the textures

The images in `public/tex` come from two scripts that run in [Blender](https://www.blender.org) 5.3:

```bash
blender -b -P scripts/blender/bake_textures.py            # all surfaces
blender -b -P scripts/blender/bake_textures.py -- grass   # only one
blender -b -P scripts/blender/bake_clouds.py              # the storm clouds
```

The chart of the loading screen is drawn from the island positions in [`src/layout.ts`](src/layout.ts). Draw it again after moving or renaming an island:

```bash
node scripts/make-boot-chart.mjs
```

Sun direction, haze and fog colour are set in [`src/air.ts`](src/air.ts).

## Editing the content

All text lives in [`src/content/content.json`](src/content/content.json): profile, projects, experience, skills, achievements, contact and the letters in the bottles. Buoys are placed around their islands automatically, so adding a project only takes a new entry.

- Section colours for the buoys are set in `SECTION_COLOR` in [`src/layout.ts`](src/layout.ts).
- To give one project or job its own colour, add `"buoyColor": "#1e88e5"` to its entry.
- Each entry in `bottles` needs a spot in `BOTTLE_SPOTS` in [`src/layout.ts`](src/layout.ts). A test checks that the numbers match.
- What counts as a discovery is listed in [`src/discoveries.ts`](src/discoveries.ts).
- The skill crates on Skill Cargo are listed in `CARGO` in [`src/world.ts`](src/world.ts).

## Project layout

```
index.html          boot screen and HUD styles
src/main.ts         boot, loading progress, start
src/voyage.ts       loading screen: the ship on the chart, and the tear
src/game.ts         scene, loop, camera, buoys, races, panels
src/world.ts        islands, plants, landmarks, ship, monument
src/water.ts        sea shader and wave sampling
src/air.ts          sun direction, haze and fog shared by everything
src/daytime.ts      the day: sky, sun and light for each phase
src/reflection.ts   mirror image in the sea (full version)
src/lamps.ts        lantern, torch and buoy lights at night
src/camera.ts       chase, top and photo camera
src/places.ts       temple, wreck, and where the hidden things float
src/seacraft.ts     fishing boats, barrels, bottles and the whale, up close
src/lighthouse.ts   the lighthouse and its beams, which sweep the sea
src/craft.ts        lofts, tubes, boards and textured materials for detailed props
src/cannons.ts      broadsides and floating barrels
src/particles.ts    smoke, splashes and sparks
src/discoveries.ts  the captain's log
src/photo.ts        photo mode and postcards
src/merge.ts        merges still parts by material
src/noise.ts        the noise texture the sea shader reads
src/surfaces.ts     loads the textures baked in Blender
src/clouds.ts       sky clouds: heaps of lit 3D puffs, drawn in one shader
src/quality.ts      full and light version, automatic resolution
src/fun.ts          race gates, dolphins, kraken, race office
src/sim.ts          boat physics and collisions
src/layout.ts       content types, island map, marker and race layout
src/ui.ts           panels, map, HUD
src/parchment.ts    torn chart paper behind the panels, treasure map drawing
src/input.ts        keyboard, joystick and touch buttons
src/audio.ts        generative music and sound effects
src/fullscreen.ts   full screen, turned sideways on phones
src/icons.ts        hand-drawn SVG icons
```

## Deploy

Push to a Git repository connected to Vercel. `vercel.json` builds with `npm run build` and serves `dist/`, with long cache headers on hashed assets.

---

Made by [Bagus Wedanta](https://baguswedanta.com).
