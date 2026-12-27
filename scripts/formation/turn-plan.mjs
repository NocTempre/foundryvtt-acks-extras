/* global game, foundry, ChatMessage */
/**
 * The turn plan on the table: what each party member spends a stationary
 * dungeon turn on (JJ ch. 2, Sequence of Play, the Delve stage's first step).
 *
 * Storage is the party actor's `flags["acks-extras"].turnPlan`, lib's plan shape
 * (`lib/turn-activities.mjs`): one entry per member, no entry meaning the member
 * keeps watch. Only a GM client writes it; a player's lock is the `plan` request
 * (`player-requests.mjs`), and the refusal they see is computed on their own
 * client from the same registrations, so those register on every client at init.
 *
 * The formation registers the delve's own activities (RR ch. 6): the two
 * searches, listening and bashing as group checks rolled together on one card
 * for the members who chose them; the two Trapbreaking columns against a trap
 * the party has found; and Rest. Each answers a length of one turn, except the
 * hasty search, listening and a bash, which are a round. A door within reach
 * is the choices of `door-plan.mjs`, listed under the door's name, and a
 * secret door is listed to a Judge only.
 *
 * The Advance turn and Rest presses resolve the plan (`resolvePlanTurn`), in
 * `runPlanTurn`'s order: the clock spends the turn once and every roll after it
 * is made with `spend: false`. An activity that declares `length: "round"`
 * resolves on the Round press instead (`resolvePlanRound`), spending no time of
 * its own, and on the next Turn or Rest if no Round press reached it. A move
 * cancels the open entries (`cancelPlanForMove`); a fight cancels the
 * single-turn ones and keeps the multi-turn ones' progress, on one card
 * (`cancelPlanForCombat`).
 */
import { atBase } from "./base-logic.mjs";
import { MODULE_ID } from "./constants.mjs";
import { makeLoc, unset } from "../lib/util.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { warmBorrowedClasses } from "../abilities/ability-rolls.mjs";
import {
  REST_KEY,
  cancelForCombat,
  listTurnActivities,
  offeredActivities,
  partyRest,
  registerTurnActivity,
  turnActivity,
} from "../lib/turn-activities.mjs";
import { cancelForMove, lockForJudge, lockForMember, memberBlock, queueGroup, runPlanRound, runPlanTurn } from "./turn-plan-logic.mjs";
import { getFormation, getMemberActor, getPartyActor, hasEndurance, isDown, isHurried, memberActorById, realMembers } from "./formation-model.mjs";
import { PARTY_CHECKS, resolveCheck, rollPartyCheck } from "./party-rolls.mjs";
import { advanceTurns, postNotesCard } from "./turn-engine.mjs";
import { attemptDisarm, disarmGate, disarmRefusal, knownPlacementsNear } from "./trap-zone.mjs";
import { postThrowCard } from "./turn-throw.mjs";
import { DOOR_ORDER, doorRefusalHeld, flushDoorGroup, isDoorGroup, isDoorKey, postDoorsCard } from "./door-plan.mjs";
import { locksNear, seatOf } from "./door-reach.mjs";

/** The party actor's flag holding the plan. */
export const PLAN_FLAG = "turnPlan";

const loc = makeLoc("ACKS-FORMATION");

/** The delve's group checks: the activity key is the `PARTY_CHECKS` key it rolls. */
const GROUP_CHECKS = Object.freeze({
  searchHasty: "hasty",
  searchMethodical: "methodical",
  listen: "hasty",
  dungeonbashing: "hasty",
});

/**
 * The group checks that last a round and resolve on the Round press, the ones
 * `PARTY_CHECKS` prices as `consumesRound`: a hasty search, listening and a
 * bash (RR pp. 265, 267).
 */
const ROUND_GROUPS = new Set(["searchHasty", "listen", "dungeonbashing"]);

/**
 * What a hand changed about a member's own throw on the plan's board, or null.
 * @param {{id: string}} actor
 * @param {{edits?: import("../lib/throw-dialog.mjs").ThrowEdits|null}} ctx
 */
const editOf = (actor, ctx) => ctx.edits?.[actor.id] ?? null;

/** The two Trapbreaking columns, by activity key. */
const TRAPBREAKS = Object.freeze({ trapbreakHasty: "hasty", trapbreakMethodical: "methodical" });

/* -------------------------------------------- */
/*  Storage                                     */
/* -------------------------------------------- */

