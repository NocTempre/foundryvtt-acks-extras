/**
 * The ways into a scene search: the fight-over card's Search the scene and the
 * party sheet's Turn plan tab's Search here are one call, `searchHere`. It opens a
 * session for a party at the place the party stands in (the place whose area
 * holds the party token, the closest first as a map drop picks it), deals the
 * haul, and opens the screen; a party whose session is already open gets its
 * screen. A fight's card opens at the place the fight was at, wherever the party
 * has gathered since. A fight's record makes the fallen the scene's bodies, those of an open
 * session too: the card's the press came from, else every card of a fight at that
 * place nobody has searched yet. A card whose scene was opened once and
 * has ended reopens it on a press its seat may make (the Judge's, or a
 * member-owner's of the card's party), at the place the first opening used
 * and with the pot it dealt reattached, and deals nothing again. The deal runs
 * on the choices the card recorded (`deal`: table style, special treasure, met
 * in their lair, arms column); a press with no card asks for none.
 *
 * Opening a session deals a haul, so the call runs on the Judge's client. A
 * player's press on the Dungeon tab reaches it through the party-press relay
 * (`formation/party-press.mjs`, `searchHere`), and a member-owner's press on a
 * card through the relay's `searchCard` (`fromSeat`), which re-reads the card's
 * party and refuses a lair the card does not state; the relay makes the call on
 * the Judge's client and announces the press to the table. A card press made on
 * a seat's own client is handed to `deps.relayCard`.
 *
 * The world is reached through `deps` so a suite supplies its own;
 * `ways-in-live.mjs` is the module's wiring over the real ones.
 */
import { REFUSAL } from "../treasure/constants.mjs";
import { DEAL_REFUSAL } from "../treasure/deal-logic.mjs";
import { normalizeRecord } from "../treasure/search-logic.mjs";
import { SESSION_REFUSAL, WAYS_REFUSAL } from "./constants.mjs";
import { closestOf, partyOfRecord, planPress } from "./ways-in-logic.mjs";

/** @type {(reason: string, extra?: {detail?: string}) => Refused} */
const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/** The deal answers a Judge who cancelled a warning knows about: nothing is said. */
const SILENT = new Set(["lairDeclined"]);

/** @typedef {{ok: boolean, reason?: string, detail?: string}} Told  A call of the api, as far as a press answers for it. */
/** @typedef {{ok: false, reason: string, detail?: string}} Refused */
/** @typedef {import("../treasure/search-logic.mjs").SearchRecord} SearchRecord */
/** @typedef {import("./constants.mjs").SceneSession} SceneSession */

/**
 * The scene search's ways in over their dependencies.
 * @param {object} deps
 * @param {() => boolean} deps.isGM
 * @param {() => Array<{id: string, sceneId?: string|null}>} deps.parties the formations
 * @param {(partyId: string) => object|null} deps.formationOf
 * @param {(formation: object) => boolean} deps.hasSession
 * @param {(formation: object) => TokenDocument|null} deps.tokenOf the party's token
 * @param {(token: TokenDocument, scene: Scene) => Array<{place: Actor, area?: string}>} deps.around `placesAround`
 * @param {(places: Actor[]) => Promise<Actor|null>} [deps.choose] asks the Judge which of the places that hold the party equally closely to search
 * @param {(messageId: string) => object|null} deps.record the fight's record on a card
 * @param {(args: object) => Promise<Told & {potUuid?: string|null, potGone?: boolean, session?: SceneSession|null}>} deps.open the scene search api's `open`
 * @param {(args: object) => Promise<Told & {session?: SceneSession|null}>} deps.join the scene search api's `join`, which answers the session where the fallen joined it
 * @param {(formation: object, placeUuid?: string) => string[]} deps.waiting the cards of the party's fights at a place that no search has taken in, the session's place where none is named
 * @param {(partyId: string) => *} deps.openScreen
 * @param {(messageId: string, made: {potUuid: string|null, placeUuid: string, lots: object[]}) => Promise<*>} deps.stamp marks a card as opened and keeps what the opening made
 * @param {(warning: {letters: string[]}) => (boolean|Promise<boolean>)} deps.confirmLair the deal's lair warning, asked only where the card's choices (or none) leave "Met in their lair" off
 * @param {(messageId: string) => Promise<{ok: boolean, reason?: string}>} [deps.relayCard] a seat's press on a card, sent to the Judge's client; none given, a seat's call is refused
 * @param {() => string} deps.potGoneText the notice for a reopened search whose pot is gone
 * @param {(reason: string) => string} deps.reasonText a `scene:` refusal in words
 * @param {(text: string) => *} deps.warn tells the Judge
 */
