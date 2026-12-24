/**
 * The big map ("sea chart"): an SVG drawn from the same data as the 3D world, so every
 * island outline, rock, buoy and race gate sits where it really is.
 */
import { DISCOVERIES } from './discoveries';
import { ISLAND_SHAPES, PLACE_IDS, PLACES, RACE_IDS, RACES, rng, SHAPE_SAMPLES, WORLD_RADIUS, ZONES, type Marker, type PlaceId, type Zone, type ZoneId } from './layout';

export interface MapFeatures {
  rocks: readonly { x: number; z: number; r: number }[];
  markers: readonly Marker[];
  kraken: { x: number; z: number };
  monument: { x: number; z: number };
  raceOffice: { x: number; z: number };
}

/** What the hint box says about each island. */
export const ZONE_HINTS: Record<ZoneId, string> = {
  profile: 'Who I am, in a few lines. A good first stop.',
  projects: 'Twenty projects. The featured ones float on the inner ring.',
  skills: 'Crates of the tools I use most, and the full skill list.',
  achievements: 'Awards, certificates and my GitHub numbers.',
  career: 'Every role I have had, oldest first along the harbour.',
  contact: 'Email, GitHub and LinkedIn. Look for the lighthouse.',
  games: 'Sail up to the RACES raft and press E to pick a course.',
};

/** Points of interest that only show a hint (they are not travel targets). */
export const POI_HINTS = {
  kraken: { title: 'Kraken lair', text: 'Something big sleeps under the whirlpool. Keep your distance.' },
  monument: { title: 'WEDANTA monument', text: 'Where every voyage starts. Press R to sail back here.' },
  office: { title: 'Race office', text: 'Two courses: Island Lap and Grand Tour. Best times are saved.' },
  edge: { title: 'Storm wall', text: 'Dark clouds ring Banyuning. Sail into them and the sea takes your ship.' },
} as const;

export type PoiId = keyof typeof POI_HINTS;

export const isPlace = (id: string): id is PlaceId => (PLACE_IDS as string[]).includes(id);

/** What the hint box says about a hidden place, before and after it is found. */
export function placeHint(id: PlaceId, found: boolean) {
  const d = DISCOVERIES.find((x) => x.id === id)!;
  return found ? { title: d.title, text: d.text } : { title: 'Uncharted', text: d.hint };
}

const f = (n: number) => n.toFixed(1);

/** Outline of an island, grown or shrunk from its real shoreline. */
function blob(z: Zone, scale: number, add = 0) {
  const pts = ISLAND_SHAPES[z.id].map((r, i) => {
    const a = (i / SHAPE_SAMPLES) * Math.PI * 2;
    const rr = r * scale + add;
    return `${f(z.x + Math.cos(a) * rr)},${f(z.z + Math.sin(a) * rr)}`;
  });
  return `M${pts.join('L')}Z`;
}

/** Farthest shoreline point from the island centre (labels go just below it). */
export const zoneReach = (id: ZoneId) => Math.max(...ISLAND_SHAPES[id]);

/** A small lumpy rock, the same lumpy shape on every visit. */
function rockPath(x: number, z: number, r: number, seed: number) {
  const rand = rng(seed);
  const n = 6;
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + rand() * 0.5;
    const rr = r * (0.75 + rand() * 0.45);
    return `${f(x + Math.cos(a) * rr)},${f(z + Math.sin(a) * rr)}`;
  });
  return `M${pts.join('L')}Z`;
}

/** A few palm dots on each island, so they read as land and not as stickers. */
function palms(z: Zone) {
  const rand = rng(911 + Math.round(z.x * 7 + z.z));
  const reach = zoneReach(z.id);
  let out = '';
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI * 2;
    const d = reach * (0.25 + rand() * 0.4);
    out += `<circle class="palm" cx="${f(z.x + Math.cos(a) * d)}" cy="${f(z.z + Math.sin(a) * d)}" r="${f(1.3 + rand() * 0.8)}"/>`;
  }
  return out;
}

/**
 * Storm clouds around the rim of the chart: puffy cumulus shapes (a flat base and rounded heads),
 * shadow below and light on top, roughened by an SVG turbulence filter so no edge is a clean circle.
 */