/** The stored plan, as a copy the caller may change; `{}` with no party actor or no plan. */
export function readPlan(formation) {
  const raw = getPartyActor(formation)?.getFlag?.(MODULE_ID, PLAN_FLAG);
  return raw && typeof raw === "object" ? foundry.utils.deepClone(raw) : {};
}

/**
 * Write the plan whole. A plain update merges, so an entry the new plan lacks
 * would survive it: the flag is replaced outright, and an empty plan removes it.
 * Nothing is written when the plan is unchanged.
 * @returns {Promise<boolean>} whether a write was made
 */
async function writePlan(formation, plan) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  const before = actor.getFlag(MODULE_ID, PLAN_FLAG) ?? {};
  if (JSON.stringify(before) === JSON.stringify(plan ?? {})) return false;
  const update = Object.keys(plan ?? {}).length
    ? { [`flags.${MODULE_ID}.${PLAN_FLAG}`]: foundry.data.operators.ForcedReplacement.create(plan) }
    : { [`flags.${MODULE_ID}.${PLAN_FLAG}`]: unset() };
  await actor.update(update);
  return true;
}

/**
 * Write only the entries named, each at its own path under the plan flag and in
 * one update, so a lock another seat makes at the same time keeps its entry
 * (`writePlan` replaces the whole flag). An entry replaces what was stored for
 * that member outright; a null removes it. Nothing is written for an entry
 * already as stored.
 * @param {object} formation
 * @param {Object<string, object|null>} entries Actor id to the entry to store, or null to remove.
 * @returns {Promise<boolean>} whether a write was made
 */
async function writeEntries(formation, entries) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  const stored = actor.getFlag(MODULE_ID, PLAN_FLAG) ?? {};
  const update = {};
  for (const [id, entry] of Object.entries(entries)) {
    if (entry == null ? !(id in stored) : JSON.stringify(stored[id]) === JSON.stringify(entry)) continue;
    update[`flags.${MODULE_ID}.${PLAN_FLAG}.${id}`] = entry == null ? unset() : foundry.data.operators.ForcedReplacement.create(entry);
  }
  if (!Object.keys(update).length) return false;
  await actor.update(update);
  return true;
}

/* -------------------------------------------- */
/*  The formation's activities                  */
/* -------------------------------------------- */

/** The record of an actor in the party, or null. */
const memberOf = (formation, actorId) => realMembers(formation).find((m) => m.actorId === actorId) ?? null;

/**
 * Whether a member already used a once-per-turn activity this turn, outside
 * the plan. Listening is limited only while the party moves (RR ch. 6), which
 * a move already refuses, so this holds the party check's own mark.
 */
const usedThisTurn = (formation) => (_actorId, key) =>
  key === "listen" && Boolean(formation.clock?.movedThisTurn) && formation.clock.lastListenTurn === formation.clock.turnsTotal;

/** Register a party check the members who chose it roll together. */
function registerGroupCheck(checkKey, pace) {
  const cfg = PARTY_CHECKS[checkKey];
  registerTurnActivity({
    key: checkKey,
    pace,
    ...(ROUND_GROUPS.has(checkKey) ? { length: "round" } : {}),
    label: cfg.label,
    oncePerTurn: Boolean(cfg.oncePerTurn),
    options: () => [{}],
    turns: () => 1,
    blocked: (actor, _option, ctx) => {
      if (cfg.blockedWhenHurried && ctx.formation && isHurried(ctx.formation)) return "hurried";
      return resolveCheck(actor, cfg) ? null : "noThrow";
    },
    resolve: (actor, _option, ctx) => queueGroup(ctx, checkKey, actor.id),
  });
}

/** Register a Trapbreaking column, one option per trap the party has found within reach. */
function registerTrapbreak(key, mode) {
  const cfg = PARTY_CHECKS[key];
  const near = (ctx) => (ctx.formation ? knownPlacementsNear(ctx.formation) : []);
  registerTurnActivity({
    key,
    pace: mode,
    label: cfg.label,
    options: (_actor, ctx) => near(ctx).map((p) => ({ id: p.uuid, kind: p.kind, ...(p.kind === "thing" ? { place: p.doc?.name ?? "" } : {}) })),
    turns: () => 1,
    blocked: (actor, option, ctx) => {
      const refusal = disarmRefusal(near(ctx).find((p) => p.uuid === option.id) ?? null, actor, mode);
      return refusal ? `trap:${refusal}` : null;
    },
    // The question of what to do with a beaten trap goes to the user who locked the entry.
    // A Judge's lock is written only past a soft refusal (`judgeTrapRefusal`), so the throw
    // is made past it too; an entry a player locked is refused again if it still holds.
    resolve: (actor, option, ctx, entry) =>
      attemptDisarm(getFormation(ctx.formation.id) ?? ctx.formation, actor, {
        mode,
        targetUuid: option.id,
        spend: false,
        extra: editOf(actor, ctx)?.by ?? 0,
        edit: editOf(actor, ctx),
        askUserId: entry?.by ?? null,
        judge: game.users?.get?.(entry?.by)?.isGM === true,
      }),
  });
}

