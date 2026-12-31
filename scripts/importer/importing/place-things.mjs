// @ts-check
/* global Item, game */
/**
 * Importing runtime: what a keyed place holds (`../transforms/place-things.mjs`), written to the place's Things list.
 * Coin, common gear and a good tied to the library are the library's documents; any other good, a magic item and a trap
 * are items made once under `<place id>-t<n>`, each stamped as a part of its place (`templatePart`).
 *
 * The coin and typed-gear helpers register Foundry hooks as they load, so they are never imported at the top.
 */
import { MODULE_ID } from "../constants.mjs";
import { bookText } from "../prose.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { REPAIR, asMinted, countRepair, repairWrite, unrepaired, writeAsImport } from "../refresh.mjs";
import { FLAG_TEMPLATE_PART, DEFAULT_IMG } from "../../lib/constants.mjs";
import { coversFigure } from "../held-edits.mjs";
import { descriptionText } from "../text-spans.mjs";
import { keysOf } from "../transforms/person-equipment.mjs";
import { statedKeys, statedThings, thingParams, trapLike } from "../transforms/place-things.mjs";
import { THINGS_FLAG, thingsOf, writeThings } from "../../lib/place-things.mjs";
import { freeGood } from "../../lib/kept-ids.mjs";
import { addThing } from "../../lib/place-things-logic.mjs";
import { HOLD, withHold } from "../../scene-search/holds-logic.mjs";
import { USE_SET, useOf } from "../../scene-search/handling-logic.mjs";
import { COIN_NAME_KEY } from "../../treasure/constants.mjs";
import { TRAP_ITEM_TYPE } from "../../formation/constants.mjs";
import { ON_SUCCESS, RESOLUTIONS, emptyTier } from "../../formation/trap-rules.mjs";
import { ROW_ITEMS } from "../item-links.mjs";
import { data, stampForEntry } from "./state.mjs";
import { PLACE_GOOD, createDoc, creatureHeld, importedActor, importedItem, importedKey, importedTable, isRewriting, keepsJudgeFigure, placeGoodHeld, placeGoodIds, rewriteScope, targetFolder } from "./target.mjs";

/** @typedef {import("../transforms/place-things.mjs").ThingRow} ThingRow */
/** @typedef {import("../transforms/place-things.mjs").ThingRead} ThingRead */
/** @typedef {import("../transforms/place-things.mjs").HoldRead} HoldRead */
/** @typedef {import("../transforms/place-things.mjs").TrapRead} TrapRead */
/** @typedef {import("../transforms/place-things.mjs").Good} Good */
/** @typedef {import("../../lib/place-things-logic.mjs").Thing[]} ThingList */
/** @typedef {{uuid: string, name: string}} Named  A document a row points at. */
/** @typedef {{bookId: string, id: string, cite: string, at: {page?: number}, made: Map<string, Promise<Named|null>>, listed: string, taken: Set<string>, claims: Set<string>, stated: number}} Place  The place a list is built for, the items made for it, the list it holds, as text, the held items this pass has given out, the claims of the items it made or kept, and, once its goods are made, how many of them the page states. */
/** @typedef {{cite?: string, things?: ThingRow[], keys?: import("../transforms/place-things.mjs").KeyRow[]}} PlaceEntry */
/** @typedef {{page?: number|null, fields: {description?: {text?: string}[]}}} PlaceNode */
/** @typedef {(id: string) => Promise<PlaceNode|null>} ReadNode  Another entry's executed node, null where its page is not read here. */

/**
 * The place's cookbook row.
 * @type {(bookId: string, id: string) => PlaceEntry|undefined}
 */
const entryOf = (bookId, id) => /** @type {Map<string, {entries?: Record<string, PlaceEntry>}>} */ (data.books).get(bookId)?.entries?.[id];

/** @type {(place: Place, n?: number) => string} The claim of a place's next key: a lock names it by the number the page gives it, so it passes only the numbers given in this pass. */
const keyClaim = (place, n = place.stated) => (place.claims.has(`${place.id}-t${n}`) ? keyClaim(place, n + 1) : `${place.id}-t${n}`);

