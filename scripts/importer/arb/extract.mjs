/**
 * Reading a post's mapped rows out of its normalised body. A row addresses one
 * section, `{id, head: {key, nth?}, end?: {blocks}, digest, lines}`: the
 * heading by `printKey`, the end the row states, the digest the section had
 * when the row was written, and the lines of the section by block ordinal
 * (the heading is block 0). A row whose section is gone, is ambiguous or no
 * longer digests to the row's is refused alone, and the post's other rows
 * still read.
 *
 * A line is `{block, label, reads, skips?}`. `label` is the line's type
 * (`terms.mjs` `LABELS`: the label it opens with, or `build` and `newPower`
 * for a line with none). A read is `{at, n, as, f?, g?}`: the `n` tokens from
 * ordinal `at` (`tokens.mjs`), of the kind `as` (`terms.mjs` `KINDS`), landing
 * in the field `f` (the line's label where it is one), with `g` the ordinal of
 * the clause or list item it belongs to. A skip is `{at, n}`, a structural
 * phrase nobody reads. Every token of a line is in its label, a read, a skip
 * or a connector, and every block of the section is a line: `rowProblems` says
 * where that fails, and a row that fails it is refused.
 *
 * A record is `{source, entry, field, as, value, group?, in}` and holds what
 * the page prints at a read, as printed: the staging record of one field of
 * one entry. `in` is `{post, block, at, n}`, the block counted from the
 * heading.
 */
import { findSection, sectionDigest, sha256Hex } from "./body.mjs";
import { ARB_SOURCE } from "./posts.mjs";
import { tokensOf, spanText, foldSpan } from "./tokens.mjs";
import { CONNECTOR_MARKS, CONNECTOR_WORDS, FIELDS, KINDS, LABELS, LINE_KINDS, STRUCTURE, kindProblem } from "./terms.mjs";

/**
 * The digest of a post's map rows, held beside what was read from them: a
 * module update that changes a post's rows changes it, and the post reads as
 * needing a fetch again.
 *
 * @param {object[]} rows a post's map rows
 * @returns {string} 64 hex digits
 */
export const mapDigest = (rows) => sha256Hex(JSON.stringify(rows ?? []));

/** The field a read lands in: its own, else its line's label where that is a field. */
const fieldOf = (line, read) => read.f ?? (FIELDS.includes(line.label) ? line.label : null);

/** Whether a token carries nothing between reads: punctuation, or a generic word. */
const isConnector = (tokens, i) => CONNECTOR_MARKS.has(tokens[i].text) || CONNECTOR_WORDS.has(foldSpan(tokens, i, 1));

/** Whether a span is a whole count of tokens of a block of `size` tokens. */
const inside = (p, size) => Number.isInteger(p?.at) && Number.isInteger(p?.n) && p.at >= 0 && p.n >= 1 && p.at + p.n <= size;

/**
 * What is wrong with one line against the block it maps, as messages.
 *
 * @param {{tag: string, text: string}} block
 * @param {object} line
 * @returns {string[]}
 */
