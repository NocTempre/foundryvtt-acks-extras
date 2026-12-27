// @ts-check
/* global game, foundry, fromUuid, RollTable, CONST */
/**
 * The stored side of a place's unrest: its fields read and written, one act at
 * a time, and the encounter table that keeps itself. That table is a world
 * RollTable of the place's own, copied from the one a Judge gives it, so the
 * book's stays as printed. A row keeps its groups on its result's flag; words a
 * hand writes over them on the table's sheet win.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { FLAG_BATTLEMAP } from "../../battlemap/constants.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { keyedLanes } from "../../lib/lanes.mjs";
import { rowText } from "../../lib/table-walk.mjs";
import { docOf, makeLoc, wholeDoc } from "../../lib/util.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";
import { sceneOfLocation } from "../scene-link.mjs";
import { LAIR } from "./fields.mjs";
import { rowForNew } from "./logic.mjs";

/** @typedef {import("./fields.mjs").Unrest} Unrest */
/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./fields.mjs").Lair} Lair */
/** @typedef {import("./logic.mjs").Group} Group */
/** @typedef {import("./logic.mjs").Row} Row */
/** @typedef {{id: string | null, name: string, description: string, range: [number, number], getFlag: (scope: string, key: string) => unknown, update: (data: object) => Promise<unknown>}} ResultLike one row of a table */
/** @typedef {{uuid: string, name: string, documentName: string, img: string | null, formula: string, description: string, apps: object, results: Iterable<ResultLike>, getFlag: (scope: string, key: string) => unknown, update: (data: object) => Promise<unknown>, createEmbeddedDocuments: (type: string, data: object[]) => Promise<unknown>, roll: () => Promise<{roll: Roll, results: ResultLike[]}>}} TableLike a table, as far as this reads it */
/** @typedef {{[K in keyof Unrest]?: Partial<Unrest[K]>}} Patch */

/** The lang root of the unrest's strings. */
export const UNREST_PREFIX = `${LANG_PREFIX}.unrest`;
const loc = makeLoc(UNREST_PREFIX);
const inTurn = keyedLanes();
/** The flag of a table that keeps itself (its place's uuid) and of a result's groups. */
const KEPT_FLAG = "kept";

/**
 * The unrest of a place as plain data, a copy.
 * @param {UnrestPlace} place
 */
export const storedUnrest = (place) => /** @type {{system: {unrest: Unrest}}} */ (/** @type {unknown} */ (place.toObject())).system.unrest;

/**
 * Write some of a place's unrest.
 * @param {UnrestPlace} place
 * @param {Patch} patch
 */
export const writeUnrest = (place, patch) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { unrest: patch } })));

/**
 * One act on a place's unrest, after those before it.
 * @template T
 * @param {UnrestPlace} place
 * @param {(unrest: Unrest) => Promise<T>} work
 * @returns {Promise<T>}
 */
export const act = (place, work) => /** @type {Promise<T>} */ (inTurn(place.uuid, () => work(storedUnrest(place))));

/**
 * Change one lair of a place.
 * @param {UnrestPlace} place
 * @param {string} id
 * @param {Partial<Lair>} patch
 */
export const patchLair = (place, id, patch) => writeUnrest(place, { noise: { lairs: storedUnrest(place).noise.lairs.map((lair) => (lair.id === id ? { ...lair, ...patch } : lair)) } });

/**
 * The name of a document of the world, "" for one that is gone.
 * @param {string} uuid
 */
export const nameOf = (uuid) => /** @type {{name?: string} | null} */ (docOf(uuid))?.name ?? "";

/** The world's time in seconds. */
export const nowTime = () => Math.floor(game.time.worldTime);

/**
 * Which day of a place's unrest a time falls on, the first being 1.
 * @param {Unrest} unrest
 * @param {number | null} [time]
 */
export const dayOf = ({ kept: { began } }, time = nowTime()) => (began === null || time === null ? 1 : Math.max(1, Math.floor(time / secondsPerDay()) - Math.floor(began / secondsPerDay()) + 1));

