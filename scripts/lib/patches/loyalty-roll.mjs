// @ts-check
/* global CONFIG, game */
/**
 * Core patch: an actor's loyalty roll is refused while its Loyalty field is
 * empty.
 *
 * Core's `rollLoyalty` adds the field to 2d6 as it stands, and an empty field
 * is no score to add. Every Loyalty button on a sheet — the system's header button and
 * hireling list, this module's Service panel, Rolls tab, Follower Card and
 * monster sheet — ends in that method, so wrapping it is the one place a blank
 * score is told from a score. A blank is refused with a warning naming the
 * sheet's Loyalty field, never rolled as if a figure were there; any other
 * score runs core's roll untouched.
 *
 * This is the method's one wrapper.
 */
import { MODULE_ID } from "../constants.mjs";
import { notifyGuidance } from "../notify.mjs";
import { withLegacyRollModes } from "../legacy-roll-modes.mjs";
import { skipDialogKey } from "../roll-dialog.mjs";
import { withShift } from "../status-effects.mjs";
import { askThrow, editedThrow, savedChange } from "../throw-dialog.mjs";
import { linedCard, withCard } from "./system-throw.mjs";

/** @typedef {{register: (owner: string, path: string, wrapper: (...args: never[]) => unknown, kind: "MIXED" | "WRAPPER") => unknown}} LibWrapper */
/** @typedef {{event?: unknown, press?: boolean}} LoyaltyOptions `press` is a sheet's row pressed: a click rolls at once, a right click opens the board */
/** @typedef {(options?: LoyaltyOptions) => unknown} RollLoyalty */
/** @typedef {{name: string, system?: {retainer?: {loyalty?: unknown}}, rollLoyalty?: RollLoyalty}} LoyaltyActor */

/**
 * The libWrapper API, or undefined where the module is not active.
 * @returns {LibWrapper | undefined}
 */
function libWrapperApi() {
  return /** @type {{libWrapper?: LibWrapper}} */ (globalThis).libWrapper;
}

/**
 * Core's config, read for the Actor document class, which is absent before the system sets it.
 * @returns {{Actor?: {documentClass?: {prototype?: Actor}}}}
 */
function actorConfig() {
  return CONFIG;
}

/** The id a hireling's saved change to its loyalty roll is kept under. */
const SAVED_ID = "loyalty";

/**
 * A sheet's press: the board's change and the saved one are held on the score while the system reads it, with no window of its own.
 * @param {LoyaltyActor} actor
 * @param {RollLoyalty} wrapped
 * @param {number} score
 * @param {unknown} event
 * @returns {Promise<unknown>} undefined where the board was closed or saved
 */
async function pressLoyalty(actor, wrapped, score, event) {
  const title = game.i18n.localize("ACKS.loyalty.check");
  const edit = await askThrow({ title, name: actor.name, source: "2d6", modifier: score, holder: actor, id: SAVED_ID, event });
  if (!edit) return undefined;
  const { by, changed } = editedThrow({ modifier: score, target: null }, edit, savedChange(actor, SAVED_ID));
  const key = skipDialogKey();
  const roll = () => withLegacyRollModes(() => wrapped({ event: key ? { [key]: true } : null }));
  const held = () => /** @type {unknown} */ (withShift(actor.system?.retainer, "loyalty", by, roll));
  return withCard(actor, { title, amend: (html) => (changed ? linedCard(html, title, [changed]) : null) }, held);
}

/**
 * MIXED form: a hireling whose field holds no number is refused, every other call is core's.
 * @this {LoyaltyActor}
 * @param {RollLoyalty} wrapped
 * @param {LoyaltyOptions} [options]
 * @returns {unknown}
 */
function onRollLoyalty(wrapped, options = {}) {
  const score = this.system?.retainer?.loyalty;
  const held = typeof score === "number" && Number.isFinite(score);
  if (held && options.press) return pressLoyalty(this, wrapped, score, options.event);
  if (held) return withLegacyRollModes(() => wrapped(options));
  notifyGuidance("warn", game.i18n.format("ACKS-LIB.loyaltyRoll.blank", { name: this.name }));
  return undefined;
}

/** Install at `ready`, when the system's Actor class is final. */
export function installLoyaltyRollPatch() {
  const proto = /** @type {LoyaltyActor | undefined} */ (actorConfig().Actor?.documentClass?.prototype);
  if (typeof proto?.rollLoyalty !== "function") {
    console.warn(`${MODULE_ID} | no Actor#rollLoyalty to wrap; loyalty rolls stay the system's own.`);
    return;
  }
  const lib = libWrapperApi();
  if (lib?.register) {
    lib.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.rollLoyalty", onRollLoyalty, "MIXED");
    return;
  }
  const original = proto.rollLoyalty;
  /**
   * @this {LoyaltyActor}
   * @param {LoyaltyOptions} [options]
   * @returns {unknown}
   */
  proto.rollLoyalty = function rollLoyalty(options) {
    return onRollLoyalty.call(this, (o) => original.call(this, o), options);
  };
}
