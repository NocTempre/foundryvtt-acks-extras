// @ts-check
/* global game */
/**
 * The Judge's pen on what one body of a hired unit's stack is paid a month. The
 * figure is kept on the stack (`service.wageTyped`), which the unit's wage
 * figure (`unit-wage-figure.mjs`) reads before any table.
 */
import { askOne } from "../../lib/ask.mjs";
import { patchStack } from "../../lib/group.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";
import { stackWage } from "../unit-wage-figure.mjs";
import { henchmenSets, refuseFalse } from "../rules.mjs";

const WAGE_PREFIX = "ACKS-HENCHMEN.group.row";
const loc = makeLoc(WAGE_PREFIX);

/** @typedef {{service?: Record<string, unknown> | null}} Stack */

/**
 * Ask for a stack's monthly wage over the worked figure and write it; left empty, the worked figure stands again.
 * @param {Actor} group
 * @param {unknown} key the stack's
 * @returns {Promise<boolean>} whether a change was written
 */
async function askWage(group, key) {
  const stackKey = String(key);
  const system = /** @type {{stackOf: (key: string) => Stack | null}} */ (/** @type {unknown} */ (group.system));
  const stack = system.stackOf(stackKey);
  if (!game.user.isGM || !stack) return false;
  const figure = stackWage(group, stack);
  const worked = figure?.worked === undefined ? figure?.each : figure.worked;
  const answer = await askOne({
    title: loc("wageTitle"),
    label: loc("wageLabel"),
    type: "number",
    value: numOrNull(stack.service?.["wageTyped"]) ?? "",
    attrs: { min: 0, step: "any", placeholder: worked ?? "" },
    hint: loc("wageHint"),
    okLabel: loc("apply"),
  });
  if (answer === null) return false;
  await patchStack(group, stackKey, (/** @type {Stack} */ held) => {
    held.service = { ...held.service, wageTyped: numOrNull(answer) };
  });
  return true;
}

const unit = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["unit"]);

/** `askWage`, entered through the `unit` set so the worked figure is never read from a table still loading. */
export const openWageDialog = /** @type {typeof askWage} */ (unit.command(askWage, { refuse: refuseFalse }));
