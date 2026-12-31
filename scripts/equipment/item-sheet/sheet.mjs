/* global foundry, game, ui, Item, Hooks */
/**
 * The ACKS item sheet — one window for every piece of gear: weapons, armour,
 * gear, containers, charts, spell books, coin and treasure (see
 * docs/equipment/DECISIONS.md, "One item sheet, this module's own markup
 * (2026-08-23)"). Its shape is fixed; what varies is which flanking cells
 * carry data and which tabs exist.
 *
 * Three layers, and this file is only the outermost:
 *   snapshot.mjs   reads the document into plain data
 *   view-model.mjs decides what to show (pure, tested offline)
 *   sheet.mjs      binds the decisions to Foundry — the form, the actions,
 *                  the drops, and the window chrome
 *
 * The sheet opens LOCKED.
 */
import { MODULE_ID, ITEM_FLAGS, LANG, VARIATION_ITEM_TYPE } from "../constants.mjs";
import { countKey, makeLoc, dropBlank } from "../../lib/util.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { buildConstructionPanel } from "./construction.mjs";
import { buildMagicPanel } from "../../markets/apps/magic-panel.mjs";
import { ITEM_FLAG as MARKETS_FLAG } from "../../lib/market-item.mjs";
import { applyVariation, removeVariation, revealVariation, concealVariation } from "../variation-items.mjs";
import { isVariationItem } from "../../lib/variation-read.mjs";
import { containerFieldsOnlyWhenFired, disguiseItem, revealItem, setApparent, setGearHolds, prepareTorch, readiedWeaponData, wearItem, removeItem, setDestroyed } from "../actions.mjs";
import { typedApparent } from "../disguise-logic.mjs";
import { restoreItemLoss } from "../item-loss-flow.mjs";
import { PRISTINE, recomputeItemFields, layerDeltas, baseForTyped } from "../properties.mjs";
import { containerOf, setLocked, storeIn, takeOut, setContainerRecord, sameKey, keySourceOf } from "../containers.mjs";
import { formulaBucket, bindFormulas } from "./spellbook-view.mjs";
import { unwrittenCount, writeRepertoire } from "../../magic/spell-known-live.mjs";
import * as named from "../overlays/named.mjs";
import { containedIn, siblingsOf, isEquippable, isWorn, markIdentified, toggleDetected, toggleCursed, toggleCurseKnown } from "../../lib/item-model.mjs";
import { isLightShuttered, setLightShutter } from "../../lib/light.mjs";
import { isMarkedCarried, setMarkedCarried } from "../../lib/patches/worn-effects.mjs";
import { EFFECT_STARTS, effectStartData } from "./effect-starts.mjs";
import { wearableSlots } from "../profiles.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { snapshotItem, SHEET_FLAGS, PER_STONE_PATH } from "./snapshot.mjs";
import { foldProvisionForm } from "./provision-fields.mjs";
import { foldPoisonForm, foldStrikeForm, togglePoison, toggleStrike } from "./poison-fields.mjs";
import { coatWith } from "../poison.mjs";
import { foldChargesForm } from "./charges-fields.mjs";
import { foldWeatherForm } from "./weather-fields.mjs";
import { foldDisplayName } from "./display-name.mjs";
import { buildItemSheetModel, togglePin, KNOW_STEPS, VALUE_MODES } from "./view-model.mjs";
import { rollHasBoard } from "../../lib/sheet-throws.mjs";
import { rollById, rollIds } from "./rolls.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { bindScene, unbindScene, updateFromExploration, chartScene } from "./chart.mjs";
import { splitOne, restack, canSplit, splitFromOf } from "./stack.mjs";
import { ACCEPT_KINDS } from "./accept-kinds.mjs";
import { PicksMixin, spendPicks } from "../../lib/picks.mjs";
import { SecretsMixin, seesSecrets, stripSecrets } from "../../lib/secrets.mjs";
import { examineItem, examineSnapshot } from "../craft-examine.mjs";
import { equipmentSets } from "../rules.mjs";
import { SHAFT_ACTIONS } from "../long-weapon.mjs";
import { usablePowers } from "../../magic/item-power-use.mjs";
import { gearConcealed } from "../../lib/gear-concealment.mjs";
import { mayWriteCeremony, readItemState, resetItemDamage, setItemImplementLevel } from "../../magic/ceremony-state.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { TabGroupsMixin } from "../../lib/tab-groups.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { RenderMemo } from "../../lib/rules/render-memo.mjs";
import { isNotInHand, peeking } from "../../lib/tables.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

const T = `modules/${MODULE_ID}/templates/equipment/item-sheet`;
/** The four document types this sheet is the default for. */
export const ITEM_SHEET_TYPES = Object.freeze([ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item, ITEM_TYPE.money]);
/** Every template the body includes as a partial, preloaded at init. */
export const ITEM_SHEET_TEMPLATES = Object.freeze([
  "about", "band", "body", "facts", "rails", "rolls", "chart", "durability", "effects", "contents", "formula-pages", "appearance", "details", "options", "poison", "powers", "price", "record", "strike", "supply", "toxin",
].map((n) => `${T}/${n}.hbs`));

/**
 * How well a magic item is known, on the shared scale.
 * @param {{editing?: boolean, appearance?: {steps: {n: number, key: string, on: boolean}[]}|null}} model
 */
function knowScale({ editing, appearance }) {
  const steps = appearance?.steps ?? [];
  return scaleOf({
    label: game.i18n.localize("ACKS-EQUIPMENT.itemSheet.know.title"),
    steps: steps.map(({ n, key }) => ({ value: n, mark: n, label: game.i18n.localize(`ACKS-MARKETS.magic.states.${key}`), tip: game.i18n.localize(`ACKS-EQUIPMENT.itemSheet.know.hint.${key}`) })),
    on: steps.find((step) => step.on)?.n ?? null,
    action: "knowStep",
    locked: !editing,
  });
}

