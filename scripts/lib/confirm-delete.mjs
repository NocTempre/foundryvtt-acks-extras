// @ts-check
/* global game, foundry */
/**
 * The ONE way a press that deletes or dismisses asks first. It asks every
 * time, until the seat ticks "Don't ask again" in the dialog: that ticks off
 * this client's `confirmDelete` setting, which the module's settings list turns
 * back on. The system's "Confirm Item Deletion" world setting (`acks.confirmDeletion`)
 * is the Judge's own switch for the world: while it is on, every seat is asked
 * whatever its own setting says, and the dialog offers no tick, since a tick
 * would change nothing. The system's setting is never what makes a press ask; the
 * module's setting does. A press whose dialog asks more than yes or no (a choice,
 * a tick that changes what is deleted) keeps its own dialog and does not come
 * through here.
 */
import { MODULE_ID } from "./constants.mjs";
import { makeLoc } from "./util.mjs";

const loc = makeLoc("ACKS-LIB");

/** The client setting a seat's "Don't ask again" turns off; true asks. */
export const CONFIRM_DELETE_SETTING = "confirmDelete";

/** @typedef {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>}} SettingsStore */

/**
 * `game.settings` for the settings of the system and of this module, which fvtt-types does not list.
 * @returns {SettingsStore}
 */
function settingsStore() {
  return /** @type {SettingsStore} */ (/** @type {unknown} */ (game.settings));
}

/** Whether the system's world setting makes every seat ask (off, or missing, when the setting is absent). */
function worldAsks() {
  try {
    return Boolean(settingsStore().get("acks", "confirmDeletion"));
  } catch {
    return false;
  }
}

/** Whether this client has not yet dismissed the question (true when the setting cannot be read). */
function seatAsks() {
  try {
    return settingsStore().get(MODULE_ID, CONFIRM_DELETE_SETTING) !== false;
  } catch {
    return true;
  }
}

/**
 * The yes button's answer: whether "Don't ask again" was ticked.
 * @param {PointerEvent | SubmitEvent} _event
 * @param {HTMLButtonElement} button
 * @returns {{dismissed: boolean}}
 */
function yesAnswer(_event, button) {
  return { dismissed: button.form?.querySelector("input[name=dontAsk]:checked") != null };
}

/**
 * Whether a delete or dismiss press may go ahead. Asks unless this seat ticked
 * "Don't ask again" and the world's setting is off; resolves true only on a yes,
 * so a refusal or a closed dialog stops the press. A tick is saved only on a yes.
 * @param {object} [what]
 * @param {string} [what.name] what is being deleted, named in the default question
 * @param {string} [what.text] the question, already localized and unescaped, in place of the default
 * @param {string} [what.title] the dialog title; defaults to the system's "Delete"
 * @param {string} [what.html] markup shown under the question, already escaped (a tally, a note)
 * @param {string} [what.yes] the yes button's label; defaults to the dialog's own
 * @param {boolean} [what.always] ask whatever the seat dismissed, with no tick: a bulk wipe is never silenced by a tick given on a single press
 * @returns {Promise<boolean>}
 */
export async function confirmDelete({ name, text, title, html = "", yes, always = false } = {}) {
  const worldForces = worldAsks() || always;
  if (!worldForces && !seatAsks()) return true;
  const question = text ?? (name ? loc("confirmDelete.named", { name }) : loc("confirmDelete.body"));
  const tick = worldForces
    ? ""
    : `<div class="form-group"><label class="checkbox" data-tooltip-text="${foundry.utils.escapeHTML(loc("confirmDelete.dontAskTip"))}"><input type="checkbox" name="dontAsk" /> ${foundry.utils.escapeHTML(loc("confirmDelete.dontAsk"))}</label></div>`;
  const answer = await foundry.applications.api.DialogV2.confirm({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: title ?? game.i18n.localize("ACKS.Delete") },
    content: `<p>${foundry.utils.escapeHTML(question)}</p>${html}${tick}`,
    yes: {
      ...(yes ? { label: yes } : {}),
      callback: yesAnswer,
    },
    no: { callback: () => false },
  });
  if (!answer) return false;
  if (typeof answer === "object" && answer.dismissed) {
    try {
      await settingsStore().set(MODULE_ID, CONFIRM_DELETE_SETTING, false);
    } catch (error) {
      console.warn(`${MODULE_ID} | the dismissed delete question could not be saved`, error);
    }
  }
  return true;
}
