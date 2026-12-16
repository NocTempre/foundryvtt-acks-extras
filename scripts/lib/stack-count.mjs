// @ts-check
/* global game */
/**
 * What a list row prints for its count: the face it draws, and the tooltip that
 * names where the figure is read from. A plain count shows as `×N` above one,
 * and always for coin (an empty purse reads as empty); it is shown on any row
 * that has one, whether or not the surface offers a count control there
 * (`offersCount`, which is a different question). A surface that asks for the
 * fill (`{fill: true}`) draws a row whose item a fill source counts
 * (`stack-fill.mjs`) as what is left of its bundles, `left/of`, with a tooltip
 * naming where each figure came from; every other surface keeps `×N`.
 */
import { isCurrency, stackCountOf } from "./item-model.mjs";
import { countKey } from "./util.mjs";
import { blindTo, fillOf, unsizedOf } from "./stack-fill.mjs";

/** @typedef {NonNullable<ReturnType<typeof fillOf>>} FilledRow a fill with the source that counts it */

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/** The scale a figure is rounded at to print two decimals. */
const SHOWN_SCALE = 100;

/** The scale a shortfall is rounded at to drop floating-point dust. */
const SHORT_SCALE = 1e9;

/**
 * A figure as a row prints it: at most two decimals, no trailing zeros.
 * @param {unknown} n
 * @returns {string}
 */
export const shown = (n) => String(Math.round(Number(n) * SHOWN_SCALE) / SHOWN_SCALE);

/**
 * What one bundle is called, by the source that counts it; a source with no entry is named by its unit.
 * @type {Readonly<Record<string, string>>}
 */
const NOUNS = Object.freeze({ ammunition: "bundle", food: "unit", water: "vessel" });

/** @type {Readonly<Record<string, string>>} */
const UNIT_NOUNS = Object.freeze({ count: "bundle", days: "unit" });

/**
 * The text a fill draws in place of `×N`: `left/of`, with ` d` after days.
 * @param {FilledRow} fill
 * @returns {string}
 */
function fillFace(fill) {
  return game.i18n.format(`ACKS-LIB.stack.face.${fill.unit}`, { left: shown(fill.left), of: shown(fill.of) });
}

/**
 * The tooltip of a fill: what is left of what the bundles hold, what a bundle
 * holds and where that size came from, and what is missing from full.
 * @param {FilledRow} fill
 * @returns {string}
 */
function fillTip(fill) {
  const { unit, left, of, per, bundles, from, cite, source } = fill;
  const parts = [game.i18n.format(`ACKS-LIB.stack.leftOf.${unit}`, { left: shown(left), of: shown(of) })];
  if (unit === "count" || unit === "days") {
    const noun = game.i18n.localize(countKey(`ACKS-LIB.stack.noun.${NOUNS[source] ?? UNIT_NOUNS[unit]}`, bundles));
    const holds = game.i18n.format(`ACKS-LIB.stack.holds.${unit}`, { n: String(bundles), noun, per: shown(per) });
    const named = from === "import" && cite
      ? game.i18n.format("ACKS-LIB.stack.from.importCite", { cite })
      : game.i18n.localize(`ACKS-LIB.stack.from.${from}`);
    parts.push(`${holds}, ${named}`);
  }
  // Only the Judge's seat is drawn a blind fill (`countView`), so the tip says what the players are not told.
  if (fill.blind) parts.push(game.i18n.localize("ACKS-LIB.stack.blindTip"));
  const short = Math.round((of - left) * SHORT_SCALE) / SHORT_SCALE;
  if (short > 0 && unit === "count") {
    parts.push(bundles > 1
      ? game.i18n.format("ACKS-LIB.stack.short.lastHolds", { n: shown(left - per * (bundles - 1)) })
      : game.i18n.format("ACKS-LIB.stack.short.count", { n: shown(short) }));
  } else if (short > 0 && left > 0 && source === "food") {
    parts.push(game.i18n.format("ACKS-LIB.stack.short.eaten", { n: shown(short) }));
  }
  return parts.join(" · ");
}

/**
 * The count view of one row, plain item data or a document.
 * @param {object} item
 * @param {{fill?: boolean, isGM?: boolean}} [opts] `fill` for a surface that draws what is left of a counted stack and says why a provision with no size is not counted;
 *   `isGM` is the viewing seat, the current user's by default: a fill hidden from a seat that is not the Judge's (`blindTo`) draws as if no source counted the item
 * @returns {{qty: number|null, stack: boolean, countTip: string, face: string}} `qty` is the
 *   item's own Quantity (null where it carries none), `stack` whether a count
 *   is drawn, `face` the text drawn for it and `countTip` its provenance, both
 *   built at render and empty where nothing is drawn. With `fill`, a row a
 *   fill source counts always draws: `face` reads `left/of` and the tip names
 *   each figure's source; a provision with no size keeps the `×N` face and its
 *   tip says why its days are not counted.
 */
export function countView(item, { fill: wantsFill = false, isGM = Boolean(seatUser()?.isGM) } = {}) {
  const qty = stackCountOf(item);
  const read = wantsFill ? fillOf(item) : null;
  const fill = blindTo(read, { isGM }) ? null : read;
  if (fill) return { qty, stack: true, countTip: fillTip(fill), face: fillFace(fill) };
  const stack = isCurrency(item) || (qty ?? 1) > 1;
  if (!stack) return { qty, stack, countTip: "", face: "" };
  const unsized = wantsFill ? unsizedOf(item) : null;
  return { qty, stack, countTip: plainTip(String(qty ?? 0), unsized), face: `×${qty ?? 0}` };
}

/**
 * The tooltip of a plain count: the count, and where an unsized fill's size is printed when the row has one.
 * @param {string} n
 * @param {{cite: string} | null} unsized
 * @returns {string}
 */
function plainTip(n, unsized) {
  if (!unsized) return game.i18n.format("ACKS-LIB.stack.countTip", { n });
  if (unsized.cite) return game.i18n.format("ACKS-LIB.stack.unsizedTipCite", { n, cite: unsized.cite });
  return game.i18n.format("ACKS-LIB.stack.unsizedTip", { n });
}
