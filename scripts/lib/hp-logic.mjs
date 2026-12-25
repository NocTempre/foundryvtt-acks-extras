// @ts-check
/**
 * Hit-point arithmetic and reads, Foundry-free. `planHpChange` computes the
 * value a change writes, held as core's `AcksActor#applyDamage` holds it, so a
 * preview states the write exactly; `hpEligibility` says whose hit points the tool may adjust; the
 * token reads find an unlinked token's own hit points and statuses, on a live
 * token or in token data kept off the canvas; and `bodyDown` / `combatantDown`
 * say whether a body or a combatant is down, over those reads.
 */
import { GROUP_TYPE, KEEP_HIT_POINTS_OPTION, MODULE_ID, TEMPLATE_TYPE } from "./constants.mjs";

/** The three things done to hit points. */
export const HP_MODE = Object.freeze({ damage: "damage", heal: "heal", set: "set" });

/**
 * Why an actor's hit points are not adjusted here. Each key is also the last
 * part of its label's lang key, hp.reason.<key> under lib's root.
 */
export const HP_REASON = Object.freeze({
  missing: "missing",
  stack: "stack",
  template: "template",
  vehicle: "vehicle",
  noHp: "noHp",
});

/** The lowest value core's `applyDamage` stores. Core's clamp, not a rule. */
const CORE_FLOOR = -99;

const VEHICLE_TYPE = `${MODULE_ID}.vehicle`;

/** Rounding lands on a half exactly when the fractional part equals this. */
const HALF = 0.5;

/** How far a float product may stand off its exact value and still be read as it. */
const FLOAT_SLACK = 1e-9;

/** @typedef {{value?: unknown, max?: unknown}} HitPoints  An actor's hit points as stored; a figure may be missing or no number. */

/**
 * @typedef {object} EffectDataLike  An effect as a document or as its source data.
 * @property {string | null} [id]
 * @property {string | null} [_id]
 * @property {boolean} [disabled]
 * @property {Set<string> | string[] | null} [statuses]
 */

/**
 * @typedef {object} ActorLike  An actor as a document or as its source data.
 * @property {string} [type]
 * @property {object | null | undefined} [system]  a data model or source data; its `hp` is read by `hpOf`
 * @property {{has?: (status: string) => boolean} | null} [statuses]
 * @property {Iterable<EffectDataLike> | null} [effects]
 */

/**
 * @typedef {object} DeltaLike  A token's own changes to its base actor.
 * @property {object | null | undefined} [system]
 * @property {Iterable<EffectDataLike> | null} [effects]
 * @property {() => DeltaLike} [toObject]
 */

/**
 * @typedef {object} TokenLike  A TokenDocument, or plain token data.
 * @property {boolean} [actorLink]
 * @property {ActorLike | null} [actor]
 * @property {ActorLike | null} [baseActor]
 * @property {DeltaLike | null} [delta]
 */

/**
 * @typedef {object} CombatantLike
 * @property {boolean} [isDefeated]
 * @property {boolean} [defeated]
 * @property {TokenLike | null} [token]
 * @property {ActorLike | null} [actor]
 */

/**
 * The hit points a system holds, a data model's or source data's; none where it holds no object there.
 * @param {object | null | undefined} system
 * @returns {HitPoints | null | undefined}
 */
function hpOf(system) {
  if (!system || !("hp" in system)) return undefined;
  const hp = system.hp;
  return typeof hp === "object" ? hp : undefined;
}

/**
 * @param {unknown} n
 * @returns {n is number}
 */
const isNumber = (n) => typeof n === "number" && Number.isFinite(n);

/**
 * @param {unknown} mode
 * @returns {mode is "damage" | "heal" | "set"}
 */
const isHpMode = (mode) => Object.values(HP_MODE).some((known) => known === mode);

