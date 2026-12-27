// @ts-check
/**
 * A cast's two presses. A normal click casts with every value worked out and
 * asks only for what the cast cannot go without (`castNeeds`); a right click
 * opens the whole cast window, whose answer casts once or is kept on the spell
 * (`changeOf`). What is kept of the caster level is the difference from the
 * worked-out one, so the caster's own advancement still moves it.
 */
import { rowsForMode } from "./cast-rows.mjs";
import { kindChoices } from "./cast-mods.mjs";
import { takesTargets } from "./cast-kinds.mjs";
import { VERDICT } from "./cast-plan.mjs";
import { answerOf, initialState, optionsOf, weaponHolders } from "./apps/cast-dialog-model.mjs";
import { signed } from "../lib/frame-model.mjs";
import { changeLines } from "../lib/throw-dialog.mjs";

/** The id a spell's saved cast is kept under (`lib/throw-dialog.mjs` `keepEntry`). */
export const CAST_EDIT = "cast";

/** The parts of the cast window a click may still ask for. */
const NEED = Object.freeze({ ritual: "ritual", spell: "spell", summon: "summon", invocation: "invocation", targets: "targets" });

/** @typedef {Record<string, string>} Picks */

/**
 * What a spell keeps of a cast; a null leaves the worked-out value.
 * @typedef {{mode: string | null, picks: Picks | null, pickKind: string | null, level: number | null, casterLevel: number | null, invocationLevel: string | number | null, situational: string | number | null, saveMod: boolean | null, amount: string | number | null, visibility: string | null}} KeptCast
 */

/** @typedef {import("./apps/cast-dialog-model.mjs").DialogState} CastState */

/** @typedef {{key: string, severity: string}} Finding */

/** @typedef {{row: Record<string, unknown>, key: string}} KeyedRow */

/** @typedef {{mode: string, picks: Picks, invocationLevel: number | null, casterLevel: string, allocation: object, procedure: object}} CastAnswer */

/** @typedef {import("./apps/cast-dialog-model.mjs").DialogCtx} DialogCtx */

/** @typedef {DialogCtx & Required<Pick<DialogCtx, "rows" | "level" | "targets" | "levelAt" | "invocationAt" | "verdictsAt">>} CastContext */

/** The findings a different choice of targets answers. */
const AIM = new Set(/** @type {string[]} */ ([VERDICT.severalTargets, VERDICT.outOfRange, VERDICT.tooManyTargets, VERDICT.overPool, VERDICT.oneBearer]));

/** The findings that stand whatever the seat's own role: the spell would do nothing as aimed. */
const AIMLESS = new Set(/** @type {string[]} */ ([VERDICT.severalTargets, VERDICT.oneBearer]));

/** The findings the invocation level answers. */
const LEVELS = new Set(/** @type {string[]} */ ([VERDICT.overCap, VERDICT.invocationUnset]));

/** Every finding of the cast's own; any other is worded by the tradition's procedure, in its band. */
const OWN = new Set(/** @type {string[]} */ (Object.values(VERDICT)));

/**
 * The part of the window that answers a finding, null for one no choice answers.
 * @param {Finding} finding
 * @returns {string | null}
 */
function needOf({ key, severity }) {
  if (AIM.has(key)) return severity === "block" || AIMLESS.has(key) ? NEED.targets : null;
  if (severity !== "block") return null;
  return LEVELS.has(key) || !OWN.has(key) ? NEED.invocation : null;
}

/**
 * Whether the rows leave the seat a choice nothing has answered: an option of a
 * group, a kind of creature, or a caster level no class gave.
 * @param {CastContext} ctx
 * @param {CastState} state
 * @param {CastAnswer} answer
 * @param {KeyedRow[]} kept
 * @returns {boolean}
 */
function asksOfRows(ctx, state, answer, kept) {
  const open = optionsOf(ctx, answer.mode, answer.invocationLevel).some(({ id, tokens }) => tokens.length > 1 && !tokens.includes(ctx.saved?.picks?.[id] ?? ""));
  return open || (kindChoices(kept).length > 1 && !state.pickKind) || (ctx.levelNeeded === true && ctx.levelAt(state.casterLevel, answer.mode).value === null);
}

