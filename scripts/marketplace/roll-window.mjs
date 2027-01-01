// @ts-check
/**
 * The two presses of every roll this module makes, as the module's own rolls
 * have them: a click rolls at once with the figures as worked out, a right
 * click opens the module's roll window first, with a situational modifier and
 * who sees the result. Closing the window makes no roll.
 */

import { rollDetailsDialog } from "../lib/roll-dialog.mjs";

/** @typedef {{bonus: number, messageMode: string, fields: Record<string, string>}} Answer */

/** Whether a press asks for the window: a right click, a long press or the menu key. */
export const asksWindow = (/** @type {any} */ event) => event?.type === "contextmenu" || (event?.type === "auxclick" && event.button === 2);

/**
 * The modifier and visibility of a roll about to be made.
 * @param {any} options  as acks-extras's `rollDetailsDialog` takes them
 * @param {Event} [event]   the press; anything but a right click asks nothing
 * @returns {Promise<Answer | null>} null when the window is closed: nothing is rolled
 */
export async function askRoll(options, event) {
  if (!asksWindow(event)) return { bonus: 0, messageMode: options.messageMode ?? /** @type {any} */ (game.settings).get("core", "messageMode"), fields: {} };
  event?.preventDefault();
  event?.stopPropagation();
  return rollDetailsDialog(options);
}

/** A situational modifier as a typed or relayed answer gives it: a whole number, within reason. */
export const situational = (/** @type {any} */ value) => Math.max(-999, Math.min(999, Math.trunc(Number(value)) || 0));
