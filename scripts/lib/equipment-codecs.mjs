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
import { ACCESS_COSTS } from "./vocab.mjs";
import {
  MISSING_COLUMN, assertUniqueParts, col, dieOf, isMissingResult, mainOf, missingResult, readCols, recordCodec, recordsCodec, resultData, stampedIn, tableData, tableName, topOf,
} from "./table-shapes.mjs";

/** The document id of the equipment tables. */
export const EQUIPMENT_DOC_ID = SHIELD_VARIANTS_DOC_ID;

/** The sentence-read tables, each with the figures it holds as `[key, column type]`. */
const FIGURES = Object.freeze({
  weaponFinesse: [["sizes", "json"]],
  unarmedStrike: [["damage", "string"]],
  nonProficientUse: [["zeroLevelPenalty", "integer"]],
  zeroLevelAttackThrow: [["attackThrow", "integer"]],
  dualWeaponStyle: [["attack", "integer"]],
  heavyHelm: [["surprise", "integer"], ["listening", "integer"], ["mortalWounds", "integer"]],
  itemLoss: ["threshold", "step", "clothingStones", "lightMax", "heavyMin", "acPerStone"].map((key) => [key, "integer"]),
  maneuverDisarm: [["disarm", "integer"], ["twoHandedSave", "integer"]],
  maneuverPenalties: ["forceBack", "incapacitate", "knockDown", "overrun", "sunderShaft", "sunder", "wrestling"].map((key) => [key, "integer"]),
  combatTrickery: [["reduction", "integer"], ["saveMod", "integer"], ["noSaveReduction", "integer"]],
  maneuverQualities: ["entangling", "flexible", "incapacitating"].map((key) => [key, "integer"]),
  hookedWeapon: [["reduction", "integer"], ["saveMod", "integer"]],
  scavengedCaps: [["penalty", "integer"]],
  spellBookPages: [["pages", "integer"]],
  spellBookBlank: [["value", "number"]],
  spellBookScribing: [["perLevel", "number"]],
  weaponSwitch: ["sheatheDraw", "sheathe", "drop", "pickUp", "readyShield"].map((key) => [key, "choice"]),
});

/** The four scavenged condition grids. */
const SCAVENGED_TABLES = Object.freeze(["scavengedPiercingSlashing", "scavengedBludgeoning", "scavengedArmorEquipment", "scavengedVesselsVehicles"]);

/** The tables of the document that have a codec, for a caller that loads them all. */
export const EQUIPMENT_TABLE_IDS = Object.freeze([...Object.keys(FIGURES), "itemLossMaterials", ...SCAVENGED_TABLES, "shieldVariants"]);

const columnOf = ([key, type]) => col(key, type, type === "choice" ? Object.keys(ACCESS_COSTS) : undefined);

/** One scavenged grid: a rolled band table, a result per row of the d20, keyed by the row's own key. */
function scavengedCodec(tableId) {
  const name = tableName(tableId);
  const columns = [col("effect", "string"), col("value", "string"), MISSING_COLUMN];
  return {
    columns,
    rolled: true,
    toDocs(table) {
      const entries = Object.entries(table ?? {}).filter(([, row]) => row && typeof row === "object");
      const rows = entries.filter(([, row]) => !row.__missing);
      const results = entries.map(([key, row]) => (row.__missing ? missingResult(key) : resultData({ part: key, text: row.category ?? "", range: rangeFor(row.min, row.max), row: { effect: row.effect, value: row.value } })));
      assertUniqueParts(`${EQUIPMENT_DOC_ID}.${tableId}`, results);
      return [{ subKey: null, data: tableData({ name, formula: dieOf(topOf(rows.map(([, row]) => row))), results }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      const out = {};
      for (const { part, result } of stampedIn(main)) {
        if (isMissingResult(main, result, read)) { out[part] = { __missing: true }; continue; }
        const { min, max } = rangeOf(result);
        const category = read.text(result);
        out[part] = { ...(category ? { category } : {}), ...readCols(main, result, read, ["effect", "value"]), ...(min !== null ? { min } : {}), ...(max !== null ? { max } : {}) };
      }
      return out;
    },
  };
}

/** The material words of each damage type: keyed rows, a missing row marked. */
const MATERIALS = recordsCodec("itemLossMaterials", {
  columns: [col("materials", "json"), col("missing", "boolean")],
  encode: (record) => (record?.__missing ? { missing: true } : { materials: record?.materials }),
  decode: (cells) => (cells.missing ? { __missing: true } : cells.materials !== undefined ? { materials: cells.materials } : {}),
});

const PROFILE_COLUMNS = Object.freeze([
  col("handAC", "integer"), col("enc", "number"), col("encItem", "boolean"), col("spec", "boolean"), col("specOnly", "boolean"),
  col("mountEnc", "number"), col("noMount", "boolean"), col("noBack", "boolean"), col("frontAC", "integer"), col("frontEnc", "number"),
  col("defendHand", "boolean"), col("defendFront", "boolean"),
]);

/** The shield form profiles: keyed rows, `defend` flattened into its two positions. */
const SHIELD_VARIANTS = recordsCodec("shieldVariants", {
  columns: [...PROFILE_COLUMNS],
  encode: ({ defend, ...rest } = {}) => ({ ...rest, defendHand: defend?.hand, defendFront: defend?.front }),
  decode: ({ defendHand, defendFront, ...rest }) => ({
    ...rest,
    ...(defendHand !== undefined || defendFront !== undefined ? { defend: { ...(defendHand !== undefined ? { hand: defendHand } : {}), ...(defendFront !== undefined ? { front: defendFront } : {}) } } : {}),
  }),
});

const reg = (tableId, codec) => registerCodec(`${EQUIPMENT_DOC_ID}.${tableId}`, codec);

for (const [tableId, figures] of Object.entries(FIGURES)) reg(tableId, recordCodec(tableId, { columns: figures.map(columnOf) }));
reg("itemLossMaterials", MATERIALS);
for (const tableId of SCAVENGED_TABLES) reg(tableId, scavengedCodec(tableId));
reg("shieldVariants", SHIELD_VARIANTS);
