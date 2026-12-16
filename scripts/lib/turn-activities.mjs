// @ts-check
/**
 * The turn plan's registry and its pure helpers: what a party member can spend a
 * stationary turn on, and the arithmetic of choosing it, counting it down and
 * resolving it (JJ ch. 2, Sequence of Play).
 *
 * A feature declares an activity with `registerTurnActivity`. The registry holds
 * the declaration and calls it back; it never knows what a search, a cast or a
 * harvest is. The plan is a plain object, `{[actorId]: entry}`, an entry being
 * `{key, option, remaining, turns, by, advancedTurn?, resolvedTurn?}`. Every
 * helper takes a plan and answers a new one, so the owner of the storage writes
 * the answer in one update and nothing here touches a document.
 *
 * A member with no entry keeps watch: that is the default, and it is no entry.
 * Rest is an activity like any other, registered by whoever owns it under
 * `REST_KEY`, and `partyRest` is the one place that says when the choices add up
 * to a rest.
 *
 * A length past one turn is a printed value, so the registry never supplies one:
 * `turns` answers the imported figure, or null for "not imported", and an option
 * whose length is null cannot be locked.
 *
 * `turn`, in `advanceTurn`, is any finite number the owner reads from its clock
 * once per turn: it differs from one turn to the next and is the same on a
 * repeat call for one turn. The helpers stamp it and compare it for equality,
 * nothing more. Which turn a use "this turn" belongs to is the owner's to say,
 * so `lockActivity` takes it as a predicate rather than reading the plan.
 *
 * Foundry-free. A registrant that throws is contained at every call: a gate that
 * throws refuses (never opens), an option list that throws offers nothing, a
 * resolution that throws is reported failed.
 */
import { MODULE_ID } from "./constants.mjs";

/** The key the party-rest decision looks for; whoever registers Rest registers it under this key. */
export const REST_KEY = "rest";

/** The paces an activity declares (JJ ch. 2, Sequence of Play). */
export const TURN_PACES = Object.freeze(["hasty", "methodical"]);

/**
 * The reason ids this module itself refuses with. A registrant's `blocked` adds
 * its own, so a consumer maps an id it does not know to a generic line rather
 * than assuming this list is closed.
 */
export const TURN_REASONS = Object.freeze({
  unknownActivity: "unknownActivity",
  unknownOption: "unknownOption",
  faulted: "faulted",
  alreadyUsed: "alreadyUsed",
  notImported: "notImported",
  unknownActor: "unknownActor",
});

/**
 * A choice an activity offers: an `id` (omitted for an activity's single
 * choice) and anything else the registrant wants, notably `confirm: "judge"`
 * for a choice the Judge confirms on the card. The registry passes it through untouched.
 * @typedef {{id?: string | null, [field: string]: unknown}} TurnOption
 */

/**
 * @typedef {object} BlockedReason
 * @property {string} reason
 * @property {string[]} [missing] What the member lacks.
 */

/** @typedef {string | BlockedReason | false | null | undefined} BlockedAnswer */

/**
 * A plan entry: what a member chose and how far along it is.
 * @typedef {object} PlanEntry
 * @property {string} key
 * @property {string | null} [option]
 * @property {number} remaining
 * @property {number} [turns]
 * @property {string | null} [by]
 * @property {number} [seq] The lock order, one past the latest when it was locked.
 * @property {number} [advancedTurn]
 * @property {number} [resolvedTurn]
 */

/** @typedef {Record<string, PlanEntry>} TurnPlan  Entries by actor id. */

/** @typedef {{actorId: string, entry: PlanEntry}} DueEntry */

/**
 * @typedef {object} TurnActivityDef
 * @property {string} key Names the activity; unique per feature.
 * @property {"hasty"|"methodical"} pace Carried, never interpreted.
 * @property {(actor: Actor.Implementation, ctx: object) => TurnOption[]} options The choices this
 *   member has. The registry passes an option through untouched.
 * @property {(actor: Actor.Implementation, option: TurnOption, ctx: object) => number|null} turns
 *   The length in whole turns, a positive integer, or null when the figure is
 *   not imported. Any other answer reads as null; rounding a printed length to
 *   whole turns is the registrant's, who has read the page.
 * @property {(actor: Actor.Implementation, option: TurnOption, ctx: object) => BlockedAnswer} [blocked]
 *   Why this member cannot take this choice now: a reason id, or `{reason,
 *   missing}` where `missing` names what the member lacks. Null or absent means
 *   free to take it.
 * @property {(actor: Actor.Implementation, option: TurnOption, ctx: object, entry: PlanEntry) => unknown} resolve Runs the
 *   activity when its last turn ends; awaited by `resolveDue`. `entry` is the
 *   plan entry being resolved, so a resolver can read who locked it (`entry.by`).
 * @property {boolean} [oncePerTurn] A member who already used this activity this
 *   turn is refused a second (`lockActivity`'s `usedThisTurn` says who did).
 * @property {Array<(item: Item.Implementation, roll: object, ctx: object) => unknown>} [covers]
 *   Tests naming the ability throws that are already offered elsewhere on the
 *   table, by this activity's own choices or by its feature's other surfaces;
 *   only an answer of `true` names one. A generic ability throw leaves out
 *   every throw any registration covers (`isCoveredThrow`).
 */

