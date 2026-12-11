/**
 * The ability press: the source adapter for every ability. It reads the seat's
 * open book as `readForImport` does and returns staging records in memory,
 * `{source, entry, field, value, in}`, which `transforms/ability-effects.mjs`
 * reads and nothing else does.
 *
 * An ability whose effect specs are all declarations (`effects-origin.mjs`
 * `declaresOnly`) is pressed from a view of its entry with its `effects`
 * extraction left out, so the executor scans the page as it does for an entry
 * that has none; the declarations are not read here, the transform adds them
 * after the scanned rows. Any other ability is pressed as the cookbook holds it.
 * Where the read yields no `effects` of its own, the press adds an `effects`
 * record: the view's specs materialized over no text, which reads no page.
 */
import { declaresOnly } from "./effects-origin.mjs";
import { materializeEffects } from "./executor.mjs";
import { cookbookEntry, bookOf } from "./importing/state.mjs";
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
  if (reason || !found || records.some((r) => r.field === "effects" && r.value != null)) return { records, reason };
  const rows = materializeEffects((entry ?? found.entry).fields?.effects?.specs, []);
  if (!rows.length) return { records, reason };
  return { records: [...records, { source: bookOf(found), entry: id, field: "effects", value: rows, in: { book: null, page: null } }], reason };
}
