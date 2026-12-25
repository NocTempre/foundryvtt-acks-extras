/* global game, ui, ChatMessage, Actor */
/**
 * Training conscripts and inspecting a unit (RR 114, 431), one code for every
 * trainer: the employer who holds the Manual of Arms ranks, a hired character
 * who does, and a hired marshal are all asked of `troopCapability` (`train.types`
 * and `train.max`), and nothing here reads what kind of person stands in the slot.
 *
 * A batch of a conscript stack's bodies is begun (`beginTraining`: the employer
 * pays the table's training and equipment gold for each, and the stack records
 * `service.training {type, count, trainerUuid, from, until}` against the world clock),
 * then finished (`finishTraining`: the bodies are split off to a stack of the
 * trained type, which keeps their records, hit points and wounds, and is dressed
 * in the type's loadout A) or stopped (`stopTraining`: nothing is refunded, since no
 * refund is printed). An inspection (`inspectUnit`) writes the Manual of Arms bonus
 * on the stacks the inspector can train until it lapses; the world clock is never
 * advanced here.
 *
 * Every write runs on the seat that pressed it, with no socket: the seat must own
 * the group, the trainer and the payer. A Player's seat is held to the figures
 * (`trainingProblems`) and to the clock; a Judge's seat is warned and goes on.
 */
import { MODULE_ID, FLAG_RECORD } from "../constants.mjs";
import { billedGroups, rosterOf } from "./service-tree.mjs";
import { MOUNTED_TYPES, billedRootOf, dressStack, troopBodyFlags } from "./hire-group.mjs";
import { troopCapability } from "./troop-capability.mjs";
import { roleOfType } from "../rules/troop-capability.mjs";
import { CONSCRIPT_TYPE, originOf, printedHp, serviceIn, serviceMorale, serviceOfKind, troopClassName, troopRow } from "../rules/troops.mjs";
import { inspectionFigures, qualifying, trainingFigures, trainingProblems } from "../rules/training.mjs";
import { now } from "../time.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { spanSeconds } from "../../lib/world-time.mjs";
import * as adapter from "../acks-adapter.mjs";
import { splitPlan } from "../../lib/group-logic.mjs";
import { countKey, docOf, locOr, makeLoc } from "../../lib/util.mjs";
import * as services from "../../lib/services.mjs";
import { henchmenSets, refuseNotDone } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { STOCK_HIT_DICE } from "../../lib/stock-dice.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.train";
const loc = makeLoc(LANG_PREFIX);
const countText = (key, n) => loc(countKey(key, n), { n });
const typeText = (type) => locOr(`ACKS-HENCHMEN.troop.${type}`, type);
const acksGroups = () => globalThis.acksExtras?.lib?.groups ?? null;

/** Say a refusal or a warning in the module's words. */
const tell = (level, key, data) => notifyGuidance(level, loc(key, data));

/** The employer a group's stacks are paid by: its billed root's, or null where none stands. */
function employerOf(group) {
  const root = billedRootOf(group);
  return root ? docOf(root.system.unit.employerUuid) : null;
}

/** The cards of the group's own unit, the group and the groups inside it that the same bill reaches. */
const cardsOf = (group) => billedGroups(billedRootOf(group) ?? group);

/**
 * Who can train for an employer: the employer and each of his hired characters, with what
 * `troopCapability` says each can train. A Judge's seat is offered every type a marshal's row
 * names (`open`), a Player's only the types he trains now.
 * @param {Actor} employer
 * @param {{judge: boolean}} seat
 * @returns {{actor: Actor, types: string[], max: number|null}[]} only those who can train a type
 */
export function trainersOf(employer, { judge }) {
  const people = [employer, ...rosterOf(employer).filter((a) => a.uuid !== employer.uuid)];
  return people
    .map((actor) => {
      const { train } = troopCapability(actor);
      return { actor, types: judge ? train.open : train.types, max: train.max };
    })
    .filter((t) => t.types.length > 0);
}