/**
 * The reason a Judge's lock of a Trapbreaking row stays refused with, or null
 * where the refusal may be worked past. It is `disarmGate`'s block for a Judge,
 * the gate `attemptDisarm` enforces, so a lock is written only where the throw
 * will then be made: a refusal about the trap (spent, not found, no trap) holds
 * for a Judge as it does for a player, and a refusal about the character (the
 * soft ones, `SOFT_REFUSALS`) is warned past. Null for any other activity's
 * reason.
 * @param {string} reason The refusal the lock met (`trap:<code>` on a Trapbreaking row).
 * @param {string} key The activity the lock chose.
 * @param {Actor|null} actor
 * @param {object|null} placement The trap the row is aimed at, or null for none found.
 * @returns {string|null}
 */
export function judgeTrapRefusal(reason, key, actor, placement) {
  const mode = TRAPBREAKS[key];
  if (!mode || typeof reason !== "string" || !reason.startsWith("trap:")) return null;
  const { block } = disarmGate(placement, actor, mode, { judge: true });
  return block ? `trap:${block}` : null;
}

/**
 * Register the delve's activities. Called once at init on every client: the
 * column and a player's refusal read them where the plan is shown.
 */
export function registerFormationActivities() {
  for (const [key, pace] of Object.entries(GROUP_CHECKS)) registerGroupCheck(key, pace);
  for (const [key, mode] of Object.entries(TRAPBREAKS)) registerTrapbreak(key, mode);
  registerTurnActivity({
    key: REST_KEY,
    pace: "methodical",
    label: "ACKS-FORMATION.plan.activity.rest",
    options: () => [{}],
    turns: () => 1,
    // The rest itself is the turn's: `partyRest` decides it before the clock moves.
    resolve: () => ({ rested: true }),
  });
}

/* -------------------------------------------- */
/*  Locking                                     */
/* -------------------------------------------- */

/** The member's own state, as `memberBlock` reads it. */
function memberState(formation, actorId) {
  const member = memberOf(formation, actorId);
  const actor = member ? getMemberActor(member) : null;
  return {
    actor,
    state: {
      member: actor ? member : null,
      moved: Boolean(formation.clock?.movedThisTurn),
      inCombat: Boolean(formation.combat?.active),
      down: actor ? isDown(actor, member) : false,
    },
  };
}

/**
 * The context a lock's registrants read: the party, the member, the plan so far
 * and the seat the lock is for. A relayed lock runs on a Judge's client, so the
 * locker's own seat (`by`) decides what is listed to it, a secret door included.
 */
function lockCtx(formation, member, by, plan = readPlan(formation)) {
  return { formation, member, plan, user: seatOf(by ?? null) };
}

/** The lock against a plan, written nowhere. */
function lockAgainst(formation, plan, { actorId, key, option = null, by = null }) {
  const { actor, state } = memberState(formation, actorId);
  return lockForMember(
    plan,
    { actorId, actor, key, option, by, usedThisTurn: usedThisTurn(formation), ctx: lockCtx(formation, state.member, by, plan) },
    state,
  );
}

/**
 * Loads the class Items a throw these members hold borrows from, which a lock's figures read.
 * A caller of `planRefusal` for an activity whose `turns` or `blocked` reads a throw awaits it first; Rest reads none.
 * @param {Parameters<typeof memberState>[0]} formation
 * @param {Parameters<typeof memberState>[1][]} actorIds
 * @returns {Promise<void>}
 */
export async function warmPlanMembers(formation, actorIds) {
  for (const actorId of actorIds) await warmBorrowedClasses(memberState(formation, actorId).actor);
}

/**
 * Why this lock would be refused, or null: the same decision `lockPlan` makes,
 * for a player's own client, which the relay answers nothing to.
 * @returns {{reason: string, missing: string[]}|null}
 */
