/**
 * Reading a post's mapped rows out of its normalised body. A section row
 * addresses one section, `{id, head: {key, nth?}, end?: {blocks}, digest, lines}`
 * (and may carry the references `doc`, `sibling`, `base` and `listFrom`): the heading by `printKey`,
 * the end the row states, the digest the section had when the row was written,
 * and the lines of the section by block ordinal (the heading is block 0). A row
 * whose section is gone, is ambiguous or no longer digests to the row's is
 * refused alone, and the post's other rows still read. A reference row,
 * `{id, doc?, sibling?, sameAs, omit?}`, addresses no section: it says that an
 * entry takes what another's records hold, with the fields it leaves out, and
 * is carried to the compiled map for the transform to read.
 *
 * A line is `{block, label, reads}`. `label` is the line's type (`terms.mjs`
 * `LINES`: the label it opens with, or `build` and `newPower` for a line with
 * none). The line's body splits into clauses at the printed separators its
 * type names, counted from 0, and a read is `{c, as, at?, n?, f?}`: in clause
 * `c`, the next span of the kind `as` (`terms.mjs` `KINDS`), landing in the
 * field `f` (the line's label where that is a field). Reads are in reading
 * order and start where the one before ended, past the connectors of the line
 * type; `at` states a start that is not that, as the token offset inside the
 * clause, and only where nothing closed stands before it in the clause. A
 * closed kind's extent is the vocabulary's longest match and is never stated;
 * an open kind states its length `n`, or runs to the clause's end. `as: "skip"`
 * is a structural phrase nobody reads, and yields no record. Every token of a
 * clause is in a read or is a connector of the line type, and every block of
 * the section is a line: `rowProblems` says where that fails, and a row that
 * fails it is refused.
 *
 * A record is `{source, entry, field, as, value, group, open?, in}` and holds
 * what the page prints at a read, as the normalised body has it (quotes and
 * dashes in their ASCII form): the staging record of one field of one entry.
 * `group` is the clause's ordinal, so reads of one clause share it; `open` is
 * set on a read of an open kind: its words are the post's, and a transform that
 * cannot bind one (a requirement or a key attribute the class data cannot hold)
 * leaves the field blank, reports it and keeps the read's words as printed. `in` is `{post, block, at, n}`, the block
 * counted from the heading and `at` and `n` in the block's tokens.
 */
import { findSection, sectionDigest, sha256Hex } from "./body.mjs";
import { ARB_SOURCE } from "./posts.mjs";
import { tokensOf, spanText, foldSpan } from "./tokens.mjs";
import { FIELDS, FIELD_ADJACENT, FIELD_KINDS, KINDS, LINES, STRUCTURE, isConnector, isOpenKind, matchKind } from "./terms.mjs";

/** The version of the reading: raised whenever a change to the reader or the record shape makes held records stale. */
export const READER_VERSION = 4;

/**
 * The digest of a post's map rows and the reader's version, held beside what
 * was read from them: a module update that changes a post's rows or the way
 * they are read changes it, and the post reads as needing a fetch again.
 *
 * @param {object[]} rows a post's map rows
 * @returns {string} 64 hex digits
 */
export const mapDigest = (rows) => sha256Hex(JSON.stringify({ reader: READER_VERSION, rows: rows ?? [] }));

/** Whether a row is a reference row: it names no section. */
export const isReferenceRow = (row) => row?.sameAs !== undefined;

/**
 * A line's body as clauses: `{from, to}` token ranges (`to` exclusive) split at
 * the separators the line's type names, brackets nesting unless the type counts
 * separators inside them too.
 *
 * @param {string} label a key of `LINES`
 * @param {{text: string}[]} tokens the block's tokens
 * @param {number} start first token of the body (past the label)
 * @returns {{from: number, to: number}[]}
 */
export function clausesOf(label, tokens, start) {
  const { split } = LINES[label];
  const out = [];
  let from = start;
  let depth = 0;
  for (let i = start; i < tokens.length && split; i++) {
    const mark = tokens[i].text;
    if (!split.deep) {
      if (mark === "(") depth++;
      else if (mark === ")" && depth > 0) depth--;
    }
    if (split.marks.includes(mark) && (split.deep || depth === 0) && !(split.once && out.length)) {
      out.push({ from, to: i });
      from = i + 1;
    }
  }
  out.push({ from, to: tokens.length });
  return out;
}

