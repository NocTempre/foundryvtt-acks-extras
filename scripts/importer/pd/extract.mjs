/**
 * Reading the community dinosaurs' map rows out of their post's normalised
 * body. The post states each creature in sentences under a bold paragraph that
 * names it, so a row reads spans by position, not lines by label:
 *
 * - A section row, `{id, picture, head: {key, nth?}, end?: {blocks}, counts,
 *   reads}`, addresses one creature: its heading is the bold block of the key
 *   (`findBoldSection`), and its section runs to the next bold block.
 * - A group row, `{id, head, group: true, counts, reads}`, addresses a bold
 *   heading that introduces several creatures, and each of its reads names
 *   the `entry` it lands in: what the post states of them together.
 * - A rule row, `{id, block, count, reads}`, addresses one block of the post
 *   by its ordinal, for what the post states of every creature at once.
 * - A skip row, `{id, head, skip: true}`, names a heading the post gives no
 *   statistics under, so the map accounts for it and reads nothing.
 *
 * `counts` is the number of tokens in each block of the section after its
 * heading, and `count` the rule block's: a row whose blocks no longer count so
 * is refused whole, since a word written in above a read moves every span after
 * it onto a neighbour of the same shape.
 *
 * A read is `{block, at?, n?, f, as, g?}`: in the section's block `block` (the
 * heading is block 0; a rule row's own block), the `n` tokens from token `at`,
 * landing in the field `f` as the kind `as`, in group `g` where a field
 * repeats (an attack's name, count and damage share theirs). A `block` kind
 * takes the whole block and states no `at`. Position and shape are the only
 * checks (`docs/importer/DECISIONS.md`, 2026-12-04): a read whose span is not
 * of its kind's shape yields no record, the rest of its row still reads, and
 * the row is named among the refused so the panel says the post changed.
 *
 * A record is `{source, entry, field, as, value, group, in}` and holds the
 * span's text as the normalised body has it; `in` is `{post, block, at, n}`.
 * Every section row also yields its heading's text as the field `name`.
 * Nothing here looks for a word: kinds are shapes of characters
 * (`docs/importer/PIPELINE.md`, principle 2).
 */
import { findBoldSection, sha256Hex } from "../arb/body.mjs";
import { tokensOf, spanText } from "../arb/tokens.mjs";
import { PD_SOURCE } from "./posts.mjs";

/** The version of the reading: raised whenever a change to the reader or the record shape makes held records stale. */
export const PD_READER_VERSION = 1;

/** The fields a read may land in, each with the kinds it takes. */
export const PD_FIELDS = Object.freeze({
  hitDice: ["hd"],
  armorClass: ["int"],
  xp: ["int", "figure"],
  speedLand: ["feet"],
  speedSwim: ["feet"],
  speedFly: ["feet"],
  size: ["word"],
  weight: ["weight"],
  morale: ["signed"],
  save: ["words"],
  attack: ["words"],
  count: ["count"],
  damage: ["dice"],
  ability: ["words"],
  prose: ["block"],
  type: ["word"],
  saveClass: ["word"],
  saveShare: ["word"],
});

/** The fields only a rule row reads: what the post states of every creature. */
export const PD_RULE_FIELDS = Object.freeze(["type", "saveClass", "saveShare"]);

/** The kinds, by name. */
export const PD_KINDS = Object.freeze(["hd", "int", "figure", "feet", "signed", "dice", "count", "word", "words", "weight", "block"]);

/** The vulgar fractions a Hit Dice figure may open with. */
const FRACTIONS = "½¼⅓¾⅛";

const isDigit = (ch) => ch >= "0" && ch <= "9";
const isLetter = (ch) => ch.toLowerCase() !== ch.toUpperCase();
const digitsAt = (s, i) => {
  let j = i;
  while (j < s.length && isDigit(s[j])) j++;
  return j;
};

/** A run of digits, with thousands commas between groups. */
function isInt(s) {
  if (!s || !isDigit(s[0]) || !isDigit(s.at(-1))) return false;
  for (const ch of s) if (!isDigit(ch) && ch !== ",") return false;
  return true;
}

/** A Hit Dice figure: whole dice or a fraction glyph, a signed bonus, and the special-ability marks. */
function isHitDice(s) {
  let i = FRACTIONS.includes(s[0]) ? 1 : digitsAt(s, 0);
  if (i === 0) return false;
  if (s[i] === "+" || s[i] === "-") {
    const j = digitsAt(s, i + 1);
    if (j === i + 1) return false;
    i = j;
  }
  while (s[i] === "*") i++;
  return i === s.length;
}