/**
 * The parts of the cast window this cast cannot go without, as it stands; none
 * where a click casts. A cast that no choice would let through asks nothing: its refusal is told.
 * @param {CastContext} ctx
 * @param {CastState} state
 * @returns {string[]}
 */
export function castNeeds(ctx, state) {
  if (ctx.ritual) return ctx.ritual.locations?.length === 1 ? [] : [NEED.ritual];
  const answer = /** @type {CastAnswer} */ (/** @type {unknown} */ (answerOf(ctx, state)));
  const { mode, picks, invocationLevel } = answer;
  /** @type {(rows: object[], mode: string, picks: Picks, at: object) => unknown} */
  const rowsAt = rowsForMode;
  const kept = /** @type {KeyedRow[]} */ (rowsAt(ctx.rows, mode, picks, { invocationLevel }));
  const found = ctx.verdictsAt(mode, picks, ctx.levelAt(state.casterLevel, mode).value, answer.allocation, invocationLevel, answer.procedure);
  if (found.some((f) => f.severity === "block" && needOf(f) === null)) return [];
  /** @type {Set<string>} */
  const needs = new Set();
  for (const finding of found) needs.add(needOf(finding) ?? "");
  needs.delete("");
  if (asksOfRows(ctx, state, answer, kept)) needs.add(NEED.spell);
  if (ctx.invocationAt(mode, invocationLevel).offered === true && invocationLevel === null) needs.add(NEED.invocation);
  // A spell summons only where one of its summoning rows stands at this level and under these picks.
  if (ctx.summon && ctx.summon.where?.(invocationLevel, picks) !== null) {
    const { creatures = [] } = ctx.summon;
    if (creatures.length !== 1 || (Number(creatures[0]?.amount) || 0) <= 0) needs.add(NEED.summon);
    needs.delete(NEED.targets);
  } else if (aims(ctx, kept)) needs.add(NEED.targets);
  return [...needs];
}

/**
 * Whether the rows want a target the seat has not given, or a weapon of one that could be any of several.
 * @param {CastContext} ctx
 * @param {KeyedRow[]} kept
 * @returns {boolean}
 */
function aims(ctx, kept) {
  if (ctx.stage !== false && ctx.targets.length === 0 && takesTargets(kept)) return true;
  return weaponHolders(ctx, kept).some((h) => h.weapons.length > 1 && h.sure !== true);
}

/**
 * The cast's answer for one press: at once on a click that needs nothing, else
 * the window's. A declaration that no longer fits is shown its targets again.
 * @template Answer
 * @param {CastContext} ctx
 * @param {{visibility?: string, open: (ctx: CastContext, asked: string[] | null) => Promise<Answer>}} how  `open` opens the window on the parts asked for, on all of it with null
 * @returns {Promise<Answer>}
 */
export async function askCast(ctx, { visibility = "public", open }) {
  if (ctx.board === true) return open(ctx, null);
  const state = initialState(ctx, { visibility });
  const asked = ctx.initial ? [NEED.targets] : castNeeds(ctx, state);
  return asked.length > 0 ? open(ctx, asked) : /** @type {Answer} */ (answerOf(ctx, state));
}

/**
 * The window's view cut to the parts asked for.
 * @template {{header: {hasModes: boolean}, spell: {show: boolean}, summon?: {show: boolean}, invocation: {show: boolean}, saves: {show: boolean}, bucket: object}} View
 * @param {View} view
 * @param {string[]} asked
 * @returns {View & {asked: boolean, otherForm: boolean}} `otherForm`: the cut hides the choice of a reversed form
 */