/**
 * An item of the place's own, made once however many rows name it and however often the place is built.
 * @param {Place} place
 * @param {string} group the folder it stands in, beside the book's items
 * @param {{name: string, trap?: TrapRead}} read what the page states of it, which tells one from another
 * @param {(id: string) => object|Promise<object>} build its type, name, system and the module's flags
 * @returns {Promise<Named|null>}
 */
function ownItem(place, group, read, build) {
  const key = JSON.stringify(read);
  const held = place.made.get(key);
  if (held) return held;
  const next = place.stated ? keyClaim(place) : freeGood(place.id, place.made.size, place.claims);
  const make = async () => {
    const kept = await placeGoodHeld(place, next, read.name);
    const { claim: id, doc } = kept && (kept.doc || !place.stated) ? kept : { claim: next, doc: null };
    place.claims.add(id);
    const before = /** @type {Named|null} */ (doc);
    // Built from the library's gear it would name that as its source, and a repair would leave it for somebody's copy.
    const { flags = {}, _stats: _source, ...built } = /** @type {{name: string, flags?: Record<string, object>, _stats?: object}} */ (await build(id));
    if (before && !isRewriting(place.id)) return before;
    const folder = /** @type {{id: string}|null} */ (await targetFolder("Item", place.bookId, group));
    const cookbook = stampForEntry({}, { id, cite: place.cite, book: place.bookId, kind: "kind.adventureItem" });
    const part = { kind: PLACE_GOOD, key: id, name: built.name };
    const item = { ...built, folder: folder?.id ?? null, flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], cookbook, [FLAG_TEMPLATE_PART]: part } } };
    if (!before) {
      /** @type {unknown} */
      const made = await createDoc(Item, item);
      return /** @type {Named|null} */ (made);
    }
    // The repair of a place writes over the items it made, an edit of the Judge's held as on any item of a book.
    const { tally } = /** @type {{tally: Parameters<typeof repairWrite>[3]}} */ (/** @type {unknown} */ (rewriteScope));
    if (unrepaired(tally, before)) countRepair(tally, await repairWrite(before, item, REPAIR.adventureItem, tally), before);
    return before;
  };
  const making = make();
  place.made.set(key, making);
  return making;
}

/**
 * The data of a good the page prices, or of one nothing in the library answers for.
 * @param {Good} good
 * @param {string} description
 */
const plainGood = (good, description) => ({
  name: good.name,
  type: "item",
  img: DEFAULT_IMG.ITEM,
  system: { description, subtype: "item", quantity: 1, cost: good.cost, weight: 0, weight6: good.weight6 },
  flags: good.magic ? { [MODULE_ID]: { markets: { magic: true } } } : {},
});

/**
 * The item a good is: the library's, by the row's id or as common gear by name, else the place's. A magic item is a copy
 * of the gear it is under its printed name and at the price the page gives it; the list's row keeps the printed name of any the row's id names.
 * @param {Place} place
 * @param {Good} good
 * @returns {Promise<Named|null>}
 */
async function goodItem(place, good) {
  const library = good.item ? /** @type {Named|null} */ (await importedItem(good.item)) : null;
  if (library && !good.gear) {
    // It keeps the number the place's own had, or a repair would make the items after it again under other ids.
    const listed = Boolean(good.item?.startsWith(`${ROW_ITEMS}.`));
    if (listed || (await placeGoodHeld(place, `${place.id}-t${place.made.size}`, good.name))) place.made.set(JSON.stringify(good), Promise.resolve(library));
    return library;
  }
  const { typedGear } = await import("../../character-sheet/pdf/match.mjs");
  const gear = good.gear ? await typedGear(library?.name ?? good.name, { book: place.bookId, printed: good.name }) : null;
  if (gear?.base && !good.magic) return /** @type {Named} */ (gear.base);
  const { bonusCost } = await import("./magic-rows.mjs");
  const ordinary = gear?.base && !(/** @type {{magic?: boolean}|undefined} */ (gear.base.getFlag(MODULE_ID, "markets"))?.magic) ? gear.base.type : "";
  const cost = good.cost || (await bonusCost(good.name, ordinary));
  return ownItem(place, "Treasure", good, (id) => {
    const plain = plainGood(good, bookText([], place.cite, { id, book: place.bookId, ...place.at }));
    if (!gear?.base) return plain;
    const { flags = {}, system } = /** @type {{flags?: Record<string, object>, system?: object}} */ (gear.data);
    return { ...gear.data, name: good.name, system: cost === null ? system : { ...system, cost }, flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], markets: { magic: true } } } };
  });
}

