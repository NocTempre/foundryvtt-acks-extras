/**
 * The magic items' rules sets (`rule-sets.mjs`), built once, and the refusals
 * of a command whose tables did not load. A roll keeps its result shape (`ok`,
 * `reason`, `steps`, `rolls`), so the card's notice words the refusal by its
 * reason; the roller window says one guidance line. A leaf module: the roll
 * service and the window import it, so it imports neither.
 */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { LANG_PREFIX } from "./constants.mjs";

/** The magic items' sets, by the names `rule-sets.mjs` gives them. */
export const magicItemSets = ruleSets(DEFINITIONS);

/** The reason of a roll whose tables did not load. */
export const TABLES_UNLOADED = "tables-unloaded";

/** The refusal of a roll: the result of a walk that never began, with the reason. */
export const refuseRoll = () => ({ ok: false, reason: TABLES_UNLOADED, start: null, steps: [], item: null, rolls: [] });

/** The refusal of the roller window: one guidance line, and nothing opened. */
export const refuseOpen = () => {
  notifyGuidance("warn", globalThis.game?.i18n?.localize?.(`${LANG_PREFIX}.refused.${TABLES_UNLOADED}`));
  return false;
};
