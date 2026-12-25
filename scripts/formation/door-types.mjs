// @ts-check
/* global fromUuid, fromUuidSync */
/**
 * What a kind of door is worth to the hands on it: an `acks-extras.door` Item
 * (`data/door-data.mjs`) a door on a map points at. The wall keeps the item's
 * uuid, or the importer's id for one not imported yet. A door whose wall holds
 * only a row of the imported door grid (RR p. 266) reads that row instead.
 */
import { DOOR_FLAG, DOOR_ITEM_TYPE, MODULE_ID } from "./constants.mjs";
import { cookbookRow, libraryRows } from "../lib/library.mjs";

/** @typedef {{count: number, unit: string, tool: string}} Batter how long a door takes to batter down, and with what */
/**
 * @typedef {object} DoorType
 * @property {string} ref the uuid the wall can point at, "" for a row of the door grid
 * @property {string} name
 * @property {string} img
 * @property {number} forceMod added to the throw that forces it
 * @property {{single: number|null, double: number|null}} helpers how many may help; null is the general rule
 * @property {boolean} helpersAdd each helper adds their own Strength bonus, in place of the general rule for a pair
 * @property {number|null} openChance the chance in a hundred that it stands open when it is come upon
 * @property {Batter|null} batter
 * @property {number|null} ordinal its row of the door grid, where it is read from one
 */
/** @typedef {{key: string, ordinal: number, label: string, batter: Batter|null}} GridRow */
/** @typedef {{uuid?: string|null, name?: string, img?: string|null, type?: string, system?: Record<string, unknown>}} Held */

/** The picture of a type that has none of its own: core's closed door. */
export const DOOR_IMG = "icons/svg/door-closed-outline.svg";

/** How many may help where the type states nothing: a partner (RR p. 267). */
const GENERAL_HELPERS = 1;
/** The unit words a battering can be counted in. */
export const BATTER_UNITS = Object.freeze(["turn", "round"]);

/**
 * A battering as a type or a grid row states it, or null for anything short of a time and a tool.
 * @param {unknown} raw
 * @returns {Batter|null}
 */
export function batterOf(raw) {
  const { count, unit = "", tool } = /** @type {Partial<Batter>} */ (raw ?? {});
  const n = Number(count);
  const by = typeof tool === "string" ? tool.trim() : "";
  return Number.isFinite(n) && n > 0 && BATTER_UNITS.includes(unit) && by ? { count: n, unit, tool: by } : null;
}

/**
 * A whole number at or above nought, or null.
 * @param {unknown} raw
 */
const wholeOf = (raw) => (raw != null && raw !== "" && Number.isInteger(Number(raw)) && Number(raw) >= 0 ? Number(raw) : null);

/**
 * The type an item states; an index row carries the same figures (`LIBRARY_INDEX_FIELDS`).
 * @param {Held} doc
 * @returns {DoorType}
 */
export function typeOfItem({ uuid, name = "", img, system = {} }) {
  const helpers = /** @type {{single?: unknown, double?: unknown}} */ (system["helpers"] ?? {});
  return {
    ref: uuid ?? "", name, img: img ?? "", forceMod: Number(system["forceMod"]) || 0,
    helpers: { single: wholeOf(helpers.single), double: wholeOf(helpers.double) },
    helpersAdd: system["helpersAdd"] === true, openChance: wholeOf(system["openChance"]), batter: batterOf(system["batter"]), ordinal: null,
  };
}

/**
 * A row of the door grid as a type: its battering, and the general rule for the rest.
 * @param {GridRow} row
 * @returns {DoorType}
 */
export const typeOfRow = ({ label, ordinal, batter }) => ({ ...typeOfItem({ name: label }), batter, ordinal });

/**
 * The uuid a wall's reference stands for: its own, or that of the library's item carrying the importer's id.
 * @param {string} ref
 */
const uuidOf = (ref) => (ref.split(".").includes("Item") ? ref : cookbookRow("Item", ref)?.uuid ?? "");

/**
 * The door type a reference names, or null for none and for one this seat cannot read.
 * @param {unknown} ref
 * @returns {DoorType|null}
 */
export function doorTypeOf(ref) {
  const uuid = typeof ref === "string" && ref ? uuidOf(ref) : "";
  if (!uuid) return null;
  const doc = /** @type {Held|null} */ (/** @type {unknown} */ (fromUuidSync(uuid, { strict: false })));
  return doc?.type === DOOR_ITEM_TYPE && doc.system ? typeOfItem({ uuid, name: doc.name ?? "", img: doc.img ?? "", system: doc.system }) : null;
}

/**
 * Hold the type a wall points at, so a throw never reads a door as plainer than it is.
 * @param {{getFlag?: (scope: string, key: string) => unknown}|null|undefined} wall
 * @returns {Promise<void>}
 */
export async function doorTypeReady(wall) {
  const { type } = /** @type {{type?: unknown}} */ (wall?.getFlag?.(MODULE_ID, DOOR_FLAG) ?? {});
  const uuid = typeof type === "string" && type ? uuidOf(type) : "";
  if (uuid) await fromUuid(/** @type {`Item.${string}`} */ (uuid));
}

/**
 * How many may help at a door of this type.
 * @param {DoorType|null} type
 * @param {boolean} [double] a door of two leaves
 * @returns {number}
 */
export const helperLimit = (type, double = false) => (double ? type?.helpers.double : null) ?? type?.helpers.single ?? GENERAL_HELPERS;

/** Every door type the world and its library hold, as a socket's list offers them. */
export const doorTypeRows = () => libraryRows("Item", (row) => row.type === DOOR_ITEM_TYPE)
  .map(({ uuid, name = "", img }) => ({ uuid: uuid ?? "", name, img: img ?? "" }))
  .sort((a, b) => a.name.localeCompare(b.name));
