/* global foundry, game, ui, canvas, CONFIG, fromUuid */
/**
 * The Full Monster sheet, created at ready as a SUBCLASS of the system's own
 * registered monster sheet (resolved from CONFIG.Actor.sheetClasses) drawn on
 * the lib's sheet frame: the band in the window header, the two rails around
 * the portrait, the tab strip with its fold, and the folded card of pins. It
 * inherits the system's item, effect, save, reaction and encounter actions and
 * REPLACES its header and tab set with:
 *
 *   the pages and their groups are `TAB_LIST` and `TAB_GROUPS`; Spells and
 *   Effects are the system's
 *
 * Statblock is the dashboard: every throw with its target and what it is made
 * of, and the readings — movement, senses, the load, the defences, the spell
 * slots. The Make group is the pen for what the band, the rails and Statblock
 * read. The importer's provenance is a dialog from the tools rail.
 */
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";
import { monsterSets } from "./rules.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { RenderMemo } from "../lib/rules/render-memo.mjs";
import { loadable } from "../lib/rules/rule-set.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";
import MonsterExtras from "./monster-extras.mjs";
import { ACTIONS } from "./monster-actions.mjs";
import * as CFG from "./config.mjs";
import { creatureLoad } from "../lib/capacity.mjs";
import { defaultScore } from "../lib/load-rule.mjs";
import { letterOf } from "../treasure/search-logic.mjs";
import { dealsByType, treasureFacts } from "./statblock-treasure.mjs";
import { hdFormula, inService, isNoncombatant } from "../lib/actor-read.mjs";
import { countView } from "../lib/stack-count.mjs";
import { printedFrequencyText } from "../lib/magic-vocab.mjs";
import { appearingChanges, countText } from "../lib/encounter-line.mjs";
import { lairChanceOf } from "../lib/group-encounter-logic.mjs";
import { makeEncounter } from "../lib/group-encounter.mjs";
import { ANIMAL_LANG_PREFIX, trainingView } from "../lib/animal-training.mjs";
import { FRAME_CLASS, FRAME_LANG_PREFIX, FRAME_VIEW_ACTIONS, FrameMixin } from "../lib/frame.mjs";
import { DISGUISE_ACTIONS, DISGUISE_VIEW_ACTIONS, bandIdentity, bindDisguiseSection, disguiseSection } from "../lib/actor-disguise-sheet.mjs";
import { SecretsMixin, seesSecrets } from "../lib/secrets.mjs";
import { SAVE_KEYS, saveCells, hpCell, sheetFlag } from "../lib/frame-model.mjs";
import { statblockColumns, statblockPage, rollRows, attackReading, attackRowOf, hdRating, bodyFormIcon, moveReading, sensesReading, feet, derivationTips } from "./statblock.mjs";
import { bodyFormView } from "./body-forms.mjs";
import { importedKits } from "./kits.mjs";
import { openHpTool } from "../lib/apps/hp-app.mjs";
import { makeLoc, numOrNull, toNum as num } from "../lib/util.mjs";
import { skipDialogFor } from "../lib/roll-dialog.mjs";
import { itemCite } from "../lib/library.mjs";
import { loyaltyBounds } from "../lib/score-bounds.mjs";
import { useWithBusy } from "../lib/busy-mark.mjs";
import { useStrike } from "../equipment/poison.mjs";
import { FLAG_RECORD } from "../henchmen/constants.mjs";
import { buildServicePanel } from "../henchmen/service-view.mjs";
import { openLoyaltyRoll, openObedienceRoll, payWagesFor, setPermanentCompensated } from "../henchmen/engine/events.mjs";
import { getManager } from "../henchmen/acks-adapter.mjs";
import { blankedFigures, blankUnreadRows } from "./unread-figures.mjs";
import { monsterSaveCite, monsterSaveRow, saveTargetView, saveTargetWrites } from "./save-progressions.mjs";
import { classDocuments } from "../classes/registry.mjs";
import { reachStripFor, pressStripSave } from "../lib/item-run-strip.mjs";
import { xpValueOf, xpValuePath } from "../lib/monster-xp.mjs";
import { pressBody } from "./body-press.mjs";
import { diceMark, pressDie, pressGrowth } from "./growth-press.mjs";
import { saveInitials, storedSaves } from "./stored-saves.mjs";
import { trainingPanel } from "./training-facts.mjs";
import { pressMeeting, pressTraining } from "./training-press.mjs";
import { pressMonsterXp } from "./xp-press.mjs";
import { escapeEntries, escapeMenuOf, freeChip, freeMenuAction, holderLine, rollEscapeId } from "../equipment/escape.mjs";
import { bindItemRunRows, openItemRunCard, pressHasBoard, pressItemRun } from "../lib/item-run-row-view.mjs";
import { asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { buildEquipmentTab, GEAR_TAB_TEMPLATES, isListed } from "../equipment/gear-tab.mjs";
import { GEAR_TAB_ACTIONS, GEAR_TAB_VIEW_ACTIONS, bindGearTab, dropOnGearTab, gearWatchList, notePileReach, openPilesOf, pinDroppedPlace } from "../equipment/gear-tab-actions.mjs";
import { bindVariants, variantsView } from "./variant-sockets.mjs";
import { PicksMixin } from "../lib/picks.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { rollById as itemRollById } from "../equipment/item-sheet/rolls.mjs";
import { boardOptions, pressWeapon } from "../lib/attack-board.mjs";
import { pressAppearing, pressFormula, pressHitDice, pressInitiative, pressSave, pressSurprise, rollHasBoard } from "../lib/sheet-throws.mjs";
import { onOpenLedger } from "../lib/ledger.mjs";
import { TabGroupsMixin } from "../lib/tab-groups.mjs";
import { BOARD_ACTIONS, boardContext } from "../character-sheet/board-actions.mjs";

const T = `modules/${MODULE_ID}/templates/monsters`;
const loc = makeLoc("ACKS-MONSTERS");
const frameLoc = makeLoc(FRAME_LANG_PREFIX);
const animalLoc = makeLoc(ANIMAL_LANG_PREFIX);

/** The marks a defence carries beside its kinds, each to the key of its word. */
const DEFENCE_MARKS = Object.freeze({ silverFlaw: "field.silverFlaw", incorporeal: "enum.specialAbility.incorporeal" });

/** @type {(side: unknown) => string[]} The words of the marks a defence carries. */
const defenceMarks = (side) => Object.entries(DEFENCE_MARKS).filter(([key]) => /** @type {Record<string, unknown> | undefined} */ (side)?.[key]).map(([, word]) => loc(word));

/** @typedef {{damage?: string[], effects?: string[], conditions?: string[], note?: string, mundane?: boolean, extraordinary?: boolean, silverFlaw?: boolean, incorporeal?: boolean}} DefenseSide One column of the defences the monster stores. */

/**
 * The stored extras the sheet's parts read.
 * @typedef {object} ExtrasRead
 * @property {string} [bodyForm]
 * @property {{count?: number, countMax?: number, bonus?: number, asterisks?: number}} [hd]
 * @property {Record<string, string | undefined>} [description]
 * @property {{class?: string, level?: number}} [saveAs]
 * @property {{unread?: string[]}} [derived]
 * @property {string[]} [types]
 * @property {string[]} [vision]
 * @property {{immunities?: DefenseSide, resistances?: DefenseSide, susceptibilities?: DefenseSide}} [defenses]
 */

/**
 * The context a part of the sheet is built from: the stored fields the shared pass reads off the actor, and what the rules' waits add.
 * @typedef {object} PartContext
 * @property {ExtrasRead} extras
 * @property {Record<string, {id: string, label: string, active?: boolean}>} [tabs]
 * @property {{active: boolean, shown: boolean}} [tabPanel]
 * @property {Record<string, string>} enrichedDesc
 * @property {string} x the flag path the extras fields name
 * @property {string} [partNotImported]
 * @property {string} [rulesNotImported]
 * @property {{set: unknown}[]} [rulesUnloaded]
 * @property {{items?: Item[], weapons?: Item[]}} [owned]
 * @property {unknown[]} [abilities]
 * @property {Item[]} [spoilItems]
 * @property {Record<string, {effects?: unknown[]}>} [effects]
 */

/**
 * What the art row reads off the snapshot.
 * @typedef {object} ArtSnap
 * @property {string[]} typeLabels
 * @property {string} sizeLabel
 * @property {number | null} lairChance
 * @property {{type: string}} treasure
 * @property {string} intelligenceLabel
 * @property {Record<string, unknown> | null} savesAs
 */

/**
 * The work every table-reading part of one render shares.
 * @typedef {object} MonsterShared
 * @property {ExtrasRead} extras
 * @property {{label: string}} bodyForm
 * @property {ArtSnap} snap
 * @property {{columns: object[]}} statblock
 * @property {Record<string, string>} saveKeys
 */

/** Every template the body includes as a partial, preloaded at init; the frame's own are the lib's. */
export const MONSTER_SHEET_TEMPLATES = Object.freeze([
  `${T}/part-tab.hbs`,
  `${T}/tab-statblock.hbs`,
  `${T}/tab-classification.hbs`,
  `${T}/tab-attributes.hbs`,
  `${T}/tab-rating.hbs`,
  `${T}/tab-saves.hbs`,
  `${T}/tab-figures.hbs`,
  `${T}/tab-senses.hbs`,
  `${T}/tab-casting.hbs`,
  `${T}/tab-animal.hbs`,
  `${T}/tab-attacks.hbs`,
  `${T}/tab-abilities.hbs`,
  ...GEAR_TAB_TEMPLATES,
  `${T}/tab-spoils.hbs`,
  `${T}/tab-defenses.hbs`,
  `${T}/tab-ecology.hbs`,
  `${T}/tab-variants.hbs`,
  `${T}/tab-lifecycle.hbs`,
  `${T}/tab-treasure.hbs`,
  `${T}/tab-training.hbs`,
  `${T}/tab-trainable.hbs`,
  `${T}/tab-economy.hbs`,
  `${T}/tab-henchman.hbs`,
  `${T}/tab-description.hbs`,
  `${T}/escape.hbs`,
  "systems/acks/templates/actors/v2/spells.hbs",
  "systems/acks/templates/actors/v2/effects.hbs",
  "systems/acks/templates/items/v2/common/item-active-effects.hbs",
]);

// Spelled here rather than imported from lib's ready-time registrar module,
// to avoid a cycle — same string.
const ANIMAL_SUBTYPE = `${MODULE_ID}.animal`;

/** The tab strip, in order; `animal`, `spells` and `effects` are gated per actor. */
const TAB_LIST = Object.freeze([
  { id: "statblock", label: "ACKS-MONSTERS.tab.statblock" },
  { id: "field", label: "ACKS-MONSTERS.tab.field" },
  { id: "classification", label: "ACKS-MONSTERS.tab.classification" },
  { id: "attributes", label: "ACKS-MONSTERS.tab.attributes" },
  { id: "rating", label: "ACKS-MONSTERS.tab.rating" },
  { id: "saves", label: "ACKS-MONSTERS.tab.saves" },
  { id: "figures", label: "ACKS-MONSTERS.tab.figures" },
  { id: "senses", label: "ACKS-MONSTERS.tab.senses" },
  { id: "casting", label: "ACKS-MONSTERS.tab.casting" },
  { id: "animal", label: "ACKS-MONSTERS.tab.animal" },
  { id: "attacks", label: "ACKS-MONSTERS.tab.attacks" },
  { id: "abilities", label: "ACKS-MONSTERS.tab.abilities" },
  { id: "inventory", label: "ACKS-MONSTERS.tab.inventory" },
  { id: "spoils", label: "ACKS-MONSTERS.tab.spoils" },
  { id: "immunities", label: "ACKS-MONSTERS.tab.immunities" },
  { id: "resistances", label: "ACKS-MONSTERS.tab.resistances" },
  { id: "susceptibilities", label: "ACKS-MONSTERS.tab.susceptibilities" },
  { id: "ecology", label: "ACKS-MONSTERS.tab.ecology" },
  { id: "variants", label: "ACKS-MONSTERS.tab.variants" },
  { id: "lifecycle", label: "ACKS-MONSTERS.tab.lifecycle" },
  { id: "treasure", label: "ACKS-MONSTERS.tab.treasure" },
  { id: "training", label: "ACKS-MONSTERS.tab.training" },
  { id: "trainable", label: "ACKS-MONSTERS.tab.trainable" },
  { id: "economy", label: "ACKS-MONSTERS.tab.economy" },
  { id: "henchman", label: "ACKS-MONSTERS.tab.henchman" },
  { id: "spells", label: "ACKS.category.spells" },
  { id: "description", label: "ACKS-MONSTERS.tab.description" },
  { id: "disguise", label: "ACKS-MONSTERS.tab.disguise" },
  { id: "effects", label: "ACKS.category.effects" },
]);

/** The tools rail, top to bottom; `makeEncounter` appears only to a Judge. */
const TOOLS = Object.freeze([
  { key: "changeArt", icon: "fa-solid fa-image" },
  { key: "editTags", icon: "fa-solid fa-tags" },
  { key: "ownership", action: "configureOwnership", icon: "fa-solid fa-user-lock" },
  { key: "makeEncounter", icon: "fa-solid fa-people-group", judge: true },
]);

/** `data-*` attributes for a cell or the band's glyph, rendered raw by the partial. */
const attr = (o) => Object.entries(o).map(([k, v]) => `data-${k}="${foundry.utils.escapeHTML(String(v))}"`).join(" ");
const localize = (key) => (key ? game.i18n.localize(key) : "");
const labelOf = (table, key) => (key ? localize(table?.[key]?.label ?? key) : "");

/**
 * The creature's load for the Statblock: `creatureLoad`'s figures with the word
 * for where the load stands.
 * @param {Actor} actor
 */
function computeEncumbrance(actor) {
  const load = creatureLoad(actor);
  return { ...load, stateLabel: load.stone === null ? "" : game.i18n.localize(`ACKS-MONSTERS.enc.${load.state}`) };
}

/**
 * The stored selections the choice sets hold: the types and the vision.
 * @param {ExtrasRead} extras
 * @returns {Record<string, string[]>}
 */
function selectedOf(extras) {
  return { types: Array.from(extras.types ?? []), vision: Array.from(extras.vision ?? []) };
}

/** The pages that say what the creature is and read the same context. */
const MAKE_PAGES = new Set(["classification", "attributes", "rating", "saves", "figures", "senses"]);

/**
 * The tick boxes of each defense page; a susceptibility names neither a silver flaw nor a bodiless form.
 * @type {Readonly<Record<string, string[]>>}
 */
const DEFENSE_BOXES = Object.freeze({
  immunities: ["mundane", "extraordinary", "silverFlaw", "incorporeal"],
  resistances: ["mundane", "extraordinary", "silverFlaw"],
  susceptibilities: ["mundane", "extraordinary"],
});

/**
 * The label and the tooltip of each tick box.
 * @type {Readonly<Record<string, { label: string, tip: string }>>}
 */
const DEFENSE_BOX_WORDS = Object.freeze({
  mundane: { label: "ACKS-MONSTERS.field.mundane", tip: "" },
  extraordinary: { label: "ACKS-MONSTERS.field.extraordinary", tip: "" },
  silverFlaw: { label: "ACKS-MONSTERS.field.silverFlaw", tip: "ACKS-MONSTERS.hint.silverFlaw" },
  incorporeal: { label: "ACKS-MONSTERS.enum.specialAbility.incorporeal", tip: "ACKS-MONSTERS.hint.incorporeal" },
});

/**
 * What one defense page draws: the stored lists and note, its tick boxes, and whether it holds the two figures of a susceptibility.
 * @param {ExtrasRead} extras
 * @param {string} key one of `DEFENSE_BOXES`
 */
function defenseOf(extras, key) {
  /** @type {Record<string, unknown> & DefenseSide} */
  const held = extras.defenses?.[key] ?? {};
  return {
    key,
    damage: Array.from(held.damage ?? []),
    effects: Array.from(held.effects ?? []),
    conditions: Array.from(held.conditions ?? []),
    note: held.note ?? "",
    boxes: DEFENSE_BOXES[key].map((id) => ({ id, ...DEFENSE_BOX_WORDS[id], on: Boolean(held[id]) })),
    scaled: key === "susceptibilities",
  };
}

/** { key: label } choices maps consumed by templates. */
function choices() {
  return {
    types: CFG.choicesOf(CFG.MONSTER_TYPES),
    size: CFG.choicesOf(CFG.SIZES),
    age: CFG.choicesOf(CFG.AGE_CATEGORIES),
    saveClass: CFG.choicesOf(CFG.SAVE_CLASSES),
    movement: CFG.choicesOf(CFG.MOVEMENT_TYPES),
    vision: CFG.choicesOf(CFG.VISION_TYPES),
    sense: CFG.choicesOf(CFG.SENSE_TYPES),
    intelligence: CFG.choicesOf(CFG.INTELLIGENCE),
    youngType: CFG.choicesOf(CFG.YOUNG_TYPES),
    intervalUnit: CFG.choicesOf(CFG.INTERVAL_UNITS),
    trainedRole: CFG.choicesOf(CFG.TRAINED_ROLES),
    treasure: CFG.choicesOf(CFG.TREASURE_TYPES),
    hoard: CFG.choicesOf(CFG.TREASURE_LETTERS),
    damage: CFG.choicesOf(CFG.DAMAGE_TYPES),
    effect: CFG.choicesOf(CFG.EFFECT_KEYS),
    condition: CFG.choicesOf(CFG.CONDITION_KEYS),
    alignment: { Lawful: "Lawful", Neutral: "Neutral", Chaotic: "Chaotic" },
    category: { ...CONFIG.ACKS?.hireling_categories },
  };
}

/** The uuid inside a stored content link, or null. */
const linkUuid = (link) => (/@UUID\[([^\]]+)\]/.exec(String(link ?? "")))?.[1] ?? null;

