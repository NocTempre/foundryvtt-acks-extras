// @ts-check
/* global fromUuidSync */
/**
 * Where a party's base is, and the errands its clock carries there and back.
 *
 * The base is a place with a token of its own: a wagon of the party's train
 * deployed as one, or a camp made for it. A wagon deployed from its own sheet
 * or the Train is the party's base without anything written here, so there is
 * never a base and a deployed wagon side by side.
 */
import { BASE_PREFIX, MODULE_ID, PARTY_CAMP_FLAG } from "./constants.mjs";
import { isDeployed } from "../lib/place.mjs";
import { stackCountOf } from "../lib/item-model.mjs";
import { retrieve } from "../lib/storage.mjs";
import { isProvider, storedItems } from "../lib/storage-read.mjs";
import { actorTokens, makeLoc } from "../lib/util.mjs";
import { atBase, backInRanks, errandAt } from "./base-logic.mjs";
import { getMemberActor, partyCarriers } from "./formation-model.mjs";

const loc = makeLoc(BASE_PREFIX);

/** @typedef {import("./base-logic.mjs").Cell} Cell */
/** @typedef {import("./base-logic.mjs").StoredBase} StoredBase */
/** @typedef {{id: string, name: string, members: Cell[], lights?: {bearerId: string, lit?: boolean, remaining?: number|null}[], base?: StoredBase|null, clock: {turnsTotal: number}, combat?: {active?: boolean}|null, travel?: {mode?: string}}} Party */
/** @typedef {{place: Actor.Stored, token: TokenDocument|null, name: string, wagon: boolean}} Base */
/** @typedef {{id: string, name: string}} Thing an item, as the lists here read it */
/** @typedef {{type: string, text: string}} Note a line of the turn's card */

/**
 * What is stored at the base.
 * @param {Actor.Stored} place
 * @returns {Thing[]}
 */
export function thingsAt(place) {
  /** @type {unknown} */
  const things = storedItems(place);
  return /** @type {Thing[]} */ (things);
}

/**
 * The place the party's record names, while it is still a base: a deployed wagon, or a camp made for the party.
 * @param {string} uuid
 * @returns {Actor.Stored|null}
 */
function namedPlace(uuid) {
  const place = /** @type {Actor.Stored|null} */ (uuid ? fromUuidSync(uuid) : null);
  if (!place || !isProvider(place)) return null;
  return isDeployed(place) || place.getFlag(MODULE_ID, PARTY_CAMP_FLAG) ? place : null;
}

/**
 * The party's base as it stands on the map, or null.
 * @param {unknown} party a `Party`
 * @returns {Base|null}
 */
export function baseOf(party) {
  const formation = /** @type {Party} */ (party);
  const { placeUuid = "", tokenUuid = "", name = "" } = formation.base ?? {};
  const named = namedPlace(placeUuid);
  const place = named ?? /** @type {Actor.Stored[]} */ (partyCarriers(formation)).find(isDeployed);
  if (!place) return null;
  const stood = named && tokenUuid ? fromUuidSync(tokenUuid) : null;
  const token = /** @type {TokenDocument|null} */ (/** @type {unknown} */ (stood ?? actorTokens(place)[0] ?? null));
  return { place, token, name: named && name ? name : place.name, wagon: isDeployed(place) };
}

/**
 * Hand over what an errand was sent for, as much of it as is still there.
 * @param {Actor.Stored} place
 * @param {Actor.Stored} actor
 * @param {import("./base-logic.mjs").Fetched[]} fetch
 * @returns {Promise<string[]>} the names of what came
 */
async function pickUp(place, actor, fetch) {
  const items = new Map(thingsAt(place).map((item) => [item.id, item]));
  const spec = fetch.flatMap(({ id, n }) => {
    const item = items.get(id);
    return item ? [{ id, quantity: Math.min(n, stackCountOf(item) ?? 1) }] : [];
  });
  if (spec.length === 0) return [];
  const moved = await retrieve(place, actor, spec);
  return moved.ok ? spec.map(({ id, quantity }) => `${items.get(id)?.name ?? ""} (${quantity})`) : [];
}

/**
 * Carry every errand to the clock's own turn, in the copy the turn is counted
 * on: at the base they take what they came for, and back with the party they
 * march where they marched.
 * @param {unknown} party a `Party`
 * @param {unknown} lines the turn's notes, added to
 */
export async function settleErrands(party, lines) {
  const formation = /** @type {Party} */ (party);
  const notes = /** @type {Note[]} */ (lines);
  for (const member of formation.members.filter(atBase)) {
    const errand = member.base?.errand;
    const actor = /** @type {Actor.Stored|null} */ (getMemberActor(member));
    if (!errand || !actor) continue;
    const at = errandAt(errand, formation.clock.turnsTotal);
    if (at.reached && !errand.got) {
      errand.got = true;
      const place = baseOf(formation)?.place ?? null;
      const came = place ? await pickUp(place, actor, errand.fetch) : [];
      const key = came.length === 0 && errand.fetch.length > 0 ? "note.nothing" : "note.reached";
      notes.push({ type: "info", text: loc(key, { name: actor.name, what: came.join(", ") || loc("note.nobodyThings") }) });
    }
    if (!at.done) continue;
    backInRanks(formation, (cell) => cell === member);
    notes.push({ type: "good", text: loc("note.back", { name: actor.name }) });
  }
}
