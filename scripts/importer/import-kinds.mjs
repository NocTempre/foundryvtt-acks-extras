/**
 * The pure half of the import kind declaration: which kind owns a cookbook
 * claim, and which run makes it. Pure, so it runs
 * without Foundry; `importing/rebuild.mjs` declares the kinds (`IMPORT_KINDS`) and
 * supplies the live reads each kind's `owns`, `book` and `books` close over.
 *
 * A kind is one family of imported documents and the run that makes it:
 *
 *  - `key`       the kind's name; the entry picker's source key where it has one
 *  - `owns`      `(claim) => boolean`: whether the kind owns that cookbook claim
 *  - `book`      `(claim) => string|null`: the book the claim is read from
 *  - `books`     `() => string[]`, optional: the books the kind holds claims
 *                from; read off `entries` and `book` when the kind omits it
 *  - `entries`   `() => [claim, entry][]`: the claims the kind can name
 *  - `make`      `{run, takes, whole?}`: the importer run that re-creates the
 *                kind. `takes` lists how a narrowed call names its work (`only`,
 *                `ids`, `books`); `whole` is the unnarrowed run where it is not
 *                `run`
 *  - `shelves`   the shelves the kind's documents file on
 *  - `chain`     the key of the import chain step that runs the kind
 *  - `own`       the kind's claims are a book's own rows, not content rows
 */

/**
 * A claim and its dot-ancestors that could name an entry, longest first: a row
 * filed beneath its entry (`<entry>.<row>`) is found under the entry's id. A
 * single segment names no entry.
 * @param {string} claim
 * @returns {string[]}
 */
export function ancestorsOf(claim) {
  const parts = String(claim ?? "").split(".");
  const out = [];
  for (let n = parts.length; n >= 2; n--) out.push(parts.slice(0, n).join("."));
  return out;
}

/** The cookbook id of the generator a book's per-step blocks are gathered into. */
export const groupId = (bookId, key) => `${bookId}.group.${key}`;

/** The book a `groupId` names, or null for any other id. */
export function groupBookOf(id) {
  const m = /^(.+)\.group\.[^.]+$/.exec(String(id ?? ""));
  return m ? m[1] : null;
}

/**
 * Every kind that owns a claim. A sound declaration answers at most one; the
 * count is the check, so a first match never hides an overlap.
 * @param {object[]} kinds the kind declaration
 * @param {string} claim a cookbook id
 * @returns {object[]}
 */
export const ownersOf = (kinds, claim) => kinds.filter((kind) => kind.owns(claim));

/**
 * The one kind that owns a claim, or null where none does. Two owners are a
 * declaration bug and throw.
 * @param {object[]} kinds the kind declaration
 * @param {string} claim a cookbook id
 * @returns {object|null}
 */
export function kindOf(kinds, claim) {
  const owners = ownersOf(kinds, claim);
  if (owners.length > 1) throw new Error(`import kinds: "${claim}" is owned by ${owners.map((kind) => kind.key).join(", ")}`);
  return owners[0] ?? null;
}

/** The books a kind holds claims from: its own `books`, else those its entries' claims are read from. */
export const booksOfKind = (kind) =>
  kind.books ? kind.books() : [...new Set(kind.entries().map(([claim]) => kind.book(claim)).filter(Boolean))];