/** @typedef {TurnActivityDef & {oncePerTurn: boolean}} StoredActivity */

/**
 * Registered activities by key; a Map iterates in insertion order.
 * @type {Map<string, StoredActivity>}
 */
const activities = new Map();

/**
 * Throws a TypeError naming what a declaration lacks.
 * @param {Partial<TurnActivityDef>} def
 * @returns {asserts def is TurnActivityDef}
 */
function assertDeclaration(def) {
  const { key, pace, options, turns, resolve } = def;
  if (typeof key !== "string" || !key) throw new TypeError("registerTurnActivity: an activity needs a key");
  if (typeof pace !== "string" || !TURN_PACES.includes(pace)) {
    throw new TypeError(`registerTurnActivity: activity "${key}" needs a pace of ${TURN_PACES.join(" or ")}`);
  }
  /** @type {Array<[string, unknown]>} */
  const required = [["options", options], ["turns", turns], ["resolve", resolve]];
  for (const [name, fn] of required) {
    if (typeof fn !== "function") throw new TypeError(`registerTurnActivity: activity "${key}" needs an ${name} function`);
  }
  if (def.blocked != null && typeof def.blocked !== "function") {
    throw new TypeError(`registerTurnActivity: activity "${key}" has a blocked that is not a function`);
  }
  if (def.covers != null && (!Array.isArray(def.covers) || def.covers.some((test) => typeof test !== "function"))) {
    throw new TypeError(`registerTurnActivity: activity "${key}" has a covers that is not a list of functions`);
  }
}

/**
 * Register an activity a member can spend a stationary turn on.
 *
 * A key already registered is replaced in place, keeping its position. The
 * registry outlives a window or a sheet: register once, at `init`. Fields the
 * registry does not name are kept on the stored declaration untouched.
 * @param {Partial<TurnActivityDef>} [def]
 * @returns {() => boolean} Unregisters this declaration; a no-op once another
 *   declaration has replaced it under the key.
 */
export function registerTurnActivity(def = {}) {
  assertDeclaration(def);
  const { key } = def;
  const stored = Object.freeze({ ...def, oncePerTurn: def.oncePerTurn === true });
  activities.set(key, stored);
  return () => (activities.get(key) === stored ? activities.delete(key) : false);
}

/**
 * Whether some registered activity's `covers` names this ability throw. A test
 * that throws counts as not naming it.
 * @param {Item.Implementation} item The ability holding the throw.
 * @param {object} roll The throw.
 * @param {object} [ctx] Passed to every test.
 * @returns {boolean}
 */
export function isCoveredThrow(item, roll, ctx = {}) {
  for (const def of activities.values()) {
    for (const test of def.covers ?? []) {
      if (safely(def, "covers", () => test(item, roll, ctx) === true, false)) return true;
    }
  }
  return false;
}

/**
 * One registered activity.
 * @param {string} key
 * @returns {StoredActivity|null} the stored declaration, or null
 */
export function turnActivity(key) {
  return activities.get(key) ?? null;
}

/**
 * Every registered activity, in registration order.
 * @returns {StoredActivity[]}
 */
export function listTurnActivities() {
  return [...activities.values()];
}

/**
 * An option's id, with an omitted id read as null.
 * @param {TurnOption} option
 * @returns {string|null}
 */
const idOf = (option) => option.id ?? null;

/**
 * A registrant callback's answer, or `fallback` after logging a throw.
 * @template T
 * @param {{key: string}} def
 * @param {string} what
 * @param {() => T} fn
 * @param {T} fallback
 * @returns {T}
 */
function safely(def, what, fn, fallback) {
  try {
    return fn();
  } catch (error) {
    console.error(`${MODULE_ID} | turn activity "${def.key}" threw in ${what}`, error);
    return fallback;
  }
}

