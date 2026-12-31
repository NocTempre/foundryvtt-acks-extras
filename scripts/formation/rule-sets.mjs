/**
 * The rules documents the formation's updates read, as data: `party` is every
 * document a press, a relay, an engine pass or a window of the party reads (the
 * journey's, the city's, the delve's, foraging, searching, hunger and thirst,
 * flight, the day's weather, the vessel figures a train's stations and
 * holds read, the light table a strike reads the burn time of, and what harvesting a body takes), `monsters`,
 * whose organisation tables a deploy of a stack that carries gear reads (`lib/group.mjs` `planCarry`, through the carry resolver)
 * in the combat bridge's deploy and a camp's, and `conditions`, whose blinded
 * row the pace of a party with a member who cannot see in the dark is cut by
 * (`formation-model.mjs` `blindedSpeedShare`). `encounters` is an encounter
 * throw, its card and the day's owed throws (the encounter chain's tables, the
 * cadence of `travel`, the delve throw's die and the weather's penalty on the
 * throw), entered only when a throw is due, so a party command that throws none
 * loads none of them; `stock` is a hex's stocking (the lairs and the encounter
 * chain's rarity and monster draws); `forays` a dungeon or an encounter settled
 * by one roll, whose creatures are ranked by their experience; `npcs` a party of adventurers made for the Judge. `rooms` what a
 * dungeon's rooms are stocked from and when it is full, `buildings` a settlement's,
 * `towns` the settlement itself, `battles` two armies, `sieges` a stronghold
 * closed off and the throws of an assault, `skirmish` platoons on a map, whose cleaves are cut as those of a unit are. `rules.mjs` builds the sets.
 */
export default {
  encounters: { docs: ["encounters", "travel", "delveEncounters", "weather"] },
  evasion: { docs: ["encounters", "travel", "formation", "survival", "monsters", "conditions", "weather", "voyages", "light", "senses", "throws"] },
  sleep: { docs: ["survival"] },
  stock: { docs: ["encounters"] },
  forays: { docs: ["forays", "experience"] },
  npcs: { docs: ["npcs"] },
  buildings: { docs: ["buildings"] },
  battles: { docs: ["battles", "sieges", "wages"] },
  sieges: { docs: ["sieges"] },
  skirmish: { docs: ["skirmish", "battles", "forays", "wages", "fightTables"] },
  towns: { docs: ["towns", "wages", "availability"] },
  rooms: { docs: ["stocking", "delveEncounters", "treasure", "devotion"] },
  party: { docs: ["travel", "cityTravel", "formation", "foraging", "searching", "delveEncounters", "survival", "flight", "monsters", "conditions", "weather", "voyages", "light", "senses", "throws", "harvest"] },
};
