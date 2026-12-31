/**
 * The ways into a scene search on plain data, Foundry-free: which party a
 * fight's record belongs to, and what a press of Search the scene (the
 * fight-over card) or Search here (the Turn plan tab) should do. `ways-in.mjs`
 * is the Foundry side.
 */
import { WAYS_REFUSAL } from "./constants.mjs";

/**
 * The party a fight's record is about: the one party whose token is on the
 * fight's scene, else the only party the world has, else none. Two parties on
 * the scene are not told apart, since nothing on the card says which fought.
 * @param {Array<{id: string, sceneId?: string|null}>} parties the formations
 * @param {{sceneId?: string|null}|null} record `normalizeRecord`'s answer
 * @returns {string|null} the formation's id
 */
export function partyOfRecord(parties, record) {
  const listed = (Array.isArray(parties) ? parties : []).filter((p) => typeof p?.id === "string" && p.id);
  const sceneId = typeof record?.sceneId === "string" && record.sceneId ? record.sceneId : null;
  const here = sceneId ? listed.filter((p) => p.sceneId === sceneId) : [];
  if (here.length === 1) return here[0].id;
  return !here.length && listed.length === 1 ? listed[0].id : null;
}

/**
 * The closest of the places that hold a spot: the first, and those whose area is as close.
 * @template {{area?: string}} T
 * @param {T[]} held `placesAround`'s answer
 * @returns {T[]}
 */
export const closestOf = (held) => held.filter((one, i) => !i || (one.area && one.area === held[0]?.area));

/**
 * What a press does. With a session already open the fallen the press brings
 * join it (`join`), whichever way in was pressed, and while an earlier press is
 * still at that only its screen opens; a press while the first is still
 * opening one does nothing; a card whose scene was already opened once and has
 * since ended reopens it where the caller says the press may (`reopen`: the bodies
 * and the pot its first opening dealt, and nothing dealt again) and is refused
 * otherwise, so one card deals once; otherwise a session opens.
 * @param {object} args
 * @param {string|null} args.partyId the party, or null where none could be named
 * @param {boolean} args.hasSession whether the party has a session open
 * @param {boolean} args.busy whether a press for this party is still opening one
 * @param {{opened?: boolean}|null} [args.record] the fight's record, where the press came from a card
 * @param {boolean} [args.mayReopen] whether the caller has already tested the press's seat (a Judge, or a member-owner of the card's party); a spent card reopens for no other
 * @returns {{action: "screen"|"join"|"open"|"reopen"|"wait"}|{action: "refuse", reason: string}}
 */
export function planPress({ partyId, hasSession, busy, record = null, mayReopen = false }) {
  if (!partyId) return { action: "refuse", reason: WAYS_REFUSAL.NO_PARTY_HERE };
  if (hasSession) return { action: busy ? "screen" : "join" };
  if (busy) return { action: "wait" };
  if (record?.opened) return mayReopen ? { action: "reopen" } : { action: "refuse", reason: WAYS_REFUSAL.CARD_SPENT };
  return { action: "open" };
}
