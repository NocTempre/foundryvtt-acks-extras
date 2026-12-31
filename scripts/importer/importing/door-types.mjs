// @ts-check
/* global game, ui, Item */
/**
 * Importing runtime: the door types of the rulebook. One `acks-extras.door` Item
 * per row of the imported door grid (RR p. 266), named and timed by the row. A
 * type the world holds is passed over, so a Judge's changes stand. Beside it, the
 * kinds of door a book describes itself, and the doors of a map pointed at them.
 */
import { pausePoint } from "../import-run.mjs";
import { MODULE_ID } from "../constants.mjs";
import { DOOR_ITEM_TYPE } from "../../formation/constants.mjs";
import { FORMATION_DOC } from "../../lib/formation-kind.mjs";
import { doorRows } from "../../formation/doors.mjs";
import { DOOR_IMG } from "../../formation/door-types.mjs";
import { citeOf, ensure } from "../../lib/tables.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { entryPicture } from "./monster.mjs";
import { importEntries } from "./entry-import.mjs";
import { REPAIR } from "../refresh.mjs";
import { nodeOfPress } from "../transforms/records.mjs";
import { bookOf, bookOfCookbookId, cookbookEntry, ctx, data, entriesOfKind, lineOfClaim } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem, importedKey } from "./target.mjs";
import { importNotice, notice, tablesFirst } from "../notice.mjs";
import { standingDoors, typedDoors } from "../door-dots.mjs";
import { wallSources } from "../scene-binding.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { entryText } from "../prose.mjs";
import { figureTexts } from "../text-spans.mjs";
import { doorFigures } from "../transforms/door-figures.mjs";

/** The book the grid is printed in. */
const BOOK = "rr";
const FOLDER = "Doors";

/**
 * The folder a door type files in, in its book's line.
 * @param {string} id
 * @param {unknown} book
 * @returns {Promise<{id: string}|null>}
 */
const doorFolder = (id, book) => ensureFolderPath("Item", [FOLDER], lineOfClaim(id, /** @type {never} */ (book)));

/** The claim of the type made from a row of the door grid, which a map row names it by. */
export const gridDoorId = (/** @type {number} */ ordinal) => `door.${ordinal}`;

/**
 * GM: make the door types this world does not hold yet.
 * @param {{quiet?: boolean}} [options] `quiet` inside the import chain
 * @returns {Promise<unknown[]>} the Items made
 */
export async function importDoorTypes({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmItems"));
    return [];
  }
  await ensure(FORMATION_DOC);
  const cite = citeOf(FORMATION_DOC, "doors") ?? "";
  const made = /** @type {unknown[]} */ ([]);
  let present = 0;
  for (const { ordinal, label, batter } of doorRows()) {
    await pausePoint();
    const id = gridDoorId(ordinal);
    if (await importedItem(id)) {
      present++;
      continue;
    }
    /** @type {unknown} */
    const doc = await claimImport(id, async () => {
      /** @type {unknown} */
      const type = await createDoc(Item, {
        name: label, type: DOOR_ITEM_TYPE, img: DOOR_IMG,
        folder: (await doorFolder(id, BOOK))?.id ?? null,
        system: { ...(batter && { batter }) },
        flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, book: BOOK, kind: "kind.door", cite }, { run: false }) } },
      });
      return type;
    });
    if (doc) made.push(doc);
  }
  if (!quiet) ui.notifications.info(importNotice("doors", made.length, present, [tablesFirst(made.length + present, BOOK)]));
  return made;
}

/** @typedef {{name: string, cite: string, statedDoor: import("../transforms/door-figures.mjs").StatedDoor, fields: {art?: object}}} DoorRow a book's row of a kind of door */

/** Every kind of door the books describe, by claim. */
export function doorEntries() {
  const books = /** @type {unknown} */ (data.books);
  return /** @type {[string, DoorRow][]} */ ([...entriesOfKind(/** @type {Map<string, never>} */ (books), "kind.door")]);
}

