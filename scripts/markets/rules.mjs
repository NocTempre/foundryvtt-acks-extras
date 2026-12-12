/**
 * The markets' rules sets and the refusals it gives them. Every update that
 * reads one of the markets' documents wraps its command in its set's `command`
 * (`lib/rules/rule-set.mjs`), so the tables load at the entry and a command
 * that cannot load them refuses once, in the shape its caller reads: the
 * engine's answer `{error: "tablesUnloaded"}` (said by the window that asked,
 * `engine/refusal.mjs` `refusalText`), the one guidance line where a press
 * stands alone, and nothing where a timed pass would repeat it on every
 * advance. A leaf module: the engine files import it, so it imports none of them.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { refusalText } from "./engine/refusal.mjs";

/** The markets' sets, by the names `rule-sets.mjs` gives them. */
export const marketSets = ruleSets(DEFINITIONS);

/** The refusal code of a command whose tables did not load. */
export const TABLES_UNLOADED = "tablesUnloaded";

/** The refusal of a command that answers `{error}`. */
export const refuseAnswer = () => ({ error: TABLES_UNLOADED });

/** The refusal of a press that stands alone: the one guidance line the engine's refusal code has, and nothing answered. */
export const refuseSay = () => {
  const text = refusalText(TABLES_UNLOADED);
  if (text) notifyGuidance("warn", text);
};

/** The refusal of a timed pass: nothing said and nothing written, so the next pass tries again. */
export const refuseQuiet = () => null;
