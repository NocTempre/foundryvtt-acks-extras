// @ts-check
/* global Item, game */
/**
 * Importing runtime: what a keyed place holds (`../transforms/place-things.mjs`), written to the place's Things list.
 * Coin, common gear and a good tied to the library are the library's documents; any other good, a magic item and a trap
 * are items made once under `<place id>-t<n>`, each stamped as a part of its place (`templatePart`).
 *
 * The coin and typed-gear helpers register Foundry hooks as they load, so they are never imported at the top.
 */
import { DEFAULT_IMG, MODULE_ID } from "../constants.mjs";
import { bookText } from "../prose.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { REPAIR, countRepair, repairWrite, unrepaired, writeAsImport } from "../refresh.mjs";
import { FLAG_TEMPLATE_PART } from "../../lib/constants.mjs";
import { coversFigure } from "../held-edits.mjs";
import { descriptionText } from "../text-spans.mjs";
import { statedThings, thingParams, trapLike } from "../transforms/place-things.mjs";
import { THINGS_FLAG, writeThings } from "../../lib/place-things.mjs";
import { addThing } from "../../lib/place-things-logic.mjs";
import { HOLD, withHold } from "../../scene-search/holds-logic.mjs";
import { COIN_NAME_KEY } from "../../treasure/constants.mjs";
import { TRAP_ITEM_TYPE } from "../../formation/constants.mjs";
import { ON_SUCCESS, RESOLUTIONS, emptyTier } from "../../formation/trap-rules.mjs";
import { data, stampForEntry } from "./state.mjs";
import { PLACE_GOOD, createDoc, importedItem, importedKey, isRewriting, keepsJudgeFigure, placeGoodHeld, rewriteScope, targetFolder } from "./target.mjs";

/** @typedef {import("../transforms/place-things.mjs").ThingRow} ThingRow */
/** @typedef {import("../transforms/place-things.mjs").ThingRead} ThingRead */
/** @typedef {import("../transforms/place-things.mjs").HoldRead} HoldRead */
/** @typedef {import("../transforms/place-things.mjs").TrapRead} TrapRead */
/** @typedef {import("../transforms/place-things.mjs").Good} Good */
/** @typedef {{uuid: string, name: string}} Named  A document a row points at. */
/** @typedef {{bookId: string, id: string, cite: string, at: {page?: number}, made: Map<string, Promise<Named|null>>, listed: string}} Place  The place a list is built for, the items made for it, and the list it holds, as text. */
/** @typedef {{cite?: string, things?: ThingRow[]}} PlaceEntry */
/** @typedef {{page?: number|null, fields: {description?: {text?: string}[]}}} PlaceNode */
/** @typedef {(id: string) => Promise<PlaceNode|null>} ReadNode  Another entry's executed node, null where its page is not read here. */

/**
 * The place's cookbook row.
 * @type {(bookId: string, id: string) => PlaceEntry|undefined}
 */
const entryOf = (bookId, id) => /** @type {Map<string, {entries?: Record<string, PlaceEntry>}>} */ (data.books).get(bookId)?.entries?.[id];

/**
 * An item of the place's own, made once however many rows name it and however often the place is built.
 * @param {Place} place
 * @param {string} group the folder it stands in, beside the book's items
 * @param {unknown} read what the page states of it, which tells one from another
 * @param {(id: string) => object|Promise<object>} build its type, name, system and the module's flags
 * @returns {Promise<Named|null>}
 */