/**
 * Who a lair holds, as the table writes it: what a hand typed, else its place's own roster.
 * @param {Lair} lair
 */
export function whoIn({ who, uuid }) {
  if (who) return who;
  const place = /** @type {UnrestPlace | null} */ (/** @type {unknown} */ (wholeDoc(uuid)));
  return [...(place?.system.roster ?? [])].map(({ name, quantity }) => `${name.replace(/^(?<head>[^,]+), (?<kind>.+)$/u, "$<kind> $<head>")} (${quantity})`).join(", ");
}

/**
 * The table that keeps itself for a place, null while it has none.
 * @param {UnrestPlace} place
 * @returns {TableLike | null}
 */
export function keptTable(place) {
  const doc = /** @type {TableLike | null} */ (/** @type {unknown} */ (docOf(place.system.unrest.kept.uuid)));
  return doc?.documentName === "RollTable" ? doc : null;
}

/**
 * The place a table keeps itself for, while its switch is on; null for any other table.
 * @param {string} uuid
 * @returns {UnrestPlace | null}
 */
export function placeKeeping(uuid) {
  if (!uuid || !automationOn("automateKeptEncounters")) return null;
  const table = /** @type {Partial<TableLike> | null} */ (/** @type {unknown} */ (docOf(uuid)));
  const held = /** @type {{place?: string} | undefined} */ (table?.getFlag?.(MODULE_ID, KEPT_FLAG));
  const place = /** @type {UnrestPlace | null} */ (/** @type {unknown} */ (wholeDoc(held?.place ?? "")));
  return place?.system.unrest.kept.uuid === uuid ? place : null;
}

/** @param {Group[]} groups */
const joined = (groups) => groups.map(({ text }) => text).join(", ");

/**
 * The groups of one result.
 * @param {ResultLike} result
 * @returns {Group[]}
 */
function groupsOf(result) {
  const text = rowText(/** @type {never} */ (result));
  const { groups = [] } = /** @type {{groups?: Group[]}} */ (result.getFlag(MODULE_ID, KEPT_FLAG) ?? {});
  if (joined(groups) === text) return groups;
  return text ? [{ id: result.id ?? "", text, from: "", lair: "", minds: 0, since: null }] : [];
}

/**
 * The rows of an encounter table, in the order of its die.
 * @param {TableLike | null} table
 * @returns {Row[]}
 */
export const rowsOf = (table) => [...(table?.results ?? [])].map((result) => ({ from: result.range[0], to: result.range[1], groups: groupsOf(result) })).toSorted((a, b) => a.from - b.from);

/** @param {Group[]} groups */
const resultData = (groups) => ({ type: CONST.TABLE_RESULT_TYPES.TEXT, name: "", description: foundry.utils.escapeHTML(joined(groups)), flags: { [MODULE_ID]: { [KEPT_FLAG]: { groups } } } });

/**
 * Write the groups of one row.
 * @param {TableLike} table
 * @param {number} from
 * @param {Group[]} groups
 */
export async function writeRow(table, from, groups) {
  const result = [...table.results].find(({ range }) => range[0] === from);
  if (result) await result.update(resultData(groups));
}

/**
 * Give a place its encounter table: a copy of its own of the one given, which the
 * scene's turn clock then throws on. "" takes the table off and leaves it standing.
 * @param {UnrestPlace} place
 * @param {string} uuid
 * @param {boolean} [over] false leaves a map that throws on another table alone
 */
export const keepTable = (place, uuid, over = true) => act(place, async (unrest) => {
  const scene = /** @type {{update: (data: object) => Promise<unknown>} | null} */ (/** @type {unknown} */ (sceneOfLocation(place) ?? null));
  const path = `flags.${MODULE_ID}.${FLAG_BATTLEMAP}.encounters`;
  const held = /** @type {{tableUuid?: string} | undefined} */ (foundry.utils.getProperty(scene ?? {}, path));
  const given = /** @type {TableLike | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`RollTable.${string}`} */ (uuid)) : null));
  const kept = given && await copyOf(place, given);
  await writeUnrest(place, { kept: { uuid: kept?.uuid ?? "", ...(kept && unrest.kept.began === null ? { began: nowTime() } : {}) } });
  if (scene && (kept ? over || !held?.tableUuid : held?.tableUuid === unrest.kept.uuid)) await scene.update({ [path]: { tableUuid: kept?.uuid ?? "" } });
});

