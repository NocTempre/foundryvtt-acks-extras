/**
 * The compile half of the `ocr` op: `kind.picture` rows and the entry rows that
 * read through them.
 *
 * A `kind.picture` row IS the extraction for the picture on one page (`picture`:
 * the picture's sample size, the boxes to read with a page segmentation mode each, the
 * corrections applied to a box's text), and passes into the book cookbook's
 * `pictures` block less its notes, with `box`, where the page places that picture
 * (`placedBoxOfSize`; the row authors it where the size alone names two). An entry row on that page carries
 * `ocr: {<field>: <instruction>}` in place of an anchor; each instruction is
 * the `then` of an `ocr` op on the page, a `value` instruction's `unread` list
 * riding on the op. What ships never depends on the author's read, so the
 * drift check stays a byte compare.
 *
 * Checked against the author's read (`ocr-author-read.mjs`, LOCAL-ONLY) when
 * one exists: every box lies inside the samples, every correction's `hits`
 * holds and no match crosses a line, each entry's instructions replayed over
 * the corrected lines meet the kind's test, and lines no instruction selects
 * are reported, as is a `heading` with a `hash` that does not read back to it
 * (the executor does not compare one). With no read it says so once, naming the path. Findings are
 * warnings naming rows and indices, never a read word.
 */
import { executeEntry } from "../../scripts/importer/executor.mjs";
import { placedBoxOfSize } from "../../scripts/importer/ocr.mjs";
import { citeFor } from "../../scripts/importer/books.mjs";
import { pictureRuns, seedPictureRead } from "../../scripts/importer/picture-text.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { descriptionText } from "../../scripts/importer/text-spans.mjs";
import { LINE, lineOwed, lineProblems, unstatedProfs } from "../../scripts/importer/transforms/line-figures.mjs";
import { textOccupants } from "../../scripts/importer/transforms/place-occupants.mjs";
import { isListedRoom } from "../../scripts/importer/transforms/place-rooms.mjs";
import { keysProblems, thingsProblems } from "../../scripts/importer/transforms/place-things.mjs";
import { loadRead } from "./ocr-author-read.mjs";
import { isRoomRow } from "./reference-lib.mjs";

/** The register kind whose rows are page extractions. */
export const PICTURE_KIND = "kind.picture";

/** A picture row's extraction as the cookbook ships it: the register's block less every authoring note. */
export function pictureBlock(row) {
  const { size, box, read = [], corrections = [] } = row.picture ?? {};
  const bare = ({ note: _note, ...rest }) => rest;
  return { size, ...(box ? { box } : {}), read: read.map(bare), corrections: corrections.map(bare) };
}

/** The extraction with the box its picture is placed at on the compile's own document. */
async function placedBlock(doc, page, { size, box, read, corrections }) {
  const placed = await placedBoxOfSize(await doc.getPage(page), { size, box }).catch((error) => {
    throw new Error(`p.${page} ${error.message}`);
  });
  return { size, box: placed, read, corrections };
}

/** The instruction an entry row's `ocr` field becomes: an `ocr` op on the row's page, with a `value`'s `unread` lifted onto it. */
export function ocrInstruction(page, spec) {
  const { unread, ...then } = spec;
  return { op: "ocr", page, then, ...(unread ? { unread } : {}) };
}

/** @typedef {import("../../scripts/importer/transforms/line-figures.mjs").LineSpans} LineSpans */
/** @typedef {{id?: string, things?: Parameters<typeof thingsProblems>[0], keys?: Parameters<typeof keysProblems>[0], occupantsInText?: Parameters<typeof textOccupants>[0], lines?: Record<string, LineSpans>}} HeldRow a row, for what it states by position */
/** @typedef {{fields: {description?: {text?: string}[], statline?: {text?: string}}}} HeldRead an entry's executed read */

/**
 * What a row states of its text and of its own stat line by position, as its entry keeps it.
 * @type {(row: HeldRow) => HeldRow}
 */
const heldParts = ({ things, keys, occupantsInText, lines }) => ({ ...(things ? { things } : {}), ...(keys ? { keys } : {}), ...(occupantsInText ? { occupantsInText } : {}), ...(lines ? { lines } : {}) });

/**
 * What does not prove of those, on an executed read.
 * @type {(row: HeldRow, res: HeldRead) => string[]}
 */
