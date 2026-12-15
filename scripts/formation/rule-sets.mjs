/**
 * The rules documents the formation's updates read, as data: `party` is every
 * document a press, a relay, an engine pass or a window of the party reads (the
 * journey's, the city's, the delve's, foraging, searching, hunger and thirst,
 * and flight), `monsters`, whose organisation tables a deploy of a
 * stack that carries gear reads (`lib/group.mjs` `planCarry`, through the
 * carry resolver) in the combat bridge's deploy and a camp's, and `conditions`,
 * whose blinded row the pace of a party with a member who cannot see in the dark
 * is cut by (`formation-model.mjs` `blindedSpeedShare`). `rules.mjs` builds the set.
 */
export default {
  party: { docs: ["travel", "cityTravel", "formation", "foraging", "searching", "delveEncounters", "survival", "flight", "monsters", "conditions"] },
};
