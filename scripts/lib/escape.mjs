// @ts-check
/**
 * Escaping the grabbed, restrained, webbed and wrestled conditions (RR p. 507, the
 * escape rules that open Appendix B's list; the webbed condition, RR p. 514;
 * size-adjusted saving throws, RR p. 303):
 * which ways out each condition offers, what its causes are, what a throw to
 * get out is made of, and what a made or missed one does. The procedure ships;
 * every figure is read, and a figure that is not imported reads as unknown.
 *
 * Nothing here rolls, posts or writes a document. A press (`equipment/escape.mjs`)
 * reads the actor, hands this file the plain values and applies what
 * `escapeOutcome` names.
 *
 * A throw is a list of PARTS, `{key, value, cite, pending, reason?, held?}`.
 * A part's `value` is what it adds to the roll (a bonus positive, a penalty
 * negative), `cite` is the page it was read from, and `pending` marks a part
 * the rule calls for whose figure or input is missing: it has no value, and
 * `total` is then null, so the caller can say what is unknown and never rolls
 * on a guess. A part with `held: true` is already carried by the roll the
 * caller makes (the proficiency term rides core's own saving throw), so it is
 * listed and left out of `total`.
 *
 * Size adjusts the slip save only: the break throw is a proficiency throw, not
 * a save. The slip save's adjustment is the `throws` document's size step
 * (`throws.mjs` `sizeStep`) per size category between the escaper and the
 * holder; the holder is the cause's origin, else the single target of the
 * escaper's effect (`holderOf`).
 *
 * The figures are the `conditions` document's `escape` table (`ESCAPE_TABLE`),
 * stored by block: `free` (the proficiency bonus) and `web`. The web's attack
 * penalty per extra cause is the assembled condition row's `perCause`, read
 * from there and not twice. Both are tables of the rules compendium, read
 * through `optTable`, which refuses a read no entry loaded: a press, a menu and
 * a relay read them inside the equipment's `escape` set and the webs' count
 * inside its `webs` set (`equipment/rule-sets.mjs`), and a draw reads no
 * figure.
 */
import { citeOf, expectTables, optTable } from "./tables.mjs";
import { CONDITIONS_DOC, conditionValues } from "./conditions.mjs";
import { MODULE_ID } from "./constants.mjs";
import { sizeStep } from "./throws.mjs";
import { numOrNull } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";

/**
 * One part of a throw: `value` is null while `pending`.
 * @typedef {{key: string, value: number|null, cite: string|null, pending: boolean, reason?: string, held?: boolean}} EscapePart
 */
/** @typedef {{parts: EscapePart[], total: number|null, pending: string[]}} EscapeThrow */
/** @typedef {{contortionism: number|null, web: {breakPenalty: number|null, sizeBonus: Record<string, number|null>, grabbedAt: number|null, perCause: number|null, cutAc: number|null, burnAc: number|null, burnDamage: string|null, burnRounds: number|null}, cite: string|null}} EscapeFigures */
/** @typedef {{id: string|null, name: string, origin: string|null, state: Record<string, unknown>}} EscapeCause */

/** The document the escape figures arrive in: the conditions document. */
export const ESCAPE_DOC = CONDITIONS_DOC;
/** Its table of the escape figures, stored by block: `free` and `web`. */
export const ESCAPE_TABLE = "escape";

/**
 * The flag, under the module's own scope on a cause's effect, that keeps what an
 * escape has done to that cause: `cutFree` (`{needed, dealt}`, the damage a
 * restraint takes to cut through and what has been dealt), `ablaze` (a web set
 * alight), `fromWebs` (a Grabbed the webs added), and, on a record of a burning
 * web's fire, `fireOf` (the web's effect id) and `last` (the record that ends
 * the web).
 */
export const ESCAPE_FLAG = "escape";

/** The system's own id of the slashing damage type, the one a weapon's stated base damage names. */
export const SLASHING = "slashing";

/** The conditions a creature escapes, in the order the page lists them. */
export const ESCAPE_CONDITIONS = Object.freeze(["grabbed", "restrained", "webbed", "wrestled"]);

