/* global game, foundry, Roll */
/**
 * A wandering monster met on the wrong floor (JJ p. 36). A random encounter
 * table is written for a monster level; when the dungeon level it is drawn
 * on differs, the number appearing and the reaction roll both shift with
 * the difference: the reaction by the difference itself, the number by the
 * imported share per step (`importedLevelRate`), so one subtraction drives
 * both. With no share imported the number is left as rolled.
 */
import { postToJudges } from "../lib/roll-audience.mjs";
import { citeOf } from "../lib/tables.mjs";
import { DELVE_ENCOUNTER_DOC, MODULE_ID, importedLevelRate } from "./constants.mjs";
import { reactionButton } from "./shifted-reaction.mjs";

const LANG_PREFIX = "ACKS-FORMATION.scaling";

/** A table's monster level lives on the table, put there by whoever wrote it. */
export const LEVEL_FLAG = "monsterLevel";

/** The monster level a table is written for; null when it does not say. */
export function tableLevel(table) {
  const n = Number(table?.getFlag?.(MODULE_ID, LEVEL_FLAG) ?? table?.flags?.[MODULE_ID]?.[LEVEL_FLAG]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The tables a draw's results came from, each with the monster level it is
 * compared at. A result's `parent` is the table that produced it — the inner
 * one, when the named table's results are other tables — and a producing
 * table that states no level takes the named table's.
 *
 * @param {RollTable} named the table the zone or formation names
 * @param {TableResult[]} [results] what the draw produced
 * @param {number|null} [level] the monster level of a named table that states none
 * @returns {{table: RollTable, level: number}[]} one entry per producing
 *   table whose level resolves, in draw order
 */
export function shiftSources(named, results = [], level = null) {
  const sources = new Map();
  for (const result of results ?? []) {
    const table = result?.parent ?? named;
    const key = table?.uuid ?? table;
    if (!sources.has(key)) sources.set(key, { table, level: tableLevel(table) ?? tableLevel(named) ?? level });
  }
  return [...sources.values()].filter((source) => source.level);
}

/**
 * How the encounter bends, given where it was drawn and what it was drawn
 * from. Steps are counted from the MONSTER's level to the DUNGEON's, so a
 * positive number means the party has gone deeper than the table assumes.
 *
 * @param {object} [o]
 * @param {number|null} [o.rate] the share the number appearing changes by per
 *   step, a fraction above 0 and at most 1 (`importedLevelRate`); null leaves
 *   `multiplier` null and the number unscaled
 * @returns {{steps: number, multiplier: number|null, reaction: number, matched: boolean}}
 */
export function encounterShift({ dungeonLevel = 0, monsterLevel = 0, rate = null } = {}) {
  const d = Number(dungeonLevel) || 0;
  const m = Number(monsterLevel) || 0;
  // Without both levels there is nothing to compare, and an encounter must
  // never be silently scaled by a missing number.
  if (!d || !m) return { steps: 0, multiplier: 1, reaction: 0, matched: false };
  const steps = d - m;
  const share = Number(rate);
  const multiplier = !(share > 0 && share <= 1) ? null : steps >= 0 ? (1 + share) ** steps : (1 - share) ** -steps;
  // `-steps` on a level match is negative zero, which prints as "-0" on the
  // card and reads as a penalty nobody applied.
  return { steps, multiplier, reaction: steps === 0 ? 0 : -steps, matched: true };
}

/** The number actually encountered, rounded up as the book rounds it. */
export function scaleNumber(rolled, shift) {
  const n = Math.max(0, Number(rolled) || 0);
  if (!shift?.matched || !n || shift.multiplier == null) return n;
  return Math.max(1, Math.ceil(n * shift.multiplier));
}

/**
 * Announce what the difference did, to the Judge alone — a separate card
 * from the table's own draw, since the table result names a die, not a
 * count, and the adjustment is the Judge's to apply.
 */
export async function announceShift(table, { dungeonLevel, monsterLevel } = {}) {
  const shift = encounterShift({ dungeonLevel, monsterLevel, rate: importedLevelRate() });
  if (!shift.matched || !shift.steps) return;

  // The reaction is the Influence page's roll, which counts who speaks (RR
  // p. 286); bare dice stand in where that page could name no result.
  const button = await reactionButton(shift.reaction);
  const reaction = button ? null : await new Roll(`2d6 + ${shift.reaction}`).evaluate();

  // A card with markup of its own gets no roll box from Foundry, so the
  // reaction is drawn into the content under the line.
  await postToJudges({
    speaker: { alias: table?.name ?? game.i18n.localize(`${LANG_PREFIX}.encounter`) },
    flavor: game.i18n.localize(`${LANG_PREFIX}.flavor`),
    content: `<p>${game.i18n.format(`${LANG_PREFIX}.${shift.multiplier == null ? "lineNoRate" : "line"}`, {
      monster: monsterLevel,
      dungeon: dungeonLevel,
      steps: Math.abs(shift.steps),
      direction: game.i18n.localize(`${LANG_PREFIX}.${shift.steps > 0 ? "deeper" : "shallower"}`),
      multiplier: shift.multiplier == null ? "" : `<span data-tooltip-text="${foundry.utils.escapeHTML(rateProvenance())}">${fraction(shift.multiplier)}</span>`,
      reaction: shift.reaction > 0 ? `+${shift.reaction}` : shift.reaction,
    })}</p>${reaction ? await reaction.render() : button}`,
    rolls: reaction ? [reaction] : [],
  });
}

/** Where the per-step share came from, for the multiplier's tooltip: the page it was imported from, or a Judge's override. */
function rateProvenance() {
  const cite = citeOf(DELVE_ENCOUNTER_DOC, "levelRate");
  return game.i18n.format(`ACKS-FORMATION.chat.cadenceFrom.${cite ? "import" : "override"}`, { cite });
}

/** A multiplier as a short decimal: a whole one without its fraction digits, else two places with trailing zeros trimmed. */
function fraction(m) {
  if (Math.abs(m - Math.round(m)) < 0.001) return String(Math.round(m));
  return m.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
