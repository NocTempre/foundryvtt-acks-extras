/* global foundry, game, ui, canvas, CONFIG, fromUuid */
/**
 * The Full Monster sheet, created at ready as a SUBCLASS of the system's own
 * registered monster sheet (resolved from CONFIG.Actor.sheetClasses) drawn on
 * the lib's sheet frame: the band in the window header, the two rails around
 * the portrait, the tab strip with its fold, and the folded card of pins. It
 * inherits the system's item, effect, save, reaction and encounter actions and
 * REPLACES its header and tab set with:
 *
 *   Statblock · Classification · Animal · Attacks · Abilities · Inventory ·
 *   Spoils · Defences · Ecology · Henchman · Spells (system) · Description ·
 *   Effects (system)
 *
 * Statblock is the dashboard: every throw with its target and what it is made
 * of, and the readings — movement, senses, the load, the defences, the spell
 * slots. Classification is the pen for what the band, the rails and Statblock
 * read. The importer's provenance is a dialog from the tools rail.
 */
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";
import MonsterExtras from "./monster-extras.mjs";
import { ACTIONS } from "./monster-actions.mjs";
import * as CFG from "./config.mjs";
import { loadStone, capacityStone, borneBy6, riderBodyTip } from "../lib/capacity.mjs";
import { loadRule, loadStanding, defaultScore } from "../lib/load-rule.mjs";
import { riderOf } from "../lib/mount.mjs";
import { letterOf } from "../treasure/search-logic.mjs";
import { hdFormula, inService } from "../lib/actor-read.mjs";
import { countView } from "../lib/stack-count.mjs";
import { printedFrequencyText } from "../lib/magic-vocab.mjs";
import { appearingChanges, countText } from "../lib/encounter-line.mjs";
import { lairChanceOf } from "../lib/group-encounter-logic.mjs";
import { makeEncounter } from "../lib/group-encounter.mjs";
import { ANIMAL_TRAINING } from "../lib/data/animal-data.mjs";
import { FRAME_CLASS, FRAME_LANG_PREFIX, FRAME_VIEW_ACTIONS, FrameMixin } from "../lib/frame.mjs";
import { DISGUISE_ACTIONS, DISGUISE_VIEW_ACTIONS, bandIdentity, bindDisguiseSection, disguiseChip, disguiseSection } from "../lib/actor-disguise-sheet.mjs";
import { SecretsMixin, seesSecrets } from "../lib/secrets.mjs";
import { SAVE_KEYS, saveCells, hpCell, sheetFlag } from "../lib/frame-model.mjs";
import { statblockColumns, rollRows, attackReading, attackRowOf, hdRating, bodyFormIcon, moveReading, sensesReading, feet, derivationTips } from "./statblock.mjs";
import { bodyFormView } from "./body-forms.mjs";
import { importedKits } from "./kits.mjs";
import { openHpTool } from "../lib/apps/hp-app.mjs";
import { makeLoc, numOrNull, plainRoll, tenths, toNum as num } from "../lib/util.mjs";
import { skipDialogFor } from "../lib/roll-dialog.mjs";
import { itemCite } from "../lib/library.mjs";
import { loyaltyBounds } from "../lib/score-bounds.mjs";
import { useWithBusy } from "../lib/busy-mark.mjs";
import { FLAG_RECORD } from "../henchmen/constants.mjs";
import { buildServicePanel } from "../henchmen/service-view.mjs";
import { openLoyaltyRoll, openObedienceRoll, payWagesFor, setPermanentCompensated } from "../henchmen/engine/events.mjs";
import { getManager } from "../henchmen/acks-adapter.mjs";
import { blankedFigures, blankUnreadRows } from "./unread-figures.mjs";
import { monsterSaveCite, monsterSaveRow, saveTargetView, saveTargetWrites } from "./save-progressions.mjs";
import { reachStripFor, pressStripSave } from "../lib/item-run-strip.mjs";
import { ensureEscapeFor, escapeEntries, escapeMenuItems, freeChip, freeMenuAction, holderLine, rollEscapeId } from "../equipment/escape.mjs";
import { ensureEscapeTables, escapeTablesReady } from "../lib/escape.mjs";
import { bindItemRunRows, itemRunRowFor, openItemRunCard, pressItemRun } from "../lib/item-run-row-view.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

const T = `modules/${MODULE_ID}/templates/monsters`;
const loc = makeLoc("ACKS-MONSTERS");
const frameLoc = makeLoc(FRAME_LANG_PREFIX);

