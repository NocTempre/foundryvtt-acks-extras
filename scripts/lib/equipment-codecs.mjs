// @ts-check
/**
 * The codecs of the `equipment` document's engine tables as RollTables of the
 * rules compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read that is not an engine
 * table (`shieldVariantsRaw`, the shield grid's cell text) has no codec and
 * stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - the sentence reads (`weaponFinesse`, `unarmedStrike`, `nonProficientUse`,
 *   `zeroLevelAttackThrow`, `dualWeaponStyle`, `heavyHelm`, `itemLoss`, the
 *   maneuver tables, `scavengedCaps`, the spell book figures, `weaponSwitch`):
 *   one row of typed figures (`recordCodec`), the table JSON the record itself.
 *   A figure the page did not yield is absent. A list is a `json` column, a
 *   die a `string`, a stone or gold figure a `number`, a count an `integer`;
 * - `itemLossMaterials`: a row per damage type, `part` its key, the material
 *   words a `json` column. A row the read marked missing (`__missing`) is a row
 *   with the `missing` column set and nothing else, so the gap stays visible;
 * - the four scavenged grids: one rolled table each, a result per band of the
 *   d20, `part` the row's key (`b0` and on), the band the result's range, the
 *   category its words and `effect` and `value` string columns. A row the read
 *   marked missing is a result with the `missing` column set and no band;
 * - `shieldVariants`: a row per form, `part` the form key, each profile field a
 *   column. A field that is false is stored false (`spec: false` and a `defend`
 *   answer of no are not the same as unread); `defend` is the two columns
 *   `defendHand` and `defendFront`.
 *
 * `fromDocs` returns the JSON the equipment feature's readers parse. Where this
 * is stored and why is `docs/equipment/DECISIONS.md`, "The equipment tables are
 * rules-compendium tables, and the shield's weight is stored on the loadout".
 */
import { SHIELD_VARIANTS_DOC_ID } from "../importer/transforms/shield-variants.mjs";
import { rangeFor, rangeOf, registerCodec } from "./table-codecs.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { ACCESS_COSTS } from "./vocab.mjs";
import {
  MISSING_COLUMN,
  assertUniqueParts,
  col,
  dieOf,
  isMissingResult,
  mainOf,
  missingResult,
  readCols,
  recordCodec,
  recordsCodec,
  resultData,
  stampedIn,
  tableData,
  tableName,
  topOf,
} from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */

/** @typedef {[string, "string" | "integer" | "number" | "boolean" | "choice" | "json"]} Figure a figure's key and its column type */

/** The document id of the equipment tables. */
export const EQUIPMENT_DOC_ID = SHIELD_VARIANTS_DOC_ID;

/**
 * The figures of the keys, all of one column type.
 * @param {string[]} keys
 * @param {Figure[1]} type
 * @returns {Figure[]}
 */
const figuresOf = (keys, type) => keys.map((key) => [key, type]);

/**
 * The sentence-read tables, each with the figures it holds.
 * @type {Readonly<Record<string, Figure[]>>}
 */
const FIGURES = Object.freeze({
  weaponFinesse: [["sizes", "json"]],
  unarmedStrike: [["damage", "string"]],
  nonProficientUse: [["zeroLevelPenalty", "integer"]],
  zeroLevelAttackThrow: [["attackThrow", "integer"]],
  dualWeaponStyle: [["attack", "integer"]],
  heavyHelm: [["surprise", "integer"], ["listening", "integer"], ["mortalWounds", "integer"]],
  itemLoss: figuresOf(["threshold", "step", "clothingStones", "lightMax", "heavyMin", "acPerStone"], "integer"),
  maneuverDisarm: [["disarm", "integer"], ["twoHandedSave", "integer"]],
  maneuverPenalties: figuresOf(["forceBack", "incapacitate", "knockDown", "overrun", "sunderShaft", "sunder", "wrestling"], "integer"),
  combatTrickery: [["reduction", "integer"], ["saveMod", "integer"], ["noSaveReduction", "integer"]],
  maneuverQualities: figuresOf(["entangling", "flexible", "incapacitating"], "integer"),
  hookedWeapon: [["reduction", "integer"], ["saveMod", "integer"]],
  scavengedCaps: [["penalty", "integer"]],
  spellBookPages: [["pages", "integer"]],
  spellBookBlank: [["value", "number"]],
  spellBookScribing: [["perLevel", "number"]],
  weaponSwitch: figuresOf(["sheatheDraw", "sheathe", "drop", "pickUp", "readyShield"], "choice"),
});

/** The four scavenged condition grids. */
const SCAVENGED_TABLES = Object.freeze(["scavengedPiercingSlashing", "scavengedBludgeoning", "scavengedArmorEquipment", "scavengedVesselsVehicles"]);

/** The tables of the document that have a codec, for a caller that loads them all. */
export const EQUIPMENT_TABLE_IDS = Object.freeze([...Object.keys(FIGURES), "itemLossMaterials", ...SCAVENGED_TABLES, "shieldVariants"]);

