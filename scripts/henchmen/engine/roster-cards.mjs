// @ts-check
/**
 * Two costs of leading henchmen that wait on the Judge, each asked for on an
 * event card: who leaves when a hire goes over the limit (RR 168), and the
 * loyalty the others lose when one who fell is left unrestored (RR 166).
 */
import { postEventCard, registerCardAction } from "../chat/cards.mjs";
import { henchmenSets, refuseQuiet, refuseSay } from "../rules.mjs";
import { penaltyDelta, penaltyReason } from "../rules/loyalty.mjs";
import { getSetting } from "../settings.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { hiredUnitsOf, rosterOf } from "./service-tree.mjs";
import { dismissHireling } from "./dismiss.mjs";
import { addLoyaltyPermanent } from "./events.mjs";
import { changeUnitLoyalty } from "./unit-loyalty.mjs";
import { checkHenchmanLimit, countedHenchmen } from "./hire-limits.mjs";

const loc = makeLoc("ACKS-HENCHMEN");
const COMRADE = "comrade";
const pay = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["pay"]);

/**
 * The actor at `uuid`, or null.
 * @param {string} uuid
 * @returns {Promise<Actor|null>}
 */
const personAt = async (uuid) => /** @type {Actor|null} */ (/** @type {unknown} */ (await fromUuid(uuid)));

/**
 * After a hire that put its employer over the limit, ask the Judges which of the others leaves.
 * @param {{employer: Actor, actor: Actor}} hired
 */
export const askWhoLeaves = pay.command(async (/** @type {{employer: Actor, actor: Actor}} */ { employer, actor }) => {
  if (getSetting("enforceHenchmanLimit") === "off") return;
  const { count, max } = checkHenchmanLimit(employer);
  const counted = countedHenchmen(employer);
  if (max === null || count <= max || counted.every((one) => one.id !== actor.id)) return;
  await postEventCard({
    titleKey: "ACKS-HENCHMEN.card.overLimitTitle",
    bodyKey: "ACKS-HENCHMEN.card.overLimitBody",
    data: { name: employer.name, count, max },
    buttons: counted.filter((one) => one.id !== actor.id).map((one) => ({
      action: "leaveOverLimit",
      label: loc("card.overLimitLeaves", { name: one.name }),
      icon: "fas fa-door-open",
      payload: { actorUuid: one.uuid, employerUuid: employer.uuid },
    })),
    actor: employer,
  });
}, { refuse: refuseQuiet });

/**
 * Dismiss the henchman a Judge named, while the employer is still over the limit.
 * @param {{actorUuid: string, employerUuid: string}} payload
 */
const leaveOverLimit = pay.command(async (/** @type {{actorUuid: string, employerUuid: string}} */ { actorUuid, employerUuid }) => {
  if (!game.user.isGM) return;
  const [actor, employer] = [await personAt(actorUuid), await personAt(employerUuid)];
  if (!actor || !employer) return;
  const { count, max } = checkHenchmanLimit(employer);
  if (max === null || count <= max) {
    notifyGuidance("info", loc("card.overLimitSettled", { name: employer.name }));
    return;
  }
  await dismissHireling(employer, actor, { note: loc("card.overLimitNote") });
}, { refuse: refuseSay });

/**
 * Record the loyalty every other hireling and hired unit of the employer loses, once for each fall, and say who.
 * @param {{actorUuid: string, employerUuid: string, time: number}} payload
 */
const leftUnrestored = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["loyalty"]).command(async (/** @type {{actorUuid: string, employerUuid: string, time: number}} */ { actorUuid, employerUuid, time }) => {
  if (!game.user.isGM) return;
  const [fallen, employer] = [await personAt(actorUuid), await personAt(employerUuid)];
  if (!fallen || !employer) return;
  const delta = penaltyDelta(COMRADE);
  /** @type {string[]} */
  const names = [];
  const source = `${COMRADE}:${fallen.id}:${time}`;
  if (delta !== null) {
    for (const one of rosterOf(employer).filter((each) => each.id !== fallen.id)) {
      if (await addLoyaltyPermanent(one, delta, penaltyReason(COMRADE), fallen.name, source)) names.push(one.name);
    }
    for (const unit of /** @type {Actor[]} */ (hiredUnitsOf(employer))) if (await changeUnitLoyalty(unit, delta, { reason: penaltyReason(COMRADE), note: fallen.name, source })) names.push(unit.name);
  }
  await postEventCard({
    titleKey: "ACKS-HENCHMEN.card.unrestoredTitle",
    bodyKey: names.length ? "ACKS-HENCHMEN.card.unrestoredBody" : "ACKS-HENCHMEN.card.unrestoredNone",
    data: { name: fallen.name, delta, names: names.join(", ") },
    actor: fallen,
  });
}, { refuse: refuseSay });

/** Registers the two cards' actions. */
export function registerRosterCards() {
  registerCardAction("leaveOverLimit", leaveOverLimit);
  registerCardAction("leftUnrestored", leftUnrestored);
}
