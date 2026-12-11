/* global ui */
/**
 * The stack prompts: how many to take off a stack (divide) and how much to use
 * from one (use), each asked the same way by every sheet that lists a stack.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { askOne } from "./ask.mjs";
import { makeLoc } from "./util.mjs";
import { divideStack, stackCountOf } from "./item-model.mjs";
import { isStackable } from "./storage-logic.mjs";
import { fillOf, spendFrom } from "./stack-fill.mjs";
import { notifyGuidance } from "./notify.mjs";

const loc = makeLoc(LANG_PREFIX);

/** The width inside which a typed figure counts as what is left, so float dust never reads as one over. */
const FIGURE_DUST = 1e-9;

/** A figure as a prompt prints it: at most two decimals, no trailing zeros. */
const shown = (n) => String(Math.round(Number(n) * 100) / 100);

/**
 * Ask how many to take off `item`'s stack and divide that many into a row of
 * their own (`divideStack`). A prompt dismissed writes nothing and says
 * nothing; a count that does not fall strictly inside the stack — none, all
 * of it, or more — is refused with a warning.
 * @returns {Promise<Item|null>} the new row, or null when nothing was divided
 */
export async function promptDivide(item) {
  const have = stackCountOf(item) ?? 0;
  if (!item || !isStackable(item) || have < 2) return null;
  const answer = await askOne({
    title: loc("stack.divideTitle", { name: item.name }),
    label: loc("stack.divideCount", { have }),
    name: "count",
    type: "number",
    value: Math.floor(have / 2),
    attrs: { min: 1, max: have - 1, step: 1 },
    okLabel: loc("stack.divide"),
  });
  // A dismissed prompt answers null; a count of 0 is an answer, and a refused one.
  if (answer == null) return null;
  const made = await divideStack(item, Number(answer));
  if (!made) notifyGuidance("warn", loc("stack.divideRefused", { have }));
  return made;
}

/**
 * Ask how much to use from `item`'s stack and spend it through the stack's own
 * store (`spendFrom`), the same spend automation makes. The label is chosen by
 * the fill's unit (a count, days or charges); `omitCount` leaves what is left
 * out of the label, the field's bound and the refusal, for a viewer who may not
 * be told it, and a stack at none is asked all the same and refuses what is
 * typed. A prompt dismissed writes nothing and says nothing; an amount
 * that is not above none, is above what is left, or is a fraction of a count is
 * refused with a warning. Counts and charges are whole numbers, days may be
 * fractions.
 * @param {Item} item
 * @param {{omitCount?: boolean}} [opts]
 * @returns {Promise<{spent: number, left: number}|null>} null where nothing was spent
 */
export async function promptUse(item, { omitCount = false } = {}) {
  const fill = fillOf(item);
  // An empty stack still asks of a viewer not told its count, so that being asked says nothing of it.
  if (!fill || (!omitCount && !(fill.left > 0))) return null;
  const whole = fill.unit !== "days";
  const left = shown(fill.left);
  const answer = await askOne({
    title: loc("stack.useTitle", { name: item.name }),
    label: loc(`stack.${omitCount ? "useLabelBlind" : "useLabel"}.${fill.unit}`, { left }),
    name: "count",
    type: "number",
    value: omitCount ? 1 : Math.min(1, fill.left),
    attrs: { min: 0, max: omitCount ? null : fill.left, step: whole ? 1 : "any" },
    okLabel: loc("stack.useOk"),
  });
  if (answer == null) return null;
  const n = Number(answer);
  const fits = answer !== "" && Number.isFinite(n) && n > 0 && n <= fill.left + FIGURE_DUST && (!whole || Number.isInteger(n));
  if (!fits) {
    notifyGuidance("warn", loc(omitCount ? "stack.useRefusedBlind" : "stack.useRefused", { name: item.name, left }));
    return null;
  }
  return spendFrom(item, n);
}