/** @typedef {import("../../lib/rules/part-waits.mjs").RulesFields & Record<string, unknown>} PartContext a part's context: the shared fields and the part's own */

const loc = makeLoc(LANG);
const enrich = (html, item, secrets) =>
  foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", { relativeTo: item, secrets });

/** @type {(sheet: unknown, id: string) => void} Put a sheet's next draw on the tab `id`. */
const openOn = (sheet, id) => {
  /** @type {{ tabGroups: { primary: string } }} */ (sheet).tabGroups.primary = id;
};

/** @typedef {{getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, unsetFlag: (scope: string, key: string) => Promise<unknown>}} Markable an item, as a mark on it is read and written */

/**
 * Set a yes-or-no mark on a sheet's item, or take it off.
 * @param {{item: Markable}} sheet
 * @param {"DISGUISABLE" | "LUCK"} mark
 */
function toggleMark({ item }, mark) {
  const key = /** @type {string} */ (SHEET_FLAGS[mark]);
  return item.getFlag(MODULE_ID, key) ? item.unsetFlag(MODULE_ID, key) : item.setFlag(MODULE_ID, key, true);
}

/** The item sheet shared by every kind of gear. */
export default class AcksItemSheet extends TabGroupsMixin(SecretsMixin(PicksMixin(RulesMixin(HandlebarsApplicationMixin(ItemSheetV2))))) {
  static DEFAULT_OPTIONS = {
    // no-scroll: this sheet scrolls at its PART root, not at `.window-content`.
    // The shared contract would move the scroller onto `.window-content`, which
    // is not a part — and ApplicationV2 restores scroll per part, so the body's
    // `scrollable: [""]` below would stop working. A sheet whose fields submit
    // on change needs the retention more than it needs the shared rule; the
    // scroller lives in styles/equipment-item-sheet.css instead.
    classes: ["acks-ui", "acks-extras", "acks-extras-item-sheet", "acks-extras-flush", "acks-extras-win--board", "acks-extras-win--low"],
    position: { height: "auto" },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    // Resizable: the design's 620px is the MINIMUM (CSS), not a lock — the
    // window keeps its own controls, the resize grip included.
    window: { resizable: true, contentClasses: ["acks-extras-item-sheet__content"] },
    actions: {
      ...equipmentSets.gear.actions({ roll: rollAction(AcksItemSheet.#onRoll, rollHasBoard), equip: AcksItemSheet.#onEquip, restoreItemLoss: AcksItemSheet.#onRestoreItemLoss }),
      pinRoll: AcksItemSheet.#onPinRoll,
      goTab: AcksItemSheet.#onGoTab,
      split: AcksItemSheet.#onSplit,
      restack: AcksItemSheet.#onRestack,
      favorite: AcksItemSheet.#onFavorite,
      edit: AcksItemSheet.#onEdit,
      writeRepertoire: AcksItemSheet.#onWriteRepertoire,
      changeArt: AcksItemSheet.#onChangeArt,
      source: AcksItemSheet.#onSource,
      showDetails: AcksItemSheet.#onShowDetails,
      openScene: AcksItemSheet.#onOpenScene,
      updateChart: AcksItemSheet.#onUpdateChart,
      unbindScene: AcksItemSheet.#onUnbindScene,
      toggleLock: AcksItemSheet.#onToggleLock,
      removeKey: AcksItemSheet.#onRemoveKey,
      markDestroyed: AcksItemSheet.#onMarkDestroyed,
      ...SHAFT_ACTIONS,
      ceremonyMakeSet: AcksItemSheet.#onCeremonyMakeSet,
      ceremonyResetDamage: AcksItemSheet.#onCeremonyResetDamage,
      addEffect: AcksItemSheet.#onAddEffect,
      configureEffect: AcksItemSheet.#onConfigureEffect,
      toggleCarried: AcksItemSheet.#onToggleCarried,
      deleteEffect: AcksItemSheet.#onDeleteEffect,
      shutterEffect: AcksItemSheet.#onShutterEffect,
      guessName: AcksItemSheet.#onGuessName,
      renameItem: AcksItemSheet.#onRenameItem,
      saveNamed: AcksItemSheet.#onSaveNamed,
      unmakeNamed: AcksItemSheet.#onUnmakeNamed,
      openContent: AcksItemSheet.#onOpenContent,
      takeOut: AcksItemSheet.#onTakeOut,
      valueMode: AcksItemSheet.#onValueMode,
      addVariation: AcksItemSheet.#onAddVariation,
      removeVariation: AcksItemSheet.#onRemoveVariation,
      toggleVariationHidden: AcksItemSheet.#onToggleVariationHidden,
      examineCraft: rollAction(AcksItemSheet.#onExamineCraft),
      toggleHolds: AcksItemSheet.#onToggleHolds,
      toggleDisguisable: AcksItemSheet.#onToggleDisguisable,
      toggleLuck: AcksItemSheet.#onToggleLuck,
      togglePoison: AcksItemSheet.#onTogglePoison,
      toggleStrike: AcksItemSheet.#onToggleStrike,
      coatPoison: AcksItemSheet.#onCoatPoison,
      toggleAccept: AcksItemSheet.#onToggleAccept,
      knowStep: AcksItemSheet.#onKnowStep,
      toggleMagic: AcksItemSheet.#onToggleMagic,
      toggleDetected: AcksItemSheet.#onToggleDetected,
      toggleCursed: AcksItemSheet.#onToggleCursed,
      toggleCurseKnown: AcksItemSheet.#onToggleCurseKnown,
      disguise: AcksItemSheet.#onDisguise,
      disguiseArt: AcksItemSheet.#onDisguiseArt,
      removeDisguise: AcksItemSheet.#onRemoveDisguise,
      previewAsPlayer: AcksItemSheet.#onPreviewAsPlayer,
      judgeView: AcksItemSheet.#onJudgeView,
    },
  };

  static PARTS = {
    band: { template: `${T}/band.hbs` },
    body: { template: `${T}/body.hbs`, scrollable: [""] },
  };

  /** The body waits for the whole set, a table this item reads or not: which page an item opens on is settled once, by a build that has it. */
  static RULE_PARTS = { body: [equipmentSets.gear] };

  static TAB_GROUPS = [
    { id: "use", icon: "fa-dice-d20", label: "ACKS-LIB.tabGroup.use", tabs: ["rolls", "chart", "contents", "durability"] },
    { id: "effects", icon: "fa-sparkles", label: "ACKS-LIB.tabGroup.effects", tabs: ["effects", "powers"] },
    { id: "details", icon: "fa-circle-info", label: "ACKS-LIB.tabGroup.details", tabs: ["details", "price", "about", "supply", "strike", "poison"] },
    { id: "make", icon: "fa-hammer", label: "ACKS-LIB.tabGroup.make", tabs: ["kind", "handling", "quality", "places", "options"] },
    { id: "judge", icon: "fa-gavel", label: "ACKS-LIB.tabGroup.judge", tabs: ["appearance"] },
  ];

  tabGroups = { primary: "rolls" };

  /** Sheet-local state that survives the re-render every form change causes. */
  #ui = { previewAsPlayer: false, showDetails: false, editing: false, placed: false };

  /** The model of the last render — what the actions read their ids against. */
  #model = null;

  /**
   * Hook ids for the sibling watch.
   */
  #siblingHooks = [];

  #renderSoon = foundry.utils.debounce(() => {
    if (this.rendered) this.render();
  }, 50);

  /** Is this document a sibling whose change the sheet should reflect? */
  #concerns(doc) {
    if (!doc || doc.id === this.item.id) return false;
    if (doc.documentName === "Actor") return doc === this.item.parent;
    if (doc.documentName === "ActiveEffect") return doc.parent === this.item || doc.parent === this.item.parent;
    if (doc.documentName !== "Item") return false;
    return this.item.parent ? doc.parent === this.item.parent : !doc.parent;
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const watch = (doc) => {
      if (this.#concerns(doc)) this.#renderSoon();
    };
    for (const hook of ["createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "updateActor"]) {
      this.#siblingHooks.push([hook, Hooks.on(hook, watch)]);
    }
  }

  /** @override */
  async _onClose(options) {
    for (const [hook, id] of this.#siblingHooks) Hooks.off(hook, id);
    this.#siblingHooks = [];
    // Foundry keeps one sheet instance per document, so the armed state would
    // otherwise survive the window: a sheet reopens locked.
    this.#ui.editing = false;
    await super._onClose(options);
  }

  /* -------------------------------------------- */
  /*  Context                                      */
  /* -------------------------------------------- */

  /** The model both parts draw from, built once for a render (`_rulesShared`). */
  /** @type {RenderMemo<Record<string, unknown>>} */
  #built = new RenderMemo();

  /** What the render read of the item beyond the model: its descriptions and the craft-examine snapshot. */
  /** @type {{descriptionHTML: string, apparentDescriptionHTML: string, examine: {held: boolean, options: object[]}} | null} */
  #reads = null;

  /** @override */
  async _prepareContext(options) {
    // The band and these reads need no table; the model every part draws from is built in `_prepareRulesPart`.
    const context = await super._prepareContext(options);
    const item = this.item;
    const gm = game.user.isGM;
    const disguised = Boolean(item.getFlag(MODULE_ID, ITEM_FLAGS.DISGUISE));
    // A Judge reads the Secret blocks (with core's Reveal); a seat looking as a player does, and the
    // disguise's mask box, read the description with every unrevealed block removed.
    const showSecrets = seesSecrets() && !this.#ui.previewAsPlayer;
    const [descriptionHTML, apparentDescriptionHTML] = await Promise.all([
      enrich(item.system?.description, item, showSecrets),
      gm && disguised ? enrich(item.system?.description, item, false) : Promise.resolve(""),
    ]);
    this.#reads = { descriptionHTML, apparentDescriptionHTML, examine: await examineSnapshot(item) };
    return Object.assign(context, { item });
  }

  /**
   * The snapshot, the model and the form paths the band and the body draw from.
   * Before the equipment tables are in hand only the band is drawn, and the build
   * reads in the lenient scope: the band's stored fields do not depend on a table
   * and the figures that do are not shown until the body is built.
   * @returns {Record<string, unknown>}
   */
  #build() {
    const item = this.item;
    const gm = game.user.isGM;
    const read = () => {
      const snap = snapshotItem(item, { gm, previewAsPlayer: this.#ui.previewAsPlayer, ...this.#reads, redraw: this });
      const model = buildItemSheetModel(snap, {
        isGM: gm,
        editable: this.isEditable,
        previewAsPlayer: this.#ui.previewAsPlayer,
        activeTab: this.tabGroups.primary,
        showDetails: this.#ui.showDetails,
        editing: this.#ui.editing,
        ceremonyWritable: mayWriteCeremony(item),
      });
      return { snap, model };
    };
    const settled = equipmentSets.gear.settled();
    let { snap, model } = settled ? read() : peeking(read);
    // An item with nothing to roll and a power to use opens on its Powers page.
    if (settled && !this.#ui.placed) {
      this.#ui.placed = true;
      if (model.rolls.empty && !model.simple && this.tabGroups.primary === "rolls" && !gearConcealed(item) && usablePowers(item).length > 0) {
        this.tabGroups.primary = "powers";
        ({ snap, model } = read());
      }
    }
    this.#model = model;
    if (model.activeTab) this.tabGroups.primary = model.activeTab;
    return {
      ...model,
      snap,
      // Form paths the band binds to: the true name when a Judge looks at a
      // disguised item, the document's otherwise.
      namePath: model.band.nameMasked ? `flags.${MODULE_ID}.${ITEM_FLAGS.DISGUISE}.true.name` : "name",
      containerPath: `flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINER}`,
      capacityPath: `flags.${MODULE_ID}.gear.capacity`,
      provisionPath: `flags.${MODULE_ID}.provision`,
      poisonPath: `flags.${MODULE_ID}.${ITEM_FLAGS.POISON}`,
      usesPath: `flags.${MODULE_ID}.uses`,
      shelterPath: `flags.${MODULE_ID}.shelter`,
      knowScale: knowScale(model),
      ...(model.spellbook ? this.#formulas(model) : {}),
      canSplit: canSplit(item),
      worldItem: !item.parent,
    };
  }

  /**
   * Build a part once its waits have settled: the band at the first frame, the body once the equipment tables have landed.
   * @override
   * @param {string} _partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  _prepareRulesPart(_partId, context) {
    return Promise.resolve(Object.assign(context, this._rulesShared(this.#built, () => this.#build())));
  }

  /**
   * Form values that are not document paths: the weight typed in stone, and a
   * capacity left blank (which states no size; zero holds weightless things alone).
   */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    containerFieldsOnlyWhenFired(data, event?.target?.name);
    // A currency's rate: blank, zero and anything that is not a count all mean "declares none", stored null.
    const perStone = foundry.utils.getProperty(data, PER_STONE_PATH);
    if (perStone !== undefined) foundry.utils.setProperty(data, PER_STONE_PATH, Number(perStone) > 0 ? Number(perStone) : null);
    const cap = foundry.utils.getProperty(data, `flags.${MODULE_ID}.gear.capacity`);
    if (cap === "" || cap === null) {
      foundry.utils.setProperty(data, `flags.${MODULE_ID}.gear.capacity`, null);
    }
    foldDisplayName(/** @type {object} */ (data), /** @type {Item.Stored} */ (this.item));
    // The Provision fields: a blank control clears its key, the last one clears the flag.
    foldProvisionForm(data, this.item.getFlag(MODULE_ID, "provision"));
    foldPoisonForm(data, this.item.getFlag(MODULE_ID, ITEM_FLAGS.POISON), game.time.worldTime);
    foldStrikeForm(data, this.item);
    // The Charges fields: whole numbers, and a blank control writes nothing.
    foldChargesForm(data);
    dropBlank(data, `flags.${MODULE_ID}.${MARKETS_FLAG}.aura`, this.item.getFlag(MODULE_ID, MARKETS_FLAG)?.aura);
    // The Weather select: "As it reads" clears the flag, Yes and No write a boolean.
    foldWeatherForm(data, this.item.getFlag(MODULE_ID, "shelter"));
    // The listed price is the PRISTINE cost: with layers applied it lives in
    // the snapshot and the document's cost is recomputed from it; with none,
    // the document's cost is the listed price itself.
    if ("acksListedPrice" in data) {
      const listed = Number(data.acksListedPrice);
      delete data.acksListedPrice;
      if (event?.target?.name === "acksListedPrice" && Number.isFinite(listed)) this.#writeListedPrice(data, listed);
    }
    if (this.item.getFlag(MODULE_ID, PRISTINE)) this.#writeLayeredFields(event, data);
    return data;
  }

  /** The document fields the layers recompute, by the snapshot key each is computed from. */
  static #LAYERED = { "system.bonus.attack": "bonus", "system.bonus.damage": "damageBonus", "system.ac.value": "ac", "system.weight6": "weight6" };

  /**
   * With layers applied, a field they write is recomputed from the snapshot on
   * every layer change, so a value typed onto the document would not survive
   * the next one. The field reads as the layers make it; the snapshot takes
   * the typed value less their delta, and the fields are recomputed from it.
   * Only the control that fired moves the snapshot: the rest of the form
   * carries values the recompute writes anyway.
   */
  #writeLayeredFields(event, data) {
    const delta = layerDeltas(this.item);
    for (const [path, key] of Object.entries(AcksItemSheet.#LAYERED)) {
      if (!foundry.utils.hasProperty(data, path)) continue;
      const typed = foundry.utils.getProperty(data, path);
      foundry.utils.deleteProperty(data, path);
      if (event?.target?.name !== path) continue;
      const base = baseForTyped(key, typed, delta);
      if (base === null) continue;
      foundry.utils.setProperty(data, `flags.${MODULE_ID}.${PRISTINE}.${key}`, base);
      this.#recomputeAfterSubmit = true;
    }
  }

  /** Route a typed listed price to the pristine layer or the document's cost. */
  #writeListedPrice(data, listed) {
    if (this.item.getFlag(MODULE_ID, PRISTINE)) {
      foundry.utils.setProperty(data, `flags.${MODULE_ID}.${PRISTINE}.cost`, Math.max(0, listed));
      this.#recomputeAfterSubmit = true;
    } else {
      foundry.utils.setProperty(data, "system.cost", Math.max(0, listed));
    }
  }

  /** Set when a submit changed the baseline the layers are computed from. */
  #recomputeAfterSubmit = false;

  /** A submit that moved the listed price recomputes the layered fields from it. */
  async _processSubmitData(event, form, submitData, options) {
    const result = await super._processSubmitData(event, form, submitData, options);
    if (this.#recomputeAfterSubmit) {
      this.#recomputeAfterSubmit = false;
      await recomputeItemFields(this.item);
    }
    return result;
  }

  /* -------------------------------------------- */
  /*  Render                                       */
  /* -------------------------------------------- */

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const steps = [
      ["construction", () => this.#mountConstruction()],
      ["magic", () => this.#mountMagic()],
      ["spellbook", () => bindFormulas(this, { editing: Boolean(this.#model?.editing) })],
      ["disguise fields", () => this.#wireDisguiseFields()],
      ["implement set", () => this.#wireImplementLevel()],
      ["drops", () => this.#markDropZones()],
      ["lock hint", () => this.#hintLockedFields()],
    ];
    // Each decoration guards itself: one failing must not take the sheet with it.
    for (const [what, step] of steps) {
      try {
        step();
      } catch (error) {
        if (isNotInHand(error)) continue;
        console.error(`${MODULE_ID} | item sheet: ${what} failed`, error);
      }
    }
  }

  /**
   * A field the pencil has not armed says so when pointed at. Runs after the
   * mounts, so their controls are present; a control with a tooltip of its own
   * keeps it, and a viewer who may not edit is told nothing about a pencil.
   */
  #hintLockedFields() {
    if (!this.isEditable || this.#model?.editing) return;
    const hint = loc("itemSheet.locked");
    for (const control of this.element.querySelectorAll("input:disabled, select:disabled, textarea:disabled, button:disabled")) {
      if (!control.dataset.tooltip) control.dataset.tooltip = hint;
    }
  }

  #mountConstruction() {
    const mounts = [.../** @type {NodeListOf<HTMLElement>} */ (this.element.querySelectorAll('[data-mount="construction"]'))].filter((mount) => !mount.children.length);
    if (!mounts.length) return;
    const pages = buildConstructionPanel(this.item, { editing: Boolean(this.#model?.editing), redraw: this });
    for (const mount of mounts) mount.append(pages[mount.dataset.page ?? ""] ?? "");
  }

  #mountMagic() {
    for (const mount of this.element.querySelectorAll('[data-mount="magic"]')) {
      if (mount.children.length) continue;
      mount.append(buildMagicPanel(this.item));
    }
  }

  /** The implement level box writes the item's ceremony flag on its own change, for a seat that passes `mayWriteCeremony`; a level it refuses puts the stored one back. */
  #wireImplementLevel() {
    const input = this.element.querySelector("[data-ceremony-level]");
    if (!input || input.dataset.wired) return;
    input.dataset.wired = "1";
    input.addEventListener("change", (ev) => {
      ev.stopPropagation(); // a flag write, not a form submit
      if (!mayWriteCeremony(this.item)) return;
      setItemImplementLevel(this.item, { level: Number(input.value) })
        .then((answer) => {
          if (!answer.written) input.value = readItemState(this.item).implementLevel ?? "";
        })
        .catch((error) => console.error(`${MODULE_ID} | implement level`, error));
    });
  }

  /**
   * Each typed disguise field saves into the item's apparent identity on its
   * own change, the way a drop writes it: the document is the mask, so a flag
   * alone would show players nothing. A blank box clears that field alone.
   */
  #wireDisguiseFields() {
    for (const input of this.element.querySelectorAll("[data-disguise-field]")) {
      if (input.dataset.wired) continue;
      input.dataset.wired = "1";
      input.addEventListener("change", (ev) => {
        ev.stopPropagation(); // an apparent-identity write, not a form submit
        if (!game.user.isGM) return;
        const key = input.dataset.disguiseField;
        setApparent(this.item, { [key]: typedApparent(key, input.value) }).catch((error) => console.error(`${MODULE_ID} | disguise field`, error));
      });
    }
  }

  /** A spell book's formulas, and in edit mode the press that writes in its bearer's spells it lacks. */
  #formulas(/** @type {{editing: boolean, spellbook: {hasCap: boolean, pagesUsed: number, pagesCap: number, over: boolean, capTip: string, usedTip: string}}} */ { editing, spellbook }) {
    const { hasCap, pagesUsed, pagesCap, over, capTip, usedTip } = spellbook;
    const total = hasCap ? loc("spellbook.total", { used: pagesUsed, cap: pagesCap }) : loc("spellbook.totalUsed", { used: pagesUsed });
    const n = editing ? unwrittenCount(this.item) : 0;
    return {
      formulas: formulaBucket(this.item, { editing, total, over, tip: [usedTip, capTip].filter(Boolean).join(" ") }),
      unwritten: n ? game.i18n.format(countKey("ACKS-EQUIPMENT.spellbook.write", n), { n: String(n) }) : "",
    };
  }

  /** Write in the formulas the book's bearer lacks. */
  static async #onWriteRepertoire() {
    await writeRepertoire(this.item.parent, this.item);
  }

  /** Drop zones light up while a drag is over them. */
  #markDropZones() {
    for (const zone of this.element.querySelectorAll("[data-drop]")) {
      if (zone.dataset.wired) continue;
      zone.dataset.wired = "1";
      zone.addEventListener("dragenter", () => zone.classList.add("is-over"));
      zone.addEventListener("dragleave", () => zone.classList.remove("is-over"));
      zone.addEventListener("drop", () => zone.classList.remove("is-over"));
    }
  }

  /* -------------------------------------------- */
  /*  Drops                                        */
  /* -------------------------------------------- */

  /**
   * @override — core's drop path resolves the dragged document and lands here.
   * Routed by what landed and where: a Scene binds a chart, a variation
   * applies, a key joins the lock, an item masks this one on the disguise
   * target, and anything else is stored if this is a container. An effect is
   * not copied onto the item; the module's own sheet carries none.
   */
  async _onDropDocument(event, document) {
    const zone = event.target?.closest?.("[data-drop]")?.dataset.drop ?? null;
    // A drop that DESCRIBES the item — a chart's scene, a variation, a key, a
    // disguise — is an edit and waits for the pencil; storing gear in a
    // container is using it and stays live.
    const locked = () => {
      if (this.#model?.editing) return false;
      notifyGuidance("warn", loc("itemSheet.locked"));
      return true;
    };
    try {
      if (document.documentName === "Scene") {
        if (locked()) return null;
        if (await bindScene(this.item, document)) this.render();
        return null;
      }
      const dropped = document;
      if (dropped.documentName !== "Item" || dropped.id === this.item.id) return null;
      if (isVariationItem(dropped)) {
        if (locked()) return null;
        await applyVariation(this.item, dropped, { move: Boolean(containedIn(dropped)) });
        this.render();
        return dropped;
      }
      if (zone === "disguise" && game.user.isGM) {
        if (locked()) return null;
        await disguiseItem(this.item, {
          name: dropped.name,
          img: dropped.img,
          // A Judge's seat authors the disguise from the dropped item's own price, which the Judge reads whole.
          cost: dropped.system?.cost,
          description: stripSecrets(dropped.system?.description),
          damage: dropped.system?.damage?.base?.formula,
          ac: dropped.system?.ac?.value,
        });
        this.render();
        return dropped;
      }
      if (zone === "keys") {
        if (locked()) return null;
        const rec = containerOf(this.item) ?? {};
        const keys = [...(rec.keys ?? [])];
        if (dropped.uuid !== this.item.uuid && keys.every((k) => !sameKey(k, dropped))) keys.push({ uuid: dropped.uuid, name: dropped.name, source: keySourceOf(dropped) });
        await setContainerRecord(this.item, { keys });
        this.render();
        return dropped;
      }
      if (this.#model?.details?.holds) {
        const actor = this.item.parent;
        if (!actor) return void notifyGuidance("warn", loc("itemSheet.contents.needsActor"));
        const candidate = dropped.parent === actor ? dropped : null;
        if (!candidate) return void notifyGuidance("warn", game.i18n.localize("ACKS-EQUIPMENT.container.foreignItem"));
        await storeIn(actor, candidate, this.item);
        this.render();
        return dropped;
      }
    } catch (error) {
      console.error(`${MODULE_ID} | item sheet drop failed`, error);
    }
    return null;
  }

  /* -------------------------------------------- */
  /*  Actions — rails and band                     */
  /* -------------------------------------------- */

  static async #onPinRoll(event, target) {
    const ids = rollIds(this.#model ? this.#model.rolls.groups : []);
    const pins = togglePin(this.item.getFlag(MODULE_ID, SHEET_FLAGS.PINS), ids, target.dataset.roll);
    await this.item.setFlag(MODULE_ID, SHEET_FLAGS.PINS, pins);
  }

  static async #onRoll(event, target) {
    await rollById(this.item, target.dataset.roll, { event });
  }

  static #onGoTab(event, target) {
    const tab = target.dataset.tab;
    if (this.#model?.simple && tab === "details") AcksItemSheet.#onShowDetails.call(this);
    else if (this.element.querySelector(`.tabs [data-group="primary"][data-tab="${tab}"]`)) this.changeTab(tab, "primary");
  }

  static async #onEquip() {
    const item = this.item;
    if (splitFromOf(item)) return restack(item);
    const slot = wearableSlots(item)[0] ?? null;
    if (isEquippable(item)) {
      await item.update({ "system.equipped": !isWorn(item) });
      return;
    }
    if (!slot) {
      // A torch stack declares no place because the stack is never held: its
      // Equip readies one torch into the hand instead of refusing.
      if (readiedWeaponData(item) && item.parent?.documentName === "Actor") return void (await prepareTorch(item.parent, item, { draw: true }));
      return void notifyGuidance("warn", loc("itemSheet.equip.noSlot"));
    }
    await (isWorn(item) ? removeItem(item) : wearItem(item, slot));
  }

  static async #onSplit() {
    const created = await splitOne(this.item);
    if (created) ui.notifications.info(loc("itemSheet.equip.splitDone", { name: created.name }));
  }

  static async #onRestack() {
    await restack(this.item);
    this.close();
  }

  static async #onFavorite() {
    if (!("favorite" in (this.item.system ?? {}))) return;
    await this.item.update({ "system.favorite": !this.item.system.favorite });
  }

  /** The pencil: arm or lock the whole sheet. A plain item armed is drawn with its pages, since what it edits stands on them. */
  static #onEdit() {
    this.#ui.editing = !this.#ui.editing;
    if (this.#ui.editing && this.#model?.simple) AcksItemSheet.#onShowDetails.call(this);
    else this.render();
  }

  /**
   * The rail's art cell: Foundry's own `editImage` action accepts only an
   * `<img>` target, so the button opens the same FilePicker itself.
   */
  static #onChangeArt() {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({
      type: "image",
      current: this.item.img,
      callback: (path) => this.item.update({ img: path }),
    }).browse();
  }

  /**
   * The mask button: the Judge's way to the Appearance tab. It turns
   * "Can be disguised" on where it is off, arms the pencil (what the tab holds
   * is an edit), and opens the tab. The state is set before the flag write so
   * the render that write causes already lands there.
   */
  static async #onDisguise() {
    if (!game.user.isGM) return;
    this.#ui.editing = true;
    this.tabGroups.primary = "appearance";
    if (!this.item.getFlag(MODULE_ID, SHEET_FLAGS.DISGUISABLE)) await this.item.setFlag(MODULE_ID, SHEET_FLAGS.DISGUISABLE, true);
    this.render();
  }

  /** The Appearance tab's art tile: the picture players see, picked in the file picker like the rail's art. */
  static #onDisguiseArt() {
    if (!game.user.isGM) return;
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({
      type: "image",
      current: this.item.img,
      callback: (path) => setApparent(this.item, { img: path || null }),
    }).browse();
  }

