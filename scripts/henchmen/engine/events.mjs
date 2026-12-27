/* global game, ui, foundry, Hooks, ChatMessage, libWrapper */
/**
 * Loyalty & morale automation (RR 166-167).
 *
 * GM-prompt-first with secret rolls: watchers on the GM client detect
 * calamities (hp crossing ≤0 on a managed hireling) and level gains, then
 * whisper the GM an event card with [Roll Loyalty (secret)] / [Waive]
 * buttons (the `autoRollCalamity` setting collapses prompt→roll on a GM's
 * seat; the throw is a Judge secret and never opens elsewhere). Bookkeeping
 * lands in the HenchmanRecord ledgers; the resulting effective loyalty (base +
 * permanents + employer CHA + employer effects) is written back to core
 * `system.retainer.loyalty` so the system's own button agrees.
 *
 * Wages: fall due when a month of the world's calendar ends (JJ p. 98), one
 * payday for every hireling and unit; a per-employer whisper offers [Pay] /
 * [Mark missed]; missed wages are calamities (RR 166). A wage clock is the
 * world time of a month's start (`lastPaidTime`), so the months owed are the
 * calendar month starts passed since it (`monthsBetween`); a calendar with no
 * month list owes nothing.
 */
import { MODULE_ID, HOOKS, FLAG_RECORD, FLAG_WAGE_REMINDED, LOYALTY_WRITE_OPTION } from "../constants.mjs";
import { isPrimaryGM, locOr } from "../../lib/util.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import {
  effectiveLoyalty, loyaltyDeltaForOutcome, outcomeLeavesService, reasonKey, insistPenalty, insistPenaltyIsJudges,
  loyaltyChange, LOYALTY_CHANGES, loyaltyStartOf, startFromSheet, isTamperingEntry, penaltyDelta, penaltyKindsOf, penaltyReason,
} from "../rules/loyalty.mjs";
import { isHenchman, moraleParts } from "../rules/service.mjs";
import { optCite, optResultText, wageFallbackInHand } from "../rules/tables.mjs";
import { henchmenSets, refuseQuiet, refuseSay, refuseStatus } from "../rules.mjs";
import { optOrigin } from "../../lib/tables.mjs";
import { levelMoraleBumps } from "../rules/wages.mjs";
import { settleHirelingWage, wageTermsOf } from "../wage-figure.mjs";
import { BEGRUDGED_ACTION, begrudgeTask, postBegrudged } from "./begrudged-task.mjs";
import { dismissHireling } from "./dismiss.mjs";
import { FLAG_GROUP_PAY } from "./hire-group.mjs";
import { changeUnitLoyalty } from "./unit-loyalty.mjs";
import { billedGroups, hiredUnitsOf, rosterOf } from "./service-tree.mjs";
import { GROUP_ACTOR_TYPE as GROUP_TYPE } from "../../lib/group-logic.mjs";
import { stackEach, unitWageTables } from "../unit-wage-figure.mjs";
import { sumEffectModifiers, hasEffectFlag } from "../effects.mjs";
import * as adapter from "../acks-adapter.mjs";
import { transferCoin } from "../../lib/money.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { registerHandler, executeAsGM, senderOwns } from "../../lib/sockets.mjs";
import { resolveActorSync } from "../../lib/storage.mjs";
import { postEventCard, registerCardAction } from "../chat/cards.mjs";
import { getSetting } from "../settings.mjs";
import { levelsAbove, queueLivingDue, registerLivingCards } from "./living-expenses.mjs";
import { now, daysUntil, onTimeAdvanced } from "../time.mjs";
import { monthStart, monthsBetween, nextMonthStart, spanSeconds } from "../../lib/world-time.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { keyedLanes, serialLane } from "../../lib/lanes.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/** The event log's outcome for a hireling brought to 0 hp or less. */
const DOWNED = "downed";
/** The event that ends what an obedience throw said of an adventure: its experience was dealt. */
const ADVENTURE_OVER = "adventureOver";

/** The flag the day's food and water are kept under (`formation/provision-day.mjs`). */
const SURVIVAL_FLAG = "survival";

/* ------------------------- effective scores ------------------------- */

/** Employer-derived pieces of a hireling's loyalty. */
export function employerLoyaltyMods(employer) {
  if (!employer) return { chaLoyalty: 0, baseLoyaltyBonus: 0 };
  return {
    chaLoyalty: adapter.getChaMod(employer),
    baseLoyaltyBonus: sumEffectModifiers(employer, "baseLoyalty"),
  };
}

/**
 * What a lord adds to the loyalty of someone sworn to them who is no hireling.
 * @param {Actor | null} lord
 * @returns {number}
 */
export function lordLoyalty(lord) {
  const { chaLoyalty, baseLoyaltyBonus } = employerLoyaltyMods(lord);
  return chaLoyalty + baseLoyaltyBonus;
}

/**
 * Effective loyalty of a hireling actor (record + employer), or null where it
 * has none: the record holds no start and the sheet's Loyalty field holds no
 * number. The field is read only in place of a start.
 * @returns {number|null}
 */
export function effectiveLoyaltyFor(actor) {
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const employer = adapter.getManager(actor);
  return effectiveLoyalty(record, employerLoyaltyMods(employer), adapter.loyaltyBounds(actor.type), adapter.getRetainer(actor).loyalty);
}

/**
 * Give a hireling whose record holds no starting loyalty the one that makes its
 * sheet's Loyalty field the score (`startFromSheet`), so a score the Judge typed
 * becomes the record's own and the ledger adds to it. A record that holds a
 * start, or a field that holds no number, is left alone.
 * @returns {Promise<boolean>} whether a start was written
 */
export async function adoptSheetLoyalty(actor) {
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  if (loyaltyStartOf(record) !== null) return false;
  const start = startFromSheet(record, adapter.getRetainer(actor).loyalty, employerLoyaltyMods(adapter.getManager(actor)));
  if (start === null) return false;
  await actor.setFlag(MODULE_ID, FLAG_RECORD, {
    ...record,
    loyalty: { ...record.loyalty, start, permanents: record.loyalty?.permanents ?? [] },
  });
  return true;
}

/** The base morale the employer's `moraleBase` power gives a henchman (JJ 328); 0 for any other hireling, or with no such power. */
export function employerMoraleBase(actor) {
  const employer = isHenchman(adapter.getRetainer(actor).category) ? adapter.getManager(actor) : null;
  return employer ? sumEffectModifiers(employer, "moraleBase") : 0;
}

/**
 * Effective morale (core's morale field + the record's permanents + the
 * employer's powers), held to the range the system gives the hireling's
 * own actor type: a monster's morale field is not a character's.
 */
export function effectiveMoraleFor(actor) {
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const bounds = adapter.moraleBounds(actor.type);
  return moraleParts(record, adapter.getMorale(actor), employerMoraleBase(actor), bounds).total;
}

/** Recompute and persist core retainer.loyalty from the record. */
export async function syncLoyalty(actor) {
  await adapter.setLoyalty(actor, effectiveLoyaltyFor(actor));
}

/**
 * A printed figure's provenance as one line a card, a ledger note or a
 * tooltip carries: the page the import read it from (else `cite`), a Judge's
 * own figure in the rules tables, or the page alone when it is not imported.
 * @param {{docId: string, tableId: string, cite: string}} from the table the figure is read from, and the page that prints it
 * @param {boolean} [read=true] whether the figure itself was read; a table holding the rest of its page but not this figure is not imported for it
 */
export function originText({ docId, tableId, cite }, read = true) {
  const origin = optOrigin(docId, tableId, read);
  if (origin.state === "override") return game.i18n.localize("ACKS-HENCHMEN.figure.override");
  if (origin.state === "imported") return game.i18n.format("ACKS-HENCHMEN.figure.imported", { cite: origin.cite ?? cite });
  return cite ?? "";
}

/**
 * What an Accept with élan adds to a hire's starting loyalty: the imported
 * figure (RR 166) when `elan` is set, else 0. Unread, it adds nothing.
 */
export function elanFigure(name, elan) {
  if (!elan) return 0;
  return loyaltyChange("elan") ?? 0;
}

