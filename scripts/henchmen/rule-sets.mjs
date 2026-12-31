/**
 * The rules documents the henchmen's updates read, as data, one set per family
 * of updates whose documents differ. `recruit` is a hiring market's own work (a
 * posting, a month's roll, a candidate, a hire from the market), which reads the
 * rarity and people documents beside the wages, the influence document's hiring offer and bribe tiers, the settlement table a market
 * class comes from and the availability grids. `pay` is everything that bills
 * or sets a wage, a share, a limit or a loyalty start (a payday, the reminder,
 * a hire that is not the market's, a group hire, a monster's recruitment, a
 * level change); it names `availability` because `henchmanWage` answers the
 * availability grid's wage where the wage ladder is not imported, and
 * `influence` for the hiring offer, the irrefusable offer and the loyalty
 * start those hires read. `loyalty` is the influence document alone, for a
 * loyalty change recorded outside a hire (a loyalty roll's outcome, a
 * calamity, a wound's penalty). `wages` is
 * a hired unit's rows, kinds, training and inspection, which read `wages` and `armyTables`;
 * `unit` adds the `monsters` document a beastman stack's wage reads, for the
 * update that stores a unit's wages (`unit-wage-figure.mjs`).
 * The four that price troops name `armyTables` for the peoples' wages and morale (RR 429).
 * `followers`, `slavery` and `morale` are one document each: the follower roll,
 * the slave market and the obedience page. `rules.mjs` builds the sets.
 */
export default {
  recruit: { docs: ["rarity", "people", "wages", "armyTables", "settlement", "availability", "influence"] },
  pay: { docs: ["wages", "armyTables", "availability", "influence"] },
  loyalty: { docs: ["influence"] },
  wages: { docs: ["wages", "armyTables"] },
  unit: { docs: ["wages", "armyTables", "monsters"] },
  followers: { docs: ["followers"] },
  slavery: { docs: ["slavery"] },
  morale: { docs: ["morale"] },
};
