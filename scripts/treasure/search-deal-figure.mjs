// @ts-check
/**
 * The table figures the fight-over card's Deal block shows
 * (`docs/lib/DECISIONS.md`, 2026-12-17): each style's page and the arms columns
 * with their page. The poster loads the deal tables, reads these once and writes
 * them into the message's flags at the create; the block's draw reads that stamp
 * and never a table. The stamp holds every style and every column, so a press
 * that picks one needs no figure of its own; it restamps the card all the same,
 * through the message update it already makes. A card posted without a stamp
 * draws no page and no column until its first press.
 */
import { MODULE_ID } from "./constants.mjs";
import { armsSource } from "./deal.mjs";
import { styleCite } from "./hoard.mjs";
import { DEAL_STYLE } from "./pot-logic.mjs";
import { treasureSets } from "./rules.mjs";
import { storedFigure } from "../lib/rules/instance-figure.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { replaced } from "../lib/util.mjs";

/** The key under the module's flags a card's deal figures are stored at, beside the card's own record. */
const DEAL_FIGURES_FLAG = "dealFigures";

/** @typedef {{columns: Array<{key: string, label: string}>, cite: string | null}} ArmsFigures the arms column choices and their page */

/** @typedef {{styles: Record<string, string | null>, arms: ArmsFigures}} DealFigures each style's page, null while its table is not imported, and the arms field */

/**
 * The deal figures as the poster holds them: the tables loaded first, then each style's page and the arms field read.
 * @returns {Promise<DealFigures>}
 */
async function readDealFigures() {
  await treasureSets["deal"]?.load();
  return { styles: Object.fromEntries(DEAL_STYLE.map((style) => [style, styleCite(style)])), arms: armsSource() };
}

/**
 * The stamp the poster spreads into the message's `flags[MODULE_ID]` at the create.
 * @returns {Promise<Record<string, DealFigures>>} `{dealFigures: figures}`
 */
export async function dealFiguresStamp() {
  return { [DEAL_FIGURES_FLAG]: await readDealFigures() };
}

/**
 * The restamp a press adds to the message update it already makes: the figures read again where the poster's tables are in hand, written whole so a column the Judge removed goes. It heals a card posted before the stamp or while the tables were not in hand.
 * @returns {Promise<Record<string, unknown>>}
 */
export async function dealFiguresUpdate() {
  return { [`flags.${MODULE_ID}.${DEAL_FIGURES_FLAG}`]: replaced(await readDealFigures()) };
}

/**
 * The column entries a stamp holds, each a key and a label.
 * @param {unknown} value
 * @returns {Array<{key: string, label: string}>}
 */
const columnsOf = (value) =>
  (Array.isArray(value) ? value : []).flatMap((column) => (isRecord(column) && typeof column["key"] === "string" && typeof column["label"] === "string" ? [{ key: column["key"], label: column["label"] }] : []));

/**
 * What a card's block draws its table figures from: its stamp, else no page and no column (a card posted before the stamp). Reads no table.
 * @param {unknown} message
 * @returns {{styleCite: (style: string) => string | null, arms: ArmsFigures}}
 */
export function drawnDealFigures(message) {
  const stored = storedFigure(message, DEAL_FIGURES_FLAG);
  const styles = isRecord(stored?.["styles"]) ? stored["styles"] : {};
  const arms = isRecord(stored?.["arms"]) ? stored["arms"] : {};
  const cite = arms["cite"];
  return {
    styleCite: (style) => {
      const page = styles[style];
      return typeof page === "string" ? page : null;
    },
    arms: { columns: columnsOf(arms["columns"]), cite: typeof cite === "string" && cite ? cite : null },
  };
}