/**
 * `blocked`'s answer as null or `{reason, missing}`; an answer of any other shape refuses as faulted.
 * @param {BlockedAnswer} answer
 * @returns {{reason: string, missing: string[]}|null}
 */
function normalizeBlocked(answer) {
  if (answer == null || answer === false) return null;
  if (typeof answer === "string") return { reason: answer || TURN_REASONS.faulted, missing: [] };
  if (typeof answer.reason === "string" && answer.reason) {
    return { reason: answer.reason, missing: Array.isArray(answer.missing) ? [...answer.missing] : [] };
  }
  return { reason: TURN_REASONS.faulted, missing: [] };
}

/**
 * A length as a positive whole number of turns, or null for anything else.
 * @param {unknown} answer
 * @returns {number|null}
 */
function normalizeTurns(answer) {
  return typeof answer === "number" && Number.isInteger(answer) && answer > 0 ? answer : null;
}

/**
 * What the member's choice of this option comes to: its length and whatever blocks it.
 * @param {StoredActivity} def
 * @param {Actor.Implementation} actor
 * @param {TurnOption} option
 * @param {object} ctx
 * @returns {{turns: number|null, blocked: {reason: string, missing: string[]}|null}}
 */
function evaluate(def, actor, option, ctx) {
  const faulted = { reason: TURN_REASONS.faulted, missing: [] };
  /** @type {number|null} */
  let turns;
  try {
    turns = normalizeTurns(def.turns(actor, option, ctx));
  } catch (error) {
    console.error(`${MODULE_ID} | turn activity "${def.key}" threw in turns`, error);
    return { turns: null, blocked: faulted };
  }
  const { blocked: gate } = def;
  const blocked = gate ? safely(def, "blocked", () => normalizeBlocked(gate(actor, option, ctx)), faulted) : null;
  return { turns, blocked };
}

/**
 * @param {unknown} o
 * @returns {o is TurnOption}
 */
const isOption = (o) => Boolean(o) && typeof o === "object";

/**
 * An activity's options for one member; one that throws or answers no array offers nothing.
 * @param {StoredActivity} def
 * @param {Actor.Implementation} actor
 * @param {object} ctx
 * @returns {TurnOption[]}
 */
function optionsOf(def, actor, ctx) {
  /** @type {unknown} */
  const list = safely(def, "options", () => def.options(actor, ctx), []);
  return Array.isArray(list) ? list.filter(isOption) : [];
}

/**
 * @typedef {object} OfferedActivity
 * @property {string} key
 * @property {"hasty"|"methodical"} pace
 * @property {boolean} oncePerTurn
 * @property {TurnOption} option The registrant's object.
 * @property {number|null} turns Null is "not imported".
 * @property {{reason: string, missing: string[]}|null} blocked Null is free to take.
 */

/**
 * Everything this member could spend a turn on, as a column would list it.
 * @param {Actor.Implementation} actor
 * @param {object} ctx Passed to every registrant callback.
 * @returns {OfferedActivity[]} one row per option, in registration order
 */
export function offeredActivities(actor, ctx = {}) {
  /** @type {OfferedActivity[]} */
  const rows = [];
  for (const def of activities.values()) {
    for (const option of optionsOf(def, actor, ctx)) {
      rows.push({ key: def.key, pace: def.pace, oncePerTurn: def.oncePerTurn, option, ...evaluate(def, actor, option, ctx) });
    }
  }
  return rows;
}

/**
 * Lock a member's choice into the plan, replacing whatever they had chosen.
 *
 * Refuses, in this order: an unregistered activity, an option the member is not
 * offered, a blocked choice, a once-per-turn activity this member already used
 * this turn, a length that is not imported. Nothing is written on a refusal.
 * @param {TurnPlan|null|undefined} plan
 * @param {object} request
 * @param {string} request.actorId Keys the entry.
 * @param {Actor.Implementation} request.actor Passed to the registrant.
 * @param {string} request.key
 * @param {string|null} [request.option] The option's id; omitted for an activity's single choice.
 * @param {string|null} [request.by] Who locked it, kept on the entry.
 * @param {(actorId: string, key: string) => boolean} [request.usedThisTurn] Whether
 *   the member already used the activity this turn, by the owner's own reckoning
 *   of the turn: what the plan resolved and any use outside it. Asked only of an
 *   `oncePerTurn` activity; absent, nobody has used anything.
 * @param {object} [request.ctx] Passed to every registrant callback.
 * @returns {{ok: true, plan: TurnPlan, entry: PlanEntry}|{ok: false, reason: string, missing: string[]}}
 */
