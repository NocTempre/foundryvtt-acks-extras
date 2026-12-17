// @ts-check
/* global game */
/** The magic sets (`rule-sets.mjs`), built once, and the refusals of a command whose tables did not load. A leaf, so any file of the feature may import it. */
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import DEFINITIONS from "./rule-sets.mjs";

/** The magic feature's sets, by the names `rule-sets.mjs` gives them. */
export const magicSets = ruleSets(DEFINITIONS);

/**
 * `built` with its `apply` (a relayed write) and each op of `names` made commands of `set`, refusing as `refuseReason`.
 * @template {object} T
 * @param {T} built the ops a feature builds
 * @param {import("../lib/rules/rule-set.mjs").RuleSet} set
 * @param {string[]} names the ops that read the set's tables
 * @returns {T}
 */
export function commandOps(built, set, names) {
  const wrapped = /** @type {Record<string, import("../lib/rules/rule-set.mjs").Command>} */ (/** @type {unknown} */ ({ ...built }));
  for (const name of ["apply", ...names]) {
    const op = wrapped[name];
    if (!op) throw new TypeError(`commandOps: no op "${name}"`);
    wrapped[name] = set.command(op, { refuse: refuseReason });
  }
  return /** @type {T} */ (/** @type {unknown} */ (wrapped));
}

/** The refusal of a timed pass: nothing said and nothing written, so the next pass tries again. */
export const refuseQuiet = () => null;

/**
 * The refusal of a press: the lib's one guidance line, and `answer` in the command's own shape.
 * @param {unknown} answer what the refused command answers
 * @returns {(info: {docIds: string[]}) => unknown}
 */
export const refuseUnloaded = (answer) => ({ docIds }) => {
  notifyGuidance("warn", game.i18n.format("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") }));
  return answer;
};

/** The refusal of a write that answers `{ok, reason}`: the caller words `tablesUnloaded`. */
export const refuseReason = () => ({ ok: false, reason: "tablesUnloaded" });

/** What a refused cast procedure answers: the cast does not go on, and nothing is posted or written. */
export const REFUSED_PERFORM = Object.freeze({ proceed: false, sections: [], rolls: [], undo: null });
