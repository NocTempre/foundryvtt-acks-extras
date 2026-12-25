// @ts-check
/** The documents magic's commands read: `research` (projects, rituals, sacrifice, power lifetimes, creatures made, experiments and item designs), `devotion` (a dungeon's master, a congregation and what divine power is spent on, each with the research throw), `gnosis` (the ceremony's throw and purify) and `spellBuild` (the charts a custom spell is chosen from). */
export default {
  research: { docs: ["magicResearch", "creations", "experiments", "itemDesign"] },
  devotion: { docs: ["devotion", "magicResearch"] },
  gnosis: { docs: ["gnosis"] },
  spellBuild: { docs: ["customSpells"] },
};
