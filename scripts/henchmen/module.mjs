/* global game, foundry, Hooks, CONFIG, Actor, ui */
/**
 * ACKS II — Henchmen & Hirelings. Entry point.
 *
 *  init:  settings, repair guards, template preload.
 *  setup: ruledata load (fetch), public API.
 *  ready: system check, GM time watcher, chat commands, card listeners.
 */
import { acksExtras, assertAcksSystem } from "../namespace.mjs";
import { MODULE_ID, LOCATION_TYPE, HOOKS, FLAG_RECORD } from "./constants.mjs";
import { FOLLOWER_CARD_HOOK } from "../lib/follower-card.mjs";
import { signed } from "../lib/frame-model.mjs";
import { registerDeletionCleanup, sweepAtReady, repairWorld, repairActor, scanActor, describeRepair } from "./repair.mjs";
import { config, availabilityRules, wageRules, loyaltyRules, diceRules, adapter, candidateRules, identityRules, slaveryRules, facts, influenceIntegration } from "./published.mjs";
import { registerHenchmenRepairChecks } from "./repair-checks.mjs";
import { registerSettings, getSetting } from "./settings.mjs";
import { getTable, getDoc, initTables } from "./rules/tables.mjs";
import { THROWS_DATA } from "./data/throws-data.mjs";
import { collectEffectModifiers, sumEffectModifiers, hasEffectFlag } from "./effects.mjs";
import HenchmanRecord from "./data/henchman-record.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { LocationSheet } from "../location/apps/location-sheet.mjs";
import { ThrowDialog, openThrowDialog } from "./apps/throw-dialog.mjs";
import { openHiringBoard } from "./apps/board-window.mjs";
import { openRecruitDialog, openRecruitSpecial } from "./apps/recruit-dialog.mjs";
import { createPosting, followMarketClass, processLocation, processAllLocations, effectiveMarketClass } from "./engine/recruitment.mjs";
import { materializePendingHires } from "./engine/offer-acts.mjs";
import { postSlaveMarketCard, slaveryEnabled } from "./engine/slavery-market.mjs";
import { addSpecialHire } from "./engine/market-lists.mjs";
import { enrollHenchman, hire, hireExistingActor, payOwedSigningBonus, forgiveSigningBonus } from "./engine/hire.mjs";
import { checkHenchmanLimit } from "./engine/hire-limits.mjs";
import { onTimeAdvanced, advanceDays, now } from "./time.mjs";
import { bindCardListeners, registerCardAction } from "./chat/cards.mjs";

import { registerEventEngine, installWagePayment, lordLoyalty, openLoyaltyRoll, openObedienceRoll, openStrangerLoyalty, addLoyaltyPermanent, recordCalamity, payWagesFor, wageBill, enrollNewcomers, forgiveWageDebts, setPermanentCompensated, allEmployers, effectiveLoyaltyFor, effectiveMoraleFor } from "./engine/events.mjs";
import { askWhoLeaves, registerRosterCards } from "./engine/roster-cards.mjs";
import { installUnitWage } from "./unit-wage-figure.mjs";
import { openRosterApp } from "./apps/roster-app.mjs";
import { serviceNodes } from "./engine/service-tree.mjs";
import { makeNpc, rollNpcClass } from "./engine/npc-maker.mjs";
import "./engine/unit-command.mjs";
import "./engine/training.mjs";
import "./engine/army.mjs";
import { elementOf, findActor, ownsSheet, primaryGMSettled } from "../lib/util.mjs";
import { installHirelingsGrid } from "./apps/hirelings-grid.mjs";
import { mayOfferService } from "./engine/monster-own-actor.mjs";
import { recruitMonster, hireMonster, validateMonsterRecruit } from "./engine/monster.mjs";
import { automated } from "../lib/automations.mjs";
import * as services from "../lib/services.mjs";
import { openFollowersDialog } from "./apps/followers-dialog.mjs";
import { henchmenSets } from "./rules.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
const { registerInfluenceIntegration, openInfluenceFor, openMoraleViaInfluence } = influenceIntegration;

