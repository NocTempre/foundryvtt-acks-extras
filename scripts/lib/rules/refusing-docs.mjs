// @ts-check
/**
 * The rules documents whose reads refuse a table no entry loaded
 * (`lib/tables.mjs` `setReadMode`): a read of one of their tables that is still
 * pending throws `TableNotInHand`, which a `RuleSet` command turns into its
 * feature's refusal. Each fold of the rule-tables redo adds its documents here,
 * and the list goes when refusing becomes every document's default.
 */
export default [
  // The formation's eight documents: the journey, the city, the delve, foraging, searching, survival and flight.
  "travel",
  "cityTravel",
  "formation",
  "foraging",
  "searching",
  "delveEncounters",
  "survival",
  "flight",
  // The markets' goods and rates: the mercantile catalogue and rules, the trade-route table and the construction rates.
  "mercantile",
  "demand",
  "construction",
  // The follower roll's tables (read by the followers window alone) and the slave market's.
  "followers",
  "slavery",
  // The henchmen's wage ladder and troop grids, the hiring grids, the settlement table a market class derives from and the obedience page.
  "wages",
  "availability",
  "settlement",
  "morale",
  // The wounds document: the eleven wound tables and the scarring row.
  "wounds",
  // The conditions' modifier rows (the blinded share, the web's penalty) and the escape figures.
  "conditions",
  // The hoard tables, the magic-item tables a roll walks, and the special-component figures (a body harvested in a scene search).
  "treasure",
  "magicItemTables",
  "harvest",
  // The wilderness encounter chain's tables and the hex stocking's lairs.
  "encounters",
  // The class rarity tiers and distribution, the rarity of an availability row and the qualification modifiers.
  "rarity",
  // The peoples: the culture rows, the hiring identity's tables and the Judge's homeland languages (the stored homeland figure's inputs).
  "people",
  // The experience document: the key-attribute bands, the legacy rates, the 0th-level threshold and the implicit slots (the stored adjustment and threshold's inputs).
  "experience",
  // The voyages (the sea speeds, the crew seats, the navigation and hazard throws, the hull rates) and the weather (the day's bands, the conditions' speed and effects, the fronts and the ground's accumulation).
  "voyages",
  "weather",
  // The light sources' reach and burn time and the senses' reaches: read at rest through the stored figures, and from the tables only by the strike, a lone actor's light, the map import and the figure keeper.
  "light",
  "senses",
  // The natural-die edges and the size step, the man-sized body, the ring capacity, the retrieval carriers, the Disguise figures and resistance's figures: read at rest through stored figures, and from the tables only by the figure keeper.
  "throws",
  "capacity",
  "wearSlots",
  "gearAccess",
  "disguise",
  "defenses",
  // The equipment's tables: the loadout's hold, veto and effect read eight of them at rest through the stored gear figure, and the rest only a command or the item sheet's console loads.
  "equipment",
  // The hit point floor and gains and the character generation figures: read by the class apply, the level-up climb, the sheet's hit-dice roll, the Scores Generator and the template table's build, each after it has loaded them; the method list is read at rest through its stored figure.
  "hitPoints",
  "chargen",
  // The open ability families' pick lists: loaded by an open family's ability sheet, the ranked grant, the template materialization and the PDF import's match.
  "acks.selectionVocab",
  // The class builder's engine tables and armour limits: read by the class sheet's builder panel and its derive press, the class import and the loadout, each after it has loaded them.
  "acks.classBuilder",
];
