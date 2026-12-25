/* global game */
/**
 * World settings. All under the module namespace; registered at init.
 */
import { MODULE_ID, SETTING_LIVING } from "./constants.mjs";

/** Register the henchmen feature's world settings. Called once at `init`. */
export function registerSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, data);

  reg("autoRollCalamity", {
    name: "ACKS-HENCHMEN.setting.autoRollCalamity",
    hint: "ACKS-HENCHMEN.setting.autoRollCalamityHint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
  reg("enforceHenchmanLimit", {
    name: "ACKS-HENCHMEN.setting.enforceHenchmanLimit",
    hint: "ACKS-HENCHMEN.setting.enforceHenchmanLimitHint",
    scope: "world",
    config: false,
    type: String,
    choices: {
      off: "ACKS-HENCHMEN.setting.limitOff",
      warn: "ACKS-HENCHMEN.setting.limitWarn",
      block: "ACKS-HENCHMEN.setting.limitBlock",
    },
    default: "warn",
  });
  reg("wageReminders", {
    name: "ACKS-HENCHMEN.setting.wageReminders",
    hint: "ACKS-HENCHMEN.setting.wageRemindersHint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });
  reg(SETTING_LIVING, {
    name: "ACKS-HENCHMEN.setting.livingExpenses",
    hint: "ACKS-HENCHMEN.setting.livingExpensesHint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
  reg("autoRepairReferences", {
    name: "ACKS-HENCHMEN.setting.autoRepairReferences",
    hint: "ACKS-HENCHMEN.setting.autoRepairReferencesHint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });
  reg("playerMarketVisibility", {
    name: "ACKS-HENCHMEN.setting.playerMarketVisibility",
    hint: "ACKS-HENCHMEN.setting.playerMarketVisibilityHint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      owned: "ACKS-HENCHMEN.setting.visibilityOwned",
      all: "ACKS-HENCHMEN.setting.visibilityAll",
      none: "ACKS-HENCHMEN.setting.visibilityNone",
    },
    default: "owned",
  });
  reg("enableSlavery", {
    name: "ACKS-HENCHMEN.setting.enableSlavery",
    hint: "ACKS-HENCHMEN.setting.enableSlaveryHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
  });
}

/** The current value of this module's world setting `key`. */
export function getSetting(key) {
  return game.settings.get(MODULE_ID, key);
}
