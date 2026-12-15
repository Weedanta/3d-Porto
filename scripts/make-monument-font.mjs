// Converts the Cinzel Bold outlines (SIL OFL 1.1, @fontsource/cinzel) for the characters the name monument
// needs into the small three.js "typeface" JSON in src/content/monument-font.json, so the game can extrude real
// inscription-style lettering without shipping a font file. Run: node scripts/make-monument-font.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import opentype from 'opentype.js';

const SRC = 'node_modules/@fontsource/cinzel/files/cinzel-latin-700-normal.woff';
const OUT = 'src/content/monument-font.json';
const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&-.,'/ ";

const buf = readFileSync(SRC);
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const scale = 1000 / font.unitsPerEm;
const r = (v) => Math.round(v * scale);

const glyphs = {};
for (const ch of CHARS) {
  const g = font.charToGlyph(ch);
  const o = [];
  // glyph.path is in font units, y up. Typeface order: q = end, control; b = end, control1, control2.
  for (const c of g.path.commands) {
    if (c.type === 'M') o.push('m', r(c.x), r(c.y));
    else if (c.type === 'L') o.push('l', r(c.x), r(c.y));
    else if (c.type === 'Q') o.push('q', r(c.x), r(c.y), r(c.x1), r(c.y1));
    else if (c.type === 'C') o.push('b', r(c.x), r(c.y), r(c.x1), r(c.y1), r(c.x2), r(c.y2));
  }
  const bb = g.getBoundingBox();
  glyphs[ch] = { ha: r(g.advanceWidth), x_min: r(bb.x1), x_max: r(bb.x2), o: o.join(' ') };
}

const head = font.tables.head;
const data = {
  glyphs,
  familyName: 'Cinzel',
  cssFontWeight: 'bold',
  ascender: r(font.ascender),
  descender: r(font.descender),
  underlinePosition: r(font.tables.post.underlinePosition),
  underlineThickness: r(font.tables.post.underlineThickness),
  boundingBox: { yMin: r(head.yMin), xMin: r(head.xMin), yMax: r(head.yMax), xMax: r(head.xMax) },
  resolution: 1000,
  original_font_information: { license: 'SIL Open Font License 1.1', name: 'Cinzel Bold (subset)' },
};
writeFileSync(OUT, JSON.stringify(data));
console.log(`wrote ${OUT}: ${Object.keys(glyphs).length} glyphs, ${JSON.stringify(data).length} bytes`);
