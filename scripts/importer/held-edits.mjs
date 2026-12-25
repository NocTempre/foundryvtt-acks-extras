/**
 * The edits a repair finds a Judge made to what the import wrote, and the
 * decision that says which of them a write may take. Pure, so it runs without
 * Foundry.
 *
 * A writer that meets a stored value differing from what the import last
 * wrote does not write it; it reports the edit (`heldEdit`) and writes the
 * rest. Only a decision the caller passes in lets the page's value through
 * (`decides`): per edit by its key, or all at once. With no decision every
 * edit is kept.
 */

/** The key an edit is decided by: the document and the field, one per stored value. */
export const editKey = (uuid, path) => `${uuid}#${path}`;

/**
 * What the caller decided for one edit: "take" writes the page's value over
 * the Judge's, "keep" leaves the Judge's standing. A decision is "keep" or
 * "take" for every edit, or `{keep?: Set<key>, take?: Set<key>, all?: "keep"|"take"}`
 * per key with `all` for the rest; none, or a key it does not name, keeps.
 * @param {"keep"|"take"|{keep?: Set<string>, take?: Set<string>, all?: "keep"|"take"}|null|undefined} decision
 * @param {string} key an `editKey`
 * @returns {"keep"|"take"}
 */
export function decides(decision, key) {
  if (decision === "take" || decision === "keep") return decision;
  if (decision?.take?.has?.(key)) return "take";
  if (decision?.keep?.has?.(key)) return "keep";
  return decision?.all === "take" ? "take" : "keep";
}

/**
 * One edit, as a repair reports it to the caller that decides it: the
 * document, the field, the value the document holds, the value the page gives
 * and the page reference. `unstamped` marks a value the import wrote before
 * it recorded what it wrote, so the difference may be the page's own change
 * as readily as the Judge's; it is present only when true.
 * @param {{uuid: string, name?: string, path: string, current: unknown, page: unknown, cite?: string, unstamped?: boolean}} edit
 * @returns {{key: string, uuid: string, name: string, path: string, current: unknown, page: unknown, cite: string,
 *   unstamped?: true}}
 */
export const heldEdit = ({ uuid, name = "", path, current, page, cite = "", unstamped = false }) =>
  ({ key: editKey(uuid, path), uuid, name, path, current, page, cite, ...(unstamped ? { unstamped: true } : {}) });

/**
 * Whether a stored figure still holds what the page gives, for a figure no
 * read stamp covers (a roster, a strength table, a market's demand): a list
 * holds as many rows as the page's, each holding the page's row; an object
 * holds every key the page's sets, as the page sets it; anything else is
 * equal. Keys the stored value carries beyond the page's (a field's defaults,
 * a Judge's extra column) do not count against it.
 * @param {unknown} stored
 * @param {unknown} page
 * @returns {boolean}
 */
export function coversFigure(stored, page) {
  if (Array.isArray(page)) return Array.isArray(stored) && stored.length === page.length && page.every((row, i) => coversFigure(stored[i], row));
  if (page && typeof page === "object") {
    return Boolean(stored) && typeof stored === "object" && Object.keys(page).every((k) => coversFigure(stored[k], page[k]));
  }
  return page === undefined || stored === page;
}

/** Whether a value is one a schema writes for a field nobody filled. */
const isBlank = (/** @type {unknown} */ v) => v === null || v === undefined || v === "" || v === false || (typeof v === "object" && Object.values(v).every(isBlank));

/**
 * Whether a stored figure is the page's with nothing added but the blanks a schema fills a row out with.
 * @param {unknown} stored
 * @param {unknown} page
 * @returns {boolean}
 */
export function asRead(stored, page) {
  if (Array.isArray(page)) return Array.isArray(stored) && stored.length === page.length && page.every((row, i) => asRead(stored[i], row));
  if (!page || typeof page !== "object" || !stored || typeof stored !== "object") return stored === page;
  const read = new Map(Object.entries(page));
  return [...read.keys()].every((k) => k in stored) && Object.entries(stored).every(([k, v]) => (read.has(k) ? asRead(v, read.get(k)) : isBlank(v)));
}

/**
 * Whether two stored values are the same figure, whatever the order their
 * object keys were written in.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export const sameValue = (a, b) => stableJson(a) === stableJson(b);

/**
 * The key a leaf's path takes in a read stamp. A dot in a key would nest when a
 * document update expands it, so each is written `%2E` (and a `%` as `%25`),
 * the way a block digest's key is (`sumKey`).
 * @param {string} path a dotted leaf path
 * @returns {string}
 */
export const readKey = (path) => String(path).replaceAll("%", "%25").replaceAll(".", "%2E");

/** The dotted path a read stamp's key names (`readKey` undone). */
export const readPath = (key) => String(key).replaceAll("%2E", ".").replaceAll("%25", "%");

