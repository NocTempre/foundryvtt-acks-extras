/* global game, Hooks, foundry, Handlebars */
/**
 * ACKS II — Item Markets. Entry point.
 *
 *  init:  settings. (The `location` sub-type, its sheet, and the market
 *         subtree belong to the location feature; this feature is a consumer
 *         that owns the `system.market.goods` semantics and every writer.)
 *  setup: table expectations, public API.
 *  ready: system check, missing-tables notice.
 */
import { acksExtras, assertAcksSystem } from "../namespace.mjs";
import { whenInHand } from "../lib/rules/rule-set.mjs";
import { marketSets } from "./rules.mjs";
import { MODULE_ID, LANG, HOOKS } from "./constants.mjs";
import * as config from "./config.mjs";
import { registerSettings, getSetting } from "./settings.mjs";
import { registerAssessmentListener } from "./engine/assessment.mjs";
import { registerIdentifyReveal } from "./engine/identify-reveal.mjs";
import * as availabilityRules from "./rules/availability.mjs";
import * as pricingRules from "./rules/pricing.mjs";
import * as importRules from "./rules/imports.mjs";
import * as commissionRules from "./rules/commissions.mjs";
// Importing the engine registers the GM socket handlers at module scope.
import { purchase, sell, performPurchase, performSell, performSearchDay, availabilityFor, buildCatalog, salePlan } from "./engine/trade.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { partyOf, partySize } from "./engine/parties.mjs";
import { openPurchaseDialog } from "./apps/purchase-dialog.mjs";
import { openSellDialog } from "./apps/sell-dialog.mjs";
import {
  placeImportOrder,
  performImportOrder,
  placeCommission,
  performCommission,
  createItemSearch,
  performItemSearch,
  cancelItemSearch,
  performSearchCancel,
  processImports,
  processAllImports,
  registerImportWatcher,
} from "./engine/imports.mjs";
import { identifyAttempt, availableMethods, candidateIdentifiers, METHODS } from "./engine/identify.mjs";
import {
  postVentureAction,
  performVentureAction,
  cancelVentureAction,
  performVentureCancel,
  leaveVentureMarket,
  performVentureLeave,
  tradeMerchandise,
  performVentureTrade,
  ventureOf,
  ventureFor,
} from "./engine/ventures.mjs";
import { manifestOf, removeLoads, manifestRows, manifestTotals } from "./engine/manifest.mjs";
import * as gate from "./engine/gate.mjs";
import * as stay from "./rules/stay.mjs";
import { openVentureTradeDialog } from "./apps/venture-dialog.mjs";
import { PartyConfigApp } from "./apps/party-config.mjs";
import { CatalogSourcesApp } from "./apps/catalog-sources.mjs";
import { openCommissionDialog } from "./apps/commission-dialog.mjs";
import * as arbitrageRules from "./rules/arbitrage.mjs";
import * as demandRules from "./rules/demand.mjs";
import { writeDemand, applyGenerated } from "./engine/demand.mjs";
import { rangeOfTradeFor } from "./engine/printed.mjs";
import { openDemandGenerator, DemandGenerator } from "./apps/demand-generator.mjs";
import { buildMagicPanel } from "./apps/magic-panel.mjs";
// Registers the merchandise Item sub-type, its sheet and its setting at init.
import "./merchandise-module.mjs";
// Registers the market report Item sub-type, and its sheet.
import "./report-module.mjs";
// Registers the figure the keeper stores for the city gate's toll (its setting is made at init).
import "./gate-toll-figures.mjs";
import { merchandiseCatalog, merchandiseFor, primeMerchandiseCatalog, buildMerchandiseFromTables } from "./engine/merchandise.mjs";
import * as tradeObjects from "./engine/trade-objects.mjs";
import * as reportRules from "./rules/reports.mjs";
import { isTrader } from "./apps/trader-tab.mjs";
import { marketKnownTo, knownSource, knownMarketsOf, setMarketKnown } from "./engine/known-market.mjs";

Hooks.once("init", () => {
  registerSettings();

  // Uuids carry dots, which expandObject would split; the party-config
  // form encodes them as pipes and decodes on submit.
  try {
    Handlebars.registerHelper("acksExtrasDotsToPipes", (s) => String(s ?? "").replaceAll(".", "|"));
  } catch (error) {
    console.warn(`${MODULE_ID} | helper registration failed`, error);
  }

  game.settings.registerMenu(MODULE_ID, "marketPartiesMenu", {
    name: `${LANG}.parties.title`,
    label: `${LANG}.parties.open`,
    hint: `${LANG}.parties.hint`,
    icon: "fas fa-people-group",
    type: PartyConfigApp,
    restricted: true,
  });

  game.settings.registerMenu(MODULE_ID, "marketCatalogMenu", {
    name: `${LANG}.catalog.title`,
    label: `${LANG}.catalog.open`,
    hint: `${LANG}.catalog.menuHint`,
    icon: "fas fa-store",
    type: CatalogSourcesApp,
    restricted: true,
  });

  try {
    const T = `modules/${MODULE_ID}/templates/markets`;
    foundry.applications.handlebars.loadTemplates([
      `${T}/trade-tab.hbs`,
      `${T}/ventures-tab.hbs`,
      `${T}/trade-picker.hbs`,
      `${T}/trade-header.hbs`,
      `${T}/trade-history.hbs`,
      `${T}/catalog-sources.hbs`,
      `${T}/purchase-dialog.hbs`,
      `${T}/sell-dialog.hbs`,
      `${T}/commission-dialog.hbs`,
      `${T}/venture-dialog.hbs`,
      `${T}/party-config.hbs`,
      `${T}/demand-generator.hbs`,
      `${T}/trader-tab.hbs`,
    ]);
  } catch (error) {
    console.warn(`${MODULE_ID} | markets template preload skipped`, error);
  }
});