/**
 * The closed kind of a line type that matches where an open read would start,
 * or null: an open read never takes in the words a closed read of its own line
 * would have read, so a read left out cannot be absorbed by the open one after
 * it.
 */
function standsAt(spec, label, kind, text, tokens, pos, end) {
  const kinds = new Set(["skip", ...spec.fields.flatMap((f) => FIELD_KINDS[f])]);
  for (const k of kinds) {
    if (k === kind || isOpenKind(k) || !matchKind(k, text, tokens, pos, end, label)) continue;
    // A spell kind stands only before its structural phrase: the same word opens a power's name too.
    if (k === "spellKind" && !matchKind("skip", text, tokens, pos + 1, end, label) && !matchKind("ceremony", text, tokens, pos + 1, end, label)) continue;
    return k;
  }
  return null;
}

/** The phrase a skip's span matches, as `STRUCTURE` names it. */
const phraseOf = (tokens, pos, n) => STRUCTURE.get(foldSpan(tokens, pos, n)) ?? "";

/**
 * Read one line against its block: where each read starts and how long it is,
 * and what is wrong with the line.
 *
 * @param {{tag: string, text: string}} block
 * @param {object} line
 * @returns {{problems: string[], spans: {field: string|null, as: string, pos: number, n: number, c: number}[], tokens: object[]}}
 */
function readLine(block, line) {
  const problems = [];
  const spans = [];
  const spec = LINES[line.label];
  const tokens = tokensOf(block.text);
  if (!spec) return { problems: [`names the label ${JSON.stringify(line.label)}`], spans, tokens };
  let start = 0;
  if (spec.forms.length || spec.tails.length) {
    const colon = tokens.findIndex((t) => t.text === ":");
    const opening = colon < 1 ? "" : foldSpan(tokens, 0, colon);
    if (!opening || !(spec.forms.includes(opening) || spec.tails.some((t) => opening.length > t.length && opening.endsWith(t)))) return { problems: ["opens with no label of its type"], spans, tokens };
    start = colon + 1;
  }
  const clauses = clausesOf(line.label, tokens, start);
  const items = Array.isArray(line.reads) ? line.reads : [];
  const byClause = clauses.map(() => []);
  let lastClause = 0;
  items.forEach((item, i) => {
    if (!Number.isInteger(item?.c) || item.c < 0 || item.c >= clauses.length) problems.push(`read ${i} names clause ${item?.c}, which the line lacks`);
    else if (item.c < lastClause) problems.push(`read ${i} is not in reading order`);
    else {
      lastClause = item.c;
      byClause[item.c].push({ item, i });
    }
  });
  const stray = (from, to, where) => {
    for (let t = from; t < to; t++) if (!isConnector(line.label, tokens, t)) problems.push(`${where}: token ${t} is read by nothing and is no connector`);
  };
  clauses.forEach((clause, c) => {
    let cursor = clause.from;
    const list = byClause[c];
    list.forEach(({ item, i }, k) => {
      const where = `clause ${c} read ${i}`;
      const before = k ? list[k - 1].item : null;
      let pos = cursor;
      if (item.at != null) {
        pos = clause.from + item.at;
        if (!Number.isInteger(item.at) || item.at < 0 || pos < cursor || pos >= clause.to) return problems.push(`${where} starts outside what is left of the clause`);
        if (before && !isOpenKind(before.as)) problems.push(`${where} states a position after a closed read`);
      } else {
        while (pos < clause.to && isConnector(line.label, tokens, pos)) pos++;
      }
      if (pos >= clause.to) return problems.push(`${where} has nothing left to read in its clause`);
      stray(cursor, pos, where);
      if (before && before.as === item.as && isOpenKind(item.as) && pos === cursor) problems.push(`${where} touches the read before it, both ${item.as}`);
      const field = item.as === "skip" ? null : (item.f ?? (FIELDS.includes(line.label) ? line.label : null));
      if (!KINDS.includes(item.as)) return problems.push(`${where} is of the unknown kind ${JSON.stringify(item.as)}`);
      if (item.as !== "skip") {
        if (field == null || !FIELDS.includes(field)) return problems.push(`${where} lands in no field`);
        if (!spec.fields.includes(field)) return problems.push(`${where} lands in a field its line does not hold`);
        if (!FIELD_KINDS[field].includes(item.as)) return problems.push(`${where} is a kind its field does not hold`);
      }
      let n;
      if (isOpenKind(item.as)) {
        const closed = item.as === "qualifier" ? null : standsAt(spec, line.label, item.as, block.text, tokens, pos, clause.to);
        if (closed) problems.push(`${where} starts where a ${closed} of its line stands`);
        if (item.n != null) {
          n = item.n;
          if (!Number.isInteger(n) || n < 1 || pos + n > clause.to) return problems.push(`${where} is longer than what is left of its clause`);
        } else {
          let end = clause.to;
          while (end > pos && isConnector(line.label, tokens, end - 1)) end--;
          n = end - pos;
          if (k < list.length - 1) problems.push(`${where} is open, runs to the clause's end and has a read after it`);
          if (n < 1) return problems.push(`${where} has nothing left to read in its clause`);
        }
      } else {
        if (item.n != null) problems.push(`${where} states a length for a closed kind`);
        n = matchKind(item.as, block.text, tokens, pos, clause.to, line.label);
        if (!n) return problems.push(`${where} at token ${pos} is no ${item.as} of its vocabulary`);
      }
      spans.push({ field, as: item.as, pos, n, c, phrase: item.as === "skip" ? phraseOf(tokens, pos, n) : "" });
      cursor = pos + n;
    });
    stray(cursor, clause.to, `clause ${c}`);
  });
  problems.push(...bindingProblems(line.label, spans));
  return { problems, spans, tokens };
}

