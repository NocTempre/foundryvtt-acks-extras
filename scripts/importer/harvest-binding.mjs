/**
 * Harvest assembly: the raw Monstrous Manual reads of the special-component rules
 * (`books/mm/table-extractions-harvest.mjs`) → the six engine tables
 * `lib/harvest.mjs` declares, one from each raw table.
 *
 * Two raw tables are grids: each row keeps the label the page prints beside the
 * cell it prints, and a row the read could not place is left out. The other four
 * are sentences, read into a record of figures and name lists; each field
 * assembles on its own, so a sentence that drifted costs its field and nothing
 * beside it. A name list is the page's own words, folded to lower case. Which of
 * those names a rule's kind of component is, and what a prerequisite's wording
 * asks of a harvester, are the procedure's to read; this binding keeps both as
 * printed. Nothing ships and nothing is defaulted.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, PRIORITY } from "../lib/tables.mjs";
import { HARVEST_DOC } from "../lib/harvest.mjs";
import { assembledDoc } from "./produces.mjs";

/** The engine doc both halves agree on (lib/harvest.mjs `expectTables`). */
export const HARVEST_DOC_ID = HARVEST_DOC;

/** The engine tables this binding assembles, each with the raw table it is read from. */
export const PRODUCES = Object.freeze({
  [HARVEST_DOC_ID]: Object.freeze({
    parts: "harvestParts",
    prerequisites: "harvestPrereq",
    identify: "componentIdentify",
    appraise: "valueIdentify",
    harvesting: "harvestTime",
    storage: "componentKeep",
  }),
});

/** A positive whole figure, or null. */
const count = (v) => (Number.isInteger(v) && v > 0 ? v : null);
/** A non-empty string, or null. */
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
/** A list of non-empty strings, or null when none read. */
const names = (v) => {
  const list = Array.isArray(v) ? v.map(text).filter(Boolean) : [];
  return list.length ? list : null;
};

/** The fields of each sentence-read table: the engine field, the raw key it reads and how. */
const RECORDS = Object.freeze({
  identify: Object.freeze({
    raw: "componentIdentify",
    fields: Object.freeze({ proficiencies: ["proficiencies", names], turns: ["turns", count], unusualDie: ["unusualDie", text], unusualOn: ["unusualOn", count] }),
  }),
  harvesting: Object.freeze({
    raw: "harvestTime",
    fields: Object.freeze({ freeParts: ["freeParts", names], freeTurns: ["freeTurns", count], perValue: ["perValue", count], minTurns: ["minTurns", count] }),
  }),
  storage: Object.freeze({
    raw: "componentKeep",
    fields: Object.freeze({
      lossPct: ["lossPct", count],
      lossFeet: ["lossFeet", count],
      lossTurns: ["lossTurns", count],
      jarCost: ["jarCost", count],
      jarStoneGp: ["jarStoneGp", count],
      greatSouledTimes: ["greatSouledTimes", count],
    }),
  }),
});

/**
 * Rows of a grid: `{[key]: {label, [field]}}` for every row that kept both its
 * printed label and its cell. Null when none did.
 */
export function assembleRows(grid, field) {
  const out = {};
  for (const [key, row] of Object.entries(grid ?? {})) {
    const label = text(row?.label);
    const cell = text(row?.[field]);
    if (label && cell) out[key] = { label, [field]: cell };
  }
  return Object.keys(out).length ? out : null;
}

/** The two proficiencies a throw to value a monster's parts can be made with, as the page names them. */
export function assembleAppraise(raw) {
  const list = names([raw?.first, raw?.second]);
  return list ? { proficiencies: list.map((n) => n.toLowerCase()) } : null;
}

/** One sentence-read record, each field on its own; null when no field read. */
export function assembleRecord(spec, raw) {
  const out = {};
  for (const [field, [key, kind]] of Object.entries(spec.fields)) {
    const v = kind(raw?.[key]);
    if (v != null) out[field] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** The engine tables from the raw ones, each present only when something read. */
export function assembleHarvestTables(raw = {}) {
  const engine = {};
  const put = (key, value) => {
    if (value) engine[key] = value;
  };
  put("parts", assembleRows(raw.harvestParts, "ruinedBy"));
  put("prerequisites", assembleRows(raw.harvestPrereq, "requires"));
  put("appraise", assembleAppraise(raw.valueIdentify));
  for (const [key, spec] of Object.entries(RECORDS)) put(key, assembleRecord(spec, raw[spec.raw]));
  return engine;
}

/** Assemble and register, or report nothing assembled. */
export async function applyHarvestImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(HARVEST_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assembleHarvestTables(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(assembledDoc(doc, engine, PRODUCES[HARVEST_DOC_ID]), { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled: Object.keys(engine) };
}