/**
 * What a change would do to `hp`: the amount times the multiplier, to the
 * nearest whole (`roundHalfEven`), taken off the value, and the result held
 * between core's floor and the maximum. Healing is damage with the sign
 * reversed. `set` makes the amount the new value, held the same way. `floorAtZero` stops damage at 0 and never raises a value
 * that is already below it.
 *
 * `recorded` is the nonlethal damage the creature carries, and the answer's
 * `nonlethal` what it carries afterwards (RR p. 301). A `nonlethal` damage stops
 * at 0 and adds what it took; a `nonlethal` heal also gives back as much of what
 * is recorded; a `nonlethal` set writes the record and leaves the hit points.
 * Whatever else moves the hit points, the record is never more than is missing,
 * and a creature healed back above 0 carries none.
 *
 * `spare` is the temporary hit points it carries, which damage takes first; the
 * answer's `spare` is what is left of them and `soaked` what they took. A `temporary` change moves them alone.
 *
 * @param {{value?: number|string|null, max?: number|string|null}|null|undefined} hp
 * @param {{mode?: string, amount?: number|string, multiplier?: number|string, floorAtZero?: boolean, nonlethal?: boolean, recorded?: number, temporary?: boolean, spare?: number}} [change]
 * @returns {{before: number, after: number, max: number, delta: number,
 *   crossedDown: boolean, crossedUp: boolean, clamped: boolean, nonlethal: number, spare: number, soaked: number}|null}
 *   null when the hit points or the amount are not numbers
 */
export function planHpChange(hp, { multiplier = 1, floorAtZero = false, nonlethal = false, recorded = 0, ...asked } = {}) {
  const { mode, amount, temporary, spare } = { mode: HP_MODE.damage, amount: 0, temporary: false, spare: 0, ...asked };
  const before = Number(hp?.value);
  const max = Number(hp?.max);
  if (!Number.isFinite(before) || !Number.isFinite(max)) return null;
  const n = parseInt(String(amount), 10);
  const factor = Number(multiplier);
  if (!Number.isFinite(n) || !Number.isFinite(factor)) return null;

  const whole = roundHalfEven(n * factor);
  const left = spareAfter({ mode, temporary, spare, whole, n });
  const soaked = mode === HP_MODE.damage ? spare - left : 0;
  const moved = whole - soaked;
  if (temporary) return { before, after: before, max, delta: 0, crossedDown: false, crossedUp: false, clamped: false, nonlethal: recorded, spare: left, soaked };
  const raw = valueAsked(before, { mode, nonlethal, recorded, moved, n });
  let after = Math.min(Math.max(raw, CORE_FLOOR), max);
  if ((floorAtZero || nonlethal) && mode === HP_MODE.damage) after = Math.max(after, Math.min(before, 0));

  return {
    before,
    after,
    max,
    delta: after - before,
    crossedDown: before > 0 && after <= 0,
    crossedUp: before <= 0 && after > 0,
    clamped: after !== raw,
    nonlethal: recordAfter({ mode, nonlethal, recorded, moved, n }, { before, after, max }),
    spare: left,
    soaked,
  };
}

/**
 * The temporary hit points left after a change, as `planHpChange` states it.
 * @param {{mode: string, temporary: boolean, spare: number, whole: number, n: number}} change
 * @returns {number}
 */
function spareAfter({ mode, temporary, spare, whole, n }) {
  if (mode === HP_MODE.damage) return spare - Math.min(spare, Math.max(0, whole));
  if (!temporary) return spare;
  return Math.max(0, mode === HP_MODE.set ? n : spare + whole);
}

/** @typedef {{mode: string, nonlethal: boolean, recorded: number, moved: number, n: number}} AskedChange  `moved` the amount with its multiplier, `n` as it was given */

/**
 * The value a change asks for, before anything holds it.
 * @param {number} before
 * @param {AskedChange} change
 * @returns {number}
 */
function valueAsked(before, { mode, nonlethal, recorded, moved, n }) {
  if (mode === HP_MODE.set) return nonlethal ? before : n;
  if (mode !== HP_MODE.heal) return before - moved;
  return before + moved + (nonlethal ? Math.min(recorded, Math.max(0, moved)) : 0);
}

