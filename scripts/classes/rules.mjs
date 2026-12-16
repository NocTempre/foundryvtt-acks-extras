/**
 * The classes feature's rules sets (`rule-sets.mjs`), built once, and the
 * refusal of a pass no one pressed: a hook or a timed pass that finds its
 * tables not in hand writes nothing and says nothing, and runs again at the
 * next change. A press keeps the set's one guidance line. A leaf: it imports
 * the set machinery and its data only, so any file of the feature may import it.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The classes feature's sets, by the names `rule-sets.mjs` gives them. */
export const classesSets = ruleSets(DEFINITIONS);

/** The refusal of a hook or a timed pass: nothing said and nothing written. */
export const refuseQuiet = () => null;

/** The refusal of a command that answers whether it wrote: nothing said, and it did not. */
export const refuseFalse = () => false;
