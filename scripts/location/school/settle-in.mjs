// @ts-check
/* global game, foundry, Actor */
/**
 * Gives every fighter of a school a character of its own in the world. An
 * import leaves its rows pointing at people in a compendium, at one person for
 * several fighters of a kind, or at a name with nobody made for it yet.
 */
import { newcomer } from "./acts.mjs";
import { act, nowTime, storedSchool, writeSchool } from "./store.mjs";
import { LANG_PREFIX } from "../constants.mjs";
import { fighterAt } from "../games/record.mjs";
import { importPerson } from "../occupants.mjs";
import { libraryCopyOf } from "../../lib/doc-copy.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {import("./fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("./fields.mjs").School} School */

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
    /** @type {Map<string, {uuid: string, n: number}>} what each stored uuid became, and how many stand for it */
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
    for (const [i, row] of school.fighters.entries()) fighters.push({ ...row, uuid: await settled(row, i) });
    // Its costs run from the day it is first opened.
    await writeSchool(house, { keeper, fighters, paidTo: school.paidTo ?? (fighters.length > 0 ? nowTime() : null) });
  });
}
