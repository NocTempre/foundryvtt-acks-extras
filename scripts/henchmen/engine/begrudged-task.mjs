// @ts-check
/* global game */
/**
 * A task done begrudgingly (RR 167): the hireling's proficiency throws take the
 * page's penalty until it stops. The obedience page's result does not say
 * whether a task, a journey or overtime was asked, so the Judge presses the card.
 */
import { FLAG_ROLL_MODS, MODULE_ID } from "../../lib/constants.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { optTable } from "../../lib/tables.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { turnSeconds } from "../../lib/time-unit.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { postEventCard } from "../chat/cards.mjs";
import { henchmenSets, refuseSay } from "../rules.mjs";
import { optCite } from "../rules/tables.mjs";

/** The card action that puts the penalty on. */
export const BEGRUDGED_ACTION = "begrudgedTask";

const LANG_PREFIX = "ACKS-HENCHMEN.begrudged";
const loc = makeLoc(LANG_PREFIX);

/** The obedience page is in this set, which each command loads first. */
const morale = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["morale"]);

/** @typedef {{penalty: number, turns: number}} Task */

/**
 * The page's figures, or null where either was not read.
 * @returns {Task | null}
 */
function printedTask() {
  const table = /** @type {{begrudgingTask?: number, begrudgingTurns?: number} | null} */ (optTable("morale", "hirelingObedience"));
  return asTask(table?.begrudgingTask, table?.begrudgingTurns);
}

/**
 * @param {unknown} penalty
 * @param {unknown} turns
 * @returns {Task | null}
 */
function asTask(penalty, turns) {
  const task = { penalty: Number(penalty), turns: Number(turns) };
  return Number.isInteger(task.penalty) && task.penalty !== 0 && task.turns > 0 ? task : null;
}

/** Post the Judge's card that offers the penalty; none where the page's figures were not read. */
export const postBegrudged = morale.command(async (/** @type {Actor.Implementation} */ actor) => {
  if (!printedTask()) return;
  await postEventCard({
    titleKey: `${LANG_PREFIX}.title`,
    bodyKey: `${LANG_PREFIX}.body`,
    data: { name: actor.name },
    buttons: [{ action: BEGRUDGED_ACTION, label: `${LANG_PREFIX}.apply`, icon: "fas fa-face-frown", tooltip: loc("tip"), payload: { actorUuid: actor.uuid } }],
    actor,
  });
}, { refuse: refuseSay });

/**
 * Put the penalty on the hireling as an effect that ends with the printed time; a right click asks both figures first.
 * @param {Actor.Implementation} actor
 * @param {Event} event
 */
export const begrudgeTask = morale.command(async (/** @type {Actor.Implementation} */ actor, /** @type {Event} */ event) => {
  const printed = printedTask();
  if (!printed || !game.user.isGM) return;
  const task = asksBoard(event) ? await askTask(printed) : printed;
  if (!task) return;
  const label = loc("effect");
  const part = { key: "begrudgedTask", on: "throw", value: task.penalty };
  const cite = /** @type {string | null} */ (optCite("morale", "hirelingObedience")) ?? "RR 167";
  const data = {
    name: label,
    img: "icons/svg/downgrade.svg",
    duration: { value: task.turns * turnSeconds(), units: "seconds" },
    flags: { [MODULE_ID]: { [FLAG_ROLL_MODS]: { id: "begrudgedTask", label, cite, sourceAlignment: null, parts: [part] } } },
  };
  await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {ActiveEffect.CreateData} */ (/** @type {unknown} */ (data))]);
}, { refuse: refuseSay });

/**
 * @param {Task} task
 * @returns {Promise<Task | null>}
 */
async function askTask({ penalty, turns }) {
  return askBoard({
    title: loc("effect"),
    content: [
      fieldHtml({ name: "penalty", label: loc("penalty"), kind: "number", value: penalty }),
      fieldHtml({ name: "turns", label: loc("turns"), kind: "number", value: turns }),
    ].join(""),
    read: (valueOf) => asTask(valueOf("penalty"), valueOf("turns")),
    once: { icon: "fas fa-face-frown", label: loc("apply") },
  });
}