/**
 * The column of a figure.
 * @param {Figure} figure
 * @returns {import("./table-codecs.mjs").Column}
 */
const columnOf = ([key, type]) => col(key, type, type === "choice" ? Object.keys(ACCESS_COSTS) : undefined);

/**
 * A band edge as a number, or null where the row holds none.
 * @param {unknown} edge
 * @returns {number | null}
 */
const edgeOf = (edge) => (typeof edge === "number" ? edge : null);

/**
 * A row's category as the words of its result.
 * @param {unknown} category
 * @returns {string | number}
 */
const wordsOf = (category) => (typeof category === "string" || typeof category === "number" ? category : "");

/**
 * One scavenged grid: a rolled band table, a result per row of the d20, keyed by the row's own key.
 * @param {string} tableId
 * @returns {TableCodec}
 */
function scavengedCodec(tableId) {
  const name = tableName(tableId);
  const columns = [col("effect", "string"), col("value", "string"), MISSING_COLUMN];
  return {
    columns,
    rolled: true,
    toDocs(table) {
      /** @type {[string, Record<string, unknown>][]} */
      const entries = [];
      for (const [key, row] of Object.entries(isRecord(table) ? table : {})) {
        if (isRecord(row)) entries.push([key, row]);
      }
      const rows = entries.filter(([, row]) => !row["__missing"]);
      const results = entries.map(([key, row]) => (row["__missing"] ? missingResult(key) : resultData({ part: key, text: wordsOf(row["category"]), range: rangeFor(edgeOf(row["min"]), edgeOf(row["max"])), row: { effect: row["effect"], value: row["value"] } })));
      assertUniqueParts(`${EQUIPMENT_DOC_ID}.${tableId}`, results);
      return [{ subKey: null, data: tableData({ name, formula: dieOf(topOf(rows.map(([, row]) => ({ min: edgeOf(row["min"]), max: edgeOf(row["max"]) })))), results }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const { part, result } of stampedIn(main)) {
        if (isMissingResult(main, result, read)) {
          out[part] = { __missing: true };
          continue;
        }
        const { min, max } = rangeOf(result);
        const category = read.text(result);
        out[part] = { ...(category ? { category } : {}), ...readCols(main, result, read, ["effect", "value"]), ...(min !== null ? { min } : {}), ...(max !== null ? { max } : {}) };
      }
      return out;
    },
  };
}

/**
 * What a materials row decodes to: the missing mark, the words, or nothing.
 * @param {Record<string, unknown>} cells
 * @returns {Record<string, unknown>}
 */
function materialsOf(cells) {
  if (cells["missing"]) return { __missing: true };
  return cells["materials"] === undefined ? {} : { materials: cells["materials"] };
}

/** The material words of each damage type: keyed rows, a missing row marked. */
const MATERIALS = recordsCodec("itemLossMaterials", {
  columns: [col("materials", "json"), col("missing", "boolean")],
  encode(record) {
    const held = isRecord(record) ? record : {};
    return held["__missing"] ? { missing: true } : { materials: held["materials"] };
  },
  decode: materialsOf,
});

const PROFILE_COLUMNS = Object.freeze([
  col("handAC", "integer"),
  col("enc", "number"),
  col("encItem", "boolean"),
  col("spec", "boolean"),
  col("specOnly", "boolean"),
  col("mountEnc", "number"),
  col("noMount", "boolean"),
  col("noBack", "boolean"),
  col("frontAC", "integer"),
  col("frontEnc", "number"),
  col("defendHand", "boolean"),
  col("defendFront", "boolean"),
]);

/** The shield form profiles: keyed rows, `defend` flattened into its two positions. */
const SHIELD_VARIANTS = recordsCodec("shieldVariants", {
  columns: [...PROFILE_COLUMNS],
  encode(record) {
    /** @type {Record<string, unknown>} */
    const held = isRecord(record) ? record : {};
    const { defend, ...rest } = held;
    return { ...rest, defendHand: isRecord(defend) ? defend["hand"] : undefined, defendFront: isRecord(defend) ? defend["front"] : undefined };
  },
  decode: ({ defendHand, defendFront, ...rest }) => ({
    ...rest,
    ...(defendHand !== undefined || defendFront !== undefined ? { defend: { ...(defendHand !== undefined ? { hand: defendHand } : {}), ...(defendFront !== undefined ? { front: defendFront } : {}) } } : {}),
  }),
});

/**
 * Registers a codec under the equipment document.
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (tableId, codec) => {
  registerCodec(`${EQUIPMENT_DOC_ID}.${tableId}`, codec);
};

for (const [tableId, figures] of Object.entries(FIGURES)) reg(tableId, recordCodec(tableId, { columns: figures.map(columnOf) }));
reg("itemLossMaterials", MATERIALS);
for (const tableId of SCAVENGED_TABLES) reg(tableId, scavengedCodec(tableId));
reg("shieldVariants", SHIELD_VARIANTS);
