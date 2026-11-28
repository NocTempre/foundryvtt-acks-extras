/**
 * The item sheet's Weather field: whether the item keeps the cold out.
 *
 * `weatherView` shapes what the Details tab shows from the ONE shelter reader
 * (`shelterOf`), so the sheet and the camp read an item the same way;
 * `foldWeatherForm` turns the select's string into the flag write. The flag is
 * `flags["acks-extras"].shelter`: true, false, or absent for "as it reads".
 * See docs/equipment/MODEL.md, "Weather fields".
 */
import { MODULE_ID } from "../constants.mjs";
import { unset } from "../../lib/util.mjs";
import { SHELTER_WORDS, shelterOf } from "../../formation/shelter.mjs";

/** The select's values, in the order drawn: unset, true, false. */
const CHOICES = Object.freeze([["", "reads"], ["true", "yes"], ["false", "no"]]);

/**
 * What the Weather fieldset shows for an item.
 *
 * `t` formats an ACKS-EQUIPMENT key. The fieldset is offered on items of type
 * `item` and `armor` only.
 *
 * @param {object} item an Item document
 * @param {(key: string, data?: object) => string} t
 * @returns {{offered: boolean, options: {value: string, label: string, on: boolean}[],
 *   tip: string, readsAs: string}}
 */
export function weatherView(item, t) {
  const reading = shelterOf(item);
  const held = reading?.source === "hand" ? String(reading.kind === "shelter") : "";

  let readsAs = t("itemSheet.weather.readsNot");
  if (reading?.kind === "shelter") {
    readsAs = reading.source === "name" ? t("itemSheet.weather.readsName", { word: reading.word }) : t("itemSheet.weather.readsHand");
  } else if (reading?.source === "hand") readsAs = t("itemSheet.weather.readsNotHand");

  return {
    offered: reading !== null,
    options: CHOICES.map(([value, key]) => ({ value, label: t(`itemSheet.weather.choice.${key}`), on: value === held })),
    tip: t("itemSheet.weather.tip", { words: SHELTER_WORDS.join(", ") }),
    readsAs,
  };
}

/**
 * Fold the Weather select into the flag write, in place on the form's expanded
 * `data`.
 *
 * The select posts a string: "true" and "false" are written as booleans. Blank
 * is "as it reads": a stored declaration is removed, and where none is stored
 * nothing is written. A form without the select (a disabled one posts nothing)
 * is left alone.
 *
 * @param {object} data the form's expanded data
 * @param {boolean|null|undefined} stored the item's stored `shelter` flag
 * @returns {object} `data`
 */
export function foldWeatherForm(data, stored) {
  const flags = data?.flags?.[MODULE_ID];
  if (!flags || typeof flags !== "object" || !("shelter" in flags)) return data;
  const typed = flags.shelter;
  if (typed === true || typed === "true") flags.shelter = true;
  else if (typed === false || typed === "false") flags.shelter = false;
  else if (stored === true || stored === false) flags.shelter = unset();
  else delete flags.shelter;
  return data;
}
