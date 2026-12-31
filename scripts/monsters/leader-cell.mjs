// @ts-check
/**
 * One leader's cell from its figures: the printed ones, and the throw and saves
 * carried over from the member's own block at the ladder and save rows the two
 * ratings stand on. Pure.
 */
import { hdFormula } from "../lib/actor-read.mjs";
import { wieldedNamed } from "../lib/placed-values.mjs";
import { ladderThrowAt, throwStep } from "./attack-ladder.mjs";
import { MODULE_ID } from "./constants.mjs";
import { hdOf, ratingText } from "./hit-dice.mjs";
import { monsterSaveRow } from "./save-progressions.mjs";
import { printedText } from "../lib/words.mjs";

/** @typedef {{merge?: {attacks?: string, attack?: {throw?: number}, damage?: {mod?: {melee?: number}}, [part: string]: unknown}, items?: {type?: string}[], flags?: {[scope: string]: {extras?: {hd?: unknown, saveAs?: SaveAs|null}}|undefined}}} MemberOption */
/** @typedef {{class?: string, level?: number|null}} SaveAs */
/** @typedef {{value: number, rows: number|null}} Thrown a throw, and the ladder rows it was moved */
/** @typedef {{saveAs: {class: string, level: number}, saves: Record<string, {value: number}>}} LeaderSaves */
/** @typedef {{hd: import("./hit-dice.mjs").Rating|null, throw: number|undefined, saveAs: SaveAs|null}} MemberBase */
/** @typedef {{hd?: {count: number, bonus: number|null}, saveAs?: object, derived?: {[part: string]: unknown}}} CellExtras */
/** @typedef {{[part: string]: unknown, ac: {value: number}, damage: {mod: {melee: number, missile: number}}, attack?: {throw: number}, attacks?: string, saves?: object, hp?: object, details?: object}} CellMerge */

/**
 * A leader's attack throw: the member's own printed throw, moved by what the
 * ladder adds between the member's row and the leader's, so the anchor is
 * always the page's. Without a printed throw, the leader's own ladder row.
 * `{value, rows}` (`rows` the ladder rows moved), or null with no ladder.
 * @param {number|null|undefined} baseThrow
 * @param {unknown} baseHd
 * @param {unknown} leaderHd
 * @param {Record<string, unknown>|null} [ladder]
 * @returns {Thrown|null}
 */
export function leaderThrow(baseThrow, baseHd, leaderHd, ladder = null) {
  const from = throwStep(baseHd);
  const to = throwStep(leaderHd);
  const at = ladderThrowAt(ladder, to);
  if (at === null) return null;
  const was = ladderThrowAt(ladder, from);
  if (typeof baseThrow === "number" && Number.isFinite(baseThrow) && was !== null) return { value: baseThrow + (at - was), rows: Number(to) - Number(from) };
  return { value: at, rows: null };
}

/**
 * The level a rating saves at, for a creature that saves at its Hit Dice: the
 * whole dice, less one for a hit-point penalty, and none below 1 HD.
 * @param {unknown} hd
 * @returns {number|null}
 */
export function saveLevelOf(hd) {
  const r = hdOf(hd);
  if (!r) return null;
  if (r.count < 1) return 0;
  const n = Math.floor(r.count);
  return Math.max(0, (r.bonus ?? 0) < 0 ? n - 1 : n);
}

/**
 * A save row as the actor's `system.saves` holds it, `{<save>: {value}}`; empty for no row.
 * @param {Record<string, number>|null|undefined} row
 * @returns {Record<string, {value: number}>}
 */
export const saveValues = (row) => Object.fromEntries(Object.entries(row ?? {}).map(([k, v]) => [k, { value: v }]));

/**
 * A leader's saves: the member's own save class, at its own save level moved
 * by the difference the two ratings make (`saveLevelOf`), so a creature that
 * saves above or below its dice keeps that offset. `{saveAs, saves}`, where
 * `saves` is `system.saves`' shape, empty where nothing is imported for the
 * class and level. Null for a member that states no class.
 * @param {SaveAs|null|undefined} baseSaveAs
 * @param {unknown} baseHd
 * @param {unknown} leaderHd
 * @returns {LeaderSaves|null}
 */
