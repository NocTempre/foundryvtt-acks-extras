/**
 * Does every description stop where the passage stops?
 *
 * `check-prose-boxes` asks whether a description STARTS in the right column.
 * Nothing asked the other half, and the other half is where the silent losses
 * are: a box whose last line is mid-sentence has thrown away the rest of the
 * passage, and the extraction still looks well-formed — the executor found text,
 * the text was prose, and a reader who does not own the book cannot tell the
 * ability was cut in half.
 *
 * The test is a clause-boundary comparison across the box's bottom edge. A
 * description is asked the question only when the answer is decidable: there
 * must be a body line immediately below the box, in the same column and x band,
 * set no smaller than the passage, that no other entry has claimed. Where the next line belongs to a neighbour,
 * or the column simply ends, the geometry says nothing about whether the
 * passage continued, and the entry gets NO VERDICT rather than a guess. That is
 * why the pass line reports how many ends reached a discrimination
 * rather than how many exist: most do not reach one.
 *
 * A stop is open only when both halves agree the sentence runs on — the last
 * line ends without terminal punctuation AND the next line opens lower-case.
 * Either alone is ordinary: a paragraph may end on a colon, and a line may open
 * lower-case because extraction rendered small caps that way.
 *
 * `prose-stops.json` is the ledger, and it ratchets. `known` holds truncations
 * that are real and not yet authored, so a new one fails the build while an old
 * one is counted and named. `waived` holds stops that look open and are not,
 * each with its reason. An id in neither fails.
 *
 * Never print what a box contains. A failure names the entry, its page and its
 * coordinates, which is what an author needs and carries no book text.
 *
 * Requires the LOCAL reference PDFs, so it says NOT RUN (exit 0) wherever they are
 * absent — CI included. It also skips, with one line, when nothing it reads
 * differs from the commit the work is built on and it ran on that commit, as the
 * cookbook drift check does; `ACKS_COOKBOOK_DRIFT_FULL=1` forces the full run.
 *
 * Usage: node tools/importer/check-prose-stops.mjs   (also runs via `npm run validate`)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { notRun } from "./book-checks.mjs";
import { FILES, COMMUNITY_FILES, booksMissing, booksOn } from "./reference-lib.mjs";
import { proseStopsInputsMoved } from "./cookbook-inputs.mjs";
import { openBook, pageItems, colOf } from "../../scripts/importer/extract.mjs";
import { detectColumns } from "./page-anchors.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const COOKBOOK = path.join(ROOT, "cookbook");
const LEDGER = path.join(HERE, "prose-stops.json");
const ALL = { ...FILES, ...COMMUNITY_FILES };

if (booksMissing("prose stops")) process.exit(0);
if (!fs.existsSync(COOKBOOK)) {
  notRun("prose stops", "no cookbook/ to read");
  process.exit(0);
}

// The PDF re-read runs only when something it reads differs from the commit the
// work is built on (cookbook-inputs.mjs says what counts and how the base is found).
const decision = proseStopsInputsMoved(ROOT);
if (decision.skip) {
  console.log(`prose stops: skipped: nothing it reads differs from ${decision.base.slice(0, 8)}`);
  process.exit(0);
}
console.log(`prose stops: full run (${decision.why}).`);

const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, "utf8")) : { known: {}, waived: {} };

/** Body type. Furniture and headings are not part of a passage. */
const BODY_MIN_H = 8;
const BODY_MAX_H = 11.5;
/** A run this far outside the box's x band belongs to another column. */
const X_SLACK = 12;
/** The next line has to be within a line or two, or it is a different block. */
const NEXT_MAX_GAP = 26;
/** The farthest a passage's next line stands below its last, in type sizes; a table's heading stands farther. */
const LINE_PITCH = 1.5;
/** How far apart two runs of one line may stand. */
const SAME_LINE = 3;

/** @typedef {{x0: number, x1: number, y0: number, y1: number, page: number, para: number}} Box */
/** @typedef {{str: string, x: number, y: number, h: number}} Run */

