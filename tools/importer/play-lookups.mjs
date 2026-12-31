// @ts-check
/**
 * The few answers of the cookbook that play asks for, compiled out of it into
 * `cookbook/play/`, so a table in play never fetches the cookbook. The answers
 * are the importer's own readers' (`cookbookFamilyOf`, `abilityNameIndex`), so
 * the two cannot come apart. `compile-cookbook.mjs` writes them after each compile;
 * run alone, this writes them from the cookbook as it stands.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS, REGISTRY } from "../../scripts/lib/books.mjs";

/** Where the shipped cookbook stands. */
export const COOKBOOK = fileURLToPath(new URL("../../cookbook/", import.meta.url));

/** @typedef {{entries: Record<string, {kind: string}>, families?: Record<string, {members?: {id: string}[]}>, scenes?: Record<string, {scene?: {part?: unknown}}>}} Cookbook */

/** The entry kinds imported as a creature, whose page a place can show before one is. */
const CREATURES = new Set(["kind.monster", "kind.monsterTemplate", "kind.monsterLegacy", "kind.npc", "kind.pregen"]);

/**
 * The lookups of the cookbook in `dir`, by file name.
 * @param {string} [dir]
 * @returns {Promise<Record<string, object>>}
 */
export async function playLookups(dir = COOKBOOK) {
  const held = /** @type {{Hooks?: object, foundry?: {utils?: Record<string, unknown>}}} */ (/** @type {unknown} */ (globalThis));
  // The runtime's readers name Foundry's globals as they load.
  held.Hooks ??= { on: () => 0, once: () => 0 };
  held.foundry ??= {};
  const { utils } = held.foundry;
  const state = await import("../../scripts/importer/importing/state.mjs");
  const { abilityNameIndex } = await import("../../scripts/importer/importing/abilities.mjs");
  const data = /** @type {{books: Map<string, Cookbook>, content: Map<string, Cookbook>}} */ (state.data);
  const cite = /** @type {(id: string) => string} */ (state.cookbookCite);
  held.foundry.utils = { ...utils, fetchJsonWithTimeout: (/** @type {string} */ url) => Promise.resolve(JSON.parse(fs.readFileSync(path.join(dir, url.split("/cookbook/", 2)[1] ?? ""), "utf8"))) };
  data.books.clear();
  data.content.clear();
  // A world keeps what it holds of a book switched off, so its pages are answered too.
  const off = Object.entries(REGISTRY).filter(([id]) => !Object.hasOwn(BOOKS, id));
  Object.assign(BOOKS, Object.fromEntries(off));
  await state.loadCookbook();
  for (const [id] of off) Reflect.deleteProperty(BOOKS, id);
  held.foundry.utils = utils ?? {};
  /** @type {Record<string, unknown>} */
  const families = {};
  /** @type {Record<string, string>} */
  const pages = {};
  /** @type {string[]} */
  const parts = [];
  for (const cookbook of [...data.books.values(), ...data.content.values()]) {
    for (const [id, entry] of Object.entries(cookbook.entries)) if (CREATURES.has(entry.kind) || state.isAnimalEntry(entry)) pages[id] = cite(id);
    for (const [family, { members = [] }] of Object.entries(cookbook.families ?? {})) {
      pages[family] = cite(family);
      for (const { id } of members) families[id] = state.cookbookFamilyOf(id);
    }
    for (const [id, row] of Object.entries(cookbook.scenes ?? {})) if (row.scene?.part) parts.push(id);
  }
  return { families: { families, parts }, pages, abilities: Object.fromEntries(/** @type {Map<string, string[]>} */ (abilityNameIndex())) };
}

/**
 * Writes the lookups of the cookbook in `dir` beside it.
 * @param {string} [dir]
 */
export async function writePlayLookups(dir = COOKBOOK) {
  const out = path.join(dir, "play");
  fs.mkdirSync(out, { recursive: true });
  for (const [name, lookup] of Object.entries(await playLookups(dir))) fs.writeFileSync(path.join(out, `${name}.json`), `${JSON.stringify(lookup, null, 1)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await writePlayLookups();
