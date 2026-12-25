// @ts-check
/**
 * The merchant's reaction roll (RR p. 376) as a hand meets it: what its modifier
 * is made of, the override board, the throw and the card's row. The printed
 * figures are the caller's to pass; what the roll leaves standing is `haggling.mjs`'s.
 */
import { LANG } from "../constants.mjs";
import { abilityMod } from "../../lib/actor-read.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { traceLine } from "../../lib/roll-dialog.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { askThrow, editedThrow, savedChange } from "../../lib/throw-dialog.mjs";
import { rollThrow } from "../../lib/throws.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** The id a trader's saved change to the reaction roll is kept under. */
const HAGGLE_THROW = "haggle";

const HAGGLE_PREFIX = `${LANG}.ventures.haggle`;
const loc = makeLoc(HAGGLE_PREFIX);

/**
 * @typedef {{cha: number, wil?: number | null, ranks: number}} Merchant
 * @typedef {{extraRanks: number, rankStep: number}} Ranks
 * @typedef {{name: string} & NonNullable<import("../../lib/capabilities.mjs").AbilityHolder>} Trader
 * @typedef {{key: string, value: number}} HagglePart
 */

/**
 * What the reaction roll's modifier is made of: the trader's Charisma and Bargaining, their Will once the
 * talks have gone on, the merchant's side as one figure, and the Judge's own adjustment.
 * @param {{actor: Trader, merchant: Merchant, printed: Ranks, extraRank: boolean, again: boolean, modifier: number}} talks
 * @returns {HagglePart[] | null} null where the merchant's Will is needed and unread
 */
export function haggleParts({ actor, merchant, printed, extraRank, again, modifier }) {
  const will = again ? merchant.wil ?? null : 0;
  if (will === null) return null;
  const ranks = merchant.ranks + (extraRank ? printed.extraRanks : 0);
  const parts = [
    { key: "cha", value: abilityMod(actor, "cha") },
    { key: "bargaining", value: printed.rankStep * abilityRank(actor, "Bargaining") },
    { key: "wil", value: again ? abilityMod(actor, "wil") : 0 },
    { key: "merchant", value: -(merchant.cha + will + printed.rankStep * ranks) },
    { key: "judge", value: modifier },
  ];
  return parts.filter((part) => part.value !== 0);
}

/** @param {HagglePart[]} parts */
const sumOf = (parts) => parts.reduce((sum, part) => sum + part.value, 0);

/** @param {HagglePart} part */
const partLabel = (part) => loc(`part.${part.key}`);

/** @param {HagglePart[]} parts */
const partsLine = (parts) => parts.map((part) => `${partLabel(part)} ${signed(part.value)}`).join(", ");

/**
 * The board over the reaction roll: a click asks nothing.
 * @param {Trader} actor
 * @param {{label: string, parts: HagglePart[]}} talks
 * @param {unknown} event
 * @returns {Promise<{by: number | null} | null>} how far a hand moved the worked modifier, null where it did not; null when nothing is to be rolled
 */
export async function askHaggle(actor, { label, parts }, event) {
  const modifier = sumOf(parts);
  const edit = await askThrow({ title: loc("line", { name: actor.name, label }), name: actor.name, source: partsLine(parts), modifier, holder: actor, id: HAGGLE_THROW, event });
  if (edit === null) return null;
  return { by: edit.modifier === undefined ? null : edit.modifier - modifier };
}

/**
 * Roll the reaction: 2d6, the parts, and what a hand added or the trader keeps.
 * @param {Trader} actor
 * @param {HagglePart[]} parts
 * @param {number | null} by what the board moved the modifier by, null where nothing was typed
 */
export async function throwHaggle(actor, parts, by) {
  const modifier = sumOf(parts);
  const thrown = editedThrow({ modifier, target: null }, by === null ? null : { modifier: modifier + by }, savedChange(actor, HAGGLE_THROW));
  const { roll, total } = await rollThrow({ formula: "2d6", parts: parts.map((part) => ({ value: part.value, label: partLabel(part) })), asked: thrown.asked });
  return { roll, total, natural: Number(roll.dice[0]?.total), changed: thrown.changed };
}

/**
 * The reaction's card: what the modifier was made of, the dice, and what the merchant answered.
 * @param {Trader} actor
 * @param {{label: string, parts: HagglePart[], thrown: Awaited<ReturnType<typeof throwHaggle>>, outcome: string, line: string}} told
 * @returns {string}
 */
export function haggleCard(actor, { label, parts, thrown, outcome, line }) {
  return renderRollCard({
    title: loc("cardTitle"),
    subtitle: label,
    sections: [{ rows: [{ name: actor.name, detail: partsLine(parts), trace: traceLine(thrown.roll), changed: thrown.changed, total: thrown.total, outcome, emphasis: "neutral" }] }],
    lines: [line],
  });
}
