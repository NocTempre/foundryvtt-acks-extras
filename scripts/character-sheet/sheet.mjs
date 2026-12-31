/* global foundry, game, ui, canvas, ChatMessage */
/**
 * The ACKS character sheet — this module's own window for a character. Its
 * shape is fixed: the title band is the window header, the art row carries
 * the two rails around the portrait, and everything else is a tab.
 *
 * Three layers, and this file is only the outermost:
 *   snapshot.mjs + tabs/*.mjs   read the actor into plain data
 *   view-model.mjs              decides what the frame shows (pure, tested offline)
 *   sheet.mjs                   binds the decisions to Foundry — the form, the
 *                               actions, the drops, the menus, the window chrome
 *
 * The window chrome, the fold, the rail menus and the pins are the lib
 * frame's (`lib/frame.mjs`): the band part renders into the window content
 * and is then MOVED into Foundry's `.window-header`, so the header stays the
 * drag handle and keeps its buttons while the band's name field lives in the
 * form.
 *
 * Registered at ready as the default for `character` (module.mjs); the
 * system's own sheet stays registered and Sheet Config switches back.
 */
import { MODULE_ID, LANG, LIST_TABS, SHEET_CLASS, SHEET_FLAG, TOOL_CELLS, TRAINING_VIEW_FLAG, MOVE_MODES, TAB_ORDER } from "./constants.mjs";
import { bandClassFigure } from "./band-class-figure.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { RenderMemo } from "../lib/rules/render-memo.mjs";
import { loadable } from "../lib/rules/rule-set.mjs";
import { SETTING_LIVING } from "../henchmen/constants.mjs";
import { askCoreHook, countKey, docOf, makeLoc, libStorage, toNum as num } from "../lib/util.mjs";
import { cycleSpell, droppedList, forgetSpell, learnOnList, madeForList, pressStudy, seatOf, showLevel, switchOf, toggleRepertoire } from "./sheet-spells.mjs";
import { listTraditions } from "../magic/cast-capacity.mjs";
import { deitySockets, pressDeity, pressKnown } from "../magic/spell-known-live.mjs";
import { bindSockets } from "../lib/document-socket.mjs";
import { EditModeMixin } from "../lib/edit-mode.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { HEAL_RATE_FLAG, typedRate } from "../lib/heal-rate.mjs";
import { pressAbility } from "../magic/ability-cast.mjs";
import { SLOT_PRESS, spendOnPower } from "../classes/slot-use.mjs";
import { senseSignatures } from "../magic/signature-live.mjs";
import { FRAME_CLASS, FRAME_LANG_PREFIX, FRAME_VIEW_ACTIONS, FrameMixin } from "../lib/frame.mjs";
import { SUMMON_FLAG, summonerOf, bareSummonAllowed } from "../lib/summons-logic.mjs";
import { DISGUISE_ACTIONS, DISGUISE_VIEW_ACTIONS, bandIdentity, bindDisguiseSection, disguiseSection } from "../lib/actor-disguise-sheet.mjs";
import { promptSummon, promptDismiss } from "../lib/summons.mjs";
import { castSummon } from "../magic/cast-summon.mjs";
import { bindFormulaList } from "../magic/formula-list.mjs";
import { snapshotFrame, sheetFlag, saveLabel, saveSystemKey, partyOf, currentScene, castOf, summonsOnScene } from "./snapshot.mjs";
import { buildFrameModel, xpBar, signed, nextAcMode, partyMenuModel, castMenuModel, castTrackerKey, castTrackers, castTrackerShape, standingBySpell } from "./view-model.mjs";
import { rollInventory, rollById } from "./rolls.mjs";
import { rollHasBoard } from "../lib/sheet-throws.mjs";
import { characterSheetSets } from "./rules.mjs";
import { escapeEntries, escapeMenuOf, freeChip, freeMenuAction } from "../equipment/escape.mjs";
import { buildEquipmentTab, GEAR_TAB_TEMPLATES } from "../equipment/gear-tab.mjs";
import { GEAR_TAB_ACTIONS, GEAR_TAB_VIEW_ACTIONS, bindGearTab, dropOnGearTab, gearWatchList, notePileReach, openPilesOf, pinDroppedPlace } from "../equipment/gear-tab-actions.mjs";
import { pickChanged, PicksMixin } from "../lib/picks.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { SecretsMixin, seesSecrets } from "../lib/secrets.mjs";
import { buildStatsTab, startOf } from "./tabs/stats.mjs";
import { buildClassTab } from "./tabs/class.mjs";
import { buildAbilitiesTab } from "./tabs/abilities.mjs";
import { buildMagicTab } from "./tabs/magic.mjs";
import { waitingCount } from "../markets/apps/trader-views.mjs";
import { buildTraderTab, bindTraderTab, traderTabShown, TRADER_TAB_ACTIONS } from "../markets/apps/trader-tab.mjs";
import { FOLLOWERS_VIEWS, buildFollowersTab } from "./tabs/followers.mjs";
import { buildNotesTab } from "./tabs/notes.mjs";
import { FAVOR_ACTIONS, REGARD_VIEW_ACTIONS, openRows } from "../influence/regard-actions.mjs";
import { buildEffectsTab, heroicFateOn } from "./tabs/effects.mjs";
import { homelandLanguageNote, readVitals, vitalsFields, vitalsTags, wireVitals } from "./vitals-form.mjs";
import { ageFields, ageTag, readAge, readOldAgeDue, wireAge } from "./age-form.mjs";
import { writeAgeEffect } from "./age-effect.mjs";
import { setOldAgeDue } from "./old-age.mjs";
import { setWoundDue } from "./wound-death.mjs";
import { addBareWound, applyRow, holdsMechanics, isWoundEffect, pickPrime, recordWoundLoyalty, setWoundTier, woundDeleteOptions } from "./wounds.mjs";
import { startingAgeOf } from "../classes/starting-age.mjs";
import { raceDocuments } from "../classes/builder.mjs";
import { BLOOD_ICON } from "../lib/looks.mjs";
import { settleHomelandLanguage } from "../classes/languages.mjs";
import { homelandOf, vitalsOf } from "../lib/vitals.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { drawItem, sheatheItem, prepareTorch } from "../equipment/actions.mjs";
import { clearCharacterDie } from "../equipment/unarmed-keep.mjs";
import { cycleGrip, getLoadout } from "../equipment/loadout.mjs";
import { runSwitch } from "../equipment/weapon-set-actions.mjs";
import { menuEntries } from "../equipment/weapon-set-view.mjs";
import { declareLightAction, lightTypeOf } from "../equipment/sheet.mjs";
import { containedIn } from "../equipment/containers.mjs";
import { skipDialogFor } from "../lib/roll-dialog.mjs";
import { useWithBusy } from "../lib/busy-mark.mjs";
import { openClassPicker } from "../classes/assign-app.mjs";
import { openLevelUp, rerollHitPoints, rerollRefusal } from "../classes/levelup.mjs";
import { hitPointAuditText } from "../classes/hitpoints.mjs";
import { reopenChargen } from "../classes/reopen-chargen.mjs";
import { openLegacy } from "../classes/legacy.mjs";
import { setActorPath } from "../classes/paths.mjs";
import { electDamageBonus } from "../classes/apply.mjs";
import { classForActor, classForActorAsync } from "../classes/registry.mjs";
import { FLAG_CLASSES } from "../classes/constants.mjs";
import { castingStripElement, ceremonyElement, pressBed } from "../classes/casting.mjs";
import { BOARD_ACTIONS, boardContext, socketItem } from "./board-actions.mjs";
import { boardPins } from "./board.mjs";
import { toggleTraining, toggleTrainingShortcut, resetTraining } from "../classes/training.mjs";
import { nextTrainingView, TRAINING_VIEWS } from "../equipment/training-view.mjs";
import { LANGUAGE_ACTIONS } from "../abilities/language-slots.mjs";
import { addProficiency } from "../abilities/add-proficiency.mjs";
import { openRosterApp } from "../henchmen/apps/roster-app.mjs";
import { dismissMonster } from "../henchmen/apps/hirelings-grid.mjs";
import { dismissHireling } from "../henchmen/engine/dismiss.mjs";
import { openLoyaltyRoll, openObedienceRoll, payWagesFor, setPermanentCompensated } from "../henchmen/engine/events.mjs";
import { buildServicePanel, wageLineKey } from "../henchmen/service-view.mjs";
import { CAMPAIGN_ACTIONS } from "../classes/campaign-xp.mjs";
import { buildEarningsSection, EARNINGS_ACTIONS } from "../henchmen/apps/earnings.mjs";
import { buildLivingSection, LIVING_ACTIONS, livingClockKey } from "../henchmen/apps/living-expenses.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";
import { serviceNodes, serviceReads } from "../henchmen/engine/service-tree.mjs";
import { ORG_ACTIONS, serviceChartContext, serviceLocationsContext } from "../lib/org-chart-ui.mjs";
import { getManager } from "../henchmen/acks-adapter.mjs";
import { hirelingRoster, inService } from "../lib/actor-read.mjs";
import { spellSourcesReady } from "../lib/spell-sources.mjs";
import { mountOf, ride } from "../lib/mount.mjs";
import { ITEM_TYPE, ACTOR_TYPE } from "../lib/vocab.mjs";
import { reachStripFor, pressStripSave } from "../lib/item-run-strip.mjs";
import { bindItemRunRows, openItemRunCard, pressHasBoard, pressItemRun } from "../lib/item-run-row-view.mjs";
import { asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { onOpenLedger } from "../lib/ledger.mjs";
import { TabGroupsMixin } from "../lib/tab-groups.mjs";
import { FLAG_ERODES } from "../classes/zero-level.mjs";

/** @typedef {{class?: string, title?: string, xp?: {value?: number, next?: number}, age?: number, biography?: string, alignment?: string, fatepoints?: number}} StoredDetails The actor's stored `system.details` the band and the art row read. */
/** @typedef {{rulesUnloaded?: {set: unknown}[]}} RulesFailed The failed waits a render found. */
/**
 * What one render's table-reading parts share.
 * @typedef {object} SharedFrame
 * @property {{cls: {name: string, level: number}, cast: {records: unknown[]}, pins: string[], acMode: string, trader: boolean, tradeWaiting: number}} snap
 * @property {{tabs: {key: string}[], active: string, rails: {tools: {key: string}[]}}} frame
 * @property {{groups: unknown[]}} rolls
 * @property {unknown} loadout
 * @property {ReturnType<typeof buildMagicTab>} [magic]  the Magic group's data, built once for a render
 * @property {ReturnType<typeof buildEquipmentTab>} [gear]
 */

/**
 * What names an actor's class: the applied binding's uuid and key, and the typed class name.
 * @param {Actor} actor
 * @returns {string}
 */
const classBinding = (actor) => {
  const bound = /** @type {{uuid?: string, key?: string} | undefined} */ (actor.getFlag(MODULE_ID, FLAG_CLASSES));
  return [bound?.uuid ?? "", bound?.key ?? "", detailsOf(actor).class ?? ""].join("\u0000");
};

const { HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The actor's stored `system.details`.
 * @param {unknown} actor
 * @returns {StoredDetails}
 */
const detailsOf = (actor) => /** @type {{system?: {details?: StoredDetails}}} */ (actor).system?.details ?? {};
const { ActorSheetV2 } = foundry.applications.sheets;

const T = `modules/${MODULE_ID}/templates/character-sheet`;
/** The template that draws a tab: the list tabs share the first one's. */
const partOf = (/** @type {string} */ key) => `${T}/part-${LIST_TABS.includes(key) ? LIST_TABS[0] : key}.hbs`;
/** Every template the body includes as a partial, preloaded at init; the frame's own are the lib's. */
export const CHARACTER_SHEET_TEMPLATES = Object.freeze([
  ...["art", "nav", "strip", "rolls", "abilities", "purse", "stats", "targets", "training", "class", "magic", "casting", "spellbook", "spell-row", "spell-known", "service", "followers", "notes", "regard", "effects"].map((n) => `${T}/${n}.hbs`),
  ...new Set(TAB_ORDER.map(partOf)),
  ...GEAR_TAB_TEMPLATES,
]);

const loc = makeLoc(LANG);

/**
 * The lib organisation actions the Followers tab's Org chart and Locations views draw, by name:
 * never the whole of `ORG_ACTIONS`, whose `hirelingShow` would replace this sheet's own.
 */
const FOLLOWERS_ORG_ACTIONS = Object.freeze({
  orgOpen: ORG_ACTIONS.orgOpen,
  orgToggle: ORG_ACTIONS.orgToggle,
  orgExpandAll: ORG_ACTIONS.orgExpandAll,
  orgCollapseAll: ORG_ACTIONS.orgCollapseAll,
  orgSendOut: ORG_ACTIONS.orgSendOut,
  orgRecall: ORG_ACTIONS.orgRecall,
});
/** The chart's own looking actions (open a sheet, fold a branch), which stay live for a seat that cannot edit. */
const FOLLOWERS_ORG_VIEW_ACTIONS = Object.freeze(["orgOpen", "orgToggle", "orgExpandAll", "orgCollapseAll"]);

/** The frame's own strings — the fold, the pins, the roll verbs — are the lib's. */
const frameLoc = makeLoc(FRAME_LANG_PREFIX);

/** The token fields the party cell reads (`partyOf`); an update touching none of them leaves it as it was. */
const PARTY_TOKEN_KEYS = Object.freeze(["actorId", "actorLink", "name", "texture", "delta"]);

/** A movement figure in its mode's unit: feet for the round and turn scales, miles for the day. */
/** The corner mark of a slowed movement cell by its level: one chevron slowed, two badly slowed. */
const SLOWED_MARK = Object.freeze({ 1: "fa-solid fa-angle-down", 2: "fa-solid fa-angles-down" });
const moveFigure = (modeKey, value) => (MOVE_MODES.find((m) => m.key === modeKey)?.unit === "perDay" ? `${value} mi` : `${value}′`);
const enrich = (html, actor) =>
  foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", { relativeTo: actor, secrets: seesSecrets() });
/** `data-*` attributes for a cell or the band's glyph, rendered raw by the partial. */
/** A cast tracker cell's tooltip, which is also its accessible name. */
const trackerTip = (t) =>
  t.kind === "record" ? loc(`cast.track.${t.state}`, { name: t.name, clock: t.clock }) : loc("cast.track.more", { n: t.n });

const attr = (o) => Object.entries(o).map(([k, v]) => `data-${k}="${foundry.utils.escapeHTML(String(v))}"`).join(" ");

/** The ACKS character sheet: the window the file header describes, registered as the default for `character`. */
export class AcksCharacterSheet extends SecretsMixin(TabGroupsMixin(EditModeMixin(FrameMixin(WatchMixin(PicksMixin(RulesMixin(HandlebarsApplicationMixin(ActorSheetV2)))))))) {
  /** The frame's tables, loaded at each render and not awaited. */
  static RULE_SETS = [characterSheetSets.frame];

  static DEFAULT_OPTIONS = {
    // no-scroll: this sheet scrolls at its content box, the `is-parted` rule in
    // styles/lib-frame.css, which the shared contract would duplicate. The parts
    // are its siblings and a part's redraw replaces only that part, so the content
    // box keeps its scroll position through every render.
    classes: ["acks-ui", "acks-extras", FRAME_CLASS, SHEET_CLASS, "acks-extras-flush", "acks-extras-win--sheet", "acks-extras-least--pages"],
    position: { height: "auto" },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    window: { resizable: true, contentClasses: [`${FRAME_CLASS}__content`, "is-parted"] },
    actions: {
      ...DISGUISE_ACTIONS,
      openLedger: onOpenLedger,
      ...characterSheetSets.frame.actions({ roll: rollAction(AcksCharacterSheet.#onRoll, rollHasBoard), pinRoll: AcksCharacterSheet.#onPinRoll, editTags: AcksCharacterSheet.#onEditTags }),
      ...henchmenSets.pay.actions({
        payWages: AcksCharacterSheet.#onPayWages,
        serviceThrow: AcksCharacterSheet.#onServiceThrow,
        serviceObedience: AcksCharacterSheet.#onServiceObedience,
        servicePay: AcksCharacterSheet.#onServicePay,
        hirelingLoyalty: AcksCharacterSheet.#onHirelingLoyalty,
        hirelingMorale: AcksCharacterSheet.#onHirelingMorale,
      }),
      reachStripSave: rollAction((event, target) => pressStripSave(target, event)),
      itemRunPress: rollAction((event, target) => pressItemRun(target, event), pressHasBoard),
      itemRunCard: (_event, target) => openItemRunCard(target),
      clearUnarmedDie: AcksCharacterSheet.#onClearUnarmedDie,
      resetHealRate: AcksCharacterSheet.#onResetHealRate,
      pinItem: AcksCharacterSheet.#onPinItem,
      influence: AcksCharacterSheet.#onInfluence,
      mortalWounds: AcksCharacterSheet.#onMortalWounds,
      cycleAc: AcksCharacterSheet.#onCycleAc,
      moveMenu: AcksCharacterSheet.#onMoveMenu,
      escapeMenu: AcksCharacterSheet.#onEscapeMenu,
      freeMenu: freeMenuAction,
      gripMenu: AcksCharacterSheet.#onGripMenu,
      lightMenu: AcksCharacterSheet.#onLightMenu,
      formation: AcksCharacterSheet.#onFormation,
      partyMenu: AcksCharacterSheet.#onPartyMenu,
      castMenu: AcksCharacterSheet.#onCastMenu,
      changeArt: AcksCharacterSheet.#onChangeArt,
      writeAge: AcksCharacterSheet.#onWriteAge,
      source: AcksCharacterSheet.#onSource,
      modifiers: AcksCharacterSheet.#onModifiers,
      generateScores: AcksCharacterSheet.#onGenerateScores,
      rollHitDice: AcksCharacterSheet.#onRollHitDice,
      ...GEAR_TAB_ACTIONS,
      ...LIVING_ACTIONS,
      ...EARNINGS_ACTIONS,
      ...CAMPAIGN_ACTIONS,
      itemCreate: AcksCharacterSheet.#onItemCreate,
      proficiencyCreate: AcksCharacterSheet.#onProficiencyCreate,
      toggleTraining: AcksCharacterSheet.#onToggleTraining,
      toggleTrainingShortcut: AcksCharacterSheet.#onToggleTrainingShortcut,
      toggleBucket: AcksCharacterSheet.#onToggleBucket,
      trainingView: AcksCharacterSheet.#onTrainingView,
      trainingReset: AcksCharacterSheet.#onTrainingReset,
      classPick: AcksCharacterSheet.#onClassPick,
      classReopen: AcksCharacterSheet.#onClassReopen,
      classOpen: AcksCharacterSheet.#onClassOpen,
      levelUp: AcksCharacterSheet.#onLevelUp,
      legacy: AcksCharacterSheet.#onLegacy,
      abilityFilter: AcksCharacterSheet.#onAbilityFilter,
      pickLanguage: AcksCharacterSheet.#onPickLanguage,
      spellCast: rollAction(AcksCharacterSheet.#onSpellCast),
      spellDismiss: AcksCharacterSheet.#onSpellDismiss,
      spellRepertoire: AcksCharacterSheet.#onSpellRepertoire,
      spellKnown: rollAction(pressKnown),
      knownOpen: pressDeity,
      spellForget: AcksCharacterSheet.#onSpellForget,
      spellCycle: AcksCharacterSheet.#onSpellCycle,
      spellStudy: AcksCharacterSheet.#onSpellStudy,
      spellLevel: AcksCharacterSheet.#onSpellLevel,
      spellSignature: AcksCharacterSheet.#onSpellSignature,
      senseSignatures: rollAction(AcksCharacterSheet.#onSenseSignatures),
      abilityUse: rollAction(AcksCharacterSheet.#onAbilityUse),
      spellReset: AcksCharacterSheet.#onSpellReset,
      rest: rollAction(AcksCharacterSheet.#onRest),
      ...BOARD_ACTIONS,
      roster: AcksCharacterSheet.#onRoster,
      serviceEmployer: AcksCharacterSheet.#onServiceEmployer,
      toggleCompensated: AcksCharacterSheet.#onToggleCompensated,
      followersView: AcksCharacterSheet.#onFollowersView,
      hirelingShow: AcksCharacterSheet.#onHirelingShow,
      hirelingDelete: AcksCharacterSheet.#onHirelingDelete,
      relationshipOpen: AcksCharacterSheet.#onRelationshipOpen,
      relationshipDelete: AcksCharacterSheet.#onRelationshipDelete,
      erodesClear: AcksCharacterSheet.#onErodesClear,
      effectCreate: AcksCharacterSheet.#onEffectCreate,
      effectToggle: AcksCharacterSheet.#onEffectToggle,
      effectEdit: AcksCharacterSheet.#onEffectEdit,
      effectDelete: AcksCharacterSheet.#onEffectDelete,
      woundAdd: AcksCharacterSheet.#onWoundAdd,
      woundDelete: AcksCharacterSheet.#onWoundDelete,
      woundApply: AcksCharacterSheet.#onWoundApply,
      woundLoyalty: AcksCharacterSheet.#onWoundLoyalty,
      ...TRADER_TAB_ACTIONS,
      ...FAVOR_ACTIONS,
      ...REGARD_VIEW_ACTIONS,
      ...FOLLOWERS_ORG_ACTIONS,
    },
  };

  /**
   * Actions that only LOOK — open a menu or another window, make a roll as
   * the system's own sheet lets an observer — beside the frame's fold and
   * tab change, and so stay live on a sheet the viewer cannot edit.
   */
  static VIEW_ACTIONS = new Set([
    ...FRAME_VIEW_ACTIONS, ...DISGUISE_VIEW_ACTIONS, ...GEAR_TAB_VIEW_ACTIONS,
    "roll", "moveMenu", "escapeMenu", "cycleAc", "abilityFilter", "toggleBucket", "trainingView", "spellLevel", "boardCell", "showPortraitArtwork", "formation", "partyMenu", "influence",
    "hirelingShow", "relationshipOpen", "classOpen", "legacy", "effectEdit", "source",
    "serviceEmployer", "followersView", ...FOLLOWERS_ORG_VIEW_ACTIONS, ...Object.keys(REGARD_VIEW_ACTIONS),
  ]);

  /** The title band, then the art row, the tab strip and one part for each tab: siblings in the window content. */
  static PARTS = {
    band: { template: `modules/${MODULE_ID}/templates/lib/frame/band.hbs` },
    art: { template: `${T}/art.hbs` },
    nav: { template: `${T}/nav.hbs` },
    // no-scroll: a part's classes, not a window's; the pane scrolls at its own root.
    ...Object.fromEntries(TAB_ORDER.map((key) => [key, { template: partOf(key), classes: ["tab", "acks-tab-panel", "acks-extras-frame__panel"], scrollable: LIST_TABS.includes(key) ? [".acks-extras-magic__level"] : ["", ".acks-extras-frame__list"] }])),
  };

  /** The part the "In reach of" strip and the Free chip stand on. */
  static REACH_PART = "rolls";

  /** The tabs' groups down the side (lib/tab-groups.mjs). */
  static TAB_GROUPS = [
    { id: "rolls", icon: "fa-dice-d20", label: "ACKS-LIB.tabGroup.rolls", tabs: ["rolls", "stats", "targets", "training", "effects"] },
    { id: "class", icon: "fa-staff acks-extras-gi--spears", label: "ACKS-LIB.tabGroup.class", tabs: ["class", "abilities"] },
    { id: "magic", icon: "fa-star-shooting acks-extras-gi--star-swirl", label: "ACKS-LIB.tabGroup.magic", tabs: [...LIST_TABS, "casting", "spellbook"] },
    { id: "gear", icon: "fa-backpack acks-extras-gi--knapsack", label: "ACKS-LIB.tabGroup.gear", tabs: ["equipment", "purse", "trade"] },
    { id: "people", icon: "fa-user-group", label: "ACKS-LIB.tabGroup.people", tabs: ["service", "followers"] },
    { id: "notes", icon: "fa-note-sticky", label: "ACKS-LIB.tabGroup.notes", tabs: ["notes", "disguise"] },
  ];

  tabGroups = { primary: "rolls" };

  /** Sheet-local state that survives the re-render every form change causes. */
  #ui = { moveMode: "exploration", abilityFilter: "all", openBuckets: new Set(), followersView: "cards" };

  /** @type {Map<string, number>} The spell level each list's tab shows. */
  #levels = new Map();

  /** The roll inventory of the last render — what the folded bar and the row ids read against. */
  #rolls = null;

  /** The wage line's figures at the last render (`wageLineKey`). */
  #wageLine = null;

  /** Where the living expenses' month stood at the last render (`livingClockKey`). */
  #livingKey = null;

  /** Which casts the tracker cells stood for at the last render (`castTrackerShape`). */
  #castShape = "";
  /** The cast column's tracker fills at the last render or paint (`castTrackerKey`). */
  #castKey = "";

  /* -------------------------------------------- */
  /*  State                                        */
  /* -------------------------------------------- */

  /** The hirelings, summons, places and mount this sheet shows off other documents. */
  #related() {
    const ids = new Set(hirelingRoster(this.actor).map((h) => h.id));
    for (const p of libStorage()?.providers?.() ?? []) ids.add(p.id);
    const mount = mountOf(this.actor);
    if (mount) ids.add(mount.id);
    for (const t of currentScene()?.tokens ?? []) if (t.actorId && summonerOf(t.actor) === this.actor.uuid) ids.add(t.actorId);
    return ids;
  }

  /** @override */
  _watchList() {
    const related = (doc) => doc?.documentName === "Actor" && doc.id !== this.actor.id && this.#related().has(doc.id);
    const watchMine = (actor) => actor?.id === this.actor.id;
    // The party cell counts tokens on the scene, so the scene's tokens, the
    // scene change itself and the formation record all re-count it.
    const watchToken = (doc) => doc?.parent?.id === currentScene()?.id;
    // Of a token's own changes the cell reads only which actor it is, what it
    // is called and shows, and an unlinked token's actor data (whose summons it
    // is). A move changes none of those and is nearly every token update on a
    // live scene; answering every one would re-render every open sheet on every
    // seat. The tab's own move test is `gearWatchList`'s.
    const watchTokenUpdate = (doc, changes) => PARTY_TOKEN_KEYS.some((k) => k in (changes ?? {})) && watchToken(doc);
    const watchSetting = (setting) => [`${MODULE_ID}.formations`, `${MODULE_ID}.${SETTING_LIVING}`].includes(setting?.key);
    // The wage line counts days on the world's clock. Nearly every advance of
    // the clock leaves the line reading what it read, so only one that
    // changes its figures re-renders. The cast column's trackers run down on
    // the same clock: a fill or a clock that moved is drawn on the cells in
    // place, because a running clock moves one every few seconds and a
    // re-render closes an open menu; a tracker that came or went re-renders.
    // The actor's own effects and spells re-render the sheet through core, so
    // no hook of theirs is watched here.
    const watchClock = () => {
      if (this.#wageLine !== null && wageLineKey(this.actor) !== this.#wageLine) return true;
      if (livingClockKey(this.actor) !== this.#livingKey) return true;
      const records = castOf(this.actor).records;
      const key = castTrackerKey(records);
      if (key === this.#castKey) return false;
      const trackers = castTrackers(records);
      if (castTrackerShape(trackers) !== this.#castShape || !this.#paintTrackers(trackers)) return true;
      this.#castKey = key;
      return false;
    };
    return [
      ...gearWatchList(this, { related }),
      ["createToken", watchToken], ["updateToken", watchTokenUpdate], ["deleteToken", watchToken],
      ["canvasReady"], ["createSetting", watchSetting], ["updateSetting", watchSetting],
      ["acksExtras.lightChanged", watchMine], ["acksExtras.roleChanged", watchMine],
      ["updateCombat"], ["deleteCombat"],
      ["updateWorldTime", watchClock],
    ];
  }

  /* -------------------------------------------- */
  /*  Context                                      */
  /* -------------------------------------------- */

  /** The frame's work every table-reading part shares, built once for a render (`_rulesShared`). */
  #shared = new RenderMemo();

  /** The class a render reads, loaded back where an eviction took it (`classForActorAsync`). */
  #classLoad = loadable("class", () => this.#loadFor("class", () => classForActorAsync(this.actor)), () => this.#boundTo("class"));

  /** What the Rolls tab lists a self-cast by: the castable-spell sources, readied once for this window. */
  #spellsLoad = loadable("spell sources", () => this.#loadFor("spells", () => spellSourcesReady(this.actor, { viewer: game.user })), () => this.#boundTo("spells"));

  /**
   * The class binding each load ran for, by load: a load is held while the binding it ran for is the actor's now.
   * @type {Record<string, string>}
   */
  #loadedFor = {};

  /**
   * Run a load of `name` and note the class binding it ran for.
   * @param {"class" | "spells"} name
   * @param {() => Promise<unknown>} load
   * @returns {Promise<unknown>}
   */
  async #loadFor(name, load) {
    const binding = classBinding(this.actor);
    const loaded = await load();
    this.#loadedFor[name] = binding;
    return loaded;
  }

  /**
   * Whether the load of `name` ran for the actor's current class binding.
   * @param {"class" | "spells"} name
   * @returns {boolean}
   */
  #boundTo(name) {
    return this.#loadedFor[name] === classBinding(this.actor);
  }

  /**
   * What each part waits on that is not a table: the class and the spell sources. The band, the Notes tab and the Service tab wait on nothing; the tables a part reads are found by the render.
   * @override
   */
  _ruleParts() {
    const base = [this.#classLoad, this.#spellsLoad];
    return {
      art: base,
      nav: base,
      rolls: base,
      abilities: base,
      equipment: base,
      purse: base,
      stats: base,
      training: base,
      class: base,
      magic: base,
      trade: base,
      followers: base,
      effects: base,
    };
  }

  /** @override */
  async _prepareContext(options) {
    // The band, the fold and the strings read the actor alone; every table a part reads is read in `_prepareRulesPart`, once its waits have settled.
    const context = await super._prepareContext(options);
    const editable = this.isEditable;
    const folded = this.folded;
    return Object.assign(context, {
      actor: this.actor,
      editable,
      editing: this.editing,
      isGM: game.user.isGM,
      folded,
      band: this.#bandContext(editable, folded),
      foldTitle: folded ? frameLoc("fold.open") : frameLoc("fold.close"),
      tabsLabel: loc("tabsLabel"),
    });
  }

  /**
   * The title band from stored data: the class name, picture and rank line the actor holds.
   * @param {boolean} editable
   * @param {boolean} folded
   */
  #bandContext(editable, folded) {
    const actor = this.actor;
    const details = detailsOf(actor);
    const stored = bandClassFigure.read(actor);
    const typed = details.class ?? "";
    const className = typed === "" ? (stored?.name ?? "") : typed;
    return {
      glyph: { img: stored?.img ?? null, icon: "fa-solid fa-staff acks-extras-gi--spears", action: "goTab", attrs: attr({ tab: "class" }), title: className || game.i18n.localize("ACKS-LIB.tabGroup.class") },
      rank: details.title ?? "",
      rankTitle: loc("band.rankTitle"),
      ...bandIdentity(actor, editable),
      folded,
      switch: switchOf(this),
      chips: [],
    };
  }

  /**
   * Whether a failed load is among the waits of `partId`.
   * @param {string} partId
   * @param {RulesFailed} context
   */
  #failed(partId, context) {
    const waits = /** @type {Record<string, unknown[]>} */ (this._ruleParts())[partId] ?? [];
    return (context.rulesUnloaded ?? []).some((entry) => waits.includes(entry.set));
  }

  /**
   * The snapshot, the frame model and the roll inventory every table-reading part draws from.
   * @returns {SharedFrame}
   */
  #buildShared() {
    const actor = this.actor;
    // One loadout serves every builder of this render; one that cannot be read
    // is left for each builder to meet as it always has. Never kept past it.
    let loadout;
    try {
      loadout = getLoadout(actor);
    } catch (error) {
      if (/** @type {{name?: unknown}} */ (error).name === "TableNotInHand") throw error;
      loadout = undefined;
    }
    const snap = /** @type {SharedFrame["snap"]} */ (snapshotFrame(actor, { loadout }));
    snap.trader = traderTabShown(actor);
    snap.tradeWaiting = snap.trader ? waitingCount(/** @type {never} */ (actor)) : 0;
    const frame = /** @type {SharedFrame["frame"]} */ (
      buildFrameModel(snap, { editable: this.isEditable, folded: this.folded, activeTab: this.tabGroups.primary, acMode: snap.acMode, moveMode: this.#ui.moveMode, owner: actor.isOwner, editing: this.editing })
    );
    if (frame.active) this.tabGroups.primary = frame.active;
    this.#decorateFrame(frame, snap);
    const rolls = /** @type {SharedFrame["rolls"]} */ (rollInventory(actor, { loadout }));
    this.#rolls = rolls;
    this.#castKey = castTrackerKey(snap.cast.records);
    this.#castShape = castTrackerShape(castTrackers(snap.cast.records));
    return { snap, frame, rolls, loadout };
  }

  /**
   * Build one part once its waits have settled; a part whose load failed says so where its content would be.
   * @override
   * @param {string} partId
   * @param {RulesFailed & Record<string, unknown>} ctx
   */
  async _prepareRulesPart(partId, ctx) {
    const folded = this.folded;
    Object.assign(ctx, { partNotImported: "", panels: {}, tabPanel: { active: false, shown: false } });
    if (partId === "band") return ctx;
    if (this.#failed(partId, ctx)) {
      return Object.assign(ctx, { partNotImported: ctx["rulesNotImported"], tabPanel: { active: !folded && partId === this.tabGroups.primary, shown: true } });
    }
    if (partId === "notes") {
      // The Notes tab is always present and reads the actor alone, so it draws without the frame's tables.
      Object.assign(ctx, { tabPanel: { active: !folded && this.tabGroups.primary === partId, shown: !folded } });
      if (!folded) Object.assign(ctx, { about: await this.#aboutContext(), panels: { notes: await buildNotesTab(this.actor, { open: openRows(this) }) } });
      return ctx;
    }
    if (partId === "service") return this.#servicePart(ctx);
    const shared = /** @type {SharedFrame} */ (this._rulesShared(this.#shared, () => this.#buildShared()));
    const { frame } = shared;
    ctx["frame"] = frame;
    if (partId === "art") return this.#artPart(ctx, shared);
    if (partId === "nav") {
      if (folded) ctx["pins"] = this.#pinBar(shared.rolls, buildEffectsTab(this.actor, { openBuckets: this.#ui.openBuckets }));
      return ctx;
    }
    const shown = !folded && frame.tabs.some((t) => t.key === partId);
    Object.assign(ctx, { tabPanel: { active: shown && frame.active === partId, shown } });
    const listTab = LIST_TABS.includes(partId);
    if (listTab) ctx["listTab"] = partId;
    if (shown) ctx["panels"] = { [listTab ? LIST_TABS[0] : partId]: await this.#tabPanel(partId, shared, ctx) };
    if (partId === "rolls") Object.assign(ctx, { reachStrip: reachStripFor(this.actor), freeChip: freeChip(this.actor) });
    if (partId === "class") ctx["xpBar"] = this.#xpContext();
    return ctx;
  }

  /**
   * The Service tab, from the actor alone and the pay tables: it is on the strip while the character is in service, and its pins are the ones the actor stores.
   * @param {Record<string, unknown>} ctx
   */
  #servicePart(ctx) {
    const shown = !this.folded && inService(this.actor);
    Object.assign(ctx, { tabPanel: { active: shown && this.tabGroups.primary === "service", shown } });
    if (shown) ctx["panels"] = { service: buildServicePanel(this.actor, { pins: sheetFlag(this.actor).pins ?? [] }) };
    return ctx;
  }

  /**
   * The art row: the rails and the portrait.
   * @param {Record<string, unknown>} ctx
   * @param {SharedFrame} shared
   */
  #artPart(ctx, { frame }) {
    return Object.assign(ctx, {
      cells: this.#railCells(frame),
      art: { img: this.actor.img, alt: this.actor.name, showTitle: loc("tools.showArt"), changeTitle: loc("tools.changeArt") },
      editing: this.editing,
      ...(this.folded ? {} : boardContext(this.actor, { light: frame.rails.light, editing: this.editing })),
    });
  }

  /** @override */
  _sheetControls() {
    return TOOL_CELLS.map(({ key, action = key, icon, set = false, view = false }) => ({
      icon,
      action,
      label: loc(key === "editTags" && !heroicFateOn() ? "tools.editTagsNoFate" : `tools.${key}`),
      visible: () => (set ? this.editing : view || this.isEditable),
    }));
  }

  /**
   * The page a cell of the board is about, opened: a list at the level pressed, the gear, or the abilities.
   * @param {import("./board.mjs").BoardCell} cell
   */
  _openBoardCell(cell) {
    const list = ["slot", "points", "rung", "stored"].includes(cell.kind);
    if (list) {
      const at = cell.id ? listTraditions(classForActor(this.actor)?.system?.casting).findIndex((t) => t.key === cell.id) : 0;
      if (cell.level) this.#levels.set(cell.id, cell.level);
      const tab = at < 0 ? "casting" : LIST_TABS[Math.min(at, LIST_TABS.length - 1)];
      this.changeTab(tab, "primary");
      void this.render({ parts: [tab] });
      return true;
    }
    if (cell.kind === "fate") return false;
    this.changeTab(cell.kind === "power" ? "abilities" : "equipment", "primary");
    return true;
  }

  /** Who the character is, at the head of the Notes tab: the line, the biography and the tags (`lib/frame/about.hbs`). */
  async #aboutContext() {
    const actor = this.actor;
    const details = detailsOf(actor);
    const bio = details.biography ?? "";
    const alignment = details.alignment ?? "";
    const tags = [
      alignment,
      loc("art.level", { n: num(details.level) }),
      ageTag(actor),
      heroicFateOn() ? loc("art.fate", { n: num(details.fatepoints) }) : null,
      ...vitalsTags(actor, { language: await homelandLanguageNote(actor) }),
    ];
    return {
      overline: [details.class, alignment].filter(Boolean).join(" · "),
      prose: await enrich(bio, actor),
      proseSource: bio,
      proseField: "system.details.biography",
      closed: !this.editing,
      tags: tags.filter(Boolean),
    };
  }

  /**
   * One tab's panel data.
   * @param {string} key
   * @param {SharedFrame} shared
   * @param {Record<string, unknown>} ctx
   */
  async #tabPanel(key, shared, ctx) {
    const actor = this.actor;
    const { rolls, loadout } = shared;
    switch (key) {
      case "rolls":
        return { columns: this.#rollColumns(rolls.groups), start: startOf(actor) };
      case "abilities":
        return buildAbilitiesTab(actor, { filter: this.#ui.abilityFilter });
      case "equipment":
        notePileReach(this);
        return this.#gearOf(shared);
      case "purse":
        this.#livingKey = livingClockKey(actor);
        return { purse: this.#gearOf(shared).purse, living: buildLivingSection(actor, { editing: this.editing }), earnings: buildEarningsSection(actor) };
      case "stats":
      case "targets":
      case "training":
        return buildStatsTab(actor, { openBuckets: this.#ui.openBuckets, editing: this.editing, view: this.#trainingView(), loadout });
      case "class":
        return buildClassTab(actor);
      case "magic":
      case "magic2":
      case "magic3":
        return this.#magicOf(shared).lists[key];
      case "casting":
      case "spellbook":
        return this.#magicOf(shared)[key];
      case "trade":
        return buildTraderTab(actor, this);
      case "followers": {
        const reads = serviceReads();
        const nodes = serviceNodes(actor, reads);
        const panel = await buildFollowersTab(actor, { view: this.#ui.followersView, nodes, reads });
        if (panel.showChart) panel.orgChart = await serviceChartContext(actor, nodes, this, { isGM: game.user.isGM });
        if (panel.showLocations) panel.orgLocations = serviceLocationsContext(actor, nodes, { isGM: game.user.isGM });
        this.#wageLine = wageLineKey(actor, reads);
        return panel;
      }
      case "notes":
        return buildNotesTab(actor, { open: openRows(this) });
      case "disguise":
        ctx["disguise"] = disguiseSection(this);
        return {};
      default:
        return buildEffectsTab(actor, { openBuckets: this.#ui.openBuckets });
    }
  }

  /**
   * The gear and the coin it holds, built once for a render.
   * @param {SharedFrame} shared
   */
  #gearOf(shared) {
    shared.gear ??= buildEquipmentTab(this.actor, { openPiles: openPilesOf(this), loadout: /** @type {ReturnType<typeof getLoadout>} */ (shared.loadout), editing: this.editing });
    return shared.gear;
  }

  /**
   * The Magic group's data, built once for a render.
   * @param {SharedFrame} shared
   */
  #magicOf(shared) {
    shared.magic ??= buildMagicTab(this.actor, seatOf(this, this.#levels));
    return shared.magic;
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
    if (!TAB_ORDER.includes(partId)) return;
    element.dataset["group"] = "primary";
    element.dataset["tab"] = partId;
    element.classList.toggle("active", !this.folded && !element.hidden && partId === this.tabGroups.primary);
  }

  /**
   * The experience the actor holds against the target it holds, as the Class tab's bar.
   * @returns {{pct: number, full: boolean, title: string, label: string}}
   */
  #xpContext() {
    const { xp: held } = detailsOf(this.actor);
    const xp = xpBar({ value: num(held?.value), next: num(held?.next) });
    const label = xp.next ? loc("band.xp", { xp: xp.value, next: xp.next }) : loc("band.xpOnly", { xp: xp.value });
    return { pct: xp.pct, full: xp.full, title: loc(inService(this.actor) ? "band.xpTitleHenchman" : "band.xpTitle"), label: xp.full ? loc("band.levelUp", { xp: xp.value }) : label };
  }

  /** The Rolls tab's three columns, as the design lays them out. */
  #rollColumns(groups) {
    const by = Object.fromEntries(groups.map((g) => [g.key, g]));
    return [
      [by.saves, by.escape, by.initiative, by.retainer, by.morale].filter(Boolean),
      [by.attack, by.recovery].filter(Boolean),
      [by.adventuring, by.proficiencies, by.post].filter(Boolean),
    ];
  }

  /** Tooltips and labels the pure model leaves to the sheet. */
  #decorateFrame(frame, snap) {
    const r = frame.rails;
    for (const cell of r.saves) {
      const name = saveLabel(cell.key);
      const riders = cell.riders.map((x) => `${x.name} · ${x.clock}`).join(", ");
      cell.title = [loc("rail.save", { name, target: cell.target }), riders, cell.sub && !cell.riders.length ? loc("rail.saveMod", { mod: cell.sub }) : ""].filter(Boolean).join(" · ");
      cell.riderImg = cell.riders[0]?.img ?? null;
    }
    r.hp.title = r.hp.zero ? loc("rail.hpZero") : loc("rail.hp", { value: snap.hp.value, max: snap.hp.max });
    r.ac.title = loc(`rail.ac.${r.ac.mode}`, { n: r.ac.n });
    // The Defend rows in force, one line: a kind waiting on a shield the character lacks is not listed; a blank figure is a dash.
    if (r.ac.defend) {
      const figure = (v) => (v == null ? "—" : signed(v));
      const rows = r.ac.defend.kinds.map((k) => loc("rail.ac.defendKind", { kind: game.i18n.localize(`ACKS-LIB.rollMods.kind.${k.kind}`), figure: figure(k.value) }));
      if (r.ac.defend.save) rows.push(loc("rail.ac.defendSave", { save: saveLabel("blast"), figure: figure(r.ac.defend.save.value) }));
      r.ac.title += ` · ${loc("rail.ac.defending", { name: game.i18n.localize("ACKS-LIB.condition.defending"), rows: rows.join(", ") })}`;
    }
    r.move.label = game.i18n.localize(`ACKS.movement.${r.move.key}`);
    r.move.title = loc("rail.move", { mode: r.move.label, value: moveFigure(r.move.key, r.move.value) }) + (r.move.tone ? ` · ${loc(`rail.moveSlowed.${r.move.tone}`)}` : "");
    r.grip.title = r.grip.held
      ? loc("rail.grip", { weapons: snap.grip.weapons.map((w) => w.name).join(", "), cleaves: snap.grip.cleaves })
      : loc("rail.gripEmpty");
    // A carried source's reach names the page it was read from; with the reach
    // or the radius of a dark sense not imported the title names the source alone.
    const darkSense = r.light.key === "shadowy" || r.light.key === "lightless";
    r.light.title = r.light.imported === false
      ? darkSense
        ? loc("rail.light.senseNotImported", { sense: game.i18n.localize(`ACKS-LIB.vision.${r.light.key}`) })
        : loc("rail.light.notImported", { light: game.i18n.localize(`ACKS-LIB.light.${r.light.key}`) })
      : loc(`rail.light.${r.light.key}`, { reach: r.light.sub })
        + (r.light.cite ? ` (${r.light.cite})` : "")
        + (r.light.stat ? ` · ${r.light.statCite ? loc("vision.senseTipStat", { cite: r.light.statCite }) : loc("vision.senseTipStatLine")}` : "");
    r.formationTitle = r.formation ? loc("rail.formation", { name: r.formation.name }) : loc("rail.noFormation");
    const party = r.party;
    const facts = snap.party ?? {};
    if (party.mode === "formation") {
      r.partyTitle = loc("rail.formationHere", { name: facts.formation?.name ?? "", n: facts.formation?.membersOnScene ?? 0 });
    } else if (party.mode === "party") {
      r.partyTitle = loc("rail.party", { h: party.hOn, s: party.sOn, scene: facts.scene ?? "" });
      if (facts.formation) r.partyTitle += ` · ${loc("rail.formationElsewhere", { name: facts.formation.name })}`;
    } else {
      r.partyTitle = loc("rail.partyNone");
    }
    if (party.calamity) r.partyTitle += ` · ${loc("rail.partyCalamity", { n: party.calamity })}`;
    r.influenceTitle = loc("rail.influence");
    if (r.cast) {
      r.cast.entryTitle = loc(r.cast.owner ? "rail.cast" : "rail.castViewer");
      for (const t of r.cast.trackers) t.tip = trackerTip(t);
    }
    r.foldTitle = frame.folded ? frameLoc("fold.open") : frameLoc("fold.close");
    for (const t of frame.tabs) {
      t.label ??= loc(`tab.${t.key}`);
      t.pTitle = t.p ? game.i18n.format(countKey(`${LANG}.tab.${t.key === "trade" ? "waiting" : "pending"}`, Number(t.p)), { n: String(t.p) }) : "";
    }
  }

  /**
   * The two rails as uniform cell objects for the cell partial. The pure
   * model decided the reading; this decides the glyph and the action.
   */
  #railCells(frame) {
    const r = frame.rails;
    const HAND = { open: "fa-solid fa-hand", fist: "fa-solid fa-hand-fist", shield: "fa-solid fa-shield-halved" };
    const held = this.actor.isOwner && escapeEntries(this.actor).length > 0;
    const left = [
      ...r.saves.map((c) => ({
        key: `save-${c.key}`,
        // The Paralysis cell, while a held condition has a way out to press, opens a menu of them beside its own roll.
        ...(c.key === "paralysis" && held
          ? { action: "escapeMenu" }
          : { action: "roll", attrs: attr({ roll: `save:${c.key}` }) }),
        cls: c.tone ? `is-${c.tone}` : "",
        fill: c.pct,
        title: c.title,
        icon: c.riderImg ? null : c.icon,
        big: !c.sub && !c.riderImg,
        img: c.riderImg,
        sub: c.sub,
        corner: c.riders.length ? c.corner : null,
        count: c.count,
      })),
      { key: "influence", action: "influence", cls: "is-btn", icon: "fa-solid fa-comments", title: r.influenceTitle },
    ];
    const hits = { key: "hp", title: r.hp.title, label: r.hp.title, figure: { icon: `fa-solid ${BLOOD_ICON}`, n: r.hp.n, of: r.hp.max } };
    const hp = r.hp.zero
      ? { ...hits, action: "mortalWounds", cls: "is-bad is-wide" }
      : { ...hits, action: "goTab", attrs: attr({ tab: "stats" }), cls: `is-wide${r.hp.on ? " is-on" : ""}`, fill: r.hp.pct };
    const right = [
      hp,
      {
        key: "ac",
        action: "cycleAc",
        // While Defending applies the cell is lit and a tower stands in its corner with the melee bonus.
        cls: r.ac.defend ? "is-on" : "",
        corner: r.ac.defend ? "fa-solid fa-chess-rook" : null,
        count: r.ac.defend?.count ?? null,
        title: r.ac.title,
        inside: r.ac.mode === "none" ? { n: r.ac.n, dash: true } : { icon: r.ac.mode === "shield" ? "fa-solid fa-shield" : "fa-solid fa-shirt", n: r.ac.n },
      },
      // One chevron in the corner for slowed, two for badly slowed; the cell's name says it in words.
      { key: "move", action: "moveMenu", cls: r.move.tone ? `is-${r.move.tone}` : "", title: r.move.title, label: r.move.title, icon: r.move.icon, sub: moveFigure(r.move.key, r.move.value), corner: SLOWED_MARK[r.move.level] ?? null },
      { key: "grip", action: "gripMenu", cls: r.grip.tone ? `is-${r.grip.tone}` : "", title: r.grip.title, hands: r.grip.hands.map((h) => HAND[h]), joined: r.grip.joined, sub: r.grip.sub },
      this.#partyCellDef(r),
    ];
    return { left, right, cast: r.cast ? this.#castCells(r.cast) : null };
  }

  /**
   * The casters' column: the cast entry on top, which opens the cast menu for
   * the character's owner and is a pad with no action for any other seat, then
   * the tracker cells. A tracker with a cast behind it, and the `+n` cell, go
   * to the Effects tab.
   */
  #castCells(cast) {
    const effects = { action: "goTab", attrs: attr({ tab: "effects" }) };
    const entry = { key: "cast", icon: "fa-solid fa-wand-magic-sparkles", title: cast.entryTitle, label: cast.entryTitle };
    const cells = [cast.owner ? { ...entry, action: "castMenu", cls: "is-btn" } : { ...entry, cls: "is-pad" }];
    cast.trackers.forEach((t) => {
      const named = { tipText: t.tip, label: t.tip };
      if (t.kind === "record") cells.push({ key: `cast-${t.id}`, ...effects, attrs: attr({ "tab": "effects", "cast-id": t.id }), cls: "is-ts", fill: t.pct, img: t.img, icon: t.img ? null : "fa-solid fa-wand-magic-sparkles", ...named });
      else cells.push({ key: "cast-more", ...effects, cls: "is-btn", sub: `+${t.n}`, ...named });
    });
    return cells;
  }

  /**
   * Draw a clock advance on the tracker cells already on the sheet: each
   * record's fill, tooltip and accessible name. False where a cell the
   * trackers name is not on the sheet, which the caller answers by
   * re-rendering.
   */
  #paintTrackers(trackers) {
    const root = this.element;
    if (!root?.isConnected) return false;
    for (const t of trackers) {
      if (t.kind !== "record") continue;
      const cell = root.querySelector(`[data-cast-id="${CSS.escape(t.id)}"]`);
      if (!cell) return false;
      const tip = trackerTip(t);
      if (t.pct != null) cell.style.setProperty("--acks-extras-fill", `${t.pct}%`);
      cell.dataset.tooltipText = tip;
      cell.setAttribute("aria-label", tip);
    }
    return true;
  }

  /**
   * The party cell: the formation (opens the party sheet) while its token is
   * on the scene, else the character's own party with its count (opens the
   * party menu). A pad with no party at all — still a button, because the
   * menu is where the roster and the Followers tab are reached.
   */
  #partyCellDef(r) {
    const p = r.party;
    const tone = p.tone ? ` is-${p.tone}` : "";
    // A calamity among the henchmen is a warning mark and its count in the cell's corners, as well as the red.
    const calamity = p.calamity ? { corner: "fa-solid fa-triangle-exclamation", count: p.calamity } : {};
    if (p.mode === "formation") return { key: "party", action: "formation", cls: `is-btn${tone}`, icon: p.icon, sub: p.sub, title: r.partyTitle, label: r.partyTitle, ...calamity };
    return { key: "party", action: "partyMenu", cls: p.pad ? `is-pad${tone}` : `is-btn${tone}`, icon: p.icon, sub: p.sub, title: r.partyTitle, label: r.partyTitle, ...calamity };
  }

  /** The folded bar: starred rolls, timers and counts, in that order. */
  #pinBar(rolls, effects) {
    const rows = rolls.groups.flatMap((g) => g.rows).filter((r) => r.pinned);
    const resources = boardPins(this.actor);
    return {
      rolls: rows.map((r) => ({ id: r.id, label: r.label, value: r.value, eq: r.eq, post: Boolean(r.post), title: r.post ? frameLoc("post") : r.value })),
      timers: effects.timers.filter((t) => t.pinned).map((t) => ({ id: t.id, label: t.name, pct: t.pct, tone: t.tone, toneIcon: t.toneIcon, toneLabel: t.toneLabel, icon: t.icon ?? null, img: t.img ?? null })),
      resources,
      any: rows.length + effects.timers.filter((t) => t.pinned).length + resources.length > 0,
      emptyLabel: frameLoc("fold.noPins"),
    };
  }

  /* -------------------------------------------- */
  /*  Render                                       */
  /* -------------------------------------------- */

  /** The frame's pass first (the fold, the band), then this sheet's own bindings. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this._renderSteps([
      ["casting", () => this.#mountCasting()],
      ["trader", () => bindTraderTab(this)],
      ["gearTab", () => bindGearTab(this)],
      ["itemInputs", () => this.#bindItemInputs()],
      ["paths", () => this.#bindPathSelects()],
      ["woundTiers", () => this.#bindWoundTiers()],
      ["woundPrimes", () => this.#bindWoundPrimes()],
      ["woundLoyalty", () => this.#bindWoundLoyalty()],
      ["woundDue", () => this.#bindWoundDue()],
      ["healRate", () => this.#bindHealRate()],
      ["overrides", () => this.#markOverriddenInputs()],
      ["runRows", () => bindItemRunRows(this.element)],
      ["disguise", () => bindDisguiseSection(this)],
      ["formulas", () => { bindFormulaList(this); }],
      ["deities", () => { bindSockets(this.element, deitySockets(this.actor), { editable: this.editing }); }],
    ]);
  }

  /**
   * Mark every actor field an active effect changes. The input keeps the
   * STORED value — what a submit writes back — and the effect's result rides
   * in the tooltip, so the two never trade places on a save.
   */
  #markOverriddenInputs() {
    const overrides = this.actor.overrides ?? {};
    for (const input of this.element.querySelectorAll('input[name^="system."], select[name^="system."]')) {
      if (input.closest("[data-item-id], [data-item-uuid]")) continue;
      if (!foundry.utils.hasProperty(overrides, input.name)) continue;
      input.classList.add("is-overridden");
      input.dataset.tooltip = loc("stats.effectiveTip", { value: String(foundry.utils.getProperty(this.actor, input.name) ?? "") });
    }
  }

  /** The powers strip on the Casting tab, and the ceremony section on the page of the list it is about; on the strip where the sheet shows no such page. */
  #mountCasting() {
    const page = this.element.querySelector('[data-mount="ceremony"]');
    const section = page && !page.children.length ? ceremonyElement(this.actor) : null;
    if (section) page.append(section);
    const mount = this.element.querySelector('[data-mount="casting"]');
    if (!mount || mount.children.length) return;
    const strip = castingStripElement(this.actor, this, { traditions: false, ceremonies: !page });
    if (strip) mount.append(strip);
  }

  /** Inputs that write an ITEM field: `data-item-field` inside a `[data-item-id]` row. */
  #bindItemInputs() {
    for (const input of this.element.querySelectorAll("input[data-item-field]")) {
      if (input.dataset.wired) continue;
      input.dataset.wired = "1";
      input.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        const item = this.#itemOf(input);
        const value = input.type === "number" ? input.valueAsNumber : input.value;
        if (!item || (input.type === "number" && Number.isNaN(value))) return;
        item.update({ [input.dataset.itemField]: value }).catch((error) => console.error(`${MODULE_ID} | item field write failed`, error));
      });
    }
  }

  /**
   * A path group's select records the choice on the class ledger, not on the
   * form; so does the damage-bonus election's, through `electDamageBonus`,
   * which ignores an empty value.
   */
  #bindPathSelects() {
    for (const select of this.element.querySelectorAll("select[data-damage-election]")) {
      if (select.dataset.wired) continue;
      select.dataset.wired = "1";
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        const classItem = classForActor(this.actor);
        if (!select.value || !classItem) return;
        electDamageBonus(this.actor, classItem, select.value).catch((error) => console.error(`${MODULE_ID} | damage bonus election failed`, error));
      });
    }
    for (const select of this.element.querySelectorAll("select[data-path-group]")) {
      if (select.dataset.wired) continue;
      select.dataset.wired = "1";
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        setActorPath(this.actor, select.dataset.pathGroup, select.value).catch((error) => console.error(`${MODULE_ID} | path choice failed`, error));
      });
    }
  }

  /** A wound row's tier select writes the wound's record, not the form. */
  #bindWoundTiers() {
    for (const select of this.element.querySelectorAll("select[data-wound-tier]")) {
      if (select.dataset.wired) continue;
      select.dataset.wired = "1";
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        const effect = this.#effectOf(select);
        if (!effect || !this.isEditable) return;
        setWoundTier(effect, select.value).catch((error) => console.error(`${MODULE_ID} | wound tier write failed`, error));
      });
    }
  }

  /** A wound row's prime-requisite select writes the part's change on the wound (`pickPrime`), not the form; a blank choice writes nothing. */
  #bindWoundPrimes() {
    for (const select of this.element.querySelectorAll("select[data-wound-prime]")) {
      if (select.dataset.wired) continue;
      select.dataset.wired = "1";
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        const effect = this.#effectOf(select);
        if (!effect || !this.isEditable || !select.value) return;
        pickPrime(effect, select.value).catch((error) => console.error(`${MODULE_ID} | wound prime requisite write failed`, error));
      });
    }
  }

  /** A wound row's date box (a Judge's seat alone has one) sets the date of its next death save (`setWoundDue`), not the form; a date it cannot read puts the row's own back. */
  #bindWoundDue() {
    for (const input of this.element.querySelectorAll("input[data-wound-due]")) {
      if (input.dataset.wired) continue;
      input.dataset.wired = "1";
      input.addEventListener("change", async (ev) => {
        ev.stopImmediatePropagation();
        const effect = this.#effectOf(input);
        if (!effect || !this.isEditable) return;
        try {
          if (!(await setWoundDue(effect, input.value))) this.render();
        } catch (error) {
          console.error(`${MODULE_ID} | wound death-save date write failed`, error);
        }
      });
    }
  }

  /** A wound row's loyalty kind select shows the figure of the kind it names; nothing is written until Record is pressed. */
  #bindWoundLoyalty() {
    for (const select of this.element.querySelectorAll("select[data-wound-loyalty-kind]")) {
      if (select.dataset.wired) continue;
      select.dataset.wired = "1";
      const show = () => {
        const figure = select.closest("[data-wound-loyalty]")?.querySelector("[data-wound-loyalty-figure]");
        if (figure) figure.textContent = select.selectedOptions[0]?.dataset.figure ?? "";
      };
      // A redraw restores the kind picked and fires no change, so its figure is set here too.
      if (pickChanged(select)) show();
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        show();
      });
    }
  }

  /**
   * The Healing Rate input writes the typed-rate flag, not the system's field
   * (core derives that one and would revert a typed value). A dice expression
   * or a whole number above zero is stored; an empty value clears the flag;
   * anything else is refused with a notice and the field redraws to the figure
   * in force.
   */
  #bindHealRate() {
    for (const input of this.element.querySelectorAll("input[data-heal-rate]")) {
      if (input.dataset.wired) continue;
      input.dataset.wired = "1";
      input.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        this.#writeHealRate(input.value.trim()).catch((error) => console.error(`${MODULE_ID} | healing rate write failed`, error));
      });
    }
  }

  /** Store a typed healing rate (`""` clears it); a value `typedRate` refuses warns and redraws. */
  async #writeHealRate(raw) {
    if (!this.isEditable) return;
    if (!raw) await this.actor.unsetFlag(MODULE_ID, HEAL_RATE_FLAG);
    else {
      const die = typedRate(raw);
      if (die) await this.actor.setFlag(MODULE_ID, HEAL_RATE_FLAG, die);
      else notifyGuidance("warn", loc("stats.healInvalid"));
    }
    this.render();
  }

  static async #onResetHealRate() {
    await this.#writeHealRate("");
  }

  #itemOf(target) {
    const id = target?.closest?.("[data-item-id]")?.dataset.itemId;
    return id ? this.actor.items.get(id) : null;
  }

  /** The actor's own effect a row names, or, on a row that also names its item (`data-item-id`), that item's. */
  #effectOf(target) {
    const row = target?.closest?.("[data-effect-id]");
    const id = row?.dataset.effectId;
    if (!id) return null;
    const itemId = row.dataset.itemId;
    return itemId ? this.actor.items.get(itemId)?.effects.get(id) ?? null : this.actor.effects.get(id) ?? null;
  }

  /* -------------------------------------------- */
  /*  Drops                                        */
  /* -------------------------------------------- */

  /**
   * Core reads the drop through a reader another package may replace, and a
   * replacement that answers nothing would fail the drop. The drop's own text
   * is read here in that case, and the rest is core's order: the drop hook,
   * then the document.
   */
  async _onDrop(event) {
    if (foundry.applications.ux.TextEditor.implementation.getDragEventData(event)) return super._onDrop(event);
    let data = null;
    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
    } catch {
      return;
    }
    if (!data || !askCoreHook("dropActorSheetData", this.actor, this, data)) return;
    const document = await foundry.utils.getDocumentClass(data.type)?.fromDropData(data);
    if (document) await this._onDropDocument(event, document);
  }

  /**
   * The Equipment tab's drops (`dropOnGearTab`) first; anything else is the
   * ordinary arrival.
   */
  async _onDropItem(event, item) {
    if (!this.actor.isOwner) return null;
    if (this.editing && event.target?.closest?.(`.${FRAME_CLASS}__board`)) return this.#dropOnBoard(event, item);
    const drop = await dropOnGearTab(this, event, item);
    if (drop) return drop.result;
    const key = droppedList(this.actor, event, item);
    return key === null ? super._onDropItem(event, item) : learnOnList(this.actor, item, key, () => super._onDropItem(event, item));
  }

  /**
   * A thing or a power dropped on the resource board is counted there; one from elsewhere is taken up first.
   * @param {DragEvent} event
   * @param {import("./board.mjs").Thing & {img: string, parent: unknown}} item
   */
  async #dropOnBoard(event, item) {
    const taken = /** @type {(typeof item)[]} */ (item.parent === this.actor ? [item] : [await super._onDropItem(event, item)].flat());
    const [held] = taken;
    if (held) await socketItem(this.actor, held);
    return held ?? null;
  }

  /**
   * A place dropped on the sheet is pinned to it, a monster let go on the Mount
   * line is ridden, and any other actor is hired, as core does. An animal never
   * arrives here: the lib's drop hook seats the character on it first.
   */
  async _onDropActor(event, dropped) {
    if (!this.actor.isOwner || !dropped) return null;
    if (await pinDroppedPlace(this, dropped)) return null;
    if (dropped.id === this.actor.id) return null;
    if (dropped.type === ACTOR_TYPE.monster && event.target?.closest?.("[data-mount-drop]")) {
      await ride(this.actor, dropped);
      return null;
    }
    if ([ACTOR_TYPE.character, ACTOR_TYPE.monster].includes(dropped.type)) await this.actor.addHenchman?.(dropped.id);
    return null;
  }

  /* -------------------------------------------- */
  /*  Actions — the frame                          */
  /* -------------------------------------------- */

  static async #onRoll(event, target) {
    const id = target.dataset.roll;
    if (!id) return;
    try {
      await rollById(this.actor, id, { event });
    } catch (error) {
      console.error(`${MODULE_ID} | roll ${id} failed`, error);
      notifyFault("error", frameLoc("rollFailed"));
    }
  }

  /** A pin on an item's roll is the item's favourite; on an actor roll it is the sheet flag. */
  static async #onPinRoll(event, target) {
    const id = target.dataset.roll;
    const row = this.#rolls?.groups.flatMap((g) => g.rows).find((r) => r.id === id);
    if (!row) return;
    if (row.item) {
      const item = this.actor.items.get(row.item);
      if (item && "favorite" in (item.system ?? {})) await item.update({ "system.favorite": !item.system.favorite });
      return;
    }
    await this._togglePinId(id);
  }

  /** Clear the die kept on this character; its Unarmed Strike then reads the world's. */
  static async #onClearUnarmedDie() {
    await clearCharacterDie(this.actor);
  }

  static async #onPinItem(event, target) {
    await this._togglePinId(target.dataset.pin);
  }

  static #onInfluence() {
    const open = globalThis.acksExtras?.influence?.open;
    if (typeof open === "function") open(this.actor);
    else notifyGuidance("warn", loc("core.unreachable", { what: "influence" }));
  }

  static #onMortalWounds() {
    openCoreWindow("mortalWounds", this.actor);
  }

  static async #onCycleAc() {
    const flag = foundry.utils.deepClone(sheetFlag(this.actor));
    flag.acMode = nextAcMode(flag.acMode ?? "shield");
    if (this.actor.isOwner) await this.actor.setFlag(MODULE_ID, SHEET_FLAG, flag);
    else this.render();
  }

  static #onMoveMenu(event, target) {
    const modes = this.actor.system?.movementacks ?? {};
    const items = MOVE_MODES.map((m) => ({
      key: m.key,
      icon: m.icon,
      label: game.i18n.localize(`ACKS.movement.${m.key}`),
      value: moveFigure(m.key, num(modes[m.key])),
      on: this.#ui.moveMode === m.key,
    }));
    this._frameMenu(target, items, (pick) => {
      this.#ui.moveMode = pick.key;
      this.render();
    });
  }

  /** The Paralysis cell's own save, then every way out of each held condition with its figure (`escapeMenuOf`, whose entry loads the escape tables). */
  static async #onEscapeMenu(event, target) {
    const key = "paralysis";
    const items = [
      { kind: "save", icon: "fa-solid fa-dice-d20", label: loc("rail.save", { name: saveLabel(key), target: num(this.actor.system?.saves?.[saveSystemKey(key)]?.value) }) },
      ...(await escapeMenuOf(this.actor)),
    ];
    this._frameMenu(target, items, async (pick, ev) => {
      await rollById(this.actor, pick.kind === "save" ? `save:${key}` : pick.id, { event: ev ?? event });
    });
  }

  /** Every weapon the character could hold, and the grip of the one held. */
  static #onGripMenu(event, target) {
    if (!this.actor.isOwner) return;
    const items = [];
    for (const item of this.actor.items.filter((i) => i.type === ITEM_TYPE.weapon)) {
      const equipped = Boolean(item.system?.equipped);
      items.push({ item, kind: equipped ? "sheathe" : "draw", img: item.img, label: item.name, value: loc(equipped ? "grip.sheathe" : "grip.draw"), on: equipped });
    }
    const snap = snapshotFrame(this.actor);
    for (const w of snap.grip.weapons.filter((x) => x.canTwoHand)) {
      const item = this.actor.items.get(w.id);
      items.push({ item, kind: "grip", icon: "fa-solid fa-hands", label: loc("grip.cycle", { name: item?.name ?? "" }), value: game.i18n.localize(`ACKS-EQUIPMENT.grip.${w.grip}`) });
    }
    items.push(...menuEntries(this.actor));
    if (!items.length) items.push({ kind: "none", icon: "fa-solid fa-hand", label: loc("grip.nothing"), disabled: true });
    this._frameMenu(target, items, async (pick) => {
      if (pick.kind === "switch") await runSwitch(this.actor, pick.key, pick.gesture);
      else if (pick.kind === "draw") await drawItem(pick.item);
      else if (pick.kind === "sheathe") await sheatheItem(pick.item);
      else if (pick.kind === "grip") await cycleGrip(pick.item);
    });
  }

  /** Every light source carried: light, douse, shutter; ready a torch from a stack. */
  static #onLightMenu(event, target) {
    if (!this.actor.isOwner) return;
    const lights = globalThis.acksExtras?.lib?.light?.bearerLights?.(this.actor) ?? [];
    const items = [];
    for (const item of this.actor.items) {
      const type = lightTypeOf(item);
      if (!type || containedIn(item)) continue;
      if (type === "torch" && item.type === ITEM_TYPE.item) {
        items.push({ kind: "ready", item, img: item.img, label: item.name, value: game.i18n.localize("ACKS-EQUIPMENT.action.readyHint") });
        continue;
      }
      const lit = lights.find((l) => l.type === type && l.lit);
      const held = lit || lights.find((l) => l.type === type && l.shielded);
      if (held) {
        items.push({ kind: "lightToggle", lightId: held.id, img: item.img, label: item.name, value: game.i18n.localize("ACKS-EQUIPMENT.light.douse"), on: true });
        if (type === "lantern") items.push({ kind: "lightShield", lightId: held.id, icon: "fa-solid fa-fire-flame-simple acks-extras-gi--old-lantern", label: item.name, value: game.i18n.localize("ACKS-EQUIPMENT.light.shutter") });
      } else {
        items.push({ kind: "light", lightType: type, img: item.img, label: item.name, value: game.i18n.localize("ACKS-EQUIPMENT.light.light") });
      }
    }
    if (!items.length) items.push({ kind: "none", icon: "fa-solid fa-moon", label: loc("light.nothing"), disabled: true });
    this._frameMenu(target, items, async (pick) => {
      if (pick.kind === "ready") await prepareTorch(this.actor, pick.item);
      else if (pick.kind === "light") await declareLightAction(this.actor, "light", { lightType: pick.lightType, bearerId: this.actor.id });
      else if (pick.kind === "lightToggle") await declareLightAction(this.actor, "lightToggle", { lightId: pick.lightId });
      else if (pick.kind === "lightShield") await declareLightAction(this.actor, "lightShield", { lightId: pick.lightId });
    }, { placement: "under", host: this.element });
  }

  static #onFormation() {
    const fm = globalThis.acksExtras?.formation;
    const formation = fm?.getFormationForActor?.(this.actor.id);
    if (!formation) return void ui.notifications.info(loc("rail.noFormation"));
    fm.open?.(formation);
  }

  /**
   * The party menu (`partyMenuModel`): who of the party is on the scene (a
   * pick selects the token and pans to it), how many are elsewhere, and for an
   * owner the roster, then the Followers tab. Summons are managed from the cast
   * menu (`#onCastMenu`).
   */
  static #onPartyMenu(event, target) {
    const model = partyMenuModel({ party: partyOf(this.actor), owner: this.actor.isOwner, roster: !inService(this.actor) });
    const items = model.map((it) => ({
      ...it,
      label: it.label ?? loc(it.key, it.data),
      value: it.valueKey ? loc(it.valueKey) : undefined,
    }));
    const scene = currentScene();
    this._frameMenu(target, items, async (pick) => {
      switch (pick.kind) {
        case "token": {
          const doc = scene?.tokens.get(pick.tokenId);
          const token = doc?.object;
          if (!token) return;
          token.control({ releaseOthers: true });
          await canvas.animatePan({ x: token.center.x, y: token.center.y });
          return;
        }
        case "roster":
          openRosterApp(this.actor);
          return;
        case "tab":
          if (!this.folded) this.changeTab("followers", "primary");

        default:
      }
    });
  }

  /**
   * The cast menu (`castMenuModel`), the owner's alone: each spell of the
   * character, cast through the spell's own use (which counts the casting and
   * shows its card, with the dialog skipped on the system's skip key held on
   * the row's click); a summoning spell's Cast or Dismiss, a loose cast's
   * Dismiss, the spell-less Summon… (offered to a seat Foundry grants token
   * creation, `bareSummonAllowed`), and the Release of a creature
   * bound by hand before binding was retired. A summoning cast goes through `castSummon`, so it is spent only
   * once its creatures stand; a dismissal goes through the GM's client
   * (`lib/summons.mjs`); a creature bound by hand is only released, never
   * removed.
   */
  static #onCastMenu(event, target) {
    if (!this.actor.isOwner) return;
    const scene = currentScene();
    const model = castMenuModel({
      spells: castOf(this.actor).spells,
      party: partyOf(this.actor),
      owner: true,
      bare: bareSummonAllowed(game.user),
    });
    const items = model.map((it) => ({
      ...it,
      label: it.label ?? loc(it.key, it.data),
      value: it.valueKey ? loc(it.valueKey, it.valueData) : undefined,
      tip: it.tipKey ? loc(it.tipKey, it.tipData ?? it.data) : undefined,
    }));
    const tokensOf = (ids) => (ids ?? []).map((id) => scene?.tokens.get(id)).filter(Boolean);
    this._frameMenu(target, items, async (pick, click) => {
      switch (pick.kind) {
        case "use":
          await this.actor.items.get(pick.spellId)?.use?.({ skipDialog: skipDialogFor(click) });
          return;
        // The flag lives on the summoned actor — another document, or a
        // token's delta — so the count is re-read here rather than waiting
        // on a hook that may not name this sheet.
        case "release":
          for (const t of tokensOf(pick.tokenIds)) await t.actor?.unsetFlag(MODULE_ID, SUMMON_FLAG);
          this.render();
          return;
        case "summon":
          await promptSummon(this.actor);
          return;
        case "cast": {
          const spell = this.actor.items.get(pick.spellId);
          if (spell) await castSummon(spell);
          return;
        }
        case "dismiss":
        case "dismissAll":
          await promptDismiss(this.actor, { entries: pick.entries ?? [], scene });

        default:
      }
    });
  }

  static #onChangeArt() {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({ type: "image", current: this.actor.img, callback: (path) => this.actor.update({ img: path }) }).browse();
  }

  /**
   * A press on the age tag: writes this character's age effect to what its age
   * and the imported tables give now (`age-effect.mjs`), and says what was done.
   */
  static async #onWriteAge() {
    const done = await writeAgeEffect(this.actor).catch((error) => {
      console.error(`${MODULE_ID} | the age effect could not be written`, error);
      return null;
    });
    ui.notifications.info(loc(done === "written" ? "aging.effect.written" : done === "deleted" || done === "none" ? "aging.effect.none" : "aging.effect.notWritten"));
  }

  /**
   * The tags: alignment, title, age (with the die that rolls the class's
   * starting age, `age-form.mjs`) and fate points, then the Age group (the Race
   * the age table is read for, the Birthday the world clock raises the age
   * on, and on a Judge's seat the date of the next old-age save), the homeland and the size, weight and height
   * (`vitals-form.mjs`), in one prompt.
   */
  static async #onEditTags() {
    const d = this.actor.system?.details ?? {};
    const Dialog = foundry.applications.api.DialogV2;
    // The class and the race documents are read before the window opens, so a
    // pack still loading does not read as a class with no starting age. The
    // People select reads the people table, so the dialog opens with it loaded.
    const [cls] = await Promise.all([classForActorAsync(this.actor), raceDocuments(), characterSheetSets.homeland.load(), characterSheetSets.aging.load()]);
    const starting = { cls, formula: startingAgeOf(cls) };
    const field = (name, label, value, type = "text") =>
      `<div class="form-group"><label>${label}</label><div class="form-fields"><input class="acks-input" type="${type}" name="${name}" value="${foundry.utils.escapeHTML(String(value ?? ""))}"></div></div>`;
    const seed = foundry.utils.randomID(6);
    const age = ageFields(this.actor, seed, starting);
    const content = [
      field("alignment", game.i18n.localize("ACKS.details.alignment"), d.alignment),
      field("title", game.i18n.localize("ACKS.details.title"), d.title),
      age.row,
      heroicFateOn() ? field("fatepoints", game.i18n.localize("ACKS.details.fate"), d.fatepoints, "number") : "",
      age.group,
      vitalsFields(this.actor, seed),
    ].join("");
    const result = await foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("tags.title") },
      content,
      render: (_ev, dialog) => {
        wireVitals(dialog?.element);
        wireAge(dialog?.element, this.actor);
      },
      ok: {
        label: loc("tags.save"),
        callback: (_ev, button) => {
          const f = button.form.elements;
          return {
            alignment: f.alignment.value,
            title: f.title.value,
            age: f.age.valueAsNumber,
            fatepoints: f.fatepoints?.valueAsNumber ?? NaN,
            vitals: { ...readVitals(f, this.actor), ...readAge(f, this.actor) },
            due: readOldAgeDue(f, this.actor),
          };
        },
      },
    });
    if (!result) return;
    const was = homelandOf(this.actor).culture;
    const wasRace = vitalsOf(this.actor).race;
    await this.actor.update({
      ...result.vitals,
      "system.details.alignment": result.alignment,
      "system.details.title": result.title,
      ...(Number.isFinite(result.age) ? { "system.details.age": result.age } : {}),
      ...(Number.isFinite(result.fatepoints) ? { "system.details.fatepoints": result.fatepoints } : {}),
    });
    if (result.due) await setOldAgeDue(this.actor, result.due.id, result.due.at);
    // A changed people or stated race carries its own tongue: the stamped item is
    // swapped or dropped and the player's hand picks stay. A failure here never
    // undoes the save.
    if (cls && (homelandOf(this.actor).culture !== was || vitalsOf(this.actor).race !== wasRace)) {
      try {
        await settleHomelandLanguage(this.actor, { classItem: cls, replace: true });
      } catch (error) {
        console.warn(`${MODULE_ID} | the homeland language was not settled`, error);
        notifyFault("warn", loc("tags.languageFailed"));
      }
    }
  }

  static #onSource() {
    const source = this.actor._stats?.compendiumSource;
    ui.notifications.info(source ? loc("source.from", { source }) : loc("source.none"));
  }

  static #onModifiers() {
    openCoreWindow("modifiers", this.actor);
  }

  static #onGenerateScores() {
    openCoreWindow("generateScores", this.actor);
  }

  /**
   * Roll the hit dice and write the result as the full total — after asking.
   * The module's hit point rules roll it (`rerollHitPoints`). Where they cannot
   * read the hit dice it shows `rerollRefusal`'s reason and writes nothing; the
   * system's own roll, which applies no Constitution, is never the fallback.
   * The card carries the record's own account of each level, Constitution part
   * included (`hitPointAuditText`).
   */
  static async #onRollHitDice() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize("ACKS.HitDice") },
      content: `<p>${loc("vitals.rerollConfirm", { hd: this.actor.system?.hp?.hd ?? "" })}</p>`,
    });
    if (!ok) return;
    const built = await rerollHitPoints(this.actor);
    if (!built) {
      notifyGuidance("warn", await rerollRefusal(this.actor));
      return;
    }
    const total = built.max;
    // The dice and each level's parts are shown, not just their conclusion.
    const steps = built.steps?.length ? `<p class="hint">${hitPointAuditText(this.actor).tip}</p>` : "";
    await postInChatMode({ speaker: ChatMessage.getSpeaker({ actor: this.actor }), content: `<p>${loc("vitals.rerolled", { name: this.actor.name, total })}</p>${steps}` });
  }

  /* -------------------------------------------- */
  /*  Actions — items                              */
  /* -------------------------------------------- */

  static async #onItemCreate(event, target) {
    const type = target.dataset.type;
    if (!type) return;
    const [created] = await this.actor.createEmbeddedDocuments("Item", [{ name: loc(`items.new.${type}`), type, ...madeForList(this.actor, this.#levels, target) }]);
    created?.sheet?.render(true);
  }

  /** The Abilities tab's per-list add: a class or general proficiency, picked from the list or made blank. */
  static async #onProficiencyCreate(event, target) {
    await addProficiency(this.actor, target.dataset.list);
  }

  /* -------------------------------------------- */
  /*  Actions — stats, class, abilities            */
  /* -------------------------------------------- */

  static async #onToggleTraining(event, target) {
    const { group, slot } = target.dataset;
    if (!group || !slot || !this.editing) return;
    try {
      // A character with no training effect gets one on the first hand edit.
      await toggleTraining(this.actor, group, slot, { create: true });
    } catch (error) {
      console.error(`${MODULE_ID} | toggling class training failed`, error);
      notifyFault("error", game.i18n.localize("ACKS-CLASSES.modifiers.failed"));
    }
  }

  /** A printed-group shortcut: its units are resolved from its id at the press, never read off the page. */
  static async #onToggleTrainingShortcut(event, target) {
    const { shortcut } = target.dataset;
    if (!shortcut || !this.editing) return;
    try {
      await toggleTrainingShortcut(this.actor, shortcut, { create: true });
    } catch (error) {
      console.error(`${MODULE_ID} | pressing a training shortcut failed`, error);
      notifyFault("error", game.i18n.localize("ACKS-CLASSES.modifiers.failed"));
    }
  }

  static #onToggleBucket(event, target) {
    const key = target.dataset.bucket;
    if (this.#ui.openBuckets.has(key)) this.#ui.openBuckets.delete(key);
    else this.#ui.openBuckets.add(key);
    this.render();
  }

  /** The organisation the weapon list is regrouped by — the viewer's own preference. */
  #trainingView() {
    const key = game.user.getFlag(MODULE_ID, TRAINING_VIEW_FLAG);
    return TRAINING_VIEWS.some((v) => v.key === key) ? key : TRAINING_VIEWS[0].key;
  }

  static async #onTrainingView() {
    await game.user.setFlag(MODULE_ID, TRAINING_VIEW_FLAG, nextTrainingView(this.#trainingView()));
    this.render();
  }

  static async #onTrainingReset() {
    try {
      await resetTraining(this.actor);
    } catch (error) {
      console.error(`${MODULE_ID} | resetting class training failed`, error);
      notifyFault("error", game.i18n.localize("ACKS-CLASSES.modifiers.failed"));
    }
  }

  static #onClassPick() {
    void openClassPicker(this.actor);
  }

  static #onClassReopen() {
    void reopenChargen(this.actor);
  }

  static #onClassOpen() {
    classForActor(this.actor)?.sheet?.render(true);
  }

  static #onLevelUp() {
    void openLevelUp(this.actor);
  }

  static #onLegacy() {
    openLegacy(this.actor);
  }

  static #onAbilityFilter(event, target) {
    this.#ui.abilityFilter = target.dataset.filter ?? "all";
    this.render();
  }

  /** The abilities feature's picker, run against the carrier the row names. */
  static async #onPickLanguage(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    await LANGUAGE_ACTIONS.pickLanguage.call({ item, render: () => this.render() });
  }

  /**
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   */
  static #onSpellCast(event, target) {
    const item = this.#itemOf(target);
    if (typeof item?.use !== "function") return;
    // The system's `use` on a spell counts the casting and shows its card. A row under a list's heading names that list, so a spell on two lists spends the slot of the one it was pressed under. The control shows a busy mark while the cast window is not yet open, and a second click then is ignored; a right click waits and opens the board.
    const tradition = target.closest("[data-item-id]")?.dataset?.tradition;
    void useWithBusy(item, target, { event, skipDialog: skipDialogFor(event), ...(tradition ? { tradition } : {}) }, { board: asksBoard(event) });
  }

  /** A summoning spell's Dismiss: every creature its casts left standing on the scene the party cell counts on, riding in a party token included. */
  static async #onSpellDismiss(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const scene = currentScene();
    const entries = standingBySpell(summonsOnScene(this.actor, scene)).get(item.id) ?? [];
    await promptDismiss(this.actor, { entries, scene });
  }

  /** A spell row's repertoire toggle. */
  static async #onSpellRepertoire(event, target) {
    await toggleRepertoire(this.actor, target);
  }

  /** Take a spell off the list it stands under. */
  static async #onSpellForget(event, target) {
    await forgetSpell(this.actor, target);
  }

  /** Send a spell to the next list it stands on. */
  static async #onSpellCycle(event, target) {
    await cycleSpell(this, target);
  }

  /** A mark of a list's daily study or prayer. */
  static async #onSpellStudy(event, target) {
    await pressStudy(this.actor, target);
  }

  /** A pick beside a list's heading: show that level's spells alone, or every level's. */
  static async #onSpellLevel(event, target) {
    await showLevel(this, this.#levels, target);
  }

  /**
   * A spell row's pen: shows or hides the field that writes the spell's own signature.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onSpellSignature(_event, target) {
    const field = /** @type {HTMLElement | null | undefined} */ (target.closest("[data-item-id]")?.querySelector("[data-signature-own]"));
    if (!field) return;
    field.hidden = !field.hidden;
    target.setAttribute("aria-expanded", String(!field.hidden));
    if (!field.hidden) field.querySelector("input")?.focus();
  }

  /**
   * Sensing Power's eye: the signatures cast on this character's scene. A right click opens its board.
   * @param {Event} event
   */
  static async #onSenseSignatures(event) {
    await senseSignatures(/** @type {Actor.Stored} */ (this.actor), event);
  }

  /**
   * An ability's press: casts the spell it gives, or spends one use. A right click opens its board.
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #onAbilityUse(event, target) {
    const itemId = target.closest("[data-item-id]")?.getAttribute("data-item-id") ?? "";
    const { use = "" } = target.dataset;
    if (use === SLOT_PRESS) await spendOnPower(this.actor, itemId, event);
    else await pressAbility(this.actor, itemId, use, event);
  }

  static async #onSpellReset() {
    const updates = this.actor.items.filter((i) => i.type === ITEM_TYPE.spell).map((i) => ({ "_id": i.id, "system.cast": 0, "system.memorized": 0 }));
    if (updates.length) await this.actor.updateEmbeddedDocuments("Item", updates);
  }

  /**
   * Rest: the table is asked for the hours; a Judge's right click restores at once.
   * @param {Event} event
   */
  static async #onRest(event) {
    await pressBed(this.actor, event);
  }

  /* -------------------------------------------- */
  /*  Actions — followers, notes, effects          */
  /* -------------------------------------------- */

  static #onRoster() {
    openRosterApp(this.actor);
  }

  static async #onPayWages() {
    await payWagesFor(this.actor);
  }

  /* Service — this character as a hireling; the engine's own seat checks apply. */

  /** The Judge opens the owed loyalty throw; the engine's roll clears the pending mark. */
  static #onServiceThrow() {
    if (!game.user.isGM) return;
    openLoyaltyRoll(this.actor, { reason: game.i18n.localize("ACKS-HENCHMEN.event.calamity") });
  }

  static #onServiceObedience() {
    if (!game.user.isGM) return;
    openObedienceRoll(this.actor);
  }

  static #onServiceEmployer() {
    getManager(this.actor)?.sheet?.render(true);
  }

  /** A henchman's Pay wages pays the EMPLOYER's roster: the engine decides which seat may. */
  static async #onServicePay() {
    const employer = getManager(this.actor);
    if (employer) await payWagesFor(employer);
  }

  static async #onToggleCompensated(event, target) {
    const { track, index, compensated } = target.dataset;
    await setPermanentCompensated(this.actor, { track, index: Number(index), compensated: compensated !== "true" });
  }

  /** The follower a control belongs to: its card's `data-actor-id`, else the nearest `data-uuid` (the Org chart's leader wrapper). */
  #hirelingOf(target) {
    const id = target?.closest?.("[data-actor-id]")?.dataset.actorId;
    if (id) return game.actors.get(id) ?? null;
    const uuid = target?.closest?.("[data-uuid]")?.dataset.uuid;
    return docOf(uuid);
  }

  /** Switch the Followers tab between its Cards, Org chart and Locations views; the choice is kept for this window. */
  static #onFollowersView(event, target) {
    const view = target.dataset.view;
    if (!FOLLOWERS_VIEWS.includes(view)) return;
    this.#ui.followersView = view;
    this.render();
  }

  static #onHirelingShow(event, target) {
    this.#hirelingOf(target)?.sheet?.render(true);
  }

  static #onHirelingLoyalty(event, target) {
    const h = this.#hirelingOf(target);
    if (!h) return;
    if (h.type === ACTOR_TYPE.monster) openLoyaltyRoll(h);
    else h.rollLoyalty?.({ event });
  }

  static #onHirelingMorale(event, target) {
    this.#hirelingOf(target)?.rollMorale?.({ event });
  }

  static async #onHirelingDelete(event, target) {
    const h = this.#hirelingOf(target);
    if (!h) return;
    if (h.type === ACTOR_TYPE.monster) return dismissMonster(this.actor, h);
    if (!(await confirmDelete({ text: loc("followers.dismissConfirm", { name: h.name }) }))) return;
    await dismissHireling(this.actor, h);
  }

  static #onRelationshipOpen(event, target) {
    this.#itemOf(target)?.sheet?.render(true);
  }

  static async #onRelationshipDelete(event, target) {
    const item = this.#itemOf(target);
    if (!item || !(await confirmDelete({ name: item.name }))) return;
    await item.delete();
  }

  /**
   * Take a proficiency's erosion mark off; the proficiency stays.
   * @this {{actor: {items: {get: (id: string) => {unsetFlag: (scope: string, key: string) => Promise<unknown>} | undefined}}}}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onErodesClear(_event, target) {
    await this.actor.items.get(target.closest("[data-item-id]")?.getAttribute("data-item-id") ?? "")?.unsetFlag(MODULE_ID, FLAG_ERODES);
  }

  static async #onEffectCreate() {
    const [effect] = await this.actor.createEmbeddedDocuments("ActiveEffect", [
      { name: loc("effects.newName"), img: "icons/svg/aura.svg", disabled: false, duration: { rounds: 1 } },
    ]);
    effect?.sheet?.render(true);
  }

  static async #onEffectToggle(event, target) {
    const effect = this.#effectOf(target);
    if (effect) await effect.update({ disabled: !effect.disabled });
  }

  static #onEffectEdit(event, target) {
    this.#effectOf(target)?.sheet?.render(true);
  }

  static async #onEffectDelete(event, target) {
    // An item's effect is the item's: no row of this sheet deletes it.
    const effect = this.#effectOf(target);
    if (effect?.parent !== this.actor || !(await confirmDelete({ name: effect.name }))) return;
    await effect.delete();
  }

  /** Add a bare wound, for one that came from anywhere but core's tables, and open its window. */
  static async #onWoundAdd() {
    (await addBareWound(this.actor))?.sheet?.render(true);
  }

  /** Delete a recorded wound after asking; the question cites the page that says what removes one. */
  static async #onWoundDelete(event, target) {
    const effect = this.#effectOf(target);
    if (effect?.parent !== this.actor || !isWoundEffect(effect)) return;
    if (!(await confirmDelete({ text: loc("wounds.deleteAsk", { name: effect.name }) }))) return;
    await effect.delete(woundDeleteOptions());
  }

  /** Record the loyalty penalty a wound costs its henchman, once, for the kind the row's select names. */
  static async #onWoundLoyalty(event, target) {
    const effect = this.#effectOf(target);
    if (effect?.parent !== this.actor || !isWoundEffect(effect)) return;
    const kind = target.closest("[data-wound-loyalty]")?.querySelector("select[data-wound-loyalty-kind]")?.value;
    if (kind) await recordWoundLoyalty(effect, kind);
  }

  /** Rewrite a wound's mechanics from its imported row, asking first where it already holds some. */
  static async #onWoundApply(event, target) {
    const effect = this.#effectOf(target);
    if (effect?.parent !== this.actor || !isWoundEffect(effect)) return;
    if (holdsMechanics(effect) && !(await confirmDelete({ text: loc("wounds.applyAsk", { name: effect.name }), title: loc("wounds.applyTitle"), yes: loc("wounds.applyYes"), always: true }))) return;
    await applyRow(effect);
  }
}

export { TAB_ORDER };
