// @ts-check
/**
 * What stands on a page a printed reference names: the cookbook entries read
 * from that page, the one of them the reference's own words name, and the
 * document it was imported as. Two names on the page, or none, answer null: a
 * reference is never given a target by guess.
 */
import { creatureKeys, nameKeys, qualifierKeys } from "../../lib/vocab.mjs";
import { importedAs } from "../../lib/imported-items.mjs";
import { cookbookFamilyOf, data } from "./state.mjs";

/** @typedef {{name?: string, book?: string, pages?: number[]}} PageEntry */
/** @typedef {{entry: string, uuid: string, type: string}} RefTarget `uuid` and `type` are "" while the entry is not imported */

/** The longest name looked for, in words. */
const LONGEST = 6;

/** @typedef {{pages: Map<string, string[]>, names: Map<string, string>, kinds: Map<string, number>}} Pages entry ids by "book page", their shipped names, and how many names bear each qualifier */

/** @type {(Pages & {files: unknown[]}) | null} the entries by page, for the cookbook files it was made from */
let held = null;

/** @returns {Pages} */
function byPage() {
  const files = [...data.books.values(), ...data.content.values()];
  if (held?.files.length === files.length && held.files.every((file, i) => file === files[i])) return held;
  /** @type {Map<string, string[]>} */
  const pages = new Map();
  /** @type {Map<string, string>} */
  const names = new Map();
  /** @type {Map<string, number>} */
  const kinds = new Map();
  for (const file of /** @type {{book?: {id?: string}, entries: Record<string, PageEntry>}[]} */ (files)) {
    for (const [id, entry] of Object.entries(file.entries)) {
      const book = file.book?.id ?? entry.book ?? "";
      names.set(id, entry.name ?? "");
      for (const key of qualifierKeys(entry.name)) kinds.set(key, (kinds.get(key) ?? 0) + 1);
      for (const page of entry.pages ?? []) {
        const key = `${book} ${page}`;
        pages.set(key, [...(pages.get(key) ?? []), id]);
      }
    }
  }
  held = { files, pages, names, kinds };
  return held;
}

/**
 * Every key a run of words answers to as a name, by how many words it takes.
 * @param {string} text
 * @returns {Map<string, number>}
 */
function namesIn(text) {
  const words = text.match(/[\p{L}\d'’-]+/gu) ?? [];
  /** @type {Map<string, number>} */
  const keys = new Map();
  for (let size = 1; size <= LONGEST; size++) {
    for (let at = 0; at + size <= words.length; at++) for (const key of creatureKeys(words.slice(at, at + size).join(" "))) keys.set(key, size);
  }
  return keys;
}

/**
 * The entry a printed reference points at.
 * @param {import("../printed-refs.mjs").PrintedRef} ref
 * @param {string} words what names the thing: the words before the reference, or its table row
 * @returns {RefTarget | null}
 */
export function refTarget({ book, page, last }, words) {
  const { pages, names, kinds } = byPage();
  /** @type {Set<string>} */
  const ids = new Set();
  for (let at = page; at <= last; at++) for (const id of pages.get(`${book} ${at}`) ?? []) ids.add(id);
  if (ids.size === 0) return null;
  const said = namesIn(words);
  const docs = importedAs([...ids], cookbookFamilyOf);
  // "Genie, Jann" is also "a jann"; a qualifier several names bear ("Common") names none of them.
  const keysOf = (/** @type {string | undefined} */ name) => [...nameKeys(name ?? ""), ...[...qualifierKeys(name)].filter((key) => kinds.get(key) === 1)];
  let longest = 0;
  /** @type {RefTarget[]} */
  let named = [];
  for (const entry of ids) {
    const doc = docs.get(entry);
    const size = Math.max(0, ...[names.get(entry), doc?.name].flatMap((name) => keysOf(name).map((key) => said.get(key) ?? 0)));
    if (size === 0 || size < longest) continue;
    if (size > longest) named = [];
    longest = size;
    named.push({ entry, uuid: doc?.uuid ?? "", type: doc?.type ?? "" });
  }
  return named.length === 1 ? (named[0] ?? null) : null;
}
