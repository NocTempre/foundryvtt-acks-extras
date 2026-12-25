// @ts-check
/* global fromUuidSync */
/**
 * What the two creatures of a maneuver put on its save and what a failed save
 * leaves (RR pp. 305–306): the size part of a size-adjusted save (RR p. 303),
 * and the writer of the save card's outcome, which puts the condition the
 * maneuver leaves on the target, or on the attacker for a clamber.
 */
import { sizeKeyOf, sizeRank } from "../lib/actor-read.mjs";
import { sizeShift } from "../lib/escape.mjs";
import { seatOf } from "../lib/mount.mjs";
import { numOrNull } from "../lib/util.mjs";
import { postThrownBack } from "./thrown-back.mjs";
import { SIZE_STEP_TABLE, sizeStep } from "../lib/throws.mjs";

/** @typedef {{part: string, value: number, table: string}} SavePart */

/** @typedef {{targetSaveMod: number | null, saveParts: SavePart[]}} SaveMods */

/** @typedef {{records: object[], names: string[], life: string, elsewhere?: {uuid: string, id: string}[]}} Outcome */

/** @typedef {{phase?: string, saved?: boolean, card?: {maneuver?: string, attackerUuid?: string, dealt?: number|null, title?: string}, actor?: Actor.Implementation, subjectToken?: {uuid: string|null, name: string}|null}} Press  `actor` is the target, `dealt` what the blow did */

/**
 * The condition a failed save leaves, by maneuver, and whether the attacker takes it.
 * @type {ReadonlyMap<string | undefined, {condition: string, attacker?: boolean}>}
 */
const LEAVES = new Map([
  ["clamber", { condition: "clambering", attacker: true }],
  ["knockDown", { condition: "prone" }],
  ["wrestling", { condition: "wrestled" }],
]);

/**
 * What the sizes put on a size-adjusted save: the target's advantage per size
 * category it is larger, turned about where `reversed`. Zero between one size,
 * null where a size or the step per size is not known.
 * @param {Actor.Implementation} actor
 * @param {Actor.Implementation} target
 * @param {boolean} reversed
 * @returns {number | null}
 */
function sizePart(actor, target, reversed) {
  /** @type {unknown} */
  const mine = sizeKeyOf(actor);
  /** @type {unknown} */
  const theirs = sizeKeyOf(target);
  if (!mine || !theirs) return null;
  if (mine === theirs) return 0;
  const shift = sizeShift({ escaperRank: sizeRank(target), holderRank: sizeRank(actor), step: sizeStep().step });
  return shift !== null && reversed ? -shift : shift;
}

/**
 * Put the size part on a save's modifiers, a rider read at the mount's size where the maneuver does (RR p. 308).
 * @param {SaveMods} mods
 * @param {{actor: Actor.Implementation, target: Actor.Implementation, maneuver: {sizeReversed?: boolean, mountSize?: boolean}, seat?: (actor: Actor.Implementation) => Actor.Implementation | null}} between
 * @returns {boolean} whether it could be read
 */
export function addSizePart(mods, { actor, target, maneuver, seat = seatOf }) {
  /** @type {(one: Actor.Implementation) => Actor.Implementation} */
  const body = (one) => (maneuver.mountSize ? seat(one) : null) ?? one;
  const size = sizePart(body(actor), body(target), maneuver.sizeReversed === true);
  if (size === null) return false;
  if (size !== 0) {
    mods.saveParts.push({ part: "size", value: size, table: SIZE_STEP_TABLE });
    if (mods.targetSaveMod !== null) mods.targetSaveMod += size;
  }
  return true;
}

/**
 * What a force back's card keeps of the blow: the damage it dealt, which is how far it sends the target.
 * @param {string} maneuver
 * @param {{damageTotal?: unknown}|undefined} outcome the resolved attack
 */
export const dealtFact = (maneuver, outcome) => (maneuver === "forceBack" ? { dealt: numOrNull(outcome?.damageTotal) } : {});

/**
 * Post the card of a creature a maneuver forced back, where it stands on the map.
 * @param {NonNullable<Press["card"]>} card
 * @param {Press["subjectToken"]} token
 */
async function tellForcedBack({ dealt = null, title = "", attackerUuid = "" }, token) {
  if (token) await postThrownBack({ feet: dealt, from: title, token, speakerUuid: attackerUuid });
}

/**
 * The writer of a maneuver save card's outcome: a failed save writes the
 * condition the maneuver leaves, given by the other creature, or posts the card
 * of a creature forced back; any other verdict or maneuver writes nothing.
 * @param {Press} [press]
 * @returns {Promise<Outcome>}
 */
export async function maneuverSaveOutcome({ phase, saved, card, actor, subjectToken } = {}) {
  /** @type {Outcome} */
  const none = { records: [], names: [], life: "raised" };
  if (phase !== "verdict" || saved !== false || !actor) return none;
  if (card?.maneuver === "forceBack") await tellForcedBack(card, subjectToken);
  const left = LEAVES.get(card?.maneuver);
  if (!left) return none;
  const { statusEffectData } = await import("../lib/held-condition.mjs");
  const data = await statusEffectData(left.condition);
  const attackerUuid = card?.attackerUuid ?? "";
  if (!left.attacker) return { ...none, records: [{ ...data, origin: attackerUuid || null }], names: [data.name] };
  const attacker = /** @type {Actor.Implementation | null} */ (fromUuidSync(attackerUuid));
  const effects = /** @type {ActiveEffect.CreateData[]} */ (/** @type {unknown} */ ([{ ...data, origin: actor.uuid }]));
  if (!attacker) return none;
  const [made] = await attacker.createEmbeddedDocuments("ActiveEffect", effects);
  if (!made) return none;
  return { ...none, names: [`${attacker.name}: ${data.name}`], elsewhere: [{ uuid: attackerUuid, id: made.id }] };
}