export function createWaysIn(deps) {
  const busy = new Set();
  const tell = (/** @type {string} */ reason, detail = "") => {
    if (!SILENT.has(detail)) deps.warn(deps.reasonText(reason));
  };

  /** The closest place that holds the party: null for none, undefined where the Judge chose none of several as close. A fight's card stays with the places it was `fought` at, the party's own first: the party gathers where its first member stood, which may be past the room's edge. So a whole map that holds it wins only where it is that first place, since every fight in one of the map's rooms is on the map too. */
  const placeHere = async (/** @type {TokenDocument|null} */ token, /** @type {string[]} */ fought = []) => {
    const held = closestOf(token?.parent ? deps.around(token, token.parent) : []);
    const atFight = held.filter(({ place: { uuid }, area }) => (area === "map" ? fought.slice(0, 1) : fought).includes(uuid));
    const close = (fought.length > 0 ? atFight : held).map(({ place }) => place);
    if (close.length === 0 && fought.length > 0) return fought[0];
    if (close.length < 2 || !deps.choose) return close[0]?.uuid ?? null;
    return (await deps.choose(close))?.uuid;
  };

  /** What went wrong, as a press is answered. A seat's press never confirms the lair: the deal's own refusal is the block, in treasure's word for it. */
  const failed = (/** @type {Told} */ { reason = "", detail }, /** @type {boolean} */ fromSeat) => {
    if (fromSeat && detail === DEAL_REFUSAL.lairDeclined) return refuse(REFUSAL.lairUnmet);
    if (!fromSeat) tell(reason, detail);
    return refuse(reason, detail ? { detail } : {});
  };

  /** What a card asks of its deal. The choices it recorded are the deal's own; a press with no card, or a card posted without them, asks for none and the pot starts as a hand-made one does. */
  const dealAsked = (/** @type {SearchRecord|null} */ record, /** @type {boolean} */ fromSeat) => ({ ...record?.deal, confirmLair: fromSeat ? () => false : deps.confirmLair });

  /** Take the fallen of these cards into the party's open session: null once all are in, else the refusal. */
  const takeIn = async (/** @type {string} */ partyId, /** @type {string[]} */ cards, /** @type {boolean} */ fromSeat) => {
    for (const recordMessageId of cards) {
      const joined = await deps.join({ partyId, recordMessageId, ...dealAsked(normalizeRecord(deps.record(recordMessageId)), fromSeat) });
      if (!joined.ok) return failed(joined, fromSeat);
      if (joined.session) await deps.stamp(recordMessageId, joined.session);
    }
    return null;
  };

  /** A press while a search is open: the fallen of the card pressed join it, else those of the cards that wait at its place, and its screen opens. A card pressed that cannot join refuses the press; one that waits is told of and goes on waiting. */
  const joinOpen = async (/** @type {string} */ partyId, /** @type {object} */ formation, /** @type {string|null} */ pressed, /** @type {boolean} */ fromSeat) => {
    const refused = await takeIn(partyId, pressed ? [pressed] : deps.waiting(formation), fromSeat);
    if (refused && pressed) return refused;
    deps.openScreen(partyId);
    return { ok: true, opened: false };
  };

  /**
   * Open the scene search for a party, or its screen where one is open.
   * @param {{partyId?: string|null, recordMessageId?: string|null, fromSeat?: boolean}} [args] the party (named from the record's scene where a card is the way in) and the card carrying a fight's record; `fromSeat` is set only by the relay's `searchCard`, whose seat's ownership of a member it has tested: the card must then name that party, and a lair the card leaves unmet blocks the deal instead of warning the Judge
   * @returns {Promise<{ok: true, opened: boolean, reopened?: true, potUuid?: string|null}|{ok: false, reason: string}>}
   */
  return async function searchHere({ partyId = null, recordMessageId = null, fromSeat = false } = {}) {
    if (!deps.isGM()) return recordMessageId && !partyId && deps.relayCard ? deps.relayCard(recordMessageId) : refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const record = recordMessageId ? normalizeRecord(deps.record(recordMessageId)) : null;
    const id = partyId ?? (record ? partyOfRecord(deps.parties(), record) : null);
    if (fromSeat && (!record || !id || partyOfRecord(deps.parties(), record) !== id)) return refuse(WAYS_REFUSAL.NO_PARTY_HERE);
    const formation = id ? deps.formationOf(id) : null;
    const plan = planPress({ partyId: formation ? id : null, hasSession: formation ? deps.hasSession(formation) : false, busy: busy.has(id), record, mayReopen: true });
    if (plan.action === "refuse") {
      if (!fromSeat) tell(plan.reason);
      return refuse(plan.reason);
    }
    if (plan.action === "wait") return refuse(SESSION_REFUSAL.SESSION_OPEN);
    if (plan.action === "screen") {
      deps.openScreen(id);
      return { ok: true, opened: false };
    }
    busy.add(id);
    try {
      if (plan.action === "join") return await joinOpen(id, formation, recordMessageId, fromSeat);
      const reopen = plan.action === "reopen";
      const token = deps.tokenOf(formation);
      const scene = token?.parent ?? null;
      // A reopened search is at the place the first opening used, not wherever the party stands now.
      const stamped = reopen && record.placeUuid;
      const placeUuid = stamped ? record.placeUuid : await placeHere(token, record?.foughtAt);
      if (placeUuid === undefined) return refuse(WAYS_REFUSAL.NOT_CHOSEN);
      if (!placeUuid) {
        if (!fromSeat) tell(WAYS_REFUSAL.NO_PLACE_HERE);
        return refuse(WAYS_REFUSAL.NO_PLACE_HERE);
      }
      const [card = null, ...others] = recordMessageId ? [recordMessageId] : deps.waiting(formation, placeUuid);
      const args = { partyId: id, placeUuid, sceneId: stamped || record?.foughtAt.length ? (record.sceneId ?? scene?.id ?? null) : (scene?.id ?? null), recordMessageId: card, ...dealAsked(reopen || !card ? null : normalizeRecord(deps.record(card)), fromSeat) };
      let opened = await deps.open(args);
      // A deal that rolled nothing still opens the scene, with the bodies and no pot: pressing again would roll again.
      if (!reopen && !opened.ok && opened.detail === REFUSAL.empty) opened = await deps.open({ ...args, sources: [] });
      if (!opened.ok) return failed(opened, fromSeat);
      if (reopen) {
        // The card's first opening kept its pot, and the pot is gone: the scene is open with its bodies and nothing to find.
        if (opened.potGone) deps.warn(deps.potGoneText());
      } else if (card) {
        await deps.stamp(card, { potUuid: opened.potUuid ?? null, placeUuid, lots: opened.session?.lots ?? [] });
      }
      // The search is open whatever becomes of these: a refusal is told, and their cards still wait.
      await takeIn(id, others, fromSeat);
      deps.openScreen(id);
      return { ok: true, opened: true, ...(reopen ? { reopened: true } : {}), potUuid: opened.potUuid ?? null };
    } finally {
      busy.delete(id);
    }
  };
}
