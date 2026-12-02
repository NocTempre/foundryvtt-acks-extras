/**
 * Hit-point arithmetic and reads, Foundry-free. `planHpChange` computes what
 * core's `AcksActor#applyDamage` would write, so a preview states the write
 * exactly; `hpEligibility` says whose hit points the tool may adjust; the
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

const isNumber = (n) => typeof n === "number" && Number.isFinite(n);

/**
 * What a change would do to `hp`, computed the way core's `applyDamage`
 * computes it: the amount times the multiplier, rounded up, taken off the
 * value, and the result held between core's floor and the maximum. Healing is
 * core's damage with the sign reversed. `set` makes the amount the new value,
 * held the same way. `floorAtZero` stops damage at 0 and never raises a value
 * that is already below it.
 *
 * @param {{value: number, max: number}} hp
 * @param {{mode?: string, amount?: number|string, multiplier?: number, floorAtZero?: boolean}} [change]
 * @returns {{before: number, after: number, max: number, delta: number,
 *   crossedDown: boolean, crossedUp: boolean, clamped: boolean}|null}
 *   null when the hit points or the amount are not numbers
 */
export function planHpChange(hp, { mode = HP_MODE.damage, amount = 0, multiplier = 1, floorAtZero = false } = {}) {
  const before = Number(hp?.value);
  const max = Number(hp?.max);
  if (!Number.isFinite(before) || !Number.isFinite(max)) return null;
  const n = parseInt(amount, 10);
  const factor = Number(multiplier);
  if (!Number.isFinite(n) || !Number.isFinite(factor)) return null;

  let raw;
  if (mode === HP_MODE.set) raw = n;
  else raw = before - Math.ceil((mode === HP_MODE.heal ? -n : n) * factor);
  let after = Math.min(Math.max(raw, CORE_FLOOR), max);
  if (floorAtZero && mode === HP_MODE.damage) after = Math.max(after, Math.min(before, 0));

  return {
    before,
    after,
    max,
    delta: after - before,
    crossedDown: before > 0 && after <= 0,
    crossedUp: before <= 0 && after > 0,
    clamped: after !== raw,
  };
}

/**
 * A change as it may cross a socket: only the four fields `planHpChange` reads,
 * each checked. A Judge's client builds its write from this and never from what
 * a seat sent, so an unknown mode (which `planHpChange` reads as damage) or a
 * non-number is refused here.
 * @param {object} raw
 * @returns {{mode: string, amount: number, multiplier: number, floorAtZero: boolean}|null}
 *   null when the mode is none of `HP_MODE` or the amount or multiplier is no number
 */
export function hpChangeOf(raw) {
  if (!raw || typeof raw !== "object" || !Object.values(HP_MODE).includes(raw.mode)) return null;
  const amount = parseInt(raw.amount, 10);
  const multiplier = raw.multiplier === undefined ? 1 : Number(raw.multiplier);
  if (!isNumber(amount) || !isNumber(multiplier)) return null;
  return { mode: raw.mode, amount, multiplier, floorAtZero: raw.floorAtZero === true };
}

/**
 * A number rounded to the nearest whole, a half to the even whole (`2.5` is 2,
 * `3.5` is 4, `-2.5` is -2). `planHpChange` rounds up as core does; this is
 * the rounding an amount a spell applies takes.
 */
export function roundHalfEven(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return n;
  const floor = Math.floor(n);
  const rest = n - floor;
  if (rest < 0.5) return floor;
  if (rest > 0.5) return floor + 1;
  return Math.abs(floor) % 2 === 0 ? floor : floor + 1;
}

/** The fields of a stage that its step keeps, so a card can say what the stage was (`defenses.mjs` writes them). */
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
 * @param {number} rolled  the dice's total
 * @param {{fraction?: number, stages?: Array<Function|{key?: string, label?: string, factor?: number, judge?: boolean}|null>}} [how]
 * @returns {{rolled: number, applied: number|null, steps: Array<{key: string, label?: string, before: number, after: number}>, judge?: object}}
 *   `steps` lists each stage that changed the amount, then the rounding when it moved it; `applied` is null for a rolled amount that is no number, and for a judge stage
 */
