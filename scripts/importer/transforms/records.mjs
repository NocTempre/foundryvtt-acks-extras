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
