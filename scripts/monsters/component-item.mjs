// @ts-check
/** A special component of a creature, as the item its Spoils tab lists. */
import { DEFAULT_IMG } from "../lib/constants.mjs";
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{name: string, cost: number, weight6: number, effects: string[]}} Component `weight6` its sixths of a stone, 0 where the page prints none; `effects` the spell effects it serves in research */

/**
 * @param {Component} component
 * @returns {{name: string, type: "item", img: string, system: Record<string, unknown>, flags: Record<string, Record<string, unknown>>}}
 */
export const componentItem = ({ name, cost, weight6, effects }) => ({
  name: name.charAt(0).toUpperCase() + name.slice(1),
  type: "item",
  img: DEFAULT_IMG.ITEM,
  system: { description: "", subtype: "item", quantity: 1, cost, weight: 0, weight6 },
  flags: { [MODULE_ID]: { spoil: true, component: true, researchEffects: effects } },
});
