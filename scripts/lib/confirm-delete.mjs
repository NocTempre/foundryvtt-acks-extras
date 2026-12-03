/* global game, foundry */
/**
 * The ONE way a press that deletes a Document asks first. The system's
 * "Confirm Item Deletion" world setting (`acks.confirmDeletion`, off by
 * default) decides whether a press asks at all, as it does for the system's own
 * sheets: with the setting off the press goes ahead, with it on the seat is
 * asked and a refusal or a closed dialog stops the delete. A press that always
 * asks, because what it destroys is more than a row, keeps its own dialog and
 * does not come through here.
 */
import { makeLoc } from "./util.mjs";

const loc = makeLoc("ACKS-LIB");

/**
 * Whether a delete press may go ahead. Resolves true at once where the system
 * setting is off (or missing); otherwise asks and resolves true only on a yes.
 * @param {object} [what]
 * @param {string} [what.name] what is being deleted, named in the default question
 * @param {string} [what.text] the question, already localized, in place of the default
 * @param {string} [what.title] the dialog title; defaults to the system's "Delete"
 * @returns {Promise<boolean>}
 */
export async function confirmDelete({ name, text, title } = {}) {
  let asks = false;
  try {
    asks = !!game.settings.get("acks", "confirmDeletion");
  } catch {
    asks = false;
  }
  if (!asks) return true;
  const question = text ?? (name ? loc("confirmDelete.named", { name }) : loc("confirmDelete.body"));
  const ok = await foundry.applications.api.DialogV2.confirm({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: title ?? game.i18n.localize("ACKS.Delete") },
    content: `<p>${foundry.utils.escapeHTML(question)}</p>`,
    rejectClose: false,
  }).catch(() => false);
  return !!ok;
}
