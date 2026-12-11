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
 * `unreadAbility` is that record alone, for an ability no page is read for.
 */
import { declaresOnly } from "./effects-origin.mjs";
import { materializeEffects } from "./executor.mjs";
import { cookbookEntry, bookOf } from "./importing/state.mjs";
import { pressEntry } from "./entry-press.mjs";

/** The entry the press reads for `found`: a declares-only entry without its `effects` extraction, else undefined (the entry as held). */
function viewOf(found) {
  if (!found || !declaresOnly(found.entry)) return undefined;
  const fields = { ...found.entry.fields };
  delete fields.effects;
  return { ...found.entry, fields };
}

/** The `effects` record of the specs the view of `found` carries, materialized over no text; empty where no spec yields a row. */
function unreadRecords(found, id, view) {
  const rows = materializeEffects((view ?? found.entry).fields?.effects?.specs, []);
  if (!rows.length) return [];
  return [{ source: bookOf(found), entry: id, field: "effects", value: rows, in: { book: null, page: null } }];
}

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
  const entry = viewOf(found);
  const { records, reason } = await pressEntry(id, { entry, opts });
  if (reason || !found || records.some((r) => r.field === "effects" && r.value != null)) return { records, reason };
  return { records: [...records, ...unreadRecords(found, id, entry)], reason };
}

/**
 * The records of an ability no page is read for, in `pressAbility`'s shape:
 * the one `effects` record its specs materialize over no text, or none where
 * the cookbook holds no such entry or no spec yields a row. Synchronous.
 *
 * @param {string} id the ability's cookbook id
 * @returns {{source: string, entry: string, field: string, value: *, in: {book: null, page: null}}[]}
 */
export function unreadAbility(id) {
  const found = cookbookEntry(id);
  return found ? unreadRecords(found, id, viewOf(found)) : [];
}
