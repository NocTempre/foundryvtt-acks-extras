/**
 * The formation's rules sets and the refusals it gives them. Every update that
 * reads a party document wraps its command in `formationSets.party.command`
 * (`lib/rules/rule-set.mjs`), so the tables load at the entry and a command
 * that cannot load them refuses once, in the shape its caller reads: an answer
 * `{ok: false, refused}` where a seat's request is answered (`TABLES_UNLOADED`,
 * said by `PRESS_REFUSALS`), the default warning where a press stands alone,
 * and nothing where a pass of the engine would repeat it on every token move.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The formation's sets, by the names `rule-sets.mjs` gives them. */
export const formationSets = ruleSets(DEFINITIONS);

/** The refusal code of a command whose tables did not load. */
export const TABLES_UNLOADED = "tablesUnloaded";

/** The refusal of a command that answers `{ok, refused}`. */
export const refuseAnswer = () => ({ ok: false, refused: TABLES_UNLOADED });

/** The refusal of an engine pass: the console line the set writes, and nothing said at the table. */
export const refuseQuiet = () => undefined;
