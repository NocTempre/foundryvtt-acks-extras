// @ts-check
/**
 * Stage 2 transform: a spell whose row states its stat list by `[from, to)` spans over the list's executed text: the shape
 * of each line and its generic words by the row, each figure and note by where it stands. It opens no book and matches no word.
 */
import { noteBlank } from "../blank-reads.mjs";
import { amountOf } from "../text-spans.mjs";
import { wordsAt } from "./place-things.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {{shape: string, value?: Span, unit?: string, note?: Span}} LineRow */
/** @typedef {{lists: {source: string, level: Span}[], type?: string, schools?: string[], ritual?: boolean, range: LineRow, duration: LineRow}} SpellRow */
/** @typedef {{shape: string, value: number|null, unit: string, note: string}} LineRead */

/** The cookbook ids of the spells whose rows state their stat list. */
const LISTED = new Set(["def.spell.oysSpell1", "def.spell.oysSpell2"]);

/**
 * The spell's fields as its row states them, and what does not prove; a part that does not is blank.
 * @param {SpellRow} row
 * @param {string} text the executed stat list
 */
function spellAt(row, text) {
  /** @type {string[]} */
  const problems = [];
  /** @type {(span: Span|undefined, what: string) => number|null} */
  const figure = (span, what) => {
    const n = span ? /** @type {number|null} */ (amountOf(text, span)) : null;
    if (span && n === null) problems.push(`${what} holds no figure`);
    return n;
  };
  /** @type {(line: LineRow, what: string) => LineRead} */
  const lineAt = (line, what) => {
    const note = line.note ? wordsAt(text, line.note) : "";
    if (note === null) problems.push(`${what} note is no whole words`);
    return { shape: line.shape, value: figure(line.value, what), unit: line.unit ?? "", note: note ?? "" };
  };
  const spell = {
    lists: row.lists.map(({ source, level }) => ({ source, level: figure(level, "level"), note: "" })),
    type: row.type ?? "",
    schools: row.schools ?? [],
    ritual: row.ritual === true,
    range: lineAt(row.range, "range"),
    duration: { ...lineAt(row.duration, "duration"), dice: "", plus: { value: null, unit: "" }, concentration: "", maxPerLevel: false },
  };
  return { spell, problems };
}

/**
 * What is wrong with a row's stated stat list against its text; null for a spell not listed here.
 * @param {string} id
 * @param {SpellRow} row
 * @param {string} text the executed stat list
 * @returns {string[]|null}
 */
export const listedSpellProblems = (id, row, text) => (LISTED.has(id) ? spellAt(row, text).problems : null);

/**
 * A listed spell's node with the stated fields as `spell` in place of its stat text; any other node as it came.
 * @template {{fields: Record<string, unknown>}|null} Node
 * @param {string} id
 * @param {{spell?: SpellRow}|null|undefined} entry the cookbook entry
 * @param {Node} node
 * @returns {Node}
 */
export function withListedSpell(id, entry, node) {
  if (!node || !entry?.spell || !LISTED.has(id)) return node;
  const { stat, ...fields } = node.fields;
  const { spell, problems } = spellAt(entry.spell, typeof stat === "string" ? stat : "");
  for (const problem of problems) noteBlank(id, `${problem} at its stated position, left blank`);
  return { ...node, fields: { ...fields, spell } };
}

/**
 * The stated fields a node carries, none for a spell read from its stat text.
 * @param {unknown} node
 * @returns {object}
 */
export const statedSpellOf = (node) => /** @type {{fields?: {spell?: object}}|null|undefined} */ (node)?.fields?.spell ?? {};
