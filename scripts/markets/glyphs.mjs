// @ts-check
/**
 * The icon of each shelf in the shop and of each trade good: a game-icons
 * file, and the Font Awesome glyph that stands in without that module.
 */
import { iconFor } from "../lib/icons.mjs";

/** @typedef {{src: string} | {fa: string} | null} Glyph */

/**
 * By shelf, and by `shelf.group` for the groups under one; "" is every shelf together.
 * @type {Readonly<Record<string, readonly [string, string]>>}
 */
const SHELF_ICONS = Object.freeze({
  "": ["shop", "fa-shop"],
  "weapon": ["crossed-swords", "fa-swords"],
  "weapon.axe": ["battle-axe", "fa-axe-battle"],
  "weapon.bowCrossbow": ["crossbow", "fa-bow-arrow"],
  "weapon.flailHammerMace": ["flanged-mace", "fa-hammer-war"],
  "weapon.swordDagger": ["broadsword", "fa-sword"],
  "weapon.spearPolearm": ["spears", "fa-staff"],
  "weapon.unarmed": ["punch", "fa-hand-fist"],
  "weapon.other": ["boomerang", "fa-swords"],
  "armour": ["breastplate", "fa-vest"],
  "armour.unarmored": ["shirt", "fa-shirt"],
  "armour.veryLight": ["robe", "fa-shirt"],
  "armour.light": ["leather-armor", "fa-vest"],
  "armour.medium": ["mail-shirt", "fa-vest"],
  "armour.heavy": ["breastplate", "fa-helmet-battle"],
  "shield": ["checked-shield", "fa-shield"],
  "clothing": ["clothes", "fa-shirt"],
  "gear": ["knapsack", "fa-backpack"],
  "food": ["bread", "fa-bread-slice"],
  "gem": ["cut-diamond", "fa-gem"],
  "tradeGood": ["wooden-crate", "fa-box"],
  "coin": ["two-coins", "fa-coins"],
  "magic": ["crystal-wand", "fa-wand-sparkles"],
});

/**
 * By the good's catalogue key (`merchandise-keys.mjs`).
 * @type {Readonly<Record<string, readonly [string, string]>>}
 */
const GOOD_ICONS = Object.freeze({
  grainVegetables: ["wheat", "fa-wheat-awn"],
  salt: ["salt-shaker", "fa-salt-shaker"],
  beerAle: ["beer-stein", "fa-beer-mug"],
  pottery: ["painted-pottery", "fa-jar"],
  commonWood: ["log", "fa-tree"],
  wineSpirits: ["wine-bottle", "fa-wine-bottle"],
  oilsSauces: ["amphora", "fa-bottle-droplet"],
  preservedFish: ["fish-smoking", "fa-fish"],
  preservedMeat: ["ham-shank", "fa-bacon"],
  glassware: ["wine-glass", "fa-wine-glass"],
  rareWood: ["wood-beam", "fa-tree-deciduous"],
  commonMetal: ["metal-bar", "fa-cubes-stacked"],
  commonFurs: ["animal-hide", "fa-paw"],
  textiles: ["rolled-cloth", "fa-rug"],
  dyesPigments: ["paint-bucket", "fa-palette"],
  botanicals: ["herbs-bundle", "fa-leaf"],
  clothing: ["clothes", "fa-shirt"],
  tools: ["hammer-nails", "fa-hammer"],
  armorWeapons: ["crossed-swords", "fa-shield-halved"],
  monsterParts: ["horned-skull", "fa-skull"],
  ivory: ["ivory-tusks", "fa-tooth"],
  rareFurs: ["fox", "fa-paw-claws"],
  spices: ["hot-spices", "fa-pepper-hot"],
  finePorcelain: ["porcelain-vase", "fa-mug-tea"],
  preciousMetals: ["gold-bar", "fa-coins"],
  silk: ["sewing-string", "fa-scarf"],
  rareBooksArt: ["book-pile", "fa-books"],
  semipreciousStones: ["crystal-cluster", "fa-gem"],
  gems: ["gems", "fa-gem"],
  masterworks: ["anvil", "fa-hammer-war"],
});

/**
 * The icon of a key the module does not name, such as a good a Judge made.
 * @type {readonly [string, string]}
 */
const UNNAMED = ["wooden-crate", "fa-box"];

/**
 * @param {Readonly<Record<string, readonly [string, string]>>} icons
 * @param {string} key
 * @returns {Glyph}
 */
function glyphOf(icons, key) {
  const [file, fa] = icons[key] ?? UNNAMED;
  return iconFor(file, `fa-solid ${fa}`);
}

/**
 * A shelf's icon, or that of a group under it. A magic group is a base type and wears that shelf's.
 * @param {string} shelf
 * @param {string} [group]
 * @returns {Glyph}
 */
export function shelfGlyph(shelf, group = "") {
  if (!group) return glyphOf(SHELF_ICONS, shelf);
  return glyphOf(SHELF_ICONS, shelf === "magic" ? group : `${shelf}.${group}`);
}

/**
 * A trade good's icon.
 * @param {string} key
 * @returns {Glyph}
 */
export const goodGlyph = (key) => glyphOf(GOOD_ICONS, key);
