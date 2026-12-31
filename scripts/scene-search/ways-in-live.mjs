/* global game, ui, canvas */
/**
 * The ways in over the real world: the formations, the party's token and the
 * places around it, the session's record, and the notices a Judge reads. The
 * module's wiring calls `configureWaysIn` once at init.
 */
import { getFormation, getFormations, getPartyToken } from "../formation/formation-model.mjs";
import { partyMeant } from "../formation/bring-party.mjs";
import { requestPartyPress } from "../formation/player-requests.mjs";
import { userOwnsMember } from "../formation/membership.mjs";
import { placesAround } from "../location/places-around.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { SEARCH_FLAG, normalizeRecord } from "../treasure/search-logic.mjs";
import { SESSION_REFUSAL } from "./constants.mjs";
import { readSession } from "./session.mjs";
import { sceneReasonText } from "./words.mjs";
import { createWaysIn } from "./ways-in.mjs";
import { closestOf, partyOfRecord } from "./ways-in-logic.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { pickOne } from "../lib/ask.mjs";

/**
 * The party a fight-over card names, where this seat owns one of its members
 * (the party the seat's press on the card is made for), else null.
 * @param {string} messageId
 * @param {(messageId: string) => object|null} recordOf the card's record
 */
function ownedPartyOfCard(messageId, recordOf) {
  const raw = recordOf(messageId);
  if (!raw) return null;
  const id = partyOfRecord(Object.values(getFormations()), normalizeRecord(raw));
  const formation = id ? getFormation(id) : null;
  return formation && userOwnsMember(formation, game.user) ? formation : null;
}

/** @type {() => Array<{id: string, sceneId?: string|null}>} */
const everyParty = () => Object.values(getFormations());

/** @type {(formation: unknown) => TokenDocument|null} */
const tokenOf = (formation) => (formation ? getPartyToken(formation) : null);

/**
 * The places a fight was at: the closest to each of the fallen's tokens, and to its party's own.
 * @param {{sceneId: string|null}} record
 * @param {TokenDocument[]} tokens
 * @returns {string[]} their uuids
 */
export function foughtAt(record, tokens) {
  const own = tokenOf(getFormation(partyOfRecord(everyParty(), record)));
  const stood = own && own.parent?.id === record.sceneId ? [own, ...tokens] : tokens;
  return [...new Set(stood.flatMap((token) => closestOf(placesAround(token, token.parent)).map(({ place }) => place.uuid)))];
}

/**
 * The cards of fights at a place that no search has taken in, the oldest first. A card that names another party is not this one's.
 * @param {{id: string}} formation
 * @param {string|null|undefined} placeUuid
 * @returns {string[]} their message ids
 */
function waitingCards({ id }, placeUuid) {
  const parties = everyParty();
  /** @type {(record: import("../treasure/search-logic.mjs").SearchRecord) => boolean} */
  const waits = (record) => !record.opened && record.foughtAt.includes(placeUuid ?? "") && [id, null].includes(partyOfRecord(parties, record));
  return game.messages.filter((message) => waits(normalizeRecord(message.getFlag(MODULE_ID, SEARCH_FLAG)))).map((message) => message.id);
}

/**
 * Ask the Judge which of several places to search.
 * @param {Actor[]} places
 * @returns {Promise<Actor|null>} null when dismissed
 */
async function choosePlace(places) {
  const uuid = await pickOne({
    title: game.i18n.localize("ACKS-LOCATION.sceneSearch.choose.title"),
    label: game.i18n.localize("ACKS-LOCATION.sceneSearch.choose.label"),
    options: places.map((place) => ({ value: place.uuid, label: place.name })),
  });
  return places.find((place) => place.uuid === uuid) ?? null;
}

/**
 * The ways in over the real world. The deal's "Met in their lair" choice comes
 * from the card (or is off where none is recorded); with it off the warning is
 * shown to the Judge as a notice and the deal goes on, and with it on the
 * warning is never raised.
 * @param {object} real the parts only the module's wiring can supply
 * @param {(args: object) => Promise<object>} real.open the scene search api's `open`
 * @param {(args: object) => Promise<object>} real.join the scene search api's `join`
 * @param {(partyId: string) => *} real.openScreen
 * @param {(messageId: string, made: object) => Promise<*>} real.stamp
 * @param {(messageId: string) => object|null} real.record
 * @returns {ReturnType<typeof createWaysIn>}
 */
export function createLiveWaysIn({ open, join, openScreen, stamp, record }) {
  return createWaysIn({
    isGM: () => Boolean(game.user?.isGM),
    parties: everyParty,
    formationOf: (id) => getFormation(id),
    hasSession: (formation) => Boolean(readSession(formation)),
    tokenOf,
    around: placesAround,
    choose: choosePlace,
    record,
    open,
    join,
    waiting: (formation, placeUuid) => waitingCards(formation, placeUuid ?? readSession(formation)?.placeUuid),
    openScreen,
    stamp,
    relayCard: async (messageId) => {
      const formation = ownedPartyOfCard(messageId, record);
      if (!formation) return { ok: false, reason: SESSION_REFUSAL.NOT_ALLOWED };
      const answer = await requestPartyPress(formation, "searchCard", { messageId });
      return answer?.ok ? { ok: true, opened: true } : { ok: false, reason: answer?.refused ?? SESSION_REFUSAL.NOT_ALLOWED };
    },
    confirmLair: () => {
      notifyGuidance("warn", `${game.i18n.localize("ACKS-TREASURE.deal.warn.label")}: ${game.i18n.format("ACKS-TREASURE.deal.warn.body", { toggle: game.i18n.localize("ACKS-TREASURE.deal.lair") })}`);
      return true;
    },
    potGoneText: () => game.i18n.localize("ACKS-TREASURE.refuse.noPot"),
    reasonText: sceneReasonText,
    warn: (text) => notifyGuidance("warn", text),
  });
}

/** The ways in over the real dependencies, made once at init by `configureWaysIn`. */
let live = null;
let recordOfCard = () => null;

/**
 * Make the module's ways in over the real world; the module's wiring calls it
 * once, at init, before `acksExtras.sceneSearch` is assigned.
 * @param {Parameters<typeof createLiveWaysIn>[0]} parts
 */
export function configureWaysIn(parts) {
  live = createLiveWaysIn(parts);
  recordOfCard = parts.record;
}

/** Open the scene search for a party at the place it stands in, or its screen where one is open (`createWaysIn`'s `searchHere`). On a seat that is not a Judge's it sends a card's press to the Judge's client, and refuses any other. */
export const searchSceneHere = (args) => live(args);

/** The search of a press that names no party, a macro's: the party on the scene in view where one stands there. */
export async function searchForParty() {
  const partyId = await partyMeant(({ sceneId }) => Boolean(sceneId) && sceneId === canvas.scene?.id);
  if (partyId) await searchSceneHere({ partyId });
}

/** Whether this seat owns a member of the party a fight-over card names: the seat that is drawn the card's Search button besides a Judge. */
export const seatOwnsCardParty = (messageId) => Boolean(ownedPartyOfCard(messageId, recordOfCard));
