// @ts-check
/**
 * The saves a creature's entry says its attacks and abilities force, written where the Judge edits
 * them by hand: the special attack of the natural weapon that brings the save on, or an ability
 * where no attack does.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { namesakeAbility } from "./stats-map.mjs";
import { NO_SAVE, PASSES, STRIKE_KINDS } from "../equipment/poison-logic.mjs";
import { wordOf } from "../lib/words.mjs";

const STRIKE_PREFIX = `${LANG_PREFIX}.monster.strike`;

/** The abilities a register row may name where no attack brings the save on. */
const STRIKE_ABILITIES = Object.freeze(["aura", "belly", "breath", "burst", "charm", "constriction", "crush", "dance", "dive", "drain", "dread", "gaze", "horror", "hug", "leap", "mist", "pounce", "regeneration", "rend", "roar", "slams", "song", "stench", "strangle", "swarm", "tail", "venom"]);

/**
 * @typedef {{field?: string, on?: string|number, ability?: string, kinds?: string[], pass?: string, belowFraction?: number, sized?: boolean, saveless?: boolean, regain?: boolean, when?: string, unit?: string, delay?: string, rest?: string, deepens?: boolean, spares?: number, smaller?: boolean, blunt?: boolean, flings?: boolean, follows?: string,
 *   save?: {category?: string, modifier?: {flat?: number}}, roll?: string, damage?: string[], rounds?: string, times?: number, range?: number, kickerAt?: number}} StrikeRow
 *   `belowFraction` is the share of the damage a passed save leaves, read off the page, and `pass` that the save spares only the conditions;
 *   `on` is an attack by name, or by its routine's place; `unit` is what a condition's lasting counts and `delay` what the onset counts and
 *   `rest` what a pass holds for; `saveless` is a row whose page allows no save, `regain` one whose figure is hit points back;
 *   `deepens` that a creature already afraid is frightened, and `spares` the share of its Hit Dice from which a creature is safe;
 *   `smaller`, `blunt`, `flings` and `follows` are a strike's own (`equipment/poison-logic.mjs`).
 * @typedef {{name: string, type?: string, system?: Record<string, unknown>, flags?: Record<string, Record<string, unknown>|undefined>}} ItemData
 */

/**
 * What a row's strike does: its figure as damage or hit points back, then its conditions, each lasting as long as the row states.
 * @param {StrikeRow} row
 * @param {string} time
 */
function effectsOf(row, time) {
  const amount = row.roll ?? (row.regain ? time : "");
  const lasting = row.unit && time ? { amount: time, unit: row.unit } : { amount: "", unit: "" };
  return [
    ...(amount ? [{ kind: row.regain ? "regain" : "damage", amount, unit: "", after: null }] : []),
    ...(row.kinds ?? []).filter((kind) => STRIKE_KINDS.includes(kind)).map((kind) => ({ kind, ...lasting, after: null })),
  ];
}

/**
 * What brings a row's strike on, and what a pass holds for.
 * @param {StrikeRow} row
 * @param {string} time
 */
const comesOn = (row, time) => ({ from: row.kickerAt ?? null, when: row.when ?? "", within: row.range ?? null, rest: row.rest && time ? { time: String(row.times ?? time), unit: row.rest } : null });

/**
 * The word a strike stores for the share the page leaves; blank for none it has a word for.
 * @param {number|undefined} share
 */
const passOf = (share) => Object.entries(PASSES).find(([, value]) => value === share)?.[0] ?? "";

/**
 * A row as the special attack the Judge edits.
 * @param {StrikeRow} row
 * @param {string} cite
 * @returns {Record<string, unknown>}
 */
export function strikeFlag(row, cite) {
  const time = String(row.rounds ?? row.times ?? "");
  return {
    save: row.saveless ? NO_SAVE : row.save?.category ?? "",
    saveMod: row.save?.modifier?.flat ?? null,
    type: row.damage?.[0] ?? "",
    pass: row.pass ?? passOf(row.belowFraction),
    sized: row.sized === true,
    deepens: row.deepens === true,
    spares: row.spares ?? null,
    smaller: row.smaller === true,
    blunt: row.blunt === true,
    flings: row.flings === true,
    follows: row.follows ?? "",
    venom: row.ability === "venom",
    ...comesOn(row, time),
    injury: row.delay && time ? { time, unit: row.delay } : { time: "", unit: "instant" },
    effects: effectsOf(row, time),
    source: "",
    cite,
  };
}

/**
 * Whether the page gave a row what makes it one: its save, or for one with none every figure it asks for.
 * @param {StrikeRow & {unread?: unknown}} row
 */
const isRead = (row) => (row.saveless ? !row.unread : Boolean(row.save?.category));

/**
 * Whether an attack is the one a row names.
 * @param {ItemData} item
 * @param {string|number|undefined} on
 */
function isNamed(item, on) {
  if (item.type !== "weapon" || on === undefined) return false;
  const own = item.flags?.[MODULE_ID];
  if (typeof on === "number") return (own?.["attackMode"] ?? 0) === on;
  return own?.["naturalWeapon"] === on || item.name.toLowerCase().startsWith(on);
}

/**
 * Mark as impact weapons the attacks the page raises the damage of on a charge or a dive (MM pp. 16-17).
 * @param {unknown} values the entry's located figures
 * @param {ItemData[]} items the creature's items, whose attacks are written on
 */
export function bindImpacts(values, items) {
  const rows = /** @type {(StrikeRow & {waived?: boolean})[]} */ (Array.isArray(values) ? values : []).filter((row) => row.field === "impact" && row.waived);
  for (const { on } of rows) for (const item of items.filter((each) => isNamed(each, on))) item.system = { ...item.system, special: { impact: true } };
}

/**
 * Write each save the page states onto the attack it names, and answer the abilities that
 * hold the rest. A row that was not read writes nothing.
 * @param {unknown} values the entry's located figures
 * @param {ItemData[]} items the creature's items, whose attacks are written on
 * @param {string} cite
 * @returns {ReturnType<typeof namesakeAbility>[]}
 */
export function bindStrikes(values, items, cite) {
  const rows = /** @type {StrikeRow[]} */ (Array.isArray(values) ? values : []).filter((row) => row.field === "strike" && isRead(row));
  const abilities = [];
  for (const row of rows) {
    const flag = strikeFlag(row, cite);
    for (const item of items.filter((each) => isNamed(each, row.on))) item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], strike: flag } };
    if (!row.ability || !STRIKE_ABILITIES.includes(row.ability)) continue;
    const ability = namesakeAbility(wordOf(`${STRIKE_PREFIX}.${row.ability}`));
    Object.assign(ability.flags[MODULE_ID], { cookbook: { cite }, minted: true, strike: flag });
    abilities.push(ability);
  }
  return abilities;
}