/**
 * The leaves of a fragment a build merged into a document: every value that is
 * not a plain object (an array is one leaf), at its dotted path, in the shape a
 * read stamp keeps them (`readKey`). A fragment's `unread` list is no leaf.
 * Later fragments win, as they do in the merge.
 * @param {object[]} fragments
 * @returns {Object<string, unknown>}
 */
export function readLeaves(fragments) {
  const out = {};
  const walk = (node, prefix) => {
    for (const [key, value] of Object.entries(node ?? {})) {
      if (!prefix && key === "unread") continue;
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object" && !Array.isArray(value)) walk(value, path);
      else out[readKey(path)] = structuredClone(value);
    }
  };
  for (const fragment of fragments ?? []) walk(fragment, "");
  return out;
}

/**
 * What a repair may do with a pregenerated character it left on its first
 * pass: `restore` keeps the character in hand under a new id, as a document of
 * its own, and imports the book's again under the cookbook id; `rewrite`
 * writes the book over it in place under the decision; `leave` does nothing.
 */
export const PREGEN_ANSWERS = Object.freeze(["restore", "leave", "rewrite"]);

/**
 * The answer a decision gives for the pregenerated character `uuid`: the one
 * its `pregens` map names, else `leave`. A decision given as a word ("keep",
 * "take") names none, so it leaves every one.
 * @param {unknown} decision as `decides` takes it, optionally carrying `pregens: Map<uuid, answer>`
 * @param {string} uuid
 * @returns {"restore"|"leave"|"rewrite"}
 */
export function pregenAnswer(decision, uuid) {
  const answer = decision?.pregens?.get?.(uuid);
  return PREGEN_ANSWERS.includes(answer) ? answer : "leave";
}

/** JSON with every object's keys in sorted order and undefined members dropped, so equal data writes equal text. */
const stableJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
};

/**
 * The play stamp of a pregenerated character: a checksum (`blockSum`) over
 * what play can change on it — its name, its `system` (the biography included)
 * and each embedded item's name, type and `system`, the items in name-then-type
 * order. Ids, `_stats`, ownership, sort, folder, flags and effects are left
 * out, so the stamp moves only when one of those fields does. The import
 * records it after its last write; a stamp that differs on a repair means the
 * character was played or edited since.
 * @param {{name?: string, system?: object, items?: {name?: string, type?: string, system?: object}[]}} data
 *   the actor's stored data (`toObject()`)
 * @returns {string}
 */
export function playStamp(data) {
  const items = (data?.items ?? [])
    .map((i) => ({ name: i?.name ?? "", type: i?.type ?? "", system: i?.system ?? {} }))
    .map((i) => ({ ...i, order: `${i.name}\u{1}${i.type}\u{1}${stableJson(i.system)}` }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .map(({ order: _order, ...i }) => i);
  return blockSum(stableJson({ name: data?.name ?? "", system: data?.system ?? {}, items }));
}

/**
 * Whether a library actor has changed since its import, as a merged repair's
 * first pass judges it before writing: its play stamp (`playStamp`) moved, or
 * it holds an edit of the Judge's other than its name or picture. An actor with
 * no stamp (imported before the import recorded one) is judged by its edits
 * alone, and is marked `unstamped`.
 * @param {{stamp?: string, data: object, edits: {path: string}[]}} actor `stamp` the recorded
 *   play stamp, `data` the actor's stored data (`toObject()`), `edits` the edits its reset
 *   would hold (`decidedPolicy` under "keep", name and picture included)
 * @returns {{changed: boolean, moved: boolean, unstamped: boolean, edits: number}} `edits` counts
 *   the edits other than name and picture
 */
export function actorChange({ stamp, data, edits }) {
  const held = (edits ?? []).filter((e) => e.path !== "name" && e.path !== "img").length;
  const moved = Boolean(stamp) && stamp !== playStamp(data);
  return { changed: moved || held > 0, moved, unstamped: !stamp, edits: held };
}

/**
 * What a repair offers by default for a pregenerated character (`PREGEN_ANSWERS`),
 * and why: `restore` when its play stamp (`playStamp`) moved since the import
 * recorded it, or when the import recorded none; `leave` when it still matches.
 * @param {{changed: boolean, unstamped?: boolean}} pregen as a repair lists it
 * @returns {"restore"|"leave"}
 */
export const pregenDefault = (pregen) => (pregen?.changed === false ? "leave" : "restore");

/**
 * A short checksum of a written text block (FNV-1a, 32 bits, hex): the read
 * stamp a block write records, so a later write can tell a Judge's edit inside
 * the block from the block as the import wrote it.
 * @param {string} text
 * @returns {string}
 */
export function blockSum(text) {
  let h = 0x81_1C_9D_C5;
  for (const ch of String(text ?? "")) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01_00_01_93) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
