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
import { marketSets } from "./rules.mjs";
import { MODULE_ID, LANG, HOOKS } from "./constants.mjs";
import { config, availabilityRules, pricingRules, importRules, commissionRules, gate, stay, arbitrageRules, demandRules, tradeObjects, reportRules } from "./published.mjs";
import { registerSettings, getSetting } from "./settings.mjs";
import { registerAssessmentListener } from "./engine/assessment.mjs";
import { registerContractListener } from "./engine/carriage-contract.mjs";
import { registerIdentifyReveal } from "./engine/identify-reveal.mjs";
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
import { performHaggle } from "./engine/haggling.mjs";
import { performStockMagic } from "./engine/magic-stock.mjs";
import { performAskScarce } from "./engine/scarce-goods.mjs";
import { manifestOf, removeLoads, manifestRows, manifestTotals } from "./engine/manifest.mjs";
import { PartyConfigApp } from "./apps/party-config.mjs";
import { CatalogSourcesApp } from "./apps/catalog-sources.mjs";
import { openCommissionDialog } from "./apps/commission-dialog.mjs";
import { writeDemand, applyGenerated } from "./engine/demand.mjs";
import { rangeOfTradeFor } from "./engine/printed.mjs";
import { openDemandGenerator, DemandGenerator } from "./apps/demand-generator.mjs";
import { buildMagicPanel } from "./apps/magic-panel.mjs";
// Registers the merchandise Item sub-type, its sheet and its setting at init.
import "./merchandise-module.mjs";
// Registers the market report Item sub-type, and its sheet.
import "./report-module.mjs";
// Registers the steady trade route Item sub-type, and its sheet.
import "./route-module.mjs";
// Registers the figure the keeper stores for the city gate's toll (its setting is made at init).
import "./gate-toll-figures.mjs";
import "./treasure-tax-figures.mjs";
import { merchandiseCatalog, merchandiseFor, primeMerchandiseCatalog, buildMerchandiseFromTables } from "./engine/merchandise.mjs";
import { foundLoad, goodsOffered, matchGood } from "./engine/trade-goods.mjs";
import { isTrader } from "./apps/trader-tab.mjs";
import * as services from "../lib/services.mjs";
import { installClassShifts, shiftButton } from "./engine/class-shifts.mjs";
import { installRouteWatch } from "./engine/route-watch.mjs";
import { installMarketCards } from "./engine/receipt.mjs";
import { installSmuggling } from "./engine/smuggling.mjs";
import { installTreasureTax } from "./engine/treasure-sale.mjs";
import { installRoutesMode } from "./map-mode.mjs";
import { openTradeRoutes } from "./apps/routes-window.mjs";
import { installNewMarket } from "./apps/new-market.mjs";
import { marketKnownTo, knownSource, knownMarketsOf, setMarketKnown } from "./engine/known-market.mjs";

