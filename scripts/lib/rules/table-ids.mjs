// @ts-check
/**
 * The ids the imported tables are filed under, which the import writes and the
 * rules read: a document's id, and the lists and grids it holds. Pure.
 */

/** The registry document the treasure tables are read into. */
export const TREASURE_DOC_ID = "treasure";

/**
 * The special lists each dice legend's rows stand for, in the page's order: a
 * legend row is tagged with one of these by the extraction map.
 */
export const LEGEND_LISTS = Object.freeze({
  gemDice: Object.freeze(["ornamental", "gem", "brilliant"]),
  jewelryDice: Object.freeze(["trinket", "jewelry", "regalia"]),
});

/** The registry document the magic-item tables are read into. */
export const MAGIC_ITEM_DOC_ID = "magicItemTables";

/** The id of the Tome's weapon-kind list: the die that says which kind of weapon a generic weapon row stands for. */
export const ARMS_KIND_ID = "weaponKinds.bands";

/** The setting-appropriate arms grids, one table each. */
export const ARMS_GRIDS = Object.freeze(/** @type {const} */ (["armsArmor", "armsAmmo", "armsAxe", "armsBludgeon", "armsBow", "armsSpear", "armsSword", "armsOther"]));

/** The terrains a monster grid is filed under. */
export const MONSTER_TERRAINS = Object.freeze(/** @type {const} */ ([
  "barrensRocky", "barrensTundra", "desert", "forestDeciduous", "forestTaiga", "grasslandFarm", "grasslandSavanna", "grasslandSteppe", "hills",
  "jungle", "mountainsForested", "mountainsSnowy", "mountainsVolcanic", "riverLand", "riverDesertJungle", "scrublandSparse", "scrublandDense", "swamp",
]));