export function planRefusal(formation, request) {
  const result = lockAgainst(formation, readPlan(formation), request);
  return result.ok ? null : { reason: result.reason, missing: result.missing };
}

/**
 * Lock a member's choice into the stored plan, on a GM client.
 * @param {object} formation
 * @param {{actorId: string, key: string, option?: string|null, by?: string|null}} request
 *   `by` is the id of the user who locked it.
 * @returns {Promise<{ok: true, entry: object}|{ok: false, reason: string, missing: string[]}>}
 */
export async function lockPlan(formation, request) {
  await warmPlanMembers(formation, [request.actorId]);
  const result = lockAgainst(formation, readPlan(formation), request);
  if (!result.ok) return result;
  await writeEntries(formation, { [request.actorId]: result.entry });
  return { ok: true, entry: result.entry };
}

/**
 * Lock one choice for several members, on a GM client, in one write. Each is
 * decided as `lockPlan` decides it, and a refusal stands for its member alone.
 * @param {object} formation
 * @param {string[]} actorIds
 * @param {{key: string, option?: string|null, by?: string|null}} choice
 * @returns {Promise<{locked: {actorId: string, entry: object}[], refused: {actorId: string, reason: string, missing: string[]}[]}>}
 */
export async function lockPlanMany(formation, actorIds, { key, option = null, by = null }) {
  await warmPlanMembers(formation, actorIds);
  const plan = readPlan(formation);
  const locked = [];
  const refused = [];
  for (const actorId of actorIds) {
    const result = lockAgainst(formation, plan, { actorId, key, option, by });
    if (result.ok) locked.push({ actorId, entry: result.entry });
    else refused.push({ actorId, reason: result.reason, missing: result.missing });
  }
  await writeEntries(formation, Object.fromEntries(locked.map(({ actorId, entry }) => [actorId, entry])));
  return { locked, refused };
}

/**
 * The Judge's own lock, on a GM client: a refusal a player would get is
 * written past and answered as `warned`, except the ones nothing can be built
 * from and a Trapbreaking refusal the throw would meet again (`lockForJudge`). Only the Judge's press calls this; the relay's write
 * for a player is `lockPlan`, which refuses.
 * @param {object} formation
 * @param {{actorId: string, key: string, option?: string|null, by?: string|null}} request
 * @returns {Promise<{ok: true, entry: object, warned: {reason: string, missing: string[]}|null}
 *   |{ok: false, reason: string, missing: string[]}>}
 */
export async function lockPlanAsJudge(formation, request) {
  await warmPlanMembers(formation, [request.actorId]);
  const { actor, state } = memberState(formation, request.actorId);
  const result = lockForJudge(
    readPlan(formation),
    { ...request, actor, usedThisTurn: usedThisTurn(formation), ctx: lockCtx(formation, state.member, request.by) },
    state,
    {
      offered: actor ? offeredActivities(actor, lockCtx(formation, state.member, request.by)) : [],
      said: (reason) => reasonText(reason, actor),
      held: (reason, asked) =>
        judgeTrapRefusal(reason, asked.key, actor, knownPlacementsNear(formation).find((p) => p.uuid === asked.option) ?? null) ?? doorRefusalHeld(reason),
    },
  );
  if (!result.ok) return result;
  await writeEntries(formation, { [request.actorId]: result.entry });
  return { ok: true, entry: result.entry, warned: result.warned };
}

/** Take a member's entry out of the stored plan, on a GM client: they keep watch again. */
export async function unlockPlan(formation, actorId) {
  return writeEntries(formation, { [actorId]: null });
}

/* -------------------------------------------- */
/*  Resolution                                  */
/* -------------------------------------------- */

/** The members who take part in the turn: in the party, not left behind, detached or down. */
function takingPart(formation) {
  return realMembers(formation)
    .filter((m) => !m.left && !m.detached)
    .filter((m) => {
      const actor = getMemberActor(m);
      return actor && !isDown(actor, m);
    })
    .map((m) => m.actorId);
}

/**
 * Advance the turn with the plan: the Advance turn and Rest presses, and a
 * player's rest request. The clock spends one turn, resting when the Judge
 * pressed Rest or every member who owes rest chose it; the plan counts down and
 * is written stamped; each due entry resolves through its own activity, and each
 * group check is rolled once, for the members who chose it, on one card.
 * Round-length entries still due resolve first (`resolvePlanRound`), so one no
 * Round press reached resolves here once and is not counted down and rolled
 * again by the turn: it is stamped, and this turn's count drops it.
 * @param {object} formation
 * @param {object} [opts]
 * @param {boolean} [opts.resting] The Judge's own Rest.
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits|null} [opts.edits] figures changed on the override board, by member; each activity that throws reads its own from `ctx.edits`
 * @returns {Promise<object|null>} `runPlanTurn`'s answer, with `round`, the
 *   round resolution's answer; null off a GM client
 */