/**
 * Append a permanent loyalty ledger entry and resync. A sheet figure standing
 * in for a missing start is adopted first, so the entry adds to it rather than
 * to the figure it was typed as. `source` names what caused the entry where one
 * thing did (a recorded wound's effect id) and is written only when given; the
 * ledger is read again right before the write, and an entry already holding that
 * `source` (a second seat's press) means nothing is written. Resolves whether it
 * wrote.
 * @returns {Promise<boolean>}
 */
export async function addLoyaltyPermanent(actor, delta, reason, note = "", source = "") {
  await adoptSheetLoyalty(actor);
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  if (source && (record.loyalty?.permanents ?? []).some((e) => e?.source === source)) return false;
  const permanents = [...(record.loyalty?.permanents ?? []), { time: now(), delta, reason, note, compensated: false, ...(source ? { source } : {}) }];
  await actor.setFlag(MODULE_ID, FLAG_RECORD, {
    ...record,
    loyalty: { ...(record.loyalty ?? { start: null }), permanents },
  });
  await syncLoyalty(actor);
  Hooks.callAll(HOOKS.LOYALTY_EVENT, { actor, delta, reason, note });
  return true;
}

/**
 * Record a score typed on the sheet's Loyalty field where the record holds a
 * start: the difference between it and what the record gives is a permanent
 * ledger entry (a Judge's adjustment), so the sync reproduces the typed score
 * and core's field stays the value. Nothing is written where the record holds
 * no start (`adoptSheetLoyalty` takes that case) or the typed score is the
 * one the record already gives.
 * @param {Actor} actor
 * @param {number} typed the figure now in the field
 * @returns {Promise<boolean>} whether an entry was written
 */
export async function recordTypedLoyalty(actor, typed) {
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const start = loyaltyStartOf(record);
  if (start === null || !Number.isFinite(typed)) return false;
  const mods = employerLoyaltyMods(adapter.getManager(actor));
  if (effectiveLoyalty(record, mods, adapter.loyaltyBounds(actor.type)) === typed) return false;
  // Against the unclamped sum, so a score the bounds held back is not read as an edit.
  await addLoyaltyPermanent(actor, startFromSheet(record, typed, mods) - start, "other");
  return true;
}

/**
 * Suspend or restore one ledger entry (RR 166: a wound or tampering penalty
 * applies only "while uncompensated"). The entry stays in the ledger and
 * simply stops counting toward the effective score, so it stays reversible.
 *
 * Open to a seat that may edit the hireling, enforced here and not only in
 * the templates: the ledger is the hireling's own record, readable by its
 * players, and the toggle writes that record. A seat that cannot edit the
 * hireling is refused silently, as the signing-bonus payment is. A tampering
 * entry (`isTamperingEntry`) is permanent as written, so only a Judge lifts or
 * restores it: any other seat, a relay or the API included, is refused with
 * the reason the ledger's control shows.
 * @param {Actor} actor
 * @param {object} opts
 * @param {"loyalty"|"morale"} [opts.track="loyalty"] - which ledger
 * @param {number} opts.index - position in that ledger's `permanents`
 * @param {boolean} [opts.compensated=true]
 * @returns {Promise<boolean>} whether anything changed
 */
export async function setPermanentCompensated(actor, { track = "loyalty", index, compensated = true } = {}) {
  if (!actor) return false;
  if (track !== "loyalty" && track !== "morale") return false;
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const permanents = [...(record[track]?.permanents ?? [])];
  const entry = permanents[index];
  if (!entry) return false;
  // Read before the ownership check, so a seat that owns nothing is told the reason too.
  if (isTamperingEntry(track, entry) && !game.user?.isGM) {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.ledger.tamperingLocked"));
    return false;
  }
  if (!actor.isOwner) return false;
  if (Boolean(entry.compensated) === Boolean(compensated)) return false;
  permanents[index] = { ...entry, compensated: Boolean(compensated) };
  await actor.setFlag(MODULE_ID, FLAG_RECORD, {
    ...record,
    [track]: { ...record[track], permanents },
  });
  if (track === "loyalty") await syncLoyalty(actor);
  await HenchmanRecord.logEvent(actor, {
    type: "adjustment",
    note: game.i18n.format(compensated ? (isTamperingEntry(track, entry) ? "ACKS-HENCHMEN.ledger.liftedNote" : "ACKS-HENCHMEN.ledger.compensatedNote") : "ACKS-HENCHMEN.ledger.restoredNote", {
      delta: entry.delta > 0 ? `+${entry.delta}` : String(entry.delta ?? 0),
      reason: locOr(reasonKey(track, entry.reason), entry.reason || ""),
    }),
  });
  Hooks.callAll(HOOKS.LOYALTY_EVENT, { actor, delta: entry.delta, reason: entry.reason, compensated: Boolean(compensated) });
  return true;
}

/* ------------------------- a recorded wound's penalty ------------------------- */

/**
 * Whether this seat may record a loyalty penalty on a hireling, the roster's own
 * test (`RosterApp` `canAct`): the hireling has an employer, the seat is a Judge
 * or owns that employer, and owns the hireling.
 */
export function mayRecordPenalty(actor) {
  const employer = adapter.getManager(actor);
  return Boolean(actor?.isOwner) && Boolean(employer) && (Boolean(game.user?.isGM) || Boolean(employer.isOwner));
}

/** The ledger entry a recorded wound's effect caused, or null, with its index in the loyalty ledger. */
export function woundPenaltyEntry(actor, effectId) {
  const permanents = actor?.getFlag?.(MODULE_ID, FLAG_RECORD)?.loyalty?.permanents ?? [];
  const index = effectId ? permanents.findIndex((e) => e?.source === effectId) : -1;
  return index < 0 ? null : { index, entry: permanents[index] };
}

const penaltyLanes = keyedLanes();

/**
 * Record the loyalty penalty a recorded wound costs its hireling: the roster's
 * ledger entry (`addLoyaltyPermanent`) sized by the imported figure of `kind`,
 * with the wound's effect id as its `source`, once per wound. Refused where the
 * seat may not record a penalty (`mayRecordPenalty`), `kind` is not one the wound's category can be, the figure is not
 * imported, or the wound already has its entry.
 * @param {Actor} actor the hireling
 * @param {{effectId: string, woundKind: "mortal"|"tampering"|null, kind: string}} o
 * @returns {Promise<{ok: true, delta: number}|{ok: false, why: "refused"|"kind"|"figure"|"recorded"}>}
 */
async function recordWoundPenaltyNow(actor, { effectId, woundKind, kind }) {
  if (!effectId || !mayRecordPenalty(actor)) return { ok: false, why: "refused" };
  if (!penaltyKindsOf(woundKind).includes(kind)) return { ok: false, why: "kind" };
  const delta = penaltyDelta(kind);
  if (delta === null) return { ok: false, why: "figure" };
  return penaltyLanes(actor.id, async () => {
    if (woundPenaltyEntry(actor, effectId)) return { ok: false, why: "recorded" };
    const wrote = await addLoyaltyPermanent(actor, delta, penaltyReason(kind), game.i18n.localize(`ACKS-HENCHMEN.penalty.${kind}`), effectId);
    return wrote ? { ok: true, delta } : { ok: false, why: "recorded" };
  });
}

/** `recordWoundPenaltyNow` once the loyalty set is loaded; refused with the figure's own answer. */
export const recordWoundPenalty = henchmenSets.loyalty.command(recordWoundPenaltyNow, { refuse: () => ({ ok: false, why: "refused" }) });

/**
 * Mark compensated the entry a deleted mortal wound caused (RR 166: a permanent
 * wound counts only while uncompensated). A tampering side effect's entry is
 * left alone, so it stays under the Judge-only lift (`setPermanentCompensated`).
 * @returns {Promise<boolean>} whether an entry was marked
 */
export async function compensateWoundPenalty(actor, effectId) {
  const found = woundPenaltyEntry(actor, effectId);
  if (!found || found.entry.compensated || isTamperingEntry("loyalty", found.entry)) return false;
  return setPermanentCompensated(actor, { track: "loyalty", index: found.index, compensated: true });
}

/* ------------------------- loyalty / obedience rolls ------------------------- */

/**
 * Apply a resolved Hireling Loyalty outcome: event log, the permanent change
 * a Grudging or Fanatic result applies (the imported figure, its provenance
 * in the ledger note; unread, none is applied), a
 * departure card when the hireling leaves service, and the LOYALTY_ROLLED
 * hook. Called by the influence-hosted loyalty page's completion.
 */
