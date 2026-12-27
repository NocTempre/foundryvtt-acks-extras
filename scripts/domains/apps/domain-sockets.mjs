// @ts-check
/**
 * Who and what a domain's record names, as sockets: its ruler and its liege in
 * the frame, the places it holds, its vassals and who rules them, and the
 * monsters that have come. A name an import or a record gives with no document
 * behind it stands in the socket as a name, until a hand fills the socket.
 * The views are what the sheet's context draws; `bindDomainSockets` wires them.
 */
import { DOMAIN_TYPE, LANG_PREFIX } from "../constants.mjs";
import { holdsPlace, isDomain, wouldCycle } from "../domains.mjs";
import { charterSockets } from "./charter-board.mjs";
import { structureSocket } from "./structure-list.mjs";
import { joinVassal, placeRow, putLiege, putPlace, putRuler, writeRow } from "./domain-writers.mjs";
import { actorSocket, makeActorLabel } from "../../lib/actor-socket.mjs";
import { GROUP_TYPE, TEMPLATE_TYPE } from "../../lib/constants.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { creatureOrGroupChoices, creatureOrVariantChoices, variantAt } from "../../lib/library-choices.mjs";
import { isLocation } from "../../lib/place.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LOCATION_TYPE } from "../../location/constants.mjs";

/** @typedef {import("../../lib/document-socket.mjs").Linked} Linked */
/** @typedef {import("../../lib/document-socket.mjs").Socket} Socket */
/** @typedef {import("./domain-writers.mjs").Named} Named */
/** @typedef {import("./domain-writers.mjs").VassalRow} VassalRow */
/** @typedef {import("./domain-writers.mjs").Domain} Domain */
/** @typedef {import("./domain-writers.mjs").Sheet} Sheet */

const loc = makeLoc(LANG_PREFIX);
/** What the plus makes of what comes at a domain: one creature, or a group of them. */
const RAIDER_TYPES = Object.freeze(["monster", GROUP_TYPE]);

/** The key a row's socket is wired by. */
const keyOf = (/** @type {string} */ list, /** @type {string} */ id) => `${list}-${id}`;

/**
 * The two sockets of the frame.
 * @param {Domain} actor
 * @param {boolean} editable
 */
function frameSockets({ system: sys }, editable) {
  const ruler = loc("field.ruler");
  const liege = loc("field.liege");
  return [
    socketView({ key: "ruler", legend: ruler, icon: "fa-crown", uuid: sys.rulerUuid, word: sys.rulerName, hint: loc("frame.noRuler"), editable, listed: true, makeLabel: makeActorLabel(ruler) }),
    socketView({ key: "liege", legend: liege, icon: "fa-sitemap", uuid: sys.parentUuid, word: sys.liegeName, hint: loc("frame.noLiege"), editable, listed: true, makeLabel: makeActorLabel(liege) }),
  ];
}

/**
 * The socket of a held place. The plus makes the place a name stands for.
 * @param {Named} row
 * @param {boolean} editable
 */
function placeSocket(row, editable) {
  const legend = loc("field.place");
  return socketView({ key: keyOf("place", row.id), legend, uuid: row.uuid, word: row.name || loc("sheet.unnamed"), editable, removable: false, listed: true, makeLabel: row.uuid ? "" : makeActorLabel(legend) });
}

/** The socket a further place is dropped into. */
const addPlaceSocket = () => socketView({ key: "addPlace", legend: loc("sheet.addPlace"), icon: "fa-city", hint: loc("hint.placeDrop"), listed: true, makeLabel: makeActorLabel(loc("field.place")) });

/** The socket a further vassal domain is dropped into. */
const addVassalSocket = () => socketView({ key: "addVassal", legend: loc("sheet.addVassal"), icon: "fa-sitemap", hint: loc("hint.vassalDrop"), listed: true, makeLabel: makeActorLabel(loc("field.vassal")) });

/**
 * The sockets of a vassal kept as a line: the domain it becomes, and its ruler.
 * @param {VassalRow} row
 * @param {boolean} editable
 */
function vassalSockets(row, editable) {
  const ruler = loc("field.ruler");
  return {
    domain: socketView({ key: keyOf("vassal", row.id), legend: loc("field.vassal"), word: row.name || loc("sheet.unnamed"), editable, removable: false, listed: true }),
    ruler: socketView({ key: keyOf("vassalRuler", row.id), legend: ruler, uuid: row.rulerUuid, word: row.rulerName, editable, listed: true, makeLabel: makeActorLabel(ruler) }),
  };
}

/**
 * The socket of a group that has come. One of a family's variants shows its own name, not the family's.
 * @param {Named} row
 * @param {boolean} editable
 */
function raiderSocket(row, editable) {
  const legend = loc("incursion.field.name");
  const { type } = /** @type {{type?: string}} */ (fromUuidSync(/** @type {never} */ (row.uuid)) ?? {});
  return socketView({ key: keyOf("raider", row.id), legend, uuid: row.uuid, word: row.name, name: type === TEMPLATE_TYPE ? row.name : "", editable, removable: false, listed: true, makeLabel: makeActorLabel(legend) });
}

