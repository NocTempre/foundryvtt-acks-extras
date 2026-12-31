/* global CONFIG, Hooks, foundry, Item */
/**
 * ACKS II — Magic.
 *
 * Extends the core `spell` item with the spell primitive stored at
 * `flags["acks-extras"].spell` (`spell-extras.mjs`): the structured stat
 * line, the lists a spell prints on, its reversal pair and its effect rows
 * in the shared vocabulary — and an alternate spell sheet that views and
 * edits it. Nothing mutates the acks system; the vocabulary comes from the
 * lib subsystem, and core's own display strings follow the flag.
 */
import { expectTables } from "../lib/tables.mjs";
import { acksExtras, assertAcksSystem } from "../namespace.mjs";
import { MODULE_ID, FLAG_SPELL, SPELL_PIECE_TYPE, SPELL_TYPE, LANG_PREFIX } from "./constants.mjs";
import SpellPieceData from "./data/spell-piece-data.mjs";
import SpellPieceSheet from "./apps/spell-piece-sheet.mjs";
import SpellExtras from "./spell-extras.mjs";
import { createSpellSheet, spellEffectStore, LEVEL_VALUE_PARTIAL } from "./spell-sheet.mjs";
import { parseRangeLine, parseDurationLine, displayRange, displayDuration, coreFieldsFrom, spellTraditions, spellDedupeKey, castMagicKind } from "./spell-logic.mjs";
import { describeSpellEffect } from "./describe.mjs";
import { stripModuleData } from "./uninstall.mjs";
import { splitSpellNames, titleIndex, scanMonsterSpells, castsAsClass, castSourceOf } from "./spell-names.mjs";
import {
  repertoireFor,
  drawRepertoire,
  slotsOfClass,
  slotsFromCells,
  coreSlotsPatch,
  spellsByName,
  fillGeneratedRepertoire,
  makeRepertoireSource,
  makeRepertoireReady,
} from "./repertoire.mjs";
import { registerCastSummon, castSummon } from "./cast-summon.mjs";
import { registerCastSpell, castReading, CAST_SPELL_KEY } from "./cast-spell.mjs";
import { registerSignatures, showBareCast } from "./signature-live.mjs";
import { partText, resolveCheck } from "../formation/party-rolls.mjs";
import { setSpentListener } from "../lib/patches/spell-use.mjs";
import { registerCastGate } from "./cast-gate.mjs";
import { registerGnosis } from "./cast-gnosis-live.mjs";
import { GNOSIS_BAND_TEMPLATE } from "./cast-gnosis.mjs";
import { registerPurifyCard } from "./purify-card.mjs";
import { registerCastProcedure, procedureOfKind } from "./cast-procedure.mjs";
import { implementsBucket, IMPLEMENTS_KEY } from "./cast-implements.mjs";
import { powerApi, registerPower } from "./power-ledger-live.mjs";
import { researchApi, registerProjects } from "./research-project-live.mjs";
import { registerAftermath } from "./research-aftermath.mjs";
import { prayersOf } from "./devotion.mjs";
import * as services from "../lib/services.mjs";
import { registerSacrifice } from "./sacrifice-live.mjs";
import { sacrificeApi } from "./sacrifice-open.mjs";
import { RESEARCH_TEMPLATES } from "./research-tab.mjs";
import { LIBRARY_TAB_TEMPLATE } from "./library-tab.mjs";
import { selfReach, selfReachReady, twinLookups } from "./cast-reach.mjs";
import { classForActor, classForActorAsync, classDocuments } from "../classes/registry.mjs";
import { warmSpellPacks } from "../classes/grants.mjs";
import { addGenerateReady } from "../lib/template-generate.mjs";
import * as casting from "../classes/casting.mjs";
import { registerSpellSource, registerSpellReach } from "../lib/spell-sources.mjs";
import { registerCastRecur } from "./cast-recur.mjs";
import { registerCastExpiry } from "./cast-expiry.mjs";
import { registerCastHeld } from "./cast-held.mjs";
import { registerCastDeclare } from "./cast-declare.mjs";
import { registerSpellDiePrompt } from "./spell-die-prompt.mjs";
import { registerSpellKnown } from "./spell-known-live.mjs";
import { registerCastSeal } from "./cast-seal-live.mjs";
import { registerItemPowers } from "./item-power-use.mjs";
import { registerWornPowers } from "./item-power-worn.mjs";
import { installItemPowerSheet } from "./item-power-sheet.mjs";
import { coreItemSheetFor } from "../lib/util.mjs";
import { stateForm } from "../lib/stored-form.mjs";
import { TEMPLATE_HOOKS } from "../lib/constants.mjs";