/** The size categories a webbed escaper's break throw gains a bonus at, smallest first. */
export const WEB_BONUS_SIZES = Object.freeze(["large", "huge", "gigantic", "colossal"]);

/** The status a failed slip leaves a webbed creature in. */
const HELPLESS = "helpless";

/**
 * The ways out of each condition, in the order the page gives them: slip free
 * (a Paralysis save), break free (a Dungeonbashing proficiency throw), cut
 * free (an attack, or damage dealt to what restrains) and burn free.
 */
/** @type {Readonly<Record<string, ReadonlyArray<string>|undefined>>} */
const OFFERS = Object.freeze({
  grabbed: Object.freeze(["slip", "break"]),
  wrestled: Object.freeze(["slip", "break"]),
  restrained: Object.freeze(["slip", "break", "cut"]),
  webbed: Object.freeze(["slip", "break", "cut", "burn"]),
});

/** Declare the escape table, so an import names it as missing until it lands. */
export function declareEscapeTables() {
  expectTables(ESCAPE_DOC, [ESCAPE_TABLE]);
}

/**
 * A finite whole number satisfying `ok`, else null.
 * @param {unknown} v
 * @param {(n: number) => boolean} ok
 * @returns {number|null}
 */
function whole(v, ok) {
  const n = numOrNull(v);
  return n != null && Number.isInteger(n) && ok(n) ? n : null;
}

/**
 * The escape figures as imported, each null until read: `contortionism` (what
 * the proficiency adds to either grabbed or wrestled throw, positive),
 * and, under `web`, `breakPenalty` (negative), `sizeBonus` by size key (each
 * positive), `grabbedAt` (the accumulated attack penalty, negative, at which
 * webs add Grabbed), `perCause` (the assembled condition row's attack penalty
 * per extra cause, negative), `cutAc` and `burnAc` (Armor Class, zero is a
 * figure), `burnDamage` (a `NdM` formula) and `burnRounds` (rounds before the
 * web burns away, at least one). A figure of the wrong sign or shape reads as
 * unknown. `cite` is the page the escape table was read from.
 *
 * @returns {EscapeFigures}
 */
export function escapeFigures() {
  const table = optTable(ESCAPE_DOC, ESCAPE_TABLE);
  const stored = isRecord(table) ? table : {};
  const free = isRecord(stored["free"]) ? stored["free"] : {};
  const web = isRecord(stored["web"]) ? stored["web"] : {};
  /** @param {string} size */
  const cap = (size) => size.charAt(0).toUpperCase() + size.slice(1);
  const burnDamage = web["burnDamage"];
  const damage = typeof burnDamage === "string" && /^\d+d\d+$/iu.test(burnDamage.trim()) ? burnDamage.trim().toLowerCase() : null;
  return {
    contortionism: whole(free["contortionism"], (n) => n > 0),
    web: {
      breakPenalty: whole(web["breakPenalty"], (n) => n < 0),
      sizeBonus: Object.fromEntries(WEB_BONUS_SIZES.map((size) => [size, whole(web[`sizeBonus${cap(size)}`], (n) => n > 0)])),
      grabbedAt: whole(web["grabbedAt"], (n) => n < 0),
      perCause: whole(conditionValues()["webbed"]?.["perCause"], (n) => n < 0),
      cutAc: whole(web["cutAc"], Number.isInteger),
      burnAc: whole(web["burnAc"], Number.isInteger),
      burnDamage: damage,
      burnRounds: whole(web["burnRounds"], (n) => n >= 1),
    },
    cite: citeOf(ESCAPE_DOC, ESCAPE_TABLE),
  };
}

/**
 * How many webbing causes on one creature add Grabbed: the first cause costs
 * nothing, each further one the per-cause penalty, and Grabbed comes when the
 * accumulated penalty reaches the printed one. Null where either figure is not
 * imported or the printed penalty is not a whole number of per-cause steps.
 *
 * @param {EscapeFigures} [figures]
 * @returns {number|null}
 */
