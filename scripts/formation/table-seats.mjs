// @ts-check
/* global game */
/**
 * Who is asked before a party's time passes: the clock is the world's, so every connected player who plays a character
 * in any party. The Judge answers for the characters nobody connected plays, and is told of the parties nobody is there for.
 */
import { getFormations, getMemberActor, realMembers } from "./formation-model.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";

/** @typedef {{id: string, name: string}} Party */

const isCharacter = (/** @type {Actor.Implementation | null} */ actor) => actor?.type === ACTOR_TYPE.character;

/** The characters of a party. */
const charactersOf = (/** @type {Party} */ party) => /** @type {(Actor.Implementation | null)[]} */ (realMembers(party).map(getMemberActor)).filter(isCharacter);

/**
 * @param {string | null} partyId the party whose time it is
 * @param {Actor.Implementation | null} [alone] a character in no party whose time it is instead
 * @returns {import("../lib/table-count-logic.mjs").Seats}
 */
export function tableSeats(partyId, alone = null) {
  const users = /** @type {User.Implementation[]} */ (/** @type {unknown} */ (game.users.filter((user) => !user.isGM)));
  /** @type {Map<string, Set<string>>} */
  const players = new Map();
  /** @type {Set<string>} */
  const judge = new Set();
  /** @type {string[]} */
  const away = [];
  const parties = /** @type {Party[]} */ (Object.values(getFormations()));
  const groups = [...parties.map((party) => ({ party, characters: charactersOf(party) })), ...(alone ? [{ party: null, characters: [alone] }] : [])];
  for (const { party, characters } of groups) {
    const rows = characters.map((actor) => ({ name: actor?.name ?? "", owners: users.filter((user) => actor?.testUserPermission(user, "OWNER")) }));
    const present = rows.some(({ owners }) => owners.some((user) => user.active));
    const theirs = party === null || party.id === partyId;
    if (!present && !theirs) {
      if (rows.some(({ owners }) => owners.length > 0)) away.push(party.name);
      continue;
    }
    for (const { name, owners } of rows) {
      const here = owners.filter((user) => user.active);
      if (here.length === 0) judge.add(name);
      for (const { id } of here) players.set(id ?? "", (players.get(id ?? "") ?? new Set()).add(name));
    }
  }
  return { players: [...players].map(([id, names]) => ({ id, names: [...names] })), judge: [...judge], away };
}