export function lockActivity(plan, { actorId, actor, key, option = null, by, usedThisTurn, ctx = {} }) {
  /**
   * @param {string} reason
   * @param {string[]} [missing]
   * @returns {{ok: false, reason: string, missing: string[]}}
   */
  const refuse = (reason, missing = []) => ({ ok: false, reason, missing });
  const def = turnActivity(key);
  if (!def) return refuse(TURN_REASONS.unknownActivity);
  const chosen = optionsOf(def, actor, ctx).find((o) => idOf(o) === (option ?? null));
  if (!chosen) return refuse(TURN_REASONS.unknownOption);
  const { turns, blocked } = evaluate(def, actor, chosen, ctx);
  if (blocked) return refuse(blocked.reason, blocked.missing);
  if (def.oncePerTurn && usedThisTurn?.(actorId, key)) return refuse(TURN_REASONS.alreadyUsed);
  if (turns == null) return refuse(TURN_REASONS.notImported, ["turns"]);
  const entry = { key, option: option ?? null, remaining: turns, turns, by: by ?? null, seq: nextLockSeq(plan) };
  return { ok: true, plan: { ...plan, [actorId]: entry }, entry };
}

/**
 * The `seq` a lock written now takes: one past the latest of the plan's entries,
 * so it orders locks across a re-lock that keeps its member's key where it was.
 * @param {TurnPlan|null|undefined} plan
 * @returns {number}
 */
export function nextLockSeq(plan) {
  return 1 + Math.max(0, ...Object.values(plan ?? {}).map((entry) => lockSeq(entry) ?? 0));
}

/**
 * An entry's lock order, or null for an entry that carries none.
 * @param {PlanEntry|null|undefined} entry
 * @returns {number|null}
 */
function lockSeq(entry) {
  const seq = entry?.seq;
  return typeof seq === "number" && Number.isFinite(seq) ? seq : null;
}

/**
 * Take a member's entry out of the plan, so they keep watch again.
 * @param {TurnPlan|null|undefined} plan
 * @param {string} actorId
 * @returns {TurnPlan} the plan without the entry; the same plan when there was none
 */
export function unlockActivity(plan, actorId) {
  if (!plan || !(actorId in plan)) return plan ?? {};
  const { [actorId]: _gone, ...rest } = plan;
  return rest;
}

/**
 * Count the plan down by one turn.
 *
 * Each entry loses a turn; one that reaches zero is due and is STAMPED
 * `resolvedTurn = turn` in the plan this returns. The owner writes that plan
 * before resolving anything: a stamped entry is done, so a resolution is never
 * run twice. A second call with the same `turn` changes nothing (a counted
 * entry carries `advancedTurn`, a stamped one its stamp), and an entry stamped
 * in any other turn is finished and leaves the plan.
 * @param {TurnPlan|null|undefined} plan
 * @param {number} turn A finite number, once per turn (see the file header); throws otherwise.
 * @returns {{plan: TurnPlan, due: DueEntry[], progressed: DueEntry[]}} `due` are the stamped
 *   entries to resolve, `progressed` the multi-turn entries that have turns left.
 */
export function advanceTurn(plan, turn) {
  if (!Number.isFinite(turn)) throw new TypeError("advanceTurn: turn must be a finite number");
  /** @type {TurnPlan} */
  const next = {};
  /** @type {DueEntry[]} */
  const due = [];
  /** @type {DueEntry[]} */
  const progressed = [];
  for (const [actorId, entry] of Object.entries(plan ?? {})) {
    if (entry.resolvedTurn != null) {
      if (entry.resolvedTurn === turn) next[actorId] = entry;
      continue;
    }
    if (entry.advancedTurn === turn) {
      next[actorId] = entry;
      continue;
    }
    const remaining = Math.max(0, entry.remaining - 1);
    /** @type {PlanEntry} */
    const moved = { ...entry, remaining, advancedTurn: turn };
    if (remaining === 0) {
      moved.resolvedTurn = turn;
      due.push({ actorId, entry: moved });
    } else {
      progressed.push({ actorId, entry: moved });
    }
    next[actorId] = moved;
  }
  return { plan: next, due, progressed };
}

/**
 * Cancel what a combat interrupts: an unresolved entry locked for a single turn
 * is cancelled, a multi-turn entry keeps its progress. An entry already stamped
 * this turn is done and is in neither list.
 * @param {TurnPlan|null|undefined} plan
 * @returns {{plan: TurnPlan, cancelled: DueEntry[], kept: DueEntry[]}} the lists are what the one group
 *   note card names.
 */
