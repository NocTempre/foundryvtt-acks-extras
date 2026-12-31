/**
 * Cookbook compiler — the OFFLINE smart side (see docs/importer/PIPELINE.md stage 4,
 * docs/importer/COOKBOOK.md for the output schema). Resolves every register entry
 * against the LOCAL reference PDFs into explicit, geometry-addressed
 * instructions the dumb executor replays: claim boxes, paragraph breaks,
 * per-stat value boxes, attack segments, glyph-color picks, art criteria.
 *
 * ALL judgment lives here (column detection, anchor search, paragraph
 * segmentation, name stemming, color-run matching) — none of it ships as
 * code, only as data. Requires the reference PDFs; never CI.
 *
 * Usage: node tools/importer/compile-cookbook.mjs [book] [--out <dir>]
 *        (default: all books with entries, written into cookbook/)
 *
 * A `book` argument narrows what is EXTRACTED, not what is written: the
 * content-type cookbooks span every book, so a book-scoped run can only be
 * written to a scratch `--out` dir. Writing one into `cookbook/` is refused
 * (see the content-cookbook write below) rather than quietly deleting the
 * books it did not compile.
 * Emits: <out>/<book>.json + <out>/registers.json; report to stderr.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openBook, pageItems as extractPageItems, colOf, glyphColorRuns, pageArtPlacements } from "../../scripts/importer/extract.mjs";
import { detectColumns, listHeadings } from "./page-anchors.mjs";
import { runsIn, joinRuns, readPerUnit, executeEntry } from "../../scripts/importer/executor.mjs";
import { rowsByY, slugLabel } from "../../scripts/importer/table-extract.mjs";
import { hasMarks, inksOf, marksOf, proveAttacks, strikeColors } from "../../scripts/importer/transforms/attack-records.mjs";
import { shipGroupDefenses, shipStated, stagedFields, statedAttacks, statedCells } from "./stated-cells.mjs";
import { proveParts } from "../../scripts/importer/template-parts.mjs";
import { proveWings } from "../../scripts/importer/template-wings.mjs";
import { RASTERS, REGISTRY, citeFor, fingerprintWarning } from "../../scripts/importer/books.mjs";
import { BOOK_CODE } from "../../scripts/importer/books/index.mjs";
import { SCENE_LINK_KIND, SCENE_ZONE_KIND, ZONE_FIGURES, isRegionOutput, outputProblems, placementHolding, extractionContext, extractionProblems, zoneProblems } from "../../scripts/importer/scene-binding.mjs";
import { wallsWarnings } from "../../scripts/importer/wall-trace.mjs";
import { countryProblems } from "../../scripts/importer/transforms/hex-terrain.mjs";
import { TERRAIN_KEY_KIND, hintProblems } from "../../scripts/importer/transforms/terrain-keys.mjs";
import { ROUTE_KEY_KIND, TRADE_ROUTE_KIND, routesProblems } from "../../scripts/importer/transforms/hex-lines.mjs";
import { caseCarriesNothing, itemKey, opensWithNumber, printKey } from "../../scripts/importer/printed-name.mjs";
import { citeSpecs } from "./cookbook-inputs.mjs";
import { readProblems, trainingRowText } from "../../scripts/importer/training-terms.mjs";
import { statedSpellsProblems, ATTRIBUTE_TOKENS, KEY_ATTRIBUTE_TOKENS, REQUIREMENT_TOKENS, classTexts, readsProblems, awardsProblems, profCellText, profCellProblems, abilitiesCellProblems, templateNameProblems, gearCellProblems, attackTexts, weaponSpanProblems, equipmentSpanProblems, statCellProblems, statedFiguresProblems, crewCellProblems, crewCellText, PRICE_COLUMNS, priceCellProblems, priceCellText, descriptionText, figureTexts, probeOf, FIGURE_FIELDS, profNameResolver } from "../../scripts/importer/text-spans.mjs";
import { doorFiguresProblems } from "../../scripts/importer/transforms/door-figures.mjs";
import { mapDoorsProblems } from "../../scripts/importer/door-dots.mjs";
import { LINE, lineOwed, unlined, lineProblems } from "../../scripts/importer/transforms/line-figures.mjs";
import { cutProblems } from "../../scripts/importer/text-cuts.mjs";
import { bringsProblems, rowTexts } from "../../scripts/importer/transforms/encounter-people.mjs";
import { keysProblems, thingsProblems } from "../../scripts/importer/transforms/place-things.mjs";
import { listedSpellProblems } from "../../scripts/importer/transforms/listed-spells.mjs";
import { lineCreatureOf, occupantCountProblems, occupantNoteProblems, occupantRefProblems, textOccupants } from "../../scripts/importer/transforms/place-occupants.mjs";
import { itemShapeProblems } from "../../scripts/importer/transforms/item-shape.mjs";
import { BOOK as WEAPONS_BOOK } from "../../scripts/importer/transforms/ax3-weapons.mjs";
import { personFactsRowProblems } from "../../scripts/importer/transforms/person-facts.mjs";
import { BOOKS as CLASS_FACTS_BOOKS } from "../../scripts/importer/transforms/class-facts.mjs";
import { abilitySurfaceIndex } from "../../scripts/importer/importing.mjs";
import { FILES, COMMUNITY_FILES, isRoomRow } from "./reference-lib.mjs";
import { occupantsByEntry, roomProblems } from "../../scripts/importer/transforms/place-rooms.mjs";
import { entriesOf as poolEntries, poolProblems } from "../../scripts/importer/transforms/place-pools.mjs";
import { PICTURE_KIND, compilePictureRow, readPictureRooms } from "./compile-picture.mjs";
import { useTypography } from "../../scripts/importer/extract.mjs";
import { isMapPlace } from "../../scripts/importer/poi-binding.mjs";
import { COUNT_WORDS, figureSpanProblems, nameSpanProblems } from "../../scripts/importer/text-spans.mjs";
import { powerSpecs } from "./item-powers.mjs";
import { writePlayLookups } from "./play-lookups.mjs";

/** How a stat label continues on the line below: same left edge, one line down, within its column. */
const LABEL_WRAP = { edge: 2, line: 15, column: 240 };
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** A JSON file, or null when it is absent or unreadable (readJson throws). */
function readJsonIfAny(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const REGISTER = path.join(HERE, "..", "..", "register");

/** The most letters a proficiency list's label line may open with ahead of the label itself (a name the page sets before the label's words). */
const LABEL_LEAD = 40;

/**
 * Args: an optional book id to compile alone, and `--out <dir>` to redirect
 * every write. The output dir is read back as well as written (prior compiles
 * are folded in, and index.json is built from the directory listing), so it is
 * one dir, not a write-only sink: pointing it at an empty scratch dir yields a
 * from-scratch compile, which is exactly what tools/importer/check-cookbook-drift.mjs
 * needs to diff against what is committed.
 */
const argv = process.argv.slice(2);
const positional = [];
let outArg = null; // null = no --out; undefined = --out with nothing after it
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--out") outArg = argv[++i];
  else if (a.startsWith("--out=")) outArg = a.slice("--out=".length);
  else positional.push(a);
}
// Never silently fall back to cookbook/ on a malformed --out: a caller that
// asked for a scratch dir and got the real one would overwrite the very files
// it meant to compare against.
if (outArg === undefined || outArg === "") {
  console.error("compile-cookbook: --out needs a directory");
  process.exit(2);
}
const COOKBOOK = outArg ? path.resolve(outArg) : path.join(HERE, "..", "..", "cookbook");

const HEADING_MIN_H = 12; // mirrors extract.mjs
// Definition bodies are 9pt prose (+ ~5pt superscript ordinals). Italic
// pull-quote/maxim blocks between entries print at ~10.5pt and are NOT part of
// the entry, so definition body collection caps below them.
// The ceiling is PER BOOK: RR/JJ table headers print at exactly 10 and must
// stay out of RR/JJ bodies (at a global 10.5 the fighter's progression header
// row leaked into Castle's continuation paragraph), while BTA, AX1, AX2, AX5,
// AX6, AXC, PC and HFH set their body at 10 or a little over — at a global 10 no BTA item
// survived the gate and no BTA or AX1 run-in anchored. The definition dispatcher sets the working
// value from the entry's book; compilation is strictly sequential, so the
// module-level slot never sees two entries at once.
const DEF_BODY_MAX_H_BY_BOOK = { ax1: 10.5, ax2: 10.5, ax5: 10.5, ax6: 10.5, axc: 10.5, bta: 10.5, pc: 10.5, hfh: 10.5, dtc: 10.5 };
let DEF_BODY_MAX_H = 10;
// Body text starts below the running head; definition blocks are COLUMN-FLOWED,
// so one that reaches the bottom of its column continues at the top of the next.
const DEF_TOP_BAND = 60;

/**
 * What stops a continuation. `isAnchor` knows only the heading style that ends
 * a block of THIS kind, which is not the only thing that can end one: a class
 * power flowing overleaf runs into the class's behavior-code section and the template table,
 * headings of a different kind entirely, and the flow read straight through
 * them to the next power — carrying a whole class's remaining text under one
 * ability's name. Prose continues across a column and across a page; it never
 * continues across a heading. Body runs stay below the display-heading size,
 * so anything at or above it ends the flow whatever kind it belongs to.
 */
const endsFlow = (it, isAnchor) => isAnchor(it) || it.h >= HEADING_MIN_H;

/** The font a page sets its body in: the alias most of its body-size runs use. */
function dominantAlias(pd) {
  const counts = new Map();
  for (const it of pd.items.filter((i) => i.h < DEF_BODY_MAX_H)) {
    counts.set(it.alias, (counts.get(it.alias) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * The first display heading in a page's first column — a hard stop for a
 *  block continuing onto it, whatever the sub-headings say.
 */
function headingTop(pd, cols) {
  const head = pd.items
    .filter((it) => it.h >= HEADING_MIN_H && colOf(it.x, cols) === 0 && it.y > DEF_TOP_BAND)
    .sort((a, b) => a.y - b.y)[0];
  return head ? head.y - 4 : null;
}

/**
 * Every run that sits ALONE on its line at body size — the shape a `subheading`
 * entry is anchored on, and the shape that ends one.
 *
 * Shared with the page-turn continuation because a font alias cannot answer the
 * question across a page boundary: pdf.js names fonts per PAGE, so the face
 * that is `g_d0_f4` on one page is a different alias on the next, and a stop
 * test built on the alias silently runs the block to the foot of the page.
 */
function soloLines(pd, cols) {
  // A sub-heading may stand half a point ABOVE the body ceiling: the RR sets
  // its spell names at 10pt over a 9pt body under a ceiling of 10. A run
  // under 7pt is never a heading and never shares one's line — a chapter
  // tab's rotated glyphs and a superscript ordinal fall in a heading's line
  // bucket and read as company, so they are left out before a line is counted.
  const lines = new Map();
  for (const it of pd.items.filter((i) => i.h >= 7 && i.h < DEF_BODY_MAX_H + 0.5)) {
    const k = `${colOf(it.x, cols)}:${Math.round(it.y / 3)}`;
    if (!lines.has(k)) lines.set(k, []);
    lines.get(k).push(it);
  }
  return [...lines.values()].filter((a) => a.length === 1).map((a) => a[0]);
}

/**
 * The headings of a book that sets a title on the same line as its stat run
 * (`assists.statBeside`, the label that run opens with): a run with exactly one
 * body-size run to its left on the label's line, in the label's column. Titles
 * recur in the section's intro prose, so only the line that carries the label
 * is a heading; the intro mentions sit mid-sentence and never have the label
 * beside them. The shape `soloLines` returns, for a heading that is not alone.
 */
export function besideHeads(pd, cols, label) {
  const bodySized = (it) => it.h >= 7 && it.h < DEF_BODY_MAX_H + 0.5;
  // The title is set larger than the body in some books, so the run to the
  // label's left is tested for a floor only.
  return pd.items
    .filter((it) => it.str.trim().startsWith(label) && bodySized(it))
    .flatMap((stat) => {
      const left = pd.items.filter(
        (it) => it !== stat && (it.h ?? 0) >= 7 && Math.abs(it.y - stat.y) <= 2 && colOf(it.x, cols) === colOf(stat.x, cols) && it.x < stat.x && it.str.trim(),
      );
      return left.length === 1 ? [left[0]] : [];
    });
}

/**
 * The runs of an entry's own callouts among the body runs of one column: an
 * inset block opened by a `CALLOUT_RE` label, running down the lines set in
 * from the column's prose edge. A worked example is the page's, never the
 * entry's description, and its lines are left out of the paragraphs so the
 * boxes split around it. Applies only where the row opts in
 * (`assists.statBeside`); every other kind reads a callout as it always did.
 */
export function calloutRuns(items) {
  const lines = toLines(items);
  const out = new Set();
  if (!lines.length) return out;
  const edge = Math.min(...lines.flatMap((ln) => ln.items.map((it) => it.x)));
  const first = (ln) => [...ln.items].sort((a, b) => a.x - b.x)[0];
  let inside = false;
  for (const ln of lines) {
    const head = first(ln);
    if (!inside && head.x >= edge + 6 && CALLOUT_RE.test(head.str.trim())) inside = true;
    else if (inside && head.x < edge + 6) inside = false;
    if (inside) for (const it of ln.items) out.add(it);
  }
  return out;
}

/**
 * The continuation of a column-flowed definition block: everything in the NEXT
 * column above the first anchor there. Returns [] when the block ended normally
 * (a stop anchor was found in its own column) or there is no next column.
 * `isAnchor` identifies the heading style that ends a block in this kind.
 */
function columnFlow(pd, cols, col, stopFound, isAnchor, bodyAlias = null, openDepth = 0) {
  if (stopFound || col + 1 >= cols.length) return [];
  const next = col + 1;
  const body = bodyAlias ?? dominantAlias(pd);
  const firstAnchor = pd.items
    .filter((it) => colOf(it.x, cols) === next && it.y > DEF_TOP_BAND && endsFlow(it, isAnchor))
    .sort((a, b) => a.y - b.y)[0];
  const yStop = firstAnchor ? firstAnchor.y - 4 : pd.height;
  const rows = columnRows(pd, cols, next).filter((ln) => ln[0].y > DEF_TOP_BAND && ln[0].y < yStop);
  // A table at the HEAD of the next column is not the continuation; the prose
  // resumes under it. The page sets a table in its own face — caption, header
  // rows, cells and footnote alike — so the continuation begins at the first
  // row below the table's first gridded line that is set in the body face at
  // body height. A column that opens with such a row before any gridded one
  // opens with prose, and nothing is skipped. The table is skipped BEFORE the
  // section test below runs, because its caption has a section heading's
  // shape and does not mean what one means.
  const isProse = (ln) => ln[0].alias === body && ln[0].h >= 7 && ln[0].h < DEF_BODY_MAX_H;
  // A row of superscript ordinals alone has a gridded row's spacing and none
  // of its meaning; a table row holds at least one run at body height.
  const gridRow = (ln) => ln.some((it) => it.h >= 7) && isGridLine(ln);
  let yMin = DEF_TOP_BAND;
  const g = rows.findIndex(gridRow);
  if (g !== -1 && !rows.slice(0, g).some(isProse)) {
    let k = g;
    while (k < rows.length && !isProse(rows[k])) k++;
    yMin = k < rows.length ? rows[k][0].y - 2 : yStop;
  }
  // A section heading ends the continuation exactly as it ends the block in
  // the anchor's own column; the bracket depth it is tested under carries in
  // from the block's own text.
  const section = firstSection(pd, cols, next, rows.filter((ln) => ln[0].y > yMin), body, openDepth);
  // A table INSIDE the continuation ends it exactly as a table caption ends
  // the block in the anchor's own column: the first gridded row below the
  // continuation's opening prose is where the prose stops (RR p88: an entry
  // finishes in three lines above the grid its own column narrowed beside).
  const grid = rows.find((ln) => ln[0].y > yMin && gridRow(ln));
  const yMax = Math.min(yStop, section ? section.y - 4 : pd.height, grid ? grid[0].y - 4 : pd.height);
  return pd.items.filter(
    (it) => it.h < DEF_BODY_MAX_H && colOf(it.x, cols) === next && it.y > yMin && it.y < yMax,
  );
}

/** The shape of a run-in entry's opening line: a capitalised name and its colon. */
const RUNIN_LINE_RE = /^[A-Z][^:]{0,44}:/;
/**
 * A run-in label that opens the entry's OWN callout rather than a sibling:
 * the book sets examples and notes inset inside the entry they illustrate,
 * in the run-in face with a colon, and no entry in any book is named this
 * way. Such a line never ends a block; the block runs on through the callout
 * to the next true sibling. Any other label at an inset is a sibling as it
 * always was (RR p151: a structures box whose labels are AC and SHP).
 */
const CALLOUT_RE = /^(?:EXAMPLE|Example|Note|Notes)\s*:/;
const isSiblingLine = (text) => RUNIN_LINE_RE.test(text) && !CALLOUT_RE.test(text);

/**
 * The whole printed line a run sits on, read from that run rightward within
 * its column, joined with spaces squashed — extraction welds words together.
 */
function lineRight(pd, cols, col, it) {
  return pd.items
    .filter((o) => Math.abs(o.y - it.y) <= 2 && colOf(o.x, cols) === col && o.x >= it.x - 1)
    .sort((a, b) => a.x - b.x)
    .map((o) => o.str)
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** Net bracket depth of a string: opened minus closed. */
function bracketDepth(s) {
  let d = 0;
  for (const ch of s) d += ch === "[" ? 1 : ch === "]" ? -1 : 0;
  return d;
}

/**
 * The SHAPE of a section heading set at or near body size: a run that is its
 * whole line, at the column edge, capitalised, two to forty-four characters,
 * in a face that is not the body's, and not ending in a full stop — a heading
 * is not a sentence, and a short closing line that happens to be the last of
 * its column has every other property. Any size qualifies: a sub-heading set a
 * point over body size is neither body nor display, and a heading no size test
 * owns ends nothing. Testing the RUN's own text rather than the line's keeps a
 * bullet glyph — its own tiny face, empty string, at the column edge of a
 * wrapped sentence — from reading as one. A heading never opens inside a
 * bracket that has not closed (the JJ wraps its owner lists flush left in
 * their own face); that depth test is the caller's, since its range differs
 * by site.
 */
/**
 * Where a column's prose begins: the leftmost x at which two or more of its
 * body-height runs start (in one face, when one is given). The detected
 * column x can sit several points off the print, and a class page's column
 * band also holds the level grid's cells and the margin tab, so the intro's
 * lines are the ones opening on this edge or left of it and within the
 * column's own tolerance. It is NOT the sibling test for definitions: an
 * inset that is a sibling (RR p151's structures box, labels 4.5pt in) and an
 * inset that is the entry's own callout (RR p153's note, the examples of
 * p43, p51, p79, p99) stand at the same x, and only their labels differ.
 */
function proseEdge(pd, cols, col, bodyAlias) {
  const tally = new Map();
  for (const it of pd.items) {
    if (colOf(it.x, cols) !== col || it.y <= DEF_TOP_BAND || !it.str.trim()) continue;
    if (bodyAlias && it.alias !== bodyAlias) continue;
    if (!(it.h >= 7 && it.h < DEF_BODY_MAX_H)) continue;
    const k = Math.round(it.x * 2) / 2;
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  const xs = [...tally.entries()].filter(([, n]) => n >= 2).map(([x]) => x);
  return { colX: cols[col], x: xs.length ? Math.min(...xs) : null, tol: 3 };
}
const onEdge = (edge, x) => Math.abs(x - edge.colX) < 15 && (edge.x == null || x <= edge.x + edge.tol);
/** @typedef {{x0: number, x1: number, y0: number, y1: number}} Box */
/** @typedef {Box & {page: number}} PageBox */
/** @typedef {{excludeBoxes?: PageBox[]}} Excluding */
/** @typedef {{x: number, y: number, w?: number, h: number, str: string, alias?: string, sp?: boolean}} Run */
/** @typedef {{y: number, x0: number, items: Run[]}} Line */
/** @typedef {{items: Run[], width: number, axPage?: number, axBands?: {hang?: number, columns?: object, splitLabels?: boolean, restatedGap?: number, glueTurns?: boolean}}} Page */
/** @typedef {{page: number, pd: Page, x0: number, x1: number, items: Run[], paraGap?: number, box?: Box}} Seg */
/** @typedef {{box?: Box, boxes?: Box[], parts?: object[], page?: number, section?: string, continues?: boolean, fixes?: object}} Para */
/** @typedef {{label: Run, runs: Run[], para: Para, page: number, pd: Page, after: Line[], last: boolean, clause?: Run, strip?: number, counted?: boolean, turn?: {page: number, lines: Line[]}}} StatLabel */
/** @typedef {Excluding & {skips?: {page?: number, box: Box, reason?: string}[], stopKeys?: string[], headingLines?: object, flowColumns?: Record<string, number[]>, joinTurns?: boolean, bodyBoxes?: PageBox[], statBoxes?: PageBox[], paraGap?: number, aside?: Box, noDescStop?: boolean, statOpens?: {x: number, y: number}, nameAt?: {x: number, y: number}, statlineAt?: number, writeup?: {boxes: PageBox[], prose?: PageBox[]}, restated?: {anchor: object, pages: number[], assists?: Assists}}} Assists */
/** @typedef {{id: string, kind: string, name: string, book: string, pages: number[], anchor: {as?: string, hash?: string}, meta?: object, assists?: Assists, facts?: object, equipment?: number[][], equipmentKeys?: number[], statedFigures?: object, effects?: object[], occupantRefs?: Record<string, string|null>, occupantCounts?: Record<string, [number, number]>}} Row */
/** @typedef {{line: Line, col: number, endY: number, head?: Set<Run>}} Anchor */
/** @typedef {{assists: Assists, page: number, pd: Page, cols: number[], a: Anchor, name: {box: Box}}} Opened */
/** @typedef {{id: string, page: number, x0: number, y: number}} Stop */
/** @typedef {{itemStops?: Stop[], proseStops?: Stop[], rowStops?: Stop[], residentStops?: Stop[], [part: string]: unknown}} BookCtx */

/**
 * The test for a run inside one of the row's `assists.excludeBoxes` on a page:
 * a frame printed among the entry's columns that is no part of its prose.
 *
 * @param {unknown} assists an `Excluding`
 * @param {unknown} page
 * @returns {(run: unknown) => boolean}
 */
function excludedOn(assists, page) {
  const boxes = (/** @type {Excluding} */ (assists).excludeBoxes ?? []).filter((b) => b.page === page);
  return (run) => {
    const it = /** @type {{x: number, y: number}} */ (run);
    return boxes.some((b) => it.x >= b.x0 && it.x <= b.x1 && it.y >= b.y0 && it.y <= b.y1);
  };
}

/**
 * Explicit continuation boxes authored on the row (`assists.descAppend`):
 * frames the flow model cannot reach, such as an ending set ABOVE the
 * block's own foot beside the grid its column narrowed for (RR p88). Each is
 * on the anchor's page; the executor joins one to the paragraph it continues
 * when it opens mid-sentence, or when it is stated as `continues` or `glue`.
 */
function appendFrames(paras, assists, pd, tabs) {
  for (const b of assists?.descAppend ?? []) {
    paras.push({ ...withFixes({ box: { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 } }, pd, tabs), ...(b.continues && { continues: true }), ...(b.glue && { glue: true }) });
  }
  return paras;
}
function sectionShape(pd, cols, col, it, bodyAlias) {
  if (!bodyAlias || it.alias === bodyAlias || Math.abs(it.x - cols[col]) >= 15) return false;
  const own = it.str.trim();
  if (!(own.length >= 2 && own.length <= 44 && /^[A-Z]/.test(own) && own === lineRight(pd, cols, col, it))) return false;
  return !/[.!?]$/.test(own);
}

/**
 * The first section heading among a column's rows, read top to bottom with the
 * bracket depth carried in from `openDepth` — the text already taken, which
 * may leave a list open at the turn. Rows are consumed in order so the depth
 * above each candidate is exact.
 */
function firstSection(pd, cols, col, rows, bodyAlias, openDepth) {
  let depth = openDepth;
  for (const ln of rows) {
    const hit = depth <= 0 ? ln.find((it) => sectionShape(pd, cols, col, it, bodyAlias)) : null;
    if (hit) return hit;
    for (const it of ln) depth += bracketDepth(it.str);
  }
  return null;
}

/**
 * The overleaf continuation: a block that reaches the bottom of the LAST column
 * resumes in the first column of the next page. Returns null when there is
 * nothing to continue onto.
 *
 * The page being turned onto is not the page the entry was measured on, and
 * nothing about it has been stated. Its columns are its own —
 * `assists.flowColumns` states them where detection fails, as on the AX path —
 * and a font alias from the anchor page means nothing here, because pdf.js
 * names fonts per PAGE. So what ends the carry is tested by SHAPE, and the
 * carry ends at the first of five ceilings: a heading — display size, or a
 * whole row set above body size, which is what a caption or a sub-heading is;
 * a section heading at body size (`sectionShape`, against the page's own body
 * face); the next entry's own opening at the column edge (`isStop` tests a
 * line's text — a run-in kind passes `RUNIN_LINE_RE`, a display kind passes
 * nothing, its siblings being display heads); the top of a table, caption and
 * header rows included; and the pitch break `contiguousRows` sees where prose
 * gives way to anything set at another leading. Only the pitch break reaches a
 * templates grid set at BODY height whose cells fall across the detected
 * columns: the heading tests need a size or a face, the opening test needs a
 * sibling, and `tableTop` needs the cells to fall in one column. Never remove
 * it on the grounds that the others cover it. The pitch is measured on rows
 * that hold body-height type: a superscript ordinal is a row of its own three
 * points above its line, and measured in it sets the pitch to three.
 */
async function pageFlow(doc, page, assists, isStop, openDepth = 0) {
  if (page + 1 > doc.numPages) return null;
  const pd2 = await pageItems(doc, page + 1);
  const cols2 = assists?.flowColumns?.[String(page + 1)] ?? defColumns(pd2);
  const tabs = marginTabs(pd2);
  // The margin tab's tiny runs share their y with the column's lines and sort
  // first by x, so left in they are every row's opening run: the heading test
  // would read h6, the opening test x10, and the pitch break a 3pt gap. They
  // come out before the rows are read, not after.
  const rows2 = columnRows(pd2, cols2, 0)
    .map((ln) => ln.filter((it) => !tabs.has(it)))
    .filter((ln) => ln.length && ln[0].y > DEF_TOP_BAND);
  const isBodyRun = (it) => it.h >= 7 && it.h < DEF_BODY_MAX_H;
  const head2 = rows2.find((ln) => ln[0].h >= HEADING_MIN_H || (ln[0].h >= DEF_BODY_MAX_H && !ln.some(isBodyRun)));
  const stop2 = isStop ? rows2.find((ln) => Math.abs(ln[0].x - cols2[0]) < 15 && isStop(joinLine(ln))) : null;
  const section2 = firstSection(pd2, cols2, 0, rows2, dominantAlias(pd2), openDepth);
  const yEnd
    = Math.min(
      head2?.[0].y ?? pd2.height,
      stop2?.[0].y ?? pd2.height,
      section2?.y ?? pd2.height,
      tableTop(rows2, DEF_TOP_BAND) ?? pd2.height,
    ) - 2;
  const kept = contiguousRows(rows2.filter((ln) => ln.some(isBodyRun)), yEnd);
  const yKept = kept.length ? kept.at(-1)[0].y + 4 : -Infinity;
  const items = rows2
    .flat()
    .filter((it) => it.h < DEF_BODY_MAX_H && it.y < Math.min(yEnd, yKept));
  return { pd: pd2, cols: cols2, items, page: page + 1, tabs };
}
/**
 * A printed line whose runs stand in fixed positions instead of flowing: three
 * or more runs with two or more inter-run gaps wider than a word space. That is
 * a table row, and a sentence never has that shape — its words are set one
 * space apart, so a wrapped line of prose carries no wide interior gap at all.
 */
const isGridLine = (ln) =>
  ln.length >= 3 && ln.slice(1).filter((r, i) => r.x - (ln[i].x + (ln[i].w ?? 0)) > 12).length >= 2;

/**
 * How far a table's caption and header rows reach above its first data row,
 *  and how far below a caption that row can sit.
 */
const GRID_BAND = 60;

/** One column's runs, grouped into printed lines, top to bottom. */
function columnRows(pd, cols, col) {
  const rows = new Map();
  for (const it of pd.items) {
    if (colOf(it.x, cols) !== col || !it.str.trim()) continue;
    const k = Math.round(it.y / 3);
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push(it);
  }
  return [...rows.values()].map((a) => a.sort((p, q) => p.x - q.x)).sort((a, b) => a[0].y - b[0].y);
}

/** A row's joined text, spaces squashed — extraction welds words together. */
const joinLine = (ln) => ln.map((i) => i.str).join("").replaceAll(/\s+/g, " ").trim();

/**
 * Where prose in a column gives way to a table: the first gridded line below
 * `fromY`, raised to the header rows and caption that belong to it. A header
 * row is not itself gridded — its cells are single words — and a caption is one
 * run, so the top is walked back line by line while each stays within one band
 * of the line below it.
 */
function tableTop(rows, fromY) {
  const i = rows.findIndex((ln) => ln[0].y > fromY && isGridLine(ln));
  if (i === -1) return null;
  let top = rows[i];
  for (let k = i - 1; k >= 0; k--) {
    if (rows[k][0].y <= fromY || top[0].y - rows[k][0].y > GRID_BAND) break;
    top = rows[k];
  }
  return top[0].y;
}

/**
 * The leading run of rows that is CONTIGUOUS type: prose sets one line under
 * the last, and whatever the page prints next does not. The pitch is measured
 * from the rows already taken rather than from the page, so a table below the
 * passage cannot widen it.
 */
function contiguousRows(rows, yEnd) {
  const kept = [];
  const gaps = [];
  for (const ln of rows) {
    if (ln[0].y >= yEnd) break;
    if (kept.length) {
      const gap = ln[0].y - kept.at(-1)[0].y;
      const pitch = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : gap;
      if (gap > pitch * 3) break;
      gaps.push(gap);
    }
    kept.push(ln);
  }
  return kept;
}

const LABEL_RE = /^[A-Z][A-Za-z ()'/]{0,28}:$/;
const inBoxRaw = (it, box) => it.x >= box.x0 && it.x <= box.x1 && it.y >= box.y0 && it.y <= box.y1;

/** Top of the MM body area: above this sit the running head and chapter tab. */
const MM_BODY_TOP = 50;

/** How far above a claimed box that box's own caption line can sit. */
const CAPTION_BAND = 24;

/**
 * Drop the caption line that labels a claimed box, and return what is really
 * unaccounted for.
 *
 * A stat column and a grid each carry a line naming them — "Amphisbaena Primary
 * Characteristics" — which binds nothing and is furniture in the same sense as
 * a running head. Reporting it made 276 of the Monstrous Manual's 289 residue
 * warnings identical and meaningless, and hid the thirteen entries where real
 * PROSE was going unclaimed.
 *
 * Only ONE line per band is dropped, and only a line lying wholly inside it. A
 * paragraph the boxes genuinely missed runs to several lines, so it still warns
 * — quieter by its first line, never silent. That is the property that matters:
 * this suppresses a known label, not an unknown quantity of text.
 */
function dropCaptionLines(residual, boxes) {
  if (!residual.length || !boxes.length) return residual;
  const bands = boxes.map((b) => ({ x0: b.x0, x1: b.x1, y0: b.y0 - CAPTION_BAND, y1: b.y0 }));

  const lines = [];
  for (const it of [...residual].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.find((l) => Math.abs(l.y - it.y) <= 3);
    if (line) line.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }

  const dropped = new Set();
  const used = new Set();
  for (const line of lines) {
    const band = bands.findIndex((b, i) => !used.has(i) && line.items.every((it) => inBoxRaw(it, b)));
    if (band === -1) continue;
    used.add(band);
    for (const it of line.items) dropped.add(it);
  }
  return residual.filter((it) => !dropped.has(it));
}

/** Every box an entry's compiled instructions claim on one page. */
function claimedBoxesOn(fields, page) {
  const out = [];
  for (const instr of Object.values(fields)) {
    if (instr.op === "text") {
      for (const para of instr.paras ?? []) if ((para.page ?? instr.page) === page && para.box) out.push(para.box);
    } else if (instr.op === "attacks" && instr.page === page) {
      if (instr.attacksBox) out.push(instr.attacksBox);
      if (instr.damageBox) out.push(instr.damageBox);
    } else if (instr.page === page) {
      if (instr.box) out.push(instr.box);
      for (const b of instr.boxes ?? []) out.push(b);
    }
  }
  return out;
}

const warns = [];
const warn = (s) => {
  warns.push(s);
  console.error(`WARN ${s}`);
};

/* -------------------------------------------- */
/*  Register loading                            */
/* -------------------------------------------- */

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

function loadRegister() {
  const entries = [];
  const kinds = {};
  const refs = {};
  for (const dirent of fs.readdirSync(REGISTER, { withFileTypes: true })) {
    if (!dirent.isDirectory() || dirent.name.startsWith("_")) continue;
    for (const f of fs.readdirSync(path.join(REGISTER, dirent.name)).sort()) {
      if (!f.endsWith(".json")) continue;
      for (const e of readJson(path.join(REGISTER, dirent.name, f))) entries.push(e);
    }
  }
  const kindsDir = path.join(REGISTER, "_kinds");
  if (fs.existsSync(kindsDir)) {
    for (const f of fs.readdirSync(kindsDir).sort()) {
      if (!f.endsWith(".json")) continue;
      const k = readJson(path.join(kindsDir, f));
      kinds[k.id] = k;
    }
  }
  const refsDir = path.join(REGISTER, "_refs");
  if (fs.existsSync(refsDir)) {
    for (const f of fs.readdirSync(refsDir).sort()) {
      if (!f.endsWith(".json")) continue;
      const r = readJson(path.join(refsDir, f));
      refs[r.registry] = r;
    }
  }
  return { entries, kinds, refs };
}

/** register/_refs -> cookbook registers.json (tables + nodes). */
function compileRegisters(refs) {
  const tables = {};
  const nodes = {};
  for (const [name, reg] of Object.entries(refs)) {
    if (reg.shape === "table") {
      tables[name] = reg.table;
      continue;
    }
    const table = {};
    for (const [token, row] of Object.entries(reg.tokens ?? {})) {
      const key = reg.tokenEncoding === "puaHex" ? String.fromCodePoint(Number.parseInt(token, 16)) : token;
      table[key] = row;
    }
    tables[name] = table;
    const role = reg.shape === "keyword" ? "keyword" : "definition";
    for (const [id, node] of Object.entries(reg.nodes ?? {})) {
      if (nodes[id]) warn(`duplicate node ${id} (registry ${name})`);
      nodes[id] = { role, ...node };
    }
  }
  return { schema: "acks-cookbook/2", tables, nodes, derive: DERIVE_PATTERNS };
}

/**
 * Shipped vocabulary for values the books state in PROSE rather than in a
 * labelled field. The PATTERN ships; the number it finds never does — it is
 * matched against the reader's own extracted text at runtime, exactly like the
 * defense and effect scans.
 *
 * `powerValue` is the custom-class build cost ("counts as 2 1/2 custom
 * powers"). It is derived at import from the reader's own text, never
 * resolved offline: a number shipped in the module would be a book value.
 */
const DERIVE_PATTERNS = {
  powerValue: {
    // \s* at every boundary: the extracted join drops inter-run spaces.
    pattern: "counts\\s*as\\s+([-–−]?\\s*(?:(?:\\d+\\s+)?\\d+\\s*/\\s*\\d+|\\d+))\\s*(?:or\\s*more\\s+)?(?:a\\s+)?(?:(?:custom|class)\\s+)?powers?\\b",
    as: "count",
  },
};

/* -------------------------------------------- */
/*  Geometry helpers                            */
/* -------------------------------------------- */

/**
 * Cluster items into lines by y (±2), sorted by y.
 * @returns {{y: number, items: Run[]}[]}
 */
function toLines(items) {
  const lines = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.find((l) => Math.abs(l.y - it.y) <= 2);
    if (line) {
      line.items.push(it);
    } else {
      lines.push({ y: it.y, items: [it] });
    }
  }
  return lines.sort((a, b) => a.y - b.y);
}

/**
 * Text-assembly fixes for a run sequence (the executor's exact enumeration —
 * runsIn/joinRuns imported for parity). Judgment lives here; ordinals ship.
 *  - same-line gap > 1pt, or a run pdf.js set a space item before (`sp`)
 *                               -> joinSpace (pdf runs omit inter-word spaces)
 *  - line change, no hyphen     -> joinSpace
 *  - line change after hyphen   -> mergeHyphen when the next run starts
 *    lowercase (plain hyphenation), else keep the hyphen (compound words).
 */
function computeFixes(runs) {
  const joinSpace = [];
  const mergeHyphen = [];
  for (let i = 0; i < runs.length - 1; i++) {
    const a = runs[i];
    const b = runs[i + 1];
    // A superscript ordinal sits ~4pt above its baseline but belongs to the SAME
    // word ("1"+"st"), so judge it by the x-gap like any same-line neighbour
    // rather than defaulting to a space and printing "1 st level".
    const superscript = Math.min(a.h, b.h) < Math.max(a.h, b.h) * 0.75;
    const sameLine = Math.abs(a.y - b.y) <= 2 || superscript;
    if (sameLine) {
      const gap = b.x - (a.x + (a.w ?? 0));
      if ((gap > 1 || b.sp) && !/\s$/.test(a.str)) joinSpace.push(i);
    } else if (/-\s*$/.test(a.str) && /^[a-z]/.test(b.str.trimStart())) {
      mergeHyphen.push(i);
    } else if (!/\s$/.test(a.str)) {
      joinSpace.push(i);
    }
  }
  const fixes = {};
  if (joinSpace.length) fixes.joinSpace = joinSpace;
  if (mergeHyphen.length) fixes.mergeHyphen = mergeHyphen;
  return Object.keys(fixes).length ? fixes : null;
}

/**
 * Attach computed fixes to an instruction (or a text para). `dropSet` marks
 * items (e.g. divider-heading lines caught inside a row box) to ship as
 * `fixes.drop` ordinals so the executor discards them.
 */
function withFixes(instr, pd, dropSet, stripMap) {
  const runs = runsIn(pd, instr);
  const fixes = computeFixes(runs) ?? {};
  if (dropSet) {
    const drop = runs.map((r, i) => (dropSet.has(r) ? i : -1)).filter((i) => i >= 0);
    if (drop.length) fixes.drop = drop;
  }
  // How many leading characters of a run belong to the heading rather than the
  // prose. Ships as a COUNT, not the text — the characters live in the reader's
  // book, and the extraction only says how many of them to skip.
  if (stripMap?.size) {
    const strip = {};
    runs.forEach((r, i) => {
      if (stripMap.has(r)) strip[i] = stripMap.get(r);
    });
    if (Object.keys(strip).length) fixes.stripPrefix = strip;
  }
  if (Object.keys(fixes).length) instr.fixes = fixes;
  return instr;
}

/**
 * A stat read whose first run, the magic type and its level, ends in a bracket
 * that is no list of classes (a book's colour of magic): ships `fixes.keepPrefix`
 * as the count of characters that end the run before the bracket, so the bracket
 * is never read and a parse of the stat block takes none of it for a class.
 * Ships a count and no word. A row that opts in (`assists.statDropBracket`) and
 * whose first run has no bracket throws, so the opt-in is never silently idle.
 * @param {object} instr the `stat` instruction, fixes already attached
 * @param {object} pd the page's items
 * @param {string} id the row's id, for the error
 */
function dropStatBracket(instr, pd, id) {
  const first = runsIn(pd, instr)[0];
  const cut = first ? first.str.search(/\s*\([^)]*\)\s*$/) : -1;
  if (cut < 0) throw new Error(`${id}: assists.statDropBracket, and the stat's first run ends in no bracket`);
  instr.fixes = { ...instr.fixes, keepPrefix: { 0: cut } };
}

/**
 * The display heading of a page that a row's `anchor.hash` locates: the first
 * head one of whose candidate boxes READS BACK, as the executor's `heading` op
 * would read it, to the key. The executor compares no hash, so this is where
 * the box is proven. The name instruction is returned as it ships, with `caps`
 * when the printed case carries nothing. It prints no word of a heading.
 * @param {object} pd the page's items
 * @param {{text: string, y: number, col: number}[]} heads display heads, in reading order
 * @param {(head: object) => object[]} boxesOf candidate boxes for a head, tried in order
 * @param {string} hash the row's `anchor.hash`
 * @param {number} page the page the instruction names
 * @returns {{head: object, name: object}|null}
 */
export function displayHeadByHash(pd, heads, boxesOf, hash, page) {
  for (const head of heads) {
    for (const box of boxesOf(head)) {
      const instr = withFixes({ op: "heading", page, box, hash }, pd);
      const read = joinRuns(runsIn(pd, instr), instr.fixes);
      if (printKey(read) !== hash) continue;
      return { head, name: caseCarriesNothing(read) ? { ...instr, caps: true } : instr };
    }
  }
  return null;
}

/** The gap, in points, that is a word space in a class progression: a title's "10th level" sets its word 1.9pt after the raised ordinal. */
const TITLE_WORD_GAP = 1.5;

/**
 * Paragraph boxes from body lines: break where the line gap opens up — past
 * `gapMin` where the book declares its paragraph gap, else past 1.6× the
 * median pitch (a book whose gap is under that ratio never splits without it).
 */
function paragraphBoxes(lines, x0, x1, gapMin = null) {
  if (!lines.length) return [];
  const gaps = [];
  for (let i = 1; i < lines.length; i++) gaps.push(lines[i].y - lines[i - 1].y);
  const median = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 12;
  const opens = gapMin != null ? (g) => g >= gapMin : (g) => g > median * 1.6;
  const paras = [[lines[0]]];
  for (let i = 1; i < lines.length; i++) {
    if (opens(lines[i].y - lines[i - 1].y)) paras.push([]);
    paras.at(-1).push(lines[i]);
  }
  return paras.map((ls) => ({
    box: { x0, x1, y0: ls[0].y - 3, y1: ls.at(-1).y + 3 },
  }));
}

/**
 * The MM's run-in section labels, each routed to the description section its
 * paragraphs carry. A label is its own bold run in the entry's prose column.
 * A prepared lair or encounter and a closing notes block print after the
 * Spoils block, under these labels, and end it.
 */
const SECTION_LABELS = {
  "Combat": "combat", "Ecology": "ecology", "Encounter": "encounter",
  "Special Rules": "specialRules", "Lair": "lair", "Appearance": "appearance",
  "Behavior": "behavior", "Legends": "lore", "Lore": "lore",
  "Notes": "notes", "Note": "notes",
};

/**
 * Whether a run is a section label of the column whose left box edge is `x0`:
 * a label opens its line, so a run of the same text further in (a word of a
 * sentence set as a run of its own) is prose.
 */
const isSectionLabel = (it, x0) => Boolean(SECTION_LABELS[it.str.trim()]) && it.x - x0 < 14;

/**
 * The columns a passage turns onto, as the body runs of each.
 * `assists.continuation` lists them in reading order ({page, col, y1?}); each
 * is read from the body top (or its own `y0`, where a printed table opens the
 * column) to the column's first display heading, to a stop
 * run (`stopRuns`: a label such as "Spoils" opening another block in the
 * column), or to its own `y1` where a printed table closes the column, less
 * any `exclude` box on that page (another field's claim there). A stop run
 * ends the read only up to the next `resumeAt` label below it, where the
 * column's own text resumes. A column marked `afterSpoils` opens with the tail
 * of a Spoils block begun on the page before: it is read from its first
 * `resumeAt` label; with a `y1` and no label below, the column is all tail.
 * Each column also returns the Spoils span it steps over (`spoils`): from the
 * stop run to the resume label or the hard end, and for `afterSpoils` from the
 * body top to the label, marked `tail`. A page the
 * detector reads as one column when its second is short declares its columns
 * in `assists.pageColumns`. A column holding neither a body run nor a Spoils
 * span warns and yields nothing.
 * @returns {Promise<{page: number, pd: object, x0: number, x1: number, items: object[], spoils: ?{x0: number, x1: number, y0: number, y1: number, tail?: boolean}}[]>}
 */
async function continuationColumns(doc, entryId, assists, { exclude = [], stopRuns = [], resumeAt = null } = {}) {
  const out = [];
  for (const c of assists.continuation ?? []) {
    const cpd = await pageItems(doc, c.page);
    const ccols = assists.pageColumns?.[c.page] ?? detectColumns(cpd.items);
    const cx = ccols[c.col];
    if (cx === undefined) {
      warn(`${entryId}: continuation p.${c.page} has no column ${c.col}`);
      continue;
    }
    const nx = ccols[c.col + 1];
    const x0 = cx - 5;
    const x1 = nx ? nx - 6 : cpd.width;
    const top = cpd.typography?.bodyTop ?? MM_BODY_TOP;
    const inCol = (it) => it.x >= x0 && it.x <= x1 && it.y > top;
    const firstY = (its) => its.map((it) => it.y).sort((a, b) => a - b)[0];
    const headY = firstY(cpd.items.filter((it) => it.h >= HEADING_MIN_H && inCol(it)));
    const stopY = firstY(cpd.items.filter((it) => it.h < HEADING_MIN_H && inCol(it) && stopRuns.includes(it.str.trim())));
    const hardEnd = Math.min(headY != null ? headY - 4 : Infinity, c.y1 ?? Infinity, cpd.height);
    const end = Math.min(hardEnd, stopY != null ? stopY - 3 : Infinity);
    const labelBelow = (y) => firstY(cpd.items.filter((it) => it.h < HEADING_MIN_H && inCol(it) && it.y > y && resumeAt && isSectionLabel(it, x0)));
    let from = c.y0 ?? -Infinity;
    let spoils = null;
    if (c.afterSpoils) {
      const lY = labelBelow(top);
      if (lY == null && c.y1 == null) {
        warn(`${entryId}: continuation p.${c.page} column ${c.col} holds no section label after Spoils`);
        continue;
      }
      from = lY != null ? lY - 3 : hardEnd;
      spoils = { x0, x1, y0: top, y1: from, tail: true };
    }
    const resumeY = stopY != null && resumeAt ? labelBelow(stopY) : null;
    const resume = resumeY != null ? resumeY - 3 : Infinity;
    if (stopY != null && stopY - 3 < hardEnd) spoils ??= { x0, x1, y0: stopY - 3, y1: Math.min(resume, hardEnd) };
    const ex = exclude.filter((b) => b.page === c.page);
    const items = cpd.items.filter(
      (it) =>
        it.h < HEADING_MIN_H && inCol(it) && it.y >= from && it.y < hardEnd && it.str.trim() && ex.every((b) => !inBoxRaw(it, b.box))
        && (it.y < end || it.y >= resume),
    );
    if (!items.length && !spoils) {
      warn(`${entryId}: continuation p.${c.page} column ${c.col} holds no body run`);
      continue;
    }
    out.push({ page: c.page, pd: cpd, x0, x1, items, spoils });
  }
  return out;
}

/* -------------------------------------------- */
/*  Attack-name stemming (compiler judgment)    */
/* -------------------------------------------- */

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const camel = (s) =>
  s.replaceAll(/[^A-Z0-9 ]/gi, "").split(/\s+/).filter(Boolean)
    .map((w, i) => (i ? cap(w.toLowerCase()) : w.toLowerCase())).join("");

/* -------------------------------------------- */
/*  Monster compilation                         */
/* -------------------------------------------- */

/**
 * A creature's `statCells` (the spans its binders read the stat block's words
 * by, `text-spans.mjs`), proven against the cells the compiled instructions
 * execute to: the treasure, vision and raw ecology cells of the stat block and
 * the description. A row that states none ships none; a span that does not prove
 * throws, so the entry drops with a WARN.
 * @param {object} doc the open reference book
 * @param {object} entry the register row
 * @param {object} fields the entry's compiled instructions
 * @param {object} registers the compiled registers: the description reads its damage glyphs through them
 * @returns {Promise<object|null>} the row's `statCells`, null where it states none
 */
async function provedStatCells(doc, entry, fields, registers) {
  if (entry.statCells === undefined) return null;
  const kept = Object.entries(fields).filter(([k]) => ["description", "stats.treasureType", "stats.vision", "stats.alignment", "stats.hitDice"].includes(k) || k.startsWith("stats._raw."));
  const probe = { schema: "acks-cookbook/2", entries: { [entry.id]: { kind: entry.kind, name: entry.name, pages: entry.pages, fields: Object.fromEntries(kept) } } };
  const read = (await executeEntry(doc, probe, registers, entry.id, { skipOps: ["art"] })).fields;
  const problems = statCellProblems(entry.statCells, read.stats ?? {}, descriptionText(read.description));
  if (problems.length) throw new Error(`statCells: ${problems.join("; ")}`);
  return entry.statCells;
}

/**
 * An equipment entry's `statedFigures` (the spans its price, weight, damage die
 * and vessel figures are read by, `text-spans.mjs`), proven against the
 * description the compiled instructions execute to. A row that states none ships
 * none; a span that does not prove throws, so the entry drops with a WARN.
 * @param {object} doc the open reference book
 * @param {{id: string, statedFigures?: object}} entry the register row
 * @param {object} fields the entry's compiled instructions
 * @param {object} registers the compiled registers
 * @returns {Promise<object|null>} the row's `statedFigures`, null where it states none
 */
async function provedStatedFigures(doc, entry, fields, registers) {
  if (entry.statedFigures === undefined) return null;
  const probe = probeOf(entry.id, entry, fields, FIGURE_FIELDS);
  const read = (await executeEntry(doc, probe, registers, entry.id, { skipOps: ["art"] })).fields;
  const problems = statedFiguresProblems(entry.statedFigures, ...figureTexts(read));
  if (problems.length) throw new Error(`statedFigures: ${problems.join("; ")}`);
  return entry.statedFigures;
}

/**
 * The band of the page a stat row is read from: the one the entry states for it, else the one its label gives.
 * @param {unknown} bands `assists.statBands`: a row's label to its `[top, bottom]`
 * @param {unknown} name the row's label
 * @param {unknown} top
 * @param {unknown} bottom
 * @returns {{y0: number, y1: number}}
 */
function rowBand(bands, name, top, bottom) {
  const band = new Map(Object.entries(/** @type {{[label: string]: [number, number]}} */ (bands ?? {}))).get(String(name));
  return { y0: band?.[0] ?? Number(top), y1: band?.[1] ?? Number(bottom) };
}

async function compileMonster(doc, entry, kindRow, glyphChars, registers) {
  // Per-entry ASSISTS (docs/importer/PIPELINE.md): chef-authored one-off directions the
  // compiler honors before its own heuristics. Supported: anchor (exact
  // display text), statPage, spoilsPage, noSpoils, noArt, artSelect, platePage, descStopHeading,
  // columns, proseColumn, labelAliases, pageColumns, continuation.
  const assists = entry.assists ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const cols = assists.columns ?? detectColumns(pd.items);

  const anchors = listHeadings(pd).filter((a) => a.mode === "display");
  // A spread whose name is set as art has no display heading to anchor on.
  // `anchor.label` names a body-size run-in on the page instead — the stat
  // block's first label — and the entry anchors there: the expect text is the
  // label, and the document's name is the register row's.
  const label = entry.anchor?.label ?? null;
  let anchor = null;
  let matchedText = label ?? entry.anchor.display;
  if (label) {
    anchor = listHeadings(pd).find((a) => a.mode === "runin" && a.text === label) ?? null;
    if (!anchor) throw new Error(`anchor label "${label}" not found on p.${page}`);
  } else {
    // Fallback ladder for outline titles that differ from the printed heading
    // (parent/variant pages: a "<Family>, <Variant>" outline title prints as the
    // variant alone under a "<FAMILY>, <KIND>" parent heading, MM p4; "(Overview)"
    // suffixes never print). Try the
    // full title, then without parentheticals, then progressively shorter word
    // tails. The string that MATCHES becomes the shipped expect text.
    const candidates = [];
    if (assists.anchor) candidates.push(assists.anchor);
    candidates.push(entry.anchor.display);
    const noParen = entry.anchor.display.replaceAll(/\s*\([^)]*\)\s*/g, " ").replaceAll(/\s+/g, " ").trim();
    if (noParen && noParen !== entry.anchor.display) candidates.push(noParen);
    const words = noParen.replaceAll(",", "").split(/\s+/).filter(Boolean);
    for (let i = 1; i < words.length; i++) candidates.push(words.slice(i).join(" "));
    for (const c of candidates) {
      anchor = anchors.find((a) => a.text.toLowerCase().startsWith(c.toLowerCase()));
      if (anchor) {
        matchedText = c;
        break;
      }
    }
    if (!anchor) throw new Error(`display anchor "${entry.anchor.display}" not found on p.${page}`);
    if (matchedText !== entry.anchor.display) console.error(`NOTE ${entry.id}: anchored via fallback "${matchedText}"`);
  }

  // The description's column: the anchor's, unless the spread sets its prose
  // beside the stat block and `assists.proseColumn` says which column that is.
  const proseCol = assists.proseColumn ?? anchor.col;
  const colX = cols[proseCol];
  const nextX = cols[proseCol + 1];
  const proseBox = { x0: colX - 5, x1: nextX ? nextX - 6 : pd.width };
  const paraGap = pd.typography?.paraGap;
  const bodyTop = pd.typography?.bodyTop ?? MM_BODY_TOP;
  // Long names WRAP onto a second display line ("FAERIE, BROWNIE" /
  // "(BOGGART)") — absorb same-column display lines within one heading
  // line-height into the anchor block instead of treating them as the next
  // monster's heading (which would empty the description region).
  let anchorEndY = anchor.y;
  const laterHeads = [];
  for (const h of anchors.filter((a) => a.col === proseCol && a.y > anchor.y + 2).sort((a, b) => a.y - b.y)) {
    if (h.y - anchorEndY <= 26) anchorEndY = h.y;
    else laterHeads.push(h);
  }
  let stopY = laterHeads[0]?.y ? laterHeads[0].y - 4 : pd.height;
  if (assists.descStopHeading) {
    const wanted = (h) => h.text.toLowerCase().startsWith(assists.descStopHeading.toLowerCase());
    const stopHead = laterHeads.find(wanted);
    if (stopHead) stopY = stopHead.y - 4;
    // A long entry's stop heading can sit in a column the description SPILLS
    // into. Naming it there says the description runs PAST this column's
    // sub-headings — "Lycanthropic Forms" is part of the entry, not the start
    // of something else — so this column runs to the foot of the page and the
    // named heading bounds the column it actually sits in.
    else if (assists.descColumns > 1 && anchors.some((a) => a.col > proseCol && wanted(a))) {
      stopY = pd.height;
    } else {
      warn(`${entry.id}: assists.descStopHeading "${assists.descStopHeading}" not found`);
    }
  }

  const bodyIn = (p, x0, x1, y0, y1) =>
    p.items.filter((it) => it.h < HEADING_MIN_H && it.x >= x0 && it.x <= x1 && it.y > y0 && it.y < y1);

  // Prose column body; Spoils splits the region so claims never overlap.
  const proseItems = bodyIn(pd, proseBox.x0, proseBox.x1, anchorEndY + 2, stopY);
  let spoilsAnchor = proseItems.find((it) => it.str.trim() === "Spoils");
  let spoilsPd = pd;
  let spoilsPage = page;
  // A section label below Spoils (a prepared lair or encounter, a notes block)
  // ends the spoils box: the printed spoils block stops above it, and the
  // paragraphs from the label down are description, each under its section.
  const labelBelow = (items, y, x0) => items.filter((it) => it.y > y && isSectionLabel(it, x0)).sort((a, b) => a.y - b.y)[0] ?? null;
  const tailLabel = spoilsAnchor ? labelBelow(proseItems, spoilsAnchor.y, proseBox.x0) : null;
  // A run starting within 30pt of the right edge is the page's side tab, never
  // text, so a paragraph box under a section label stops short of it.
  const bodyRight = (p, x1) => Math.min(x1, p.width - 30);
  let spoilsBox = spoilsAnchor
    ? { x0: proseBox.x0, x1: proseBox.x1, y0: spoilsAnchor.y - 3, y1: tailLabel ? tailLabel.y - 3 : stopY }
    : null;
  const descEnd = spoilsAnchor ? spoilsAnchor.y - 3 : stopY;
  const descItems = proseItems.filter((it) => it.y < descEnd);

  const fields = {};
  // A label anchor's box is the label's own line in its own column; a display
  // anchor's spans the heading block over the prose.
  fields.name = {
    op: "expect", page,
    box: label
      ? { x0: cols[anchor.col] - 5, x1: cols[anchor.col + 1] ? cols[anchor.col + 1] - 6 : pd.width, y0: anchor.y - 6, y1: anchor.y + 6 }
      : { x0: proseBox.x0, x1: proseBox.x1, y0: anchor.y - 16, y1: anchorEndY + 6 },
    text: matchedText,
  };
  // Description SECTIONS: the MM prints run-in section labels as their own
  // bold runs (same mechanism as the "Spoils" anchor). Classify each paragraph
  // by the nearest label above it; leading unlabeled prose = "appearance".
  // Entries with NO labels are flagged for the classification agents.
  const sectionAnchors = descItems
    .filter((it) => isSectionLabel(it, proseBox.x0))
    .sort((a, b) => a.y - b.y);
  // A paragraph in a further column with no label above it carries NO section:
  // it continues the flow from the column before, and the executor joins a
  // box that opens mid-sentence onto the one before it only when the box
  // claims no section of its own.
  const classify = (paras, labels, { inherit = false } = {}) => {
    for (const p of paras) {
      const above = [...labels].reverse().find((a) => a.y <= p.box.y0 + 8);
      if (above) p.section = SECTION_LABELS[above.str.trim()];
      else if (!inherit) p.section = "appearance";
      const owns = labels.find((a) => a.y >= p.box.y0 && a.y <= p.box.y1);
      if (owns) p.dropText = owns.str.trim();
    }
    return paras;
  };
  const descParas = classify(
    paragraphBoxes(toLines(descItems), proseBox.x0, proseBox.x1, paraGap).map((p) => withFixes(p, pd)),
    sectionAnchors,
  );
  if (tailLabel) {
    const tx1 = bodyRight(pd, proseBox.x1);
    const tailItems = proseItems.filter((it) => it.y >= tailLabel.y - 3 && it.x <= tx1);
    const tailLabels = tailItems.filter((it) => isSectionLabel(it, proseBox.x0)).sort((a, b) => a.y - b.y);
    descParas.push(...classify(paragraphBoxes(toLines(tailItems), proseBox.x0, tx1, paraGap).map((p) => withFixes(p, pd)), tailLabels));
  }

  // An entry too long for one column continues in the next. This is AUTHORED
  // per entry rather than detected, because everywhere else in the book the
  // next column holds the stat block — a rule that guessed would claim it, and
  // claim it wrongly. Each spilled column runs from the top of the body area to
  // its own first heading, which is exactly where a `descStopHeading` sits when
  // a chef named one.
  const spill = Math.max(1, assists.descColumns ?? 1) - 1;
  for (let k = 1; k <= spill; k++) {
    const cx = cols[proseCol + k];
    if (cx === undefined) break;
    const nx = cols[proseCol + k + 1];
    const x0 = cx - 5;
    const x1 = nx ? nx - 6 : pd.width;
    const head = anchors.filter((a) => a.col === proseCol + k).sort((a, b) => a.y - b.y)[0];
    const colItems = bodyIn(pd, x0, x1, bodyTop, head ? head.y - 4 : pd.height);
    // The Spoils block sharing the column is its own field's: the read stops
    // above it and resumes at the next section label below it.
    const spoilsRun = colItems.find((it) => it.str.trim() === "Spoils");
    const resumeLabel = spoilsRun ? labelBelow(colItems, spoilsRun.y, x0) : null;
    const items = spoilsRun
      ? colItems.filter((it) => it.y < spoilsRun.y - 3 || (resumeLabel && it.y >= resumeLabel.y - 3))
      : colItems;
    if (!items.length) continue;
    const labels = items.filter((it) => isSectionLabel(it, x0)).sort((a, b) => a.y - b.y);
    descParas.push(...classify(paragraphBoxes(toLines(items), x0, x1, paraGap).map((p) => withFixes(p, pd)), labels));
  }
  fields.description = { op: "text", page, paras: descParas };
  /* --- stat column (with two-page fallback for multi-page monsters) --- */
  const labelsOf = (p, pcols) => {
    const li = p.items.filter((it) => it.h < HEADING_MIN_H && LABEL_RE.test(it.str.trim()));
    const idx = [...new Set(li.map((it) => colOf(it.x, pcols)))]
      .map((c) => [c, li.filter((it) => colOf(it.x, pcols) === c).length])
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    return { labels: li.filter((it) => colOf(it.x, pcols) === idx).sort((a, b) => a.y - b.y), idx };
  };

  let statPd = pd;
  let statPage = page;
  let statCols = cols;
  let { labels: statLabels, idx: statColIdx } = labelsOf(pd, cols);
  // Prose column on the stat page, for the value-region bound (anchor page:
  // the anchor's own column).
  let statProseX = colX;
  if ((assists.statPage && assists.statPage !== page) || (statLabels.length < 8 && page + 1 <= doc.numPages)) {
    const pd2 = await pageItems(doc, assists.statPage ?? page + 1);
    const cols2 = detectColumns(pd2.items);
    const r2 = labelsOf(pd2, cols2);
    if (r2.labels.length >= 8 || (assists.statPage && r2.labels.length)) {
      statPd = pd2;
      statPage = assists.statPage ?? page + 1;
      statCols = cols2;
      statLabels = r2.labels;
      statColIdx = r2.idx;
      // Dominant non-stat column = the continuation prose on this page.
      const other = cols2
        .map((cx, i) => [i, pd2.items.filter((it) => it.h < HEADING_MIN_H && colOf(it.x, cols2) === i).length])
        .filter(([i]) => i !== statColIdx)
        .sort((a, b) => b[1] - a[1])[0];
      statProseX = other ? cols2[other[0]] : -1;
      console.error(`NOTE ${entry.id}: stat block found on p.${statPage} (multi-page monster)`);
    }
  }
  const statX0 = statCols[statColIdx] - 5;
  // Mirrored spreads: values sit right of the labels. When the prose column is
  // to the RIGHT of the stat block, stop before it; otherwise (prose left,
  // stats on the outer half) values run to the page edge.
  const statX1 = statProseX > statCols[statColIdx] ? statProseX - 6 : statPd.width;

  // Spoils may live near the stat block on the stat page instead — or wherever
  // an assist points.
  if (assists.noSpoils) {
    spoilsAnchor = null;
    spoilsBox = null;
  }
  if (!spoilsAnchor && !assists.noSpoils && (statPd !== pd || assists.spoilsPage)) {
    const spPd = assists.spoilsPage ? await pageItems(doc, assists.spoilsPage) : statPd;
    const spPage = assists.spoilsPage ?? statPage;
    const spCols = assists.spoilsPage ? (assists.pageColumns?.[assists.spoilsPage] ?? detectColumns(spPd.items)) : statCols;
    const sp2 = spPd.items.find((it) => it.h < HEADING_MIN_H && it.str.trim() === "Spoils");
    if (sp2) {
      const spCol = colOf(sp2.x, spCols);
      const spX0 = spCols[spCol] - 5;
      const spX1 = spCols[spCol + 1] ? spCols[spCol + 1] - 6 : spPd.width;
      const later2 = listHeadings(spPd)
        .filter((a) => a.mode === "display" && a.y > sp2.y)
        .sort((a, b) => a.y - b.y);
      spoilsAnchor = sp2;
      spoilsPd = spPd;
      spoilsPage = spPage;
      const spEnd = later2[0]?.y ? later2[0].y - 4 : spPd.height;
      const spColItems = spPd.items.filter(
        (it) => it.h < HEADING_MIN_H && it.x >= spX0 && it.x <= spX1 && it.y > sp2.y && it.y < spEnd && it.str.trim(),
      );
      const spTail = labelBelow(spColItems, sp2.y, spX0);
      spoilsBox = { x0: spX0, x1: spX1, y0: sp2.y - 3, y1: spTail ? spTail.y - 3 : spEnd };
      if (spTail) {
        const tx1 = bodyRight(spPd, spX1);
        const tailItems = spColItems.filter((it) => it.y >= spTail.y - 3 && it.x <= tx1);
        const tailLabels = tailItems.filter((it) => isSectionLabel(it, spX0)).sort((a, b) => a.y - b.y);
        const tailParas = paragraphBoxes(toLines(tailItems), spX0, tx1, spPd.typography?.paraGap).map((p) => ({
          ...withFixes(p, spPd),
          ...(spPage !== page ? { page: spPage } : {}),
        }));
        descParas.push(...classify(tailParas, tailLabels));
      }
    } else if (assists.spoilsPage) {
      warn(`${entry.id}: assists.spoilsPage ${assists.spoilsPage} has no "Spoils" header`);
    }
  }
  const continued = await continuationColumns(doc, entry.id, assists, { stopRuns: ["Spoils"], resumeAt: SECTION_LABELS });
  const spans = continued.filter((c) => c.spoils);
  if (!spoilsBox && !assists.noSpoils && spans.length) {
    spoilsPage = spans[0].page;
    spoilsPd = spans[0].pd;
  }
  const spoilsBoxes = [
    ...(spoilsBox ? [spoilsBox] : []),
    ...spans.filter((c) => c.page === spoilsPage && (c.spoils.tail || !spoilsBox)).map(({ spoils: { x0, x1, y0, y1 } }) => ({ x0, x1, y0, y1 })),
  ];
  if (spoilsBoxes.length) {
    fields.spoils = withFixes({
      op: "value", page: spoilsPage, pattern: "spoilList",
      effectsTable: kindRow.fields.spoils.effectsTable,
      dropText: "Spoils",
      ...(spoilsBoxes.length > 1 ? { boxes: spoilsBoxes } : { box: spoilsBoxes[0] }),
    }, spoilsPd);
  }

  // A description that turns the page: each column `assists.continuation`
  // names is read whole, short of a "Spoils" block sharing the column, and
  // its paragraphs carry their own page.
  for (const c of continued) {
    if (!c.items.length) continue;
    const cx1 = bodyRight(c.pd, c.x1);
    const items = c.items.filter((it) => it.x <= cx1);
    const labels = items.filter((it) => isSectionLabel(it, c.x0)).sort((a, b) => a.y - b.y);
    const paras = paragraphBoxes(toLines(items), c.x0, cx1, c.pd.typography?.paraGap).map((p) => ({ ...withFixes(p, c.pd), page: c.page }));
    classify(paras, labels, { inherit: true });
    // A box with no section of its own reads as "appearance", so the column's
    // boxes carry the section running when it opened. The one exception is its
    // opening box when the passage before it closed without terminal
    // punctuation: that box continues it, stays sectionless, and the executor
    // joins the two.
    let running = [...descParas].reverse().find((p) => p.section)?.section;
    const prev = descParas.at(-1);
    let joins = false;
    if (prev && paras[0] && !paras[0].section) {
      const ppd = prev.page && prev.page !== page ? await pageItems(doc, prev.page) : pd;
      const prevText = joinRuns(runsIn(ppd, prev), prev.fixes, prev.dropText).trim();
      joins = Boolean(prevText) && !/[.!?:;"”’)\]]$/.test(prevText);
    }
    paras.forEach((p, i) => {
      if (p.section) running = p.section;
      else if (i === 0 && joins) p.continues = true;
      else if (running) p.section = running;
    });
    descParas.push(...paras);
  }
  if (!sectionAnchors.length && descParas.length > 2) {
    console.error(`NOTE ${entry.id}: no section labels in description (${descParas.length} paras) — agent classification candidate`);
  }

  // Stat block ends where the column's line flow breaks after the last label.
  const statColItems = bodyIn(statPd, statX0, statX1, 0, statPd.height).sort((a, b) => a.y - b.y);
  const lastLabelY = statLabels.at(-1)?.y ?? 0;
  let statEnd = lastLabelY + 3;
  for (const it of statColItems) {
    if (it.y <= lastLabelY) continue;
    if (it.y - statEnd > 18) break;
    statEnd = Math.max(statEnd, it.y + 3);
  }

  const rows = kindRow.fields.stats.rows;
  const speedCfg = kindRow.fields.stats.speedRows;
  const atkCfg = kindRow.fields.stats.attackRows;
  let attacksInstr = null;
  let damageInstr = null;
  const unmapped = [];

  // Divider mini-headings ("<Name> Encounters", "<Name> Secondary/Primary
  // Characteristics") sit BETWEEN stat rows; whichever row box catches one
  // ships drop ordinals so the executor discards its runs.
  const dividerItems = new Set();
  for (const line of toLines(statColItems)) {
    // Smallcaps runs join WITHOUT spaces ("secondarycharacteristics"), so
    // compare space-stripped.
    const lineText = line.items.map((i) => i.str).join("").replaceAll(/\s+/g, "").toLowerCase();
    if (/(?:secondarycharacteristics|primarycharacteristics|encounters)$/.test(lineText) && !lineText.includes(":")) {
      for (const it of line.items) dividerItems.add(it);
    }
  }

  // The MM CENTERS a stat label between its value's lines when a value wraps,
  // so a wrapped value's first line sits ABOVE its own label (confirmed
  // p298: Attacks value line y=396.7 vs label y=401.2). Assign each row the
  // band bounded by the MIDPOINTS to its neighbouring labels — this captures
  // lines above and below the label and cleanly separates adjacent fields.
  // A book that sets the label on a wrapped value's FIRST line instead
  // (`typography.wrapAlign: "top"`) bands each row from its label's line to
  // the next label's: the midpoint band would hand a value's second line to
  // the row below it.
  const topAligned = statPd.typography?.wrapAlign === "top";
  statLabels.forEach((label, i) => {
    const labelText = label.str.trim();
    const name = labelText.slice(0, -1);
    const prevY = i > 0 ? statLabels[i - 1].y : label.y - 12;
    const next = i + 1 < statLabels.length ? statLabels[i + 1].y : null;
    const y0 = topAligned ? label.y - 4 : (prevY + label.y) / 2;
    const y1 = topAligned ? (next != null ? next - 4 : statEnd) : next != null ? (label.y + next) / 2 : statEnd;
    // A row whose label is off its value's middle has its band stated (`assists.statBands`).
    const box = { x0: statX0, x1: statX1, ...rowBand(assists.statBands, name, y0, y1) };
    const base = { op: "value", page: statPage, box, dropText: labelText };

    if (name === atkCfg.attacks) {
      attacksInstr = base;
      return;
    }
    if (name === atkCfg.damage) {
      damageInstr = base;
      return;
    }
    if (name.startsWith(speedCfg.prefix)) {
      const kind = /\(([^)]+)\)/.exec(name)?.[1] ?? "land";
      fields[`stats.speed${cap(camel(kind))}`] = withFixes({ ...base, pattern: speedCfg.pattern }, statPd, dividerItems);
      return;
    }
    // A book's own label for a row ("AC" for Armor Class) maps through
    // `assists.labelAliases`; the printed label is still what the box drops.
    const row = rows[assists.labelAliases?.[name] ?? name];
    if (row) {
      fields[`stats.${row.field}`] = withFixes({
        ...base,
        pattern: row.pattern,
        ...(row.table ? { table: row.table } : {}),
        ...(row.parenTable ? { parenTable: row.parenTable } : {}),
        ...(row.stripRoll ? { stripRoll: true } : {}),
        ...(row.field === "proficiencies" && assists.profsFrom ? { from: /** @type {unknown} */ (assists.profsFrom) } : {}),
      }, statPd, dividerItems);
    } else {
      unmapped.push(name);
      fields[`stats._raw.${camel(name)}`] = withFixes({ ...base, pattern: "raw" }, statPd, dividerItems);
    }
  });

  /* --- attacks + damage -> attackList with color picks --- */
  /** @type {import("../../scripts/importer/creature-forms.mjs").OtherForm|null} */
  let otherForm = null;
  if (attacksInstr && damageInstr) {
    // Executor-parity joins (same enumeration the runtime will perform).
    const aRuns = runsIn(statPd, { box: attacksInstr.box });
    const dRuns = runsIn(statPd, { box: damageInstr.box });
    const aFixes = computeFixes(aRuns);
    const dFixes = computeFixes(dRuns);
    const attacksText = joinRuns(aRuns, aFixes ?? {}, attacksInstr.dropText).replaceAll(/\s+/g, " ").trim();
    const damageRaw = joinRuns(dRuns, dFixes ?? {}, damageInstr.dropText);

    // The entry states each routine, name, throw and damage by position
    // (`attackCells`); the statement is proven here and read by the runtime.
    if (!entry.attackCells) warn(`${entry.id}: states no attackCells — its attacks import as text alone`);
    const stated = statedAttacks(entry, { attacks: attacksText, damage: damageRaw }, registers.tables.damageGlyph);
    const { modes } = stated;
    otherForm = stated.otherForm;
    // Per-strike printed COLOR annotation ("this glyph prints red") — an
    // authoring-time observation the executor merely maps through the color
    // table. The runtime never scrapes colors. Attribution of runs to the
    // damage line: page glyph ITEMS in STORY order (prose frame first, then
    // stat frame — InDesign emits stories in that order regardless of the
    // mirrored page side) pair 1:1 with glyph-bearing runs in stream order;
    // counts + codepoints must check out, else the annotation is omitted
    // (quality null) and a chef supplies it by hand via assists.
    let colors = null;
    if (hasMarks(modes)) {
      const proseColIdx2 = statProseX >= 0 ? colOf(statProseX + 1, statCols) : -1;
      const storyRank = (it) => (colOf(it.x, statCols) === proseColIdx2 ? 0 : 1);
      const pageGlyphItems = statPd.items
        .filter((it) => Array.from(it.str).some((ch) => glyphChars.has(ch)))
        .sort((a, b) => storyRank(a) - storyRank(b) || a.y - b.y || a.x - b.x);
      const runs = await glyphColorRuns(doc, statPage, [...glyphChars].map((ch) => ch.codePointAt(0)));
      const marks = new Set(Array.from(glyphChars, String));
      const inkOf = inksOf(pageGlyphItems, runs, marks);
      if (inkOf) {
        // One item may hold several marks, set side by side; each takes the item's colour.
        /** @type {(string|null)[]} */
        const inks = pageGlyphItems.filter((it) => inBoxRaw(it, damageInstr.box)).flatMap((it) => marksOf(it.str, marks).map(() => inkOf.get(it) ?? null));
        const inked = strikeColors(modes, damageRaw, marks, inks);
        colors = inked.colors;
        if (inked.short) {
          warn(`${entry.id}: damage-box glyph items short of strikes — some quality null (chef assist)`);
        }
      } else {
        warn(`${entry.id}: glyph item/run attribution checksum failed (${pageGlyphItems.length} items vs ${runs.length} runs) — quality null (chef assist)`);
      }
    }

    fields.attacks = {
      op: "attacks", page: statPage,
      attacksBox: attacksInstr.box, damageBox: damageInstr.box,
      dropText: { attacks: attacksInstr.dropText, damage: damageInstr.dropText },
      ...(aFixes || dFixes ? { fixes: { ...(aFixes ? { attacks: aFixes } : {}), ...(dFixes ? { damage: dFixes } : {}) } } : {}),
      modes,
      ...(entry.form?.line ? { line: entry.form.line } : {}),
      glyphTable: kindRow.fields.attacks.glyphTable,
      ...(colors ? { colors, colorTable: kindRow.fields.attacks.colorTable } : {}),
    };
  }

  // `assists.artSelect` overrides the kind's pick criteria for one entry whose
  // own picture has a shape they refuse (a strip wider than the ratio limit).
  if (!assists.noArt) {
    fields.art = { op: "art", page, select: assists.artSelect ? { ...kindRow.fields.art.select, ...assists.artSelect } : kindRow.fields.art.select };
  }
  // `assists.platePage` is a second picture of the entry, on another page: a
  // family's plate, read as the page's placed image under the kind's own pick
  // criteria. It carries no box, so an image that does not arrive is no
  // picture, never a render of the page with its foot.
  if (assists.platePage) {
    fields.plate = { op: "art", page: assists.platePage, select: kindRow.fields.art.select };
  }

  // Chef-authored effect specs (`compileDefinition`'s passthrough): structure
  // and locators only, the figure read from the seat's own prose at import.
  if (entry.effects?.length) fields.effects = { op: "effects", specs: citeSpecs(entry.effects, citeFor(entry.book, page)) };
  // A creature's own printed figures that its stat block has no line for, located
  // from its description by the same route; the binding reads what was found.
  placeValues(entry, fields);

  /* --- residue triage: margin furniture -> shipped skips; rest reported.
         Anchor-page instructions only — stat-page residue is verify's job. --- */
  const claimed = new Set();
  for (const instr of Object.values(fields)) {
    if (instr.page !== page) continue;
    if (instr.op === "text") for (const p of instr.paras) for (const r of p.page && p.page !== page ? [] : runsIn(pd, p)) claimed.add(r);
    else if (instr.op === "attacks") {
      for (const r of runsIn(pd, { box: instr.attacksBox })) claimed.add(r);
      for (const r of runsIn(pd, { box: instr.damageBox })) claimed.add(r);
    } else if (instr.box || instr.boxes) for (const r of runsIn(pd, instr)) claimed.add(r);
  }
  // Display-height items are structure — a chapter opener, a monster heading —
  // not the BODY text this triage is about, and the sibling check on
  // continuation pages has always said so.
  const residual = pd.items.filter((it) => it.h < HEADING_MIN_H && !claimed.has(it));
  const marginBoxes = [];
  if (residual.some((it) => it.x < 45)) marginBoxes.push({ x0: 0, x1: 45, y0: 0, y1: pd.height, reason: "margin-furniture" });
  if (residual.some((it) => it.x > pd.width - 45)) marginBoxes.push({ x0: pd.width - 45, x1: pd.width, y0: 0, y1: pd.height, reason: "margin-furniture" });
  // Running head / chapter tab band above the content area.
  if (residual.some((it) => it.y < 50)) marginBoxes.push({ x0: 0, x1: pd.width, y0: 0, y1: 50, reason: "running-head" });
  // Chef-authored skips: text on this page that belongs to no entry — a
  // general rules section printed under a creature, a decorative footer. The
  // AX path has always had these; a monster page needs them for the same
  // reason, and recording one is how a chef says "seen, and not mine".
  for (const sk of assists.skips ?? []) {
    if ((sk.page ?? page) === page) marginBoxes.push({ ...sk.box, reason: sk.reason ?? "recorded-skip" });
  }
  const inSkips = (it) => marginBoxes.some((b) => inBoxRaw(it, b));
  const leftover = dropCaptionLines(residual.filter((it) => !inSkips(it)), claimedBoxesOn(fields, page));
  if (leftover.length) {
    warn(`${entry.id}: ${leftover.length} unclaimed body item(s) on p.${page} e.g. ${leftover.slice(0, 3).map((i) => JSON.stringify(i.str.slice(0, 24))).join(" ")}`);
  }

  const statCells = await provedStatCells(doc, entry, fields, registers);
  const stated = await statedCells(entry, fields, otherForm, { doc, registers, warn });
  return {
    kind: entry.kind,
    name: entry.name,
    cite: citeFor(entry.book, page),
    ...stated,
    pages: statPage !== page ? [page, statPage] : entry.pages,
    fields,
    ...(statCells ? { statCells } : {}),
    ...(unmapped.length ? { _unmappedLabels: unmapped } : {}),
    ...(marginBoxes.length ? { _skips: { [page]: marginBoxes } } : {}),
  };
}

/**
 * Validate each authored grid against the reference PDF and emit it as a v2
 * `grid` instruction.
 *
 * The geometry is chef-authored — data-row band, label span, column spans and
 * their cell patterns — and never a value; every cell materializes from the
 * seat's own page. Validating live is what stops a mis-typed band shipping: a
 * box that does not contain the rows it claims fails the compile here rather
 * than yielding an empty table at someone's table.
 *
 * Shared by every kind whose content IS a printed table (the MM's
 * characteristics-by-tier pages, the equipment chapter's vehicle table), so
 * they cannot drift apart on how a grid is validated or emitted.
 */
async function emitGrids(doc, grids, fields, boxesByPage) {
  for (const [gname, g] of Object.entries(grids ?? {})) {
    const gpd = await pageItems(doc, g.page);
    const inBox = gpd.items.filter((it) => it.x >= g.box.x0 && it.x <= g.box.x1 && it.y >= g.box.y0 && it.y <= g.box.y1);
    const yRows = rowsByY(inBox, g.rowTol ?? 3).length;
    if (yRows < (g.expectRows ?? 2)) {
      throw new Error(`grid "${gname}": ${yRows} y-row(s) in box on p.${g.page} (expected >= ${g.expectRows ?? 2})`);
    }
    (boxesByPage[g.page] ??= []).push(g.box);
    fields[`grids.${gname}`] = {
      op: "grid", page: g.page, box: g.box, label: g.label, cols: g.cols,
      ...(g.transpose ? { transpose: true } : {}),
      ...(g.props ? { props: g.props } : {}),
      ...(g.dropRows ? { dropRows: g.dropRows } : {}),
      ...(g.gapMin != null ? { gapMin: g.gapMin } : {}),
      ...(g.rowTol ? { rowTol: g.rowTol } : {}),
      ...(g.minCells ? { minCells: g.minCells } : {}),
      ...(g.headerBand ? { headerBand: g.headerBand } : {}),
      ...(g.rowBands ? { rowBands: g.rowBands } : {}),
    };
  }
}

/* -------------------------------------------- */
/*  Printed-table compilation (kind.vehicle,    */
/*  kind.merchandise, kind.merchandiseDemand)   */
/* -------------------------------------------- */

/**
 * kind.vehicle — a chapter table whose ROWS are the entities, not a definition
 * with a descriptive block.
 *
 * The equipment chapter prints every cart, chariot and howdah as one row of a
 * grid, so one register entry covers the whole table and the binding makes a
 * document per row. That is the opposite arrangement from a proficiency, and
 * it is why this kind gets its own compiler rather than a `locate` mode: there
 * is no run-in to anchor on and no prose block to bound — there is a heading, a
 * band of rows, and authored column spans.
 */
async function compileVehicleTable(doc, entry, _kindRow) {
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const cols = defColumns(pd);
  const want = entry.assists?.anchor ?? entry.anchor?.display ?? entry.name;
  // A table titled in body-size type (the merchandise tables) authors its
  // own floor; everything else keeps the heading floor.
  const minH = entry.assists?.headingMinH ?? HEADING_MIN_H;
  const head = pd.items
    .filter((it) => it.h >= minH && it.str.trim().startsWith(want))
    .sort((a, b) => a.y - b.y)[0];
  if (!head) throw new Error(`table heading "${want}" not found on p.${page}`);
  const col = colOf(head.x, cols);
  const fields = {
    name: {
      op: "expect", page,
      box: { x0: head.x - 4, x1: head.x + head.w + 4, y0: head.y - 6, y1: head.y + 6 },
      text: want,
    },
  };
  const boxes = {};
  await emitGrids(doc, entry.assists?.grids, fields, boxes);
  // A table that states its crew cells by position (`crewCells`, one record per
  // row in grid order) points only at the cells the shipped executor reads:
  // each record is proven against its row's crew cell here, so a span that does
  // not hold throws and the entry drops with a WARN.
  // A merchandise grid that prints a price column states its price cells the
  // same way (`priceCells`, one record per row of each grid it names).
  const priced = Object.entries(entry.assists?.grids ?? {}).filter(([, g]) => (g.cols ?? []).some((c) => PRICE_COLUMNS.includes(c.key))).map(([name]) => name);
  const missing = priced.filter((name) => !entry.priceCells?.[name]);
  if (missing.length) throw new Error(`priceCells: grid(s) ${missing.join(", ")} print a price column and state no price cells`);
  if (entry.crewCells || entry.priceCells) {
    const probe = { schema: "acks-cookbook/2", entries: { [entry.id]: { kind: entry.kind, name: entry.name, pages: entry.pages, fields } } };
    const read = (await executeEntry(doc, probe, { tables: {} }, entry.id, { skipOps: ["art"] })).fields.grids ?? {};
    if (entry.crewCells) {
      const grids = Object.values(read);
      if (grids.length !== 1) throw new Error(`crewCells: ${grids.length} grid(s) read, a table states its crew cells over one`);
      const problems = crewCellProblems(entry.crewCells.rows, (grids[0].rows ?? []).map((r) => crewCellText(r.cells?.crew)));
      if (problems.length) throw new Error(`crewCells: ${problems.join("; ")}`);
    }
    for (const [name, stated] of Object.entries(entry.priceCells ?? {})) {
      if (!read[name]) throw new Error(`priceCells: grid ${name} was not read`);
      const problems = priceCellProblems(stated.rows, (read[name].rows ?? []).map((r) => priceCellText(r.cells)));
      if (problems.length) throw new Error(`priceCells ${name}: ${problems.join("; ")}`);
    }
  }
  return {
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: entry.cite ?? citeFor(entry.book, page),
    pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}),
    ...(entry.icon ? { icon: entry.icon } : {}),
    ...(entry.crewCells ? { crewCells: entry.crewCells } : {}),
    ...(entry.priceCells ? { priceCells: entry.priceCells } : {}),
    fields,
    _col: col,
  };
}

/* -------------------------------------------- */
/*  Constant compilation                        */
/* -------------------------------------------- */

/**
 * kind.constant — one printed number a shipped procedure takes as an argument.
 *
 * Two instructions and no prose: an `expect` on a clause that carries no digit,
 * and an `int` read of the clause that carries the number. The compiler
 * validates both against the reference printing and emits GEOMETRY ONLY — the
 * number it read is deliberately not written anywhere, because shipping it is
 * the thing this kind exists to avoid.
 *
 * The anchor is what makes that safe: a printing that moves the text fails the
 * expect and the entry degrades to a stub, rather than reading an integer out
 * of whatever sentence now occupies the box.
 */
async function compileConstants(doc, entry, _kindRow) {
  const page = entry.assists?.value?.page ?? entry.pages[0];
  const pd = await pageItems(doc, page);
  const anchor = entry.assists?.expect;
  const value = entry.assists?.value;
  if (!anchor?.box || !value?.box) throw new Error(`missing anchor/value assist`);

  const anchorText = joinRuns(runsIn(pd, { box: anchor.box }));
  if (anchorText !== anchor.text) {
    throw new Error(`anchor box reads ${JSON.stringify(anchorText)}, register says ${JSON.stringify(anchor.text)}`);
  }
  // Confirm the value box resolves to an integer on THIS printing. The result
  // is asserted and discarded; only the box ships.
  const valueText = joinRuns(runsIn(pd, { box: value.box }));
  if (!/-?[\d,]+/.test(valueText)) {
    throw new Error(`value box reads no integer: ${JSON.stringify(valueText)}`);
  }

  return {
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: entry.cite ?? "",
    pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}),
    fields: {
      // The expect rides the `name` field on purpose: executeEntry gates the
      // entry's `ok` on that field alone, so a moved printing fails the whole
      // entry instead of quietly returning a number from the wrong sentence.
      name: { op: "expect", page: anchor.page ?? page, box: anchor.box, text: anchor.text },
      value: { op: "value", page, box: value.box, pattern: "int" },
    },
  };
}

/* -------------------------------------------- */
/*  Monster-template compilation                */
/* -------------------------------------------- */

/**
 * The figures a row states locators for, read from the entry's description at import.
 * @param {unknown} entry the register row
 * @param {unknown} fields the compiled entry's instructions, added to
 */
function placeValues(entry, fields) {
  const { values } = /** @type {{values?: object[]}} */ (entry);
  if (values?.length) Object.assign(/** @type {object} */ (fields), { values: { op: "effects", specs: values } });
}

/**
 * kind.monsterTemplate — the MM's table-statted creatures (dragon, cacodemon,
 * elemental) and modifier creatures (vampire thrall).
 *
 * The register entry's `template` block is CHEF-AUTHORED: grid geometry
 * (data-row band, label span, column spans + patterns — never values), axis
 * wiring, the places its menu's bands, names and costs stand at, and a
 * nameFormat. This compiler (a) validates each grid live against the reference
 * PDF and emits it as a v2 `grid` instruction, (b) claims the printed
 * "varies by …" stat column raw, (c) flows the DESCRIPTION across every listed
 * page — column by column, sections carried across pages from the run-in
 * headings, slugged with the same slugLabel the executor and binding use — and
 * (d) passes the axis/menu wiring through with its references checked.
 */
async function compileMonsterTemplate(doc, entry, kindRow, bookCtx) {
  const t = entry.template ?? {};
  const pages = entry.pages;
  const page = pages[0];
  const fields = {};
  const gridBoxesByPage = {};

  /* --- anchor / name --- */
  const pd0 = await pageItems(doc, page);
  const cols0 = detectColumns(pd0.items);
  const anchors0 = listHeadings(pd0).filter((a) => a.mode === "display");
  const anchor = anchors0.find((a) => a.text.toLowerCase().startsWith(entry.anchor.display.toLowerCase()));
  if (!anchor) throw new Error(`display anchor "${entry.anchor.display}" not found on p.${page}`);
  const colX = cols0[anchor.col];
  const nextX = cols0[anchor.col + 1];
  fields.name = {
    op: "expect", page,
    box: { x0: colX - 5, x1: nextX ? nextX - 6 : pd0.width, y0: anchor.y - 16, y1: anchor.y + 6 },
    text: entry.anchor.display,
  };

  /* --- authored grids, validated live --- */
  await emitGrids(doc, t.grids, fields, gridBoxesByPage);

  /* --- the printed "varies by …" stat column, claimed raw --- */
  const labelItems = pd0.items.filter((it) => it.h < HEADING_MIN_H && LABEL_RE.test(it.str.trim()));
  const byCol = new Map();
  for (const it of labelItems) {
    const c = colOf(it.x, cols0);
    byCol.set(c, [...(byCol.get(c) ?? []), it]);
  }
  const statColIdx = [...byCol.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  let statBox = null;
  if (statColIdx != null && byCol.get(statColIdx).length >= 8) {
    const labels = byCol.get(statColIdx).sort((a, b) => a.y - b.y);
    // Bounds from the AUTHORED prose columns when present: detectColumns sees
    // the value sub-column ("varies by …" starts at its own x) as a column of
    // its own and would cut the box mid-stat.
    const proseCols = t.prose?.[String(page)] ?? null;
    let x0, x1;
    if (proseCols) {
      const pi = proseCols.findLastIndex((c) => c <= labels[0].x + 2);
      // pi === -1: the stat block sits LEFT of every prose column (mirrored
      // pages print stats on the outer half) — span from the body's left edge
      // to the first prose column.
      x0 = pi !== -1 ? proseCols[pi] - 8 : 42;
      x1 = pi !== -1 ? (proseCols[pi + 1] ? proseCols[pi + 1] - 6 : pd0.width - 45) : proseCols[0] - 6;
    } else {
      x0 = cols0[statColIdx] - 5;
      x1 = cols0[statColIdx + 1] ? cols0[statColIdx + 1] - 6 : pd0.width - 45;
    }
    // Values trail below the last label (the divider mini-headings ride along —
    // this field is claimed for residue honesty, never bound).
    const colItems = pd0.items
      .filter((it) => it.h < HEADING_MIN_H && it.x >= x0 && it.x <= x1 && it.y > labels[0].y - 12)
      .sort((a, b) => a.y - b.y);
    let end = labels.at(-1).y + 3;
    for (const it of colItems) {
      if (it.y <= labels.at(-1).y) continue;
      if (it.y - end > 18) break;
      end = Math.max(end, it.y + 3);
    }
    // The "<Name> Primary Characteristics" divider prints just ABOVE the first
    // label — walk upward over divider-shaped lines only (never into prose).
    let top = labels[0].y - 12;
    const above = toLines(
      pd0.items.filter((it) => it.h < HEADING_MIN_H && it.x >= x0 && it.x <= x1 && it.y < labels[0].y - 2),
    ).sort((a, b) => b.y - a.y);
    for (const line of above) {
      if (top - line.y > 22) break;
      const text = line.items.map((i) => i.str).join("").replaceAll(/\s+/g, "").toLowerCase();
      if (!/(?:primary|secondary)characteristics$|encounters$/.test(text)) break;
      top = line.y - 3;
    }
    statBox = { x0, x1, y0: top, y1: end };
    // FIXED rows bind like any monster's (the same rows map + midpoint
    // bands); "varies by …" values simply fail their patterns at runtime and
    // surface only as _raw. Divider mini-headings drop via ordinals, exactly
    // as compileMonster does.
    const monsterRows = bookCtx?.kinds?.["kind.monster"]?.fields?.stats;
    if (monsterRows) {
      const dividerItems = new Set();
      const colItems = pd0.items
        .filter((it) => it.h < HEADING_MIN_H && it.x >= x0 && it.x <= x1 && it.y >= top && it.y <= end)
        .sort((a, b) => a.y - b.y);
      for (const line of toLines(colItems)) {
        const lineText = line.items.map((i) => i.str).join("").replaceAll(/\s+/g, "").toLowerCase();
        if (/(?:secondarycharacteristics|primarycharacteristics|encounters)$/.test(lineText) && !lineText.includes(":")) {
          for (const it of line.items) dividerItems.add(it);
        }
      }
      labels.forEach((label, i) => {
        const labelText = label.str.trim();
        const rowName = labelText.slice(0, -1);
        const prevY = i > 0 ? labels[i - 1].y : label.y - 12;
        const y0 = (prevY + label.y) / 2;
        const y1 = i + 1 < labels.length ? (label.y + labels[i + 1].y) / 2 : end;
        const base = { op: "value", page, box: { x0, x1, y0, y1 }, dropText: labelText };
        if (rowName.startsWith(monsterRows.speedRows.prefix)) {
          const kind2 = /\(([^)]+)\)/.exec(rowName)?.[1] ?? "land";
          fields[`stats.speed${cap(camel(kind2))}`] = withFixes({ ...base, pattern: monsterRows.speedRows.pattern }, pd0, dividerItems);
          return;
        }
        const row = monsterRows.rows[rowName];
        if (row) {
          fields[`stats.${row.field}`] = withFixes({
            ...base,
            pattern: row.pattern,
            ...(row.table ? { table: row.table } : {}),
            ...(row.parenTable ? { parenTable: row.parenTable } : {}),
            ...(row.stripRoll ? { stripRoll: true } : {}),
          }, pd0, dividerItems);
        } else {
          fields[`stats._raw.${camel(rowName)}`] = withFixes({ ...base, pattern: "raw" }, pd0, dividerItems);
        }
      });
      // The divider band ABOVE the first label stays claimed.
      fields.statsPrinted = { op: "value", page, pattern: "raw", box: { x0, x1, y0: top, y1: labels[0].y - 6 } };
    } else {
      fields.statsPrinted = { op: "value", page, pattern: "raw", box: statBox };
    }
  }

  /* --- description: every page, column by column, sections flowed --- */
  const inAnyBox = (it, boxes) => boxes.some((b) => it.x >= b.x0 && it.x <= b.x1 && it.y >= b.y0 && it.y <= b.y1);
  const paras = [];
  let current = "overview";
  const sectionSlugs = new Set(["overview"]);
  for (const p of pages) {
    const pd = p === page ? pd0 : await pageItems(doc, p);
    // detectColumns is tuned for the two-column monster spreads and misfires
    // on table-heavy template pages (p.325 reads a table's value column as a
    // prose column and shears every line at it) — an authored per-page
    // override (template.prose[page] = [x…]) wins when present.
    const cols = t.prose?.[String(p)] ?? detectColumns(pd.items);
    const excluded = [...(gridBoxesByPage[p] ?? []), ...(p === page && statBox ? [statBox] : [])];
    const body = pd.items.filter(
      (it) =>
        it.h < HEADING_MIN_H
        && it.y > 50 && it.x >= 45 && it.x <= pd.width - 45
        && !inAnyBox(it, excluded),
    );
    // Run-in section headings, per AUTHORED column (listHeadings would
    // re-detect its own columns, and a page-wide line spans columns so the
    // right column's run-ins are never line-leading globally). Menu pages hang
    // their ability run-ins right of a die-band column — template.runinX[page]
    // adds those anchor x's for detection without making them paragraph
    // columns. A run-in may SPLIT across runs ("Horrific" + "Stench:"), so
    // accumulate a line's leading runs until one closes with the colon.
    const runinAnchors = [...cols, ...(t.runinX?.[String(p)] ?? [])];
    const runinRe = /^[A-Z][^:]{1,42}:$/;
    for (const [ci, cx] of cols.entries()) {
      const colX0 = cx - 5;
      const colX1 = cols[ci + 1] ? cols[ci + 1] - 6 : pd.width - 45;
      const colItems = body.filter((it) => colOf(it.x, cols) === ci);
      if (!colItems.length) continue;
      const colLines = toLines(colItems);
      const boxes = paragraphBoxes(colLines, colX0, colX1);
      const colRunins = [];
      for (const line of colLines) {
        // A one-line menu ability shares its line with the die band
        // ("05 Berserk (##): …") — skip one leading band-shaped run.
        let items = line.items;
        if (items.length > 1 && /^\d+(?:\s*[–-]\s*\d+)?$/.test(items[0].str.trim())) items = items.slice(1);
        const first = items[0];
        if (!first || runinAnchors.every((c) => !(Math.abs(first.x - c) < 15))) continue;
        let acc = "";
        for (const it of items.slice(0, 3)) {
          // The closing colon may OPEN the next run (a run that starts with the
          // colon, JJ p143, MM p108) — that colon ends the run-in; the rest of
          // the run is body text.
          if (acc && it.str.startsWith(":")) {
            const t2 = `${acc.trim().replaceAll(/\s+/g, " ")}:`;
            if (runinRe.test(t2)) colRunins.push({ text: t2, y: first.y });
            break;
          }
          acc += (acc ? " " : "") + it.str;
          const t2 = acc.trim().replaceAll(/\s+/g, " ");
          if (t2.endsWith(":")) {
            if (runinRe.test(t2)) colRunins.push({ text: t2, y: first.y });
            break;
          }
          if (t2.length > 44) break;
        }
      }
      colRunins.sort((a, b) => a.y - b.y);
      // Tight-leading pages (the ability menus) fuse a whole column into ONE
      // paragraph, so an interior run-in would never head a para and its
      // section would be lost — split every box at the run-ins inside it.
      const split = [];
      for (const b of boxes.sort((a, c) => a.box.y0 - c.box.y0)) {
        const inside = colRunins.filter((r) => r.y > b.box.y0 + 8 && r.y < b.box.y1 - 2);
        let top = b.box.y0;
        for (const r of inside) {
          split.push({ box: { ...b.box, y0: top, y1: r.y - 4 } });
          top = r.y - 4;
        }
        split.push({ box: { ...b.box, y0: top, y1: b.box.y1 } });
      }
      for (const b of split) {
        const above = [...colRunins].reverse().find((r) => r.y <= b.box.y0 + 8);
        if (above) {
          current = slugLabel(above.text);
          sectionSlugs.add(current);
        }
        paras.push(withFixes({ ...b, page: p, section: current }, pd));
      }
    }
  }
  fields.description = { op: "text", page, paras };
  // The figures of its menu rows and options, located as a creature's own are.
  placeValues(entry, fields);

  /* --- art (per the monster kind's criteria) --- */
  if (!entry.assists?.noArt) {
    fields.art = { op: "art", page, select: { minW: 200, minH: 200, maxW: 1500, maxRatio: 3 } };
  }

  /* --- template wiring passthrough, references checked --- */
  const gridNames = new Set(Object.keys(t.grids ?? {}));
  for (const axis of t.axes ?? []) {
    for (const g of axis.grids ?? []) {
      if (!gridNames.has(g)) throw new Error(`axis "${axis.key}" references unknown grid "${g}"`);
    }
  }
  for (const cell of t.cells ?? []) {
    if (cell.grid && !gridNames.has(cell.grid)) throw new Error(`cells block references unknown grid "${cell.grid}"`);
  }
  for (const row of t.menu?.rows ?? []) {
    if (row.section && !sectionSlugs.has(row.section)) {
      warn(`${entry.id}: menu row "${row.section}" not among description sections`);
    }
  }
  const wings = /** @type {unknown} */ (t.wings);
  const parts = /** @type {unknown} */ (t.parts);
  const template = {
    ...(t.nameFormat ? { nameFormat: t.nameFormat } : {}),
    ...(t.axes ? { axes: t.axes } : {}),
    ...(t.cells ? { cells: t.cells } : {}),
    ...(t.menu ? { menu: t.menu } : {}),
    ...(wings ? { wings } : {}),
    ...(parts ? { parts } : {}),
    ...(t.casterShare ? { casterShare: /** @type {unknown} */ (t.casterShare) } : {}),
  };
  if (wings || parts) {
    const { description } = await stagedFields(doc, { ...entry, pages }, { description: fields.description }, bookCtx?.registers);
    if (wings) proveWings(wings, descriptionText(description ?? []));
    if (parts) proveParts(parts, description ?? []);
  }

  /* --- residue triage on every touched page (compileMonster's rule) --- */
  const skips = {};
  for (const p of pages) {
    const pd = p === page ? pd0 : await pageItems(doc, p);
    const claimed = new Set();
    for (const instr of Object.values(fields)) {
      if (instr.op === "text") {
        for (const para of instr.paras) {
          if ((para.page ?? instr.page) !== p) continue;
          for (const r of runsIn(pd, para)) claimed.add(r);
        }
      } else if (instr.page === p && (instr.box || instr.boxes)) {
        for (const r of runsIn(pd, instr)) claimed.add(r);
      }
    }
    const residual = pd.items.filter((it) => it.h < HEADING_MIN_H && !claimed.has(it));
    const boxes = [];
    if (residual.some((it) => it.x < 45)) boxes.push({ x0: 0, x1: 45, y0: 0, y1: pd.height, reason: "margin-furniture" });
    if (residual.some((it) => it.x > pd.width - 45)) boxes.push({ x0: pd.width - 45, x1: pd.width, y0: 0, y1: pd.height, reason: "margin-furniture" });
    if (residual.some((it) => it.y < 50)) boxes.push({ x0: 0, x1: pd.width, y0: 0, y1: 50, reason: "running-head" });
    const leftover = dropCaptionLines(residual.filter((it) => !inAnyBox(it, boxes)), claimedBoxesOn(fields, p));
    if (leftover.length) {
      warn(`${entry.id}: ${leftover.length} unclaimed body item(s) on p.${p} e.g. ${leftover.slice(0, 3).map((i) => JSON.stringify(i.str.slice(0, 24))).join(" ")}`);
    }
    if (boxes.length) skips[p] = boxes;
  }

  const statCells = await provedStatCells(doc, entry, fields, bookCtx?.registers);
  return {
    kind: entry.kind,
    name: entry.name,
    cite: citeFor(entry.book, page),
    pages,
    fields,
    ...(statCells ? { statCells } : {}),
    ...(Object.keys(template).length ? { template } : {}),
    ...(Object.keys(skips).length ? { _skips: skips } : {}),
  };
}

/* -------------------------------------------- */
/*  Adventure (AX-line) compilation             */
/* -------------------------------------------- */

// AX books print 10pt body (RR/JJ are 9), 12pt entry keys, 14pt section heads.
export const AX_BODY_MAX_H = 10.6;
const AX_HEAD_MIN_H = 11.5;
const AX_TOP_BAND = 60; // running heads sit at ~y40
// Folios print at ~y757 on a 792pt page — 35pt up, above extract.mjs's 32pt
// footer filter — so they reach the item list and must be skipped here.
const AX_FOOT_Y = 750;
/**
 * Page bands for an AX book the defaults above misplace: `topBand` (running
 * heads sit above it), `footY` (folios sit below it), `headX0` (the left
 * margin a heading may hang to), `headMinH` (the smallest heading that stops
 * a flow), `asideH` (the type size, low and high, of the sidebars and tables
 * set into the prose, which no room's prose reads), `rightEdge` (the last
 * column's right margin from the page's edge), `columns` (the column starts
 * of the book's even and odd pages, where detection misreads a page a map is
 * set into), `paraGap` (the line gap, in points, that opens a paragraph
 * or ends a stat block), `stopFace` (`"anchor"`: a line no larger than
 * body type ends a flow only in its entry's own heading face, see
 * `axStopLine`) and `keyFace` (`"body"`: a run-in key's number is a run of
 * its own in the body face, with its title set in a separate run of another
 * face after it, see `axKeyLines`), `inlineHeads` (`true`: a run of
 * heading height with body-size text set against it on its baseline is a
 * face change inside a sentence, never a heading, see `axHeadingLines`),
 * `hang` (how far left of its column's start a flow's box reaches, default
 * `AX_HANG`: a book that hangs nothing there gives less, so the box stays
 * clear of the hyphen the column before it breaks its lines at) and
 * `splitLabels` (`true`: a quick-stat label may be set across several runs, a
 * name in quotes or a count apart, and run to 60 characters, see
 * `axStatLabelRuns`).
 *
 * This table holds the rows that landed before a book had a folder. A book's
 * own row is `axBands` in its `scripts/importer/books/<id>/` contribution,
 * read through the manifest by `bandsOf`; a book has one home for its row.
 *
 * AX1 sets 10pt prose from y43 to y756 under a running head at y25, in two
 * columns mirrored across the spread, out to 22pt from the edge, on a 12pt
 * pitch with 17–19pt between paragraphs; it hangs headings at x28, sets its
 * sidebars and tables at 9pt under 12pt heads and its keyed sections at 14pt.
 * A book listed here has its bands on every page the compiler reads
 * (`useAxBands`).
 *
 * The community book `cat` sets body type down to y752 above a folio the
 * page reader's footer filter already drops, so only its foot differs from
 * the defaults: at AX_FOOT_Y an item's last line is read as a folio.
 *
 * The ACKS I supplement `le` sets 10pt prose from y48 to y756 under an 8pt
 * running head at y25, hangs its headings at x28 on odd pages, and ends a line
 * with a hyphen as far right as x580 on even ones, which the default right
 * edge of 40 cuts along with the word the hyphen splits. Its top
 * band sits above the first body line (a heading at y48 is below it, where the
 * default 60 would take it for a running head and let one listing's flow run
 * on into the next) and its foot below the last (its folios are dropped by the
 * page reader's footer profile). Its two columns start at x30 and x310 on odd
 * pages and x40 and x320 on even ones; detection reads a page's table cells as
 * a third column, and a page with art in one column as one, so the grid is
 * declared. It sets quick-stat labels across type too, and runs a stat line on
 * past its column's foot or a sidebar, so its row says `splitLabels` and
 * `statFlows`.
 *
 * The adventure `ax4` sets its keys as a body-face number run followed by a
 * bold title run, so its row says `keyFace`. Its body lines are 12 points
 * apart and a paragraph opens at 18, which the default reads as 19, so its row
 * sets `paraGap`; it sets some quick-stat labels across type, as `ax1` does, so
 * both say `splitLabels`.
 *
 * The adventure `ax6` sets its pages in two columns that start at x54 and x324
 * on even pages and x36 and x306 on odd ones, and sets a title or a
 * cross-reference's small capitals at heading height inside a sentence, so its
 * row declares the grid and `inlineHeads`. Its body lines are 12 or 14 points
 * apart and a paragraph opens at 18, which the default of 1.6 times the
 * flow's median line gap reads as 19 or 22, so its row sets `paraGap`.
 */
const AX_BOOK_BANDS = Object.freeze({
  ax1: Object.freeze({
    splitLabels: true, topBand: 35, footY: 765, headX0: 20, headMinH: 13, asideH: Object.freeze([8.5, 9.5]), rightEdge: 22, paraGap: 15,
    columns: Object.freeze({ even: Object.freeze([30, 310]), odd: Object.freeze([40, 320]) }),
  }),
  ax4: Object.freeze({ keyFace: "body", paraGap: 16, splitLabels: true }),
  ax6: Object.freeze({
    inlineHeads: true, paraGap: 16,
    columns: Object.freeze({ even: Object.freeze([54, 324]), odd: Object.freeze([36, 306]) }),
  }),
  cat: Object.freeze({ footY: 760 }),
  le: Object.freeze({
    splitLabels: true, statFlows: true, topBand: 40, footY: 765, headX0: 20, rightEdge: 22,
    columns: Object.freeze({ even: Object.freeze([40, 320]), odd: Object.freeze([30, 310]) }),
  }),
});
// A book's declared typography (`bodyTop`, `paraGap` in the registry) answers
// where its bands say nothing: the measures are the page's, whichever reader
// asks, and a community book declares them there rather than in a band row.
const axTop = (pd) => pd?.axBands?.topBand ?? pd?.typography?.bodyTop ?? AX_TOP_BAND;
const axParaGap = (pd) => pd?.axBands?.paraGap ?? pd?.typography?.paraGap;
const axFoot = (pd) => pd?.axBands?.footY ?? AX_FOOT_Y;
const axRight = (pd) => pd.width - (pd.axBands?.rightEdge ?? 40);
/** Whether a run is body type a room's prose can read: body-size, and not set in the book's aside band. */
const axBody = (pd, it) => {
  if (it.h > AX_BODY_MAX_H) return pd?.axInline?.has(it) === true;
  const aside = pd?.axBands?.asideH;
  return !aside || it.h < aside[0] || it.h > aside[1];
};

/** The values `stopFace` takes. */
const AX_STOP_FACES = new Set(["anchor"]);

/** The values `keyFace` takes. */
const AX_KEY_FACES = new Set(["body"]);

/**
 * A book's AX page bands: its row in `AX_BOOK_BANDS`, else the `axBands` its
 * folder contributes through the manifest (`books`, default `BOOK_CODE`), else
 * undefined. A book with both throws, since a row has one owner, and so does a
 * row naming a `stopFace` or a `keyFace` no flow knows, or an `inlineHeads`
 * that is not a boolean.
 */
export function bandsOf(bookId, books = BOOK_CODE) {
  const landed = AX_BOOK_BANDS[bookId];
  const declared = books?.[bookId]?.axBands;
  if (landed && declared) throw new Error(`book ${bookId}: page bands are declared in AX_BOOK_BANDS and in the book's folder`);
  const bands = landed ?? declared;
  if (bands?.stopFace != null && !AX_STOP_FACES.has(bands.stopFace)) {
    throw new Error(`book ${bookId}: unknown stopFace ${JSON.stringify(bands.stopFace)}`);
  }
  if (bands?.keyFace != null && !AX_KEY_FACES.has(bands.keyFace)) {
    throw new Error(`book ${bookId}: unknown keyFace ${JSON.stringify(bands.keyFace)}`);
  }
  if (bands?.inlineHeads != null && typeof bands.inlineHeads !== "boolean") {
    throw new Error(`book ${bookId}: inlineHeads is true or false, not ${JSON.stringify(bands.inlineHeads)}`);
  }
  if (bands?.splitLabels != null && typeof bands.splitLabels !== "boolean") {
    throw new Error(`book ${bookId}: splitLabels is true or false, not ${JSON.stringify(bands.splitLabels)}`);
  }
  return bands;
}

/** Mark an opened book with its AX page bands, where `bandsOf` finds a row. */
export function useAxBands(doc, bookId) {
  const bands = bandsOf(bookId);
  if (bands) doc.axBands = bands;
  return doc;
}

/** A page's items, carrying its book's AX bands, and its number for them, when the book has them. */
async function pageItems(doc, page) {
  const pd = await extractPageItems(doc, page);
  if (doc?.axBands && pd && !pd.axBands) Object.assign(pd, { axBands: doc.axBands, axPage: page });
  if (pd?.axBands?.inlineHeads && !pd.axInline) pd.axInline = axInlineHeads(pd);
  return pd;
}
export { pageItems as axPageItems };
// AX2's inline paragraph icons render as literal [TAG] text runs; each starts
// a section that persists until the next tag (the MM run-in model). AX3 has
// none. Observed vocabulary, from a whole-book scan:
const AX_ICON_SECTIONS = {
  MONSTER: "monster", LORE: "lore", LOOT: "loot", GRAVES: "graves",
  TRICK: "trick", TRAP: "trap", NOISE: "noise",
};
// A tag run may carry SEVERAL tags ("[MONSTER] [GRAVES]"); the run is all-tag
// either way, and the first tag names the section.
const AX_TAG_RE = /^(?:\[[A-Z][A-Z /&-]{1,20}\]\s*)+$/;
const AX_FIRST_TAG = /\[([A-Z][A-Z /&-]{1,20})\]/;
// Keys hang their headings ~9pt left of the body column edge; classify a
// heading's column with that tolerance, and widen body boxes to cover the
// hanging icon-tag runs.
const AX_HANG = 12;
/** How far a box stands over and under the baselines it spans. */
const AX_LINE_LIFT = 3;
/** How far over a heading's baseline the text above it ends. */
const AX_HEAD_LIFT = 4;
// Die-cell shapes: "7", "3-4", and the comma group "6,7,16" (one result row
// serving several rolls — the rumor-truth tables).
const AX_DIE_RE = /^\d+(?:\s*[-–]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-–]\s*\d+)?)*$/;
// A die the printer fused with the first run of its cell: the die, then the
// space before the text ("15 The members…" -> "15", 3 characters to strip).
const AX_DIE_FUSED = /^(\s*\d+(?:\s*[-–]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-–]\s*\d+)?)*)\s+(?=\S)/;
// A die cell that bounds its row on one side only ("1 or less", "12 or more", "1-", "12+"):
// the whole run is the die, read as its number, so its words never open the
// row's text the way a fused die's do. The side it leaves open (`less` is
// below the number, `more` above it) rides the row's paragraph as `open`.
const AX_DIE_OPEN = /^(?<die>\d+)(?:\s+or\s+(?:less|(?<over>more))|\s*(?:[-–]|(?<plus>\+)))$/i;
const axColOf = (x, cols) => colOf(x + AX_HANG, cols);

const collapse = (s) => s.replaceAll(/\s+/g, " ").trim();
// Mirror of the executor's expect fold (NFKD + strip marks + alnum): anchor
// FINDING must agree with runtime anchor CHECKING or a compiled entry stubs.
const axFold = (s) => s.normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase().replaceAll(/[^a-z0-9]/g, "");

/**
 * A y-line of heading-height runs split into the segments that read as one
 * heading each: a gap wider than 30 points, or one that crosses the page's
 * midline, starts another, as two columns print headings at one y.
 */
function axHeadSegments(ln, mid) {
  const items = [...ln.items].sort((a, b) => a.x - b.x);
  const segs = [[items[0]]];
  for (let i = 1; i < items.length; i++) {
    const prevEnd = items[i - 1].x + (items[i - 1].w ?? 0);
    const gap = items[i].x - prevEnd;
    if (gap > 30 || (gap > 8 && prevEnd < mid && items[i].x >= mid - 6)) segs.push([]);
    segs.at(-1).push(items[i]);
  }
  return segs;
}

/**
 * The runs of heading height on a page of a book whose bands say
 * `inlineHeads` that have body-size text set against them on their baseline,
 * within a word space either side: a title or a cross-reference's capitals
 * inside a sentence. They are body text, and never a heading.
 */
function axInlineHeads(pd) {
  const out = new Set();
  const heads = pd.items.filter((it) => it.h > AX_BODY_MAX_H && it.str.trim() && it.y > axTop(pd) && it.y < axFoot(pd));
  for (const ln of toLines(heads)) {
    for (const seg of axHeadSegments(ln, pd.width / 2)) {
      const x0 = Math.min(...seg.map((i) => i.x));
      const x1 = Math.max(...seg.map((i) => i.x + (i.w ?? 0)));
      const beside = pd.items.some(
        (i) => i.h <= AX_BODY_MAX_H && i.str.trim() && Math.abs(i.y - ln.y) < 2
          && ((i.x + (i.w ?? 0) <= x0 + 3 && i.x + (i.w ?? 0) >= x0 - 6) || (i.x >= x1 - 3 && i.x <= x1 + 6)),
      );
      if (beside) seg.forEach((i) => out.add(i));
    }
  }
  return out;
}

/**
 * Heading LINES (runs of heading height clustered by y), with joined text.
 * AX3 prints heading-size chapter banners down the outer margins; they are
 * furniture, not headings, so the margin bands are excluded here. `geom` is a
 * row's `assists.headingLines`, for a book whose headings the defaults miss:
 * `minH` (the smallest run height that is a heading, default the book's
 * `headMinH`, else AX_HEAD_MIN_H), `caps` (a heading reads as capitals, for
 * body-size small-caps headings; a quick-stat line is never one), `topY` (the band of running heads, default
 * the page's top band - 5) and `x0` (the left margin, default the book's
 * `headX0`, else 30). A book whose bands say `inlineHeads` drops a segment
 * with body-size text on its baseline within a word space of it, on either
 * side: a face change inside a sentence.
 */
function axHeadingLines(pd, geom = {}) {
  const minH = geom.minH ?? pd.axBands?.headMinH ?? AX_HEAD_MIN_H;
  const topY = geom.topY ?? axTop(pd) - 5;
  const leftX = geom.x0 ?? pd.axBands?.headX0 ?? 30;
  // y > 55: running heads print at y~40 in heading type and MUST NOT anchor or
  // stop anything. x-bands drop the AX3 margin banners (x~22 / x~590); real
  // hanging headings start at x~33.8.
  const heads = pd.items.filter(
    (it) => it.h >= minH && it.y > topY && it.y < axFoot(pd) && it.x >= leftX && it.x <= pd.width - 30,
  );
  // Two columns often print headings at the SAME y ("12U." beside "14U."); a
  // y-cluster alone would merge them into one phantom line, so split each
  // y-line on x-gaps wider than a word space, and on any gap that crosses the
  // page's midline: two keyed headings meet across a 20pt gutter.
  const mid = pd.width / 2;
  const out = [];
  for (const ln of toLines(heads)) {
    for (const seg of axHeadSegments(ln, mid)) {
      const text = collapse(seg.map((i) => i.str).join(" "));
      if (geom.caps && (AX_STAT_FIGURE.test(text) || !readsAsCapitals(text))) continue;
      if (seg.some((i) => pd.axInline?.has(i))) continue;
      out.push({
        y: ln.y,
        x0: Math.min(...seg.map((i) => i.x)),
        x1: Math.max(...seg.map((i) => i.x + (i.w ?? 0))),
        text,
        items: seg,
      });
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x0 - b.x0);
}

/** The opening figures of a stat clause (movement, armor class, hit dice, hit points). */
const AX_STAT_CLAUSE = /\b(?:MV|AC|HD|hp)\s*-?\d/;

/** Any labelled figure of a quick-stat line, so that its continuation lines (damage, morale, experience) are met as well as its first: a line that holds one is set in the abbreviations' capitals and is never a heading. */
const AX_STAT_FIGURE = /(?:\b(?:MV|AC|HD|hp|Dmg|ML|XP)|#AT)\s*[-+]?\d/;

/**
 * Whether a line reads as a capitals heading: four letters or more, capitals
 * two fifths of them at least, and no lowercase run past four letters. Small
 * capitals extract as a scatter of case ("O cu L u S"), so a capitals heading
 * is told by its lowercase being fragments, never words.
 */
function readsAsCapitals(text) {
  const letters = text.replaceAll(/\P{L}/gu, "");
  if (letters.length < 4) return false;
  if (letters.replaceAll(/\P{Lu}/gu, "").length < letters.length * 0.4) return false;
  return !/\p{Ll}{5,}/u.test(text);
}

/** Whether a title's case carries nothing: `caseCarriesNothing`, or a title set in capitals with a few small capitals among them ("TOmb OF THE"), which that test takes for a natural case. A title of three fifths capitals qualifies, and a natural title never is. */
function axSetInCapitals(text) {
  if (caseCarriesNothing(text)) return true;
  const letters = text.replaceAll(/\P{L}/gu, "");
  return readsAsCapitals(text) && letters.replaceAll(/\P{Lu}/gu, "").length >= letters.length * 0.6;
}

// A line-break hyphen set as a run of its own. AX3 hangs them in the gutter, a
// run apart from the word they break.
const AX_LONE_HYPHEN = /^[-‐‑]\s*$/u;

/**
 * Column starts for an AX page: assists win, else the book's grid for the
 * page's side of the spread, else detection, else full width.
 *
 * Hanging hyphens take no part in the detection. They all start at one x — the
 * column's right edge — so on a page that breaks many words they outvote a real
 * column in the line-start histogram, and the phantom column they found ended
 * the prose box short of them: the hyphen went unclaimed and the word it broke
 * was joined with a space.
 */
export function axColumns(pd, assists = {}) {
  if (assists.columns) return assists.columns;
  if (assists.fullWidth) {
    const body = pd.items.filter((it) => axBody(pd, it) && it.y > axTop(pd) && it.y < axFoot(pd));
    return [body.length ? Math.min(...body.map((i) => i.x)) : 50];
  }
  const grid = pd.axBands?.columns;
  if (grid && pd.axPage != null) return [...grid[pd.axPage % 2 ? "odd" : "even"]];
  const cols = detectColumns(pd.items.filter((it) => !AX_LONE_HYPHEN.test(it.str)));
  return cols.length ? cols : [50];
}

/** Locate an entry's heading line, absorbing wrapped continuation lines. */
function axAnchor(pd, cols, entry, assists) {
  const lines = axHeadingLines(pd, assists?.headingLines);
  let line = null;
  let matched = null;
  const number = entry.anchor?.number;
  if (number != null) {
    // A keyed heading is found by the key number it opens with, compared whole:
    // "3." must not find "30.", nor "36." find "36U.". The row ships no word of
    // the heading, so there is no `matched` label to hand on either.
    line = lines.find((l) => opensWithNumber(l.text, number));
    if (!line) throw new Error(`heading numbered "${number}" not found on p.${entry.pages[0]}`);
  } else {
    const want = collapse(assists.anchor ?? entry.anchor?.display ?? entry.name);
    // Progressive word-prefix match, like definition display anchors: the PDF may
    // break the heading oddly or drop trailing words to a second line.
    const words = want.split(" ");
    const candidates = [want];
    for (let i = words.length - 1; i >= 1; i--) candidates.push(words.slice(0, i).join(" "));
    matched = want;
    for (const c of candidates) {
      line = lines.find((l) => axFold(l.text).startsWith(axFold(c)));
      if (line) {
        matched = c;
        break;
      }
    }
    if (!line) throw new Error(`heading "${want}" not found on p.${entry.pages[0]}`);
  }
  return { ...axAnchorFrom(pd, cols, line, lines, assists?.headingWrap), matched };
}

/**
 * A heading line as an anchor: its column, and the lines set under it that
 * belong to it. A line of the heading follows the one above within 22 points.
 * A row whose title steps further, as one set in 28pt type does, gives the
 * step as `wrapGap` (its `assists.headingWrap`), and then only a line of the
 * title's own size joins it: the section heading set under such a title stands
 * as near as its second line.
 */
function axAnchorFrom(pd, cols, line, lines = axHeadingLines(pd), wrapGap) {
  const col = axColOf(line.x0, cols);
  const size = (l) => Math.max(...l.items.map((i) => i.h));
  const joins = (l, endY) => (wrapGap == null ? l.y - endY <= 22 : l.y - endY <= wrapGap && Math.abs(size(l) - size(line)) <= 1);
  // Absorb a wrapped second heading line directly below (AX3 sets long keys on
  // two 12pt lines).
  let endY = line.y;
  let x0 = line.x0;
  let x1 = line.x1;
  for (const l of lines.filter((l) => axColOf(l.x0, cols) === col && l.y > line.y + 2).sort((a, b) => a.y - b.y)) {
    if (joins(l, endY) && !/^[A-Z]?\d+[A-Za-z]?\./.test(l.text)) {
      endY = l.y;
      // A centred title's second line can start left of its first.
      if (wrapGap != null) x0 = Math.min(x0, l.x0);
      x1 = Math.max(x1, l.x1);
    } else break;
  }
  // Absorb a "(3000 BE)" date suffix set as its own BODY-size line below the
  // heading (AX2 sets it beside the heading when it fits, below when not).
  const dateLine = toLines(
    pd.items.filter(
      (it) => axBody(pd, it) && axColOf(it.x, cols) === col && it.y > endY + 2 && it.y < endY + 20,
    ),
  )[0];
  if (dateLine) {
    const txt = collapse(dateLine.items.map((i) => i.str).join(" "));
    if (/^\([^)]{1,24}\)$/.test(txt)) endY = dateLine.y;
  }
  return { line, col, endY, x0, x1 };
}

/** The font aliases an anchor line's runs are set in: the face `axStopLine` compares by. */
const axFaceOf = (line) => new Set((line?.items ?? []).map((it) => it.alias).filter(Boolean));

/**
 * The heading line that ends a flow in column `col` below `fromY`: the first
 * `axHeadingLines` line there, or, where `stopFace` is selected (the page's
 * band row, or the row's `assists.headingLines.stopFace`), the first one that
 * is larger than body type or shares a font alias with `face`, the aliases of
 * the entry's own anchor line. A book that sets other type at its headings'
 * size (lore, quotations, tables) stops a flow only at a line in the
 * headings' own face; larger type stops it in any face. An alias is the name
 * one document's font resource has in one read, so it is compared and never
 * declared. A selected option with no face throws, and so does an unknown
 * value, rather than fall back to the size stop.
 */
export function axStopLine(pd, { cols, col, fromY, geom = {}, face } = {}) {
  const mode = geom?.stopFace ?? pd.axBands?.stopFace;
  if (mode != null && !AX_STOP_FACES.has(mode)) throw new Error(`unknown stopFace ${JSON.stringify(mode)}`);
  const below = axHeadingLines(pd, geom)
    .filter((l) => axColOf(l.x0, cols) === col && l.y > fromY + 2)
    .sort((a, b) => a.y - b.y);
  if (mode == null) return below[0];
  const own = new Set(face);
  if (!own.size) throw new Error("stopFace is selected and the flow was handed no anchor face");
  return below.find((l) => Math.max(...l.items.map((it) => it.h)) > AX_BODY_MAX_H || l.items.some((it) => own.has(it.alias)));
}

/**
 * Collect an entry's body as reading-order segments: down the anchor column,
 * across remaining columns, over the page onto the next — until a heading line
 * stops it. Pages are re-examined independently (AX2 mixes full-width and
 * columnar layouts page by page). `exclude` drops items (an NPC's statline
 * cluster, claimed by its own instruction). `start.face` is the anchor line's
 * font aliases (`axFaceOf`), which a flow under `stopFace` compares by. A row's
 * `assists.rightEdge` sets the last column's right margin from the page's
 * edge, where a line breaks with a hyphen set past the book's.
 * @returns {Promise<Seg[]>}
 */
async function axFlow(doc, entry, assists, start, exclude = new Set(), opts = {}) {
  const maxPage = Math.max(...entry.pages);
  const segs = [];
  let page = start.page;
  let pd = start.pd;
  let cols = start.cols;
  let col = start.col;
  let fromY = start.endY + 2;
  // Two stops a heading does not give, both register-driven. Residents stack
  // run-in after run-in with no display heading between them, so a SIBLING's
  // name line ends this entry's flow exactly like a heading would: `opts.stops`
  // are those lines where the siblings' own anchors found them, so no word of a
  // name is compared here. A run-in that opens a section of the same passage is
  // a `stopKeys` key of the whole line's folded letters, as the flow sees it.
  const stops = opts.stops ?? [];
  const stopKeys = new Set((opts.stopKeys ?? []).map(String).filter(Boolean));
  // A box the flow must not read: a table another entry owns, set at the top
  // of the column this entry's prose continues in. A column advance restarts
  // at the top band, so without the box the table's cells read as the prose
  // that resumes beneath them. Items in it are dropped the way an excluded
  // statline cluster is; each box names its own page.
  const boxedOut = (it) => excludedOn(assists, page)(it);
  const siblingStop = (colX0, colX1, yMin) => {
    // A name line hangs left of the body it heads — further than the column
    // edge, where the sibling needed columns of its own to be found — so it is
    // the column's whose START it stands nearest, not the one whose range
    // happens to hold its first run.
    const nearest = (x) => cols.reduce((best, c, i) => (Math.abs(c - x) < Math.abs(cols[best] - x) ? i : best), 0);
    const placed = stops
      .filter((s) => s.page === page && s.y > yMin && s.y < axFoot(pd) && nearest(s.x0) === col)
      .map((s) => s.y);
    const keyed = [];
    if (stopKeys.size) {
      const colItems = pd.items.filter(
        (it) => axBody(pd, it) && it.x >= colX0 && it.x <= colX1 && it.y > yMin && it.y < axFoot(pd),
      );
      const hit = toLines(colItems).find((ln) =>
        stopKeys.has(printKey([...ln.items].sort((p, q) => p.x - q.x).map((i) => i.str).join(""))),
      );
      if (hit) keyed.push(hit.y);
    }
    return placed.length || keyed.length ? Math.min(...placed, ...keyed) : null;
  };
  for (let guard = 0; guard < 24; guard++) {
    const hang = pd.axBands?.hang ?? AX_HANG;
    const x0 = cols[col] - hang - 2;
    // On a book's fixed grid a column reaches to where the next one starts, so
    // a line's last run set past the measure belongs to the line it ends.
    const x1 = cols[col + 1] ? cols[col + 1] - hang - (pd.axBands?.columns ? 2.01 : 3) : assists.rightEdge != null ? pd.width - assists.rightEdge : axRight(pd);
    const stopHead = axStopLine(pd, { cols, col, fromY, geom: assists.headingLines, face: start.face });
    const sibY = siblingStop(x0, x1, fromY + 2);
    const foot = axFoot(pd);
    const stopY = Math.min(
      stopHead ? stopHead.y - 4 : foot,
      sibY != null ? sibY - 4 : foot,
      assists.descStopY ?? foot,
      opts.stopYOnce ?? foot,
      foot,
    );
    const items = pd.items.filter(
      (it) =>
        axBody(pd, it) && !exclude.has(it) && !boxedOut(it)
        && it.x >= x0 && it.x <= x1 && it.y > fromY && it.y < stopY
        && it.y > axTop(pd),
    );
    if (items.length) segs.push({ page, pd, x0, x1, items });
    if (stopHead || sibY != null || assists.descStopY || opts.stopYOnce) return segs;
    // Interleaved layouts (a page split between two sections column-wise) make
    // a column advance grab the OTHER section's tail; the chef can pin the
    // flow to the anchor's column.
    if (assists.sameColumnOnly) return segs;
    // No stop in this column: continue in the next column, else overleaf.
    if (col + 1 < cols.length) {
      col += 1;
      fromY = axTop(pd);
      continue;
    }
    if (page + 1 > doc.numPages || page + 1 > maxPage) return segs;
    page += 1;
    pd = await pageItems(doc, page);
    // Anchor-page column assists do not carry over — AX2 mixes full-width and
    // columnar layouts page by page, so continuation pages are re-detected
    // (with an optional per-page override for pathological layouts).
    cols = axColumns(pd, { columns: assists.flowColumns?.[String(page)] });
    col = 0;
    fromY = axTop(pd);
  }
  return segs;
}

/**
 * The boxes a paragraph is read through when a sidebar is set into its lines,
 * else null. The executor reads every run in a box, and an aside set across
 * the gutter shares the prose's baselines, so the paragraph is boxed line by
 * line: a line beside the aside spans its own runs only, the others the
 * column, and each line's band meets the next one's halfway between them.
 * The aside is its type and its head: any run in the box that is not body
 * type, save a larger one among the paragraph's own lines.
 */
export function axAsideBoxes(pd, lines, box) {
  const own = new Set(lines.flatMap((ln) => ln.items));
  const aside = pd.items.filter(
    (it) =>
      !axBody(pd, it) && (it.h <= AX_BODY_MAX_H || (!own.has(it) && it.str.trim()))
      && it.x >= box.x0 && it.x <= box.x1 && it.y >= box.y0 && it.y <= box.y1,
  );
  if (!aside.length) return null;
  const boxes = [];
  lines.forEach((ln, i) => {
    const y0 = i ? (lines[i - 1].y + ln.y) / 2 : box.y0;
    const y1 = i < lines.length - 1 ? (ln.y + lines[i + 1].y) / 2 - 0.01 : box.y1;
    const beside = aside.some((a) => a.y >= y0 && a.y <= y1);
    const xs = ln.items.map((it) => it.x);
    const b = beside ? { x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0, y1 } : { x0: box.x0, x1: box.x1, y0, y1 };
    const last = boxes.at(-1);
    if (!beside && last && !last.beside) last.y1 = y1;
    else boxes.push({ ...b, beside });
  });
  return boxes.map(({ beside: _b, ...b }) => b);
}

/**
 * A sidebar's runs as one flow segment: the aside-size type (body-size, and
 * not `axBody`) inside `box` from below its head `a` down to `box.y1`.
 */
function axAsideSegs(pd, page, a, box) {
  const items = pd.items.filter(
    (it) => it.h <= AX_BODY_MAX_H && !axBody(pd, it) && it.x >= box.x0 && it.x <= box.x1 && it.y > a.endY + 2 && it.y <= box.y1,
  );
  return items.length ? [{ page, pd, x0: box.x0, x1: box.x1, items }] : [];
}

/** The bounding box of an op read through `box` or `boxes`. */
const axBoundsOf = (op) =>
  op.box ?? {
    x0: Math.min(...op.boxes.map((b) => b.x0)), x1: Math.max(...op.boxes.map((b) => b.x1)),
    y0: Math.min(...op.boxes.map((b) => b.y0)), y1: Math.max(...op.boxes.map((b) => b.y1)),
  };

/**
 * The runs of a quick-stat label that opens a line, or null. A label closes
 * with a colon in the line's first run and is at most 40 characters. A book
 * whose bands say `splitLabels` also reads a label set across type (a title in
 * quotes, a count in parentheses): the runs up to the first one to close with a
 * colon, none of them before it holding a figure, at most 60 characters in all.
 * The colon may open the run after them instead, on its own or behind the count
 * in parentheses, and that run is then the clause's (`clause`), its first
 * `strip` characters the label's, `counted` where the count is among them.
 * @param {{str: string}[]} items a line's runs, left to right
 * @param {boolean} split whether the book's bands say `splitLabels`
 * @returns {{runs: object[], clause?: object, strip?: number, counted?: boolean}|null} the label's runs
 */
function axStatLabelRuns(items, split) {
  /** @type {{str: string}[]} */
  const runs = [];
  for (const it of items.slice(0, split ? 5 : 1)) {
    const opening = runs.length ? /^\s*(?:(?<count>\([^)]*\))\s*)?:\s*(?=\S)/u.exec(it.str) : null;
    if (opening) return { runs, clause: it, strip: opening[0].length, counted: opening.groups.count !== undefined };
    if (/\b(?:MV|AC|HD|hp)\s*-?\d/.test(it.str)) return null;
    runs.push(it);
    if (/:\s*$/.test(it.str.trim())) return runs.map((r) => r.str.trim()).join(" ").length > (split ? 60 : 40) ? null : { runs };
  }
  return null;
}

/**
 * Paragraphs from flow segments, with per-para pages, icon-tag sections, and
 * statline reporting. A paragraph breaks on an opened line gap OR a >50pt jump
 * of the line's left edge (AX2's inset note boxes share the y-rhythm of the
 * prose beside them).
 *
 * A segment is a column or a page of one flow. With `opts.joinTurns`, its
 * opening box carries `continues` when it has no section of its own, opens
 * upper-case, and the box before it closed without terminal punctuation: the
 * print turned there mid-sentence, and the text op's own test reads an
 * upper-case start as a new paragraph. It is opt-in because a table or a stat
 * block set at a turn also follows an unpunctuated box, and joins to it.
 * @returns {{paras: Para[], statlines: StatLabel[]}}
 */
function axParas(segs, anchorPage, opts = {}) {
  const paras = [];
  const statlines = [];
  let section = null;
  let prevSeg = null;
  for (const seg of segs) {
    const lines = toLines(seg.items).map((ln) => ({
      y: ln.y,
      x0: Math.min(...ln.items.map((i) => i.x)),
      items: /** @type {AxRun[]} */ ([...ln.items]).sort((a, b) => a.x - b.x),
    }));
    if (!lines.length) continue;
    const gaps = [];
    for (let i = 1; i < lines.length; i++) gaps.push(lines[i].y - lines[i - 1].y);
    const median = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 12;
    const paraGap = seg.paraGap ?? axParaGap(seg.pd);
    const opens = (gap) => (paraGap != null ? gap >= paraGap : gap > median * 1.6);
    const groups = [[lines[0]]];
    for (let i = 1; i < lines.length; i++) {
      const gap = lines[i].y - lines[i - 1].y;
      const xJump = Math.abs(lines[i].x0 - lines[i - 1].x0) > 50;
      if (opens(gap) || (xJump && gap > median * 0.8)) groups.push([]);
      groups.at(-1).push(lines[i]);
    }
    const opened = paras.length;
    for (const g of groups) {
      const first = g[0].items[0];
      const tag = opts.iconTags && AX_TAG_RE.test(first.str.trim()) ? AX_FIRST_TAG.exec(first.str) : null;
      if (tag) section = AX_ICON_SECTIONS[tag[1]] ?? tag[1].toLowerCase();
      const box = { x0: seg.x0, x1: seg.x1, y0: g[0].y - AX_LINE_LIFT, y1: g.at(-1).y + AX_LINE_LIFT };
      const boxes = axAsideBoxes(seg.pd, g, box);
      const para = boxes ? { boxes } : { box };
      if (seg.page !== anchorPage) para.page = seg.page;
      if (section) para.section = section;
      // `opts.dropRuns` are runs another field claims inside these boxes: a
      // run-in key's heading, set on the first line of the prose it opens.
      const drop = new Set([...(tag ? [first] : []), ...g.flatMap((l) => l.items).filter((it) => opts.dropRuns?.has(it))]);
      withFixes(para, seg.pd, drop.size ? drop : null);
      paras.push(para);
      // Quick-stat blocks: an indented "Name:" label opening a stat clause.
      // Checked per LINE, not per paragraph group — the y-gap segmentation may
      // keep a statline glued to the prose above it, and one group can open
      // several consecutive blocks.
      if (opts.statlines) {
        for (let li = 0; li < g.length; li++) {
          // Where a stat line may flow (`statFlows`), the next one's label may stand in its last line.
          const at = seg.pd?.axBands?.statFlows ? Math.max(0, g[li].items.findIndex((it, i) => i && AX_COUNTED_LABEL.test(it.str))) : 0;
          const label = g[li].items[at];
          // A merged label run ("Oren Vale: Venturer 10; …" in one run)
          // makes an unusable lookup token — those blocks belong to npc
          // entries; only clean short labels emit creature lookups. A run-in
          // key's heading closes with a colon too, and is never a label.
          if (opts.dropRuns?.has(label)) continue;
          const found = axStatLabelRuns(g[li].items.slice(at), seg.pd?.axBands?.splitLabels === true);
          if (!found) continue;
          // A label that is only its parenthetical closes the name set on the line above.
          const runs = seg.paraGap != null && li > 0 && found.runs[0].str.startsWith("(") ? [...g[li - 1].items, ...found.runs] : found.runs;
          const tail = g.slice(li).map((l, i) => l.items.slice(i ? 0 : at).map((it) => it.str).join(" ")).join(" ");
          if (AX_STAT_CLAUSE.test(tail.slice(0, 160))) {
            statlines.push({ ...found, label: runs[0], runs, para, page: seg.page, pd: seg.pd, after: g.slice(li + 1), last: g === groups.at(-1) });
          }
        }
      }
    }
    for (const s of statlines) if (s.last && s.pd === seg.pd && s.para !== paras.at(-1)) s.turn ??= { page: seg.page, lines: groups[0] };
    const opening = paras[opened];
    if (opts.joinTurns && prevSeg && opening && !opening.section) {
      const next = axBoxText(seg.pd, opening);
      const last = axBoxText(prevSeg.pd, paras[opened - 1]);
      if (next && last && !/^[a-z]/.test(next) && !AX_TERMINAL.test(last)) opening.continues = true;
    }
    if (seg.pd.axBands?.glueTurns && opening && !opening.section) {
      const { broken } = /(?<broken>\p{L}+)-$/u.exec(prevSeg ? axBoxText(prevSeg.pd, paras[opened - 1]) : "")?.groups ?? {};
      // A count and its measure keep their hyphen.
      if (broken && !COUNT_WORDS.has(printKey(broken)) && /^\p{Ll}/u.test(axBoxText(seg.pd, opening))) opening.glue = true;
    }
    prevSeg = seg;
  }
  return { paras, statlines };
}

/** @typedef {{str: string, x: number, y: number, h: number}} AxRun a run of a page */
/** @typedef {{x0: number, x1: number, y0: number, y1: number}} AxBox */
/** @typedef {{items: AxRun[]}} AxLine a line's runs, left to right */

/** A run lower than this share of the line's type is an ordinal set above it. */
const AX_RAISED = 0.75;

/** @type {(pd: object, box: AxBox) => string} The text a box reads. */
const axTextIn = (pd, box) => axBoxText(pd, { box });

/** @type {(runs: AxRun[]) => AxBox} The box that holds the runs. */
function axHolding(runs) {
  const xs = runs.map((it) => it.x);
  const ys = runs.map((it) => it.y);
  return { x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1 };
}

/** @type {(text: string, next: string) => boolean} Whether the line `next` still belongs to the stat line read so far. */
const axStatOpen = (text, next) =>
  !AX_STAT_XP.test(text) || /[,;:(–-]$/u.test(text) || (!AX_TERMINAL.test(text) && (/^[^A-Z]/u.test(next) || AX_STAT_LIST.test(text)));

/**
 * The boxes of a place's stat line (`statFlows` in the book's bands): the
 * label's cluster, then the lines of its own paragraph the cluster left out
 * (type wrapped round a picture steps left of the label), then the paragraph
 * at the head of the page's next column where the foot cut the line. It ends
 * at the next label, and once its experience is stated, at a line that opens a
 * new sentence.
 * @param {{pd: object, page: number, label: AxRun, after: AxLine[], turn?: {page: number, lines: AxLine[]}}} s a stat line `axParas` found
 * @param {{items: Set<AxRun>, box: AxBox}} block the label's cluster
 * @param {Set<AxRun>} labels every label of the place
 * @returns {AxBox[]} the boxes, in reading order
 */
function axStatBoxes(s, block, labels) {
  const taken = new Set(block.items);
  const boxes = [block.box];
  let text = axTextIn(s.pd, block.box);
  /** @type {(lines: AxLine[]) => void} */
  const take = (lines) => {
    /** @type {AxRun[]} */
    const runs = [];
    /** @type {AxRun[]} */
    let raised = [];
    for (const line of lines) {
      if (line.items.every((it) => taken.has(it))) continue;
      const set = line.items.filter((it) => it.h >= s.label.h * AX_RAISED);
      // A row of ordinals set above its line belongs to the line under it.
      if (!set.length) {
        raised = line.items;
        continue;
      }
      const stop = line.items.findIndex((it) => labels.has(it));
      const next = set.map((it) => it.str).join(" ").trim();
      if (!axStatOpen(text, next)) break;
      runs.push(...raised, ...(stop === -1 ? line.items : line.items.slice(0, stop)));
      if (stop !== -1) break;
      raised = [];
      text = `${text} ${next}`;
    }
    if (!runs.length) return;
    for (const it of runs) taken.add(it);
    boxes.push(axHolding(runs));
  };
  take(s.after);
  if (s.turn?.page === s.page) take(s.turn.lines);
  return boxes;
}

/** What a stat line states last: its experience, or a caster's repertoire where it states none. */
const AX_STAT_XP = /\bXP\s*\d|\bRepertoire:/u;

/** A label that counts its creatures and closes, whole in one run. */
const AX_COUNTED_LABEL = /^[A-Z][^:]*\(\d+\):$/u;

/** A stat line whose last list is of proficiencies, whose names open upper-case. */
const AX_STAT_LIST = /\bProficiencies:(?!.*\b(?:Spells|Repertoire):)/u;

/** What closes a box the text op reads as a whole sentence. */
const AX_TERMINAL = /[.!?:;"”’)\]]$/;

/** The text a paragraph box reads, trimmed. */
function axBoxText(pd, para) {
  return joinRuns(runsIn(pd, para), para.fixes).trim();
}

/**
 * Only invoked for entries carrying a chef-authored assists.artName, where it
 * resolves the shipped placement box. Run unguarded it systematically finds the
 * parchment slabs behind the quick-stat blocks — they are the only images whose
 * centres land inside claimed text zones, while real portraits stand beside the
 * column.
 *
 * The illustration printed INSIDE an entry's claimed region, if any. Purely
 * geometric: candidates come from the operator-list PLACEMENTS (no image
 * decoding, so it runs offline), must be illustration-sized as placed (>=90pt
 * each way, aspect < 3.5, not a full-page background), and their center must
 * fall in the union of the entry's own claimed boxes on that page (padded a
 * hair — portraits sit flush against the text that wraps them). Several
 * candidates -> the largest, the same rule the MM pick uses; none -> no art
 * field, quietly. Ships { op:"art", page, name } — an exact XObject name is
 * stable per printing, like every other shipped observation.
 */
async function axPickArt(doc, fields, extraBoxes = [], assists = {}) {
  // A chef-audited association outranks the heuristic entirely: the audit
  // looked at the pixels, the heuristic only at placement.
  if (assists.artName) {
    const page = assists.artPage ?? Object.values(fields).find((i) => i.page)?.page;
    const placements = await pageArtPlacements(doc, page).catch(() => []);
    const hit = placements.find((p) => p.name === assists.artName);
    const r = (v) => Math.round(v * 10) / 10;
    return {
      op: "art", page, name: assists.artName,
      ...(hit ? { box: { x: r(hit.x), y: r(hit.y), w: r(hit.w), h: r(hit.h) } } : {}),
    };
  }
  const boxes = new Map();
  const add = (page, box) => {
    if (!box || !page) return;
    if (!boxes.has(page)) boxes.set(page, []);
    boxes.get(page).push(box);
  };
  for (const instr of Object.values(fields)) {
    if (instr.op === "text") for (const p of instr.paras ?? []) for (const b of p.boxes ?? [p.box]) add(p.page ?? instr.page, b);
    else if (instr.box) add(instr.page, instr.box);
  }
  for (const e of extraBoxes) add(e.page, e.box);
  for (const [page, list] of [...boxes.entries()].sort((a, b) => a[0] - b[0])) {
    const placements = await pageArtPlacements(doc, page).catch(() => []);
    const cands = placements.filter((a) => {
      // "g_" names are GLOBAL XObjects shared across pages — recurring
      // decorations, never an entry's illustration.
      if (a.name.startsWith("g_")) return false;
      if (a.w < 90 || a.h < 90) return false;
      if (a.w / a.h > 3.5 || a.h / a.w > 3.5) return false;
      if (a.w > 420 && a.h > 600) return false; // full-page background
      const cx = a.x + a.w / 2;
      const cy = a.y + a.h / 2;
      // Center inside a SINGLE claimed box (boxes are column-scoped, so a
      // description that continues in the next column cannot annex the
      // neighbouring entry's illustration via a bounding-rect union).
      return list.some((b) => cx >= b.x0 - 8 && cx <= b.x1 + 8 && cy >= b.y0 - 14 && cy <= b.y1 + 34);
    });
    if (cands.length) {
      const best = cands.sort((a, b) => b.w * b.h - a.w * a.h)[0];
      const r = (v) => Math.round(v * 10) / 10;
      // The placement box ships beside the name: the binding crops it from a
      // page render, which works even when the image never registers as a
      // retrievable XObject (the AX books paint art inside Form XObjects).
      return { op: "art", page, name: best.name, box: { x: r(best.x), y: r(best.y), w: r(best.w), h: r(best.h) } };
    }
  }
  return null;
}

/**
 * Chef-authored extra skips (assists.skips = [{page?, box, reason?}]): the
 * escape hatch for recorded page furniture no heuristic should learn — a
 * table's Average-XP footer row, a decorative divider.
 */
function axAssistSkips(skipsOut, assists, defaultPage) {
  for (const s of assists.skips ?? []) {
    const p = s.page ?? defaultPage;
    (skipsOut[p] ??= []).push({ ...s.box, reason: s.reason ?? "recorded-skip" });
  }
}

/**
 * Residue triage across EVERY page an entry's instructions touch (a location
 * flows over pages; the folio on a continuation page needs its skip too).
 */
async function axResidueAll(doc, entryId, fields, seed = {}) {
  const pages = new Set();
  for (const instr of Object.values(fields)) {
    if (instr.page) pages.add(instr.page);
    if (instr.op === "text") for (const p of instr.paras ?? []) if (p.page) pages.add(p.page);
  }
  const out = {};
  for (const p of [...pages].sort((a, b) => a - b)) {
    const pd = seed[p] ?? (await pageItems(doc, p));
    const skips = axResidue(entryId, pd, p, fields);
    if (skips.length) out[p] = skips;
  }
  return out;
}

/** compileMonster's residue triage for an AX page: furniture -> skips. */
function axResidue(entryId, pd, page, fields) {
  const claimed = new Set();
  for (const instr of Object.values(fields)) {
    if (instr.op === "text") {
      for (const p of instr.paras) {
        if ((p.page ?? instr.page) !== page) continue;
        for (const r of runsIn(pd, p)) claimed.add(r);
      }
    } else if (instr.page === page && (instr.box || instr.boxes)) {
      for (const r of runsIn(pd, instr)) claimed.add(r);
    }
  }
  const residual = pd.items.filter((it) => !claimed.has(it));
  const skips = [];
  if (residual.some((it) => it.y < axTop(pd))) skips.push({ x0: 0, x1: pd.width, y0: 0, y1: axTop(pd), reason: "running-head" });
  if (residual.some((it) => it.y > axFoot(pd))) skips.push({ x0: 0, x1: pd.width, y0: axFoot(pd), y1: pd.height, reason: "folio" });
  if (residual.some((it) => it.x < 34)) skips.push({ x0: 0, x1: 34, y0: 0, y1: pd.height, reason: "margin-furniture" });
  if (residual.some((it) => it.x > pd.width - 34)) skips.push({ x0: pd.width - 34, x1: pd.width, y0: 0, y1: pd.height, reason: "margin-furniture" });
  return skips;
}

/** Every body-size line of a page as a run-in anchor candidate, column by column. */
function axRuninLines(pd, cols) {
  const out = [];
  for (let c = 0; c < cols.length; c++) {
    const colItems = pd.items.filter(
      (it) => axBody(pd, it) && axColOf(it.x, cols) === c && it.y > axTop(pd) && it.y < axFoot(pd),
    );
    for (const ln of toLines(colItems)) {
      const items = [...ln.items].sort((x, y) => x.x - y.x);
      const x1 = Math.max(...items.map((i) => i.x + (i.w ?? 0)));
      out.push({ line: { y: ln.y, x0: Math.min(...items.map((i) => i.x)), x1, items }, col: c, endY: ln.y, x1 });
    }
  }
  return out;
}

/**
 * Every line of a page's aside-size type inside `box` (`assists.aside`: `x0`,
 * `x1` and `y1` its foot) as a run-in anchor candidate, column by column: the
 * first line of a sidebar that prints no head of its own.
 */
function axAsideLines(pd, cols, box) {
  const out = [];
  for (let c = 0; c < cols.length; c++) {
    const colItems = pd.items.filter(
      (it) =>
        it.h <= AX_BODY_MAX_H && !axBody(pd, it) && axColOf(it.x, cols) === c
        && it.x >= box.x0 && it.x <= box.x1 && it.y > axTop(pd) && it.y <= box.y1,
    );
    for (const ln of toLines(colItems)) {
      const items = [...ln.items].sort((x, y) => x.x - y.x);
      const x1 = Math.max(...items.map((i) => i.x + (i.w ?? 0)));
      out.push({ line: { y: ln.y, x0: Math.min(...items.map((i) => i.x)), x1, items }, col: c, endY: ln.y, x1 });
    }
  }
  return out;
}

/**
 * The key token a run-in keyed area opens with: "9.", "9a.", "2-3.", "11c-l.",
 * a range printed with spaces, "11c - l.", or any of them closed by a colon
 * where the page printed one for the stop.
 */
const AX_RUNIN_KEY = /^\s*(\d+(?:[A-Z]\s*[-–]\s*[A-Z]|[A-Z]?(?:\s*[-–]\s*\d+[A-Z]?)?))\s*([.:])/i;

/**
 * Every line of a page that opens a run-in keyed area: a body-size line that
 * opens with a key token, in a face other than the page's body face (the face
 * that sets the most characters). Its heading, `head`, is the line's leading
 * runs in the key's face, through any short run of another face that the key's
 * face resumes after (a ligature is set from a font of its own). `colon` is
 * true when the heading closes with a colon, or when the key's stop was a
 * colon and the heading closes where the prose's face begins. A heading the
 * line breaks continues at the head of the next line of its column, in the
 * same face, and `wrap` holds that line and its runs. `key` is the token with
 * any space in it taken out, and `stop` the character that closed it.
 *
 * A book whose bands say `keyFace: "body"` sets the key as a run of its own in
 * the body face and the title as separate runs of another face after it. Its
 * key lines are the lines whose first run is nothing but a key token and whose
 * second run is not in the body face, so a line that merely opens with a decimal figure
 * is no key; `head` is the key's run and the title's, and a title is
 * never read as wrapping.
 * @returns {{line: object, col: number, key: string, stop: string, head: object[], colon: boolean, wrap: {line: object, head: object[]}|null}[]}
 */
export function axKeyLines(pd, cols) {
  const lines = axRuninLines(pd, cols);
  const bodyFace = axBodyFace(pd);
  const headOf = (items, face) => {
    let end = -1;
    for (let i = 0; i < items.length; i++) {
      if (items[i].alias === face) end = i;
      else if (items[i].alias === bodyFace || items[i].str.trim().length > 3 || items[i + 1]?.alias !== face) break;
    }
    return items.slice(0, end + 1);
  };
  const closes = (runs) => /:\s*$/.test(runs.map((r) => r.str).join(""));
  const out = [];
  for (const { line, col } of lines) {
    const m = AX_RUNIN_KEY.exec(line.items.map((i) => i.str).join(""));
    const face = line.items[0].alias;
    if (m && face === bodyFace && pd.axBands?.keyFace === "body") {
      const [first, second] = line.items;
      const own = AX_RUNIN_KEY.exec(first.str);
      if (own?.[0].trim() !== first.str.trim() || !second || second.alias === bodyFace) continue;
      const title = headOf(line.items.slice(1), second.alias);
      out.push({ line, col, key: own[1].replaceAll(/\s+/g, ""), stop: own[2], head: [first, ...title], colon: closes(title), wrap: null });
      continue;
    }
    if (!m || face === bodyFace) continue;
    const head = headOf(line.items, face);
    let wrap = null;
    if (!closes(head) && head.length === line.items.length) {
      const next = lines
        .filter((l) => l.col === col && l.line.y > line.y + 6 && l.line.y < line.y + 18)
        .sort((p, q) => p.line.y - q.line.y)[0];
      const more = next ? headOf(next.line.items, face) : [];
      if (more.length && closes(more)) wrap = { line: next.line, head: more };
    }
    const colon = closes(head) || Boolean(wrap) || (m[2] === ":" && head.length < line.items.length);
    out.push({ line, col, key: m[1].replaceAll(/\s+/g, ""), stop: m[2], head, colon, wrap });
  }
  return out;
}

/** The face that sets the most characters of a page's body type. */
function axBodyFace(pd) {
  const chars = new Map();
  for (const it of pd.items) if (axBody(pd, it)) chars.set(it.alias, (chars.get(it.alias) ?? 0) + it.str.length);
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Every line of a page that opens with a run-in title closed by a colon (or,
 * where no run ends in a colon, by a full stop at the last run before the body
 * face resumes): its leading runs, each in a face other than the body face,
 * through the first that ends in a colon. A ligature the title is set with is a run of a face of
 * its own and is part of the title; a body-face run before the colon means the
 * line opens with prose.
 * @returns {{line: object, col: number, head: object[]}[]}
 */
function axRuninHeads(pd, cols) {
  const bodyFace = axBodyFace(pd);
  const out = [];
  for (const { line, col } of axRuninLines(pd, cols)) {
    const end = line.items.findIndex((it) => it.alias === bodyFace || /:\s*$/.test(it.str));
    if (end !== -1 && line.items[end].alias !== bodyFace) {
      out.push({ line, col, head: line.items.slice(0, end + 1) });
      continue;
    }
    // No colon closes a title: a book that closes its titles with a full stop and
    // runs the prose on in the body face has the title in the runs before that face.
    const bodyAt = line.items.findIndex((it) => it.alias === bodyFace);
    if (bodyAt > 0 && /\.\s*$/.test(line.items[bodyAt - 1].str)) out.push({ line, col, head: line.items.slice(0, bodyAt) });
  }
  return out;
}

/** A run-in heading's box: from its line's start to its last run's origin, so the prose set on after it stays out. */
function axHeadBox(line, head) {
  return { x0: line.x0 - 3, x1: head.at(-1).x + 2, y0: line.y - 5, y1: line.y + 4 };
}

/**
 * Every run-in title the line breaks: a line of nothing but title runs, and
 * under it the line whose head closes the title (`axRuninHeads`). The title is
 * read in two parts, the line's own runs and the head, the second glued on
 * where a hyphen broke a word (a hyphen hung past the line's last run, or one
 * ending its last word, which the first part then drops) and set after a space
 * where none did. Each part is boxed as the title would ship.
 * @returns {{line: object, headLine: object, col: number, head: object[], parts: object[]}[]}
 *   `line` the title's first line, `headLine` and `head` its last with the runs
 *   that close it, `parts` the two boxes with their `glue` and `fixes`
 */
function axRuninWraps(pd, cols) {
  const bodyFace = axBodyFace(pd);
  const lines = axRuninLines(pd, cols);
  const out = [];
  for (const h of axRuninHeads(pd, cols)) {
    const above = lines
      .filter((l) => l.col === h.col && l.line.y < h.line.y - 6 && l.line.y > h.line.y - 18)
      .sort((p, q) => q.line.y - p.line.y)[0];
    if (!above || above.line.items.some((it) => it.alias === bodyFace)) continue;
    const box = axNameBox(pd, cols, above, true);
    // A hyphen hung in the gutter is a run of its own, which the next column's line may hold.
    const hung = pd.items.find((it) => AX_LONE_HYPHEN.test(it.str) && Math.abs(it.y - above.line.y) < 2 && it.x >= above.x1 - 4 && it.x <= box.x1);
    const words = above.line.items.filter((it) => !AX_LONE_HYPHEN.test(it.str));
    const own = !hung && /[-‐‑]\s*$/u.test(words.at(-1)?.str ?? "");
    const first = withFixes({ box: hung ? { ...box, x1: Math.min(box.x1, hung.x - 0.5) } : box }, pd);
    if (own) first.fixes = { ...first.fixes, mergeHyphen: [runsIn(pd, first).length - 1] };
    const second = withFixes({ box: axHeadBox(h.line, h.head) }, pd);
    if (hung || own) second.glue = true;
    out.push({ line: above.line, headLine: h.line, col: h.col, head: h.head, parts: [first, second] });
  }
  return out;
}

/** What a heading's parts read as, the way the executor joins them: a space between parts unless one is glued on. */
function axPartsRead(pd, parts) {
  return parts.reduce((title, part) => {
    const piece = joinRuns(runsIn(pd, part), part.fixes).replaceAll(/\s+/g, " ").trim();
    return title && !part.glue ? `${title} ${piece}` : `${title}${piece}`;
  }, "");
}

/**
 * Every run-in title of a page with the key `anchor.hash` would find it by,
 * read through the box it would ship. For authoring a row anchored by hash on
 * a title its prose runs on from, or on one the line breaks (read in two
 * parts); it prints no word of a title.
 * @returns {{y: number, x0: number, col: number, hash: string, wrap?: true, headHash?: string}[]}
 *   a title the line breaks has `wrap` and, in `headHash`, the key of the head line alone
 */
export function axRuninHeadKeys(pd, assists = {}) {
  const cols = axColumns(pd, assists);
  return [
    ...axRuninHeads(pd, cols).map((h) => {
      const instr = withFixes({ box: axHeadBox(h.line, h.head) }, pd);
      return { y: h.line.y, x0: h.line.x0, col: h.col, hash: printKey(joinRuns(runsIn(pd, instr), instr.fixes)) };
    }),
    ...axRuninWraps(pd, cols).map((w) => ({ y: w.line.y, x0: w.line.x0, col: w.col, hash: printKey(axPartsRead(pd, w.parts)), wrap: true, headHash: printKey(joinRuns(runsIn(pd, { box: axHeadBox(w.headLine, w.head) })).replaceAll(/\s+/g, " ").trim()) })),
  ];
}

/**
 * Every whole body line of a page that `anchor: {hash, as: "runin"}` can
 * anchor on, with its key, read through the box it would ship. For authoring a
 * passage anchored by its first line (`kind.prose`); it prints no word.
 * @returns {{y: number, x0: number, col: number, hash: string}[]}
 */
export function axRuninLineKeys(pd, assists = {}) {
  const cols = axColumns(pd, assists);
  return axRuninLines(pd, cols).map((c) => {
    const instr = withFixes({ box: axNameBox(pd, cols, c, true) }, pd);
    return { y: c.line.y, x0: c.line.x0, col: c.col, hash: printKey(joinRuns(runsIn(pd, instr), instr.fixes)) };
  });
}

/**
 * The anchor of a row keyed by a run-in number (`anchor: {number, as:
 * "runin"}`): the one key line of its page that opens with the number. The
 * heading is boxed by its runs' ORIGINS, the first run's to the last's, so the
 * prose set on after the colon stays out of it; a heading the line breaks is
 * read in two parts. The flow starts on the key's own line, so `endY` sits
 * above it, and `head` names the heading's runs for the prose to drop.
 */
function axOpenRuninKey(entry, page, pd, cols) {
  const number = String(entry.anchor.number);
  const hits = axKeyLines(pd, cols).filter((k) => opensWithNumber(k.key, number));
  if (hits.length !== 1) throw new Error(`${hits.length} run-in keys numbered "${number}" on p.${page}`);
  const k = hits[0];
  if (!k.colon) throw new Error(`run-in key "${number}" on p.${page} sets no colon after its heading`);
  const name = k.wrap
    ? { op: "heading", page, parts: [withFixes({ box: axHeadBox(k.line, k.head) }, pd), withFixes({ box: axHeadBox(k.wrap.line, k.wrap.head) }, pd)], number }
    : withFixes({ op: "heading", page, box: axHeadBox(k.line, k.head), number }, pd);
  const read = (name.parts ?? [name])
    .map((p) => joinRuns(runsIn(pd, p), p.fixes))
    .join(" ")
    .replaceAll(/[-]/g, "").replaceAll(/\s+/g, " ").trim();
  if (!opensWithNumber(read, number) || !(read.endsWith(":") || k.stop === ":")) throw new Error(`heading box for run-in key "${number}" on p.${page} reads other text`);
  const head = new Set([...k.head, ...(k.wrap?.head ?? [])]);
  return { line: k.line, col: k.col, endY: k.line.y - 6, x1: k.head.at(-1).x, head, name };
}

/**
 * The box an anchor's name is read through: from the line's start over the
 * heading's lines, and across to the column's right edge, so a same-line
 * "(3000 BE)" date suffix (body-size, not part of the heading runs) is claimed
 * with it. A run-in line's box stays inside the 12pt line pitch: at -8 it
 * caught the tail of the paragraph above, which was read first.
 */
function axNameBox(pd, cols, a, runin) {
  const colX1 = cols[a.col + 1] ? cols[a.col + 1] - AX_HANG - 3 : axRight(pd);
  return { x0: Math.min(a.line.x0, a.x0 ?? a.line.x0) - 3, x1: Math.max(a.x1 + 3, colX1), y0: a.line.y - (runin ? 5 : 14), y1: a.endY + (runin ? 4 : 5) };
}

/**
 * Every display heading of a page with the key `anchor.hash` would find it by:
 * the print key of what its name box reads, under a row's `assists` as
 * `axOpen` applies them. For authoring a row anchored by hash; it prints no
 * word of a heading.
 * @returns {{y: number, x0: number, col: number, endY: number, hash: string}[]}
 */
export function axHeadingKeys(pd, assists = {}) {
  const cols = axColumns(pd, assists);
  const lines = axHeadingLines(pd, assists.headingLines);
  return lines.map((line) => {
    const a = axAnchorFrom(pd, cols, line, lines, assists.headingWrap);
    return { y: line.y, x0: line.x0, col: a.col, endY: a.endY, hash: printKey(joinRuns(runsIn(pd, { box: axNameBox(pd, cols, a, false) }))) };
  });
}

// A key's stop closing on the title's first letters in one run.
const AX_FUSED_KEY = /^[A-Za-z]?\d+[A-Za-z]?[.:](?=\p{L})/u;

/**
 * A keyed heading whose key shares a run with the title's first letters (small
 * capitals set the title's opening capital into the key's own run, "1.STAT")
 * reads with no space after the key. Where a run opens that way, the heading
 * ships as two parts over the one box: the key (the run cut after its stop,
 * the runs before it kept) and the title (the rest of the run and the runs
 * after it), which the executor joins with the space the print has. A heading
 * with no such run is returned as it came.
 * @param {{items: object[]}} pd the page
 * @param {object} instr a compiled `heading` instruction
 */
function axSplitFusedKey(pd, instr) {
  const runs = runsIn(pd, instr);
  const i = runs.findIndex((r) => AX_FUSED_KEY.test(r.str));
  if (i === -1) return instr;
  const cut = AX_FUSED_KEY.exec(runs[i].str)[0].length;
  const range = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
  const { box, fixes = {}, ...rest } = instr;
  const part = (extra, drop) => ({ box, fixes: { ...fixes, ...extra, drop: [...(fixes.drop ?? []), ...drop] } });
  return {
    ...rest,
    parts: [
      part({ keepPrefix: { [i]: cut } }, range(i + 1, runs.length)),
      part({ stripPrefix: { [i]: cut } }, range(0, i)),
    ],
  };
}

/**
 * Shared skeleton: anchor + name check + flowed prose paragraphs. Anchors
 * are display headings by default; a run-in anchor instead matches a BODY-size
 * standalone line — AX3 sets its notable-resident names in small-caps body
 * type ("tRibune oRen vaLe"), which fold-comparison absorbs on both
 * sides.
 *
 * Three locators. `anchor.number` finds a keyed heading by the key number it
 * opens with. `anchor.hash` finds a name the row may not spell: every candidate
 * line of its sort (`as`: "display" or "runin") is boxed the way it would ship
 * and the one whose box READS BACK to the key is the anchor, which proves the
 * box on the reference copy; where no whole run-in line
 * answers, a title closed by a colon with prose set on after it is boxed by
 * its head. `anchor.display` /
 * `anchor.runin` compare words, for the headings that are nobody's name.
 * @returns {Promise<Opened>}
 */
export async function axOpen(doc, entry) {
  const assists = entry.assists ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const cols = axColumns(pd, assists);
  const hash = entry.anchor?.hash != null ? String(entry.anchor.hash) : null;
  const runin = hash ? entry.anchor.as === "runin" : Boolean(entry.anchor?.runin);
  // A row anchored by its key number or by a key of its letters ships no label
  // to compare against, so its name is a `heading`: proven by that here, and
  // read for the binding.
  const numbered = !hash && entry.anchor?.number != null;
  if (numbered && entry.anchor.as === "runin") {
    const { name, ...a } = axOpenRuninKey(entry, page, pd, cols);
    return { assists, page, pd, cols, a, name };
  }
  const nameOf = (a, check) =>
    withFixes({ op: hash || numbered ? "heading" : "expect", page, box: axNameBox(pd, cols, a, runin), ...check }, pd);
  const readOf = (instr) => joinRuns(runsIn(pd, instr), instr.fixes);
  let a = null;
  let name = null;
  if (hash) {
    const lines = axHeadingLines(pd, assists.headingLines);
    const candidates = runin ? (assists.aside ? axAsideLines(pd, cols, assists.aside) : axRuninLines(pd, cols)) : lines.map((line) => axAnchorFrom(pd, cols, line, lines, assists.headingWrap));
    for (const c of candidates) {
      const instr = nameOf(c, { hash });
      const read = readOf(instr);
      if (printKey(read) !== hash) continue;
      a = c;
      // Small capitals extract as a scatter of case; whoever sets the name is
      // told here, where the line can be seen, that its case carries nothing.
      name = axSetInCapitals(read) ? { ...instr, caps: true } : instr;
      break;
    }
    // A run-in title its prose runs on from is boxed by its head, as a numbered
    // key's is (`axOpenRuninKey`): the whole line reads the prose with it. The
    // flow starts on the title's own line and `head` drops the title's runs.
    for (const h of runin && !a && !assists.aside ? axRuninHeads(pd, cols) : []) {
      const instr = withFixes({ op: "heading", page, box: axHeadBox(h.line, h.head), hash }, pd);
      const read = readOf(instr);
      if (printKey(read) !== hash) continue;
      a = { line: h.line, col: h.col, endY: h.line.y - 6, x1: h.head.at(-1).x, head: new Set(h.head) };
      name = axSetInCapitals(read) ? { ...instr, caps: true } : instr;
      break;
    }
    // A title the line breaks reads in two parts. It is anchored at its first line, which the entry above
    // stops at, and the flow starts on the line that closes it, as a title of one line does.
    for (const w of runin && !a && !assists.aside ? axRuninWraps(pd, cols) : []) {
      const read = axPartsRead(pd, w.parts);
      if (printKey(read) !== hash) continue;
      a = { line: w.line, col: w.col, endY: w.headLine.y - 6, x1: w.head.at(-1).x, head: new Set(w.head) };
      name = { op: "heading", page, parts: w.parts, hash, ...(axSetInCapitals(read) ? { caps: true } : {}) };
      break;
    }
    if (!a) throw new Error(`no ${runin ? "run-in line" : "heading"} on p.${page} answers to the anchor hash`);
    return { assists, page, pd, cols, a, name: name.parts ? name : axSplitFusedKey(pd, name) };
  }
  if (runin) {
    const want = collapse(assists.anchor ?? entry.anchor.runin);
    const w = axFold(want);
    let matchedOverride = null;
    a = axRuninLines(pd, cols).find(({ line }) => {
      const t = axFold(line.items.map((i) => i.str).join(""));
      // Prefix clauses mirror the executor's expect fallbacks (including the
      // 12-char rule for dropped small-caps glyphs). The SUFFIX clause covers
      // a run-in set behind a title the row leaves out; since the runtime
      // expect is prefix-only, a suffix hit ships the line's own printed text
      // as the expect label instead. Suffix matches demand a punctuation-free
      // standalone line — a sentence tail must never anchor.
      const rawLine = line.items.map((i) => i.str).join(" ");
      const suffix = t.endsWith(w) && t.length <= w.length + 14 && w.length >= 6 && !/[.,;!?]/.test(rawLine);
      const hit
        = t === w
          || (t.startsWith(w) && t.length <= w.length + 6)
          || (w.length >= 12 && t.startsWith(w.slice(0, 12)) && Math.abs(t.length - w.length) <= 4)
          || suffix;
      if (hit && suffix && !t.startsWith(w)) matchedOverride = collapse(rawLine);
      return hit;
    });
    if (!a) throw new Error(`runin line "${want}" not found on p.${page}`);
    a = { ...a, matched: matchedOverride ?? want };
  } else {
    a = axAnchor(pd, cols, entry, assists);
  }
  name = nameOf(a, numbered ? { number: String(entry.anchor.number) } : { text: a.matched });
  if (numbered) {
    // The box is what a Judge's copy is read through, so prove here that it
    // opens with the number: a box that caught the tail of the entry above
    // would compile clean and stub on every import.
    const read = readOf(name).replaceAll(/[\uE000-\uF8FF]/g, "").replaceAll(/\s+/g, " ").trim();
    if (!opensWithNumber(read, name.number)) throw new Error(`heading box for "${name.number}" on p.${page} opens with other text`);
    // A numbered key set in small capitals extracts as a scatter of case; whoever
    // sets the name is told here that its case carries nothing, as for a hashed one.
    if (axSetInCapitals(read) && /\p{Ll}/u.test(read)) name = { ...name, caps: true };
  }
  return { assists, page, pd, cols, a, name };
}

/**
 * The second passage of a place its row says is keyed again (`assists.restated`),
 * as flow segments, with its heading's box as a recorded skip. Its heading runs
 * across the page and its text is set in columns under it, so each column is
 * read from the heading down to the next heading of the page, and on over the
 * row's pages where none stops it. `assists.bodyBoxes` states the text instead,
 * where the heading stands over one column alone.
 * @param {object} doc
 * @param {Parameters<typeof axOpen>[1]} entry
 */
async function axRestated(doc, entry) {
  /** @type {{assists?: Assists & {bodyBoxes?: PageBox[], flowColumns?: Record<string, number[]>}, pages: number[]}} */
  const { assists = {}, pages, ...again } = entry.assists.restated;
  /** @type {{page: number, pd: Page, cols: number[], a: {endY: number}, name: object}} */
  const { page, pd, cols, a, name } = await axOpen(doc, { ...entry, ...again, pages, assists });
  const { bodyBoxes } = assists;
  const segs = await boxSegs(doc, bodyBoxes ?? []);
  for (const p of bodyBoxes ? [] : pages) {
    const at = p === page ? pd : /** @type {Page} */ (await pageItems(doc, p));
    const starts = p === page ? cols : axColumns(at, { columns: assists.flowColumns?.[String(p)] });
    const { found, stopped } = columnsUnder(at, p, { starts, top: p === page ? a.endY + 2 : axTop(at), assists });
    segs.push(...found);
    if (stopped) break;
  }
  if (!segs.length) throw new Error(`no body paragraphs under "${entry.name}" where it is keyed again on p.${page}`);
  return { segs, pages, skips: [{ page, box: name.box, reason: "restated-heading" }, ...(assists.skips ?? [])] };
}

/**
 * Each column's runs from `top` down to the page's next heading, and whether one stopped them.
 * @param {Page} pd
 * @param {number} page
 * @param {{starts: number[], top: number, assists: Assists}} from
 * @returns {{found: Seg[], stopped: boolean}}
 */
function columnsUnder(pd, page, { starts, top, assists }) {
  const next = /** @type {Line|undefined} */ (axHeadingLines(pd, assists.headingLines).find((ln) => ln.y > top));
  const foot = next ? next.y - AX_HEAD_LIFT : axFoot(pd);
  const dropped = excludedOn(assists, page);
  const reach = (pd.axBands?.hang ?? AX_HANG) + 2;
  const body = pd.items.filter((it) => axBody(pd, it) && !dropped(it) && it.y > top && it.y < foot);
  const found = starts.map((start, i) => {
    const x0 = start - reach;
    const end = i + 1 < starts.length ? starts[i + 1] - reach : axRight(pd) + 1;
    return { page, pd, x0, x1: i + 1 < starts.length ? end : axRight(pd), items: body.filter((it) => it.x >= x0 && it.x < end), paraGap: pd.axBands?.restatedGap };
  });
  return { found: found.filter((seg) => seg.items.length), stopped: next !== undefined };
}

/**
 * kind.location — a keyed area / point of interest. Prose (with icon-tag
 * sections) plus one creature-name lookup per embedded quick-stat label, so
 * the binding can link the ACKS II entry the seat owns (defer-to-newest).
 *
 * A row of a key space (`meta.space`), or a space itself, stops its prose
 * where the next keyed row of the same space opens (`bookCtx.keyedStops`), and
 * reads each quick-stat block it holds as an occupant: `occupants.<i>.name`
 * (the creature lookup), `.count` (the label's count) and `.stats` (the block,
 * label dropped). Its labels are boxed by their origin, since its book sets the
 * block on straight after the colon; `creatures.<i>` stays beside them.
 *
 * `assists.restated` (`{anchor, pages, assists?}`) is the same place keyed again
 * further on, as a book that closes with its rooms' figures for these rules
 * does: that passage is found by its own heading and joins the place's prose and
 * occupants after the first.
 */
async function compileLocation(doc, entry, kindRow, bookCtx) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  const fields = { name };
  const container = entry.meta?.space ?? (bookCtx?.spaces?.has(entry.id) ? entry.id : undefined);
  // A place under a run-in title outside any space stops where the next of its
  // group opens, as a keyed area stops at the next of its space.
  const stops = container !== undefined
    ? (bookCtx?.keyedStops ?? []).filter((s) => s.container === container && s.id !== entry.id)
    : a.head ? (bookCtx?.titleStops ?? []).filter((s) => s.group === entry.meta?.group && s.id !== entry.id) : [];
  const segs = await axFlow(
    doc, entry, assists,
    { page, pd, cols, col: a.col, endY: a.endY },
    new Set(),
    { stopKeys: assists.stopKeys ?? [], ...(stops.length ? { stops } : {}) },
  );
  const restated = assists.restated ? await axRestated(doc, entry) : null;
  if (restated) segs.push(...restated.segs);
  const { paras, statlines } = axParas(segs, page, {
    iconTags: entry.book === "ax2", statlines: true, joinTurns: assists.joinTurns === true, ...(a.head ? { dropRuns: a.head } : {}),
  });
  // A key space whose heading is followed at once by its first key has no prose of its own.
  if (!paras.length && !(bookCtx?.spaces?.has(entry.id))) throw new Error(`no body paragraphs under "${entry.name}" p.${page}`);
  if (paras.length) fields.description = { op: "text", page, paras };
  appendFrames(paras, assists, pd);
  if (container !== undefined) {
    const labels = new Set();
    for (const s of statlines) labels.add(s.label);
    statlines.forEach((s, i) => {
      const boxOf = (/** @type {AxRun} */ run) => ({ x0: run.x - 2, x1: run.x + 2, y0: run.y - 2.5, y1: run.y + 2.5 });
      // A label set across several runs is read whole, its runs and nothing past its colon. One with a title in quotes
      // names its creature before the title, and its count is the run that prints one.
      const titled = s.runs.findIndex((r) => r.str.includes("“"));
      const named = titled === -1 ? s.runs : s.runs.slice(0, Math.max(1, titled));
      const whole = (runs) => withFixes({ box: { ...boxOf(runs[0]), x1: boxOf(runs.at(-1)).x1 } }, s.pd);
      const over = named.filter((r) => r.y < named.at(-1).y - 2);
      const oneLine = named.length > 1 ? whole(named) : { box: boxOf(s.label) };
      const labelBox = over.length ? { parts: [whole(over), whole(named.slice(over.length))] } : oneLine;
      const countBox = titled === -1 ? labelBox : { box: boxOf(s.runs.find((r) => /\(\s*\d/u.test(r.str)) ?? s.label) };
      const lookup = { op: "value", page: s.page, pattern: "raw", table: "creature", stripColon: true, stripParen: true, ...labelBox };
      fields[`creatures.${i}`] = lookup;
      fields[`occupants.${i}.name`] = { ...lookup };
      // The count is a parenthetical that opens on a figure (one that opens on a word is no count).
      fields[`occupants.${i}.count`] = { op: "value", page: s.page, pattern: "countParen", stripColon: true, ...(s.counted ? { box: boxOf(s.clause) } : countBox) };
      const { x0: px0, x1: px1 } = axBoundsOf(s.para);
      const block = axStatCluster(s.pd, s.label, px0, px1, labels);
      const boxes = s.pd.axBands?.statFlows ? axStatBoxes(s, block, labels) : [block.box];
      fields[`occupants.${i}.stats`] = withFixes({ op: "value", page: s.page, pattern: "statline", ...(boxes.length > 1 ? { boxes } : { box: block.box }) }, s.pd, new Set(s.runs), s.clause ? new Map([[s.clause, s.strip]]) : null);
    });
  } else {
    statlines.forEach((s, i) => {
      fields[`creatures.${i}`] = {
        op: "value",
        page: s.page,
        pattern: "raw",
        table: "creature",
        stripColon: true,
        stripParen: true, // "Skeletons (12):" -> "Skeletons"
        box: { x0: s.label.x - 2, x1: s.label.x + (s.label.w ?? 40) + 2, y0: s.label.y - 4, y1: s.label.y + 4 },
      };
    });
  }
  const out = {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: [...entry.pages, ...(restated?.pages ?? [])],
    ...(entry.meta ? { meta: entry.meta } : {}), fields,
  };
  const skipsOut2 = await axResidueAll(doc, entry.id, fields, { [page]: pd });
  axAssistSkips(skipsOut2, assists, page);
  if (restated) axAssistSkips(skipsOut2, restated, page);
  if (Object.keys(skipsOut2).length) out._skips = skipsOut2;
  return out;
}

/**
 * The labels too long for their column, which close on the line below: the runs of the line above from the same left
 * edge, then a run up to its colon.
 * @param {import("../../scripts/importer/extract.mjs").Item[]} body the page's runs
 * @param {string} want the label's print key
 * @yields {{labelRun: object, foot: object}} the finder's answer, `foot` the run the label closes in
 */
function* wrappedLabels(body, want) {
  for (const foot of body) {
    const colon = foot.str.indexOf(":");
    if (colon === -1) continue;
    const first = body.find((o) => Math.abs(o.x - foot.x) < LABEL_WRAP.edge && foot.y > o.y && foot.y - o.y < LABEL_WRAP.line);
    if (!first) continue;
    const above = body.filter((o) => Math.abs(o.y - first.y) < 1 && o.x >= first.x && o.x < first.x + LABEL_WRAP.column).sort((p, q) => p.x - q.x);
    if (printKey([...above.map((o) => o.str), foot.str.slice(0, colon)].join(" ")) !== want) continue;
    const tail = foot.str.slice(colon + 1).trim() !== "";
    yield {
      labelRun: first, merged: false, labelLength: 0, label: null,
      drop: new Set(tail ? above : [...above, foot]), strip: tail ? new Map([[foot, colon + 1]]) : null, foot,
    };
  }
}

/**
 * The run a person's quick-stat block opens with: its label.
 *
 * A row that spells the label (`assists.statLabel`, else "<name>:") is matched
 * as words, in three shapes: an exact run; a run that merely STARTS with the
 * label (the printer merged label and clause into one run); a run that ends in
 * the colon and opens with the label's words. A row that may not spell it
 * carries the label's print key (`assists.statLabelKey`, else the key it is
 * anchored by): the run whose letters fold to the key, or the run whose letters
 * UP TO A COLON do — the merged shape, whose label ends at that colon — or,
 * where the printer split the label, a stretch of one line's runs up to a
 * colon. A split label's runs are dropped by ordinal (`drop`), and the
 * colon's run loses its leading characters by count where the clause follows
 * in it (`strip`). Where more than one run answers, the first does, or with an
 * `anchor.y` the one whose line is nearest that height.
 *
 * @returns {{labelRun: object, merged: boolean, labelLength: number, label: string|null,
 *   drop?: Set<object>, strip?: Map<object, number>, foot?: object}}
 *   `foot` is the run a wrapped label closes in; `labelLength` counts a merged label's characters; `label` is null for a keyed row
 */
function axLabelRun(spd, entry, assists, statPage) {
  const key = assists.statLabelKey ?? (entry.anchor?.as === "label" ? entry.anchor.hash : null);
  if (key != null) {
    const want = String(key);
    const body = /** @type {import("../../scripts/importer/extract.mjs").Item[]} */ (spd.items.filter((it) => it.y > axTop(spd)));
    // A label closes with its colon, which the key cannot see: without asking
    // for it, the same name set as a run of its own in the prose would answer.
    // The runs that answer, in the order of the three shapes. A row with no
    // `anchor.y` takes the first. A page that prints the same letters twice (an
    // intro's run-in label above the block's own) gives the block's line
    // height in `anchor.y`, and the answer nearest it wins.
    const answers = function* () {
      for (const it of body) {
        if (/:\s*$/.test(it.str) && printKey(it.str) === want) yield { labelRun: it, merged: false, labelLength: 0, label: null };
      }
      for (const it of body) {
        for (let i = it.str.indexOf(":"); i >= 0; i = it.str.indexOf(":", i + 1)) {
          if (printKey(it.str.slice(0, i)) === want) yield { labelRun: it, merged: true, labelLength: i + 1, label: null };
        }
      }
      // A line spans both columns, so a split label may open anywhere in it: the
      // runs from `s` up to the colon in run `r` are tried for every pair.
      for (const ln of toLines(body)) {
        const runs = [...ln.items].sort((p, q) => p.x - q.x);
        for (let r = 1; r < runs.length; r++) {
          const c = runs[r].str.indexOf(":");
          if (c === -1) continue;
          for (let s = r - 1; s >= 0; s--) {
            const letters = runs.slice(s, r).map((it) => it.str).join("") + runs[r].str.slice(0, c);
            if (printKey(letters) !== want) continue;
            const tail = runs[r].str.slice(c + 1).trim() !== "";
            yield {
              labelRun: runs[s], merged: false, labelLength: 0, label: null,
              drop: new Set(runs.slice(s, tail ? r : r + 1)),
              strip: tail ? new Map([[runs[r], c + 1]]) : null,
            };
          }
        }
      }
      yield* wrappedLabels(body, want);
    };
    const nearY = Number.isFinite(entry.anchor?.y) ? entry.anchor.y : null;
    let found = null;
    if (nearY === null) found = answers().next().value ?? null;
    else for (const c of answers()) if (!found || Math.abs(c.labelRun.y - nearY) < Math.abs(found.labelRun.y - nearY)) found = c;
    if (found) return found;
    throw new Error(`no run on p.${statPage} answers to the statline label's key`);
  }
  // Merged runs strip the label by CHARACTER COUNT (stripPrefix — a count, never
  // text), since dropText only removes whole runs.
  const label = assists.statLabel ?? `${entry.name}:`;
  const exact = spd.items.find((it) => collapse(it.str) === label);
  const merged = exact ? null : spd.items.find((it) => collapse(it.str).startsWith(label) && it.y > axTop(spd));
  const loose = exact || merged ? null : spd.items.find(
    (it) => it.str.trim().endsWith(":") && collapse(it.str).toLowerCase().startsWith(label.replace(/:$/, "").toLowerCase()),
  );
  const labelRun = exact ?? merged ?? loose;
  if (!labelRun) throw new Error(`statline label "${label}" not found on p.${statPage}`);
  return { labelRun, merged: Boolean(merged), labelLength: label.length, label };
}

/** The one run whose origin stands within 3 points of `{x, y}`; none or several throws. */
function axRunAt(pd, { x, y }, page) {
  const near = pd.items.filter((it) => it.str.trim() && Math.abs(it.x - x) <= AX_LINE_LIFT && Math.abs(it.y - y) <= AX_LINE_LIFT);
  if (near.length !== 1) throw new Error(`${near.length} runs stand at the stated point on p.${page}, not one`);
  return near[0];
}

/**
 * A quick-stat block: the label's line and the lines under it within the
 * column band `x0..x1`, for as long as they keep the label's indent (to 8
 * points left of it) and the line pitch (no gap over 19 points), up to the
 * line that opens another block (`labels`, those of the place's blocks).
 * @returns {{items: Set<object>, box: {x0: number, x1: number, y0: number, y1: number}}}
 */
function axStatCluster(pd, labelRun, x0, x1, labels = new Set()) {
  const lines = toLines(
    pd.items.filter((it) => axBody(pd, it) && it.x >= x0 && it.x <= x1 && it.y >= labelRun.y - 2 && it.y < axFoot(pd)),
  ).map((ln) => ({ y: ln.y, x0: Math.min(...ln.items.map((i) => i.x)), items: ln.items }));
  const paraGap = axParaGap(pd);
  const cluster = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const gap = lines[i].y - lines[i - 1].y;
    if ((paraGap != null ? gap >= paraGap : gap > 19) || lines[i].x0 < labelRun.x - 8 || lines[i].items.some((it) => labels.has(it) && it !== labelRun)) break;
    cluster.push(lines[i]);
  }
  const items = cluster.flatMap((l) => l.items);
  const sx1 = Math.max(...items.map((i) => i.x + (i.w ?? 0)));
  return {
    items: new Set(items),
    box: { x0: labelRun.x - 3, x1: sx1 + 3, y0: cluster[0].y - 4, y1: cluster.at(-1).y + 4 },
  };
}

/**
 * kind.npc written out (`assists.writeup`): a person the book spends a page
 * on, set as labelled lines under a display name rather than as one quick-stat
 * line. The block runs from the first line under the name to the foot of its
 * column, or to the line whose label answers `writeup.proseLabelKey` — a label
 * that opens prose ABOUT the person (a household, a history) rather than a
 * field of the sheet — and ships as ONE value op in the `writeup` pattern,
 * which reads it by its labels at import. Runs set below the block's own size
 * (an ordinal's superscript) are dropped from it. The prose from that label
 * flows on as the description, column to column, as any entry's does. The
 * gaps between the block's groups are the page's paragraph gap, which is why
 * the cluster reader cannot take it: it stops at the first.
 */
async function compileWriteup(doc, entry, bookCtx) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  const w = assists.writeup;
  const colX0 = cols[a.col] - 5;
  const colX1 = cols[a.col + 1] ? cols[a.col + 1] - 6 : axRight(pd);
  const lines = toLines(pd.items.filter((it) => it.str.trim() && it.x >= colX0 && it.x <= colX1 && it.y > a.endY + 2 && it.y < axFoot(pd)))
    .map((ln) => ({ y: ln.y, x0: Math.min(...ln.items.map((i) => i.x)), items: [...ln.items].sort((p, q) => p.x - q.x) }));
  const labelKey = w?.proseLabelKey != null ? String(w.proseLabelKey) : null;
  const opensProse = (ln) => {
    const c = ln.items[0].str.indexOf(":");
    return c > 0 && printKey(ln.items[0].str.slice(0, c)) === labelKey;
  };
  const cut = labelKey ? lines.findIndex(opensProse) : -1;
  if (labelKey && cut < 0) throw new Error(`no label on p.${page} answers to writeup.proseLabelKey`);
  const block = cut >= 0 ? lines.slice(0, cut) : lines;
  if (!block.length) throw new Error(`no labelled lines under the name on p.${page}`);
  const items = block.flatMap((l) => l.items);
  const hs = items.map((i) => i.h).sort((p, q) => p - q);
  const bodyH = hs[Math.floor(hs.length / 2)];
  const small = new Set(items.filter((it) => it.h < bodyH * 0.75));
  const x1 = Math.max(...items.map((i) => i.x + (i.w ?? 0)));
  const box = { x0: block[0].x0 - 3, x1: x1 + 3, y0: block[0].y - 4, y1: block.at(-1).y + 4 };
  const fields = { name, statline: withFixes({ op: "value", page, pattern: "writeup", box }, pd, small.size ? small : null, null) };
  if (cut >= 0) {
    // `axFlow` reads from `endY + 2` down, so the label line's own y clears it
    // by less than a line pitch and the block's last line stays out.
    const segs = await axFlow(doc, entry, assists, { page, pd, cols, col: a.col, endY: lines[cut].y - 3 }, new Set(items), { stopKeys: assists.stopKeys ?? [] });
    const { paras } = axParas(segs, page);
    if (paras.length) fields.description = { op: "text", page, paras };
  }
  return writeupEntry(doc, entry, page, fields);
}

/**
 * The runs of each stated box `{page, x0, x1, y0, y1}`, as flow segments in the order stated; an empty box throws.
 * A row's `assists.bodyBoxes` reads its prose so where the page is cut across by a heading or a table its columns turn over.
 * @param {object} doc
 * @param {PageBox[]} boxes
 * @returns {Promise<Seg[]>}
 */
async function boxSegs(doc, boxes) {
  const segs = [];
  for (const { page, ...box } of boxes) {
    const pd = /** @type {Page} */ (await pageItems(doc, page));
    const items = /** @type {Run[]} */ (runsIn(pd, { box })).filter((it) => it.str.trim());
    if (!items.length) throw new Error(`a stated box on p.${page} holds no run`);
    segs.push({ page, pd, x0: box.x0, x1: box.x1, items, box });
  }
  return segs;
}

/**
 * kind.npc written out in stated boxes (`assists.writeup.boxes`, in reading
 * order): a write-up the page cuts by a column's foot, a banner or a passage
 * of prose set into it, where no flow keeps to the person. The boxes ship as
 * ONE value op in the `writeup` pattern, a part per box, ordinals kept. Boxes
 * under `writeup.prose` are the description.
 * @param {object} doc
 * @param {Row} entry
 */
async function compileBoxedWriteup(doc, entry) {
  const { assists, page, name } = await axOpen(doc, entry);
  const { boxes, prose = [] } = assists.writeup;
  const parts = (await boxSegs(doc, boxes)).map((seg) => withFixes({ page: seg.page, box: seg.box }, seg.pd));
  const fields = { name, statline: { op: "value", page, pattern: "writeup", parts } };
  const { paras } = axParas(await boxSegs(doc, prose), page);
  if (paras.length) fields.description = { op: "text", page, paras };
  return writeupEntry(doc, entry, page, fields);
}

/**
 * The line of a person's compiled fields as the shipped executor reads it.
 * @returns {Promise<{text: string}>}
 */
async function executedLine(doc, entry, fields) {
  const probe = probeOf(entry.id, entry, fields, ["statline"]);
  /** @type {{fields: {statline?: {text: string}}}} */
  const { fields: { statline } } = await executeEntry(doc, probe, { tables: {} }, entry.id, {});
  if (typeof statline?.text !== "string") throw new Error("the statline did not read");
  return statline;
}

/** The equipment a row states by position, proven against the line it reads; null where it states none. */
function provenEquipment(entry, sl) {
  if (entry.equipment === undefined) return null;
  const problems = equipmentSpanProblems(entry.equipment, sl.text);
  if (problems.length) throw new Error(`equipment: ${problems.join("; ")}`);
  const { equipment: spans, equipmentKeys: keys } = /** @type {{equipment: number[][], equipmentKeys?: number[]}} */ (entry);
  if (keys?.some((i) => !spans[i])) throw new Error("equipmentKeys: names no piece of the equipment");
  return { spans, ...(keys && { keys }) };
}

/**
 * The figures and attacks a row states by position in its stat lines (`transforms/line-figures.mjs`), each proven against the line it reads.
 * @param {object} doc the open reference book
 * @param {{lines?: Record<string, import("../../scripts/importer/transforms/line-figures.mjs").LineSpans>}} entry the register row
 * @param {Record<string, object|undefined>} fields the entry's compiled instructions
 */
async function provenLines(doc, entry, fields) {
  const { lines = {} } = entry;
  for (const [key, spans] of Object.entries(lines)) {
    const statline = fields[key === LINE ? "statline" : `occupants.${key}.stats`];
    if (!statline) throw new Error(`lines: ${key} is no stat line of this entry`);
    const { text } = /** @type {{text: string}} */ (await executedLine(doc, entry, { statline }));
    const problems = lineProblems(spans, text);
    if (problems.length) throw new Error(`lines ${key}: ${problems.join("; ")}`);
  }
  return lines;
}

/**
 * What a keyed place holds and the creatures its prose counts, as its row states them by position
 * (`transforms/place-things.mjs`, `transforms/place-occupants.mjs`), proven against the text the place reads.
 * @param {object} doc the open reference book
 * @param {{id: string, things?: import("../../scripts/importer/transforms/place-things.mjs").ThingRow[], keys?: import("../../scripts/importer/transforms/place-things.mjs").KeyRow[], occupantsInText?: import("../../scripts/importer/transforms/place-occupants.mjs").TextOccupantRow[], occupantRefs?: Record<string, string|null>, occupantCounts?: Record<string, [number, number]|{text: [number, number]}|{one: true}>, occupantNotes?: Record<string, [number, number]>}} entry the register row
 * @param {Record<string, object|undefined>} fields the entry's compiled instructions
 */
async function provenThings(doc, entry, fields) {
  const { things, keys, occupantsInText } = entry;
  const probe = probeOf(entry.id, entry, fields, ["description"]);
  /** @type {{fields: {description?: {text?: string}[]}}} */
  const read = await executeEntry(doc, probe, { tables: {} }, entry.id, {});
  const text = descriptionText(read.fields.description ?? []);
  const problems = [...(things ? thingsProblems(things, text) : []), ...(keys ? keysProblems(keys, text) : []), ...textOccupants(occupantsInText, text).problems, ...(occupantsInText ?? []).flatMap(({ line }) => (line === undefined || fields[`occupants.${line}.stats`] ? [] : [`no stat line ${line} for a creature to share`]))];
  if (problems.length) throw new Error(problems.join("; "));
  return { ...(things && { things }), ...(keys && { keys }), ...(occupantsInText && { occupantsInText }), ...((entry.occupantCounts ?? entry.occupantNotes) && (await provenCounts(doc, entry, fields))) };
}

/**
 * The cells of a table's column of numbers that a row's people are counted by (`assists.countsAt`, by section), each read as dice.
 * @param {unknown} assists
 * @param {unknown} page the entry's own, for a cell that names none
 * @returns {Record<string, object>}
 */
function countCells(assists, page) {
  const { countsAt = {} } = /** @type {{countsAt?: Record<string, {page?: number, box: Box}>}} */ (assists);
  return Object.fromEntries(Object.entries(countsAt).map(([section, at]) => [`counts.${section}`, { op: "value", page: at.page ?? page, pattern: "dice", box: at.box }]));
}

/**
 * Who the rows of an encounter table bring, as its row states them by position (`transforms/encounter-people.mjs`), proven against the text each reads.
 * @param {object} doc the open reference book
 * @param {{id: string, brings?: Record<string, import("../../scripts/importer/transforms/encounter-people.mjs").RowPeople>}} entry the register row
 * @param {Record<string, object|undefined>} fields the entry's compiled instructions
 */
async function provenBrings(doc, entry, fields) {
  /** @type {{fields: {rows?: {section?: string, detail?: boolean, text: string}[], counts?: Record<string, string>}}} */
  const read = await executeEntry(doc, probeOf(entry.id, entry, fields, Object.keys(fields).filter((key) => key === "rows" || key.startsWith("counts."))), { tables: {} }, entry.id, {});
  const brings = entry.brings ?? {};
  const problems = bringsProblems(brings, rowTexts(read.fields.rows ?? []), read.fields.counts);
  if (problems.length) throw new Error(problems.join("; "));
  return brings;
}

/**
 * A spell's stat list as its row states it by position (`transforms/listed-spells.mjs`), proven against the text the list reads.
 * @param {object} doc the open reference book
 * @param {{id: string, spell?: import("../../scripts/importer/transforms/listed-spells.mjs").SpellRow}} entry the register row
 * @param {Record<string, object|undefined>} fields the entry's compiled instructions
 */
async function provenSpell(doc, entry, fields) {
  const probe = probeOf(entry.id, entry, fields, ["stat"]);
  /** @type {{fields: {stat?: string}}} */
  const read = await executeEntry(doc, probe, { tables: {} }, entry.id, {});
  const problems = entry.spell ? listedSpellProblems(entry.id, entry.spell, read.fields.stat ?? "") : null;
  if (!problems) throw new Error("states a stat list, and transforms/listed-spells.mjs does not name it");
  if (problems.length) throw new Error(problems.join("; "));
  return entry.spell;
}

/**
 * The cells a row boxes by hand: `assists.menu`, `assists.betting`, `assists.fighters`, `assists.school` and `assists.terms` on a place, `assists.deeds` on a body, as
 * `{page, columns: {<name>: [x0, x1]}, rows: [{<name>: [y0, y1]}]}`. Each column ships as a text
 * instruction `<list>.<name>`, a paragraph per row under the section `r<n>`; an empty cell fails here.
 * @param {object} doc the open reference book
 * @param {{pages: number[], assists?: Record<string, unknown>}} entry the register row
 * @returns {Promise<{fields: Record<string, object>, pages: number[]}>}
 */
async function boxedCells(doc, { pages, assists = {} }) {
  /** @type {Record<string, object>} */
  const fields = {};
  const read = [...pages];
  for (const list of ["menu", "betting", "fighters", "deeds", "school", "terms"]) {
    const stated = /** @type {{page: number, columns: Record<string, [number, number]>, rows: Record<string, [number, number]>[]}|undefined} */ (assists[list]);
    if (!stated) continue;
    const { page, columns, rows } = stated;
    const pd = await pageItems(doc, page);
    for (const [name, [x0, x1]] of Object.entries(columns)) {
      const paras = rows.map((row, i) => {
        const [y0, y1] = row[name];
        const cell = withFixes({ box: { x0, x1, y0, y1 }, page, section: `r${i + 1}` }, pd);
        if (!joinRuns(runsIn(pd, cell), cell.fixes).trim()) throw new Error(`${list} row ${i + 1} prints no ${name}`);
        return cell;
      });
      fields[`${list}.${name}`] = { op: "text", page, paras };
    }
    if (!read.includes(page)) read.push(page);
  }
  return { fields, pages: read };
}

/**
 * What a table's `bouts` say of its rows, in printed order: one for each row, or it fails here.
 * @param {object[]} bouts
 * @param {Record<string, {paras?: {section?: string}[]}|undefined>} fields
 */
function provenBouts(bouts, { rows }) {
  const printed = new Set(rows?.paras?.map(({ section }) => section)).size;
  if (bouts.length !== printed) throw new Error(`states ${bouts.length} bouts for ${printed} rows`);
  return bouts;
}

/** What a row states that ships as it stands, read by position at import. */
const STATED_AS_IS = /** @type {const} */ (["fire", "luck", "award", "burns", "standing", "judge", "acts", "stands", "offers", "tracker", "secrets"]);

/**
 * Ship on the description the stretches its row leaves out (`assists.cuts`, `text-cuts.mjs`), proven against the text the page reads.
 * @param {object} doc the open reference book
 * @param {{id: string, assists?: Record<string, unknown>}} entry the register row
 * @param {Record<string, object|undefined>} fields the entry's compiled instructions, written to
 */
async function leaveOut(doc, entry, fields) {
  const cuts = /** @type {import("../../scripts/importer/text-cuts.mjs").Cut[]|undefined} */ (entry.assists?.cuts);
  if (!cuts) return;
  /** @type {{fields: {description?: {text?: string}[]}}} */
  const read = await executeEntry(doc, probeOf(entry.id, entry, fields, ["description"]), { tables: {} }, entry.id, {});
  const problems = cutProblems(cuts, read.fields.description ?? []);
  if (problems.length) throw new Error(problems.join("; "));
  fields.description = { ...fields.description, cuts };
}

/** @typedef {{pages: number[], fields: {description?: {op: string, page: number, paras: {page?: number}[], cuts?: unknown}}}} Aboutable an entry a passage may close */

/**
 * Close a person's own text with the passage about them, which another entry of the book reads (`about`).
 * @param {unknown} entry the register row
 * @param {unknown} ship the person's compiled entry (`Aboutable`), written to
 * @param {unknown} before the book's entries compiled before this one
 */
function addAbout(entry, ship, before) {
  const { id, about } = /** @type {{id: string, about: string}} */ (entry);
  const { pages: [page = 0], fields } = /** @type {Aboutable} */ (ship);
  const compiled = /** @type {Record<string, Aboutable>} */ (before);
  const passage = compiled[about]?.fields.description;
  if (!passage || passage.cuts) throw new Error(`${id}: ${about} is no passage compiled whole before it`);
  const paras = passage.paras.map((para) => ({ page: passage.page, ...para }));
  fields.description = { op: "text", page, ...fields.description, paras: [...(fields.description?.paras ?? []), ...paras] };
}

/** What a row states of a place by position, proven together. */
const PLACE_STATED = ["things", "keys", "occupantsInText", "occupantCounts", "occupantNotes"];

/**
 * Ship what a row states by position beside its fields, each part proven first.
 * @param {object} doc the open reference book
 * @param {Parameters<typeof provenLines>[1] & Parameters<typeof provenThings>[1] & {assists?: Record<string, unknown>, carousing?: object, lodging?: object, fire?: object, games?: object, unrest?: object, portraits?: object, scenery?: object[], school?: object, rooms?: object[], terms?: object, bouts?: object[], pool?: object, luck?: number[], award?: number, burns?: number[], standing?: Record<string, number>, judge?: Record<string, number>, acts?: Record<string, string>, stands?: Record<string, string>, offers?: Record<string, string>, tracker?: object, secrets?: object}} entry the register row
 * @param {{fields: Record<string, object|undefined>, pages: number[], lines?: object, things?: object, carousing?: object, lodging?: object, fire?: object, games?: object, unrest?: object, portraits?: object, scenery?: object[], school?: object, rooms?: object[], terms?: object, bouts?: object[], pool?: object, luck?: number[], award?: number, burns?: number[], standing?: Record<string, number>, judge?: Record<string, number>, acts?: Record<string, string>, stands?: Record<string, string>, offers?: Record<string, string>, tracker?: object, secrets?: object}} ship the compiled entry, written to
 */
async function proveStated(doc, entry, ship) {
  await leaveOut(doc, entry, ship.fields);
  if (entry.lines) ship.lines = await provenLines(doc, entry, ship.fields);
  if (PLACE_STATED.some((key) => entry[key])) Object.assign(ship, await provenThings(doc, entry, ship.fields));
  if (entry.carousing) ship.carousing = entry.carousing;
  if (entry.lodging) ship.lodging = entry.lodging;
  if (entry.games) ship.games = entry.games;
  if (entry.unrest) ship.unrest = entry.unrest;
  if (entry.portraits) ship.portraits = entry.portraits;
  if (entry.scenery) ship.scenery = entry.scenery;
  if (entry.school) ship.school = entry.school;
  if (entry.rooms) ship.rooms = entry.rooms;
  if (entry.terms) ship.terms = entry.terms;
  if (entry.bouts) ship.bouts = provenBouts(entry.bouts, ship.fields);
  if (entry.pool) ship.pool = entry.pool;
  if (entry.brings) ship.brings = await provenBrings(doc, entry, ship.fields);
  for (const key of STATED_AS_IS) if (entry[key]) Object.assign(ship, { [key]: entry[key] });
  const cells = await boxedCells(doc, { pages: ship.pages, assists: entry.assists });
  Object.assign(ship.fields, cells.fields);
  ship.pages = cells.pages;
}

/**
 * The fixes a name's run is read with: a space kept before the line under it, and the quotation marks round a stated run left out.
 * @type {(run: {str: string}, wraps: boolean, stated: boolean) => {joinSpace?: number[], stripPrefix?: Record<string, number>, keepPrefix?: Record<string, number>}|null}
 */
function nameFixesOf({ str }, wraps, stated) {
  const printed = str.trim();
  const bare = printed.replace(/^“/u, "").replace(/”$/u, "");
  const fixes = { ...(wraps && { joinSpace: [0] }), ...(stated && bare !== printed && { stripPrefix: { 0: str.indexOf(bare) }, keepPrefix: { 0: bare.length } }) };
  return Object.keys(fixes).length ? fixes : null;
}

/**
 * The run at a stated point, or null where none is stated.
 * @type {(pd: object, at: unknown, page: unknown) => {str: string, x: number, y: number}|null}
 */
const namedRunOf = (pd, at, page) => (at ? axRunAt(pd, /** @type {{x: number, y: number}} */ (at), page) : null);

/**
 * An entry's stated counts of its occupants, each proven a figure of the count the page prints, and the conditions on
 * their being there, each proven to hold words.
 * @param {object} doc the open book
 * @param {{id: string, occupantRefs?: Record<string, string|null>, occupantCounts?: Record<string, [number, number]|{text: [number, number]}|{one: true}>, occupantNotes?: Record<string, [number, number]>}} entry the register row
 * @param {Record<string, object|undefined>} fields the entry's compiled instructions
 */
async function provenCounts(doc, entry, fields) {
  const probe = /** @type {object} */ (probeOf(entry.id, entry, fields, Object.keys(fields).filter((key) => key === "description" || key.startsWith("occupants."))));
  /** @type {{fields?: {occupants?: Record<string, unknown>}}} */
  const read = await executeEntry(doc, probe, { tables: {} }, entry.id, {});
  const wrong = occupantCountProblems(entry.id, entry, read);
  if (wrong.length) throw new Error(`${entry.id}: occupants ${wrong.join(", ")} hold no count at their spans`);
  const bare = occupantNoteProblems(entry.id, entry, read);
  if (bare.length) throw new Error(`${entry.id}: occupants ${bare.join(", ")} hold no words at their notes' spans`);
  const { occupantCounts, occupantNotes } = entry;
  return { ...(occupantCounts && { occupantCounts }), ...(occupantNotes && { occupantNotes }) };
}

/**
 * One room of an entry that describes several (`meta.room`): the entry's heading, and its text only where the room's
 * `things` or counted creatures are read from it. The text itself stays the entry's.
 * @param {unknown} doc
 * @param {unknown} row the room's register row
 * @param {unknown} compiled the book's compiled entries
 */
async function compileRoom(doc, row, compiled) {
  const entry = /** @type {{id: string, kind: string, name: string, pages: number[], meta: {parent: string}, things?: object[], occupantsInText?: object[], occupants?: import("../../scripts/importer/transforms/place-rooms.mjs").Stated[]}} */ (row);
  const described = /** @type {Record<string, {cite: string, fields: Record<string, object|undefined>}|undefined>} */ (compiled)[entry.meta.parent];
  if (!described) throw new Error(`${entry.meta.parent} did not compile`);
  const { name, description } = described.fields;
  for (const [printed, occupants] of occupantsByEntry({ ...entry, occupants: entry.occupants ?? [{ index: 0, of: entry.meta.parent }] })) {
    const fields = /** @type {typeof described|undefined} */ (/** @type {Record<string, object>} */ (compiled)[printed])?.fields;
    if (!fields) throw new Error(`${entry.id}: ${printed} did not compile`);
    /** @type {{fields: import("../../scripts/importer/transforms/place-rooms.mjs").EntryFields}} */
    const read = await executeEntry(/** @type {object} */ (doc), probeOf(entry.id, entry, fields, Object.keys(fields)), { tables: {} }, entry.id, {});
    const problems = roomProblems(entry.id, entry.occupants ? { occupants } : {}, read.fields);
    if (problems.length) throw new Error(`${entry.id}: ${problems.join("; ")}`);
  }
  const ship = { kind: entry.kind, name: entry.name, cite: described.cite, pages: entry.pages, meta: entry.meta, ...(entry.occupants && { occupants: entry.occupants }), fields: { name, ...((entry.things ?? entry.occupantsInText) && { description }) } };
  await proveStated(/** @type {object} */ (doc), entry, ship);
  return { [entry.id]: ship };
}

/**
 * Refuse a counted creature (`occupantsInText`) whose stat line, `of` an entry by its `index`, that entry does not print, and somebody `named` whom the place it says names them too does not name at that `index`.
 * @param {Record<string, {fields: Record<string, object|undefined>, occupantsInText?: import("../../scripts/importer/transforms/place-occupants.mjs").TextOccupantRow[]}>} entries the compiled entries
 */
function proveCounted(entries) {
  for (const [id, { occupantsInText = [] }] of Object.entries(entries)) {
    for (const { of, index, named } of occupantsInText) {
      if (!of) continue;
      if (named && !entries[of]?.occupantsInText?.some((row) => row.named && !row.of && row.index === index)) throw new Error(`${id}: ${of} names nobody at ${index}`);
      if (!named && !entries[of]?.fields[`occupants.${index}.name`]) throw new Error(`${id}: ${of} prints no stat line ${index}`);
    }
  }
}

/**
 * Refuse a fixture whose use names what the book does not hold: another entry's use (`like`), a roll table (`table`), or a hidden thing of its own list (`shows`).
 * @param {Record<string, {kind?: string, things?: import("../../scripts/importer/transforms/place-things.mjs").ThingRow[]}>} entries the compiled entries
 */
function proveUses(entries) {
  for (const [id, { things = [] }] of Object.entries(entries)) {
    for (const { like, table, shows = [] } of things) {
      const other = like && entries[like.of]?.things;
      if (like && (!other?.[like.thing]?.use || other.slice(0, like.thing).some((row) => row.copies))) throw new Error(`${id}: ${like.of} states no use ${like.thing}`);
      if (table && entries[table]?.kind !== "kind.rolltable") throw new Error(`${id}: ${table} is no roll table of the book`);
      if ((table || shows.length > 0) && things.some((row) => row.copies)) throw new Error(`${id}: a list with copies is not told by its places`);
      if (shows.some((at) => !things[at]?.hidden)) throw new Error(`${id}: a use shows a thing that is not hidden`);
    }
  }
}

/**
 * Refuse a trap whose page points at another entry's (`like`) where that entry states no trap of its own there.
 * @param {Record<string, {things?: import("../../scripts/importer/transforms/place-things.mjs").ThingRow[]}>} entries the compiled entries
 */
function proveLikeTraps(entries) {
  for (const [id, { things = [] }] of Object.entries(entries)) {
    for (const { trap } of things) {
      const other = trap?.like && entries[trap.like.of]?.things;
      if (trap?.like && (!other?.[trap.like.thing]?.trap || other[trap.like.thing].trap.like || other.slice(0, trap.like.thing).some((row) => row.copies))) throw new Error(`${id}: ${trap.like.of} states no trap ${trap.like.thing}`);
    }
  }
}

/**
 * Prove each pool the book's places state (`transforms/place-pools.mjs`) against the entries it reads, and its rooms against the block.
 * @param {object} doc
 * @param {Record<string, {kind: string, pages: number[], meta?: {parent?: string}, fields: Record<string, object|undefined>, pool?: import("../../scripts/importer/transforms/place-pools.mjs").PoolStated}>} entries the compiled entries
 */
async function provePools(doc, entries) {
  const inside = (/** @type {string|undefined} */ id, /** @type {string} */ block) => {
    for (let at = id; at; at = entries[at]?.meta?.parent) if (at === block) return true;
    return false;
  };
  for (const [id, { pool }] of Object.entries(entries)) {
    if (!pool) continue;
    /** @type {import("../../scripts/importer/transforms/place-pools.mjs").Read} */
    const read = new Map();
    for (const from of poolEntries(pool)) {
      const entry = entries[from];
      if (!entry) throw new Error(`${id}: ${from} did not compile`);
      const { fields } = await executeEntry(doc, probeOf(from, entry, entry.fields, Object.keys(entry.fields)), { tables: {} }, from, {});
      read.set(from, fields);
    }
    const problems = [...poolProblems(pool, read), ...pool.rooms.filter((room) => !entries[room] || !inside(room, id)).map((room) => `${room} is no room of the block`)];
    if (problems.length) throw new Error(`${id}: ${problems.join("; ")}`);
  }
}

/** The compiled entry of a person printed as a write-up. */
async function writeupEntry(doc, entry, page, fields) {
  const line = entry.equipment || entry.facts ? await executedLine(doc, entry, fields) : null;
  const equipment = line && entry.equipment && provenEquipment(entry, line);
  const factProblems = line && entry.facts ? personFactsRowProblems(entry.id, line, entry.facts) : null;
  if (factProblems?.length) throw new Error(`person facts: ${factProblems.join("; ")}`);
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), ...(equipment ? { equipment } : {}), ...(entry.facts ? { facts: entry.facts } : {}), fields,
  };
}

/**
 * kind.pregen: a character an adventure prints in full, as a write-up whose
 * labelled lines run on past their column, and over the page, before its prose
 * opens. The block is read the way prose flows (`axFlow`: body type only,
 * column to column, to the next display heading), cut at the line whose label
 * answers `writeup.proseLabelKey`, and ships as ONE value op in the `writeup`
 * pattern with a part per column it spans; the flow from that label on is the
 * description. The class line's paragraph is read to the close of its title's
 * bracket and no further: what the page prints after it there is no field of
 * the sheet.
 *
 * Three opt-ins serve a book that sets its write-ups run-in, side by side,
 * with the stat line on the line under the class line. A row anchored run-in
 * ends where a sibling pregen's name line opens (`bookCtx.pregenStops`). Under
 * `writeup.classBracket: "drop"` the class line's own bracket, from its open
 * parenthesis to its close, is dropped and the text after it stays. Under
 * `writeup.ordinals: true` a superscript ordinal suffix stays in the block
 * where it would be dropped with every run set below body size.
 */
async function compilePregen(doc, entry, _kindRow, bookCtx) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  const labelKey = assists.writeup?.proseLabelKey != null ? String(assists.writeup.proseLabelKey) : null;
  if (!labelKey) throw new Error("a pregen names the label its prose opens with (assists.writeup.proseLabelKey)");
  const dropBracket = assists.writeup?.classBracket === "drop";
  const keepOrdinals = assists.writeup?.ordinals === true;
  const stops = (bookCtx?.pregenStops ?? []).filter((s) => s.id !== entry.id);
  const segs = await axFlow(doc, entry, assists, { page, pd, cols, col: a.col, endY: a.endY }, new Set(), { stopKeys: assists.stopKeys ?? [], ...(stops.length ? { stops } : {}) });
  const rows = segs.flatMap((seg) =>
    toLines(seg.items).map((ln) => ({ seg, y: ln.y, items: [...ln.items].sort((p, q) => p.x - q.x) })),
  );
  // A label's colon may be set as a run of its own after the label's words.
  const opensProse = (r) => {
    const [first, next] = r.items;
    const c = first.str.indexOf(":");
    if (c > 0) return printKey(first.str.slice(0, c)) === labelKey;
    return Boolean(next) && /^\s*:/.test(next.str) && printKey(first.str) === labelKey;
  };
  const cut = rows.findIndex(opensProse);
  if (cut === -1) throw new Error(`no label after the name on p.${page} answers to writeup.proseLabelKey`);
  const block = rows.slice(0, cut);
  if (!block.length) throw new Error(`no labelled lines under the name on p.${page}`);
  const blockItems = new Set(block.flatMap((r) => r.items));
  const hs = [...blockItems].map((i) => i.h).sort((p, q) => p - q);
  const bodyH = hs[Math.floor(hs.length / 2)];
  const drop = new Set([...blockItems].filter((it) => it.h < bodyH * 0.75 && !(keepOrdinals && /^(?:st|nd|rd|th)$/i.test(it.str.trim()))));
  // The class line's paragraph runs to the first paragraph gap; past its
  // title's closing bracket, a run is dropped, or cut where it carries both.
  const keep = new Map();
  const gap = axParaGap(block[0].seg.pd) ?? 15;
  const head = [block[0]];
  for (let i = 1; i < block.length && block[i].seg === block[0].seg && block[i].y - block[i - 1].y < gap; i++) head.push(block[i]);
  const headRuns = head.flatMap((r) => r.items);
  const close = dropBracket ? -1 : headRuns.findIndex((it) => it.str.includes(")"));
  if (dropBracket) {
    // The bracket opens on the class line (the rows before the first label,
    // a superscript's own row among them) and closes within its paragraph; a
    // run carrying text on the far side of either parenthesis is cut there.
    const labelAt = head.findIndex((r) => r.items[0].str.includes(":") || /^\s*:/.test(r.items[1]?.str ?? ""));
    const classRuns = head.slice(0, labelAt === -1 ? head.length : labelAt).flatMap((r) => r.items);
    const open = classRuns.findIndex((it) => it.str.includes("("));
    if (open !== -1) {
      const end = headRuns.findIndex((it, i) => i >= open && it.str.includes(")"));
      if (end === -1) throw new Error(`the class line's bracket on p.${page} does not close within its paragraph`);
      if (/[\p{L}\p{N}]/u.test(headRuns[end].str.slice(headRuns[end].str.indexOf(")") + 1))) {
        throw new Error(`a run carries text past the class line's bracket on p.${page}`);
      }
      const before = headRuns[open].str.slice(0, headRuns[open].str.indexOf("("));
      if (before.trim()) keep.set(headRuns[open], before.length);
      else drop.add(headRuns[open]);
      for (const it of headRuns.slice(open + 1, end + 1)) drop.add(it);
    }
  }
  if (close >= 0) {
    const run = headRuns[close];
    const at = run.str.indexOf(")") + 1;
    if (run.str.slice(at).trim()) keep.set(run, at);
    for (const it of headRuns.slice(close + 1)) drop.add(it);
  }
  const parts = [];
  for (const seg of segs) {
    const mine = block.filter((r) => r.seg === seg);
    if (!mine.length) continue;
    const its = mine.flatMap((r) => r.items);
    const box = {
      x0: Math.min(...its.map((i) => i.x)) - 3,
      x1: Math.max(...its.map((i) => i.x + (i.w ?? 0))) + 3,
      y0: mine[0].y - 4,
      y1: mine.at(-1).y + 4,
    };
    const inBox = runsIn(seg.pd, { box });
    // A run the box encloses that is not the block's (an aside, a picture's
    // caption) is dropped with the rest.
    const partDrop = new Set([...drop, ...inBox.filter((it) => !blockItems.has(it))]);
    const part = withFixes({ page: seg.page, box }, seg.pd, partDrop);
    const keepAt = {};
    inBox.forEach((r, i) => {
      if (keep.has(r)) keepAt[i] = keep.get(r);
    });
    if (Object.keys(keepAt).length) part.fixes = { ...part.fixes, keepPrefix: keepAt };
    parts.push(part);
  }
  const fields = { name, statline: { op: "value", page, pattern: "writeup", parts } };
  const proseSegs = segs.map((seg) => ({ ...seg, items: seg.items.filter((it) => !blockItems.has(it)) })).filter((s) => s.items.length);
  const { paras } = axParas(proseSegs, page);
  if (paras.length) fields.description = { op: "text", page, paras };
  if (assists.artName) {
    const art = await axPickArt(doc, fields, [], assists);
    if (art) fields.art = art;
    // An image's XObject name depends on which pages the document read before
    // it; a name this read does not find ships with no box, and the import
    // crops by the box alone.
    if (art && !art.box) warn(`${entry.id}: assists.artName "${assists.artName}" has no placement on p.${art.page}; no box ships`);
  }
  return writeupEntry(doc, entry, page, fields);
}

/**
 * A person's heading without the number it is listed under and without a last run that holds no letter, a footnote's mark.
 * @param {{items: object[]}} pd the page
 * @param {{op: string, page: number, box: object, hash: string, fixes?: {drop?: number[], [fix: string]: unknown}}} instr a compiled `heading`
 */
function bareName(pd, instr) {
  const runs = /** @type {{str: string}[]} */ (runsIn(pd, instr));
  const listed = /^\d+\.\s*/u.exec(runs[0]?.str ?? "")?.[0].length ?? 0;
  const marked = !/\p{L}/u.test(runs.at(-1)?.str ?? "");
  const fixes = { ...instr.fixes, ...(listed && { stripPrefix: { 0: listed } }), ...(marked && { drop: [runs.length - 1] }) };
  return { ...instr, hash: printKey(joinRuns(runs, fixes)), ...(Object.keys(fixes).length && { fixes }) };
}

/**
 * A person the book gives no stat block, read as the passage about them.
 * @param {object} doc
 * @param {object} entry
 * @param {unknown} kindRow
 * @param {unknown} bookCtx
 */
async function compilePassagePerson(doc, entry, kindRow, bookCtx) {
  const out = await compileProse(doc, entry, kindRow, bookCtx);
  const name = /** @type {Parameters<typeof bareName>[1]} */ (out.fields.name);
  return { ...out, fields: { ...out.fields, name: bareName(await pageItems(doc, name.page), name) } };
}

/**
 * kind.npc — prose plus ONE quick-stat block parsed by the statline pattern.
 * The block may sit on a different page than the prose (quick vs full
 * presentation); assists.statlineAt names it, assists.statLabel overrides the
 * label text when it differs from "<name>:". A row written out as labelled
 * lines (`assists.writeup`) is `compileWriteup`'s, and a person the book gives
 * no block (`unlined`) is `compilePassagePerson`'s.
 */
async function compileNpc(doc, entry, kindRow, bookCtx) {
  const assists = entry.assists ?? {};
  if (assists.writeup?.boxes) return compileBoxedWriteup(doc, entry);
  if (assists.writeup) return compileWriteup(doc, entry, bookCtx);
  const page = entry.pages[0];
  // anchorAtStatline: roster blocks with no printed intro of their own (a
  // school's named veterans) anchor on the statline label itself — the name
  // expect covers the label run and there is no prose flow.
  let opened = null;
  let pd;
  let cols;
  if (assists.anchorAtStatline) {
    pd = await pageItems(doc, page);
    cols = axColumns(pd, assists);
  } else {
    opened = await axOpen(doc, entry);
    ({ pd, cols } = opened);
  }
  const a = opened?.a;
  const fields = {};
  if (opened) fields.name = opened.name;

  const statPage = assists.statlineAt ?? page;
  const spd = statPage === page ? pd : await pageItems(doc, statPage);
  // `assists.statOpens`, a point `{x, y}`: a block printed under no label opens
  // at the run standing there, and no run of it is a label's.
  const { labelRun, merged, labelLength, label, drop, strip, foot } = assists.statOpens
    ? { labelRun: axRunAt(spd, assists.statOpens, statPage), merged: false, labelLength: 0, label: null, drop: new Set(), strip: null }
    : axLabelRun(spd, entry, assists, statPage);
  // The block: contiguous lines at (or right of) the label's indent, WITHIN the
  // label's own column — same-y items of the neighbouring column must not join
  // the cluster or break it. Where detection misreads the statline's page,
  // `assists.statColumns` states that page's columns for the block alone: a
  // column bound set too far right admits the next column's runs, and the box
  // drawn around them reads two blocks as one. It is not `flowColumns`, which
  // also turns the prose flow onto that page and hands it the block as prose.
  const scols = assists.statColumns ?? (statPage === page ? cols : axColumns(spd, assists));
  const sCol = colOf(labelRun.x, scols);
  const sColX0 = scols[sCol] - 5;
  const sColX1 = scols[sCol + 1] ? scols[sCol + 1] - 6 : axRight(spd);
  const { items: clusterItems, box: blockBox } = axStatCluster(spd, labelRun, sColX0, sColX1);
  // A block the column's foot cuts (`assists.statRunsOn`) runs on at the top of
  // the next column, and is read there as a second box after the first.
  let runOn = null;
  if (assists.statRunsOn) {
    const nx0 = scols[sCol + 1];
    if (nx0 == null) throw new Error(`statRunsOn, but the block's column is the last on p.${statPage}`);
    const nx1 = scols[sCol + 2] ? scols[sCol + 2] - 6 : axRight(spd);
    // A row of ordinals set above the first line is no line of its own.
    const top = toLines(spd.items.filter((it) => axBody(spd, it) && it.str.trim() && it.h >= labelRun.h * AX_RAISED && it.x >= nx0 - 5 && it.x <= nx1 && it.y > axTop(spd)))[0];
    if (!top) throw new Error(`statRunsOn, but the next column on p.${statPage} is empty`);
    runOn = axStatCluster(spd, [...top.items].sort((p, q) => p.x - q.x)[0], nx0 - 5, nx1);
    for (const it of runOn.items) clusterItems.add(it);
  }
  // `assists.statAppend`: boxes on the block's page holding what the book prints of the line apart from it, a repertoire
  // or an equipment list, read after the block so the row's spans reach them. The prose keeps them too.
  const lineBoxes = [blockBox, ...(runOn ? [runOn.box] : []), ...(assists.statAppend ?? [])];
  // The label is claimed with the block and is no part of the clause. A row
  // that spells it drops the run by its text; one that may not drops it by its
  // ORDINAL. A label the printer merged with the clause loses its leading
  // characters by COUNT either way; a split one names its own runs.
  fields.statline = withFixes(
    {
      op: "value", page: statPage, pattern: "statline",
      ...(merged || label == null ? {} : { dropText: collapse(labelRun.str) }),
      ...(lineBoxes.length > 1 ? { boxes: lineBoxes } : { box: blockBox }),
    },
    spd,
    drop ?? (!merged && label == null ? new Set([labelRun]) : null),
    strip ?? (merged ? new Map([[labelRun, labelLength]]) : null),
  );

  // A line that prints the name past its opening states the name's own run (`assists.nameAt`).
  const named = /** @type {{str: string, x: number, y: number}} */ (namedRunOf(spd, assists.nameAt, statPage) ?? labelRun);
  if (!opened) {
    // A bare roster block is one that nothing above NAMES. Where the label's own
    // column carries a punctuation-free line spelling the entry's name words in
    // order, that line is the entry's printed runin: the entry has an intro, and
    // this arm — which flows no prose — ships it without one. Such an entry
    // belongs on the runin path (anchor.runin, carrying the title the line prints
    // where it differs from the display name). This warns rather than throws: a
    // throw here is caught per entry and drops the entry from the cookbook, which
    // trades a missing paragraph for a missing NPC.
    // A row that may not spell its name is held to the label's own words, which
    // the page supplies.
    const nameWords = label == null ? named.str.replace(/\s*:\s*$/, "") : entry.name;
    const nameRe = new RegExp(collapse(nameWords).split(" ").map(axFold).filter(Boolean).join(".*"));
    const ownName = toLines(
      spd.items.filter(
        (it) => axBody(spd, it) && it.x >= sColX0 && it.x <= sColX1 && it.y > axTop(spd) && it.y < labelRun.y - 2,
      ),
    ).find((ln) => {
      const runs = [...ln.items].sort((p, q) => p.x - q.x).map((i) => i.str);
      return !/[.,;:!?]/.test(runs.join(" ")) && nameRe.test(axFold(runs.join("")));
    });
    if (ownName) {
      warn(
        `${entry.id}: anchorAtStatline, but p.${statPage} prints its own name line at y${ownName.y.toFixed(1)} `
        + "— anchor on that runin so the intro prose is reachable",
      );
    }
    // The name IS the label as printed — always right by construction, where a
    // display name may normalize nicknames away. A row that spells its label
    // checks it as words; one that may not has its box proven here by the label's key.
    if (label == null) {
      // A key answers to the label's letters and no others, so the box holds
      // the ORIGIN of the label's run and nothing else: the clause's first run
      // starts within a point of where the label ends.
      const box = { x0: named.x - 2, x1: named.x + 2, y0: named.y - 2.5, y1: (foot ?? named).y + 2.5 };
      const nameFixes = nameFixesOf(named, foot != null, assists.nameAt != null);
      fields.name = { op: "heading", page: statPage, box, hash: String(entry.anchor.hash), ...(nameFixes && { fixes: nameFixes }) };
      const inBox = runsIn(spd, fields.name);
      if (inBox[0] !== named || inBox.length !== (foot ? 2 : 1) || printKey(joinRuns(inBox)) !== fields.name.hash) {
        throw new Error(`the label's box on p.${statPage} does not read back to the anchor hash`);
      }
    } else {
      const box = { x0: labelRun.x - 3, x1: labelRun.x + (labelRun.w ?? 60) + 3, y0: labelRun.y - 5, y1: labelRun.y + 5 };
      fields.name = { op: "expect", page: statPage, box, text: label.replace(/\s*:\s*$/, "").slice(0, 60) };
    }
  } else {
    // Residents stack name-over-name with nothing display-size between them:
    // the entry's own statline (same page AND column as the anchor) ends the
    // prose, and every sibling npc's anchor is a stop line (plus any
    // chef-authored assists.stopLines, e.g. a section runin). `noDescStop`
    // opts out for blocks whose prose legitimately continues past the block
    // (a caster's spell appendix, which runs on past the block).
    const sameColBlock = statPage === page && sCol === a.col && labelRun.y > a.endY;
    const flowOpts = {
      stops: bookCtx?.npcStops?.filter((s) => s.id !== entry.id) ?? [],
      stopKeys: assists.stopKeys ?? [],
      ...(sameColBlock && !assists.noDescStop ? { stopYOnce: labelRun.y - 4 } : {}),
    };
    const segs = await axFlow(doc, entry, assists, { page, pd, cols, col: a.col, endY: a.endY }, clusterItems, flowOpts);
    // What another page prints of the person (`assists.bodyBoxes`) stands before what the block's page does.
    segs.unshift(...await boxSegs(doc, assists.bodyBoxes ?? []));
    const { paras } = axParas(segs, page, { iconTags: entry.book === "ax2", joinTurns: assists.joinTurns === true });
    if (paras.length) fields.description = { op: "text", page, paras: appendFrames(paras, assists, pd) };
  }

  if (assists.artName) {
    const art = await axPickArt(doc, fields, [], assists);
    if (art) fields.art = art;
  }
  // A person the page prints in full whose book states its weapons by position
  // (`weapons`, one span per weapon over the executed line's attack and damage
  // texts) points only at characters of the texts the shipped executor reads.
  // The spans are proven against them. Such a book's person with no `weapons`
  // is refused.
  // A row may state its equipment list the same way (`equipment`, one span per
  // piece over the line's whole printed text), proven alike.
  let weaponsOut = null;
  let equipmentOut = null;
  if (entry.weapons !== undefined || entry.equipment !== undefined || personFactsRowProblems(entry.id, {}, entry.facts) !== null || (entry.book === WEAPONS_BOOK && entry.meta?.actor === "character")) {
    if (entry.weapons === undefined && entry.book === WEAPONS_BOOK && entry.meta?.actor === "character") throw new Error("weapons: a person of this book states its weapons by position and this row states none");
    const sl = await executedLine(doc, entry, fields);
    if (entry.weapons !== undefined) {
      const texts = attackTexts(sl);
      const problems = weaponSpanProblems(entry.weapons, texts);
      if (problems.length) throw new Error(`weapons: ${problems.join("; ")}`);
      weaponsOut = { spans: entry.weapons };
    }
    equipmentOut = provenEquipment(entry, sl);
    // A person `transforms/person-facts.mjs` states the class, level, save and proficiencies of is proven against the line.
    const factProblems = personFactsRowProblems(entry.id, sl, entry.facts);
    if (factProblems?.length) throw new Error(`person facts: ${factProblems.join("; ")}`);
  }
  const out = {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), ...(weaponsOut ? { weapons: weaponsOut } : {}), ...(equipmentOut ? { equipment: equipmentOut } : {}), ...(entry.facts ? { facts: entry.facts } : {}), fields,
  };
  const skipsOut2 = await axResidueAll(doc, entry.id, fields, { [page]: pd });
  axAssistSkips(skipsOut2, assists, page);
  if (Object.keys(skipsOut2).length) out._skips = skipsOut2;
  return out;
}

/**
 * One grid band's row paragraphs (`assists.grid`, or one entry of
 * `assists.grids`), each `{box, section, page?, fixes?}`. Rows are found by
 * die line, by `centerDies` (a die printed vertically centred in its cell
 * mirrors the cell's top line onto its bottom line), or by authored `bands`
 * ([y0, y1] pairs, one die each). A die the printer fused with the first run
 * of its cell ("15 The members…") is read off the run's head and stripped
 * from the text by character count. A row whose cell column holds no run
 * throws, naming the die, unless the band carries `keepEmpty`: the row then
 * ships `empty: true`, which the executor reads as a row with no text. A die
 * cell printed "<n> or less", "<n> or more", "<n>-" or "<n>+" ships its row under `r<n>` with
 * `open: "below"` or `open: "above"`: the executor does not carry the mark, so
 * the import reads it off the compiled paragraph and widens that result's range
 * on the open side. A band with `dieStop` reads a die the book closes with a
 * full stop ("7."). A band with `continues` (rows found by die line) reads the
 * lines above its first die as the rest of the row the band before it ended
 * on, a row the print carried over a column or page turn.
 * @param {{items: object[]}} gpd the band's page data
 * @param {object} g the band's assist
 * @param {{entryId: string, gpage: number, page: number, after?: string}} where the entry, the band's page, the entry's page, and the section of the row the band before this one ended on
 * @returns {object[]}
 */
export function gridBandParas(gpd, g, { entryId, gpage, page, after }) {
  const rows = [];
  const lead = [];
  // A run in the die column that is a die ("12", "3-4", "8, 18", "1 or less"),
  // or opens with one and a space before its cell's text: `{label, fusedLen}`
  // (and `open` for a die bounded on one side), or null.
  const dieOf = (it) => {
    if (it.x < g.dieX0 || it.x > g.dieX1) return null;
    const s = (g.dieStop === true ? it.str.replace(/\.\s*$/, "") : it.str).trim();
    if (AX_DIE_RE.test(s)) return { label: s, fusedLen: 0 };
    const open = AX_DIE_OPEN.exec(s);
    if (open) return { label: open.groups.die, fusedLen: 0, open: open.groups.over || open.groups.plus ? "above" : "below" };
    const m = AX_DIE_FUSED.exec(it.str);
    return m ? { label: m[1].trim(), fusedLen: m[0].length } : null;
  };
  const isDie = (it) => dieOf(it) != null;
  if (g.bands) {
    // Authored row bands, for a cell whose leading is too uneven for the
    // mirror cut below to find its bottom line.
    g.bands.forEach(([y0, y1], i) => {
      const dies = gpd.items.filter((it) => it.y >= y0 && it.y <= y1 && isDie(it));
      if (dies.length !== 1) throw new Error(`${entryId}: grid band ${i + 1} [${y0}, ${y1}] on p.${gpage} holds ${dies.length} dice, not one`);
      rows.push({ die: dies[0], band: { y0, y1 } });
    });
  } else if (g.centerDies) {
    // A multi-line cell prints its die VERTICALLY CENTRED, so the die's
    // baseline mirrors the cell's top line onto its bottom line. Rows are cut
    // in order: a row's top is the first line under the row before it, its
    // foot the line nearest the top's mirror about the die, within 3pt. A
    // midpoint cut between dies cannot do this: cells of uneven height put
    // the midpoint inside the taller cell. A line left under the last row
    // means the band's y1 reaches into something else, and errs rather than
    // shipping as a row's tail. A box reaches half the gap towards a
    // neighbour, never more, so two rows never share a run.
    const lines = toLines(gpd.items.filter((it) => it.y >= g.y0 && it.y <= g.y1 && it.x >= g.dieX0 && it.x <= g.cellX1));
    const dies = gpd.items.filter((it) => it.y >= g.y0 && it.y <= g.y1 && isDie(it)).sort((a, b) => a.y - b.y);
    if (!dies.length) throw new Error(`grid dies empty for ${entryId} p.${gpage}`);
    let foot = null;
    for (const die of dies) {
      const label = dieOf(die).label;
      const top = lines.find((ln) => (!foot || ln.y > foot.y + 0.5) && ln.y <= die.y + 2.5);
      if (!top) throw new Error(`${entryId}: die "${label}" at y${Math.round(die.y)} on p.${gpage} has no line of its own under the row before it`);
      const mirror = 2 * die.y - top.y;
      const bottom = lines
        .filter((ln) => ln.y >= die.y - 2.5 && Math.abs(ln.y - mirror) <= 3)
        .sort((a, b) => Math.abs(a.y - mirror) - Math.abs(b.y - mirror))[0];
      if (!bottom) {
        throw new Error(`${entryId}: die "${label}" at y${Math.round(die.y)} on p.${gpage} mirrors its top line y${Math.round(top.y)} onto y${Math.round(mirror)}, where no line prints`);
      }
      const next = lines.find((ln) => ln.y > bottom.y + 0.5);
      const above = foot ? (top.y - foot.y) / 2 : 4;
      const below = next ? (next.y - bottom.y) / 2 : 4;
      rows.push({ die, band: { y0: top.y - Math.min(4, above - 0.5), y1: bottom.y + Math.min(4, below - 0.5) } });
      foot = bottom;
    }
    const tail = lines.find((ln) => ln.y > foot.y + 0.5);
    if (tail) throw new Error(`${entryId}: a line at y${Math.round(tail.y)} on p.${gpage} follows the last row of the band ending at y${g.y1}`);
  } else {
    for (const ln of toLines(gpd.items.filter((it) => it.y >= g.y0 && it.y <= g.y1 && it.x >= g.dieX0 && it.x <= g.cellX1))) {
      const die = ln.items.find(isDie);
      const cellRuns = ln.items.filter((it) => it.x >= g.cellX0 && it.x <= g.cellX1);
      if (die) rows.push({ die, lines: [ln], cellRuns: [...cellRuns] });
      else if (rows.length && cellRuns.length) {
        rows.at(-1).lines.push(ln);
        rows.at(-1).cellRuns.push(...cellRuns);
      } else if (g.continues === true && cellRuns.length) lead.push(ln);
    }
  }
  if (!rows.length) throw new Error(`grid rows empty for ${entryId} p.${gpage}`);
  const paras = [];
  if (lead.length) {
    if (!after) throw new Error(`${entryId}: grid band on p.${gpage} continues a row, and no row comes before it`);
    paras.push(withFixes({ box: { x0: g.cellX0, x1: g.cellX1, y0: lead[0].y - 4, y1: lead.at(-1).y + 4 }, section: after, ...(gpage !== page ? { page: gpage } : {}) }, gpd));
  }
  for (const r of rows) {
    // No x padding: neighbouring result columns abut, and a run starting on
    // the shared edge must fall in exactly one entry's cell band. A fused die
    // run starts in the die column and IS the cell's text, so its row's box
    // reaches the die column whether or not the band claims its dies.
    const { label: die, fusedLen, open } = dieOf(r.die);
    const x0 = g.claimDie || fusedLen ? g.dieX0 : g.cellX0;
    const [y0, y1] = r.band ? [r.band.y0, r.band.y1] : [r.lines[0].y - 4, r.lines.at(-1).y + 4];
    const para = {
      box: { x0, x1: g.cellX1, y0, y1 },
      section: `r${die.replaceAll(/\s*[-–]\s*/g, "-").replaceAll(/\s*,\s*/g, ",")}`,
      ...(open ? { open } : {}),
    };
    if (gpage !== page) para.page = gpage;
    // The cell column alone decides emptiness: a claimed die is in the box
    // but is not the row's text.
    if (!fusedLen && !runsIn(gpd, { box: { x0: g.cellX0, x1: g.cellX1, y0, y1 } }).length) {
      if (g.keepEmpty !== true) {
        throw new Error(`${entryId}: grid row "${die}" on p.${gpage} has no cell text — a mis-measured cell column, or a row printed empty (keepEmpty)`);
      }
      para.empty = true;
    }
    const drop = g.claimDie && !fusedLen ? new Set([r.die]) : null;
    const strip = fusedLen ? new Map([[r.die, fusedLen]]) : null;
    paras.push(withFixes(para, gpd, drop, strip));
  }
  return paras;
}

// A detail opener's key: "2", "3-4", "3–4".
const DETAIL_KEY = String.raw`(\d+(?:\s*[-–]\s*\d+)?)`;
// A pure key heading the paragraph — "(2)", "(3-4):", "5." — after an
// optional bullet glyph. The whole match is dropped from the text.
const DETAIL_PURE = new RegExp(String.raw`^\s*(?:[»•·▪►‣]\s*)?(?:\(\s*${DETAIL_KEY}\s*\)\s*[.:]?|${DETAIL_KEY}\s*[.:)])(?!\d)`);
// A key closing a run of heading words — "… ENCOUNTERS 1-2." — kept whole.
const DETAIL_HEADED = new RegExp(String.raw`^\s*([^\d()]*[A-Za-z][^\d()]*?)\s*${DETAIL_KEY}\s*[.:](?!\d)`);

/** The key a paragraph's first line opens with, as a section label, or null. */
function detailKeyOf(text) {
  const pure = DETAIL_PURE.exec(text);
  if (pure) return { section: `r${(pure[1] ?? pure[2]).replace(/\s*[-–]\s*/, "-")}`, end: pure[0].length };
  const headed = DETAIL_HEADED.exec(text);
  if (!headed) return null;
  // Heading words are set in capitals; a body line that happens to end a
  // sentence on a number is mostly lower case. Small capitals extract as
  // stray lower-case letters, so the test is a majority, not every letter.
  const letters = headed[1].replaceAll(/[^A-Z]/gi, "");
  const upper = letters.replaceAll(/[^A-Z]/g, "").length;
  if (letters.length < 2 || upper / letters.length < 0.6) return null;
  return { section: `r${headed[2].replace(/\s*[-–]\s*/, "-")}`, end: 0 };
}

/**
 * A roll table's detail blocks (`assists.details = {by, regions}`): the text
 * explaining each row, printed beside the table or on following pages, read
 * as the existing paragraph builder reads any flow and appended to the rows.
 *
 * A line that opens with a row's key opens that row's block, and starts a
 * paragraph of its own wherever the paragraph builder set it: `by: "number"`
 * reads a die key ("(2)", "(3-4):", or one closing a run of heading words),
 * `by: "name"` a run-in label ending in ":" whose folded letters equal, or
 * begin with, the row's folded cell text (the longest cell wins). Every later
 * line belongs to the open block, across regions too, until the next opener.
 * A key or label that opens nothing — it matches no row, its row already has
 * a block, or (by number) its row comes no later than the open one — stays
 * in the open block as text: a sub-table's own numbering and a stat line's
 * run-in label are that shape. One heading a built paragraph is counted
 * `unmatched`; one inside a paragraph is not counted. Paragraphs before the
 * first opener are left unread and counted `skipped`. A region with no text
 * or overlapping the rows throws. A pure key that opens a block is dropped
 * from the text; heading words and labels stay.
 *
 * Detail paragraphs carry their row's section and `detail: true`, and follow
 * that row's own paragraphs; a row with no block keeps none.
 * @param {Map<number, {items: object[]}>} pages page data for every region's page and every row paragraph's page
 * @param {{by: "number"|"name", regions: {page: number, x0: number, x1: number, y0: number, y1: number}[]}} details
 * @param {object[]} rowParas the compiled row paragraphs, in row order
 * @param {number} page the entry's page, which a paragraph on it does not name
 * @param {string} entryId named in errors
 * @returns {{paras: object[], unmatched: number, skipped: number}} the row paragraphs with each row's detail paragraphs after it, and the counts above
 */
export function rollTableDetails(pages, details, rowParas, page, entryId) {
  const pageOf = (p) => p.page ?? page;
  // Each row's position, for the row order number keys must keep.
  const order = new Map();
  for (const p of rowParas) if (!order.has(p.section)) order.set(p.section, order.size);
  let unmatched = 0;
  let skipped = 0;
  // Name keys are the row's text exactly as a seat will read it.
  const byName = new Map();
  if (details.by === "name") {
    const text = new Map();
    for (const p of rowParas) {
      if (p.empty) continue;
      const t = joinRuns(runsIn(pages.get(pageOf(p)), p), p.fixes ?? {});
      text.set(p.section, `${text.get(p.section) ?? ""}${t}`);
    }
    for (const [section, t] of text) {
      const key = axFold(t);
      if (key) byName.set(key, byName.has(key) ? null : section);
    }
  }
  const blocks = new Map();
  let open = null;
  /**
   * One line, its runs in x order, read as an opener against the blocks
   * opened so far: `keyed` when it carries a key or label at all, `section`
   * when that opens a block, and the runs of a pure key to drop or strip.
   */
  const detailOpener = (line) => {
    const out = { keyed: false, section: null, drop: new Set(), strip: new Map() };
    if (details.by === "name") {
      // The label is the leading runs up to the first that ends in ":".
      let label = null;
      let acc = "";
      for (const r of line.slice(0, 4)) {
        acc += r.str;
        if (/:\s*$/.test(r.str)) {
          label = acc;
          break;
        }
        if (r.str.includes(":")) break;
      }
      const fold = label == null ? "" : axFold(label);
      if (!fold) return out;
      out.keyed = true;
      // A cell may print a shorter name than the label explaining it, so a
      // label that STARTS WITH a row's fold is that row's; the longest such
      // row wins. A label shorter than every cell matches nothing.
      const key = byName.has(fold) ? fold : [...byName.keys()].filter((k) => fold.startsWith(k)).sort((a, b) => b.length - a.length)[0];
      const hit = key === undefined ? null : byName.get(key);
      if (hit && !blocks.has(hit)) out.section = hit;
      return out;
    }
    const key = detailKeyOf(line.map((r) => r.str).join(""));
    if (!key) return out;
    out.keyed = true;
    // Detail blocks print in row order, so a key at or before the open row's
    // is a sub-table's own numbering, not an opener.
    if (!order.has(key.section) || blocks.has(key.section) || (open != null && order.get(key.section) <= order.get(open))) return out;
    out.section = key.section;
    let at = 0;
    for (const r of line) {
      if (at >= key.end) break;
      if (at + r.str.length <= key.end) out.drop.add(r);
      else out.strip.set(r, key.end - at);
      at += r.str.length;
    }
    return out;
  };
  details.regions.forEach((region, ri) => {
    const pd = pages.get(region.page);
    const inRegion = (it) => it.x >= region.x0 && it.x <= region.x1 && it.y >= region.y0 && it.y <= region.y1;
    const items = pd.items.filter(inRegion);
    if (!items.length) throw new Error(`${entryId}: details region ${ri + 1} on p.${region.page} holds no text`);
    const rowRuns = new Set(rowParas.filter((p) => pageOf(p) === region.page).flatMap((p) => runsIn(pd, p)));
    if (items.some((it) => rowRuns.has(it))) throw new Error(`${entryId}: details region ${ri + 1} on p.${region.page} overlaps the table's rows`);
    const prose = items.filter((it) => it.h > AX_BODY_MAX_H || axBody(pd, it));
    const { paras } = axParas([{ page: region.page, pd, x0: region.x0, x1: region.x1, items: prose }], page);
    for (const built of paras) {
      // Every line is read as a possible opener, in order, so a column set
      // without a gap between its entries still splits at each one. A
      // paragraph's interior line that opens a block starts a paragraph of
      // its own; one that opens nothing stays where it is, uncounted.
      const lines = toLines(runsIn(pd, built)).map((ln) => ({ y: ln.y, items: [...ln.items].sort((a, b) => a.x - b.x) }));
      const segs = [];
      lines.forEach((ln, li) => {
        const hit = detailOpener(ln.items);
        if (li === 0) {
          if (hit.keyed && !hit.section) unmatched++;
          segs.push({ lines: [ln], hit, block: hit.section ?? open });
        } else if (hit.section) {
          segs.push({ lines: [ln], hit, block: hit.section });
        } else {
          segs.at(-1).lines.push(ln);
        }
        if (hit.section) {
          blocks.set(hit.section, []);
          open = hit.section;
        }
      });
      segs.forEach((seg, si) => {
        if (seg.block == null) {
          skipped++;
          return;
        }
        // An unsplit paragraph keeps the builder's box; a split one takes line
        // bands that reach half the gap to a neighbouring line, never more.
        const top = seg.lines[0].y;
        const foot = seg.lines.at(-1).y;
        const prev = segs[si - 1]?.lines.at(-1).y;
        const next = segs[si + 1]?.lines[0].y;
        const bounds = axBoundsOf(built);
        const y0 = prev == null ? bounds.y0 : top - Math.min(4, (top - prev) / 2 - 0.5);
        const y1 = next == null ? bounds.y1 : foot + Math.min(4, (next - foot) / 2 - 0.5);
        // A paragraph boxed around an aside keeps its line boxes, cut to the band.
        const read = built.boxes
          ? { boxes: built.boxes.map((b) => ({ ...b, y0: Math.max(b.y0, y0), y1: Math.min(b.y1, y1) })).filter((b) => b.y0 <= b.y1) }
          : { box: { x0: bounds.x0, x1: bounds.x1, y0, y1 } };
        const para = { ...read, ...(built.page ? { page: built.page } : {}), section: seg.block, detail: true };
        const { drop, strip } = seg.hit;
        blocks.get(seg.block).push(withFixes(para, pd, drop.size ? drop : null, strip.size ? strip : null));
      });
    }
  });
  const out = [];
  rowParas.forEach((p, i) => {
    out.push(p);
    if (rowParas[i + 1]?.section === p.section || !blocks.has(p.section)) return;
    out.push(...blocks.get(p.section));
    blocks.delete(p.section);
  });
  return { paras: out, unmatched, skipped };
}

/**
 * kind.rolltable — two printed shapes.
 * GRID (assists.grid = {page, y0, y1, dieX0, dieX1, cellX0, cellX1,
 * claimDie?, keepEmpty?, and one of centerDies|bands?} — see
 * gridBandParas): a die column beside result columns; one register
 * entry per result column. Rows cluster on lines that carry a die run; the die
 * value is read OFFLINE into the row's section label (r<lo> / r<lo>-<hi>) —
 * structure, like a page number — while the row text stays lazy.
 * LIST (default): the entry's own flowed prose where each row opens with an
 * "<n>:" run; the intro paragraphs before row 1 become `description` and the
 * roll formula materializes from them (or assists.rollAt).
 * Either shape takes `assists.details` (rollTableDetails); its regions are
 * kept out of the entry's own flow.
 * `assists.descStopY` is a y, or a list of them for a description that turns
 * a column: the first bounds the anchor's column, and each later one bounds the
 * column after it (read from the column's top), so the flow ends where the
 * list does. A list-shape table's flow takes the first alone.
 * @param {object} doc the opened book
 * @param {object} entry the register row
 * @param {object} kindRow the kind's registry row (unused: the shape is the entry's own assists)
 * @returns {Promise<object>} the cookbook entry
 */
export async function compileRollTable(doc, entry, kindRow) {
  const assists = entry.assists ?? {};
  const page = entry.pages[0];
  const fields = {};
  const skipsOut = {};
  let pd;
  let opened = null;
  if (assists.nameExpect) {
    // Anchor-less mode: some tables' only printed name is a small-caps column
    // header cell (the AX2 wandering grid). The expect box is chef geometry;
    // the executor's fold-compare absorbs the small-caps casing. A header that
    // is an instruction rather than a name is proven here by a key of its letters
    // (`hash`), so its words stay out of the cookbook, and names nothing, so
    // the table keeps the row's name.
    const ne = assists.nameExpect;
    pd = await pageItems(doc, ne.page ?? page);
    fields.name = ne.hash != null
      ? withFixes({ op: "heading", page: ne.page ?? page, box: ne.box, hash: String(ne.hash), names: false }, pd)
      : { op: "expect", page: ne.page ?? page, box: ne.box, text: ne.text ?? entry.name };
    if (ne.hash != null && printKey(joinRuns(runsIn(pd, fields.name), fields.name.fixes)) !== fields.name.hash) {
      throw new Error(`${entry.id}: the header on p.${ne.page ?? page} does not read back to the nameExpect hash`);
    }
  } else {
    opened = await axOpen(doc, entry);
    pd = opened.pd;
    fields.name = opened.name;
  }

  // The detail regions are the rows' text, never the entry's own flow.
  const regions = assists.details?.regions ?? [];
  const descStops = [].concat(assists.descStopY ?? []);
  const flowAssists = {
    ...assists,
    descStopY: descStops[0],
    ...(regions.length ? { excludeBoxes: [...(assists.excludeBoxes ?? []), ...regions] } : {}),
  };
  const gridList = assists.grids ?? (assists.grid ? [assists.grid] : null);
  if (gridList) {
    // Several grid configs merge into ONE table: a d% table printed as two
    // side-by-side halves, or a grid continuing onto the next page. Rows keep
    // config order, which is the printed reading order.
    const paras = [];
    for (const g of gridList) {
      const gpage = g.page ?? page;
      const gpd = await pageItems(doc, gpage);
      paras.push(...gridBandParas(gpd, g, { entryId: entry.id, gpage, page, after: paras.at(-1)?.section }));
      if (g.headerSkip) (skipsOut[gpage] ??= []).push({ x0: g.dieX0 - 2, x1: g.cellX1 + 2, y0: g.headerSkip[0], y1: g.headerSkip[1], reason: "table-header" });
    }
    fields.rows = { op: "text", page, paras };
    // An anchored grid table may carry section intro prose above/before the
    // grid (bounded by assists.descStopY, which also ends the flow).
    if (opened) {
      const segs = await axFlow(doc, entry, flowAssists, { page, pd, cols: opened.cols, col: opened.a.col, endY: opened.a.endY });
      // Each stop after the first bounds the next column, whose flow starts at
      // the column's top.
      for (let i = 1; i < descStops.length; i++) {
        const col = opened.a.col + i;
        if (col >= opened.cols.length) throw new Error(`${entry.id}: descStopY names column ${i + 1} after the anchor's, and p.${page} has no such column`);
        segs.push(...(await axFlow(doc, entry, { ...flowAssists, descStopY: descStops[i] }, { page, pd, cols: opened.cols, col, endY: axTop(pd) - 2 })));
      }
      const { paras: dparas } = axParas(segs, page, { iconTags: entry.book === "ax2" });
      if (dparas.length) fields.description = { op: "text", page, paras: dparas };
    }
  } else if (!opened) {
    throw new Error(`${entry.id}: list-shape rolltable needs a heading anchor (no assists.nameExpect shortcut)`);
  } else {
    const { cols, a } = opened;
    // LIST shape: rows come out of the entry's own flow. A row that runs past
    // its column's foot continues in the next segment, so each row holds
    // PORTIONS (one per segment touched) that ship as sibling paras under the
    // same r<range> section.
    const segs = await axFlow(doc, entry, flowAssists, { page, pd, cols, col: a.col, endY: a.endY });
    const intro = [];
    const rows = [];
    for (const seg of segs) {
      const lines = toLines(seg.items).map((ln) => ({
        y: ln.y,
        x0: Math.min(...ln.items.map((i) => i.x)),
        items: [...ln.items].sort((a, b) => a.x - b.x),
      }));
      for (const ln of lines) {
        const first = ln.items[0];
        // "80+:" is a row open above, as a grid's "<n>+" die is.
        const m = /^(\d+(?:\s*[-–]\s*\d+)?)(?<plus>\+)?\s*:$/.exec(first.str.trim());
        // The printer sometimes fuses the anchor with its text ("8: A frail…"
        // in one run) — a fused anchor still starts a row; its digits strip by
        // CHARACTER COUNT instead of a whole-run drop.
        const fused = m ? null : /^(\d+(?:\s*[-–]\s*\d+)?)(\s*:\s*)\S/.exec(first.str);
        if (m || fused) {
          const g = m ?? fused;
          rows.push({
            range: g[1].replace(/\s*[-–]\s*/, "-"),
            open: Boolean(m?.groups?.plus),
            anchor: first,
            fusedLen: fused ? g[1].length + g[2].length : 0,
            portions: [{ seg, lines: [ln] }],
          });
        } else if (rows.length) {
          const row = rows.at(-1);
          const last = row.portions.at(-1);
          if (last.seg === seg) last.lines.push(ln);
          else row.portions.push({ seg, lines: [ln] });
        } else {
          intro.push({ ln, seg });
        }
      }
    }
    if (!rows.length) throw new Error(`no "<n>:" rows under "${entry.name}" p.${page}`);
    if (intro.length) {
      const iSegs = new Map();
      for (const { ln, seg } of intro) {
        if (!iSegs.has(seg)) iSegs.set(seg, []);
        iSegs.get(seg).push(...ln.items);
      }
      const iParas = axParas([...iSegs.entries()].map(([seg, items]) => ({ ...seg, items })), page, {});
      if (iParas.paras.length) {
        fields.description = { op: "text", page, paras: iParas.paras };
        if (!assists.rollAt) {
          const p0 = iParas.paras[0];
          fields.roll = { op: "value", page: p0.page ?? page, pattern: "dice", box: p0.box };
        }
      }
    }
    fields.rows = {
      op: "text", page,
      paras: rows.flatMap((r) =>
        r.portions.map((portion, pi) => {
          const para = {
            box: {
              x0: portion.seg.x0, x1: portion.seg.x1,
              y0: portion.lines[0].y - 3, y1: portion.lines.at(-1).y + 3,
            },
            section: `r${r.range}`,
            ...(r.open && { open: "above" }),
          };
          if (portion.seg.page !== page) para.page = portion.seg.page;
          const strip = pi === 0 && r.fusedLen ? new Map([[r.anchor, r.fusedLen]]) : null;
          return withFixes(para, portion.seg.pd, pi === 0 && !r.fusedLen ? new Set([r.anchor]) : null, strip);
        }),
      ),
    };
  }
  let detailsRead = null;
  if (assists.details) {
    const pages = new Map();
    for (const p of new Set([...regions.map((r) => r.page), ...fields.rows.paras.map((r) => r.page ?? page)])) {
      pages.set(p, await pageItems(doc, p));
    }
    detailsRead = rollTableDetails(pages, assists.details, fields.rows.paras, page, entry.id);
    fields.rows.paras = detailsRead.paras;
  }
  Object.assign(fields, countCells(assists, page));
  if (assists.rollAt) {
    fields.roll = { op: "value", page: assists.rollAt.page ?? page, pattern: "dice", box: assists.rollAt.box };
  }
  const out = {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), fields,
  };
  // The compile summary's account of the details; it never ships.
  if (detailsRead) {
    const detailed = new Set(detailsRead.paras.filter((p) => p.detail).map((p) => p.section));
    const rows = new Set(detailsRead.paras.map((p) => p.section));
    out._details = { unmatched: detailsRead.unmatched, skipped: detailsRead.skipped, without: rows.size - detailed.size };
  }
  const rSkips = await axResidueAll(doc, entry.id, fields, { [fields.name.page ?? page]: pd });
  for (const [p, boxes] of Object.entries(rSkips)) skipsOut[p] = [...(skipsOut[p] ?? []), ...boxes];
  axAssistSkips(skipsOut, assists, page);
  if (Object.keys(skipsOut).length) out._skips = skipsOut;
  return out;
}

/** Where a stat value's turned line stands under its label, in points: past half a line, within a line and its lead; then the clear space the row's box leaves below it and the next row's above. */
const TURN = { off: 9, reach: 16, foot: 2, above: 3 };

/**
 * kind.monsterLegacy — the ACKS I appendix block: a label column with one
 * value column per variant. Single-variant entries claim the labels too
 * (dropText per row, exactly the MM stat treatment); with assists.variantCol
 * the entry claims only its variant's x-band and the FIRST variant of the
 * block also claims labels.
 */
async function compileLegacyMonster(doc, entry, kindRow) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  const fields = { name };
  const colX0 = cols[a.col] - AX_HANG - 2;
  const colX1 = cols[a.col + 1] ? cols[a.col + 1] - AX_HANG - 3 : axRight(pd);
  // Some variant blocks span the FULL page width above two-column prose (the
  // eight-variant animal mummies): the block machinery then reads the whole
  // width while the prose flow keeps the page's real columns.
  const bX1 = assists.blockFullWidth ? pd.width - 34 : colX1;
  const rowsMap = kindRow.fields.stats.rows;
  // Case-insensitive: "% in Lair:" prints lowercase on some pages. A label may
  // close with a period ("Wilderness Enc.:") or weld its value onto the colon
  // ("Armor Class:0"); the welded value is read back off the label's own run.
  const labelRe = new RegExp(`^(${Object.keys(rowsMap).map((k) => k.replaceAll(/[%()]/g, "\\$&")).join("|")})\\.?\\s*:\\s*(\\S+)?$`, "i");
  const rowsMapLower = Object.fromEntries(Object.entries(rowsMap).map(([k, v]) => [k.toLowerCase(), v]));
  // A page may stack SEVERAL variant blocks under one heading (MUMMY, ANIMAL
  // prints eight variants as two four-column blocks); assists.statBlockY pins
  // this entry to its block's y-band.
  const blockLo = assists.statBlockY?.[0] ?? a.endY;
  const blockHi = assists.statBlockY?.[1] ?? axFoot(pd);
  const labels = pd.items
    .filter((it) => axBody(pd, it) && it.x >= colX0 && it.x <= bX1 && it.y > blockLo && it.y < blockHi && labelRe.test(collapse(it.str)))
    .sort((x, y) => x.y - y.y);
  if (!labels.length) throw new Error(`no legacy stat labels under "${entry.name}" p.${page}`);
  const blockY0 = labels[0].y;
  const blockY1 = labels.at(-1).y;

  // Variant headers sit between the heading (or block band top) and the first
  // label row.
  const variantRuns = toLines(
    pd.items.filter((it) => axBody(pd, it) && it.x >= colX0 && it.x <= bX1 && it.y > (assists.statBlockY ? blockLo : a.endY + 2) && it.y < blockY0 - 3),
  ).flatMap((ln) => ln.items).sort((x, y) => x.x - y.x);
  // A label the kind does not list leaves its row inside the header band, and
  // the variant bands are then cut on that row's values: name it instead.
  const strayLabel = variantRuns.find((r) => /^[A-Z%][^:]{1,24}:$/i.test(collapse(r.str)) && r.x < labels[0].x + 4);
  if (strayLabel) throw new Error(`stat label "${collapse(strayLabel.str)}" above the block is not a row of ${kindRow.id} (${entry.id} p.${page})`);
  let bandX0;
  let bandX1 = bX1;
  let claimLabels = true;
  if (assists.variantCol) {
    const idx = variantRuns.findIndex((r) => collapse(r.str).toLowerCase() === assists.variantCol.toLowerCase());
    if (idx === -1) throw new Error(`variant column "${assists.variantCol}" not found for ${entry.id}`);
    bandX0 = variantRuns[idx].x - 6;
    if (variantRuns[idx + 1]) bandX1 = variantRuns[idx + 1].x - 6;
    claimLabels = idx === 0;
  } else {
    const valueXs = labels
      .map((l) => pd.items.filter((it) => Math.abs(it.y - l.y) <= 3 && it.x > l.x + l.w + 2 && it.x <= bX1).sort((x, y) => x.x - y.x)[0])
      .filter(Boolean)
      .map((it) => it.x);
    bandX0 = (valueXs.length ? Math.min(...valueXs) : labels[0].x + 60) - 4;
  }

  // A value's own lines are set wider than the rows are, so a line between two
  // labels is the farther one's: under the upper label it is that value turned.
  const turned = labels.map((l, i) => {
    const next = labels[i + 1]?.y ?? Infinity;
    const foot = Math.min(l.y + TURN.reach, next - TURN.off);
    const under = pd.items.filter((it) => axBody(pd, it) && it.x >= bandX0 && it.x <= bX1 && it.y > l.y + TURN.off && it.y < foot && (next === Infinity || it.y - l.y > next - it.y));
    return under.length ? Math.max(...under.map((it) => it.y)) : null;
  });

  labels.forEach((l, i) => {
    const [, printed, welded] = labelRe.exec(collapse(l.str));
    const spec = rowsMapLower[printed.toLowerCase()];
    if (!spec) return;
    // A value can wrap onto a line either side of its label (a four-column
    // block's attack line), so a row's band reaches halfway to its neighbours
    // and its runs join as the page lays them. A label claimed whole is
    // dropped; one welded to its value is stripped through its colon.
    const prev = labels[i - 1]?.y;
    const next = labels[i + 1]?.y;
    const pitch = next != null ? next - l.y : prev != null ? l.y - prev : 13;
    const instr = {
      op: "value", page, pattern: spec.pattern,
      ...(spec.table ? { table: spec.table } : {}),
      box: {
        x0: claimLabels ? l.x - 2 : bandX0,
        x1: bandX1,
        y0: turned[i - 1] != null ? turned[i - 1] + TURN.above : (prev != null ? (prev + l.y) / 2 : l.y - pitch / 2) + 0.5,
        y1: turned[i] != null ? turned[i] + TURN.foot : (next != null ? (l.y + next) / 2 : l.y + pitch / 2) - 0.5,
      },
    };
    if (claimLabels && !welded) instr.dropText = collapse(l.str);
    const strip = claimLabels && welded ? new Map([[l, l.str.indexOf(":") + 1]]) : null;
    fields[`stats.${spec.field}`] = withFixes(instr, pd, null, strip);
  });
  // The variant-header line itself: claimed by the first variant via an expect
  // (integrity: the header should read as the variant name).
  if (assists.variantCol && claimLabels) {
    // covered by the name expect only when adjacent; claim header runs as a skip
    // band instead — they are column captions, not content.
  }

  const segs = await axFlow(doc, entry, { ...assists, descStopY: assists.descStopY }, { page, pd, cols, col: a.col, endY: (assists.descStartY ?? turned.at(-1) ?? blockY1) + 4 });
  const { paras } = axParas(segs, page, {});
  if (paras.length) fields.description = { op: "text", page, paras };

  if (assists.artName) {
    const art = await axPickArt(doc, fields, [], assists);
    if (art) fields.art = art;
  }
  const out = {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), fields,
  };
  const skipsOut2 = await axResidueAll(doc, entry.id, fields, { [page]: pd });
  axAssistSkips(skipsOut2, assists, page);
  if (Object.keys(skipsOut2).length) out._skips = skipsOut2;
  if (entry.attackCells) {
    const { fields: { stats } } = /** @type {{fields: {stats: Record<string, unknown>}}} */ (await executeEntry(doc, probeOf(String(entry.id), entry, fields, ["stats.attacks", "stats.damage"]), { tables: {} }, String(entry.id), {}));
    out.attackCells = proveAttacks(entry.attackCells, { attacks: String(stats.attacks), damage: String(stats.damage) });
  }
  return out;
}

/**
 * The paired instructions of a table whose labels stand in their own column, each centred on its row's lines: a row
 * opens where the gap above a line of text is `gap` points or more, and `x` parts the labels from the text. A region
 * whose leading is too uneven for that states its rows as `bands` ([y0, y1] pairs), and one may part at an `x` of its own.
 * `labelEnd` ends the labels short of the text, past columns another row reads; `cuts` part the text into further cells.
 * @param {unknown} doc the open reference book
 * @param {unknown} first the page of the regions that name none
 * @param {unknown} assists the rows on each page, in reading order, and the two measures
 */
async function datedRows(doc, first, assists) {
  const { rows: regions, dated } = /** @type {{rows: {page?: number, x?: number, x0: number, x1: number, y0: number, y1: number, bands?: [number, number][]}[], dated: {x: number, gap: number, labelEnd?: number, cuts?: number[]}}} */ (assists);
  const labels = /** @type {object[]} */ ([]);
  const rows = /** @type {object[]} */ ([]);
  const { gap, cuts = [] } = dated;
  for (const { page = Number(first), x = dated.x, x0, x1, y0, y1, bands } of regions) {
    const pd = /** @type {{items: {x: number, y: number, str: string}[]}} */ (await pageItems(doc, page));
    const items = pd.items.filter((it) => it.str.trim() && it.x >= x0 && it.x <= x1 && it.y >= y0 && it.y <= y1);
    const tops = /** @type {{y: number}[]} */ (toLines(items.filter((it) => it.x >= x))).map((line) => line.y);
    const opens = tops.filter((y, i) => !i || y - tops[i - 1] >= gap);
    const spans = bands ?? opens.map((top, i) => [top - gap / 2, (opens[i + 1] ?? y1 + gap) - gap / 2]);
    for (const [top, foot] of spans) {
      const band = { y0: top, y1: foot };
      const section = `r${labels.length + 1}`;
      const label = items.find((it) => it.x < x && it.y > band.y0 && it.y < band.y1);
      if (!label) throw new Error(`no label beside the row at y${top} p.${page}`);
      const at = /** @type {(box: object, cell?: string) => object} */ ((box, cell = "") => ({ .../** @type {object} */ (withFixes({ box: { ...box, ...band }, section: section + cell }, pd)), page }));
      labels.push(at({ x0, x1: dated.labelEnd ?? x }));
      for (const [i, from] of [x, ...cuts].entries()) rows.push(at({ x0: from, x1: cuts[i] ?? x1 }, i ? `.${i + 2}` : ""));
    }
  }
  return { labels: { op: "text", page: first, paras: labels }, rows: { op: "text", page: first, paras: rows } };
}

/**
 * The paragraphs a row's `assists.descAppend` states, one frame with its page for each part of text its flow stops short of.
 * @param {unknown} doc the open reference book
 * @param {unknown} assists
 * @returns {Promise<object[]>}
 */
async function statedParas(doc, assists) {
  const { descAppend = [] } = /** @type {{descAppend?: {page: number, continues?: boolean, glue?: boolean, x0: number, x1: number, y0: number, y1: number}[]}} */ (assists);
  return Promise.all(descAppend.map(async ({ page, continues, glue, ...box }) => ({ .../** @type {object} */ (withFixes({ box }, /** @type {unknown[]} */ (await pageItems(doc, page)))), page, ...(continues ? { continues } : {}), ...(glue ? { glue } : {}) })));
}

/**
 * What an entry a block names is read by: its own fields, or, for a creature made from a room's stat line
 * (`lineCreatureOf`), the label and count of that line. Null where nothing compiled, or where the line's
 * creature has an entry of its own.
 * @typedef {Record<string, {fields: Record<string, Instr>, occupantRefs?: Record<string, string|null>}>} Compiled
 * @param {Compiled} compiled
 * @param {string} id
 * @returns {Record<string, Instr>|null}
 */
function namedFields(compiled, id) {
  const { place, index } = lineCreatureOf(id) ?? { place: "", index: "" };
  const { fields = {}, occupantRefs = {} } = compiled[place] ?? {};
  const name = occupantRefs[index] ? undefined : fields[`occupants.${index}.name`];
  // The creature's name is read as printed, not looked up.
  return compiled[id]?.fields ?? (name ? { name: { ...name, table: undefined }, count: fields[`occupants.${index}.count`] } : null);
}

/**
 * The cuts an organisation's block states, with what each reads copied into the
 * organisation's own `fields`, so one press of the entry reads every page they
 * stand on. A cut is authored as `{in?, para?, over?, at, key}`: a letter range of
 * the name, or of one paragraph of the text (with the next box where a column
 * turn splits it, `over`), of the entry `in` names (by default the person the cut
 * is about); it ships as `{field, at, key, cite}`.
 * @typedef {{op?: string, page: number, title?: string, box?: object, boxes?: object[], fixes?: object[], paras?: ({page?: number} & Record<string, unknown>)[]}} Instr
 * @typedef {{in?: string, para?: number, over?: boolean, at: [number, number], key: string}} Cut
 * @typedef {{id: string, title?: Cut, count?: true}} Person
 * @typedef {{leader?: string | Person, members?: (string | Person)[], relations?: {source?: Cut}[], aims?: {text: Cut, when?: Cut, hidden?: boolean}[], nameFrom?: "seat" | Cut, senators?: {id?: string, name: Cut, party: Cut}[], services?: object[], joining?: object, duties?: object[]}} Block
 * @param {Block} block the organisation's block
 * @param {{id: string, book: string, fields: Record<string, Instr>, compiled: Record<string, {fields: Record<string, Instr>}>}} of
 */
function stateCuts(block, { id, book, fields, compiled }) {
  const own = { ...fields };
  /** @type {Map<string, string>} */
  const held = new Map();
  const readOf = (/** @type {Instr} */ instr) => {
    const as = JSON.stringify(instr);
    const name = held.get(as) ?? `read${held.size + 1}`;
    held.set(as, name);
    fields[name] = /** @type {Instr} */ (JSON.parse(as));
    return name;
  };
  const cut = (/** @type {Cut} */ { in: from, para, over, at, key }, person = "") => {
    const src = from ?? person;
    const read = src === id ? own : namedFields(compiled, src);
    if (!read?.name) throw new Error(`a cut reads ${src}, which did not compile`);
    // A table is read by its rows, everything else by its description.
    const body = read.description ?? read.rows;
    const paras = para === undefined ? [] : (body?.paras ?? []).slice(para, para + (over ? 2 : 1));
    const [text, ...rest] = paras;
    if (para !== undefined && !text) throw new Error(`a cut reads paragraph ${para} of ${src}, which has none`);
    const instr = text ? { op: "text", page: text.page ?? body?.page ?? 0, paras: [{ ...text, continues: undefined }, ...rest] } : read.name;
    return { field: readOf(instr), at, key, cite: citeFor(book, instr.page) };
  };
  const counted = (/** @type {string} */ who) => {
    const { name, count } = namedFields(compiled, who) ?? {};
    if (!name) throw new Error(`a count reads ${who}, which did not compile`);
    if (count) return readOf(count);
    const { page, box, boxes, fixes } = name;
    return readOf(/** @type {Instr} */ ({ op: "value", page, pattern: "countParen", stripColon: true, box, boxes, fixes }));
  };
  /** Every cut inside a part of the block, however deep it stands; the rest of the part as authored. */
  const cutAll = (/** @type {unknown} */ part) => {
    if (Array.isArray(part)) return part.map(cutAll);
    if (part === null || typeof part !== "object") return part;
    return "at" in part && "key" in part ? cut(/** @type {Cut} */ (part)) : Object.fromEntries(Object.entries(part).map(([k, v]) => [k, cutAll(v)]));
  };
  const person = (/** @type {string | Person} */ p) => (typeof p === "string" ? p : { ...p, ...(p.title ? { title: cut(p.title, p.id) } : {}), ...(p.count ? { count: counted(p.id) } : {}) });
  return {
    ...block,
    ...(typeof block.nameFrom === "object" ? { nameFrom: cut(block.nameFrom) } : {}),
    ...(block.leader ? { leader: person(block.leader) } : {}),
    ...(block.members ? { members: block.members.map(person) } : {}),
    ...(block.relations ? { relations: block.relations.map((r) => (r.source ? { ...r, source: cut(r.source) } : r)) } : {}),
    ...(block.senators ? { senators: block.senators.map((s) => ({ ...s, name: cut(s.name, s.id), party: cut(s.party, s.id) })) } : {}),
    ...(block.aims ? { aims: block.aims.map((aim) => ({ ...aim, text: cut(aim.text), ...(aim.when ? { when: cut(aim.when) } : {}) })) } : {}),
    ...Object.fromEntries(Object.entries({ services: block.services, joining: block.joining, duties: block.duties }).filter(([, part]) => part).map(([k, part]) => [k, cutAll(part)])),
  };
}

/**
 * kind.settingTable — a sidebar list with no die column and no odds: each row
 * opens with a NAME set in the label face and continues in the body face, on
 * the same line and the lines below it, until the next name. The list has no
 * heading of its own, so `assists.nameExpect` frames the printed column header
 * (the anchor, checked like any expect) and `assists.rows` bounds the rows.
 *
 * Ships two text instructions paired by section (r1, r2, …): `labels`, one box
 * per name, and `rows`, one box per row with the name's run dropped by ordinal
 * — so the binding lays the pairs out as a two-column table without ever
 * having seen the words. The body face is whichever face most of the region's
 * runs are set in; a line opening in any other face opens a row. A table whose
 * labels stand in a column of their own, in the body face, says so with
 * `assists.dated` (`datedRows`).
 */
async function compileSettingTable(doc, entry) {
  const assists = entry.assists ?? {};
  const page = entry.pages[0];
  const ne = assists.nameExpect;
  const region = assists.rows;
  if (!ne?.box || !region) throw new Error(`${entry.id}: settingTable needs assists.nameExpect {box, text} and assists.rows {x0, x1, y0, y1}`);
  const pd = await pageItems(doc, ne.page ?? page);
  const fields = { name: { op: "expect", page: ne.page ?? page, box: ne.box, text: ne.text ?? entry.name } };
  /** @type {(found: object) => object} */
  const made = (found) => ({
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.columns ? { columns: entry.columns } : {}),
    ...(entry.meta ? { meta: entry.meta } : {}), fields: { ...fields, ...found },
  });
  if (assists.dated) return made(await datedRows(doc, page, assists));
  const items = pd.items.filter((it) => it.x >= region.x0 && it.x <= region.x1 && it.y >= region.y0 && it.y <= region.y1);
  const lines = toLines(items).map((ln) => ({ y: ln.y, items: [...ln.items].sort((a, b) => a.x - b.x) }));
  if (!lines.length) throw new Error(`${entry.id}: nothing printed in the rows region p.${page}`);
  const counts = new Map();
  for (const it of items) counts.set(it.alias, (counts.get(it.alias) ?? 0) + 1);
  const body = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  for (const ln of lines) {
    const first = ln.items[0];
    if (first.alias !== body) rows.push({ label: first, lines: [ln] });
    else if (rows.length) rows.at(-1).lines.push(ln);
    else throw new Error(`${entry.id}: the rows region opens on body text, not a label (p.${page} y${ln.y})`);
  }
  if (!rows.length) throw new Error(`${entry.id}: no row labels in the rows region p.${page}`);
  const labels = [];
  const texts = [];
  rows.forEach((r, i) => {
    const section = `r${i + 1}`;
    const next = r.lines[0].items[1];
    const labelEnd = r.label.x + (r.label.w ?? 0);
    // The label box ends halfway to the row's first body run, so a run that
    // starts on the shared edge falls in exactly one of the pair.
    const x1 = next ? (labelEnd + next.x) / 2 : labelEnd + 2;
    labels.push(withFixes({ box: { x0: r.label.x - 2, x1, y0: r.label.y - 3, y1: r.label.y + 3 }, section }, pd));
    const y0 = r.lines[0].y - 3;
    const y1 = r.lines.at(-1).y + 3;
    texts.push(withFixes({ box: { x0: region.x0 - 2, x1: region.x1, y0, y1 }, section }, pd, new Set([r.label])));
  });
  return made({ labels: { op: "text", page, paras: labels }, rows: { op: "text", page, paras: texts } });
}

/**
 * The organisations with each one after those its cuts read, which must have compiled first.
 * @template {{id: string, organisation?: object}} T
 * @param {T[]} entries
 * @returns {T[]}
 */
function inCutOrder(entries) {
  /** @type {Set<T>} */
  const ordered = new Set();
  /** @type {Set<T>} */
  const seen = new Set();
  const visit = (/** @type {T} */ entry) => {
    if (seen.has(entry)) return;
    seen.add(entry);
    const block = JSON.stringify(entry.organisation ?? {});
    for (const other of entries) if (block.includes(`"in":"${other.id}"`)) visit(other);
    ordered.add(entry);
  };
  for (const entry of entries) visit(entry);
  return [...ordered];
}

/**
 * kind.organisation — a body of people a gazetteer introduces in running
 * prose: no heading of its own, only its name set in bold where a sentence
 * first says it. The row ships none of that name, so the run is FOUND by the
 * key of its folded letters (`printKey`) and the entry's name is a `heading`
 * proven here by the same key; a name the line broke is two parts, the second
 * glued on when a hyphen broke a word rather than a space. The description is
 * the paragraph the name stands in — `assists.paras` takes the ones after it
 * too — followed across the column turn when it does not end there. A block
 * that says `nameFrom: "seat"` keeps that run-in as its `anchor` and takes its
 * name from the heading of the place it is seated at.
 *
 * Runs after the book's other entries, like a scene: the block names a seat,
 * holdings, people and quarters by id, and one that did not compile fails the
 * organisation here rather than leaving a Judge a faction seated nowhere.
 */
async function compileOrganisation(doc, entry, compiled) {
  const assists = entry.assists ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const cols = axColumns(pd, assists);
  const hash = String(entry.anchor?.hash ?? "");
  // The last column runs to the margin band, not to the usual body edge: AX3
  // hangs its line-break hyphens in the gutter, past where prose stops.
  const rangeOf = (c) => ({ x0: cols[c] - AX_HANG - 2, x1: cols[c + 1] ? cols[c + 1] - AX_HANG - 3 : pd.width - 36 });
  const bodyOf = (c) => {
    const { x0, x1 } = rangeOf(c);
    return pd.items.filter((it) => axBody(pd, it) && it.x >= x0 && it.x <= x1 && it.y > axTop(pd) && it.y < axFoot(pd));
  };
  const isWord = (it) => !AX_LONE_HYPHEN.test(it.str);

  let fields;
  if (entry.anchor?.as) {
    const opened = await axOpen(doc, entry);
    const segs = await axFlow(
      doc, entry, assists,
      { page, pd: opened.pd, cols: opened.cols, col: opened.a.col, endY: opened.a.endY },
      new Set(),
      { stopKeys: assists.stopKeys ?? [] },
    );
    const { paras } = axParas(segs, page, {});
    if (!paras.length) throw new Error(`no body paragraphs under the organisation's heading on p.${page}`);
    fields = { name: opened.name, description: { op: "text", page, paras } };
  } else {
    let found = null;
    for (let c = 0; c < cols.length && !found; c++) {
      const lines = toLines(bodyOf(c)).map((ln) => [...ln.items].sort((a, b) => a.x - b.x));
      for (let i = 0; i < lines.length && !found; i++) {
        const words = lines[i].filter(isWord);
        const single = words.find((it) => printKey(it.str) === hash);
        if (single) {
          found = { col: c, parts: [{ run: single }] };
          break;
        }
        const last = words.at(-1);
        const next = lines[i + 1]?.find(isWord);
        if (!last || !next || next.y - last.y > 16 || printKey(`${last.str}${next.str}`) !== hash) continue;
        const ownHyphen = /[-‐‑]\s*$/u.test(last.str);
        const hung = lines[i].some((it) => !isWord(it) && it.x > last.x);
        found = { col: c, parts: [{ run: last, mergeHyphen: ownHyphen }, { run: next, glue: ownHyphen || hung }] };
      }
    }
    if (!found) throw new Error(`no run on p.${page} answers to the anchor hash`);

    // A part's box holds the ORIGIN of its one run and nothing else, so the words
    // beside the name on the same line stay out of it.
    const parts = found.parts.map(({ run, glue, mergeHyphen }) => {
      const part = { box: { x0: run.x - 2, x1: run.x + 2, y0: run.y - 2.5, y1: run.y + 2.5 } };
      const inBox = runsIn(pd, part);
      if (inBox.length !== 1 || inBox[0] !== run) throw new Error(`the name's box on p.${page} holds ${inBox.length} runs, not the one it was cut for`);
      if (mergeHyphen) part.fixes = { mergeHyphen: [0] };
      if (glue) part.glue = true;
      return part;
    });
    const read = parts.reduce((title, part) => {
      const piece = joinRuns(runsIn(pd, part), part.fixes).replaceAll(/\s+/g, " ").trim();
      return title && !part.glue ? `${title} ${piece}` : `${title}${piece}`;
    }, "");
    if (printKey(read) !== hash) throw new Error(`the name's parts on p.${page} do not read back to the anchor hash`);
    fields = { name: { op: "heading", page, hash, parts } };

    const parasOf = (c) => {
      const { x0, x1 } = rangeOf(c);
      return axParas([{ page, pd, x0, x1, items: bodyOf(c) }], page, {}).paras;
    };
    const column = parasOf(found.col);
    const y = found.parts[0].run.y;
    const at = column.findIndex((p) => y >= axBoundsOf(p).y0 && y <= axBoundsOf(p).y1);
    if (at === -1) throw new Error(`no paragraph on p.${page} holds the name`);
    const take = Math.max(1, Number(assists.paras) || 1);
    const paras = column.slice(at, at + take);
    // A paragraph the column ends mid-sentence goes on at the top of the next
    // one. The join is decided here, where the page can be seen, and shipped as
    // `continues`: the text op's own test for it reads a capital as a new start.
    const closes = (p) => /[.!?:;…"”’)\]]$/u.test(joinRuns(runsIn(pd, p), p.fixes).trim());
    if (at + take >= column.length && !closes(paras.at(-1))) {
      const over = found.col + 1 < cols.length ? parasOf(found.col + 1)[0] : null;
      if (!over) throw new Error(`the paragraph holding the name runs off p.${page}`);
      paras.push({ ...over, continues: true });
    }
    fields.description = { op: "text", page, paras };
  }

  const { note: _note, ...block } = entry.organisation ?? {};
  // A person is an id or `{id, hidden}` — a tie the page keeps secret is still
  // a tie to a row that has to have compiled.
  const personId = (v) => (typeof v === "string" ? v : typeof v?.id === "string" ? v.id : "");
  const named = [block.seat, personId(block.leader), ...(block.holdings ?? []), ...(block.members ?? []).map(personId), ...(block.senators ?? []).map(personId), ...(block.controls ?? [])].filter(Boolean);
  /** @type {unknown} */
  const made = compiled;
  const gone = /** @type {string[]} */ (named).filter((id) => !namedFields(/** @type {Compiled} */ (made), id));
  if (gone.length) throw new Error(`organisation names ${gone.join(", ")}, which did not compile`);
  // Where the prose names the body after a PERSON — a master's school — the
  // run-in is still what finds and guards the paragraph (`anchor`), and the
  // name is read off the heading of the keyed place it keeps.
  if (block.nameFrom === "seat") {
    const seatName = compiled[block.seat]?.fields?.name;
    if (seatName?.op !== "heading" || !seatName.number) throw new Error(`nameFrom "seat" needs a seat anchored by its key number`);
    fields.anchor = fields.name;
    fields.name = { ...seatName };
  }

  // What the page itself leaves over, before the text and the cuts of other pages join.
  const skips = await axResidueAll(doc, entry.id, fields, { [page]: pd });
  fields.description.paras.push(...await statedParas(doc, assists));
  const stated = stateCuts(block, { id: entry.id, book: entry.book, fields, compiled });
  const out = {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), organisation: stated, fields,
  };
  axAssistSkips(skips, assists, page);
  if (Object.keys(skips).length) out._skips = skips;
  return out;
}

/**
 * kind.strengthGrid — a body's printed strength table: level rows by class
 * columns, a Total row, a revenue column where the page prints one. The
 * title line is proved by its hash (an authored box, words read at import),
 * the grid is authored geometry validated by `emitGrids`, and the block names
 * BY ID the organisation each neutral column belongs to. Runs after the
 * organisations, like a scene: a column naming a body that did not compile
 * fails the grid here rather than leaving figures nobody can bind.
 */
async function compileStrengthGrid(doc, entry, compiled) {
  const a = entry.assists ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const hash = String(entry.anchor?.hash ?? "");
  if (!a.anchorBox) throw new Error(`strength grid needs assists.anchorBox`);
  const titleRuns = runsIn(pd, { box: a.anchorBox });
  const title = joinRuns(titleRuns).replaceAll(/\s+/g, " ").trim();
  if (!titleRuns.length || printKey(title) !== hash) throw new Error(`the title box on p.${page} does not read back to the anchor hash`);
  const fields = { name: { op: "heading", page, box: a.anchorBox, hash, ...(caseCarriesNothing(title) ? { caps: true } : {}) } };
  const grid = a.grids?.strength;
  if (!grid) throw new Error(`strength grid needs assists.grids.strength`);
  const boxes = {};
  await emitGrids(doc, { strength: grid }, fields, boxes);
  const keys = new Set((grid.cols ?? []).map((c) => c.key));
  const block = entry.strength ?? {};
  for (const [key, id] of Object.entries(block.columns ?? {})) {
    if (!keys.has(key)) throw new Error(`strength names column "${key}", which the grid does not author`);
    if (compiled[id]?.kind !== "kind.organisation") throw new Error(`strength names ${id} for column "${key}", which is not a compiled organisation`);
  }
  if (block.revenue !== undefined && !keys.has(block.revenue)) throw new Error(`strength names a revenue column "${block.revenue}", which the grid does not author`);
  // The label span must hold the level rows the binding keys on: a box that
  // slid off the ordinals would import an empty strength without a word.
  const inBox = pd.items.filter((it) => it.x >= grid.box.x0 && it.x <= grid.box.x1 && it.y >= grid.box.y0 && it.y <= grid.box.y1);
  const labels = rowsByY(inBox, grid.rowTol ?? 3)
    .map((r) => joinRuns(r.items.filter((it) => it.x >= grid.label.x0 && it.x <= grid.label.x1)).trim())
    .filter(Boolean);
  const levels = labels.filter((l) => /^\d+(?:st|nd|rd|th)$/iu.test(l)).length;
  if (!levels) throw new Error(`no level row in the label span on p.${page}`);
  if (labels.every((l) => !/^total$/iu.test(l))) throw new Error(`no Total row in the label span on p.${page}`);
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), strength: block, fields,
  };
}

/**
 * kind.marketRecord — one settlement's market figures in a gazetteer's
 * domain record: the heading (proved by its hash, words read at import), the
 * urban-family count and the market class. Every box is authored; the
 * compiler proves the heading reads back to its hash and that each value box
 * holds a run. A figure a sentence states (`assists.figureSpans`) is a span of
 * its line's text instead.
 * @typedef {{id: string, kind: string, name: string, book: string, pages: number[], meta?: object, anchor?: {hash?: string}, assists?: MarketAssists}} MarketEntry
 * @typedef {{nameBox?: object, familiesBox?: object, marketClassBox?: object, nameJoinSpace?: number[], figureSpans?: Record<string, {box: object, hash: string, at: number[]}>}} MarketAssists
 * @param {Parameters<typeof pageItems>[0]} doc
 * @param {MarketEntry} entry
 */
async function compileMarketRecord(doc, entry) {
  const a = entry.assists ?? {};
  const page = entry.pages[0] ?? 0;
  if (a.figureSpans) return compileStatedMarket(doc, entry);
  const pd = await pageItems(doc, page);
  const hash = entry.anchor?.hash ?? "";
  const nameRuns = runsIn(pd, { box: a.nameBox });
  const fixes = a.nameJoinSpace?.length ? { joinSpace: a.nameJoinSpace } : undefined;
  if (printKey(joinRuns(nameRuns, fixes)) !== hash) throw new Error(`the record heading on p.${page} does not read back to the anchor hash`);
  const title = joinRuns(nameRuns, fixes).replaceAll(/\s+/g, " ").trim();
  const fields = { name: { op: "heading", page, box: a.nameBox, hash, ...(caseCarriesNothing(title) ? { caps: true } : {}), ...(fixes ? { fixes } : {}) } };
  for (const key of ["families", "marketClass"]) {
    const box = a[`${key}Box`];
    if (!box) continue;
    if (!runsIn(pd, { box }).length) throw new Error(`${key} box on p.${page} holds no run`);
    fields[key] = { op: "value", page, box, pattern: "raw" };
  }
  return { id: entry.id, kind: entry.kind, name: entry.name, book: entry.book, cite: citeFor(entry.book, page), pages: entry.pages, ...(entry.meta ? { meta: entry.meta } : {}), fields };
}

/**
 * A market record whose figures stand in running text: per figure the box of its line, and its span in what the executor reads there.
 * @param {Parameters<typeof pageItems>[0]} doc
 * @param {MarketEntry} entry
 */
async function compileStatedMarket(doc, entry) {
  const { id, kind, name, book, pages, meta, assists = {} } = entry;
  const page = pages[0] ?? 0;
  const pd = await pageItems(doc, page);
  const stated = Object.entries(assists.figureSpans ?? {});
  const fields = Object.fromEntries(stated.map(([figure, { box }]) => [figure, { op: "text", page, paras: [/** @type {object} */ (withFixes({ box }, pd))] }]));
  const probe = { schema: "acks-cookbook/2", entries: { [id]: { kind, fields } } };
  const { fields: read } = /** @type {{fields: Record<string, {text: string}[]|undefined>}} */ (await executeEntry(doc, probe, { tables: {} }, id, {}));
  for (const [figure, span] of stated) {
    const paras = read[figure] ?? [];
    if (paras.length !== 1) throw new Error(`the ${figure} line on p.${page} reads ${paras.length} paragraph(s), not one`);
    const bad = figureSpanProblems(paras[0]?.text ?? "", span, figure);
    if (bad.length) throw new Error(`the ${figure} line on p.${page}: ${bad.join("; ")}`);
  }
  return { id, kind, name, book, cite: citeFor(book, page), pages, meta, fields, figureSpans: Object.fromEntries(stated.map(([figure, { hash, at }]) => [figure, { hash, at }])) };
}

/**
 * kind.domainRecord — a gazetteer's domain record read whole: the heading
 * (proved by its hash, words read at import), each authored grid
 * (`emitGrids`, every cell raw) and one box a paragraph of notes. A blank or
 * dash cell never fails here: what a cell holds is the binding's to read. The
 * block names BY ID the ruler and each vassal's own record, so it runs after
 * the people and the other domain rows, and fails where a name did not
 * compile, where a vassal key is no band of the vassals grid, or where one
 * vassal is listed by two rows (`seen`, shared by the book's rows).
 */
async function compileDomainRecord(doc, entry, compiled, domainIds, seen) {
  const a = entry.assists ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const hash = String(entry.anchor?.hash ?? "");
  const nameRuns = runsIn(pd, { box: a.nameBox });
  const fixes = a.nameJoinSpace?.length ? { joinSpace: a.nameJoinSpace } : undefined;
  const title = joinRuns(nameRuns, fixes).replaceAll(/\s+/g, " ").trim();
  if (printKey(title) !== hash) throw new Error(`the record heading on p.${page} does not read back to the anchor hash`);
  const fields = { name: { op: "heading", page, box: a.nameBox, hash, ...(caseCarriesNothing(title) ? { caps: true } : {}), ...(fixes ? { fixes } : {}) } };
  await emitGrids(doc, a.grids, fields, {});
  if (a.notes?.length) fields.description = { op: "text", page, paras: a.notes.map((box) => ({ page, box })) };
  const { note: _note, ...block } = entry.domain ?? {};
  if (block.ruler !== undefined && compiled[block.ruler]?.kind !== "kind.npc") throw new Error(`domain names ${block.ruler} as its ruler, which is not a compiled person`);
  const bands = new Set((a.grids?.vassals?.rowBands ?? []).map((b) => b.key));
  for (const [key, id] of Object.entries(block.vassals ?? {})) {
    if (!bands.has(key)) throw new Error(`domain names a vassal at "${key}", which the vassals grid does not author`);
    if (!domainIds.has(id)) throw new Error(`domain names ${id} as a vassal, which is no domain row of the book`);
    if (seen.has(id)) throw new Error(`domain names ${id} as a vassal, which ${seen.get(id)} already lists`);
    seen.set(id, entry.id);
  }
  return {
    id: entry.id, kind: entry.kind, name: entry.name, book: entry.book, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), ...(entry.domain ? { domain: block } : {}), fields,
  };
}

/**
 * kind.adventureItem — a heading and the prose under it, to the next heading.
 * Nothing in the body is parsed here: what an item prints beside its
 * description (a cost, a crafting time) is read from the paragraphs at import
 * by the binding. A row's own `effects` specs are the one thing it ships
 * besides its name and its description: structure and short locators, carried
 * through the way a definition's are (`compileDefinition`), so the grants the
 * row authors are read from the seat's own page and a row with none ships none.
 */
async function compileAdventureItem(doc, entry, kindRow, bookCtx) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  // Items stack under body-size names with no display heading between them,
  // so a sibling's name line ends this one's prose (`bookCtx.itemStops`).
  const stops = (bookCtx?.itemStops ?? []).filter((s) => s.id !== entry.id);
  const segs = assists.bodyBoxes ? await boxSegs(doc, assists.bodyBoxes) : await axFlow(doc, entry, assists, { page, pd, cols, col: a.col, endY: a.endY }, new Set(), { stopKeys: assists.stopKeys ?? [], stops });
  const { paras } = axParas(segs, page, a.head ? { dropRuns: a.head } : {});
  if (!paras.length) throw new Error(`no body paragraphs under "${entry.name}" p.${page}`);
  const fields = { name, description: { op: "text", page, paras } };
  const specs = [...citeSpecs(entry.effects ?? [], citeFor(entry.book, page)), ...powerSpecs({ row: entry, rows: bookCtx?.rows, kindRow }).specs];
  if (specs.length) fields.effects = { op: "effects", specs };
  const statedFigures = await provedStatedFigures(doc, entry, fields, {});
  const spells = await provedSpells(doc, entry, fields);
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), ...(statedFigures ? { statedFigures } : {}), ...(spells ? { spells } : {}), fields,
  };
}

/**
 * The spells a row says a spell book holds, by position (`repertoireProblems`), proved over the description; null where it states none.
 * @param {unknown} doc
 * @param {unknown} row
 * @param {object} fields
 */
async function provedSpells(doc, row, fields) {
  const entry = /** @type {{id: string, spells?: import("../../scripts/importer/text-spans.mjs").SpellSpans["repertoire"]}} */ (row);
  if (!entry.spells) return null;
  const read = await executeEntry(doc, probeOf(entry.id, entry, fields, FIGURE_FIELDS), {}, entry.id, { skipOps: ["art"] });
  const problems = statedSpellsProblems({ repertoire: entry.spells }, figureTexts(read.fields)[0]);
  if (problems.length) throw new Error(`spells: ${problems.join("; ")}`);
  return entry.spells;
}

/**
 * kind.door — a kind of door, read as a book's item is: its `statedDoor`, proved over the passage it cuts, and the picture its assists name.
 * @param {unknown} doc
 * @param {unknown} row
 * @param {unknown} kindRow
 * @param {unknown} bookCtx
 */
async function compileDoor(doc, row, kindRow, bookCtx) {
  const { id, statedDoor, assists } = /** @type {{id: string, statedDoor: import("../../scripts/importer/transforms/door-figures.mjs").StatedDoor, assists?: {artName?: string}}} */ (row);
  const { fields, ...entry } = /** @type {{fields: object}} */ (await compileAdventureItem(doc, row, kindRow, bookCtx));
  const { fields: read } = /** @type {{fields: unknown}} */ (await executeEntry(doc, probeOf(id, row, fields, FIGURE_FIELDS), {}, id));
  const problems = doorFiguresProblems(statedDoor, figureTexts(read)[0]);
  if (problems.length) throw new Error(`statedDoor: ${problems.join("; ")}`);
  /** @type {unknown} */
  const picked = assists?.artName ? await axPickArt(doc, {}, [], assists) : null;
  const art = /** @type {{box?: object}|null} */ (picked);
  if (art && !art.box) warn(`${id}: assists.artName "${assists?.artName}" has no placement on its page; no box ships`);
  return { ...entry, statedDoor, fields: { ...fields, ...(art && { art }) } };
}

/**
 * kind.prose — a passage read whole: an essay, a tavern's text, a page of
 * notes. The row anchors by hash on the passage's FIRST line (`as: "runin"`):
 * the chapter title over such a page is set as a picture the heading detector
 * cannot read, so the first line of body is the one line the row can prove it
 * found. The flow starts ON that line rather than under it, since the line is
 * the passage's and not a name's, and nothing in the body is parsed: the page
 * prints paragraphs and paragraphs are what ship. A passage is the text no
 * row of its page reads, so a sibling passage's first line ends its flow
 * (`bookCtx.proseStops`), and so does any other row's opening line on its
 * pages (`bookCtx.rowStops`). A row that opens on this row's own line, as a
 * person and the passage about them do, ends nothing.
 *
 * A passage anchored on a display heading flows from under all of its lines.
 *
 * A sidebar (`assists.aside`: `x0`, `x1`, and `y1` its foot) is read from
 * its own box instead: the aside-size runs under its head, which no flow
 * reads (`axBody`), anchored on the head as a display heading. A sidebar that
 * prints no head is anchored by hash with `as: "runin"` on its first
 * aside-size line (`axAsideLines`), and its text starts on that line.
 * Text the flow stops short of is stated in `assists.descAppend`, one frame
 * with its page for each paragraph's part.
 */
async function compileProse(doc, entry, kindRow, bookCtx) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  const stops = [...(bookCtx?.proseStops ?? []), ...(bookCtx?.rowStops ?? [])].filter((s) => s.id !== entry.id && !(s.page === page && s.y === a.line.y && s.x0 === a.line.x0));
  // `axFlow` reads from `endY + 2` down, so the anchor line's own y has to
  // clear it by less than a line pitch: the line above stays out.
  const readFlow = () => (assists.aside
    ? axAsideSegs(pd, page, entry.anchor.as === "runin" ? { ...a, endY: a.line.y - 3 } : a, assists.aside)
    : axFlow(doc, entry, assists, { page, pd, cols, col: a.col, endY: entry.anchor.as === "runin" ? a.line.y - 3 : a.endY }, new Set(), { stopKeys: assists.stopKeys ?? [], stops }));
  const segs = /** @type {Seg[]} */ (await (assists.bodyBoxes ? boxSegs(doc, assists.bodyBoxes) : readFlow()));
  // A list set line by line (`assists.paraGap`, under its line pitch) reads a paragraph to a line.
  if (assists.paraGap != null) for (const seg of segs) seg.paraGap = assists.paraGap;
  const { paras } = axParas(segs, page);
  if (!paras.length) throw new Error(`no paragraphs from "${entry.name}" p.${page}`);
  paras.push(...await statedParas(doc, assists));
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    ...(entry.meta ? { meta: entry.meta } : {}), fields: { name, description: { op: "text", page, paras } },
  };
}

/**
 * The text of boxes an extraction's locators read beside an entry's own, each on
 * the entry's page or the `page` it names.
 * @param {unknown} of  the document, the page and its runs (`pd`), the boxes and the tab stops
 */
async function framesText(of) {
  const { doc, page, pd, frames, tabs } = /** @type {{doc: unknown, page: number, pd: unknown, frames: import("./item-powers.mjs").Frame[], tabs?: unknown}} */ (of);
  const paras = [];
  for (const { page: on = page, x0, x1, y0, y1 } of frames) {
    const items = on === page ? pd : await pageItems(doc, on);
    paras.push(withFixes({ ...(on === page ? {} : { page: on }), box: { x0, x1, y0, y1 } }, items, tabs));
  }
  return { op: "text", page, paras };
}

/**
 * kind.magicItem — one entry of a book's magic-item chapter: a heading, then
 * the prose under it to the next entry's heading, which is a sibling stop.
 * The kind row's `values` locators (or the row's own, where `values` is given;
 * an empty list ships none) read the header line's figures at import, so the
 * row ships where they are and never what they are. The item's powers are specs
 * beside them (`item-powers.mjs`). The flow is handed its
 * anchor's face, so a book that selects `stopFace` ends an entry only at type
 * set in the heading's own face. `key` is `itemKey` of the heading as read,
 * the key a subtable row finds this entry by, and `alsoKeys` the keys of the
 * spellings a subtable row uses instead; both are hashes. The residue triage
 * and the row's recorded skips are the other AX compilers'.
 */
async function compileMagicItem(doc, entry, kindRow, bookCtx) {
  const { assists, page, pd, cols, a, name } = await axOpen(doc, entry);
  const stops = (bookCtx?.itemStops ?? []).filter((s) => s.id !== entry.id);
  const segs = await axFlow(
    doc, entry, assists,
    { page, pd, cols, col: a.col, endY: a.endY, face: axFaceOf(a.line) },
    new Set(),
    { stopKeys: assists.stopKeys ?? [], stops },
  );
  const { paras } = axParas(segs, page, a.head ? { dropRuns: a.head } : {});
  if (!paras.length) throw new Error(`no body paragraphs under "${entry.name}" p.${page}`);
  const fields = { name, description: { op: "text", page, paras } };
  const powers = powerSpecs({ row: entry, rows: bookCtx?.rows, kindRow });
  const values = /** @type {object[]} */ (entry.values ?? kindRow.values ?? []);
  if (values.length) fields.values = { op: "effects", specs: values };
  if (powers.specs.length) fields.effects = { op: "effects", specs: powers.specs };
  if (powers.frames.length) fields.effectsText = await framesText({ doc, page, pd, frames: powers.frames });
  const key = itemKey(joinRuns(runsIn(pd, name), name.fixes));
  if (!key) throw new Error(`the heading of "${entry.name}" on p.${page} holds no letters to key by`);
  const out = {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    key, ...(entry.alsoKeys?.length ? { alsoKeys: entry.alsoKeys } : {}),
    ...(entry.meta ? { meta: entry.meta } : {}), fields,
  };
  const skips = await axResidueAll(doc, entry.id, fields, { [page]: pd });
  axAssistSkips(skips, assists, page);
  if (Object.keys(skips).length) out._skips = skips;
  return out;
}

/** @type {(doc: object, entry: {id: string}, kindRow: unknown, bookCtx: unknown) => Promise<object>} kind.npc: a person with a stat block, or one the book gives none (`unlined`) */
const compilePerson = (doc, entry, kindRow, bookCtx) => (unlined(entry.id) ? compilePassagePerson : compileNpc)(doc, entry, kindRow, bookCtx);

const AX_COMPILERS = {
  "kind.adventureItem": compileAdventureItem,
  "kind.door": compileDoor,
  "kind.magicItem": compileMagicItem,
  "kind.prose": compileProse,
  "kind.location": compileLocation,
  "kind.marketGrid": (doc, entry, kindRow) => compileVehicleTable(doc, entry, kindRow),
  "kind.marketRecord": compileMarketRecord,
  "kind.npc": compilePerson,
  "kind.pregen": compilePregen,
  "kind.rolltable": compileRollTable,
  "kind.settingTable": compileSettingTable,
  "kind.monsterLegacy": compileLegacyMonster,
  "kind.monsterTemplate": compileMonsterTemplate,
};

/**
 * kind.scene — a printed map stood up as a play surface. The row IS the
 * extraction: every figure in it is geometry over one page, authored offline, and
 * passes through unchanged, less its authoring note. What the compiler adds is
 * the ANCHOR — the placement of the image the crop is cut from, read off this
 * printing — which a seat's copy is checked against before anything is built,
 * the way a heading's `expect` guards a text entry.
 *
 * It runs after the book's other entries, because an extraction names places,
 * quarters and lists by id and is only sound over the ones that compiled: a
 * place that was dropped, a place drawn over the wrong quarter, or a band that
 * is no row of its list fails here rather than at a Judge's table.
 */
async function compileScene(doc, entry, compiled) {
  const page = entry.pages[0];
  const { note: _note, ...extraction } = entry.scene ?? {};
  if (extraction.walls && typeof extraction.walls === "object") {
    const { note: _wallsNote, ...walls } = extraction.walls;
    extraction.walls = walls;
  }
  const problems = extractionProblems(extraction, extractionContext(compiled));
  problems.push(...mapDoorsProblems(extraction));
  if (problems.length) throw new Error(`scene extraction: ${problems.join("; ")}`);
  for (const advice of wallsWarnings(extraction.walls, extraction)) warn(`${entry.id}: scene extraction ${advice}`);
  const placement = placementHolding(await pageArtPlacements(doc, page), extraction.crop);
  if (!placement) throw new Error(`no image on p.${page} holds the crop`);
  // `grid`, when the extraction has one, rides through `extraction` unchanged.
  return { kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages, scene: { page, placement, ...extraction } };
}

/**
 * kind.scene, a region's OUTPUT: the one scene several pictures of a region are
 * laid on. It has a `frame` and no `crop`, and no page picture of its own, so
 * like a link it needs no PDF: the block passes through less its authoring note
 * once `outputProblems` holds it, and its terrain recipes (`country`, carried
 * whole) once `countryProblems` holds them, and its `routes` once `routesProblems` holds
 * them (a route's hint rows are the lint's to check against every row; the picture files it names are the `RASTERS`
 * registry's). Which of its `show` ids are real input rows across the books is
 * the coherence test's to say.
 */
function compileSceneOutput(entry) {
  const { note: _note, ...scene } = entry.scene ?? {};
  const problems = [...outputProblems(scene, RASTERS), ...countryProblems(scene.country, scene.decode), ...routesProblems(scene.routes, scene.decode)];
  if (problems.length) throw new Error(`scene output: ${problems.join("; ")}`);
  return { kind: entry.kind, name: entry.name, cite: citeFor(entry.book, entry.pages[0]), pages: entry.pages, scene };
}

/**
 * kind.sceneZone — one book's encounter rule laid over a scene extraction, which
 * may be another book's. The outline, the scene, table and place ids and the cadence
 * pass through, less the authoring note; each box over a printed figure
 * becomes a value instruction (`ZONE_FIGURES` says which field and pattern,
 * except that an `everyAt` box holding an uncounted per-unit phrase reads by
 * `perUnit`), proved to hold a run on this printing. The table must be a
 * list this book compiled; the scene is resolved across cookbooks by the
 * coherence test.
 *
 * Runs beside `compileScene`, over what the rest of the book compiled to.
 */
async function compileSceneZone(doc, entry, compiled) {
  const { note: _note, ...zone } = entry.zone ?? {};
  const problems = zoneProblems(zone, extractionContext(compiled));
  if (problems.length) throw new Error(`scene zone: ${problems.join("; ")}`);
  const fields = {};
  for (const { at, field, pattern } of ZONE_FIGURES) {
    if (!zone[at]) continue;
    const { page, x0, x1, y0, y1, nth } = zone[at];
    const box = { x0, x1, y0, y1 };
    const runs = runsIn(await pageItems(doc, page), { box });
    if (!runs.length) throw new Error(`${at} box on p.${page} holds no run`);
    // An interval box that holds a unit with no count before it is read by
    // `perUnit`; every other box keeps the figure's own pattern.
    const reads = at === "everyAt" && readPerUnit(joinRuns(runs)) ? "perUnit" : pattern;
    fields[field] = { op: "value", page, box, pattern: reads, ...(nth ? { nth } : {}) };
  }
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, entry.pages[0]), pages: entry.pages,
    zone: { scene: zone.scene, ...(zone.table !== undefined ? { table: zone.table } : {}), ...(zone.place !== undefined ? { place: zone.place } : {}), outline: zone.outline, cadence: zone.cadence ?? "", fields },
  };
}

/**
 * kind.sceneLink — a way between boxes on two or more scene extractions, which may
 * be other books'. Geometry and ids only, so it passes through less its
 * authoring notes; the lint checks it against every scene row, and the
 * coherence test against every compiled extraction.
 */
function compileSceneLink(entry) {
  const { note: _note, ends = [], ...link } = entry.link ?? {};
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, entry.pages[0]), pages: entry.pages,
    link: { ...link, ends: ends.map(({ note: _endNote, ...end }) => end) },
  };
}

/**
 * kind.terrainKey — a printed hint of an area's ground: a box over the whole
 * lines that carry it, the hash of their text, the span of the ground word and
 * the key of the area's name word. (`kind.routeKey`, a road network's or a river's hint, is the same row
 * read against `routeWord`; `compileRouteKey`.) The text proved is what the executor reads
 * from the shipped instruction (`joinRuns` with the shipped fixes, then its
 * clean-up), the text a Judge's copy gives at import; `hintProblems` holds it
 * to the row. The row ships the box, the hash, the span and the name key, and
 * never a word.
 *
 * It THROWS where the hint does not prove. The book loop's `catch` only warns
 * and drops an entry, and a hint dropped that way leaves a recipe's `keyFrom`
 * naming nothing, so this compile is run outside it.
 * @param {object} doc the open book
 * @param {object} entry the register row
 * @param {Record<string, string>} words `registers.tables.terrainWord`
 */
export async function compileTerrainKey(doc, entry, words) {
  return compileHint(doc, entry, { words }, "terrainKey", "terrain key");
}

/**
 * kind.routeKey — a printed hint that the lines of a region map are a road network or a river, proved
 * as `compileTerrainKey` proves a terrain key, with the `routeWord` table. It
 * THROWS where the hint does not prove.
 * @param {object} doc the open book
 * @param {object} entry the register row
 * @param {{routeWord: Record<string, string>, currentWord: Record<string, string>}} tables `registers.tables`; a river's hint may give its depth and its current too
 */
export async function compileRouteKey(doc, entry, { routeWord, currentWord }) {
  return compileHint(doc, entry, { words: routeWord, currents: currentWord }, "routeKey", "route key");
}

/**
 * kind.tradeRoute — a passage that says trade runs between markets, proved as a
 * route key is, with the `tradeWord` table for its way, and the pairs of the
 * book's markets it joins. It THROWS where the passage does not prove. A row
 * read off the book's region map states its way and has no passage.
 * @param {object} doc the open book
 * @param {{id: string, kind: string, name: string, book: string, pages: number[], tradeRoute: {way?: string, joins: string[][]}}} entry the register row
 * @param {Record<string, string>} words `registers.tables.tradeWord`
 */
export async function compileTradeRoute(doc, entry, words) {
  const { way, joins } = entry.tradeRoute;
  if (way) return { kind: entry.kind, name: entry.name, cite: citeFor(entry.book, entry.pages[0]), pages: entry.pages, way, joins };
  return { ...await compileHint(doc, entry, { words }, "tradeRoute", "trade route"), joins: entry.tradeRoute.joins };
}

/** One hint row proved against its printing: `block` is the row's key for the hint, `what` its name in a refusal. */
async function compileHint(doc, entry, { words, currents = {} }, block, what) {
  const { box, hash, at, name, ...held } = entry[block] ?? {};
  const water = Object.fromEntries(["depth", "current"].flatMap((key) => (held[key] ? [[key, held[key]]] : [])));
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const instr = withFixes({ op: "value", page, box: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 }, pattern: "raw" }, pd);
  const text = joinRuns(runsIn(pd, instr), instr.fixes).replaceAll(/[\uE000-\uF8FF]/g, "").replaceAll(/\s+/g, " ").trim();
  const bad = hintProblems(text, { hash, at, name, ...water }, words, currents);
  if (bad.length) throw new Error(`${entry.id}: ${what} on p.${page}: ${bad.join("; ")}`);
  return {
    kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages,
    key: { hash, at, ...(name !== undefined ? { name } : {}), ...water, fields: { text: instr } },
  };
}

/**
 * A place a region map draws and no gazetteer describes (`isMapPlace`): a row of
 * neutral label and ordinal id that locates its printed name by position and
 * ships no word of it. Two shapes, by how the page prints the name:
 * - a table row's name cell (a row with `assists.anchorBox`): `fields.name` is a
 *   `heading` over it, which must read back to `anchor.hash`, beside a number
 *   cell (`assists.numberBox`) that must hold the ordinal the row's label ends in;
 * - a name set in running text (a row with `assists.nameSpan`): `fields.nameText`
 *   is the `text` op over the box of the run or runs the name stands in, with the
 *   compiler's join fixes, and `nameSpan` ships the hash of the text the executor
 *   reads from it, the span of the name inside it and the key it must have.
 *
 * It THROWS where a name does not prove. The book loop's `catch` only warns and
 * drops an entry, and a place dropped that way leaves a scene naming nothing, so
 * this compile is run outside it.
 * @param {object} doc the open book
 * @param {object} entry the register row
 */
export async function compileMapPlace(doc, entry) {
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const a = entry.assists ?? {};
  const base = { kind: entry.kind, name: entry.name, cite: citeFor(entry.book, page), pages: entry.pages, ...(entry.meta ? { meta: entry.meta } : {}) };
  const key = String(entry.anchor?.hash ?? "");
  if (a.nameSpan) {
    const { box, hash, at } = a.nameSpan;
    const para = withFixes({ box: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 } }, pd);
    const instr = { op: "text", page, paras: [para] };
    const probe = { schema: "acks-cookbook/2", entries: { [entry.id]: { kind: entry.kind, fields: { nameText: instr } } } };
    const read = (await executeEntry(doc, probe, { tables: {} }, entry.id, {})).fields.nameText;
    if (!Array.isArray(read) || read.length !== 1) throw new Error(`${entry.id}: the name box on p.${page} reads ${Array.isArray(read) ? read.length : "no"} paragraph(s), not one`);
    const bad = nameSpanProblems(read[0].text, { hash, at }, key);
    if (bad.length) throw new Error(`${entry.id}: name span on p.${page}: ${bad.join("; ")}`);
    return { ...base, fields: { nameText: instr }, nameSpan: { hash, at, key } };
  }
  if (!a.anchorBox || !a.numberBox) throw new Error(`${entry.id}: a map place needs assists.nameSpan, or assists.anchorBox and assists.numberBox`);
  const nameRuns = runsIn(pd, { box: a.anchorBox });
  const numberRuns = runsIn(pd, { box: a.numberBox });
  if (!nameRuns.length) throw new Error(`${entry.id}: the name cell on p.${page} holds no run`);
  if (numberRuns.length !== 1 || numberRuns[0].str.trim() !== entry.name.slice(entry.name.lastIndexOf(" ") + 1)) throw new Error(`${entry.id}: the number cell on p.${page} does not hold the row's number`);
  const name = withFixes({ op: "heading", page, box: a.anchorBox, hash: key }, pd);
  const title = joinRuns(nameRuns, name.fixes).replaceAll(/\s+/g, " ").trim();
  if (printKey(title) !== key) throw new Error(`${entry.id}: the name cell on p.${page} does not read back to the anchor hash`);
  if (caseCarriesNothing(title)) name.caps = true;
  const probe = { schema: "acks-cookbook/2", entries: { [entry.id]: { kind: entry.kind, fields: { name } } } };
  if (printKey((await executeEntry(doc, probe, { tables: {} }, entry.id, {})).fields.name?.title ?? "") !== key) throw new Error(`${entry.id}: the executor does not read the name cell on p.${page} back to the anchor hash`);
  return { ...base, fields: { name } };
}

/* -------------------------------------------- */
/*  Class compilation (kind.class)              */
/* -------------------------------------------- */

/**
 * How far, in points, the top of table row `i` moves off the midpoint between
 * its band labels, for a row with a line past it.
 * @param {unknown} table
 * @param {number} i
 * @returns {number}
 */
const rowShift = (table, i) => /** @type {{ rowShift?: Record<string, number> }} */ (table).rowShift?.[i] ?? 0;

/**
 * kind.class — an RR class spread. The register's `class` block is chef
 * WIRING, not geometry: table TITLES with column keys, award specs whose
 * grant levels are from.pattern locators, a cleave phrase pattern, chassis
 * keys, the proficiency-list label. This compiler resolves every named table
 * against the reference PDF — title row → header row → data rows → column
 * spans from header-cell midpoints — and emits v2 `grid` instructions, plus
 * clipped `value` ops for the four header bullets, the proficiency list, and
 * per-page raw body text the binder resolves award/cleave patterns against.
 * Values never ship: every instruction is a box and a pattern.
 */
async function compileClass(doc, entry, kindRow) {
  // Same per-book body ceiling as compileDefinition: defColumns' run-in
  // fallback reads it, and a stale value from the previous book's entry
  // leaves a table-dominated BTA page unrecovered at one column.
  DEF_BODY_MAX_H = DEF_BODY_MAX_H_BY_BOOK[entry.book] ?? 10;
  const spec = entry.class ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const assists = entry.assists ?? {};
  // `assists.pageColumns` states the anchor page's columns where detection cuts the
  // header box short of its values, as it does for a continuation page below.
  const cols = assists.pageColumns?.[page] ?? detectColumns(pd.items);
  const fields = {};
  const fold = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9]/g, "");

  /* --- anchor / name --- */
  // Folded on both sides: a heading's glyph runs may join with no spaces at
  // all ("DWarVenDelVer"), which a space-sensitive compare never matches.
  // A spread whose title is set as art anchors on its first header label
  // instead (`anchor.label`, a body-size run-in): the expect text is the
  // label, and the class is named by the register row.
  const anchorLabel = entry.anchor?.label ?? null;
  const anchors = listHeadings(pd).filter((a) => a.mode === "display");
  // `anchor.hash` locates a display heading whose words the row does not spell:
  // the head whose box reads back to the key. Its name is then a `heading`
  // instruction, read for the binding, where a spelled anchor ships an `expect`.
  const classHash = !anchorLabel && entry.anchor?.hash != null ? String(entry.anchor.hash) : null;
  const hashedAnchor = classHash
    ? displayHeadByHash(
        pd,
        anchors,
        (a) => {
          const x0 = cols[a.col] - 5;
          const x1 = cols[a.col + 1] ? cols[a.col + 1] - 6 : pd.width;
          // A heading that wraps reads over both lines: the next head of the
          // column, when it sits within a line's pitch below.
          const next = anchors.find((h) => h.col === a.col && h.y > a.y + 2 && h.y - a.y <= 20);
          // An exact read-back wants the heading's own runs and nothing set
          // beside it: the box stops where the heading's runs end, and only
          // then runs to the column edge.
          const own = (yEnd) => pd.items.filter((it) => it.h >= HEADING_MIN_H && colOf(it.x, cols) === a.col && it.y >= a.y - 2 && it.y <= yEnd + 2);
          const tight = (yEnd) => {
            const runs = own(yEnd);
            return runs.length ? Math.min(Math.max(...runs.map((it) => it.x + it.w)) + 2, x1) : x1;
          };
          return [
            ...(next ? [{ x0, x1: tight(next.y), y0: a.y - 16, y1: next.y + 6 }] : []),
            { x0, x1: tight(a.y), y0: a.y - 16, y1: a.y + 6 },
            ...(next ? [{ x0, x1, y0: a.y - 16, y1: next.y + 6 }] : []),
            { x0, x1, y0: a.y - 16, y1: a.y + 6 },
          ];
        },
        classHash,
        page,
      )
    : null;
  const anchor = classHash
    ? hashedAnchor?.head
    : anchorLabel
      ? listHeadings(pd).find((a) => a.mode === "runin" && a.text === anchorLabel)
      : anchors.find((a) => fold(a.text).startsWith(fold(entry.anchor.display)));
  if (!anchor) {
    throw new Error(
      classHash
        ? `no display heading on p.${page} answers to the anchor hash`
        : `${anchorLabel ? "anchor label" : "display anchor"} "${anchorLabel ?? entry.anchor.display}" not found on p.${page}`,
    );
  }
  const colX = cols[anchor.col];
  const nextX = cols[anchor.col + 1];
  const colRight = nextX ? nextX - 6 : pd.width;
  fields.name = hashedAnchor
    ? hashedAnchor.name
    : {
        op: "expect", page,
        box: { x0: colX - 5, x1: colRight, y0: anchor.y - (anchorLabel ? 6 : 16), y1: anchor.y + 6 },
        text: anchorLabel ?? entry.anchor.display,
      };

  /* --- tables located by their printed titles --- */
  const tableEdges = [];
  const lineRows = (items, tol = 3) => {
    const by = new Map();
    for (const it of items) {
      const k = Math.round(it.y / tol);
      (by.get(k) ?? by.set(k, []).get(k)).push(it);
    }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v.sort((a, b) => a.x - b.x));
  };
  const joinRow = (row) => row.map((i) => i.str).join("");
  // The gap, in points, under which two runs glue into one cell: the book's
  // declared `typography.cellGap`, else the family's; a table that sets its
  // own `cellGap` (right-aligned figures set close to the cell beside them)
  // overrides it for that table.
  const bookCellGap = REGISTRY[entry.book]?.typography?.cellGap ?? 6;
  const rebuildCells = (row, gap = 3) => {
    const cells = [];
    for (const it of row) {
      const prev = cells.at(-1);
      if (prev && it.x - (prev.x + (prev.w ?? 0)) < gap) {
        prev.str += it.str;
        prev.w = it.x + (it.w ?? 0) - prev.x;
      } else cells.push({ str: it.str, x: it.x, w: it.w ?? 0, y: it.y });
    }
    return cells;
  };
  // A data row's leftmost cell: a level number ("7"), a band ("2 – 3", "11 – 12",
  // "14+"), or an XP figure — never a word.
  const looksLikeDataStart = (s) => /^\d[\d,]*(?:\s*[–-]\s*\d+)?\+?$/.test(s.trim());

  /**
   * Find where a label/title STARTS, run-split and shared-row tolerant: scan
   * reconstructed rows for the folded target and return the run at the match
   * offset. Titles share rows with the other column's prose, and two tables
   * printed side by side share one title row — startsWith on a whole row
   * cannot see either.
   */
  const findLabelRun = (items, label, { last = false } = {}) => {
    const target = fold(label);
    let found = null;
    for (const r of lineRows(items)) {
      let acc = "";
      const starts = r.map((it) => {
        const s = acc.length;
        acc += fold(it.str);
        return s;
      });
      const at = acc.indexOf(target);
      if (at === -1) continue;
      let idx = 0;
      for (let i = 0; i < starts.length; i++) if (starts[i] <= at) idx = i;
      if (!last) return r[idx];
      found = r[idx];
    }
    return found;
  };

  // Pass 1 — locate every table's title run, so side-by-side tables can bound
  // each other's x-region.
  const pdCache = new Map([[page, pd]]);
  const pageOf = async (n) => {
    if (!pdCache.has(n)) pdCache.set(n, await pageItems(doc, n));
    return pdCache.get(n);
  };
  const located = [];
  for (const [tname, t] of Object.entries(spec.tables ?? {})) {
    const tpd = await pageOf(t.page);
    // A spread that MENTIONS its table before printing it ("as shown on the
    // Barbarian Combat Proficiencies table below") has the phrase twice, and the
    // first is prose in the far column — which anchors the whole table's
    // geometry on the wrong x. `titleLast` says the heading is the later one.
    const titleRun = findLabelRun(tpd.items, t.title, { last: Boolean(t.titleLast) });
    if (!titleRun) {
      warn(`${entry.id}: table title "${t.title}" not found on p.${t.page}`);
      continue;
    }
    located.push({ tname, t, tpd, tablePage: t.page, titleX0: titleRun.x, titleY: titleRun.y });
  }

  for (const { tname, t, tpd, tablePage, titleX0, titleY } of located) {
    const cellGap = t.cellGap ?? bookCellGap;
    // Everything left of the table (the class prose column, interleaved
    // headings) shares the same y-bands — clip to the table's own x-region,
    // anchored on where its title starts. A sibling table printed to the
    // RIGHT on the same page (the priestess/witch split pair) bounds this
    // one's right edge. The rotated chapter tab in the outer margin and the
    // ~5pt superscript fragments would otherwise form phantom rows that end
    // the data walk early and bridge adjacent column clusters.
    const rightSibling = located
      .filter((o) => o.tablePage === tablePage && o.titleX0 > titleX0 + 10 && Math.abs(o.titleY - titleY) < 40)
      .reduce((min, o) => Math.min(min, o.titleX0), Infinity);
    const clipX1 = Math.min(tpd.width - 45, rightSibling - 10);
    const rowsAt = (xMax) =>
      lineRows(tpd.items.filter((i) => i.h >= 7 && i.str.trim() && i.x >= (t.left ?? titleX0 - 12) && i.x <= xMax));
    let rows = rowsAt(clipX1);
    let titleIdx = rows.findIndex((r) => fold(joinRow(r)).includes(fold(t.title)));

    /* --- banded tables: logical rows anchored on their own label column ------
     *
     * Two shapes, one mechanism. A TEMPLATES table anchors its rows on the 3d6
     * band printed in the first column; a TRAINING table (the Barbarian's
     * regions, class 21's dark paths) anchors on the region NAME. Both have
     * cells that wrap over several printed lines, which is why neither can be
     * read by clustering on y alone — a five-line equipment cell or a
     * twelve-weapon list would come back as five rows of fragments.
     *
     * A LABEL THAT WRAPS IS STILL ONE LABEL. "Ivory" and "Kingdoms" print on
     * consecutive lines nine points apart, while one region and the next stand
     * thirty apart; a wrap is therefore a label line closer to its predecessor
     * than the gap between real rows, and it joins rather than opening a band.
     */
    if (t.kind === "templates" || t.kind === "training") {
      const flat = rows.slice(titleIdx + 1).flat();
      const bandRe = /^\d{1,2}\s*[–-]\s*\d{1,2}$/;
      const isBandLabel = (str) => (t.kind === "templates" ? bandRe.test(str) : /^[A-Z][A-Z' -]{1,28}$/i.test(str));
      const bandLabels = [];
      if (t.kind === "training") {
        // READ THE LABEL COLUMN OFF THE PAGE, not off the assembled rows. This
        // table's print lines stand four to nine points apart, so `lineRows`
        // folds a region's name in with the armour rung above it and the weapon
        // list beside it, and the first cell of that merged row is whatever
        // sorted leftmost — one band for the whole table. The label column is a
        // geometric fact; take it as one.
        const labelX1 = titleX0 + 45;
        const titleY = rows[titleIdx]?.[0]?.y ?? 0;
        for (const it of tpd.items) {
          if (it.x < titleX0 - 12 || it.x > labelX1 || it.y <= titleY + 8) continue;
          if (!(it.h >= 7) || !isBandLabel(it.str.trim())) continue;
          bandLabels.push({ y: it.y, x: it.x, str: it.str.trim() });
        }
        bandLabels.sort((a, b) => a.y - b.y);
      } else {
        for (const r of rows.slice(titleIdx + 1)) {
          const first = rebuildCells(r, cellGap)[0];
          if (!first || !isBandLabel(first.str.trim())) continue;
          bandLabels.push({ y: r[0].y, x: first.x, str: first.str.trim() });
        }
      }
      if (t.kind === "training" && bandLabels.length > 2) {
        const gaps = bandLabels.slice(1).map((b, i) => b.y - bandLabels[i].y).sort((a, b) => a - b);
        const typical = gaps[Math.floor(gaps.length / 2)];
        for (let i = bandLabels.length - 1; i > 0; i--) {
          if (bandLabels[i].y - bandLabels[i - 1].y < typical * 0.6) bandLabels.splice(i, 1);
        }
      }
      const minBands = t.kind === "templates" ? 6 : 2;
      if (bandLabels.length < minBands) {
        warn(`${entry.id}: table "${t.title}" found only ${bandLabels.length} band row(s), wanted ${minBands}`);
        continue;
      }
      // The table ends at its Notes line — or at a bare footnote asterisk:
      // the mage's table closes with an asterisked template footnote (RR p35)
      // and no Notes prefix at all.
      const notes = flat.find(
        (i) => i.y > bandLabels.at(-1).y + 4 && (/^Notes/i.test(i.str.trim()) || i.str.trim().startsWith("*")),
      );
      const yEnd = notes ? notes.y - 4 : Math.max(...flat.map((i) => i.y)) + 6;
      // Rows are vertically CENTERED on their band label (a five-line
      // equipment cell starts above it), so bands split at label midpoints.
      const mid = (a, b) => (a + b) / 2 + 0.5;
      const firstGap = bandLabels[1].y - bandLabels[0].y;
      // A table whose rows hang from their band label (`align: "top"`) reads each
      // row from just above its label to just above the next, not to the midpoint.
      const hung = t.align === "top";
      const rowBands = bandLabels.map((b, i) =>
        hung
          ? { y0: b.y - 5, y1: i === bandLabels.length - 1 ? yEnd : bandLabels[i + 1].y - 5 }
          : {
              y0: i === 0 ? b.y - firstGap / 2 : mid(bandLabels[i - 1].y, b.y) + rowShift(t, i),
              y1: i === bandLabels.length - 1 ? yEnd : mid(b.y, bandLabels[i + 1].y) + rowShift(t, i + 1),
            },
      );
      // Column spans from the header cells (left-aligned prose columns).
      const headerPool = [];
      for (const r of rows.slice(titleIdx + 1)) {
        if (r[0].y >= bandLabels[0].y - 2) break;
        headerPool.push(...rebuildCells(r, cellGap));
      }
      const headerX = (name) => {
        const cell
          = headerPool.find((c) => fold(c.str) === fold(name))
            ?? headerPool.find((c) => fold(c.str).startsWith(fold(name)))
            ?? headerPool.find((c) => fold(c.str).length >= 3 && fold(name).startsWith(fold(c.str)));
        return cell?.x ?? null;
      };
      const DEFAULT_COLS = {
        templates: [
          { key: "template", header: "Template" },
          { key: "proficiencies", header: "Proficiencies" },
          { key: "equipment", header: "Starting Equipment" },
        ],
        training: [
          { key: "armour", header: "Armor" },
          { key: "weapons", header: "Weapon Proficiencies" },
          { key: "styles", header: "Fighting Style Proficiencies" },
        ],
      };
      // A column may state its own x. The header search reads the lines between
      // the title and the first band, and on a table whose rows print four
      // points apart those lines fold together — the Barbarian's "Weapon
      // Proficiencies" heading arrives welded to the first weapon list under
      // it. Where the page defeats the search, the extraction gives the geometry
      // instead of a better guess.
      const colDefs = (t.cols ?? DEFAULT_COLS[t.kind]).map((c) => ({
        ...c,
        hx: typeof c.x === "number" ? c.x : headerX(c.header),
      }));
      if (colDefs.some((c) => c.hx == null)) {
        warn(`${entry.id}: table "${t.title}" missing template header(s): ${colDefs.filter((c) => c.hx == null).map((c) => c.header).join(", ")}`);
        continue;
      }
      const orderedT = [...colDefs].sort((a, b) => a.hx - b.hx);
      const tX1 = Math.max(...flat.filter((i) => i.y >= rowBands[0].y0 && i.y <= yEnd).map((i) => i.x + (i.w ?? 0))) + 8;
      const spanT = (i) => ({
        x0: i === 0 ? orderedT[0].hx - 6 : orderedT[i].hx - 6,
        x1: i === orderedT.length - 1 ? tX1 : orderedT[i + 1].hx - 8,
      });
      const labelX1 = orderedT[0].hx - 8;
      fields[tname] = {
        op: "grid", page: t.page,
        box: { x0: titleX0 - 10, x1: tX1, y0: rowBands[0].y0, y1: yEnd },
        label: { x0: titleX0 - 10, x1: labelX1 },
        cols: [
          { key: "band", x0: titleX0 - 10, x1: labelX1, pattern: "rollBand" },
          ...orderedT.map((c, i) => ({ key: c.key, ...spanT(i) })),
        ],
        rowBands,
        // Italic spell names inside equipment cells sit under 2px from their
        // roman neighbours; 1.2 keeps those word gaps while letter-split
        // small-caps runs (~0.3px) still join blind.
        gapMin: 1.2,
      };
      continue;
    }
    // Header cells pool: the non-data rows between the title and the first
    // data row — the main header line plus any stacked wrap lines ("Damage"
    // above, "Bonus" below). Fused at a wider gap so "Hit"+"d"+"ice" is one
    // cell.
    const declaredCount = (t.cols?.length ?? 0) + 1;
    // A caster table's numbered sub-header line ("1 2 3 4 5 6") starts with a
    // digit exactly like a data row — the cell-count gate is what tells them
    // apart: a data row carries (nearly) every declared column.
    // A discovered-column table has no authored count to compare against, so
    // the floor is "wide enough to be a grid row": three cells. Without it the
    // threshold collapses to one and the spanning caption above the header line
    // ("Crusader Level") is read as the table's first data row.
    const dataShaped = (r) =>
      rebuildCells(r, cellGap).length >= (t.colsFromHeader ? 3 : Math.max(Math.min(2, declaredCount), Math.ceil(declaredCount * 0.7)));
    // A spanning-group sub-header line is ALL small integers ("1 2 3 4 5 6",
    // twice for a two-tradition class) — enough cells to pass the shape gate, so it is
    // recognized by content and stays a header line.
    const allTinyInts = (r) => {
      const cells = rebuildCells(r, cellGap);
      return cells.length >= 3 && cells.every((c) => /^\d{1,2}$/.test(c.str.trim()) && parseInt(c.str, 10) <= 14);
    };
    /**
     * Is this row's first cell the start of a DATA row?
     *
     * Every level-keyed table answers "it is a number", which is why the rule
     * was written that way. A table keyed on a NAME cannot: the Crusader
     * Rebuking Undead grid's label column holds undead types and its columns
     * hold the crusader's levels, so the numeric rule finds no data at all.
     *
     * `labelText` says the label column is a name, and then the header lines
     * are told apart by what they ARE rather than by not being numeric: the
     * line carrying the declared label header, a spanning line of bare
     * integers, and anything too narrow to be a row.
     */
    const labelFold = fold(t.labelHeader ?? "");
    const isDataFirst = (raw, row) =>
      t.labelText ? /^\p{L}/u.test(raw) && !(labelFold && fold(joinRow(row)).startsWith(labelFold)) : looksLikeDataStart(raw);
    const walk = (rowSet, startIdx) => {
      const headerCells = [];
      const dataRows = [];
      let headerLines = 0;
      for (const r of rowSet.slice(startIdx + 1)) {
        // Data-start is judged on the row's RAW first run: a wide figure
        // ("370,000") sits close enough to the title cell beside it that a
        // fused rebuild would hide the numeric start.
        const firstRaw = (r[0]?.str ?? "").trim();
        if (!dataRows.length && (!(isDataFirst(firstRaw, r) && dataShaped(r)) || allTinyInts(r))) {
          if (++headerLines > 6) break;
          headerCells.push(...rebuildCells(r, cellGap));
          continue;
        }
        // A lone footnote marker sitting on its own baseline between two rows
        // is not the end of the table. It carries no cells, so it can never be
        // mistaken for data; skipping it keeps the row it marks (the Rebuking
        // grid's last row is the one that is asterisked).
        if (dataRows.length && rebuildCells(r, cellGap).length <= 1 && /^[*†‡]$/.test(firstRaw)) continue;
        // A table that wraps a cell over two printed lines (`wrapped`) has a line
        // under a row that opens no row of its own: it belongs to the row above
        // while it sits within a wrap of it.
        if (t.wrapped && dataRows.length && !isDataFirst(firstRaw, r) && r[0].y - dataRows.at(-1)[0].y <= 8) continue;
        if (!isDataFirst(firstRaw, r) || !dataShaped(r)) break;
        if (dataRows.length && r[0].y - dataRows.at(-1)[0].y > 20) break;
        dataRows.push(r);
      }
      return { headerCells, dataRows };
    };
    let { headerCells, dataRows } = walk(rows, titleIdx);
    /** @type {(column: unknown) => {str: string, x: number} | undefined} The header cell that prints exactly a column's header, the nth from the left where the column names one. */
    const exactHeader = (column) => {
      const { header, occurrence = 1 } = /** @type {{header: string, occurrence?: number}} */ (column);
      return /** @type {{str: string, x: number}[]} */ (headerCells).filter((c) => fold(c.str) === fold(header)).sort((a, b) => a.x - b.x)[occurrence - 1];
    };
    // A narrow table beside a prose column collects the prose into its rows,
    // so the walk breaks on the first interleaved line. The declared headers
    // say how wide the table really is — re-clip to their extent and re-walk.
    // A table that spans its page (`fullWidth`), whose repeated headers a
    // match by name cannot place, is never re-clipped.
    if (!t.colsFromHeader && !t.fullWidth) {
      const matchedXs = (t.cols ?? [])
        .map(
          (c) =>
            (
              (c.occurrence ? exactHeader(c) : null)
              ?? headerCells.find((h) => fold(h.str) === fold(c.header) || fold(h.str).startsWith(fold(c.header)))
              ?? headerCells.find((h) => fold(h.str).length >= 4 && fold(c.header).startsWith(fold(h.str)))
            )?.x,
        )
        .filter((x) => x != null);
      if (matchedXs.length === (t.cols ?? []).length) {
        const headerRight = Math.max(...matchedXs) + 50;
        // Only a genuinely NARROW table re-clips — nibbling a full-width
        // table's last column is worse than tolerating interleave.
        if (headerRight < clipX1 - 60) {
          rows = rowsAt(Math.min(clipX1, headerRight));
          titleIdx = rows.findIndex((r) => fold(joinRow(r)).includes(fold(t.title)));
          ({ headerCells, dataRows } = walk(rows, titleIdx));
        }
      }
    }
    if (dataRows.length < 4) {
      warn(`${entry.id}: table "${t.title}" resolved only ${dataRows.length} data row(s)`);
      continue;
    }
    /* A table whose columns ARE the scale it is read at — the rebuking grid,
     * whose columns are the crusader's levels. Authoring those headers would
     * transcribe how many levels the table prints and where it stops, which is
     * a value off the page like any other. They are DISCOVERED instead: the
     * header line to the right of the label column votes one column each, keyed
     * by position, and the runtime reads what each one SAYS out of the seat's
     * own book (see `headerBand` below). What ships is geometry — the same
     * thing every other span in this file is.
     */
    let discovered = null;
    if (t.colsFromHeader) {
      const labelCell
        = headerCells.find((c) => fold(c.str) === fold(t.labelHeader))
          ?? headerCells.find((c) => fold(c.str).startsWith(fold(t.labelHeader)))
          ?? headerCells.find((c) => fold(t.labelHeader).startsWith(fold(c.str)) && fold(c.str).length >= 3);
      if (!labelCell) {
        warn(`${entry.id}: table "${t.title}" — no label header to discover columns from`);
        continue;
      }
      // The scale line is the header line carrying the MOST cells right of the
      // label column. It is not the label header's own line — that header can
      // sit a line above the scale, under a spanning caption — and it is not
      // simply the last line either. Counting is the only rule that survives
      // both arrangements without knowing what any of the cells say.
      const byLine = new Map();
      for (const c of headerCells) {
        if (c.x <= labelCell.x + 4) continue;
        const key = Math.round(c.y / 4);
        (byLine.get(key) ?? byLine.set(key, []).get(key)).push(c);
      }
      const scaleCells = [...byLine.values()].sort((a, b) => b.length - a.length)[0] ?? [];
      scaleCells.sort((a, b) => a.x - b.x);
      if (scaleCells.length < 2) {
        warn(`${entry.id}: table "${t.title}" — only ${scaleCells.length} scale column(s) discovered`);
        continue;
      }
      discovered = { cells: scaleCells, labelCell, scaleY: scaleCells[0].y };
    }
    // Authored column order is the REGISTER's; physical order comes from the
    // matched header x (the label column sits mid-table in a progression).
    // Spans are assigned per physical index, so the two must be reconciled
    // here — every header has to match, or the table cannot be ordered.
    const declared = discovered
      ? [
          { key: "__label", header: t.labelHeader, hx: discovered.labelCell.x },
          ...discovered.cells.map((c, i) => ({ key: `c${i + 1}`, header: c.str, hx: c.x })),
        ]
      : [{ key: "__label", header: t.labelHeader }, ...(t.cols ?? [])];
    let unmatched = false;
    for (const w of discovered ? [] : declared) {
      // `occurrence` picks the nth exact header match in x order — the
      // two-tradition class prints "1".."6" twice (arcane and divine spell groups).
      // One that is not found is a miss: any looser match is another column's header.
      const near = w.occurrence ? [] : headerCells;
      const cell
        = exactHeader(w)
          ?? near.find((c) => fold(c.str).startsWith(fold(w.header)))
        // A wrapped header prints only its first line on the header row
        // ("Damage" for "Damage Bonus") — match the authored name's prefix.
        // The length gate admits "Hit" (for "Hit Dice") but still refuses
        // one- and two-glyph fragments that would prefix half the register.
          ?? near.find((c) => fold(c.str).length >= 3 && fold(w.header).startsWith(fold(c.str)))
        // Tight settings can still glue a header to its neighbour into one
        // rebuilt cell, which no prefix rule reaches — as a last resort take
        // a cell that CONTAINS the authored name whole.
          ?? near.find((c) => fold(w.header).length >= 4 && fold(c.str).includes(fold(w.header)));
      if (!cell) {
        warn(`${entry.id}: table "${t.title}" missing header "${w.header}"`);
        unmatched = true;
      } else w.hx = cell.x;
    }
    if (unmatched) continue;
    const wanted = [...declared].sort((a, b) => a.hx - b.hx);
    // Column spans come from the DATA, not the headers: headers are
    // left-aligned while number cells are right-aligned or centred, so header
    // x lands nowhere near its data — and neighbouring cells can sit within a
    // word-space of each other, so x-gap clustering under-counts. Instead the
    // rows whose rebuilt cell count EQUALS the authored column count vote the
    // spans per index; rows with extra fragments still extract through those
    // spans at runtime.
    const idealRows = dataRows.map((r) => rebuildCells(r, cellGap)).filter((cells) => cells.length === wanted.length);
    let groups;
    if (idealRows.length >= 3) {
      groups = wanted.map((_, i) => ({
        x0: Math.min(...idealRows.map((cells) => cells[i].x)),
        x1: Math.max(...idealRows.map((cells) => cells[i].x + Math.max(cells[i].w ?? 0, 4))),
      }));
    } else {
      // Twelve tight single-digit columns (a two-tradition class's spell groups)
      // fuse below the declared count in every row — fall back to spans
      // midway between the matched HEADER positions, which single-digit
      // centred cells sit under closely enough.
      warn(`${entry.id}: table "${t.title}" — header-span fallback (${idealRows.length} ideal row(s))`);
      const hs = wanted.map((w) => w.hx);
      const dataX1 = Math.max(...dataRows.flat().map((i) => i.x + (i.w ?? 0)));
      groups = wanted.map((w, i) => ({
        x0: i === 0 ? Math.min(...dataRows.map((r) => r[0].x)) - 2 : (hs[i - 1] + hs[i]) / 2 + 2,
        x1: i === wanted.length - 1 ? dataX1 + 4 : (hs[i] + hs[i + 1]) / 2 + 2,
      }));
    }
    const tableX0 = groups[0].x0;
    const tableX1 = groups.at(-1).x1;
    // A column may state its own span (`spans`, by column key, the label column
    // as `label`): a cell the data's own spread cannot place, as a title that
    // wraps past the last cell the voting rows hold, is given its edges.
    const spanOf = (idx) => {
      const own = t.spans?.[wanted[idx].key === "__label" ? "label" : wanted[idx].key];
      if (Array.isArray(own)) return { x0: own[0], x1: own[1] };
      return {
        x0: idx === 0 ? tableX0 - 6 : (groups[idx - 1].x1 + groups[idx].x0) / 2,
        x1: idx === groups.length - 1 ? tableX1 + 10 : (groups[idx].x1 + groups[idx + 1].x0) / 2,
      };
    };
    const labelIdx = wanted.findIndex((w) => w.key === "__label");
    const labelSpan = spanOf(labelIdx);
    // A wrapped cell's lines sit above and below its row's label, so the box
    // reaches a wrap's distance past the first and last label.
    const wrapPad = t.wrapped ? 6 : 0;
    const y0 = dataRows[0][0].y - 4 - wrapPad;
    const y1 = dataRows.at(-1)[0].y + 5 + wrapPad;
    // One y-band per label row, cut midway between neighbouring labels, so a
    // wrapped cell's lines read with the row they wrap around.
    const labelYs = dataRows.map((r) => r[0].y);
    const rowBands = t.wrapped
      ? labelYs.map((y, i) => ({
          y0: i === 0 ? y0 : (labelYs[i - 1] + y) / 2,
          y1: i === labelYs.length - 1 ? y1 : (y + labelYs[i + 1]) / 2 - 0.01,
        }))
      : null;
    const gridCols = wanted
      .map((w, i) => ({ w, i }))
      .filter(({ w }) => w.key !== "__label")
      .map(({ w, i }) => ({ key: w.key, ...spanOf(i), ...(w.pattern ? { pattern: w.pattern } : {}) }));
    if (t.band) gridCols.unshift({ key: "band", ...labelSpan, pattern: "rollBand" });
    fields[tname] = {
      op: "grid", page: t.page,
      box: { x0: tableX0 - 6, x1: tableX1 + 10, y0, y1 },
      label: labelSpan,
      cols: gridCols,
      gapMin: tname === "progression" ? TITLE_WORD_GAP : 2,
      ...(rowBands ? { rowBands } : {}),
      // A table whose rows hold a raised run (a superscript ordinal, set a little over 3pt above its baseline)
      // states the tolerance its rows bucket by (`rowTol`), so the run reads in its own row.
      ...(!rowBands && t.rowTol ? { rowTol: t.rowTol } : {}),
      // Where the column HEADERS sit, for a table whose columns are the scale
      // it is read at. The runtime reads what they say out of the seat's own
      // book, so no printed level, and no count of them, is authored or shipped
      // — only where on the page to look.
      // Banded on the SCALE line, not on the label header's — the two are
      // different lines whenever a spanning caption pushes the label up.
      ...(discovered ? { headerBand: { y0: discovered.scaleY - 5, y1: discovered.scaleY + 4 } } : {}),
    };
    tableEdges.push({ page: t.page, x0: tableX0, y0, y1 });
  }

  /* --- header bullets, clipped to the anchor column AND short of any table
         that shares their LINES, so a beside-the-header table's figures cannot
         bleed into the joined text ("Hit Dice: 1d8" + "8,000" reads as 1d88).
         A full-width table at the page bottom shares no lines and must not
         collapse the boxes. --- */
  // A field's label varies by book ("Key Attribute:" is RR vocabulary; BTA
  // prints "Prime Requisite:") — each row lists every accepted label and the
  // first one found wins, so a miss warns only when NO label matches.
  const HEADER_FIELDS = [
    ["hitDie", ["Hit Dice:"], "dice"],
    ["maximumLevel", ["Maximum Level:"], "int"],
    ["keyAttribute", ["Key Attribute:", "Prime Requisite:"], "raw"],
    ["requirements", ["Requirements:"], "raw"],
  ];
  const headerWindow = pd.items.filter(
    (i) => colOf(i.x, cols) === anchor.col && i.y > anchor.y - 2 && i.y < anchor.y + 100,
  );
  for (const [key, labels, pattern] of HEADER_FIELDS) {
    let it = null;
    let label = labels[0];
    for (const l of labels) {
      it = headerWindow.find((i) => i.str.trim().startsWith(l)) ?? findLabelRun(headerWindow, l);
      if (it) {
        label = l;
        break;
      }
    }
    if (!it) {
      warn(`${entry.id}: header bullet "${labels.join('" / "')}" not found on p.${page}`);
      continue;
    }
    // The value trails its label on the same line within the header block —
    // a fixed reach beats detectColumns here, which sees phantom columns on
    // pages whose progression table is full-width.
    const overlapping = tableEdges.filter((e) => e.page === page && it.y >= e.y0 - 12 && it.y <= e.y1 + 4);
    // A label-anchored spread sets no table beside its header, and its values
    // run to the column's edge.
    const bulletRight = Math.min(anchorLabel ? colRight : it.x + 150, pd.width, ...overlapping.map((e) => e.x0 - 12));
    fields[key] = {
      op: "value", page,
      box: { x0: colX - 5, x1: bulletRight, y0: it.y - 3, y1: it.y + 6 },
      pattern,
      dropText: [label],
    };
  }

  /* --- the proficiency list: raw text; the binder token-matches names --- */
  if (spec.profList) {
    const pPage = spec.profList.page ?? page;
    const ppd = pPage === page ? pd : await pageItems(doc, pPage);
    // The gentler defColumns, not the raw detector: a class page is dominated
    // by its tables, which starve the histogram into reporting one column —
    // and a one-column read boxes the list across the FULL page width,
    // sweeping in the neighbouring column's prose. Then drop any detected
    // start closer than 150px to its predecessor: the list's own
    // comma-aligned entries can vote a phantom column mid-list, which would
    // clip every line's tail — a real text column is never that narrow.
    const pcols = defColumns(ppd).filter((x, i, a) => i === 0 || x - a[i - 1] >= 150);
    // The label can split across runs ("Venturer Proficiency" + "List:") and
    // sit mid-row beside the other column's prose — so after the direct and
    // whole-line matches, fall back to the longest word-prefix a single run
    // carries.
    // A generic label ("Proficiency List:") also occurs as a PHRASE inside
    // the Proficiency Progression sentence above it ("…from their class
    // proficiency list and one general…"), and a wrapped line can even start
    // with it. The printed label is always the LOWEST occurrence — the list
    // follows the progression paragraph in every spread — so both clauses
    // prefer the bottom-most match.
    const startRuns = ppd.items.filter((i) => fold(i.str).startsWith(fold(spec.profList.label)));
    const labelIt = startRuns.length
      ? startRuns.reduce((a, b) => (b.y > a.y ? b : a), startRuns[0])
      : findLabelRun(ppd.items, spec.profList.label, { last: true });
    if (!labelIt) {
      warn(`${entry.id}: proficiency-list label "${spec.profList.label}" not found on p.${pPage}`);
    } else {
      const c = colOf(labelIt.x, pcols);
      // THE LIST BEGINS AT ITS LABEL. A run-in label sits on the left edge of
      // the column it introduces, so the box never starts left of it whatever
      // the column detector reported — and on a class page the detector is
      // starved by the templates table below and reports ONE column, which
      // boxed the list across the full page width and swept in the Proficiency
      // Progression paragraph printed beside it. Read in y-then-x order, that
      // paragraph's runs interleave with the list's, welding prose onto entry
      // names (the paragraph's closing words + the first list entry, RR p62) — which then
      // arrive as unresolved names nothing can match.
      //
      // `x0`/`x1` on the register entry override both edges, for a spread whose
      // label does not begin its column or whose list has prose to its RIGHT.
      const cx0 = spec.profList.x0 ?? Math.max(pcols[c] - 6, labelIt.x - 6);
      const cx1 = spec.profList.x1 ?? (pcols[c + 1] ? pcols[c + 1] - 6 : ppd.width);
      const below = ppd.items
        .filter((i) => colOf(i.x, pcols) === c && i.y >= labelIt.y && i.h < HEADING_MIN_H)
        .sort((a, b) => a.y - b.y);
      let stopY = ppd.height;
      let prevY = labelIt.y;
      // The list ends where its lines stop coming at the book's own pitch.
      const listPitch = (ppd.typography?.leading ?? 10) + 6;
      for (const i of below) {
        if (i.y - prevY > listPitch) {
          stopY = prevY + 8;
          break;
        }
        prevY = i.y;
      }
      // A section heading under the list also ends it — and because heading
      // glyphs are tall, the cut must clear the heading's TOP, or the box
      // catches its ascenders even when the baseline sits below y1.
      const headBelow = ppd.items
        .filter((i) => colOf(i.x, pcols) === c && i.h >= HEADING_MIN_H && i.y > labelIt.y + 2)
        .sort((a, b) => a.y - b.y)[0];
      if (headBelow) stopY = Math.min(stopY, headBelow.y - headBelow.h - 2);
      // THE PAGE PAINTS ITS CHAPTER TAB INTO THE MARGIN, mid-column. On a
      // recto it lands inside a right-hand list's own x-range, between two
      // printed lines, and joins the value as a word — "cLASSES" welded onto
      // "Intimidation". It is dropped by TEXT rather than by geometry: the tab
      // reads the same as the running head at the top of the page, and no
      // printed proficiency is ever called after the chapter.
      const runningHead = ppd.items
        .filter((i) => i.y < 60)
        .map((i) => i.str.trim())
        .join("")
        .trim();
      const tabs = [
        ...new Set(
          ppd.items
            .filter((i) => i.y > labelIt.y && fold(i.str) === fold(runningHead) && fold(i.str).length > 2)
            .map((i) => i.str.trim()),
        ),
      ];
      const boxes = [{ x0: cx0, x1: cx1, y0: labelIt.y - 3, y1: Math.min(stopY, spec.profList.y1 ?? ppd.height, ppd.height) }];
      // A list that turns a column (`continues: {page, col}`, the label's own
      // page) ends in that column's opening block: from the body top to the
      // first break in the list's pitch.
      const cont = spec.profList.continues;
      if (cont) {
        // On the label's own page the opening block joins the list's boxes; on
        // the page the list turns over to, it is a field of its own
        // (`profListMore`) the binder reads after the first.
        const cpd = cont.page === pPage ? ppd : await pageItems(doc, cont.page);
        const ccols = assists.pageColumns?.[cont.page] ?? (cont.page === pPage ? pcols : defColumns(cpd).filter((x, i, a) => i === 0 || x - a[i - 1] >= 150));
        const tx0 = ccols[cont.col] - 6;
        const tx1 = ccols[cont.col + 1] ? ccols[cont.col + 1] - 6 : cpd.width;
        const top = cpd.typography?.bodyTop ?? MM_BODY_TOP;
        let end = null;
        for (const i of cpd.items
          .filter((i) => i.x >= tx0 && i.x <= tx1 && i.y > top && i.h < HEADING_MIN_H && i.str.trim())
          .sort((a, b) => a.y - b.y)) {
          if (end != null && i.y - end > listPitch) break;
          end = i.y;
        }
        if (end == null) warn(`${entry.id}: proficiency-list continuation p.${cont.page} column ${cont.col} holds no line`);
        else if (cont.page === pPage) boxes.push({ x0: tx0, x1: tx1, y0: top, y1: end + 8 });
        else fields.profListMore = withFixes({ op: "value", page: cont.page, box: { x0: tx0, x1: tx1, y0: top, y1: end + 8 }, pattern: "raw" }, cpd, null, null);
      }
      // Through `withFixes`: a list whose lines carry no trailing space welds
      // a name broken over a line turn ("Fighting" + "Style Specialization")
      // unless the turn ships as a join.
      const listInstr = {
        op: "value", page: pPage,
        ...(boxes.length > 1 ? { boxes } : { box: boxes[0] }),
        pattern: "raw",
        dropText: [spec.profList.label, ...tabs],
      };
      // A label set in the first name's run cannot be dropped without the
      // name; it ships as a count of characters to skip off that run.
      const strip = new Map();
      const listRuns = runsIn(ppd, listInstr);
      for (const r of listRuns) {
        const at = r.str.indexOf(spec.profList.label);
        if (at !== -1 && r.str.trim().length > spec.profList.label.length) strip.set(r, at + spec.profList.label.length);
      }
      // A listed book's list states its spans over the names alone, so a label the page sets in
      // several runs (none of them the whole label) is dropped run by run: the leading runs whose
      // letters and digits end with the label's, whatever the line opens with ahead of it.
      const split = new Set();
      if (CLASS_FACTS_BOOKS[entry.book] && listRuns.every((r) => !(r.str.trim() === spec.profList.label.trim()))) {
        const want = fold(spec.profList.label);
        let seen = "";
        const lead = [];
        for (const r of listRuns) {
          lead.push(r);
          seen += fold(r.str);
          if (seen.endsWith(want)) {
            for (const l of lead) split.add(l);
            break;
          }
          if (seen.length > want.length + LABEL_LEAD) break;
        }
      }
      fields.profList = withFixes(listInstr, ppd, split.size ? split : null, strip.size ? strip : null);
    }
  }

  /* --- the intro prose: everything in the anchor column between the header
         bullets and the first section heading, as claimed paragraphs the
         import materializes into the document it creates --- */
  {
    const stopHeadings = ["Combat Characteristics", "Starting Class Powers", "Class Proficiencies"];
    // Below the four header bullets (they end ~50px under the anchor, or lower
    // where a spread sets them at a wider pitch — the lowest one found says),
    // above the first section heading — heading runs are display-size, so the
    // stop search must not pre-filter on body height. A label-anchored spread
    // has no heading above its bullets: its anchor IS the first bullet, so the
    // floor is the lowest bullet found and no fixed reach below the anchor
    // (which would swallow the prose's first line).
    const bulletsEnd = Math.max(anchorLabel ? anchor.y : anchor.y + 55, ...HEADER_FIELDS.map(([k]) => fields[k]?.box.y1 ?? 0));
    const colAll = pd.items
      .filter((i) => colOf(i.x, cols) === anchor.col && i.y > bulletsEnd && i.str.trim())
      .sort((a, b) => a.y - b.y || a.x - b.x);
    // A section heading is set in small caps, which reaches extraction
    // shattered into fragments ("CO", "mbat"), so its NAME exists only once the
    // line is rejoined. Display HEIGHT survives the shattering intact and ends
    // the passage whatever the heading happens to be called, which is what a
    // book using section names outside the list needs.
    const lines = [];
    for (const i of colAll) {
      const ln = lines.at(-1);
      if (ln && Math.abs(ln.y - i.y) < 3) {
        ln.str += i.str;
        ln.h = Math.max(ln.h, i.h);
      } else lines.push({ y: i.y, str: i.str, h: i.h });
    }
    // Three independent readings, and the passage ends at the EARLIEST. Taking
    // the earliest is what makes them safe to combine: a rejoin that scrambles
    // a line (a neighbouring column's table row sits within 3pt of a heading on
    // a three-column page) can then only miss a stop, never invent a later one.
    const named = (s) => stopHeadings.some((h) => fold(s).startsWith(fold(h)));
    const byRun = colAll.find((i) => named(i.str));
    const byLine = lines.find((l) => named(l.str));
    const byHeight = colAll.find((i) => i.h >= HEADING_MIN_H && i.x <= colX + 15);
    // A label-anchored spread has no section heading either: a table titled in
    // this column below the anchor, on the anchor's page, ends the prose.
    const byTable = anchorLabel
      ? Math.min(...located.filter((o) => o.tablePage === page && o.titleY > anchor.y && colOf(o.titleX0 + 2, cols) === anchor.col).map((o) => o.titleY))
      : Infinity;
    const stopY = Math.min(byRun?.y ?? Infinity, byLine?.y ?? Infinity, byHeight?.y ?? Infinity, byTable);
    // The intro is the column's prose: body-height lines opening on the prose
    // edge. The column band also holds the level grid's cells (RR p26, p32:
    // x303+ inside a column whose detected next edge is 340–360) and the
    // margin tab, which are neither. The box is cut to the prose's own right
    // edge — measured over every run in the prose face, because a line beside
    // the grid reaches extraction in several runs (RR p70: seven for 36
    // characters) and each must stay inside — and short of the first gridded
    // run set in another face beside it, so the grid alongside the paragraph
    // stays out.
    const edge = proseEdge(pd, cols, anchor.col, null);
    // A label-anchored spread has no section headings: its intro is the column.
    const yStop = (Number.isFinite(stopY) ? stopY : anchorLabel ? pd.height : anchor.y + 300) - 3;
    // A candidate line holds a word: the stat block opens each of its lines
    // with a one-character control run on the edge (RR p94, U+008D), which
    // `trim` does not blank and which is not a line. The intro is then the
    // candidates in their own dominant face — a stat label set on the edge
    // in the face of emphasis is not the prose it stands above.
    const cands = colAll.filter(
      (i) => i.h >= 7 && i.h < HEADING_MIN_H && onEdge(edge, i.x) && i.y < yStop && /[A-Z0-9]/i.test(i.str),
    );
    const face = dominantAlias({ items: cands });
    const intro = cands.filter((i) => i.alias === face);
    if (intro.length >= 3) {
      // A label-anchored intro opens on the bullets' heels, its first line run
      // in behind a label ("Lore:") off the prose edge: the box starts at the
      // column's first body line after the bullets, not at the first edge line.
      const firstBody = anchorLabel ? colAll.find((i) => i.h < HEADING_MIN_H && i.y < yStop) : null;
      const y0 = Math.min(intro[0].y, firstBody?.y ?? Infinity) - 6;
      const y1 = intro.at(-1).y + 6;
      const inBand = (i) => i.y > y0 && i.y < y1;
      const right = Math.max(...colAll.filter((i) => inBand(i) && i.alias === face).map((i) => i.x + i.w)) + 4;
      const beside = columnRows(pd, cols, anchor.col)
        .filter((ln) => inBand(ln[0]) && ln.some((it) => it.h >= 7) && isGridLine(ln))
        .flat()
        .filter((i) => i.alias !== face && i.x > (edge.x ?? edge.colX) + edge.tol)
        .map((i) => i.x - 2);
      const para = { box: { x0: (edge.x ?? edge.colX) - 5, x1: Math.min(colRight, right, ...beside), y0, y1 } };
      // What the box still encloses of the grid is dropped by FACE: the page
      // sets the level grid and its footnote in the table's own face, and
      // geometry cannot keep them out — the footnote sits 4pt above a prose
      // baseline, where an ordinal would, and the XP column's widest cell
      // starts inside the prose's right edge (RR p70, p74). The faces are
      // read off the gridded rows the band holds, page-wide, because the
      // grid straddles the column; the runs go out as ordinals, never text.
      const byY = new Map();
      for (const i of pd.items) {
        if (!inBand(i) || !i.str.trim()) continue;
        const k = Math.round(i.y / 3);
        if (!byY.has(k)) byY.set(k, []);
        byY.get(k).push(i);
      }
      const gridFaces = new Set();
      for (const ln of byY.values()) {
        const row = ln.sort((a, b) => a.x - b.x);
        if (row.every((it) => !(it.h >= 7)) || !isGridLine(row)) continue;
        for (const it of row) if (it.alias !== face) gridFaces.add(it.alias);
      }
      const foreign = new Set(runsIn(pd, para).filter((r) => gridFaces.has(r.alias)));
      fields.description = { op: "text", page, paras: [withFixes(para, pd, foreign.size ? foreign : null, null)] };
    } else {
      warn(`${entry.id}: intro prose not captured (${intro.length} line(s) before the first section)`);
    }
  }

  /* --- the passage's further columns, where a spread's prose runs past its
         first column (`assists.continuation`): paragraph boxes on their own
         pages, less the proficiency list where it shares a column --- */
  {
    const exclude = (fields.profList?.boxes ?? (fields.profList ? [fields.profList.box] : [])).map((box) => ({ page: fields.profList.page, box }));
    const more = [];
    for (const c of await continuationColumns(doc, entry.id, assists, { exclude })) {
      more.push(...paragraphBoxes(toLines(c.items), c.x0, c.x1, c.pd.typography?.paraGap).map((p) => ({ ...withFixes(p, c.pd), page: c.page })));
    }
    if (more.length) {
      if (fields.description) fields.description.paras.push(...more);
      else fields.description = { op: "text", page, paras: more };
    }
  }

  /* --- per-page raw body text: the binder resolves award grant-levels and
         the cleave phrase against the reader's own words. One op PER COLUMN,
         not per page: a full-page box joins the two print columns line by
         line, interleaving their sentences — which breaks any pattern longer
         than a line fragment. The binder concatenates every body field in
         emission order (page, then column), preserving reading order. The
         >=150px filter drops phantom columns a table's cell alignment can
         vote into the histogram — a real text column is never that narrow. --- */
  const rawColumns = async (prefix, pages) => {
    for (const p of pages) {
      const bpd = p === page ? pd : await pageItems(doc, p);
      // Margins at 30, not 45: BTA's recto pages set their left column at x36,
      // and a 45 margin silently dropped that whole column from the body — every
      // award printed there parked level-unresolved, and a pattern could then
      // match the SAME phrase in a neighbouring class's column instead.
      const bcols = defColumns(bpd).filter((x, i, a) => i === 0 || x - a[i - 1] >= 150);
      const edges = [...bcols.slice(1).map((x) => x - 6), bpd.width - 30];
      // The top edge is the book's declared body top where it declares one: a
      // book whose text starts above 50 loses each page's first line otherwise,
      // and a sentence that turns the page loses its middle.
      const by0 = bpd.typography?.bodyTop ?? 50;
      let bx0 = 30;
      edges.forEach((bx1, ci) => {
        fields[`${prefix}${p}c${ci}`] = {
          op: "value", page: p,
          box: { x0: bx0, x1: bx1, y0: by0, y1: bpd.height },
          pattern: "raw",
        };
        bx0 = bx1;
      });
    }
  };
  await rawColumns("body", entry.pages);
  // A class built by the JJ procedure on a racial value reads that value's
  // cost from the page the race prints it on, column by column like the body.
  if (spec.build?.race?.pages?.length) await rawColumns("race", spec.build.race.pages);

  // A tongue sentence the body columns weld is bounded by `tongues: {page, boxes}`: each box
  // is a `race<page>c<i>` field read word by word, which `classTexts` joins into the race text the
  // class's `reads.tongues` spans point into. The hyphen merge is dropped, as for `trainingProse`.
  if (spec.tongues?.boxes?.length) {
    const gPage = spec.tongues.page ?? page;
    const gpd = gPage === page ? pd : await pageItems(doc, gPage);
    spec.tongues.boxes.forEach((b, i) => {
      const key = `race${gPage}c${i}`;
      if (fields[key]) throw new Error(`tongues: ${key} is already a field of the class`);
      const read = withFixes({ op: "value", page: gPage, box: { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 }, pattern: "raw" }, gpd, null, null);
      if (read.fixes) {
        delete read.fixes.mergeHyphen;
        if (!Object.keys(read.fixes).length) delete read.fixes;
      }
      fields[key] = read;
    });
  }

  // A training paragraph its level table folds through is bounded by the register's
  // `training.boxes`. The hyphen merge is dropped: a hyphenated weapon or style name keeps its hyphen.
  if (spec.training?.boxes?.length) {
    const tPage = spec.training.page ?? page;
    const tpd = tPage === page ? pd : await pageItems(doc, tPage);
    const boxes = spec.training.boxes.map((b) => ({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 }));
    const prose = withFixes(
      { op: "value", page: tPage, ...(boxes.length > 1 ? { boxes } : { box: boxes[0] }), pattern: "raw" },
      tpd, null, null,
    );
    if (prose.fixes) {
      delete prose.fixes.mergeHyphen;
      if (!Object.keys(prose.fixes).length) delete prose.fixes;
    }
    fields.trainingProse = prose;
    // A class that states its training by `reads` points only at words the
    // vocabulary knows: what the executor reads from these boxes is checked here.
    if (spec.training.reads) {
      const text = joinRuns(runsIn(tpd, prose), prose.fixes);
      const problems = readProblems(spec.training.reads, spec.training.skips, text);
      if (problems.length) throw new Error(`training reads: ${problems.join("; ")}`);
    }
  } else if (spec.training?.reads) {
    throw new Error("training reads need training.boxes: they point into the box's text");
  }

  // The sentence that says what Intellect bonus the class's templates spend, bounded by
  // `templateInt: {page, box}` and pointed into by `reads.templateInt`.
  if (spec.templateInt) {
    const instr = { op: "value", page: 0, box: {}, pattern: "raw" };
    Object.assign(instr, /** @type {object} */ (spec.templateInt));
    withFixes(instr, await pageItems(doc, instr.page), null, null);
    Object.assign(fields, { templateInt: instr });
  }

  // A class that states facts by position (`reads`) points only at characters of
  // the texts the shipped executor reads from the fields above. The texts are
  // read by that executor and joined by `classTexts`, and every span is proven
  // against them.
  const probe = { schema: "acks-cookbook/2", entries: { [entry.id]: { kind: entry.kind, name: entry.name, pages: entry.pages, fields } } };
  let executed = null;
  const executedFields = async () => (executed ??= (await executeEntry(doc, probe, { tables: {} }, entry.id, {})).fields);
  let readsOut = null;
  if (spec.reads) {
    const texts = classTexts(await executedFields());
    const problems = readsProblems(spec.reads, texts);
    if (problems.length) throw new Error(`reads: ${problems.join("; ")}`);
    readsOut = { ...spec.reads };
  }

  // An award states the level it is granted at (`at`) and how many copies of its ability it stands for
  // (`copies`) by the position of the figure or count word in the body, proven by its shape here.
  if ((spec.awards ?? []).some((a) => a.at !== undefined || (a.copies !== undefined && Array.isArray(a.copies)))) {
    const problems = awardsProblems(spec.awards, classTexts(await executedFields()));
    if (problems.length) throw new Error(`awards: ${problems.join("; ")}`);
  }

  // A class whose variant table prints one training per row (`training.options`) states, per option, the row of the
  // executed table and the positions of its words (`reads`, `skips`), proven against the row's text (`trainingRowText`)
  // the import reads them from. The header row is no option: an option names the rows it lists.
  if (spec.training?.options) {
    const rows = (await executedFields()).training?.rows ?? [];
    const problems = [];
    if (!Array.isArray(spec.training.options) || !spec.training.options.length) problems.push("options is a non-empty list");
    if (!spec.tables?.training?.labelHeader) problems.push("options need the table's labelHeader, the group's label");
    const seen = new Set();
    (Array.isArray(spec.training.options) ? spec.training.options : []).forEach((o, i) => {
      const row = Number.isInteger(o?.row) ? rows[o.row] : null;
      if (!row) return problems.push(`option ${i} names no row of the executed training table`);
      if (seen.has(o.row)) problems.push(`option ${i} repeats row ${o.row}`);
      seen.add(o.row);
      for (const m of readProblems(o.reads, o.skips, trainingRowText(row))) problems.push(`option ${i} ${m}`);
    });
    if (problems.length) throw new Error(`training options: ${problems.join("; ")}`);
  }

  // A class whose templates state their Proficiencies cells by position
  // (`templateProfs`, one entry list per template row) points only at the cells
  // the shipped executor reads. Each list is proven against its folded cell
  // here; that its names resolve is proven once every content cookbook is known
  // (`proveTemplateProfs`).
  let templateProfsOut = null;
  if (spec.templateProfs) {
    const rows = (await executedFields()).templates?.rows ?? [];
    if (rows.length !== spec.templateProfs.length) throw new Error(`templateProfs: ${spec.templateProfs.length} row(s) of spans for ${rows.length} template row(s)`);
    const problems = spec.templateProfs.flatMap((list, i) => profCellProblems(list, profCellText(rows[i].cells.proficiencies)).map((m) => `row ${i} ${m}`));
    if (problems.length) throw new Error(`templateProfs: ${problems.join("; ")}`);
    TEMPLATE_PROF_CELLS.set(entry.id, rows.map((r) => profCellText(r.cells.proficiencies)));
    templateProfsOut = { rows: spec.templateProfs };
  }

  // A class whose template names are stated by position (`templateNames`, one entry list per
  // template row) is proven the same way against each row's folded name cell.
  let templateNamesOut = null;
  if (spec.templateNames) {
    const rows = (await executedFields()).templates?.rows ?? [];
    if (rows.length !== spec.templateNames.length) throw new Error(`templateNames: ${spec.templateNames.length} row(s) of spans for ${rows.length} template row(s)`);
    const problems = spec.templateNames.flatMap((list, i) => templateNameProblems(list, profCellText(rows[i].cells?.template)).map((m) => `row ${i} ${m}`));
    if (problems.length) throw new Error(`templateNames: ${problems.join("; ")}`);
    templateNamesOut = { rows: spec.templateNames };
  }

  // The same for the Starting Equipment cells (`templateGear`, one record per
  // template row): the spans are proven against the folded cell here, and that
  // the refs name the library once every content cookbook is known
  // (`proveTemplateGear`).
  let templateGearOut = null;
  if (spec.templateGear) {
    const rows = (await executedFields()).templates?.rows ?? [];
    if (rows.length !== spec.templateGear.length) throw new Error(`templateGear: ${spec.templateGear.length} row(s) of spans for ${rows.length} template row(s)`);
    const problems = spec.templateGear.flatMap((row, i) => gearCellProblems(row, profCellText(rows[i].cells.equipment)).map((m) => `row ${i} ${m}`));
    if (problems.length) throw new Error(`templateGear: ${problems.join("; ")}`);
    TEMPLATE_GEAR_CELLS.set(entry.id, rows.map((r) => profCellText(r.cells.equipment)));
    templateGearOut = { rows: spec.templateGear };
  } else if (fields.templates) {
    // The binder's own reader of a Starting Equipment cell stands on no ratchet
    // row, so a class whose templates print one states `templateGear`: one that
    // did not would be read by that reader unlisted.
    const rows = (await executedFields()).templates?.rows ?? [];
    if (rows.some((r) => profCellText(r.cells?.equipment))) {
      throw new Error("its templates print Starting Equipment and the entry states no templateGear");
    }
  }

  // A class whose proficiency list is stated by position (`profList.spans`) is proven the
  // way a template's cell is: the spans against the folded list the executor reads, here;
  // that the names resolve once every content cookbook is known (`proveListProfs`).
  let listProfsOut = null;
  if (spec.profList?.spans) {
    const cell = (await executedFields()).profList;
    const problems = profCellProblems(spec.profList.spans, profCellText(cell));
    if (problems.length) throw new Error(`profList spans: ${problems.join("; ")}`);
    LIST_PROF_CELLS.set(entry.id, [profCellText(cell)]);
    listProfsOut = { entries: spec.profList.spans };
    // The page turns a list over into a field of its own (`profListMore`): its spans are proven the same way.
    if (spec.profList.moreSpans) {
      const more = (await executedFields()).profListMore;
      const moreProblems = profCellProblems(spec.profList.moreSpans, profCellText(more));
      if (moreProblems.length) throw new Error(`profList moreSpans: ${moreProblems.join("; ")}`);
      LIST_PROF_CELLS.get(entry.id).push(profCellText(more));
      listProfsOut.more = spec.profList.moreSpans;
    }
  }

  // A class whose abilities column is stated by position (`abilitiesCells`, one list per
  // progression row) is proven against the folded cells the executor reads: a row's list is
  // empty where its cell holds no letter or digit, and holds every word of the cell where it
  // does. No name is resolved: each is read by its own print at import.
  let abilitiesCellsOut = null;
  if (spec.abilitiesCells) {
    if (!spec.abilitiesLadder) throw new Error("abilitiesCells: the class names no abilitiesLadder");
    const rows = (await executedFields()).progression?.rows ?? [];
    if (rows.length !== spec.abilitiesCells.length) throw new Error(`abilitiesCells: ${spec.abilitiesCells.length} list(s) of spans for ${rows.length} progression row(s)`);
    const problems = spec.abilitiesCells.flatMap((list, i) => abilitiesCellProblems(list, profCellText(rows[i].cells?.[spec.abilitiesLadder])).map((m) => `row ${i} ${m}`));
    if (problems.length) throw new Error(`abilitiesCells: ${problems.join("; ")}`);
    abilitiesCellsOut = { rows: spec.abilitiesCells };
  }

  // A class is refused where a text that holds a fact has no spans: the binder reads none of a class's sentences.
  {
    const texts = classTexts(await executedFields());
    const afterLabel = (line) => (line.includes(":") ? line.slice(line.indexOf(":") + 1) : line);
    const missing = [];
    // A line is a fact for `reads` where it holds an attribute abbreviation, welded to its neighbours or not, or a
    // phrase of its table: a line of other words has no attribute to state.
    const holdsAttribute = (line, table) => {
      const words = String(line).split(/\s+/u);
      if (words.some((_, i) => words.some((_w, j) => j >= i && table.has(printKey(words.slice(i, j + 1).join(" ")))))) return true;
      const letters = [...String(line)].filter((ch) => /\p{L}/u.test(ch)).join("");
      for (let i = 0; i + 3 <= letters.length; i++) if (ATTRIBUTE_TOKENS.has(printKey(letters.slice(i, i + 3)))) return true;
      return false;
    };
    if (holdsAttribute(afterLabel(texts.keyAttribute), KEY_ATTRIBUTE_TOKENS) && !spec.reads?.attributes?.length) missing.push("its key-attribute line holds an attribute and states no `reads.attributes`");
    if (holdsAttribute(afterLabel(texts.requirements), REQUIREMENT_TOKENS) && /\d/.test(afterLabel(texts.requirements)) && !spec.reads?.requirements?.length) missing.push("its requirements line holds an attribute and a digit and states no `reads.requirements`");
    if (/\p{L}/u.test(profCellText((await executedFields()).profList)) && !spec.profList?.spans) missing.push("its proficiency list holds a letter and states no `profList.spans`");
    if (/\p{L}/u.test(profCellText((await executedFields()).profListMore)) && !spec.profList?.moreSpans) missing.push("its proficiency list's continuation holds a letter and states no `profList.moreSpans`");
    if (spec.abilitiesLadder && !spec.abilitiesCells) {
      const held = ((await executedFields()).progression?.rows ?? []).some((r) => /\p{L}/u.test(profCellText(r.cells?.[spec.abilitiesLadder])));
      if (held) missing.push("its abilities column holds a letter and states no `abilitiesCells`");
    }
    (spec.awards ?? []).forEach((a, i) => {
      if (a.from !== undefined) missing.push(`award ${i} states a \`from\` pattern and no \`at\` span`);
      if (a.copies !== undefined && !Array.isArray(a.copies)) missing.push(`award ${i} states a \`copies\` pattern and no span`);
      if (!a.starting && a.at === undefined && !a.choice) missing.push(`award ${i} states no level (\`starting\` or an \`at\` span)`);
    });
    if (spec.cleaves?.pattern) missing.push("it states a `cleaves.pattern`, where a class states `reads.cleave`");
    const tplRows = (await executedFields()).templates?.rows ?? [];
    if (tplRows.some((r) => /\p{L}/u.test(profCellText(r.cells?.proficiencies))) && !spec.templateProfs) missing.push("its template rows hold a Proficiencies cell and state no `templateProfs`");
    const named = ((await executedFields()).templates?.rows ?? []).some((r) => /\p{L}/u.test(profCellText(r.cells?.template)));
    if (named && !spec.templateNames) missing.push("its template rows hold a name and state no `templateNames`");
    if (missing.length) throw new Error(`${entry.id}: ${missing.join("; ")}`);
  }

  return {
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: citeFor(entry.book, page),
    pages: entry.pages,
    ...(entry.icon ? { icon: entry.icon } : {}),
    meta: {
      ...entry.meta,
      key: spec.key,
      // Which race this class is an expression of, where the register says.
      // A classification, like `chassis` beside it — the tongues themselves
      // are still read from the reader's own page.
      ...(spec.race ? { race: spec.race } : {}),
      chassis: spec.chassis ?? {},
      ...(spec.factored ? { factored: true } : {}),
      ...(spec.core ? { core: true } : {}),
    },
    ...(spec.awards?.length ? { awards: spec.awards } : {}),
    ...(spec.cleaves ? { cleaves: spec.cleaves } : {}),
    // The progression column whose cells name what a level grants: the binder
    // reads each as awards (`abilityAwards`).
    ...(spec.abilitiesLadder ? { abilitiesLadder: spec.abilitiesLadder } : {}),
    // The class's allocation under the JJ class-creation procedure, where the
    // book prints a build's results but not its experience in text: the
    // binder prices it against the world's builder tables.
    ...(spec.build ? { build: spec.build } : {}),
    // The run-in the spread states its combat training under — declared per
    // class because the label is not the same on every spread; `labelHeader` names the path group.
    ...(spec.training || spec.tables?.training?.labelHeader
      ? {
          training: {
            runin: spec.training?.runin,
            ...(spec.training?.reads
              ? {
                  reads: spec.training.reads,
                  ...(spec.training.skips ? { skips: spec.training.skips } : {}),
                }
              : {}),
            ...(spec.tables?.training?.labelHeader ? { labelHeader: spec.tables.training.labelHeader } : {}),
            ...(spec.training?.options ? { options: spec.training.options.map(({ row, reads, skips }) => ({ row, reads, ...(skips ? { skips } : {}) })) } : {}),
          },
        }
      : {}),
    ...(spec.casting?.length ? { casting: spec.casting } : {}),
    ...(spec.skills?.length ? { skills: spec.skills } : {}),
    // The entries of the class's printed progression tables (a picture the
    // executor reads by OCR), named by id; the import executes them.
    ...(spec.classTables ? { classTables: spec.classTables } : {}),
    ...(readsOut ? { reads: readsOut } : {}),
    ...(templateProfsOut ? { templateProfs: templateProfsOut } : {}),
    ...(templateNamesOut ? { templateNames: templateNamesOut } : {}),
    ...(templateGearOut ? { templateGear: templateGearOut } : {}),
    ...(listProfsOut ? { listProfs: listProfsOut } : {}),
    ...(abilitiesCellsOut ? { abilitiesCells: abilitiesCellsOut } : {}),
    fields,
  };
}

/** The folded Proficiencies cells of each class compiled with `templateProfs`, by entry id, until `proveTemplateProfs` reads them. */
const TEMPLATE_PROF_CELLS = new Map();

/**
 * Proves that each compiled class's template spans name the library: a name with
 * no `ref` answers through the ability index (a surface, else a withheld name's key), a name with one does not and
 * its `ref` is an entry. Run once every content cookbook is in `entryById`.
 * @param {Map<string, object>} classes the compiled classes, by entry id
 * @param {Map<string, object>} entryById every content entry, this run's and the earlier runs'
 */
function proveTemplateProfs(classes, entryById) {
  const surfaces = abilitySurfaceIndex(entryById);
  const prove = { resolve: profNameResolver(surfaces), exists: (ref) => entryById.has(ref) };
  const problems = [];
  for (const [id, e] of classes) {
    (e.templateProfs?.rows ?? []).forEach((list, i) => {
      for (const m of profCellProblems(list, TEMPLATE_PROF_CELLS.get(id)?.[i] ?? "", prove)) problems.push(`${id} templateProfs row ${i} ${m}`);
    });
  }
  if (problems.length) throw new Error(`templateProfs: ${problems.join("; ")}`);
}

/** The folded Starting Equipment cells of each class compiled with `templateGear`, by entry id, until `proveTemplateGear` reads them. */
const TEMPLATE_GEAR_CELLS = new Map();

/** The ids a book's own grids mint at import (`def.weapon.`, `def.armor.`, `def.priced.`): no cookbook entry holds them. */
const GRID_GEAR_REF = /^def\.(?:weapon|armor|priced)\./;

/**
 * Proves that each compiled class's gear refs name the library: a ref is a
 * cookbook entry, or an id a book's grid mints at import (shape only, since no
 * entry holds it). Run once every content cookbook is in `entryById`.
 * @param {Map<string, object>} classes the compiled classes, by entry id
 * @param {Map<string, object>} entryById every content entry, this run's and the earlier runs'
 */
function proveTemplateGear(classes, entryById) {
  const prove = { exists: (ref) => entryById.has(ref) || GRID_GEAR_REF.test(ref) };
  const problems = [];
  for (const [id, e] of classes) {
    (e.templateGear?.rows ?? []).forEach((row, i) => {
      for (const m of gearCellProblems(row, TEMPLATE_GEAR_CELLS.get(id)?.[i] ?? "", prove)) problems.push(`${id} templateGear row ${i} ${m}`);
    });
  }
  if (problems.length) throw new Error(`templateGear: ${problems.join("; ")}`);
}

/** The folded proficiency list of each class compiled with `profList.spans`, by entry id (its continuation's after it where the page turns the list over), until `proveListProfs` reads them. */
const LIST_PROF_CELLS = new Map();

/**
 * Proves that each compiled class's list spans name the library, as `proveTemplateProfs` does a template's.
 * @param {Map<string, object>} classes the compiled classes, by entry id
 * @param {Map<string, object>} entryById every content entry, this run's and the earlier runs'
 */
function proveListProfs(classes, entryById) {
  const surfaces = abilitySurfaceIndex(entryById);
  // The import answers a list's name and a template's by one rule (`profNameResolver`).
  const prove = { resolve: profNameResolver(surfaces), exists: (ref) => entryById.has(ref) };
  const problems = [];
  for (const [id, e] of classes) {
    const [first = "", more = ""] = LIST_PROF_CELLS.get(id) ?? [];
    for (const m of profCellProblems(e.listProfs?.entries, first, prove)) problems.push(`${id} profList spans ${m}`);
    if (e.listProfs?.more) for (const m of profCellProblems(e.listProfs.more, more, prove)) problems.push(`${id} profList moreSpans ${m}`);
  }
  if (problems.length) throw new Error(`profList spans: ${problems.join("; ")}`);
}

/**
 * kind.classMeta with `repertoires` — the Spells chapter's per-class
 * repertoire pages: a "<Class> Spell Repertoire" title, then a table per
 * three levels, headed "First Level <tradition> Spells" abreast: the row's
 * number printed once at the left, a name under each header, a school line
 * over each name. One grid per header row, keyed
 * `<class>.<tradition>L<levels>` (`divineL123`): the label span is the number
 * column and each header's span is a raw, gap-joined name column keyed
 * `L<level>`. The school line prints no number, so it falls out as a row with
 * no label; the row tolerance stays under the school line's offset so it never
 * merges into the name beside it. The grid closes on its last numbered row.
 */
async function compileRepertoires(doc, entry) {
  const fold = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  const LEVELS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
  const fields = {};
  for (const page of entry.pages) {
    const pd = await pageItems(doc, page);
    const items = pd.items.filter((i) => i.str.trim() && i.x >= 30 && i.x <= pd.width - 45 && i.y >= 50);
    const by = new Map();
    for (const it of items) {
      const k = Math.round(it.y / 3);
      (by.get(k) ?? by.set(k, []).get(k)).push(it);
    }
    const rows = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v.sort((a, b) => a.x - b.x));
    let classKey = null;
    let table = null;
    const flush = () => {
      if (classKey && table && table.lastY != null) {
        const first = table.bands[0];
        const cols = table.bands.map((b, i) => {
          const next = table.bands[i + 1];
          return { key: `L${b.level}`, x0: b.nameX - 6, x1: next ? next.nameX - 44 : pd.width - 30, pattern: "raw" };
        });
        fields[`${classKey}.${first.tradition}L${table.bands.map((b) => b.level).join("")}`] = {
          op: "grid",
          page,
          box: { x0: first.nameX - 40, x1: cols.at(-1).x1, y0: table.y + 3, y1: table.lastY + 5 },
          label: { x0: first.nameX - 40, x1: first.nameX - 6 },
          cols,
          gapMin: 2,
          rowTol: 2,
        };
      }
      table = null;
    };
    for (const r of rows) {
      const joined = r.map((i) => i.str).join("");
      const title = /^([a-z]+)spellrepertoire$/.exec(fold(joined));
      if (title) {
        flush();
        classKey = title[1];
        continue;
      }
      const starts = [];
      let at = 0;
      for (const it of r) {
        starts.push(at);
        at += it.str.length;
      }
      const headers = [...joined.toLowerCase().matchAll(/(first|second|third|fourth|fifth|sixth)\s*level\s*([a-z]+)\s*spells/g)];
      if (headers.length) {
        flush();
        const bands = headers.map((m) => {
          const run = r[Math.max(0, starts.findLastIndex((s) => s <= m.index))];
          return { level: LEVELS[m[1]], tradition: m[2], nameX: run.x };
        });
        table = { bands, y: r[0].y, lastY: null };
        continue;
      }
      if (!table) continue;
      const first = table.bands[0];
      const numbered = r.some((it) => /^\d{1,2}\.?$/.test(it.str.trim()) && it.x >= first.nameX - 40 && it.x <= first.nameX - 6);
      if (numbered) table.lastY = Math.max(table.lastY ?? 0, r[0].y);
    }
    flush();
  }
  if (!Object.keys(fields).length) throw new Error("no repertoire table found on the pages");
  return {
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: citeFor(entry.book, entry.pages[0]),
    pages: entry.pages,
    meta: { ...entry.meta },
    fields,
  };
}

/**
 * The invocation titles of one page, each under the section heading it follows
 * in reading order (column by column, top to bottom). `sections` is the row's
 * `[{class, heading}]`; a heading is the line whose folded text IS the
 * declared one, never a prefix of it, since a running head and a chapter head
 * fold to a prefix. A title is a line carrying the `label` run (see
 * `besideHeads`). `current` is the section index the page opens under, so a
 * page with no heading of its own continues the last one; returns
 * `{reads, current}` where each read is `{section, title, stat, tag}` — the
 * title run, the stat run beside it, and the box of the level tag set under
 * the title, left of the stat run. Boxes only: no word and no figure of the
 * page is held.
 */
export function invocationReads(pd, cols, sections, label, current = -1) {
  const fold = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  const lines = new Map();
  for (const it of pd.items) {
    if (!it.str.trim()) continue;
    const k = `${colOf(it.x, cols)}:${Math.round(it.y / 3)}`;
    (lines.get(k) ?? lines.set(k, []).get(k)).push(it);
  }
  const events = [];
  for (const ln of lines.values()) {
    const text = fold(ln.sort((a, b) => a.x - b.x).map((i) => i.str).join(""));
    const at = sections.findIndex((s) => fold(s.heading) === text);
    if (at !== -1) events.push({ col: colOf(ln[0].x, cols), y: ln[0].y, section: at });
  }
  for (const title of besideHeads(pd, cols, label)) {
    events.push({ col: colOf(title.x, cols), y: title.y, title });
  }
  events.sort((a, b) => a.col - b.col || a.y - b.y);
  const reads = [];
  for (const ev of events) {
    if (!ev.title) {
      current = ev.section;
      continue;
    }
    const col = ev.col;
    const stat = pd.items.find((it) => it.str.trim().startsWith(label) && Math.abs(it.y - ev.title.y) <= 2 && colOf(it.x, cols) === col && it.x > ev.title.x);
    const under = pd.items.filter(
      (it) => it.str.trim() && colOf(it.x, cols) === col && it.x >= ev.title.x - 2 && it.x < stat.x - 2 && it.y > ev.title.y + 4 && it.y <= ev.title.y + 18,
    );
    const tagY = under.length ? Math.min(...under.map((it) => it.y)) : null;
    reads.push({
      section: current,
      title: ev.title,
      stat,
      tag: tagY == null ? null : { x0: ev.title.x - 2, x1: stat.x - 2, y0: tagY - 4, y1: tagY + 4 },
    });
  }
  return { reads, current };
}

/**
 * kind.classMeta with `invocations` — the pages that print a gnostic class's
 * invocations under one section heading per class. The row declares each
 * `{class, heading}`; the compiled fields are boxes only, keyed
 * `<class>.title<n>` (the title line) and `<class>.tag<n>` (the level tag
 * under it), `n` counting that class's titles in reading order. The executor
 * reads the words off the Judge's own copy.
 */
async function compileInvocationLists(doc, entry) {
  const sections = entry.invocations;
  const label = entry.assists?.statBeside ?? "Range:";
  const fields = {};
  const counts = sections.map(() => 0);
  let current = -1;
  for (const page of entry.pages) {
    const pd = await pageItems(doc, page);
    const read = invocationReads(pd, defColumns(pd), sections, label, current);
    current = read.current;
    for (const r of read.reads) {
      if (r.section < 0) throw new Error(`p.${page}: an invocation title stands before any section heading`);
      if (!r.tag) throw new Error(`p.${page}: an invocation title has no level tag under it`);
      const key = sections[r.section].class;
      const n = ++counts[r.section];
      fields[`${key}.title${n}`] = withFixes(
        {
          op: "value",
          page,
          box: { x0: r.title.x - 2, x1: Math.min(r.title.x + (r.title.w ?? 60) + 2, r.stat.x - 1), y0: r.title.y - 5, y1: r.title.y + 4 },
          pattern: "raw",
        },
        pd,
      );
      fields[`${key}.tag${n}`] = withFixes({ op: "value", page, box: r.tag, pattern: "raw" }, pd);
    }
  }
  const empty = sections.filter((_, i) => !counts[i]).map((s) => s.class);
  if (empty.length) throw new Error(`no invocation title found under the section of: ${empty.join(", ")}`);
  return {
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: citeFor(entry.book, entry.pages[0]),
    pages: entry.pages,
    meta: { ...entry.meta },
    fields,
  };
}

/**
 * kind.classMeta with `updates` — a list of one additional proficiency per
 * ACKS I class, bounded by one box on the page. The book's reader
 * (`BOOK_CODE[book].classUpdates`) proves the row's token positions against the
 * box's text as the executor reads it, and the compile fails where a word of
 * the box is in no span. The row ships the positions; the box is the one
 * field, `list`, that the executor reads.
 */
async function compileClassUpdates(doc, entry) {
  const reader = BOOK_CODE[entry.book]?.classUpdates;
  if (!reader || reader.id !== entry.id) throw new Error(`no class-updates reader for ${entry.book} owns ${entry.id}`);
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  const { box, lines } = entry.updates;
  const list = withFixes({ op: "value", page, box: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 }, pattern: "raw" }, pd);
  if (list.fixes) {
    delete list.fixes.mergeHyphen;
    if (!Object.keys(list.fixes).length) delete list.fixes;
  }
  const text = joinRuns(runsIn(pd, list), list.fixes);
  const bad = reader.problems({ lines }, text);
  if (bad.length) throw new Error(`class updates: ${bad.join("; ")}`);
  return {
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: citeFor(entry.book, page),
    pages: entry.pages,
    meta: { ...entry.meta },
    updates: { lines },
    fields: { list },
  };
}

/**
 * kind.classMeta with `index` — an index of powers whose entries close with a
 * bracketed note of the classes that hold them, set in page columns. The row
 * names the column boxes of each page (`parts`, read in order and joined with
 * a space) and, per bracketed note, its token positions. The book's reader
 * (`BOOK_CODE[book].powerIndex`) proves the positions against the text the
 * executor reads, and the compile fails where a bracket is not accounted for.
 * The row ships the positions and the boxes; the one field the executor reads
 * is `list`.
 */
async function compilePowerIndex(doc, entry) {
  const reader = BOOK_CODE[entry.book]?.powerIndex;
  if (!reader || reader.id !== entry.id) throw new Error(`no power-index reader for ${entry.book} owns ${entry.id}`);
  const { parts: boxed, lines } = entry.index;
  const parts = [];
  const pieces = [];
  for (const part of boxed) {
    const pd = await pageItems(doc, part.page);
    const read = withFixes({ page: part.page, boxes: part.boxes }, pd);
    if (read.fixes) {
      delete read.fixes.mergeHyphen;
      if (!Object.keys(read.fixes).length) delete read.fixes;
    }
    parts.push(read);
    const piece = joinRuns(runsIn(pd, read), read.fixes).trim();
    if (piece) pieces.push(piece);
  }
  // The executor's own clean-up of a value: private-use glyphs out, whitespace collapsed.
  const text = pieces.join(" ").replaceAll(/[-]/g, "").replaceAll(/\s+/g, " ").trim();
  const bad = reader.problems({ lines }, text);
  if (bad.length) throw new Error(`power index: ${bad.join("; ")}`);
  return {
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: citeFor(entry.book, entry.pages[0]),
    pages: entry.pages,
    meta: { ...entry.meta },
    index: { lines },
    fields: { list: { op: "value", page: boxed[0].page, parts, pattern: "raw" } },
  };
}

/**
 * kind.classMeta — the Profs chapter's Proficiencies Gained per Level grid:
 * class-name rows × level columns 1..N, cells "C" / "G" / "C + G" (blank past
 * a class's maximum level). Rows are keyed by class name, so the walk accepts
 * word-starting rows; level columns come from the numbered header cells.
 *
 * A `window` entry has no table at all: its pages are emitted as raw body
 * columns — the same per-column emission the class body uses, for the same
 * interleaving reason — and the entry's `reads` point at the characters of the
 * text those columns read (`def.classmeta.startingTongues` states the common
 * tongue's name by one span over the chargen chapter's Languages section).
 */
async function compileClassMeta(doc, entry) {
  if (entry.repertoires) return compileRepertoires(doc, entry);
  if (entry.invocations) return compileInvocationLists(doc, entry);
  if (entry.updates) return compileClassUpdates(doc, entry);
  if (entry.index) return compilePowerIndex(doc, entry);
  if (entry.window) {
    const fields = {};
    for (const p of entry.pages) {
      const bpd = await pageItems(doc, p);
      const bcols = defColumns(bpd).filter((x, i, a) => i === 0 || x - a[i - 1] >= 150);
      const edges = [...bcols.slice(1).map((x) => x - 6), bpd.width - 30];
      let bx0 = 30;
      edges.forEach((bx1, ci) => {
        fields[`body${p}c${ci}`] = {
          op: "value", page: p,
          box: { x0: bx0, x1: bx1, y0: 50, y1: bpd.height },
          pattern: "raw",
        };
        bx0 = bx1;
      });
    }
    // A window that states facts by position (`reads`) points only at characters of the
    // text the shipped executor reads from these columns; each span is proven against it.
    if (entry.reads) {
      const probe = { schema: "acks-cookbook/2", entries: { [entry.id]: { kind: entry.kind, name: entry.name, pages: entry.pages, fields } } };
      const texts = classTexts((await executeEntry(doc, probe, { tables: {} }, entry.id, {})).fields);
      const problems = readsProblems(entry.reads, texts);
      if (problems.length) throw new Error(`reads: ${problems.join("; ")}`);
    }
    return {
      kind: entry.kind,
      name: entry.name,
      book: entry.book,
      cite: citeFor(entry.book, entry.pages[0]),
      pages: entry.pages,
      meta: { ...entry.meta },
      ...(entry.reads ? { reads: { ...entry.reads } } : {}),
      fields,
    };
  }
  const g = entry.grid ?? {};
  const page = g.page ?? entry.pages[0];
  const pd = await pageItems(doc, page);
  const fold = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  const lineRows = (items, tol = 3) => {
    const by = new Map();
    for (const it of items) {
      const k = Math.round(it.y / tol);
      (by.get(k) ?? by.set(k, []).get(k)).push(it);
    }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v.sort((a, b) => a.x - b.x));
  };
  const rows = lineRows(pd.items.filter((i) => i.h >= 7 && i.str.trim() && i.x <= pd.width - 45));
  const titleIdx = rows.findIndex((r) => fold(r.map((i) => i.str).join("")).includes(fold(g.title)));
  if (titleIdx === -1) throw new Error(`grid title "${g.title}" not found on p.${page}`);
  const headerRow = rows[titleIdx + 1] ?? [];
  const levelCells = headerRow.filter((i) => /^\d{1,2}$/.test(i.str.trim()));
  const levels = g.levels ?? 14;
  if (levelCells.length < levels) throw new Error(`grid header has ${levelCells.length} level cells (< ${levels})`);
  const xs = levelCells.map((c) => c.x).sort((a, b) => a - b).slice(0, levels);
  const tableX0 = Math.min(...headerRow.map((i) => i.x));
  const span = (i) => ({
    x0: i === 0 ? (tableX0 + xs[0]) / 2 + 10 : (xs[i - 1] + xs[i]) / 2,
    x1: i === levels - 1 ? xs[i] + 20 : (xs[i] + xs[i + 1]) / 2,
  });
  // Data rows: class names — words, not numbers — until the first gap.
  const dataRows = [];
  for (const r of rows.slice(titleIdx + 2)) {
    const first = (r[0]?.str ?? "").trim();
    if (!/^[A-Z]/i.test(first)) break;
    if (dataRows.length && r[0].y - dataRows.at(-1)[0].y > 16) break;
    dataRows.push(r);
  }
  if (dataRows.length < 10) throw new Error(`grid resolved only ${dataRows.length} class row(s)`);
  const y0 = dataRows[0][0].y - 4;
  const y1 = dataRows.at(-1)[0].y + 5;
  return {
    kind: entry.kind,
    name: entry.name,
    book: entry.book,
    cite: citeFor(entry.book, page),
    pages: entry.pages,
    meta: { ...entry.meta },
    fields: {
      gains: {
        op: "grid", page,
        box: { x0: tableX0 - 6, x1: xs[levels - 1] + 22, y0, y1 },
        label: { x0: tableX0 - 6, x1: (tableX0 + xs[0]) / 2 + 10 },
        cols: Array.from({ length: levels }, (_, i) => ({ key: `l${i + 1}`, ...span(i) })),
        gapMin: 2,
      },
    },
  };
}

/* -------------------------------------------- */
/*  Definition compilation (proficiency/power/skill) */
/* -------------------------------------------- */

/**
 * Content-type cookbook filename for a definition kind (named by WHAT it
 * extracts, not the source book — a content type spans every book).
 */
// kind.class routes through compileClass before the definition branch reads
// this map — its row here feeds only the index's content list.
/** Kinds whose content IS a printed table: one entry, a document per row. */
const PRINTED_TABLE_KINDS = new Set(["kind.vehicle", "kind.merchandise", "kind.merchandiseDemand"]);

const CONTENT_OF = { "kind.proficiency": "proficiencies", "kind.power": "powers", "kind.skill": "skills", "kind.combatProficiency": "proficiencies", "kind.equipment": "equipment", "kind.class": "classes", "kind.classMeta": "classes", "kind.trap": "traps", "kind.variation": "variations", "kind.vehicle": "vehicles", "kind.merchandise": "merchandise", "kind.merchandiseDemand": "merchandise", "kind.constant": "constants", "kind.spell": "spells" };

/** Definition id slug — must match the seeder so alias targets resolve. */
const slugOf = (s) =>
  s
    .replaceAll(/\([^)]*\)/g, " ")
    .replaceAll(/[^A-Z0-9 ]/gi, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join("");

/**
 * Column starts for a DEFINITION page. `detectColumns` needs a bin to hold >8%
 * of body items, or an edge its line rescue can vouch for; a page dominated by
 * a table starves both — RR p27 reports one column when it prints two,
 * collapsing them into a single region so an entry swallows its neighbour's
 * prose. Same histogram, gentler threshold. Scoped to definitions so monster
 * compilation is untouched.
 */
function defColumns(pd) {
  const cols = detectColumns(pd.items);
  // Run-in HEADINGS always sit at a column's left edge, so their x-positions
  // recover columns the histogram misses when a dominant table starves a bin.
  // A heading is read as a LINE, not a run: a superscript ordinal splits
  // "<Stronghold name> (9th level):" (RR p49) into three runs, none of which carries the
  // name and its colon, and a column whose only run-in is split that way went
  // unrecovered. Runs on one line are split at every gap wider than a word
  // space — a gutter, a cell edge — and each piece is tested on its own.
  const byLine = new Map();
  for (const it of pd.items) {
    if (it.h >= DEF_BODY_MAX_H || !it.str.trim()) continue;
    const k = Math.round(it.y / 3);
    (byLine.get(k) ?? byLine.set(k, []).get(k)).push(it);
  }
  const xs = [];
  for (const ln of byLine.values()) {
    ln.sort((a, b) => a.x - b.x);
    const pieces = [[]];
    for (const it of ln) {
      const prev = pieces.at(-1).at(-1);
      if (prev && it.x - (prev.x + (prev.w ?? 0)) > 12) pieces.push([]);
      pieces.at(-1).push(it);
    }
    for (const p of pieces) {
      if (RUNIN_LINE_RE.test(p.map((i) => i.str).join("").replaceAll(/\s+/g, " ").trim())) xs.push(p[0].x);
    }
  }
  xs.sort((a, b) => a - b);
  const starts = [];
  for (const x of xs) {
    if (!starts.length || x - starts.at(-1) > 60) starts.push(x);
  }
  // Trust the proven detector whenever it found a multi-column layout. Lowering
  // its threshold globally invents columns out of table cells, indents and the
  // page-edge chapter tabs (RR p27 reports EIGHT), which is far worse than the
  // miss being fixed.
  //
  // It also cannot be repaired by ADDING the edges run-in headings imply. The
  // detector's misses are not only missing edges: on RR p71 it returns [140,
  // 330], where 140 is the Totem Animals TABLE's left edge and the prose column
  // it missed begins at 72. Supplying 72 leaves the false 140 in place, the box
  // closes at 134, and the entry loses the continuation it flows into — trading
  // a wrong description for a truncated one, which is the worse of the two.
  // Overruling a detected column needs evidence this function does not have.
  if (cols.length > 1) return cols;
  // It reported one column where the page prints two (RR p27), which made an
  // entry swallow its neighbour's prose.
  return starts.length > 1 ? starts : cols;
}

/**
 * The vertical chapter tab that runs down a page margin ("C H A R A C T E R S"),
 * set as a stack of tiny runs. They fall inside a column box and otherwise land
 * in the middle of extracted prose. They are the same size as superscript
 * ordinals, so size alone cannot separate them — but a tab is a STACK of small
 * runs sharing an x over a long vertical span, whereas ordinals scatter.
 * Returned as a Set so it can ship as `fixes.drop` ordinals.
 */
function marginTabs(pd) {
  const small = pd.items.filter((it) => it.h < 7);
  const byX = new Map();
  for (const it of small) {
    // Rotated tab glyphs share an x to a fraction of a point; ordinals do not.
    const k = Math.round(it.x);
    if (!byX.has(k)) byX.set(k, []);
    byX.get(k).push(it);
  }
  // Where body type actually reaches. A tab is set in the trimmed margin,
  // OUTSIDE the text block; a superscript ordinal sits on a line of body type,
  // inside it. Position is the direct test and vertical span is not: the JJ's
  // "Dungeons" tab is four glyphs over sixteen points, SHORTER than a column of
  // six tier ordinals sharing an indent, so a rule measuring the stack's height
  // read each as the other — dropping the ordinal off every "1st level" while
  // keeping the tab as a word of gibberish at the end of the entry.
  //
  // Measured from body runs rather than from the detected columns: a tab stack
  // can drag a column left onto itself, and a left edge derived from that would
  // place the tab inside the very block it is supposed to be outside of.
  const body = pd.items.filter((it) => (it.h ?? 0) >= 7);
  const textRight = body.length ? Math.max(...body.map((it) => it.x + (it.w ?? 0))) : pd.width;
  const textLeft = (body.length ? Math.min(...body.map((it) => it.x)) : 0) - 10;
  const out = new Set();
  for (const arr of byX.values()) {
    // A tab is two glyph runs at the least: the RR sets its spells chapter as
    // "S" over "PELLS". A lone small run in the margin is nothing this knows.
    if (arr.length < 2) continue;
    const x = arr[0].x;
    if (x >= textLeft && x <= textRight) continue; // inside the text block: not a tab
    for (const it of arr) out.add(it);
  }
  return out;
}

/** Raw reading-order join of a body region (compile-time inspection only). */
const joinBody = (items) =>
  [...items].sort((a, b) => a.y - b.y || a.x - b.x).map((it) => it.str).join("").replaceAll(/\s+/g, " ").trim();

/**
 * The fields of a spell printed as a list under its name, inside another entry: `assists.statBoxes` holds the list, across a
 * page turn where it breaks there, and `assists.bodyBoxes` the prose.
 * @param {object} doc
 * @param {Row} entry
 * @returns {Promise<Record<string, object>>}
 */
async function listedSpell(doc, entry) {
  const { assists, page, name } = await axOpen(doc, entry);
  const stats = await boxSegs(doc, assists.statBoxes ?? []);
  const { paras } = axParas(await boxSegs(doc, assists.bodyBoxes ?? []), page);
  return { name, stat: { op: "value", page, pattern: "raw", parts: stats.map(({ page: on, box, pd }) => withFixes({ page: on, box }, pd)) }, description: { op: "text", page, paras } };
}

/**
 * The colour of each damage mark in a paragraph (`inks`, in print order), for an
 * entry whose effects ask whether its damage is extraordinary. The page tells
 * its text column by column: the row's own columns where it states them.
 * @param {unknown} doc
 * @param {unknown} entry the register row
 * @param {{page: number, paras: {page?: number, inks?: (string|null)[]}[]}|undefined} description
 * @param {{tables?: Record<string, Record<string, unknown>>}|null} registers
 */
async function stateInks(doc, entry, description, registers) {
  const { id, effects, assists } = /** @type {{id: string, effects?: {from?: unknown}[], assists?: {columns?: number[], flowColumns?: Record<string, number[]>}}} */ (entry);
  const asks = (effects ?? []).some(({ from }) => [from].flat().some((l) => /** @type {{into?: string}|undefined} */ (l)?.into === "extraordinary"));
  if (!asks || !description) return;
  const marks = new Set(Object.keys(registers?.tables?.["damageGlyph"] ?? {}));
  const marked = (/** @type {{str: string}} */ it) => marksOf(it.str, marks).length > 0;
  for (const para of description.paras) {
    const page = para.page ?? description.page;
    const pd = await pageItems(doc, page);
    const own = /** @type {AxRun[]} */ (runsIn(pd, para)).filter(marked);
    if (!own.length) continue;
    const cols = (page === description.page ? assists?.columns : assists?.flowColumns?.[page]) ?? defColumns(pd);
    const told = /** @type {AxRun[]} */ (pd.items).filter(marked).sort((a, b) => colOf(a.x, cols) - colOf(b.x, cols) || a.y - b.y || a.x - b.x);
    const inkOf = inksOf(told, await glyphColorRuns(doc, page, [...marks]), marks);
    if (inkOf) para.inks = own.flatMap((it) => marksOf(it.str, marks).map(() => inkOf.get(it) ?? null));
    else warn(`${id}: the damage marks of p.${page} do not pair with their colours, so whether its damage is extraordinary stays unread`);
  }
}

/**
 * Compile a role:definition entry (proficiency / power / skill) into
 * expect(name) + text(description). Two locate modes:
 *  - display: a heading (RR proficiency descriptions) → block to the next
 *    heading in the same column.
 *  - runin: a bold "Name:" run (JJ powers, class skills) → block to the next
 *    same-alias run-in in the same column; the heading run is dropped.
 * Descriptor prose is materialized into the document at import; structured
 * effects are per-entry assists (emitted later — descriptor first).
 */
async function compileDefinition(doc, entry, kindRow, siblings = [], registers = null) {
  DEF_BODY_MAX_H = DEF_BODY_MAX_H_BY_BOOK[entry.book] ?? 10;
  const assists = entry.assists ?? {};
  const page = entry.pages[0];
  const pd = await pageItems(doc, page);
  // `assists.columns` overrides the detected column lefts for THIS entry. A page
  // whose lower half is a table has more vertical gutters than it has prose
  // columns, and the detector cannot tell which is which — so a run-in entry
  // whose text spans the full width gets shredded along a table's gutter. The
  // extraction knows the page; this lets it say so, without changing detection for
  // every other entry printed on the same page.
  const cols = /** @type {number[]} */ (assists.columns ?? defColumns(pd));
  // The run-ins of the OTHER entries printed on this page: where each of them
  // starts is where this one's block has to stop, whatever the page's indenting
  // does. Folded, because extraction welds the label to what follows it.
  const foldRunin = (t) => String(t ?? "").toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  const siblingRunins = (siblings ?? [])
    .filter((s2) => s2 && s2.id !== entry.id && (s2.pages ?? []).includes(page) && s2.anchor?.runin)
    .map((s2) => foldRunin(s2.anchor.runin))
    .filter((r) => r.length >= 4);
  const startsSibling = (lineText) => {
    if (!siblingRunins.length) return false;
    const line = foldRunin(lineText);
    return Boolean(line) && siblingRunins.some((r) => line.startsWith(r));
  };
  const tabs = marginTabs(pd); // dropped from every paragraph (see marginTabs)
  // An entry's declared anchor style beats the kind's default: the same kind
  // can print as display headings in one book and body-size run-ins in
  // another (BTA sets its proficiencies as run-ins, and its sigils as
  // display heads on a kind whose default is runin).
  // `anchor.hash` with `as: "display"` locates a display heading by the key of
  // its letters (`displayHeadByHash`), where `display` would spell it.
  const defHash = entry.anchor?.hash != null ? String(entry.anchor.hash) : null;
  const mode = entry.anchor?.runin
    ? "runin"
    : entry.anchor?.display || (defHash && entry.anchor.as === "display")
      ? "display"
      : kindRow.fields.name.locate;
  /** @type {Record<string, object>} */
  const fields = {};
  let bodyText = "";

  if (assists.statBoxes) {
    Object.assign(fields, await listedSpell(doc, entry));
  } else if (mode === "display") {
    // Heads regrouped over >=150px columns, not the raw detection: a phantom
    // mid-column (voted by table cells or tight comma alignment) splits one
    // heading's glyph runs into two half-headings no candidate can match —
    // and the fallback prefix then anchors a DIFFERENT heading that shares
    // the split's opening words.
    const hcols = cols.filter((x, i, a) => i === 0 || x - a[i - 1] >= 150);
    const hlines = {};
    for (const it of pd.items.filter((i) => i.h >= HEADING_MIN_H)) {
      const c = colOf(it.x, hcols);
      (hlines[`${c}:${Math.round(it.y / 3)}`] ??= []).push(it);
    }
    const heads = Object.values(hlines)
      .map((arr) => arr.sort((a, b) => a.x - b.x))
      .map((arr) => ({ text: arr.map((a) => a.str).join("").replaceAll(/\s+/g, " ").trim(), y: arr[0].y, col: colOf(arr[0].x, hcols) }))
      .filter((h) => h.text.length > 2)
      .sort((a, b) => a.col - b.col || a.y - b.y);
    const want = assists.anchor ?? entry.anchor?.display ?? entry.name;
    const noParen = want.replaceAll(/\s*\([^)]*\)\s*/g, " ").replaceAll(/\s+/g, " ").trim();
    // A long name WRAPS onto a second display line ("Fighting Style" /
    // "Specialization"), so the printed heading is only a PREFIX of the full
    // name. Try the whole name, then progressively shorter prefixes — the
    // continuation line is absorbed into the anchor block below either way.
    const words = noParen.split(/\s+/).filter(Boolean);
    const candidates = [want, noParen];
    for (let i = words.length - 1; i >= 1; i--) candidates.push(words.slice(0, i).join(" "));
    let anchor = null;
    let matched = want;
    // Folded compare: heading runs may join with no inter-word spaces at all.
    const foldAnchor = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9]/g, "");
    // A hashed row locates its head by what the heading's box reads back to,
    // over the one line and over the wrapped chain the block absorbs below.
    let hashed = null;
    if (defHash) {
      hashed = displayHeadByHash(
        pd,
        heads,
        (a) => {
          const hx0 = hcols[a.col] - 5;
          const hx1 = hcols[a.col + 1] ? hcols[a.col + 1] - 6 : pd.width;
          let end = a.y;
          for (const h of heads.filter((o) => o.col === a.col && o.y > a.y + 2)) if (h.y - end <= 20) end = h.y;
          const own = pd.items.filter((it) => it.h >= HEADING_MIN_H && colOf(it.x, hcols) === a.col && it.y >= a.y - 2 && it.y <= end + 2);
          const tightX1 = own.length ? Math.min(Math.max(...own.map((it) => it.x + it.w)) + 2, hx1) : hx1;
          return [
            { x0: hx0, x1: tightX1, y0: a.y - 16, y1: end + 6 },
            ...(end > a.y ? [{ x0: hx0, x1: tightX1, y0: a.y - 16, y1: a.y + 6 }] : []),
          ];
        },
        defHash,
        page,
      );
      anchor = hashed?.head ?? null;
    } else {
      for (const c of candidates.filter(Boolean)) {
        anchor = heads.find((a) => foldAnchor(a.text).startsWith(foldAnchor(c)));
        if (anchor) {
          matched = c;
          break;
        }
      }
    }
    if (!anchor) throw new Error(defHash ? `no display heading on p.${page} answers to the anchor hash` : `display anchor "${want}" not found on p.${page}`);
    // Everything below indexes the SAME filtered columns the heads were
    // grouped over — mixing them with the raw detection would clip boxes at
    // the phantom gutter the regrouping just erased.
    const colX = hcols[anchor.col];
    const nextX = hcols[anchor.col + 1];
    const box = { x0: colX - 5, x1: nextX ? nextX - 6 : pd.width };
    // Absorb a wrapped 2-line heading into the anchor block.
    let endY = anchor.y;
    const later = [];
    for (const h of heads.filter((a) => a.col === anchor.col && a.y > anchor.y + 2).sort((a, b) => a.y - b.y)) {
      if (h.y - endY <= 20) endY = h.y;
      else later.push(h);
    }
    // A definition also ends at a TABLE. The RR sets a rank-progression table
    // for several proficiencies at the foot of a column, below the last entry
    // in it — and with no heading after that entry, the body ran to the page
    // bottom and swallowed the table (sometimes a DIFFERENT proficiency's).
    // Table titles are set in body type and end in "Progression", so they are
    // findable without a per-entry assist.
    const tableTitle = pd.items
      .filter(
        (it) =>
          it.h < DEF_BODY_MAX_H
          && colOf(it.x, hcols) === anchor.col
          && it.y > anchor.y + 2
          && /\bProgression\s*$/i.test(it.str.trim()),
      )
      .sort((a, b) => a.y - b.y)[0];
    // A SECTION heading at body size ends a display-anchored block exactly as
    // it ends a run-in one (the run-in branch's `section`, same shape, same
    // tests): a whole-line run at the column edge, capitalised, no terminal
    // stop, in a face that is not the body's. Neither ceiling above can see
    // one — a display head is HEADING_MIN_H or more, a table title ends in
    // "Progression" — and the JJ sets the heading after a shield at 9pt in the
    // entry's own display face. The body face is the entry's own opening line
    // under the heading; the column's weight of type decides only when there
    // is none.
    const bodyAlias = (() => {
      const bodySized = (it) => it.str.trim() && it.h < DEF_BODY_MAX_H;
      const under = pd.items
        .filter((it) => colOf(it.x, hcols) === anchor.col && it.y > endY + 2 && it.y < endY + 24 && bodySized(it))
        .sort((a, b) => a.y - b.y || a.x - b.x);
      if (under.length) return (under.find((it) => it.str.trim().length >= 8) ?? under[0]).alias;
      const tally = new Map();
      for (const it of pd.items) {
        if (colOf(it.x, hcols) !== anchor.col || it.y <= endY + 2 || !bodySized(it)) continue;
        tally.set(it.alias, (tally.get(it.alias) ?? 0) + it.str.trim().length);
      }
      return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    })();
    const section = firstSection(
      pd,
      hcols,
      anchor.col,
      columnRows(pd, hcols, anchor.col)
        .map((ln) => ln.filter((it) => !tabs.has(it)))
        .filter((ln) => ln.length && ln[0].y > endY + 2),
      bodyAlias,
      0,
    );
    const stopY = Math.min(
      later[0]?.y ? later[0].y - 4 : pd.height,
      tableTitle ? tableTitle.y - 4 : pd.height,
      section ? section.y - 4 : pd.height,
      assists.descStopY ?? pd.height,
    );
    // Whether the block ended where it is: at a display head, a table, a
    // section heading, or a bound the chef stated. `descStopY` answers here as
    // it answers on the run-in path, so the two branches cannot disagree.
    const ended = later.length > 0 || Boolean(tableTitle) || Boolean(section) || assists.descStopY != null;
    // Bound the expect box to the heading's OWN runs. The last column runs to
    // the page edge, where the vertical chapter-tab glyphs live ("Pro/FI/c/IE"),
    // and those would otherwise join the heading text and fail the check.
    const headItems = pd.items.filter(
      (it) => it.h >= HEADING_MIN_H && colOf(it.x, hcols) === anchor.col && it.y >= anchor.y - 2 && it.y <= endY + 2,
    );
    const headX1 = headItems.length ? Math.max(...headItems.map((it) => it.x + it.w)) + 2 : box.x1;
    fields.name = hashed
      ? hashed.name
      : {
          op: "expect", page,
          box: { x0: box.x0, x1: Math.min(headX1, box.x1), y0: anchor.y - 16, y1: endY + 6 },
          text: matched,
        };
    const body = pd.items.filter((it) => it.h < DEF_BODY_MAX_H && it.x >= box.x0 && it.x <= box.x1 && it.y > endY + 2 && it.y < stopY);
    bodyText = joinBody(body);
    const paras = paragraphBoxes(toLines(body), box.x0, box.x1).map((p) => withFixes(p, pd, tabs));
    // Column-flowed continuation (see the run-in branch): a proficiency that
    // reaches the bottom of its column resumes at the top of the next.
    // A table below the entry ends it just as a heading would, so it must also
    // suppress the column flow — otherwise the block runs on into the next
    // column and absorbs whichever proficiency is printed there.
    const cont = columnFlow(pd, hcols, anchor.col, ended, (it) => it.h >= HEADING_MIN_H, bodyAlias, bracketDepth(bodyText));
    if (cont.length) {
      const cx0 = hcols[anchor.col + 1] - 5;
      const cx1 = hcols[anchor.col + 2] ? hcols[anchor.col + 2] - 6 : pd.width;
      paras.push(...paragraphBoxes(toLines(cont), cx0, cx1).map((p) => withFixes(p, pd, tabs)));
      bodyText = `${bodyText} ${joinBody(cont)}`.trim();
    } else if (!ended && anchor.col + 1 >= hcols.length) {
      const pf = await pageFlow(doc, page, assists, null, bracketDepth(bodyText));
      if (pf?.items.length) {
        const px0 = pf.cols[0] - 5;
        const px1 = pf.cols[1] ? pf.cols[1] - 6 : pf.pd.width;
        paras.push(...paragraphBoxes(toLines(pf.items), px0, px1).map((p) => withFixes({ ...p, page: pf.page }, pf.pd, pf.tabs)));
        bodyText = `${bodyText} ${joinBody(pf.items)}`.trim();
      }
    }
    fields.description = { op: "text", page, paras: appendFrames(paras, assists, pd, tabs) };
  } else if (mode === "subheading") {
    // A bold sub-heading sits ALONE on its line at body size with no colon
    // (RR Combat: "Armor", "Weapons", "Fighting Styles"). Anchor on the line
    // that holds exactly that one run; its alias then identifies its siblings,
    // which is where the block ends.
    const want = assists.anchor ?? entry.anchor?.subheading ?? entry.name;
    // A row that ships no word of its heading locates it by the key of its
    // letters, among the solo lines exactly as `axOpen` does among display
    // heads and run-ins; its name is then a `heading`, read for the binding.
    const hash = entry.anchor?.hash != null ? String(entry.anchor.hash) : null;
    // `assists.statBeside` names the label of a stat run the book sets on the
    // heading's own line; its headings are the lines carrying that label, found
    // by the same test here, in the sibling stop, the column flow and the page
    // turn.
    const beside = assists.statBeside ?? null;
    const headsOf = (p, c) => (beside ? besideHeads(p, c, beside) : soloLines(p, c));
    const solo = headsOf(pd, cols);
    const anchor = hash
      ? solo.find((it) => printKey(it.str) === hash)
      : (solo.find((it) => it.str.trim() === want) ?? solo.find((it) => it.str.trim().startsWith(want)));
    if (!anchor) {
      throw new Error(hash ? `no sub-heading on p.${page} answers to the anchor hash` : `subheading anchor "${want}" not found on p.${page}`);
    }
    const col = colOf(anchor.x, cols);
    const box = { x0: cols[col] - 5, x1: cols[col + 1] ? cols[col + 1] - 6 : pd.width };
    // A sibling shares the anchor's face AND its size, and stands alone on its
    // line as the anchor does. The RR sets a title's emphasis from the
    // heading's font resource at body height in the middle of a sentence, and
    // a run of that shape is not where the next entry starts.
    const soloSet = new Set(solo);
    const sibling = (it) =>
      it !== anchor && soloSet.has(it) && it.alias === anchor.alias && Math.abs((it.h ?? 0) - (anchor.h ?? 0)) < 0.5;
    const stop = solo.filter((it) => sibling(it) && colOf(it.x, cols) === col && it.y > anchor.y + 2).sort((a, b) => a.y - b.y)[0];
    const nextHead = pd.items
      .filter((it) => it.h >= HEADING_MIN_H && colOf(it.x, cols) === col && it.y > anchor.y + 2)
      .sort((a, b) => a.y - b.y)[0];
    const yMax = Math.min(stop?.y ?? pd.height, nextHead?.y ?? pd.height) - 2;
    // The stat run set beside the title: it ends the title's box, and it is
    // the first run of the stat value read below.
    const statRun = beside
      ? pd.items.find((it) => it.str.trim().startsWith(beside) && Math.abs(it.y - anchor.y) <= 2 && colOf(it.x, cols) === col && it.x > anchor.x)
      : null;
    const nameBox = {
      x0: anchor.x - 2,
      x1: Math.min(anchor.x + (anchor.w ?? 60) + 2, statRun ? statRun.x - 1 : Infinity),
      y0: anchor.y - 5,
      y1: anchor.y + 4,
    };
    fields.name = hash ? withFixes({ op: "heading", page, box: nameBox, hash }, pd) : { op: "expect", page, box: nameBox, text: want };
    // The anchor run answered to the key; the box that ships must read back to it too.
    if (hash && printKey(joinRuns(runsIn(pd, fields.name), fields.name.fixes)) !== hash) throw new Error(`the sub-heading's box on p.${page} does not read back to the anchor hash`);
    // A table that spans the page under several entries falls in each one's
    // column. `assists.excludeBoxes` states it on every entry it is not prose
    // of; the entry that owns it takes its rows as `assists.descAppend` frames.
    const boxedOut = excludedOn(assists, page);
    // A glyph in the page margin (the chapter tab) falls in the column by x
    // but outside its box; let in, it leads the lines and the stat block opens
    // on the heading row, so the title is read as the magic type.
    const bodyAll = pd.items.filter(
      (it) => it !== anchor && !boxedOut(it) && it.h < DEF_BODY_MAX_H && colOf(it.x, cols) === col && it.x >= box.x0 && it.y > anchor.y + 2 && it.y < yMax,
    );
    // A worked example inset in the entry is left out of its paragraphs.
    const calloutGone = beside ? calloutRuns(bodyAll) : new Set();
    const body = bodyAll.filter((it) => !calloutGone.has(it));
    let lines = toLines(body);
    // A kind with a STAT BLOCK opens every entry with labelled lines the seat
    // reads whole: from the block's first line through the one carrying the
    // duration label, when that label sits within the first four. It ships as
    // one raw value and never as prose, and what it says is the page's.
    if (kindRow.fields?.stat) {
      const at = lines.findIndex((ln) => ln.items.some((it) => it.str.trim().startsWith("Duration:")));
      if (at !== -1 && at < 4 && statRun) {
        // The title shares its line with the stat run, so the block reads in
        // two boxes: the level tag set left of the duration label first, then
        // the stat run's line and the duration's. The tag leads, as the stat
        // block's own order has it, so the lists come before the labelled runs.
        const duration = lines[at].items.find((it) => it.str.trim().startsWith("Duration:"));
        const split = Math.min(statRun.x, duration.x) - 2;
        fields.stat = withFixes(
          {
            op: "value",
            page,
            boxes: [
              { x0: box.x0, x1: split, y0: lines[0].y - 3, y1: lines[at].y + 3 },
              { x0: split, x1: box.x1, y0: anchor.y - 3, y1: lines[at].y + 3 },
            ],
            pattern: "raw",
          },
          pd,
          tabs,
        );
        lines = lines.slice(at + 1);
      } else if (at !== -1 && at < 4) {
        fields.stat = withFixes(
          { op: "value", page, box: { x0: box.x0, x1: box.x1, y0: lines[0].y - 3, y1: lines[at].y + 3 }, pattern: "raw" },
          pd,
          tabs,
        );
        lines = lines.slice(at + 1);
      }
      // A book that brackets a colour of magic after the level (`assists.statDropBracket`)
      // has it left unread: the stat block's brackets are lists of classes.
      if (assists.statDropBracket && fields.stat) dropStatBracket(fields.stat, pd, entry.id);
    }
    const kept = lines.flatMap((ln) => ln.items);
    bodyText = joinBody(kept);
    // A row whose book sets its paragraphs apart by a wide line gap names it in
    // `assists.paraGap`; the same gap splits every chunk the flow carries over.
    const gapMin = assists.paraGap ?? null;
    const paras = paragraphBoxes(lines, box.x0, box.x1, gapMin).map((p) => withFixes(p, pd, tabs));
    // A chunk the flow carries over (a column, a page) opens mid-sentence when
    // what came before it does not end on a stop, whatever its first word is,
    // so a statBeside row marks it and the executor joins it to that
    // paragraph (it otherwise joins only on a lower-case opening).
    const joinsOn = (before, chunk) => {
      if (beside && chunk[0] && !/[.!?:;"”’)\]]$/.test(before.trim())) chunk[0].continues = true;
      return chunk;
    };
    const contAll = columnFlow({ ...pd, items: pd.items.filter((it) => !boxedOut(it)) }, cols, col, Boolean(stop), sibling, null, bracketDepth(bodyText));
    const contGone = beside ? calloutRuns(contAll) : new Set();
    const cont = contAll.filter((it) => !contGone.has(it));
    if (cont.length) {
      const cx0 = cols[col + 1] - 5;
      const cx1 = cols[col + 2] ? cols[col + 2] - 6 : pd.width;
      paras.push(...joinsOn(bodyText, paragraphBoxes(toLines(cont), cx0, cx1, gapMin).map((p) => withFixes(p, pd, tabs))));
      bodyText = `${bodyText} ${joinBody(cont)}`.trim();
    } else if (!stop && col + 1 >= cols.length && page + 1 <= doc.numPages) {
      // Nothing stopped this block and it held the LAST column, so it runs on
      // at the top of the next page — the same turn the display branch already
      // follows. Two things differ there and both are why `pageFlow` is not
      // reused: the continuation page needs its OWN columns (it re-detects
      // them, and a page that defeated detection for the entry defeats it for
      // the turn as well, so `assists.flowColumns` states them per page as it
      // does on the AX path), and what ends the block is the next entry's
      // sub-heading, tested by SHAPE rather than by font alias — pdf.js names
      // fonts per page, so the alias that identified this anchor's siblings
      // means nothing on the page after it.
      const pd2 = await pageItems(doc, page + 1);
      const cols2 = assists.flowColumns?.[String(page + 1)] ?? defColumns(pd2);
      const inFirst = (it) => colOf(it.x, cols2) === 0 && it.y > DEF_TOP_BAND;
      // Alone on its line is NOT enough here. On the anchor page the wanted
      // NAME settles which solo line is the heading; on this one nothing is
      // being matched by name, and a wrapped sentence at the top of a page is
      // frequently a single run — which would stop the flow before it carried
      // anything. A sub-heading is also set in a face the body is not, so the
      // page's own body face is measured and the stop is the first solo line
      // that departs from it.
      // ...and it must be BODY-SIZED. A superscript ordinal is alone on its
      // line and in a face of its own, so height is the third thing that has
      // to hold: without it the "th" of the very tier being carried over reads
      // as the next entry's heading and stops the flow at the page's first
      // line, which is indistinguishable from the turn not happening at all.
      // ...and it OPENS WITH A CAPITAL. The last line of a wrapped passage set
      // in a face of its own — an italic list of names — is alone on its line,
      // body-sized and off the body face, and it opens lower-case, which no
      // sub-heading does. Without this test it ends the turn mid-passage.
      const bodyFace = dominantAlias(pd2);
      const stopAt = headsOf(pd2, cols2)
        .filter((it) => inFirst(it) && it.alias !== bodyFace && (it.h ?? 0) >= 7 && /^[A-Z]/.test(it.str.trim()))
        .sort((a, b) => a.y - b.y)[0];
      const yStop = Math.min(stopAt?.y ? stopAt.y - 2 : pd2.height, headingTop(pd2, cols2) ?? pd2.height);
      // The turn must not carry the page's FURNITURE. Where detection puts a
      // column left on the margin tab itself, "column zero" is the tab strip,
      // and the continuation would be three paragraphs of glyphs that drop to
      // nothing — empty blocks appended to an entry that had already said all
      // it was going to. Excluded here rather than left to the drop fixes, so
      // an entry with no real continuation gets no paragraph at all.
      const tabs2 = marginTabs(pd2);
      const carriedAll = pd2.items.filter(
        (it) => it.h < DEF_BODY_MAX_H && !tabs2.has(it) && inFirst(it) && it.y < yStop,
      );
      const carriedGone = beside ? calloutRuns(carriedAll) : new Set();
      const carried = carriedAll.filter((it) => !carriedGone.has(it));
      if (carried.length) {
        const px0 = cols2[0] - 5;
        const px1 = cols2[1] ? cols2[1] - 6 : pd2.width;
        paras.push(
          ...joinsOn(
            bodyText,
            paragraphBoxes(toLines(carried), px0, px1, gapMin).map((p) => withFixes({ ...p, page: page + 1 }, pd2, marginTabs(pd2))),
          ),
        );
        bodyText = `${bodyText} ${joinBody(carried)}`.trim();
      }
      // A statBeside entry sets its levels in flowing columns, so what the
      // turn carries out of the first column resumes at the top of the next
      // on that page, up to the next entry's heading or a display heading.
      if (beside && cols2.length > 1) {
        const heads2 = new Set(headsOf(pd2, cols2));
        const nextAll = columnFlow(pd2, cols2, 0, Boolean(stopAt) || headingTop(pd2, cols2) != null, (it) => heads2.has(it), null, bracketDepth(bodyText));
        const nextGone = calloutRuns(nextAll);
        const next = nextAll.filter((it) => !nextGone.has(it));
        if (next.length) {
          paras.push(
            ...joinsOn(
              bodyText,
              paragraphBoxes(toLines(next), cols2[1] - 5, cols2[2] ? cols2[2] - 6 : pd2.width, gapMin).map((p) =>
                withFixes({ ...p, page: page + 1 }, pd2, marginTabs(pd2)),
              ),
            ),
          );
          bodyText = `${bodyText} ${joinBody(next)}`.trim();
        }
      }
    }
    fields.description = { op: "text", page, paras: appendFrames(paras, assists, pd, tabs) };
  } else {
    const want = assists.anchor ?? entry.anchor?.runin ?? `${entry.name}:`;
    let anchor = pd.items.find((it) => it.h < DEF_BODY_MAX_H && it.str.trim().startsWith(want));
    if (!anchor) {
      // The PDF splits some headings across runs ("Discern" + "Evil:"), so no
      // single run starts with the name. Match the JOINED line instead — PER
      // COLUMN, since lines at the same y span both columns of a spread.
      // Runs may also join with NO spaces between words ("FieryTorch:"), so
      // the compare squashes spaces on both sides — but keeps punctuation,
      // because the trailing colon is what separates a run-in heading from a
      // body sentence that happens to open with the same words.
      const squash = (s) => String(s).toLowerCase().replaceAll(/\s+/g, "");
      const bodyItems = pd.items.filter((it) => it.h < DEF_BODY_MAX_H);
      search: for (let c = 0; c < cols.length; c++) {
        const colItems = bodyItems.filter((it) => colOf(it.x, cols) === c);
        for (const ln of toLines(colItems)) {
          const sorted = [...ln.items].sort((a, b) => a.x - b.x);
          const joined = sorted.map((i) => i.str).join("").replaceAll(/\s+/g, " ").trim();
          if (squash(joined).startsWith(squash(want))) {
            anchor = sorted[0];
            break search;
          }
        }
      }
    }
    if (!anchor) throw new Error(`runin anchor "${want}" not found on p.${page}`);
    const col = colOf(anchor.x, cols);
    const colX = cols[col];
    const nextX = cols[col + 1];
    const box = { x0: colX - 5, x1: nextX ? nextX - 6 : pd.width };
    // The next run-in heading ends this entry. Font alias alone does NOT
    // identify one: the JJ sets run-in headings and italic emphasis from the
    // same font resource, so a flavour name italicised at the start of a line
    // (a power's descriptive prose, JJ p310) looked exactly like
    // the next heading and cut Blade-Dancing in half — six of its eleven
    // printed lines, including the whole Swashbuckling stacking rule, and its
    // alias Graceful Fighting with it. A heading is a NAME FOLLOWED BY A
    // COLON, so require that shape of the line the candidate opens; the
    // heading may still be split across runs ("Discern" + "Evil:"), which is
    // why the test reads the joined line rather than the candidate's own text.
    const lineFrom = (it) => lineRight(pd, cols, col, it);
    // Which face is PROSE in this column: the face the entry's OWN opening is
    // set in — the run that follows the heading on the anchor's line, else the
    // first body-height line under it, else the heaviest face below the
    // anchor. Weight alone is never the first answer: it asks the column what
    // the block is set in before the block's extent is known, and a large
    // block in another face beneath the last run-in of a column outvotes the
    // entry's own lines (RR p29 sets forty lines of equipment kits under four
    // lines of Natural Stealth), after which the sub-heading that closes the
    // entry reads as body and ends nothing.
    // Everything that ends a block is identified against this face rather
    // than against the anchor's own, because one printed style can arrive
    // as several aliases: BTA p98 sets "Firewood:" in one and "Refined Oil:"
    // — the very next entry, same style, same column — in another, so an
    // anchor-matched stop walked straight past it and firewood described the
    // oil beside it. pdf.js aliases are per-document and per-subset; the body
    // is the only face a page is guaranteed to agree with itself about.
    const bodyAlias = (() => {
      const bodySized = (it) => it.str.trim() && it.h < DEF_BODY_MAX_H && it.h >= anchor.h * 0.8;
      // The opening is the first run long enough to be words. A run of a few
      // characters — a level tag's ordinal, the bracket beside it — is set in
      // a face of its own, and BTA prints "(3rd):" in three runs before the
      // entry's first word.
      const pick = (runs) => (runs.find((it) => it.str.trim().length >= 8) ?? runs[0]).alias;
      const onLine = pd.items
        .filter(
          (it) =>
            it !== anchor
            && Math.abs(it.y - anchor.y) <= 2
            && colOf(it.x, cols) === col
            && it.x > anchor.x
            && it.alias !== anchor.alias
            && bodySized(it),
        )
        .sort((a, b) => a.x - b.x);
      if (onLine.length) return pick(onLine);
      const under = pd.items
        .filter((it) => colOf(it.x, cols) === col && it.y > anchor.y + 2 && it.y < anchor.y + 16 && bodySized(it))
        .sort((a, b) => a.y - b.y || a.x - b.x);
      if (under.length) return pick(under);
      const tally = new Map();
      for (const it of pd.items) {
        if (colOf(it.x, cols) !== col || it.y <= anchor.y + 2) continue;
        if (!it.str.trim()) continue;
        tally.set(it.alias, (tally.get(it.alias) ?? 0) + it.str.trim().length);
      }
      return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    })();
    const stop = pd.items
      .filter(
        (it) =>
          it !== anchor
          // EITHER test alone misses a page. The anchor's face misses a sibling
          // set in another alias (BTA p98: "Firewood:" and "Refined Oil:"), and
          // "not the body face" misses a page whose run-ins ARE set in the body
          // face (JJ p310, where every see-reference shares it) — which let
          // a one-line see-reference entry swallow the entry after it and
          // quietly stop being an alias at all (JJ p308). A heading is either.
          && (it.alias === anchor.alias || (bodyAlias && it.alias !== bodyAlias))
          && colOf(it.x, cols) === col
          && it.y > anchor.y + 2
          // A heading sits at the column's left edge — UNLESS the register
          // already knows an entry starts there. A spread that INDENTS its
          // run-ins (RR p29 indents the Explorer's by 21.5pt) hid every
          // sibling from this test, so the block ran to the foot of the column
          // and the flow carried it into the next entry's prose, then into the
          // templates table, then onto the following page: Pathfinding
          // reproduced Natural Stealth and a starting-equipment grid. The x
          // test is a guess about what a heading looks like; a sibling's own
          // declared run-in is not a guess, so it needs no tolerance.
          && (Math.abs(it.x - colX) < 15 || startsSibling(lineFrom(it)))
          && isSiblingLine(lineFrom(it)),
      )
      .sort((a, b) => a.y - b.y)[0];
    // A block also ends at a SECTION heading, which is a different thing from
    // the next entry: the class's behavior-code section (RR p38, JJ p294) closes
    // the last power and belongs to the class, not to any power. It carries no colon, so the stop above cannot
    // see it. Same calibration, different shape: a line-initial run in a
    // non-body face that occupies its WHOLE line is a heading. Testing the
    // RUN's own text rather than the line's is what keeps a bullet glyph — its
    // own tiny face, empty string, sitting at the column edge of a wrapped
    // sentence — from reading as one.
    // The rows read start at the anchor's own line, so the bracket depth the
    // shape test runs under counts the block's text from its opening.
    const section = firstSection(
      pd,
      cols,
      col,
      columnRows(pd, cols, col)
        .map((ln) => ln.filter((it) => !tabs.has(it)))
        .filter((ln) => ln.length && ln[0].y > anchor.y + 2 && ln[0].y < (stop ? stop.y : pd.height)),
      bodyAlias,
      0,
    );
    // Where the NEXT heading carries a superscript ordinal ("Hideout (9th
    // level)"), that ordinal sits above its heading's baseline — so a block
    // that stops just above the heading still catches it, and the paragraph box
    // built around it swallows the heading line too. End above the superscript.
    let yStop = section && (!stop || section.y < stop.y) ? section.y : stop ? stop.y : pd.height;
    // A display heading in the anchor's own column ends the block exactly as
    // it ends the continuation (`endsFlow`). The sibling test sees only run-in
    // shapes and the section test only a whole-line run, and a title set letter
    // by letter passes neither (BTA p98: a table's small-caps title, the table
    // under it and the paragraph after both read as an entry's second and third
    // paragraphs).
    const display = pd.items
      .filter((it) => it.h >= HEADING_MIN_H && colOf(it.x, cols) === col && it.y > anchor.y + 2 && it.y < yStop)
      .sort((a, b) => a.y - b.y)[0];
    if (display) yStop = display.y;
    if (stop) {
      for (const it of pd.items) {
        if (it.h >= stop.h * 0.8 || colOf(it.x, cols) !== col) continue;
        if (it.y >= stop.y || it.y < stop.y - 8) continue;
        yStop = Math.min(yStop, it.y);
      }
    }
    // `assists.descStopY` is the floor for an entry whose block ends at
    // something that is not another run-in heading — a table, a sidebar. The
    // stop rule only knows how to see the next heading.
    const yMax = Math.min(yStop - 2, assists.descStopY ?? pd.height);
    // The heading may be ONE run or several. Walk the anchor's line rightward
    // until the accumulated text covers the name — those runs are the heading.
    const sameLine = pd.items
      .filter((it) => Math.abs(it.y - anchor.y) <= 2 && colOf(it.x, cols) === col && it.x >= anchor.x)
      .sort((a, b) => a.x - b.x);
    const headRuns = new Set();
    // A run the heading only PARTLY covers: run -> how many leading characters
    // are heading. The PDF frequently emits "Acrobatics" and ": The character
    // is trained to…" as two runs, so the run carrying the colon carries the
    // opening sentence too. Dropping it wholesale loses that sentence — ten
    // entries were starting mid-sentence for exactly this reason.
    const stripMap = new Map();
    let headEnd = anchor.x + anchor.w - 1;
    const fold = (s) => s.replaceAll(/\s+/g, " ").trim();
    // An anchor that stops at an open parenthesis ("Master Gnosis (") is a
    // PREFIX, written that way because the level ordinal inside varies from
    // class to class. The printed heading does not stop there, so neither does
    // the drop: "(9th):" is heading too, and leaving it behind opened sixty-two
    // descriptions with "9th): ". Absorb to the parenthesis's close and the
    // colon after it — and only when the line actually holds that shape, so a
    // line of some other form still ends at the prefix rather than being eaten
    // whole.
    const HEAD_TAIL = /^[^()]{0,20}\)\s*:/;
    const prefixOpen = want.endsWith("(");
    const covered = (s) => {
      const t = fold(s);
      if (t.length < want.length) return false;
      return !prefixOpen || HEAD_TAIL.test(t.slice(want.length));
    };
    const covers = covered(sameLine.map((it) => it.str).join("")) ? covered : (s) => fold(s).length >= want.length;
    let acc = "";
    for (const it of sameLine) {
      if (covers(acc)) break;
      // Does this run overshoot the heading? Find the fewest of its characters
      // that finish covering `want`; anything past that is prose.
      let need = it.str.length;
      for (let k = 1; k <= it.str.length; k++) {
        if (covers(acc + it.str.slice(0, k))) {
          need = k;
          break;
        }
      }
      if (need < it.str.length) {
        stripMap.set(it, need);
        acc += it.str.slice(0, need);
        headEnd = it.x + it.w - 1;
        break;
      }
      headRuns.add(it);
      acc += it.str;
      headEnd = it.x + it.w - 1;
    }
    // An ordinal inside a heading ("<Stronghold name> (9th level)", RR p46) prints its suffix as
    // a SUPERSCRIPT on its own baseline a few points higher. It belongs to the
    // heading, so it joins the heading's drop set — otherwise it survives as a
    // stray "th" at the head of the description.
    for (const it of pd.items) {
      if (headRuns.has(it) || it.h >= anchor.h * 0.8) continue;
      if (it.y >= anchor.y || it.y < anchor.y - 8) continue;
      if (it.x < anchor.x - 2 || it.x > headEnd + 2) continue;
      headRuns.add(it);
    }
    // Box membership tests a run's ORIGIN x, and the prose run starts flush
    // after the heading — so stop just short of it.
    // The band reaches above the baseline to catch tall glyphs. Where the
    // heading carries a SUPERSCRIPT ("<Stronghold name> (9th level)", RR p46), that ordinal sits
    // on its own baseline inside the band and lands in the extracted text,
    // which then cannot match the printed name. `assists.expectTop` tightens
    // the band to exclude it.
    fields.name = {
      op: "expect", page,
      box: { x0: anchor.x - 2, x1: headEnd, y0: anchor.y - (assists.expectTop ?? 5), y1: anchor.y + 4 },
      text: want,
    };
    // A price-list line anchors an entry whose description is `assists.descAppend`'s; its price is left out by `assists.excludeBoxes`.
    const boxedOut = excludedOn(assists, page);
    const body = pd.items.filter((it) => {
      if (headRuns.has(it) || boxedOut(it) || it.h >= DEF_BODY_MAX_H || colOf(it.x, cols) !== col) return false;
      const sameLineAfter = Math.abs(it.y - anchor.y) <= 2 && it.x >= anchor.x;
      return sameLineAfter || (it.y > anchor.y + 2 && it.y < yMax);
    });
    bodyText = joinBody(body);
    // Drop the heading by run ORDINAL rather than by text: that works whether
    // the PDF emitted it as one run or split it across several.
    const paras = paragraphBoxes(toLines(body), box.x0, box.x1).map((p, i) =>
      withFixes(p, pd, i === 0 ? new Set([...headRuns, ...tabs]) : tabs, i === 0 ? stripMap : null),
    );
    // Column-flowed continuation: an entry reaching the column bottom resumes
    // at the top of the next column, which is where ~1 in 5 entries lost their
    // second half.
    // The alias and the column edge are not enough on their own: a cross-
    // reference set in the anchor's face opens a line at the column edge too,
    // and stopping there loses the continuation's last line. The next entry's
    // opening has a SHAPE, and the flow ends only at that shape — the same
    // test `stop` applies on the anchor's own column. The shape is demanded of
    // a sibling only where the anchor has it itself: an entry anchored on a
    // table caption has siblings of the caption's shape, which the alias and
    // the edge are what identify.
    const anchorShaped = RUNIN_LINE_RE.test(lineFrom(anchor));
    const isRunin = (it) =>
      it.alias === anchor.alias
      && Math.abs(it.x - cols[colOf(it.x, cols)]) < 15
      && !CALLOUT_RE.test(lineRight(pd, cols, colOf(it.x, cols), it))
      && (!anchorShaped || RUNIN_LINE_RE.test(lineRight(pd, cols, colOf(it.x, cols), it)));
    // A block only continues because it ran out of column, and a block that
    // ended at a heading did not run out of anything. `section` answers that
    // question exactly as `stop` does — leaving it out was what sent an entry
    // that had already finished on to collect the next column and the page
    // after it.
    // A table CAPTION has a section heading's shape and does not mean what one
    // means. It names the grid printed under it, so the passage above it has
    // been INTERRUPTED by the table, not ended by it, and resumes in the next
    // column past the same table. Two page facts separate the two and BOTH are
    // required: a section heading is followed by prose while a caption is
    // followed by gridded lines, and a passage a table interrupts breaks off
    // mid-sentence while one a section heading closes has come to a full stop.
    // A block that also holds a run-in stop is not interrupted whatever sits
    // above that stop — the next entry starts on this page, so the column to
    // the right is the sibling's and not this one's.
    const colRows = section ? columnRows(pd, cols, col) : [];
    const captioned
      = Boolean(section)
        && colRows.filter((ln) => ln[0].y > section.y + 2 && ln[0].y < section.y + GRID_BAND && isGridLine(ln)).length >= 2;
    const interrupted = captioned && !stop && !/[.!?)”’"']\s*$/.test(bodyText);
    const ended = Boolean(stop) || (Boolean(section) && !interrupted) || assists.descStopY != null;
    const cont = interrupted ? [] : columnFlow(pd, cols, col, ended, isRunin, bodyAlias, bracketDepth(bodyText));
    if (interrupted) {
      // A full-width table lies across every column at one y, so the horizontal
      // band this column's prose occupies is the band the continuation occupies
      // too. Its floor is the last gridded line above the anchor — the table the
      // page opens with, where there is one; its ceiling is the caption that
      // stopped this column. Resuming at DEF_TOP_BAND instead would take that
      // upper table's next-column half before reaching the prose under it.
      const above = colRows.filter((ln) => ln[0].y < anchor.y && isGridLine(ln));
      const bandTop = above.length ? above.at(-1)[0].y + 4 : DEF_TOP_BAND;
      const next = col + 1;
      const band = columnRows(pd, cols, next).filter((ln) => ln[0].y > bandTop && ln[0].y < section.y - 2);
      // What ends the band early, tested by SHAPE rather than by font alias: a
      // display heading of any kind, or the next entry's own name-and-colon at
      // the column edge. The alias cannot decide it, for the same reason the
      // `stop` rule cannot decide on the alias alone — a line-initial italic
      // phrase sits at the column edge in the anchor's own face and is not a
      // heading.
      const endAt = band.find(
        (ln) =>
          ln[0].h >= HEADING_MIN_H
          || ((Math.abs(ln[0].x - cols[next]) < 15 || startsSibling(joinLine(ln)))
            && isSiblingLine(joinLine(ln))),
      );
      const carried = band
        .filter((ln) => !endAt || ln[0].y < endAt[0].y - 4)
        .flat()
        .filter((it) => it.h < DEF_BODY_MAX_H);
      if (carried.length) {
        const bx0 = cols[next] - 5;
        const bx1 = cols[next + 1] ? cols[next + 1] - 6 : pd.width;
        paras.push(...paragraphBoxes(toLines(carried), bx0, bx1).map((p) => withFixes(p, pd, tabs)));
        bodyText = `${bodyText} ${joinBody(carried)}`.trim();
      }
      // Nothing on this page ended the band and it held the LAST column, so the
      // passage ran out of page and resumes at the top of the page after.
      // `assists.flowColumns` states that page's columns where its own detection
      // fails, as it does for the sub-heading turn and for the same reason: the
      // page being turned onto is not the page the entry was measured on, and
      // nothing about it has been stated.
      //
      // Of the four ceilings below only `contiguousRows` is load-bearing on a
      // page whose continuation is followed by a table set at BODY height: the
      // heading test needs a display size, the name-and-colon test needs a
      // sibling run-in, and `tableTop` needs the table's cells to fall in one
      // detected column, and a templates grid satisfies none of the three. The
      // pitch break is what separates the prose from the grid under it — never
      // remove it on the grounds that the other three cover it.
      if (!endAt && next >= cols.length - 1) {
        const pf = await pageFlow(doc, page, assists, isSiblingLine, bracketDepth(bodyText));
        if (pf?.items.length) {
          const px0 = pf.cols[0] - 5;
          const px1 = pf.cols[1] ? pf.cols[1] - 6 : pf.pd.width;
          paras.push(...paragraphBoxes(toLines(pf.items), px0, px1).map((p) => withFixes({ ...p, page: pf.page }, pf.pd, pf.tabs)));
          bodyText = `${bodyText} ${joinBody(pf.items)}`.trim();
        }
      }
    } else if (cont.length) {
      const cx0 = cols[col + 1] - 5;
      const cx1 = cols[col + 2] ? cols[col + 2] - 6 : pd.width;
      paras.push(...paragraphBoxes(toLines(cont), cx0, cx1).map((p) => withFixes(p, pd, tabs)));
      bodyText = `${bodyText} ${joinBody(cont)}`.trim();
    } else if (!ended && col + 1 >= cols.length) {
      // Bottom of the LAST column: the block continues overleaf.
      //
      // `descStopY` gates this exactly as it gates the column-flow above. Two
      // branches ask the same question — does this block end where it is? — and
      // they must not disagree about what counts as an answer: a chef who sets
      // `descStopY` has stopped the bleed into the next column AND onto the
      // next page, or the only assist left is a false `columns`.
      const pf = await pageFlow(doc, page, assists, isSiblingLine, bracketDepth(bodyText));
      if (pf?.items.length) {
        const px0 = pf.cols[0] - 5;
        const px1 = pf.cols[1] ? pf.cols[1] - 6 : pf.pd.width;
        paras.push(...paragraphBoxes(toLines(pf.items), px0, px1).map((p) => withFixes({ ...p, page: pf.page }, pf.pd, pf.tabs)));
        bodyText = `${bodyText} ${joinBody(pf.items)}`.trim();
      }
    }
    fields.description = { op: "text", page, paras: appendFrames(paras, assists, pd, tabs) };
  }

  /**
   * `assists.progression` — this ability's numbers live in a TABLE, not in its
   * entry. The chef names the table's heading and which column is this
   * ability's; the compiler resolves those to coordinates and ships only those,
   * so the values still come from the reader's book.
   *
   * Column headers are left-aligned while the cells under them are centred, so
   * a header's x does not land on its data. The data columns are found from the
   * FIRST data row instead, and each header claims the nearest one.
   */
  if (assists.progression) {
    const { table, column, page: tPage = page } = assists.progression;
    const tpd = tPage === page ? pd : await pageItems(doc, tPage);
    const fold = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9]/g, "");
    const head = tpd.items.find((i) => fold(i.str).startsWith(fold(table)));
    if (!head) {
      warn(`${entry.id}: progression table "${table}" not found on p.${tPage}`);
    } else {
      const below = tpd.items.filter((i) => i.y > head.y + 2 && i.y < head.y + 220);
      const rowsOf = (items) => {
        const by = new Map();
        for (const it of items) {
          const k = Math.round(it.y / 3);
          (by.get(k) ?? by.set(k, []).get(k)).push(it);
        }
        return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v.sort((a, b) => a.x - b.x));
      };
      const rows = rowsOf(below);
      // The header row is the first below the heading; data rows are the ones
      // whose leftmost cell is a bare level number.
      const header = rows[0] ?? [];
      const dataRows = rows.slice(1).filter((r) => /^\d+$/.test(r[0]?.str.trim()));
      if (!dataRows.length) {
        warn(`${entry.id}: progression table "${table}" has no numeric rows`);
      } else {
        // Header cells split across runs ("t"+"rapbreaking"), so rebuild them.
        const cells = [];
        for (const it of header) {
          const prev = cells.at(-1);
          if (prev && it.x - (prev.x + (prev.w ?? 0)) < 3) prev.str += it.str;
          else cells.push({ str: it.str, x: it.x, w: it.w ?? 0 });
        }
        const want = cells.find((c) => fold(c.str) === fold(column)) ?? cells.find((c) => fold(c.str).startsWith(fold(column)));
        const dataXs = [...new Set(dataRows[0].slice(1).map((c) => c.x))].sort((a, b) => a - b);
        if (!want) {
          warn(`${entry.id}: progression column "${column}" not in table "${table}"`);
        } else {
          const colX = dataXs.reduce((best, x) => (Math.abs(x - want.x) < Math.abs(best - want.x) ? x : best), dataXs[0]);
          const y0 = dataRows[0][0].y - 4;
          const y1 = dataRows.at(-1)[0].y + 4;
          const lx = dataRows[0][0].x;
          fields.progression = {
            op: "progression", page: tPage,
            levelBox: { x0: lx - 6, x1: lx + 18, y0, y1 },
            valueBox: { x0: colX - 8, x1: colX + 26, y0, y1 },
          };
        }
      }
    }
  }

  // Chef-authored effect specs, for shapes the prose scan cannot classify on
  // its own (a companion pointing at a monster entry, a reroll's keep rule).
  // These ship STRUCTURE only — type, refs, mode, stacking. Any NUMBER they
  // carry is a `from.pattern` locator resolved against the seat's own prose, so
  // the extraction can be as convoluted as it likes without holding a value.
  // A neutral label (a condition, a restriction, a consequence) carries the
  // entry's page reference, so the reader of the Mechanics tab can open the
  // page it stands for; the page's own words arrive through the field's
  // `<field>From` locator at import.
  const cite = citeFor(entry.book, page);
  const cited = (specs) => citeSpecs(specs, cite);
  if (entry.effects?.length) fields.effects = { op: "effects", specs: cited(entry.effects) };
  // `assists.effectsFrames`: boxes, on the anchor's page or the `page` one names,
  // whose text the effects extraction's locators read beside the description: a
  // bonus table set under the block, or the entry this one says it works like,
  // which is not the entry's prose and stays out of it. The
  // executor reads them with the `text` op and drops them from the result.
  if (entry.effects?.length && assists.effectsFrames?.length) fields.effectsText = await framesText({ doc, page, pd, frames: assists.effectsFrames, tabs });

  // `assists.priceCell`: the box of the item's cost in its book's own price grid, on the entry's page.
  if (assists.priceCell) fields.priceCell = { op: "text", page, paras: [withFixes({ box: assists.priceCell }, pd, tabs)] };

  // A VARIATION's numbers, by the same route and the same frozen op: what a
  // masterwork blade costs and what it moves are page values, so the extraction
  // ships the locator and the field it fills and never the number. Reusing
  // `effects` rather than minting an op is deliberate — the instruction set is
  // frozen per schema version, and the materializer already does exactly this
  // (regex over the seat's prose, all-or-nothing so a half-read variation is
  // dropped rather than shipped looking complete).
  if (entry.variation?.length) fields.variation = { op: "effects", specs: entry.variation };

  // A definition's OWN printed numbers — an armour's class, a piece of gear's
  // weight and price — by the same route again. Distinct from `variation`
  // because the two say different things: a variation's numbers are what a
  // difference MOVES, these are what the thing IS. Both ship locators only.
  if (entry.values?.length) fields.values = { op: "effects", specs: entry.values };

  // Chef-authored ROLL extractions. The extraction ships how MANY rolls the entry has
  // and where each one's parts live; the label, the target and every ladder
  // step materialize from the reader's own book. Present means the chef read
  // this entry, so the extraction replaces the generic scan entirely.
  if (entry.rolls?.length) fields.rolls = { op: "rolls", specs: cited(entry.rolls) };

  metaCandidates(entry.id, entry, bodyText);

  const statedFigures = await provedStatedFigures(doc, entry, fields, registers);
  await stateInks(doc, entry, fields.description, registers);

  return {
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    // A second name the books print for this same entry. Authored, never
    // inferred, and gated by lint-register: an alias may only give another
    // printed surface to an entry this module already ships, never introduce
    // a name for something it does not.
    ...(entry.aliases?.length ? { aliases: entry.aliases } : {}),
    book: entry.book,
    cite: citeFor(entry.book, page),
    pages: entry.pages,
    // Classification facts are AUTHORED, never inferred from the page here.
    // A pattern over body text is a scan, and scans locate rather than
    // conclude (docs/importer/PIPELINE.md, "The audit gate"): `metaCandidates` reports
    // what the text suggests so a chef can read the entry and author the
    // flag, and reports the inverse too. Only the register's own meta ships.
    meta: { ...entry.meta },
    // A chef read this entry's FULL materialized output against the printed
    // page and signed it off (the register records the date; only the fact
    // ships). Until then the entry's mechanics are a machine draft — the
    // generic prose scans locate candidates but cannot judge what a number
    // MEANS in its sentence — and the binding marks them as such.
    ...(entry.audited ? { audited: true } : {}),
    // The spans that state the entry's own figures over its description, proved above.
    ...(statedFigures ? { statedFigures } : {}),
    ...(entry.spell ? { spell: await provenSpell(doc, entry, fields) } : {}),
    // Authored per entry, like every other judgment in the register. An icon is
    // PRESENTATION: it says nothing about what the book states, so unlike a
    // mechanic a wrong one is a cosmetic bug rather than a wrong ruling — but
    // it is still authored data, reviewable in a diff and correctable in one
    // line, not computed from the name at load time.
    ...(entry.icon ? { icon: entry.icon } : {}),
    // Optional upgrade from the game-icons.net pack, used only where that
    // module is installed. `icon` above stays the floor every seat gets.
    ...(entry.iconNiche ? { iconNiche: entry.iconNiche } : {}),
    // A "See X." entry is a CROSS-REFERENCE, not an ability of its own. The
    // raw target is resolved to a real id in a post-pass (once every id is
    // known) so we never ship a dangling pointer. The conclusion ships; the
    // sentence never does.
    // `assists.aliasOf` is the chef pre-baking the link by hand, for the cases
    // where the printed cross-reference cannot be read back cleanly (a target
    // name that wraps mid-phrase, a heading the PDF split). Naming the target
    // needs the book; the resulting id does not, so it ships safely.
    ...(entry.assists?.aliasOf ? { _aliasTarget: entry.assists.aliasOf } : {}),
    ...(seeReference(bodyText) ? { _aliasRaw: seeReference(bodyText) } : {}),
    ...(replacementPhrase(bodyText) ? { _replacedRaw: replacementPhrase(bodyText) } : {}),
    fields,
  };
}

/** "2 1/2" -> 2.5, "1/2" -> 0.5, "3" -> 3. */
function parseCount(tok) {
  const t = String(tok).trim();
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
  const frac = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (frac) return +frac[1] / +frac[2];
  const n = parseInt(t, 10);
  return Number.isNaN(n) ? null : n;
}

/**
 * Report classification flags the body text SUGGESTS but the register does not
 * author — and, in the other direction, authored flags the text does not
 * appear to support. Pure diagnostics: nothing here reaches a shipped node.
 *
 * These patterns never write into the compiled meta: a book-wide regex
 * standing in for a per-entry read is the anti-pattern this pipeline exists to
 * prevent (docs/importer/PIPELINE.md, "Never generalize a fix across
 * entries"). A matched sentence can state a per-rank PROGRESSION, and
 * flattening it to `repeatable: true` would make that mechanic invisible
 * (RR p113). A conclusion the chef never drew must not look like one they did.
 *
 * The custom-class BUILD COST is likewise absent by design: "counts as 2 1/2
 * custom powers" is a NUMBER off the page, and shipping it would put book
 * values in the module. It materializes at runtime from the reader's own prose
 * against the shipped pattern in `registers.derive` (see DERIVE_PATTERNS).
 */
const META_HINTS = {
  // The raw compile-time join omits some inter-run spaces ("removed fromACKS
  // II"), so every boundary is \s* rather than a literal space.
  deprecated: /removed\s*from\s*ACKS\s*II/i,
  repeatable: /selected\s*(?:multiple|several)\s*times|selected\s*more\s*than\s*once/i,
};

/**
 * The high-recall counterpart to META_HINTS, used ONLY to decide whether the
 * page is silent on a flag — never to suggest authoring one.
 *
 * The precise hints above are a reading prompt and are deliberately narrow.
 * Measured against the RR they miss roughly half the repeatable entries,
 * because the book writes the active "a character can select Bargaining
 * multiple times" as often as the passive form. So a hint MISSING is no
 * evidence at all that a chef's authored flag is wrong, and warning on that
 * disagreement just trains everyone to ignore warnings. These loose patterns
 * decide the reverse direction: complain only when nothing on the page is
 * even in the neighbourhood.
 */
const META_PRESENT = {
  deprecated: /removed|no\s*longer|retired/i,
  // Every gap is \s* for the same reason the precise hints above are: the
  // compile-time run join drops inter-run spaces, so a repeat-selection phrase
  // (RR p108, JJ p311) can arrive with its words welded. A literal-space version of this net
  // reported five entries as unsupported that I had read and verified myself.
  repeatable: /multiple\s*times|more\s*than\s*once|additional\s*times?|each\s*selection|again/i,
};

function metaCandidates(id, entry, bodyText) {
  if (!bodyText) return;
  for (const [flag, re] of Object.entries(META_HINTS)) {
    const hinted = re.test(bodyText);
    const authored = Boolean(entry.meta?.[flag]);
    // A hint is a READING PROMPT, not a finding: the pattern cannot tell
    // a repeat-selection phrase from its negation (RR p108, JJ p311), and does not see what
    // the rest of the sentence goes on to say.
    if (hinted && !authored) warn(`${id}: text may state "${flag}" — read the entry and author meta.${flag} if so`);
    if (authored && !META_PRESENT[flag].test(bodyText)) {
      warn(`${id}: register authors meta.${flag} but nothing on the page suggests it — re-read the entry`);
    }
  }
}

/**
 * What supersedes a power the book retired. A removed power is still INGESTED
 * (an older or converted source may name it) and flagged; this is the pointer
 * that lets a reference to it land on the thing that replaced it.
 */
function replacementPhrase(bodyText) {
  if (!bodyText) return null;
  const spaced
    = bodyText.match(/In lieu of this power,?\s*the\s*[A-Z]+\s*power\s*([a-z][a-z' -]{2,40}?)\s*has\s*been/i)
      ?? bodyText.match(/should be assigned the\s*([a-z][a-z' -]{2,40}?)\s*power instead/i)
      ?? bodyText.match(/Replace it with\s*(?:one rank of\s*)?([A-Z][A-Z' -]{2,40}?)\s*proficiency/i);
  if (spaced) return spaced[1].replaceAll(/\s+/g, " ").trim();
  // The raw join can drop spaces wholesale ("Inlieuofthispower"), so retry
  // against a whitespace-free form. The squashed name still resolves, because
  // id matching compares case- and separator-folded.
  const flat = bodyText.replaceAll(/\s+/g, "");
  const m
    = flat.match(/inlieuofthispower,?the[a-z]+power([a-z][a-z'-]{2,40}?)hasbeen/i)
      ?? flat.match(/shouldbeassignedthe([a-z][a-z'-]{2,40}?)powerinstead/i)
      ?? flat.match(/replaceitwith(?:onerankof)?([a-z][a-z'-]{2,40}?)proficiency/i);
  return m ? m[1] : null;
}

/**
 * The lib capability token for a definition id
 * ("def.prof.sensingEvil" → "kw:sensingevil").
 *
 * Inlined rather than imported: this build tool does not otherwise depend on
 * lib's runtime, and reaching from tools/ into scripts/lib would blur
 * the build/runtime boundary. lib's `capabilityForId` is the canonical
 * definition and is covered by its tests — keep the two in step.
 */
const capabilityToken = (id) =>
  `kw:${
    String(id ?? "")
      .split(".")
      .slice(2)
      .join("")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]/g, "")}`;

/**
 * The target text of a "See X." cross-reference body, or null. Conservative:
 * only a SHORT body that is ENTIRELY a see-reference qualifies, so a
 * description merely mentioning "see Chapter 6" is never mistaken for one.
 */
function seeReference(bodyText) {
  if (!bodyText || bodyText.length > 60) return null;
  const m = bodyText.match(/^See\s*(.+?)\s*\.?$/i);
  return m ? m[1] : null;
}

/**
 * Resolve a see-reference to a known definition id. Handles the three ways the
 * naive slug misses: trailing locators (a see-reference followed by an ABOVE
 * direction word, JJ p321), cross-registry
 * references (a power pointing at a proficiency), and headings the PDF prints
 * without a space ("DiscernEvil"), which slug differently but compare equal
 * case-folded. Returns null when unresolvable — better no alias than a wrong one.
 */
function resolveAlias(raw, entryId, ids) {
  const cleaned = raw
    .replaceAll(/\b(above|below|earlier|later|in this section)\b/gi, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  const slug = slugOf(cleaned);
  if (!slug) return null;
  const own = entryId.split(".").slice(0, 2).join(".");
  for (const p of [...new Set([own, "def.power", "def.prof", "def.drawback"])]) {
    if (ids.has(`${p}.${slug}`)) return `${p}.${slug}`;
  }
  const want = slug.toLowerCase();
  const tail = (id) => id.split(".").slice(2).join(".").toLowerCase();
  // A case-folded match is taken from the registries an alias points into
  // before any other kind, so a spell sharing the power's name is never the
  // target, whichever book's rows reached `ids` first.
  const kinds = new Set([own, "def.power", "def.prof", "def.drawback"]);
  for (const id of ids) if (kinds.has(id.split(".").slice(0, 2).join(".")) && tail(id) === want) return id;
  for (const id of ids) if (tail(id) === want) return id;
  return null;
}

/* -------------------------------------------- */
/*  Main                                        */
/* -------------------------------------------- */

async function main() {
  const only = positional[0];
  const { entries, kinds, refs } = loadRegister();
  const registers = compileRegisters(refs);
  const glyphChars = new Set(Object.keys(registers.tables.damageGlyph ?? {}));

  fs.mkdirSync(COOKBOOK, { recursive: true });
  fs.writeFileSync(path.join(COOKBOOK, "registers.json"), `${JSON.stringify(registers, null, 2)}\n`);

  const byBook = {};
  for (const e of entries) {
    if (only && e.book !== only) continue;
    (byBook[e.book] ??= []).push(e);
  }

  // Definition entries (proficiency/power/skill) aggregate into CONTENT-TYPE
  // cookbooks spanning every book; monsters keep their per-book file.
  const contentOut = {};

  for (const [bookId, rows] of Object.entries(byBook)) {
    const list = readPictureRooms(rows);
    // Community titles live in their own library, listed separately so a
    // missing one stops that book rather than the ACKS family.
    const file = FILES[bookId] ?? COMMUNITY_FILES[bookId];
    if (!file || !fs.existsSync(file)) {
      warn(`book ${bookId}: reference PDF not found — skipped`);
      continue;
    }
    const { doc, numPages, title } = await openBook(fs.readFileSync(file));
    useAxBands(doc, bookId);
    const fw = fingerprintWarning(bookId, numPages, title);
    if (fw) warn(fw);
    // Before the first page is read: a book declaring its typography is read
    // on the engine's size ladder with its ligatures put back, as the seat
    // reads it.
    useTypography(doc, bookId);

    const out = {
      schema: "acks-cookbook/2",
      book: {
        id: bookId, label: REGISTRY[bookId].label, short: REGISTRY[bookId].short,
        pages: REGISTRY[bookId].pages, titleRe: REGISTRY[bookId].titleRe.source,
      },
      entries: {},
    };
    // Per-book authoring context: where each person's run-in name line stands,
    // which ends a stacked sibling's prose flow (see compileNpc). Located by the
    // anchor each row carries; one that cannot be found says so when the row
    // itself compiles.
    const npcStops = [];
    for (const e of list) {
      if (e.kind !== "kind.npc" || (e.status && e.status !== "active")) continue;
      if (!(e.anchor?.hash != null ? e.anchor.as === "runin" : e.anchor?.runin != null)) continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened) npcStops.push({ id: e.id, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    // Where each run-in pregen's name line stands, which ends a sibling's
    // write-up where the page sets them in one column (see compilePregen).
    const pregenStops = [];
    for (const e of list) {
      if (e.kind !== "kind.pregen" || (e.status && e.status !== "active") || e.anchor?.as !== "runin") continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened) pregenStops.push({ id: e.id, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    // Where each place of a key space opens, and the space it is in: a keyed
    // area's prose ends where the next place of its space opens, by run-in key
    // or by heading, and a space's own prose ends at its first (see
    // compileLocation).
    const spaces = new Set(list.map((e) => e.meta?.space).filter((s) => s !== undefined));
    const keyedStops = [];
    for (const e of list) {
      if (e.kind !== "kind.location" || (e.status && e.status !== "active")) continue;
      const container = e.meta?.space ?? (spaces.has(e.id) ? e.id : undefined);
      if (container === undefined) continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened) keyedStops.push({ id: e.id, container, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    // Where each place under a run-in title outside any space opens, its group
    // beside it, for the same reason (see compileLocation).
    const titleStops = [];
    for (const e of list) {
      if (e.kind !== "kind.location" || (e.status && e.status !== "active")) continue;
      if (e.anchor?.hash == null || e.anchor.as !== "runin" || e.meta?.space !== undefined || spaces.has(e.id)) continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened?.a.head) titleStops.push({ id: e.id, group: e.meta?.group, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    // Where each of the book's items opens, for the same reason (see
    // compileAdventureItem).
    const itemStops = [];
    for (const e of list) {
      if ((e.kind !== "kind.adventureItem" && e.kind !== "kind.magicItem" && e.kind !== "kind.door") || (e.status && e.status !== "active")) continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened) itemStops.push({ id: e.id, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    // Where each of the book's passages opens, for the same reason (see
    // compileProse).
    const proseStops = [];
    for (const e of list) {
      if (e.kind !== "kind.prose" || (e.status && e.status !== "active")) continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened) proseStops.push({ id: e.id, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    // Where every other row on a passage's pages opens: a passage is the text
    // no row of its page reads, so any row's opening line ends it.
    const prosePages = new Set(list.filter((e) => e.kind === "kind.prose" && !(e.status && e.status !== "active")).flatMap((e) => e.pages));
    const rowStops = [];
    for (const e of list) {
      if (e.kind === "kind.prose" || (e.status && e.status !== "active") || !e.pages?.some((p) => prosePages.has(p))) continue;
      const opened = await axOpen(doc, e).catch(() => null);
      if (opened?.a?.line) rowStops.push({ id: e.id, page: opened.page, y: opened.a.line.y, x0: opened.a.line.x0 });
    }
    const bookCtx = {
      rows: entries,
      npcStops,
      pregenStops,
      spaces,
      keyedStops,
      titleStops,
      itemStops,
      proseStops,
      rowStops,
      // The template compiler reads the monster kind's stat-row map so a
      // template page's FIXED rows ("Type: Monstrosity") bind like any
      // monster's; the "varies by …" rows fail their patterns and stay raw.
      kinds,
      registers,
    };
    const pendingScenes = [];
    const pendingOrganisations = [];
    const pendingRooms = [];
    const pendingStrengthGrids = [];
    const pendingDomains = [];
    // A picture row reads its page's painted pictures, and an image's XObject
    // name depends on which pages the document read before it. These rows wait
    // until every row that finds its art by that name has compiled.
    const pendingPictures = [];
    for (const entry of list.sort((a, b) => a.pages[0] - b.pages[0])) {
      const kindRow = kinds[entry.kind];
      if (!kindRow) {
        warn(`${entry.id}: unknown kind ${entry.kind} — skipped`);
        continue;
      }
      if (entry.status && entry.status !== "active") {
        console.error(`SKIP ${entry.id}: status "${entry.status}" (pending review)`);
        continue;
      }
      if (entry.kind === PICTURE_KIND || entry.ocr) {
        pendingPictures.push(entry);
        continue;
      }
      if (entry.kind === "kind.class" || entry.kind === "kind.classMeta") {
        try {
          const compiled
            = entry.kind === "kind.class"
              ? await compileClass(doc, entry, kinds[entry.kind])
              : await compileClassMeta(doc, entry);
          (contentOut.classes ??= { schema: "acks-cookbook/3", content: "classes", entries: {} }).entries[entry.id] = compiled;
          console.error(`OK   ${entry.id}: ${Object.keys(compiled.fields).length} instructions [classes]`);
        } catch (error) {
          warn(`${entry.id}: ${error.message}`);
        }
        continue;
      }
      // A kind whose content is a printed TABLE is a definition by role but
      // not by shape: it has no run-in to anchor on and no prose block to
      // bound, so it never reaches compileDefinition.
      if (PRINTED_TABLE_KINDS.has(entry.kind)) {
        try {
          const compiled = await compileVehicleTable(doc, entry, kindRow);
          const content = CONTENT_OF[entry.kind];
          (contentOut[content] ??= { schema: "acks-cookbook/2", content, entries: {} }).entries[entry.id] = compiled;
          const gridCount = Object.keys(compiled.fields).filter((f) => f.startsWith("grids.")).length;
          console.error(`OK   ${entry.id}: ${gridCount} grid(s) [${content}]`);
        } catch (error) {
          warn(`${entry.id}: ${error.message}`);
        }
        continue;
      }
      // Like kind.vehicle: a definition by role, but with no prose block to
      // bound, so it never reaches compileDefinition.
      if (entry.kind === "kind.constant") {
        try {
          const compiled = await compileConstants(doc, entry, kindRow);
          const content = CONTENT_OF[entry.kind];
          (contentOut[content] ??= { schema: "acks-cookbook/2", content, entries: {} }).entries[entry.id] = compiled;
          console.error(`OK   ${entry.id}: constant [${content}]`);
        } catch (error) {
          warn(`${entry.id}: ${error.message}`);
        }
        continue;
      }
      if (kindRow.role === "definition") {
        const content = CONTENT_OF[entry.kind];
        if (!content) {
          warn(`${entry.id}: definition kind ${entry.kind} has no content-type mapping — skipped`);
          continue;
        }
        try {
          const compiled = await compileDefinition(doc, entry, kindRow, list, registers);
          (contentOut[content] ??= { schema: "acks-cookbook/2", content, entries: {} }).entries[entry.id] = compiled;
          console.error(`OK   ${entry.id}: ${compiled.fields.description.paras.length} para(s) [${content}]`);
        } catch (error) {
          warn(`${entry.id}: ${error.message}`);
        }
        continue;
      }
      if (entry.kind === "kind.scene" || entry.kind === SCENE_ZONE_KIND || entry.kind === SCENE_LINK_KIND || entry.kind === TERRAIN_KEY_KIND || entry.kind === ROUTE_KEY_KIND || entry.kind === TRADE_ROUTE_KIND) {
        // Compiled last, over what the rest of the book compiled to.
        pendingScenes.push(entry);
        continue;
      }
      if (entry.kind === "kind.organisation") {
        // After the places and people it names, for the same reason.
        pendingOrganisations.push(entry);
        continue;
      }
      if (entry.kind === "kind.strengthGrid") {
        // After the organisations its columns belong to.
        pendingStrengthGrids.push(entry);
        continue;
      }
      if (entry.kind === "kind.domainRecord") {
        // After the people it names a ruler from, and every domain row it lists.
        pendingDomains.push(entry);
        continue;
      }
      if (isRoomRow(entry)) {
        // After the entry that describes it.
        pendingRooms.push(entry);
        continue;
      }
      if (isMapPlace(entry)) {
        // Outside the `try` below on purpose: a name that does not prove stops the compile.
        out.entries[entry.id] = await compileMapPlace(doc, entry);
        console.error(`OK   ${entry.id}: map place`);
        continue;
      }
      const axCompile = AX_COMPILERS[entry.kind];
      if (entry.kind !== "kind.monster" && !axCompile) {
        warn(`${entry.id}: kind ${entry.kind} not compilable yet — skipped`);
        continue;
      }
      try {
        const compiled = axCompile
          ? await axCompile(doc, entry, kindRow, bookCtx)
          : await compileMonster(doc, entry, kindRow, glyphChars, registers);
        const { _unmappedLabels, _skips, _details, ...ship } = compiled;
        const unstated = [...(lineOwed(entry.id, entry) ? ["the entry states no line"] : []), ...(occupantRefProblems(entry.id, entry, ship.fields) ?? []), ...(itemShapeProblems(entry.id, entry) ?? [])];
        if (unstated.length) throw new Error(unstated.join("; "));
        await proveStated(doc, entry, ship);
        if (entry.about) addAbout(entry, ship, out.entries);
        if (entry.occupantRefs) ship.occupantRefs = entry.occupantRefs;
        if (entry.occupantNames) ship.occupantNames = entry.occupantNames;
        if (_skips) {
          // Entries sharing a page report the same furniture; dedup on merge.
          for (const [p, boxes] of Object.entries(_skips)) {
            const have = (out.skips ??= {})[p] ?? [];
            const seen = new Set(have.map((b) => JSON.stringify(b)));
            out.skips[p] = [...have, ...boxes.filter((b) => !seen.has(JSON.stringify(b)))];
          }
        }
        out.entries[entry.id] = ship;
        const n = Object.keys(ship.fields).length;
        const paraCount = ship.fields.description?.paras?.length ?? ship.fields.rows?.paras?.length ?? 0;
        console.error(
          `OK   ${entry.id}: ${n} instructions (${paraCount} paras${ship.fields.spoils ? ", spoils" : ""}${ship.fields.statline ? ", statline" : ""}${ship.fields.rows ? `, ${ship.fields.rows.paras.length} row-paras` : ""}${ship.fields.attacks?.colors ? ", colors" : ""})${_unmappedLabels ? ` — unmapped labels: ${_unmappedLabels.join(", ")}` : ""}${_details ? ` — details: ${_details.unmatched} unmatched opener(s), ${_details.skipped} para(s) before the first, ${_details.without} row(s) without` : ""}`,
        );
      } catch (error) {
        warn(`${entry.id}: ${error.message}`);
      }
    }
    for (const entry of pendingRooms) {
      // A room whose entry did not compile stops the compile: its map stands on it.
      Object.assign(out.entries, await compileRoom(doc, entry, out.entries));
    }
    proveCounted(out.entries);
    proveLikeTraps(out.entries);
    proveUses(out.entries);
    await provePools(doc, out.entries);
    // FAMILIES, from the book's own comma naming ("Cat, Lion"; "Golem, Amber"):
    // monster entries sharing a comma base are one creature statted several
    // ways, and the binding collapses them into ONE generator template whose
    // variant options are the members (baseline + special case, not N
    // top-level actors). An overview entry whose display EQUALS the base name
    // ("Beastman", "Lycanthrope") folds in as the family's first option.
    // Derived, not authored — it stays in step with the register mechanically.
    {
      const groups = {};
      const push = (base, variant, entry) =>
        (groups[base] ??= []).push({ id: entry.id, variant, page: entry.pages[0] });
      for (const entry of list) {
        if (!out.entries[entry.id]) continue;
        // The second of two forms is no variant of its own: its first form is the family's member.
        if (entry.kind === "kind.monster") {
          const m = /^([^,]+),\s*(.+)$/.exec(entry.anchor?.display ?? "");
          if (m) push(m[1].trim(), m[2].trim(), entry);
        } else if (entry.kind === "kind.monsterLegacy") {
          // Legacy appendix blocks share one display per family, so the NAME
          // carries the variant: a trailing parenthetical when present
          // ("Cobra, Mechanical (Bronze)" → family "Cobra, Mechanical",
          // variant "Bronze"), else the after-comma piece ("Mummy, Baboon" →
          // "Mummy" / "Baboon"). NPC epithets never reach here — this branch
          // is monster kinds only, so an AX3 person whose epithet follows a comma
          // stays a person.
          const nm = String(entry.name ?? "");
          const paren = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(nm);
          if (paren && paren[1].includes(",")) push(paren[1].trim(), paren[2].trim(), entry);
          else {
            const m = /^([^,]+),\s*(.+)$/.exec(nm);
            if (m) push(m[1].trim(), m[2].trim(), entry);
          }
        }
      }
      // PREFIX families (no comma in the book's naming): "Mummy" + "Mummy
      // Lord" are one family the comma rule cannot see. Tight on purpose —
      // kind.monster only (a template "Dragon" never swallows "Dragon
      // Turtle"), word-boundary name prefix, both outside every comma group.
      {
        const commaIds = new Set(Object.values(groups).flat().map((m) => m.id));
        const plain = list.filter((e) => e.kind === "kind.monster" && out.entries[e.id] && !commaIds.has(e.id));
        for (const baseE of plain) {
          const baseName = String(baseE.name ?? "").trim();
          if (!baseName || baseName.includes(",")) continue;
          const exts = plain.filter(
            (e) => e !== baseE && String(e.name ?? "").startsWith(`${baseName} `),
          );
          if (!exts.length || groups[baseName]) continue;
          push(baseName, baseName, baseE);
          for (const e of exts) push(baseName, String(e.name).slice(baseName.length).trim(), e);
        }
      }
      const families = {};
      for (const [base, members] of Object.entries(groups)) {
        if (members.length < 2) continue;
        const overview = list.find(
          (entry) =>
            entry.kind === "kind.monster"
            && out.entries[entry.id]
            && (entry.anchor?.display ?? "").trim().toLowerCase() === base.toLowerCase(),
        );
        const seen = new Set();
        const ordered = [
          ...(overview ? [{ id: overview.id, variant: base, page: overview.pages[0] }] : []),
          ...members.sort((a, b) => a.page - b.page),
        ].filter((m) => !seen.has(m.id) && seen.add(m.id));
        const famId = `${bookId}.family${base.replaceAll(/[^A-Z0-9]+/gi, "")}`;
        families[famId] = {
          name: base,
          nameFormat: "{variant}",
          cite: citeFor(bookId, ordered[0].page),
          pages: [ordered[0].page],
          members: ordered.map((x) => ({ id: x.id, variant: x.variant })),
        };
      }
      if (Object.keys(families).length) {
        out.families = families;
        console.error(
          `families: ${Object.keys(families).length} (${Object.values(families).reduce((n, f) => n + f.members.length, 0)} member entr(ies))`,
        );
      }
    }
    for (const shipped of [out, ...Object.values(contentOut)]) await shipStated(list, shipped.entries, { doc, registers, warn });
    await shipGroupDefenses(list, out.entries, { doc, registers, warn });
    for (const entry of pendingPictures) await compilePictureRow(doc, entry, { list, out, registers, warn });
    for (const entry of inCutOrder(pendingOrganisations)) {
      try {
        const { _skips, ...ship } = await compileOrganisation(doc, entry, out.entries);
        await proveStated(doc, entry, ship);
        for (const [p, boxes] of Object.entries(_skips ?? {})) {
          const have = (out.skips ??= {})[p] ?? [];
          const seen = new Set(have.map((b) => JSON.stringify(b)));
          out.skips[p] = [...have, ...boxes.filter((b) => !seen.has(JSON.stringify(b)))];
        }
        out.entries[entry.id] = ship;
        // A name found in prose ships its runs as `parts`; one found under a
        // heading of the body's own ships the heading's single box.
        const named = ship.fields.anchor ?? ship.fields.name;
        const where = named.parts ? `${named.parts.length} name part(s)` : "named by its own heading";
        console.error(`OK   ${entry.id}: organisation (${ship.fields.description.paras.length} paras, ${where}${ship.fields.anchor ? ", named after its seat" : ""})`);
      } catch (error) {
        warn(`${entry.id}: ${error.message}`);
      }
    }
    // A relation is only as good as its other end: one that names an
    // organisation that did not compile is dropped, and said.
    for (const entry of pendingOrganisations) {
      const ship = out.entries[entry.id];
      if (!ship) continue;
      // Written again, so the file lists them as the register does.
      Reflect.deleteProperty(out.entries, entry.id);
      out.entries[entry.id] = ship;
      const block = ship.organisation;
      if (!block?.relations) continue;
      const kept = block.relations.filter((r) => out.entries[r.to]?.kind === "kind.organisation");
      if (kept.length !== block.relations.length) warn(`${entry.id}: ${block.relations.length - kept.length} relation(s) name an organisation that did not compile — dropped`);
      block.relations = kept;
    }
    for (const entry of pendingStrengthGrids) {
      try {
        const ship = await compileStrengthGrid(doc, entry, out.entries);
        out.entries[entry.id] = ship;
        const owners = new Set(Object.values(ship.strength.columns ?? {}));
        console.error(`OK   ${entry.id}: strength grid (${Object.keys(ship.strength.columns ?? {}).length} counted column(s) for ${owners.size} organisation(s))`);
      } catch (error) {
        warn(`${entry.id}: ${error.message}`);
      }
    }
    {
      const domainIds = new Set(pendingDomains.map((e) => e.id));
      const seen = new Map();
      for (const entry of pendingDomains) {
        try {
          const ship = await compileDomainRecord(doc, entry, out.entries, domainIds, seen);
          out.entries[entry.id] = ship;
          console.error(`OK   ${entry.id}: domain record (${Object.keys(ship.fields).length - 1} instruction(s), ${Object.keys(ship.domain?.vassals ?? {}).length} vassal(s))`);
        } catch (error) {
          warn(`${entry.id}: ${error.message}`);
        }
      }
    }
    for (const entry of pendingScenes) {
      if (entry.kind === TERRAIN_KEY_KIND) {
        // Outside the `try` below on purpose: a hint that does not prove stops the compile.
        // Filed apart from `scenes`, which every reader takes as the book's maps.
        const key = await compileTerrainKey(doc, entry, registers.tables.terrainWord);
        (out.terrainKeys ??= {})[entry.id] = key;
        console.error(`OK   ${entry.id}: terrain key`);
        continue;
      }
      if (entry.kind === ROUTE_KEY_KIND) {
        // Proved as a terrain key is, and filed apart from `scenes` and `terrainKeys`.
        const key = await compileRouteKey(doc, entry, registers.tables);
        (out.routeKeys ??= {})[entry.id] = key;
        console.error(`OK   ${entry.id}: route key`);
        continue;
      }
      if (entry.kind === TRADE_ROUTE_KIND) {
        Object.assign(out, { tradeRoutes: { ...out.tradeRoutes, [entry.id]: await compileTradeRoute(doc, entry, registers.tables.tradeWord) } });
        console.error(`OK   ${entry.id}: trade route`);
        continue;
      }
      try {
        if (entry.kind === SCENE_ZONE_KIND) {
          const zone = await compileSceneZone(doc, entry, out.entries);
          (out.scenes ??= {})[entry.id] = zone;
          console.error(`OK   ${entry.id}: scene zone over ${zone.zone.scene} (${Object.keys(zone.zone.fields).length} figure(s))`);
          continue;
        }
        if (entry.kind === SCENE_LINK_KIND) {
          const link = compileSceneLink(entry);
          (out.scenes ??= {})[entry.id] = link;
          console.error(`OK   ${entry.id}: scene link (${link.link.mode}, ${link.link.ends.length} end(s))`);
          continue;
        }
        if (isRegionOutput(entry.scene)) {
          const output = compileSceneOutput(entry);
          (out.scenes ??= {})[entry.id] = output;
          console.error(`OK   ${entry.id}: region output (${output.scene.show.length} picture(s), ${output.scene.rasters?.length ?? 0} file(s))`);
          continue;
        }
        const scene = await compileScene(doc, entry, out.entries);
        (out.scenes ??= {})[entry.id] = scene;
        console.error(`OK   ${entry.id}: scene (${scene.scene.districts?.length ?? 0} quarter(s), ${scene.scene.places?.length ?? 0} place(s))`);
      } catch (error) {
        warn(`${entry.id}: ${error.message}`);
      }
    }
    if (Object.keys(out.entries).length) {
      const outPath = path.join(COOKBOOK, `${bookId}.json`);
      fs.writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
      console.error(`wrote ${Object.keys(out.entries).length} entr(ies) -> ${outPath}`);
    }
  }

  // Resolve "See X." cross-references once every id is known. Ids from content
  // types compiled in an EARLIER run are folded in too, so a per-book compile
  // still resolves across registries (a power may point at a proficiency).
  const entryById = new Map();
  for (const data of Object.values(contentOut)) for (const [id, e] of Object.entries(data.entries)) entryById.set(id, e);
  for (const name of new Set(Object.values(CONTENT_OF))) {
    const prev = path.join(COOKBOOK, `${name}.json`);
    if (contentOut[name] || !fs.existsSync(prev)) continue;
    for (const [id, e] of Object.entries(readJson(prev)?.entries ?? {})) entryById.set(id, e);
  }
  const knownIds = new Set(entryById.keys());
  proveTemplateProfs(new Map(Object.entries(contentOut.classes?.entries ?? {}).filter(([, e]) => e.templateProfs)), entryById);
  proveTemplateGear(new Map(Object.entries(contentOut.classes?.entries ?? {}).filter(([, e]) => e.templateGear)), entryById);
  proveListProfs(new Map(Object.entries(contentOut.classes?.entries ?? {}).filter(([, e]) => e.listProfs)), entryById);

  // Pass 1: what each cross-reference points at, before anything is rewritten.
  const aliasTarget = new Map();
  let unresolved = 0;
  for (const data of Object.values(contentOut)) {
    for (const [id, e] of Object.entries(data.entries)) {
      // A retired power keeps its entry and its flag; this resolves the pointer
      // to whatever superseded it, falling back to the printed name. The
      // REGISTER's own `replacedBy` always wins — a chef who read the entry
      // outranks the phrase scan, which is only a candidate finder here.
      const rep = e._replacedRaw;
      delete e._replacedRaw;
      if (rep) {
        const found = resolveAlias(rep, id, knownIds) ?? rep;
        if (!e.meta?.replacedBy) warn(`${id}: text suggests replacedBy "${found}" — read the entry and author meta.replacedBy`);
        else if (e.meta.replacedBy !== found) warn(`${id}: authored replacedBy "${e.meta.replacedBy}" differs from the text's "${found}"`);
      }

      const raw = e._aliasRaw;
      const explicit = e._aliasTarget;
      delete e._aliasRaw;
      delete e._aliasTarget;
      if (!raw && !explicit) continue;
      // A hand-authored target wins: it exists precisely because reading the
      // printed reference back failed.
      if (explicit && !knownIds.has(explicit)) {
        unresolved++;
        warn(`${id}: assists.aliasOf "${explicit}" is not a known definition`);
        continue;
      }
      const target = explicit ?? resolveAlias(raw, id, knownIds);
      if (target && target !== id) aliasTarget.set(id, target);
      else {
        unresolved++;
        warn(`${id}: see-reference could not be resolved to a known definition`);
      }
    }
  }
  // Snapshot the text pointers BEFORE rewriting: an alias may point at another
  // alias, and it must land on the entry that actually prints the text.
  const textOf = new Map([...entryById].map(([id, e]) => [id, e.fields?.description]));
  const citeOf = new Map([...entryById].map(([id, e]) => [id, e.cite]));
  const finalTarget = (id) => {
    const seen = new Set([id]);
    let at = aliasTarget.get(id);
    while (at && aliasTarget.has(at) && !seen.has(at)) {
      seen.add(at);
      at = aliasTarget.get(at);
    }
    return at;
  };

  // Pass 2: an alias is its OWN ability, not a redirect. The books list a name
  // whose rules text is printed under another entry — so it gets a real entry
  // and the extraction carries a pre-baked pointer to WHERE that text lives. The
  // pointer is page coordinates, not the passage: safe to ship, useless without
  // the book. Because the effect scan reads whatever prose the pointer yields,
  // the alias materializes the same mechanics without restating any of them.
  let linked = 0;
  let dangling = 0;
  let crossBook = 0;
  for (const data of Object.values(contentOut)) {
    for (const [id, e] of Object.entries(data.entries)) {
      const target = finalTarget(id);
      if (!target) continue;
      e.aliasOf = target;
      const desc = textOf.get(target);
      if (!desc) {
        dangling++;
        warn(`${id}: alias target ${target} has no text pointer to follow`);
        continue;
      }
      // The pointer is page GEOMETRY, and geometry only means anything in the
      // book it was measured against. An entry is read from `entry.book` alone
      // — there is no per-field book, and the instruction set has no
      // cross-document read — so an alias that borrows a passage must also be
      // read from where that passage prints, or those rectangles land on
      // whatever the alias's own book happens to print at those coordinates.
      // The name probe moves with it: it is what proves the page, and the
      // alias's own probe points at its listing in the book being left behind.
      // `e.name` — the ability's actual name — is a different field and stays.
      const t = entryById.get(target);
      if (t && t.book !== e.book) {
        crossBook++;
        e.book = t.book;
        e.pages = t.pages;
        if (t.fields?.name) e.fields.name = t.fields.name;
      }
      e.fields.description = desc;
      // The prose alone only carries what the SCAN can classify. Anything the
      // chef authored on the target — a prerequisite, a companion slot, a
      // progression column — is equally part of the capability, and an alias
      // that shares the capability shares those too. Its own authored specs
      // always win; this only fills what it did not state for itself.
      const tf = t?.fields ?? {};
      if (tf.effects && !e.fields.effects) e.fields.effects = tf.effects;
      if (tf.progression && !e.fields.progression) e.fields.progression = tf.progression;
      if (t?.defenseCells) e.defenseCells = t.defenseCells;
      // The citation labels the PROSE, and the prose is the target's — so cite
      // where a reader would actually turn to read it.
      e.cite = citeOf.get(target) ?? e.cite;
      // Two names for one capability do not stack. The target's build cost and
      // retirement carry over too (same content), but never overwrite anything
      // the alias's own listing stated.
      e.meta = {
        ...(t?.meta?.powerValue != null ? { powerValue: t.meta.powerValue } : {}),
        ...(t?.meta?.deprecated ? { deprecated: true, ...(t.meta.replacedBy ? { replacedBy: t.meta.replacedBy } : {}) } : {}),
        ...e.meta,
        notStacksWith: [target],
        // The alias and its target are one capability under two names, so both
        // declare it. A gate written against the capability is then satisfied
        // by whichever of them the character actually took.
        provides: [capabilityToken(target)],
      };
      t.meta = { ...t.meta, provides: [capabilityToken(target)] };
      linked++;
    }
  }
  if (linked || unresolved || dangling) {
    console.error(
      `aliases: ${linked} linked to their text, ${unresolved} unresolved, ${dangling} dangling, ${crossBook} following their text into another book`,
    );
  }

  // Content-type cookbooks: named by WHAT they extract, spanning every book
  // (powers appear in JJ and other books; monsters in MM and adventures).
  //
  // WHICH IS WHY A BOOK-SCOPED COMPILE MUST NOT WRITE ONE BLIND. Compiling a
  // single book fills these with that book's entries alone, so writing them
  // over a full compile's output silently deletes every other book's — tens of
  // thousands of lines, with a clean exit code and a reassuring "wrote N
  // entries" for the survivors. Nothing downstream notices until a coherence
  // test fails somewhere unrelated.
  //
  // The rule is stated as a floor rather than as advice: a content cookbook is
  // never written with FEWER entries than the file already on disk. A full
  // compile only ever adds, and a scratch `--out` dir has nothing to lose, so
  // this fires on exactly one thing — the destructive case.
  // EVERY file is checked before ANY is written. Refusing part-way through the
  // loop leaves the ones already written clobbered, which is the failure this
  // guard exists to prevent, differing only in how much of it happened.
  for (const [content, data] of Object.entries(contentOut)) {
    const outPath = path.join(COOKBOOK, `${content}.json`);
    const prior = readJsonIfAny(outPath)?.entries ?? null;
    const lost = prior ? Object.keys(prior).filter((k) => !data.entries[k]) : [];
    if (lost.length) {
      throw new Error(
        `refusing to write ${outPath}: it holds ${lost.length} entr(ies) this compile did not produce `
        + `(e.g. ${lost.slice(0, 3).join(", ")}). A content cookbook spans every book, so compiling one `
        + `book alone cannot write it. Compile every book, or send this run to a scratch dir with --out.`,
      );
    }
  }
  for (const [content, data] of Object.entries(contentOut)) {
    const outPath = path.join(COOKBOOK, `${content}.json`);
    fs.writeFileSync(outPath, `${JSON.stringify(data, null, 2)}\n`);
    // The audit burn-down, stated at every build so nobody mistakes scan
    // coverage for verified correctness. An entry counts only when a chef has
    // read its full output against the page and set `audited` in the register.
    const all = Object.values(data.entries);
    const done = all.filter((e) => e.audited).length;
    console.error(`wrote ${all.length} entr(ies) -> ${outPath} (chef-audited: ${done}/${all.length})`);
  }

  // An index of what actually exists, so the runtime loads by name instead of
  // probing every book id and 404-ing for the ones with no cookbook yet.
  // Written from the DIRECTORY, not this run, so a per-book compile does not
  // drop the files an earlier run produced.
  const present = fs.readdirSync(COOKBOOK).filter((f) => f.endsWith(".json"));
  const stem = (f) => f.replace(/\.json$/, "");
  const contentNames = new Set(Object.values(CONTENT_OF));
  fs.writeFileSync(
    path.join(COOKBOOK, "index.json"),
    `${JSON.stringify(
      {
        books: present.map(stem).filter((s) => REGISTRY[s]),
        content: present.map(stem).filter((s) => contentNames.has(s)),
      },
      null,
      2,
    )}\n`,
  );
  await writePlayLookups(COOKBOOK);
  console.error(`compile done — ${warns.length} warning(s).`);
}

// Compiles only when run; an import (the compiler's tests) gets the exports.
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}
