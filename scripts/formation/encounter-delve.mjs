// @ts-check
/**
 * What a delve's encounter check asks and answers with: its board, and the
 * table a hit is read from. With no table in use, the dungeon level of the zone
 * or the scene picks the book's (`wanderingTable`).
 */
import { askEncounter } from "./encounter-board.mjs";
import { drawEncounter, encounterFacts, encounterUse, postNoLevel } from "./encounter-use.mjs";
import { wanderingTable } from "./wandering.mjs";

/** @typedef {import("./encounter-use.mjs").Layer} Layer */
/** @typedef {import("./encounter-board.mjs").EncounterOverride} EncounterOverride */
/** @typedef {{name: string, tableId?: string | null}} Party */

/**
 * The board of a delve's encounter check, opened on what the check would read.
 * @param {Party} formation
 * @param {{layers: Layer[], fields: {dungeonLevel?: number}}} zones
 * @param {import("./encounter-use.mjs").Holder | null | undefined} scene
 */
export const askDelve = (formation, { layers, fields }, scene) =>
  askEncounter({ use: encounterUse(formation, layers), facts: encounterFacts(fields), layers, scene, meets: true });

/**
 * Read what a hit meets.
 * @param {Party} formation
 * @param {import("./encounter-use.mjs").EncounterUse & {place: string}} use
 * @param {{dungeonLevel?: number}} fields what the zones and the scene state
 * @param {EncounterOverride | null} over the board's answer for this one check
 * @returns {Promise<TableResult[]>} the rows it ended on, none where nothing was named
 */
export async function meetDelve(formation, use, fields, over) {
  const facts = over?.facts ?? encounterFacts(fields);
  const { value = "", thrown = false } = facts["dungeonLevel"] ?? {};
  const dungeonLevel = thrown ? fields.dungeonLevel ?? 0 : Number(value);
  const { choice } = over ?? use;
  if (choice.uuid) {
    return drawEncounter(formation, choice, { facts, dungeonLevel });
  }
  if (use.place || dungeonLevel === 0) return [];
  const wandering = /** @type {{uuid: string, level: number} | null} */ (await wanderingTable(dungeonLevel, formation.name));
  if (wandering) return drawEncounter(formation, { ...choice, uuid: wandering.uuid }, { facts, dungeonLevel, level: wandering.level });
  await postNoLevel(formation, dungeonLevel);
  return [];
}