/** @type {{id: string, book: string, last: Box, next?: Box}[]} */
const entries = [];
/** book -> page -> every box any entry claims, so a neighbour's line is recognisable. */
const claims = new Map();
const claim = (book, page, b, id) => {
  if (!claims.has(book)) claims.set(book, new Map());
  const byPage = claims.get(book);
  if (!byPage.has(page)) byPage.set(page, []);
  byPage.get(page).push({ ...b, id });
};
const walkBoxes = (node, page, out) => {
  if (!node || typeof node !== "object") return;
  const p = node.page ?? page;
  if (node.box?.x0 != null) out.push({ ...node.box, page: p });
  if (Array.isArray(node.boxes)) for (const b of node.boxes) if (b?.x0 != null) out.push({ ...b, page: p });
  for (const v of Object.values(node)) {
    if (Array.isArray(v)) for (const x of v) walkBoxes(x, p, out);
    else if (v && typeof v === "object") walkBoxes(v, p, out);
  }
};
for (const f of fs.readdirSync(COOKBOOK).sort()) {
  if (!f.endsWith(".json") || f === "index.json" || f === "registers.json") continue;
  const cb = JSON.parse(fs.readFileSync(path.join(COOKBOOK, f), "utf8"));
  for (const [id, e] of Object.entries(cb.entries ?? {})) {
    const book = e.book ?? cb.book?.id;
    if (!book) continue;
    const every = [];
    for (const instr of Object.values(e.fields ?? {})) walkBoxes(instr, instr.page, every);
    for (const b of every) claim(book, b.page, b, id);
    const d = e.fields?.description;
    if (e.aliasOf || d?.op !== "text" || !d.paras?.length) continue;
    /** @type {Box[]} */
    const boxes = d.paras.flatMap((p, para) => (p.boxes ?? [p.box]).map((b) => ({ ...b, page: p.page ?? d.page, para })));
    /** @type {(list: Box[]) => Box} */
    const lowest = (list) => list.reduce((a, b) => (b.page > a.page || (b.page === a.page && b.y1 > a.y1) ? b : a), list[0]);
    // The passage ends in its final paragraph, read through `boxes` in the lowest one. Its lowest box is asked too:
    // in a page's first column it is no end where the sentence runs on into the box after it (`next`).
    const end = lowest(boxes.filter((b) => b.para === d.paras.length - 1));
    const low = lowest(boxes);
    entries.push({ id, book, last: end });
    if (low !== end) entries.push({ id, book, last: low, next: boxes[boxes.indexOf(low) + 1] });
  }
}

