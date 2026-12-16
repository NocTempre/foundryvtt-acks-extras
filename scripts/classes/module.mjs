/* global Hooks, CONFIG, foundry, console */
/**
 * Classes subsystem entry: registers the `acks-extras.class` and
 * `acks-extras.race` Item sub-types and their constructor sheets, publishes
 * the class-derived rules tables, wires the character-sheet class picker,
 * and exposes the subsystem API.
 *
 * The document model stores what a class spread prints (tables, bands, awards,
 * templates). Advanced mode holds the builder workflow as input and derives
 * those same fields from the imported builder tables (builder-logic.mjs);
 * everything downstream reads one shape.
 */
import * as languages from "./languages.mjs";
import { acksExtras } from "../namespace.mjs";
import { MODULE_ID, LANG_PREFIX, CLASS_TYPE, RACE_TYPE, FLAG_CLASSES, PROGRESSIONS_DOC_ID, CLASS_DOC_PREFIX, CASTING_KINDS, REPERTOIRE_KINDS, FLAG_FROM_CLASS, ACKS1_SETTING } from "./constants.mjs";
import ClassData, { AWARD_KINDS } from "./class-data.mjs";
import ClassSheet from "./class-sheet.mjs";
import RaceData from "./race-data.mjs";
import RaceSheet from "./race-sheet.mjs";
import * as builder from "./builder.mjs";
import { registerCharacterRace } from "../lib/actor-read.mjs";
import { BUILDER_DOC_ID, derivePlan, xpSchedule } from "./builder-logic.mjs";
import * as registry from "./registry.mjs";
import { applyClass, classUpdateData, normalizeHd, syncClassTraining } from "./apply.mjs";
import { pathGroups, pathOptions, chosenOption, pathTrainingChanges, unansweredGroups, actorPaths, setActorPath, templateSelection } from "./paths.mjs";
import { openClassPicker, registerAssignUi } from "./assign.mjs";
import * as casting from "./casting.mjs";
import { openLevelUp, registerLevelUp, parseHd } from "./levelup.mjs";
import { registerHitPointExpectations, firstLevelDieMinimum, HITPOINTS_DOC } from "./hitpoints.mjs";
import { registerXpBonusExpectations, xpBonusFor } from "./xp-bonus.mjs";
import { registerXpFigure } from "./xp-figure.mjs";
import { classesSets } from "./rules.mjs";
import { whenInHand } from "../lib/rules/rule-set.mjs";
import * as legacy from "./legacy.mjs";
import { registerPendingChoices, pendingChoices, isOffer, mintPendingChoices, redeemChoice, openChoiceDialog } from "./pending-choices.mjs";
import { reopenChargen, registerReopenChargen } from "./reopen-chargen.mjs";
import {
  applyChargen,
  applyTemplate,
  grantCoin,
  coinLine,
  legalTemplates,
  intBonusPicks,
  netBonusPicks,
  templateShortfall,
  resolveBase,
  registerChargen,
} from "./chargen.mjs";
import { registerChargenPage, redrawChargenPages, METHOD_SETTING, methodOptions, syncMethodChoices } from "./stat-page.mjs";
import { redrawClassPickers } from "./assign-app.mjs";
import { CHARGEN_DOC, registerChargenExpectations } from "./chargen-values.mjs";
import { onTablesChanged } from "../lib/tables.mjs";
import {
  materializeTemplates,
  detachTemplatePackages,
  templateContents,
  expandTemplate,
  buildGearData,
  buildProfData,
  applyShortfall,
  bestBaseMatch,
  findSource,
  resolveBaseDoc,
  TEMPLATE_PART,
} from "./template-packages.mjs";
import { registerSheetTabs } from "./sheet-tabs.mjs";
import { registerManagedEffect } from "../lib/managed-effects.mjs";
import { registerClassModifiers } from "./class-modifiers.mjs";
import { savesUpdateData, BOOK_TO_RELEASED_SAVES } from "../lib/actor-compat.mjs";
import { choiceOptions, CHOICE_SOURCES, CHOICE_FILTERS } from "../lib/choice-spec.mjs";