/**
 * The nonlethal damage a creature carries after a change, as `planHpChange` states it.
 * @param {AskedChange} change
 * @param {{before: number, after: number, max: number}} hp
 * @returns {number}
 */
function recordAfter({ mode, nonlethal, recorded, moved, n }, { before, after, max }) {
  if (mode === HP_MODE.set && nonlethal) return Math.max(0, n);
  if (mode === HP_MODE.heal && before <= 0 && after > 0) return 0;
  let record = recorded;
  if (nonlethal) record = mode === HP_MODE.heal ? recorded - Math.max(0, moved) : recorded + Math.max(0, before - after);
  return Math.max(0, Math.min(record, max - after));
}

/**
 * A change as it may cross a socket: only the four fields `planHpChange` reads,
 * each checked. A Judge's client builds its write from this and never from what
 * a seat sent, so an unknown mode (which `planHpChange` reads as damage) or a
 * non-number is refused here.
 * @param {unknown} raw
 * @returns {{mode: "damage"|"heal"|"set", amount: number, multiplier: number, floorAtZero: boolean}|null}
 *   null when the mode is none of `HP_MODE` or the amount or multiplier is no number
 */
export function hpChangeOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const change = /** @type {{mode?: unknown, amount?: unknown, multiplier?: unknown, floorAtZero?: unknown}} */ (raw);
  const mode = change.mode;
  if (!isHpMode(mode)) return null;
  const amount = parseInt(String(change.amount), 10);
  const multiplier = change.multiplier === undefined ? 1 : Number(change.multiplier);
  if (!isNumber(amount) || !isNumber(multiplier)) return null;
  return { mode, amount, multiplier, floorAtZero: change.floorAtZero === true };
}

/**
 * A number rounded to the nearest whole, a half to the even whole (`2.5` is 2,
 * `3.5` is 4, `-2.5` is -2): the general rounding, for every figure whose own
 * rule names no other (RR p. 10). A product a float leaves a hair off its half
 * is read as the half.
 * @param {unknown} x
 * @returns {number} NaN or an infinity comes back as it is
 */
export function roundHalfEven(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return n;
  const floor = Math.floor(n);
  const rest = n - floor;
  if (rest < HALF - FLOAT_SLACK) return floor;
  if (rest > HALF + FLOAT_SLACK) return floor + 1;
  return Math.abs(floor) % 2 === 0 ? floor : floor + 1;
}

/**
 * The fields of a stage that its step keeps, so a card can say what the stage
 * was (`defenses.mjs` writes them).
 * @typedef {object} StageDetail
 * @property {string} [band]
 * @property {Iterable<string>} [types]
 * @property {string} [source]
 * @property {string | null} [cite]
 * @property {string} [why]
 * @property {number} [per]
 * @property {number} [dice]
 */

/**
 * A stage that is not a function.
 * @typedef {StageDetail & {key?: string, label?: string, factor?: number | null, minus?: number | null, judge?: boolean}} AmountStage
 */

/** @typedef {StageDetail & {key: string, label?: string, before: number, after: number}} AmountStep */

/** @typedef {(amount: number) => unknown} AmountStageFn  A stage that is a function of the amount so far; its answer is read as a number. */

/** @type {Array<keyof StageDetail>} */
const STEP_DETAIL = ["band", "types", "source", "cite", "why", "per", "dice"];

/**
 * The amount a creature takes from a rolled amount: the save's `fraction`
 * first, then each of `stages` in order, then ONE rounding at the end. A stage
 * is a function of the amount so far, or `{key?, label?, factor}`; a null stage
 * is skipped. A stage that names a `band` is a defense (`defenses.mjs`
 * `defenseStage`): its step is kept even where it changed nothing, and carries
 * the stage's `band`, `types`, `source`, `cite` and `why`. A stage with `judge`
 * A stage with `minus` takes that much off the amount and never below zero
 * (`defenses.mjs` `reductionStage`); it names a `band` like a defense, so its
 * step is kept with its `per`, `dice`, `source` and `cite`. A stage with `judge`
 * set is a case the module does not compute: the answer has `applied: null`,
 * the steps taken so far and the stage as `judge`, and nothing is rounded.
 * No floor is applied: the amount may come out zero.
 *
 * @param {number|string|null|undefined} rolled  the dice's total
 * @param {{fraction?: number|string|null, stages?: Array<AmountStageFn|AmountStage|null>}} [how]
 * @returns {{rolled: number|string|null|undefined, applied: number|null, steps: AmountStep[], judge?: AmountStage}}
 *   `rolled` is the figure as given when it is no number; `steps` lists each stage that changed the amount, then the rounding when it moved it; `applied` is null for a rolled amount that is no number, and for a judge stage
 */
