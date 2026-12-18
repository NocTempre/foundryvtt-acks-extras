// @ts-check
/**
 * Where a catalog row sits in the shop: its shelf and the group under it, read
 * from the item's own fields, so a Judge refiles an item by editing it.
 */
import { BASE_TYPE, baseTypeOf } from "../../equipment/base-types.mjs";
import { inferBaseType } from "../../equipment/base-type-infer.mjs";
import { ARMOR_LADDER } from "../../equipment/config.mjs";
import { classifyWeapon } from "../../equipment/profiles.mjs";

/** The shelf every row that trades as magic stock sits on. */
export const MAGIC_SHELF = "magic";

/** The shelves, in the order the shop lists them. */
export const SHELVES = Object.freeze([
  BASE_TYPE.weapon, BASE_TYPE.armour, BASE_TYPE.shield, BASE_TYPE.clothing, BASE_TYPE.gear,
  BASE_TYPE.food, BASE_TYPE.gem, BASE_TYPE.tradeGood, BASE_TYPE.coin, MAGIC_SHELF,
]);

/** Weapon classes and magic base types, in the order their groups are listed. Armour reads `ARMOR_LADDER`. */
const WEAPON_GROUPS = Object.freeze(["axe", "bowCrossbow", "flailHammerMace", "swordDagger", "spearPolearm", "unarmed", "other"]);

/** @typedef {{name: string, type: string, system: {type?: string}, flags: object, magic: boolean}} ShelvedRow */

/**
 * The shelf and group of a row; the group is "" on a shelf that has none.
 * @param {ShelvedRow} row
 * @returns {{shelf: string, group: string}}
 */
export function shelfOf(row) {
  const base = String(baseTypeOf(row, { infer: inferBaseType }));
  if (row.magic) return { shelf: MAGIC_SHELF, group: base };
  if (base === BASE_TYPE.weapon) return { shelf: base, group: String(classifyWeapon(row).cat ?? "other") };
  if (base === BASE_TYPE.armour) {
    const rung = row.system.type ?? "";
    return { shelf: base, group: ARMOR_LADDER.includes(rung) ? rung : "" };
  }
  return { shelf: base, group: "" };
}

/**
 * The groups a shelf may hold, in listing order.
 * @param {string} shelf
 * @returns {readonly string[]}
 */
export function groupsOf(shelf) {
  if (shelf === BASE_TYPE.weapon) return WEAPON_GROUPS;
  if (shelf === BASE_TYPE.armour) return ARMOR_LADDER;
  return shelf === MAGIC_SHELF ? Object.values(BASE_TYPE) : [];
}

/** Statuses that say the market has none of it. A place with no market, or no imported table, says nothing of stock. */
const NONE_IN_STOCK = new Set(["unavailable", "exhausted", "untradeable"]);

/**
 * Whether an availability answer says this market has none to sell.
 * @param {string | undefined} status
 * @returns {boolean}
 */
export const outOfStock = (status) => NONE_IN_STOCK.has(String(status));
