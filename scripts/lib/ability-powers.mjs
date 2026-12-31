// @ts-check
/**
 * The powers an ability states.
 */
import { MODULE_ID } from "./constants.mjs";
import { useKey } from "./magic-vocab.mjs";
import { roundSeconds, SECONDS_PER_HOUR, turnSeconds } from "./time-unit.mjs";
import { averageMonthDays, daysPerWeek, secondsPerDay } from "./world-time.mjs";

/** @typedef {import("../magic/item-power.mjs").Flagged} Flagged */
/** @typedef {import("../magic/item-power.mjs").ItemPower} ItemPower */
/** @typedef {import("../magic/item-power.mjs").Span} Span */
/** @typedef {import("../magic/item-power.mjs").SpellRow} SpellRow */

/** What a use takes: nothing, some of the item's charges, one of the item itself, or the power, which is gone once used. */
export const POWER_SPEND = Object.freeze({ none: "", charges: "charges", item: "item", power: "power" });

/** How a power is brought about: an action, as the spell itself is cast, a round declared as a spell is, a turn, an attack that hits, in place of a cleave (TT 55), or for as long as the item is worn. */
export const POWER_ACTIVATION = Object.freeze({ action: "", spell: "spell", round: "round", turn: "turn", attack: "attack", cleave: "cleave", worn: "worn" });

/** The spans a limit counts its uses in, each with its length in world seconds. */
export const LIMIT_SPANS = Object.freeze({
  round: roundSeconds,
  turn: turnSeconds,
  hour: () => SECONDS_PER_HOUR,
  day: () => secondsPerDay(),
  week: () => daysPerWeek() * secondsPerDay(),
  month: () => Math.round((averageMonthDays() ?? 0) * secondsPerDay()),
});

/** The keys of the spans, in the order a select lists them. */
export const LIMIT_PERIODS = Object.freeze(Object.keys(LIMIT_SPANS));

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
export const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A positive whole number, else null.
 * @param {unknown} v
 * @returns {number|null}
 */
export function count(v) {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * @param {unknown} v
 * @returns {string}
 */
const text = (v) => (typeof v === "string" ? v.trim() : "");

/**
 * A stored member that is one of `words`, else blank.
 * @param {unknown} v
 * @param {readonly string[]} words
 * @returns {string}
 */
const oneOf = (v, words) => words.find((word) => word === text(v)) ?? "";

/**
 * A count of a period as stored.
 * @param {unknown} raw
 * @returns {Span}
 */
function readSpan(raw) {
  const span = isObject(raw) ? raw : {};
  return { count: count(span["count"]), per: oneOf(span["per"], LIMIT_PERIODS) };
}

/**
 * One stored power read whole; an unknown word reads as blank.
 * @param {unknown} raw
 * @param {number} index
 * @returns {ItemPower}
 */
export function readPower(raw, index) {
  const p = isObject(raw) ? raw : {};
  const cap = isObject(p["cap"]) ? p["cap"] : {};
  return {
    key: text(p["key"]) || `p${index + 1}`,
    name: text(p["name"]),
    spell: text(p["spell"]),
    mode: p["mode"] === "reversed" ? "reversed" : "normal",
    casterLevel: count(p["casterLevel"]),
    invocationLevel: count(p["invocationLevel"]),
    maker: text(p["maker"]),
    bonus: Math.trunc(Number(p["bonus"])) || 0,
    saveAs: text(p["saveAs"]),
    spend: oneOf(p["spend"], Object.values(POWER_SPEND)),
    cost: count(p["cost"]) ?? 1,
    limit: { ...readSpan(p["limit"]), cooldown: readSpan(isObject(p["limit"]) ? p["limit"]["cooldown"] : null) },
    activation: oneOf(p["activation"], Object.values(POWER_ACTIVATION)),
    list: p["list"] === true,
    cap: { dice: text(cap["dice"]), unit: text(cap["unit"]) },
    extras: isObject(p["extras"]) ? p["extras"] : {},
    origin: text(p["origin"]),
    ability: false,
  };
}

/** @type {Record<string, string|undefined>} The times a `spellLike` row's `castingTime` states for a spell-like ability; blank is the spell's own time, cast and declared as the spell. */
const TIME_ACTIVATION = { action: POWER_ACTIVATION.action, round: POWER_ACTIVATION.round, turn: POWER_ACTIVATION.turn };

/**
 * The spells an ability casts (JJ p. 307): one power for each `spellLike` row that names a spell's document, under the key its uses are counted by.
 * @param {Flagged|null|undefined} item
 * @returns {ItemPower[]}
 */
export function abilityPowers(item) {
  const extras = item?.flags?.[MODULE_ID]?.["extras"];
  const rows = /** @type {SpellRow[]} */ (isObject(extras) ? [...(/** @type {Iterable<SpellRow>|undefined} */ (extras["effects"]) ?? [])] : []);
  return rows.flatMap((row) => {
    const spell = text(row.spellRef?.cookbookId) || text(row.spellRef?.uuid);
    if (row.type !== "spellLike" || !spell) return [];
    const activation = TIME_ACTIVATION[text(row.castingTime)] ?? POWER_ACTIVATION.spell;
    return [{ ...readPower({ key: useKey(row), spell, mode: row.reversed === true ? "reversed" : "normal", activation }, 0), ability: true }];
  });
}
