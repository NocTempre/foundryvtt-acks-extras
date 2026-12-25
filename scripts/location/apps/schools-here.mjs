// @ts-check
/* global game, Actor, CONST */
/** The gladiator schools seated at a place, as its sheet lists them: a drop seats one here and the X unseats it, while the school itself stays a faction. */
import { LANG_PREFIX } from "../constants.mjs";
import { fighterAt } from "../games/record.mjs";
import { kept } from "../school/logic.mjs";
import { allSchools, isSchool, living, storedSchool } from "../school/store.mjs";
import { FACTION_TYPE } from "../../factions/constants.mjs";
import { bindSockets, socketListView } from "../../lib/document-socket.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {{actor: Actor.Stored, element: HTMLElement, isEditable: boolean}} Sheet */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
const SOCKET = "schoolsHere";

/**
 * The schools of a place this seat may open.
 * @param {Actor.Stored} place
 */
const seated = (place) => allSchools().filter((house) => house.system.seatUuid === place.uuid && house.testUserPermission(/** @type {never} */ (game.user), CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED));

/**
 * What the place's sheet lists, or null for a player with nothing to read there.
 * @param {Actor.Stored} place
 */
export function schoolsHere(place) {
  const houses = seated(place);
  const editable = game.user.isGM && !place.pack;
  if (houses.length === 0 && !editable) return null;
  const rows = houses.map((house) => {
    const { keeper, fighters } = storedSchool(house);
    return { uuid: house.uuid, name: house.name, img: house.img ?? "", caption: [fighterAt(keeper)?.name, loc("fighters", { n: kept(living(fighters)).length })].filter(Boolean).join(", ") };
  });
  return { editable, bucket: socketListView({ key: SOCKET, legend: loc("here"), icon: "fa-hand-fist", hint: loc("hereDrop"), editable, listed: true, rows }) };
}

/**
 * Wire the list.
 * @param {Sheet} sheet
 */
export function bindSchoolsHere({ actor: place, element }) {
  const seat = async (/** @type {string} */ uuid, /** @type {string} */ seatUuid) => {
    await fighterAt(uuid)?.update(/** @type {never} */ ({ "system.seatUuid": seatUuid }));
  };
  bindSockets(element, { [SOCKET]: {
    takes: (doc) => doc.documentName === "Actor" && isSchool(/** @type {never} */ (doc)), refusal: loc("notASchool"),
    choices: () => allSchools().filter(({ system }) => system.seatUuid !== place.uuid).map(({ uuid, name, img }) => ({ uuid, name, img })),
    write: (uuid) => seat(uuid, place.uuid),
    remove: (at) => seat(seated(place)[at]?.uuid ?? "", ""),
  } }, { editable: game.user.isGM && !place.pack });
}

/** The press that founds a school at a place and opens it. AppV2 calls it with the sheet as `this`. */
export const SCHOOLS_HERE_ACTIONS = {
  /** @this {Sheet} */
  async foundSchool() {
    const { actor: place } = this;
    if (!game.user.isGM) return;
    const data = { name: loc("founded", { place: place.name }), type: FACTION_TYPE, folder: place.folder?.id ?? null, system: { kind: "school", seatUuid: place.uuid } };
    const house = /** @type {{sheet?: {render: (options: object) => unknown} | null} | undefined} */ (/** @type {unknown} */ (await Actor.create(/** @type {never} */ (data))));
    house?.sheet?.render({ force: true });
  },
};