export async function resolvePlanTurn(formation, { resting = false, edits = null } = {}) {
  if (!game.user.isGM || !formation) return null;
  const fid = formation.id;
  /** @type {Record<string, {resolvedTurn?: number | null} | undefined>} */
  const inHand = readPlan(formation);
  // Whoever has something in hand keeps the party where it stands.
  const still = takingPart(formation).some((/** @type {string} */ id) => inHand[id] && inHand[id].resolvedTurn == null);
  const round = await resolvePlanRound(formation, { edits });
  const outcome = await runPlanTurn({
    plan: readPlan(formation),
    memberIds: takingPart(formation),
    endures: (id) => hasEndurance(memberActorById(formation, id)),
    forcedRest: resting,
    spendTurn: ({ resting: rests }) => advanceTurns(formation, 1, rests ? { resting: true } : { reason: "plan", still }),
    turnOf: () => (getFormation(fid) ?? formation).clock.turnsTotal,
    writePlan: (plan) => writePlan(getFormation(fid) ?? formation, plan),
    actorOf: (id) => (memberOf(getFormation(fid) ?? formation, id) ? memberActorById(getFormation(fid) ?? formation, id) : null),
    ctx: { formation, edits },
    flush: (groups) => flushGroups(getFormation(fid) ?? formation, groups),
  });
  await postUnresolved(formation, outcome.results);
  await postThrowCard(formation, outcome.results);
  await postDoorsCard(formation, outcome.results, outcome.flushed);
  return { ...outcome, round };
}

/**
 * Resolve the round-length entries still due, on the manual Round press (the
 * Dungeon tab's Round, after its round advance) and ahead of a Turn or Rest
 * press's own resolution. An activity is round-length when its declaration
 * carries `length: "round"`; an entry of any other activity is left as it is.
 * The press spends no clock time: the round it follows is already spent, and
 * each due entry is stamped at the clock's current turn before it resolves, so
 * the next Turn or Rest drops it and rolls nothing twice. Group checks the
 * entries queued roll once on one card, as a turn's do.
 * @param {object} formation
 * @param {{edits?: import("../lib/throw-dialog.mjs").ThrowEdits|null}} [opts] as `resolvePlanTurn`'s
 * @returns {Promise<{turn: number, due: object[], progressed: object[], results: object[], flushed: *}|null>}
 *   `runPlanTurn`'s answer shape without the rest fields (`results` is the
 *   caller's); null off a GM client
 */
export async function resolvePlanRound(formation, { edits = null } = {}) {
  if (!game.user.isGM || !formation) return null;
  const fid = formation.id;
  const current = () => getFormation(fid) ?? formation;
  await warmPlanMembers(formation, takingPart(formation));
  const outcome = await runPlanRound({
    plan: readPlan(formation),
    memberIds: takingPart(formation),
    turn: current().clock.turnsTotal,
    isRound: (key) => turnActivity(key)?.length === "round",
    writePlan: (plan) => writePlan(current(), plan),
    actorOf: (id) => (memberOf(current(), id) ? memberActorById(current(), id) : null),
    ctx: { formation, edits },
    flush: (groups) => flushGroups(current(), groups),
  });
  await postUnresolved(formation, outcome.results);
  await postThrowCard(formation, outcome.results);
  await postDoorsCard(formation, outcome.results, outcome.flushed);
  return outcome;
}

/** Roll each queued group check once, for the members queued on it. */
async function flushGroups(formation, groups) {
  const rolled = {};
  for (const [checkKey, only] of groups) {
    rolled[checkKey] = isDoorGroup(checkKey)
      ? await flushDoorGroup(formation, checkKey, only)
      : await rollPartyCheck(formation, checkKey, { only, spend: false });
  }
  return rolled;
}

/** One warning card on the Judges' notes for every entry that did not resolve; nothing for none. */
async function postUnresolved(formation, results) {
  const unresolved = results.filter((r) => r.status !== "resolved");
  if (!unresolved.length) return;
  await postNotesCard(formation, unresolved.map((r) => ({
    type: "warn",
    text: loc(`plan.${r.status}`, {
      name: memberActorById(formation, r.actorId)?.name ?? "?",
      activity: activityLabel(r.key),
    }),
  })));
}

