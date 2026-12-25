// @ts-check
/**
 * The address of one power of a magic item: the item's uuid and the power's key.
 * A cast made from an item keeps this address wherever a cast keeps its spell's
 * uuid, and `spellOfUuid` (`item-spell.mjs`) reads it back. FOUNDRY-FREE.
 */

/** What stands between the item's uuid and the power's key. */
const MARK = "#power.";

/**
 * The address of an item's power.
 * @param {{uuid: string}} item
 * @param {string} key
 * @returns {string}
 */
export const powerUuid = (item, key) => `${item.uuid}${MARK}${key}`;

/**
 * An address in its two parts; `key` is blank for the uuid of a document.
 * @param {string} address
 * @returns {{uuid: string, key: string}}
 */
export function splitPowerUuid(address) {
  const [uuid = "", key = ""] = address.split(MARK);
  return { uuid, key };
}
