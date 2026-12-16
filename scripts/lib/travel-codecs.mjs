// @ts-check
/**
 * The codecs of the travel group's engine tables as RollTables of the rules
 * compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. The documents are `travel`,
 * `cityTravel`, `formation`, `foraging`, `searching`, `delveEncounters`,
 * `survival` and `flight`. The raw page reads these tables are assembled from
 * (`*Prose`, `*Grid`, `*Raw` and the like) are not engine tables, have no
 * codec and stay in the setting; `voyages` and `weather` are another slice's.
 *
 * A table here is one of five shapes, each one the table's own data back:
 * - a bare figure (`figureCodec`): one row, the figure in `value`;
 * - a keyed map of figures (`scalarCodec`): a row per key, the figure in `value`;
 * - a keyed map of anything else (`jsonMapCodec`): a row per key, the
 *   structure under it a `json` column (a string value is a `text` column), so
 *   a record, a nested map or a list under a key reads back as the binding
 *   assembled it;
 * - a list (`jsonListCodec`): a row per entry by ordinal, the entry as a map's;
 *   the search ladder is typed rows (`ladderCodec`).
 * A table's shape is never interpreted beyond that: a key or an entry the
 * binding did not emit is never added.
 *
 * `fromDocs` returns what the binding assembled, so no reader changed its
 * parse. Where these tables are loaded, and what a pending one does, is
 * `docs/lib/DECISIONS.md`, "R4: the formation's eight documents refuse a read no entry loaded".
 */
import { registerCodec } from "./table-codecs.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { col, recordCodec, recordsCodec, rowListCodec, scalarCodec } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */

/** The documents these codecs answer for. */
export const TRAVEL_DOC_ID = "travel";
export const CITY_TRAVEL_DOC_ID = "cityTravel";
export const FORMATION_DOC_ID = "formation";
export const FORAGING_DOC_ID = "foraging";
export const SEARCHING_DOC_ID = "searching";
export const DELVE_ENCOUNTER_DOC_ID = "delveEncounters";
export const SURVIVAL_DOC_ID = "survival";
export const FLIGHT_DOC_ID = "flight";

/**
 * One row holding one figure; the table data is the bare figure.
 * @param {string} tableId
 * @param {"string" | "number"} type
 * @returns {TableCodec}
 */
function figureCodec(tableId, type) {
  const row = recordCodec(tableId, { columns: [col("value", type)] });
  return {
    ...row,
    /** @param {unknown} figure */
    toDocs: (figure, ctx) => row.toDocs({ value: figure }, ctx),
    fromDocs(docs, read) {
      const cells = row.fromDocs(docs, read);
      return (isRecord(cells) ? cells["value"] : undefined) ?? null;
    },
  };
}

/** The columns of an entry that is anything JSON holds: a figure, a record or a list under `value`, a bare string under `text` (a `json` column never holds a bare string). */
const ENTRY_COLUMNS = [col("value", "json"), col("text", "string")];

/**
 * The cells of one entry.
 * @param {unknown} entry
 * @returns {Record<string, unknown>}
 */
const entryRow = (entry) => (typeof entry === "string" ? { text: entry } : { value: entry });

/**
 * The entry a row's cells hold.
 * @param {Record<string, unknown>} cells
 * @returns {unknown}
 */
const entryOf = (cells) => cells["text"] ?? cells["value"];

/**
 * A keyed map whose values are anything JSON holds: a row per key, the value in `value` or, as a string, in `text`.
 * @param {string} tableId
 * @returns {TableCodec}
 */
const jsonMapCodec = (tableId) => recordsCodec(tableId, { columns: ENTRY_COLUMNS, encode: entryRow, decode: entryOf });

/**
 * The rows list a row-list codec read back.
 * @param {unknown} read
 * @returns {unknown[]}
 */
function rowsOf(read) {
  const rows = isRecord(read) ? read["rows"] : undefined;
  return Array.isArray(rows) ? rows : [];
}

/**
 * A list of anything JSON holds: a row per entry in order, the entry in `value` or, as a string, in `text`.
 * @param {string} tableId
 * @returns {TableCodec}
 */
function jsonListCodec(tableId) {
  const rows = rowListCodec(tableId, { columns: ENTRY_COLUMNS });
  return {
    ...rows,
    /** @param {unknown} list */
    toDocs: (list, ctx) => rows.toDocs({ rows: (Array.isArray(list) ? list : []).map(entryRow) }, ctx),
    fromDocs: (docs, read) => rowsOf(rows.fromDocs(docs, read)).map((cells) => entryOf(isRecord(cells) ? cells : {})),
  };
}

/**
 * The search ladder: a row per rung, its distance edges and the target.
 * @param {string} tableId
 * @returns {TableCodec}
 */
function ladderCodec(tableId) {
  const rows = rowListCodec(tableId, { columns: [col("min", "number"), col("max", "number"), col("target", "number")], nullBlank: true });
  return {
    ...rows,
    /** @param {unknown} list */
    toDocs: (list, ctx) => rows.toDocs({ rows: Array.isArray(list) ? list : [] }, ctx),
    fromDocs: (docs, read) => rowsOf(rows.fromDocs(docs, read)),
  };
}