function lineProblems(block, line) {
  const out = [];
  const forms = LABELS[line.label];
  if (!forms) return [`names the label ${JSON.stringify(line.label)}`];
  const tokens = tokensOf(block.text);
  const covered = new Array(tokens.length).fill(false);
  const cover = (at, n, what) => {
    for (let i = at; i < at + n; i++) {
      if (covered[i]) out.push(`${what} at token ${at} overlaps another`);
      covered[i] = true;
    }
  };
  if (forms.length) {
    const colon = tokens.findIndex((t) => t.text === ":");
    if (colon < 1 || !forms.includes(foldSpan(tokens, 0, colon))) out.push("opens with no label of its type");
    else cover(0, colon, "the label");
  }
  let end = 0;
  (line.reads ?? []).forEach((read, i) => {
    const where = `read ${i}`;
    if (!inside(read, tokens.length)) {
      out.push(`${where} is outside the block`);
      return;
    }
    if (read.at < end) out.push(`${where} is not after the read before it`);
    end = read.at + read.n;
    if (!KINDS.includes(read.as) || !LINE_KINDS[line.label].includes(read.as)) out.push(`${where} is of a kind its line does not hold`);
    else {
      const bad = kindProblem(read.as, block.text, tokens, read.at, read.n);
      if (bad) out.push(`${where} at token ${read.at} ${bad}`);
    }
    if (read.f != null && !FIELDS.includes(read.f)) out.push(`${where} names the field ${JSON.stringify(read.f)}`);
    if (fieldOf(line, read) == null) out.push(`${where} lands in no field`);
    if (read.g != null && !(Number.isInteger(read.g) && read.g >= 0)) out.push(`${where} has a group that is no ordinal`);
    cover(read.at, read.n, where);
  });
  (line.skips ?? []).forEach((skip, i) => {
    const where = `skip ${i}`;
    if (!inside(skip, tokens.length)) {
      out.push(`${where} is outside the block`);
      return;
    }
    if (!STRUCTURE.has(foldSpan(tokens, skip.at, skip.n))) out.push(`${where} at token ${skip.at} is no structural phrase`);
    cover(skip.at, skip.n, where);
  });
  tokens.forEach((t, i) => {
    if (!covered[i] && !isConnector(tokens, i)) out.push(`token ${i} is read by nothing and is no connector`);
  });
  return out;
}

/**
 * What is wrong with a row against its section: a block with no line, a line
 * out of order or for a block the section lacks, and each line's own problems.
 * An empty list is a row that reads as it says.
 *
 * @param {{tag: string, text: string}[]} blocks a section's blocks, the heading first
 * @param {object} row
 * @returns {string[]}
 */
export function rowProblems(blocks, row) {
  const out = [];
  const lines = row.lines ?? [];
  let last = -1;
  for (const line of lines) {
    if (!Number.isInteger(line.block) || line.block <= last || line.block >= blocks.length) {
      out.push(`a line names block ${line.block}, which is out of order or outside the section`);
      continue;
    }
    last = line.block;
    for (const p of lineProblems(blocks[line.block], line)) out.push(`block ${line.block}: ${p}`);
  }
  if (lines.length !== blocks.length) out.push(`${lines.length} line(s) for ${blocks.length} block(s): every block of a section is a line`);
  return out;
}

/**
 * The records a verified section yields, one per read of every line, in
 * reading order.
 *
 * @param {{blocks: {tag: string, text: string}[]}} section `findSection`'s answer
 * @param {object} row
 * @param {string} post the post's slug
 * @returns {object[]}
 */
export function readSection(section, row, post = "") {
  const records = [];
  for (const line of row.lines ?? []) {
    const block = section.blocks[line.block];
    const tokens = tokensOf(block.text);
    for (const read of line.reads ?? []) {
      const record = {
        source: ARB_SOURCE,
        entry: row.id,
        field: fieldOf(line, read),
        as: read.as,
        value: spanText(block.text, tokens, read.at, read.n),
      };
      if (read.g != null) record.group = read.g;
      records.push({ ...record, in: { post, block: line.block, at: read.at, n: read.n } });
    }
  }
  return records;
}

/**
 * Read every row of a post.
 *
 * @param {{tag: string, text: string}[]} blocks the post's `normaliseBody`
 * @param {object[]} rows the post's map rows
 * @param {string} [post] the post's slug, written into each record's `in`
 * @returns {{records: object[], refused: {id: string, reason: "missing"|"ambiguous"|"changed"|"invalid"}[]}}
 *   `refused` names each row that was not read and why: its heading was not
 *   found (`missing`), is one of several (`ambiguous`), its section's digest
 *   is not the row's (`changed`), or its lines do not read as the row says
 *   (`invalid`)
 */
export function extractPost(blocks, rows, post = "") {
  const records = [];
  const refused = [];
  for (const row of rows ?? []) {
    const section = findSection(blocks, row.head ?? {}, row.end ?? {});
    if (section.error) {
      refused.push({ id: row.id, reason: section.error });
    } else if (sectionDigest(section.blocks) !== row.digest) {
      refused.push({ id: row.id, reason: "changed" });
    } else if (rowProblems(section.blocks, row).length) {
      refused.push({ id: row.id, reason: "invalid" });
    } else {
      records.push(...readSection(section, row, post));
    }
  }
  return { records, refused };
}