function stormClouds() {
  const rand = rng(5150);
  const N = 30;
  let shadow = '';
  let body = '';
  let light = '';
  let curls = '';
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + (rand() - 0.5) * 0.08;
    const d = WORLD_RADIUS - 5 + rand() * 6;
    const cx = Math.cos(a) * d;
    const cy = Math.sin(a) * d;
    const w = 20 + rand() * 10;
    // Lobes along the rim, a bigger head towards the middle of the chart.
    const tx = -Math.sin(a);
    const ty = Math.cos(a);
    const lobes: [number, number, number][] = [];
    for (let j = -2; j <= 2; j++) {
      const along = (j / 2) * w * 0.55;
      const inward = (j === 0 ? 6 : 2) + rand() * 3;
      const r = (j === 0 ? 0.5 : 0.36) * w * (0.8 + rand() * 0.3);
      lobes.push([cx + tx * along - Math.cos(a) * inward, cy + ty * along - Math.sin(a) * inward, r]);
    }
    for (const [x, y, r] of lobes) {
      shadow += `<circle cx="${f(x + Math.cos(a) * 1.6)}" cy="${f(y + Math.sin(a) * 1.6 + 1.4)}" r="${f(r)}"/>`;
      body += `<circle class="c${i % 3}" cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`;
      light += `<circle cx="${f(x - 0.25 * r)}" cy="${f(y - 0.3 * r)}" r="${f(r * 0.55)}"/>`;
    }
    if (i % 2 === 0) {
      const [x, y, r] = lobes[2];
      curls += `<path d="M${f(x - r * 0.5)},${f(y + r * 0.1)}a${f(r * 0.35)},${f(r * 0.35)} 0 1 1 ${f(r * 0.5)},${f(r * 0.25)}"/>`;
    }
  }
  return `<g class="clouds" filter="url(#mc-rough)">
    <g class="cl-shadow">${shadow}</g><g class="cl-body">${body}</g><g class="cl-light">${light}</g>
  </g><g class="cl-curls">${curls}</g>`;
}

export function chartSvg(m: MapFeatures) {
  const R = WORLD_RADIUS;
  // Rhumb lines: courses fanning out from three wind roses, as on any chart of the time
  const grid = [[0, 0], [-88, 78], [92, -84]].flatMap(([x, y], k) =>
    Array.from({ length: k ? 16 : 32 }, (_, i) => {
      const a = (i / (k ? 16 : 32)) * Math.PI * 2;
      return `M${x},${y}L${f(x + Math.cos(a) * R * 2)},${f(y + Math.sin(a) * R * 2)}`;
    }),
  );
  // Degree scale around the rim: black and white bars between two lines
  const bars = Array.from({ length: 36 }, (_, i) => {
    const [a, b] = [i / 36, (i + 0.5) / 36].map((t) => t * Math.PI * 2);
    return `M${f(Math.cos(a) * (R - 2.2))},${f(Math.sin(a) * (R - 2.2))}A${R - 2.2},${R - 2.2} 0 0 1 ${f(Math.cos(b) * (R - 2.2))},${f(Math.sin(b) * (R - 2.2))}`;
  }).join('');

  const routes = RACE_IDS.map((id) => {
    const pts = RACES[id].gates.map((g) => `${f(g.x)},${f(g.z)}`).join(' ');
    const s = RACES[id].gates[0];
    return `<polygon class="route route-${id}" points="${pts}"/>
      <g class="route-start" transform="translate(${f(s.x)},${f(s.z)})"><path class="pole" d="M0 0V-6"/><path class="cf" d="M0-6h4.5v3H0z"/></g>`;
  }).join('');

  const shallows = ZONES.map((z) => `<path class="shallow" d="${blob(z, 1.5, 4)}"/>`).join('');
  const reefs = m.rocks.map((r) => `<circle class="reef" cx="${f(r.x)}" cy="${f(r.z)}" r="${f(r.r + 2.2)}"/>`).join('');
  const rocks = m.rocks.map((r, i) => `<path class="rock" d="${rockPath(r.x, r.z, Math.max(1.6, r.r), 4040 + i)}"/>`).join('');

  const isles = ZONES.map(
    (z) => `<g class="isle" data-zone="${z.id}">
      <path class="coast" d="${blob(z, 1, 3)}"/><path class="coast" d="${blob(z, 1, 1.6)}"/><path class="sand" d="${blob(z, 1)}"/>
      <path class="grass" d="${blob(z, 0.74)}"/>
      <path class="hill" d="${blob(z, 0.4)}"/>
      ${palms(z)}
    </g>`,
  ).join('');

  const buoys = m.markers
    .map((k) => `<circle class="buoy" data-key="${k.key}" data-zone="${k.zone}" cx="${f(k.x)}" cy="${f(k.z)}" r="2.4" style="--c:${k.color}"/>`)
    .join('');

  const { kraken: K, monument: M, raceOffice: O } = m;
  // Whirlpool spiral and a few tentacle curls over the kraken lair.
  let spiral = `M${f(K.x)},${f(K.z)}`;
  for (let t = 0; t <= 3.2 * Math.PI * 2; t += 0.35) {
    const rr = 1 + t * 0.55;
    spiral += `L${f(K.x + Math.cos(t) * rr)},${f(K.z + Math.sin(t) * rr)}`;
  }
  const tentacles = [0.4, 2.2, 4.1]
    .map((a) => {
      const x0 = K.x + Math.cos(a) * 13;
      const z0 = K.z + Math.sin(a) * 13;
      const x1 = K.x + Math.cos(a + 0.5) * 19;
      const z1 = K.z + Math.sin(a + 0.5) * 19;
      return `M${f(x0)},${f(z0)}Q${f(x1)},${f(z0)} ${f(x1)},${f(z1)}`;
    })
    .join('');

  // Hidden places: a question mark until the ship has been there.
  const places = PLACE_IDS.map(
    (id) => `<g class="poi place" data-poi="${id}" transform="translate(${f(PLACES[id].x)},${f(PLACES[id].z)})"><circle class="spot" r="6.5"/><text class="q" y="3.4">?</text><path class="x" d="M-2.6-2.6L2.6 2.6M2.6-2.6L-2.6 2.6"/></g>`,
  ).join('');

  return `<svg class="map-chart" viewBox="${-R} ${-R} ${R * 2} ${R * 2}" aria-hidden="true">
    <defs>
      <radialGradient id="mc-sea"><stop offset="0" stop-color="#7fae9f" stop-opacity=".34"/><stop offset=".7" stop-color="#5f9a92" stop-opacity=".42"/><stop offset="1" stop-color="#45777a" stop-opacity=".55"/></radialGradient>
      <pattern id="mc-waves" width="18" height="12" patternUnits="userSpaceOnUse"><path d="M1 7q4-4 8 0t8 0" fill="none" stroke="#3d5c58" stroke-opacity=".24" stroke-width=".7"/></pattern>
      <clipPath id="mc-clip"><circle r="${R}"/></clipPath>
      <filter id="mc-rough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="4.5"/></filter>
    </defs>
    <g clip-path="url(#mc-clip)">
      <circle r="${R}" fill="url(#mc-sea)"/>
      <circle r="${R}" fill="url(#mc-waves)"/>
      <path class="grid" d="${grid.join('')}"/>
      <g class="poi" data-poi="edge">${stormClouds()}</g>
      ${shallows}${reefs}${routes}${rocks}
      <g class="poi" data-poi="kraken"><circle class="lair" cx="${f(K.x)}" cy="${f(K.z)}" r="20"/><path class="swirl" d="${spiral}"/><path class="tentacle" d="${tentacles}"/></g>
      ${isles}
      <g class="poi" data-poi="monument" transform="translate(${f(M.x)},${f(M.z)})"><circle class="hit" r="7"/><rect class="stone" x="-7" y="-2.2" width="14" height="4.4" rx="1"/><path class="letters" d="M-5 0h10"/></g>
      <g class="poi" data-poi="office" transform="translate(${f(O.x)},${f(O.z)})"><circle class="hit" r="6"/><rect class="raft" x="-3.5" y="-2.5" width="7" height="5" rx="1"/><path class="pole" d="M0 0V-7"/><path class="cf" d="M0-7h5v3H0z"/></g>
      ${places}
      ${buoys}
    </g>
    <g class="scale"><circle r="${R - 0.6}"/><circle r="${R - 3.8}"/><path d="${bars}"/></g>
  </svg>`;
}

