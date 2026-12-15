/**
 * The henchmen's rules sets and the refusals it gives them. Every update that
 * reads one of the henchmen's documents wraps its command in its set's
 * `command` (`lib/rules/rule-set.mjs`), so the tables load at the entry and a
 * command that cannot load them refuses once, in the shape its caller reads:
 * `{error: "tables-unloaded"}` where the caller says an error code
 * (`ACKS-HENCHMEN.hire.error.*`), the payday's `{status: "tablesMissing"}`, the
 * one guidance line where a press stands alone, and nothing from a timed pass,
 * which tries again on the next. A leaf module: the engine and the windows
 * import it, so it imports none of them.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The henchmen's sets, by the names `rule-sets.mjs` gives them. */
export const henchmenSets = ruleSets(DEFINITIONS);

/** The error code of a command whose tables did not load, said by the hire and posting windows. */
export const TABLES_UNLOADED = "tables-unloaded";

/** The refusal of a command that answers `{error}`. */
export const refuseAnswer = () => ({ error: TABLES_UNLOADED });

/** The refusal of the payday, which answers a `status`. */
export const refuseStatus = () => ({ status: "tablesMissing" });

/** The refusal of a press that stands alone: the one guidance line, and nothing answered. */
export const refuseSay = () => {
  notifyGuidance("warn", globalThis.game?.i18n?.localize?.("ACKS-HENCHMEN.tablesUnloaded"));
};

/** The refusal of a timed pass or a hook: nothing said and nothing written, so the next pass tries again. */
export const refuseQuiet = () => null;

/** The refusal of a command that answers whether it did its work. */
export const refuseFalse = () => false;

/** The refusal of a group hire, whose answers carry the `stacks` they made. */
export const refuseGroup = () => ({ error: TABLES_UNLOADED, stacks: [] });

/** The refusal of a training press, which answers `{ok, reason}`: the one guidance line, and not done. */
export const refuseNotDone = () => {
  refuseSay();
  return { ok: false, reason: "tablesUnloaded" };
};
