// @ts-check
/* global game, foundry, Actor */
/**
 * Gives every fighter of a school a character of its own in the world. An
 * import leaves its rows pointing at people in a compendium, at one person for
 * several fighters of a kind, or at a name with nobody made for it yet.
 */
import { newcomer } from "./acts.mjs";
import { act, nowTime, schoolPatch, storedSchool } from "./store.mjs";
import { LANG_PREFIX } from "../constants.mjs";
import { fighterAt } from "../games/record.mjs";
import { importPerson } from "../../lib/world-person.mjs";
import { libraryCopyOf } from "../../lib/doc-copy.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {import("./fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("./fields.mjs").School} School */
/** @typedef {{uuid: string, n: number}} Settled what a stored uuid became, and how many fighters shared it */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);

/**
 * The world's own copy of a compendium's actor; a world actor as it stands.
 * @param {SchoolHouse} house
 * @param {string} uuid
 */
async function broughtIn(house, uuid) {
  const held = uuid.startsWith("Compendium.") ? await foundry.utils.fromUuid(uuid) : null;
  const made = held ? /** @type {Actor.Stored | null} */ (await importPerson(/** @type {never} */ (house), /** @type {never} */ (held))) : null;
  return made?.uuid ?? uuid;
}

/**
 * Another of a kind already in the school, under a name of its own.
 * @param {Actor.Stored} actor
 * @param {number} n
 */
async function another(actor, n) {
  const name = loc("another", { name: actor.name, n });
  /** @type {Record<string, unknown>} */
  const source = /** @type {never} */ (actor.toObject());
  const data = { ...libraryCopyOf(source), folder: actor.folder?.id ?? null, name };
  const made = /** @type {Actor.Stored | undefined} */ (/** @type {unknown} */ (await Actor.create(/** @type {never} */ (data))));
  return made?.uuid ?? "";
}

/**
 * The roster once its people have bodies: each row names the body in the world, and counts one fewer for every other of its kind who now stands alone.
 * @param {SchoolHouse} house
 * @param {Map<string, Settled>} settled
 */
function settledRoster(house, settled) {
  const { members } = /** @type {{system: {members: {uuid: string, quantity: number}[]}}} */ (house.toObject()).system;
  return members.map((row) => {
    const { uuid = row.uuid, n = 1 } = settled.get(row.uuid) ?? {};
    return { ...row, uuid, quantity: n > 1 ? Math.max(1, row.quantity - n + 1) : row.quantity };
  });
}

/** @param {School} school */
const unsettled = ({ keeper, fighters, paidTo }) => (fighters.length > 0 && paidTo === null) || keeper.startsWith("Compendium.") || fighters.some(({ uuid }) => !uuid || uuid.startsWith("Compendium.")) || new Set(fighters.map(({ uuid }) => uuid)).size < fighters.length;

/**
 * Settle a school in, on a Judge's seat; nothing is written for one that is settled.
 * @param {SchoolHouse} house
 */
export async function settleIn(house) {
  if (!game.user.isGM || house.pack || !unsettled(storedSchool(house))) return;
  await act(house, async (school) => {
    const keeper = await broughtIn(house, school.keeper);
    /** @type {Map<string, Settled>} */
    const seen = new Map();
    const fighters = [];
    /**
     * @param {import("./fields.mjs").Fighter} row
     * @param {number} i
     */
    const settled = async (row, i) => {
      if (!row.uuid) return (await newcomer({ ...school, keeper }, null, row.name || loc("numbered", { n: i + 1 })))?.uuid ?? "";
      const held = seen.get(row.uuid);
      const first = held ? fighterAt(held.uuid) : null;
      if (held && first) {
        held.n += 1;
        return another(first, held.n);
      }
      const uuid = await broughtIn(house, row.uuid);
      seen.set(row.uuid, { uuid, n: 1 });
      return uuid;
    };
    for (const [i, row] of school.fighters.entries()) {
      const uuid = await settled(row, i);
      fighters.push({ ...row, uuid, name: uuid ? "" : row.name });
    }
    const members = settledRoster(house, new Map([...seen, ...(keeper && !seen.has(school.keeper) ? [/** @type {[string, Settled]} */ ([school.keeper, { uuid: keeper, n: 1 }])] : [])]));
    // Its costs run from the day it is first opened.
    await house.update(/** @type {never} */ ({ system: { ...schoolPatch({ keeper, fighters, paidTo: school.paidTo ?? (fighters.length > 0 ? nowTime() : null) }), members } }));
  });
}