/**
 * The item of a kind of door a book describes, its figures read at the row's spans.
 * @param {DoorRow} row
 * @param {{fields: Record<string, unknown>}} node
 * @param {string} id
 */
export function bindDoor({ name, cite, statedDoor }, node, id) {
  const figures = doorFigures(statedDoor, figureTexts(node.fields)[0], (n) => doorRows().find(({ ordinal }) => ordinal === n)?.batter ?? null);
  return {
    name: printedNameOf(node, name), type: DOOR_ITEM_TYPE, img: DOOR_IMG,
    system: { ...figures, description: /** @type {string} */ (entryText(node, id, cite)) },
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, book: bookOfCookbookId(id), kind: "kind.door", cite }, { run: false }) } },
  };
}

/** The door kind's spec for the shared loop (`entry-import.mjs`). */
const DOORS = {
  label: "doors", noun: "door", type: DOOR_ITEM_TYPE,
  serves: () => true, node: nodeOfPress, build: bindDoor, policy: REPAIR.door,
  folder: (/** @type {string} */ id) => doorFolder(id, bookOf(cookbookEntry(id))),
};

/**
 * GM: import the kinds of door the open books describe; `repair` writes the held ones over in place.
 * @param {{only?: Set<string>|null, books?: string[]|null, repair?: object|null}} [options]
 * @returns {Promise<unknown>} the Items made
 */
export async function importBookDoors({ only = null, books = null, repair = null } = {}) {
  const { sessionDocs } = /** @type {{sessionDocs: Map<string, unknown>}} */ (/** @type {unknown} */ (ctx));
  const rows = doorEntries().filter(([id]) => {
    const book = bookOfCookbookId(id);
    return book && sessionDocs.has(book) && (!books || books.includes(book)) && (!only || only.has(id));
  });
  if (!rows.length) return [];
  const made = await importEntries({ ...DOORS, entries: () => rows }, { repair });
  for (const [id, row] of rows) {
    await pausePoint();
    await pictureDoor(id, row);
  }
  return made;
}

/**
 * Puts the book's picture of this kind of door on its item, where the row names one and the item still holds the default.
 * @param {string} id
 * @param {DoorRow} row
 */
export async function pictureDoor(id, row) {
  if (!row.fields.art) return;
  /** @type {unknown} */
  const held = await importedItem(id);
  const door = /** @type {{img: string, update: (changes: object) => Promise<unknown>}|null} */ (held);
  if (door?.img !== DOOR_IMG) return;
  /** @type {unknown} */
  const img = await entryPicture(id, row, { fields: {} }, bookOfCookbookId(id));
  if (img) await door.update({ img });
}

/**
 * A map's traced walls with its doors pointed at the types this world or its library holds.
 * @param {unknown} walls
 * @param {unknown} extraction
 */
export const wallsWithDoors = (walls, extraction) => typedDoors(
  /** @type {import("../door-dots.mjs").Traced[]|null} */ (walls),
  /** @type {import("../door-dots.mjs").DoorMap} */ (extraction),
  async (id) => {
    /** @type {unknown} */
    const held = await importedItem(id);
    return /** @type {{uuid: string}|null} */ (held)?.uuid ?? id;
  },
  importedKey,
);

/** @typedef {{gridPixels: number, toScene: (x: number, y: number) => [number, number]}} Frame the frame a map's picture is placed by */

/**
 * A map's walls as the scene stores them, and apart from them the doors it states with no walls traced.
 * @param {{walls: unknown, extraction: unknown, frame: unknown, levelIds: string[]|null}} map
 * @returns {Promise<{wallData: object[], lone: object[]}>}
 */
export async function doorWalls({ walls, extraction, frame, levelIds }) {
  const placed = /** @type {Frame} */ (frame);
  const laid = async (/** @type {unknown} */ segments) => wallSources((await wallsWithDoors(segments, extraction)) ?? [], placed, levelIds);
  return { wallData: await laid(walls), lone: await laid(standingDoors(/** @type {import("../door-dots.mjs").DoorMap} */ (extraction))) };
}
