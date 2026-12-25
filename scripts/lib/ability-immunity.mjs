// @ts-check
/** The conditions an actor's own abilities keep a spell from putting on it: the `immunity` rows of its ability items. Foundry-free. */
import { MODULE_ID } from "./constants.mjs";
import { ITEM_TYPE } from "./vocab.mjs";
import { itemCite } from "./library.mjs";
import { isRecord } from "./sheet-rows.mjs";

/**
 * A stored list, or none.
 * @param {unknown} value
 * @returns {unknown[]}
 */
const listOf = (value) => (Array.isArray(value) ? value : []);

/** @typedef {import("./library.mjs").LibraryDoc & {type?: string, name?: string, flags?: Record<string, Record<string, unknown> | undefined>}} AbilityDoc */

/**
 * Which of `conditions` the actor's abilities make it immune to, by the ability that does.
 * A row that holds only under a condition or a gate is `pending`: nothing here decides it.
 * @param {{items?: Iterable<AbilityDoc>} | null | undefined} actor
 * @param {string[]} conditions
 * @returns {{conditions: Record<string, {label: string, spell: string, effect: null}>, pending: {label: string}[]}}
 */
export function abilityImmunity(actor, conditions) {
  /** @type {ReturnType<typeof abilityImmunity>} */
  const out = { conditions: {}, pending: [] };
  for (const item of actor?.items ?? []) {
    const extras = item.type === ITEM_TYPE.ability ? item.flags?.[MODULE_ID]?.["extras"] : null;
    for (const row of isRecord(extras) ? listOf(extras["effects"]) : []) {
      if (!isRecord(row) || row["type"] !== "immunity") continue;
      const listed = listOf(row["conditions"]);
      const covered = conditions.filter((key) => listed.includes(key));
      const cite = itemCite(item);
      const label = cite ? `${item.name ?? ""} (${cite})` : (item.name ?? "");
      const gate = row["gate"];
      if (row["condition"] || (isRecord(gate) && gate["kind"])) out.pending.push(...covered.map(() => ({ label })));
      else for (const key of covered) out.conditions[key] ??= { label, spell: "", effect: null };
    }
  }
  return out;
}
