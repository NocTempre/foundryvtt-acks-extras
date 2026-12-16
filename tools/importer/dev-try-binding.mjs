/**
 * DEV-ONLY: run an extraction against the real book AND pass it through its binder.
 *
 * `dev-try-extraction` answers "did my window land where I meant it to".  This
 * answers the next question — "does the binder read what the window caught" —
 * which is where the sentence patterns either match the page's actual wording
 * or quietly return null.
 *
 * IP posture, same as its siblings: a diagnostic for the authoring agent,
 * never shipped. It prints assembled FIGURES, which are printed values: they
 * must not be pasted into a repo, a commit message, a test or an extraction.
 *
 * Usage: node tools/importer/dev-try-binding.mjs <docId>
 * (page located by `dev-locate.mjs`, as the import locates it)
 */
import fs from "node:fs";
import { openBook } from "../../scripts/importer/extract.mjs";
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import { extractionLocates } from "../../scripts/importer/tables-binding.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { findExtractionPage } from "./dev-locate.mjs";
import { FILES } from "./reference-lib.mjs";

/** Which assembler belongs to which document. */
const BINDERS = {
  weather: () => import("../../scripts/importer/weather-binding.mjs").then((m) => m.assembleWeatherTables),
  survival: () => import("../../scripts/importer/survival-binding.mjs").then((m) => m.assembleSurvivalTables),
  conditions: () => import("../../scripts/importer/conditions-binding.mjs").then((m) => m.assembleConditionTables),
  foraging: () => import("../../scripts/importer/foraging-binding.mjs").then((m) => m.assembleForagingTables),
  searching: () => import("../../scripts/importer/searching-binding.mjs").then((m) => m.assembleSearchingTables),
  cityTravel: () => import("../../scripts/importer/city-travel-binding.mjs").then((m) => m.assembleCityTravelTables),
  flight: () => import("../../scripts/importer/flight-binding.mjs").then((m) => m.assembleFlightTables),
  formation: () => import("../../scripts/importer/formation-binding.mjs").then((m) => m.assembleFormationTables),
  travel: () => import("../../scripts/importer/travel-binding.mjs").then((m) => m.assembleTravelTables),
  experience: () => import("../../scripts/importer/experience-binding.mjs").then((m) => m.assembleExperienceTables),
  harvest: () => import("../../scripts/importer/harvest-binding.mjs").then((m) => m.assembleHarvestTables),
};

const [docId] = process.argv.slice(2);
const doc = TABLE_EXTRACTIONS[docId];
if (!doc) {
  process.stdout.write(`no extraction "${docId}". Known: ${Object.keys(TABLE_EXTRACTIONS).join(", ")}\n`);
  process.exit(1);
}
if (!BINDERS[docId]) {
  process.stdout.write(`no binder registered for "${docId}". Known: ${Object.keys(BINDERS).join(", ")}\n`);
  process.exit(1);
}

const books = new Map();
async function bookFor(id) {
  if (!books.has(id)) books.set(id, await openBook(fs.readFileSync(FILES[id]), { book: id }));
  return books.get(id);
}

const raw = {};
for (const [key, extraction] of Object.entries(doc.tables ?? {})) {
  const { doc: pdf } = await bookFor(extraction.book);
  // A valueBlocks extraction locates one page per block and keys the result by
  // block id, the way the import's `runValueBlocks` does.
  if (extraction.valueBlocks) {
    const out = {};
    const locates = extractionLocates(extraction);
    for (const block of extraction.valueBlocks) {
      const sub = { ...extraction, valueBlocks: null, emit: null, printedPage: block.printedPage, locate: block.locate, values: block.values, column: block.column ?? extraction.column };
      const found = await findExtractionPage(pdf, locates.find((l) => l.id === block.id).args);
      if (!found) { process.stdout.write(`MISS  ${key}/${block.id}: page not found\n`); continue; }
      try {
        const got = extractTable(found.items, sub);
        if (Object.keys(got).length) out[block.id] = got;
      } catch (error) {
        process.stdout.write(`ERR   ${key}/${block.id}: ${error.message}\n`);
      }
    }
    if (Object.keys(out).length) raw[key] = extraction.emit?.path?.length ? { [extraction.emit.path[0]]: out } : out;
    continue;
  }
  const found = await findExtractionPage(pdf, extraction);
  if (!found) { process.stdout.write(`MISS  ${key}: page not found\n`); continue; }
  try {
    raw[key] = extractTable(found.items, extraction);
  } catch (error) {
    process.stdout.write(`ERR   ${key}: ${error.message}\n`);
  }
}

const assemble = await BINDERS[docId]();
const engine = assemble(raw);

process.stdout.write(`\nassembled ${Object.keys(engine).length} engine table(s) for "${docId}":\n`);
for (const [key, value] of Object.entries(engine)) {
  process.stdout.write(`  ${key}: ${JSON.stringify(value)}\n`);
}
const rawKeys = Object.keys(raw);
if (!Object.keys(engine).length && rawKeys.length) {
  process.stdout.write(`  (raw read ${rawKeys.join(", ")} — the binder matched none of it)\n`);
}