Hooks.once("init", () => {
  console.log(`${MODULE_ID} | Initializing`);

  // The `location` sub-type and its sheet belong to the location feature and
  // are registered there. This feature is a consumer: it reads and writes
  // `system.market.*` on a location it does not own.

  registerSettings();

  // Core's payWages takes coin off the employer and lands it on nobody; the
  // sheet's own button is handed to the wage engine.
  installWagePayment();
  registerDeletionCleanup();
  registerHenchmenRepairChecks();

  try {
    const T = `modules/${MODULE_ID}/templates/henchmen`;
    // The location sheet's template lives under templates/location/ with the
    // sheet, and the location feature preloads it — not this list.
    foundry.applications.handlebars.loadTemplates([
      `${T}/throw-dialog.hbs`,
      `${T}/roster-app.hbs`,
      // A partial, included by the character and monster sheets' Service tabs.
      `${T}/service-panel.hbs`,
      `${T}/chat/throw-card.hbs`,
      `${T}/chat/event-card.hbs`,
      // A partial, included by the Equipment tab of a sheet that keeps living expenses.
      `${T}/living-section.hbs`,
      `${T}/earnings-section.hbs`,
    ]);
  } catch (error) {
    console.warn(`${MODULE_ID} | template preload skipped`, error);
  }

  // Re-skin the core character sheet's Hirelings tab as a grid of Follower
  // Cards (degrades to the stock list where the lib card is absent).
  installHirelingsGrid();
});

Hooks.once("setup", async () => {
  // Book tables are NOT shipped and NOT fetched here. Every rules function
  // reads through rules/tables.mjs, which delegates to the lib table registry
  // (`acksExtras.lib.tables`). Tables arrive per world via importer extraction
  // → the ruledata-import contract → the registry at world priority, and the
  // location feature mirrors the persisted set into it before `ready`.
  //
  // The exception is `throws`: this module's own social-roll automation config
  // (module vocabulary, not book data), shipped and registered at SAMPLE
  // priority so hiring/loyalty/obedience rolls work with no import. A catalog
  // or world may still override the `throws` doc by id.
  if (globalThis.acksExtras?.lib?.tables) {
    try {
      initTables(THROWS_DATA);
    } catch (error) {
      console.error(`${MODULE_ID} | failed to register throws automation`, error);
    }
    // Declare the tables this module reads, so the materialize flow can
    // generate EMPTY placeholders for expected-but-missing ones.
    try {
      globalThis.acksExtras?.lib.tables.expectTables?.("availability", ["henchmanAvailability", "mercenaryAvailability", "specialistAvailability", "searchFees", "arrivalProse"]);
      globalThis.acksExtras?.lib.tables.expectTables?.("rarity", ["classRarityTables", "rarityAvailability", "randomHenchmanLevel", "classDistribution", "specificQualificationMods"]);
      globalThis.acksExtras?.lib.tables.expectTables?.("wages", ["henchmanWageByLevel", "signingBonus", "mercenaryWages", "henchmanLimit", "employerLevelCap", "levelMorale", "officerMorale", "specialistMorale", "treasureShare", "xpShare", "earnings", "livingExpenses", "livingStandards", "commandCapacity", "baseLoyalty", "mercenaryOfficers", "humanTroops", "humanTroopsVeteran", "demiHumanTroops", "veteranShare", "eliteTroops", "eliteMarines", "commonGear", "manualOfArms", "conscriptShares", "conscriptPool", "troopTraining"]);
      globalThis.acksExtras?.lib.tables.expectTables?.("people", ["cultures", "classPercentages", "occupationTypes", "occupationSubTables", "occupationPackages", "classRestrictions", "cultureAppearance", "ageByClass", "hirelingAttributes", "proficienciesByAge", "hd0", "dwarvenCastes"]);
      globalThis.acksExtras?.lib.tables.expectTables?.("slavery", ["commonSlaves", "slaveTroopCosts", "slaveLoyalty", "soldierRules"]);
      globalThis.acksExtras?.lib.tables.expectTables?.("settlement", ["marketClassByFamilies"]);
      globalThis.acksExtras?.lib.tables.expectTables?.("followers", ["arrivalLevel", "platoonSize", "followersByClass", "troopTypeTables", "companionLevel", "followerLoyalty"]);
    } catch (error) {
      console.warn(`${MODULE_ID} | expectTables failed`, error);
    }
  }

  // Public API: macros and other modules reach the module through here.
  const api = {
    MODULE_ID,
    HOOKS,
    config,
    // apps
    openThrowDialog,
    ThrowDialog,
    openHiringBoard,
    openRecruitDialog,
    openRosterApp,
    LocationSheet,
    // loyalty automation
    openLoyaltyRoll,
    openObedienceRoll,
    recordCalamity,
    payWagesFor,
    ...henchmenSets.pay.api({ wageBill, validateMonsterRecruit, checkHenchmanLimit }),
    enrollNewcomers,
    forgiveWageDebts,
    setPermanentCompensated,
    allEmployers,
    effectiveLoyaltyFor,
    effectiveMoraleFor,
    // who serves whom, as lib's organisation nodes
    serviceNodes,
    // monsters, followers, integrations
    recruitMonster,
    hireMonster,
    openFollowersDialog,
    openInfluenceFor,
    // "Where am I slandered?" — the reader over the location-held slander
    // registries for one actor (a read helper, not a second store).
    slanderedAt: (actor = null) => {
      const subjects = influenceIntegration.slanderSubjectsOf(actor);
      return game.actors
        .filter((a) => a.type === LOCATION_TYPE)
        .map((location) => ({ location, count: location.system.slanderCountFor?.(subjects) ?? 0 }))
        .filter((r) => r.count > 0);
    },
    integrations: { influence: influenceIntegration },
    facts,
    // engine
    createPosting,
    processLocation,
    processAllLocations,
    effectiveMarketClass,
    hire,
    materializePendingHires,
    // special hires (real actors: GM-placed or found on adventures)
    addSpecialHire,
    /** Adds an actor found on an adventure to a location's special hires, with origin "found". */
    registerFoundRecruit: (location, /** @type {Actor.Stored} */ actor, opts = {}) => addSpecialHire(location, actor, { ...opts, origin: "found" }),
    hireExistingActor,
    payOwedSigningBonus,
    forgiveSigningBonus,
    openRecruitSpecial,
    // data
    HenchmanRecord,
    /** Returns the `HenchmanRecord` read from an actor. */
    getRecord: (actor) => HenchmanRecord.fromActor(actor),
    // rules (pure; slavery rules only function with enableSlavery on)
    rules: { ...henchmenSets.recruit.api(availabilityRules), ...wageRules, ...loyaltyRules, ...diceRules, ...henchmenSets.recruit.api(candidateRules), ...henchmenSets.recruit.api(identityRules), slavery: henchmenSets.slavery.api(slaveryRules) },
    // optional RAW slavery surface (setting-gated GM chat card)
    postSlaveMarketCard,
    slaveryEnabled,
    tables: { getTable, getDoc },
    // dangling-reference repair (see repair.mjs)
    repair: { repairWorld, repairActor, scanActor, describeRepair },
    // adapter + effects (the data-driven modifier contract)
    adapter,
    effects: { collectEffectModifiers, sumEffectModifiers, hasEffectFlag },
    time: { now, advanceDays },
  };
  acksExtras.henchmen = api;
});