/**
 * What is wrong with the way a line's reads stand to one another: a figure not
 * beside the structural phrase that says what it counts, a qualifier apart from
 * its power, a level read apart from the thing gained at it.
 */
function bindingProblems(label, spans) {
  const out = [];
  spans.forEach((s, i) => {
    if (s.as === "qualifier" && !(spans[i - 1]?.c === s.c && ["power", "spell"].includes(spans[i - 1].as))) out.push("a qualifier does not follow the power or spell it qualifies");
    // A line labelled for the figure itself (`XP to 2nd Level:`) names what it counts in its label.
    const bind = s.field && s.field !== label ? FIELD_ADJACENT[s.field] : null;
    if (!bind) return;
    const near = bind.after ? spans[i + 1] : spans[i - 1];
    const want = [].concat(bind.after ?? bind.before);
    if (!near || near.as !== "skip" || near.c !== s.c || !want.includes(near.phrase)) out.push(`a read of ${s.field} is not ${bind.after ? "followed" : "preceded"} by its structural phrase`);
  });
  if (label === "additionalClassPowers" || label === "advance") {
    const clauses = new Set(spans.map((s) => s.c));
    for (const c of clauses) {
      const here = spans.filter((s) => s.c === c && s.as !== "skip" && s.field !== "lead" && s.field !== "subject");
      if (!here.length) continue;
      const level = here.some((s) => s.as === "level");
      const gained = here.some((s) => s.field === "foundation" || (s.field === "additionalClassPowers" && (s.as === "power" || s.as === "choice" || s.as === "spellKind")));
      if (!level || !gained) out.push(`clause ${c} does not hold a level and a thing gained together`);
    }
  }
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
    for (const p of readLine(blocks[line.block], line).problems) out.push(`block ${line.block}: ${p}`);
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
    const { spans, tokens } = readLine(block, line);
    for (const s of spans) {
      if (s.as === "skip") continue;
      records.push({
        source: ARB_SOURCE,
        entry: row.id,
        field: s.field,
        as: s.as,
        value: spanText(block.text, tokens, s.pos, s.n),
        group: s.c,
        ...(isOpenKind(s.as) ? { open: true } : {}),
        in: { post, block: line.block, at: s.pos, n: s.n },
      });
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
 *   (`invalid`). A reference row yields no records and is not refused.
 */
export function extractPost(blocks, rows, post = "") {
  const records = [];
  const refused = [];
  for (const row of rows ?? []) {
    if (isReferenceRow(row)) continue;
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
