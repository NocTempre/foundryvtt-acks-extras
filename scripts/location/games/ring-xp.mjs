// @ts-check
/* global game */
/**
 * What a won contest teaches: the experience of the beaten side, by its Hit
 * Dice (RR 310) or by its price (AXIOMS 4, "Earnings and Experience") as the
 * place says, shared among the winners who earn any.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { readBonuses } from "../../formation/xp-app.mjs";
import { readersOf } from "../../formation/xp-limit.mjs";
import { awardXp, divideXp, shareFor } from "../../formation/xp-shares.mjs";
import { monsterXpTables, workMonsterXp, xpFactsOf } from "../../lib/monster-xp.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { membersOf } from "./logic.mjs";
import { fighterAt } from "./record.mjs";

/** @typedef {import("./fields.mjs").Side} Side */

const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);
/** The choice that reads a beaten side's price for its experience. */
export const BY_WORTH = "worth";

/**
 * What beating a side is worth before anybody shares it, or null where nothing says.
 * @param {Side} side
 * @param {string} by
 * @returns {number | null}
 */
export function worthOfBeating(side, by) {
  if (by === BY_WORTH) return side.worth ?? null;
  const tables = monsterXpTables();
  const each = membersOf(side).map((uuid) => {
    const actor = fighterAt(uuid);
    const { rating, stated } = actor ? xpFactsOf(actor) : { rating: null, stated: null };
    return stated ?? workMonsterXp(rating, tables)?.xp ?? null;
  });
  return each.length === 0 || each.includes(null) ? null : each.reduce((/** @type {number} */ sum, xp) => sum + (xp ?? 0), 0);
}

/**
 * The people of a side who earn experience.
 * @param {Side} side
 * @returns {Actor.Stored[]}
 */
export const learnersOf = (side) => membersOf(side).flatMap((uuid) => fighterAt(uuid) ?? []).filter((actor) => (shareFor(/** @type {never} */ (actor)).share ?? 0) > 0);

/**
 * Give a won contest's experience to the winners who earn any.
 * @param {Side} winner
 * @param {number | null} total null where nothing says what it is worth
 * @returns {Promise<string[]>} the card's lines, none where nobody earns any
 */
export async function teach(winner, total) {
  const actors = learnersOf(winner);
  if (actors.length === 0) return [];
  if (total === null) return [loc("xpUnknown", { names: game.i18n.getListFormatter().format(actors.map(({ name }) => name)) })];
  if (total <= 0) return [];
  const division = divideXp(/** @type {never} */ (actors), total, /** @type {never} */ (readersOf(await readBonuses(/** @type {never} */ (actors)), {})));
  await awardXp(division);
  return division.rows.map(({ name, xp, base, bonus }) => loc(bonus ? "xpGainedBonus" : "xpGained", { name, xp, base, bonus }));
}