/**
 * Give a place of the world its own copy of the table an import handed it, and its map that table where the map has none.
 * @param {UnrestPlace} place
 */
export async function settleTable(place) {
  const { uuid } = place.system.unrest.kept;
  if (uuid && !place.pack && automationOn("automateKeptEncounters")) await keepTable(place, uuid, false);
}

/**
 * Whether the table a place names is its own copy.
 * @param {UnrestPlace} place
 */
export const ownsTable = (place) => /** @type {{place?: string} | undefined} */ (keptTable(place)?.getFlag(MODULE_ID, KEPT_FLAG))?.place === place.uuid;

/**
 * A table as a place's own; one that already is stays itself.
 * @param {UnrestPlace} place
 * @param {TableLike} given
 */
async function copyOf(place, given) {
  const own = /** @type {{place?: string} | undefined} */ (given.getFlag(MODULE_ID, KEPT_FLAG));
  if (own?.place === place.uuid) return given;
  const results = rowsOf(given).map(({ from, to, groups }) => ({ ...resultData(groups.map((group) => ({ ...group, id: foundry.utils.randomID(), lair: "", since: nowTime() }))), range: [from, to] }));
  return RollTable.create(/** @type {never} */ ({ name: loc("keptName", { place: place.name }), img: given.img, formula: given.formula, description: given.description, results, flags: { [MODULE_ID]: { [KEPT_FLAG]: { place: place.uuid } } } }));
}

/**
 * Add an empty row to the end of a place's table, its die a face larger.
 * @param {TableLike} table
 */
export async function addRow(table) {
  const last = Math.max(0, ...rowsOf(table).map(({ to }) => to));
  await table.createEmbeddedDocuments("TableResult", [{ ...resultData([]), range: [last + 1, last + 1] }]);
  await table.update({ formula: `1d${last + 1}` });
}

/**
 * Put a group on a place's table: on the row named, else where a newcomer goes. A table with no row yet gets its first.
 * @param {UnrestPlace} place
 * @param {Omit<Group, "id" | "since">} group
 * @param {number | null} [from]
 * @returns {Promise<number | null>} the row it stands on, null with no table
 */
export async function addGroup(place, group, from = null) {
  const table = keptTable(place);
  if (table && !rowsOf(table).length) await addRow(table);
  const rows = rowsOf(table);
  const row = rows.find((one) => one.from === from) ?? rowForNew(rows);
  if (!table || !row) return null;
  await writeRow(table, row.from, [...row.groups, { ...group, id: foundry.utils.randomID(), since: nowTime() }]);
  return row.from;
}

/**
 * Take groups off a place's table. Those who lie down again sleep in their lairs; the beaten leave theirs empty.
 * @param {UnrestPlace} place
 * @param {string[]} ids
 * @param {boolean} [asleep]
 * @returns {Promise<Group[]>} those taken off
 */
export async function takeOff(place, ids, asleep = false) {
  const table = keptTable(place);
  /** @type {Group[]} */
  const gone = [];
  for (const { from, groups } of rowsOf(table)) {
    const leave = groups.filter(({ id }) => ids.includes(id));
    if (!table || !leave.length) continue;
    gone.push(...leave);
    await writeRow(table, from, groups.filter(({ id }) => !ids.includes(id)));
  }
  const lairs = new Set(gone.map(({ lair }) => lair).filter(Boolean));
  if (lairs.size) await writeUnrest(place, { noise: { lairs: storedUnrest(place).noise.lairs.map((lair) => (lairs.has(lair.id) ? { ...lair, state: asleep ? LAIR.asleep : LAIR.gone } : lair)) } });
  return gone;
}
