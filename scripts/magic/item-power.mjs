// @ts-check
/**
 * The powers of a magic item: what each casts, what a use spends and how often
 * it answers. The record is `flags["acks-extras"].magicItem = {powers, used,
 * ended}`:
 *
 * - `powers` is a list of `ItemPower`. `spell` is the importer id of the spell a
 *   power casts, blank for a power of its own; `extras` is a partial spell flag
 *   that stands over the spell's own (its duration, save, range, target or rows).
 * - `used` holds, by power key, the world times of the uses still counted, and
 *   `ended` the time its last effect ended, which a cooldown runs from.
 *
 * A limit is a number of uses in a period, a cooldown between uses, or both
 * (TT 56). Charges are the system's own (`equipment/charges-fill.mjs`) and a dose
 * is one off the item's quantity: neither is stored again here. FOUNDRY-FREE.
 */
import { MODULE_ID } from "./constants.mjs";
import { useKey } from "../lib/magic-vocab.mjs";
import { roundSeconds, SECONDS_PER_HOUR, turnSeconds } from "../lib/time-unit.mjs";
import { averageMonthDays, daysPerWeek, secondsPerDay } from "../lib/world-time.mjs";

/** Flag key under flags["acks-extras"] on an item holding its powers. */
export const FLAG_MAGIC_ITEM = "magicItem";

/** What a use takes: nothing, some of the item's charges, one of the item itself, or the power, which is gone once used. */
export const POWER_SPEND = Object.freeze({ none: "", charges: "charges", item: "item", power: "power" });

/** How a power is brought about: an action, as the spell itself is cast, a round declared as a spell is, a turn, an attack that hits, in place of a cleave (TT 55), or for as long as the item is worn. */
export const POWER_ACTIVATION = Object.freeze({ action: "", spell: "spell", round: "round", turn: "turn", attack: "attack", cleave: "cleave", worn: "worn" });

/** The spans a limit counts its uses in, each with its length in world seconds. */
const LIMIT_SPANS = Object.freeze({
  round: roundSeconds,
  turn: turnSeconds,
  hour: () => SECONDS_PER_HOUR,
  day: () => secondsPerDay(),
  week: () => daysPerWeek() * secondsPerDay(),
  month: () => Math.round((averageMonthDays() ?? 0) * secondsPerDay()),
});

/** The keys of the spans, in the order a select lists them. */
export const LIMIT_PERIODS = Object.freeze(Object.keys(LIMIT_SPANS));

/** @typedef {{count: number|null, per: string}} Span */

/**
 * One power as the module reads it.
 * @typedef {object} ItemPower
 * @property {string} key
 * @property {string} name
 * @property {string} spell
 * @property {"normal"|"reversed"} mode
 * @property {number|null} casterLevel  a level set by hand; null for the lowest that casts the spell
 * @property {number|null} invocationLevel  the invocation level it is cast at, for a spell that reads one
 * @property {string} maker  the uuid of the one character it answers to, who casts it at its own level; blank for anyone
 * @property {number} bonus  added to that lowest level
 * @property {string} saveAs  the category a Spells save is made as, blank for the spell's own
 * @property {string} spend
 * @property {number} cost  the charges a use takes
 * @property {{count: number|null, per: string, cooldown: Span}} limit
 * @property {string} activation  one of `POWER_ACTIVATION`
 * @property {boolean} list  whether the user needs the spell on a list its class casts from
 * @property {{dice: string, unit: string}} cap  the longest the effect lasts; blank for no cap
 * @property {Record<string, unknown>} extras
 * @property {string} origin  `REGISTER_ORIGIN` while it stands as the import wrote it
 * @property {boolean} ability  whether a character's own ability casts it, at the character's level and with what their other abilities add
 */

/** @typedef {{flags?: Record<string, Record<string, unknown>|undefined>}} Flagged */

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A positive whole number, else null.
 * @param {unknown} v
 * @returns {number|null}
 */
