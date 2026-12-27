// @ts-check
/**
 * A language whose printed row carries an aside after its name. The row's name is the language's; a world that imported
 * it with the aside in its name holds it under another name and id, and this brings that one to the row's, everywhere.
 */
import { MODULE_ID } from "../../lib/constants.mjs";
import { worldActors } from "../../lib/record-holders.mjs";
import { deleteImported, importedDocs } from "./target.mjs";

/**
 * @typedef {{granted?: string[]}} Tongues
 * @typedef {{_id: string, uuid: string, name: string, type: string, img?: string, flags?: Record<string, {cookbook?: {id?: string}}>,
 *   system: {description?: string, languages?: Tongues}, update: (patch: object) => Promise<unknown>}} Held
 * @typedef {{items: Iterable<Held>, deleteEmbeddedDocuments: (type: "Item", ids: string[]) => Promise<unknown>, updateEmbeddedDocuments: (type: "Item", patches: object[]) => Promise<unknown>}} Speaker
 * @typedef {{id: string, name: string, was: {id: string, name: string}}} Renamed a language, and what it was imported as with its aside
 */

/** @type {(type: string, query?: object) => Promise<unknown>} */
const library = (type, query) => importedDocs(type, /** @type {null | undefined} */ (query));

/**
 * Whether this is the language as an import once named it.
 * @param {Held} item
 * @param {Renamed["was"]} was
 */
const isFormer = (item, was) => item.type === "language" && (item.flags?.[MODULE_ID]?.cookbook?.id === was.id || item.name === was.name);

/**
 * What the former entry takes: the language's id, and its name where nobody gave it another.
 * @param {Held} item
 * @param {Renamed} row
 */
const asRow = (item, { id, name, was }) => ({ ...(item.name === was.name ? { name } : {}), [`flags.${MODULE_ID}.cookbook.id`]: id });

/**
 * Every class and race that speaks the former entry, by a link, an id or a name, speaks the one that stays.
 * @param {Held} former
 * @param {Held} stays
 * @param {Renamed} row
 */
async function regrant(former, stays, { id, name, was }) {
  const now = new Map([[was.id, id], [was.name, name], [`uuid:${former.uuid}`, `uuid:${stays.uuid}`]]);
  const items = /** @type {Held[]} */ (await library("Item"));
  await Promise.all(items.map(async (item) => {
    const granted = item.system.languages?.granted ?? [];
    if (granted.some((entry) => now.has(entry))) await item.update({ "system.languages.granted": [...new Set(granted.map((entry) => now.get(entry) ?? entry))] });
  }));
}

/**
 * A character's own copy: renamed where it lies, so the slot that bought it keeps it, or dropped beside one it repeats.
 * @param {Speaker} actor
 * @param {Renamed} row
 */
async function settleCopies(actor, row) {
  const items = [...actor.items].filter(({ type }) => type === "language");
  const mine = items.filter((item) => isFormer(item, row.was));
  const plain = mine.filter((item) => item.name === row.was.name);
  const extra = items.some((item) => item.name === row.name) ? plain : plain.slice(1);
  const kept = mine.filter((item) => !extra.includes(item));
  if (extra.length > 0) await actor.deleteEmbeddedDocuments("Item", extra.map(({ _id }) => _id));
  if (kept.length > 0) await actor.updateEmbeddedDocuments("Item", kept.map((item) => ({ _id: item._id, ...asRow(item, row) })));
}

/**
 * Bring what the world holds of each language printed with an aside to the row's name and id.
 * @param {{rows: {name: string, aside?: string}[]}} table the extracted taxonomy
 * @param {(name: string) => string | null} idOf a language's id by its name
 * @param {{get: (name: string) => unknown}} system the system's own languages, by lowercased name
 * @returns {Promise<void>}
 */
export async function settleAsides(table, idOf, system) {
  const rows = table.rows.flatMap(({ name, aside }) => (aside ? [{ id: idOf(name) ?? "", name, was: { id: idOf(`${name}${aside}`) ?? "", name: `${name}${aside}` } }] : []));
  if (rows.length === 0) return;
  const kept = /** @type {Speaker[]} */ (await library("Actor", { type: "character" }));
  const actors = new Set([.../** @type {Speaker[]} */ (/** @type {unknown} */ (worldActors())), ...kept]);
  for (const row of rows) {
    const held = /** @type {Held[]} */ (await library("Item", { type: "language" }));
    const former = held.find((item) => isFormer(item, row.was));
    const stays = held.find((item) => item !== former && item.name === row.name);
    if (former?.name === row.was.name && stays) {
      await regrant(former, stays, row);
      await deleteImported("Item", [former]);
    } else if (former && !stays) {
      await regrant(former, former, row);
      const shipped = /** @type {Held | undefined} */ (system.get(row.name.toLowerCase()));
      await former.update({ ...asRow(former, row), ...(shipped && !former.system.description ? { "img": shipped.img, "system.description": shipped.system.description } : {}) });
    }
    await Promise.all([...actors].map((actor) => settleCopies(actor, row)));
  }
}