/**
 * A trap item stating what the page prints of it, on its first level.
 * @param {Place} place
 * @param {ThingRead} thing
 * @param {TrapRead} trap
 * @returns {Promise<Named|null>}
 */
const trapItem = (place, thing, trap) => ownItem(place, "Traps", { name: thing.name, trap }, (id) => ({
  name: thing.name,
  type: TRAP_ITEM_TYPE,
  system: {
    description: bookText([trap.text], place.cite, { id, book: place.bookId, ...place.at }),
    trigger: trap.trigger,
    level: 1,
    levels: [{
      ...emptyTier(), text: trap.text, resolution: trap.save ? RESOLUTIONS.save : RESOLUTIONS.automatic, onSuccess: trap.half ? ON_SUCCESS.half : ON_SUCCESS.none,
      saveKey: trap.save, damageFormula: trap.damage, rider: trap.rider, holds: trap.holds, growth: trap.growth,
    }],
  },
}));

/**
 * The document one row of a thing's list names, or null where the world has none.
 * @param {Place} place
 * @param {HoldRead} hold
 * @returns {Promise<Named|null>}
 */
async function heldDoc(place, { coin, good }) {
  if (good) return goodItem(place, good);
  const name = coin ? COIN_NAME_KEY[/** @type {keyof typeof COIN_NAME_KEY} */ (coin)] : "";
  if (!name) return null;
  const { coinDoc } = await import("../../lib/money.mjs");
  return /** @type {Promise<Named|null>} */ (coinDoc({ name: game.i18n.localize(name) }));
}

/** @type {(lock: {key?: string|string[]}|null|undefined) => string[]} The ids of the keys a lock names. */
const lockIds = (lock) => [lock?.key ?? []].flat();

/**
 * The keys a thing's lock names, without those the world holds none for.
 * @param {string} id the place's cookbook id
 * @param {ThingRead} thing
 */
async function lockKeys(id, { lock }) {
  const keys = await Promise.all(lockIds(lock).map(async (key) => {
    const held = await importedKey(key);
    if (!held) noteBlank(id, `${key} is no item this world holds, left off its lock`);
    return held ?? [];
  }));
  return keys.flat();
}

/**
 * A key as an item of whoever's entry prints it, and a copy of it among each holder's own items, which its lock knows by where it was copied from.
 * @param {Place} place
 * @param {string} name
 * @param {Actor.Implementation[]} holders
 */
async function handKey(place, name, holders) {
  const key = /** @type {Item.Stored|null} */ (/** @type {unknown} */ (await goodItem(place, { name, cost: 0, weight6: 0, item: null, gear: false, magic: false })));
  if (!key) return;
  const [{ droppedGoods }, { sameKey }] = await Promise.all([import("../../lib/bundles.mjs"), import("../../equipment/containers.mjs")]);
  for (const holder of holders) {
    if (holder.items.some((/** @type {unknown} */ item) => sameKey({ uuid: key.uuid }, item))) continue;
    await writeAsImport(/** @type {Parameters<typeof writeAsImport>[0]} */ (/** @type {unknown} */ (holder)), () => holder.createEmbeddedDocuments("Item", /** @type {never[]} */ (droppedGoods(key).map((copy) => asMinted(copy)))));
  }
}

/** @type {(bookId: string, id: string, at: {page?: number}, stored?: unknown) => Place} */
const placeOf = (bookId, id, at, stored = []) => ({ bookId, id, cite: entryOf(bookId, id)?.cite ?? "", at, made: new Map(), listed: JSON.stringify(stored ?? []), taken: new Set(), claims: new Set(), stated: 0 });

/**
 * Gives a person the keys their equipment lists, before the sheet's own pieces land, so each answers its line there.
 * @param {unknown} person the actor made for the entry
 * @param {unknown} read their entry as found, its equipment as read (`equipmentOf`) and its executed node
 * @param {string} bookId
 * @param {string} id the entry's cookbook id
 */
