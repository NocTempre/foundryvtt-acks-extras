// @ts-check
/**
 * The table figures the fight-over card's Deal block shows
 * (`docs/lib/DECISIONS.md`, 2026-12-17): each style's page and the arms columns
 * with their page. The poster loads the deal tables, reads these once and writes
 * them into the message's flags at the create; the block's draw reads that stamp
 * and never a table. The stamp holds every style and every column, so a press
 * that picks one changes what the card shows with no new stamp. A card posted
 * without one draws no page and no column.
 */
import { armsSource } from "./deal.mjs";
import { styleCite } from "./hoard.mjs";
import { DEAL_STYLE } from "./pot-logic.mjs";
import { treasureSets } from "./rules.mjs";
import { storedFigure } from "../lib/rules/instance-figure.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** The key under the module's flags a card's deal figures are stored at, beside the card's own record. */
const DEAL_FIGURES_FLAG = "dealFigures";

/** @typedef {{columns: Array<{key: string, label: string}>, cite: string | null}} ArmsFigures the arms column choices and their page */

/** @typedef {{styles: Record<string, string | null>, arms: ArmsFigures}} DealFigures each style's page, null while its table is not imported, and the arms field */

/**
 * The deal figures as the poster holds them: the tables loaded first, then each style's page and the arms field read.
 * @returns {Promise<Record<string, DealFigures>>} `{dealFigures: figures}`, for the poster to spread into the message's `flags[MODULE_ID]`
 */
export async function dealFiguresStamp() {
  await treasureSets["deal"]?.load();
  return { [DEAL_FIGURES_FLAG]: { styles: Object.fromEntries(DEAL_STYLE.map((style) => [style, styleCite(style)])), arms: armsSource() } };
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
