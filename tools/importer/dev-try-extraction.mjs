/**
 * DEV-ONLY: run ONE table extraction against the real book and report what it read.
 *
 * The extraction-authoring loop needs an answer to "did my window land where I
 * meant it to" without launching Foundry. `dev-extract-check` runs a fixed
 * sample of ENTRIES; this runs a named TABLE.
 *
 * IP posture, same as its siblings: this is a diagnostic for the authoring
 * agent and is never shipped. It prints what a window captured so the author
 * can see whether the anchor found the right paragraph — so its output is book
 * prose and MUST NOT be pasted into a repo, a commit message or an extraction. The
 * extraction stores pointers; the prose stays in the reader's own book.
 *
 * Usage: node tools/importer/dev-try-extraction.mjs <docId> [tableKey]
 * (page located by `dev-locate.mjs`, as the import locates it)
 */
import fs from "node:fs";
import { openBook, pageItems } from "../../scripts/importer/extract.mjs";
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import { extractPlain, extractionLocates, extractionPages } from "../../scripts/importer/tables-binding.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { findExtractionPage } from "./dev-locate.mjs";
import { FILES } from "./reference-lib.mjs";

const [docId, only] = process.argv.slice(2);
const doc = TABLE_EXTRACTIONS[docId];
if (!doc) {
  process.stdout.write(`no extraction "${docId}". Known: ${Object.keys(TABLE_EXTRACTIONS).join(", ")}\n`);
  process.exit(1);
}

const books = new Map();
async function bookFor(id) {
  if (!books.has(id)) books.set(id, await openBook(fs.readFileSync(FILES[id]), { book: id }));
  return books.get(id);
}

for (const [key, extraction] of Object.entries(doc.tables ?? {})) {
  if (only && key !== only) continue;
  const { doc: pdf } = await bookFor(extraction.book);
  if (extraction.valueBlocks) {
    // One page per block, each read with its own values, as the import reads it.
    const blocks = {};
    for (const { id, args } of extractionLocates(extraction)) {
      const block = extraction.valueBlocks.find((b) => b.id === id);
      const at = await findExtractionPage(pdf, args);
      if (!at) { process.stdout.write(`MISS  ${key}.${id}\n`); continue; }
      blocks[id] = extractTable(at.items, { ...extraction, valueBlocks: null, emit: null, values: block.values, column: block.column ?? extraction.column, yMin: block.yMin ?? extraction.yMin, yMax: block.yMax ?? extraction.yMax });
    }
    process.stdout.write(`${key}: ${Object.keys(blocks).length} block(s)\n`);
    for (const [k, v] of Object.entries(blocks)) process.stdout.write(`      ${k}: ${JSON.stringify(v).slice(0, 500)}\n`);
    continue;
  }
  const found = await findExtractionPage(pdf, extraction);
  if (!found) {
    process.stdout.write(`MISS  ${key}: no page contains "${extraction.locate}"\n`);
    continue;
  }
  let out;
  try {
    const span = [found.items];
    for (let k = 1; k < extractionPages(extraction); k++) span.push((await pageItems(pdf, found.page + k)).items);
    out = extractPlain(extractionPages(extraction) > 1 ? span : found.items, extraction);
  } catch (err) {
    process.stdout.write(`ERR   ${key} (p${found.page}): ${err.message}\n`);
    continue;
  }
  const entries = Object.entries(out ?? {});
  const empty = entries.filter(([, v]) => v == null || v === "").map(([k]) => k);
  process.stdout.write(`p${found.page} ${key}: ${entries.length} value(s)`
    + (empty.length ? ` — EMPTY: ${empty.join(", ")}` : "") + "\n");
  for (const [k, v] of entries) {
    const text = typeof v === "string" ? v : JSON.stringify(v);
    process.stdout.write(`      ${k}: ${String(text).slice(0, 600)}\n`);
  }
}
