/**
 * The Judges Journal's Custom Power Index (the powers' pages), read by position
 * for the one thing a stored ACKS I class needs of it: which powers the
 * bracketed class notes give a class. The register row
 * (`register/jj/p310-p330-power-index.json`) bounds the Index's text in the
 * page columns it prints in and says, for each bracketed note, where the
 * power's name and each class stand as token ordinals in that text; it ships no
 * word. The words arrive at import from the reader's own copy and become
 * staging records (`readPowerIndex`).
 *
 * A token is a run of letters and digits or one other character
 * (`arb/tokens.mjs`). A line is a power (a span, followed by the colon that
 * closes its heading), an optional removal statement (a span), and then its
 * bracket: an open mark, classes (each a span, joined by a comma or a
 * connector word from `CONNECTORS`), an optional aside (a span, after a
 * semicolon) and a close mark. The compile (`problems`) fails the row when a
 * bracket mark of the text belongs to no line or a word inside a bracket is in
 * no span and is no connector, so a bracket cannot be cut short; the import
 * (`readPowerIndex`) reads the same positions only while the text fingerprints
 * to the shipped fingerprint, so another printing reads nothing. Foundry-free.
 */
import { tokensOf, spanText, foldSpan } from "../../arb/tokens.mjs";
import { hash36, printKey } from "../../printed-name.mjs";

/** The entry id of the Index's extraction row. */
export const POWER_INDEX_ID = "def.classmeta.powerIndex";

/** The words that join two classes of a bracket when no comma does: any one of them. Folded, so case and marks do not matter. */
const CONNECTORS = new Set(["and"]);

/** The phrases that say an entry's power is removed, by `printKey` of the phrase. */
const REMOVED_PHRASES = new Set(["1yxnawv"]);

/** Whether a token is a word: it holds a letter or a digit. */
const isWord = (token) => foldSpan([token], 0, 1) !== "";

/** The text keyed by its tokens, punctuation included, so a changed letter, mark or split changes the key. */
export const fingerprint = (text) => hash36(tokensOf(text).map((t) => t.text).join(" "));

/**
 * What is wrong with a row's lines against the Index's text, as messages naming
 * the line and the span, never a word. Empty for a sound row. A span is
 * `[at, n]`, `n` tokens from ordinal `at`. A line's spans run forward through
 * the text: the power (its next token a colon), the removal statement when it
 * has one (a phrase `REMOVED_PHRASES` knows), the classes (the token before the
 * first an open mark, between two a comma or a connector word or both, after
 * the last a close mark or a semicolon, the aside, and the close mark), each
 * span holding a word. Every open and close mark of the text belongs to a
 * line, and no word inside a bracket stands outside the spans and connectors.
 *
 * @param {{lines: {power: number[], removed?: number[], classes: number[][], aside?: number[]}[]}} row the register row's `index`
 * @param {string} text the Index's text as the executor reads it
 * @returns {string[]}
 */
