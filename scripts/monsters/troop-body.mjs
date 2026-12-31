// @ts-check
/* global game */
/**
 * The creature a body of beastman troops is made of (RR 441): the one the Judge's
 * library holds for its people, in the gear of its troop type where the family's
 * Kit axis has it. A variant of a family is made once and shared, as the group
 * generator makes its own. Null where the library holds none, or where the seat
 * may not make it.
 */
import { KIT_AXIS } from "./kits.mjs";
import { creatureSource } from "./kit-give.mjs";
import { protoKey } from "./organisation-logic.mjs";
import { mintPrototype } from "./organisation-run.mjs";
import { axesOf } from "../lib/template-logic.mjs";

/** The library id of each people's creature. */
const CREATURES = Object.freeze(/** @type {Record<string, string | undefined>} */ ({
  kobold: "mm.beastmanKobold", goblin: "mm.beastmanGoblin", orc: "mm.beastmanOrc", hobgoblin: "mm.beastmanHobgoblin",
  gnoll: "mm.beastmanGnoll", bugbear: "mm.beastmanBugbear", lizardman: "mm.lizardman", ogre: "mm.ogre",
}));

/** The Kit axis's key for each troop type its page lists on foot. */
const KITS = Object.freeze(/** @type {Record<string, string | undefined>} */ ({
  lightInfantry: "lightInfantry", heavyInfantry: "heavyInfantry", slinger: "slingers", bowman: "bowmen",
  compositeBowman: "compositeBowmen", longbowman: "longbowmen", crossbowman: "crossbowmen",
}));

/**
 * @param {string} people
 * @param {string} type
 * @returns {Promise<Actor.Stored | null>}
 */
export async function troopBody(people, type) {
  const found = await creatureSource(CREATURES[people]);
  if (!found) return null;
  if (found.creature) return /** @type {Actor.Stored} */ (/** @type {unknown} */ (found.creature));
  const family = /** @type {Actor.Stored} */ (/** @type {unknown} */ (found.family));
  const kit = axesOf(/** @type {import("../lib/template-logic.mjs").TemplateDoc} */ (/** @type {unknown} */ (family))).find(({ key }) => key === KIT_AXIS)?.options?.find(({ key }) => key === KITS[type])?.key;
  const spec = { kind: "cell", variant: found.variant, family: found.familyId, ...(kit ? { kit } : {}) };
  const made = await mintPrototype(/** @type {never} */ (family), spec, protoKey(spec), { mayMake: game.user.can("ACTOR_CREATE") });
  return /** @type {Actor.Stored | null} */ (made?.actor ?? null);
}
