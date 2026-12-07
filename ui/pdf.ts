// PDF export: the document that is printed to PDF, built from the score alone. The score is engraved afresh (no
// ghost rests, no would-be note of note input, no cache shared with the editor) and every page is rendered to plain
// black SVG, so nothing of the editor's view (selection, hover, voice colors, layers, measure bands, the zoom's staff
// space) can reach the output. The document goes to `native.pdf`, which prints it in a window of its own (the desktop
// app) or a hidden frame (a browser), never the editor's page.

import type { Score } from '../src/model.ts';
import { pageToSvg } from '../src/render.ts';
import { engraveScore } from './state.ts';

/** Escapes text for an HTML element's content. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The standalone HTML document of score `s` with title `title`: one sheet per page, sized by `@page` from the engraving.
 * Each page is held in a box a hair shorter than the sheet, because rounding must not push an empty page after each one.
 */
export function pdfDocument(s: Score, title: string): string {
  const res = engraveScore(s);
  const sp = res.staffSpace;
  const w = res.pages[0].width * sp;
  const h = res.pages[0].height * sp;
  const pages = res.pages
    .map((p) => `<div class="page">${pageToSvg(p, sp).replace(/^<\?xml[^>]*>\s*/, '')}</div>`)
    .join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { size: ${w}mm ${h}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
.page { width: ${w}mm; height: ${h - 1}mm; overflow: hidden; break-after: page }
.page:last-child { break-after: auto }
.page svg { display: block }
</style></head>
<body>
${pages}
</body></html>
`;
}
