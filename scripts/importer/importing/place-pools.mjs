// @ts-check
/* global game, CONST, RollTable */
/**
 * Importing runtime: the soldiers a block's rooms draw without putting back (`../transforms/place-pools.mjs`). They
 * become a roll table, one row a kind, its weight how many there are, linked to the block; each room gets the number
 * it draws. It fills what is empty: a table linked by hand, a number set by hand and the bodies drawn are left alone.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import * as poolRecords from "../transforms/place-pools.mjs";
import { roomOccupants } from "../transforms/place-rooms.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import { data, stampForEntry } from "./state.mjs";
import { createDoc, importedActor, targetFolder } from "./target.mjs";
import { statLineCreature } from "./adventure-places.mjs";

/** @typedef {import("../transforms/place-pools.mjs").PoolStated} PoolStated */
/** @typedef {import("../transforms/place-pools.mjs").Read} Read */
/** @typedef {import("../transforms/place-pools.mjs").LineRead} LineRead */
/** @typedef {{cite: string, pool?: PoolStated}} Row */
/** @typedef {{uuid: string, name: string, img: string}} Linked */
/** @typedef {Linked & {system: {pool: {tableUuid: string, draws: number}}, update: (change: object) => Promise<unknown>}} Place */
/** @typedef {{type: string, name: string, img: string, documentUuid: string, description: string, weight: number, range: [number, number]}} PoolRow */

const SPEC = Object.freeze({ label: "draw pools", noun: "draw pool", serves: poolRecords.serves, node: poolRecords.nodeOf });

/** @type {(id: string) => Promise<Place|null>} */
const placeOf = async (id) => /** @type {Place|null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));

/**
 * The entries a pool reads; null where one of them can't be read here, so that no pool is filled in part.
 * @param {PoolStated} pool
 * @returns {Promise<Map<string, {fields: object}>|null>}
 */
async function nodesOf(pool) {
  const nodes = new Map();
  for (const id of poolRecords.entriesOf(pool)) {
    const { node } = listed(SPEC, id) ? await pressedNode(id, SPEC) : { node: null };
    if (!node) return null;
    nodes.set(id, node);
  }
  return nodes;
}

/**
 * The table's rows, each the creature its stat line made.
 * @param {string} bookId
 * @param {LineRead[]} lines
 * @param {Map<string, {fields: object}>} nodes
 * @returns {Promise<PoolRow[]>}
 */
async function rowsOf(bookId, lines, nodes) {
  const make = /** @type {(book: string, place: string, occ: object, node: object, run: object) => Promise<Linked|null>} */ (/** @type {unknown} */ (statLineCreature));
  const run = { tally: { creatures: 0 }, created: { creatures: [] } };
  /** @type {PoolRow[]} */
  const rows = [];
  let past = 0;
  for (const { of, index, count, trunk } of lines) {
    const node = nodes.get(of) ?? { fields: {} };
    const [occupant] = roomOccupants(of, { occupants: [{ index }] }, node.fields);
    const creature = occupant ? await make(bookId, of, occupant, node, run) : null;
    if (!creature) continue;
    const description = game.i18n.format(`${LANG_PREFIX}.ui.poolTrunk`, { held: trunk });
    rows.push({ type: CONST.TABLE_RESULT_TYPES.DOCUMENT, name: creature.name, img: creature.img, documentUuid: creature.uuid, description, weight: count, range: [past + 1, past + count] });
    past += count;
  }
  return rows;
}

/**
 * The block's table: the one an earlier import made, else a new one.
 * @param {string} bookId
 * @param {string} id
 * @param {{cite: string, name: string, rows: () => Promise<PoolRow[]>}} block
 * @param {(id: string) => Promise<{uuid: string}|null>} tableOf
 */
async function tableFor(bookId, id, { cite, name, rows }, tableOf) {
  const tableId = `${id}-pool`;
  const held = await tableOf(tableId);
  if (held) return held;
  const results = await rows();
  const last = results.at(-1);
  if (!last) return null;
  const folder = /** @type {{id: string}|null} */ (await targetFolder("RollTable", bookId));
  /** @type {unknown} */
  const made = await createDoc(RollTable, {
    name: game.i18n.format(`${LANG_PREFIX}.ui.poolTable`, { place: name }),
    folder: folder?.id ?? null,
    formula: `1d${last.range[1]}`,
    results,
    flags: { [MODULE_ID]: { cookbook: stampForEntry({}, { id: tableId, cite, book: bookId, kind: "kind.rolltable" }) } },
  });
  return /** @type {{uuid: string}|null} */ (made);
}

/**
 * @param {string} bookId
 * @param {string} id the block
 * @param {{cite: string, pool: PoolStated}} row
 * @param {(id: string) => Promise<{uuid: string}|null>} tableOf
 */
async function fillPool(bookId, id, { cite, pool }, tableOf) {
  const block = await placeOf(id);
  if (!block) return;
  const rooms = (await Promise.all(pool.rooms.map(placeOf))).filter((room) => room !== null).filter((room) => !room.system.pool.draws);
  const linked = Boolean(block.system.pool.tableUuid);
  if (linked && !rooms.length) return;
  const nodes = await nodesOf(pool);
  if (!nodes) return;
  const { lines, draws } = poolRecords.statedPool(id, pool, new Map([...nodes].map(([at, { fields }]) => [at, fields])));
  if (!linked) {
    const table = await tableFor(bookId, id, { cite, name: block.name, rows: () => rowsOf(bookId, lines, nodes) }, tableOf);
    if (!table) return;
    await block.update({ "system.pool.tableUuid": table.uuid });
  }
  if (draws) for (const room of rooms) await room.update({ "system.pool.draws": draws, "system.pool.night": pool.night === true });
}

/**
 * Fill every pool a book prints.
 * @param {string} bookId
 * @param {(id: string) => Promise<{uuid: string}|null>} tableOf the imported table of a cookbook id
 */
export async function fillPools(bookId, tableOf) {
  const entries = /** @type {Map<string, {entries?: Record<string, Row>}>} */ (data.books).get(bookId)?.entries ?? {};
  for (const [id, { cite, pool }] of Object.entries(entries)) if (pool) await fillPool(bookId, id, { cite, pool }, tableOf);
}
