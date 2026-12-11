/**
 * Staging records, read back as the node a binder takes. A press adapter
 * (`entry-press.mjs`, `ability-press.mjs`) puts records `{source, entry, field,
 * value, in}`; every transform that wants a binder's node shape folds one
 * entry's records through `nodeOfRecords`. It reads records only.
 */

/**
 * The executed node a row's records stand for, in the shape the binders read
 * (`{book, page, fields}`).
 * @param {{entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[]} records
 * @param {string} id
 * @returns {{book: string|null, page: number|null, fields: object}}
 */
export function nodeOfRecords(records, id) {
  const mine = (records ?? []).filter((r) => r.entry === id);
  return { book: mine[0]?.in?.book ?? null, page: mine[0]?.in?.page ?? null, fields: Object.fromEntries(mine.map((r) => [r.field, r.value])) };
}

/**
 * The node one entry's press stands for: `nodeOfRecords` with `ok` (the page was
 * read whole) and `misses` (how many locators of a partial read found nothing).
 * Null unless `reason` is null, or `reason` is `partial` and `partial` was asked,
 * so a transform that returns this holds no node for a book that is closed, a
 * picture with no PDF or a page that no longer matches.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id
 * @param {{partial?: boolean}} [options] `partial` takes a partial read's node
 * @returns {{book: string|null, page: number|null, fields: object, ok: boolean, misses: number}|null}
 */
export function nodeOfPress({ records, reason, misses }, id, { partial = false } = {}) {
  if (reason !== null && !(partial && reason === "partial")) return null;
  return { ...nodeOfRecords(records, id), ok: reason === null, misses };
}
