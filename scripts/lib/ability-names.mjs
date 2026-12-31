// @ts-check
/* global console */
/**
 * A printed proficiency or power name, resolved to the definition it means:
 * what the importer binds a stat block with and what play gives a hireling.
 */
import { MODULE_ID } from "./constants.mjs";
import { printKey } from "./printed-words.mjs";
import { slug } from "./vocab.mjs";

/** @typedef {{id: string, ambiguous: boolean, ranked: boolean}} Guess  A definition picked for a name, and how. */

/** Name collisions already reported this session, so a bulk run says each once. */
const warnedAmbiguous = new Set();

/**
 * Resolve an item name to a definition id. Tries the name as printed, then
 * again with a trailing throw value ("<name> N+") stripped, which is how a
 * stat block writes a proficiency. Each is tried as spelled, then by its
 * `printKey`, which finds a definition that withholds its printed name.
 * @param {unknown} index `Map<string, string[]>`, ids by folded name
 * @param {unknown} name
 * @param {unknown} present `{has(id)}`, the definitions the world holds
 * @returns {Guess | null}
 */
export function idForName(index, name, present) {
  const held = /** @type {Map<string, string[]>} */ (index);
  const printedAs = typeof name === "string" ? name : "";
  const named = (/** @type {string} */ printed) => held.get(slug(printed)) ?? held.get(`#${printKey(printed)}`);
  let ids = named(printedAs);
  if (!ids) {
    const thrown = printedAs.trimEnd().replace(/\+$/u, "").trimEnd();
    const bare = thrown.replace(/\d+$/u, "").trimEnd();
    ids = bare && bare !== thrown ? named(bare) : undefined;
  }
  if (!ids?.length) return null;
  return preferredId(ids, /** @type {{has: (id: string) => boolean}} */ (present));
}

/** Category prefixes in preference order for same-name candidates: a proficiency beats a same-named class power. */
const CATEGORY_RANK = ["def.prof.", "def.skill.", "def.power.", "def.drawback."];

/** @type {(id: string) => number} */
const categoryRank = (id) => {
  const i = CATEGORY_RANK.findIndex((p) => id.startsWith(p));
  return i === -1 ? CATEGORY_RANK.length : i;
};

/**
 * The id whose category ranks first.
 * @type {(ids: unknown) => string | undefined}
 */
export const byCategory = (ids) => [.../** @type {string[]} */ (ids)].sort((a, b) => categoryRank(a) - categoryRank(b))[0];

/**
 * Picks one id among same-named definitions. A candidate present in the world
 * wins outright; only when that leaves the choice open does the category
 * ranking apply. `ranked` reports a pick the ranking settled; `ambiguous`
 * reports a tie inside the best-ranked category.
 * @param {string[]} ids at least one
 * @param {{has: (id: string) => boolean}} present
 * @returns {Guess}
 */
export function preferredId(ids, present) {
  if (ids.length === 1) return { id: ids[0] ?? "", ambiguous: false, ranked: false };
  const here = ids.filter((id) => present.has(id));
  if (here.length === 1) return { id: here[0] ?? "", ambiguous: false, ranked: false };
  const pool = here.length ? here : ids;
  const best = Math.min(...pool.map(categoryRank));
  const top = pool.filter((id) => categoryRank(id) === best);
  return { id: top[0] ?? "", ambiguous: top.length > 1, ranked: top.length === 1 };
}

/**
 * Report how a printed name was resolved when resolving it was a choice, once
 * per name and pick in a session: a guess warns, a pick the category ranking
 * settled logs at debug.
 * @param {string} text
 * @param {Guess | null} guess
 */
function reportGuess(text, guess) {
  if (!guess?.ambiguous && !guess?.ranked) return;
  const key = `${text}>${guess.id}`;
  if (warnedAmbiguous.has(key)) return;
  warnedAmbiguous.add(key);
  if (guess.ambiguous) console.warn(`${MODULE_ID} | "${text}" matches several definitions; adopted ${guess.id}.`);
  else console.debug(`${MODULE_ID} | "${text}" names definitions in several categories; ranked to ${guess.id}.`);
}

