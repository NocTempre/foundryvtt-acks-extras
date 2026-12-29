// @ts-check
/** The marketplace feature's world settings. Each starts at what the module does without it. */
import { LANG, MODULE_ID } from "./constants.mjs";

/** Setting keys. */
export const SWITCHES = Object.freeze({
  floor: "marketplaceFloor",
  cards: "marketplaceCards",
  workTime: "marketplaceWorkTime",
  treasureGoods: "marketplaceTreasureGoods",
});

/** @type {(key: string) => any} */
export const getSetting = (key) => /** @type {any} */ (game).settings.get(MODULE_ID, key);

/**
 * Register the settings, at init. The Automations form draws them.
 * @param {{onWorkTime: (value: string) => unknown}} on
 */
export function registerSettings({ onWorkTime }) {
  /** @type {any} */
  const { settings } = game;
  /** @type {(key: string, data: object) => void} */
  const reg = (key, data) => settings.register(MODULE_ID, key, data);
  reg("marketplaceFloor", {
    name: `${LANG}.settings.marketplaceFloor.name`,
    hint: `${LANG}.settings.marketplaceFloor.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
    requiresReload: true,
  });
  reg("marketplaceCards", {
    name: `${LANG}.settings.marketplaceCards.name`,
    hint: `${LANG}.settings.marketplaceCards.hint`,
    scope: "world",
    config: false,
    type: String,
    default: "off",
    choices: {
      off: `${LANG}.settings.marketplaceCards.off`,
      owners: `${LANG}.settings.marketplaceCards.owners`,
      everyone: `${LANG}.settings.marketplaceCards.everyone`,
    },
  });
  reg("marketplaceWorkTime", {
    name: `${LANG}.settings.marketplaceWorkTime.name`,
    hint: `${LANG}.settings.marketplaceWorkTime.hint`,
    scope: "world",
    config: false,
    type: String,
    default: "off",
    choices: {
      off: `${LANG}.settings.marketplaceWorkTime.off`,
      workday: `${LANG}.settings.marketplaceWorkTime.workday`,
      now: `${LANG}.settings.marketplaceWorkTime.now`,
    },
    onChange: onWorkTime,
  });
  reg("marketplaceTreasureGoods", {
    name: `${LANG}.settings.marketplaceTreasureGoods.name`,
    hint: `${LANG}.settings.marketplaceTreasureGoods.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
}
