# Sail to Banyuning

An interactive 3D portfolio that runs in the browser. Visitors steer a small ship around a group of islands, and each island holds one part of my work: About, Projects, Career, Skills, Achievements and Contact.

**[Play it live](https://play.baguswedanta.com)** · [Architecture](ARCHITECTURE.md) · [Classic site](https://baguswedanta.com)

[![A ship with a dragon figurehead sailing past the WEDANTA monument at sunset](public/og.jpg)](https://play.baguswedanta.com)

| | |
| --- | --- |
| ![A project panel drawn as a torn treasure map next to Project Isles](.github/images/panel.jpg) | ![The lighthouse at night, sweeping its beams over the sea](.github/images/night.jpg) |
| ![The sea chart with every island, buoy and race course](.github/images/chart.jpg) | ![The ship under sail at sunset, with buoys and race gates around it](.github/images/sail.jpg) |

## Highlights

- **Built in code.** There are no 3D model files. Islands, ship, buildings and creatures are generated in TypeScript when the page loads.
- **A sea the ship really rides.** The wave formula runs in the water shader and in the game logic, so the hull follows the surface on screen.
- **Small download.** The game and Three.js are about 286 KB gzipped. Baked textures add about 590 KB and load in the background.
- **Fits the device.** Phones and tablets get a lighter version of the world, and the resolution drops by itself when the game runs slowly.
- **Generated sound.** The lo-fi music, the ocean and all effects are synthesised with the Web Audio API, so the game ships no audio files.
- **Driven by one JSON file.** Adding a project to `content.json` places its buoy, map marker, panel and shareable link.

## What visitors can do

- Open any project or job from its buoy, or link straight to it (for example [`/#projects/kawal`](https://play.baguswedanta.com/#projects/kawal)).
- Travel quickly by picking an island on the sea chart.
- Race two courses against the clock, with an online leaderboard.
- Find 14 hidden discoveries, including a sea temple, a shipwreck, a fishing fleet, a whale and letters in bottles.
- Fire the cannons at floating barrels, or at the kraken in the north-east.
- Watch the sky go from day to sunset, night and dawn, and save a postcard in photo mode.

### Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` or arrow keys | Sail |
| `Shift` | Boost |
| `E` | Open the nearest buoy |
| `F` | Fire the cannons |
| `M` | Sea chart and fast travel |
| `L` | Captain's log |
| `V` | Change the camera view |
| `T` | Skip to the next time of day |
| `P` | Photo mode |
| `R` | Return to the start |

Touch devices get a joystick and on-screen buttons instead. The game looks at the type of pointer, not at the screen width, to decide which one to show.

## Tech stack

| Area | Tools |
| --- | --- |
| Rendering | [Three.js](https://threejs.org) with custom GLSL shaders |
| Language and build | TypeScript, [Vite](https://vite.dev) |
| Interface | Plain HTML, CSS and SVG, no UI framework |
| Sound | Web Audio API |
| Textures | [Blender](https://www.blender.org), baked with Python scripts |
| Tests | [Vitest](https://vitest.dev) |
| Hosting | [Vercel](https://vercel.com) |

## How it works

1. `index.html` holds the loading screen, so it appears before any JavaScript has run. A small ship crosses a sea chart while the game loads.
2. `main.ts` checks for WebGL 2 and then imports the game as a separate chunk. Browsers without WebGL 2 get a link to the classic site instead.
3. `layout.ts` reads `content.json` and works out where every island, buoy and race gate goes.
4. `world.ts` and its neighbours build the models. Parts that never move are merged by material to cut draw calls.
5. The loop in `game.ts` moves the ship in fixed steps of 1/60 s and draws it at a position between the last two steps, so it looks smooth at any refresh rate.

[ARCHITECTURE.md](ARCHITECTURE.md) covers each part in more detail, along with the reasons behind the main decisions.

## Run it locally

You need a current version of [Node.js](https://nodejs.org) with npm.

```bash
git clone https://github.com/Weedanta/3d-Porto.git
cd 3d-Porto
npm install
npm run dev
```

The game opens at `http://localhost:5173`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run the unit tests |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the production build |

The online leaderboard is optional. Without the two values in [`.env.example`](.env.example) the game runs normally and the race office shows the board as offline. The leaderboard's database is private and is not part of this repository.

### URL options

| Option | Effect |
| --- | --- |
| `?debug` | Show frame rate, draw calls and triangle count |
| `?time=day`, `sunset`, `night` or `dawn` | Choose the starting time of day |
| `?quality=lite` or `full` | Override the automatic quality choice |

## Edit the content

All portfolio text lives in [`src/content/content.json`](src/content/content.json). To add a project, add an entry to `projects`. The game places its buoy, and the tests fail if anything overlaps.

- Section colours are set in `SECTION_COLOR` in [`src/layout.ts`](src/layout.ts). A single project or job can have its own colour with `"buoyColor": "#1e88e5"`.
- Each letter in `bottles` needs a position in `BOTTLE_SPOTS` in the same file.
- After moving or renaming an island, redraw the loading screen chart with `node scripts/make-boot-chart.mjs`.

## Project structure

```
index.html            loading screen and interface styles
src/                  the game (module map in ARCHITECTURE.md)
src/content/          portfolio content
public/               icons, share image and baked textures
scripts/              loading chart, monument lettering and Blender bakes
promo/                the trailer, filmed from the real game with Remotion
```

---

Designed and built by [Bagus Wedanta](https://baguswedanta.com) · [LinkedIn](https://www.linkedin.com/in/baguswedanta/)
