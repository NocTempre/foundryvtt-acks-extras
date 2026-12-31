// @ts-check
/* global game */
/**
 * The socket on a place's sheet (Factions tab) for the faction whose ground the
 * place is. It holds no value of its own: the faction's holdings do
 * (`factions/standing.mjs` `groundHolder`), so the place reads the same from the
 * faction's sheet. What the place is inside of stands in for an empty one.
 */
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { ancestorUuids } from "../lib/place-logic.mjs";
import { placeIndex, resolvePlaceSync } from "../lib/place.mjs";
import { makeLoc } from "../lib/util.mjs";
import { NOBODY } from "../factions/constants.mjs";
import { groundHolder, holdingOf, isFaction, isNobodysGround, setGroundHolder } from "../factions/standing.mjs";
import { allFactions } from "../lib/faction-kind.mjs";

/** @typedef {import("../factions/standing.mjs").Holder & {img: string}} Faction */
/** @typedef {import("../factions/standing.mjs").Ground} Place */

const GROUND_PREFIX = "ACKS-LOCATION.place.ground";
const loc = makeLoc(GROUND_PREFIX);
const KEY = "ground";

const worldFactions = () => /** @type {Faction[]} */ (/** @type {unknown} */ (allFactions()));

/**
 * What an empty socket says: the faction of the nearest place around it, if any.
 * @param {Place} place
 */
function hintOf(place) {
  for (const uuid of ancestorUuids(place.uuid, placeIndex())) {
    const around = /** @type {Place | null} */ (/** @type {unknown} */ (resolvePlaceSync(uuid)));
    const holder = /** @type {Faction | null} */ (groundHolder(around));
    if (isNobodysGround(around)) break;
    if (around && holder) return loc("from", { faction: holder.name, place: around.name });
  }
  return loc("drop");
}

/**
 * What the sheet draws, or null for a seat that is no Judge.
 * @param {{actor: Place, isEditable: boolean}} sheet
 */
export function groundSocketView({ actor, isEditable }) {
  if (!game.user.isGM) return null;
  const holder = /** @type {Faction | null} */ (groundHolder(actor));
  const nobody = isNobodysGround(actor);
  const seat = holder !== null && !holdingOf(holder, actor.uuid);
  return socketView({
    key: KEY, legend: loc("legend"), icon: "fa-flag", uuid: nobody ? NOBODY : holder?.uuid ?? "", name: nobody ? loc("nobody") : "", caption: seat ? loc("seat") : "", hint: hintOf(actor),
    editable: isEditable, removable: !seat, listed: true,
  });
}

/**
 * Wire the socket. What it writes is the faction's, so the place's window is drawn again by hand.
 * @param {{actor: Place, element: HTMLElement, isEditable: boolean, render: () => Promise<unknown>}} sheet
 */
export function bindGroundSocket(sheet) {
  const { actor, element, isEditable } = sheet;
  if (!game.user.isGM) return;
  bindSockets(element, {
    [KEY]: {
      takes: (doc) => isFaction(doc) && worldFactions().some((f) => f.uuid === doc.uuid),
      refusal: loc("refused"),
      choices: () => [{ uuid: NOBODY, name: loc("nobody") }, ...worldFactions().map(({ uuid, name, img }) => ({ uuid, name, img }))],
      write: async (uuid) => {
        await setGroundHolder(actor, uuid === NOBODY ? NOBODY : worldFactions().find((f) => f.uuid === uuid) ?? null);
        await sheet.render();
      },
    },
  }, { editable: isEditable });
}