/** Compass rose for the corner of the chart: brass ring with ticks, an eight-point star and N/E/S/W. */
export const compassSvg = (() => {
  const ticks = Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    const r0 = i % 4 === 0 ? 21 : 22.3;
    return `M${f(Math.sin(a) * r0)},${f(-Math.cos(a) * r0)}L${f(Math.sin(a) * 23.5)},${f(-Math.cos(a) * 23.5)}`;
  }).join('');
  // A point of the star: dark half and light half, so it looks bevelled.
  const point = (deg: number, len: number, wid: number, dark: string, light: string) =>
    `<g transform="rotate(${deg})"><path d="M0-${len}L${wid} 0H0Z" fill="${light}"/><path d="M0-${len}L-${wid} 0H0Z" fill="${dark}"/></g>`;
  const minor = [45, 135, 225, 315].map((d) => point(d, 10, 2.4, '#8a6a3c', '#d9b77a')).join('');
  const major = [90, 180, 270].map((d) => point(d, 14.5, 3.4, '#3a2312', '#8a6a44')).join('');
  return `<svg class="map-compass" viewBox="-28 -28 56 56" aria-hidden="true">
  <circle r="26" fill="#f7ecd3" stroke="#8a6a3c" stroke-width="1.6"/>
  <circle r="23.5" fill="none" stroke="#c9a66b" stroke-width="1"/>
  <path d="${ticks}" stroke="#8a6a3c" stroke-width=".9"/>
  <circle r="11.5" fill="none" stroke="#c9a66b" stroke-width=".7" stroke-dasharray="1.5 1.5"/>
  ${minor}${major}${point(0, 15.5, 3.8, '#a8321f', '#e25a3c')}
  <circle r="2.6" fill="#f2c14e" stroke="#8a6a3c" stroke-width=".8"/>
  <g font-size="6.5" font-weight="800" text-anchor="middle" font-family="Georgia, serif" fill="#3a2312">
    <text y="-16.4" fill="#a8321f">N</text><text x="19" y="2.3">E</text><text y="21" >S</text><text x="-19" y="2.3">W</text>
  </g>
</svg>`;
})();