/* -------------------------------------------- */
/*  Interruptions                               */
/* -------------------------------------------- */

/**
 * A fight takes the party mid-turn: every open single-turn entry is cancelled,
 * a multi-turn entry keeps its progress, and one card says which. Nothing is
 * posted for an empty plan. See docs/formation/DECISIONS.md,
 * "The turn plan is the party's, and only Turn and Rest resolve it".
 */
export async function cancelPlanForCombat(formation) {
  if (!game.user.isGM || !formation) return null;
  const { plan, cancelled, kept } = cancelForCombat(readPlan(formation));
  if (!cancelled.length && !kept.length) return { cancelled, kept };
  await writePlan(formation, plan);
  const row = ({ actorId, entry }, outcome) => ({
    name: memberActorById(formation, actorId)?.name ?? "?",
    detail: activityLabel(entry.key),
    total: entry.remaining,
    outcome,
    emphasis: "neutral",
  });
  const content = renderRollCard({
    title: loc("plan.combat.title"),
    subtitle: formation.name,
    note: loc("plan.combat.note"),
    labels: { total: loc("plan.combat.turnsLeft") },
    sections: [{
      rows: [
        ...cancelled.map((c) => row(c, loc("plan.combat.cancelled"))),
        ...kept.map((k) => row(k, loc("plan.combat.kept"))),
      ],
    }],
  });
  await ChatMessage.create({ content, speaker: { alias: formation.name } });
  return { cancelled, kept };
}

/** The party moved: every open entry ends, and the table is told whose. */
export async function cancelPlanForMove(formation) {
  if (!game.user.isGM || !formation) return null;
  const { plan, cancelled } = cancelForMove(readPlan(formation));
  if (!cancelled.length) return { cancelled };
  await writePlan(formation, plan);
  const names = cancelled.map(({ actorId }) => memberActorById(formation, actorId)?.name ?? "?").join(", ");
  await ChatMessage.create({
    content: `<div class="acks-formation-card"><em>${foundry.utils.escapeHTML(loc("plan.moved", { names }))}</em></div>`,
    speaker: { alias: formation.name },
  });
  return { cancelled };
}

/* -------------------------------------------- */
/*  The column                                  */
/* -------------------------------------------- */

/** Whether a lang key exists; false where the localization cannot say. */
const hasKey = (key) => (typeof game.i18n?.has === "function" ? game.i18n.has(key) : false);

/** An activity's name; a key nothing registered reads as itself. */
export function activityLabel(key) {
  const label = turnActivity(key)?.label ?? `ACKS-FORMATION.plan.activity.${key}`;
  return hasKey(label) ? game.i18n.localize(label) : key;
}

/**
 * The declaration of the registrant whose `reasons.prefix` starts this reason,
 * or null. A registrant declares `reasons: {prefix, root}` on its activity
 * (scene search: the prefix `scene:` and its own lang root): every refusal it
 * answers as `<prefix><code>` is worded by the lang key `<root>.<code>`.
 */
function reasonsOf(reason) {
  if (typeof reason !== "string") return null;
  for (const def of listTurnActivities()) {
    const { prefix, root } = def.reasons ?? {};
    if (typeof prefix === "string" && prefix && typeof root === "string" && root && reason.startsWith(prefix)) {
      return { prefix, root };
    }
  }
  return null;
}

/**
 * A refusal as the column and the warning say it. A trap's refusal is the trap
 * dialog's own line; a registrant's prefixed refusal (`reasons`, above) is its
 * own lang root's, `<root>.other` when its code has no line of its own, lib's
 * generic line when it has neither; the party's reasons are the formation's;
 * lib's are lib's; anything else is the generic line. A refusal for a figure
 * nobody imported, a registrant's `<prefix>notImported` included, has no words
 * and answers an empty string.
 */
