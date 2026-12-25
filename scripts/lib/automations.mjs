// @ts-check
/* global game */
/**
 * The one switchboard for what the module does by itself. A listener is given
 * its switch here (`automated`), and the Automations form
 * (`apps/automations-app.mjs`) draws every row of `automation-catalog.mjs`.
 * Off, the module stops doing the thing; the fields and buttons to do it by hand stay.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { OWN } from "./automation-catalog.mjs";

/** @typedef {import("./automation-catalog.mjs").AutomationKey} AutomationKey */

/** Where the form's words stand. */
export const AUTOMATION_PREFIX = `${LANG_PREFIX}.automation`;

/** The values that mean off, a setting of several choices included. */
const OFF = new Set([false, "off", "none"]);

/** Whether the switches stand in the settings; before that everything is on. */
let registered = false;

const store = () => /** @type {{register: (scope: string, key: string, data: object) => void, get: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings));

/** Register the switches of `OWN`. At `init`. */
export function registerAutomations() {
  for (const key of Object.values(OWN).flat()) {
    store().register(MODULE_ID, key, { name: `${AUTOMATION_PREFIX}.${key}.name`, hint: `${AUTOMATION_PREFIX}.${key}.hint`, scope: "world", config: false, type: Boolean, default: true });
  }
  registered = true;
}

/**
 * Whether an automation is switched on.
 * @param {AutomationKey} key
 * @returns {boolean}
 */
export const automationOn = (key) => !registered || !OFF.has(/** @type {string | boolean} */ (store().get(MODULE_ID, key)));

/**
 * A listener that runs only while its automation is on, read at each call.
 * @template {(...args: never[]) => unknown} Listener
 * @param {AutomationKey} key
 * @param {Listener} listener
 * @returns {Listener}
 */
export const automated = (key, listener) => /** @type {Listener} */ ((...args) => (automationOn(key) ? listener(...args) : undefined));

/**
 * Marks a listener that needs no switch: it redraws, indexes or cleans up, and
 * works out, rolls and changes nothing for a user.
 * @template Listener
 * @param {Listener} listener
 * @returns {Listener}
 */
export const unswitched = (listener) => listener;