/** Every template the body includes as a partial, preloaded at init; the frame's own are the lib's. */
export const MONSTER_SHEET_TEMPLATES = Object.freeze([
  `${T}/body.hbs`,
  `${T}/tab-statblock.hbs`,
  `${T}/tab-classification.hbs`,
  `${T}/tab-animal.hbs`,
  `${T}/tab-attacks.hbs`,
  `${T}/tab-abilities.hbs`,
  `${T}/tab-inventory.hbs`,
  "modules/acks-extras/templates/character-sheet/gear-row.hbs",
  `${T}/tab-spoils.hbs`,
  `${T}/tab-defenses.hbs`,
  `${T}/tab-ecology.hbs`,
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
  { id: "classification", label: "ACKS-MONSTERS.tab.classification" },
  { id: "animal", label: "ACKS-MONSTERS.tab.animal" },
  { id: "attacks", label: "ACKS-MONSTERS.tab.attacks" },
  { id: "abilities", label: "ACKS-MONSTERS.tab.abilities" },
  { id: "inventory", label: "ACKS-MONSTERS.tab.inventory" },
  { id: "spoils", label: "ACKS-MONSTERS.tab.spoils" },
  { id: "defenses", label: "ACKS-MONSTERS.tab.defenses" },
  { id: "ecology", label: "ACKS-MONSTERS.tab.ecology" },
  { id: "henchman", label: "ACKS-MONSTERS.tab.henchman" },
  { id: "spells", label: "ACKS.category.spells" },
  { id: "description", label: "ACKS-MONSTERS.tab.description" },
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

/** The five stored save targets by key (what a submit writes back, never an effect's result). */
const storedSaves = (actor) => Object.fromEntries(SAVE_KEYS.map((k) => [k, (actor._source ?? actor).system?.saves?.[k]?.value]));

/** The schema's initial figure for each save target: core's row for a creature nothing was written to. */
function saveInitials(actor) {
  return Object.fromEntries(SAVE_KEYS.map((k) => {
    const schema = CONFIG.Actor?.dataModels?.[actor.type]?.schema ?? actor.system?.schema;
    const initial = schema?.getField?.(`saves.${k}.value`)?.initial;
    return [k, typeof initial === "function" ? initial() : initial];
  }));
}

/**
 * Derived monster encumbrance, read through lib's capacity primitive (the
 * system's computeEncumbrance early-returns for non-characters). The load is
 * what the creature carries — items, coin, and a mounted rider at body weight
 * plus carried encumbrance — compared against its normal load (full speed)
 * and its maximum. An unknown rider body weight leaves the load blank.
 */
function computeEncumbrance(actor, extras) {
  const stone = loadStone(actor);
  const rider = riderOf(actor);

  const normal = extras.load?.normal;
  const max = capacityStone(actor);
  const { maxMultiple, speedShare } = loadRule();
  let state = "unknown";
  let speedFactor = null;
  let pct = null;
  let normalPct = null;
  if (normal != null && stone !== null) {
    const standing = loadStanding({ stone, normal, max, maxMultiple });
    state = standing.state;
    pct = Math.min(100, Math.max(0, (stone / standing.denom) * 100));
    normalPct = Math.min(100, (normal / standing.denom) * 100);
    // The speed share above normal is the imported one; none imported, none shown.
    speedFactor = state === "unencumbered" ? 1 : state === "overloaded" ? 0 : speedShare;
  }
  return {
    stone: stone === null ? null : tenths(stone),
    normal,
    max,
    maxMultiple,
    pct,
    normalPct,
    state,
    speedFactor,
    stateLabel: stone === null ? "" : game.i18n.localize(`ACKS-MONSTERS.enc.${state}`),
    // The rider's line is body weight plus kit, not the rider's own encumbrance.
    rider: rider ? riderLine(rider) : null,
  };
}

/** The rider's line: name, body and gear in stone (null where unknown) and a provenance tooltip. */
function riderLine(rider) {
  const borne = borneBy6(rider);
  return { name: rider.name, stone: borne === null ? null : tenths(borne / 6), tip: riderBodyTip(rider) };
}

/** { key: label } choices maps consumed by templates. */
function choices() {
  return {
    types: CFG.choicesOf(CFG.MONSTER_TYPES),
    size: CFG.choicesOf(CFG.SIZES),
    saveClass: CFG.choicesOf(CFG.SAVE_CLASSES),
    movement: CFG.choicesOf(CFG.MOVEMENT_TYPES),
    vision: CFG.choicesOf(CFG.VISION_TYPES),
    sense: CFG.choicesOf(CFG.SENSE_TYPES),
    intelligence: CFG.choicesOf(CFG.INTELLIGENCE),
    youngType: CFG.choicesOf(CFG.YOUNG_TYPES),
    intervalUnit: CFG.choicesOf(CFG.INTERVAL_UNITS),
    trainedRole: CFG.choicesOf(CFG.TRAINED_ROLES),
    treasure: CFG.choicesOf(CFG.TREASURE_TYPES),
    damage: CFG.choicesOf(CFG.DAMAGE_TYPES),
    effect: CFG.choicesOf(CFG.EFFECT_KEYS),
    condition: CFG.choicesOf(CFG.CONDITION_KEYS),
    alignment: { Lawful: "Lawful", Neutral: "Neutral", Chaotic: "Chaotic" },
    category: { ...CONFIG.ACKS?.hireling_categories },
  };
}

/**
 * A carried weapon shaped for the character sheet's gear row
 * (`character-sheet/gear-row.hbs`): art, name, its count, weight and cost, and
 * the edit and delete controls the monster sheet already answers, plus the
 * attack control, which is the sheet's own `itemUse`.
 * @param {Item} item   the weapon, from the creature's items
 * @param {boolean} owner whether the seat may edit the creature
 */
function weaponGearRow(item, owner) {
  const count = countView(item);
  const label = (key) => game.i18n.localize(key);
  return {
    id: item._id,
    img: item.img,
    name: item.name,
    stack: count.stack,
    face: count.face,
    countTip: count.countTip,
    line: `${Number(item.system?.weight6 ?? 0)}/6 st · ${Number(item.system?.cost ?? 0)} gp`,
    controls: {
      fill: owner
        ? [
            { action: "itemEdit", icon: "fa-solid fa-edit", title: label("ACKS.Edit"), cls: "", attrs: "" },
            { action: "itemDelete", icon: "fa-solid fa-trash", title: label("ACKS.Delete"), cls: "", attrs: "" },
          ]
        : [],
      keep: [{ action: "itemUse", icon: "fa-solid fa-dice-d20", title: label("ACKS-CHARACTER.equipment.attack") }],
    },
  };
}

/** The uuid inside a stored content link, or null. */
const linkUuid = (link) => String(link ?? "").match(/@UUID\[([^\]]+)\]/)?.[1] ?? null;

/**
 * Build the Full Monster sheet class extending the system's monster sheet.
 * @param {typeof foundry.applications.api.ApplicationV2} Base  The system's monster sheet class.
 */
export function createFullMonsterSheet(Base) {
  return class FullMonsterSheet extends SecretsMixin(FrameMixin(Base)) {
    static DEFAULT_OPTIONS = {
      // no-scroll: this sheet scrolls at its PART root, not at `.window-content`.
      // The shared contract would move the scroller onto `.window-content`, which
      // is not a part — and ApplicationV2 restores scroll per part, so the body's
      // `scrollable: [""]` below would stop working. A sheet whose fields submit
      // on change needs the retention; the scroller lives in styles/lib-frame.css.
      classes: ["acks-ui", "acks", "actor-v2", "monster-v2", "acks-extras", FRAME_CLASS, "acks-extras-monster"],
      // Scalars overwrite up the chain: without this the system's opening size wins.
      position: { width: 900, height: "auto" },
      window: { resizable: true, contentClasses: [`${FRAME_CLASS}__content`] },
      actions: {
        ...ACTIONS,
        ...DISGUISE_ACTIONS,
        roll: FullMonsterSheet.#onRoll,
        itemUse: FullMonsterSheet.#onItemUse,
        reachStripSave: (_event, target) => pressStripSave(target),
        itemRunPress: (_event, target) => pressItemRun(target),
        itemRunCard: (_event, target) => openItemRunCard(target),
        pinRoll: FullMonsterSheet.#onPinRoll,
        hpCell: FullMonsterSheet.#onHpCell,
        moveMenu: FullMonsterSheet.#onMoveMenu,
        escapeMenu: FullMonsterSheet.#onEscapeMenu,
        freeMenu: freeMenuAction,
        senseMenu: FullMonsterSheet.#onSenseMenu,
        groupSelect: FullMonsterSheet.#onGroupSelect,
        employer: FullMonsterSheet.#onEmployer,
        serviceThrow: FullMonsterSheet.#onServiceThrow,
        serviceObedience: FullMonsterSheet.#onServiceObedience,
        serviceEmployer: FullMonsterSheet.#onEmployer,
        servicePay: FullMonsterSheet.#onServicePay,
        toggleCompensated: FullMonsterSheet.#onToggleCompensated,
        changeArt: FullMonsterSheet.#onChangeArt,
        editTags: FullMonsterSheet.#onEditTags,
        makeEncounter: FullMonsterSheet.#onMakeEncounter,
        organisation: FullMonsterSheet.#onOrganisation,
      },
    };

    /** Actions a read-only seat keeps: the frame's, the rolls and the menus, and what only opens or shows. */
    static VIEW_ACTIONS = new Set([...FRAME_VIEW_ACTIONS, ...DISGUISE_VIEW_ACTIONS, "roll", "moveMenu", "escapeMenu", "senseMenu", "groupSelect", "employer", "serviceEmployer", "itemShow", "toggleSummary", "dealTreasure", "organisation"]);

    /** The folded card is narrower than a character's: the rails and the portrait alone. */
    static FRAME_WIDTHS = Object.freeze({ open: 900, folded: 348 });

    static PARTS = {
      band: { template: `modules/${MODULE_ID}/templates/lib/frame/band.hbs` },
      body: { template: `${T}/body.hbs`, scrollable: [""] },
    };

    static TABS = { primary: { tabs: [...TAB_LIST], initial: "statblock" } };

    tabGroups = { primary: "statblock" };

    /** The frame's pass first, then the wiring of each inventory row's "Swigs left" box. */
    async _onRender(context, options) {
      await super._onRender(context, options);
      this._renderSteps([
        ["runRows", () => bindItemRunRows(this.element)],
        ["disguise", () => bindDisguiseSection(this)],
      ]);
    }

    /** Sheet-local state that survives the re-render every form change causes. */
    #ui = { moveRow: 0 };

    /** The Statblock of the last render — what the folded bar and the row ids read against. */
    #columns = null;

    /**
     * The `system.animal` subtree, or null on a plain monster; gates the
     * Animal tab.
     */
    get #animalData() {
      return this.actor.type === ANIMAL_SUBTYPE ? (this.actor.system?.animal ?? null) : null;
    }

    /**
     * The tab strip for this actor: no Animal tab without the subtree, no
     * Spells tab while the system's spellcasting is off (the base drops it),
     * and the active tab resolved onto one that exists.
     */
    _prepareTabs(group) {
      const tabs = super._prepareTabs(group);
      if (group !== "primary") return tabs;
      if (!this.#animalData) delete tabs.animal;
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

    /** @override */
    async _prepareContext(options) {
      // The escape figures are read only where the creature holds an escape condition or targets a web.
      await ensureEscapeFor(this.actor);
      let context = await super._prepareContext(options);
      const actor = this.actor;
      const editable = this.isEditable;
      const folded = this.folded;
      const extras = MonsterExtras.fromActor(actor);
      context.extras = extras;
      context.reachStrip = reachStripFor(actor);
      // Enrich the entry-prose fields the same way core enriches biography.
      // The raw value still drives editing; the enriched HTML is the display.
      // `relativeTo` resolves relative @UUID links; secrets are read by the
      // Judge only, as the system's own sheets read them.
      const TE = foundry.applications.ux.TextEditor.implementation;
      const desc = extras.description ?? {};
      context.enrichedDesc = Object.fromEntries(
        await Promise.all(
          ["appearance", "combat", "ecology", "encounterText", "lore", "notes"].map(async (k) => [
            k,
            await TE.enrichHTML(desc[k] ?? "", { relativeTo: actor, secrets: seesSecrets() }),
          ]),
        ),
      );
      // Split generic items into carried inventory vs. flagged spoils so the
      // two lists live on separate tabs (a monster can carry gear AND drop parts).
      const items = context.owned?.items ?? [];
      context.spoilItems = items.filter((i) => i.getFlag(MODULE_ID, "spoil"));
      context.carriedItems = items.filter((i) => !i.getFlag(MODULE_ID, "spoil"));
      // Each carried row's count view by item id: a row prints `×N` only above one.
      context.carriedCounts = Object.fromEntries(context.carriedItems.map((i) => [i._id, countView(i)]));
      // The Attacks tab's weapon rows take the same count view: a stack of several weapons prints `×N` beside its name.
      context.weaponCounts = Object.fromEntries((context.owned?.weapons ?? []).map((i) => [i._id, countView(i)]));
      // The Inventory tab's Weapons group: the same gear rows the character sheet's equipment tab draws.
      context.weaponGear = (context.owned?.weapons ?? []).map((i) => weaponGearRow(i, !!this.actor.isOwner));
      // Each inventory row's run state by item id: the tag, the line and, for an owner, the presses (`item-run-row-view.mjs`).
      const runRows = [...context.carriedItems, ...(context.owned?.armors ?? []), ...(context.owned?.clothes ?? [])];
      context.carriedRuns = Object.fromEntries(runRows.map((i) => [i._id, itemRunRowFor(i)]).filter(([, row]) => row));
      context.encumbrance = computeEncumbrance(actor, extras);
      context.choices = choices();
      // The Henchman tab's loyalty input holds the range this actor's own field does.
      context.loyaltyBounds = loyaltyBounds(actor.type);
      // The Deal button beside the Treasure type field: drawn to a seat that may create Cards (the pot it opens), and idle while the sheet states no letter.
      context.canDealTreasure = !!game.user?.can?.("CARDS_CREATE");
      context.dealTreasureOff = !letterOf(actor.system?.details?.treasure?.type);
      context.dealTreasureTip = localize(context.dealTreasureOff ? "ACKS-TREASURE.monster.dealNone" : "ACKS-TREASURE.monster.dealTip");
      // The Body Form select: the imported rows, or a disabled blank one.
      const bodyForm = bodyFormView(extras.bodyForm, loc);
      context.bodyForm = bodyForm;
      context.scores = CFG.ABILITY_SCORES;
      // The placeholder of a blank attribute: the imported default, or nothing.
      context.defaultScore = defaultScore() ?? "";
      context.ages = CFG.AGE_CATEGORIES;
      context.x = `flags.${MODULE_ID}.${FLAG_EXTRAS}`;
      // The Animal tab. `training` falls back to the schema initial so a blank
      // string still selects a row.
      const animal = this.#animalData;
      context.animal = animal
        ? {
            training: animal.training || "untrained",
            mountable: !!animal.mountable,
            trainingChoices: ANIMAL_TRAINING,
            imported: !!actor.flags?.[MODULE_ID]?.cookbook,
          }
        : null;
      // Pre-localized save rows for the Classification tab; each logical save
      // is the system's own key.
      // The inputs show the STORED targets (a submit writes them back), as the
      // row Saves As resolves to fills them: see `save-progressions.mjs`.
      const saveKeys = Object.fromEntries(SAVE_KEYS.map((k) => [k, k]));
      const saveAs = extras.saveAs ?? {};
      const saveRow = monsterSaveRow(saveAs);
      const saveCite = saveRow ? monsterSaveCite(saveAs.class) : null;
      const saveFrom = saveRow
        ? loc("hint.saveFrom", { class: labelOf(CFG.SAVE_CLASSES, saveAs.class), level: saveAs.level, page: saveCite ? ` · ${saveCite}` : "" })
        : "";
      const targets = saveTargetView({ held: storedSaves(actor), initials: saveInitials(actor), row: saveRow });
      context.saveRows = SAVE_KEYS.map((logical) => {
        const key = saveKeys[logical];
        const t = targets[key];
        const tip = !saveRow ? "" : t.overridden ? loc("hint.saveHand", { value: t.rowValue, from: saveFrom }) : t.blank ? loc("hint.saveFill", { value: t.rowValue, from: saveFrom }) : saveFrom;
        return {
          key,
          value: t.value,
          overridden: t.overridden,
          canReset: t.overridden && editable,
          tip: game.i18n.localize(`ACKS.saves.${key}.long`),
          inputTip: tip,
          resetTip: loc("hint.saveReset", { value: t.rowValue }),
          label: game.i18n.localize(`ACKS.saves.${key}.long`),
        };
      });
      // A class named with no imported row for its level: the page that prints the tables, nothing in place of a figure.
      context.noSaveProgression = !!saveAs.class && !saveRow;
      const def = extras.defenses ?? {};
      context.selected = {
        types: Array.from(extras.types ?? []),
        vision: Array.from(extras.vision ?? []),
        immDamage: Array.from(def.immunities?.damage ?? []),
        resDamage: Array.from(def.resistances?.damage ?? []),
        susDamage: Array.from(def.susceptibilities?.damage ?? []),
        immEffects: Array.from(def.immunities?.effects ?? []),
        resEffects: Array.from(def.resistances?.effects ?? []),
        susEffects: Array.from(def.susceptibilities?.effects ?? []),
        immConditions: Array.from(def.immunities?.conditions ?? []),
        resConditions: Array.from(def.resistances?.conditions ?? []),
        susConditions: Array.from(def.susceptibilities?.conditions ?? []),
      };
      // The page the creature's own entry cites: the pointer a susceptibility's
      // figures carry as their tooltip, read or blank (`ui-tooltips.md`).
      context.susCite = itemCite(actor);
      // The base prepares the effects list only for its own effects PART; the
      // body includes that template, so the list is prepared here.
      if (typeof this._prepareEffectsContext === "function") context = await this._prepareEffectsContext(context);
      // Each held condition with a way out, above the system's effects list: one Escape button per cause, for its owner.
      context.escapeRows = actor.isOwner ? escapeEntries(actor).map((entry) => ({ id: entry.id, title: entry.title, line: holderLine(actor, entry), tip: game.i18n.format("ACKS-EQUIPMENT.escape.buttonTip", { condition: entry.title }) })) : [];

      // The frame: the snapshot, the Statblock, the band, the rails, the pins.
      const snap = this.#snapshot(extras, context, saveKeys);
      const statblock = statblockColumns(snap, loc);
      // A figure the import's picture read left unread draws blank while the actor still holds core's value.
      // The stored value is the one asked: an effect that moves the prepared figure (a worn item's bonus to AC or a save) does not make it read.
      blankUnreadRows(statblock.columns, blankedFigures(extras.derived?.unread, (p) => foundry.utils.getProperty(actor._source ?? actor, p)), saveKeys);
      this.#columns = statblock.columns;
      const tabs = this.#frameTabs(context);

      const bio = String(extras.description?.appearance ?? "");
      const art = {
        img: actor.img,
        alt: actor.name,
        changeTitle: loc("frame.tools.changeArt"),
        overline: [...snap.typeLabels, snap.sizeLabel, bodyForm.label, actor.system?.details?.alignment].filter(Boolean).join(" · "),
        prose: context.enrichedDesc.appearance,
        proseSource: bio,
        proseField: `${context.x}.description.appearance`,
        tags: [
          actor.system?.details?.alignment ? String(actor.system.details.alignment) : null,
          snap.sizeLabel ? loc("frame.art.size", { size: snap.sizeLabel }) : null,
          snap.lairChance != null ? loc("frame.art.lair", { n: num(snap.lairChance) }) : null,
          snap.treasure.type ? loc("frame.art.treasure", { type: snap.treasure.type }) : null,
          snap.intelligenceLabel || null,
          snap.savesAs ? loc("frame.art.savesAs", snap.savesAs) : null,
        ].filter(Boolean),
      };

      const employer = snap.employer;
      const pendingCalamity = !!employer && !!actor.getFlag(MODULE_ID, FLAG_RECORD)?.special?.pendingCalamity;
      return Object.assign(context, {
        editable,
        folded,
        frame: { tabs, folded },
        cells: this.#railCells(snap),
        disguise: disguiseSection(this),
        band: {
          glyph: {
            icon: bodyFormIcon(bodyForm.label ? extras.bodyForm : ""),
            action: "goTab",
            attrs: attr({ tab: "classification" }),
            title: loc("frame.glyphTitle", { form: bodyForm.label || bodyForm.tip }),
          },
          rank: snap.hdText ? loc("frame.hd", { hd: snap.hdText }) : "",
          rankTitle: loc("frame.hdTitle"),
          ...bandIdentity(actor, editable),
          folded,
          chips: [
            ...(employer
              ? [{
                  action: "goTab",
                  attrs: attr({ tab: "henchman" }),
                  icon: "fa-solid fa-handshake",
                  label: employer.name,
                  title: loc(pendingCalamity ? "frame.inServicePending" : "frame.inServiceTitle"),
                  dot: pendingCalamity,
                }]
              : []),
            freeChip(actor),
            disguiseChip(actor, "description"),
          ].filter(Boolean),
          bar: null,
          reading: { label: loc("frame.xpAward", { xp: num(actor.system?.details?.xp) }), title: loc("frame.xpTitle") },
        },
        foldTitle: folded ? frameLoc("fold.open") : frameLoc("fold.close"),
        tabsLabel: loc("frame.tabsLabel"),
        art,
        statblock: { columns: statblock.columns, intro: loc("statblock.intro") },
        service: buildServicePanel(actor, { pins: sheetFlag(actor).pins ?? [] }),
        pins: this.#pinBar(statblock.columns),
        sheetTools: TOOLS.filter((t) => !t.judge || game.user.isGM).map((t) => ({ key: t.key, action: t.action, icon: t.icon, title: loc(`frame.tools.${t.title ?? t.key}`) })),
      });
    }

    /** The tab strip as the frame partial draws it, with the counts the lists carry. */
    #frameTabs(context) {
      const counts = {
        attacks: context.owned?.weapons?.length ?? 0,
        abilities: context.abilities?.length ?? 0,
        inventory: (context.carriedItems?.length ?? 0) + (context.owned?.armors?.length ?? 0) + (context.owned?.clothes?.length ?? 0),
        spoils: context.spoilItems?.length ?? 0,
        effects: Object.values(context.effects ?? {}).reduce((n, c) => n + (c?.effects?.length ?? 0), 0),
      };
      return Object.values(context.tabs ?? {}).map((t) => ({
        key: t.id,
        label: localize(t.label),
        active: !!t.active,
        cssClass: t.active ? "active" : "",
        n: counts[t.id] || 0,
        p: 0,
        pTitle: "",
      }));
    }

    /**
     * What the frame reads off the actor, in one plain object the pure model
     * takes: the throws and their targets, the attack routines, the readings,
     * the load, the defences and the spell slots.
     */
    #snapshot(extras, context, saveKeys) {
      const actor = this.actor;
      const sys = actor.system ?? {};
      const sec = extras.secondary ?? {};
      const enc = context.encumbrance;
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
        ...(silverFlawToo && b?.silverFlaw ? [loc("field.silverFlaw")] : []),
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
        surpriseAvoid: sys.surprise?.avoidsurprise,
        encounter: { dungeon: side("dungeon", sys.details?.appearing?.d), wilderness: side("wilderness", sys.details?.appearing?.w) },
        lairChance: extras.encounter?.lairChance,
        treasure: { type: sys.details?.treasure?.type ?? "", linked: !!sys.details?.treasure?.table },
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
          rollable: !!a.system?.roll,
          target: a.system?.rollTarget ?? null,
          line: [
            flagsOf(a).abilityCategory ? String(flagsOf(a).abilityCategory) : "",
            flagsOf(a).usage ? printedFrequencyText(flagsOf(a).usage, flagsOf(a).usageText) || localize(CFG.USAGE?.[flagsOf(a).usage]?.label ?? "") : "",
          ]
            .filter(Boolean)
            .join(" · "),
        })),
        speeds: (extras.speeds ?? []).map((s) => ({ type: s.type, label: labelOf(CFG.MOVEMENT_TYPES, s.type), combat: s.combat, run: s.run, hover: !!s.hover })),
        vision: Array.from(extras.vision ?? []).map((k) => ({ key: k, label: labelOf(CFG.VISION_TYPES, k) })),
        lightlessRange: extras.lightlessRange,
        otherSenses: (extras.otherSenses ?? []).map((s) => ({ label: labelOf(CFG.SENSE_TYPES, s.type), range: s.range, note: s.note ?? "" })),
        // A rider with no known weight is left out of the snapshot: its row prints a figure.
        load: { stone: enc.stone, normal: enc.normal, max: enc.max, maxMultiple: enc.maxMultiple, rider: enc.rider?.stone == null ? null : enc.rider },
        defenses: { immune: band(def.immunities, true), resist: band(def.resistances, true), susceptible: band(def.susceptibilities, false) },
        spells: { enabled: !!sys.spells?.enabled, casterClass: extras.spellcasting?.class ?? "", casterLevel: extras.spellcasting?.level, slots },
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
        { key: "reaction", action: "rollReaction", cls: "is-btn", icon: "fa-solid fa-comments", title: loc("frame.rail.reaction") },
        ...saves.map((c) => ({
          key: `save-${c.key}`,
          action: "roll",
          attrs: attr({ roll: `save:${c.key}` }),
          cls: "",
          title: loc("frame.rail.save", { name: snap.saveLabels[c.key], target: c.target }),
          icon: c.icon,
          big: true,
        })),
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
          attrs: owner ? "" : attr({ tab: "classification" }),
          cls: hp.zero ? "is-bad" : hp.on ? "is-on" : "",
          fill: hp.pct,
          title: hp.zero ? loc("frame.rail.hpZero") : loc(owner ? "frame.rail.hp" : "frame.rail.hpTab", { value: num(snap.hp.value), max: num(snap.hp.max) }),
          inside: { icon: "fa-solid fa-heart", n: hp.n },
        },
        { key: "ac", cls: "", title: derivationTips(snap, loc).acTip || loc("frame.rail.ac", { n: num(snap.ac) }), inside: { icon: "fa-solid fa-shield-halved", n: num(snap.ac) } },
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
          inside: { icon: "fa-solid fa-hand-fist", n: attackThrow.cell },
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
        rolls: rows.map((r) => ({ id: r.id, label: r.label, value: r.value, eq: false, post: !!r.post, title: r.post ? frameLoc("post") : r.value || r.line })),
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
      const [kind, a] = String(id).split(":");
      const sys = actor.system ?? {};
      const skipDialog = skipDialogFor(event);
      switch (kind) {
        case "save": {
          if (sys.saves?.[a]?.value == null) {
            notifyGuidance("warn", game.i18n.format("ACKS-MONSTERS.notify.noSave", { save: a }));
            return false;
          }
          await actor.rollSave(a, { event });
          return true;
        }
        case "reaction":
          await actor.rollReaction({ event });
          return true;
        case "morale":
          await actor.rollMorale({ event });
          return true;
        case "loyalty":
          await actor.rollLoyalty({ event });
          return true;
        case "init": {
          // A token's synthetic actor answers for its own token's combatant, a linked actor for its own
          // (the world actor's sheet leaves out the combatants of unlinked tokens, as `Actor#rollInitiative` does).
          const combatants = (game.combat?.getCombatantsByActor(actor) ?? []).filter((c) => actor.isToken || c.actor === actor);
          if (combatants.length) {
            await game.combat.rollInitiative(combatants.map((c) => c.id));
            return true;
          }
          const formula = CONFIG.Combat?.initiative?.formula || "1d6 + @initiative.mod";
          await plainRoll(actor, formula, actor.getRollData?.() ?? sys, game.i18n.localize("ACKS.Initiative"));
          return true;
        }
        case "surprise": {
          const mod = num(a === "others" ? sys.surprise?.surpriseothers : sys.surprise?.avoidsurprise);
          await plainRoll(actor, `1d6 + ${mod}`, {}, game.i18n.localize(a === "others" ? "ACKS.SurpriseOthers" : "ACKS.AvoidSurprise"));
          return true;
        }
        case "enc": {
          // Core's roll hands the formula to `Roll`, which throws on a blank one.
          if (!sys.details?.appearing?.[a === "wilderness" ? "w" : "d"]) return false;
          await actor.rollAppearing({ event, check: a === "wilderness" ? "wilderness" : "dungeon" });
          return true;
        }
        case "lair": {
          const chance = lairChanceOf(actor);
          if (chance == null) return false;
          await plainRoll(actor, "1d100", {}, loc("statblock.row.lairFlavor", { n: num(chance) }));
          return true;
        }
        case "treasure": {
          const uuid = linkUuid(sys.details?.treasure?.table);
          const table = uuid ? await fromUuid(uuid) : null;
          if (!table?.draw) return false;
          await table.draw();
          return true;
        }
        case "hp":
          await ACTIONS.rollHitPoints.call(this);
          return true;
        case "hd":
          await actor.rollHitDice({ event });
          return true;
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
          await item.use({ skipDialog });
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
     * off the click. A spell's press also shows the busy mark while its cast
     * window is not yet open (`lib/busy-mark.mjs`).
     */
    static #onItemUse(event, target) {
      const id = target.closest(".item")?.dataset?.itemId;
      const item = id ? this.actor.items.get(id) : null;
      if (typeof item?.use !== "function") return;
      const options = { skipDialog: skipDialogFor(event) };
      if (item.type === "spell") useWithBusy(item, target, options);
      else void item.use(options);
    }

    static async #onRoll(event, target) {
      const id = target.dataset.roll;
      if (!id) return;
      try {
        await this.#rollById(id, event);
      } catch (err) {
        console.error(`${MODULE_ID} | roll ${id} failed`, err);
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

    /** The ways out of one held condition (`escapeMenuItems`), each pressed for this creature. */
    static async #onEscapeMenu(event, target) {
      if (!escapeTablesReady()) await ensureEscapeTables();
      const items = escapeMenuItems(this.actor, { effectId: target.dataset.effectId });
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

    /** Alignment and the XP award, the two tags the art row prints that have no other pen on the frame. */
    static async #onEditTags() {
      const d = this.actor.system?.details ?? {};
      const Dialog = foundry.applications.api.DialogV2;
      const options = Object.keys(choices().alignment)
        .map((k) => `<option value="${k}" ${k === d.alignment ? "selected" : ""}>${foundry.utils.escapeHTML(k)}</option>`)
        .join("");
      const content =
        `<div class="form-group"><label>${game.i18n.localize("ACKS.details.alignment")}</label><div class="form-fields"><select class="acks-input" name="alignment"><option value=""></option>${options}</select></div></div>` +
        `<div class="form-group"><label>${game.i18n.localize("ACKS.details.experience.award")}</label><div class="form-fields"><input class="acks-input" type="number" name="xp" value="${foundry.utils.escapeHTML(String(d.xp ?? ""))}"></div></div>`;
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
        ...(Number.isFinite(result.xp) ? { "system.details.xp": result.xp } : {}),
      });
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
     * The five save targets take the row the submitted Saves As resolves to
     * (`saveTargetWrites`): a figure typed in this submit stands as typed.
     * @override
     */
    _prepareSubmitData(event, form, formData, updateData) {
      const submitData = super._prepareSubmitData(event, form, formData, updateData);
      const path = `flags.${MODULE_ID}.${FLAG_EXTRAS}`;
      const storedAs = this.actor.getFlag(MODULE_ID, FLAG_EXTRAS)?.saveAs ?? {};
      const raw = foundry.utils.getProperty(submitData, path);
      if (raw && typeof raw === "object") {
        const stored = foundry.utils.deepClone(this.actor.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {});
        const merged = foundry.utils.mergeObject(stored, raw, { inplace: false, overwrite: true, insertKeys: true });
        let cleaned;
        try {
          cleaned = MonsterExtras.normalize(merged);
        } catch (err) {
          console.error(`${MODULE_ID} | extras normalization failed; saving merged data as-is`, err);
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
      return submitData;
    }
  };
}