Hooks.once("setup", () => {
  // Tables arrive per world through the ruledata-import contract (see the
  // henchmen entry point for the layering); declaring them here lets the
  // materialize flow generate fillable placeholders for missing ones.
  try {
    acksExtras.lib?.tables?.expectTables?.("availability", ["equipmentAvailability", "marketRulesProse", "bargainingProse"]);
    acksExtras.lib?.tables?.expectTables?.("mercantile", [
      "merchandiseTypes",
      "marketCharacteristics",
      "impactProse",
      "assessmentProse",
      "priceShiftProse",
      "negotiationProse",
      "tariffProse",
      "moorageRates",
    ]);
    acksExtras.lib?.tables?.expectTables?.("magicItems", ["transactionsByMarketClass", "priceProse", "identifyProse"]);
    acksExtras.lib?.tables?.expectTables?.("construction", ["wageAndConstructionRates"]);
    acksExtras.lib?.tables?.expectTables?.("demand", ["landRevenueProse", "rangeOfTrade"]);
  } catch (error) {
    console.warn(`${MODULE_ID} | markets expectTables failed`, error);
  }

  const api = {
    HOOKS,
    config,
    getSetting,
    // engine (the perform* entry points relay to the connected GM's client; the bare writes run on the market's write chain where called)
    purchase,
    sell,
    performPurchase,
    performSell,
    performSearchDay,
    // A synchronous export answers null, and starts its set loading, until the set is in hand.
    availabilityFor: whenInHand(marketSets.trade, availabilityFor),
    buildCatalog,
    salePlan: whenInHand(marketSets.trade, salePlan),
    placeImportOrder,
    performImportOrder,
    placeCommission,
    performCommission,
    createItemSearch,
    performItemSearch,
    cancelItemSearch,
    performSearchCancel,
    processImports,
    processAllImports,
    abilityRanks: abilityRank,
    partyOf,
    partySize,
    // ventures
    postVentureAction,
    performVentureAction,
    cancelVentureAction,
    performVentureCancel,
    leaveVentureMarket,
    performVentureLeave,
    tradeMerchandise,
    performVentureTrade,
    ventureOf,
    // the venture a character acts in: their party's, or their own where they entered separately
    ventureFor,
    // the market's gate: the book's assessment on what a party brings (entryQuote
    // and its parts), for a Judge's script beside the HOOKS.GATE_QUOTE hook
    gate: {
      ...gate,
      characteristicsFor: whenInHand(marketSets.gate, gate.characteristicsFor),
      entryQuote: whenInHand(marketSets.gate, gate.entryQuote),
      saleCandidates: whenInHand(marketSets.catalogue, gate.saleCandidates),
      enteringLoads: whenInHand(marketSets.catalogue, gate.enteringLoads),
    },
    // moorage and stabling: the day's fee the gate figures and the days a visit is charged
    stay,
    // the loads a party carries: read and priced, or drawn out as re-creatable snapshots (the gate action, smuggling)
    manifestOf: whenInHand(marketSets.catalogue, manifestOf),
    removeLoads,
    manifestRows,
    manifestTotals,
    // identification
    identifyAttempt,
    availableMethods,
    candidateIdentifiers,
    METHODS,
    // apps
    openPurchaseDialog,
    openSellDialog,
    openCommissionDialog,
    openVentureTradeDialog,
    buildMagicPanel,
    // the merchandise catalogue
    merchandiseCatalog: whenInHand(marketSets.catalogue, merchandiseCatalog),
    merchandiseFor: whenInHand(marketSets.catalogue, merchandiseFor),
    primeMerchandiseCatalog,
    buildMerchandiseFromTables,
    // the trade house: reports and the objects a player owns or hands over
    tradeObjects,
    isTrader,
    // known markets: where a mercantile network's shift applies (asked by henchmen's effectiveMarketClass)
    marketKnownTo,
    knownSource,
    knownMarketsOf,
    setMarketKnown,
    // demand: the one writer and the demand generator
    writeDemand,
    applyGenerated,
    openDemandGenerator,
    DemandGenerator,
    // trade routes: a market class's Range of Trade, {road, water} in miles, or null while the table is unread
    rangeOfTradeFor: whenInHand(marketSets.rangeOfTrade, rangeOfTradeFor),
    // rules (pure)
    rules: { ...availabilityRules, ...pricingRules, imports: importRules, commissions: commissionRules, arbitrage: arbitrageRules, demand: demandRules, reports: reportRules },
  };
  acksExtras.markets = api;
});

Hooks.once("ready", () => {
  if (!assertAcksSystem("item markets expect the ACKS II system.")) return;

  // GM-side due-processing whenever world time moves: import arrivals and
  // losses reveal on their rolled dates (idempotent per order).
  registerImportWatcher();
  // The assessment day's roll, made on the influence page, becomes a queued day.
  registerAssessmentListener();
  // A successful identification marks the item detected and lifts its mask.
  registerIdentifyReveal();
});
