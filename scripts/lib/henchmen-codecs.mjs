// @ts-check
/**
 * The codecs of the henchmen documents' engine tables as RollTables of the
 * rules compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. The documents are `wages`,
 * `followers`, `slavery`, `settlement`, `morale` and `throws`. The raw page
 * reads the followers tables are assembled from (`classGrid`, `troopTypesA`,
 * `troopTypesB`, `companionProse`) are not engine tables, have no codec and
 * stay in the setting.
 *
 * Shapes are those of `table-shapes.mjs`:
 * - one row of typed figures (`recordCodec`): the shares, the morale and
 *   command figures, the soldiers' and slaves' rules, the throws' two figures;
 *   a figure that is a map or a list (`signingBonus`'s tiers, `commonSlaves`'s
 *   pleasure cost) is a `json` column;
 * - a row per line (`rowListCodec`): the mercenary, officer and troop grids, the
 *   conscript shares, the training and slave-cost grids, the follower classes;
 *   a cell that is empty on the page is `null` and a row's boolean `crewed` is
 *   present only where the page marked it;
 * - a rolled band list (`bandListCodec`): the employer level rungs and the
 *   companion level. A table whose edges pass a thousand (the market class by
 *   families) is rows with `min` and `max` columns, since a result's range reads
 *   an edge from a thousand up as open;
 * - keyed rows (`recordsCodec`): the henchman wage by level;
 * - lists of text (`listsCodec`): the troops' common gear;
 * - an index with one rolled table per group (`troopTypeTables`), the group's
 *   heading its table's description.
 *
 * `fromDocs` returns what the binding assembled, so no reader changed its
 * parse. Where these tables are loaded, and what a pending one does, is
 * `docs/henchmen/DECISIONS.md`, "The henchmen tables are rules tables".
 */
import { registerCodec } from "./table-codecs.mjs";
import { isRecord } from "./sheet-rows.mjs";
import {
  bandListCodec,
  bandResults,
  col,
  dieOf,
  indexTable,
  listsCodec,
  readBands,
  readIndex,
  recordCodec,
  recordsCodec,
  rowListCodec,
  subName,
  tableData,
  tableName,
  topOf,
  uuidOf,
} from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").Column} Column */
/** @typedef {import("./table-codecs.mjs").CodecContext} CodecContext */
/** @typedef {import("./table-shapes.mjs").Band} Band */

/** The documents these codecs answer for. */
const WAGES_DOC = "wages";
const FOLLOWERS_DOC = "followers";
const SLAVERY_DOC = "slavery";
const SETTLEMENT_DOC = "settlement";
const MORALE_DOC = "morale";
const THROWS_DOC = "throws";

/** The tables of each document that have a codec, for a caller that loads them all. */
export const WAGES_TABLE_IDS = Object.freeze([
  "henchmanWageByLevel",
  "signingBonus",
  "mercenaryWages",
  "henchmanLimit",
  "employerLevelCap",
  "levelMorale",
  "officerMorale",
  "specialistMorale",
  "treasureShare",
  "xpShare",
  "commandCapacity",
  "baseLoyalty",
  "mercenaryOfficers",
  "humanTroops",
  "humanTroopsVeteran",
  "veteranShare",
  "eliteTroops",
  "eliteMarines",
  "commonGear",
  "manualOfArms",
  "conscriptShares",
  "conscriptPool",
  "troopTraining",
]);
export const FOLLOWERS_TABLE_IDS = Object.freeze(["arrivalLevel", "platoonSize", "followersByClass", "troopTypeTables", "companionLevel", "followerLoyalty"]);
export const SLAVERY_TABLE_IDS = Object.freeze(["commonSlaves", "slaveTroopCosts", "slaveLoyalty", "soldierRules"]);
export const SETTLEMENT_TABLE_IDS = Object.freeze(["marketClassByFamilies"]);
export const MORALE_TABLE_IDS = Object.freeze(["monsterMorale", "hirelingObedience", "hirelingObedienceText"]);
export const THROWS_TABLE_IDS = Object.freeze(["throwProse", "sizeStep"]);

/**
 * @param {string} docId
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (docId, tableId, codec) => {
  registerCodec(`${docId}.${tableId}`, codec);
};

/**
 * @param {...string} keys
 * @returns {Column[]}
 */
const numbers = (...keys) => keys.map((k) => col(k, "number"));

/**
 * @param {...string} keys
 * @returns {Column[]}
 */
const strings = (...keys) => keys.map((k) => col(k, "string"));

/**
 * @param {...string} keys
 * @returns {Column[]}
 */
const jsons = (...keys) => keys.map((k) => col(k, "json"));

/**
 * @param {string} docId
 * @param {string} tableId
 * @param {Column[]} columns
 */
const record = (docId, tableId, columns) => {
  reg(docId, tableId, recordCodec(tableId, { columns }));
};

/**
 * A row list whose empty cells are `null` in the data, a key the page marked on some rows only (`optional`) absent where it is not.
 * @param {string} tableId
 * @param {Column[]} columns
 * @param {{optional?: string[]}} [options]
 * @returns {TableCodec}
 */
