/**
 * The rules documents the formation's updates read, as data: `party` is every
 * document a press, a relay, an engine pass or a window of the party reads (the
 * journey's, the city's, the delve's, foraging, searching, hunger and thirst,
 * flight, the day's weather, the vessel figures a train's stations and
 * holds read, and the light table a strike reads the burn time of), `monsters`,
 * whose organisation tables a deploy of a stack that carries gear reads (`lib/group.mjs` `planCarry`, through the carry resolver)
 * in the combat bridge's deploy and a camp's, and `conditions`, whose blinded
 * row the pace of a party with a member who cannot see in the dark is cut by
 * (`formation-model.mjs` `blindedSpeedShare`). `encounters` is an encounter
 * throw, its card and the day's owed throws (the encounter chain's tables, the
 * cadence of `travel`, the delve throw's die and the weather's penalty on the
 * throw), entered only when a throw is due, so a party command that throws none
 * loads none of them; `stock` is a hex's stocking (the lairs and the encounter
 * chain's rarity and monster draws). `rules.mjs` builds the sets.
 */
export default {
  encounters: { docs: ["encounters", "travel", "delveEncounters", "weather"] },
  stock: { docs: ["encounters"] },
  party: { docs: ["travel", "cityTravel", "formation", "foraging", "searching", "delveEncounters", "survival", "flight", "monsters", "conditions", "weather", "voyages", "light", "senses", "throws"] },
};
