// @ts-check
/** The button on a caster's divine power panel that opens the Congregation window (`apps/devotion-window.mjs`). It opens through the API, since the window reads what the strip is drawn from. */
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX } from "./constants.mjs";

const DEVOTION_PREFIX = `${LANG_PREFIX}.devotion`;
const loc = makeLoc(DEVOTION_PREFIX);

/**
 * The button, for the panel of divine power and a seat that owns the caster.
 * @param {Actor.Stored} actor
 * @param {unknown} panel the panel's model
 * @returns {string} "" where none is drawn
 */
export function devotionButton(actor, panel) {
  if (/** @type {{kind?: string}} */ (panel).kind !== "divine" || !actor.isOwner) return "";
  return `<button type="button" class="acks-btn acks-btn--secondary acks-extras-classes-sacrifice" data-devotion-open="1" data-tooltip-text="${esc(loc("openTip"))}"><i class="fa-solid fa-hands-praying" inert></i> ${esc(loc("open"))}</button>`;
}

/**
 * Open the window at a press of the button.
 * @param {Element} strip
 * @param {Actor.Stored} actor
 */
export function wireDevotion(strip, actor) {
  strip.addEventListener("click", (event) => {
    if (!(/** @type {Element} */ (event.target).closest("[data-devotion-open]"))) return;
    event.preventDefault();
    /** @type {{magic: {devotion: {open: (actor: Actor.Stored) => Promise<void>}}}} */ (/** @type {unknown} */ (globalThis.acksExtras)).magic.devotion.open(actor).catch(console.error);
  });
}