function heldProblems({ id = "", things, keys, occupantsInText, lines = {} }, { fields }) {
  const text = descriptionText(fields.description ?? []);
  const own = lines[LINE];
  const unstated = unstatedProfs(id, { lines }, fields).map((key) => `lines ${key}: the row states none of the proficiencies the line prints`);
  return [...(things ? thingsProblems(things, text) : []), ...(keys ? keysProblems(keys, text) : []), ...textOccupants(occupantsInText, text).problems, ...(own ? lineProblems(own, fields.statline?.text ?? "") : []), ...unstated];
}

/**
 * An entry row as the cookbook carries it: its identity and one `ocr` instruction per field.
 * @param {HeldRow & {kind: string, name: string, book: string, pages: number[], meta?: object, ocr: Record<string, object>}} row
 */
export function ocrEntry(row) {
  const { id = "" } = row;
  if (lineOwed(id, row)) throw new Error(`${id} states no line`);
  const page = row.pages[0];
  const fields = {};
  for (const [field, spec] of Object.entries(row.ocr)) fields[field] = ocrInstruction(page, spec);
  return { kind: row.kind, name: row.name, cite: citeFor(row.book, page), pages: row.pages, ...(row.meta ? { meta: row.meta } : {}), ...heldParts(row), fields };
}

/** @typedef {{id: string, meta?: {parent?: string, room?: string}, ocr?: Record<string, object>}} PictureRow */

/**
 * The register rows with each room of a picture-read entry (`meta.room`) reading its entry's own `ocr`, so that it compiles
 * and is checked as an entry row. Any other row is handed back as it is.
 * @param {PictureRow[]} list
 * @returns {PictureRow[]}
 */
export function readPictureRooms(list) {
  const read = new Map(list.map((row) => [row.id, row.ocr]));
  return list.map((row) => {
    const ocr = isRoomRow(row) ? read.get(row.meta?.parent ?? "") : undefined;
    if (ocr && !isListedRoom(row.id)) throw new Error(`${row.id}: the room is not listed in place-rooms.mjs`);
    return ocr ? { ...row, ocr } : row;
  });
}

/** The boxes an instruction reads through, wherever its shape keeps them. */
function boxesOf(instr, out = []) {
  if (!instr || typeof instr !== "object") return out;
  if (instr.box) out.push(instr.box);
  for (const b of instr.boxes ?? []) out.push(b);
  for (const part of [...(instr.paras ?? []), ...(instr.parts ?? [])]) boxesOf(part, out);
  return out;
}

const wordsOf = (paras) => (paras ?? []).reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);

/**
 * What a replayed entry owes its kind, by the same test `verify-cookbook`
 * makes: a name read, and the kind's body. Problems are returned as text that
 * names fields and counts, never content.
 */
function kindProblems(entry, res) {
  const f = res.fields;
  const out = res.misses.filter((m) => m.error).map((m) => `${m.field}: ${m.error}`);
  const nameThen = entry.fields.name?.then;
  const named = f.name?.ok && (nameThen?.op !== "heading" || nameThen.names === false || Boolean(String(f.name?.title ?? "").trim()));
  if (!named) out.push("the name's check failed or read nothing");
  const rows = Array.isArray(f.rows) ? f.rows : [];
  switch (entry.kind) {
    case "kind.location":
    case "kind.prose":
    case "kind.adventureItem":
    case "kind.door":
      if (!wordsOf(f.description)) out.push("the description read no words");
      break;
    case "kind.npc":
    case "kind.pregen":
      if (!(f.statline && (f.statline.class || f.statline.hp != null || f.statline.ac != null))) out.push("the stat line parsed to nothing");
      break;
    case "kind.settingTable":
      if (!rows.length || (f.labels ?? []).length !== rows.length) out.push(`${(f.labels ?? []).length} label(s) for ${rows.length} row(s)`);
      break;
    case "kind.rolltable":
      if (!rows.length) out.push("no rows read");
      break;
    case "kind.classTable": {
      const bands = entry.fields.rows?.then?.rowBands?.length ?? 0;
      const read = f.rows?.rows ?? [];
      if (!bands || read.length !== bands) out.push(`${read.length} row(s) read for ${bands} band(s)`);
      break;
    }
    default:
  }
  return out;
}

/**
 * Check a page's extraction and the entries reading it against the author's read,
 * which `load` hands over. Every finding goes to `warn`.
 */
