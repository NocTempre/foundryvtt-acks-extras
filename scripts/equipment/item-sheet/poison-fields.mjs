// @ts-check
/**
 * The Poison and Special attack fields, which the item sheet's Details tab, the
 * ability sheet and the override board draw (`templates/equipment/item-sheet/poison.hbs`): the
 * view they show, and what their controls come back as.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { SAVE_KINDS, conditionLabel } from "../../lib/conditions.mjs";
import { DAMAGE_TYPES, ITEM_TYPE } from "../../lib/vocab.mjs";
import { makeLoc, numOrNull, unset } from "../../lib/util.mjs";
import { isRecord } from "../../lib/sheet-rows.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";
import { EFFECT_KINDS, LASTING_UNITS, NO_SAVE, ONSET_UNITS, PASSES, ROUTES, STRIKE_KINDS, STRIKE_TURNS, daysApplied, readPoison, readStrike, venomIn } from "../poison-logic.mjs";

/** @typedef {import("../poison-logic.mjs").Poison} Poison */
/** @typedef {import("../poison-logic.mjs").Span} Span */
/** @typedef {(key: string, data?: Record<string, unknown>) => string} Localize */
/** @typedef {{value: string, label: string, on: boolean}} Option */

/**
 * An effect's name in the picker of a poison or of a strike.
 * @param {string} kind
 * @param {boolean} strike
 * @param {Localize} t
 */
function kindLabel(kind, strike, t) {
  if (!kind || !strike) return t(`poison.effect.${kind || "none"}`);
  return ["damage", "regain", "dead"].includes(kind) ? t(`strike.effect.${kind}`) : conditionLabel(kind);
}

const loc = makeLoc(LANG);

/** The type of item each of which may carry a poison. */
const CARRIERS = Object.freeze([ITEM_TYPE.item, ITEM_TYPE.weapon]);

/**
 * The poison an item carries, or null.
 * @param {unknown} item
 * @returns {Poison|null}
 */
export function poisonOf(item) {
  const bearer = /** @type {{getFlag?: (scope: string, key: string) => unknown, flags?: Record<string, Record<string, unknown>>}|null|undefined} */ (item);
  return readPoison(bearer?.getFlag?.(MODULE_ID, "poison") ?? bearer?.flags?.[MODULE_ID]?.["poison"]);
}

/**
 * What an attack or ability forces, or null.
 * @param {unknown} item
 * @returns {Poison|null}
 */
export function strikeOf(item) {
  const bearer = /** @type {{getFlag?: (scope: string, key: string) => unknown, flags?: Record<string, Record<string, unknown>>}|null|undefined} */ (item);
  return readStrike(bearer?.getFlag?.(MODULE_ID, "strike") ?? bearer?.flags?.[MODULE_ID]?.["strike"]);
}

/**
 * The venom a creature's item carries: its poison, else the special attack that is one; null for neither.
 * @param {{type?: string, flags?: Record<string, {poison?: unknown}|undefined>}} item
 * @returns {object|null}
 */
export function venomOn(item) {
  const own = item.flags?.[MODULE_ID]?.poison;
  return isRecord(own) ? own : venomIn(strikeOf(item), item.type === ITEM_TYPE.weapon);
}

/**
 * What a strike's own fields show beside the common ones: its save, its damage's type, its two ticks and what brings it on.
 * @param {Poison|null} strike
 * @param {Localize} t
 */
function strikeOnly(strike, t) {
  /** @type {(value: string, label: string, chosen: string | undefined) => Option} */
  const option = (value, label, chosen) => ({ value, label, on: value === (chosen ?? "") });
  return {
    saves: [option("", t("strike.save.none"), strike?.save), option(NO_SAVE, t("strike.save.noSave"), strike?.save), ...SAVE_KINDS.map((key) => option(key, game.i18n.localize(`ACKS.saves.${key}.long`), strike?.save))],
    types: [option("", t("strike.type.none"), strike?.type), ...Object.entries(DAMAGE_TYPES).map(([key, { label }]) => option(key, label, strike?.type))],
    passes: ["", ...Object.keys(PASSES)].map((key) => option(key, t(`strike.pass.${key || "none"}`), strike?.pass)),
    sized: strike?.sized ?? false,
    from: strike?.from ?? "",
    turns: ["", ...STRIKE_TURNS].map((key) => option(key, t(`strike.when.${key || "hit"}`), strike?.when)),
    within: strike?.within ?? "",
    deepens: strike?.deepens ?? false,
    spares: strike?.spares ?? "",
    follows: strike?.follows ?? "",
    ticks: ["smaller", "blunt", "flings"].map((key) => ({ key, label: t(`strike.${key}`), hint: t(`strike.${key}Hint`), on: strike !== null && Reflect.get(strike, key) === true })),
    rest: strike?.rest?.time ?? "",
    restUnits: ["", ...LASTING_UNITS].map((unit) => option(unit, unit ? t(`poison.unit.${unit}`) : t("poison.unit.none"), strike?.rest?.unit)),
  };
}

/**
 * What the Poison fields show.
 * @param {Poison|null} poison
 * @param {Localize} t
 * @param {{offered?: boolean, days?: number|null, strike?: boolean}} [opts]  `strike` for the fields of a special attack
 */