/**
 * Every socket the sheet draws: the frame's, a row's by its id, and for a seat that may edit the two that take one more.
 * @param {Sheet} sheet
 */
export function domainSockets({ actor, isEditable }) {
  const { holdings, encounters, vassalRows } = actor.system;
  return {
    frame: frameSockets(actor, isEditable),
    places: Object.fromEntries(holdings.map((row) => [row.id, placeSocket(row, isEditable)])),
    vassals: Object.fromEntries(vassalRows.map((row) => [row.id, vassalSockets(row, isEditable)])),
    raiders: Object.fromEntries(encounters.map((row) => [row.id, raiderSocket(row, isEditable)])),
    ...(isEditable ? { addPlace: addPlaceSocket(), addVassal: addVassalSocket() } : {}),
  };
}

/**
 * A socket for another domain: one the seat may see, that closes no loop.
 * @param {(domain: Actor.Stored) => boolean} fits
 * @param {Socket["write"]} write
 * @param {object} [data] what a new one starts with
 * @returns {Socket}
 */
function domainSocket(fits, write, data = {}) {
  return actorSocket({ write, takes: /** @type {(doc: object) => boolean} */ (isDomain), refusal: loc("sheet.notADomain"), types: [DOMAIN_TYPE], fits, data });
}

/**
 * The sockets of the frame, and the two that take one more.
 * @param {Sheet} sheet
 * @returns {Record<string, Socket>}
 */
function oneOfEach(sheet) {
  const { actor } = sheet;
  const others = (/** @type {Actor.Stored} */ domain) => domain.uuid !== actor.uuid;
  return {
    ruler: actorSocket({ write: (_uuid, doc) => putRuler(sheet, doc), refusal: loc("sheet.notRuler") }),
    liege: domainSocket((domain) => others(domain) && !wouldCycle(actor, domain), (_uuid, doc) => putLiege(actor, doc)),
    addVassal: domainSocket(
      (domain) => others(domain) && domain.isOwner && /** @type {Domain} */ (domain).system.parentUuid !== actor.uuid && !wouldCycle(domain, actor),
      (_uuid, doc) => putLiege(/** @type {Domain} */ (doc), actor),
    ),
    structures: structureSocket(actor),
    addPlace: placeSocketOf((_uuid, doc) => putPlace(sheet, doc)),
  };
}

/**
 * A socket for a place no domain holds.
 * @param {Socket["write"]} write
 * @param {Socket["make"]} [make]
 * @returns {Socket}
 */
function placeSocketOf(write, make) {
  const socket = actorSocket({ write, takes: /** @type {(doc: object) => boolean} */ (isLocation), refusal: loc("sheet.notAPlace"), types: [LOCATION_TYPE], fits: (place) => !holdsPlace(place) });
  return make ? { ...socket, make } : socket;
}

/**
 * The socket a group that has come is put in: its list offers the world's and the library's creatures and groups, and the variants of a family.
 * @param {Sheet} sheet
 * @param {Named} row
 * @returns {Socket}
 */
function raiderPut(sheet, { id, name }) {
  const socket = actorSocket({
    types: RAIDER_TYPES, name,
    write: async (key, doc) => {
      const variant = key && !key.includes(".") ? await variantAt(key) : null;
      await writeRow(sheet, "encounters", id, variant ? { uuid: variant.uuid, name: variant.name } : { uuid: key, name: doc?.name ?? "" });
    },
  });
  return { ...socket, choices: () => creatureOrVariantChoices(creatureOrGroupChoices) };
}

/**
 * The sockets of the domain's rows, each by its row's id.
 * @param {Sheet} sheet
 * @returns {Record<string, Socket>}
 */
function ofRows(sheet) {
  const { actor } = sheet;
  const { holdings, encounters, vassalRows } = actor.system;
  /** @type {[string, Socket][]} */
  const places = holdings.map(({ id }) => [keyOf("place", id), placeSocketOf((_uuid, doc) => putPlace(sheet, doc, id), async () => {
    await placeRow(sheet, id);
    return null;
  })]);
  /** @type {[string, Socket][]} */
  const raiders = encounters.map((row) => [keyOf("raider", row.id), raiderPut(sheet, row)]);
  /** @type {[string, Socket][]} */
  const vassals = vassalRows.flatMap(({ id, rulerName }) => [
    [keyOf("vassal", id), domainSocket((domain) => domain.uuid !== actor.uuid && domain.isOwner && !wouldCycle(domain, actor), (_uuid, doc) => joinVassal(sheet, id, doc))],
    [keyOf("vassalRuler", id), actorSocket({ name: rulerName, write: (uuid, doc) => writeRow(sheet, "vassalRows", id, { rulerUuid: uuid, rulerName: doc?.name ?? "" }) })],
  ]);
  return Object.fromEntries([...places, ...raiders, ...vassals]);
}

/**
 * Wire every socket the sheet has drawn; a reader's open what they hold.
 * @param {Sheet} sheet
 */
export function bindDomainSockets(sheet) {
  bindSockets(sheet.element, { ...oneOfEach(sheet), ...ofRows(sheet), ...charterSockets(/** @type {never} */ (sheet)) }, { editable: sheet.isEditable });
}