export const applyLoyaltyOutcome = henchmenSets.loyalty.command(async (actor, { outcome, total = null, note = "" } = {}) => {
  const employer = adapter.getManager(actor);
  await HenchmanRecord.logEvent(actor, {
    type: "loyaltyRoll",
    note,
    rollTotal: total,
    outcome,
  });
  const delta = loyaltyDeltaForOutcome(outcome);
  if (delta !== null && delta !== 0) {
    await addLoyaltyPermanent(actor, delta, outcome === "fanatic" ? "fanatic" : "grudging", originText(LOYALTY_CHANGES));
  }
  if (outcomeLeavesService(outcome)) {
    await postEventCard({
      titleKey: "ACKS-HENCHMEN.card.leavesService",
      bodyKey: `ACKS-HENCHMEN.outcomeHint.${outcome}`,
      bodyText: optResultText("hirelingLoyalty", outcome),
      data: { name: actor.name },
      buttons: [
        { action: "dismissHireling", label: "ACKS-HENCHMEN.card.dismiss", icon: "fas fa-door-open", payload: { actorUuid: actor.uuid, outcome } },
      ],
      actor,
    });
  }
  Hooks.callAll(HOOKS.LOYALTY_ROLLED, { actor, employer, result: { outcome, total } });
}, { refuse: refuseSay });

/**
 * Ask the Judges, with an event card, to make a secret throw for a hireling
 * from a non-Judge seat: the throw opens only on a Judge's seat, through the
 * card's button.
 * @param {Actor} actor - the hireling
 * @param {object} card - { title, action, label, icon, reason }; title and label are lang keys
 */
function askJudgeForThrow(actor, { title, action, label, icon, reason }) {
  postEventCard({
    titleKey: title,
    buttons: [{ action, label, icon, payload: { actorUuid: actor.uuid, reason: reason ?? "" } }],
    actor,
  }).catch((error) => console.error(`${MODULE_ID} | could not ask a Judge for the throw`, error));
}

/**
 * Open the secret Hireling Loyalty roll for a hireling, as an influence-hosted
 * page. Outcome bookkeeping applies automatically on its completion.
 * A hireling with no loyalty score is refused with a warning naming the
 * sheet's Loyalty field, before the page opens: the roll is never made as
 * if a score were printed.
 * @param {Actor.Implementation} actor - the hireling
 * @param {{reason?: string, asFilled?: boolean}} [opts] - `asFilled` rolls the page unshown
 * @returns {unknown} the page, or its roll
 */
export function openLoyaltyRoll(actor, opts = {}) {
  if (effectiveLoyaltyFor(actor) === null) {
    notifyGuidance("warn", game.i18n.format("ACKS-LIB.loyaltyRoll.blank", { name: actor.name }));
    return undefined;
  }
  if (!game.user.isGM) {
    askJudgeForThrow(actor, {
      title: "ACKS-HENCHMEN.throw.hirelingLoyalty",
      action: "rollLoyaltySecret",
      label: "ACKS-HENCHMEN.card.rollLoyalty",
      icon: "fas fa-eye-slash acks-extras-gi--hooded-figure",
      reason: opts.reason,
    });
    return undefined;
  }
  const employer = adapter.getManager(actor);

  // RR 168 presented-level lie: once a henchman has cause to doubt, the roll
  // counts the levels between what was CLAIMED at hire and the truth, each
  // worth the imported per-level figure — auto-applied, GM-overridable like
  // every derived value. Only a henchman weighs the employer's level (RR ch.
  // 4), so a mercenary or specialist told the same lie by the same posting
  // counts none. How the employer lived last month (RR 173) weighs the same
  // way; the wider of the two is offered, and the page's field takes another.
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const claimed = record.terms?.claimedEmployerLevel;
  const henchman = adapter.getRetainer(actor).category === "henchman";
  const lied = claimed != null && employer ? Math.max(0, claimed - adapter.getLevel(employer)) : 0;
  const apparentLevelDiff = henchman ? Math.max(lied, levelsAbove(adapter.getLevel(actor), employer)) : 0;

  // Loyalty is secret: the page opens GM-side, and the completion hook routes
  // back through applyLoyaltyOutcome via the integration. The late lookup
  // avoids a load-order cycle (the integration imports this file).
  return globalThis.acksExtras.henchmen.integrations.influence.openLoyaltyViaInfluence({
    employer,
    hireling: actor,
    asFilled: opts.asFilled === true,
    effectiveLoyalty: effectiveLoyaltyFor(actor),
    apparentLevelDiff,
    begrudging: begrudgesNow(record),
    context: { actorUuid: actor.uuid, reason: opts.reason ?? "" },
  });
}

/**
 * Open the secret loyalty roll for a vassal who serves nobody as a hireling (RR
 * 347). Its outcome is told on the page alone: there is no service record to
 * write it in. The Judge's seat alone.
 * @param {Actor | null} lord
 * @param {{actor: Actor | null, name: string, img: string}} vassal
 * @param {{loyalty: number, reason?: string}} roll `loyalty` with all the lord adds
 */
export function openStrangerLoyalty(lord, { actor, name, img }, { loyalty, reason = "" }) {
  if (!game.user.isGM) return;
  globalThis.acksExtras.henchmen.integrations.influence.openLoyaltyViaInfluence({
    employer: lord, hireling: actor, targetName: name, targetImg: img, effectiveLoyalty: loyalty, context: { reason },
  });
}

/**
 * Whether another hireling of `employer` was downed within the last calendar
 * month or is down now: the obedience page's casualties row (RR 167).
 * @param {object|null} employer
 * @param {{id: string}} hireling the one asked, who does not count
 * @returns {boolean}
 */
function recentCasualty(employer, hireling) {
  const month = spanSeconds(1, "month") ?? 0;
  return Boolean(employer) && rosterOf(employer).some((actor) => {
    if (actor.id === hireling.id) return false;
    const { special, events = [] } = /** @type {{special?: {pendingCalamity?: boolean}, events?: Array<{outcome?: string, time: number}>}} */ (actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {});
    return Boolean(special?.pendingCalamity) || events.some((e) => e.outcome === DOWNED && now() - e.time <= month);
  });
}

/**
 * Whether `record` still begrudges the journey or dungeon it was last asked on (RR 167): until its next obedience
 * throw or the adventure's experience is dealt, and past a calendar month where neither came.
 * @param {{events?: Array<{type?: string, outcome?: string, time: number}>}} record
 * @returns {boolean}
 */
function begrudgesNow({ events = [] }) {
  const last = events.findLast((e) => e.type === "obedienceRoll" || e.type === ADVENTURE_OVER);
  return last?.outcome === "begrudging" && now() - last.time <= (spanSeconds(1, "month") ?? 0);
}

/**
 * Note that an adventure is over on each hireling who threw obedience for it, whatever the throw said, since the note is open to players and the throw is secret.
 * @param {Actor.Implementation[]} actors those the adventure's experience was divided among
 */
export async function endAdventure(actors) {
  for (const actor of actors) {
    const { events = [] } = /** @type {{events?: {type?: string}[]}} */ (actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {});
    const thrown = events.findLast((e) => e.type === "obedienceRoll" || e.type === ADVENTURE_OVER)?.type === "obedienceRoll";
    if (thrown && actor.isOwner) await HenchmanRecord.logEvent(actor, { type: ADVENTURE_OVER });
  }
}

/**
 * Open the secret Hireling Obedience throw (RR 167).
 * @param {Parameters<typeof adapter.getManager>[0]} actor the hireling
 * @param {{reason?: string, asFilled?: boolean}} [opts] `asFilled` rolls the page unshown
 * @returns {unknown} the page, or its roll
 */
export function openObedienceRoll(actor, opts = {}) {
  if (!game.user.isGM) {
    askJudgeForThrow(actor, {
      title: "ACKS-HENCHMEN.throw.hirelingObedience",
      action: "rollObedienceSecret",
      label: "ACKS-HENCHMEN.throw.hirelingObedience",
      icon: "fas fa-eye-slash acks-extras-gi--hooded-figure",
      reason: opts.reason,
    });
    return undefined;
  }
  const employer = adapter.getManager(actor);

  return globalThis.acksExtras.henchmen.integrations.influence.openObedienceViaInfluence({
    employer,
    hireling: actor,
    asFilled: opts.asFilled === true,
    effectiveMorale: effectiveMoraleFor(actor),
    casualties: recentCasualty(employer, actor),
    context: { actorUuid: actor.uuid, reason: opts.reason ?? "" },
  });
}