/**
 * Build the Full Monster sheet class extending the system's monster sheet.
 * @param {foundry.applications.api.HandlebarsApplicationMixin.Mix<typeof foundry.applications.sheets.ActorSheetV2>} Base  The system's monster sheet class.
 */
export function createFullMonsterSheet(Base) {
  return class FullMonsterSheet extends SecretsMixin(TabGroupsMixin(FrameMixin(WatchMixin(PicksMixin(RulesMixin(Base)))))) {
    static DEFAULT_OPTIONS = {
      // no-scroll: this sheet scrolls at its content box, the `is-parted` rule in
      // styles/lib-frame.css, which the shared contract would duplicate. The parts
      // are its siblings and a part's redraw replaces only that part, so the content
      // box keeps its scroll position through every render.
      classes: ["acks-ui", "acks", "actor-v2", "monster-v2", "acks-extras", FRAME_CLASS, "acks-extras-monster", "acks-extras-flush", "acks-extras-win--sheet", "acks-extras-least--sheet"],
      // Scalars overwrite up the chain: without this the system's opening size wins.
      position: { height: "auto" },
      window: { resizable: true, contentClasses: [`${FRAME_CLASS}__content`, "is-parted"] },
      actions: {
        ...ACTIONS,
        ...DISGUISE_ACTIONS,
        openLedger: onOpenLedger,
        ...GEAR_TAB_ACTIONS,
        ...monsterSets.sheet.actions({ roll: rollAction(FullMonsterSheet.#onRoll, rollHasBoard), pinRoll: FullMonsterSheet.#onPinRoll }),
        itemUse: rollAction(FullMonsterSheet.#onItemUse),
        rollAttack: rollAction(FullMonsterSheet.#onRollAttack),
        reachStripSave: rollAction((event, target) => pressStripSave(target, event)),
        itemRunPress: rollAction((event, target) => pressItemRun(target, event), pressHasBoard),
        itemRunCard: (_event, target) => openItemRunCard(target),
        hpCell: FullMonsterSheet.#onHpCell,
        moveMenu: FullMonsterSheet.#onMoveMenu,
        escapeMenu: FullMonsterSheet.#onEscapeMenu,
        freeMenu: freeMenuAction,
        senseMenu: FullMonsterSheet.#onSenseMenu,
        groupSelect: FullMonsterSheet.#onGroupSelect,
        employer: FullMonsterSheet.#onEmployer,
        ...henchmenSets.pay.actions({
          serviceThrow: FullMonsterSheet.#onServiceThrow,
          serviceObedience: FullMonsterSheet.#onServiceObedience,
          servicePay: FullMonsterSheet.#onServicePay,
        }),
        serviceEmployer: FullMonsterSheet.#onEmployer,
        toggleCompensated: FullMonsterSheet.#onToggleCompensated,
        ...BOARD_ACTIONS,
        changeArt: FullMonsterSheet.#onChangeArt,
        editTags: FullMonsterSheet.#onEditTags,
        ...monsterSets.experience.actions({ workOutXp: rollAction(FullMonsterSheet.#onWorkOutXp) }),
        workOutBody: rollAction(FullMonsterSheet.#onWorkOutBody),
        workOutFigures: rollAction(FullMonsterSheet.#onWorkOutFigures),
        gainDie: rollAction(FullMonsterSheet.#onGainDie),
        tameOrTrain: rollAction(FullMonsterSheet.#onTameOrTrain),
        takeInHand: rollAction(FullMonsterSheet.#onTakeInHand),
        makeEncounter: FullMonsterSheet.#onMakeEncounter,
        organisation: FullMonsterSheet.#onOrganisation,
      },
    };

    /** Actions a read-only seat keeps: the frame's, the rolls and the menus, and what only opens or shows. */
    static VIEW_ACTIONS = new Set([...FRAME_VIEW_ACTIONS, ...DISGUISE_VIEW_ACTIONS, ...GEAR_TAB_VIEW_ACTIONS, "roll", "boardCell", "showPortraitArtwork", "moveMenu", "escapeMenu", "senseMenu", "groupSelect", "employer", "serviceEmployer", "itemShow", "toggleSummary", "dealTreasure", "organisation"]);

    /** The title band, then the art row, the tab strip and one part for each tab: siblings in the window content. */
    static PARTS = {
      band: { template: `modules/${MODULE_ID}/templates/lib/frame/band.hbs` },
      art: { template: `modules/${MODULE_ID}/templates/character-sheet/art.hbs` },
      nav: { template: `modules/${MODULE_ID}/templates/character-sheet/nav.hbs` },
      // no-scroll: a part's classes, not a window's; the pane scrolls at its own root.
      ...Object.fromEntries(TAB_LIST.map((tab) => [tab.id, { template: `${T}/part-tab.hbs`, classes: ["tab", "acks-tab-panel", "acks-extras-frame__panel"], scrollable: [""], ...(tab.id === "effects" ? { templates: ["systems/acks/templates/items/v2/common/item-active-effects.hbs"] } : {}) }])),
    };

    /** The part the "In reach of" strip and the Free chip stand on. */
    static REACH_PART = "attacks";

    /** The tabs' groups down the side (lib/tab-groups.mjs). */
    static TAB_GROUPS = [
      { id: "statblock", icon: "fa-person acks-extras-gi--person", label: "ACKS-LIB.tabGroup.statblock", tabs: ["statblock", "field", "abilities", "effects"] },
      { id: "combat", icon: "fa-shield-halved", label: "ACKS-LIB.tabGroup.combat", tabs: ["attacks", "immunities", "resistances", "susceptibilities", "spells"] },
      { id: "gear", icon: "fa-backpack acks-extras-gi--knapsack", label: "ACKS-LIB.tabGroup.gear", tabs: ["inventory", "spoils", "treasure"] },
      { id: "lore", icon: "fa-leaf", label: "ACKS-LIB.tabGroup.lore", tabs: ["ecology", "variants", "lifecycle", "description", "disguise"] },
      { id: "service", icon: "fa-handshake", label: "ACKS-LIB.tabGroup.service", tabs: ["henchman", "training", "trainable", "economy", "animal"] },
      { id: "make", icon: "fa-hammer", label: "ACKS-LIB.tabGroup.make", tabs: ["classification", "attributes", "rating", "saves", "figures", "senses", "casting"] },
    ];

    static TABS = { primary: { tabs: [...TAB_LIST], initial: "statblock" } };

    tabGroups = { primary: "statblock" };

    /** The places and piles the Inventory tab lists, redrawn when one changes or the creature moves to or from a pile. */
    _watchList() {
      return gearWatchList(this);
    }

    /** The frame's pass first, then the wiring of each inventory row's "Swigs left" box and of the Inventory tab's drop zones and weapon-set selects. */
    async _onRender(context, options) {
      await super._onRender(context, options);
      this._renderSteps([
        ["runRows", () => bindItemRunRows(this.element)],
        ["gearTab", () => { bindGearTab(this); }],
        ["variants", () => { bindVariants(this); }],
        ["disguise", () => bindDisguiseSection(this)],
      ]);
    }

    /** Sheet-local state that survives the re-render every form change causes. */
    #ui = { moveRow: 0 };

    /** The frame's work every table-reading part shares, built once for a render (`_rulesShared`). */
    #shared = new RenderMemo();

    /** The class documents the Classification tab's save rows are read from. */
    #classDocs = loadable("classes", () => classDocuments());

    /**
     * The `system.animal` subtree, or null on a plain monster; gates the
     * Animal tab.
     */
    get #animalData() {
      return this.actor.type === ANIMAL_SUBTYPE ? (this.actor.system.animal ?? null) : null;
    }

    /**
     * The tab strip for this actor: no Animal tab without the subtree, no
     * Disguise tab for a seat that may not change the actor, no Spells tab while the system's spellcasting is off (the base drops it),
     * and the active tab resolved onto one that exists.
     */
    _prepareTabs(group) {
      const tabs = super._prepareTabs(group);
      if (group !== "primary") return tabs;
      if (!this.#animalData) delete tabs.animal;
      if (!this.actor.isOwner) delete tabs.disguise;
      const keys = Object.keys(tabs);
      if (keys.length && !tabs[this.tabGroups.primary]) {
        this.tabGroups.primary = keys[0];
        for (const t of Object.values(tabs)) {
          t.active = t.id === keys[0];
          t.cssClass = t.active ? "active" : "";
        }
      }
      return tabs;
    }

    /* -------------------------------------------- */
    /*  Context                                      */
    /* -------------------------------------------- */

    /**
     * What each part waits on that is not a table: the Classification tab waits on the class documents. The tables a part reads are found by the render.
     * @override
     */
    _ruleParts() {
      return { classification: [this.#classDocs] };
    }

    /** @override */
    async _prepareContext(options) {
      // What the band, the strip and the stored tabs draw is read from the actor here; every table a part reads is read in `_prepareRulesPart`, once its waits have settled.
      const stored = /** @type {PartContext} */ (await super._prepareContext(options));
      const extras = /** @type {ExtrasRead} */ (MonsterExtras.fromActor(this.actor));
      stored.extras = extras;
      stored.enrichedDesc = await this.#enrichedProse(extras);
      Object.assign(stored, this.#storedFields(stored, extras));
      // The base prepares the effects list only for its own effects PART; the
      // Effects tab includes that template, so the list is prepared here for the strip's count.
      const context = /** @type {PartContext} */ (typeof this._prepareEffectsContext === "function" ? await this._prepareEffectsContext(stored) : stored);
      return Object.assign(context, this.#frameFields(context, extras));
    }

    /**
     * The entry-prose fields enriched the way core enriches biography: the raw value
     * still drives editing, the enriched HTML is the display. `relativeTo` resolves
     * relative UUID links; secrets are read by the Judge only, as the system's own sheets read them.
     * @param {ExtrasRead} extras
     * @returns {Promise<Record<string, string>>}
     */
    async #enrichedProse(extras) {
      const TE = foundry.applications.ux.TextEditor.implementation;
      const desc = extras.description ?? {};
      const entries = await Promise.all(
        ["appearance", "combat", "ecology", "encounterText", "lore", "notes"].map(async (k) => [k, await TE.enrichHTML(desc[k] ?? "", { relativeTo: this.actor, secrets: seesSecrets() })]),
      );
      return Object.fromEntries(entries);
    }

    /**
     * What the tabs draw from the actor alone: the spoils and weapon counts, the choice maps and bounds, the Deal button, the stored selections and the flag path.
     * @param {PartContext} context
     * @param {ExtrasRead} extras
     */
    #storedFields(context, extras) {
      const actor = this.actor;
      // Flagged spoils live on their own tab (a monster can carry gear AND drop parts); what it carries is the Inventory tab's, which lists its goods and not its body or spoils.
      const items = context.owned?.items ?? [];
      // The Deal button beside the Treasure type field: drawn to a seat that may create Cards (the pot it opens), and idle while the sheet states no letter.
      const dealOff = !letterOf(actor.system.details.treasure.type);
      return {
        spoilItems: items.filter((i) => i.getFlag(MODULE_ID, "spoil")),
        // The Attacks tab's weapon rows take the same count view: a stack of several weapons prints `×N` beside its name.
        weaponCounts: Object.fromEntries((context.owned?.weapons ?? []).map((i) => [i._id, countView(i)])),
        choices: choices(),
        xpAward: { path: xpValuePath(actor), value: xpValueOf(actor) },
        // The Henchman tab's loyalty input holds the range this actor's own field does.
        loyaltyBounds: loyaltyBounds(actor.type),
        canDealTreasure: game.user.can("CARDS_CREATE"),
        dealTreasureOff: dealOff,
        dealTreasureTip: localize(dealOff ? "ACKS-TREASURE.monster.dealNone" : "ACKS-TREASURE.monster.dealTip"),
        scores: CFG.ABILITY_SCORES,
        ages: CFG.AGE_CATEGORIES,
        x: `flags.${MODULE_ID}.${FLAG_EXTRAS}`,
        variants: variantsView(extras.variants, this.isEditable),
        selected: selectedOf(extras),
        // The page the creature's own entry cites: the pointer a susceptibility's
        // figures carry as their tooltip, read or blank (`ui-tooltips.md`).
        susCite: itemCite(actor),
      };
    }

    /**
     * What the frame draws: the fold, the tab strip, the band, the rails' tools and the escape rows of each held condition with a way out.
     * @param {PartContext} context
     * @param {ExtrasRead} extras
     */
    #frameFields(context, extras) {
      const actor = this.actor;
      const editable = this.isEditable;
      const folded = this.folded;
      return {
        editable,
        folded,
        // Each held condition with a way out, above the system's effects list: one Escape button per cause, for its owner.
        escapeRows: actor.isOwner ? escapeEntries(actor).map((entry) => ({ id: entry.id, title: entry.title, line: holderLine(actor, entry), tip: game.i18n.format("ACKS-EQUIPMENT.escape.buttonTip", { condition: entry.title }) })) : [],
        frame: { tabs: this.#frameTabs(context), folded },
        disguise: disguiseSection(this),
        band: this.#bandContext(extras, editable, folded),
        foldTitle: folded ? frameLoc("fold.open") : frameLoc("fold.close"),
        tabsLabel: loc("frame.tabsLabel"),
      };
    }

    /**
     * The title band from the actor alone: the body form's glyph (the stored key, never the table's label), and the Hit Dice rating.
     * @param {ExtrasRead} extras
     * @param {boolean} editable
     * @param {boolean} folded
     */
    #bandContext(extras, editable, folded) {
      const actor = this.actor;
      const sys = actor.system;
      const hdText = hdRating(extras.hd) ?? (sys.hp.hd ? String(sys.hp.hd) : null);
      return {
        glyph: {
          icon: bodyFormIcon(extras.bodyForm),
          action: "goTab",
          attrs: attr({ tab: "classification" }),
          title: loc("frame.glyphTitle", { form: loc("field.bodyForm") }),
        },
        rank: hdText ? loc("frame.hd", { hd: hdText }) : "",
        rankTitle: loc("frame.hdTitle"),
        ...bandIdentity(actor, editable),
        folded,
        chips: [],
      };
    }

    /**
     * The snapshot, the Statblock and the body form every table-reading part of one render draws from.
     * @param {PartContext} context
     * @returns {MonsterShared}
     */
    #buildShared(context) {
      const actor = this.actor;
      const extras = context.extras;
      const bodyForm = bodyFormView(extras.bodyForm ?? "", loc);
      const saveKeys = Object.fromEntries(SAVE_KEYS.map((k) => [k, k]));
      const snap = this.#snapshot(extras, context, saveKeys, computeEncumbrance(actor));
      const statblock = statblockColumns(snap, loc);
      // A figure the import's picture read left unread draws blank while the actor still holds core's value.
      // The stored value is the one asked: an effect that moves the prepared figure (a worn item's bonus to AC or a save) does not make it read.
      blankUnreadRows(statblock.columns, blankedFigures(extras.derived?.unread, (p) => foundry.utils.getProperty(actor._source, p)), saveKeys);
      return { extras, bodyForm, snap, statblock, saveKeys };
    }

    /**
     * The shared frame of this render, built once for all the parts that read it.
     * @param {PartContext} context
     * @returns {MonsterShared}
     */
    #sharedFrame(context) {
      return this._rulesShared(this.#shared, () => this.#buildShared(context));
    }

    /**
     * Whether a failed load is among the waits of `partId`.
     * @param {string} partId
     * @param {PartContext} context
     */
    #failed(partId, context) {
      const waits = this._ruleParts()[partId] ?? [];
      return (context.rulesUnloaded ?? []).some((entry) => waits.includes(entry.set));
    }

    /**
     * Build one part once its waits have settled; a part whose load failed says so where its content would be.
     * @override
     * @param {string} partId
     * @param {PartContext} ctx
     */
    _prepareRulesPart(partId, ctx) {
      const tab = ctx.tabs?.[partId];
      const shown = !this.folded && Boolean(tab);
      const panel = { active: shown && Boolean(tab?.active), shown };
      Object.assign(ctx, { partNotImported: "", tabKey: partId, tabPanel: panel });
      if (partId === "band") return Promise.resolve(ctx);
      if (this.#failed(partId, ctx)) {
        return Promise.resolve(Object.assign(ctx, { partNotImported: ctx.rulesNotImported, tabPanel: { ...panel, shown: panel.shown || TAB_LIST.every((t) => t.id !== partId) } }));
      }
      return Promise.resolve(this.#builtPart(partId, ctx, shown));
    }

    /**
     * One settled part: the art row and the folded pins from the shared frame, a shown tab from its own reads.
     * @param {string} partId
     * @param {PartContext} ctx
     * @param {boolean} shown
     */
    #builtPart(partId, ctx, shown) {
      if (partId === "art") return this.#artPart(ctx, this.#sharedFrame(ctx));
      if (partId === "nav") return Object.assign(ctx, this.folded ? { pins: this.#pinBar(this.#sharedFrame(ctx).statblock.columns) } : {});
      return shown ? this.#tabPart(partId, ctx) : ctx;
    }

    /**
     * One shown tab's body.
     * @param {string} partId
     * @param {PartContext} ctx
     */
    #tabPart(partId, ctx) {
      const actor = this.actor;
      if (MAKE_PAGES.has(partId)) return Object.assign(ctx, this.#classificationPart(ctx));
      if (Object.hasOwn(DEFENSE_BOXES, partId)) return Object.assign(ctx, { defense: defenseOf(ctx.extras, partId) });
      switch (partId) {
        case "statblock":
        case "field":
          return Object.assign(ctx, { statblock: { columns: statblockPage(this.#sharedFrame(ctx).statblock.columns, partId === "field"), intro: loc(`statblock.${partId === "field" ? "fieldIntro" : "intro"}`) } });
        case "animal": {
          const animal = this.#animalData;
          return Object.assign(ctx, {
            animal: animal
              ? { species: animal.species ?? "", cost: animal.cost ?? "", training: animal.training ?? "", mountable: Boolean(animal.mountable), trainingView: trainingView(animal.training, animalLoc, loc("field.animalTraining")), imported: Boolean(actor.flags[MODULE_ID]?.cookbook) }
              : null,
          });
        }
        case "inventory": {
          const gear = buildEquipmentTab(actor, { openPiles: openPilesOf(this) });
          notePileReach(this);
          return Object.assign(ctx, { gear });
        }
        case "training":
        case "trainable":
          return Object.assign(ctx, { taming: trainingPanel(actor) });
        case "attacks":
          return Object.assign(ctx, { reachStrip: reachStripFor(actor), freeChip: freeChip(actor) });
        case "description":
          return Object.assign(ctx, { about: this.#aboutContext(ctx) });
        case "henchman":
          return Object.assign(ctx, { service: buildServicePanel(actor, { pins: sheetFlag(actor).pins ?? [] }) });
        default:
          return ctx;
      }
    }

    /**
     * What the pages of the Make group read: the body form, the placeholder of a blank attribute and the save rows.
     * @param {PartContext} context
     */
    #classificationPart(context) {
      const extras = context.extras;
      const saveKeys = Object.fromEntries(SAVE_KEYS.map((k) => [k, k]));
      // Pre-localized save rows; each logical save is the system's own key.
      // The inputs show the STORED targets (a submit writes them back), as the
      // row Saves As resolves to fills them: see `save-progressions.mjs`.
      const saveAs = extras.saveAs ?? {};
      const saveRow = monsterSaveRow(saveAs);
      const saveCite = saveRow ? monsterSaveCite(saveAs.class) : null;
      const saveFrom = saveRow
        ? loc("hint.saveFrom", { class: labelOf(CFG.SAVE_CLASSES, saveAs.class), level: saveAs.level, page: saveCite ? ` · ${saveCite}` : "" })
        : "";
      const targets = saveTargetView({ held: storedSaves(this.actor), initials: saveInitials(this.actor), row: saveRow });
      const saveRows = SAVE_KEYS.map((logical) => {
        const key = saveKeys[logical];
        const t = targets[key];
        const tip = !saveRow ? "" : t.overridden ? loc("hint.saveHand", { value: t.rowValue, from: saveFrom }) : t.blank ? loc("hint.saveFill", { value: t.rowValue, from: saveFrom }) : saveFrom;
        return {
          key,
          value: t.value,
          overridden: t.overridden,
          canReset: t.overridden && this.isEditable,
          tip: game.i18n.localize(`ACKS.saves.${key}.long`),
          inputTip: tip,
          resetTip: loc("hint.saveReset", { value: t.rowValue }),
          label: game.i18n.localize(`ACKS.saves.${key}.long`),
        };
      });
      return {
        bodyForm: bodyFormView(extras.bodyForm ?? "", loc),
        // The placeholder of a blank attribute: the imported default, or nothing.
        defaultScore: defaultScore() ?? "",
        saveRows,
        diceMark: diceMark(this.actor),
        // A class named with no imported row for its level: the page that prints the tables, nothing in place of a figure.
        noSaveProgression: Boolean(saveAs.class) && !saveRow,
      };
    }

    /**
     * The art row: the rails around the portrait.
     * @param {PartContext} ctx
     * @param {MonsterShared} shared
     */
    #artPart(ctx, { snap }) {
      return Object.assign(ctx, {
        cells: this.#railCells(snap),
        art: { img: this.actor.img, alt: this.actor.name, showTitle: loc("frame.tools.showArt") },
        ...(this.folded ? {} : boardContext(this.actor, {})),
      });
    }

    /** @override */
    _sheetControls() {
      return TOOLS.map(({ key, action = key, icon, judge = false }) => ({ icon, action, label: loc(`frame.tools.${key}`), visible: () => this.isEditable && (!judge || game.user.isGM) }));
    }

    /**
     * The page a cell of the board is about, opened.
     * @param {import("../character-sheet/board.mjs").BoardCell} cell
     */
    _openBoardCell(cell) {
      const list = ["slot", "points", "rung", "stored"].includes(cell.kind);
      const own = cell.kind === "power" ? "abilities" : "inventory";
      this.changeTab(list ? "spells" : own, "primary");
      return true;
    }

    /**
     * What the creature is, at the head of the Description tab: the line, its appearance and the tags (`lib/frame/about.hbs`).
     * @param {PartContext} ctx
     */
    #aboutContext(ctx) {
      const { bodyForm, snap } = this.#sharedFrame(ctx);
      const alignment = this.actor.system.details.alignment;
      return {
        overline: [...snap.typeLabels, snap.sizeLabel, bodyForm.label, alignment].filter(Boolean).join(" · "),
        prose: ctx.enrichedDesc["appearance"],
        proseSource: String(ctx.extras.description?.appearance ?? ""),
        proseField: `${ctx.x}.description.appearance`,
        tags: [
          alignment ? String(alignment) : null,
          snap.sizeLabel ? loc("frame.art.size", { size: snap.sizeLabel }) : null,
          snap.lairChance != null ? loc("frame.art.lair", { n: num(snap.lairChance) }) : null,
          snap.treasure.type ? loc("frame.art.treasure", { type: snap.treasure.type }) : null,
          snap.intelligenceLabel,
          snap.savesAs ? loc("frame.art.savesAs", snap.savesAs) : null,
        ].filter(Boolean),
      };
    }

    /**
     * A tab part carries its tab's identity whichever template drew it, the outline included, so the tab strip finds and switches it.
     * @override
     * @param {string} partId
     * @param {HTMLElement} element
     * @param {object} options
     */
    _attachPartListeners(partId, element, options) {
      super._attachPartListeners(partId, element, options);
      if (TAB_LIST.every((t) => t.id !== partId)) return;
      element.dataset["group"] = "primary";
      element.dataset["tab"] = partId;
      element.classList.toggle("active", !this.folded && !element.hidden && partId === this.tabGroups.primary);
    }

    /** The tab strip as the frame partial draws it, with the counts the lists carry. */
    #frameTabs(context) {
      const actor = this.actor;
      const counts = {
        attacks: context.owned?.weapons?.length ?? 0,
        abilities: context.abilities?.length ?? 0,
        inventory: actor.items.filter((item) => isListed(actor, item)).length,
        spoils: context.spoilItems?.length ?? 0,
        effects: Object.values(context.effects ?? {}).reduce((n, c) => n + (c?.effects?.length ?? 0), 0),
      };
      const record = /** @type {{special?: {pendingCalamity?: boolean}} | undefined} */ (actor.getFlag(MODULE_ID, FLAG_RECORD));
      const owed = inService(actor) && Boolean(record?.special?.pendingCalamity);
      return Object.values(context.tabs ?? {}).map((t) => ({
        key: t.id,
        label: localize(t.label),
        active: Boolean(t.active),
        cssClass: t.active ? "active" : "",
        n: counts[t.id] || 0,
        p: t.id === "henchman" && owed ? 1 : 0,
        pTitle: loc("frame.inServicePending"),
      }));
    }

    /**
     * What the frame reads off the actor, in one plain object the pure model
     * takes: the throws and their targets, the attack routines, the readings,
     * the load, the defences and the spell slots.
     */
    #snapshot(extras, context, saveKeys, enc) {
      const actor = this.actor;
      const sys = actor.system ?? {};
      const sec = extras.secondary ?? {};
      const flagsOf = (item) => item.flags?.[MODULE_ID] ?? {};
      const side = (key, core) => {
        const s = extras.encounter?.[key] ?? {};
        return { wandering: countText(s.wandering) || core || "", lair: countText(s.lair), formula: core || "" };
      };
      const def = extras.defenses ?? {};
      const band = (b, silverFlawToo) => [
        ...Array.from(b?.damage ?? []).map((k) => labelOf(CFG.DAMAGE_TYPES, k)),
        ...(b?.mundane ? [loc("field.mundane")] : []),
        ...(b?.extraordinary ? [loc("field.extraordinary")] : []),
        ...(silverFlawToo ? defenceMarks(b) : []),
        ...Array.from(b?.effects ?? []).map((k) => labelOf(CFG.EFFECT_KEYS, k)),
        ...Array.from(b?.conditions ?? []).map((k) => labelOf(CFG.CONDITION_KEYS, k)),
      ];
      const slots = Object.entries(sys.spells ?? {})
        .filter(([k, v]) => /^\d+$/.test(k) && v && num(v.max) > 0)
        .map(([k, v]) => ({ level: k, used: num(context.slots?.used?.[k] ?? v.value), max: num(v.max) }));
      const retainer = sys.retainer ?? {};
      const serving = inService(actor);
      const manager = serving ? game.actors?.get(retainer.managerid) ?? null : null;
      const saveAs = extras.saveAs ?? {};
      return {
        pins: sheetFlag(actor).pins ?? [],
        saves: Object.fromEntries(SAVE_KEYS.map((k) => [k, sys.saves?.[saveKeys[k]]?.value])),
        saveLabels: Object.fromEntries(SAVE_KEYS.map((k) => [k, game.i18n.localize(`ACKS.saves.${k}.long`)])),
        saveKeys,
        savesAs: saveAs.class
          ? { cls: labelOf(CFG.SAVE_CLASSES, saveAs.class), level: saveAs.levelMax != null && saveAs.levelMax !== saveAs.level ? `${num(saveAs.level)}–${num(saveAs.levelMax)}` : `${num(saveAs.level)}` }
          : null,
        morale: sys.details?.morale,
        // Null for a creature that serves nobody; "" for a hireling whose Loyalty field is empty, which keeps its row with no figure.
        loyalty: serving ? (numOrNull(retainer.loyalty) ?? "") : null,
        initiative: sys.initiative?.mod ?? sys.initiative?.value,
        surpriseOthers: sys.surprise?.surpriseothers,
        entryCite: itemCite(this.actor),
        surpriseAvoid: sys.surprise?.avoidsurprise,
        encounter: { dungeon: side("dungeon", sys.details?.appearing?.d), wilderness: side("wilderness", sys.details?.appearing?.w) },
        lairChance: extras.encounter?.lairChance,
        treasure: treasureFacts(sys, game.user.can("CARDS_CREATE")),
        noncombatant: isNoncombatant(actor),
        saveLevel: saveAs.level,
        derived: extras.derived ?? {},
        kit: extras.kit ?? null,
        dice: (() => {
          const k = importedKits();
          return { rows: k.dice, cite: k.diceCite };
        })(),
        attackThrow: sys.attack?.throw,
        damageMod: Number(sys.damage?.mod?.melee) || 0,
        attackMod: Number(sys.attack?.mod?.melee) || 0,
        attacks: (context.owned?.weapons ?? []).map((w) => attackRowOf(w, (key) => labelOf(CFG.DAMAGE_TYPES, key))),
        hp: { value: sys.hp?.value, max: sys.hp?.max, formula: sys.hp?.hd ?? "" },
        hdText: hdRating(extras.hd) ?? (sys.hp?.hd ? String(sys.hp.hd) : null),
        abilities: (context.abilities ?? []).map((a) => ({
          id: a.id,
          name: a.name,
          rollable: Boolean(a.system?.roll),
          target: a.system?.rollTarget ?? null,
          line: [
            flagsOf(a).abilityCategory ? String(flagsOf(a).abilityCategory) : "",
            flagsOf(a).usage ? printedFrequencyText(flagsOf(a).usage, flagsOf(a).usageText) || localize(CFG.USAGE?.[flagsOf(a).usage]?.label ?? "") : "",
          ]
            .filter(Boolean)
            .join(" · "),
        })),
        speeds: (extras.speeds ?? []).map((s) => ({ type: s.type, label: labelOf(CFG.MOVEMENT_TYPES, s.type), combat: s.combat, run: s.run, hover: Boolean(s.hover) })),
        vision: Array.from(extras.vision ?? []).map((k) => ({ key: k, label: labelOf(CFG.VISION_TYPES, k) })),
        lightlessRange: extras.lightlessRange,
        otherSenses: (extras.otherSenses ?? []).map((s) => ({ label: labelOf(CFG.SENSE_TYPES, s.type), range: s.range, note: s.note ?? "" })),
        // A rider with no known weight is left out of the snapshot: its row prints a figure.
        load: { stone: enc.stone, normal: enc.normal, max: enc.max, maxMultiple: enc.maxMultiple, rider: enc.rider?.stone == null ? null : enc.rider },
        defenses: { immune: band(def.immunities, true), resist: band(def.resistances, true), susceptible: band(def.susceptibilities, false) },
        spells: { enabled: Boolean(sys.spells?.enabled), casterClass: extras.spellcasting?.class ?? "", casterLevel: extras.spellcasting?.level, slots },
        typeLabels: Array.from(extras.types ?? []).map((k) => labelOf(CFG.MONSTER_TYPES, k)),
        sizeLabel: labelOf(CFG.SIZES, extras.size),
        intelligenceLabel: labelOf(CFG.INTELLIGENCE, sec.intelligence),
        ac: sys.ac?.value,
        employer: manager ? { id: manager.id, name: manager.name } : null,
        group: this.#groupOnScene(),
      };
    }

    /** The tokens of this actor on the current scene. */
    #groupOnScene() {
      const scene = canvas?.scene ?? game.scenes?.current ?? null;
      const tokens = scene ? scene.tokens.filter((t) => t.actorId === this.actor.id) : [];
      return { scene, tokens, n: tokens.length };
    }

    /**
     * The two rails as uniform cell objects for the cell partial. The pure
     * model decided the reading; this decides the glyph and the action.
     */
    #railCells(snap) {
      const saves = saveCells({ saves: snap.saves });
      const left = [
        ...saves.map((c) => ({
          key: `save-${c.key}`,
          action: "roll",
          attrs: attr({ roll: `save:${c.key}` }),
          cls: "",
          title: loc("frame.rail.save", { name: snap.saveLabels[c.key], target: c.target }),
          icon: c.icon,
          big: true,
        })),
        { key: "reaction", action: "roll", attrs: attr({ roll: "reaction" }), cls: "is-btn", icon: "fa-solid fa-comments", title: loc("frame.rail.reaction") },
      ];
      const hp = hpCell(snap.hp);
      const owner = this.actor.isOwner;
      const move = moveReading(snap.speeds, this.#ui.moveRow);
      const senses = sensesReading({ vision: snap.vision.map((v) => v.key), lightlessRange: snap.lightlessRange, otherSenses: snap.otherSenses });
      const group = snap.group;
      const attackThrow = attackReading(snap, loc);
      const right = [
        {
          key: "hp",
          action: owner ? "hpCell" : "goTab",
          attrs: owner ? "" : attr({ tab: "figures" }),
          cls: hp.zero ? "is-bad" : hp.on ? "is-on" : "",
          fill: hp.pct,
          title: hp.zero ? loc("frame.rail.hpZero") : loc(owner ? "frame.rail.hp" : "frame.rail.hpTab", { value: num(snap.hp.value), max: num(snap.hp.max) }),
          inside: { icon: "fa-solid fa-heart", n: hp.n },
        },
        { key: "ac", cls: "", title: derivationTips(snap, loc).acTip || loc("frame.rail.ac", { n: num(snap.ac) }), inside: { icon: "fa-solid fa-shield", n: num(snap.ac) } },
        {
          key: "move",
          action: "moveMenu",
          cls: move.pad ? "is-pad" : "",
          title: move.row ? loc("frame.rail.move", { mode: move.row.label, value: move.sub }) : loc("frame.rail.moveNone"),
          icon: "fa-solid fa-map",
          sub: move.sub,
          disabled: move.pad,
        },
        {
          key: "attack",
          action: "rollAttack",
          cls: attackThrow.cell ? "is-hi" : "is-pad",
          title: attackThrow.title,
          disabled: !attackThrow.cell,
          icon: "fa-solid fa-hand-fist",
          sub: attackThrow.cell,
        },
        {
          key: "senses",
          action: "senseMenu",
          cls: senses.pad ? "is-pad" : "",
          title: senses.any
            ? loc("frame.rail.senses", { what: [...snap.vision.map((v) => v.label), ...snap.otherSenses.map((s) => s.label)].join(", ") })
            : loc("frame.rail.sensesNone"),
          icon: "fa-solid fa-eye",
          sub: senses.sub,
          disabled: senses.pad,
        },
        snap.employer
          ? { key: "group", action: "employer", cls: "is-btn", icon: "fa-solid fa-handshake", title: loc("frame.rail.employer", { name: snap.employer.name }) }
          : {
              key: "group",
              action: "groupSelect",
              cls: group.n ? "is-btn" : "is-pad",
              icon: "fa-solid fa-people-group",
              sub: group.n ? `×${group.n}` : "",
              title: group.n ? loc("frame.rail.group", { n: group.n }) : loc("frame.rail.groupNone"),
              disabled: !group.n,
            },
      ];
      return { left, right };
    }

    /** The folded bar: the starred rows, in the order they were starred. */
    #pinBar(columns) {
      const rows = rollRows(columns).filter((r) => r.pinned);
      return {
        rolls: rows.map((r) => ({ id: r.id, label: r.label, value: r.value, eq: false, post: Boolean(r.post), title: r.post ? frameLoc("post") : r.value || r.line })),
        timers: [],
        resources: [],
        any: rows.length > 0,
        emptyLabel: frameLoc("fold.noPins"),
      };
    }

    /* -------------------------------------------- */
    /*  Rolls                                        */
    /* -------------------------------------------- */

    /** Make the throw a Statblock row names. */
    async #rollById(id, event) {
      const actor = this.actor;
      const [kind, a] = String(id).split(":", 2);
      const sys = actor.system ?? {};
      const skipDialog = skipDialogFor(event);
      switch (kind) {
        case "save": {
          if (sys.saves?.[a]?.value == null) {
            notifyGuidance("warn", game.i18n.format("ACKS-MONSTERS.notify.noSave", { save: a }));
            return false;
          }
          return pressSave(actor, a, event);
        }
        case "reaction":
          await actor.rollReaction({ event });
          return true;
        case "morale":
          await actor.rollMorale({ event });
          return true;
        case "loyalty":
          await actor.rollLoyalty({ event, press: true });
          return true;
        case "init":
          return pressInitiative(actor, "1d6 + @initiative.mod", event);
        case "surprise":
          return pressSurprise(actor, a, event);
        case "enc": {
          // Core's roll hands the formula to `Roll`, which throws on a blank one.
          if (!sys.details?.appearing?.[a === "wilderness" ? "w" : "d"]) return false;
          return pressAppearing(actor, a === "wilderness" ? "wilderness" : "dungeon", loc(`statblock.row.${a === "wilderness" ? "wilderness" : "dungeon"}`), event);
        }
        case "lair": {
          const chance = lairChanceOf(actor);
          if (chance == null) return false;
          await pressFormula(actor, { id: "lair", title: loc("statblock.row.lair"), formula: "1d100", target: num(chance), flavor: (n) => loc("statblock.row.lairFlavor", { n }), event });
          return true;
        }
        case "treasure": {
          const uuid = linkUuid(sys.details?.treasure?.table);
          if (!uuid && dealsByType(sys)) {
            await ACTIONS.dealTreasure.call(this);
            return true;
          }
          const table = uuid ? await fromUuid(uuid) : null;
          if (!table?.draw) return false;
          await table.draw();
          return true;
        }
        case "hp":
        case "hd": {
          if (kind === "hp") await this.submit();
          return pressHitDice(actor, { keep: kind === "hp", event });
        }
        case "wpn": {
          // A weapon row of the Inventory tab: the item's own roll key is the whole remainder of the id.
          const key = String(id).split(":").slice(2).join(":");
          if (key.startsWith("atk:") && numOrNull(sys.attack?.throw) == null) {
            notifyGuidance("warn", game.i18n.localize("ACKS-MONSTERS.notify.noAttackThrow"));
            return false;
          }
          const item = actor.items.get(a);
          return item ? itemRollById(item, key, { event }) : false;
        }
        case "atk":
        case "abl": {
          // Core builds an attack's target from the actor's own throw, so an
          // attack with none to build it from is refused, as a missing save is.
          if (kind === "atk" && numOrNull(sys.attack?.throw) == null) {
            notifyGuidance("warn", game.i18n.localize("ACKS-MONSTERS.notify.noAttackThrow"));
            return false;
          }
          const item = actor.items.get(a);
          if (!item) return false;
          if (kind === "atk" && asksBoard(event)) return pressWeapon(actor, item, event);
          await item.use({ skipDialog, event });
          return true;
        }
        case "post": {
          const item = actor.items.get(a);
          if (!item) return false;
          if (typeof item.showChatCard === "function") await item.showChatCard();
          else await item.use({ skipDialog: true });
          return true;
        }
        default:
          notifyGuidance("warn", frameLoc("rollUnknown"));
          return false;
      }
    }

    /* -------------------------------------------- */
    /*  Actions                                      */
    /* -------------------------------------------- */

    /**
     * The system's `itemUse` (an item's icon on the Spells, Attacks and
     * inventory lists), kept as it does it: the item's `use`, the skip key read
     * off the click. A right click opens the board of a spell or of an ability that
     * forces a save, and a spell's press also shows the busy mark while its cast
     * window is not yet open (`lib/busy-mark.mjs`).
     */
    static #onItemUse(event, target) {
      const id = target.closest(".item")?.dataset?.itemId;
      const item = id ? this.actor.items.get(id) : null;
      if (typeof item?.use !== "function") return;
      const options = { skipDialog: skipDialogFor(event) };
      if (item.type === "spell") void useWithBusy(item, target, { ...options, event }, { board: asksBoard(event) });
      // No other item on these lists has a board, so its right click does nothing.
      else if (!useStrike(item, event) && !asksBoard(event)) void item.use(options);
    }

    /** The rail's fist: the creature's attack throw with no weapon, as the system's own control makes it. */
    static #onRollAttack(event, target) {
      void this.actor.makeAttackThrow({ attackType: target.dataset.attack ?? (asksBoard(event) ? "melee" : null), ...boardOptions(event) });
    }

    static async #onRoll(event, target) {
      const id = target.dataset.roll;
      if (!id) return;
      try {
        await this.#rollById(id, event);
      } catch (error) {
        console.error(`${MODULE_ID} | roll ${id} failed`, error);
        notifyFault("error", frameLoc("rollFailed"));
      }
    }

    static async #onPinRoll(event, target) {
      await this._togglePinId(target.dataset.roll);
    }

    /** The heart: the hit-point window, seeded with this creature, for a seat that owns it. */
    static #onHpCell() {
      openHpTool({ actors: [this.actor] });
    }

    /** Every speed row; the pick is the row the rail shows. */
    static #onMoveMenu(event, target) {
      const extras = MonsterExtras.fromActor(this.actor);
      const items = (extras.speeds ?? []).map((s, i) => ({
        key: i,
        icon: "fa-solid fa-map",
        label: labelOf(CFG.MOVEMENT_TYPES, s.type),
        value: [s.combat != null ? feet(s.combat) : "—", s.run != null ? feet(s.run) : "—"].join(" / "),
        on: i === this.#ui.moveRow,
      }));
      if (!items.length) return;
      this._frameMenu(target, items, (pick) => {
        this.#ui.moveRow = pick.key;
        this.render();
      });
    }

    /** The ways out of one held condition with their figures (`escapeMenuOf`, whose entry loads the escape tables), each pressed for this creature. */
    static async #onEscapeMenu(event, target) {
      const items = await escapeMenuOf(this.actor, { effectId: target.dataset.effectId });
      if (!items.length) return;
      this._frameMenu(target, items, (pick) => rollEscapeId(this.actor, pick.id, { event }));
    }

    /** Every sense, read only: the vision kinds, then the other senses with their ranges. */
    static #onSenseMenu(event, target) {
      const extras = MonsterExtras.fromActor(this.actor);
      const items = [
        ...Array.from(extras.vision ?? []).map((k) => ({
          icon: "fa-solid fa-eye",
          label: labelOf(CFG.VISION_TYPES, k),
          value: k === "lightless" && extras.lightlessRange != null ? feet(extras.lightlessRange) : null,
          disabled: true,
        })),
        ...(extras.otherSenses ?? []).map((s) => ({
          icon: "fa-solid fa-ear-listen",
          label: [labelOf(CFG.SENSE_TYPES, s.type), s.note].filter(Boolean).join(" · "),
          value: s.range != null ? feet(s.range) : null,
          disabled: true,
        })),
      ];
      if (!items.length) return;
      this._frameMenu(target, items, () => {});
    }

    /** Select every token of this creature on the scene and pan to the first. */
    static async #onGroupSelect() {
      const { tokens } = this.#groupOnScene();
      const objects = tokens.map((t) => t.object).filter(Boolean);
      if (!objects.length) return;
      objects[0].control({ releaseOthers: true });
      for (const o of objects.slice(1)) o.control({ releaseOthers: false });
      await canvas.animatePan({ x: objects[0].center.x, y: objects[0].center.y });
    }

    /** Open the employer's sheet. */
    static #onEmployer() {
      const id = this.actor.system?.retainer?.managerid;
      const manager = id ? game.actors.get(id) : null;
      manager?.sheet?.render(true);
    }

    /* Service — this monster as a hireling; the engine's own seat checks apply. */

    /** The Judge opens the owed loyalty throw; the engine's roll clears the pending mark. */
    static #onServiceThrow() {
      if (!game.user.isGM) return;
      openLoyaltyRoll(this.actor, { reason: game.i18n.localize("ACKS-HENCHMEN.event.calamity") });
    }

    static #onServiceObedience() {
      if (!game.user.isGM) return;
      openObedienceRoll(this.actor);
    }

    /** Pay wages pays the EMPLOYER's roster: the engine decides which seat may. */
    static async #onServicePay() {
      const employer = getManager(this.actor);
      if (employer) await payWagesFor(employer);
    }

    static async #onToggleCompensated(event, target) {
      const { track, index, compensated } = target.dataset;
      await setPermanentCompensated(this.actor, { track, index: Number(index), compensated: compensated !== "true" });
    }

    static #onChangeArt() {
      const FilePicker = foundry.applications.apps.FilePicker.implementation;
      new FilePicker({ type: "image", current: this.actor.img, callback: (path) => this.actor.update({ img: path }) }).browse();
    }

    /** One press: a group holding this creature, with its sheet open for the Roll. */
    static async #onMakeEncounter() {
      const group = await makeEncounter(this.actor);
      group?.sheet?.render(true);
    }

    /** Open the recipe editor onto this monster's own recipe; the window reads for itself whether this seat may write. */
    static async #onOrganisation() {
      const { openRecipeEditor } = await import("./recipe-editor.mjs");
      await openRecipeEditor(this.actor);
    }

    /**
     * Work out the XP award from the Hit Dice; a right click opens the figures.
     * @this {FullMonsterSheet}
     * @param {Event} event
     */
    static async #onWorkOutXp(event) {
      await pressMonsterXp(this.actor, event);
    }

    /**
     * Work the figures out from its age, attributes and Hit Dice gained; a right click opens them.
     * @this {FullMonsterSheet}
     * @param {Event} event
     */
    static async #onWorkOutFigures(event) {
      await this.submit();
      await pressGrowth(this.actor, event);
    }

    /**
     * Gain a Hit Die for the experience earned; a right click opens its hit points.
     * @this {FullMonsterSheet}
     * @param {Event} event
     */
    static async #onGainDie(event) {
      await this.submit();
      await pressDie(this.actor, event);
    }

    /**
     * Begin the lesson the Training tab names, or write what a finished one taught; a right click opens its figures.
     * @this {FullMonsterSheet}
     * @param {Event} event
     */
    static async #onTameOrTrain(event) {
      await this.submit();
      await pressTraining(this.actor, event);
    }

    /**
     * Throw for a handler who meets the tame creature off the leash; a right click opens the throw.
     * @this {FullMonsterSheet}
     * @param {Event} event
     */
    static async #onTakeInHand(event) {
      await this.submit();
      await pressMeeting(this.actor, event);
    }

    /**
     * Work out what the body is worth; a right click opens what it is worked out from.
     * @this {FullMonsterSheet}
     * @param {Event} event
     */
    static async #onWorkOutBody(event) {
      await pressBody(this.actor, event);
    }

    /**
     * Alignment and the XP award, the two tags the Description tab prints that have no other pen on the sheet.
     * @this {FullMonsterSheet}
     */
    static async #onEditTags() {
      const { actor } = this;
      const { alignment } = actor.system.details;
      const Dialog = foundry.applications.api.DialogV2;
      const options = Object.keys(choices().alignment)
        .map((k) => `<option value="${k}" ${k === alignment ? "selected" : ""}>${foundry.utils.escapeHTML(k)}</option>`)
        .join("");
      const content
        = `<div class="form-group"><label>${game.i18n.localize("ACKS.details.alignment")}</label><div class="form-fields"><select class="acks-input" name="alignment"><option value=""></option>${options}</select></div></div>`
          + `<div class="form-group"><label>${game.i18n.localize("ACKS.details.experience.award")}</label><div class="form-fields"><input class="acks-input" type="number" name="xp" value="${foundry.utils.escapeHTML(String(xpValueOf(actor) ?? ""))}"></div></div>`;
      const result = await Dialog.prompt({
        classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
        window: { title: loc("frame.tags.title") },
        content,
        ok: {
          label: loc("frame.tags.save"),
          callback: (_ev, button) => {
            const f = button.form.elements;
            return { alignment: f.alignment.value, xp: f.xp.valueAsNumber };
          },
        },
      });
      if (!result) return;
      await this.actor.update({
        "system.details.alignment": result.alignment,
        ...(Number.isFinite(result.xp) ? { [xpValuePath(actor)]: result.xp } : {}),
      });
    }

    /**
     * A drop on the Inventory tab is the tab's (`dropOnGearTab`); a seat that
     * does not own the creature is refused, and any other drop is the system's.
     * @override
     */
    async _onDropItem(event, item) {
      if (!this.actor.isOwner) return null;
      const drop = event.target?.closest?.('[data-tab="inventory"]') ? await dropOnGearTab(this, event, item) : null;
      return drop ? drop.result : super._onDropItem(event, item);
    }

    /**
     * A place dropped on the sheet is pinned to the creature, as on a
     * character's; any other actor does nothing, as the system's does.
     * @override
     * @param {DragEvent} _event
     * @param {Actor | null} dropped
     */
    async _onDropActor(_event, dropped) {
      if (dropped) await pinDroppedPlace(this, dropped);
      return null;
    }

    /* -------------------------------------------- */
    /*  Submit                                       */
    /* -------------------------------------------- */

    /**
     * A save target left empty (the five read blank while they are core's
     * untouched row) submits nothing: core's number field takes no blank, and
     * an empty input is not a figure the Judge typed.
     * @override
     */
    _processFormData(event, form, formData) {
      const data = super._processFormData(event, form, formData);
      const saves = data?.system?.saves;
      if (saves && typeof saves === "object") {
        for (const key of SAVE_KEYS) {
          const typed = saves[key]?.value;
          if (typed === null || typed === undefined || typed === "" || Number.isNaN(typed)) delete saves[key];
        }
      }
      return data;
    }

    /**
     * Merge submitted extras over the stored flag (unrendered fields survive;
     * arrays replace), run through the schema (null-safe), and mirror the
     * primary number-appearing formulas into the reused core details.appearing.
     * @override
     */
    _prepareSubmitData(event, form, formData, updateData) {
      const submitData = super._prepareSubmitData(event, form, formData, updateData);
      const path = `flags.${MODULE_ID}.${FLAG_EXTRAS}`;
      const raw = foundry.utils.getProperty(submitData, path);
      if (raw && typeof raw === "object") {
        const stored = foundry.utils.deepClone(this.actor.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {});
        const merged = foundry.utils.mergeObject(stored, raw, { inplace: false, overwrite: true, insertKeys: true });
        let cleaned;
        try {
          cleaned = MonsterExtras.normalize(merged);
        } catch (error) {
          console.error(`${MODULE_ID} | extras normalization failed; saving merged data as-is`, error);
          cleaned = merged;
        }
        foundry.utils.setProperty(submitData, path, cleaned);

        for (const [key, formula] of Object.entries(appearingChanges(stored.encounter, cleaned.encounter))) {
          foundry.utils.setProperty(submitData, `system.details.appearing.${key}`, formula);
        }
        // Only the rating's own change rewrites `system.hp.hd`. See
        // docs/monsters/DECISIONS.md, "The Hit Dice rating writes core's
        // roll formula".
        const formula = hdFormula(cleaned.hd);
        if (formula && formula !== hdFormula(stored.hd)) {
          foundry.utils.setProperty(submitData, "system.hp.hd", formula);
        }
      }
      return submitData;
    }

    /**
     * The five save targets take the row the submitted Saves As resolves to
     * (`saveTargetWrites`): a figure typed in this submit stands as typed. The
     * row is read off the class Items, so the library's classes are awaited
     * first: a class a shelf has let go would otherwise write short targets.
     * @param {SubmitEvent} event
     * @param {HTMLFormElement} form
     * @param {Record<string, unknown>} submitData
     * @param {object} [options]
     * @override
     */
    async _processSubmitData(event, form, submitData, options) {
      await classDocuments();
      const path = `flags.${MODULE_ID}.${FLAG_EXTRAS}`;
      const storedAs = this.actor.getFlag(MODULE_ID, FLAG_EXTRAS)?.saveAs ?? {};
      const nextAs = foundry.utils.getProperty(submitData, `${path}.saveAs`) ?? storedAs;
      const typed = Object.fromEntries(SAVE_KEYS.map((k) => [k, foundry.utils.getProperty(submitData, `system.saves.${k}.value`)]));
      const writes = saveTargetWrites({
        held: storedSaves(this.actor),
        initials: saveInitials(this.actor),
        typed,
        before: monsterSaveRow(storedAs),
        after: monsterSaveRow(nextAs),
      });
      for (const [key, value] of Object.entries(writes)) foundry.utils.setProperty(submitData, `system.saves.${key}.value`, value);
      return super._processSubmitData(event, form, submitData, options);
    }
  };
}
