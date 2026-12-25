// @ts-check
/**
 * What a settlement's building is and who is in it (JJ 223-232): the order the
 * page's throws come in and which table each falls on. Pure: every band, chance
 * and die is a row of the imported `buildings` tables, handed in.
 */

export const BUILDING_SIZES = Object.freeze(/** @type {const} */ (["small", "medium", "large", "huge"]));
export const BUILDING_TYPES = Object.freeze(/** @type {const} */ (["cot", "townhouse", "villa", "shop", "shophouse", "manufactory", "depot", "bawdyhouse", "cantina", "inn", "tavern", "bathhouse", "latrine", "shrine", "pen"]));
export const BUILDING_DISTRICTS = Object.freeze(/** @type {const} */ (["lower", "middle", "upper", "official"]));
export const BUILDING_USES = Object.freeze(/** @type {const} */ (["store", "workshop"]));

/** @typedef {typeof BUILDING_SIZES[number]} Size */
/** @typedef {typeof BUILDING_TYPES[number]} Type */
/** @typedef {typeof BUILDING_DISTRICTS[number]} District */
/** @typedef {typeof BUILDING_USES[number]} Use */
/** @typedef {{min: number, max: number}} Band */
/** @typedef {{id: string, name: string, size: Size, type: Type, district: District, use: Use | "", units: number | null, people: string, trade: string, goods: string, walls: string, roof: string, wages: number | null, coin: number | null, worth: number | null, times: number | null}} Building `times`: how often over the wages its goods are worth. */
/** @typedef {Partial<Record<Size, number>> & {splitMedium?: number, splitLarge?: number, splitHuge?: number, splitMediumDice?: string, splitLargeDice?: string, splitHugeDice?: string, shopDie?: string, storeTo?: number, penDie?: string, largeBonus?: number, hugeBonus?: number, coinFactor?: number, goodsDie?: string}} BuildingFigures */
/**
 * @typedef {object} BuildingTables
 * @property {(Band & {size: Size, type: Type})[]} types
 * @property {{id: string, who: string, workshop?: string}[]} occupants
 * @property {(Band & {where: string, calling: string, name: string, note?: string})[]} people
 * @property {(Band & {list: string, name: string, note?: string})[]} callings
 * @property {(Band & {path: string, name: string})[]} npcClasses
 * @property {(Band & {level: number})[]} levels
 * @property {{id: Size, kinds: string, dice: string, gp?: number | null, workers: string, chance?: number | null}[]} depots
 * @property {(Band & {name: string, patrons?: string})[]} shows
 * @property {(Band & {holds: string})[]} pens
 * @property {(Band & {district: District, name: string, order: number, masonry: boolean})[]} walls
 * @property {(Band & {district: District, name: string, order: number, masonry: boolean})[]} roofs
 * @property {BuildingFigures} figures
 */

/**
 * The bands a building's size falls in, from the share of each.
 * @param {BuildingFigures} figures
 * @returns {(Band & {size: Size})[]} none where a share was not read
 */
export function sizeBands(figures) {
  let top = 0;
  const bands = BUILDING_SIZES.map((size) => {
    const min = top + 1;
    top += figures[size] ?? 0;
    return { size, min, max: top };
  });
  return BUILDING_SIZES.every((size) => (figures[size] ?? 0) > 0) ? bands : [];
}

/** @type {Readonly<Record<Size, Size | null>>} */
const WITHIN = Object.freeze({ small: null, medium: "small", large: "small", huge: "medium" });

/**
 * How a building of a size may be several smaller ones.
 * @param {BuildingFigures} figures
 * @param {Size} size
 * @returns {{chance: number, dice: string, size: Size} | null}
 */
export function splitOf(figures, size) {
  const within = WITHIN[size];
  const { chance, dice } = { small: { chance: 0, dice: "" }, medium: { chance: figures.splitMedium, dice: figures.splitMediumDice }, large: { chance: figures.splitLarge, dice: figures.splitLargeDice }, huge: { chance: figures.splitHuge, dice: figures.splitHugeDice } }[size];
  return within && chance && dice ? { chance, dice, size: within } : null;
}

/** Whether a building sells or makes things. */
export const trades = (/** @type {Type} */ type) => type === "shop" || type === "shophouse" || type === "manufactory";

/**
 * The printed line of who is in a building; a size the page has none for takes the nearest
 * of its kind, and a huge townhouse is a villa.
 * @param {BuildingTables["occupants"]} rows
 * @param {Type} type
 * @param {Size} size
 * @param {Use | ""} use
 */
