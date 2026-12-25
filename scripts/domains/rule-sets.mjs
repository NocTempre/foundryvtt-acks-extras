// @ts-check
/** The rules documents the domain's month reads, as data (`lib/rules/rule-set.mjs`). */
export default {
  levies: { docs: ["domain", "wages", "armyTables", "battles"] },
  court: { docs: ["npcs"] },
  month: { docs: ["domain", "vagaries", "senate"] },
  vagaries: { docs: ["vagaries", "domain", "influence", "wages", "followers", "availability", "sieges", "monsters"] },
  realms: { docs: ["realms", "domain"] },
  sites: { docs: ["sites", "construction", "domain"] },
  incursions: { docs: ["domain", "incursions", "campaigns", "encounters"] },
};
