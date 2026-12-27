/**
 * Importing runtime: the ability icon, the ability name index, same-name reconciliation.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, DEFAULT_IMG } from "../constants.mjs";
import { printKey } from "../printed-name.mjs";
import { slug, ITEM_TYPE } from "../../lib/vocab.mjs";
import { data, warnedAmbiguous, abilityEntries } from "./state.mjs";
import { importedCache, importedDocs } from "./target.mjs";

/** The optional icon pack whose niche art beats core for several abilities. */
const NICHE_ICON_MODULE = "game-icons-net";

/**
 * Which picture this ability gets: `iconNiche` from the optional game-icons.net
 * pack when it is installed, else `icon` from core. An item's img is set at
 * creation and never rewritten by an update, so installing the pack later
 * repaints only what is imported after it.
 */
export function abilityIcon(entry) {
  if (entry?.iconNiche && game.modules?.get?.(NICHE_ICON_MODULE)?.active) return entry.iconNiche;
  // An entry with no icon takes the generic book.
  return entry?.icon || DEFAULT_IMG.ABILITY;
}

/**
 * Every ability item the library holds — loose in the pack and on actors alike.
 * Async because the pack has to be loaded; actors stay a world read.
 */
export async function allAbilities() {
  const extrasOf = (doc) => doc.getFlag(MODULE_ID, "extras") ?? {};
  const out = [];
  for (const item of await importedDocs("Item")) {
    if (item.type === ITEM_TYPE.ability) out.push({ doc: item, extras: extrasOf(item), on: null });
  }
  for (const actor of game.actors) {
    for (const item of actor.items) {
      if (item.type === ITEM_TYPE.ability) out.push({ doc: item, extras: extrasOf(item), on: actor });
    }
  }
  return out;
}


/**
 * Folded printed name -> the definition it means, from the `powerSource`
 * register. A name several definitions answer to resolves to nothing. Built
 * once and memoised on the register.
 *
 * A row that withholds the printed name carries `nameKey`, the `printKey` of
 * it, instead: the row is then indexed under that key as well, in the same map
 * behind a `#` no folded name holds.
 * See docs/importer/DECISIONS.md, "The printed name and the defined name are two different names".
 */
function printedNameIndex() {
  if (data.registers?.__printedNames) return data.registers.__printedNames;
  const index = new Map();
  const ambiguous = new Set();
  for (const rows of Object.values(data.registers?.tables?.powerSource ?? {})) {
    for (const row of rows ?? []) {
      if (!row?.ref) continue;
      for (const key of [slug(row.name), row.nameKey ? `#${row.nameKey}` : ""]) {
        if (!key) continue;
        const seen = index.get(key);
        if (seen && seen !== row.ref) ambiguous.add(key);
        else index.set(key, row.ref);
      }
    }
  }
  for (const key of ambiguous) index.delete(key);
  if (data.registers) {
    Object.defineProperty(data.registers, "__printedNames", { value: index, enumerable: false });
  }
  return index;
}

/**
 * The definition id a printed power name means, or null when the register
 * does not name it (or names it ambiguously).
 *
 * The folded name is tried first, then its `printKey` against the rows that
 * carry a `nameKey`.
 *
 * @param {string} name the name as a class or race spread prints it
 * @returns {string|null} a `def.*` cookbook id
 */
export const refForPrintedName = (name) => {
  const index = printedNameIndex();
  const keyed = printKey(name);
  return index.get(slug(name)) ?? (keyed ? index.get(`#${keyed}`) : undefined) ?? null;
};

/**
 * Resolve an item name to a definition id. Tries the name as printed, then
 * again with a trailing throw value ("<name> N+") stripped, which is how a
 * stat block writes a proficiency. Each is tried as spelled, then by its
 * `printKey`, which finds a definition that withholds its printed name.
 */
export function idForName(index, name, present) {
  const held = /** @type {Map<string, string[]>} */ (index);
  const named = (/** @type {string} */ printed) => held.get(slug(printed)) ?? held.get(`#${printKey(printed)}`);
  let ids = named(name);
  if (!ids) {
    const bare = String(name ?? "").replace(/\s*\d+\s*\+?\s*$/, "");
    ids = bare && bare !== name ? named(bare) : undefined;
  }
  if (!ids?.length) return null;
  return preferredId(ids, present);
}