export function amountAfter(rolled, { fraction = 1, stages = [] } = {}) {
  const start = Number(rolled);
  if (!Number.isFinite(start)) return { rolled, applied: null, steps: [] };
  const steps = [];
  let amount = start;
  const apply = (key, next, label, stage = null) => {
    const kept = stage?.band || stage?.minus != null ? Object.fromEntries(STEP_DETAIL.filter((k) => stage[k] != null).map((k) => [k, stage[k]])) : null;
    if (next !== amount || kept) steps.push({ key, ...(label ? { label } : {}), ...(kept ?? {}), before: amount, after: next });
    amount = next;
  };
  const factor = Number(fraction);
  if (Number.isFinite(factor)) apply("fraction", amount * factor);
  for (const [i, stage] of stages.entries()) {
    if (!stage) continue;
    if (stage.judge) return { rolled: start, applied: null, steps, judge: stage };
    const next =
      typeof stage === "function" ? Number(stage(amount)) : stage?.minus != null ? Math.max(0, amount - Number(stage.minus)) : amount * Number(stage?.factor);
    if (Number.isFinite(next)) apply(stage?.key ?? `stage${i}`, next, stage?.label, typeof stage === "function" ? null : stage);
  }
  apply("round", roundHalfEven(amount));
  return { rolled: start, applied: amount, steps };
}

/**
 * Why this actor's hit points are not adjusted here, or null when they are.
 * A group holds a representative body rather than the stack's own, a template
 * is a generator, and a vehicle's hit points are kept on a field of its own.
 * An actor with no numeric value and maximum has no hit points.
 * @returns {string|null} a key of `HP_REASON`
 */
export function hpEligibility(actor) {
  if (!actor) return HP_REASON.missing;
  if (actor.type === GROUP_TYPE) return HP_REASON.stack;
  if (actor.type === TEMPLATE_TYPE) return HP_REASON.template;
  if (actor.type === VEHICLE_TYPE) return HP_REASON.vehicle;
  const hp = actor.system?.hp;
  return isNumber(hp?.value) && isNumber(hp?.max) ? null : HP_REASON.noHp;
}

/**
 * The hit points a token holds for itself. A live token's are its synthetic
 * actor's. For token data kept off the canvas, each figure comes from the
 * delta, else from the base actor. A linked token's are the base actor's.
 * @param {object} token a TokenDocument, or plain token data
 * @param {object} [baseActor] the actor the token was made from
 * @returns {{value: number, max: number|null}|null} null when no value is known
 */
export function tokenHitPoints(token, baseActor = null) {
  const base = baseActor?.system?.hp;
  let value;
  let max;
  if (!token || token.actorLink) {
    value = base?.value;
    max = base?.max;
  } else if (isNumber(token.actor?.system?.hp?.value)) {
    ({ value, max } = token.actor.system.hp);
  } else {
    const delta = token.delta?.toObject?.() ?? token.delta;
    const own = delta?.system?.hp;
    value = isNumber(own?.value) ? own.value : base?.value;
    max = isNumber(own?.max) ? own.max : base?.max;
  }
  return isNumber(value) ? { value, max: isNumber(max) ? max : null } : null;
}

/**
 * The delta patch that puts token data's own hit points (`tokenHitPoints`)
 * onto a token being created from it: `{system: {hp: {value, max}}}`, or null
 * for a linked token or one with no hit points to read.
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
 */
export function keepsOwnHitPoints(options) {
  return !!(options?.keepId || options?.[KEEP_HIT_POINTS_OPTION]);
}