/** @type {(items: Run[]) => string} */
const lineOf = (items) => items.map((i) => i.str).join(" ").replaceAll(/\s+/g, " ").trim();
/** A clause that has closed. Quotes and brackets close one as surely as a stop does. */
const CLOSED = /[.!?:;»”’"')\]]$/u;

/**
 * The runs of text in a box.
 * @type {(items: Run[], box: Box) => Run[]}
 */
const runsIn = (items, box) =>
  items.filter((i) => i.str.trim() && i.y >= box.y0 - 1 && i.y <= box.y1 + 1 && i.x >= box.x0 - 1 && i.x <= box.x1 + 1);
/**
 * Whether the first line in `box` opens lower-case, carrying on the sentence before it.
 * @type {(items: Run[], box: Box) => boolean}
 */
const carriesOn = (items, box) => {
  const held = runsIn(items, box);
  const top = Math.min(...held.map((i) => i.y));
  return /^[a-z]/u.test(lineOf(held.filter((i) => i.y - top < SAME_LINE).sort((a, b) => a.x - b.x)));
};

const open = [];
const waivedSeen = new Set();
let decided = 0;
let noNext = 0;
let neighbour = 0;
const cache = new Map();

for (const book of booksOn("prose stops", [...new Set(entries.map((e) => e.book))].sort())) {
  const file = ALL[book];
  if (!file || booksMissing(`prose stops, ${book}`, [book])) continue;
  const { doc } = await openBook(fs.readFileSync(file), { book });
  for (const e of entries.filter((x) => x.book === book)) {
    const { last } = e;
    if (!(last.page >= 1 && last.page <= doc.numPages)) continue;
    const key = `${book}|${last.page}`;
    if (!cache.has(key)) {
      const pd = await pageItems(doc, last.page);
      cache.set(key, { pd, cols: detectColumns(pd.items) });
    }
    const { pd, cols } = cache.get(key);
    // The column its text stands in: a box's own edge can lie in the gutter, on the other column's side.
    const col = colOf(Math.min(...runsIn(pd.items, last).map((i) => i.x)), cols);
    /** @type {Run[]} */
    const body = pd.items.filter(
      (i) => String(i.str).trim() && i.h >= BODY_MIN_H && i.h <= BODY_MAX_H && colOf(i.x, cols) === col,
    );
    const inBand = (i) => i.x >= last.x0 - X_SLACK && i.x <= last.x1 + X_SLACK;
    // The passage's own last line: the runs sitting on the box's bottom edge.
    const mine = body.filter((i) => i.y > last.y1 - 12 && i.y <= last.y1 + 1 && inBand(i));
    if (!mine.length) continue;
    // The next line is the first one set no smaller than the passage: a
    // sidebar, a table or a stat block set in under the box in smaller type is
    // not the passage going on, and a heading below it still stops it.
    const size = Math.max(...mine.map((i) => i.h));
    const below = body.filter((i) => i.y > last.y1 + 1 && inBand(i)).sort((a, b) => a.y - b.y);
    const first = below.find((i) => i.h >= size - 0.6);
    if (!first || first.y - last.y1 > NEXT_MAX_GAP) {
      noNext++;
      continue;
    }
    const nextY = first.y;
    const nextLine = below.filter((i) => Math.abs(i.y - nextY) < SAME_LINE).sort((a, b) => a.x - b.x);
    const taken = (claims.get(book)?.get(last.page) ?? []).some(
      (c) =>
        c.id !== e.id
        && nextLine[0].x >= c.x0 - 1
        && nextLine[0].x <= c.x1 + 1
        && nextY >= c.y0 - 1
        && nextY <= c.y1 + 1,
    );
    if (taken) {
      neighbour++;
      continue;
    }
    decided++;
    if (CLOSED.test(lineOf(mine))) continue;
    if (!/^[a-z]/.test(lineOf(nextLine))) continue;
    // A line set directly under the box is its own passage cut short, wherever the next box goes on.
    const apart = nextY - Math.max(...mine.map((i) => i.y)) > size * LINE_PITCH;
    if (apart && e.next && carriesOn((await pageItems(doc, e.next.page)).items, e.next)) continue;
    if (ledger.waived?.[e.id]) {
      waivedSeen.add(e.id);
      continue;
    }
    open.push({ id: e.id, book, page: last.page, y1: last.y1, nextY, known: Boolean(ledger.known?.[e.id]) });
  }
}

const fresh = open.filter((o) => !o.known);
for (const o of open) {
  const line = `${o.id} (${o.book} p.${o.page}): box ends y=${o.y1.toFixed(0)}, the passage continues at y=${o.nextY.toFixed(0)}`;
  if (o.known) console.log(`prose stops: known — ${line}`);
  else console.error(`prose stops: ${line}`);
}
const tally
  = `${decided} of ${entries.length} ends reached a stop discrimination; `
    + `${open.length} open (${open.length - fresh.length} known, ${fresh.length} new), ${waivedSeen.size} waived; `
    + `${neighbour + noNext} gave no verdict (next line claimed by a neighbour ${neighbour}, column ends ${noNext})`;
if (fresh.length) {
  console.error(`prose stops: FAILED — ${tally}.`);
  console.error(`prose stops: extend the box to the end of the passage, or record the id in tools/importer/prose-stops.json.`);
  process.exit(1);
}
console.log(`prose stops: OK — ${tally}.`);
