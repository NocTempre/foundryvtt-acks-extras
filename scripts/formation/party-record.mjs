// @ts-check
/**
 * A party's stored record, read with its types: what a roller needs of it, from
 * a value the settings hold as anything.
 */
import { getMemberActor } from "./formation-model.mjs";

/** @typedef {{actorId: string, left?: unknown}} Member A row of the marching order that names somebody. */

/** @typedef {NonNullable<ReturnType<typeof getMemberActor>>} MemberActor */

/** @typedef {{member: Member, actor: MemberActor}} Body A member with the actor behind it. */

/** @typedef {{turnsTotal?: number, movedThisTurn?: boolean, lastListenTurn?: number}} PartyClock */

/** @typedef {{id: string, name: string, members: unknown[], clock: PartyClock}} PartyRecord */

/**
 * @param {unknown} value
 * @returns {value is PartyRecord}
 */
export function isParty(value) {
  return value !== null && typeof value === "object" && Array.isArray(Reflect.get(value, "members"));
}

/**
 * The party a window shows now, or null.
 * @param {unknown} app
 * @returns {PartyRecord|null}
 */
export function partyOf(app) {
  /** @type {unknown} */
  const formation = app !== null && typeof app === "object" ? Reflect.get(app, "formation") : null;
  return isParty(formation) ? formation : null;
}

/**
 * @param {unknown} value
 * @returns {value is Member}
 */
function isMember(value) {
  return value !== null && typeof value === "object" && typeof Reflect.get(value, "actorId") === "string";
}

/**
 * The members with an actor behind them, in the order the record holds them.
 * @param {unknown} formation
 * @returns {Body[]}
 */
export function bodiesOf(formation) {
  /** @type {Body[]} */
  const out = [];
  if (!isParty(formation)) return out;
  for (const member of formation.members) {
    if (!isMember(member)) continue;
    const actor = getMemberActor(member);
    if (actor) out.push({ member, actor });
  }
  return out;
}