Hooks.once("ready", () => {
  if (!assertAcksSystem("henchmen automation expects the ACKS II system.")) return;

  registerEventEngine();
  registerRosterCards();
  // The contract formation's NPC party press makes its people through (docs/lib/API.md, `npc-maker`).
  services.register("npc-maker", { rollClass: rollNpcClass, make: makeNpc, serve: enrollHenchman });
  services.register("hireling-loyalty", { of: effectiveLoyaltyFor, add: addLoyaltyPermanent, lordMods: lordLoyalty, press: openLoyaltyRoll, stranger: openStrangerLoyalty });
  services.register("monster-recruit", { offers: mayOfferService, recruit: recruitMonster });
  Hooks.on(HOOKS.HIRED, (hired) => {
    void askWhoLeaves(hired);
  });
  installUnitWage();
  registerInfluenceIntegration();

  if (getSetting("autoRepairReferences")) void sweepAtReady();

  // The ready-time writers below run on the one window that automates, once
  // this window knows whether that is itself.
  const primary = primaryGMSettled();

  // Adopt pre-existing henchmen the moment the module can see them, not on
  // the first time-advance: their wage clocks start from install day, so the
  // first prompt they ever appear in is an honest one month from now.
  void primary.then((yes) => {
    if (!yes) return;
    (async () => {
      for (const employer of allEmployers()) await enrollNewcomers(employer);
    })().catch((error) => console.error(`${MODULE_ID} | adopting pre-existing hirelings failed`, error));
  });

  // Hires accepted while no seat could create actors (players hiring with
  // no GM online) — materialize their queued actors now.
  void primary.then((yes) => {
    if (!yes) return;
    for (const location of game.actors.filter((a) => a.type === LOCATION_TYPE)) {
      materializePendingHires(location).catch((error) => console.error(`${MODULE_ID} | pending-hire sweep failed`, error));
    }
  });

  // GM-side due-processing whenever world time moves (posting aging, arrival
  // tranches, weekly fees, month rollover). Idempotent per posting.
  onTimeAdvanced(async () => {
    await processAllLocations();
    // time moved with a GM present: materialize any hires queued while offline
    for (const location of game.actors.filter((a) => a.type === LOCATION_TYPE)) {
      await materializePendingHires(location).catch(() => null);
    }
  });

  Hooks.on("updateActor", automated("marketsFollowClass", (/** @type {Actor} */ place) => {
    if (place.type !== LOCATION_TYPE || !place.system.hasMarket) return;
    void primaryGMSettled().then((yes) => (yes ? followMarketClass(place) : undefined)).catch((/** @type {unknown} */ error) => console.error(`${MODULE_ID} | ${place.name} could not follow its market class`, error));
  }));

  // Chat command: /recruit opens a market's sheet. Answering false keeps Foundry from posting the line.
  foundry.applications.sidebar.tabs.ChatLog.CHAT_COMMANDS["recruit"] = {
    rgx: /^\/recruit$/iu,
    fn: () => {
      const locations = game.actors.filter((/** @type {{type: string, system: {hasMarket?: boolean}}} */ a) => a.type === LOCATION_TYPE && Boolean(a.system.hasMarket));
      if (locations.length) void (locations.find((l) => l.permission >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER) ?? locations[0])?.sheet?.render({ force: true });
      else notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.command.noLocations"));
      return false;
    },
  };
});