export function amountAfter(rolled, { fraction = 1, stages = [] } = {}) {
  const start = Number(rolled);
  if (!Number.isFinite(start)) return { rolled, applied: null, steps: [] };
  /** @type {AmountStep[]} */
  const steps = [];
  let amount = start;
  /**
   * @param {string} key
   * @param {number} next
   * @param {string} [label]
   * @param {AmountStage|null} [stage]
   */
  const apply = (key, next, label, stage = null) => {
    const kept = keptDetail(stage);
    if (next !== amount || kept) steps.push({ key, ...(label ? { label } : {}), ...kept, before: amount, after: next });
    amount = next;
  };
  const factor = Number(fraction);
  if (Number.isFinite(factor)) apply("fraction", amount * factor);
  for (const [i, stage] of stages.entries()) {
    if (!stage) continue;
    const named = typeof stage === "function" ? null : stage;
    if (named?.judge) return { rolled: start, applied: null, steps, judge: named };
    const next = stageResult(stage, amount);
    if (Number.isFinite(next)) apply(named?.key ?? `stage${i}`, next, named?.label, named);
  }
  apply("round", roundHalfEven(amount));
  return { rolled: start, applied: amount, steps };
}

/**
 * What a stage leaves of the amount: NaN where it names no usable figure.
 * @param {AmountStageFn|AmountStage} stage
 * @param {number} amount
 * @returns {number}
 */
function stageResult(stage, amount) {
  if (typeof stage === "function") return Number(stage(amount));
  if (stage.minus != null) return Math.max(0, amount - stage.minus);
  return amount * Number(stage.factor);
}

/**
 * The detail a step keeps from its stage: those of `STEP_DETAIL` it carries, or
 * null for a stage that names no `band` and takes no `minus`.
 * @param {AmountStage|null} stage
 * @returns {StageDetail|null}
 */
function keptDetail(stage) {
  if (!stage || !(stage.band || stage.minus != null)) return null;
  return Object.fromEntries(STEP_DETAIL.filter((k) => stage[k] != null).map((k) => [k, stage[k]]));
}

/**
 * Why this actor's hit points are not adjusted here, or null when they are.
 * A group holds a representative body rather than the stack's own, a template
 * is a generator, and a vehicle's hit points are kept on a field of its own.
 * An actor with no numeric value and maximum has no hit points.
 * @param {ActorLike|null|undefined} actor
 * @returns {string|null} a key of `HP_REASON`
 */
export function hpEligibility(actor) {
  if (!actor) return HP_REASON.missing;
  if (actor.type === GROUP_TYPE) return HP_REASON.stack;
  if (actor.type === TEMPLATE_TYPE) return HP_REASON.template;
  if (actor.type === VEHICLE_TYPE) return HP_REASON.vehicle;
  const hp = hpOf(actor.system);
  return isNumber(hp?.value) && isNumber(hp.max) ? null : HP_REASON.noHp;
}

/**
 * The hit points a token holds for itself. A live token's are its synthetic
 * actor's. For token data kept off the canvas, each figure comes from the
 * delta, else from the base actor. A linked token's are the base actor's.
 * @param {TokenLike|null|undefined} token a TokenDocument, or plain token data
 * @param {ActorLike|null} [baseActor] the actor the token was made from
 * @returns {{value: number, max: number|null}|null} null when no value is known
 */