export async function handKeys(person, read, bookId, id) {
  const [found, equipment, node] = /** @type {[{entry: Parameters<typeof keysOf>[0]}, Parameters<typeof keysOf>[1], PlaceNode]} */ (read);
  const place = placeOf(bookId, id, node.page ? { page: node.page } : {});
  for (const name of keysOf(found.entry, equipment)) await handKey(place, name, [/** @type {Actor.Implementation} */ (person)]);
}

/**
 * Gives the keys a place's text puts in somebody's hands to them; one this world does not hold is noted.
 * @param {Place} place
 * @param {string} text the place's text
 * @param {object} run the places step's run state (`placeFor`)
 */
async function handPlaceKeys(place, text, run) {
  for (const { name, held } of statedKeys(entryOf(place.bookId, place.id), text, place.id)) {
    const holders = [];
    for (const id of held) {
      await keptAt(place.bookId, place.id, id.replace(/-o\d+$/u, ""), run);
      const actor = await creatureHeld(id);
      if (actor) holders.push(actor);
      else noteBlank(place.id, `${id} is nobody this world holds, given no key`);
    }
    await handKey(place, name, holders);
  }
}

/**
 * A trap with the harm of the entry its page points at (`like`), read from that entry's own page.
 * @param {string} bookId
 * @param {string} id the place's cookbook id
 * @param {TrapRead} trap
 * @param {ReadNode} read
 * @returns {Promise<TrapRead>}
 */
async function borrowedTrap(bookId, id, trap, read) {
  const { like } = trap;
  if (!like) return trap;
  const node = await read(like.of);
  const other = node ? statedThings(entryOf(bookId, like.of), descriptionText(node.fields.description ?? []), like.of)[like.thing]?.trap : null;
  if (!other) noteBlank(id, `${like.of} states no trap to take the harm of, left without`);
  return trapLike(trap, other);
}

/**
 * What a fixture's use says, read from the other entry's own page where this one's points at it (`like`).
 * @param {string} bookId
 * @param {string} id the place's cookbook id
 * @param {ThingRead} thing
 * @param {ReadNode} read
 * @returns {Promise<ThingRead>}
 */
async function borrowedUse(bookId, id, thing, read) {
  const { like } = thing;
  if (!like) return thing;
  const node = await read(like.of);
  const use = node ? statedThings(entryOf(bookId, like.of), descriptionText(node.fields.description ?? []), like.of)[like.thing]?.use : "";
  if (!use) noteBlank(id, `${like.of} states no use to take the words of, left without`);
  return { ...thing, use: use ?? "" };
}

/**
 * What using a fixture sets off: the roll table its row names, once the world holds it.
 * @param {string} table the table's cookbook id
 * @returns {Promise<import("../../scene-search/handling-logic.mjs").UseSet[]>}
 */
async function tableSets(table) {
  const held = /** @type {Named|null} */ (table ? await importedTable(table, { copies: false }) : null);
  return held ? [{ id: "set-1", kind: USE_SET.TABLE, uuid: held.uuid, name: held.name }] : [];
}

/**
 * A thing's params as its row states them, its roll table found.
 * @param {ThingRead} thing
 * @returns {Promise<Record<string, unknown>>}
 */
async function statedParams(thing) {
  const params = thingParams(thing);
  const sets = await tableSets(thing.table);
  return sets.length > 0 ? { ...params, use: { ...params.use, sets } } : params;
}

/**
 * A list with each fixture's use naming the hidden things it shows, by the ids they stand under. A row left out moves every place after it, so then none is named.
 * @param {ThingList} list
 * @param {ThingRead[]} reads the row's things, one to each of the list
 * @param {PlaceEntry|undefined} entry the place's row
 * @returns {ThingList}
 */
const withShown = (list, reads, entry) => list.map((thing, i) => {
  const reveal = (list.length === entry?.things?.length ? (reads[i]?.shows ?? []) : []).flatMap((at) => (list[at] ? [`thing:${list[at].id}`] : []));
  return reveal.length > 0 ? { ...thing, params: { ...thing.params, use: { .../** @type {object} */ (thing.params["use"]), reveal } } } : thing;
});

