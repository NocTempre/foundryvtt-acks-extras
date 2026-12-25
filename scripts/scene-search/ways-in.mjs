/**
 * The ways into a scene search: the fight-over card's Search the scene and the
 * party sheet's Turn plan tab's Search here are one call, `searchHere`. It opens a
 * session for a party at the place the party stands in (the place whose area
 * holds the party token, the closest first as a map drop picks it), deals the
 * haul, and opens the screen; a party whose session is already open gets its
 * screen and nothing else. A fight's record, when the press came from its card,
 * makes the fallen the scene's bodies. A card whose scene was opened once and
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
import { partyOfRecord, planPress } from "./ways-in-logic.mjs";

const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/** The deal answers a Judge who cancelled a warning knows about: nothing is said. */
const SILENT = new Set(["lairDeclined"]);

/**
 * The scene search's ways in over their dependencies.
 * @param {object} deps
 * @param {() => boolean} deps.isGM
 * @param {() => Array<{id: string, sceneId?: string|null}>} deps.parties the formations
 * @param {(partyId: string) => object|null} deps.formationOf
 * @param {(formation: object) => boolean} deps.hasSession
 * @param {(formation: object) => TokenDocument|null} deps.tokenOf the party's token
 * @param {(token: TokenDocument, scene: Scene) => Array<{place: Actor}>} deps.around `placesAround`
 * @param {(places: Actor[]) => Promise<Actor|null>} [deps.choose] asks the Judge which of the places that hold the party equally closely to search
 * @param {(messageId: string) => object|null} deps.record the fight's record on a card
 * @param {(args: object) => Promise<{ok: boolean, reason?: string, detail?: string, potUuid?: string|null}>} deps.open the scene search api's `open`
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
  const tell = (reason, detail) => {
    if (!SILENT.has(detail)) deps.warn(deps.reasonText(reason));
  };

  /** The closest place that holds the party: null for none, undefined where the Judge chose none of several as close. */
  const placeHere = async (/** @type {TokenDocument|null} */ token) => {
    const [first, ...others] = token?.parent ? deps.around(token, token.parent) : [];
    const tied = others.filter((held) => held.area && held.area === first.area).map((held) => held.place);
    if (!tied.length || !deps.choose) return first?.place?.uuid ?? null;
    return (await deps.choose([first.place, ...tied]))?.uuid;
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
    const reopen = plan.action === "reopen";
    busy.add(id);
    try {
      const token = deps.tokenOf(formation);
      const scene = token?.parent ?? null;
      // A reopened search is at the place the first opening used, not wherever the party stands now.
      const stamped = reopen && record.placeUuid;
      const placeUuid = stamped ? record.placeUuid : await placeHere(token);
      if (placeUuid === undefined) return refuse(WAYS_REFUSAL.NOT_CHOSEN);
      if (!placeUuid) {
        if (!fromSeat) tell(WAYS_REFUSAL.NO_PLACE_HERE);
        return refuse(WAYS_REFUSAL.NO_PLACE_HERE);
      }
      // The choices a card recorded are the deal's own; a press with no card, or a card posted without them, asks for none and the pot starts as a hand-made one does.
      const asked = !reopen && record?.deal ? { ...record.deal } : {};
      const args = { partyId: id, placeUuid, sceneId: stamped ? (record.sceneId ?? scene?.id ?? null) : (scene?.id ?? null), recordMessageId, ...asked, confirmLair: fromSeat ? () => false : deps.confirmLair };
      let opened = await deps.open(args);
      // A deal that rolled nothing still opens the scene, with the bodies and no pot: pressing again would roll again.
      if (!reopen && !opened.ok && opened.detail === REFUSAL.empty) opened = await deps.open({ ...args, sources: [] });
      if (!opened.ok) {
        // A seat's press never confirms the lair: the deal's own refusal is the block, in treasure's word for it.
        if (fromSeat && opened.detail === DEAL_REFUSAL.lairDeclined) return refuse(REFUSAL.lairUnmet);
        if (!fromSeat) tell(opened.reason, opened.detail);
        return refuse(opened.reason, opened.detail ? { detail: opened.detail } : {});
      }
      if (reopen) {
        // The card's first opening kept its pot, and the pot is gone: the scene is open with its bodies and nothing to find.
        if (opened.potGone) deps.warn(deps.potGoneText());
      } else if (recordMessageId) {
        await deps.stamp(recordMessageId, { potUuid: opened.potUuid ?? null, placeUuid, lots: opened.session?.lots ?? [] });
      }
      deps.openScreen(id);
      return { ok: true, opened: true, ...(reopen ? { reopened: true } : {}), potUuid: opened.potUuid ?? null };
    } finally {
      busy.delete(id);
    }
  };
}
