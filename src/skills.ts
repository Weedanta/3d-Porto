/**
 * The Skills panel as a game inventory: every skill is an item slot with its own icon.
 * Tools use their brand marks (Simple Icons, CC0; only the ones imported here are bundled);
 * hard skills, soft skills and languages get hand-drawn icons in the game's outline style.
 */
import {
  siDocker,
  siFlutter,
  siFramer,
  siGit,
  siGo,
  siInertia,
  siKotlin,
  siLaravel,
  siMysql,
  siNestjs,
  siNextdotjs,
  siOpenjdk,
  siPostgresql,
  siPython,
  siReact,
  siRedis,
  siRust,
  siSupabase,
  siTailwindcss,
  siTypescript,
  siVuedotjs,
} from 'simple-icons';

type Brand = { path: string; hex: string };
const brand = (b: Brand, hex = b.hex) => ({ svg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${b.path}"/></svg>`, color: `#${hex}` });

/** Outline style shared with the rest of the HUD: navy 1.8px strokes, warm fills. */
const ink = 'stroke="#17394a" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"';
const drawn = (body: string, color: string) => ({ svg: `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`, color });

const ICONS: Record<string, { svg: string; color: string }> = {
  'Next.js': brand(siNextdotjs),
  TypeScript: brand(siTypescript),
  React: brand(siReact, '1aa7c9'),
  NestJS: brand(siNestjs),
  'Inertia.js': brand(siInertia),
  Laravel: brand(siLaravel),
  Vue: brand(siVuedotjs),
  Flutter: brand(siFlutter),
  Go: brand(siGo),
  Rust: brand(siRust),
  Kotlin: brand(siKotlin),
  Java: brand(siOpenjdk, 'E76F00'),
  Python: brand(siPython),
  Docker: brand(siDocker),
  MySQL: brand(siMysql),
  PostgreSQL: brand(siPostgresql),
  Redis: brand(siRedis),
  Supabase: brand(siSupabase, '24b47e'),
  DB2: drawn(
    `<ellipse cx="12" cy="6" rx="7" ry="2.6" fill="#7fb8e6" ${ink}/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6" fill="#5b9bd5" ${ink}/><path d="M5 10c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6M5 14c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6" fill="none" ${ink}/>`,
    '#1f70c1',
  ),
  'Tailwind CSS': brand(siTailwindcss),
  'Framer Motion': brand(siFramer),
  Git: brand(siGit),

  // Hard skills
  'Front-end Programming': drawn(`<rect x="2.5" y="4" width="19" height="15" rx="2.5" fill="#fff" ${ink}/><path d="M2.5 8h19" ${ink}/><path d="M9 11.5 6.5 14 9 16.5M15 11.5l2.5 2.5-2.5 2.5M12.8 11l-1.6 6" fill="none" stroke="#e0553a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`, '#e0553a'),
  'Responsive Design': drawn(`<rect x="2" y="5" width="14" height="10" rx="1.5" fill="#bfe6e2" ${ink}/><path d="M6 19h6M9 15v4" ${ink}/><rect x="15" y="9" width="7" height="11" rx="1.5" fill="#ffd23f" ${ink}/><path d="M17.8 17.5h1.4" ${ink}/>`, '#1f8f8c'),
  'State Management': drawn(`<circle cx="12" cy="5" r="2.6" fill="#ffd23f" ${ink}/><circle cx="5" cy="18" r="2.6" fill="#7fe8e0" ${ink}/><circle cx="19" cy="18" r="2.6" fill="#f2a13a" ${ink}/><path d="M10.6 7.3 6.4 15.7M13.4 7.3l4.2 8.4M7.6 18h8.8" fill="none" ${ink}/>`, '#f2a13a'),
  'RESTful API Integration': drawn(`<path d="M4 9h11l-3-3M20 15H9l3 3" fill="none" ${ink}/><rect x="1.5" y="6.5" width="4" height="5" rx="1" fill="#7fe8e0" ${ink}/><rect x="18.5" y="12.5" width="4" height="5" rx="1" fill="#ffd23f" ${ink}/>`, '#1b6f8c'),
  'Microservice Architecture': drawn(`<rect x="3" y="3" width="7" height="7" rx="1.5" fill="#7fe8e0" ${ink}/><rect x="14" y="3" width="7" height="7" rx="1.5" fill="#ffd23f" ${ink}/><rect x="3" y="14" width="7" height="7" rx="1.5" fill="#f2a13a" ${ink}/><rect x="14" y="14" width="7" height="7" rx="1.5" fill="#e0553a" ${ink}/><path d="M10 6.5h4M6.5 10v4M17.5 10v4M10 17.5h4" ${ink}/>`, '#7a4fb0'),
  MVC: drawn(`<rect x="8" y="2.5" width="8" height="6" rx="1.5" fill="#ffd23f" ${ink}/><rect x="2" y="15.5" width="8" height="6" rx="1.5" fill="#7fe8e0" ${ink}/><rect x="14" y="15.5" width="8" height="6" rx="1.5" fill="#f2a13a" ${ink}/><path d="M10 8.5 6 15.5M14 8.5l4 7M10 18.5h4" fill="none" ${ink}/>`, '#c98a4b'),
  'Object-Oriented Programming': drawn(`<path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" fill="#bfe6e2" ${ink}/><path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" fill="none" ${ink}/><path d="M12 11.5 20.5 7v10L12 21.5z" fill="#7fc8c2" ${ink}/>`, '#1f8f8c'),
  'System Analysis & Design': drawn(`<rect x="8" y="2" width="8" height="5" rx="1.2" fill="#ffd23f" ${ink}/><path d="M12 7v3M12 10 5.5 13.5M12 10l6.5 3.5" fill="none" ${ink}/><path d="M5.5 12 9 15.5 5.5 19 2 15.5z" fill="#7fe8e0" ${ink}/><rect x="15" y="13" width="7" height="5" rx="1.2" fill="#f2a13a" ${ink}/><path d="M5.5 19v2.5h13V18" fill="none" ${ink}/>`, '#d8432f'),

  // Soft skills
  Leadership: drawn(`<path d="M6 22V3" ${ink}/><path d="M6 4h12l-3 4 3 4H6z" fill="#e0553a" ${ink}/><circle cx="10.5" cy="8" r="1.5" fill="#ffd23f"/>`, '#d8432f'),
  'Time Management': drawn(`<path d="M6 2.5h12M6 21.5h12" ${ink}/><path d="M7 2.5c0 5 10 5 10 9.5S7 16.5 7 21.5h10C17 16.5 7 16.5 7 12s10-4.5 10-9.5" fill="#f6e7c4" ${ink}/><path d="M9.5 19.5h5l-2.5-2.5z" fill="#f2a13a"/><path d="M10 6.5h4L12 8.5z" fill="#f2a13a"/>`, '#c98a4b'),
  'Problem Solving': drawn(`<path d="M4 4h6a2 2 0 1 1 4 0h6v6a2 2 0 1 0 0 4v6h-6a2 2 0 1 0-4 0H4v-6a2 2 0 1 1 0-4z" fill="#7fe8e0" ${ink}/><path d="M12 4v16M4 12h16" stroke="#17394a" stroke-width="1" stroke-dasharray="2 2"/>`, '#1f8f8c'),
  'Critical Thinking': drawn(`<path d="M12 2.5a6.5 6.5 0 0 0-4 11.6c.8.6 1 1.4 1 2.4h6c0-1 .2-1.8 1-2.4A6.5 6.5 0 0 0 12 2.5z" fill="#ffd23f" ${ink}/><path d="M9 19h6M10 21.5h4" ${ink}/><path d="M10.5 12.5 12 9l1.5 3.5" fill="none" stroke="#e0553a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`, '#f2a13a'),
  'Team Communication': drawn(`<path d="M2.5 5.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-3.5 3v-3a2 2 0 0 1-2-2z" fill="#7fe8e0" ${ink}/><path d="M17.5 8.5h2a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2v3L16 17.5h-4.5a2 2 0 0 1-2-2v-1" fill="#ffd23f" ${ink}/><circle cx="6.5" cy="8" r=".9" fill="#17394a"/><circle cx="9" cy="8" r=".9" fill="#17394a"/><circle cx="11.5" cy="8" r=".9" fill="#17394a"/>`, '#1b6f8c'),

  // Spoken languages: little flags on a pole, like the one on the ship.
  English: drawn(`<path d="M4 22V2.5" ${ink}/><rect x="4" y="3.5" width="17" height="11" rx="1" fill="#1f4a99"/><path d="M4.8 4.3 20.2 13.7M20.2 4.3 4.8 13.7" stroke="#fff" stroke-width="2.6"/><path d="M4.8 4.3 20.2 13.7M20.2 4.3 4.8 13.7" stroke="#d8432f" stroke-width="1"/><path d="M12.5 4.3v9.4M4.8 9h15.4" stroke="#fff" stroke-width="3.4"/><path d="M12.5 4.3v9.4M4.8 9h15.4" stroke="#d8432f" stroke-width="1.8"/><rect x="4" y="3.5" width="17" height="11" rx="1" fill="none" ${ink}/>`, '#1f4a99'),
  'Bahasa Indonesia': drawn(`<path d="M4 22V2.5" ${ink}/><path d="M4 3.5h17v5.5H4z" fill="#e0262f"/><path d="M4 9h17v5.5H4z" fill="#fff"/><rect x="4" y="3.5" width="17" height="11" rx="1" fill="none" ${ink}/>`, '#d8432f'),
  Balinese: drawn(`<path d="M3 21.5h18" ${ink}/><path d="M6 21.5v-4h12v4" fill="#c0603f" ${ink}/><path d="M7.5 17.5 9 13h6l1.5 4.5z" fill="#a39d8e" ${ink}/><path d="M9.5 13 10.5 9h3l1 4z" fill="#c0603f" ${ink}/><path d="M10.6 9 12 4.5 13.4 9z" fill="#a39d8e" ${ink}/><circle cx="12" cy="3.5" r="1" fill="#ffd23f" ${ink}/>`, '#c0603f'),
};

const FALLBACK = drawn(`<path d="M12 2.5 21 7.5v9L12 21.5 3 16.5v-9z" fill="#ffd23f" ${ink}/><path d="M12 8v5M12 16v.5" ${ink}/>`, '#c98a4b');

const GROUPS: Record<string, string> = { tools: 'Tools & languages', hard: 'Hard skills', soft: 'Soft skills', language: 'Spoken languages' };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Inventory grids, one per skill group, with a slot count on each header. */
export function skillInventory(groups: { group: string; items: string[] }[]) {
  return groups
    .map(
      (g) => `<section class="inv">
        <h3><span>${GROUPS[g.group] ?? esc(g.group)}</span><b>${g.items.length}</b></h3>
        <ul class="slots">${g.items
          .map((name) => {
            const icon = ICONS[name] ?? FALLBACK;
            return `<li class="slot" style="--c:${icon.color}" title="${esc(name)}"><span class="slot-ico">${icon.svg}</span><span class="slot-name">${esc(name)}</span></li>`;
          })
          .join('')}</ul>
      </section>`,
    )
    .join('');
}