export function leaderSaves(baseSaveAs, baseHd, leaderHd) {
  const from = saveLevelOf(baseHd);
  const to = saveLevelOf(leaderHd);
  if (from === null || to === null || !baseSaveAs?.class) return null;
  const own = typeof baseSaveAs.level === "number" && Number.isInteger(baseSaveAs.level) ? baseSaveAs.level : from;
  const saveAs = { class: baseSaveAs.class, level: Math.max(0, own + (to - from)) };
  return { saveAs, saves: saveValues(monsterSaveRow(saveAs)) };
}

/**
 * A stat line's "by weapon ±N" damage, split into the die part a weapon item
 * holds and the creature's own modifier, which belongs on `system.damage.mod`
 * where every weapon the creature swings adds it. Null for any other damage
 * (a die of a natural attack keeps its own modifier).
 * @param {unknown} damage
 * @returns {{formula: string, mod: number}|null}
 */
export function splitWeaponModifier(damage) {
  const { dealt, sign, figure } = /^(?<dealt>[^+-]*)(?:(?<sign>[+-])\s*(?<figure>\d+))?$/u.exec(printedText(damage).trimEnd())?.groups ?? {};
  const formula = wieldedNamed(dealt);
  if (!formula) return null;
  return { formula, mod: figure ? (sign === "-" ? -1 : 1) * Number(figure) : 0 };
}

/**
 * What a member's option already says about itself: its rating, throw, save class and XP.
 * @param {MemberOption} option
 * @returns {MemberBase}
 */
export function memberBase(option) {
  const extras = option.flags?.[MODULE_ID]?.extras ?? {};
  return { hd: hdOf(extras.hd), throw: option.merge?.attack?.throw, saveAs: extras.saveAs ?? null };
}

/**
 * The damage modifier a cell or a stat line writes as a total: both kinds of attack alike.
 * @template T
 * @param {T} n
 */
export const damageTotal = (n) => ({ mod: { melee: n, missile: n } });

/**
 * What a derived throw and save row were worked out from, stored on the
 * generated actor (`extras.derived`) so its sheet can name the parts: the
 * figure written, the member's figure and rating it moved from, the rating it
 * moved to, the ladder rows between, and the ladder's citation. A throw the
 * ladder could not give is `{missing: true}`.
 * @param {{thr: Thrown|null, sv: LeaderSaves|null, base: MemberBase, hd: import("./hit-dice.mjs").Rating, ladderCite: string|null}} from
 */
function derivation({ thr, sv, base, hd, ladderCite }) {
  const baseHd = ratingText(base.hd);
  const throwPart = thr
    ? { value: thr.value, base: thr.rows === null ? null : base.throw ?? null, baseHd, hd: ratingText(hd), rows: thr.rows, cite: ladderCite ?? "" }
    : { missing: true };
  const level = base.saveAs?.level;
  return { throw: throwPart, ...(sv ? { saves: { level: sv.saveAs.level, baseLevel: Number.isInteger(level) ? level : null, baseHd, hd: ratingText(hd) } } : {}) };
}

/** The die a Hit Die is. */
const HIT_DIE = 8;

/** @type {(n: number) => string} A modifier as a stat line prints it after its damage; none prints nothing. */
const printedModifier = (n) => (n ? ` ${n > 0 ? "+" : ""}${n}` : "");

/**
 * The member's printed attack line with a leader's own throw and damage bonus
 * in the places of the member's. The line stands as printed where the member
 * has more than one attack, or its line does not hold the member's own figures.
 * @param {MemberOption} option
 * @param {number} thr
 * @param {number} dmg
 * @returns {string|undefined}
 */
