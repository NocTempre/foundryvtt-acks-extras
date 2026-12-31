// @ts-check
/* global foundry, console */
/**
 * What play asks of the shipped cookbook, from the small lists compiled out of
 * it (`tools/importer/play-lookups.mjs`). Each is fetched when first asked for,
 * never at join, and one that would not load is asked for again next time.
 */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{family: string, variant: string}} Fold */
/** @typedef {{families: Record<string, Fold | undefined>, parts: string[]}} Families */

/** @type {Map<string, Promise<unknown>>} the lists fetched or on their way */
const held = new Map();

/**
 * @param {string} name
 * @param {unknown} none what a list that would not load answers with
 * @returns {Promise<unknown>}
 */
function lookup(name, none) {
  const asked = held.get(name) ?? foundry.utils.fetchJsonWithTimeout(`modules/${MODULE_ID}/cookbook/play/${name}.json`);
  held.set(name, asked);
  return asked.catch((/** @type {unknown} */ error) => {
    held.delete(name);
    console.warn(`${MODULE_ID} | the list of ${name} could not be read`, error);
    return none;
  });
}

const families = async () => /** @type {Families} */ (await lookup("families", { families: {}, parts: [] }));

/**
 * The family template an entry is folded into and the variant option that
 * stands for it, null for an entry of its own.
 * @param {string} id a cookbook id, with or without a `#section`
 * @returns {Promise<Fold | null>}
 */
export const familyOf = async (id) => (await families()).families[id.split("#", 1)[0] ?? ""] ?? null;

/**
 * The map extractions that are a part of a place, and never the place's own map.
 * @returns {Promise<Set<string>>}
 */
export const mapParts = async () => new Set((await families()).parts);

/**
 * The page a creature prints on, "" for an id the list does not know.
 * @param {string} id
 * @returns {Promise<string>}
 */
export const creaturePage = async (id) => /** @type {Record<string, string | undefined>} */ (await lookup("pages", {}))[id.split("#", 1)[0] ?? ""] ?? "";

/**
 * Definition ids by the folded name that prints them (`idForName`).
 * @returns {Promise<Map<string, string[]>>}
 */
export const abilityIds = async () => new Map(Object.entries(/** @type {Record<string, string[]>} */ (await lookup("abilities", {}))));