export function tokenHitPoints(token, baseActor = null) {
  const base = hpOf(baseActor?.system);
  const held = !token || token.actorLink ? base : unlinkedHitPoints(token, base);
  const value = held?.value;
  const max = held?.max;
  return isNumber(value) ? { value, max: isNumber(max) ? max : null } : null;
}

/**
 * An unlinked token's hit points: its live actor's where that holds a value,
 * else each figure from the delta, else from the base actor's.
 * @param {TokenLike} token
 * @param {HitPoints|null|undefined} base
 * @returns {HitPoints}
 */
function unlinkedHitPoints(token, base) {
  const live = hpOf(token.actor?.system);
  if (live && isNumber(live.value)) return live;
  const own = hpOf(deltaOf(token)?.system);
  return { value: isNumber(own?.value) ? own.value : base?.value, max: isNumber(own?.max) ? own.max : base?.max };
}

/**
 * A token's delta as plain data: a document's `toObject()`, or the data itself.
 * @param {TokenLike} token
 * @returns {DeltaLike|null|undefined}
 */
function deltaOf(token) {
  return token.delta?.toObject?.() ?? token.delta;
}

/**
 * The delta patch that puts token data's own hit points (`tokenHitPoints`)
 * onto a token being created from it: `{system: {hp: {value, max}}}`, or null
 * for a linked token or one with no hit points to read.
 * @param {TokenLike|null|undefined} data
 * @param {ActorLike|null} [baseActor]
 * @returns {{system: {hp: {value: number, max?: number}}}|null}
 */
export function ownHitPointsPatch(data, baseActor = null) {
  if (!data || data.actorLink) return null;
  const hp = tokenHitPoints(data, baseActor);
  if (!hp) return null;
  return { system: { hp: hp.max === null ? { value: hp.value } : { value: hp.value, max: hp.max } } };
}

/**
 * Does this token create keep the hit points its data carries? Core passes
 * `keepId` only for a token that already existed: moved to another scene, cut
 * and pasted between scenes, or brought back by an undo. A caller making a
 * token for a creature it already holds passes `KEEP_HIT_POINTS_OPTION`.
 * @param {{keepId?: unknown, [option: string]: unknown}|null|undefined} options
 * @returns {boolean}
 */
export function keepsOwnHitPoints(options) {
  return Boolean(options?.keepId || options?.[KEEP_HIT_POINTS_OPTION]);
}

/**
 * The delta patch that gives a token being created again the hit points its
 * data carried (`ownHitPointsPatch`), or null. Null for a create that does not
 * keep them (`keepsOwnHitPoints`), for a linked token, and where the pending
 * delta's hit points still match the data's, so only a write made during the
 * create (the system's roll for an unlinked monster) is undone.
 * @param {TokenLike|null|undefined} data the creation data the create was asked for
 * @param {{keepId?: unknown, [option: string]: unknown}|null|undefined} options the create operation's options
 * @param {DeltaLike|null|undefined} pendingDelta the pending token's delta source, after `_preCreate`
 * @param {ActorLike|null} [baseActor] the actor the token was made from
 * @returns {{system: {hp: {value: number, max?: number}}}|null}
 */
export function recreatedHitPointsPatch(data, options, pendingDelta, baseActor = null) {
  if (!keepsOwnHitPoints(options) || !data || data.actorLink) return null;
  const carried = hpOf(data.delta?.system);
  const now = hpOf(pendingDelta?.system);
  if (carried?.value === now?.value && carried?.max === now?.max) return null;
  return ownHitPointsPatch(data, baseActor);
}

/**
 * Does an effect's `statuses` (a Set on a document, an array in data) hold `status`?
 * @param {Set<string>|string[]|null|undefined} statuses
 * @param {string} status
 * @returns {boolean}
 */
const holds = (statuses, status) =>
  statuses instanceof Set ? statuses.has(status) : Array.isArray(statuses) && statuses.includes(status);

