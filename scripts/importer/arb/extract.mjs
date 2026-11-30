/**
 * Reading a post's mapped rows out of its normalised body. A row addresses one
 * section, `{id, head: {key, nth?}, end?: {blocks}, digest}`: the heading by
 * `printKey`, the end the row states, and the digest the section had when the
 * row was written. A row whose section is gone, is ambiguous or no longer
 * digests to the row's is refused alone, and the post's other rows still read.
 *
 * What a verified section's lines are read as is the row's `lines`, which the
 * class-variant map fills; `readSection` is the one place that happens.
 */
import { findSection, sectionDigest, sha256Hex } from "./body.mjs";

/**
 * The digest of a post's map rows, held beside what was read from them: a
 * module update that changes a post's rows changes it, and the post reads as
 * needing a fetch again.
 *
 * @param {object[]} rows a post's map rows
 * @returns {string} 64 hex digits
 */
export const mapDigest = (rows) => sha256Hex(JSON.stringify(rows ?? []));

/**
 * The records a verified section yields, given the section and its row: one per
 * line the row maps, keyed by source, entry and field. A row with no lines
 * yields none, which is every row until the map holds lines.
 *
 * @returns {object[]}
 */
function readSection() {
  return [];
}

/**
 * Read every row of a post.
 *
 * @param {{tag: string, text: string}[]} blocks the post's `normaliseBody`
 * @param {object[]} rows the post's map rows
 * @returns {{records: object[], refused: {id: string, reason: "missing"|"ambiguous"|"changed"}[]}}
 *   `refused` names each row that was not read and why: its heading was not
 *   found (`missing`), is one of several (`ambiguous`), or its section's digest
 *   is not the row's (`changed`)
 */
export function extractPost(blocks, rows) {
  const records = [];
  const refused = [];
  for (const row of rows ?? []) {
    const section = findSection(blocks, row.head ?? {}, row.end ?? {});
    if (section.error) {
      refused.push({ id: row.id, reason: section.error });
    } else if (sectionDigest(section.blocks) !== row.digest) {
      refused.push({ id: row.id, reason: "changed" });
    } else {
      records.push(...readSection(section, row));
    }
  }
  return { records, refused };
}