export function reasonText(reason, actor = null) {
  const name = actor?.name ?? "";
  if (reason === "notImported") return "";
  if (typeof reason === "string" && reason.startsWith("trap:")) {
    return game.i18n.format(`ACKS-FORMATION.traps.refuse.${reason.slice(5)}`, { name });
  }
  const own = reasonsOf(reason);
  if (own) {
    const code = reason.slice(own.prefix.length);
    if (code === "notImported") return "";
    for (const key of [`${own.root}.${code}`, `${own.root}.other`]) {
      if (hasKey(key)) return game.i18n.format(key, { name });
    }
    return game.i18n.localize("ACKS-LIB.turnActivity.reason.other");
  }
  for (const key of [`ACKS-FORMATION.plan.reason.${reason}`, `ACKS-LIB.turnActivity.reason.${reason}`]) {
    if (hasKey(key)) return game.i18n.format(key, { name });
  }
  return game.i18n.localize("ACKS-LIB.turnActivity.reason.other");
}

/**
 * An option's name in the select: the activity, and which choice it is. A trap
 * option names its target as the Trapbreaking dialog does (a trap thing by its
 * place's name, a wall and a zone by their kind); any other option whose
 * registrant gave it a string `label` shows that, localized when it is a lang key
 * that exists and as text otherwise (a name assembled at render). An option with
 * a `group` (a door's name) names it as the Trapbreaking target is named.
 */
export function optionLabel(row) {
  const base = activityLabel(row.key);
  const group = row.option?.group;
  if (typeof group === "string" && group) return `${base} (${group})`;
  const kind = row.option?.kind;
  if (kind) {
    const target = kind === "wall" ? loc("traps.targetWall") : kind === "thing" ? loc("traps.targetThing", { place: row.option.place ?? "" }) : loc("traps.targetZone");
    return `${base} (${target})`;
  }
  const label = row.option?.label;
  if (typeof label === "string" && label) return `${base} (${hasKey(label) ? game.i18n.localize(label) : label})`;
  return base;
}

/**
 * The words a public declaration names a locked choice by: the activity, and the
 * door's name where the choice is at a door, read from a listing that is no
 * Judge's, so a secret door's name is never in it.
 * @param {object} formation
 * @param {{actorId: string, key: string, option?: string|null}} request
 * @returns {string}
 */
export function declaredActivity(formation, { actorId, key, option = null }) {
  const actor = game.actors.get(actorId);
  const member = memberOf(formation, actorId);
  if (!actor || !member) return activityLabel(key);
  const rows = offeredActivities(actor, { formation, member, plan: readPlan(formation), user: { isGM: false } });
  const row = rows.find((r) => r.key === key && (r.option?.id ?? null) === (option ?? null));
  return row?.option?.group ? optionLabel(row) : activityLabel(key);
}

/**
 * The Turn plan tab: one row per member, what they have
 * locked or that they keep watch, what stops them choosing, and the choices
 * they have, for the seats that may choose for them.
 * @returns {{rows: object[], rest: {rests: boolean, chose: number, missing: string[]}|null}}
 */
