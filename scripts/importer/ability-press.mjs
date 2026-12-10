/**
 * The ability press: the source adapter for the abilities whose effect specs
 * are all declarations (`effects-origin.mjs` `declaresOnly`). It reads the
 * seat's open book as `readForImport` does and returns staging records in
 * memory, `{source, entry, field, value, in}`, which
 * `transforms/ability-effects.mjs` reads and nothing else does.
 *
 * The press prepares the entry's view, with its `effects` extraction left out,
 * so the executor scans the page as it does for an entry that has none, and
 * `entry-press.mjs` `pressEntry` reads it. The declarations are not read: the
 * transform adds them after the scanned rows.
 */
import { declaresOnly } from "./effects-origin.mjs";
import { cookbookEntry } from "./importing/state.mjs";
import { pressEntry } from "./entry-press.mjs";

/**
 * Press one ability off the seat's own book, as `pressEntry` returns it:
 * `records`, and `reason`, null where the page was read, else `book-closed`,
 * `needs-pdf` or `no-match`, with `records` empty then.
 *
 * @param {string} id the ability's cookbook id
 * @param {object} [opts] `executeEntry`'s options
 * @returns {Promise<{records: {source: string, entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[], reason: string|null}>}
 */
export async function pressAbility(id, opts = {}) {
  const found = cookbookEntry(id);
  let entry;
  if (found && declaresOnly(found.entry)) {
    const fields = { ...found.entry.fields };
    delete fields.effects;
    entry = { ...found.entry, fields };
  }
  const { records, reason } = await pressEntry(id, { entry, opts });
  return { records, reason };
}
