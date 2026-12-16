/**
 * Display formatting for the item sheet — pure, Foundry-free.
 *
 * The count, percentage and modifier badges on the sheet read through
 * here so the title band, the contents list and the price ledger cannot
 * disagree about how a number looks.
 */

import { DASH } from "../../lib/figure-text.mjs";
import { signed as frameSigned } from "../../lib/frame-model.mjs";

/** The sheet's one "nothing here" mark (lib's `DASH`); weight and gold print through `lib/figure-text.mjs`. */
export { DASH };

/** A count, thousands-separated: `1,000`. A dash for none, or for no number at all. */
export function countLabel(count) {
  const n = Number(count);
  if (count === null || count === undefined || count === "" || !Number.isFinite(n) || n <= 0) return DASH;
  const [whole, frac] = String(Math.round(n * 100) / 100).split(".", 2);
  return `${whole.replaceAll(/\B(?=(\d{3})+(?!\d))/g, ",")}${frac ? `.${frac}` : ""}`;
}

/** A signed modifier with a real minus sign: `+1`, `−2`, `+0`. */
export function signed(n) {
  return frameSigned(Number(n) || 0);
}

/** A whole percentage, clamped to 0–100. */
export function pctLabel(ratio) {
  const r = Number(ratio);
  if (!Number.isFinite(r)) return "0%";
  return `${Math.round(Math.min(1, Math.max(0, r)) * 100)}%`;
}

/** The first letter of a name, for the initial tiles. */
export function initialOf(name) {
  return String(name ?? "").trim().charAt(0).toUpperCase() || "?";
}
