/* global game */
/**
 * What each step of changing the weapons in hand costs in actions (RR p. 294).
 *
 * The steps are procedure; what each costs is printed, so it is the Judge's
 * import (the `equipment` ruledata table `weaponSwitch`, read by the recipe of
 * that name). A figure is one of the two `ACCESS_COSTS` ids, `action` or
 * `free`, and is null for a step nothing read: no import, a read that decided
 * nothing, or a step the page prints no cost for. Nothing answers in a missing
 * cost's place, and a total built from a null step is itself blank.
 *
 * A Judge's override of the table replaces it whole, and may carry the `sheathe`
 * step, which no import fills: the page prints no cost for putting a weapon
 * away with none drawn. Where the Judge gives one it reads like any other.
 *
 * An ability can waive the action of a step. `switchWaivers` reads that off the
 * ability's own `swapWaiver` rows, which the import writes only where the book's
 * text states it; a character entitled to a waiver whose row was never read gets
 * none, and the step stays as its cost reads.
 */
import { ACCESS_COSTS } from "../lib/vocab.mjs";
import { PRIORITY, citeOf, getDoc, getLayer, hasDoc } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { consumedRows } from "../lib/typed-modifiers.mjs";
import { LANG } from "./constants.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";

const loc = makeLoc(LANG);

/** The ruledata table the steps' costs are read from. Written as a literal in `module.mjs` `expectTables`. */
export const SWITCH_TABLE = "weaponSwitch";

/**
 * The steps whose cost is read from `SWITCH_TABLE`, each under the key of its
 * own name. A step drawn from a container costs what that container's
 * `gear.access` says and is no entry of this table.
 */
export const SWITCH_STEPS = Object.freeze(["sheatheDraw", "sheathe", "drop", "pickUp", "readyShield"]);

/**
 * The `ACCESS_COSTS` id a step costs, from the import or the Judge's edit of it.
 * @param {string} step one of `SWITCH_STEPS`
 * @returns {"action"|"free"|null} null for any step the table gives no such id
 */
export function switchCost(step) {
  if (!SWITCH_STEPS.includes(step) || !hasDoc(RULEDATA_DOC)) return null;
  const value = getDoc(RULEDATA_DOC)?.tables?.[SWITCH_TABLE]?.[step];
  return typeof value === "string" && Object.hasOwn(ACCESS_COSTS, value) ? value : null;
}

/**
 * Where the costs came from, for a figure's tooltip: `{judge: true}` where the
 * Judge's own edit holds the table, otherwise `{cite}`, the page the import
 * recorded or, with nothing imported, the page reference this feature ships.
 * @returns {{judge: true}|{cite: string}}
 */
export function switchCostSource() {
  if (getLayer(RULEDATA_DOC, PRIORITY.OVERRIDE)?.tables?.[SWITCH_TABLE] != null) return { judge: true };
  return { cite: citeOf(RULEDATA_DOC, SWITCH_TABLE) ?? loc("weaponSwitch.cite") };
}

/**
 * The `modifier` target of an ability row that waives the action a step costs
 * (RR p. 111): `{type: "modifier", target: "swapWaiver", waives, waived: true}`.
 * `waives` is `"weapon"` (drawing and sheathing a weapon) or `"shield"` (readying
 * and slinging a shield); `waived` is located from the ability's own text at
 * import, so a copy whose page did not state it carries no true `waived`.
 */
export const SWAP_WAIVER_TARGET = "swapWaiver";

/** What a `swapWaiver` row's `waives` may name, each answered by `switchWaivers`. */
export const WAIVER_KINDS = Object.freeze(["weapon", "shield"]);

/**
 * Which steps the actor's abilities waive the action of, and the abilities that
 * say so: `{weapon, shield, sources: {weapon, shield}}`, each flag a boolean and
 * each source list `[{name, cite}]` (the ability's name and its page, for a
 * tooltip). A waiver is any ability copy carrying a row whose `waived` was read
 * as true: no ability name or slug stands in for a row the import did not read,
 * and a row under a gate or a free-text condition is not read, so a waiver is
 * never applied on a guess. Which steps a flag spares is the caller's procedure.
 * @param {object|null} actor
 * @returns {{weapon: boolean, shield: boolean, sources: {weapon: Array<{name: string, cite: string}>, shield: Array<{name: string, cite: string}>}}}
 */
export function switchWaivers(actor) {
  const sources = { weapon: [], shield: [] };
  for (const { item, spec } of consumedRows(actor, SWAP_WAIVER_TARGET)) {
    if (spec.waived !== true || !WAIVER_KINDS.includes(spec.waives) || spec.gate?.kind || spec.condition) continue;
    const name = String(item?.name ?? "").trim();
    const cite = String(item?.getFlag?.(MODULE_ID, "cookbook")?.cite ?? item?.flags?.[MODULE_ID]?.cookbook?.cite ?? "").trim();
    const held = sources[spec.waives];
    if (!held.some((s) => s.name === name && s.cite === cite)) held.push({ name, cite });
  }
  return { weapon: sources.weapon.length > 0, shield: sources.shield.length > 0, sources };
}