export function planView(formation) {
  const plan = readPlan(formation);
  const ctx = { formation, plan, user: game.user, doorMemo: new Map() };
  const rows = realMembers(formation).filter((member) => !atBase(member)).map((member) => {
    const actor = getMemberActor(member);
    const owned = actor?.isOwner ?? false;
    const { state } = memberState(formation, member.actorId);
    const blockId = memberBlock(state);
    const entry = plan[member.actorId] ?? null;
    let offeredRows = null;
    const offered = () => (offeredRows ??= offeredActivities(actor, { ...ctx, member }));
    const view = {
      actorId: member.actorId,
      name: actor?.name ?? game.i18n.localize("ACKS-FORMATION.app.missingActor"),
      canControl: game.user.isGM || owned,
      block: blockId ? reasonText(blockId, actor) : null,
      entry: null,
      options: [],
      groups: [],
      hasChoices: false,
    };
    if (entry) {
      const done = entry.resolvedTurn != null;
      const by = entry.by ? game.users.get(entry.by)?.name ?? "" : "";
      const chosen = actor ? offered().find((row) => row.key === entry.key && (row.option?.id ?? "") === (entry.option ?? "")) : null;
      // A door's name and figure come from the viewer's own listing, never from the stored door: a seat that is not listed the door reads the activity alone.
      const figure = chosen?.option?.group ? turnActivity(entry.key)?.figure?.(actor, chosen.option, ctx) ?? null : null;
      view.entry = {
        // A choice that carries a tip of its own (an ability throw) is named by its option; the others by their activity.
        label: chosen?.option?.tip ? optionLabel(chosen) : activityLabel(entry.key),
        // A door no longer offered (opened since) is named from the viewer's own listing of every door, so a Player is never told a secret one's name.
        where: chosen?.option?.group ?? (isDoorKey(entry.key) ? locksNear(formation, { user: game.user }).find((d) => d.id === entry.option)?.label ?? "" : ""),
        figure,
        done,
        remaining: entry.remaining,
        turns: entry.turns,
        multi: (entry.turns ?? 1) > 1,
        tip: game.i18n.format(by ? "ACKS-FORMATION.plan.entryTipBy" : "ACKS-FORMATION.plan.entryTip", {
          remaining: entry.remaining,
          turns: entry.turns ?? entry.remaining,
          by,
        }),
        // A choice's own tip (an ability throw's length and page).
        what: chosen?.option?.tip ?? "",
      };
    }
    // The Judge is offered the choices a refusal would hide or grey out, and
    // locks one with a warning (`lockPlanAsJudge`); only a choice with no
    // length stays out of reach for every seat.
    const judge = game.user.isGM;
    if (actor && view.canControl && (!blockId || judge)) {
      const doorRank = (key) => DOOR_ORDER.indexOf(key);
      const choices = offered().map((row) => {
        const why = row.blocked ? reasonText(row.blocked.reason, actor) : null;
        // Inside a door's group its name is the group's, so the option says the act alone.
        const name = row.option?.group ? activityLabel(row.key) : optionLabel(row);
        return {
          group: row.option?.group ?? "",
          key: row.key,
          value: `${row.key}|${row.option?.id ?? ""}`,
          tip: row.option?.tip ?? "",
          label: why ? `${name} — ${why}` : name,
          disabled: (!judge && Boolean(row.blocked)) || row.turns == null,
          selected: Boolean(entry) && entry.key === row.key && (entry.option ?? "") === (row.option?.id ?? ""),
        };
      });
      view.options = choices.filter((c) => !c.group);
      // One group per door, in the order the doors were listed, each in the doors' own order of choices.
      const byDoor = new Map();
      for (const c of choices.filter((x) => x.group)) byDoor.set(c.group, [...(byDoor.get(c.group) ?? []), c]);
      view.groups = [...byDoor].map(([label, list]) => ({ label, options: list.sort((a, b) => doorRank(a.key) - doorRank(b.key)) }));
      view.hasChoices = choices.length > 0;
    }
    return view;
  });
  const chose = rows.filter((r) => plan[r.actorId]?.key === REST_KEY).length;
  let rest = null;
  if (chose) {
    const decision = partyRest(plan, takingPart(formation), { endures: (id) => hasEndurance(memberActorById(formation, id)) });
    rest = {
      rests: decision.rests,
      missing: decision.missing.map((id) => memberActorById(formation, id)?.name ?? "?").join(", "),
    };
  }
  return { rows, rest };
}

/**
 * The line a row carries after a Lock press: the Judge's warning, "a player
 * would be refused: <reason>", or the refusal a player is shown beside the
 * row. Null when the refusal has no words (a figure nobody imported).
 * @param {"warned"|"refused"} kind
 * @param {string} reason A refusal id.
 * @param {Actor|null} actor The member the row is for.
 * @param {number} turn The clock's turn the note belongs to.
 * @returns {{kind: string, text: string, turn: number}|null}
 */
export function planNote(kind, reason, actor, turn) {
  // The lang line ends the reason's sentence itself, so the reason's own full stop goes.
  const said = reasonText(reason, actor).replace(/\.\s*$/, "");
  return said ? { kind, text: loc(`plan.${kind}`, { reason: said }), turn } : null;
}

/**
 * Put a sheet's held row notes onto the plan view's rows. A note outlives the
 * re-render its press causes and no longer than the turn it was made on, and a
 * warning no longer than its entry (a move, a fight or an unlock clears the
 * entry); one that has lapsed is dropped from `notes`, a `Map` keyed by actor id.
 * @param {{rows: object[]}|null} plan `planView`'s result
 * @param {Map<string, object>} notes
 * @param {number} turn The clock's current turn.
 */
export function attachPlanNotes(plan, notes, turn) {
  for (const row of plan?.rows ?? []) {
    const note = notes.get(row.actorId);
    if (!note) continue;
    if (note.turn !== turn || (note.kind === "warned" && !row.entry)) notes.delete(row.actorId);
    else row.note = { kind: note.kind, text: note.text };
  }
}

/** The `key|option` a column select carries, split; null for an empty pick. */
export function parsePick(value) {
  if (typeof value !== "string" || !value.includes("|")) return null;
  const [key, option] = value.split("|", 2);
  return key ? { key, option: option || null } : null;
}
