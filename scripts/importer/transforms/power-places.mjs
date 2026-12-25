// @ts-check
/**
 * What a place of power does (JJ pp. 88-91), from the staging records of the
 * `power` document to one engine table: a row for each source at each rank,
 * editable. A place of an element is one row for all four, since the page
 * prints them so. The words of a cell are kept where a figure would lose their
 * meaning, for the Judge to read. It reads no source.
 */

/** The document the table joins. */
export const POWER_DOC_ID = "power";

/** @typedef {[table: string, part: string]} From the raw table and the part of its cell */

/** The columns of each source's rows, and the raw cell each is read from. */
const COLUMNS = Object.freeze({
  evil: /** @type {Record<string, From>} */ ({
    deathLevels: ["evilDeath", "figure"], healingLevels: ["evilHealing", "figure"], research: ["evilResearch", "figure"],
    creatures: ["evilCreatures", "figure"], raisedHp: ["evilRaised", "figure"], raisedTimes: ["evilRaised", "second"],
    chance: ["evilRises", "pct"], every: ["evilRises", "every"], turning: ["evilTurning", "words"], corruption: ["evilCorruption", "words"],
  }),
  good: /** @type {Record<string, From>} */ ({
    deathLevels: ["goodDeath", "figure"], healingLevels: ["goodHealing", "figure"], research: ["goodResearch", "figure"],
    restHp: ["goodRest", "figure"], enervation: ["goodEnervation", "figure"], turning: ["goodTurning", "words"], corruption: ["goodCorruption", "words"],
  }),
  element: /** @type {Record<string, From>} */ ({
    ownLevels: ["elementOwn", "figure"], otherLevels: ["elementOther", "figure"], research: ["elementResearch", "figure"],
    creatures: ["elementCreatures", "figure"], raisedHp: ["elementRaised", "figure"], raisedTimes: ["elementRaised", "second"],
    chance: ["elementComes", "pct"], every: ["elementComes", "every"], stays: ["elementComes", "stays"],
  }),
});

/** The columns that keep the page's words; every other is a figure. */
const WORDED = Object.freeze(["every", "stays", "turning", "corruption"]);

const RANKS = Object.freeze(["minor", "major", "supreme"]);

/**
 * The engine table and the raw tables it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [POWER_DOC_ID]: { powerPlaces: [...new Set(Object.values(COLUMNS).flatMap((columns) => Object.values(columns).map(([table]) => table)))] },
});

/** @typedef {{id: string, source: string, rank: string} & Record<string, string | number | null>} PowerRow */

/**
 * The engine table from the raw ones, or nothing.
 * @param {Record<string, unknown>} [raw]
 * @returns {{powerPlaces?: {rows: PowerRow[]}}}
 */
export function assemblePowerPlaces(raw = {}) {
  const said = /** @type {Record<string, {line?: Record<string, string | number | number[] | null>} | undefined>} */ (raw);
  const rows = Object.entries(COLUMNS).flatMap(([source, columns]) => RANKS.flatMap((rank) => {
    const cells = Object.entries(columns).flatMap(([key, [table, part]]) => {
      const cell = said[table]?.line?.[`${rank}_${part}`] ?? null;
      const value = Array.isArray(cell) ? cell[0] : cell;
      if (WORDED.includes(key)) return typeof value === "string" ? [[key, value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()]] : [];
      return typeof value === "number" ? [[key, value]] : [];
    });
    return cells.length > 0 ? [/** @type {PowerRow} */ ({ id: `${source}-${rank}`, source, rank, ...Object.fromEntries(cells) })] : [];
  }));
  return rows.length > 0 ? { powerPlaces: { rows } } : {};
}
