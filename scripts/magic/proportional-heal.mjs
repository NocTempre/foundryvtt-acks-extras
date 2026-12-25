// @ts-check
/* global fromUuidSync */
/**
 * A healing spell in proportion to its patient (JJ 401-402): with the ACKS
 * system's Base Healing Rate setting on, a spell the imported table lists heals
 * as so many days of rest at the patient's own rate, in place of its own dice.
 * Its dice stand where the table is not imported, the patient has no rate of
 * its own, or patients of different rates share one roll.
 */
import { healRate, ratesByHitPoints } from "../lib/heal-rate.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";

const OPTIONAL_DOC = "optionalRules";
const SPELLS_TABLE = "magicalHealing";
const DAYS_TABLE = "healingDays";

/**
 * The days of rest a spell is worth.
 * @param {string} name
 * @returns {number | null} null for a spell the table does not list
 */
function daysOf(name) {
  const said = name.trim().toLowerCase();
  const spells = /** @type {Record<string, {label?: string}>} */ (optTable(OPTIONAL_DOC, SPELLS_TABLE) ?? {});
  const key = Object.keys(spells).find((row) => spells[row]?.label?.trim().toLowerCase() === said);
  return key ? numOrNull(/** @type {Record<string, unknown> | null} */ (optTable(OPTIONAL_DOC, DAYS_TABLE) ?? null)?.[key]) : null;
}

/**
 * A rate of so many dice, or a flat one, over a number of days.
 * @param {string} rate
 * @param {number} days
 * @returns {string}
 */
function overDays(rate, days) {
  const { count, faces } = /^(?<count>\d*)d(?<faces>\d+)$/iu.exec(rate)?.groups ?? {};
  if (faces) return `${(Number(count) || 1) * days}d${faces}`;
  return Number.isInteger(Number(rate)) ? String(Number(rate) * days) : Array.from({ length: days }, () => `(${rate})`).join(" + ");
}

/**
 * The dice a healing spell throws for the patients of a card.
 * @param {{spell: {name?: string | null}, targets?: Record<string, unknown>}} cast  its targets by token uuid
 * @returns {Promise<string | null>} null where the spell's own dice stand
 */
export async function proportionalHeal({ spell, targets }) {
  if (!ratesByHitPoints()) return null;
  await ensure(OPTIONAL_DOC, [SPELLS_TABLE, DAYS_TABLE]);
  const days = daysOf(spell.name ?? "");
  if (!days) return null;
  const rates = Object.keys(targets ?? {}).map((uuid) => {
    const token = /** @type {{actor?: Parameters<typeof healRate>[0]} | null} */ (/** @type {unknown} */ (fromUuidSync(uuid)));
    const rate = healRate(token?.actor);
    return rate && rate.source !== "imported" ? rate.die : null;
  });
  const [first] = rates;
  return first && rates.every((rate) => rate === first) ? overDays(first, days) : null;
}