export function askedView(view, asked) {
  const has = new Set(asked);
  return {
    ...view,
    asked: true,
    otherForm: view.header.hasModes,
    header: { ...view.header, hasModes: false },
    spell: { ...view.spell, show: view.spell.show && has.has(NEED.spell) },
    summon: { ...view.summon, show: view.summon?.show === true && has.has(NEED.summon) },
    invocation: { ...view.invocation, show: view.invocation.show && has.has(NEED.invocation) },
    saves: { ...view.saves, show: false },
    bucket: { ...view.bucket, hidden: !has.has(NEED.targets) },
  };
}

/**
 * What the window opens on of a kept cast, the level put back on the one worked out now.
 * @param {Partial<KeptCast> | null} kept
 * @param {number | null} level  the worked-out caster level
 * @returns {Partial<CastState> | null}
 */
export function savedState(kept, level) {
  if (!kept) return null;
  const { level: by, casterLevel, ...rest } = kept;
  /** @type {Partial<CastState>} */
  const out = {};
  for (const [key, value] of Object.entries(rest)) if (value !== null) Object.assign(out, { [key]: value });
  if (level !== null && by) out.casterLevel = String(Math.max(1, level + by));
  else if (level === null && casterLevel) out.casterLevel = String(casterLevel);
  return out;
}

/**
 * What "Save changes" keeps of the window: each value that differs from the
 * worked-out one, and every choice the rows leave open, so a click asks for
 * none of them again. Null where there is nothing to keep.
 * @param {CastContext} ctx
 * @param {CastState} state
 * @param {string} visibility  the seat's own message mode
 * @returns {KeptCast | null}
 */
export function changeOf(ctx, state, visibility) {
  const worked = initialState({ ...ctx, saved: null, initial: null }, { visibility });
  const answer = /** @type {CastAnswer & {pickKind: string | null}} */ (/** @type {unknown} */ (answerOf(ctx, state)));
  /**
   * @template {keyof CastState} K
   * @param {K} key
   * @returns {CastState[K] | null}
   */
  const moved = (key) => (state[key] === worked[key] ? null : state[key]);
  const typed = Number(state.casterLevel) || null;
  const level = ctx.level.value;
  /** @type {KeptCast} */
  const kept = {
    mode: moved("mode"),
    picks: Object.keys(answer.picks).length > 0 ? answer.picks : null,
    pickKind: answer.pickKind ?? null,
    level: typed !== null && level !== null && typed !== level ? typed - level : null,
    casterLevel: level === null ? typed : null,
    invocationLevel: moved("invocationLevel"),
    situational: figureOf(state.situational) === 0 ? null : state.situational,
    saveMod: moved("saveMod"),
    amount: figureOf(state.amount) === 0 ? null : state.amount,
    visibility: moved("visibility"),
  };
  return Object.values(kept).some((v) => v !== null) ? kept : null;
}

/**
 * A whole figure from what a field holds, 0 for none.
 * @param {unknown} value
 * @returns {number}
 */
export const figureOf = (value) => Math.trunc(Number(value)) || 0;

/**
 * The card's lines of what was changed before the cast, a saved change apart from a hand one.
 * @param {{answer: Partial<CastState>, saved: Partial<CastState> | null, level: {worked: number | null, cast: number | null}, loc: (key: string, data?: Record<string, unknown>) => string}} cast
 * @returns {string[]}
 */
export function changedLines({ answer, saved, level, loc }) {
  /** @type {{kept: string[], hand: string[]}} */
  const said = { kept: [], hand: [] };
  /** @type {(key: "casterLevel" | "situational" | "amount" | "saveMod", text: string) => void} */
  const say = (key, text) => {
    said[saved && String(saved[key] ?? "") === String(answer[key]) ? "kept" : "hand"].push(text);
  };
  if (answer.casterLevel && level.cast !== level.worked) say("casterLevel", loc("changed.level", { from: level.worked ?? "—", to: level.cast }));
  if (figureOf(answer.situational) !== 0) say("situational", loc("changed.situational", { value: signed(figureOf(answer.situational)) }));
  if (answer.saveMod === true) say("saveMod", loc("changed.saveMod"));
  if (figureOf(answer.amount) !== 0) say("amount", loc("changed.amount", { value: signed(figureOf(answer.amount)) }));
  return changeLines(said);
}
