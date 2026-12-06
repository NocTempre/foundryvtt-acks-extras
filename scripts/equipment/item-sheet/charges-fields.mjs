/**
 * The item sheet's Charges fields: how many charges a plain item has left and
 * the most it holds, the system's own `system.charges {value, max}`. Only the
 * system's plain item carries them (`chargesView` is null on every other type).
 *
 * `chargesView` shapes what the Details tab shows; whether a seat is shown it at
 * all is the view model's (`hideMagic`), the same line that hides an item's other
 * particulars until it is identified. `foldChargesForm` turns the form's
 * controls into whole numbers for the write.
 */
import { ITEM_TYPE } from "../../lib/vocab.mjs";

/** The two fields the Charges fieldset writes, under `system.charges`. */
const FIELDS = Object.freeze(["value", "max"]);

/** A figure the sheet shows: a number, never below none. */
const figure = (n) => Math.max(0, Number(n) || 0);

/**
 * What the Charges fieldset shows for an item, or null for a type with no
 * charge fields.
 * @param {object} item an Item document
 * @param {(key: string, data?: object) => string} t formats an ACKS-EQUIPMENT key
 * @returns {{left: number, of: number, tip: string, judgeTip: string}|null} `judgeTip` is
 *   the fieldset's tooltip for a Judge looking at a magical item
 */
export function chargesView(item, t) {
  if (item?.type !== ITEM_TYPE.item) return null;
  const charges = item.system?.charges ?? {};
  return {
    left: figure(charges.value),
    of: figure(charges.max),
    tip: t("itemSheet.charges.hint"),
    judgeTip: t("itemSheet.charges.judgeHint"),
  };
}

/**
 * Fold the Charges form's values into whole numbers, in place on the form's
 * expanded `data`. A control absent from the form (a seat the fieldset is not
 * drawn to, or a disabled one) is not a clear: the stored figure carries. A
 * control left blank or not a number writes nothing, so a stored figure is never
 * replaced by none or by a non-number.
 * @param {object} data the form's expanded data
 * @returns {object} `data`
 */
export function foldChargesForm(data) {
  const charges = data?.system?.charges;
  if (!charges || typeof charges !== "object") return data;
  for (const key of FIELDS) {
    if (!(key in charges)) continue;
    const typed = charges[key];
    const n = typed === "" || typed === null ? NaN : Number(typed);
    if (Number.isFinite(n)) charges[key] = Math.max(0, Math.round(n));
    else delete charges[key];
  }
  if (!Object.keys(charges).length) delete data.system.charges;
  return data;
}
