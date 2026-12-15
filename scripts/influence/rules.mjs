/**
 * The influence feature's rules sets (`rule-sets.mjs`), built once. A leaf
 * module: the roller imports it, so it imports nothing of the feature.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The influence sets, by the names `rule-sets.mjs` gives them. */
export const influenceSets = ruleSets(DEFINITIONS);
