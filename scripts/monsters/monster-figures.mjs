// @ts-check
/**
 * The figures a creature's prose prints that its stat block has no line for, on the sheet
 * fields that hold them: its bonus or penalty to surprise and to initiative, and the throw
 * its magic resistance makes. A figure the page did not give writes nothing.
 */
import { MODULE_ID } from "./constants.mjs";
import { namesakeAbility } from "../lib/namesake-ability.mjs";
import { wordOf } from "../lib/words.mjs";

/** The throw magic resistance makes, before the creature's own bonus (MM p. 18). */
const RESISTANCE_THROW = "1d20";

/** @typedef {{field?: string, amount?: number, waived?: boolean}} FigureRow a register row's located figure */

/**
 * @param {unknown} values the entry's located figures
 * @param {string} field
 * @returns {FigureRow | undefined}
 */
const rowOf = (values, field) => /** @type {FigureRow[]} */ (Array.isArray(values) ? values : []).find((row) => row.field === field);

/**
 * The surprise and initiative figures as the actor's system data: the penalty its presence puts
 * on the rolls of those it meets, its own bonus, and what its initiative adds.
 * @param {unknown} values
 * @returns {{surprise?: Record<string, number>, initiative?: {mod: number}}}
 */
export function reactionFigures(values) {
  /** @type {(field: string, key: string) => [string, number][]} */
  const read = (field, key) => {
    const amount = rowOf(values, field)?.amount;
    return typeof amount === "number" ? [[key, amount]] : [];
  };
  const surprise = [...read("surpriseOthers", "surpriseothers"), ...read("avoidSurprise", "avoidsurprise")];
  const [initiative] = read("initiative", "mod");
  return { ...(surprise.length ? { surprise: Object.fromEntries(surprise) } : {}), ...(initiative ? { initiative: { mod: initiative[1] } } : {}) };
}

/**
 * The abilities the entry already gave, with the one whose throw answers a spell where it has magic
 * resistance. The Judge compares the total with the caster level.
 * @param {unknown} values
 * @param {unknown} cite the entry's page reference
 * @param {ReturnType<typeof namesakeAbility>[]} held
 * @returns {ReturnType<typeof namesakeAbility>[]}
 */
export function magicResistance(values, cite, held) {
  const row = rowOf(values, "magicResistance");
  if (!row || (row.amount === undefined && !row.waived)) return held;
  const ability = namesakeAbility(wordOf("ACKS-MONSTERS.enum.specialAbility.magicResistance"));
  Object.assign(ability.system, { roll: row.amount ? `${RESISTANCE_THROW} + ${row.amount}` : RESISTANCE_THROW, rollType: "result" });
  Object.assign(ability.flags[MODULE_ID], { cookbook: { cite: String(cite) }, minted: true, abilityCategory: "magicResistance" });
  return [...held, ability];
}