Hooks.once("init", () => {
  registerSettings();
  installMarketCards();
  installTreasureTax();
  installSmuggling();
  installNewMarket();
  installClassShifts();
  installRouteWatch();
  installRoutesMode();
  services.register("market-shift", { button: shiftButton });
  services.register("trade-goods", marketSets.catalogue.api({ goods: goodsOffered, match: matchGood, load: foundLoad }));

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
      `${T}/orders-tab.hbs`,
      `${T}/sales-tab.hbs`,
      `${T}/shop-browser.hbs`,
      `${T}/market-switches.hbs`,
      `${T}/shop-item.hbs`,
      `${T}/shop-item-footer.hbs`,
      `${T}/ventures-tab.hbs`,
      `${T}/trade-picker.hbs`,
      `${T}/trade-header.hbs`,
      `${T}/trade-history.hbs`,
      `${T}/magic-sales.hbs`,
      `${T}/spell-desk.hbs`,
      `${T}/catalog-sources.hbs`,
      `${T}/purchase-dialog.hbs`,
      `${T}/sell-dialog.hbs`,
      `${T}/commission-dialog.hbs`,
      `${T}/venture-entry.hbs`,
      `${T}/facts.hbs`, `${T}/trade-price.hbs`, `${T}/trade-terms.hbs`, `${T}/waiting.hbs`, `${T}/goods.hbs`,
      `${T}/carriage.hbs`, `${T}/holdings.hbs`, `${T}/trade-routes.hbs`, `${T}/routes/panel.hbs`, `${T}/routes/mark.hbs`, `${T}/routes/unseen.hbs`,
      `${T}/party-config.hbs`,
      `${T}/demand-generator.hbs`,
      `${T}/trader-tab.hbs`,
      `${T}/trader-research.hbs`,
      `${T}/venture-month.hbs`,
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
    acksExtras.lib?.tables?.expectTables?.("availability", ["equipmentAvailability", "marketRulesProse", "bargainingProse", "spellAvailability", "spellSellingProse", "perpetualSpellFees", "careProse", "writerProse"]);
    acksExtras.lib?.tables?.expectTables?.("mercantile", [
      "merchandiseTypes",
      "marketCharacteristics",
      "impactProse",
      "assessmentProse",
      "priceShiftProse",
      "negotiationProse",
      "scarceDemandProse",
      "steadyRouteProse", "steadyRouteLevels", "routePriceProse",
      "carriageImpactProse",
      "carriageContractProse",
      "carriageTermsProse",
      "carriageCharterProse",
      "tariffProse", "cargoHandlingProse", "unwatchedLossProse", "boardingProse", "warehouseProse", "warehouseImpactProse", "priceDriftProse",
      "rumorProse", "guildhouseProse", "monopolyProse", "monthlyXpThreshold", "ventureProfitProse", "capitalProse", "investmentProse", "liquidationProse",
      "moorageRates",
    ]);
    acksExtras.lib?.tables?.expectTables?.("magicItems", ["transactionsByMarketClass", "priceProse", "identifyProse", "commissionProse"]);
    for (const [doc, tables] of Object.entries({ fortunes: ["business", "expedition", "lending"], construction: ["wageAndConstructionRates"] })) acksExtras.lib?.tables?.expectTables?.(doc, tables);
    acksExtras.lib?.tables?.expectTables?.("demand", ["baseRollProse", "landRevenueProse", "rangeOfTrade", "tradeRouteProse"]);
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
    // The members that read the trade tables load them before they answer, and answer null where they did not load.
    ...marketSets.trade.api({ availabilityFor, salePlan }),
    buildCatalog,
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
    performHaggle,
    performStockMagic,
    performAskScarce,
    ventureOf,
    // the venture a character acts in: their party's, or their own where they entered separately
    ventureFor,
    // the market's gate: the book's assessment on what a party brings (entryQuote
    // and its parts), for a Judge's script beside the HOOKS.GATE_QUOTE hook
    gate: {
      ...gate,
      ...marketSets.gate.api({ characteristicsFor: gate.characteristicsFor, entryQuote: gate.entryQuote }),
      ...marketSets.catalogue.api({ saleCandidates: gate.saleCandidates, enteringLoads: gate.enteringLoads }),
    },
    // moorage and stabling: the day's fee the gate figures and the days a visit is charged
    stay,
    // the loads a party carries: read and priced, or drawn out as re-creatable snapshots (the gate action, smuggling)
    ...marketSets.catalogue.api({ manifestOf }),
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
    buildMagicPanel,
    // the merchandise catalogue
    ...marketSets.catalogue.api({ merchandiseCatalog, merchandiseFor }),
    primeMerchandiseCatalog,
    buildMerchandiseFromTables,
    // the trade house: reports and the objects a player owns or hands over
    tradeObjects,
    isTrader,
    // known markets: where a mercantile network's shift applies (asked by henchmen's effectiveMarketClass)
    marketKnownTo,
    openTradeRoutes,
    knownSource,
    knownMarketsOf,
    setMarketKnown,
    // demand: the one writer and the demand generator
    writeDemand,
    applyGenerated,
    openDemandGenerator,
    DemandGenerator,
    // trade routes: a market class's Range of Trade, {road, water} in miles, or null while the table is unread
    ...marketSets.rangeOfTrade.api({ rangeOfTradeFor }),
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
  registerContractListener();
  // A successful identification marks the item detected and lifts its mask.
  registerIdentifyReveal();
});
