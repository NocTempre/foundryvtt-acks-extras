/**
 * The treasure feature's rules sets (`rule-sets.mjs`), built once. A hoard's
 * deal that finds its tables not in hand answers the deal's own error entry
 * (`tables-unloaded`), worded by the deal's messages. A leaf module: the hoard
 * and the windows import it, so it imports none of them.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The treasure feature's sets, by the names `rule-sets.mjs` gives them. */
export const treasureSets = ruleSets(DEFINITIONS);

/** The error code of a deal whose tables did not load. */
export const TABLES_UNLOADED = "tables-unloaded";

/** The refusal of an entry whose caller builds the answer itself: nothing, which the caller reads as the refusal. */
export const refuseNull = () => null;
