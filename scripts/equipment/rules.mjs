/**
 * The equipment's rules sets (`rule-sets.mjs`), built once, and the refusals of
 * the escape's commands: a menu that cannot load its tables lists nothing and
 * says so once, the Judge's seat's write of a freed web answers the refusal the
 * freer's card already reads, and a pass no one pressed says nothing and runs
 * again at the next change.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The equipment's sets, by the names `rule-sets.mjs` gives them. */
export const equipmentSets = ruleSets(DEFINITIONS);

/** The one guidance line a press says where its tables did not load. */
function sayUnloaded({ docIds }) {
  const i18n = globalThis.game?.i18n;
  notifyGuidance("warn", i18n?.format?.("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") }));
}

/** The refusal of a menu: the one guidance line, and no items. */
export const refuseItems = (info) => {
  sayUnloaded(info);
  return [];
};

/** The refusal of the Judge's seat's write of a freed web: the answer a relayed write reads as a relay that failed. */
export const refuseRelay = () => ({ ok: false, reason: "relay" });

/** The refusal of a pass no one pressed: nothing said and nothing written. */
export const refuseQuiet = () => null;
