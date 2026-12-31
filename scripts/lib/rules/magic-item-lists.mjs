// @ts-check
/**
 * The lists the magic-item tables hold: which table each stands in, the book
 * that declares it, and the table its rows name lists of. The import files
 * under these ids and the rules read them. Pure.
 */

/** The categories and the rarities a table of item lists is split by. */
const CATEGORIES = ["potions", "rings", "scrolls", "implements", "misc", "swords", "armors", "weapons"];
const RARITIES = ["common", "uncommon", "rare", "veryRare", "legendary"];

/**
 * The ids of a run of numbered lists.
 * @type {(name: string, count: number) => string[]}
 */
const numbered = (name, count) => Array.from({ length: count }, (_, i) => `${name}${i + 1}`);

/** How many lists each category's second die picks among. */
const SUBTABLES = { potions: 7, rings: 5, scrolls: 5, implements: 6, misc: 10, swords: 4, weapons: 4, armors: 4 };
/** The spell levels a scroll's columns stand for. */
const SPELL_LEVELS = 6;

/**
 * One declaration of a table's lists: `from` the book that declares it, null for a shared table; `hops` the table its rows name lists of.
 * @typedef {{from: string | null, table: string, hops: string | null, lists: string[]}} ListUnit
 */

/** @type {{table: string, hops?: string, lists: string[]}[]} */
const SHARED = [
  { table: "classicType", hops: "classic", lists: ["bands"] },
  { table: "classic", lists: CATEGORIES },
  { table: "heroic", lists: RARITIES },
  { table: "scrollLanguages", lists: ["bands"] },
  { table: "scrollSpellLevels", lists: numbered("col", SPELL_LEVELS) },
  { table: "treasureMaps", lists: ["contents", "clueSpecifics", "clueConcealment", "clueCode"] },
  { table: "creatureType", lists: ["bands"] },
];

/** @type {{table: string, hops?: string, lists: string[]}[]} */
const TOME = [
  { table: "classicType", hops: "classic", lists: ["bands"] },
  { table: "classic", hops: "subtables", lists: CATEGORIES },
  { table: "heroic", hops: "subtables", lists: RARITIES },
  { table: "subtables", lists: Object.entries(SUBTABLES).flatMap(([name, count]) => numbered(name, count)) },
  { table: "weaponKinds", lists: ["bands"] },
  { table: "scrollLanguages", lists: ["bands"] },
  { table: "scrollSpellLevels", lists: numbered("col", SPELL_LEVELS) },
  { table: "treasureMaps", lists: ["contents", "clueSpecifics", "clueConcealment", "clueCode"] },
];

/**
 * Every declaration, the shared tables first.
 * @type {readonly ListUnit[]}
 */
export const LIST_UNITS = Object.freeze([...SHARED.map((unit) => ({ from: null, unit })), ...TOME.map((unit) => ({ from: "tt", unit }))].map(({ from, unit: { hops = null, ...unit } }) => ({ from, hops, ...unit })));

/** The tables whose non-hopping lists are item lists a row of which can link to an entry. */
export const REF_TABLES = Object.freeze(["classic", "heroic", "subtables"]);

/** The tables that are one list, `bands`, in every declaration: such a table's cite is its list's own. */
export const SINGLE_LIST_TABLES = Object.freeze([...new Set(LIST_UNITS.map((u) => u.table))].filter((table) => LIST_UNITS.every((u) => u.table !== table || u.lists.join() === "bands")));