/** The dynamically-created sheet class (base is resolved at ready). */
let AcksSpellSheet = null;

stateForm(SPELL_TYPE, FLAG_SPELL, SpellExtras.normalize);

Hooks.once("init", () => {
  registerSpellKnown();
  // What a spell heals in proportion to its patient (`proportional-heal.mjs`).
  expectTables("optionalRules", ["magicalHealing", "healingDays"]);
  const api = {
    MODULE_ID,
    FLAG_SPELL,
    SPELL_TYPE,
    SpellExtras,
    /** Read the spell primitive for a spell item (a SpellExtras instance). */
    getExtras: (item) => SpellExtras.fromItem(item),
    /** Whether an item carries the primitive at all. */
    hasExtras: (item) => SpellExtras.has(item),
    // The stat-line readers and writers the importer's binder and the sheet
    // share: a printed range or duration line to its shape, and back.
    parseRangeLine,
    parseDurationLine,
    displayRange,
    displayDuration,
    coreFieldsFrom,
    // The traditions a spell is offered under, and the key two copies of one
    // spell share in a picker — what the class spell picker dedupes by.
    spellTraditions,
    spellDedupeKey,
    describeSpellEffect,
    /** The effect-row store the shared editor edits for one spell. */
    effectStore: spellEffectStore,
    // Printed names: a list split without cutting a title on its own "and",
    // a title resolved from its printing, a creature's spells read off its
    // prose and what it casts as.
    splitSpellNames,
    titleIndex,
    scanMonsterSpells,
    castsAsClass,
    castSourceOf,
    // Repertoires drawn to a slot count from the imported spells.
    repertoireFor,
    drawRepertoire,
    slotsOfClass,
    slotsFromCells,
    coreSlotsPatch,
    spellsByName,
    fillGeneratedRepertoire,
    stripModuleData,
    /** Cast a summoning spell and wait for its placement (cast-summon.mjs). */
    castSummon,
    /** Register a casting tradition kind's cast procedure; returns the handle that removes it (cast-procedure.mjs). */
    registerCastProcedure,
    /** The procedure registered for a tradition kind, or null. */
    procedureOfKind,
    /** The implement-set bucket a procedure returns from `buckets(ctx)`, and the key its pick has in `answer.picked` (cast-implements.mjs). */
    implementsBucket,
    IMPLEMENTS_KEY,
    /** The power ledger: the balance, its expiry, the gain and the spend, and the bucket's power row (power-ledger-live.mjs). */
    power: powerApi,
    /** The research projects at a location and the facilities they read: the record, its writes and the links back to a researcher (research-project-live.mjs). */
    research: researchApi,
    /** The blood sacrifice: `open(actor)` opens its window for a caster (sacrifice-live.mjs). */
    sacrifice: sacrificeApi,
    /** The Congregation window of a divine caster. */
    devotion: { open: async (/** @type {Actor.Stored} */ actor) => (await import("./apps/devotion-window.mjs")).openDevotion(actor) },
    get AcksSpellSheet() {
      return AcksSpellSheet;
    },
  };
  acksExtras.magic = api;

  // The pieces a custom spell is built from.
  CONFIG.Item.dataModels[SPELL_PIECE_TYPE] = SpellPieceData;
  foundry.documents.collections.Items.registerSheet(MODULE_ID, SpellPieceSheet, { types: [SPELL_PIECE_TYPE], makeDefault: true, label: `${LANG_PREFIX}.sheet.spellPiece` });

  // A generated creature that names a class to cast as reads that class and
  // the spells it draws from, so both are loaded before the draw.
  addGenerateReady(({ resolved }) => {
    if (!resolved?.flags?.[MODULE_ID]?.extras?.spellcasting?.class) return undefined;
    return Promise.all([classDocuments(), warmSpellPacks()]);
  });

  // A generated creature whose template enabled a slot block and named what
  // it casts as draws its repertoire here, before the actor is written.
  Hooks.on(TEMPLATE_HOOKS.RESOLVED, ({ resolved }) => {
    try {
      fillGeneratedRepertoire(resolved);
    } catch (error) {
      console.warn(`${MODULE_ID} | repertoire draw skipped`, error);
    }
  });

  try {
    foundry.applications.handlebars.loadTemplates([
      ...["overview", "kind", "range", "duration", "target", "filters", "save"].map((page) => `modules/${MODULE_ID}/templates/magic/spell-${page}.hbs`),
      `modules/${MODULE_ID}/templates/magic/tab-mechanics.hbs`,
      `modules/${MODULE_ID}/templates/magic/item-powers.hbs`,
      `modules/${MODULE_ID}/templates/magic/icon-choice.hbs`,
      `modules/${MODULE_ID}/templates/magic/piece-does.hbs`,
      `modules/${MODULE_ID}/templates/magic/build-row.hbs`,
      `modules/${MODULE_ID}/templates/magic/cast-dialog.hbs`,
      `modules/${MODULE_ID}/templates/magic/cast-dialog-footer.hbs`,
      GNOSIS_BAND_TEMPLATE,
      LEVEL_VALUE_PARTIAL,
      `modules/${MODULE_ID}/templates/lib/effect-row-editor.hbs`,
      ...RESEARCH_TEMPLATES,
      LIBRARY_TAB_TEMPLATE,
    ]);
  } catch (error) {
    console.warn(`${MODULE_ID} | magic template preload skipped`, error);
  }
  // The rules over what a summoning spell may call ride lib's summons.
  try {
    registerCastSummon();
  } catch (error) {
    console.error(`${MODULE_ID} | the summoning rules could not register`, error);
  }
  // A spell with effect rows, and every summoning spell, is cast through a dialog, a card and an applier.
  try {
    registerCastSpell({ classFor: classForActor, classForAsync: classForActorAsync });
  } catch (error) {
    console.error(`${MODULE_ID} | the spell cast could not register`, error);
  }
  // The ceremonial invocation throw: the gnostic tradition's procedure on the cast, and the Mortal Wounds press of its card.
  try {
    registerGnosis({ capAt: casting.traditionCapAt, classFor: classForActor });
  } catch (error) {
    console.error(`${MODULE_ID} | the gnosis procedure could not register`, error);
  }
  // Purify's card, which draws its Undo per seat.
  try {
    registerPurifyCard();
  } catch (error) {
    console.error(`${MODULE_ID} | the purify card could not register`, error);
  }
  // A spell the cast window declines, cast by a class that casts from a list, is refused a Player and spends the list's slot.
  try {
    registerCastGate({ classFor: classForActor, classForAsync: classForActorAsync });
  } catch (error) {
    console.error(`${MODULE_ID} | the cast gate could not register`, error);
  }
  // What a character can cast is one register in lib: the repertoire is a source, and magic decides what a cast would write on its caster.
  try {
    // A namespace, so the tradition's cap is read where the classes feature has `traditionCapAt` and is none where it has not.
    registerSpellSource(
      "repertoire",
      makeRepertoireSource({ castReading, classFor: classForActor, poolsOf: casting.poolState, lookups: twinLookups, capAt: casting.traditionCapAt }),
      makeRepertoireReady({ classForAsync: classForActorAsync }),
    );
    registerSpellReach(selfReach, selfReachReady);
  } catch (error) {
    console.error(`${MODULE_ID} | the castable-spell register could not be filled`, error);
  }
  // A spell attack whose damage row states no die asks for one, and offers the Judge the die for every copy.
  try {
    registerSpellDiePrompt();
  } catch (error) {
    console.error(`${MODULE_ID} | the spell damage prompt could not register`, error);
  }
  // A recurring row's prompt is posted at its turn by lib's turn hooks, and its Save, Roll and Next round
  // presses are relayed to the GM's client.
  try {
    registerCastRecur();
  } catch (error) {
    console.error(`${MODULE_ID} | the recurring prompts could not register`, error);
  }
  // A cast held by concentration ends in one funnel on the client that deleted the caster's
  // record; a spell declared in a fight lapses, is lost or resolves through its own hooks.
  try {
    registerCastHeld();
    registerCastDeclare();
  } catch (error) {
    console.error(`${MODULE_ID} | the concentration and declaration hooks could not register`, error);
  }
  // A cast the cast window did not take has no card of the module's, so its signature is shown on one of its own.
  try {
    registerSignatures({ resolveCheck, partText });
    setSpentListener((item, options, key) => {
      if (key === CAST_SPELL_KEY || item.type !== SPELL_TYPE || !item.parent) return undefined;
      const { found } = castReading(item.parent, item, { classItem: classForActor(item.parent), tradition: options?.tradition ?? null });
      const { flags, system } = /** @type {{flags: Record<string, Record<string, object>|undefined>, system: {class?: string}}} */ (/** @type {unknown} */ (item));
      return showBareCast(item, castMagicKind({ tradition: /** @type {object|undefined} */ (found?.tradition), extras: flags[MODULE_ID]?.[FLAG_SPELL], systemClass: system.class }));
    });
  } catch (error) {
    console.error(`${MODULE_ID} | the spell signatures could not register`, error);
  }
  // A magic item's use runs one of its powers, and its sheet lists them.
  try {
    registerItemPowers();
    registerWornPowers();
    installItemPowerSheet();
  } catch (error) {
    console.error(`${MODULE_ID} | the powers of magic items could not register`, error);
  }
  // A sealed door is unlocked by the active GM's client when its cast ends.
  try {
    registerCastSeal();
  } catch (error) {
    console.error(`${MODULE_ID} | the door seal could not register`, error);
  }
  // A summoning's cast that runs out on the world clock tells its caster's
  // owners and the GMs, with a Dismiss for what it left standing.
  try {
    registerCastExpiry();
  } catch (error) {
    console.error(`${MODULE_ID} | the cast-end watch could not register`, error);
  }
  // A seat that cannot write an actor's power ledger asks the GM's client to.
  try {
    registerPower();
  } catch (error) {
    console.error(`${MODULE_ID} | the power ledger could not register`, error);
  }
  // A seat that cannot write a location's research record asks the GM's client to.
  try {
    registerProjects();
    registerAftermath();
  } catch (error) {
    console.error(`${MODULE_ID} | the research record could not register`, error);
  }
  // A Player's seat asks the GM's client to mark a blood sacrifice's victims dead.
  try {
    services.register("campaign-income.prayer", { of: prayersOf });
    registerSacrifice();
  } catch (error) {
    console.error(`${MODULE_ID} | the blood sacrifice could not register`, error);
  }
  console.log(`${MODULE_ID} | initialised (spell primitive ready)`);
});

