// @ts-check
/**
 * The delve's wandering monsters (JJ pp. 36-37), from the staging grids the
 * `delveEncounters` extraction keeps to two engine tables of that document:
 * `monsterLevels`, by dungeon level the bands that name a monster level, and
 * `wandering`, by monster level the bands that name a creature and its number.
 * It reads no source. A cell that is not read leaves its band out.
 */
import { parseBand, repairName } from "../encounters-binding.mjs";

/** The document the tables join; the same id the delve encounter binding writes. */
export const WANDERING_DOC_ID = "delveEncounters";

/**
 * The engine tables and the raw tables they are read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [WANDERING_DOC_ID]: { monsterLevels: ["monsterLevelsRaw"], wandering: ["wanderingUpperRaw", "wanderingLowerRaw"] },
});

/** @typedef {Record<string, Record<string, string | null | undefined> | null | undefined>} RawGrid rows by printed number, cells by monster level */
/** @typedef {{min: number, max: number}} Band */

/**
 * The engine tables from the raw ones; a table with nothing read is left out.
 * @param {{monsterLevelsRaw?: RawGrid, wanderingUpperRaw?: RawGrid, wanderingLowerRaw?: RawGrid}} [raw]
 * @returns {{monsterLevels?: Record<string, (Band & {level: number})[]>, wandering?: Record<string, (Band & {name: string})[]>}}
 */
export function assembleWandering({ monsterLevelsRaw, wanderingUpperRaw, wanderingLowerRaw } = {}) {
  /** @type {Record<string, (Band & {level: number})[]>} */
  const monsterLevels = {};
  for (const [dungeon, cells] of Object.entries(monsterLevelsRaw ?? {})) {
    const bands = Object.entries(cells ?? {}).flatMap(([level, cell]) => {
      const band = /** @type {Band | null} */ (parseBand(cell));
      return band && Number(level) ? [{ ...band, level: Number(level) }] : [];
    });
    if (bands.length > 0) monsterLevels[dungeon] = bands;
  }
  /** @type {Record<string, (Band & {name: string})[]>} */
  const wandering = {};
  for (const grid of [wanderingUpperRaw, wanderingLowerRaw]) {
    for (const [face, cells] of Object.entries(grid ?? {})) {
      for (const [level, cell] of Object.entries(cells ?? {})) {
        const name = /** @type {string | null} */ (repairName(cell));
        if (name && Number(level)) wandering[level] = [...(wandering[level] ?? []), { min: Number(face), max: Number(face), name }];
      }
    }
  }
  return {
    ...(Object.keys(monsterLevels).length > 0 ? { monsterLevels } : {}),
    ...(Object.keys(wandering).length > 0 ? { wandering } : {}),
  };
}
