/**
 * By This Axe's list of what each ACKS I class gains as one additional
 * proficiency (BTA p. 99), read by position. The register row
 * (`register/bta/p99-class-updates.json`) bounds the list in a box and says,
 * for each line, where its classes and its options stand as token ordinals in
 * that box's text; it ships no word. The words arrive at import from the
 * reader's own copy and become staging records (`readClassUpdates`).
 *
 * A token is a run of letters and digits or one other character
 * (`arb/tokens.mjs`). A line is read as classes (each a span, joined by a
 * mark that is no word), then options (each a span, joined by one connector
 * word from `CONNECTORS`). An option that is the phrase `OPEN_PHRASES` knows
 * leaves the pick to the player, and is the line's only option. The compile
 * (`problems`) fails the row when a word of the box is in no span and is no
 * connector, so a list cannot be cut short. The import (`readClassUpdates`)
 * reads the same positions line by line and leaves out a line that fails its
 * shape checks. Foundry-free.
 */
import { tokensOf, spanText, foldSpan } from "../../arb/tokens.mjs";
import { printKey } from "../../printed-name.mjs";

/** The entry id of the list's extraction row. */
export const CLASS_UPDATES_ID = "def.classmeta.classUpdates";

/** The words that join two options of a line: any one of them. Folded, so case and marks do not matter. */
const CONNECTORS = new Set(["or"]);

/**
 * The phrases that leave a pick to the player, by `printKey` of the phrase, to
 * the offer each makes (`{from, filter, label}` of a class award's choice).
 */
const OPEN_PHRASES = new Map([["1oh7me2", { from: "classInventory", filter: "proficiencies", label: "Class proficiency" }]]);

/** Whether a token is a word: it holds a letter or a digit. */
const isWord = (token) => foldSpan([token], 0, 1) !== "";

/**
 * The shape checks of one line, line number `li + 1`. Adds what is wrong to
 * `state.out` and each token ordinal a span or connector accounts for to
 * `state.covered`; `state.floor` is the ordinal the next span may not start
 * before.
 */
function checkLine(line, li, { text, tokens, state }) {
  const { out, covered } = state;
  const take = (where, span) => {
    const [at, n] = Array.isArray(span) ? span : [];
    if (!Number.isInteger(at) || !Number.isInteger(n) || n < 1 || at < state.floor || at + n > tokens.length) {
      out.push(`${where}: not a span of whole tokens inside the text, after the one before it`);
      return false;
    }
    if (!foldSpan(tokens, at, n)) out.push(`${where}: holds no word`);
    for (let i = at; i < at + n; i++) covered.add(i);
    state.floor = at + n;
    return true;
  };
  const where = (kind, si) => `line ${li + 1} ${kind} ${si + 1}`;
  if (!Array.isArray(line?.classes) || !line.classes.length) out.push(`line ${li + 1}: no classes`);
  if (!Array.isArray(line?.options) || !line.options.length) out.push(`line ${li + 1}: no options`);
  for (const [si, span] of (line?.classes ?? []).entries()) take(where("class", si), span);
  let before = null;
  for (const [si, span] of (line?.options ?? []).entries()) {
    const gapFrom = before === null ? null : before;
    const ok = take(where("option", si), span);
    if (ok && gapFrom !== null) {
      const gap = [];
      for (let i = gapFrom; i < span[0]; i++) if (isWord(tokens[i])) gap.push(i);
      if (gap.length === 1 && CONNECTORS.has(foldSpan(tokens, gap[0], 1))) covered.add(gap[0]);
      else out.push(`${where("option", si)}: not joined to the one before it by one connector`);
    }
    before = ok ? span[0] + span[1] : null;
  }
  const open = (line?.options ?? []).filter((s) => OPEN_PHRASES.has(printKey(spanText(text, tokens, s?.[0], s?.[1]) ?? "")));
  if (open.length && line.options.length !== 1) out.push(`line ${li + 1}: an open pick is the line's only option`);
}

/**
 * Whether one line reads against the text on its own: its shape checks pass, and
 * every word from its first span to its last is in a span or is a connector.
 */
function lineReads(line, li, text, tokens) {
  const state = { out: [], covered: new Set(), floor: 0 };
  checkLine(line, li, { text, tokens, state });
  if (state.out.length) return false;
  const end = Math.max(...state.covered);
  for (let i = Math.min(...state.covered); i <= end; i++) if (isWord(tokens[i]) && !state.covered.has(i)) return false;
  return true;
}

/**
 * What is wrong with a row's lines against the box's text, as messages naming
 * the line, the span and the token ordinal, never a word. Empty for a sound
 * row. A span is `[at, n]`, `n` tokens from ordinal `at`; a line's class spans
 * then option spans, and every line, run forward through the text; each span
 * holds a word; a gap between two option spans holds one connector; no word of
 * the text stands outside the spans and the connectors.
 *
 * @param {{lines: {classes: number[][], options: number[][]}[]}} row the register row's `updates`
 * @param {string} text the box's text as the executor reads it
 * @returns {string[]}
 */
export function problems(row, text) {
  const tokens = tokensOf(text);
  const lines = row?.lines;
  if (!Array.isArray(lines) || !lines.length) return ["the row has no lines"];
  const state = { out: [], covered: new Set(), floor: 0 };
  const { out, covered } = state;
  lines.forEach((line, li) => checkLine(line, li, { text, tokens, state }));
  tokens.forEach((token, i) => {
    if (isWord(token) && !covered.has(i)) out.push(`token ${i} holds a word that no span or connector accounts for`);
  });
  return out;
}

/**
 * The staging records of the list, read from the box's text of an executed
 * `CLASS_UPDATES_ID` row. One entry per line (`update<n>`), with the fields
 * `class` (the `printKey` of each class named), and either `option` (each
 * option as printed) or `open` (the offer a player's-choice phrase makes). A
 * record names its source (the book) and `in` (the page cite). A line that does
 * not read (`lineReads`) yields no records, and the others keep their numbers.
 * Nothing is read, and `refused` says why, of a box that did not read
 * (`unread`) or of which no line reads (`shape`).
 *
 * @param {{entry: object, node: object|null}} o `entry` the compiled row (`updates`, `book`, `cite`), `node` its executed read
 * @returns {{records: object[], refused: ""|"unread"|"shape"}}
 */
export function readClassUpdates({ entry, node }) {
  const row = entry?.updates;
  const text = node?.fields?.list;
  if (typeof text !== "string" || !row) return { records: [], refused: "unread" };
  const tokens = tokensOf(text);
  const read = ([at, n]) => spanText(text, tokens, at, n);
  const records = [];
  (Array.isArray(row.lines) ? row.lines : []).forEach((line, i) => {
    if (!lineReads(line, i, text, tokens)) return;
    const base = { source: entry.book, entry: `update${i + 1}`, in: entry.cite ?? "" };
    records.push({ ...base, field: "class", value: line.classes.map((s) => printKey(read(s))) });
    const options = line.options.map(read);
    const open = options.length === 1 ? OPEN_PHRASES.get(printKey(options[0])) : null;
    records.push(open ? { ...base, field: "open", value: { ...open } } : { ...base, field: "option", value: options });
  });
  return { records, refused: records.length ? "" : "shape" };
}
