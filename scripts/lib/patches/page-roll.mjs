// @ts-check
/* global CONFIG, game */
/**
 * One wrapper for a roll of the system's that a feature's page can answer in
 * its place. The page runs where a feature provides the contract, the world
 * setting is on and the system's skip-dialog key is not held; otherwise, and
 * where the page answers `false` or fails, the system's own roll runs.
 */
import { MODULE_ID } from "../constants.mjs";
import * as services from "../services.mjs";
import { skipDialogFor } from "../roll-dialog.mjs";

/** @typedef {{event?: object | null, asFilled?: boolean} & Record<string, unknown>} PageOptions what a sheet's button passes to the roll; `asFilled` asks a page that opens on a click to roll as it opens instead */
/** @typedef {(options?: PageOptions | null) => unknown} SystemRoll */
/** @typedef {Actor.Implementation & Partial<Record<string, SystemRoll>>} PageActor */
/** @typedef {{open: (actor: PageActor, options: PageOptions | null) => unknown}} PageProvider */
/** @typedef {{method: string, contract: string, setting: string, core: (actor: PageActor, roll: () => unknown) => unknown}} PageRoll `core` runs the system's own roll with what must be held round it */

/**
 * @param {string} setting
 * @returns {boolean} whether the page switch is on; off where the setting cannot be read
 */
function pageEnabled(setting) {
  try {
    return /** @type {{get: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings)).get(MODULE_ID, setting) !== false;
  } catch {
    return false;
  }
}

/**
 * The provider of a page, or null where none is registered.
 * @param {string} contract
 * @returns {PageProvider | null}
 */
function providerOf(contract) {
  const provider = services.get(contract);
  return typeof provider?.["open"] === "function" ? /** @type {PageProvider} */ (provider) : null;
}

/**
 * MIXED form of the wrapper.
 * @param {PageRoll} page
 * @param {PageActor} actor
 * @param {SystemRoll} wrapped
 * @param {PageOptions | null} options
 * @returns {unknown}
 */
function onPageRoll({ method, contract, setting, core }, actor, wrapped, options) {
  const system = () => core(actor, () => wrapped(options));
  /** @param {unknown} error */
  const failed = (error) => {
    // A page that cannot open must not cost the table its roll.
    console.error(`${MODULE_ID} | the page for ${method} failed; rolling the system's own`, error);
    return system();
  };
  const provider = providerOf(contract);
  if (!provider || !pageEnabled(setting) || skipDialogFor(options?.event)) return system();
  try {
    const answer = provider.open(actor, options);
    if (answer instanceof Promise) return answer.then((/** @type {unknown} */ made) => (made === false ? system() : made), failed);
    return answer === false ? system() : answer;
  } catch (error) {
    return failed(error);
  }
}

/**
 * Core's config, read for the Actor document class, which is absent before the system sets it.
 * @returns {{Actor?: {documentClass?: {prototype?: PageActor}}}}
 */
function actorConfig() {
  return /** @type {{Actor?: {documentClass?: {prototype?: PageActor}}}} */ (/** @type {unknown} */ (CONFIG));
}

/**
 * Wrap one of the system's actor rolls, once, at `ready`.
 * @param {PageRoll} page
 */
export function installPageRoll(page) {
  const { method } = page;
  const proto = actorConfig().Actor?.documentClass?.prototype;
  const original = proto?.[method];
  if (!proto || typeof original !== "function") {
    console.warn(`${MODULE_ID} | no Actor#${method} to wrap; it stays the system's own.`);
    return;
  }
  /**
   * @this {PageActor}
   * @param {SystemRoll} wrapped
   * @param {PageOptions | null} [options]
   * @returns {unknown}
   */
  function mixed(wrapped, options = {}) {
    return onPageRoll(page, this, wrapped, options);
  }
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, `CONFIG.Actor.documentClass.prototype.${method}`, mixed, "MIXED");
    return;
  }
  /**
   * @this {PageActor}
   * @param {PageOptions | null} [options]
   * @returns {unknown}
   */
  function direct(options) {
    return mixed.call(this, (given) => /** @type {SystemRoll} */ (original).call(this, given), options);
  }
  Object.assign(proto, { [method]: direct });
}
