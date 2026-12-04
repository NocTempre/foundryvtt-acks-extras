/* global foundry, ui */
/**
 * The divide prompt: how many to take off a stack, asked the same way by
 * every sheet that lists one.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { askOne } from "./ask.mjs";
import { makeLoc } from "./util.mjs";
import { divideStack, stackCountOf } from "./item-model.mjs";
import { isStackable } from "./storage-logic.mjs";

const loc = makeLoc(LANG_PREFIX);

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
  if (!made) ui.notifications.warn(loc("stack.divideRefused", { have }));
  return made;
}
