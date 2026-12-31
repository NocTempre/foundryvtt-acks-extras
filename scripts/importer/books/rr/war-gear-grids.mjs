// @ts-check
/**
 * Two price tables of the Rulebook beside the gear and clothing grids, as
 * `gear-prices.mjs` reads a grid: the war machines with their ammunition, the
 * naval machines and the siege engines (RR p. 136), and what a night's kennel
 * and stable cost (RR p. 131), whose neighbours print one figure and no range.
 */
export const WAR_MACHINES = Object.freeze({
  grid: "warMachines",
  page: 138,
  fit: { name: "letters", cost: "price" },
  rowTol: 3,
  sides: [
    { nameX0: 45, nameX1: 244, costX: 262, encX: null },
    { nameX0: 304, nameX1: 496, costX: 516, encX: null },
  ],
});

/** The kennel's and the stable's prices by the night. */
export const STABLING = Object.freeze({
  grid: "stabling",
  page: 133,
  fit: { name: "letters", cost: "price-range" },
  rowTol: 3,
  fewest: 3,
  fittingOnly: true,
  sides: [{ nameX0: 322, nameX1: 470, costX: 514, encX: null }],
});