/**
 * The list of things a place's row states, built the way the Judge's own controls build it.
 * @param {string} bookId
 * @param {string} id the place's cookbook id
 * @param {PlaceNode} node the place's executed node
 * @param {unknown} stored the list the place holds
 * @param {object} run the places step's run state
 * @returns {Promise<import("../../lib/place-things-logic.mjs").Thing[]>} empty where the row states none
 */
async function placeThings(bookId, id, node, stored, run) {
  const entry = entryOf(bookId, id);
  const { nodeAt: read } = /** @type {{nodeAt: ReadNode}} */ (run);
  for (const { lock } of entry?.things ?? []) for (const key of lockIds(lock)) await keptKey(bookId, id, key, run);
  const place = placeOf(bookId, id, node.page ? { page: node.page } : {}, stored);
  const text = descriptionText(node.fields.description ?? []);
  /** @type {import("../../lib/place-things-logic.mjs").Thing[]} */
  let list = [];
  const reads = await Promise.all(statedThings(entry, text, id).map((thing) => borrowedUse(bookId, id, thing, read)));
  for (const thing of reads) {
    const trap = thing.trap ? await trapItem(place, thing, await borrowedTrap(bookId, id, thing.trap, read)) : null;
    let held = { id: "", params: await statedParams(thing) };
    for (const hold of thing.holds) {
      const doc = await heldDoc(place, hold);
      const holds = doc ? withHold(held, { kind: HOLD.ITEM, layer: hold.layer, uuid: doc.uuid, count: hold.count, name: hold.good?.item && !hold.good.gear ? hold.good.name : doc.name }) : null;
      if (holds) held = { ...held, params: { ...held.params, holds } };
      else noteBlank(id, `${hold.coin ?? hold.good?.name ?? ""} names no item this world holds, left off the place's things`);
    }
    list = addThing(list, { kind: thing.kind, ref: trap?.uuid ?? null, hidden: thing.hidden, params: held.params });
  }
  // A key's ordinal follows the goods' as the page states them, also those the library answers for; a lock may name a key of its own place.
  place.stated = new Set(reads.flatMap(({ name, trap, holds }) => [...(trap ? [JSON.stringify({ name, trap })] : []), ...holds.flatMap(({ good }) => (good ? [JSON.stringify(good)] : []))])).size;
  await handPlaceKeys(place, text, run);
  const locked = await Promise.all(list.map(async (row, i) => {
    const { lock } = row.params;
    return lock ? { ...row, params: { ...row.params, lock: { ...lock, keys: await lockKeys(id, /** @type {ThingRead} */ (reads[i])) } } } : row;
  }));
  return withShown(locked, reads, entry);
}

/**
 * Place the room a lock's key lies in before the lock is made, whatever order the rows are listed in. That room's own locks name no key of this one.
 * @param {string} bookId
 * @param {string} id the locked thing's place
 * @param {string|undefined} key
 * @param {object} run the places step's run state (`placeFor`)
 */
const keptKey = async (bookId, id, key, run) => {
  const at = (key ?? "").replace(/-t\d+$/u, "");
  if (at !== key) await keptAt(bookId, id, at, run);
};

/** @type {(bookId: string, id: string, at: string, run: object) => Promise<void>} Another place of the book made before this one goes on. */
async function keptAt(bookId, id, at, run) {
  if (at && at !== id) await /** @type {{placeFor: (bookId: string, id: string) => Promise<unknown>}} */ (run).placeFor(bookId, at);
}

/** Whether a place's row states things the held place has no list for: a list, an emptied one included, is the Judge's. */
export const owesThings = (/** @type {unknown} */ place, /** @type {string} */ bookId, /** @type {string} */ id) =>
  Boolean(entryOf(bookId, id)?.things) && /** @type {Actor.Implementation} */ (place).getFlag(MODULE_ID, THINGS_FLAG) === undefined;

/**
 * A held list with each of the place's own items the page now finds in the library pointed at the library's: the same
 * thing's same row under the same printed name. What still differs from the page is the Judge's.
 * @param {ThingList} stored
 * @param {ThingList} page
 * @param {Set<string>} own the ids of the items the place made for itself
 * @returns {ThingList}
 */
