// @ts-check
/**
 * The codecs of the `encounters` document's engine tables as RollTables of the rules compendium
 * (`table-codecs.mjs`), registered when this file is imported, before `init`.
 * Pure: no Foundry import. A page read (`*Raw`, `*Prose`, `monsterNotesProse`)
 * is not an engine table and stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - a grid (`territory`, `rarity`, `civilized`, each `monsters.<terrain>`,
 *   `terrainSubTables`): an index that is not rolled, one document result per
 *   column, and one rolled band table per column. The die is the set's
 *   furthest band over every column, or the column's own where the set's
 *   columns are separate tables (`ownDie`);
 * - lists (`terrainEncounters`): one rolled table per list, a result per entry;
 * - keyed rows (`distance`, the modifiers, the by-terrain figures): one table,
 *   not rolled, a row per key with its figures in typed columns;
 * - `evasion` and `visibility`: an index or a main table with band and keyed
 *   sub-tables, none rolled;
 * - `monsterStandIns`: one row per (terrain, label); the label is the page's
 *   own folded words, so it sits in the `nameKey` column and the row's part is
 *   a hash of the pair.
 *
 * `fromDocs` returns the JSON `formation/encounters.mjs` and
 * `formation/creature-link.mjs` read. A creature name or list entry is the
 * result's `description`; a key the engine branches on is a `choice` column.
 * Where this is stored and why is `docs/lib/DECISIONS.md`, "Encounter, rarity
 * and people tables are RollTables".
 */
import { MONSTER_RAW_KEYS } from "../importer/encounters-binding.mjs";
import { hash36 } from "../importer/printed-name.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import {
  assertUniqueParts,
  bandResults,
  bySub,
  col,
  dieOf,
  gridCodec,
  humanize,
  indexTable,
  keyedResults,
  listsCodec,
  mainOf,
  readBands,
  readCols,
  readIndex,
  recordsCodec,
  resultData,
  scalarCodec,
  stampedIn,
  subName,
  tableData,
  tableName,
  topOf,
  uuidOf,
} from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").CodecDoc} CodecDoc */
/** @typedef {import("./table-codecs.mjs").CodecContext} CodecContext */
/** @typedef {import("./table-shapes.mjs").Band} Band */
/** @typedef {import("./table-shapes.mjs").BandSpec} BandSpec */
/** @typedef {import("./table-shapes.mjs").Row} Row */
/** @typedef {import("./table-shapes.mjs").ResultOut} ResultOut */

const ENCOUNTERS_DOC = "encounters";

/**
 * The bands a table member holds, or null where it holds no list.
 * @param {unknown} held
 * @returns {Band[] | null}
 */
function bandsOf(held) {
  if (!Array.isArray(held)) return null;
  /** @type {unknown[]} */
  const list = held;
  return /** @type {Band[]} */ (list);
}

/**
 * A record of a table's JSON, or an empty one where the member is no record.
 * @param {unknown} held
 * @returns {Record<string, unknown>}
 */
const recordIn = (held) => (isRecord(held) ? held : {});

/** The outcomes a territory throw lands on: the keys of `ENCOUNTER_OUTCOMES` in `formation/encounters.mjs`. */
export const OUTCOME_KEYS = Object.freeze(["columnShift", "none", "civilized", "monster", "dangerousTerrain", "valuableTerrain", "uniqueTerrain"]);

/** The four monster rarities: `RARITIES` in `formation/encounters.mjs`. */
export const MONSTER_RARITY_KEYS = Object.freeze(["common", "uncommon", "rare", "veryRare"]);

/** The kinds a lair throw may become: the substitution table's `kind`, read by `formation/encounters.mjs`. */
export const LAIR_KINDS = Object.freeze(["lair", "valuable", "dangerous", "unique"]);

/** The terrains a monster grid is filed under: the values of `MONSTER_RAW_KEYS`. */
export const MONSTER_TERRAINS = Object.freeze(Object.values(MONSTER_RAW_KEYS));

/* ------------------------- evasion and visibility ------------------------- */

/** @type {BandSpec} */
const EVASION_BAND = { cols: ["target"], nullOpen: true };

/**
 * `evasion`: a table per terrain of the party's size bands and the target each sets, none rolled, under an index.
 * @type {TableCodec}
 */
