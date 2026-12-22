// SMuFL font access (Leland): glyph outlines as SVG path data, metrics in staff spaces.
//
// The engraver refers to glyphs by SMuFL name (`noteheadBlack`); `CP` is the only place that knows
// their codepoints, so adding a glyph means adding it there (and running `checkCodepoints`).
// Outlines and metrics come from the font file and its metadata.json, loaded lazily on first use
// (see `loadSmufl`) so that importing the engraver never touches the file system by itself.

import opentype from 'opentype.js';

/** SMuFL glyph name -> codepoint, for exactly the glyphs the engraver uses. */
export const CP: Record<string, number> = {
  brace: 0xe000,
  noteheadWhole: 0xe0a2,
  noteheadHalf: 0xe0a3,
  noteheadBlack: 0xe0a4,
  restDoubleWhole: 0xe4e2,
  restWhole: 0xe4e3,
  restHalf: 0xe4e4,
  restQuarter: 0xe4e5,
  rest8th: 0xe4e6,
  rest16th: 0xe4e7,
  rest32nd: 0xe4e8,
  rest64th: 0xe4e9,
  rest128th: 0xe4ea,
  accidentalFlat: 0xe260,
  accidentalNatural: 0xe261,
  accidentalSharp: 0xe262,
  accidentalDoubleSharp: 0xe263,
  accidentalDoubleFlat: 0xe264,
  accidentalParensLeft: 0xe26a,
  accidentalParensRight: 0xe26b,
  augmentationDot: 0xe1e7,
  repeatDot: 0xe044,
  flag8thUp: 0xe240,
  flag8thDown: 0xe241,
  flag16thUp: 0xe242,
  flag16thDown: 0xe243,
  flag32ndUp: 0xe244,
  flag32ndDown: 0xe245,
  flag64thUp: 0xe246,
  flag64thDown: 0xe247,
  flag128thUp: 0xe248,
  flag128thDown: 0xe249,
  gClef: 0xe050,
  gClef8vb: 0xe052,
  gClef8va: 0xe053,
  fClef: 0xe062,
  fClef8vb: 0xe064,
  fClef8va: 0xe065,
  cClef: 0xe05c,
  gClefChange: 0xe07a,
  cClefChange: 0xe07b,
  fClefChange: 0xe07c,
  timeSig0: 0xe080,
  timeSig1: 0xe081,
  timeSig2: 0xe082,
  timeSig3: 0xe083,
  timeSig4: 0xe084,
  timeSig5: 0xe085,
  timeSig6: 0xe086,
  timeSig7: 0xe087,
  timeSig8: 0xe088,
  timeSig9: 0xe089,
  articAccentAbove: 0xe4a0,
  articAccentBelow: 0xe4a1,
  articStaccatoAbove: 0xe4a2,
  articStaccatoBelow: 0xe4a3,
  articMarcatoAbove: 0xe4ac,
  articMarcatoBelow: 0xe4ad,
  fermataAbove: 0xe4c0,
  fermataBelow: 0xe4c1,
  fermataShortAbove: 0xe4c4,
  fermataShortBelow: 0xe4c5,
  fermataLongAbove: 0xe4c6,
  fermataLongBelow: 0xe4c7,
  ornamentTrill: 0xe566,
  wiggleTrill: 0xeaa4,
  ornamentTurn: 0xe567,
  ornamentTurnInverted: 0xe568,
  ornamentShortTrill: 0xe56c,
  ornamentMordent: 0xe56d,
  dynamicPiano: 0xe520,
  dynamicMezzo: 0xe521,
  dynamicForte: 0xe522,
  dynamicRinforzando: 0xe523,
  dynamicSforzando: 0xe524,
  dynamicZ: 0xe525,
  dynamicNiente: 0xe526,
  tuplet0: 0xe880,
  tuplet1: 0xe881,
  tuplet2: 0xe882,
  tuplet3: 0xe883,
  tuplet4: 0xe884,
  tuplet5: 0xe885,
  tuplet6: 0xe886,
  tuplet7: 0xe887,
  tuplet8: 0xe888,
  tuplet9: 0xe889,
  tupletColon: 0xe88a,
  wiggleArpeggiatoUp: 0xeaa9,
  keyboardPedalPed: 0xe650,
  keyboardPedalParensLeft: 0xe676,
  keyboardPedalParensRight: 0xe677,
  keyboardPedalUp: 0xe655,
  ottava: 0xe510,
  ottavaAlta: 0xe511,
  ottavaBassa: 0xe512,
  metNoteHalfUp: 0xe1d3,
  metNoteQuarterUp: 0xe1d5,
  metAugmentationDot: 0xe1fc,
};

/** A glyph's bounding box in staff spaces relative to its origin; y points up here (font convention), unlike the scene. */
interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The loaded music font: glyph outlines, metrics and engraving defaults. */
interface Smufl {
  has(name: string): boolean;
  /** Path data of any codepoint of the font, not only those in `CP` (used for UI icons). */
  pathCp(cp: number): string;
  /** Path data of a named glyph in staff spaces, origin at the glyph origin, y down. */
  path(name: string): string;
  bbox(name: string): BBox;
  adv(name: string): number;
  /** A named SMuFL anchor point (`stemUpSE`, `cutOutNE`, ...) in staff spaces, y up. */
  anchor(name: string, key: string): [number, number] | undefined;
  def: Record<string, number>;
}