export function cancelForCombat(plan) {
  /** @type {TurnPlan} */
  const next = {};
  /** @type {DueEntry[]} */
  const cancelled = [];
  /** @type {DueEntry[]} */
  const kept = [];
  for (const [actorId, entry] of Object.entries(plan ?? {})) {
    if (entry.resolvedTurn != null) {
      next[actorId] = entry;
    } else if ((entry.turns ?? entry.remaining) <= 1) {
      cancelled.push({ actorId, entry });
    } else {
      next[actorId] = entry;
      kept.push({ actorId, entry });
    }
  }
  return { plan: next, cancelled, kept };
}

/**
 * @typedef {object} ResolvedEntry
 * @property {string} actorId
 * @property {string} key
 * @property {string|null} option
 * @property {"resolved"|"dropped"|"failed"} status
 * @property {string} [reason]
 * @property {unknown} [result]
 * @property {unknown} [error]
 */

/**
 * Orders due entries by lock order, an entry with none last.
 * @param {DueEntry} a
 * @param {DueEntry} b
 * @returns {number}
 */
function byLockOrder(a, b) {
  const first = lockSeq(a.entry) ?? Infinity;
  const second = lockSeq(b.entry) ?? Infinity;
  if (first === second) return 0;
  return first < second ? -1 : 1;
}

/**
 * Run each due entry's activity, one at a time, in the order the entries were
 * locked (an entry with no `seq` after those that have one, in plan order).
 *
 * An entry whose activity or option no longer exists, or whose member is gone,
 * is dropped, not failed: the thing it was working on is not there to resolve.
 * A resolve that throws is logged and reported failed; it never stops the rest.
 * @param {DueEntry[]|null|undefined} due From `advanceTurn`.
 * @param {object} [context]
 * @param {(actorId: string) => Actor.Implementation|null} [context.actorOf] Absent, no member is found and every entry drops.
 * @param {object} [context.ctx] Passed to the registrant.
 * @returns {Promise<ResolvedEntry[]>}
 */
export async function resolveDue(due, { actorOf, ctx = {} } = {}) {
  /** @type {ResolvedEntry[]} */
  const out = [];
  const inLockOrder = [...(due ?? [])].sort(byLockOrder);
  for (const { actorId, entry } of inLockOrder) {
    const base = { actorId, key: entry.key, option: entry.option ?? null };
    const def = turnActivity(entry.key);
    const actor = actorOf?.(actorId) ?? null;
    if (!def) {
      out.push({ ...base, status: "dropped", reason: TURN_REASONS.unknownActivity });
    } else if (!actor) {
      out.push({ ...base, status: "dropped", reason: TURN_REASONS.unknownActor });
    } else {
      const option = optionsOf(def, actor, ctx).find((o) => idOf(o) === base.option);
      if (!option) {
        out.push({ ...base, status: "dropped", reason: TURN_REASONS.unknownOption });
        continue;
      }
      try {
        out.push({ ...base, status: "resolved", result: await def.resolve(actor, option, ctx, entry) });
      } catch (error) {
        console.error(`${MODULE_ID} | turn activity "${def.key}" threw in resolve`, error);
        out.push({ ...base, status: "failed", error });
      }
    }
  }
  return out;
}

/**
 * Whether this turn is a party rest (RR ch. 6, Rest and Recuperation).
 *
 * Every member who owes rest chose Rest, and at least one member chose it: a
 * party of members who owe none is not rested by nobody choosing. A member owes
 * rest unless `endures` says they have the endurance capability; a member's
 * choice counts whether or not they owed. Read before `advanceTurn`, while the
 * choices are still entries.
 * @param {Partial<TurnPlan>|null|undefined} plan
 * @param {string[]|null|undefined} actorIds The members who take part; down or absent ones are left out by the caller.
 * @param {object} [options]
 * @param {(actorId: string) => boolean} [options.endures] The capability, as a passed-in predicate.
 * @param {string} [options.restKey] Defaults to `REST_KEY`.
 * @returns {{rests: boolean, owing: string[], chose: string[], missing: string[]}}
 *   `owing` owe rest, `chose` chose Rest, `missing` owe it and did not choose it.
 */
export function partyRest(plan, actorIds, { endures = () => false, restKey = REST_KEY } = {}) {
  const ids = actorIds ?? [];
  const owing = ids.filter((id) => !endures(id));
  const chose = ids.filter((id) => {
    const entry = plan?.[id];
    return entry?.key === restKey && entry.resolvedTurn == null;
  });
  const missing = owing.filter((id) => !chose.includes(id));
  return { rests: chose.length > 0 && missing.length === 0, owing, chose, missing };
}
