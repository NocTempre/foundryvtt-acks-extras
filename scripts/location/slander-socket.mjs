// @ts-check
/**
 * The two sockets of a line of slander on a place's sheet: whom it is about,
 * empty for everyone in town, and who spreads it. What the first holds says how
 * far the line reaches: a party's own actor stands for the whole party.
 */
import { actorSocket, BEING_TYPES, makeActorLabel } from "../lib/actor-socket.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { makeLoc } from "../lib/util.mjs";
import { PARTY_TYPE } from "../lib/formation-kind.mjs";
import { editPlaceList } from "../henchmen/apps/refused.mjs";
import { marketRows } from "../henchmen/engine/market-lists.mjs";

/** @typedef {{id: string, subject: {scope: string, uuid: string}, npcUuid: string, npcName: string}} Slander */
/** @typedef {Actor.Stored} Place */

const LANG_PREFIX = "ACKS-HENCHMEN.location";
const loc = makeLoc(LANG_PREFIX);
const SUBJECTS = Object.freeze([...BEING_TYPES, PARTY_TYPE]);

/** @type {(actor: Place) => Slander[]} */
const slanderOf = (actor) => /** @type {Slander[]} */ (/** @type {unknown} */ (marketRows(actor, "slander")));

/**
 * The rows the sheet draws, each with its sockets.
 * @param {{actor: Place, isEditable: boolean}} sheet
 */
export const slanderView = ({ actor, isEditable }) => slanderOf(actor).map((row, index) => ({
  ...row, index,
  about: socketView({ key: `about-${row.id}`, legend: loc("slanderAbout"), uuid: row.subject.uuid, hint: loc("slanderScopeAll"), editable: isEditable, listed: true }),
  by: socketView({ key: `by-${row.id}`, legend: loc("slanderNpc"), uuid: row.npcUuid, word: row.npcName, hint: loc("slanderNpcDrop"), editable: isEditable, listed: true, makeLabel: makeActorLabel(loc("slanderNpc")) }),
}));

/**
 * Wire the sockets of every line drawn.
 * @param {{actor: Place, element: HTMLElement, isEditable: boolean, submit: () => Promise<unknown>}} sheet
 */
export function bindSlander({ actor, element, isEditable }) {
  const keep = (/** @type {object} */ row) => editPlaceList(actor, "patchRows", { list: "slander", rows: [row] });
  /** @type {[string, import("../lib/document-socket.mjs").Socket][]} */
  const sockets = slanderOf(actor).flatMap(({ id, npcName }) => [
    [`about-${id}`, actorSocket({
      types: SUBJECTS,
      write: (uuid, doc) => keep({ id, subject: { scope: scopeOf(uuid, doc), uuid } }),
    })],
    [`by-${id}`, actorSocket({ name: npcName, write: (uuid, doc) => keep({ id, npcUuid: uuid, npcName: doc?.name ?? "" }) })],
  ]);
  bindSockets(element, Object.fromEntries(sockets), { editable: isEditable });
}

/**
 * How far a line about this subject reaches.
 * @param {string} uuid
 * @param {unknown} doc
 */
function scopeOf(uuid, doc) {
  if (!uuid) return "all";
  return /** @type {{type?: string} | null} */ (doc)?.type === PARTY_TYPE ? "party" : "character";
}
