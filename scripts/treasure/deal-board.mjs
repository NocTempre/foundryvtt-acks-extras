// @ts-check
/**
 * The Judge's right click on Deal: the chance and the count of every clause of
 * each listed treasure type, filled in from the imported table and open to
 * change. "Roll once" answers the figures for this deal; "Save changes" keeps
 * them on the pot, for each later deal of that type in that style.
 */
import { TREASURE_DOC_ID } from "../lib/rules/table-ids.mjs";
import { errataMark } from "../lib/errata.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, keepEntry, savedEntry } from "../lib/throw-dialog.mjs";
import { escape, makeLoc } from "../lib/util.mjs";
import { LANG } from "./constants.mjs";
import { boardRows, saidEdits } from "./deal-terms.mjs";
import { STYLE_TABLE, columnKey } from "./hoard-map.mjs";
import { treasureSets } from "./rules.mjs";

/** @typedef {import("./deal-terms.mjs").DealEdit} DealEdit */
/** @typedef {import("./deal-terms.mjs").BoardRow} BoardRow */
/** @typedef {keyof typeof STYLE_TABLE} Style */
/** @typedef {Record<string, DealEdit[]>} DealEdits The edits by treasure type. */

const loc = makeLoc(LANG);

/** @type {(style: Style, letter: string) => string} The id a type's saved figures are kept under on the pot. */
const savedId = (style, letter) => `deal-${style}-${letter}`;

/**
 * The figures a pot keeps for one treasure type.
 * @param {unknown} pile
 * @param {Style} style
 * @param {string} letter
 * @returns {DealEdit[]}
 */
export function savedDeal(pile, style, letter) {
  const edits = savedEntry(pile, savedId(style, letter))?.["edits"];
  return Array.isArray(edits) ? /** @type {DealEdit[]} */ (edits) : [];
}

/**
 * One type's table on the board. Its fields are named by the type and the row's place.
 * @param {string} letter
 * @param {BoardRow[]} rows
 * @returns {string}
 */
function typeTable(letter, rows) {
  const heads = { chance: loc("board.chance"), count: loc("board.count") };
  const body = rows.map(({ column, noun, opened, errata }, i) => {
    const kind = loc(columnKey(column));
    const name = noun ? loc("record.clause", { column: kind, noun }) : kind;
    const label = (/** @type {string} */ head) => escape(loc("board.field", { type: loc("search.letter", { letter }), name, head }));
    return `<tr><td>${escape(name)}${errata ? ` ${errataMark({ id: errata, says: loc("record.errata") })}` : ""}</td><td class="acks-nums"><input type="number" min="0" max="100" step="1" name="${letter}.chance.${i}" value="${opened.chance ?? ""}" aria-label="${label(heads.chance)}"></td><td class="acks-nums"><input type="text" name="${letter}.count.${i}" value="${escape(opened.count)}" aria-label="${label(heads.count)}"></td></tr>`;
  });
  return `<table class="acks-table acks-table--compact"><thead><tr><th>${escape(loc("search.letter", { letter }))}</th><th class="acks-nums">${escape(heads.chance)}</th><th class="acks-nums">${escape(heads.count)}</th></tr></thead><tbody>${body.join("")}</tbody></table>`;
}

/**
 * Ask for the figures of a deal.
 * @param {unknown} pile the staged pot
 * @param {{style: Style, letters: string[]}} deal
 * @returns {Promise<DealEdits | null>} null when the board was closed or saved, or no table is imported: nothing is dealt
 */
export const askDeal = /** @type {(pile: unknown, deal: {style: Style, letters: string[]}) => Promise<DealEdits | null>} */ (treasureSets["hoard"]?.command(async (/** @type {unknown} */ pile, /** @type {{style: Style, letters: string[]}} */ { style, letters }) => {
  const table = /** @type {Record<string, {terms?: import("./deal-terms.mjs").Terms}>} */ (optTable(TREASURE_DOC_ID, STYLE_TABLE[style]) ?? {});
  const types = [...new Set(letters)].map((letter) => ({ letter, rows: boardRows(table[letter]?.terms, savedDeal(pile, style, letter)) })).filter(({ rows }) => rows.length > 0);
  if (types.length === 0) return {};
  return askBoard({
    title: loc("board.title"),
    content: `<p class="hint">${escape(loc("board.hint"))}</p>${types.map(({ letter, rows }) => typeTable(letter, rows)).join("")}`,
    read: (valueOf) => /** @type {DealEdits} */ (Object.fromEntries(types.map(({ letter, rows }) => [letter, saidEdits(rows, (name, i) => valueOf(`${letter}.${name}.${i}`))]))),
    save: async (/** @type {DealEdits} */ edits) => {
      for (const [letter, said] of Object.entries(edits)) {
        await keepEntry(pile, savedId(style, letter), said.length > 0 ? { edits: said.map(({ hand: _hand, ...edit }) => edit) } : null);
      }
    },
  });
}));