/** The tables of each document that have a codec, by the shape of their data. */
const SHAPES = Object.freeze({
  [TRAVEL_DOC_ID]: { numberMaps: ["terrainMultipliers", "gettingLost", "draftEquivalents", "navigationBonus", "expedition"], jsonMaps: ["roads", "encounterFrequency"] },
  [CITY_TRAVEL_DOC_ID]: {
    numbers: ["encounterAfterDark"],
    numberMaps: ["encounterIntent"],
    stringMaps: ["dice"],
    jsonMaps: ["paces", "navigation", "encounters", "districtTravel", "gateTolls", "smuggling", "straggling"],
  },
  [FORMATION_DOC_ID]: {
    numbers: [
      "restInterval",
      "carriedBodyStone",
      "carriedGearShare",
      "swimSpeedShare",
      "sinkFeetPerStone",
      "breathRounds",
      "marchFrontageFeet",
      "wideFrontageFeet",
      "rankIntervalFeet",
      "searchReachFeet",
      "poleSearchReachFeet",
      "poleLeadFeet",
      "trapTriggerOn",
      "trapbreakHastyBotch",
      "trapbreakMethodicalBotch",
      "trapbreakMethodicalBonus",
      "trapbreakReachFeet",
      "crudeFindRemoveBonus",
      "crudeAttackPenalty",
      "crudeSaveBonus",
      "contortionismBonus",
      "chokepointFeet",
      "escapeFeet",
      "escapePenaltyStep",
      "squeezeBotchBand",
      "bashStrengthFactor",
      "bashPairBonus",
      "bashCrowbarBonus",
      "bashSizeBonus",
      "bashSizePenalty",
      "bashSpikePenalty",
      "doorSpikeMax",
      "bashBotchBand",
      "bashReboundDamage",
      "grappleSlipBand",
      "rappelSecureRounds",
      "traverseSecureRounds",
      "traverseTightenRounds",
      "traverseLoadPerRope",
      "belayDangerBand",
      "belayDangerMargin",
    ],
    strings: ["trapTriggerDie", "pitSpikeCount", "pitSpikeDie"],
    numberMaps: ["grappleCounterweightAc"],
    jsonMaps: ["jumping", "fall", "spelunking", "spelunkingOutcomes", "climbPaceRates", "crawlPaceRates", "balancePaceRates"],
    jsonLists: ["swimWaterPenaltySteps", "climbPacePenalties", "crawlPacePenalties", "balancePacePenalties", "doors", "grappleRangePenalties"],
  },
  [FORAGING_DOC_ID]: {
    numbers: ["partyGroupSize", "survivalBonus", "huntTarget", "dogTarget", "dogHelpPerDog", "dogHelpCap"],
    numberMaps: ["huntTerritory"],
    jsonMaps: ["targets", "yields", "forageTerrain", "forageTerritory"],
    jsonLists: ["efficientGrazers", "barrenTerrains"],
  },
  [SEARCHING_DOC_ID]: {
    numbers: ["specificTarget", "aerialTurnsPerThrow", "canopyPenalty", "movingQuarry", "trackingBonus", "turnsPerThrow", "surveyTarget", "surveyPerSearch", "surveyMisread"],
    jsonLists: ["canopyTerrains"],
    ladders: ["targets"],
  },
  [DELVE_ENCOUNTER_DOC_ID]: { numbers: ["every", "target", "levelRate"], strings: ["die", "distance"] },
  [SURVIVAL_DOC_ID]: { numberMaps: ["food", "simplified", "fatigue", "sleep"], stringMaps: ["healing"], jsonMaps: ["water", "exposure", "heat"] },
  [FLIGHT_DOC_ID]: { numbers: ["aloftFactor", "windFactor"], numberMaps: ["loadFactors"] },
});

/** The tables of each document that have a codec, for a caller that loads them all. */
export const TRAVEL_TABLE_IDS = Object.freeze(Object.values(SHAPES[TRAVEL_DOC_ID]).flat());
export const CITY_TRAVEL_TABLE_IDS = Object.freeze(Object.values(SHAPES[CITY_TRAVEL_DOC_ID]).flat());
export const FORMATION_TABLE_IDS = Object.freeze(Object.values(SHAPES[FORMATION_DOC_ID]).flat());
export const FORAGING_TABLE_IDS = Object.freeze(Object.values(SHAPES[FORAGING_DOC_ID]).flat());
export const SEARCHING_TABLE_IDS = Object.freeze(Object.values(SHAPES[SEARCHING_DOC_ID]).flat());
export const DELVE_ENCOUNTER_TABLE_IDS = Object.freeze(Object.values(SHAPES[DELVE_ENCOUNTER_DOC_ID]).flat());
export const SURVIVAL_TABLE_IDS = Object.freeze(Object.values(SHAPES[SURVIVAL_DOC_ID]).flat());
export const FLIGHT_TABLE_IDS = Object.freeze(Object.values(SHAPES[FLIGHT_DOC_ID]).flat());

/**
 * The codec each shape names, built from a table id.
 * @type {Readonly<Record<string, (tableId: string) => TableCodec>>}
 */
const BUILDERS = Object.freeze({
  numbers: (id) => figureCodec(id, "number"),
  strings: (id) => figureCodec(id, "string"),
  numberMaps: (id) => scalarCodec(id, "number"),
  stringMaps: (id) => scalarCodec(id, "string"),
  jsonMaps: jsonMapCodec,
  jsonLists: jsonListCodec,
  ladders: ladderCodec,
});

for (const [docId, shapes] of Object.entries(SHAPES)) {
  for (const [shape, tableIds] of Object.entries(shapes)) {
    const build = BUILDERS[shape];
    if (!build) continue;
    for (const tableId of tableIds) registerCodec(`${docId}.${tableId}`, build(tableId));
  }
}
