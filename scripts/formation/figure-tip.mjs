// @ts-check
/**
 * The tooltip of a figure the party sheet or its cards read from imported
 * tables: where it came from, never the rule.
 */
import { citeOf, optTable } from "../lib/tables.mjs";

/**
 * `parts` in words, then the page of each table of `tables` a world holds; a
 * table the Judge changed has no page and is named as theirs.
 * @param {string} docId
 * @param {string[]} tables
 * @param {string[]} [parts]
 * @returns {string}
 */
export function tableTip(docId, tables, parts = []) {
  const held = tables.filter((id) => optTable(docId, id) != null);
  const cites = held.map((id) => citeOf(docId, id) ?? game.i18n.localize("ACKS-FORMATION.app.lightJudgeTable"));
  return [...parts, ...new Set(cites)].filter(Boolean).join(" · ");
}
