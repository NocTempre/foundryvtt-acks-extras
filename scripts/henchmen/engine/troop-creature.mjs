// @ts-check
/** The creature a hired or raised body of beastmen is made of; every other people's troops are made of their printed row. */
import { MODULE_ID } from "../../lib/constants.mjs";
import { isBeastman } from "../../lib/peoples.mjs";
import * as services from "../../lib/services.mjs";

/**
 * Null for a people that is no beastman, and where the library holds no creature for it: the body is then a plain one.
 * @param {string} people
 * @param {string} type
 * @returns {Promise<Actor.Stored | null>}
 */
export async function troopCreature(people, type) {
  if (!isBeastman(people)) return null;
  try {
    return await /** @type {{make: (people: string, type: string) => Promise<Actor.Stored | null>} | null} */ (/** @type {unknown} */ (services.get("troop-body")))?.make(people, type) ?? null;
  } catch (error) {
    console.warn(`${MODULE_ID} | no creature for these troops`, error);
    return null;
  }
}