export function occupantLine(rows, type, size, use) {
  const kind = type === "townhouse" && size === "huge" ? "villa" : type;
  const away = (/** @type {{id: string}} */ { id }) => Math.abs(BUILDING_SIZES.findIndex((one) => id.endsWith(`.${one}`)) - BUILDING_SIZES.indexOf(size));
  const row = rows.filter(({ id }) => id === kind || id.startsWith(`${kind}.`)).toSorted((a, b) => away(a) - away(b))[0];
  return (use === "workshop" && row?.workshop ? row.workshop : row?.who) ?? "";
}

/**
 * The column of the random occupants a dwelling's owners are thrown on.
 * @param {Type} type
 * @param {Size} size
 * @returns {string} blank for a building whose people the page names
 */
export function dwellingColumn(type, size) {
  if (type === "cot") return size === "small" ? "smallCot" : "mediumCot";
  if (type !== "townhouse" || size === "huge") return "";
  return size === "large" ? "largeTownhouse" : "mediumTownhouse";
}

/** The list a random occupant's trade is thrown on, by who it is. */
export const LIST_OF = Object.freeze(/** @type {Record<string, string>} */ ({
  laborer: "labour", apprentice: "artisan", journeyman: "artisan", master: "artisan", merchantApprentice: "merchant", merchant: "merchant", merchantMaster: "merchant",
  specialist: "specialist", hosteller: "hostel", entertainer: "entertainer", mercenary: "mercenary", ecclesiastic: "ecclesiastic", magician: "magician",
}));

/** Those who follow a class for their living, by the column of the class table that names it. */
export const PATH_OF = Object.freeze(/** @type {Record<string, string>} */ ({ thief: "thief", fighter: "fighter", crusader: "crusader", mage: "mage" }));

/** Those whose note tells of veterans, whose level the page states. */
export const VETERANS = Object.freeze(new Set(["legionary", "mercenary"]));

/** The class of the one who always keeps a building, by its kind and size. */
export const KEEPER_PATH = Object.freeze(/** @type {Record<string, string>} */ ({ "villa.huge": "fighter", "bawdyhouse.medium": "thief", "bawdyhouse.large": "thief", "shrine.huge": "crusader" }));

/** The class of the one whom a chance in the building's own line may make one. */
export const CHANCE_PATH = Object.freeze(/** @type {Record<string, string>} */ ({ "villa.large": "fighter", "villa.huge": "fighter", "shop.large": "venturer", "shophouse.large": "venturer" }));

const BETTER = Object.freeze(new Set(["villa", "bathhouse", "shrine"]));

/**
 * What a building's size adds to the throws for how it is made.
 * @param {BuildingFigures} figures
 * @param {Type} type
 * @param {Size} size
 */
export function madeBonus(figures, type, size) {
  if (!BETTER.has(type)) return 0;
  if (size === "huge") return figures.hugeBonus ?? 0;
  return size === "large" && type !== "shrine" ? (figures.largeBonus ?? 0) : 0;
}

/**
 * How a building is made in a district. A throw past the last band takes the last, and a bathhouse is masonry at the least.
 * @param {BuildingTables["walls"]} rows
 * @param {District} district
 * @param {number} total
 * @param {boolean} [masonry]
 */
export function madeOf(rows, district, total, masonry = false) {
  const here = rows.filter((row) => row.district === district);
  const found = here.find((row) => total >= row.min && total <= row.max) ?? here.at(-1);
  if (!found || !masonry || found.masonry) return found?.name ?? "";
  return (here.find((row) => row.masonry) ?? found).name;
}

/**
 * What a building's wages say it holds, in gold. The goods are the wages times
 * their figure; `byCoin`, the erratum's reading, takes the coin times it where
 * the coin is known, and `written` is then what the wages give.
 * @param {Pick<Building, "wages" | "times" | "coin">} building
 * @param {BuildingFigures} figures
 * @param {boolean} [byCoin]
 * @returns {{coin: number | null, worth: number | null, written: number | null}} null where a figure is not known
 */
export function holdings({ wages, times, coin: typed }, figures, byCoin = false) {
  const coin = wages === null || !figures.coinFactor ? null : Math.round(wages * figures.coinFactor);
  const written = wages === null || times === null ? null : wages * times;
  const held = typed ?? coin;
  if (!byCoin || held === null || times === null) return { coin, worth: written, written: null };
  return { coin, worth: held * times, written: written === held * times ? null : written };
}