const withLibraryLinks = (stored, page, own) => stored.map((thing, i) => {
  const { holds } = thing.params;
  if (!Array.isArray(holds)) return thing;
  const found = /** @type {Partial<Named>[]} */ (page[i]?.params["holds"] ?? []);
  const linked = holds.map((/** @type {Partial<Named>} */ hold, j) => (own.has(hold.uuid?.split(".").at(-1) ?? "") && found[j]?.name === hold.name ? { ...hold, uuid: found[j]?.uuid } : hold));
  return { ...thing, params: { ...thing.params, holds: linked } };
});

/**
 * Write a place's list from its row, and count what was written. A place's own list stands, save under a repair that
 * takes the page's (`keepsJudgeFigure`); what a search has dealt is no edit, and stays when only a link moved.
 * @param {unknown} made the place, or null where none was made
 * @param {string} bookId
 * @param {string} id the place's cookbook id
 * @param {object} run the places step's run state, whose tally counts `things`, with `nodeAt` to read another entry
 * @param {unknown} build the row's build, null where its page put no record
 */
export async function fillThings(made, bookId, id, run, build) {
  const place = /** @type {Actor.Implementation|null} */ (made);
  const built = /** @type {{node: PlaceNode}|null} */ (build);
  const entry = entryOf(bookId, id);
  const stored = place?.getFlag(MODULE_ID, THINGS_FLAG);
  if (!place || !built || !(entry?.things ?? entry?.keys) || (stored !== undefined && !isRewriting(id))) return;
  const { tally } = /** @type {{tally: {things: number}}} */ (run);
  const page = await placeThings(bookId, id, built.node, stored, run);
  if (!entry.things) return;
  const read = page.map(({ state: _state, ...thing }) => thing);
  if (stored !== undefined && coversFigure(stored, read)) return;
  const held = thingsOf(place);
  const isRelinked = stored !== undefined && coversFigure(withLibraryLinks(held, page, await placeGoodIds(id)), read);
  if (stored !== undefined && !isRelinked && keepsJudgeFigure(place, `flags.${MODULE_ID}.${THINGS_FLAG}`, stored, read, entry.cite)) return;
  const next = isRelinked ? page.map((thing, i) => ({ ...thing, state: held[i]?.state ?? {} })) : page;
  await writeAsImport(/** @type {Parameters<typeof writeAsImport>[0]} */ (/** @type {unknown} */ (place)), () => writeThings(place, next));
  tally.things += page.length;
}

/**
 * Whether a held list still stands thing for thing as its row does: rows are matched by their places, so one the Judge added to, took from or reordered is left alone.
 * @type {(held: ThingList, things: ThingRow[]) => boolean}
 */
const standsAsRead = (held, things) => held.length === things.length && held.every(({ kind }, i) => kind === things[i]?.kind);

/**
 * A held thing with the roll table its row names linked, where its use never had a list of what it sets off.
 * @param {ThingList[number]} thing
 * @param {string} table the table's cookbook id, "" for none
 */
async function withTable(thing, table) {
  const use = /** @type {{sets?: unknown}|undefined} */ (useOf(thing)?.on ? thing.params["use"] : undefined);
  const sets = use && use.sets === undefined ? await tableSets(table) : [];
  return sets.length > 0 ? { ...thing, params: { ...thing.params, use: { ...use, sets } } } : thing;
}

/**
 * Link the roll tables a book's fixtures roll, made after the places. A use whose list of what it sets off was ever written, an emptied one included, is the Judge's.
 * @param {string} bookId
 */
export async function fillUses(bookId) {
  const entries = /** @type {Map<string, {entries?: Record<string, PlaceEntry>}>} */ (data.books).get(bookId)?.entries ?? {};
  for (const [id, { things = [] }] of Object.entries(entries)) {
    if (things.every(({ table }) => !table)) continue;
    const place = await importedActor(id, { copies: false });
    if (!place) continue;
    const held = thingsOf(place);
    if (!standsAsRead(held, things)) continue;
    const next = await Promise.all(held.map((thing, i) => withTable(thing, things[i]?.table ?? "")));
    if (next.some((thing, i) => thing !== held[i])) await writeAsImport(/** @type {Parameters<typeof writeAsImport>[0]} */ (/** @type {unknown} */ (place)), () => writeThings(place, next));
  }
}
