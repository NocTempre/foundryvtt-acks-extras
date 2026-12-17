// @ts-check
/**
 * `node tools/index.mjs --tables <docId>`: a rules document's tables as the code holds them, for a reviewer
 * auditing what the module reads and where it comes from. Per table it prints the codec's shape and
 * columns, its extraction entry and page reference, and the feature sets that load the document.
 * It presents what the catalog and the codecs already say and measures nothing.
 */
import battlemap from "../scripts/battlemap/rule-sets.mjs";
import characterSheet from "../scripts/character-sheet/rule-sets.mjs";
import classes from "../scripts/classes/rule-sets.mjs";
import equipmentSets from "../scripts/equipment/rule-sets.mjs";
import formation from "../scripts/formation/rule-sets.mjs";
import henchmen from "../scripts/henchmen/rule-sets.mjs";
import { TABLE_EXTRACTIONS } from "../scripts/importer/table-extractions.mjs";
import influence from "../scripts/influence/rule-sets.mjs";
import "../scripts/lib/calendar-codecs.mjs";
import "../scripts/lib/encounter-codecs.mjs";
import "../scripts/lib/equipment-codecs.mjs";
import "../scripts/lib/harvest-codecs.mjs";
import "../scripts/lib/henchmen-codecs.mjs";
import "../scripts/lib/magic-item-codecs.mjs";
import "../scripts/lib/people-codecs.mjs";
import "../scripts/lib/treasure-codecs.mjs";
import "../scripts/lib/wound-codecs.mjs";
import { SELECTION_VOCAB_SET } from "../scripts/lib/vocab.mjs";
import { tableCatalog } from "../scripts/lib/rules/catalog.mjs";
import { codecFor, codecKeysOf } from "../scripts/lib/table-codecs.mjs";
import location from "../scripts/location/rule-sets.mjs";
import magic from "../scripts/magic/rule-sets.mjs";
import magicItems from "../scripts/magic-items/rule-sets.mjs";
import markets from "../scripts/markets/rule-sets.mjs";
import monsters from "../scripts/monsters/rule-sets.mjs";
import treasure from "../scripts/treasure/rule-sets.mjs";
import vehicles from "../scripts/vehicles/rule-sets.mjs";

/** @typedef {{shape?: string, book?: string, printedPage?: number}} Extraction one table's extraction entry */
/** @typedef {{source?: {book?: string, pages?: string}, tables?: Record<string, Extraction>}} DocExtraction */
/** @typedef {Record<string, {docs?: readonly string[]}>} SetsFile a feature's `rule-sets.mjs` default export */

/**
 * Every feature's sets: a feature that adds a `rule-sets.mjs` is added here.
 * @type {[string, SetsFile][]}
 */
const FEATURE_SETS = [["battlemap", battlemap], ["character-sheet", characterSheet], ["classes", classes], ["equipment", equipmentSets], ["formation", formation], ["henchmen", henchmen], ["influence", influence], ["lib", { selectionVocab: SELECTION_VOCAB_SET }], ["location", location], ["magic", magic], ["magic-items", magicItems], ["markets", markets], ["monsters", monsters], ["treasure", treasure], ["vehicles", vehicles]];

/**
 * The feature sets that name the document: `<feature>/<set>`.
 * @param {string} docId
 * @returns {string[]}
 */
const setsOf = (docId) =>
  FEATURE_SETS.flatMap(([feature, sets]) => Object.entries(/** @type {SetsFile} */ (sets)).filter(([, set]) => set.docs?.includes(docId)).map(([name]) => `${feature}/${name}`));

/**
 * One table's lines.
 * @param {string} docId
 * @param {string} tableId
 * @param {Set<string>} catalogued
 * @param {Extraction | undefined} extraction
 * @returns {string[]}
 */
function tableLines(docId, tableId, catalogued, extraction) {
  const codec = codecFor(`${docId}.${tableId}`);
  const columns = (codec?.columns ?? []).map((c) => `${c.key}:${c.type}${c.choices ? `[${c.choices.length}]` : ""}`).join(" ");
  const how = catalogued.has(tableId) ? "catalog" : "code";
  const rolled = codec?.rolled === false ? "not rolled" : "rolled";
  const read = extraction ? `${extraction.shape ?? "?"}${extraction.book ? ` ${extraction.book}` : ""}${extraction.printedPage === undefined ? "" : ` p.${extraction.printedPage}`}` : "assembled from raw reads";
  return [`  ${tableId}  ${how}, ${rolled}`, `    columns: ${columns || "none"}`, `    extraction: ${read}`];
}

/**
 * The report for one document id.
 * @param {string} docId
 * @returns {string[]}
 */
export function tablesReport(docId) {
  const keys = codecKeysOf(docId);
  if (keys.length === 0) return [`no codec registered for document "${docId}"`];
  const doc = /** @type {Record<string, DocExtraction>} */ (/** @type {unknown} */ (TABLE_EXTRACTIONS))[docId];
  const catalogued = new Set(tableCatalog.tableIds(docId));
  const sets = setsOf(docId);
  const source = doc?.source;
  return [
    `${docId}  ${keys.length} tables${source ? `  ${source.book ?? ""} ${source.pages ?? ""}`.trimEnd() : ""}`,
    `sets: ${sets.length > 0 ? sets.join(", ") : "none"}`,
    ...keys.flatMap((key) => {
      const tableId = key.slice(docId.length + 1);
      return tableLines(docId, tableId, catalogued, doc?.tables?.[tableId]);
    }),
  ];
}
