// @ts-check
/**
 * The codecs of the markets documents' engine tables as RollTables of the rules
 * compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. The documents are `availability`,
 * `mercantile`, `demand` and `construction`. `economy` has no table anywhere:
 * nothing extracts one, so it has no codec. The page read
 * `demand.landRevenueProse` (a window of the page's own words that the demand
 * generator parses) is not an engine table, has no codec and stays in the
 * setting.
 *
 * Shapes are those of `table-shapes.mjs`:
 * - one row of typed figures (`recordCodec`): the prose figures, the market rules,
 *   the Bargaining swing, the arrival shares, the venture limits and price
 *   shifts, the negotiation and the tariff dice; a figure that is a list (the
 *   result bands of the assessment and the negotiation) is a `json` column;
 * - a row per line (`gridRowsCodec`): the availability, market characteristics,
 *   moorage, merchandise, construction-rate and range-of-trade grids, a row's
 *   six class cells one `json` column. A row the page held no line for
 *   (`__missing`) is a row with the `missing` column set and its key, so the
 *   gap stays visible; a blank cell reads absent, except where the extraction
 *   leaves a null (`nullKeys`);
 * - keyed rows (`recordsCodec`): the weekly search fee by market class.
 *
 * `fromDocs` returns what the extraction emitted, so no reader changed its
 * parse. Where these tables are loaded is `markets/rule-sets.mjs`, and what a
 * pending one does, `docs/markets/DECISIONS.md`, "The markets tables are rules tables".
 */
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, recordCodec, recordsCodec, rowListCodec } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").Column} Column */
/** @typedef {import("./table-codecs.mjs").CodecContext} CodecContext */

/** The documents these codecs answer for. */
const AVAILABILITY_DOC = "availability";
const MERCANTILE_DOC = "mercantile";
const DEMAND_DOC = "demand";
const CONSTRUCTION_DOC = "construction";

/** The tables of each document that have a codec, for a caller that loads them all. */
export const AVAILABILITY_TABLE_IDS = Object.freeze([
  "marketRulesProse",
  "bargainingProse",
  "equipmentAvailability",
  "searchFees",
  "arrivalProse",
  "specialistAvailability",
  "henchmanAvailability",
  "mercenaryAvailability",
]);
export const MERCANTILE_TABLE_IDS = Object.freeze([
  "impactProse",
  "assessmentProse",
  "priceShiftProse",
  "negotiationProse",
  "marketCharacteristics",
  "tariffProse",
  "moorageRates",
  "merchandiseTypes",
]);
export const DEMAND_TABLE_IDS = Object.freeze(["rangeOfTrade"]);
export const CONSTRUCTION_TABLE_IDS = Object.freeze(["wageAndConstructionRates"]);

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
 * @returns {Column[]} a `number` column each
 */
const numbers = (...keys) => keys.map((k) => col(k, "number"));

/**
 * @param {...string} keys
 * @returns {Column[]} a `string` column each
 */
const strings = (...keys) => keys.map((k) => col(k, "string"));

/**
 * @param {...string} keys
 * @returns {Column[]} a `boolean` column each
 */
const booleans = (...keys) => keys.map((k) => col(k, "boolean"));

/**
 * @param {...string} keys
 * @returns {Column[]} a `json` column each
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
 * The rows of a `{rows: [...]}` value, none where it holds no list.
 * @param {unknown} held
 * @returns {unknown[]}
 */
const rowsOf = (held) => {
  const rows = isRecord(held) ? held["rows"] : undefined;
  return Array.isArray(rows) ? rows : [];
};

/**
 * `{rows: [...]}`, a row per line in the page's order, each keyed by `keyField`.
 * A key the extraction left null is null in the data only where `nullKeys`
 * names it, and absent elsewhere; a missing line carries its key alone.
 * @param {string} tableId
 * @param {string} keyField
 * @param {Column[]} columns
 * @param {{nullKeys?: string[]}} [options]
 * @returns {TableCodec}
 */