function count(v) {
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
function readPower(raw, index) {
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

/**
 * A stored power in one line, for a repair's offer to take the book's again.
 * @param {unknown} raw
 * @returns {string}
 */
export function describePower(raw) {
  const { key, spell, spend, limit, cap, bonus } = readPower(raw, 0);
  return [key, spell, spend, limit.count && `${limit.count}/${limit.per}`, cap.dice && `${cap.dice} ${cap.unit}`, bonus && `+${bonus}`].filter(Boolean).join(" · ");
}

/**
 * The stored record of an item, or null where it holds none.
 * @param {Flagged|null|undefined} item
 * @returns {Record<string, unknown>|null}
 */
function storedOf(item) {
  const stored = item?.flags?.[MODULE_ID]?.[FLAG_MAGIC_ITEM];
  return isObject(stored) ? stored : null;
}

/**
 * The powers an item holds, in the order they are listed.
 * @param {Flagged|null|undefined} item
 * @returns {ItemPower[]}
 */
export function powersOf(item) {
  const list = storedOf(item)?.["powers"];
  return Array.isArray(list) ? list.map(readPower) : [];
}

/** @typedef {{type?: string, spell?: string, spellRef?: {uuid?: string, cookbookId?: string, name?: string}, frequency?: string, castingTime?: string, reversed?: boolean}} SpellRow */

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

/**
 * One power of an item by its key, or the spell an ability casts under it.
 * @param {Flagged|null|undefined} item
 * @param {string} key
 * @returns {ItemPower|null}
 */
export const powerOf = (item, key) => [...powersOf(item), ...abilityPowers(item)].find((p) => p.key === key) ?? null;

/**
 * A span in world seconds, 0 where it states none.
 * @param {Span} span
 * @returns {number}
 */
function secondsOf({ count: n, per }) {
  const span = /** @type {Record<string, (() => number)|undefined>} */ (LIMIT_SPANS)[per];
  return (n ?? 0) * (span?.() ?? 0);
}

/**
 * What an item keeps of a power under `used` or `ended`.
 * @param {Flagged} item
 * @param {string} member
 * @param {ItemPower} power
 * @returns {unknown}
 */
function keptFor(item, member, power) {
  const kept = storedOf(item)?.[member];
  return isObject(kept) ? kept[power.key] : null;
}

/**
 * Every use of a power the item keeps, oldest first.
 * @param {Flagged} item
 * @param {ItemPower} power
 * @returns {number[]}
 */
function usesOf(item, power) {
  const times = keptFor(item, "used", power);
  return Array.isArray(times) ? times.map(Number).filter(Number.isFinite) : [];
}

/**
 * When the period that holds a time ends. A period starts at the calendar's own
 * boundary, and one of a day or longer at dawn.
 * @param {string} per
 * @param {number} at  world seconds
 * @param {number} dawn  the dawn's distance from midnight, in seconds
 * @returns {number}
 */
function periodEnd(per, at, dawn) {
  const span = secondsOf({ count: 1, per });
  const from = span >= secondsPerDay() ? dawn : 0;
  return span ? (Math.floor((at - from) / span) + 1) * span + from : at;
}

/** @typedef {{now: number, dawn: number, running: boolean, charges: number|null, quantity: number|null}} PowerState */

/**
 * Why a power does not answer now, null where it does: no charge or dose is
 * left for it or it is used up (`spent`), its uses in the period are made or its
 * cooldown runs (`resting`), or the effect a cooldown waits on lasts yet (`running`).
 * @param {Flagged} item
 * @param {ItemPower} power
 * @param {PowerState} at  `charges` and `quantity` null where the item counts none
 * @returns {"spent"|"resting"|"running"|null}
 */
export function powerRefusal(item, power, { now, dawn, running, charges, quantity }) {
  const uses = usesOf(item, power).filter((t) => t <= now);
  if (power.spend === POWER_SPEND.power && uses.length) return "spent";
  if (power.spend === POWER_SPEND.charges && charges !== null && charges < power.cost) return "spent";
  if (power.spend === POWER_SPEND.item && quantity !== null && quantity < 1) return "spent";
  const { count: most, per, cooldown } = power.limit;
  if (most !== null && per && uses.filter((t) => periodEnd(per, t, dawn) > now).length >= most) return "resting";
  const wait = secondsOf(cooldown);
  const last = uses.at(-1);
  if (!wait || last === undefined) return null;
  if (running) return "running";
  return now - Math.max(last, Number(keptFor(item, "ended", power)) || 0) < wait ? "resting" : null;
}

/**
 * The times to keep once a power is used at `now`: the uses its period counts
 * and the last one. Null for a power that counts none.
 * @param {Flagged} item
 * @param {ItemPower} power
 * @param {number} now
 * @returns {number[]|null}
 */
export function usesAfter(item, power, now) {
  const { count: most, cooldown } = power.limit;
  if (most === null && cooldown.count === null && power.spend !== POWER_SPEND.power) return null;
  return [...usesOf(item, power), now].slice(-(most ?? 1));
}

/**
 * The seconds an effect of a power has before its period resets, counted from
 * its last use, since a running effect ends there (TT 56). Null where the power
 * has no period or a cooldown of its own, which lets an effect run on.
 * @param {Flagged} item
 * @param {ItemPower} power
 * @param {number} dawn
 * @returns {number|null}
 */
export function secondsToReset(item, power, dawn) {
  const { count: most, per, cooldown } = power.limit;
  const last = usesOf(item, power).at(-1);
  return most !== null && per && cooldown.count === null && last !== undefined ? periodEnd(per, last, dawn) - last : null;
}

/**
 * The lowest caster level that casts a spell, over the classes whose own list
 * holds it: the level their slot grid first opens the spell's level at, read
 * through the tradition's caster-level ladder. Null where no class says.
 * @param {string} ref  the spell's importer id
 * @param {ClassLike[]} classes
 * @returns {number|null}
 */
export function lowestCasterLevel(ref, classes) {
  let lowest = null;
  for (const { system } of classes) {
    for (const tradition of system?.casting ?? []) {
      const level = tradition.spellLevels?.find((row) => row.ref === ref)?.level;
      if (!level) continue;
      const rungs = (tradition.slots ?? []).filter((row) => Number(row[`s${level}`]) > 0).map((row) => Number(row["atLevel"])).filter((n) => n > 0);
      if (!rungs.length) continue;
      const at = Math.min(...rungs);
      const caster = tradition.casterLevel ? ladderAt(system?.ladders ?? [], tradition.casterLevel, at) : at;
      if (caster !== null && (lowest === null || caster < lowest)) lowest = caster;
    }
  }
  return lowest;
}

/** @typedef {{key: string, values?: {atLevel: number, value: number|string|null}[]}} Ladder */

/** @typedef {{system?: {casting?: {casterLevel?: string, spellLevels?: {ref: string, level: number}[], slots?: Record<string, unknown>[]}[], ladders?: Ladder[]}}} ClassLike */

/**
 * A ladder's figure at a level: the highest rung at or below it.
 * @param {Ladder[]} ladders
 * @param {string} key
 * @param {number} level
 * @returns {number|null}
 */
function ladderAt(ladders, key, level) {
  const rungs = (ladders.find((l) => l.key === key)?.values ?? []).filter((r) => r.atLevel <= level).toSorted((a, b) => b.atLevel - a.atLevel);
  return count(rungs[0]?.value);
}
