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
import { languages, builder, registry, casting } from "./published.mjs";
import { acksExtras } from "../namespace.mjs";
import { MODULE_ID, LANG_PREFIX, CLASS_TYPE, MAGIC_TYPE, RACE_TYPE, FLAG_CLASSES, CASTING_KINDS, REPERTOIRE_KINDS, FLAG_FROM_CLASS, ACKS1_SETTING } from "./constants.mjs";
import ClassData, { AWARD_KINDS } from "./class-data.mjs";
import ClassSheet from "./class-sheet.mjs";
import RaceData from "./race-data.mjs";
import RaceSheet from "./race-sheet.mjs";
import MagicTypeData from "./magic-type-data.mjs";
import { registerMagicTypeSheet } from "./magic-type-sheet.mjs";
import { registerStartingTemplateSheet } from "./starting-template-sheet.mjs";
import { registerCharacterRace } from "../lib/actor-read.mjs";
import { BUILDER_DOC_ID, derivePlan, xpSchedule } from "./builder-logic.mjs";
import { applyClass, classUpdateData, normalizeHd, syncClassTraining } from "./apply.mjs";
import { pathGroups, pathOptions, chosenOption, pathTrainingChanges, unansweredGroups, actorPaths, setActorPath, templateSelection } from "./paths.mjs";
import { openClassPicker, registerAssignUi } from "./assign.mjs";
import { openLevelUp, registerLevelUp, parseHd } from "./levelup.mjs";
import { registerHitPointExpectations, firstLevelDieMinimum, FIRST_LEVEL_RULES, FIRST_LEVEL_SETTING, HITPOINTS_DOC, settleFirstDie } from "./hitpoints.mjs";
import { registerXpBonusExpectations, xpBonusFor } from "./xp-bonus.mjs";
import { registerXpFigure } from "./xp-figure.mjs";
import { classesSets } from "./rules.mjs";
import * as legacy from "./legacy.mjs";
import { registerPendingChoices, pendingChoices, isOffer, mintPendingChoices, redeemChoice, openChoiceDialog } from "./pending-choices.mjs";
import { reopenChargen, registerReopenChargen } from "./reopen-chargen.mjs";
import {
  applyChargen,
  applyTemplate,
  grantCoin,
  coinLine,
  legalTemplates,
  netBonusPicks,
  templateShortfall,
  resolveBase,
} from "./chargen.mjs";
import { registerChargenPage, redrawChargenPages, METHOD_SETTING, methodOptions, fillMethodChoices } from "./stat-page.mjs";
import { redrawClassPickers } from "./assign-app.mjs";
import { intBonusPicks, registerChargenExpectations } from "./chargen-values.mjs";
import { applyShortfall, expandTemplate, readTemplates, templateContents } from "./starting-templates.mjs";
import { SCORE_RULES } from "./score-adjust.mjs";
import {
  materializeTemplates,
  fillTemplates,
  buildGearData,
  buildProfData,
  findSource,
  resolveBaseDoc,
  TEMPLATE_PART,
} from "./template-packages.mjs";
import { registerSheetTabs } from "./sheet-tabs.mjs";
import { installSlotUses } from "./slot-use.mjs";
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
  CONFIG.Item.dataModels[MAGIC_TYPE] = MagicTypeData;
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
  // What a campaign lets a player do at generation (RR 13, JJ 387), each off until the Judge allows it.
  const offByDefault = (key) =>
    game.settings.register(MODULE_ID, key, {
      name: `${LANG_PREFIX}.settings.${key}.name`,
      hint: `${LANG_PREFIX}.settings.${key}.hint`,
      scope: "world",
      config: false,
      type: Boolean,
      default: false,
      onChange: redrawChargenPages,
    });
  offByDefault(SCORE_RULES.bonus);
  offByDefault(SCORE_RULES.arrange);
  offByDefault(SCORE_RULES.trade);
  offByDefault(SCORE_RULES.noPackage);
  // How a 1st-level character's hit points are made (RR 16, JJ 388).
  game.settings.register(MODULE_ID, FIRST_LEVEL_SETTING, {
    name: `${LANG_PREFIX}.settings.${FIRST_LEVEL_SETTING}.name`,
    hint: `${LANG_PREFIX}.settings.${FIRST_LEVEL_SETTING}.hint`,
    scope: "world",
    config: false,
    type: String,
    choices: Object.fromEntries(FIRST_LEVEL_RULES.map((key) => [key, `${LANG_PREFIX}.settings.${FIRST_LEVEL_SETTING}.${key}`])),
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
  // The variants are the imported table's rows; the method select's choices are filled when the settings window renders.
  Hooks.on("renderSettingsConfig", (/** @type {{render: (options?: object) => unknown}} */ app) => {
    void fillMethodChoices(app);
  });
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
    registerMagicTypeSheet();
    registerStartingTemplateSheet();
  } catch (error) {
    console.warn(`${MODULE_ID} | class sheet registration failed`, error);
  }

  foundry.applications.handlebars
    .loadTemplates([
      `modules/${MODULE_ID}/templates/classes/class-sheet.hbs`,
      `modules/${MODULE_ID}/templates/classes/class-progression.hbs`,
      `modules/${MODULE_ID}/templates/classes/class-sheet-builder.hbs`,
      `modules/${MODULE_ID}/templates/classes/race-sheet.hbs`,
      `modules/${MODULE_ID}/templates/classes/magic-type-sheet.hbs`,
      `modules/${MODULE_ID}/templates/classes/starting-template-sheet.hbs`,
      `modules/${MODULE_ID}/templates/classes/template-offer.hbs`,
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
     *  `pathGroups(system)` resolves every group with its options;
     *  `setActorPath` records one choice.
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
    ...classesSets.hitPoints.api({ firstLevelDieMinimum }),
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
      ...classesSets.experience.api({ rates: legacy.legacyRates }),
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
     * Starting templates: `readTemplates(classItem)` answers what the class's
     * RollTable links, `materializeTemplates(classItem, rows, options)` writes
     * printed rows as bundles and that table, and `fillTemplates(classItem)`
     * puts documents behind the names still waiting for one.
     */
    templates: {
      readTemplates,
      materializeTemplates,
      fillTemplates,
      templateContents,
      expandTemplate,
      buildGearData,
      buildProfData,
      applyShortfall,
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
installSlotUses();
registerLevelUp();
// A character's experience adjustment is stored when its scores or class are written, and drawn from there.
registerXpFigure();
registerReopenChargen();
registerChargenPage();
// A ledger written to a player's User redraws the open sheets of their characters.
Hooks.on("updateUser", legacy.rerenderLegacySheets);
// An ability that buys tongues opens its slots when it comes, goes or has its count set.
for (const hook of ["createItem", "deleteItem", "updateItem"]) {
  Hooks.on(hook, (/** @type {Item.Implementation} */ item, /** @type {unknown[]} */ ...rest) => {
    const { actor } = item;
    if (rest.at(-1) !== game.userId || actor?.type !== "character" || !languages.buysTongues(item, hook === "updateItem" ? rest[0] : item)) return;
    const settle = async () => languages.settleOpenSlots(actor, /** @type {Parameters<typeof languages.settleOpenSlots>[1]} */ (await registry.classForActorAsync(actor)));
    settle().catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the open language slots could not be settled`, error);
    });
  });
}
for (const hook of ["createItem", "deleteItem"]) {
  Hooks.on(hook, (/** @type {Item.Implementation} */ item, /** @type {unknown} */ _options, /** @type {string} */ userId) => {
    const { actor } = item;
    if (userId !== game.userId || actor?.type !== "character" || item.type !== "ability") return;
    settleFirstDie(actor).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the 1st level's hit die could not be settled`, error);
    });
  });
}
registerSheetTabs();