/**
 * Does this token carry `status` for itself? A live token answers through
 * its synthetic actor. For token data kept off the canvas, the delta's
 * effects replace the base actor's of the same id and add to the rest, as
 * Foundry merges them. A linked token answers through the base actor.
 * @param {TokenLike|null|undefined} token a TokenDocument, or plain token data
 * @param {ActorLike|null|undefined} baseActor
 * @param {string} status a status id, such as "dead"
 * @returns {boolean}
 */
export function tokenHasStatus(token, baseActor, status) {
  if (!token || token.actorLink) return Boolean(baseActor?.statuses?.has?.(status));
  if (token.actor) return Boolean(token.actor.statuses?.has?.(status));
  /** @type {Map<string|null|undefined, EffectDataLike>} */
  const merged = new Map();
  for (const e of baseActor?.effects ?? []) merged.set(e.id ?? e._id, e);
  for (const e of deltaOf(token)?.effects ?? []) merged.set(e._id, e);
  for (const e of merged.values()) if (!e.disabled && holds(e.statuses, status)) return true;
  return false;
}

/**
 * Why a body is down, or null: `hp` where its hit points are at or below zero,
 * else `defeated` where the defeated status is on it. Hit points come first, so
 * a body that is both reads `hp`.
 *
 * @param {{hp?: number|null, defeated?: boolean}} [body]
 * @returns {"hp"|"defeated"|null}
 */
export function downCause({ hp, defeated } = {}) {
  if (isNumber(hp) && hp <= 0) return "hp";
  return defeated === true ? "defeated" : null;
}

/**
 * Core's special status ids, or undefined where `CONFIG` or the table is not there (an offline suite).
 * @returns {{DEFEATED?: string}|undefined}
 */
function specialStatuses() {
  return typeof CONFIG === "undefined" ? undefined : CONFIG.specialStatusEffects;
}

/**
 * Whether a body is down, and why (`downCause`): its hit points at or below
 * zero (`tokenHitPoints`) or the defeated status core's tracker reads
 * (`tokenHasStatus`, over `CONFIG.specialStatusEffects.DEFEATED`, "dead" where
 * core names none). The one test of a body being down; core's
 * `Combatant#isDefeated` reads the status alone, so a body at zero hit points
 * and unmarked is down here and not there.
 * @param {TokenLike|null} token a TokenDocument, plain token data, or null for an actor on no token
 * @param {ActorLike|null} [baseActor] the actor the token was made from, or the actor itself with no token; the token's own when omitted
 * @returns {"hp"|"defeated"|null} null when it stands
 */
export function bodyDown(token, baseActor = token?.baseActor ?? null) {
  const status = specialStatuses()?.DEFEATED ?? "dead";
  return downCause({ hp: tokenHitPoints(token, baseActor)?.value ?? null, defeated: tokenHasStatus(token, baseActor, status) });
}

/**
 * Whether a combatant is out of the fight: the tracker marks it defeated
 * (`isDefeated`, which core derives from the defeated status) or its body is
 * down (`bodyDown`).
 * @param {CombatantLike|null} combatant
 * @returns {boolean}
 */
export function combatantDown(combatant) {
  if (!combatant) return false;
  if (combatant.isDefeated === true || combatant.defeated === true) return true;
  return bodyDown(combatant.token ?? null, combatant.token?.baseActor ?? combatant.actor ?? null) !== null;
}

/** The marks of a creature that gave up or was taken alive: out of the fight and still living. */
export const YIELDED = Object.freeze(["surrendered", "captured"]);

/**
 * Whether a combatant is marked surrendered or captured.
 * @param {CombatantLike|null} combatant
 * @returns {boolean}
 */
export function combatantYielded(combatant) {
  const token = combatant?.token ?? null;
  return YIELDED.some((status) => tokenHasStatus(token, token?.baseActor ?? combatant?.actor ?? null, status));
}

/**
 * Whether a combatant fights no more: down, surrendered or captured.
 * @param {CombatantLike|null} combatant
 * @returns {boolean}
 */
export const outOfFight = (combatant) => combatantDown(combatant) || combatantYielded(combatant);