/** A figure with its unit written onto it: a whole number, then letters. */
function isFigure(s) {
  let i = 0;
  while (i < s.length && (isDigit(s[i]) || s[i] === ",")) i++;
  return i > 0 && isDigit(s[0]) && isDigit(s[i - 1]) && i < s.length && [...s.slice(i)].every(isLetter);
}

/**
 * A weight: a whole number, then the words of its unit.
 * @param {string} s
 * @returns {boolean}
 */
const isWeight = (s) => {
  let i = 0;
  while (i < s.length && (isDigit(s.charAt(i)) || s.charAt(i) === ",")) i++;
  return isInt(s.slice(0, i)) && isWord(s.slice(i));
};

/** A distance in feet: digits and the foot mark, or two distances joined by a slash before it. */
function isFeet(s) {
  if (s.length < 2 || !s.endsWith("'")) return false;
  const a = digitsAt(s, 0);
  if (a === 0) return false;
  if (a === s.length - 1) return true;
  return s[a] === "/" && digitsAt(s, a + 1) === s.length - 1 && a + 1 < s.length - 1;
}

/** A count of attacks: a whole number, a number word, or a number written with its times mark. */
const isCount = (s) => isInt(s) || isWord(s) || (s.length > 1 && s.endsWith("x") && digitsAt(s, 0) === s.length - 1);

/** A signed figure. */
const isSigned = (s) => (s[0] === "+" || s[0] === "-") && s.length > 1 && digitsAt(s, 1) === s.length;

/** Dice or a fixed figure, or several joined by slashes. */
function isDice(s) {
  return s.split("/").every((part) => {
    const a = digitsAt(part, 0);
    if (a === 0) return false;
    if (a === part.length) return true;
    if (part[a] !== "d" && part[a] !== "D") return false;
    const b = digitsAt(part, a + 1);
    return b > a + 1 && b === part.length;
  });
}

/** Letters, and the hyphens and apostrophes inside a word. */
const isWord = (s) => Boolean(s) && isLetter(s[0]) && [...s].every((ch) => isLetter(ch) || ch === "-" || ch === "'");

/**
 * Whether a span's text is of a kind's shape. `text` is the span as printed;
 * the closed shapes are read with its spaces taken out.
 *
 * @param {string} kind a key of `PD_KINDS`
 * @param {string} text
 * @param {number} n the span's length in tokens
 */
export function shapeOf(kind, text, n) {
  const tight = String(text ?? "").replaceAll(" ", "");
  switch (kind) {
    case "hd": return isHitDice(tight);
    case "int": return isInt(tight);
    case "figure": return isFigure(tight);
    case "feet": return isFeet(tight);
    case "signed": return isSigned(tight);
    case "dice": return isDice(tight);
    case "count": return n === 1 && isCount(tight);
    case "word": return isWord(tight) && !String(text).includes(" ");
    case "words": return n >= 1 && isLetter(tight[0] ?? "");
    case "weight": return isWeight(tight);
    case "block": return tight.length > 0;
    default: return false;
  }
}

/**
 * The digest of a post's map rows and the reader's version, held beside what
 * was read from them, as `arb/extract.mjs` `mapDigest` is for its own.
 *
 * @param {object[]} rows a post's map rows
 * @returns {string} 64 hex digits
 */
export const pdMapDigest = (rows) => sha256Hex(JSON.stringify({ source: PD_SOURCE, reader: PD_READER_VERSION, rows: rows ?? [] }));

/** Whether a row names one block of the post rather than a section. */
export const isRuleRow = (row) => Number.isInteger(row?.block) && !row?.head;

/** Whether a row accounts for a heading and reads nothing under it. */
export const isSkipRow = (row) => row?.skip === true;

/** Whether a row reads a heading that introduces several creatures, each read naming its own. */
export const isGroupRow = (row) => row?.group === true && Boolean(row?.head);

/**
 * Whether the blocks a row addresses still count the tokens the row was
 * authored against: a section's every block after its heading, or a rule
 * row's one block.
 *
 * @param {{text: string}[]} blocks the section's blocks (heading first), or the post's for a rule row
 * @param {object} row
 */
export function countsHold(blocks, row) {
  if (isRuleRow(row)) return Number.isInteger(row.count) && Boolean(blocks[row.block]) && tokensOf(blocks[row.block].text).length === row.count;
  const counts = row.counts;
  if (!Array.isArray(counts) || counts.length !== blocks.length - 1) return false;
  return counts.every((n, i) => tokensOf(blocks[i + 1].text).length === n);
}

