// @ts-check
/**
 * The `spellcastingMod` rows of a carried item (`itemRun.rows`), as an actor's
 * own are read beside its abilities' (`typed-modifiers.mjs` `spellcastingRows`).
 * FOUNDRY-FREE.
 */
import { FLAG_ITEM_RUN, MODULE_ID } from "./constants.mjs";
import { cookbookId } from "./library.mjs";
import { isWorn } from "./item-model.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { ITEM_TYPE } from "./vocab.mjs";

/** The capability every item with a ceremonial bonus provides: one talisman's bonus counts for a throw (BTA p. 126), so two never add. */
const TALISMAN = "kw:gnostictalisman";

/** @typedef {{type: string, target?: string} & Record<string, unknown>} CastingRow */
/** @typedef {{item: Item.Implementation, spec: CastingRow, index: number, value: unknown, selections: string[], ref: {id: string | null, provides: string[]}, unverified: boolean, gear: true}} GearRow */

/**
 * The rows that work now: an item's while it is worn, and a talisman's bonus to
 * an invocation throw while it is carried.
 * @param {Item.Implementation} item
 * @returns {CastingRow[]}
 */
function workingRows(item) {
  const run = /** @type {Record<string, unknown> | undefined} */ (item.flags[MODULE_ID])?.[FLAG_ITEM_RUN];
  const rows = isRecord(run) && Array.isArray(run["rows"]) ? /** @type {CastingRow[]} */ (run["rows"]) : [];
  return rows.filter((row) => row.type === "spellcastingMod" && (row.target === "ceremony" || isWorn(item)));
}

/**
 * Every working row of an actor's items, as `spellcastingRows` lists them;
 * `valueOf` resolves a row's figure.
 * @param {{items?: Iterable<Item.Implementation>}} actor
 * @param {(item: Item.Implementation, spec: CastingRow) => unknown} valueOf
 * @returns {GearRow[]}
 */
export const gearCastingRows = ({ items = [] }, valueOf) =>
  [...items].filter((item) => item.type !== ITEM_TYPE.ability).flatMap((item) => workingRows(item).map((spec, index) => ({ item, spec, index, value: valueOf(item, spec), selections: [], ref: { id: cookbookId(item) || null, provides: spec.target === "ceremony" ? [TALISMAN] : [] }, unverified: false, gear: true })));