function gridRowsCodec(tableId, keyField, columns, { nullKeys = [] } = {}) {
  const keys = new Set(columns.map((c) => c.key));
  const base = rowListCodec(tableId, { columns: [...columns, col("missing", "boolean")], nullBlank: true });
  return {
    ...base,
    /**
     * @param {unknown} table
     * @param {CodecContext} ctx
     */
    toDocs: (table, ctx) => base.toDocs({ rows: rowsOf(table).map((row) => (isRecord(row) && row["__missing"] ? { [keyField]: row[keyField], missing: true } : row)) }, ctx),
    fromDocs(docs, read) {
      return {
        rows: rowsOf(base.fromDocs(docs, read)).filter(isRecord).map(({ missing, ...cells }) => {
          if (missing) return { [keyField]: cells[keyField], __missing: true };
          return Object.fromEntries(Object.entries(cells).filter(([key, value]) => !(value === null && keys.has(key) && !nullKeys.includes(key))));
        }),
      };
    },
  };
}

/**
 * @param {string} docId
 * @param {string} tableId
 * @param {string} keyField
 * @param {Column[]} columns
 * @param {{nullKeys?: string[]}} [options]
 */
const grid = (docId, tableId, keyField, columns, options) => {
  reg(docId, tableId, gridRowsCodec(tableId, keyField, columns, options));
};

/**
 * A weekly search fee's row: the fee itself, the one figure of a market class.
 * @param {unknown} fee
 * @returns {Record<string, unknown>}
 */
const encodeFee = (fee) => ({ fee });

/* ------------------------- availability ------------------------- */

record(AVAILABILITY_DOC, "marketRulesProse", [
  ...numbers("crowdSize", "crowdMultiplier", "marketTotalMultiplier", "localHubShift", "regionalHubShift", "lostOnRoll"),
  ...strings("localHubWait", "regionalHubWait"),
]);
record(AVAILABILITY_DOC, "bargainingProse", numbers("buyPct", "sellPct", "rankBonus"));
record(AVAILABILITY_DOC, "arrivalProse", numbers("firstShare", "secondShare", "secondMin"));
reg(AVAILABILITY_DOC, "searchFees", recordsCodec("searchFees", { columns: strings("fee"), wrap: "byMarketClass", encode: encodeFee, decode: (cells) => cells["fee"] }));
grid(AVAILABILITY_DOC, "equipmentAvailability", "band", [...strings("band"), ...jsons("byMarketClass"), ...numbers("minCost", "maxCost")], { nullKeys: ["maxCost"] });
grid(AVAILABILITY_DOC, "specialistAvailability", "type", [...strings("type"), ...jsons("byMarketClass"), ...numbers("wage"), ...strings("wageUnit")], { nullKeys: ["wage"] });
grid(AVAILABILITY_DOC, "henchmanAvailability", "level", [...numbers("level"), ...jsons("byMarketClass"), ...numbers("wage")], { nullKeys: ["wage"] });
grid(AVAILABILITY_DOC, "mercenaryAvailability", "type", [...strings("type"), ...jsons("byMarketClass"), ...booleans("eitherOr", "desert")]);

/* ------------------------- construction ------------------------- */

grid(CONSTRUCTION_DOC, "wageAndConstructionRates", "worker", strings("worker", "ratePerMonth", "ratePerDay", "wagePerMonth"));

/* ------------------------- mercantile ------------------------- */

record(MERCANTILE_DOC, "impactProse", numbers("impactCap", "familyScaledClass", "familiesPerImpact"));
record(MERCANTILE_DOC, "assessmentProse", jsons("bands"));
record(MERCANTILE_DOC, "priceShiftProse", numbers("largeClassEdge", "largeClassShift", "smallClassEdge", "smallClassShift", "sowingShift", "harvestShift"));
record(MERCANTILE_DOC, "negotiationProse", [...numbers("commonCha", "commonRanks", "preciousCha", "preciousRanks", "extraRanks", "rankStep", "priceSteps"), ...jsons("bands")]);
grid(MERCANTILE_DOC, "marketCharacteristics", "marketClass", [...numbers("marketClass"), ...strings("baselineCargo", "toll", "tariff", "consignments", "passengers")]);
record(MERCANTILE_DOC, "tariffProse", strings("preciousDie", "commonDie"));
grid(MERCANTILE_DOC, "moorageRates", "kind", strings("kind", "berth", "anchor"));
grid(MERCANTILE_DOC, "merchandiseTypes", "type", [...strings("type"), ...jsons("byMarketClass"), ...strings("container"), ...numbers("pricePerStone", "priceStep"), ...strings("tier")]);

/* ------------------------- demand ------------------------- */

grid(DEMAND_DOC, "rangeOfTrade", "marketClass", [...numbers("marketClass"), ...strings("road", "water")]);
