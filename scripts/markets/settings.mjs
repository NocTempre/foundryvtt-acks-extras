/* global game, foundry */
/**
 * World settings for the markets feature. All under the module namespace,
 * `markets`-prefixed to keep clear of the other features' keys; registered
 * at init.
 */
import { MODULE_ID, LANG, TRADE_HOUSE_SETTING, CATALOG_EXCLUDED_SETTING, CATALOG_JUDGE_INCLUDED_SETTING } from "./constants.mjs";

/** Registers the markets feature's world settings. */
export function registerSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, data);

  reg("marketsExtendedSearch", {
    name: `${LANG}.setting.extendedSearch`,
    hint: `${LANG}.setting.extendedSearchHint`,
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });
  reg("marketsFamilyIncomeGp", {
    name: `${LANG}.setting.familyIncome`,
    hint: `${LANG}.setting.familyIncomeHint`,
    scope: "world",
    config: true,
    type: Number,
    default: 0,
  });
  reg("marketsEnforceCaps", {
    name: `${LANG}.setting.enforceCaps`,
    hint: `${LANG}.setting.enforceCapsHint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });
  // Read by the gate at each market entry (engine/gate.mjs).
  reg("marketsRandomTariff", {
    name: `${LANG}.setting.randomTariff`,
    hint: `${LANG}.setting.randomTariffHint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
  // Read by the due-work sweep where a month has turned (engine/visits.mjs).
  reg("marketsContinueVisits", {
    name: `${LANG}.setting.continueVisits`,
    hint: `${LANG}.setting.continueVisitsHint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });
  // Party registry: [{id, name, memberUuids: []}]. Empty = one implicit
  // party of all player-owned characters and their henchmen. Edited from the
  // party-config app, not the settings sheet.
  reg("marketParties", {
    scope: "world",
    config: false,
    type: Array,
    default: [],
  });
  // The character the Trade tab acts as on this client (an actor uuid; empty
  // = the user's own character). Read by the tab's acting-trader resolver.
  reg("marketsActingTrader", {
    scope: "client",
    config: false,
    type: String,
    default: "",
  });
  // The actor that houses every trade Item (reports today). A GM-made location
  // actor the engine creates on first use; not in the settings screen.
  reg(TRADE_HOUSE_SETTING, {
    scope: "world",
    config: false,
    type: String,
    default: "",
  });
  // The sources the shop leaves out: `world` and Item pack collection ids.
  // Edited from the shop-sources app. A sheet caches its catalog, so a change
  // drops every open sheet's copy and redraws it.
  // The Judge's own library shelves are out of the shop until ticked in here
  // (same app); the list holds the ones ticked.
  const dropCatalogs = () => {
    for (const app of foundry.applications.instances.values()) {
      if (!Object.hasOwn(app, "_tradeCatalog")) continue;
      app._tradeCatalog = null;
      app.render();
    }
  };
  reg(CATALOG_EXCLUDED_SETTING, { scope: "world", config: false, type: Array, default: [], onChange: dropCatalogs });
  reg(CATALOG_JUDGE_INCLUDED_SETTING, { scope: "world", config: false, type: Array, default: [], onChange: dropCatalogs });
}

/** Reads the world setting `key` under the module id. */
export const getSetting = (key) => game.settings.get(MODULE_ID, key);