/**
 * Apply an obedience result — log it, offer a begrudged task's penalty, and on a refusal offer the "insist"
 * card (RR 167: insisting costs the page's permanent loyalty and forces a
 * reroll). The button's tooltip names the penalty and the page it was read
 * from, or the page alone when the penalty is not imported.
 *
 * Called by the influence-hosted obedience page's completion.
 */
export async function applyObedienceOutcome(actor, { outcome, total, note = "" } = {}) {
  await HenchmanRecord.logEvent(actor, { type: "obedienceRoll", note, rollTotal: total, outcome });
  if (outcome === "begrudging") await postBegrudged(actor);
  if (outcome === "refuses") await postRefusal(actor);
}

/** The card that says a hireling refuses, with the insistence penalty the page prints in its button's tooltip: the obedience page's table loads here. */
const postRefusal = henchmenSets.morale.command(async (actor) => {
  const penalty = insistPenalty();
  const cite = optCite("morale", "hirelingObedience") ?? "RR 167";
  const tooltip = penalty === null
    ? cite
    : game.i18n.format(insistPenaltyIsJudges() ? "ACKS-HENCHMEN.card.insistTipJudge" : "ACKS-HENCHMEN.card.insistTip", { penalty, cite });
  await postEventCard({
    titleKey: "ACKS-HENCHMEN.card.refusesTitle",
    bodyKey: "ACKS-HENCHMEN.card.refusesBody",
    data: { name: actor.name },
    buttons: [
      { action: "insistOrder", label: "ACKS-HENCHMEN.card.insist", icon: "fas fa-gavel", tooltip, payload: { actorUuid: actor.uuid } },
    ],
    actor,
  });
}, { refuse: refuseSay });

/* ------------------------- calamities ------------------------- */

/**
 * Record a calamity: counter +1, the imported calamity figure (RR 166) as a
 * permanent loyalty change, event log; then a loyalty roll (a prompt card, or
 * opened at once on a GM's seat under the auto-roll setting)
 * unless the record skips calamity rolls (crusader/bladedancer followers,
 * Utter Domination). A figure that is not imported records no change; a blank
 * start does not stop a figure that was read from being recorded. `outcome` is
 * the log entry's own, `DOWNED` where the hireling fell.
 */
export const recordCalamity = henchmenSets.loyalty.command(async (actor, note = "", outcome = "") => {
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const counters = { ...record.counters, calamities: (record.counters?.calamities ?? 0) + 1 };
  await actor.setFlag(MODULE_ID, FLAG_RECORD, { ...record, counters });
  await HenchmanRecord.logEvent(actor, { type: "calamity", note, outcome });
  const change = loyaltyChange("calamity");
  if (change !== null) await addLoyaltyPermanent(actor, change, "calamity", note);
  Hooks.callAll(HOOKS.CALAMITY, { actor, note });

  // The Judge knows later whether the fallen could have been restored, so the button waits on the card.
  const employer = adapter.getManager(actor);
  const unrestored = outcome === DOWNED && employer
    ? [{ action: "leftUnrestored", label: "ACKS-HENCHMEN.card.leftUnrestored", icon: "fas fa-people-group", tooltip: game.i18n.localize("ACKS-HENCHMEN.card.leftUnrestoredTip"), payload: { actorUuid: actor.uuid, employerUuid: employer.uuid, time: now() } }]
    : [];
  const skip = isHenchman(adapter.getRetainer(actor).category) && (record.special?.skipCalamityLoyalty || hasEffectFlag(employer ?? actor, "skipCalamityLoyalty"));
  if (skip) {
    await postEventCard({
      titleKey: "ACKS-HENCHMEN.card.calamitySkip",
      data: { name: actor.name, note },
      buttons: unrestored,
      actor,
    });
    return;
  }
  // The throw is a Judge secret: it opens immediately only on a GM's seat. A
  // calamity recorded from a player's seat posts the prompt card instead.
  if (getSetting("autoRollCalamity") && game.user.isGM) {
    openLoyaltyRoll(actor, { reason: note || game.i18n.localize("ACKS-HENCHMEN.event.calamity") });
  } else {
    await postEventCard({
      titleKey: "ACKS-HENCHMEN.card.calamityTitle",
      bodyKey: "ACKS-HENCHMEN.card.calamityBody",
      data: { name: actor.name, note },
      buttons: [
        { action: "rollLoyaltySecret", label: "ACKS-HENCHMEN.card.rollLoyalty", icon: "fas fa-eye-slash acks-extras-gi--hooded-figure", payload: { actorUuid: actor.uuid, reason: note } },
        { action: "waiveCalamityRoll", label: "ACKS-HENCHMEN.card.waive", icon: "fas fa-hand", payload: { actorUuid: actor.uuid } },
        ...unrestored,
      ],
      actor,
    });
  }
}, { refuse: refuseSay });

/* ------------------------- wages ------------------------- */

/** The units an employer hires, from a render's memo where one is given. */
const unitsOf = (employer, reads) => (reads?.units ?? hiredUnitsOf)(employer);

/**
 * The roster entries an employer pays a wage to, each with its record and
 * what a month of it costs. RAW: the FULL monthly wage (RR 168) — the sheet's
 * wage, else, for a henchman, the ladder's for their level —
 * × retainer quantity for troop-scale entries. The ladder is the henchmen's
 * alone: a mercenary or specialist whose wage is stated nowhere costs nothing
 * until one is. An entry whose wage comes to nothing is not listed, as a unit's
 * is not: it is never due, so it cannot be paid, missed or start a countdown.
 * A vassal's domain income covers theirs, so a vassal is not listed either.
 * @param {Actor} employer
 * @param {ReturnType<typeof import("./service-tree.mjs").serviceReads>} [reads] a render's memo of the roster read
 */
function wagedOf(employer, reads) {
  const waged = [];
  for (const actor of rosterOf(employer, reads)) {
    if (!adapter.isInService(actor)) continue;
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    if (record.terms?.vassalDomain) continue;
    const retainer = adapter.getRetainer(actor);
    const { wage: each } = wageTermsOf(actor, record, retainer);
    const monthly = each * Math.max(1, Number(retainer.quantity) || 1);
    if (!(monthly > 0)) continue;
    waged.push({ actor, record, monthly });
  }
  return waged;
}

/**
 * Managed hirelings of one employer whose wage month has ended, billed the
 * monthly wage × every calendar month that has ended since the last payday — no weekly
 * division anywhere in wage payment. `reads` is `wagedOf`'s memo.
 */
function dueHirelings(employer, currentTime, reads) {
  const due = [];
  for (const { actor, record, monthly } of wagedOf(employer, reads)) {
    const last = record.terms?.lastPaidTime ?? record.hiredTime;
    // No timestamp = a pre-existing henchman never enrolled; they owe nothing
    // until enrollNewcomers() starts their clock. See docs/henchmen/
    // DECISIONS.md, "Two repair macros retire into the code that made them
    // unnecessary".
    if (last == null) continue;
    const months = monthsBetween(last, currentTime);
    if (months >= 1) due.push({ actor, record, months, monthly, amount: monthly * months, paidThrough: monthStart(currentTime) });
  }
  return due;
}

/** The monthly wage of one living body of `stack` on `group` as a hired unit's bill reads it (`stackEach`), for the row line the group sheet draws; null where no figure is read. */
export function stackBodyWage(group, stack) {
  return stackEach(group, stack);
}

/** A hired unit's monthly wage (RR 168): every living body's wage (`stackEach`), over the unit's stacks and those of the groups it holds (`billedGroups`). A stack whose figure is not read costs nothing. The officer is a lone retainer paid through the normal hireling cycle, not counted here. */
function groupMonthlyWage(group) {
  let tables = null;
  const read = () => (tables ??= unitWageTables());
  return billedGroups(group).reduce((total, g) => {
    return (g.system?.stacks ?? []).reduce((sum, s) => sum + (stackEach(g, s, read) ?? 0) * (s.size?.current ?? 0), total);
  }, 0);
}

