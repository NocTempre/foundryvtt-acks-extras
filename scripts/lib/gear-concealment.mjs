// @ts-check
/* global game */
/**
 * Whether an item's own working is hidden from the user reading it. Lib cannot
 * see a disguise or an identification state, so the feature that keeps them
 * registers the answer, and the surfaces that would otherwise show a hidden
 * item's effects (the item sheet's effect rows, the Raise and Use row on a
 * character or monster sheet) ask it here. A Judge is never hidden from.
 */

/** @typedef {(item: Item.Implementation, viewer: { gm: boolean }) => boolean} Conceals */

/**
 * Answers whether an item's effects are hidden from a viewer; null until a feature registers one.
 *
 * @type {Conceals | null}
 */
let concealsFrom = null;

/**
 * Lets the feature that keeps an item's disguise and identification say when
 * its effects are hidden from the reading user.
 * @param {Conceals | null} fn
 */
export function registerGearConcealment(fn) {
  concealsFrom = fn ?? null;
}

/**
 * Is this item's working hidden from the current user: disguised, or its magic
 * not yet identified for a player? False while nothing is registered.
 * @param {Item.Implementation} item
 * @returns {boolean}
 */
export function gearConcealed(item) {
  return concealsFrom?.(item, { gm: game.user.isGM }) === true;
}
