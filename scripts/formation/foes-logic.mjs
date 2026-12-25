// @ts-check
/**
 * The creatures a party has overcome and not yet been paid for, as rows on its
 * record (`foes`), Foundry-free. A row keeps what the creature's sheet said of
 * its worth when the fight ended (`facts`), so the row outlives the creature.
 * `down` is what the fights recorded; `count` and `xp` are a hand's figures,
 * null where the recorded and the worked-out ones stand.
 */
import { FIGURE_LIMIT, wholeFigure, workMonsterXp } from "../lib/monster-xp.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** @typedef {import("../lib/monster-xp.mjs").XpFacts} XpFacts */
/** @typedef {import("../lib/monster-xp.mjs").XpTables} XpTables */
/** @typedef {{name: string, met: number, down: number, facts: XpFacts, uuid?: string}} FoeCount creatures of one name and worth, met and overcome, and the sheet they were read from */
/** @typedef {FoeCount & {id: string, count: number | null, xp: number | null}} FoeRow */
/** @typedef {{count?: string, xp?: string}} FoeDraft what is typed over a row and not kept yet */
/**
 * One row as the window and the card show it: `each` null where nothing gives a figure.
 * @typedef {{id: string, name: string, uuid: string, met: number, down: number, count: number, each: number | null, xp: number, from: "typed" | "sheet" | "worked" | "none", worked: import("../lib/monster-xp.mjs").WorkedXp | null, stated: number | null, countTyped: boolean}} FoeView
 */

/**
 * A token's name with the number a scene gives its copies taken off, so ten of one creature are one row.
 * @param {string} name
 * @returns {string}
 */
export const plainName = (name) => name.replace(/\s*(?:\(\d+\)|#\d+)$/u, "").trim();

/**
 * @param {FoeCount} foe
 * @returns {string}
 */
const keyOf = (foe) => JSON.stringify([foe.name, foe.facts.stated, foe.facts.rating?.count, foe.facts.rating?.bonus, foe.facts.rating?.abilities]);

/**
 * The rows with more creatures counted in: one of a name and worth already
 * listed joins its row, and a count set by hand there grows by the fallen. Pure.
 * @param {FoeRow[]} rows
 * @param {FoeCount[]} met
 * @param {() => string} newId
 * @returns {FoeRow[]}
 */
export function countIn(rows, met, newId) {
  const out = rows.map((row) => ({ ...row }));
  for (const foe of met) {
    const held = out.find((row) => keyOf(row) === keyOf(foe));
    if (held) {
      held.met += foe.met;
      held.down += foe.down;
      held.uuid ||= foe.uuid ?? "";
      if (held.count !== null) held.count += foe.down;
    } else out.push({ ...foe, id: newId(), count: null, xp: null });
  }
  return out;
}

/**
 * A whole number of nothing or more, or 0.
 * @param {unknown} value
 * @returns {number}
 */
const whole = (value) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= FIGURE_LIMIT ? value : 0);

/** The most of a typed name a row keeps. */
const NAME_LIMIT = 120;

/**
 * A name as a seat sent it.
 * @param {unknown} said
 * @returns {string}
 */
const nameOf = (said) => (typeof said === "string" ? said.trim().slice(0, NAME_LIMIT) : "");

/** A document's uuid. */
const UUID = /^(?:\w[\w-]*\.)+\w[\w-]*$/u;
/** The longest uuid a row keeps. */
const UUID_LIMIT = 200;

/**
 * One count as a seat sent it, kept to its known fields; null where it is none.
 * @param {unknown} raw
 * @returns {FoeCount | null}
 */
export function readCount(raw) {
  if (!isRecord(raw)) return null;
  const facts = isRecord(raw["facts"]) ? raw["facts"] : {};
  const rating = isRecord(facts["rating"]) ? facts["rating"] : null;
  const dice = Number(rating?.["count"]);
  const bonus = Number(rating?.["bonus"]);
  const { uuid } = raw;
  return {
    name: nameOf(raw["name"]),
    met: whole(raw["met"]),
    down: whole(raw["down"]),
    uuid: typeof uuid === "string" && uuid.length <= UUID_LIMIT && UUID.test(uuid) ? uuid : "",
    facts: {
      rating: dice > 0 ? { count: dice, bonus: Number.isFinite(bonus) ? bonus : 0, abilities: whole(rating?.["abilities"]) } : null,
      stated: whole(facts["stated"]) || null,
    },
  };
}

/**
 * The rows with one field of one row set by hand; a blank figure gives the row back its own. Pure.
 * @param {FoeRow[]} rows
 * @param {string} id
 * @param {string} field
 * @param {unknown} value
 * @returns {FoeRow[]}
 */
export function setField(rows, id, field, value) {
  return rows.map((row) => (row.id === id && (field === "count" || field === "xp") ? { ...row, [field]: wholeFigure(value) } : row));
}

/**
 * What one row comes to: the typed figure over the sheet's, over the one its Hit Dice give.
 * @param {FoeRow} row
 * @param {FoeDraft} draft
 * @param {XpTables} tables
 * @returns {FoeView}
 */
function viewRow(row, draft, tables) {
  const { stated } = row.facts;
  const worked = workMonsterXp(row.facts.rating, tables);
  const hand = draft.xp === undefined ? row.xp : wholeFigure(draft.xp);
  const handCount = draft.count === undefined ? row.count : wholeFigure(draft.count);
  const each = hand ?? stated ?? worked?.xp ?? null;
  const own = stated === null ? "worked" : "sheet";
  const from = hand === null ? own : "typed";
  const count = handCount ?? row.down;
  return { id: row.id, name: row.name, uuid: row.uuid ?? "", met: row.met, down: row.down, count, each, xp: count * (each ?? 0), from: each === null ? "none" : from, worked, stated, countTyped: handCount !== null };
}

/**
 * The rows as shown and what they add up to.
 * @param {FoeRow[]} rows
 * @param {Record<string, FoeDraft>} drafts
 * @param {XpTables} tables
 * @returns {{rows: FoeView[], sum: number}}
 */
export function viewFoes(rows, drafts, tables) {
  const shown = rows.map((row) => viewRow(row, drafts[row.id] ?? {}, tables));
  return { rows: shown, sum: shown.reduce((sum, row) => sum + row.xp, 0) };
}