export function websForGrabbed(figures = escapeFigures()) {
  const { grabbedAt, perCause } = figures.web;
  if (grabbedAt == null || perCause == null || grabbedAt % perCause !== 0) return null;
  return 1 + grabbedAt / perCause;
}

/**
 * The ways out a condition offers, in page order: `"slip"`, `"break"`,
 * `"cut"` and `"burn"`. A restrained creature is offered all three of its ways
 * every time; what a given holder allows is the Judge's ruling at the table.
 * Any other condition offers none.
 *
 * @param {string} condition
 * @returns {string[]}
 */
export function escapeOptions(condition) {
  return [...(OFFERS[condition] ?? [])];
}

/**
 * The causes of one condition on a creature: one per effect that carries the
 * status, each with its origin (the uuid of what imposed it, or null). Several
 * causes are separate, and each is escaped on its own. A disabled effect is no
 * cause.
 *
 * Each cause carries `state`, what the escape flag (`ESCAPE_FLAG`) keeps on its
 * effect, `{}` for none.
 *
 * @param {Iterable<{id?: string, name?: string, statuses?: Iterable<string>, origin?: string|null, disabled?: boolean, flags?: Record<string, unknown>}|null|undefined>|null|undefined} effects
 * @param {string} condition
 * @returns {EscapeCause[]}
 */
export function causesOf(effects, condition) {
  const causes = [];
  for (const effect of effects ?? []) {
    if (!effect || effect.disabled === true) continue;
    if (!new Set(effect.statuses ?? []).has(condition)) continue;
    const own = effect.flags?.[MODULE_ID];
    const state = isRecord(own) ? own[ESCAPE_FLAG] : null;
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty origin is no origin
    causes.push({ id: effect.id ?? null, name: effect.name ?? "", origin: effect.origin || null, state: isRecord(state) ? state : {} });
  }
  return causes;
}

/**
 * Who holds a creature in one cause: the cause's origin where it has one, else
 * the single target of the escaper's own effect, else nobody known (null, the
 * holder is pending). The answer is a reference the caller resolves to an
 * actor; an origin that resolves to none is the caller's to retry with
 * `origin` blanked.
 *
 * @param {{origin?: string|null}|null|undefined} cause
 * @param {string[]|null} [targets] the references the cause's effect targets
 * @returns {{source: "origin"|"target", ref: string}|null}
 */
export function holderOf(cause, targets = []) {
  if (cause?.origin) return { source: "origin", ref: cause.origin };
  const only = [...(targets ?? [])].filter(Boolean);
  const ref = only[0];
  return only.length === 1 && ref !== undefined ? { source: "target", ref } : null;
}

/**
 * The slip save's size adjustment (RR p. 303): the step for each size category
 * the escaper is larger than the holder (a bonus) or smaller (a penalty).
 * Null when the escaper's rank, the holder's rank or the step is not known.
 *
 * @param {{escaperRank?: number|null, holderRank?: number|null, step?: number|null}} [o]
 *   the ranks are places in the monsters feature's size ladder (`actor-read.mjs` `sizeRank`); `step` is `throws.mjs` `sizeStep().step`
 * @returns {number|null}
 */
export function sizeShift({ escaperRank, holderRank, step } = {}) {
  const [a, h, s] = [escaperRank, holderRank, step].map(numOrNull);
  return a == null || h == null || s == null ? null : s * (a - h);
}

/**
 * One part of a throw.
 * @param {string} key
 * @param {number|null} value
 * @param {string|null|undefined} cite
 * @param {{reason?: string, held?: boolean}} [extra]
 * @returns {EscapePart}
 */
function part(key, value, cite, extra = {}) {
  return value == null
    ? { key, value: null, cite: cite ?? null, pending: true, ...extra }
    : { key, value, cite: cite ?? null, pending: false, ...extra };
}

/**
 * The parts of a throw gathered as `{parts, total, pending}`; the total leaves out what the roll already carries.
 * @param {EscapePart[]} parts
 * @returns {EscapeThrow}
 */
function gathered(parts) {
  const pending = parts.filter((p) => p.pending).map((p) => p.key);
  const total = pending.length ? null : parts.filter((p) => !p.held).reduce((sum, p) => sum + (p.value ?? 0), 0);
  return { parts, total, pending };
}

