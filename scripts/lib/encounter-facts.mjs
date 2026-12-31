// @ts-check
/**
 * What an encounter table is asked for, and the words that say it.
 */
import { makeLoc } from "./util.mjs";
import { TERRAIN } from "./vehicle-terrain.mjs";
import { TERRITORY_KEYS } from "./country-keys.mjs";
import { ENCOUNTER_TERRAINS } from "./encounter-terrains.mjs";
import { ENCOUNTER_COLUMNS } from "./encounter-keys.mjs";

/** @typedef {import("./table-walk.mjs").Facts} Facts */

const LANG_PREFIX = "ACKS-FORMATION.encounterUse";

export const loc = makeLoc(LANG_PREFIX);

const say = makeLoc("ACKS-FORMATION");

/** The deepest level a zone or a scene may state. */
const DEEPEST = 20;

/**
 * The facts of a place a table's rows may be picked by; "" stands for one that is not known there.
 * @param {{dungeonLevel?: number, terrain?: string, territory?: string, column?: string}} [here]
 * @returns {Facts}
 */
export function encounterFacts({ dungeonLevel = 0, terrain = "", territory = "", column = "" } = {}) {
  const named = (/** @type {readonly string[]} */ keys, /** @type {string} */ root) => keys.map((key) => ({ key, label: say(`${root}.${key}`) }));
  return {
    dungeonLevel: {
      label: loc("fact.dungeonLevel"),
      when: loc("when.dungeonLevel"),
      value: dungeonLevel > 0 ? String(dungeonLevel) : "",
      values: Array.from({ length: DEEPEST }, (_, i) => ({ key: String(i + 1), label: String(i + 1) })),
    },
    territory: { label: loc("fact.territory"), when: loc("when.territory"), value: territory, values: named(TERRITORY_KEYS, "travel.territory") },
    column: { label: loc("fact.column"), when: loc("when.column"), value: column, values: named(ENCOUNTER_COLUMNS, "travel.enc.column") },
    terrain: {
      label: loc("fact.terrain"),
      when: loc("when.terrain"),
      value: terrain,
      values: Object.entries(ENCOUNTER_TERRAINS).map(([key, { label, ground, monsters, civilized }]) => ({ key, label: game.i18n.localize(label), match: [monsters, civilized], family: game.i18n.localize(ground ? TERRAIN[/** @type {keyof typeof TERRAIN} */ (ground)].label : ENCOUNTER_TERRAINS.riverLand.label) })),
    },
  };
}
