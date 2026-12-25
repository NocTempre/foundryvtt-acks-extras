/**
 * The equipment's rules sets (`rule-sets.mjs`), built once, and the refusals of
 * the equipment's commands: a menu that cannot load its tables lists nothing and
 * says so once, a maneuver's attack is not made, the Judge's seat's write of a
 * freed web answers the refusal the freer's card already reads, and a pass no
 * one pressed says nothing and runs again at the next change.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The equipment's sets, by the names `rule-sets.mjs` gives them. */
export const equipmentSets = ruleSets(DEFINITIONS);

/** Load the equipment's figure tables. */
export const gearFigures = () => equipmentSets["gear"]?.load() ?? Promise.resolve();

/** The one guidance line a press says where its tables did not load. */
/** @param {Refusal} info */
function sayUnloaded({ docIds }) {
  const i18n = globalThis.game?.i18n;
  notifyGuidance("warn", i18n?.format?.("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") }));
}

/** @typedef {{docIds: string[]}} Refusal what a refusal is told: the documents that did not load */

/**
 * The refusal of a menu: the one guidance line, and no items.
 * @param {Refusal} info
 */
export const refuseItems = (info) => {
  sayUnloaded(info);
  return [];
};

/** The refusal of the Judge's seat's write of a freed web: the answer a relayed write reads as a relay that failed. */
export const refuseRelay = () => ({ ok: false, reason: "relay" });

/**
 * The refusal of a flow that answers a plan or nothing: the one guidance line, and null.
 * @param {Refusal} info
 */
export const refuseNull = (info) => {
  sayUnloaded(info);
  return null;
};

/**
 * The refusal of a maneuver's attack whose tables did not load: the one guidance line, and the attack is not made.
 * @param {Refusal} info
 */
export const refuseAttack = (info) => {
  sayUnloaded(info);
  return true;
};

/** The refusal of a pass no one pressed: nothing said and nothing written. */
export const refuseQuiet = () => null;