async function checkAgainstRead({ row, entries, registers, warn, load }) {
  const page = row.pages[0];
  const block = pictureBlock(row);
  const { reads, file, stale, samples } = load(row.book, page, block);
  if (!reads) {
    warn(`${row.id}: ${stale ? `the author's read at ${file} is ${stale}` : `no author's read at ${file}`} — extraction unchecked; run tools/importer/ocr-author-read.mjs ${row.book} ${page}`);
    return;
  }
  block.read.forEach(({ box }, i) => {
    if (!(box.x0 >= 0 && box.y0 >= 0 && box.x0 < box.x1 && box.y0 < box.y1 && box.x1 <= samples.width && box.y1 <= samples.height)) {
      warn(`${row.id}: read box ${i} lies outside the ${samples.width}x${samples.height} samples`);
    }
  });
  const { runs, hits, spans } = pictureRuns(reads, block);
  block.corrections.forEach((c, j) => {
    if (hits[j] !== c.hits) warn(`${row.id}: correction ${j} matches ${hits[j]} time(s) on the author's read, expects ${c.hits}`);
    if (spans[j]) warn(`${row.id}: correction ${j} has ${spans[j]} match(es) crossing a line break`);
    if (c.box >= block.read.length) warn(`${row.id}: correction ${j} names box ${c.box}, which the extraction does not read`);
  });
  const claimed = new Set();
  for (const e of entries) {
    const entry = ocrEntry(e);
    const doc = {};
    seedPictureRead(doc, page, block, reads);
    const res = await executeEntry(doc, { schema: "acks-cookbook/2", entries: { [e.id]: entry }, pictures: { [page]: block } }, registers, e.id, {});
    for (const problem of [...kindProblems(entry, res), ...heldProblems({ ...entry, id: e.id }, res)]) warn(`${e.id}: replayed on the author's read, ${problem}`);
    // A hashed heading is read with `names` set, which hands on the title of a header that names nothing too.
    const hashed = Object.entries(entry.fields).filter(([, i]) => i.then.op === "heading" && i.then.hash);
    if (hashed.length) {
      const fields = Object.fromEntries(hashed.map(([field, i]) => [field, { ...i, then: { ...i.then, names: true } }]));
      const proof = await executeEntry(doc, { schema: "acks-cookbook/2", entries: { [e.id]: { ...entry, fields } }, pictures: { [page]: block } }, registers, e.id, {});
      for (const [field, i] of hashed) {
        if (printKey(proof.fields[field]?.title ?? "") !== i.then.hash) warn(`${e.id}: replayed on the author's read, ${field} does not read back to its heading hash`);
      }
    }
    const boxes = Object.values(entry.fields).flatMap((instr) => boxesOf(instr.then));
    runs.forEach((r, i) => {
      if (boxes.some((b) => r.x >= b.x0 && r.x <= b.x1 && r.y >= b.y0 && r.y <= b.y1)) claimed.add(i);
    });
  }
  const residue = runs.map((_, i) => i).filter((i) => !claimed.has(i));
  if (residue.length) warn(`${row.id}: ${residue.length} line(s) of the read are selected by no entry (runs ${residue.slice(0, 12).join(", ")}${residue.length > 12 ? ", …" : ""})`);
}

/**
 * The compile loop's route for a `kind.picture` row or an entry row carrying
 * `ocr`. A picture row's picture is found on the page by its size, passes into
 * `out.pictures[<page>]` with its placement box, and is checked against the author's
 * read; an entry row becomes an entry of `out.entries`.
 *
 * @param {object} doc the opened book
 * @param {object} row the register row
 * @param {{list: object[], out: object, registers: object, warn: Function, load?: Function}} ctx the book's rows, its output, the compiled registers,
 *   and the author's-read loader (`loadRead`, from the local shelf, unless a suite hands in its own)
 */
export async function compilePictureRow(doc, row, { list, out, registers, warn, load = loadRead }) {
  const page = row.pages[0];
  try {
    if (row.kind === PICTURE_KIND) {
      const block = await placedBlock(doc, page, pictureBlock(row));
      (out.pictures ??= {})[page] = block;
      console.error(`OK   ${row.id}: picture (${block.read.length} box(es), ${block.corrections.length} correction(s))`);
      const entries = list.filter((e) => e.ocr && e.pages?.[0] === page && !(e.status && e.status !== "active"));
      await checkAgainstRead({ row, entries, registers, warn, load });
      return;
    }
    if (list.every((e) => !(e.kind === PICTURE_KIND && e.pages?.[0] === page))) throw new Error(`reads through p.${page}, which has no ${PICTURE_KIND} row`);
    out.entries[row.id] = ocrEntry(row);
    console.error(`OK   ${row.id}: ${Object.keys(row.ocr).length} instructions [ocr]`);
  } catch (error) {
    warn(`${row.id}: ${error.message}`);
  }
}
