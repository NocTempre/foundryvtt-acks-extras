// @ts-check
/**
 * The table figures an item-run card shows (`docs/lib/DECISIONS.md`, 2026-12-17):
 * the radius and modifier a reach names, the save it asks and what a failure
 * lasts. A figure reference names its table per item, so the poster loads the
 * tables its row names, resolves the row's figures once and writes them into the
 * message's own flags at the create; the card's draw reads that stamp and never a
 * table. A card posted without one draws what the row itself states.
 */
import { MODULE_ID } from "./constants.mjs";
import { itemRunRowsOf, reachFigures } from "./item-run-logic.mjs";
import { refTablesOf } from "./aura-reach-logic.mjs";
import { safeKey } from "./item-run-card-logic.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { storedFigure } from "./rules/instance-figure.mjs";
import { ensure } from "./tables.mjs";
import { numOrNull } from "./util.mjs";

/** The key under the module's flags a card's figures are stored at, beside the card's own state. */
export const CARD_FIGURES_FLAG = "itemRunCardFigures";

/** @typedef {{radius: number | null, modifier: number | null, save: string, lasts: number | null, lastsNamed: boolean}} CardFigures one row's figures as a card shows them; `save` is "" where the row asks none */

/** @typedef {{update: (data: object) => Promise<unknown>}} Updatable a message the stamp can be written to */

/** The table read of a card's draw: none, so a figure reference to a table resolves to nothing and a stated value to itself. */
const NO_TABLE = () => undefined;

/**
 * The row of an item a card names.
 * @param {unknown} item
 * @param {unknown} rowKey
 * @returns {unknown}
 */
const rowOf = (item, rowKey) => itemRunRowsOf(item).find((row) => isRecord(row) && row["key"] === rowKey);

/**
 * The key one row's figures are stored under: the item's uuid and the row's key, safe to write as a path.
 * @param {unknown} item
 * @param {unknown} rowKey
 * @returns {string}
 */
const keyOf = (item, rowKey) => safeKey(`${isRecord(item) ? String(item["uuid"]) : ""}|${String(rowKey)}`);

/**
 * A row's figures read through `read` (the registry's by default), each blank where the row names none.
 * @param {unknown} item
 * @param {unknown} rowKey
 * @param {(doc: string, table: string, row: string, figure: string) => unknown} [read]
 * @returns {CardFigures}
 */
function figuresOf(item, rowKey, read) {
  const row = rowOf(item, rowKey);
  const figures = reachFigures(row, read);
  const asked = isRecord(row) ? row["target"] : "";
  const target = typeof asked === "string" ? asked : "";
  return {
    radius: figures?.radius ?? null,
    modifier: figures?.modifier ?? null,
    save: figures?.save ?? target,
    lasts: figures?.lasts ?? null,
    lastsNamed: figures?.lastsNamed === true,
  };
}

/**
 * The stamp for the row a card names, `{<key>: figures}`, for the poster to put in the message's `flags[MODULE_ID]` beside the card. The tables the row's references name are loaded first, as a use loads them (`item-run.mjs`).
 * @param {unknown} item
 * @param {unknown} rowKey
 * @returns {Promise<Record<string, CardFigures>>}
 */
export async function cardFiguresStamp(item, rowKey) {
  await Promise.all([...refTablesOf(rowOf(item, rowKey))].map(([doc, tables]) => ensure(doc, [...tables])));
  return { [keyOf(item, rowKey)]: figuresOf(item, rowKey) };
}

/**
 * Whether a value is a message the stamp can be written to.
 * @param {unknown} value
 * @returns {value is Updatable}
 */
const isUpdatable = (value) => isRecord(value) && typeof value["update"] === "function";

/**
 * Stamp a row onto a card already posted, for a row that joins it later (an engaged card's entry), before the row is written.
 * @param {unknown} message
 * @param {unknown} item
 * @param {unknown} rowKey
 * @returns {Promise<void>}
 */
export async function stampRow(message, item, rowKey) {
  if (!isUpdatable(message)) return;
  const stamp = await cardFiguresStamp(item, rowKey);
  await message.update(Object.fromEntries(Object.entries(stamp).map(([key, figures]) => [`flags.${MODULE_ID}.${CARD_FIGURES_FLAG}.${key}`, figures])));
}

/**
 * The figures a message's stamp holds for a row, null where it holds none (a card posted before the stamp).
 * @param {unknown} message
 * @param {unknown} item
 * @param {unknown} rowKey
 * @returns {CardFigures | null}
 */
function stampedFigures(message, item, rowKey) {
  const stored = storedFigure(message, CARD_FIGURES_FLAG)?.[keyOf(item, rowKey)];
  if (!isRecord(stored)) return null;
  return {
    radius: numOrNull(stored["radius"]),
    modifier: numOrNull(stored["modifier"]),
    save: typeof stored["save"] === "string" ? stored["save"] : "",
    lasts: numOrNull(stored["lasts"]),
    lastsNamed: stored["lastsNamed"] === true,
  };
}

/**
 * The figures a card draws for a row: its stamp, else what the row itself states with no table read (a card posted before the stamp).
 * @param {unknown} message
 * @param {unknown} item the item's live row list is read for the row
 * @param {unknown} rowKey
 * @returns {CardFigures}
 */
export const drawnFigures = (message, item, rowKey) => stampedFigures(message, item, rowKey) ?? figuresOf(item, rowKey, NO_TABLE);
