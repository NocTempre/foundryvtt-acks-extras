// @ts-check
/* global CONFIG */
/**
 * A fighter's record in the ring: contests won and lost, the nickname the
 * crowd knows it by, and whether that is meant well. It is kept on the fighter's own actor, so it follows from
 * one place's games to another's.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { docOf, makeLoc, toNum } from "../../lib/util.mjs";
import { SIDES, membersOf } from "./logic.mjs";

/** @typedef {{won: number, lost: number, nickname: string, repute: string}} RingRecord `repute` is "good", "bad" or "" */
/** @typedef {import("./fields.mjs").Bout} Bout */

const FLAG = "ringRecord";
const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);

/**
 * A fighter's record, all blank where it has none.
 * @param {Actor.Stored | null} actor
 * @returns {RingRecord}
 */
export function recordOf(actor) {
  const flags = /** @type {Record<string, Record<string, Partial<RingRecord>> | undefined>} */ (actor?.flags ?? {});
  const { won, lost, nickname = "", repute = "" } = flags[MODULE_ID]?.[FLAG] ?? {};
  return { won: toNum(won), lost: toNum(lost), nickname, repute };
}

/**
 * The world actor a contest's side is, or null.
 * @param {string} uuid
 */
export const fighterAt = (uuid) => {
  const doc = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (uuid ? docOf(uuid) : null));
  return doc?.documentName === "Actor" ? doc : null;
};

/**
 * Write some of a fighter's record.
 * @param {Actor.Stored} actor
 * @param {Partial<RingRecord>} patch
 */
export const writeRecord = (actor, patch) => actor.setFlag(MODULE_ID, /** @type {never} */ (FLAG), /** @type {never} */ ({ ...recordOf(actor), ...patch }));

/**
 * The line under a fighter's name on the bill, or "" for one never decided and not nicknamed.
 * @param {string} uuid
 */
export function recordLine(uuid) {
  const { won, lost, nickname } = recordOf(fighterAt(uuid));
  if (!nickname && won + lost === 0) return "";
  return loc(nickname ? "recordNamed" : "record", { nickname, won, lost });
}

/**
 * Count one contest for or against a fighter.
 * @param {string} uuid
 * @param {boolean} won
 */
export async function countFight(uuid, won) {
  const actor = automationOn("automateRecords") ? fighterAt(uuid) : null;
  if (!actor) return;
  const held = recordOf(actor);
  await writeRecord(actor, won ? { won: held.won + 1 } : { lost: held.lost + 1 });
}

/**
 * Count a decided contest for both its sides.
 * @param {Bout} bout
 */
export async function countBout({ a, b, winner }) {
  if (!b.name) return;
  for (const side of SIDES) for (const uuid of membersOf({ a, b }[side])) await countFight(uuid, winner === side);
}

const deathMark = () => CONFIG.specialStatusEffects.DEFEATED || "dead";

/**
 * Whether a fighter's actor is marked slain.
 * @param {string} uuid
 */
export const isFallen = (uuid) => fighterAt(uuid)?.statuses.has(deathMark()) === true;

/**
 * Mark a fighter's actor as slain, or take the mark off again.
 * @param {Actor.Stored} actor
 * @param {boolean} [active]
 */
export const markFallen = (actor, active = true) => actor.toggleStatusEffect(deathMark(), { active, overlay: true });
