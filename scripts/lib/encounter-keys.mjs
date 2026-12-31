// @ts-check
/** The keys the encounter tables are filed under and branch on: a leaf, which the table catalog links its rows by. */

/**
 * The territory table's five columns, left to right. The MAPPING from a
 * party's territory and road to a column is the rule's own: each column
 * serves a roaded territory and the next-wilder unroaded one.
 */
export const ENCOUNTER_COLUMNS = Object.freeze([
  "civilizedRoad",
  "civilizedOrBorderlandsRoad",
  "borderlandsOrOutlandsRoad",
  "outlandsOrUnsettledRoad",
  "unsettled",
]);

/** What a territory throw can land on. The terrain kinds share their flag. */
export const ENCOUNTER_OUTCOMES = Object.freeze({
  columnShift: { label: "ACKS-FORMATION.travel.enc.outcome.columnShift" },
  none: { label: "ACKS-FORMATION.travel.enc.outcome.none" },
  civilized: { label: "ACKS-FORMATION.travel.enc.outcome.civilized" },
  monster: { label: "ACKS-FORMATION.travel.enc.outcome.monster" },
  dangerousTerrain: { label: "ACKS-FORMATION.travel.enc.outcome.dangerousTerrain", terrainKind: "dangerous" },
  valuableTerrain: { label: "ACKS-FORMATION.travel.enc.outcome.valuableTerrain", terrainKind: "valuable" },
  uniqueTerrain: { label: "ACKS-FORMATION.travel.enc.outcome.uniqueTerrain", terrainKind: "unique" },
});

/** The four monster rarities, common to every terrain sub-table. */
export const RARITIES = Object.freeze(["common", "uncommon", "rare", "veryRare"]);

/** The lang key of what a chain came to; `stopped` is a table that could not be read to its end, never "no encounter". */
export const outcomeLabel = (/** @type {string} */ outcome) =>
  (outcome === "stopped" ? "ACKS-FORMATION.travel.enc.outcome.stopped" : Object.entries(ENCOUNTER_OUTCOMES).find(([key]) => key === outcome)?.[1].label ?? ENCOUNTER_OUTCOMES.none.label);
