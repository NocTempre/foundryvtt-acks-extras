import { MODULE_ID, MINTED_ITEM_IMG } from "../lib/constants.mjs";
import { ITEM_TYPE as LIB_ITEM_TYPE } from "../lib/vocab.mjs";
export { MODULE_ID };
/** The root of the importer's lang keys (`ACKS-IMPORTER.*`). */
export const LANG_PREFIX = "ACKS-IMPORTER";

/**
 * The one Item document type `importing/equipment.mjs` `buildEquipmentItem`
 * compares against, under the key it already spells. That symbol is on the
 * importer ratchet, and its tokens change only when its row shrinks, so this
 * table stays until then and leaves with that row; its string is
 * `lib/vocab.mjs`'s, and every other comparison imports `ITEM_TYPE` from there,
 * whose keys are lower-case (a lib key written against this table reads
 * undefined).
 */
export const ITEM_TYPE = Object.freeze({
  WEAPON: LIB_ITEM_TYPE.weapon,
});

/**
 * The picture a GENERATED document gets by its kind — a monster's attack, a
 * spoil, a grid row, an ability with no register entry behind it. Never
 * `icons/svg/*`: those flat greys are Foundry's default, the state the icon
 * ledger (register/_icons.json) exists to clear. ATTACK is a slash, not a
 * sword, because one payload carries a wielded weapon and a claw.
 */
export const DEFAULT_IMG = Object.freeze({
  ATTACK: "icons/skills/melee/strike-slashes-orange.webp",
  WEAPON: "icons/weapons/swords/sword-guard-bronze.webp",
  ARMOR: "icons/equipment/chest/breastplate-layered-steel.webp",
  SHIELD: "icons/equipment/shield/heater-steel-worn.webp",
  ABILITY: "icons/sundries/books/book-worn-brown.webp",
  ITEM: MINTED_ITEM_IMG,
  TRAINING: "icons/skills/melee/weapons-crossed-swords-black.webp",
});
