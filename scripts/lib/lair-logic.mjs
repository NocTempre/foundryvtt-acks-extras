// @ts-check
/**
 * The Foundry-free half of a lair: the flag a lair place carries and what its
 * monster's in-lair line allows; lair.mjs does the document work.
 */
import { MODULE_ID } from "./constants.mjs";
import { ROLL_KIND, isCreatureStack, planStack } from "./group-encounter-logic.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** The key under `flags["acks-extras"]` that marks a place as a monster's lair. The importer writes `of` at creation; lair.mjs writes the rest. */
export const LAIR_KEY = "lair";

/** The reason a lair gives when its monster is not imported; it has no words. */
export const NOT_IMPORTED = "notImported";

/** @typedef {{pack?: unknown, flags?: Record<string, unknown> | null, getFlag?: (scope: string, key: string) => unknown}} LairPlace A place document, or the plain object standing for one. */

/**
 * Is this place a document of a compendium? Only a world place rolls.
 * @param {LairPlace | null} [place]
 * @returns {boolean}
 */
export const isShelved = (place) => Boolean(place?.pack);

/**
 * The lair flag a world copy of a shelved place starts with: the monster only,
 * so the copy rolls its own group. Null where the flag is not a lair's.
 * @param {{of?: string} | null} [flag] the shelved place's `flags["acks-extras"].lair`
 * @returns {{of: string}|null}
 */
export const lairForCopy = (flag) => (flag?.of ? lairData(flag.of) : null);

/**
 * The lair flag the importer writes at import: the monster's cookbook id; a roll
 * writes the rest.
 * @param {string | number} of the monster's cookbook id
 * @returns {{of: string}}
 */
export const lairData = (of) => ({ of: String(of) });

/**
 * A flag field as text; empty where it holds neither a string nor a number.
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/**
 * A place's lair flag, or null where it is no lair.
 * @param {LairPlace | null} [place]
 * @returns {{of: string, group: string, noted: string}|null}
 */
export function lairOf(place) {
  const scope = place?.flags?.[MODULE_ID];
  /** @type {unknown} */
  const flag = place?.getFlag?.(MODULE_ID, LAIR_KEY) ?? (isRecord(scope) ? scope[LAIR_KEY] : null) ?? null;
  if (!isRecord(flag) || !flag["of"]) return null;
  return { of: textOf(flag["of"]), group: textOf(flag["group"]), noted: textOf(flag["noted"]) };
}

/**
 * Is this roster row the lair's residents? A row marked so, or the group an earlier release's roll made and named on the flag.
 * @param {unknown} place
 * @param {unknown} row
 * @returns {boolean}
 */
export function isLairRow(place, row) {
  const { uuid, lair } = /** @type {{uuid?: unknown, lair?: unknown} | null} */ (row) ?? {};
  return Boolean(lair) || (Boolean(uuid) && uuid === lairOf(/** @type {LairPlace | null} */ (place))?.group);
}

/**
 * The mark a row hands to the rows that take its place: true for the lair's residents, else as it is marked, null for unmarked.
 * @param {unknown} place
 * @param {unknown} row
 * @returns {boolean | null}
 */
export function lairOfRow(place, row) {
  const { lair } = /** @type {{lair?: boolean | null}} */ (row);
  return isLairRow(place, row) || (lair ?? null);
}

/**
 * What a lair's monster allows on one encounter line: a lair rolls only where
 * its imported in-lair side gives a number of bodies.
 * @param {{type?: string | null | undefined}|null} monster the library actor itself, whose flags hold its encounter lines, or null where it is not imported
 * @param {"dungeon"|"wilderness"} context
 * @returns {{ok: true, formula: string, noun: string}|{ok: false, reason: string, count?: string, unit?: string}}
 */
export function planLair(monster, context) {
  if (!monster) return { ok: false, reason: NOT_IMPORTED };
  if (!isCreatureStack({ template: { type: monster.type ?? "" } })) return { ok: false, reason: "template" };
  const plan = planStack({ size: { current: 0 } }, monster, { context, state: "lair" });
  if (plan.kind === ROLL_KIND.roll) return { ok: true, formula: plan.formula, noun: plan.noun };
  return { ok: false, reason: plan.kind === ROLL_KIND.units ? "units" : "none", count: plan.count, unit: plan.unit };
}
