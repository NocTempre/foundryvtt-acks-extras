// @ts-check
/* global game */
/**
 * How a party's turn clock counts a fight by its rounds: one the party has
 * joined (`formation.combat`), or one begun on its token's scene that it has
 * not (`clock.beside`), where a move of the token spends nothing.
 */
import { getPartyToken, patchFormation } from "./formation-model.mjs";

/** @typedef {{id: string | null, started: boolean, active: boolean, round: number, combatants: Iterable<{sceneId: string | null}>}} Fight */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{active?: boolean, combatId?: string | null, roundsCounted?: number}} Joined */
/** @typedef {{beside?: {combatId: string | null, round: number}, lastPosition?: Point | null}} Clock */
/** @typedef {{sceneId?: string | null, travel?: {mode?: string}, combat?: Joined | null, clock: Clock}} FightRecord */

/**
 * The begun combat with a combatant on the scene, the tracker's active one first, or null.
 * @param {string | null | undefined} sceneId
 * @returns {Fight | null}
 */
function fightOnScene(sceneId) {
  const { combats } = /** @type {{combats?: Iterable<Fight> | null}} */ (/** @type {unknown} */ (game));
  const here = [...(combats ?? [])].filter((c) => c.started && [...c.combatants].some((x) => x.sceneId === sceneId));
  return here.find((c) => c.active) ?? here[0] ?? null;
}

/**
 * The fight begun on a token's scene, or null.
 * @param {unknown} tokenDoc
 * @returns {Fight | null}
 */
export const fightBeside = (tokenDoc) => fightOnScene(/** @type {{parent?: {id?: string | null} | null}} */ (tokenDoc).parent?.id);

/**
 * Whether the record's clock counts this combat's rounds. A journey counts hours, not rounds.
 * @param {unknown} record a formation's record, or null
 * @param {unknown} combat
 * @returns {boolean}
 */
export function spendsRounds(record, combat) {
  const formation = /** @type {FightRecord | null | undefined} */ (record);
  const { id } = /** @type {Fight} */ (combat);
  if (!formation) return false;
  if (formation.combat?.active) return formation.combat.combatId === id;
  return formation.travel?.mode !== "journey" && Boolean(getPartyToken(formation)) && fightOnScene(formation.sceneId)?.id === id;
}

/**
 * Marks the combat's round as counted and answers the rounds not billed yet, none where the round went back.
 * Beside a fight the first round heard is one round.
 * @param {unknown} record a record `spendsRounds` answers for
 * @param {unknown} combat
 * @returns {number}
 */
export function countRounds(record, combat) {
  const formation = /** @type {FightRecord} */ (record);
  const { id, round } = /** @type {Fight} */ (combat);
  const { beside } = formation.clock;
  const joined = formation.combat?.active ? formation.combat : null;
  const heard = beside?.combatId === id ? beside.round : round - 1;
  const counted = joined ? joined.roundsCounted ?? 0 : heard;
  if (round <= counted) return 0;
  if (joined) joined.roundsCounted = round;
  else formation.clock.beside = { combatId: id, round };
  return round - counted;
}

/**
 * Moves the record's last position to `to`, so the way there is never billed.
 * @param {unknown} formationId
 * @param {Point} to
 * @returns {Promise<void>}
 */
export async function followMove(formationId, { x, y }) {
  await patchFormation(/** @type {string} */ (formationId), (/** @type {FightRecord} */ record) => {
    record.clock = { ...record.clock, lastPosition: { x, y } };
  });
}