const evasionCodec = {
  columns: [col("target", "integer")],
  rolled: false,
  /**
   * @param {unknown} table
   * @param {CodecContext} [ctx]
   */
  toDocs(table, ctx = {}) {
    const name = tableName("evasion");
    const lists = Object.entries(recordIn(table)).flatMap(([key, held]) => {
      const bands = bandsOf(held);
      return bands ? [{ key, bands }] : [];
    });
    const subs = lists.map(({ key, bands }) => ({ subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(topOf(bands)), results: bandResults(bands, EVASION_BAND) }) }));
    return [...subs, indexTable({ name, entries: lists.map(({ key }) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const { part, sub } of readIndex(docs)) out[part] = readBands(sub, read, EVASION_BAND);
    return out;
  },
};

/** The `visibility` keys held as band and as keyed sub-tables; every other key is a figure of the main table. */
const VISIBILITY_BANDS = Object.freeze(["formationScale"]);
const VISIBILITY_KEYED = Object.freeze(["headCounts"]);
/** @type {BandSpec} */
const VISIBILITY_BAND = { cols: ["pct"], nullOpen: true };

/**
 * Whether a table member is a single figure, not a list or a record.
 * @param {unknown} v
 * @returns {boolean}
 */
const isFigure = (v) => !Array.isArray(v) && !(v && typeof v === "object");

/** @type {TableCodec} */
const visibilityCodec = {
  columns: [col("value", "number"), col("pct", "integer")],
  rolled: false,
  /** @param {unknown} table */
  toDocs(table) {
    const name = tableName("visibility");
    const held = recordIn(table);
    const figures = Object.entries(held).filter(([, v]) => isFigure(v)).map(([key, value]) => ({ key, row: { value } }));
    /** @type {CodecDoc[]} */
    const out = [{ subKey: null, data: tableData({ name, formula: dieOf(figures.length), results: keyedResults(figures) }) }];
    for (const key of VISIBILITY_BANDS) {
      const bands = bandsOf(held[key]);
      if (bands) out.push({ subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(topOf(bands)), results: bandResults(bands, VISIBILITY_BAND) }) });
    }
    for (const key of VISIBILITY_KEYED) {
      const v = held[key];
      if (!isRecord(v)) continue;
      const entries = Object.entries(v).map(([k, value]) => ({ key: k, row: { value } }));
      out.push({ subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(entries.length), results: keyedResults(entries) }) });
    }
    return out;
  },
  fromDocs(docs, read) {
    const subs = bySub(docs);
    const main = subs.get(null);
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const { part, result } of stampedIn(main)) out[part] = read.cell(main, result, "value");
    for (const key of VISIBILITY_BANDS) if (subs.has(key)) out[key] = readBands(subs.get(key), read, VISIBILITY_BAND);
    for (const key of VISIBILITY_KEYED) {
      const doc = subs.get(key);
      if (!doc) continue;
      out[key] = Object.fromEntries(stampedIn(doc).map(({ part, result }) => [part, read.cell(doc, result, "value")]));
    }
    return out;
  },
};

/* ------------------------- single-table shapes ------------------------- */

/**
 * A band's field as the words of its row.
 * @param {Band} band
 * @param {string} field
 * @returns {string}
 */
const wordsOf = (band, field) => humanize(band?.[field]);

/**
 * `lairSubstitution`: a rolled band list, the kind a lair throw becomes.
 * @type {BandSpec}
 */
const LAIR_BAND = { text: (b) => wordsOf(b, "kind"), cols: ["kind"] };
/** @type {TableCodec} */
const lairSubstitutionCodec = {
  columns: [col("kind", "choice", [...LAIR_KINDS])],
  rolled: true,
  /** @param {unknown} table */
  toDocs(table) {
    const bands = bandsOf(table) ?? [];
    return [{ subKey: null, data: tableData({ name: tableName("lairSubstitution"), formula: dieOf(topOf(bands)), results: bandResults(bands, LAIR_BAND) }) }];
  },
  fromDocs: (docs, read) => readBands(mainOf(docs), read, LAIR_BAND),
};

/**
 * `lesserTerrainShare`: a bare integer, one row whose part is `value`.
 * @type {TableCodec}
 */
