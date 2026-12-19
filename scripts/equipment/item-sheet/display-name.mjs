// @ts-check
/**
 * The item sheet's Shown as field: the name an item's owner gives it.
 */
import { FLAG_DISPLAY_NAME, MODULE_ID } from "../../lib/constants.mjs";
import { getPath } from "../../lib/dotted-path.mjs";
import { ownNameOf } from "../../lib/item-model.mjs";
import { unset } from "../../lib/util.mjs";

/**
 * Fold a blank Shown as into the flag write, in place on the form's expanded
 * `data`: a stored name is removed, and where none is stored nothing is
 * written, so the row still stacks with one never named.
 * @param {object} data
 * @param {Item.Stored} item
 */
export function foldDisplayName(data, item) {
  const flags = getPath(data, `flags.${MODULE_ID}`);
  if (typeof flags !== "object" || flags === null) return;
  const typed = /** @type {unknown} */ (Reflect.get(flags, FLAG_DISPLAY_NAME));
  if (typeof typed !== "string" || typed.trim()) return;
  if (ownNameOf(item)) Reflect.set(flags, FLAG_DISPLAY_NAME, unset());
  else Reflect.deleteProperty(flags, FLAG_DISPLAY_NAME);
}