/**
 * The delta patch that gives a token being created again the hit points its
 * data carried (`ownHitPointsPatch`), or null. Null for a create that does not
 * keep them (`keepsOwnHitPoints`), for a linked token, and where the pending
 * delta's hit points still match the data's, so only a write made during the
 * create (the system's roll for an unlinked monster) is undone.
 * @param {object} data the creation data the create was asked for
 * @param {object} [options] the create operation's options
 * @param {object} [pendingDelta] the pending token's delta source, after `_preCreate`
 * @param {object} [baseActor] the actor the token was made from
 */
export function recreatedHitPointsPatch(data, options, pendingDelta, baseActor = null) {
  if (!keepsOwnHitPoints(options) || !data || data.actorLink) return null;
  const carried = data.delta?.system?.hp;
  const now = pendingDelta?.system?.hp;
  if (carried?.value === now?.value && carried?.max === now?.max) return null;
  return ownHitPointsPatch(data, baseActor);
}

/** Does an effect's `statuses` (a Set on a document, an array in data) hold `status`? */
const holds = (statuses, status) =>
  statuses instanceof Set ? statuses.has(status) : Array.isArray(statuses) && statuses.includes(status);

/**
 * Does this token carry `status` for itself? A live token answers through
 * its synthetic actor. For token data kept off the canvas, the delta's
 * effects replace the base actor's of the same id and add to the rest, as
 * Foundry merges them. A linked token answers through the base actor.
 * @param {object} token a TokenDocument, or plain token data
 * @param {object} [baseActor]
 * @param {string} status a status id, such as "dead"
 */
export function tokenHasStatus(token, baseActor, status) {
  if (!token || token.actorLink) return !!baseActor?.statuses?.has?.(status);
  if (token.actor) return !!token.actor.statuses?.has?.(status);
  const merged = new Map();
  for (const e of baseActor?.effects ?? []) merged.set(e.id ?? e._id, e);
  const delta = token.delta?.toObject?.() ?? token.delta;
  for (const e of delta?.effects ?? []) merged.set(e._id, e);
  for (const e of merged.values()) if (!e.disabled && holds(e.statuses, status)) return true;
  return false;
}

/**
 * Why a body is down, or null: `hp` where its hit points are at or below zero,
 * else `defeated` where the defeated status is on it. Hit points come first, so
 * a body that is both reads `hp`.
 *
 * @param {{hp: number|null, defeated: boolean}} body
 * @returns {"hp"|"defeated"|null}
 */
export function downCause({ hp, defeated } = {}) {
  if (isNumber(hp) && hp <= 0) return "hp";
  return defeated === true ? "defeated" : null;
}

/**
 * Whether a body is down, and why (`downCause`): its hit points at or below
 * zero (`tokenHitPoints`) or the defeated status core's tracker reads
 * (`tokenHasStatus`, over `CONFIG.specialStatusEffects.DEFEATED`, "dead" where
 * core names none). The one test of a body being down; core's
 * `Combatant#isDefeated` reads the status alone, so a body at zero hit points
 * and unmarked is down here and not there.
 * @param {object|null} token a TokenDocument, plain token data, or null for an actor on no token
 * @param {object|null} [baseActor] the actor the token was made from, or the actor itself with no token; the token's own when omitted
 * @returns {"hp"|"defeated"|null} null when it stands
 */
export function bodyDown(token, baseActor = token?.baseActor ?? null) {
  const status = globalThis.CONFIG?.specialStatusEffects?.DEFEATED ?? "dead";
  return downCause({ hp: tokenHitPoints(token, baseActor)?.value ?? null, defeated: tokenHasStatus(token, baseActor, status) });
}

/**
 * Whether a combatant is out of the fight: the tracker marks it defeated
 * (`isDefeated`, which core derives from the defeated status) or its body is
 * down (`bodyDown`).
 * @param {object|null} combatant
 */
export function combatantDown(combatant) {
  if (!combatant) return false;
  if (combatant.isDefeated === true || combatant.defeated === true) return true;
  return bodyDown(combatant.token ?? null, combatant.token?.baseActor ?? combatant.actor ?? null) !== null;
}