/**
 * Whether a wage clock last stopped at `last` has run a calendar month by
 * `currentTime`. A clock never started has not: the same epoch trap as
 * `dueHirelings`, and `enrollNewcomers` starts it.
 */
const monthRan = (last, currentTime) => last != null && monthsBetween(last, currentTime) >= 1;

/** The employer's hired units whose wage month has run, read from their clocks alone and no table. `reads` is a render's memo of the units read. */
const unitsRunOf = (employer, currentTime, reads) =>
  unitsOf(employer, reads).filter((group) => monthRan(group.getFlag(MODULE_ID, FLAG_GROUP_PAY)?.lastPaidTime, currentTime));

/**
 * The employer's paid GROUPS whose wage month has elapsed. A group is billed
 *  from its own actor (linked by `unit.employerUuid`), never `henchmenList`, so
 *  it costs no PC henchman-cap slot. The clock is read before the wage, so a
 *  unit whose month has not run reads no table. `reads` is a render's memo of the units read.
 */
function dueGroups(employer, currentTime, reads) {
  const due = [];
  for (const group of unitsRunOf(employer, currentTime, reads)) {
    const monthly = groupMonthlyWage(group);
    if (monthly <= 0) continue;
    const months = monthsBetween(group.getFlag(MODULE_ID, FLAG_GROUP_PAY).lastPaidTime, currentTime);
    due.push({ isGroup: true, group, months, monthly, amount: monthly * months, paidThrough: monthStart(currentTime) });
  }
  return due;
}

/**
 * Whether `employer` may owe a month the reminder has not marked, read from
 * the clocks and the mark alone, no table: a hireling in service (a vassal
 * aside) or a hired unit whose month has run. A wage that comes to nothing is
 * found only by the bill, once its tables are read.
 */
function mayOweWages(employer, currentTime) {
  if (monthStart(currentTime) <= (employer.getFlag(MODULE_ID, FLAG_WAGE_REMINDED) ?? -Infinity)) return false;
  const hirelingRan = rosterOf(employer).some((actor) => {
    if (!adapter.isInService(actor)) return false;
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    return !record.terms?.vassalDomain && monthRan(record.terms?.lastPaidTime ?? record.hiredTime, currentTime);
  });
  return hirelingRan || unitsRunOf(employer, currentTime).length > 0;
}

/**
 * Loads what a bill of `employers` at `currentTime` reads beyond the pay set the
 * caller entered: the beastman tables, only where a unit's month has run. It
 * answers whether the wage the bill falls back on is in hand and those tables
 * are. Never rejects.
 * @returns {Promise<boolean>}
 */
async function billTablesInHand(employers, currentTime) {
  if (!wageFallbackInHand()) return false;
  if (employers.every((employer) => !unitsRunOf(employer, currentTime).length)) return true;
  await henchmenSets.unit.load();
  return henchmenSets.unit.inHand();
}

/** Every entry a payday would bill `employer` at `currentTime`: hirelings, then units. */
const dueOf = (employer, currentTime, reads) => [...dueHirelings(employer, currentTime, reads), ...dueGroups(employer, currentTime, reads)];

/**
 * The world time at which a payday would next bill `employer` more than one
 * at `currentTime` does: the end of the calendar month `currentTime` is in
 * (`nextMonthStart`), once any wage clock has started. Null while none has,
 * and where the calendar has no month. `reads` is a render's memo of the roster and unit reads.
 */
function nextDueOf(employer, currentTime, reads) {
  const clocks = [
    ...wagedOf(employer, reads).map(({ record }) => record.terms?.lastPaidTime ?? record.hiredTime),
    ...unitsOf(employer, reads)
      .filter((group) => groupMonthlyWage(group) > 0)
      .map((group) => group.getFlag(MODULE_ID, FLAG_GROUP_PAY)?.lastPaidTime),
  ].filter((last) => last != null);
  if (!clocks.length) return null;
  return nextMonthStart(currentTime);
}

/**
 * What `employer`'s payroll costs, in gp: `due` is what `payWagesFor` would
 * bill now across `count` entries, and `monthly` what a month of the whole
 * payroll costs whether or not one has elapsed. `nextDue` is the world time
 * at which a payday would next bill more than it does now, null while no
 * wage clock has started. Reads only, so a hireling whose wage clock has not
 * started is billed nothing.
 * @param {Actor} employer
 * @param {number} [currentTime] the world time the bill is read at
 * @param {ReturnType<typeof import("./service-tree.mjs").serviceReads>} [reads] the render's memo of roster and unit reads (`serviceReads`), shared with the other surfaces of one render so the employer's roster is read once; each read goes to the world afresh without it
 * @returns {{due: number, count: number, monthly: number, nextDue: number|null}}
 */
export function wageBill(employer, currentTime = now(), reads = undefined) {
  const due = dueOf(employer, currentTime, reads);
  const monthly = wagedOf(employer, reads).reduce((s, w) => s + w.monthly, 0) + unitsOf(employer, reads).reduce((s, g) => s + groupMonthlyWage(g), 0);
  return { due: due.reduce((s, d) => s + d.amount, 0), count: due.length, monthly, nextDue: nextDueOf(employer, currentTime, reads) };
}

/**
 * A month without pay is a calamity for a unit (RR 166, 429-430). A change that
 * is not imported writes nothing, `unit.morale` is not touched, and no roll is
 * made: the loyalty roll is the Judge's.
 */
async function applyUnitCalamity(group) {
  const change = loyaltyChange("calamity");
  if (change !== null) await changeUnitLoyalty(group, change, { reason: "calamity" });
}

/**
 * Adopt every managed hireling/group of `employer` the module has never
 * enrolled: anything in service and with no lastPaidTime/hiredTime gets
 * its wage clock started from `currentTime`. Pre-existing henchmen paid
 * off-books before the module arrived owe nothing for that past — the first
 * wage prompt they appear in is at the end of TODAY's calendar month. Runs ahead of every
 * due computation and once at ready, and is idempotent.
 */
export async function enrollNewcomers(employer, currentTime = now()) {
  for (const actor of rosterOf(employer)) {
    if (!adapter.isInService(actor)) continue;
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    if (record.terms?.lastPaidTime != null || record.hiredTime != null) continue;
    await actor.setFlag(MODULE_ID, FLAG_RECORD, {
      ...record,
      hiredTime: currentTime,
      origin: record.origin ?? "adopted",
      // The level at adoption is the baseline, so levels the actor already
      // held are never credited as gained in service.
      counters: {
        ...record.counters,
        startLevel: record.counters?.startLevel ?? adapter.getLevel(actor),
        levelsGainedInService: record.counters?.levelsGainedInService ?? 0,
      },
      terms: { ...record.terms, lastPaidTime: currentTime, arrearsGp: record.terms?.arrearsGp ?? 0 },
    });
    // An adopted henchman takes the imported share as a hire does; a figure set on the sheet stays.
    if (actor.system?.retainer?.category === "henchman") await adapter.setHiredXpShare(actor);
    await HenchmanRecord.logEvent(actor, { type: "adopted" });
    console.log(`${MODULE_ID} | adopted pre-existing hireling "${actor.name}" — wage clock starts now.`);
  }
  for (const group of hiredUnitsOf(employer)) {
    const pay = group.getFlag(MODULE_ID, FLAG_GROUP_PAY) ?? {};
    if (pay.lastPaidTime != null) continue;
    await group.setFlag(MODULE_ID, FLAG_GROUP_PAY, { ...pay, lastPaidTime: currentTime, arrearsGp: pay.arrearsGp ?? 0 });
    console.log(`${MODULE_ID} | adopted pre-existing unit "${group.name}" — wage clock starts now.`);
  }
}

/** Every potential employer in the world (mirrors checkWagesDue's filter). */
export function allEmployers() {
  const anyGroups = game.actors.some((g) => g.type === GROUP_TYPE);
  const monsterManagers = new Set(game.actors.filter((m) => m.type === ACTOR_TYPE.monster && adapter.isInService(m)).map((m) => m.system.retainer.managerid));
  return game.actors.filter(
    (a) =>
      a.type === ACTOR_TYPE.character
      && !adapter.isInService(a)
      && (a.system?.henchmenList?.length
        || monsterManagers.has(a.id)
        || (anyGroups && hiredUnitsOf(a).length)),
  );
}

