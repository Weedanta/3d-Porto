# Architecture

This document explains how Sail to Banyuning is put together and why. For setup and controls, see the [README](README.md).

## Overview

The game is a static site. The one network service it talks to is an optional leaderboard for race times.

```mermaid
flowchart LR
  content["content.json"] --> layout["layout.ts<br/>islands, buoys, races"]
  html["index.html<br/>loading screen"] --> main["main.ts<br/>boot"]
  main -->|lazy import| game["game.ts<br/>scene and loop"]
  layout --> game
  input["input.ts<br/>keys and touch"] --> game
  sim["sim.ts<br/>boat physics"] --> game
  game --> world["world.ts, places.ts<br/>models"]
  game --> water["water.ts<br/>sea"]
  game --> ui["ui.ts<br/>panels, map, HUD"]
  game --> audio["audio.ts<br/>sound"]
  game -.->|optional| board["leaderboard.ts"]
```

Rules live apart from rendering. `sim.ts` and `layout.ts` import neither Three.js nor the DOM, which is why physics, races and buoy placement can be unit-tested in plain Node.

## Startup

1. **Loading screen.** `index.html` contains its own styles and one SVG chart, so something is visible before the first script arrives. `voyage.ts` moves a ship along the chart to match the loading progress. Building the world can block the page for up to a second at a time, so each leg is a browser animation of transform and opacity, which keeps running meanwhile.
2. **Game chunk.** `main.ts` imports `game.ts` on demand. Three.js sits in that chunk, and the entry script stays under 4 KB gzipped.
3. **Warm-up.** Shaders are compiled and the whole world is drawn once, hidden and distant objects included. Otherwise the first frames after setting sail would freeze while the graphics driver catches up.
4. **Start.** The chart tears open over the 3D ship, which lies in the same spot. The first key press or tap starts the game and also satisfies the browser rule that sound needs a user gesture.

## The main loop

Physics runs in fixed steps of 1/60 s. A frame may cover zero, one or several steps, and the ship is drawn at a pose interpolated between the last two. Steering therefore feels the same at 60 Hz and 144 Hz, and motion stays smooth on both.

The loop stops completely while the tab is hidden, and the music pauses with it.

## Content and layout

`content.json` is the only source for portfolio text. `buildMarkers` in `layout.ts` turns every project, job and section into a buoy on a ring around its island. The same data feeds the 3D scene, the sea chart, the minimap and the URL hashes, so they cannot disagree.

Random placement uses a seeded generator. The world is identical on every visit, and the tests can check that no buoy overlaps another, sits outside the map or blocks the start.

## The sea

Four sine waves are defined once in `water.ts`. That single list produces both the GLSL for the vertex shader and the `waveSample` function used by the game, so the ship, buoys and barrels float on the surface the player sees.

At load, the distance from each point of the sea to the nearest shore is written into a 384 × 384 texture. The shader uses it for shallow water, shore foam and calmer waves near land. The whole sea is one draw call.

## Models and textures

All models are assembled from Three.js geometry in code. Materials start with textures painted on a canvas, so the world is complete even with no image loaded. The large surfaces then swap to colour and normal maps baked in Blender once those have arrived. If a download fails, the canvas version stays.

To bake the textures again (Blender 5.3):

```bash
blender -b -P scripts/blender/bake_textures.py            # all surfaces
blender -b -P scripts/blender/bake_textures.py -- grass   # one surface
blender -b -P scripts/blender/bake_clouds.py              # storm clouds
```

## Light and time of day

`daytime.ts` runs one clock for the sky, sun, haze and sea. A full day takes ten minutes. `air.ts` replaces the standard Three.js fog with a shared haze model, so every material fades into the distance in the same way. After dark, `lamps.ts` lights the lanterns and passes the nearest ones to the water shader to be mirrored.

## Performance

| Technique | Where | Why |
| --- | --- | --- |
| Merge still parts by material | `merge.ts` | Models are written as many small meshes, which are slow to draw. The view from the start needs fewer than 200 draw calls. |
| Instancing | `world.ts`, `game.ts`, `lamps.ts` | Leaves, buoys and lamp glows repeat many times. |
| One particle pool | `particles.ts` | Smoke, splashes and sparks share a draw call. |
| Shadows and reflection take turns | `game.ts` | Each is redrawn every second frame, on alternating frames. |
| Light version | `quality.ts` | Touch devices get fewer leaves, a coarser far sea, smaller shadow maps and no reflection. |
| Resolution governor | `quality.ts` | Lowers the resolution when frames are slow, and undoes the last step if that did not help. |
| Frame pacer | `quality.ts` | Settles on an even rate on fast screens when frames keep arriving late. |

## Interface

Panels, map and HUD are HTML on top of the canvas. Text can be selected, links behave like links and screen readers can reach the content. The torn paper behind the panels is painted on a canvas at the size of each panel (`parchment.ts`).

## Data and privacy

Discoveries, missions and best times are kept in the visitor's `localStorage`. After a new best time the game asks for a name, and the time is sent to the leaderboard only if the player enters one. The browser identifies itself with a random ID. Times are checked on the server before they are saved. The database is private and is not part of this repository.

Postcards from photo mode are made on the device and never uploaded.

## Tests

`npm test` runs the Vitest suite in Node, without a browser. It covers:

- boat physics, collisions and joystick mapping
- buoy placement, deep links and race courses
- missions, discoveries and hidden places
- cannon aim, time of day and the camera views
- quality selection, the resolution governor and the frame pacer
- the loading screen animation and leaderboard names

## Module map

| Module | Responsibility |
| --- | --- |
| `main.ts`, `voyage.ts` | Boot, loading screen and the tear |
| `game.ts` | Scene, loop, races and wiring |
| `sim.ts` | Boat physics, collisions and input mapping |
| `layout.ts` | Content types, island map, buoys and race courses |
| `world.ts` | Islands, plants, landmarks, ship and monument |
| `places.ts`, `seacraft.ts`, `lighthouse.ts` | Hidden places, boats, whale, bottles and the lighthouse |
| `fun.ts`, `raceOffice.ts` | Race gates, dolphins, kraken and the race office |
| `cannons.ts`, `particles.ts` | Broadsides, barrels, smoke and splashes |
| `water.ts`, `noise.ts`, `reflection.ts` | Sea shader, wave sampling and mirror image |
| `air.ts`, `daytime.ts`, `clouds.ts`, `lamps.ts` | Haze, time of day, clouds and night lights |
| `craft.ts`, `surfaces.ts`, `merge.ts` | Prop building blocks, baked textures and mesh merging |
| `camera.ts`, `photo.ts` | Camera views and photo mode |
| `ui.ts`, `chart.ts`, `parchment.ts`, `skills.ts`, `icons.ts` | Panels, sea chart, paper, skill inventory and icons |
| `missions.ts`, `discoveries.ts`, `tour.ts` | Guided route, captain's log and first-visit hints |
| `input.ts`, `fullscreen.ts`, `quality.ts` | Controls, full screen, quality and frame pacing |
| `audio.ts` | Music, ambience and sound effects |
| `leaderboard.ts` | Optional online race times |