/**
 * Where each read of a row stands, and what is wrong with the row's shape as
 * authored (a field or kind it may not hold, a span outside its block). A read
 * whose span is in place but not of its kind's shape is `miss`, never a
 * problem: the text moved, and the row still reads.
 *
 * @param {{tag: string, text: string}[]} blocks the blocks the row's blocks count in: the section's, or the whole post's for a rule row
 * @param {object} row
 * @returns {{problems: string[], spans: {read: object, block: number, at: number, n: number, text: string, miss: boolean}[]}}
 */
export function readSpans(blocks, row) {
  const problems = [];
  const spans = [];
  const rule = isRuleRow(row);
  const group = isGroupRow(row);
  (row.reads ?? []).forEach((read, i) => {
    const where = `read ${i}`;
    if (group !== (typeof read?.entry === "string" && Boolean(read.entry))) return problems.push(`${where} ${group ? "names no entry, which a group row's reads each name" : "names an entry, which only a group row's reads do"}`);
    const kinds = PD_FIELDS[read?.f];
    if (!kinds) return problems.push(`${where} lands in the unknown field ${JSON.stringify(read?.f)}`);
    if (!kinds.includes(read.as)) return problems.push(`${where} is a kind its field ${read.f} does not hold`);
    if (rule !== PD_RULE_FIELDS.includes(read.f)) return problems.push(`${where} lands in ${read.f}, which ${rule ? "a creature's section" : "a rule row"} holds`);
    const at = rule ? row.block : read.block;
    if (!rule && (!Number.isInteger(at) || at < 1 || at >= blocks.length)) return problems.push(`${where} names block ${read.block}, which the section lacks after its heading`);
    const block = blocks[at];
    if (!block) return problems.push(`${where} names block ${at}, which the post lacks`);
    const tokens = tokensOf(block.text);
    if (read.as === "block") {
      if (read.at != null || read.n != null) problems.push(`${where} takes a whole block and states a span`);
      return spans.push({ read, block: at, at: 0, n: tokens.length, text: block.text, miss: !shapeOf("block", block.text, tokens.length) });
    }
    const n = read.n ?? 1;
    if (!Number.isInteger(read.at) || read.at < 0 || !Number.isInteger(n) || n < 1 || read.at + n > tokens.length) return problems.push(`${where} spans tokens outside its block`);
    const text = spanText(block.text, tokens, read.at, n);
    spans.push({ read, block: at, at: read.at, n, text, miss: !shapeOf(read.as, text, n) });
  });
  return { problems, spans };
}

/** One record of a span. */
const recordOf = (row, post, s) => ({
  source: PD_SOURCE,
  entry: s.read.entry ?? row.id,
  field: s.read.f,
  as: s.read.as,
  value: s.text,
  group: Number.isInteger(s.read.g) ? s.read.g : 0,
  in: { post, block: s.block, at: s.at, n: s.n },
});

/**
 * Read every row of the post.
 *
 * @param {{tag: string, text: string, bold?: true}[]} blocks the post's `normaliseBody`
 * @param {object[]} rows the post's map rows
 * @param {string} [post] the post's slug, written into each record's `in`
 * @returns {{records: object[], refused: {id: string, reason: "missing"|"ambiguous"|"invalid"|"changed"}[]}}
 *   `refused` names each row its heading was not found for (`missing`), was
 *   found more than once for (`ambiguous`), whose reads are not as the row's
 *   shape allows (`invalid`, none read), whose blocks no longer count as it
 *   states (`changed`, none read), or one of whose values is not of its kind's
 *   shape (`changed`, the others read).
 */
export function extractCreatures(blocks, rows, post = "") {
  const records = [];
  const refused = [];
  for (const row of rows ?? []) {
    if (isSkipRow(row)) continue;
    let scope = blocks;
    let name = null;
    if (!isRuleRow(row)) {
      const section = findBoldSection(blocks, row.head ?? {}, row.end ?? {});
      if (section.error) {
        refused.push({ id: row.id, reason: section.error });
        continue;
      }
      scope = section.blocks;
      name = scope[0];
    }
    const { problems, spans } = readSpans(scope, row);
    if (problems.length) {
      refused.push({ id: row.id, reason: "invalid" });
      continue;
    }
    if (!countsHold(scope, row)) {
      refused.push({ id: row.id, reason: "changed" });
      continue;
    }
    if (name && !isGroupRow(row)) records.push({ source: PD_SOURCE, entry: row.id, field: "name", as: "words", value: name.text, group: 0, in: { post, block: 0, at: 0, n: tokensOf(name.text).length } });
    for (const s of spans) if (!s.miss) records.push(recordOf(row, post, s));
    if (spans.some((s) => s.miss)) refused.push({ id: row.id, reason: "changed" });
  }
  return { records, refused };
}