/** The bodies a trainer holds in training now, over every stack of the employer's units. */
export function heldInTraining(group, trainerUuid) {
  let held = 0;
  const root = billedRootOf(group);
  const employerUuid = root?.system?.unit?.employerUuid;
  for (const unit of game.actors.filter((a) => a.system?.unit?.employerUuid === employerUuid && a.system?.unit?.category === "mercenary")) {
    for (const card of billedGroups(unit)) {
      for (const s of card.system?.stacks ?? []) if (s.service?.training?.trainerUuid === trainerUuid) held += Number(s.service.training.count) || 0;
    }
  }
  return held;
}

/**
 * What a batch on a conscript stack comes to, read for the dialog and again by `beginTraining`: the
 * figures, how many qualify, what the trainer has room for, the bodies that can be sent, and the
 * problems with the count asked.
 * @param {Actor} group
 * @param {object} stack
 * @param {{type: string, count: number, trainer: Actor|null}} pick
 */
export function trainingPlan(group, stack, { type, count, trainer }) {
  const figures = trainingFigures(type, count);
  const share = qualifying(type, { current: stack.size?.current ?? 0, trained: stack.service?.trained ?? {}, factor: serviceIn(stack).qualify });
  const max = trainer ? troopCapability(trainer).train.max : null;
  const room = max === null ? null : Math.max(0, max - heldInTraining(group, trainer.uuid));
  const deployed = (stack.roster ?? []).filter((m) => m.state === "deployed").length;
  const movable = Math.max(0, (stack.size?.current ?? 0) - deployed);
  return { figures, qualifying: share, room, movable, problems: trainingProblems({ count, movable, qualifying: share, room, figures }) };
}

/** The line a problem is told in. */
const problemText = (code) => loc(`problem.${code}`);

/**
 * Begin training `count` of a conscript stack's bodies into `type` under `trainerUuid`: the employer is
 * charged the table's gold for each body, and the stack records the batch with the clock's start
 * and end. A Player's seat is refused by any problem of the batch, a Judge's seat warned of each
 * and goes on, charging only the figures that are stored. Nothing is written when a refusal or a
 * short purse stops it.
 * @param {Actor} group
 * @param {string} stackKey
 * @param {{trainerUuid: string, type: string, count: number}} pick
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export const beginTraining = henchmenSets.wages.command(async (group, stackKey, { trainerUuid, type, count }) => {
  const judge = Boolean(game.user?.isGM);
  const stack = group?.system?.stackOf?.(stackKey);
  const refuse = (reason, key = reason, data) => {
    tell("warn", `refused.${key}`, data);
    return { ok: false, reason };
  };
  if (!stack || stack.service?.type !== CONSCRIPT_TYPE) return refuse("stack");
  if (stack.service.training) return refuse("busy");
  const employer = employerOf(group);
  const trainer = docOf(trainerUuid);
  if (!employer || !trainer) return refuse("people");
  if (!group.isOwner || !trainer.isOwner || !employer.isOwner) return refuse("owner");
  const can = troopCapability(trainer).train;
  if (!(judge ? can.open : can.types).includes(type)) return refuse("type");
  const plan = trainingPlan(group, stack, { type, count, trainer });
  if (plan.problems.includes("count")) return refuse("count");
  if (plan.problems.length) {
    if (!judge) return refuse(plan.problems[0], "problem", { problem: problemText(plan.problems[0]) });
    for (const code of plan.problems) notifyGuidance("warn", problemText(code));
  }
  const seconds = plan.figures?.time ? spanSeconds(plan.figures.time.value, plan.figures.time.unit) : null;
  const from = now();
  const until = seconds === null ? null : from + Math.round(seconds);
  const total = plan.figures?.total ?? null;
  if (total > 0) {
    const paid = await adapter.spendGold(employer, total, loc("reason", { count, type: typeText(type), group: group.name }), { judge });
    if (!paid) return { ok: false, reason: "funds" };
  }
  const written = await acksGroups().patchStack(group, stackKey, (s) => {
    s.service = { ...s.service, training: { type, count, trainerUuid, from, until } };
  });
  if (!written) return { ok: false, reason: "stack" };
  // A marshal trains the type his first training fixes; the one write a marshal's training makes to him.
  const record = trainer.getFlag?.(MODULE_ID, FLAG_RECORD);
  if (roleOfType(record?.rolled?.specialistType)?.role === "marshal" && record?.special?.trainsType !== type) {
    await trainer.setFlag(MODULE_ID, FLAG_RECORD, { special: { trainsType: type } });
  }
  void ChatMessage.create({
    content: noticeCard("training", `<p>${loc("beganChat", { trainer: trainer.name, count, type: typeText(type), group: group.name, until: until === null ? loc("noDate") : dateLabel(until) })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { ok: true };
}, { refuse: refuseNotDone });

/** A fresh stat block for a trained body, made as the hire's prototype is but never saved: the group mints its base when the bodies first take the field. */
function trainedSnapshot(type, row, hd) {
  const proto = new Actor.implementation({
    name: typeText(type),
    type: "character",
    flags: troopBodyFlags(row),
    system: { details: { level: row?.level ?? 0, class: troopClassName(row) ?? "" }, hp: { hd } },
  });
  return proto.toObject();
}