function leaderAttackLine({ merge = {}, items = [] }, thr, dmg) {
  const line = merge.attacks;
  const held = `${merge.attack?.throw}+`;
  const [routine = "", damage = "", ...more] = line?.split(" — ") ?? [];
  const modifier = printedModifier(merge.damage?.mod?.melee ?? 0);
  if (more.length || !routine.includes(held) || !damage.endsWith(modifier) || items.filter((item) => item.type === "weapon").length !== 1) return line;
  return `${routine.replace(held, `${thr}+`)} — ${damage.slice(0, damage.length - modifier.length)}${printedModifier(dmg)}`;
}

/** @typedef {{ac: number, hd?: unknown, hp?: number|null, dmg?: number|null}} LeaderFigures */

/**
 * The parts of a leader's cell its rating gives: hit points, throw, attack line and saves, and what they came from.
 * @param {MemberOption} option
 * @param {LeaderFigures} fig
 * @param {import("./hit-dice.mjs").Rating} hd
 * @param {{ladder: Record<string, unknown>|null, ladderCite: string|null}} from
 * @returns {{merge: Partial<CellMerge>, extras: CellExtras}}
 */
function ratedParts(option, { hp, dmg }, hd, { ladder, ladderCite }) {
  const base = memberBase(option);
  const thr = leaderThrow(base.throw, base.hd, hd, ladder);
  const sv = base.hd ? leaderSaves(base.saveAs, base.hd, hd) : null;
  const line = thr && option.merge?.attacks ? leaderAttackLine(option, thr.value, dmg ?? 0) : undefined;
  return {
    merge: {
      hp: { hd: hdFormula({ count: hd.count, dieType: HIT_DIE, bonus: hd.bonus ?? 0 }), ...(Number.isFinite(hp) ? { value: hp, max: hp } : {}) },
      ...(thr ? { attack: { throw: thr.value } } : {}),
      ...(line ? { attacks: line } : {}),
      ...(sv && Object.keys(sv.saves).length > 0 ? { saves: sv.saves } : {}),
    },
    extras: { hd: { count: hd.count, bonus: hd.bonus }, ...(sv ? { saveAs: sv.saveAs } : {}), derived: derivation({ thr, sv, base, hd, ladderCite }) },
  };
}

/**
 * One leader's cell from its sentence: the printed AC, hit points, rating and
 * damage total (none printed is a total of 0), the throw and saves carried
 * over from the member's own block, and the role's printed XP where the XP
 * cell lists one. `ladder` is the imported attack-throw ladder's rows and
 * `ladderCite` its citation; without the ladder the cell writes no throw and
 * records that it could not. A sentence printing no hit points leaves them to
 * be rolled from the rating. `leader` is where the leader's own figures came
 * from (`extras.derived.leader`: `{source: "printed", cite}` or the procedure's
 * parts), which the sheet names.
 * @param {unknown} option the member's `MemberOption`
 * @param {LeaderFigures} fig
 * @param {{xp?: number|null, ladder?: Record<string, unknown>|null, ladderCite?: string|null, leader?: object|null}} [from]
 * @returns {{merge: CellMerge, flags: {[scope: string]: {extras: CellExtras}}}}
 */
export function leaderCell(option, fig, { xp = null, ladder = null, ladderCite = null, leader = null } = {}) {
  const hd = hdOf(fig.hd);
  const rated = hd ? ratedParts(/** @type {MemberOption} */ (option), fig, hd, { ladder, ladderCite }) : { merge: {}, extras: {} };
  /** @type {CellMerge} */
  const merge = { ac: { value: fig.ac }, damage: damageTotal(fig.dmg ?? 0), ...rated.merge, ...(Number.isInteger(xp) ? { details: { xp } } : {}) };
  /** @type {CellExtras} */
  const extras = { ...rated.extras, ...(leader ? { derived: { ...rated.extras.derived, leader } } : {}) };
  return { merge, flags: Object.keys(extras).length > 0 ? { [MODULE_ID]: { extras } } : {} };
}