/**
 * Repair: forgive the wage debts the module recorded — for worlds where the
 * epoch-billing bug (or plain fiction) left absurd arrears and unearned
 * calamities. Per hireling of `employer`: zero `terms.arrearsGp`, mark the
 * loyalty permanents recorded for missed wages (reason "calamity", the
 * missed-wages note) COMPENSATED so they stop scoring — the entries stay in
 * the ledger, visible and reversible from the roster, rather than being
 * deleted — decrement the calamity counter by those forgiven, and re-derive
 * effective loyalty. Groups get their arrears zeroed (their loyalty change is
 * left to the GM — it may have been earned since). Other calamities (wounds,
 * deaths) are untouched, and re-running the repair is a no-op.
 */
export async function forgiveWageDebts(employer) {
  const wageNote = game.i18n.localize("ACKS-HENCHMEN.wage.missedCalamity");
  const summary = { hirelings: 0, arrearsGp: 0, calamities: 0, groups: 0 };
  for (const actor of rosterOf(employer)) {
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    const permanents = record.loyalty?.permanents ?? [];
    const isWagePenalty = (p) => p.reason === "calamity" && p.note === wageNote && !p.compensated;
    const forgiven = permanents.filter(isWagePenalty).length;
    const kept = permanents.map((p) => (isWagePenalty(p) ? { ...p, compensated: true } : p));
    const arrears = Number(record.terms?.arrearsGp ?? 0);
    if (!forgiven && !arrears) continue;
    await actor.setFlag(MODULE_ID, FLAG_RECORD, {
      ...record,
      terms: { ...record.terms, arrearsGp: 0 },
      loyalty: { ...record.loyalty, permanents: kept },
      counters: {
        ...record.counters,
        calamities: Math.max(0, Number(record.counters?.calamities ?? 0) - forgiven),
      },
    });
    await syncLoyalty(actor);
    await HenchmanRecord.logEvent(actor, { type: "wagesForgiven", note: arrears ? `${arrears} gp` : "" });
    summary.hirelings++;
    summary.arrearsGp += arrears;
    summary.calamities += forgiven;
  }
  for (const group of hiredUnitsOf(employer)) {
    const pay = group.getFlag(MODULE_ID, FLAG_GROUP_PAY) ?? {};
    const arrears = Number(pay.arrearsGp ?? 0);
    if (!arrears) continue;
    await group.setFlag(MODULE_ID, FLAG_GROUP_PAY, { ...pay, arrearsGp: 0 });
    summary.groups++;
    summary.arrearsGp += arrears;
  }
  return summary;
}

/** The documents a payday writes besides the employer: each managed hireling and each paid unit with the cards of its billed tree, whose loyalty a missed month changes. */
const payrollOf = (employer) => [...rosterOf(employer).filter((a) => adapter.isInService(a)), ...hiredUnitsOf(employer).flatMap(billedGroups)];

/**
 * Tell this seat's user what a payday did. One handed to no GM has already
 * said so. One with nothing due says how many days until something is, while
 * a wage clock runs. One refused whole is told only where another seat ran it
 * (`relayed`): a seat that ran its own has heard each refused transfer. The
 * refusal names its reason and the payees when the answer carries one the
 * wording knows, and says only that nothing was paid otherwise. One that paid
 * some entries and was refused others, where another seat ran it, adds the
 * unpaid payees (and their shared reason, where the wording knows it) to the
 * notice of what was paid.
 */
function tellPayday(employer, result, { relayed = false } = {}) {
  const words = (key, data = {}) => game.i18n.format(`ACKS-HENCHMEN.${key}`, { name: employer.name, ...data });
  const say = (level, key, data = {}) => notifyGuidance(level, words(key, data));
  switch (result?.status) {
    case "nothingDue": {
      const next = wageBill(employer).nextDue;
      return next == null ? say("info", "wage.nothingDue") : say("info", "wage.nothingDueUntil", { days: daysUntil(next) });
    }
    case "tablesMissing":
      return say("warn", "wage.tablesMissing");
    case "insufficient":
      return say("warn", "gold.insufficient", { gp: gpText(result.total), reason: game.i18n.format("ACKS-HENCHMEN.wage.reason", { count: result.count }) });
    case "notYours":
      return say("warn", "wage.notYours");
    case "refused": {
      if (!relayed) return undefined;
      const who = (result.payees ?? []).map((id) => game.actors.get(id)?.name).filter(Boolean);
      const why = `wage.refusedBecause.${result.reason}`;
      return who.length && game.i18n.has(`ACKS-HENCHMEN.${why}`) ? say("warn", why, { who: who.join(", ") }) : say("warn", "wage.refused");
    }
    case "paid": {
      const paid = words(result.arrears > 0 ? "wage.paidPartNote" : "wage.paidNote", { gp: gpText(result.paid), owed: gpText(result.arrears) });
      // The seat that ran the payday has heard each refused transfer say why;
      // a handed-over one is told who went unpaid here, in the same notice.
      const who = relayed ? (result.payees ?? []).map((id) => game.actors.get(id)?.name).filter(Boolean) : [];
      if (!who.length) return ui.notifications.info(paid);
      const because = `wage.unpaidBecause.${result.reason}`;
      const unpaid = words(result.reason && game.i18n.has(`ACKS-HENCHMEN.${because}`) ? because : "wage.unpaidNote", { who: who.join(", ") });
      return notifyGuidance("warn", `${paid} ${unpaid}`);
    }
    default:
      return undefined;
  }
}

/**
 * Pay all due wages for one employer and tell this seat's user what happened
 * (`runPayday`). A payday writes every hireling's record as well as the
 * employer's coin, so a seat that may not write them all hands it to the
 * GM's. Marking a month missed is the Judge's and is never handed over.
 */
export async function payWagesFor(employer, { markMissed = false } = {}) {
  const here = game.user.isGM || markMissed || [employer, ...payrollOf(employer)].every((a) => a.isOwner);
  const result = here ? await runPayday(employer, { markMissed }) : await executeAsGM("henchmenPayWages", { employerUuid: employer.uuid });
  tellPayday(employer, result, { relayed: !here });
}

// The relayed payday: the sender must own the employer, and the GM's seat
// runs it whole and answers what it did.
registerHandler("henchmenPayWages", async ({ employerUuid, requestUserId = null } = {}) => {
  const employer = resolveActorSync(employerUuid);
  if (!employer) return { status: "gone" };
  if (!senderOwns(requestUserId, employer)) return { status: "notYours" };
  return runPayday(employer);
});

/**
 * Hand core's `payWages` — what the system sheet's own Pay wages button
 * calls — to `payWagesFor`. Core's method takes coin off the employer's rows,
 * lands it on nobody and records no payday. libWrapper MIXED, registered by
 * this module nowhere else; the wrapped method is never called.
 */
export function installWagePayment() {
  if (typeof libWrapper === "undefined") return false;
  const onPayWages = function () {
    return this.type === ACTOR_TYPE.character ? payWagesFor(this) : undefined;
  };
  libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.payWages", onPayWages, "MIXED");
  return true;
}

/**
 * One employer's payday, run at a seat that may write every document it
 * touches: gold LEAVES the employer and LANDS on each hireling, as coin where
 * they keep it. Paid GROUPS are billed the same way (the unit's coin sits on
 * the group actor), and unpaid ones accrue arrears and take the calamity change on their loyalty. Nothing
 * is said here: the caller's seat tells its user from the result.
 * @returns {Promise<{status: "nothingDue"|"tablesMissing"|"insufficient"|"refused"|"missed"|"paid",
 *   total?: number, count?: number, paid?: number, arrears?: number,
 *   reason?: string, payees?: string[]}>}
 *   `total` and `count` are what was billed when the purse fell short; `paid`
 *   is the gold that left the employer and `arrears` what was booked as owed;
 *   `payees` are the ids of the actors left unpaid by a refused transfer
 *   (`refused` and, when only some were refused, `paid` carry them), and
 *   `reason` the refusal they share, when they share one
 */