export function problems(row, text) {
  const tokens = tokensOf(text);
  const lines = row?.lines;
  if (!Array.isArray(lines) || !lines.length) return ["the row has no lines"];
  const out = [];
  const covered = new Set();
  const opens = new Set();
  const closes = new Set();
  let floor = 0;
  const take = (where, span) => {
    const [at, n] = Array.isArray(span) ? span : [];
    if (!Number.isInteger(at) || !Number.isInteger(n) || n < 1 || at < floor || at + n > tokens.length) {
      out.push(`${where}: not a span of whole tokens inside the text, after the one before it`);
      return null;
    }
    if (!foldSpan(tokens, at, n)) out.push(`${where}: holds no word`);
    for (let i = at; i < at + n; i++) covered.add(i);
    floor = at + n;
    return [at, n];
  };
  lines.forEach((line, li) => {
    const where = (kind, si) => `line ${li + 1} ${kind}${si === undefined ? "" : ` ${si + 1}`}`;
    const power = take(where("power"), line?.power);
    if (power && tokens[power[0] + power[1]]?.text !== ":") out.push(`${where("power")}: not closed by a colon`);
    if (line?.removed !== undefined) {
      const removed = take(where("removed"), line.removed);
      if (removed && !REMOVED_PHRASES.has(printKey(spanText(text, tokens, removed[0], removed[1]) ?? ""))) out.push(`${where("removed")}: not a removal statement`);
    }
    if (!Array.isArray(line?.classes) || !line.classes.length) {
      out.push(`line ${li + 1}: no classes`);
      return;
    }
    let end = null;
    for (const [si, span] of line.classes.entries()) {
      const at = Array.isArray(span) ? span[0] : NaN;
      if (end === null) {
        if (tokens[at - 1]?.text === "[" && at - 1 >= floor) {
          opens.add(at - 1);
          floor = at - 1;
        } else out.push(`${where("class", si)}: not opened by a bracket after the one before it`);
      } else {
        const gap = [];
        for (let i = end; i < at; i++) gap.push(tokens[i]);
        const sound = gap.length > 0 && gap.every((t) => t.text === "," || (isWord(t) && CONNECTORS.has(foldSpan([t], 0, 1))));
        if (!sound) out.push(`${where("class", si)}: not joined to the one before it by a comma or a connector`);
        else gap.forEach((t, k) => isWord(t) && covered.add(end + k));
      }
      const got = take(where("class", si), span);
      end = got ? got[0] + got[1] : null;
      if (end === null) return;
    }
    const mark = tokens[end]?.text;
    let closeAt = end;
    if (mark === ";") {
      const aside = take(where("aside"), line.aside);
      if (!aside || aside[0] !== end + 1) out.push(`${where("aside")}: not the span right after the semicolon`);
      closeAt = aside ? aside[0] + aside[1] : -1;
    } else if (line.aside !== undefined) out.push(`${where("aside")}: no semicolon stands before it`);
    if (tokens[closeAt]?.text === "]") {
      closes.add(closeAt);
      floor = closeAt + 1;
    } else out.push(`line ${li + 1}: the bracket is not closed after its last span`);
  });
  tokens.forEach((token, i) => {
    if (token.text === "[" && !opens.has(i)) out.push(`token ${i} opens a bracket that no line holds`);
    if (token.text === "]" && !closes.has(i)) out.push(`token ${i} closes a bracket that no line holds`);
  });
  // Every word between a held bracket's marks is accounted for.
  const marks = [...opens].sort((a, b) => a - b);
  for (const open of marks) {
    for (let i = open + 1; tokens[i] && tokens[i].text !== "]"; i++) {
      if (isWord(tokens[i]) && !covered.has(i)) out.push(`token ${i} holds a word inside a bracket that no span or connector accounts for`);
    }
  }
  return out;
}

/**
 * The staging records of the Index, read from the text of an executed
 * `POWER_INDEX_ID` row. One entry per line (`power<n>`), with the fields
 * `power` (the heading as printed), `class` (each class named, as printed),
 * and where the line has them `removed` (the statement as printed) and `aside`
 * (the bracket's remark as printed). A record names its source (the book) and
 * `in` (the page cite). Nothing is read of a row that did not read, whose text
 * is not the printing the row was compiled against, or whose positions no
 * longer hold.
 *
 * @param {{entry: object, node: object|null}} o `entry` the compiled row (`index`, `book`, `cite`), `node` its executed read
 * @returns {{records: object[], refused: ""|"unread"|"printing"|"shape"}}
 */
export function readPowerIndex({ entry, node }) {
  const row = entry?.index;
  const text = node?.fields?.list;
  if (typeof text !== "string" || !row) return { records: [], refused: "unread" };
  if (row.fingerprint !== fingerprint(text)) return { records: [], refused: "printing" };
  if (problems(row, text).length) return { records: [], refused: "shape" };
  const tokens = tokensOf(text);
  const read = ([at, n]) => spanText(text, tokens, at, n);
  const records = [];
  row.lines.forEach((line, i) => {
    const base = { source: entry.book, entry: `power${i + 1}`, in: entry.cite ?? "" };
    records.push({ ...base, field: "power", value: read(line.power) });
    records.push({ ...base, field: "class", value: line.classes.map(read) });
    if (line.removed) records.push({ ...base, field: "removed", value: read(line.removed) });
    if (line.aside) records.push({ ...base, field: "aside", value: read(line.aside) });
  });
  return { records, refused: "" };
}