Hooks.once("init", () => {
  // A class's combat training is machinery, not a note: a hand must not delete it.
  registerManagedEffect(FLAG_FROM_CLASS, "ACKS-LIB.managedEffect.ownerClass");
  // …and show it as toggles of its own, out of the ordinary effect list.
  registerClassModifiers();

  CONFIG.Item.dataModels[CLASS_TYPE] = ClassData;
  CONFIG.Item.dataModels[RACE_TYPE] = RaceData;
  builder.registerBuilderExpectations();
  // Lib's creature-kind reader asks for a character's race through this.
  registerCharacterRace(builder.raceOfCharacterClass, builder.classRacesReady);
  registerHitPointExpectations();
  registerChargenExpectations();
  registerXpBonusExpectations();
  // Picks a character owes, drawn on the sheet and answerable from it.
  registerPendingChoices();

  // How a campaign rolls attributes (RR Ch. 1 §I.2, JJ Ch. 16): world scope, so
  // every player's generator obeys it.
  game.settings.register(MODULE_ID, METHOD_SETTING, {
    name: `${LANG_PREFIX}.settings.chargenAttributeMethod.name`,
    hint: `${LANG_PREFIX}.settings.chargenAttributeMethod.hint`,
    scope: "world",
    config: true,
    type: String,
    choices: Object.fromEntries(methodOptions().map((o) => [o.key, o.label])),
    default: "standard",
  });
  // Which version of an ACKS I class a printed name binds to. Later binds only: a
  // character holding a class keeps it, and the open pickers redraw.
  game.settings.register(MODULE_ID, ACKS1_SETTING, {
    name: `${LANG_PREFIX}.settings.acks1Classes.name`,
    hint: `${LANG_PREFIX}.settings.acks1Classes.hint`,
    scope: "world",
    config: true,
    type: String,
    choices: {
      community: `${LANG_PREFIX}.settings.acks1Classes.community`,
      official: `${LANG_PREFIX}.settings.acks1Classes.official`,
    },
    default: "community",
    onChange: () => {
      redrawClassPickers();
      redrawChargenPages();
    },
  });
  // The variants are the imported table's rows, so the list is filled once the
  // registry holds it and again whenever a re-import or an override changes it.
  onTablesChanged((docId) => docId === CHARGEN_DOC && syncMethodChoices());
  Hooks.once("ready", syncMethodChoices);
  try {
    foundry.documents.collections.Items.registerSheet(MODULE_ID, ClassSheet, {
      types: [CLASS_TYPE],
      makeDefault: true,
      label: "ACKS-CLASSES.sheet.sheetName",
    });
    foundry.documents.collections.Items.registerSheet(MODULE_ID, RaceSheet, {
      types: [RACE_TYPE],
      makeDefault: true,
      label: "ACKS-CLASSES.race.sheetName",
    });
  } catch (error) {
    console.warn(`${MODULE_ID} | class sheet registration failed`, error);
  }

  foundry.applications.handlebars
    .loadTemplates([
      `modules/${MODULE_ID}/templates/classes/class-sheet.hbs`,
      `modules/${MODULE_ID}/templates/classes/race-sheet.hbs`,
      `modules/${MODULE_ID}/templates/classes/assign.hbs`,
    ])
    .catch((error) => console.warn(`${MODULE_ID} | template preload skipped`, error));

  acksExtras.classes = {
    /**
     * Who speaks what (languages.mjs): the RR §I.10 grant — what a class and
     * race know outright, what Intellect buys, and the slot carriers that
     * hold them.
     */
    languages,
    // Sends a character back through the Scores Generator.
    reopenChargen,
    CLASS_TYPE,
    RACE_TYPE,
    BUILDER_DOC_ID,
    FLAG_CLASSES,
    PROGRESSIONS_DOC_ID,
    CLASS_DOC_PREFIX,
    AWARD_KINDS,
    CASTING_KINDS,
    REPERTOIRE_KINDS,
    CHOICE_SOURCES,
    CHOICE_FILTERS,
    registry,
    applyClass,
    syncClassTraining,
    /**
     * Paths — a class's groups of mutually exclusive options.
     *  `pathGroups(system)` resolves every group with its options, a `templates`
     *  group included; `setActorPath` records one choice.
     */
    paths: {
      pathGroups,
      pathOptions,
      chosenOption,
      pathTrainingChanges,
      unansweredGroups,
      actorPaths,
      setActorPath,
      templateSelection,
    },
    classUpdateData,
    normalizeHd,
    parseHd,
    // The imported 1st-level hit-die floor and the registry document it is
    // read from.
    HITPOINTS_DOC,
    firstLevelDieMinimum,
    /**
     * Open picks: a printed offer a character has not answered yet, minted as
     *  an owned marker and redeemed into the document the player chooses.
     */
    pending: { pendingChoices, isOffer, mintPendingChoices, redeemChoice, openChoiceDialog },
    openClassPicker,
    openLevelUp,
    // A character's experience adjustment and its player's legacy (reserve
    // fund, funerals, will).
    xpBonusFor,
    legacy: {
      open: legacy.openLegacy,
      record: legacy.recordLegacy,
      start: legacy.startFromLegacy,
      saveWill: legacy.saveWill,
      settleWill: legacy.settleWill,
      ledgerOf: legacy.ledgerOf,
      playerOf: legacy.playerOf,
      rates: whenInHand(classesSets.experience, legacy.legacyRates),
    },
    applyChargen,
    applyTemplate,
    // The starting coin in the denominations a package prints it in, and its
    // one written form.
    grantCoin,
    coinLine,
    legalTemplates,
    intBonusPicks,
    // Bonus picks net of what a template already spends, and what a template
    // hands out that its character may not hold (RR Ch.2 §II.1).
    netBonusPicks,
    templateShortfall,
    resolveBase,
    /**
     * Template packages: a class's printed templates materialized as
     * repairable bundle documents plus the generated template RollTable, on the
     * class's own shelf. `materializeTemplates(classItem, {stamp, folder,
     * sharedFolder, tableFolder, pack, tablePack})` is the seam the importer calls after
     * creating or updating a class document.
     */
    templates: {
      materializeTemplates,
      // Clears every row's package link (and optionally deletes the documents),
      // so the class applies from its printed entries.
      detachTemplatePackages,
      templateContents,
      expandTemplate,
      buildGearData,
      buildProfData,
      applyShortfall,
      bestBaseMatch,
      // Resolution reaches the compendia as well as the world; a locked pack
      // document is copied in so a Judge can repair it.
      findSource,
      resolveBaseDoc,
      TEMPLATE_PART,
    },
    casting,
    choiceOptions,
    savesUpdateData,
    BOOK_TO_RELEASED_SAVES,
    resolveLevelValue: registry.resolveLevelValue,
    // Advanced mode: the builder derivation and the race documents it spends.
    builder,
    /** The race key of the class a name or key names, or null (builder.mjs). */
    raceKeyOfClass: builder.raceKeyOfClass,
    /** Resolves once the classes and races `raceKeyOfClass` reads are loaded (builder.mjs). */
    racesReady: builder.classRacesReady,
    derivePlan,
    xpSchedule,
  };
  console.log(`${MODULE_ID} | classes subsystem ready (${CLASS_TYPE}).`);
});

registerAssignUi();
casting.registerCastingUi();
registerLevelUp();
// A character's experience adjustment is stored when its scores or class are written, and drawn from there.
registerXpFigure();
registerReopenChargen();
registerChargen();
registerChargenPage();
// A ledger written to a player's User redraws the open sheets of their characters.
Hooks.on("updateUser", legacy.rerenderLegacySheets);
registerSheetTabs();
registry.registerRegistryHooks();