/**
 * The key of the printed name a definition withholds (its name a `heading` read by `hash`), or "" where it states its name.
 * @param {unknown} entry
 * @returns {string}
 */
function withheldKey(entry) {
  const name = /** @type {{fields?: {name?: {op?: string, hash?: string}}}} */ (entry).fields?.name;
  return name?.op === "heading" ? (name.hash ?? "") : "";
}

/**
 * Folded name -> every definition id printing that name. The books reuse names
 * across categories, so the index keeps all the candidates for the caller to
 * choose among (`preferredId`). A definition that withholds its printed name
 * stands under that name's key as well (`withheldKey`), behind a `#` no folded
 * name holds, as in `printedNameIndex`.
 */
export function abilityNameIndex() {
  const index = new Map();
  const add = (name, id, key = slug(name)) => {
    if (!key) return;
    const list = index.get(key) ?? index.set(key, []).get(key);
    if (!list.includes(id)) list.push(id);
  };
  for (const [id, e] of abilityEntries()) {
    add(e.name, id);
    for (const a of e.aliases ?? []) add(a, id);
    const withheld = withheldKey(e);
    if (withheld) add("", id, `#${withheld}`);
  }
  return index;
}

/**
 * Definition id -> the item already standing for it; the first one wins.
 * Settles a name collision by which definitions this world holds.
 *
 * Synchronous (`bindMonster` calls it), so it sees a compendium library only
 * through the warm `importedIndex()` cache and otherwise falls back to the
 * world. Async callers should `await importedIndex()` instead.
 */
export function loadedAbilityIndex() {
  if (importedCache) return importedCache;
  const byId = new Map();
  for (const item of game.items) {
    // Never a class's own copy: it carries the id of the definition it was copied from.
    if (item.flags?.[MODULE_ID]?.templatePart) continue;
    const id = item.getFlag(MODULE_ID, "cookbook")?.id;
    if (id && !byId.has(id)) byId.set(id, item);
  }
  return byId;
}

/** Category prefixes in preference order for same-name candidates: a proficiency beats a same-named class power. */
const CATEGORY_RANK = ["def.prof.", "def.skill.", "def.power.", "def.drawback."];
const categoryRank = (id) => {
  const i = CATEGORY_RANK.findIndex((p) => id.startsWith(p));
  return i === -1 ? CATEGORY_RANK.length : i;
};
/** The id whose category ranks first. */
export const byCategory = (ids) => [...ids].sort((a, b) => categoryRank(a) - categoryRank(b))[0];

/**
 * Picks one id among same-named definitions. A candidate present in the world
 * wins outright; only when that leaves the choice open does the category
 * ranking apply. `ranked` reports a pick the ranking settled; `ambiguous`
 * reports a tie inside the best-ranked category.
 */
export function preferredId(ids, present) {
  if (ids.length === 1) return { id: ids[0], ambiguous: false, ranked: false };
  const here = ids.filter((id) => present.has(id));
  if (here.length === 1) return { id: here[0], ambiguous: false, ranked: false };
  const pool = here.length ? here : ids;
  const best = Math.min(...pool.map(categoryRank));
  const top = pool.filter((id) => categoryRank(id) === best);
  return { id: top[0], ambiguous: top.length > 1, ranked: top.length === 1 };
}

/**
 * Report how a printed name was resolved when resolving it was a choice, once
 * per name and pick in a session: a guess warns, a pick the category ranking
 * settled logs at debug.
 */
export function reportGuess(text, guess) {
  if (!guess?.ambiguous && !guess?.ranked) return;
  const key = `${text}>${guess.id}`;
  if (warnedAmbiguous.has(key)) return;
  warnedAmbiguous.add(key);
  if (guess.ambiguous) console.warn(`${MODULE_ID} | "${text}" matches several definitions; adopted ${guess.id}.`);
  else console.debug(`${MODULE_ID} | "${text}" names definitions in several categories; ranked to ${guess.id}.`);
}
