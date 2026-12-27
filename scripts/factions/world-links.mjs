// @ts-check
/* global game, Hooks, foundry */
/**
 * An organisation brought in from a compendium names its seat, its holdings and the organisations it has
 * dealings with where they stand there. Once the world holds a copy of one, the organisation names the copy.
 */
import { MODULE_ID, FACTION_TYPE } from "./constants.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";
import { unswitched } from "../lib/automations.mjs";
import { isPrimaryGM } from "../lib/util.mjs";

/** @typedef {{uuid: string}} Named */
/** @typedef {{id: string, type: string, system: {toObject: () => {seatUuid?: string, holdings?: Named[], relations?: Named[]}}}} House */

/** How long the documents of one import are waited for, in milliseconds: a map brings many places. */
const SETTLE_MS = 100;

/**
 * What an organisation's links become where the world holds a copy of what they name; empty where nothing changes.
 * @param {{seatUuid?: string, holdings?: Named[], relations?: Named[]}} system
 * @param {Map<string, string>} copies the uuid of each world copy, by the uuid of what it is a copy of
 * @returns {Record<string, unknown>}
 */
export function worldLinks({ seatUuid = "", holdings = [], relations = [] }, copies) {
  /** @type {Record<string, unknown>} */
  const change = {};
  const seat = copies.get(seatUuid);
  if (seat) change["system.seatUuid"] = seat;
  for (const [key, rows] of Object.entries({ holdings, relations })) {
    if (rows.some(({ uuid }) => copies.has(uuid))) change[`system.${key}`] = rows.map((row) => ({ ...row, uuid: copies.get(row.uuid) ?? row.uuid }));
  }
  return change;
}

/** Point every organisation of the world at the world's own copies. */
async function joinWorld() {
  /** @type {Map<string, string>} */
  const copies = new Map();
  for (const actor of game.actors) {
    const source = actor._stats.compendiumSource;
    const type = String(actor.type);
    if (source && (type === LOCATION_TYPE || type === FACTION_TYPE) && !copies.has(source)) copies.set(source, actor.uuid);
  }
  const houses = /** @type {House[]} */ (/** @type {unknown} */ (game.actors.filter((actor) => String(actor.type) === FACTION_TYPE)));
  const changes = houses.map((house) => ({ _id: house.id, ...worldLinks(house.system.toObject(), copies) })).filter((change) => Object.keys(change).length > 1);
  if (changes.length > 0) await foundry.documents.Actor.implementation.updateDocuments(/** @type {never} */ (changes));
}

/** Watch for a place or an organisation brought into the world, whichever comes first. */
export function installWorldLinks() {
  const join = foundry.utils.debounce(() => {
    joinWorld().catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | an organisation's places could not be linked`, error);
    });
  }, SETTLE_MS);
  Hooks.on("createActor", unswitched((actor) => {
    const type = String(actor.type);
    if (isPrimaryGM() && !actor.pack && actor._stats.compendiumSource && (type === LOCATION_TYPE || type === FACTION_TYPE)) join();
  }));
}
