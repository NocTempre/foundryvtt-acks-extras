/** The battle map's rules sets (`rule-sets.mjs`), built once. */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

export const battlemapSets = ruleSets(DEFINITIONS);
