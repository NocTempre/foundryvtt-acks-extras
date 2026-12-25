// @ts-check
/**
 * A magic research throw made for something other than a project: attuning to a
 * dungeon, blessing a domain's fields, consecrating its ruler (RR 387, 422). It
 * reads what a project's throw reads: the ladder's target for the caster's
 * level, the Intellect bonus, what the caster's own abilities add, the failing band and the caster's saved change.
 */
import { signed } from "../lib/frame-model.mjs";
import { askThrow, asksBoard, editedThrow } from "../lib/throw-dialog.mjs";
import { explodedD20, rollThrow } from "../lib/throws.mjs";
import { makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { failBandOf } from "./research-fail-band.mjs";
import { aidThrow } from "./research-aids.mjs";
import { aidsOf, intBonusOf, levelOf } from "./research-people.mjs";
import { isAutoFail, readResearchTables } from "./research-tables.mjs";
import { RESEARCH_THROW, aidParts, savedThrow } from "./research-throw.mjs";
import { SACRIFICE_DIE } from "./sacrifice.mjs";

const PRESS_PREFIX = `${LANG_PREFIX}.press`;
const loc = makeLoc(PRESS_PREFIX);

/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdit} ThrowEdit */
/** @typedef {{modifier: number, target: number | null, source: string}} Facts */
/** @typedef {{natural: number, total: number, target: number | null, success: boolean | null, auto: boolean, roll: Roll<Record<string, unknown>>, row: import("../lib/roll-card.mjs").RollCardRow}} Thrown `success` is null where no target is known */

/**
 * What the caster's throw is worked out from.
 * @param {Actor.Stored} actor
 * @param {{penalty: number, why: string}} [against] what makes this throw harder, and in what words
 * @returns {Facts}
 */
function factsOf(actor, against) {
  const level = levelOf(actor.uuid);
  const target = readResearchTables().ladder.rungs.find((rung) => rung.level === level)?.throw ?? null;
  const int = intBonusOf(actor.uuid) ?? 0;
  const penalty = against?.penalty ?? 0;
  const aids = aidsOf({ kind: "" }, actor.uuid);
  const parts = [loc("level", { n: String(level ?? "—") }), int === 0 ? "" : loc("int", { n: signed(int) }), ...aidParts(aids), penalty === 0 ? "" : `${against?.why ?? ""} ${signed(0 - penalty)}`];
  return { modifier: int + aidThrow(aids) - penalty, target, source: parts.filter(Boolean).join(", ") };
}

/**
 * What a hand changes on the throw before anything is spent: a click changes nothing.
 * @param {Actor.Stored} actor
 * @param {{title: string, event: Event, against?: {penalty: number, why: string}}} press
 * @returns {Promise<ThrowEdit | null>} null when nothing is to be thrown
 */
export async function askPress(actor, { title, event, against }) {
  if (!asksBoard(event)) return {};
  return askThrow({ title, name: actor.name, ...factsOf(actor, against), holder: actor, id: RESEARCH_THROW, event });
}

/**
 * Make the throw.
 * @param {Actor.Stored} actor
 * @param {ThrowEdit} edit
 * @param {{penalty: number, why: string}} [against]
 * @returns {Promise<Thrown>}
 */
export async function throwPress(actor, edit, against) {
  const facts = factsOf(actor, against);
  const { asked, target, changed } = editedThrow(facts, edit, savedThrow(actor.uuid));
  const { roll, natural, total } = await rollThrow({ formula: explodedD20(SACRIFICE_DIE), parts: [facts.modifier], asked });
  const die = natural ?? total;
  const band = /** @type {{naturalMax: number} | null} */ (await failBandOf(actor.uuid));
  const auto = isAutoFail(readResearchTables().prose, die, /** @type {never} */ (band?.naturalMax ?? null)) === true;
  const reached = target === null ? null : total >= target;
  const success = auto ? false : reached;
  const verdicts = { true: "success", false: "failure", null: "unread" };
  return {
    natural: die, total, target, success, auto, roll,
    row: {
      name: actor.name,
      total,
      ...(target === null ? {} : { target, targetSuffix: "+" }),
      detail: [facts.source, changed, auto ? loc("auto") : ""].filter(Boolean).join(". "),
      outcome: loc(verdicts[/** @type {"true" | "false" | "null"} */ (String(success))]),
      emphasis: /** @type {const} */ ({ true: "success", false: "failure", null: "neutral" })[/** @type {"true" | "false" | "null"} */ (String(success))],
    },
  };
}
