// @ts-check
/**
 * Whom a ruler can call on (JJ 249-251), worked out from the imported tables:
 * the money there is for them and the sample court of a title. No document here.
 */

/** @typedef {{id: number, min: number | null, max: number | null, title: string, income: number | null, salary: number | null, supply: number | null, tithe: number | null}} RulerRow */
/** @typedef {{id: string, court: string, level: number, salary: number | null, divine: number | null, others: number | null}} CourtRow */
/** @typedef {{level: number, divine: number, others: number}} Seat How many the court holds of a level, those of a divine order apart. */
/** @typedef {{income: number | null, salary: number | null, supply: number | null, tithe: number | null}} Purse */

/** @typedef {"divine" | "others"} Side */

/** The two purses a court is kept from. */
export const SIDES = Object.freeze(/** @type {Side[]} */ (["others", "divine"]));

/**
 * The row a ruler's level falls on; of several titles, the first printed.
 * @param {RulerRow[]} rows
 * @param {number} level
 * @returns {RulerRow | null}
 */
export const rulerAt = (rows, level) => rows.find(({ min, max }) => min !== null && min <= level && level <= (max ?? min)) ?? null;

/**
 * The sample court a title names, blank where none is printed for it.
 * @param {CourtRow[]} rows
 * @param {string} title
 * @returns {string}
 */
export const courtOf = (rows, title) => rows.find(({ court }) => court === title.trim().toLowerCase())?.court ?? "";

/**
 * A court's people, level by level.
 * @param {CourtRow[]} rows
 * @param {string} court
 * @returns {Seat[]}
 */
export const seatsOf = (rows, court) => rows.filter((row) => row.court === court).map(({ level, divine, others }) => ({ level, divine: divine ?? 0, others: others ?? 0 }));

/** Every level any court holds, highest first. */
export const levelsOf = (/** @type {CourtRow[]} */ rows) => [...new Set(rows.map(({ level }) => level))].toSorted((a, b) => b - a);

/**
 * What a ruler of a level is paid a month; the salaries are the same in every court.
 * @param {CourtRow[]} rows
 * @param {number} level
 * @returns {number | null}
 */
export const salaryOf = (rows, level) => rows.find((row) => row.level === level && row.salary !== null)?.salary ?? null;

/**
 * The money there is for each side: the tithes for a divine order, and for the
 * rest the income less the ruler's own pay and the supply of the troops.
 * @param {Purse} purse
 * @returns {Record<Side, number | null>}
 */
export function moneyFor({ income, salary, supply, tithe }) {
  const others = income === null || salary === null || supply === null ? null : Math.max(0, income - salary - supply);
  return { divine: tithe, others };
}

/**
 * What one side of a court is paid a month, null where a salary is not known.
 * @param {Seat[]} seats
 * @param {Side} side
 * @param {CourtRow[]} rows
 * @returns {number | null}
 */
export function paidTo(seats, side, rows) {
  let sum = 0;
  for (const seat of seats) {
    if (seat[side] === 0) continue;
    const salary = salaryOf(rows, seat.level);
    if (salary === null) return null;
    sum += salary * seat[side];
  }
  return sum;
}

/**
 * A court as a card's button carries it, and back.
 * @param {Seat[]} seats
 * @returns {string}
 */
export const packSeats = (seats) => seats.map(({ level, others, divine }) => `${level}:${others}:${divine}`).join(",");

/** @type {(packed: string) => Seat[]} */
export const unpackSeats = (packed) => packed.split(",").filter(Boolean).map((one) => {
  const [level = 0, others = 0, divine = 0] = one.split(":").map(Number);
  return { level, others, divine };
});
