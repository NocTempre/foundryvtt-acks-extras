// @ts-check
/* global game, Hooks, foundry */
/**
 * Core patch: on the system's own actor sheets, an input an Active Effect
 * changes shows the STORED value, and the effect's result rides in its
 * tooltip. The system binds those inputs to prepared data and submits the
 * whole form on any change, so a shown result is written back as the base and
 * the effect compounds with every save. This module's character sheet does the
 * same from its own render (`#markOverriddenInputs`); see
 * docs/lib/DECISIONS.md, "The system's sheets show the stored value of a field
 * an effect changes".
 */
import { elementOf } from "../util.mjs";
import { MODULE_ID } from "../constants.mjs";

/** The system's base actor sheet class, inherited by every sheet built on it. */
const CORE_ACTOR_SHEET = "actor-v2";

/** @returns {string | undefined} the loaded system's id, absent before a system loads */
function systemId() {
  return game.system.id;
}

/**
 * A stored figure as the text an input shows: a string, number or boolean as written, anything else blank.
 * @param {unknown} value
 * @returns {string}
 */
function inputText(value) {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

/**
 * Whether a form control is a checkbox input.
 * @param {HTMLInputElement | HTMLSelectElement} input
 * @returns {input is HTMLInputElement}
 */
const isCheckbox = (input) => input.type === "checkbox";

/**
 * Put the stored value into every effect-changed actor field of one rendered sheet.
 * @param {foundry.applications.sheets.ActorSheetV2.Any} app
 * @param {HTMLElement} element
 */
function showStoredValues(app, element) {
  if (systemId() !== "acks") return;
  if (!app.options.classes.includes(CORE_ACTOR_SHEET)) return;
  showStoredInputs(app.actor, element);
}

/**
 * Put the stored value into every input under `element` that names an actor
 * field an Active Effect changes, with the value in force in its tooltip. For
 * a sheet whose inputs bind to prepared data and submit on change: the
 * system's (above) and the Follower Card.
 * @param {Actor.Implementation | null | undefined} actor
 * @param {Element | ArrayLike<Element> | null | undefined} element
 */
export function showStoredInputs(actor, element) {
  const overrides = /** @type {object | undefined} */ (actor?.overrides);
  if (!actor || !overrides || foundry.utils.isEmpty(overrides)) return;
  const root = elementOf(element);
  if (!root) return;
  const inputs = /** @type {NodeListOf<HTMLInputElement | HTMLSelectElement>} */ (
    root.querySelectorAll("input[name^=\"system.\"], select[name^=\"system.\"]")
  );
  for (const input of inputs) {
    // An embedded item's row names its own document's fields, not the actor's;
    // a wrapper carrying the actor's own id (the Follower Card's) is no row.
    const row = /** @type {HTMLElement | null} */ (input.closest("[data-item-id], [data-item-uuid]"));
    if (row && row.dataset["itemId"] !== actor.id) continue;
    if (!foundry.utils.hasProperty(overrides, input.name)) continue;
    /** @type {unknown} */
    const stored = foundry.utils.getProperty(actor._source, input.name);
    if (isCheckbox(input)) input.checked = Boolean(stored);
    else input.value = inputText(stored);
    input.classList.add(`${MODULE_ID}-overridden`);
    input.dataset["tooltip"] = game.i18n.format("ACKS-LIB.storedInput.effectiveTip", {
      value: inputText(foundry.utils.getProperty(actor, input.name)),
    });
  }
}

/** Registered at ready, with the other core patches. */
export function installStoredInputs() {
  Hooks.on("renderActorSheetV2", (app, element) => {
    try {
      showStoredValues(app, element);
    } catch (error) {
      console.warn(`${MODULE_ID} | stored-value inputs failed`, error);
    }
  });
}
