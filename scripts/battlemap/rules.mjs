/**
 * The battle map's rules sets (`rule-sets.mjs`), built once, and the refusal of
 * a pass no one pressed: a hook that finds its tables not in hand writes
 * nothing and says nothing. A press keeps the set's one guidance line.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The battle map's sets, by the names `rule-sets.mjs` gives them. */
export const battlemapSets = ruleSets(DEFINITIONS);

/** The refusal of a hook: nothing said and nothing written. */
export const refuseQuiet = () => null;