const runPayday = henchmenSets.pay.command(async (employer, { markMissed = false } = {}) => {
  const currentTime = now();
  // A payday bills from the wage tables; one that did not load bills nothing,
  // moves nothing and leaves the month owed, and says so.
  if (!(await billTablesInHand([employer], currentTime))) return { status: "tablesMissing" };
  await enrollNewcomers(employer, currentTime);
  const due = dueOf(employer, currentTime);
  if (!due.length) return { status: "nothingDue" };
  const total = due.reduce((s, d) => s + d.amount, 0);
  // Insufficient funds stops here rather than silently becoming "missed": no
  // payday recorded, no arrears, no calamity.
  if (!markMissed && adapter.getGold(employer) + 0.005 < total) return { status: "insufficient", total, count: due.length };
  // A refused transfer has said why and moved nothing: no payday is recorded,
  // the month stays due, and the hook reports neither the entry nor its gold.
  const refused = [];
  // A wage is paid in whole coins, so a payday can move less than it billed:
  // what moved and what was booked as owed instead are counted apart, in copper.
  let movedCp = 0;
  let bookedCp = 0;
  for (const d of due) {
    if (d.isGroup) {
      // A unit is paid as a body: its wage physically lands on the GROUP
      // actor's stacks (money always sits somewhere), representable coin
      // only — what no changer can split books as arrears alongside a missed
      // month's.
      const pay = d.group.getFlag(MODULE_ID, FLAG_GROUP_PAY) ?? {};
      if (markMissed) {
        await d.group.setFlag(MODULE_ID, FLAG_GROUP_PAY, {
          lastPaidTime: d.paidThrough,
          arrearsGp: (pay.arrearsGp ?? 0) + d.amount,
        });
        await applyUnitCalamity(d.group);
      } else {
        const r = await transferCoin({ from: employer, to: d.group, gp: d.amount, upTo: true, reason: game.i18n.format("ACKS-HENCHMEN.wage.reason", { count: 1 }) });
        if (!r.ok) {
          refused.push({ amount: d.amount, id: d.group.id, reason: r.reason });
          continue;
        }
        const arrearsGp = (r.arrearsCp ?? 0) / 100;
        movedCp += r.paidCp ?? 0;
        bookedCp += r.arrearsCp ?? 0;
        await d.group.setFlag(MODULE_ID, FLAG_GROUP_PAY, {
          ...pay,
          lastPaidTime: d.paidThrough,
          ...(arrearsGp > 0 ? { arrearsGp: (pay.arrearsGp ?? 0) + arrearsGp } : {}),
        });
      }
      continue;
    }
    const { actor, record, amount, paidThrough } = d;
    if (markMissed) {
      await actor.setFlag(MODULE_ID, FLAG_RECORD, {
        ...record,
        terms: { ...record.terms, lastPaidTime: paidThrough, arrearsGp: (record.terms?.arrearsGp ?? 0) + amount },
      });
      await HenchmanRecord.logEvent(actor, { type: "wageMissed", note: `${amount} gp` });
      await recordCalamity(actor, game.i18n.localize("ACKS-HENCHMEN.wage.missedCalamity"));
    } else {
      // The transfer: the employer's coins land on the hireling. What the
      // purse cannot represent exactly — no changer in the wilderness — books
      // as arrears until one is found.
      const r = await transferCoin({ from: employer, to: actor, gp: amount, upTo: true, reason: game.i18n.format("ACKS-HENCHMEN.wage.reason", { count: 1 }) });
      if (!r.ok) {
        refused.push({ amount, id: actor.id, reason: r.reason });
        continue;
      }
      const paidGp = (r.paidCp ?? 0) / 100;
      const owedGp = (r.arrearsCp ?? 0) / 100;
      movedCp += r.paidCp ?? 0;
      bookedCp += r.arrearsCp ?? 0;
      await actor.setFlag(MODULE_ID, FLAG_RECORD, {
        ...record,
        terms: {
          ...record.terms,
          lastPaidTime: paidThrough,
          ...(owedGp > 0 ? { arrearsGp: (record.terms?.arrearsGp ?? 0) + owedGp } : {}),
        },
      });
      await HenchmanRecord.logEvent(actor, {
        type: "wagePaid",
        note: owedGp > 0
          ? game.i18n.format("ACKS-HENCHMEN.wage.paidPart", { gp: paidGp, owed: owedGp })
          : game.i18n.format("ACKS-HENCHMEN.wage.paid", { gp: paidGp }),
      });
    }
  }
  const count = due.length - refused.length;
  const reasons = [...new Set(refused.map((d) => d.reason))];
  const unpaid = {
    ...(reasons.length === 1 && reasons[0] ? { reason: reasons[0] } : {}),
    payees: refused.map((d) => d.id),
  };
  if (!count) return { status: "refused", ...unpaid };
  if (markMissed) {
    Hooks.callAll(HOOKS.WAGES_MISSED, { employer, total: total - refused.reduce((s, d) => s + d.amount, 0), count });
    return { status: "missed", count };
  }
  // `total` is the coin that left the employer; `arrears` what was booked as
  // owed because no whole coin could pay it.
  Hooks.callAll(HOOKS.WAGES_PAID, { employer, total: movedCp / 100, arrears: bookedCp / 100, count });
  return { status: "paid", paid: movedCp / 100, arrears: bookedCp / 100, count, ...(refused.length ? unpaid : {}) };
}, { refuse: refuseStatus });

/**
 * Whisper each employer's wages-due card once per month owed: an employer is
 * reminded when the latest month boundary it owes is past the one its last
 * card named (`FLAG_WAGE_REMINDED`), and the card moves that mark on. A
 * payday moves the boundaries, so the next month owed is reminded once again.
 */
async function checkWagesDue(currentTime) {
  if (!getSetting("wageReminders")) return;
  // The clocks are read before any table, so a tick that runs no unmarked month loads nothing.
  const owing = [];
  for (const employer of allEmployers()) {
    await enrollNewcomers(employer, currentTime);
    if (mayOweWages(employer, currentTime)) owing.push(employer);
  }
  if (!owing.length) return;
  await remindOwing(owing, currentTime);
}

/** The reminder card and its mark, written from the pay tables the entry loads; a pass that cannot load them tries again on the next tick. */
const remindOwing = henchmenSets.pay.command(async (owing, currentTime) => {
  if (!(await billTablesInHand(owing, currentTime))) return;
  for (const employer of owing) {
    // The same list and Σ amount Pay will bill, so the card can never promise
    // one figure and charge another.
    const due = dueOf(employer, currentTime);
    if (!due.length) continue;
    const owedThrough = Math.max(...due.map((d) => d.paidThrough));
    if (owedThrough <= (employer.getFlag(MODULE_ID, FLAG_WAGE_REMINDED) ?? -Infinity)) continue;
    const total = due.reduce((s, d) => s + d.amount, 0);
    await postEventCard({
      titleKey: "ACKS-HENCHMEN.wage.dueTitle",
      bodyKey: "ACKS-HENCHMEN.wage.dueBody",
      data: { name: employer.name, count: due.length, total },
      buttons: [
        { action: "payWages", label: "ACKS-HENCHMEN.wage.pay", icon: "fas fa-coins", payload: { employerUuid: employer.uuid } },
        { action: "missWages", label: "ACKS-HENCHMEN.wage.markMissed", icon: "fas fa-ban", payload: { employerUuid: employer.uuid } },
      ],
      actor: employer,
    });
    await employer.setFlag(MODULE_ID, FLAG_WAGE_REMINDED, owedThrough);
  }
}, { refuse: refuseQuiet });

const wageLane = serialLane();

/**
 * Run the wages-due check at `worldTime` once every check queued before it has
 * finished. Ticks arrive faster than a card posts, and a check that started
 * before the last one wrote its mark would remind the same month twice.
 * @returns {Promise<void>} settles when this tick's check has run
 */
export function queueWagesDue(worldTime) {
  return wageLane(() => checkWagesDue(worldTime)).catch((error) => console.error(`${MODULE_ID} | wage reminder failed`, error));
}

/* ------------------------- watchers ------------------------- */

function isManagedHireling(actor) {
  return actor?.type !== undefined && adapter.isInService(actor) && Boolean(adapter.getManager(actor));
}

/** The permanent morale bumps a level gain crosses, read from the wages document the entry loads; null where it did not load, so none is recorded. */
const levelBumps = henchmenSets.wages.command(async (known, newLevel) => {
  return levelMoraleBumps(known, newLevel);
}, { refuse: refuseQuiet });