const lesserTerrainShareCodec = {
  columns: [col("value", "integer")],
  rolled: false,
  /** @param {unknown} table */
  toDocs: (table) => [{ subKey: null, data: tableData({ name: tableName("lesserTerrainShare"), formula: dieOf(1), results: keyedResults([{ key: "value", row: { value: table } }]) }) }],
  fromDocs(docs, read) {
    const main = mainOf(docs);
    const row = stampedIn(main).find(({ part }) => part === "value");
    return row ? read.cell(main, row.result, "value") : null;
  },
};

/** `monsterStandIns`: one row per (terrain, label), the label in `nameKey` and the row's part a hash of the pair. */
const STAND_IN_FIELDS = ["as", "die", "elsewhere"];
/** @type {TableCodec} */
const monsterStandInsCodec = {
  columns: [col("terrain", "choice", [...MONSTER_TERRAINS]), col("nameKey", "string"), col("as", "string"), col("die", "integer"), col("elsewhere", "boolean")],
  rolled: false,
  /** @param {unknown} table */
  toDocs(table) {
    /** @type {ResultOut[]} */
    const results = [];
    let at = 0;
    for (const [terrain, labels] of Object.entries(recordIn(table))) {
      for (const [nameKey, stand] of Object.entries(recordIn(labels))) {
        at += 1;
        const fields = recordIn(stand);
        results.push(resultData({ part: hash36(`${terrain}|${nameKey}`), range: [at, at], row: { terrain, nameKey, ...Object.fromEntries(STAND_IN_FIELDS.map((f) => [f, fields[f]])) } }));
      }
    }
    assertUniqueParts("encounters.monsterStandIns", results);
    return [{ subKey: null, data: tableData({ name: tableName("monsterStandIns"), formula: dieOf(results.length), results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    /** @type {Record<string, Record<string, Row>>} */
    const out = {};
    for (const { result } of stampedIn(main)) {
      const terrain = read.cell(main, result, "terrain");
      const nameKey = read.cell(main, result, "nameKey");
      if (typeof terrain !== "string" || typeof nameKey !== "string") continue;
      (out[terrain] ??= {})[nameKey] = readCols(main, result, read, STAND_IN_FIELDS);
    }
    return out;
  },
};

/* ------------------------- registration ------------------------- */

/**
 * Register one encounters table's codec.
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (tableId, codec) => {
  registerCodec(`${ENCOUNTERS_DOC}.${tableId}`, codec);
};

reg("territory", gridCodec("territory", { band: { text: (b) => wordsOf(b, "outcome"), cols: ["outcome"] }, columns: [col("outcome", "choice", [...OUTCOME_KEYS])] }));
reg("rarity", gridCodec("rarity", { band: { text: (b) => wordsOf(b, "rarity"), cols: ["rarity"] }, columns: [col("rarity", "choice", [...MONSTER_RARITY_KEYS])] }));
/** @type {BandSpec} */
const NAMED = {
  text: (b) => {
    const name = b?.["name"];
    return typeof name === "string" ? name : "";
  },
  textKey: "name",
};
reg("civilized", gridCodec("civilized", { band: NAMED }));
for (const terrain of MONSTER_TERRAINS) reg(`monsters.${terrain}`, gridCodec(`monsters.${terrain}`, { band: NAMED }));
reg("terrainSubTables", gridCodec("terrainSubTables", { band: NAMED, ownDie: true }));
reg("terrainEncounters", listsCodec("terrainEncounters"));
reg("distance", recordsCodec("distance", { columns: [col("dice", "string"), col("mult", "integer"), col("avg", "integer")] }));
reg("evasion", evasionCodec);
reg("visibility", visibilityCodec);
reg("evasionModifiers", scalarCodec("evasionModifiers", "integer"));
reg("ruinModifier", scalarCodec("ruinModifier", "integer"));
reg("treasureByTerrain", scalarCodec("treasureByTerrain", "string"));
reg("lairsPerHex", scalarCodec("lairsPerHex", "string"));
reg("settledLairShare", scalarCodec("settledLairShare", "number"));
reg("lairSubstitution", lairSubstitutionCodec);
reg("lesserTerrainShare", lesserTerrainShareCodec);
reg("monsterStandIns", monsterStandInsCodec);
