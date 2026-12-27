// @ts-check
/* global CONFIG, foundry */
/**
 * Core patch: a token that stands for no actor can be put on a map.
 *
 * Foundry allows a token with no actor. The system's own `_preCreate` reads the
 * actor's type unasked, to throw a creature's hit points, so such a create
 * throws and nothing is placed. A token with no actor goes to Foundry's own
 * method and passes the system's by; any other is the system's as before.
 */
import { MODULE_ID } from "../constants.mjs";

/** The wrapped method's path, as libWrapper takes it. */
const TARGET = "CONFIG.Token.documentClass.prototype._preCreate";

/** @typedef {(...args: unknown[]) => Promise<unknown>} PreCreate */
/** @typedef {{actor?: object | null, _preCreate?: PreCreate}} Placed */
/** @typedef {{register: (owner: string, path: string, wrapper: (...args: never[]) => unknown, kind: "MIXED") => unknown}} LibWrapper */

/**
 * MIXED form: it passes `wrapped` by for a token with no actor.
 * @this {Placed}
 * @param {PreCreate} wrapped
 * @param {...unknown} args
 * @returns {Promise<unknown>}
 */
function onPreCreate(wrapped, ...args) {
  const own = /** @type {Placed} */ (/** @type {unknown} */ (foundry.documents.TokenDocument.prototype))._preCreate;
  return this.actor || !own ? wrapped(...args) : own.apply(this, args);
}

/** Install at `ready`, when the token class is final. The only owner of the wrapped method. */
export function installActorlessTokenPatch() {
  const proto = /** @type {Placed | undefined} */ (/** @type {unknown} */ (CONFIG.Token.documentClass.prototype));
  const original = proto?._preCreate;
  if (!original) {
    console.warn(`${MODULE_ID} | no TokenDocument#_preCreate to wrap; a token with no actor may not be placed.`);
    return;
  }
  const lib = /** @type {{libWrapper?: LibWrapper}} */ (globalThis).libWrapper;
  if (lib?.register) {
    lib.register(MODULE_ID, TARGET, onPreCreate, "MIXED");
    return;
  }
  /**
   * @this {Placed}
   * @param {unknown[]} args
   * @returns {Promise<unknown>}
   */
  proto._preCreate = function _preCreate(...args) {
    return onPreCreate.call(this, (...inner) => original.apply(this, inner), ...args);
  };
}
