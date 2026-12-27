// @ts-check
/** Where the two columns start on an even and an odd page. */
const STARTS = { even: 27, evenSecond: 211, odd: 36, oddSecond: 220 };

/**
 * The Shucked Oyster's page bands (`bandsOf`): two fixed columns, `restatedGap` the paragraph gap of its closing chapter alone, and
 * `glueTurns` a word its hyphen breaks at a column or page turn read as one.
 */
export const axBands = Object.freeze({
  splitLabels: true,
  statFlows: true,
  restatedGap: 16,
  glueTurns: true,
  topBand: 30,
  footY: 590,
  headX0: 20,
  rightEdge: 20,
  hang: 6,
  columns: Object.freeze({ even: Object.freeze([STARTS.even, STARTS.evenSecond]), odd: Object.freeze([STARTS.odd, STARTS.oddSecond]) }),
});