/*
 * Sheet registration happens at READY, not init: Foundry defers every
 * DocumentSheetConfig.registerSheet call made before `game.ready`, so the
 * system's spell sheet — the base class — can only be resolved here.
 */
Hooks.once("ready", async () => {
  if (!assertAcksSystem("the ACKS Spell sheet expects acks spell items.")) return;
  const Base = coreItemSheetFor(SPELL_TYPE);
  if (!Base) {
    console.error(`${MODULE_ID} | could not resolve the acks spell sheet; ACKS Spell sheet NOT registered.`);
    return;
  }
  // The Mechanics tab folds in the system's Active Effects partial, which the
  // system registers lazily with its own sheets. Preloaded here; degrades to
  // rendering without the block if the system renames it.
  const AE_PARTIAL = "systems/acks/templates/items/v2/common/item-active-effects.hbs";
  try {
    await foundry.applications.handlebars.loadTemplates([AE_PARTIAL]);
  } catch (error) {
    globalThis.Handlebars?.registerPartial?.(AE_PARTIAL, "");
    console.warn(`${MODULE_ID} | the system no longer ships ${AE_PARTIAL}; the Mechanics tab renders without the Active Effects block.`, error);
  }

  AcksSpellSheet = createSpellSheet(Base);
  // The default for every spell item; the system's plain sheet stays
  // selectable per item.
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, MODULE_ID, AcksSpellSheet, {
    types: [SPELL_TYPE],
    makeDefault: true,
    label: `${LANG_PREFIX}.sheet.spell`,
  });
  console.log(`${MODULE_ID} | ACKS Spell sheet registered`);
});
