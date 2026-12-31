// @ts-check
/**
 * What a find's card settles about it, Foundry-free: the plain item a find with
 * no document is handed over as, the kind of arm and of creature a rolled arm
 * is named for, and the other worth a card offers in its place.
 */
import { facesAny, facing, openedAt } from "../lib/open-foe.mjs";
import { MODULE_ID, POOL_BACK_ICON } from "./constants.mjs";

/** @typedef {import("./pot-logic.mjs").Truth} Truth */
/** @typedef {{of: string, creature: string}} Versus `of` is the arm's name with its creature still open. */
/** @typedef {{label: string, valueGp: number}} Either What a card can be given as instead. */

/**
 * The plain item a find that is only a name is handed over as, knowing no more
 * than its card does; null where the card has no name.
 * @param {Truth} truth
 * @returns {Record<string, unknown> | null}
 */
export function plainFind({ label, weight6, magical, detected, identified }) {
  if (!label.trim()) return null;
  return {
    name: label,
    type: "item",
    img: POOL_BACK_ICON.item,
    system: { quantity: 1, weight6 },
    ...(magical ? { flags: { [MODULE_ID]: { markets: { magic: true, identified, detected } } } } : {}),
  };
}

/**
 * A truth under another name, its item with it.
 * @param {Truth} truth
 * @param {string} label
 * @returns {Truth}
 */
const renamed = (truth, label) => ({ ...truth, label, source: truth.source.data ? { ...truth.source, data: { ...truth.source.data, name: label } } : truth.source });

/**
 * A rolled arm's name with its kind in brackets, unless the name says it already.
 * @param {string} name
 * @param {string} [armsType]
 * @returns {string}
 */
export function kindNamed(name, armsType = "") {
  if (!armsType || name.toLowerCase().includes(armsType.toLowerCase())) return name;
  const said = name.trim();
  return said.endsWith(")") ? `${said.slice(0, -1)}, ${armsType})` : `${said} (${armsType})`;
}

/**
 * A rolled arm named for what was rolled with it: its kind, and the creature its second bonus counts against.
 * @param {Truth} truth
 * @param {{armsType?: string, foe?: {name: string}}} rolled
 * @returns {Truth}
 */
export function asRolled(truth, { armsType, foe }) {
  const label = kindNamed(truth.label, armsType);
  const next = label === truth.label ? truth : renamed(truth, label);
  const of = foe ? openedAt(label, foe.name) : label;
  return foe && facesAny(of) ? { ...renamed(next, facing(of, foe.name)), versus: { of, creature: foe.name } } : next;
}

/**
 * The card against another kind of creature; null for a card that names none.
 * @param {Truth} truth
 * @param {string} creature
 * @returns {Truth | null}
 */
export function facedWith(truth, creature) {
  if (!truth.versus || !creature.trim()) return null;
  const { of } = truth.versus;
  return { ...renamed(truth, facing(of, creature.trim())), versus: { of, creature: creature.trim() } };
}

/**
 * The card as what it offers instead, offering in turn what it was; null for a card that offers nothing.
 * @param {Truth} truth
 * @returns {Truth | null}
 */
export function givenInstead(truth) {
  const { either, label, valueGp } = truth;
  if (!either || valueGp === null) return null;
  return { ...truth, ...either, either: { label, valueGp } };
}

/**
 * The parts of a stored truth this file reads, each only where it is whole.
 * @param {unknown} said
 * @returns {{versus?: Versus, either?: Either}}
 */
export function settledParts(said) {
  const raw = /** @type {Record<string, unknown>} */ (said);
  const versus = /** @type {Partial<Versus> | null | undefined} */ (raw["versus"]);
  const either = /** @type {Partial<Either> | null | undefined} */ (raw["either"]);
  return {
    ...(typeof versus?.of === "string" && typeof versus.creature === "string" ? { versus: { of: versus.of, creature: versus.creature } } : {}),
    ...(typeof either?.label === "string" && typeof either.valueGp === "number" ? { either: { label: either.label, valueGp: either.valueGp } } : {}),
  };
}