function rowsCodec(tableId, columns, { optional = [] } = {}) {
  const rows = rowListCodec(tableId, { columns, nullBlank: true });
  if (!optional.length) return rows;
  return {
    ...rows,
    fromDocs(docs, read) {
      const out = rows.fromDocs(docs, read);
      if (!isRecord(out) || !Array.isArray(out["rows"])) return out;
      /** @type {unknown[]} */
      const held = out["rows"];
      return { ...out, rows: held.map((row) => (isRecord(row) ? Object.fromEntries(Object.entries(row).filter(([key, value]) => !(optional.includes(key) && value === null))) : row)) };
    },
  };
}

/**
 * A band list under `wrap`, each band's open end `null`.
 * @param {string} tableId
 * @param {string} wrap
 * @param {string[]} cols
 * @param {Column[]} columns
 * @returns {TableCodec}
 */
const bandsCodec = (tableId, wrap, cols, columns) => bandListCodec(tableId, { wrap, columns, band: { cols, nullOpen: true } });

/**
 * `troopTypeTables`: `{tables: {<group>: bands}, labels: {<group>: heading}}`,
 * an index that is not rolled and one rolled table per group on its own die,
 * the heading as the table's description. A group with no heading has no label.
 * @returns {TableCodec}
 */
function troopTypeTablesCodec() {
  const name = tableName("troopTypeTables");
  const band = { cols: ["type"], nullOpen: true };
  return {
    columns: strings("type"),
    rolled: true,
    /**
     * @param {unknown} table
     * @param {CodecContext} [ctx]
     */
    toDocs(table, ctx = {}) {
      const tables = isRecord(table) && isRecord(table["tables"]) ? table["tables"] : {};
      const labels = isRecord(table) && isRecord(table["labels"]) ? table["labels"] : {};
      const groups = Object.keys(tables);
      const subs = groups.map((key) => {
        const bands = /** @type {Band[]} */ (tables[key]);
        const heading = labels[key];
        return { subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(topOf(bands)), description: typeof heading === "string" ? heading : "", results: bandResults(bands, band) }) };
      });
      return [...subs, indexTable({ name, entries: groups.map((key) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
    },
    fromDocs(docs, read) {
      /** @type {Record<string, unknown>} */
      const tables = {};
      /** @type {Record<string, string>} */
      const labels = {};
      for (const { part, sub } of readIndex(docs)) {
        tables[part] = readBands(sub, read, band);
        const description = sub && "description" in sub && typeof sub.description === "string" ? sub.description : "";
        const label = read.text({ description });
        if (label) labels[part] = label;
      }
      return { tables, labels };
    },
  };
}

/* ------------------------- wages ------------------------- */

reg(WAGES_DOC, "henchmanWageByLevel", recordsCodec("henchmanWageByLevel", { columns: numbers("wage"), wrap: "byLevel", encode: (wage) => ({ wage }), decode: (cells) => cells["wage"] }));
record(WAGES_DOC, "signingBonus", jsons("proficient", "nonProficient"));
reg(WAGES_DOC, "mercenaryWages", rowsCodec("mercenaryWages", [...strings("type"), ...jsons("wages"), ...numbers("morale")]));
record(WAGES_DOC, "henchmanLimit", numbers("base"));
reg(WAGES_DOC, "employerLevelCap", bandsCodec("employerLevelCap", "rungs", ["cap", "perLevel"], numbers("cap", "perLevel")));
record(WAGES_DOC, "levelMorale", numbers("fromLevel", "fromBonus", "reachLevel", "reachBonus"));
record(WAGES_DOC, "officerMorale", numbers("modifier"));
record(WAGES_DOC, "specialistMorale", numbers("standard", "crew", "navigators"));
record(WAGES_DOC, "treasureShare", numbers("share"));
record(WAGES_DOC, "xpShare", numbers("share"));
record(WAGES_DOC, "commandCapacity", numbers("platoonInfantry", "platoonCavalry", "platoonLevel", "halfInfantry", "halfCavalry", "halfLevel", "squadInfantry", "squadCavalry", "squadLevel"));
record(WAGES_DOC, "baseLoyalty", numbers("mercenaryOfficers"));
reg(WAGES_DOC, "mercenaryOfficers", rowsCodec("mercenaryOfficers", [...strings("title"), ...numbers("level", "moraleModifier", "wage", "leadershipAbility", "strategicAbility"), ...strings("proficiencies")]));

/** A Human Troops row: the stat line, its mount's figures where mounted, and the marks that place it. */
const TROOP_COLUMNS = [
  ...strings("key"),
  ...numbers("ac", "acMount", "move"),
  ...strings("hd", "hdMount"),
  ...numbers("hp", "hpMount"),
  ...strings("attacks", "damage", "saveClass"),
  ...numbers("saveLevel", "morale", "battleRating", "wage"),
  ...strings("note", "type", "loadout"),
  col("veteran", "boolean"),
  col("mounted", "boolean"),
  col("crewed", "boolean"),
];
reg(WAGES_DOC, "humanTroops", rowsCodec("humanTroops", TROOP_COLUMNS, { optional: ["crewed"] }));
reg(WAGES_DOC, "humanTroopsVeteran", rowsCodec("humanTroopsVeteran", TROOP_COLUMNS, { optional: ["crewed"] }));
record(WAGES_DOC, "veteranShare", numbers("share"));
record(WAGES_DOC, "eliteTroops", numbers("wageExtra", "wageEvery", "wageMin"));
record(WAGES_DOC, "eliteMarines", numbers("share", "wageExtra"));
reg(WAGES_DOC, "commonGear", listsCodec("commonGear"));
record(WAGES_DOC, "manualOfArms", [...numbers("capacity", "lightRanks", "heavyRanks", "inspectTurns", "inspectPer", "inspectBonus", "inspectLasts"), ...strings("inspectUnit")]);

/** The races a conscript row prints a share for. */
const CONSCRIPT_RACES = ["human", "dwarf", "elf", "kobold", "goblin", "orc", "hobgoblin", "gnoll", "lizardman", "bugbear", "ogre"];
reg(WAGES_DOC, "conscriptShares", rowsCodec("conscriptShares", [...strings("type"), ...numbers(...CONSCRIPT_RACES)]));
record(WAGES_DOC, "conscriptPool", numbers("pool"));
reg(WAGES_DOC, "troopTraining", rowsCodec("troopTraining", [...strings("type"), ...numbers("timeValue"), ...strings("timeUnit", "marshal"), ...numbers("training", "equipment", "totalTroop", "totalUnit")]));

/* ------------------------- followers ------------------------- */

record(FOLLOWERS_DOC, "arrivalLevel", numbers("level"));
record(FOLLOWERS_DOC, "platoonSize", numbers("troops"));
reg(FOLLOWERS_DOC, "followersByClass", rowsCodec("followersByClass", [...strings("class", "stronghold"), ...numbers("value"), ...jsons("grants", "troopTables")]));
reg(FOLLOWERS_DOC, "troopTypeTables", troopTypeTablesCodec());
reg(FOLLOWERS_DOC, "companionLevel", bandsCodec("companionLevel", "rows", ["level"], numbers("level")));
record(FOLLOWERS_DOC, "followerLoyalty", jsons("fanatic"));

/* ------------------------- slavery, settlement ------------------------- */

record(SLAVERY_DOC, "commonSlaves", [
  ...numbers("laborerCost", "laborerUpkeep", "laborerLoyalty", "laborerConstructionSp", "laborersPerFamily"),
  ...numbers("domainMoralePct1", "domainMoralePenalty1", "domainMoralePct2", "domainMoralePenalty2", "domainMoralePct3", "domainMoralePenalty3"),
  ...numbers("householdCost", "householdUpkeep", "householdLoyalty"),
  ...jsons("pleasureCost"),
  ...numbers("pleasureUpkeep", "pleasureMorale"),
  ...numbers("professionalWageMult", "professionalLess", "professionalUpkeep", "professionalLoyalty"),
  ...jsons("hirelingDisplacement"),
]);
reg(SLAVERY_DOC, "slaveTroopCosts", rowsCodec("slaveTroopCosts", [...strings("type"), ...jsons("costs")]));
record(SLAVERY_DOC, "slaveLoyalty", numbers("enslavedAsAdult", "trainerBonus", "liberatedFanaticLoyalty", "liberatedUpkeep"));
record(SLAVERY_DOC, "soldierRules", [...jsons("mercenaryDisplacement"), ...numbers("upkeep", "ogreUpkeep", "indoctrinationYears", "indoctrinationUpkeep", "marshalWage", "marshalPer")]);
reg(SETTLEMENT_DOC, "marketClassByFamilies", rowsCodec("marketClassByFamilies", [...strings("label"), ...numbers("min", "max", "marketClass")]));

/* ------------------------- morale, throws ------------------------- */

/**
 * A figure and the page's own wording of its row.
 * @param {...string} keys
 * @returns {Column[]}
 */
const labelled = (...keys) => keys.flatMap((k) => [...numbers(k), ...strings(`${k}Label`)]);
record(MORALE_DOC, "monsterMorale", [
  ...jsons("bands"),
  ...labelled("hpLost1", "hpLost2", "outnumber1", "outnumber2", "groupLost1", "groupLost2", "noRetreat"),
]);
record(MORALE_DOC, "hirelingObedience", [
  ...jsons("bands"),
  ...labelled("company1", "company2", "company3", "company4", "customary", "casualties", "risk1", "risk2", "risk3", "risk4", "mercenary"),
  ...numbers("insistPenalty"),
]);
record(MORALE_DOC, "hirelingObedienceText", strings("refuses", "begrudging", "compliant"));
record(THROWS_DOC, "throwProse", numbers("autoFailMax", "autoSucceedMin"));
record(THROWS_DOC, "sizeStep", numbers("smaller", "larger"));