/**
 * The parts of a slip free throw (a Paralysis saving throw), adjusted for size:
 *
 * - `size`, `sizeShift` (`sizeShift()`), pending while the holder, a size or the
 *   step is unknown (`reason` says which: `"holder"` where `holder` is null, else
 *   `"size"`); omitted at zero.
 * - `contortionism`, the escaper's proficiency term (`typed-modifiers.mjs`
 *   `proficiencyTerm` with `PROFICIENCY_QUERIES.contortionism`), which rides
 *   core's own saving throw: listed with `held: true` and left out of `total`.
 *   `contortionism` is null for an escaper who holds none (no part), a term
 *   whose `standAside` is set writes nothing (the actor's own effect already
 *   carries it), and a term with no `value` is pending.
 * - `judge`, the Judge's modifier, when it is not zero.
 *
 * @param {object} [o]
 * @param {number|null} [o.sizeShift]
 * @param {{value?: number|null, cite?: string, standAside?: boolean}|null} [o.contortionism]
 * @param {object|null} [o.holder] who holds the escaper, null while unknown
 * @param {number} [o.judge]
 * @returns {EscapeThrow}
 */
export function slipParts({ sizeShift: shift = null, contortionism = null, holder = null, judge = 0 } = {}) {
  const parts = [];
  const known = numOrNull(shift);
  if (known == null) parts.push(part("size", null, sizeStep().cite, { reason: holder ? "size" : "holder" }));
  else if (known !== 0) parts.push(part("size", known, sizeStep().cite));
  if (contortionism && !contortionism.standAside) {
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty cite is none
    parts.push(part("contortionism", numOrNull(contortionism.value), contortionism.cite || null, { held: true }));
  }
  const mod = numOrNull(judge);
  if (mod) parts.push(part("judge", mod, null));
  return gathered(parts);
}

/**
 * The parts of a break free throw (a Dungeonbashing proficiency throw, not a
 * save, so size does not adjust it):
 *
 * - `breakPenalty`, for a webbed creature only.
 * - `sizeBonus`, for a webbed creature of a size in `WEB_BONUS_SIZES`; a webbed
 *   escaper whose size is unknown (`escaperSize` null) is pending, and a smaller
 *   one has no part.
 * - `contortionism`, the escape table's own figure, where the escaper holds the
 *   proficiency (`contortionism` true); the proficiency's own row is the slip
 *   save's, not this throw's.
 * - `judge`, the Judge's modifier (a large or imposing holder may impose a
 *   penalty, and the page leaves it to the Judge), when it is not zero.
 *
 * @param {object} o
 * @param {string} o.condition
 * @param {string|null} [o.escaperSize] a size key of the monsters feature
 * @param {boolean} [o.contortionism]
 * @param {number} [o.judge]
 * @param {EscapeFigures} [o.figures]
 * @returns {EscapeThrow}
 */
export function breakParts({ condition, escaperSize = null, contortionism = false, judge = 0, figures = escapeFigures() }) {
  const parts = [];
  if (condition === "webbed") {
    parts.push(part("breakPenalty", figures.web.breakPenalty, figures.cite));
    if (escaperSize == null) parts.push(part("sizeBonus", null, figures.cite, { reason: "size" }));
    else if (WEB_BONUS_SIZES.includes(escaperSize)) parts.push(part("sizeBonus", figures.web.sizeBonus[escaperSize] ?? null, figures.cite));
  }
  if (contortionism) parts.push(part("contortionism", figures.contortionism, figures.cite));
  const mod = numOrNull(judge);
  if (mod) parts.push(part("judge", mod, null));
  return gathered(parts);
}

/**
 * What one escape attempt does to the cause it was made against, named and not
 * written: `ends` (the cause is removed), `adds` (statuses the creature gains),
 * and `ignites` (a successful burn sets the web alight: the cause stays, and
 * the web's fire runs until the creature is out or the web burns away). A missed
 * slip from a web leaves the creature Helpless; any other miss changes nothing.
 * Null where the condition does not offer that option or `success` is not a
 * boolean.
 *
 * @param {{condition: string, option: string, success: boolean}} o
 * @returns {{ends: boolean, adds: string[], ignites: boolean}|null}
 */
