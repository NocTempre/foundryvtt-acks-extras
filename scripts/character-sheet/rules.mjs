/* global game */
/**
 * The character sheet's rules sets (`rule-sets.mjs`), built once, and the
 * refusal of a pass no one pressed: a hook or a timed pass that finds its
 * tables not in hand writes nothing and says nothing, and runs again at the
 * next change. A press keeps the set's one guidance line.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The character sheet's sets, by the names `rule-sets.mjs` gives them. */
export const characterSheetSets = ruleSets(DEFINITIONS);

/** The refusal of a hook or a timed pass: nothing said and nothing written. */
export const refuseQuiet = () => null;

/**
 * The refusal of an import whose callers catch what it throws: the unloaded tables' words, as an error, before anything is written.
 * @param {{docIds: string[]}} info
 * @returns {never}
 */
export const refuseThrow = ({ docIds }) => {
  throw new Error(game.i18n.format("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") }));
};