let cached: Smufl | null = null;

/** The parts of the font's metadata.json that are used. */
interface FontMeta {
  glyphBBoxes: Record<string, { bBoxNE: [number, number]; bBoxSW: [number, number] }>;
  glyphAdvanceWidths?: Record<string, number>;
  glyphsWithAnchors: Record<string, Record<string, [number, number]> | undefined>;
  engravingDefaults: Record<string, number>;
}

let source: { buf: ArrayBuffer; meta: FontMeta } | null = null;

/** Provide the font data explicitly (browser); without it, loadSmufl reads it from node_modules. */
export function setSmuflSource(buf: ArrayBuffer, meta: FontMeta): void {
  source = { buf, meta };
  cached = null;
}

/** SVG path data with 3 decimals. opentype.js 2.0's own `toPathData` drops the last segment of a glyph's last contour (a slanted edge closes the sharp). */
function pathData(path: {
  commands: { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }[];
}): string {
  const n = (v: number | undefined) => (+(v ?? 0).toFixed(3)).toString();
  let d = '';
  for (const c of path.commands) {
    if (c.type === 'Z') d += 'Z';
    else if (c.type === 'C') d += `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
    else if (c.type === 'Q') d += `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
    else d += `${c.type}${n(c.x)} ${n(c.y)}`;
  }
  return d;
}

/**
 * Reads the Leland font and its metadata from disk (Node only, loaded lazily so that browsers never touch
 * `node:fs`).
 */
function nodeSource(): { buf: ArrayBuffer; meta: FontMeta } {
  const fs = (process as unknown as { getBuiltinModule(id: 'node:fs'): typeof import('node:fs') }).getBuiltinModule(
    'node:fs',
  );
  const dir = new URL('../fonts/leland/', import.meta.url);
  const b = fs.readFileSync(new URL('Leland.otf', dir)) as Uint8Array;
  return {
    buf: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    meta: JSON.parse(fs.readFileSync(new URL('leland_metadata.json', dir), 'utf8')),
  };
}

/** A facade that reads the font on first use, so modules may call this at import time (before a browser has fetched the font). */
export function loadSmufl(): Smufl {
  return facade;
}

const facade: Smufl = {
  has: (n) => n in CP,
  path: (n) => real().path(n),
  pathCp: (cp) => real().pathCp(cp),
  bbox: (n) => real().bbox(n),
  adv: (n) => real().adv(n),
  anchor: (n, k) => real().anchor(n, k),
  get def() {
    return real().def;
  },
};

/** The loaded font, built on first use from the registered source (or from disk under Node). */
function real(): Smufl {
  if (cached) return cached;
  source ??= nodeSource();
  const { buf, meta } = source;
  const font = opentype.parse(buf);
  const paths = new Map<string, string>();
  const sm: Smufl = {
    has: (n) => n in CP,
    path(name) {
      let p = paths.get(name);
      if (p === undefined) {
        const cp = CP[name];
        if (cp === undefined) throw new Error(`unknown glyph ${name}`);
        const g = font.charToGlyph(String.fromCodePoint(cp));
        p = pathData(g.getPath(0, 0, 4));
        paths.set(name, p);
      }
      return p;
    },
    pathCp(cp) {
      return pathData(font.charToGlyph(String.fromCodePoint(cp)).getPath(0, 0, 4));
    },
    bbox(name) {
      const b = meta.glyphBBoxes[name];
      if (!b) throw new Error(`no bbox for ${name}`);
      return { x0: b.bBoxSW[0], y0: b.bBoxSW[1], x1: b.bBoxNE[0], y1: b.bBoxNE[1] };
    },
    adv(name) {
      const a = meta.glyphAdvanceWidths?.[name];
      if (a !== undefined) return a;
      // Some fonts (Leland) ship no advances in their metadata: read them from the font (4 staff spaces = 1 em).
      const cp = CP[name];
      if (cp === undefined) throw new Error(`no advance for ${name}`);
      return ((font.charToGlyph(String.fromCodePoint(cp)).advanceWidth ?? 0) / font.unitsPerEm) * 4;
    },
    anchor(name, key) {
      return meta.glyphsWithAnchors[name]?.[key];
    },
    def: meta.engravingDefaults,
  };
  cached = sm;
  return sm;
}

/** Debugging helper: checks the `CP` table against the advance widths in the font's metadata (a wrong codepoint shows as a mismatch). */
export function checkCodepoints(): string[] {
  source ??= nodeSource();
  const { buf, meta } = source;
  const font = opentype.parse(buf);
  const bad: string[] = [];
  for (const [name, cp] of Object.entries(CP)) {
    const g = font.charToGlyph(String.fromCodePoint(cp));
    if (!meta.glyphAdvanceWidths) {
      if (!meta.glyphBBoxes[name]) bad.push(`${name}: not in metadata`);
      continue;
    }
    const a = meta.glyphAdvanceWidths[name];
    if (a === undefined) {
      bad.push(`${name}: not in metadata`);
      continue;
    }
    const fa = g.advanceWidth / 250;
    if (Math.abs(a - fa) > 0.01)
      bad.push(`${name}: metadata adv ${a} vs font ${fa.toFixed(3)} at U+${cp.toString(16)}`);
  }
  return bad;
}