  /** The ✳ cell: where the item came from, and the identification state. */
  static #onSource() {
    const source = this.item._stats?.compendiumSource;
    ui.notifications.info(source ? loc("itemSheet.source.from", { source }) : loc("itemSheet.source.none"));
    if (this.#model?.tabs.some((t) => t.key === "appearance")) this.changeTab("appearance", "primary");
  }

  /** A plain item's Details button: draw its pages, open on Details. */
  static #onShowDetails() {
    this.#ui.showDetails = true;
    openOn(this, "details");
    this.render();
  }

  /* -------------------------------------------- */
  /*  Actions — chart                              */
  /* -------------------------------------------- */

  static #onOpenScene() {
    chartScene(this.item)?.view?.();
  }

  static async #onUpdateChart() {
    const result = await updateFromExploration(this.item);
    if (!result.ok) notifyGuidance("warn", loc(`itemSheet.chart.${result.reason}`));
    else ui.notifications.info(loc("itemSheet.chart.updated", { pct: Math.round(result.pct * 100) }));
  }

  static async #onUnbindScene() {
    await unbindScene(this.item);
  }

  /* -------------------------------------------- */
  /*  Actions — durability & the lock              */
  /* -------------------------------------------- */

  static async #onToggleLock() {
    await setLocked(this.item, !containerOf(this.item)?.locked);
  }

  static async #onRemoveKey(event, target) {
    const rec = containerOf(this.item) ?? {};
    await setContainerRecord(this.item, { keys: (rec.keys ?? []).filter((k) => k.uuid !== target.dataset.uuid) });
  }

  static async #onMarkDestroyed() {
    await setDestroyed(this.item, !this.item.getFlag(MODULE_ID, SHEET_FLAGS.DESTROYED));
  }

  /** Give back the armour class item loss took, after the confirm; acts only where the model offered it. */
  static async #onRestoreItemLoss() {
    if (!this.#model?.durability?.restoreLoss) return;
    await restoreItemLoss(this.item);
  }

  /** Make an implement set of this item at level 1, for a seat that passes `mayWriteCeremony`; an item that already has a level is left alone. */
  static async #onCeremonyMakeSet() {
    if (!mayWriteCeremony(this.item)) return void notifyGuidance("warn", game.i18n.localize("ACKS-MAGIC.gnosis.implements.notOwner"));
    if (readItemState(this.item).implementLevel !== null) return;
    await setItemImplementLevel(this.item, { level: 1 });
  }

  /** Clear this implement set's damage, for a seat that passes `mayWriteCeremony`. */
  static async #onCeremonyResetDamage() {
    if (!mayWriteCeremony(this.item)) return void notifyGuidance("warn", game.i18n.localize("ACKS-MAGIC.gnosis.implements.notOwner"));
    await resetItemDamage(this.item);
  }

  /* -------------------------------------------- */
  /*  Actions — effects & the name                 */
  /* -------------------------------------------- */

  /**
   * The Add effect control, on the Effects tab: asks what the effect starts as (`EFFECT_STARTS`), creates it, and
   * opens it so the Judge fills it in. Closing the choice creates nothing.
   */
  static async #onAddEffect() {
    if (!this.isEditable) return;
    const kind = await AcksItemSheet.#askEffectStart();
    const data = effectStartData(kind, this.item, { lightName: loc("itemSheet.effects.lightEffect") });
    if (!data) return;
    const [effect] = await this.item.createEmbeddedDocuments("ActiveEffect", [data]);
    effect?.sheet?.render(true);
  }

  /**
   * Offer each starting point as a button; resolves the chosen kind, or null
   * when the window is closed. No button carries a callback, so a button
   * resolves its own action string and nothing nullish stands in for a cancel.
   */
  static #askEffectStart() {
    const icon = { blank: "fa-solid fa-plus", light: "fa-solid fa-sun" };
    return foundry.applications.api.DialogV2.wait({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("itemSheet.effects.add") },
      content: `<p>${loc("itemSheet.effects.addBlankHint")}</p><p>${loc("itemSheet.effects.addLightHint")}</p>`,
      buttons: EFFECT_STARTS.map((action, i) => ({
        action,
        label: loc(action === "light" ? "itemSheet.effects.addLight" : "itemSheet.effects.addBlank"),
        icon: icon[action],
        default: i === 0,
      })),
    });
  }

  static #onConfigureEffect(event, target) {
    this.item.effects.get(target.dataset.effect)?.sheet?.render(true);
  }

  /** Mark an effect as applying while carried, worn or not, or take the mark off. */
  static async #onToggleCarried(event, target) {
    const effect = this.item.effects.get(target.dataset.effect);
    if (effect) await setMarkedCarried(effect, !isMarkedCarried(effect));
  }

  static async #onDeleteEffect(event, target) {
    const effect = this.item.effects.get(target.dataset.effect);
    if (!effect || !(await confirmDelete({ name: effect.name }))) return;
    await effect.delete();
  }

  /** Shutter a magic light effect, or open it again; a play control, so it needs no armed edit. */
  static async #onShutterEffect(event, target) {
    const effect = this.item.effects.get(target.dataset.effect);
    if (effect) await setLightShutter(effect, !isLightShuttered(effect));
  }

  static async #onGuessName() {
    const item = this.item;
    const box = this.element.querySelector('[data-field="guess"]');
    const spoken = (box?.value ?? "").trim();
    // An empty box is no guess: resolving it would spend the speaker's guess for the level.
    if (!spoken) return void notifyGuidance("warn", game.i18n.localize("ACKS-EQUIPMENT.named.guessBlank"));
    const speaker = item.parent ?? game.user.character ?? null;
    if (!speaker) return void notifyGuidance("warn", game.i18n.localize("ACKS-EQUIPMENT.named.noSpeaker"));
    const res = named.resolveGuess(item, speaker, spoken);
    if (!res.allowed) return void notifyGuidance("warn", game.i18n.format("ACKS-EQUIPMENT.named.noGuess", { name: speaker.name }));
    // The guess is spent before the write redraws the sheet, so the box comes back empty.
    box.value = "";
    await item.update(res.updates);
    if (res.correct) {
      await recomputeItemFields(item);
      ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.named.correct", { item: item.name }));
    } else {
      ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.named.wrong", { name: speaker.name }));
    }
  }

  static async #onRenameItem() {
    const item = this.item;
    const given = (this.element.querySelector('[data-field="rename"]')?.value ?? "").trim();
    if (!given) return;
    const wielderLevel = Number((item.parent ?? game.user.character)?.system?.details?.level ?? 1);
    spendPicks(this.element, ["rename"]);
    await item.update(named.renameUpdates(item, given, wielderLevel));
    await recomputeItemFields(item);
    ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.named.renamed", { item: given }));
  }

  /** GM: write the record — true name, the unlock ladder, how many are open. */
  static async #onSaveNamed() {
    const item = this.item;
    const rec = named.namedOf(item);
    const field = (k) => this.element.querySelector(`[data-field="${k}"]`)?.value ?? "";
    const keys = Object.keys(named.NAMED_CATEGORIES);
    const ladder = field("ladder").split(",").map((s) => s.trim().toLowerCase()).filter((s) => keys.includes(s));
    const record = {
      ...rec,
      trueName: field("trueName").trim(),
      givenName: rec?.givenName ?? item.name,
      ladder,
      unlocked: Math.max(0, parseInt(field("unlocked"), 10) || 0),
      revealed: rec?.revealed ?? false,
    };
    // The redraw shows the record as stored: the ladder keeps only the words it knows.
    spendPicks(this.element, ["trueName", "ladder", "unlocked"]);
    await item.setFlag(MODULE_ID, ITEM_FLAGS.NAMED, record);
    await recomputeItemFields(item);
  }

  /** Take the named record off, and with it only the share of the fields its rungs gave. */
  static async #onUnmakeNamed() {
    const item = this.item;
    await recomputeItemFields(item, { named: null });
    await item.unsetFlag(MODULE_ID, ITEM_FLAGS.NAMED);
  }

  /* -------------------------------------------- */
  /*  Actions — contents                           */
  /* -------------------------------------------- */

  static #onOpenContent(event, target) {
    siblingsOf(this.item)?.get?.(target.dataset.item)?.sheet?.render(true);
  }

  static async #onTakeOut(event, target) {
    const stored = siblingsOf(this.item)?.get?.(target.dataset.item);
    if (stored) await takeOut(stored);
  }

  /* -------------------------------------------- */
  /*  Actions — details                            */
  /* -------------------------------------------- */

  static async #onValueMode(event, target) {
    const mode = target.dataset.mode;
    if (!VALUE_MODES.includes(mode)) return;
    await this.item.setFlag(MODULE_ID, SHEET_FLAGS.VALUE_MODE, mode);
  }

  /** A variation made by hand: created applied to this item, then opened. */
  static async #onAddVariation() {
    const item = this.item;
    const data = {
      name: loc("itemSheet.variations.newName"),
      type: VARIATION_ITEM_TYPE,
      flags: { [MODULE_ID]: { [ITEM_FLAGS.CONTAINED_IN]: item.id } },
    };
    const [created] = item.parent ? await item.parent.createEmbeddedDocuments("Item", [data]) : [await Item.implementation.create(data)];
    created?.sheet?.render(true);
  }

  static async #onRemoveVariation(event, target) {
    const v = siblingsOf(this.item)?.get?.(target.dataset.variation);
    if (v && (await confirmDelete({ name: v.name }))) await removeVariation(v);
  }

  static async #onToggleVariationHidden(event, target) {
    const v = siblingsOf(this.item)?.get?.(target.dataset.variation);
    if (!v) return;
    await (v.system?.hidden ? revealVariation(v) : concealVariation(v));
  }

  /** Examine the item with the craft examiner picked beside the button, whichever way the pencil stands. */
  static async #onExamineCraft(event) {
    const pick = this.element.querySelector('[data-pick="craftExaminer"]');
    if (!pick?.value) return;
    await examineItem(this.item, pick.value, { event });
  }

  /** "Holds other items": declared with no stated size until a capacity is typed; off clears both. */
  static async #onToggleHolds() {
    await setGearHolds(this.item, !this.#model?.details?.holdsDeclared);
  }

  static async #onTogglePoison() {
    await togglePoison(this.item);
  }

  static async #onToggleStrike() {
    await toggleStrike(this.item);
  }

  static async #onCoatPoison() {
    await coatWith(this.item);
  }

  static async #onToggleDisguisable() {
    await toggleMark(this, "DISGUISABLE");
  }

  static async #onToggleLuck() {
    await toggleMark(this, "LUCK");
  }

  static async #onToggleAccept(event, target) {
    const kind = target.dataset.kind;
    if (!ACCEPT_KINDS.includes(kind)) return;
    const rec = containerOf(this.item) ?? {};
    const accepts = new Set(rec.accepts);
    if (accepts.has(kind)) accepts.delete(kind);
    else accepts.add(kind);
    await setContainerRecord(this.item, { accepts: ACCEPT_KINDS.filter((k) => accepts.has(k)) });
  }

  /* -------------------------------------------- */
  /*  Actions — appearance                         */
  /* -------------------------------------------- */

  static async #onKnowStep(event, target) {
    const step = KNOW_STEPS.find((s) => String(s.n) === target.dataset.step);
    if (!step) return;
    /** @type {object} */
    const f = this.item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
    await this.item.setFlag(MODULE_ID, MARKETS_FLAG, markIdentified(f, step.key));
  }

  static async #onToggleDetected() {
    /** @type {object} */
    const f = this.item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
    await this.item.setFlag(MODULE_ID, MARKETS_FLAG, toggleDetected(f));
  }

  static async #onToggleCursed() {
    /** @type {object} */
    const f = this.item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
    await this.item.setFlag(MODULE_ID, MARKETS_FLAG, toggleCursed(f));
  }

  static async #onToggleCurseKnown() {
    /** @type {object} */
    const f = this.item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
    await this.item.setFlag(MODULE_ID, MARKETS_FLAG, toggleCurseKnown(f));
  }

  static async #onToggleMagic() {
    const f = this.item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
    await this.item.setFlag(MODULE_ID, MARKETS_FLAG, { ...f, magic: !f.magic });
  }

  static async #onRemoveDisguise() {
    await revealItem(this.item);
  }

  static #onPreviewAsPlayer() {
    this.#ui.previewAsPlayer = true;
    this.render();
  }

  static #onJudgeView() {
    this.#ui.previewAsPlayer = false;
    this.render();
  }
}

/**
 * Register the sheet as the default for the goods types. At init: a
 * standalone sheet needs nothing resolved from the system's registry.
 */
export function registerItemSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, AcksItemSheet, {
    types: [...ITEM_SHEET_TYPES],
    makeDefault: true,
    label: "ACKS-EQUIPMENT.sheet.label",
  });
  console.debug(`${MODULE_ID} | item sheet registered (default for ${ITEM_SHEET_TYPES.join("/")}).`);
}