/**
 * A name and the last bracket after it, with the times it was taken left off.
 * @param {string} token
 * @returns {{base: string, specialty: string} | null}
 */
function lastBracket(token) {
  const close = token.lastIndexOf(")");
  const open = close < 1 ? -1 : token.indexOf("(", token.lastIndexOf(")", close - 1) + 1);
  if (open === -1 || open > close - 2 || /\D/u.test(token.slice(close + 1).trimStart())) return null;
  return { base: token.slice(0, open).trimEnd(), specialty: token.slice(open + 1, close) };
}

/**
 * A proficiency token's name and its bracketed specialty, null where it has none. A bracket that follows another is a
 * gloss on what the first says ("Name (spec) (what it does)"), unless `known` answers for the name with its bracket on.
 * @param {string} token
 * @param {(name: string) => boolean} known whether a name is a defined ability
 * @returns {{base: string, specialty: string | null}}
 */
export function specialtyIn(token, known) {
  let read = lastBracket(token);
  if (!read) return { base: token.replace(/\d+$/u, "").trim(), specialty: null };
  while (!known(read.base)) {
    const inner = lastBracket(read.base);
    if (!inner) break;
    read = inner;
  }
  return { base: read.base.trim(), specialty: read.specialty };
}

/**
 * A statline token whose specialty lost its opening bracket in the book's own
 * text layer ("Name spec) 2"), read as the token it stands for ("Name (spec)
 * 2"). The name is the longest run of leading words `known` accepts; a token
 * with both brackets or none, or whose words name nothing, comes back as it
 * was.
 * @param {string} token
 * @param {(name: string) => boolean} known  whether a name is a defined ability
 * @returns {string}
 */
export function rebracket(token, known) {
  if (!token.includes(")") || token.includes("(")) return token;
  const at = token.lastIndexOf(")");
  const times = token.slice(at + 1).trim();
  if (/\D/u.test(times)) return token;
  const words = token.slice(0, at).split(/\s+/u).filter(Boolean);
  for (let k = words.length - 1; k >= 1; k--) {
    const name = words.slice(0, k).join(" ");
    if (known(name)) return `${name} (${words.slice(k).join(" ")})${times ? ` ${times}` : ""}`;
  }
  return token;
}

/**
 * Resolves proficiency name tokens into embeddable ability ItemData: a token
 * naming nothing, or a definition with no item, is reported and never fatal. A
 * "(specialty)" suffix survives onto the copy's name only, and a gloss
 * bracketed after it is dropped (`specialtyIn`).
 * @param {Iterable<unknown> | null | undefined} tokens
 * @param {object} world
 * @param {Map<string, string[]>} world.index definition ids by folded name (`idForName`)
 * @param {{has: (id: string) => boolean}} world.present the definitions the world holds an item of
 * @param {(id: string) => Promise<{toObject: () => object} | null>} world.itemOf
 * @returns {Promise<{items: object[], missing: string[]}>}
 */
export async function resolveAbilityNames(tokens, { index, present, itemOf }) {
  const items = [];
  const missing = [];
  for (const raw of tokens ?? []) {
    const printed = String(raw).trim();
    if (!printed) continue;
    const token = rebracket(printed, (name) => index.has(slug(name)));
    const { base, specialty } = specialtyIn(token, (name) => Boolean(idForName(index, name, present)));
    // A printed short form reaches the index through an alias authored on the
    // entry; nothing here knows which words a printing merged.
    const guess = idForName(index, base, present);
    reportGuess(base, guess);
    const item = guess ? await itemOf(guess.id).catch(() => null) : null;
    if (!item) {
      missing.push(printed);
      continue;
    }
    const data = /** @type {{_id?: string, name?: string}} */ (item.toObject());
    delete data._id;
    if (specialty) data.name = `${data.name} (${specialty})`;
    items.push(data);
  }
  return { items, missing };
}