/** A henchman whose level changed takes the wage of its new rung, unless a wage was set by hand: the `pay` set loads here. */
const wageAtNewLevel = henchmenSets.pay.command(settleHirelingWage, { refuse: refuseQuiet });

/** An insisted order:the penalty the obedience page prints is applied to the loyalty, and the obedience roll opens. */
const insist = henchmenSets.morale.command(async (actor) => {
  const penalty = insistPenalty();
  if (penalty > 0) await addLoyaltyPermanent(actor, -penalty, "insistence");
  openObedienceRoll(actor, { reason: game.i18n.localize("ACKS-HENCHMEN.card.insisted") });
}, { refuse: refuseSay });

/** Keep `marks` in the special part of a hireling's `record`. */
async function markSpecial(actor, record, marks) {
  await actor.setFlag(MODULE_ID, FLAG_RECORD, { ...record, special: { ...record.special, ...marks } });
}

async function onUpdateActor(actor, changes, options = {}) {
  if (!isPrimaryGM()) return;
  if (!isManagedHireling(actor)) return;

  // --- A score typed on the sheet: the record's start where it holds none, else a ledger entry ---
  const typed = foundry.utils.getProperty(changes, "system.retainer.loyalty");
  if (typeof typed === "number" && !options?.[LOYALTY_WRITE_OPTION]) {
    if (await adoptSheetLoyalty(actor)) await syncLoyalty(actor);
    else await recordTypedLoyalty(actor, typed);
  }

  // --- Calamity: hp crossing to ≤ 0 (guarded against healing yo-yos) ---
  const newHp = foundry.utils.getProperty(changes, "system.hp.value");
  if (newHp !== undefined) {
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    const pending = record.special?.pendingCalamity ?? false;
    if (newHp <= 0 && !pending) {
      await markSpecial(actor, record, { pendingCalamity: true });
      await recordCalamity(actor, game.i18n.localize("ACKS-HENCHMEN.card.downedNote"), DOWNED);
    } else if (newHp > 0 && pending) {
      await markSpecial(actor, record, { pendingCalamity: false });
    }
  }

  // --- Calamity: a day without food, once for each stretch of them (RR 166) ---
  const foodless = foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${SURVIVAL_FLAG}.noFoodRun`);
  if (foodless !== undefined) {
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    const unfed = foodless > 0;
    if (unfed !== Boolean(record.special?.unfed)) {
      await markSpecial(actor, record, { unfed });
      if (unfed) await recordCalamity(actor, game.i18n.localize("ACKS-HENCHMEN.card.unfedNote"));
    }
  }

  // --- A change of level (Hit Dice for a monster) moves a henchman to the wage of its new rung ---
  const { getProperty } = foundry.utils;
  if (getProperty(changes, "system.details.level") !== undefined || getProperty(changes, "system.hp.hd") !== undefined) await wageAtNewLevel(actor);

  // --- Level gain: a permanent loyalty change per level and a loyalty roll (RR 166) ---
  const newLevel = foundry.utils.getProperty(changes, "system.details.level");
  if (newLevel !== undefined) {
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    const startLevel = record.counters?.startLevel ?? 0;
    const known = startLevel + (record.counters?.levelsGainedInService ?? 0);
    if (newLevel > known) {
      const counters = {
        ...record.counters,
        levelsGainedInService: (record.counters?.levelsGainedInService ?? 0) + (newLevel - known),
      };
      let morale = record.morale ?? { base: null, permanents: [] };
      // Permanent morale bumps at the levels the imported table names (RR
      // 166), each entry noting the level that earned it. Unread, none is
      // recorded.
      const crossed = await levelBumps(known, newLevel);
      const bumps = (crossed ?? []).map(({ level, bonus }) => ({
        time: now(),
        delta: bonus,
        reason: "levelGain",
        note: game.i18n.format("ACKS-HENCHMEN.moraleReason.levelNote", { level }),
        compensated: false,
      }));
      if (bumps.length) morale = { ...morale, permanents: [...(morale.permanents ?? []), ...bumps] };
      await actor.setFlag(MODULE_ID, FLAG_RECORD, { ...record, counters, morale });
      // The imported per-level figure; unread, none is recorded.
      await henchmenSets.loyalty.load();
      const perLevel = loyaltyChange("levelGain");
      if (perLevel !== null) await addLoyaltyPermanent(actor, perLevel * (newLevel - known), "levelGain");
      await postEventCard({
        titleKey: "ACKS-HENCHMEN.card.levelGainTitle",
        bodyKey: "ACKS-HENCHMEN.card.levelGainBody",
        data: { name: actor.name, level: newLevel },
        buttons: [
          { action: "rollLoyaltySecret", label: "ACKS-HENCHMEN.card.rollLoyalty", icon: "fas fa-eye-slash acks-extras-gi--hooded-figure", payload: { actorUuid: actor.uuid, reason: game.i18n.localize("ACKS-HENCHMEN.loyaltyReason.levelGain") } },
        ],
        actor,
      });
    }
  }
}

/* ------------------------- registration ------------------------- */

/**
 * A hireling who becomes Enervated suffers a calamity (RR 166).
 * @param {ActiveEffect} effect
 */
async function onCreateEffect(effect) {
  if (!isPrimaryGM() || !effect.statuses.has("enervated") || !isManagedHireling(effect.target)) return;
  await recordCalamity(effect.target, game.i18n.localize("ACKS-HENCHMEN.card.enervatedNote"));
}

/** Registers the actor-update watcher, the wages-due queue on world-time advance, and the engine's chat-card actions. */
export function registerEventEngine() {
  Hooks.on("updateActor", (actor, changes, options) => {
    onUpdateActor(actor, changes, options).catch((error) => console.error(`${MODULE_ID} | event watcher failed`, error));
  });
  Hooks.on("createActiveEffect", (effect) => {
    onCreateEffect(effect).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | event watcher failed`, error);
    });
  });
  // Living expenses are settled before the wages of the same month's end, so their card is posted first.
  onTimeAdvanced(async (worldTime) => {
    await queueLivingDue(worldTime);
    await queueWagesDue(worldTime);
  });
  registerLivingCards();

  // The loyalty throw is a Judge secret and opens on a GM's seat. A card
  // posted from a player's seat shows its buttons to that player as author;
  // pressing them there does nothing.
  registerCardAction("rollLoyaltySecret", async ({ actorUuid, reason }) => {
    if (!game.user.isGM) return;
    const actor = await fromUuid(actorUuid);
    if (actor) openLoyaltyRoll(actor, { reason });
  });
  registerCardAction("rollObedienceSecret", async ({ actorUuid, reason }) => {
    if (!game.user.isGM) return;
    const actor = await fromUuid(actorUuid);
    if (actor) openObedienceRoll(actor, { reason });
  });
  registerCardAction("waiveCalamityRoll", async ({ actorUuid }) => {
    if (!game.user.isGM) return;
    const actor = await fromUuid(actorUuid);
    if (actor) await HenchmanRecord.logEvent(actor, { type: "adjustment", note: game.i18n.localize("ACKS-HENCHMEN.card.waived") });
  });
  registerCardAction("insistOrder", async ({ actorUuid }) => {
    const actor = await fromUuid(actorUuid);
    if (!actor) return;
    // The penalty is the page's; unread, nothing is applied.
    await insist(actor);
  });
  registerCardAction(BEGRUDGED_ACTION, async ({ actorUuid }, event) => {
    const actor = await fromUuid(actorUuid);
    if (actor) await begrudgeTask(actor, event);
  }, { board: true });
  registerCardAction("payWages", async ({ employerUuid }) => {
    const employer = await fromUuid(employerUuid);
    if (employer) await payWagesFor(employer);
  });
  registerCardAction("missWages", async ({ employerUuid }) => {
    const employer = await fromUuid(employerUuid);
    if (employer) await payWagesFor(employer, { markMissed: true });
  });
  registerCardAction("dismissHireling", async ({ actorUuid, outcome }) => {
    const actor = await fromUuid(actorUuid);
    if (!actor) return;
    await dismissHireling(adapter.getManager(actor), actor, { note: outcome ?? "" });
  });
}