function ownItem(place, group, read, build) {
  const key = JSON.stringify(read);
  const held = place.made.get(key);
  if (held) return held;
  const id = `${place.id}-t${place.made.size}`;
  const make = async () => {
    const { flags = {}, ...built } = /** @type {{name: string, flags?: Record<string, object>}} */ (await build(id));
    const before = /** @type {Named|null} */ (await placeGoodHeld(id, built.name, place.listed));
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
  if (library && !good.gear) return library;
  const { typedGear } = await import("../../character-sheet/pdf/match.mjs");
  const gear = good.gear ? await typedGear(library?.name ?? good.name, { book: place.bookId }) : null;
  if (gear?.base && !good.magic) return /** @type {Named} */ (gear.base);
  return ownItem(place, "Treasure", good, (id) => {
    const plain = plainGood(good, bookText([], place.cite, { id, book: place.bookId, ...place.at }));
    if (!gear?.base) return plain;
    const { flags = {}, system } = /** @type {{flags?: Record<string, object>, system?: object}} */ (gear.data);
    return { ...gear.data, name: good.name, system: good.cost ? { ...system, cost: good.cost } : system, flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], markets: { magic: true } } } };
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

/**
 * The key a thing's lock names, as a list, empty where it names none or the world holds none.
 * @param {string} id the place's cookbook id
 * @param {ThingRead} thing
 */
async function lockKeys(id, { lock }) {
  const key = await importedKey(lock?.key);
  if (lock?.key && !key) noteBlank(id, `${lock.key} is no item this world holds, left off its lock`);
  return key ? [key] : [];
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
 * The list of things a place's row states, built the way the Judge's own controls build it.
 * @param {string} bookId
 * @param {string} id the place's cookbook id
 * @param {PlaceNode} node the place's executed node
 * @param {ReadNode} read
 * @param {unknown} stored the list the place holds
 * @returns {Promise<import("../../lib/place-things-logic.mjs").Thing[]>} empty where the row states none
 */
async function placeThings(bookId, id, node, read, stored) {
  const entry = entryOf(bookId, id);
  /** @type {Place} */
  const place = { bookId, id, cite: entry?.cite ?? "", at: node.page ? { page: node.page } : {}, made: new Map(), listed: JSON.stringify(stored ?? []) };
  /** @type {import("../../lib/place-things-logic.mjs").Thing[]} */
  let list = [];
  for (const thing of statedThings(entry, descriptionText(node.fields.description ?? []), id)) {
    const trap = thing.trap ? await trapItem(place, thing, await borrowedTrap(bookId, id, thing.trap, read)) : null;
    let held = { id: "", params: /** @type {Record<string, unknown>} */ (thingParams(thing, await lockKeys(id, thing))) };
    for (const hold of thing.holds) {
      const doc = await heldDoc(place, hold);
      const holds = doc ? withHold(held, { kind: HOLD.ITEM, layer: hold.layer, uuid: doc.uuid, count: hold.count, name: hold.good?.item && !hold.good.gear ? hold.good.name : doc.name }) : null;
      if (holds) held = { ...held, params: { ...held.params, holds } };
      else noteBlank(id, `${hold.coin ?? hold.good?.name ?? ""} names no item this world holds, left off the place's things`);
    }
    list = addThing(list, { kind: thing.kind, ref: trap?.uuid ?? null, hidden: thing.hidden, params: held.params });
  }
  return list;
}

/**
 * Place the room a lock's key lies in before the lock is made, whatever order the rows are listed in. That room's own locks name no key of this one.
 * @param {string} bookId
 * @param {string} id the locked thing's place
 * @param {string|undefined} key
 * @param {object} run the places step's run state (`placeFor`)
 */
async function keptKey(bookId, id, key, run) {
  const at = (key ?? "").replace(/-t\d+$/u, "");
  if (at && at !== key && at !== id) await /** @type {{placeFor: (bookId: string, id: string) => Promise<unknown>}} */ (run).placeFor(bookId, at);
}

/** Whether a place's row states things the held place has no list for: a list, an emptied one included, is the Judge's. */
export const owesThings = (/** @type {unknown} */ place, /** @type {string} */ bookId, /** @type {string} */ id) =>
  Boolean(entryOf(bookId, id)?.things) && /** @type {Actor.Implementation} */ (place).getFlag(MODULE_ID, THINGS_FLAG) === undefined;

/**
 * Write a place's list from its row, and count what was written. A place's own list stands, save under a repair that
 * takes the page's (`keepsJudgeFigure`); what a search has dealt is no edit.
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
  if (!place || !built || !entry?.things || (stored !== undefined && !isRewriting(id))) return;
  for (const { lock } of entry.things) await keptKey(bookId, id, lock?.key, run);
  const { tally, nodeAt } = /** @type {{tally: {things: number}, nodeAt: ReadNode}} */ (run);
  const page = await placeThings(bookId, id, built.node, nodeAt, stored);
  const read = page.map(({ state: _state, ...thing }) => thing);
  if (stored !== undefined && (coversFigure(stored, read) || keepsJudgeFigure(place, `flags.${MODULE_ID}.${THINGS_FLAG}`, stored, read, entry.cite))) return;
  await writeAsImport(/** @type {Parameters<typeof writeAsImport>[0]} */ (/** @type {unknown} */ (place)), () => writeThings(place, page));
  tally.things += page.length;
}