export function escapeOutcome({ condition, option, success }) {
  if (typeof success !== "boolean" || !(OFFERS[condition] ?? []).includes(option)) return null;
  if (option === "burn") return { ends: false, adds: [], ignites: success };
  if (success) return { ends: true, adds: [], ignites: false };
  return { ends: false, adds: condition === "webbed" && option === "slip" ? [HELPLESS] : [], ignites: false };
}

/**
 * Whether a weapon's stated base damage is the kind that cuts a web: extraordinary
 * and slashing (RR p. 514). The stated data can confirm a weapon qualifies and
 * can never prove it does not (a weapon that states no types reads the same as
 * one that does not deal them), so a caller marks a qualifying weapon and warns
 * about another, never refuses it.
 *
 * @param {{types?: Iterable<string>|null, extraordinary?: boolean}|null} [damage] the weapon's `system.damage.base`
 * @returns {boolean}
 */
export function cutsWeb(damage) {
  return damage?.extraordinary === true && new Set(damage.types ?? []).has(SLASHING);
}

/**
 * What one stroke at a restraint does (cutting free by damage dealt): the
 * damage adds to what was dealt before, and the cause ends when the count meets
 * the figure needed. Null where the figure needed is not a whole number of one
 * or more, or the damage or the count so far is not a whole number of none or more.
 *
 * @param {{needed: number, dealt?: number, damage: number}} o
 * @returns {{needed: number, dealt: number, ends: boolean}|null}
 */
export function cutFreeStep({ needed, dealt = 0, damage }) {
  const [n, before, hit] = [needed, dealt, damage].map((v) => whole(v, (x) => x >= 0));
  if (n == null || n < 1 || before == null || hit == null) return null;
  return { needed: n, dealt: before + hit, ends: before + hit >= n };
}

/**
 * What a change of a creature's webs does to the Grabbed they add: `"add"` when
 * a web was gained and the count of webs has reached `threshold` with no such
 * Grabbed standing, `"drop"` when the count has fallen below it with one
 * standing, else null. Only a gained web adds, so a Grabbed escaped on its own
 * stays gone until another web is gained. A null `threshold` (not imported) adds
 * nothing and drops nothing.
 *
 * @param {{webs: number, threshold: number|null, marked: number, gained?: boolean}} o `marked` is how many Grabbed of the webs' stand
 * @returns {"add"|"drop"|null}
 */
export function websMove({ webs, threshold, marked, gained = false }) {
  if (threshold == null) return null;
  if (webs >= threshold) return gained && marked === 0 ? "add" : null;
  return marked > 0 ? "drop" : null;
}

/**
 * The clocks of a burning web's fire, one record per round it burns: each lands
 * at the start of the creature's own turn, counted from the next one (`count`
 * 1 to `rounds` on the fight's clock, `edge` start), or, with the creature in no
 * fight, a round of `roundSeconds` apart on the world clock (`dueAt`). Null where
 * the rounds are not a whole number of one or more, or neither clock can be built.
 *
 * @param {{rounds: number, fight?: {combatId: string, combatantId: string}|null, now?: number|null, roundSeconds?: number|null}} o
 * @returns {Array<{combatId: string, combatantId: string, edge: "start", count: number}|{dueAt: number}>|null}
 */
export function fireSchedule({ rounds, fight = null, now = null, roundSeconds = null }) {
  const n = whole(rounds, (x) => x >= 1);
  if (n == null) return null;
  const turn = Array.from({ length: n }, (_, i) => i + 1);
  if (fight?.combatId && fight.combatantId) return turn.map((count) => ({ combatId: fight.combatId, combatantId: fight.combatantId, edge: "start", count }));
  const [at, step] = [now, roundSeconds].map(numOrNull);
  if (at == null || step == null || step <= 0) return null;
  return turn.map((count) => ({ dueAt: at + count * step }));
}