export function poisonFieldsView(poison, t, { offered = true, days = null, strike = false } = {}) {
  /**
   * @param {readonly string[]} values
   * @param {string} chosen
   * @param {string} none
   * @returns {Option[]}
   */
  const units = (values, chosen, none) => ["", ...values].map((value) => ({ value, label: value ? t(`poison.unit.${value}`) : none, on: value === chosen }));
  /**
   * @param {import("../poison-logic.mjs").PoisonEffect|null} effect
   * @param {number} index
   */
  const row = (effect, index) => ({
    index,
    kinds: ["", ...(strike ? STRIKE_KINDS : EFFECT_KINDS)].map((value) => ({ value, label: kindLabel(value, strike, t), on: value === (effect?.kind ?? "") })),
    amount: effect?.amount ?? "",
    units: units(LASTING_UNITS, effect?.unit ?? "", t("poison.unit.none")),
    after: effect?.after?.time ?? "",
    afterUnits: units(ONSET_UNITS, effect?.after?.unit ?? "", t("poison.unit.together")),
  });
  return {
    offered,
    on: poison !== null,
    saveMod: poison?.saveMod ?? "",
    tip: [poison?.cite ?? "", t(strike ? "strike.cite" : "poison.cite")].find(Boolean),
    routes: ROUTES.filter((key) => !strike || key === "injury").map((key) => {
      const span = key === "ingestion" ? poison?.ingestion : poison?.injury;
      return { key, label: t(strike ? "strike.onset" : `poison.route.${key}`), time: span?.time ?? "", units: units(ONSET_UNITS, span?.unit ?? "", t("poison.unit.closed")) };
    }),
    effects: [...(poison?.effects ?? []), null].map(row),
    coated: poison !== null && poison.appliedAt !== null,
    days: days ?? "",
    strike: strike ? strikeOnly(poison, t) : null,
  };
}

/**
 * The Poison fields of an item sheet.
 * @param {{type?: string, parent?: unknown, getFlag?: (scope: string, key: string) => unknown}} item
 * @param {Localize} t
 * @param {number} now
 */
export function poisonView(item, t, now) {
  const poison = poisonOf(item);
  return {
    ...poisonFieldsView(poison, t, {
      offered: poison !== null || CARRIERS.some((type) => type === item.type),
      days: poison === null ? null : daysApplied(poison, now, secondsPerDay()),
    }),
    // Only a dose its bearer carries can go on another of the bearer's things.
    dose: item.type === ITEM_TYPE.item && Boolean(item.parent),
  };
}

/**
 * The Special attack fields of a weapon's or an ability's sheet.
 * @param {unknown} item
 */
export function strikeView(item) {
  const strike = strikeOf(item);
  const { type } = /** @type {{type?: string}} */ (item);
  return { ...poisonFieldsView(strike, loc, { strike: true, offered: strike !== null || type === ITEM_TYPE.weapon || type === ITEM_TYPE.ability }), judge: game.user.isGM, path: `flags.${MODULE_ID}.strike` };
}

/**
 * Give an item the fields of a special attack, or take them off.
 * @param {unknown} held
 */
export async function toggleStrike(held) {
  const item = /** @type {Item.Implementation} */ (held);
  if (strikeOf(item)) await item.unsetFlag(MODULE_ID, "strike");
  else await item.setFlag(MODULE_ID, "strike", { effects: [] });
}

/**
 * Fold a sheet's Special attack controls into the flag write, in place on the form's expanded `data`.
 * @param {unknown} data
 * @param {unknown} item
 */
export function foldStrikeForm(data, item) {
  const flags = /** @type {{flags?: Record<string, Record<string, unknown>>}} */ (data).flags?.[MODULE_ID];
  const typed = flags?.["strike"];
  if (!flags || !isRecord(typed)) return;
  const held = strikeOf(item);
  // A form sent as the fields were taken off carries nothing back.
  flags["strike"] = held ? readStrike({ ...held, ...typed }) : unset();
}

/**
 * Put a blank poison on an item, or take the one it carries off.
 * @param {Item.Implementation} item
 */
export async function togglePoison(item) {
  if (poisonOf(item)) await item.unsetFlag(MODULE_ID, "poison");
  else await item.setFlag(MODULE_ID, "poison", { effects: [] });
}

/**
 * Fold the sheet's Poison controls into the flag write, in place on the form's
 * expanded `data`. What no control shows keeps its stored value, and the day a
 * coat was put on moves only where its count of days was changed.
 * @param {{flags?: Record<string, Record<string, unknown>>}} data
 * @param {unknown} stored
 * @param {number} now
 */
export function foldPoisonForm(data, stored, now) {
  const flags = data.flags?.[MODULE_ID];
  const typed = flags?.["poison"];
  if (!flags || !isRecord(typed)) return data;
  const held = readPoison(stored);
  // A form sent as the poison was taken off carries nothing back.
  if (!held) {
    flags["poison"] = unset();
    return data;
  }
  const next = readPoison({ ...held, ...typed });
  const day = secondsPerDay();
  const days = numOrNull(typed["days"]);
  if (next && held.appliedAt !== null && days !== null && days >= 0 && days !== daysApplied(held, now, day)) next.appliedAt = now - days * day;
  flags["poison"] = next;
  return data;
}