/**
 * Finish a stack's training: its bodies in the batch are split off to a stack of the trained type
 * that keeps their records (so their hit points and wounds), counts and billing, with the type's
 * base morale, its mounted weight and loadout A. A Player's seat may finish only once the batch's
 * time has run; a Judge's seat is warned of an early finish and goes on. A batch the stack no
 * longer holds all the bodies of (casualties, bodies on the map) finishes with those it can send.
 * @param {Actor} group
 * @param {string} stackKey
 * @returns {Promise<{ok: boolean, reason?: string, key?: string}>}
 */
export const finishTraining = henchmenSets.wages.command(async (group, stackKey) => {
  const judge = Boolean(game.user?.isGM);
  const stack = group?.system?.stackOf?.(stackKey);
  const batch = stack?.service?.training;
  if (!batch) return { ok: false, reason: "stack" };
  if (!group.isOwner) {
    tell("warn", "refused.owner");
    return { ok: false, reason: "owner" };
  }
  const early = batch.until === null || batch.until === undefined || now() < batch.until;
  if (early) {
    if (!judge) {
      tell("warn", "refused.early", { date: batch.until == null ? loc("noDate") : dateLabel(batch.until) });
      return { ok: false, reason: "early" };
    }
    tell("warn", "earlyWarn");
  }
  const n = Math.min(Number(batch.count) || 0, stack.size?.current ?? 0);
  if (!splitPlan(stack, n)) {
    tell("warn", "refused.count");
    return { ok: false, reason: "count" };
  }
  const type = batch.type;
  const row = troopRow({ type });
  const service = { type, ...serviceOfKind("regular"), ...originOf(serviceIn(stack)) };
  const baseMorale = serviceMorale(service);
  const key = await acksGroups().splitStack(group, stackKey, n, (made, from) => {
    made.template = { uuid: null, type: "character", label: typeText(type), snapshot: trainedSnapshot(type, row, STOCK_HIT_DICE), snapshotTime: now() };
    made.service = service;
    made.baseMorale = baseMorale;
    made.mounted = MOUNTED_TYPES.has(type);
    made.fixedHp = printedHp(row);
    made.kit = {};
    made.inspected = { until: null, bonus: null };
    const { training, ...rest } = from.service ?? {};
    from.service = { ...rest, trained: { ...rest.trained, [type]: (Number(rest.trained?.[type]) || 0) + n } };
  });
  if (!key) {
    tell("warn", "refused.count");
    return { ok: false, reason: "count" };
  }
  await dressStack(group, key, row);
  const employer = employerOf(group);
  void ChatMessage.create({
    content: noticeCard("training", `<p>${loc("finishedChat", { count: n, type: typeText(type), group: group.name })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer ?? undefined }),
  });
  return { ok: true, key };
}, { refuse: refuseNotDone });

/**
 * Stop a stack's training: the batch's record is cleared and its bodies stay conscripts. The gold
 * paid is not refunded, since no refund is printed.
 * @param {Actor} group
 * @param {string} stackKey
 * @returns {Promise<boolean>}
 */
export async function stopTraining(group, stackKey) {
  if (!group?.isOwner) {
    tell("warn", "refused.owner");
    return false;
  }
  return acksGroups().patchStack(group, stackKey, (s) => {
    const { training, ...rest } = s.service ?? {};
    s.service = rest;
  });
}

/**
 * The stacks of a unit an inspector can train: every stack of the unit's cards whose `service.type`
 * is one of the types he trains now, with the card it stands on.
 * @param {Actor} group
 * @param {Actor} inspector
 * @returns {{card: Actor, stack: object}[]}
 */
export function inspectable(group, inspector) {
  const types = new Set(troopCapability(inspector).train.types);
  return cardsOf(group).flatMap((card) => (card.system?.stacks ?? []).filter((s) => s.service?.type && types.has(s.service.type)).map((stack) => ({ card, stack })));
}

/**
 * Inspect a unit: the stacks `inspector` can train take the Manual of Arms morale bonus until it
 * lapses, and the chat line names how many turns it took. The clock is not advanced. Refused where
 * the seat does not own the inspector, where the inspection's figures are not stored, and where
 * the inspector has no stack to inspect; a card of the unit the seat does not own is left as it was.
 * @param {Actor} group
 * @param {string} inspectorUuid
 * @returns {Promise<{ok: boolean, reason?: string, bodies?: number}>}
 */
export const inspectUnit = henchmenSets.wages.command(async (group, inspectorUuid) => {
  const inspector = docOf(inspectorUuid);
  if (!group || !inspector) return { ok: false, reason: "people" };
  if (!group.isOwner || !inspector.isOwner) {
    tell("warn", "refused.owner");
    return { ok: false, reason: "owner" };
  }
  const mine = inspectable(group, inspector).filter(({ card }) => card.isOwner);
  const bodies = mine.reduce((n, { stack }) => n + (stack.size?.current ?? 0), 0);
  if (!mine.length) {
    tell("warn", "refused.nothing", { name: inspector.name });
    return { ok: false, reason: "nothing" };
  }
  const figures = inspectionFigures(bodies);
  const seconds = figures ? spanSeconds(figures.lasts.value, figures.lasts.unit) : null;
  if (!figures || seconds === null) {
    tell("warn", "refused.unread");
    return { ok: false, reason: "unread" };
  }
  const until = now() + Math.round(seconds);
  for (const card of new Set(mine.map((m) => m.card))) {
    const keys = new Set(mine.filter((m) => m.card === card).map((m) => m.stack.key));
    const stacks = card.system.toObject().stacks;
    for (const stack of stacks) if (keys.has(stack.key)) stack.inspected = { until, bonus: figures.bonus };
    await card.update({ "system.stacks": stacks });
  }
  const employer = employerOf(group);
  void ChatMessage.create({
    content: noticeCard("inspected", `<p>${loc("inspectedChat", { name: inspector.name, bodies: countText("troops", bodies), group: group.name, turns: countText("turns", figures.turns), bonus: figures.bonus > 0 ? `+${figures.bonus}` : String(figures.bonus), until: dateLabel(until) })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer ?? undefined }),
  });
  return { ok: true, bodies };
}, { refuse: refuseNotDone });

/** Whether a stack's inspection still stands at the world clock, as `{bonus, until}`, else null. */
export function inspectionOf(stack) {
  const i = stack?.inspected;
  return i?.until != null && i.bonus != null && now() < i.until ? { bonus: i.bonus, until: i.until } : null;
}

// The lib service the group sheet's Unit section asks for its Inspect press: a label and a tooltip for a hired
// unit this seat owns that has an inspector to pick, and the press itself. The dialog is opened lazily so a
// world that never inspects never loads it.
services.register("unit-inspect", {
  of(group) {
    if (!group?.isOwner || !group.system?.unit?.employerUuid || !group.system.stacks?.some((s) => s.service?.type)) return null;
    return { label: loc("inspect"), tip: loc("inspectTip") };
  },
  async press(group) {
    await (await import("../apps/train-dialog.mjs")).openInspectDialog(group);
  },
});