/* Bind event-card buttons (v14 AppV2 convention: HTMLElement hook only —
 * registering the legacy jQuery hook triggers a deprecation warning). */
Hooks.on("renderChatMessageHTML", (_message, html) => bindCardListeners(html));

/* The Follower Card asks what a feature knows of the actor: a calamity still
 * owing its loyalty throw dots the follower's name on the employer's card, and
 * a hireling in service reads its effective morale (the figure the Roster shows
 * and the Morale roll uses) where the card's roll button and readout print it.
 * The card's editable field stays the sheet's own score. */
Hooks.on(FOLLOWER_CARD_HOOK, (actor, ctx) => {
  if (adapter.isInService(actor)) ctx.moraleSigned = signed(effectiveMoraleFor(actor));
  if (!actor?.getFlag?.(MODULE_ID, FLAG_RECORD)?.special?.pendingCalamity) return;
  ctx.pending = { title: game.i18n.localize("ACKS-HENCHMEN.roster.pending") };
});

/* The Service panel's own controls: the owed bonus and Pick class. The panel
 * is hosted by the character and monster sheets, and these belong to the
 * henchmen feature rather than to either host, so they are wired here once
 * rather than as an action of each host; a button already wired by an earlier
 * render of the same part is skipped. */
Hooks.on("renderActorSheetV2", (app, element) => {
  const actor = app.actor ?? app.document;
  const root = elementOf(element);
  if (!actor || !root) return;
  for (const button of root.querySelectorAll(".acks-extras-service [data-signing]")) {
    if (button.dataset.wired) continue;
    button.dataset.wired = "1";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (button.dataset.signing === "pay") void payOwedSigningBonus(actor);
      else if (button.dataset.signing === "forgive") void forgiveSigningBonus(actor);
    });
  }
  // Pick class: a class roll that left the class to the Judge opens the
  // classes feature's picker on the hireling, which binds it and rolls its
  // hit points. The panel offers it to whoever may edit the hireling.
  for (const button of root.querySelectorAll(".acks-extras-service [data-pick-class]")) {
    if (button.dataset.wired) continue;
    button.dataset.wired = "1";
    const pickClass = async () => {
      const { openClassPicker } = await import("../classes/assign-app.mjs");
      await openClassPicker(actor);
    };
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (actor.isOwner) void pickClass();
    });
  }
});

/* Roster button on acks character sheets (additive DOM only, dedupe-guarded). */
Hooks.on("renderActorSheetV2", (app, element) => {
  if (game.system?.id !== "acks") return;
  const actor = app.actor ?? app.document;
  if (actor?.type !== ACTOR_TYPE.character || adapter.isInService(actor)) return;
  if (!actor.isOwner) return;
  // The module's own character sheet carries Roster as a chip on its
  // Followers tab; the header button dresses the system's sheet alone.
  if (ownsSheet(app)) return;
  const root = elementOf(element);
  const header = root?.querySelector(".window-header");
  if (!header || header.querySelector(".acks-henchmen-roster-button")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "header-control icon fa-solid fa-people-group acks-henchmen-roster-button";
  button.dataset.tooltip = game.i18n.localize("ACKS-HENCHMEN.roster.open");
  button.addEventListener("click", () => openRosterApp(actor));
  const closeButton = header.querySelector('[data-action="close"]');
  if (closeButton) header.insertBefore(button, closeButton);
  else header.append(button);
});

/* "Roll Morale" on a group actor's directory context menu — the group sheet
 * lives in the library half, so this stays out of it. A hired unit rolls on
 * the Combat Morale page; see docs/henchmen/DECISIONS.md, "A hired unit
 * rolls morale on the Combat Morale page". */
Hooks.on("getActorContextOptions", (_directory, options) => {
  options.push({
    label: "ACKS-HENCHMEN.unitMorale.menu",
    icon: '<i class="fas fa-flag"></i>',
    visible: (li) => isGroupActor(findActor(li)),
    onClick: (_event, li) => {
      const actor = findActor(li);
      if (actor) openMoraleViaInfluence(actor);
    },
  });
});

export { registerCardAction, getSetting };
