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
import { MODULE_ID, LANG, SHEET_CLASS, SHEET_FLAG, TRAINING_VIEW_FLAG, MOVE_MODES, TAB_ORDER } from "./constants.mjs";
import { askCoreHook, docOf, makeLoc, libStorage, toNum as num, unset } from "../lib/util.mjs";
import { FLAG_BOOK_ONLY } from "../magic/constants.mjs";
import { isBookOnly } from "../magic/cast-capacity.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { HEAL_RATE_FLAG, typedRate } from "../lib/heal-rate.mjs";
import { FRAME_CLASS, FRAME_LANG_PREFIX, FRAME_VIEW_ACTIONS, FrameMixin } from "../lib/frame.mjs";
import { SUMMON_FLAG, summonerOf, bareSummonAllowed } from "../lib/summons-logic.mjs";
import { DISGUISE_ACTIONS, DISGUISE_VIEW_ACTIONS, bandIdentity, bindDisguiseSection, disguiseChip, disguiseSection } from "../lib/actor-disguise-sheet.mjs";
import { promptSummon, promptDismiss } from "../lib/summons.mjs";
import { castSummon } from "../magic/cast-summon.mjs";
import { snapshotFrame, sheetFlag, saveLabel, saveSystemKey, partyOf, currentScene, castOf, summonsOnScene } from "./snapshot.mjs";
import { buildFrameModel, signed, nextAcMode, partyMenuModel, castMenuModel, castTrackerKey, castTrackers, castTrackerShape, standingBySpell } from "./view-model.mjs";
import { rollInventory, rollById } from "./rolls.mjs";
import { characterSheetSets } from "./rules.mjs";
import { escapeEntries, escapeMenuOf, freeChip, freeMenuAction } from "../equipment/escape.mjs";
import { buildEquipmentTab, takeFromPile, movesForPiles, pileReachKey } from "./tabs/equipment.mjs";
import { PicksMixin } from "../lib/picks.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { SecretsMixin, seesSecrets } from "../lib/secrets.mjs";
import { companionSlots, openCompanionPicker, releaseCompanion } from "../abilities/companions.mjs";
import { buildStatsTab } from "./tabs/stats.mjs";
import { buildClassTab } from "./tabs/class.mjs";
import { buildAbilitiesTab } from "./tabs/abilities.mjs";
import { buildMagicTab } from "./tabs/magic.mjs";
import { buildTraderTab, bindTraderTab, traderTabShown, TRADER_TAB_ACTIONS } from "../markets/apps/trader-tab.mjs";
import { FOLLOWERS_VIEWS, buildFollowersTab } from "./tabs/followers.mjs";
import { buildNotesTab } from "./tabs/notes.mjs";
import { buildEffectsTab, heroicFateOn } from "./tabs/effects.mjs";
import { homelandLanguageNote, readVitals, vitalsFields, vitalsTags, wireVitals } from "./vitals-form.mjs";
import { ageFields, ageTag, readAge, readOldAgeDue, wireAge } from "./age-form.mjs";
import { writeAgeEffect } from "./age-effect.mjs";
import { setOldAgeDue } from "./old-age.mjs";
import { setWoundDue } from "./wound-death.mjs";
import { addBareWound, applyRow, holdsMechanics, isWoundEffect, pickPrime, recordWoundLoyalty, setWoundTier, woundDeleteOptions, woundEffects } from "./wounds.mjs";
import { startingAgeOf } from "../classes/starting-age.mjs";
import { raceDocuments } from "../classes/builder.mjs";
import { settleHomelandLanguage } from "../classes/languages.mjs";
import { homelandOf, vitalsOf } from "../lib/vitals.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { drawItem, sheatheItem, looseWeapon, wearItem, removeItem, prepareTorch } from "../equipment/actions.mjs";
import { clearCharacterDie } from "../equipment/unarmed-keep.mjs";
import { placeItem } from "../equipment/placement.mjs";
import { wearLabel } from "../equipment/wear.mjs";
import { cycleGrip, getLoadout } from "../equipment/loadout.mjs";
import { rememberSet, setSlot } from "../equipment/weapon-sets.mjs";
import { runSwitch, runPickUp } from "../equipment/weapon-set-actions.mjs";
import { menuEntries } from "../equipment/weapon-set-view.mjs";
import { cycleStrap } from "../equipment/overlays/shield-variants.mjs";
import { declareLightAction, lightTypeOf } from "../equipment/sheet.mjs";
import { takeOut, storeIn, setConcealed, setLocked, setOpened, emptyContainer, containedIn, isContainer } from "../equipment/containers.mjs";
import { pickLock, bashOpen, passLock } from "../equipment/locks.mjs";
import { annotateItem } from "../equipment/api.mjs";
import { splitOne } from "../equipment/item-sheet/stack.mjs";
import { isEquippable, isGoods, isCurrency, isLocked, joinInTurn } from "../lib/item-model.mjs";
import { promptDivide, promptUse } from "../lib/stack-prompt.mjs";
import { blindTo, fillOf } from "../lib/stack-fill.mjs";
import { consolidate, planConsolidate } from "../equipment/consolidate.mjs";
import { dropBundle, landCoin } from "../lib/bundles.mjs";
import { skipDialogFor } from "../lib/roll-dialog.mjs";
import { useWithBusy } from "../lib/busy-mark.mjs";
import { openClassPicker } from "../classes/assign-app.mjs";
import { openLevelUp, rerollHitPoints, rerollRefusal } from "../classes/levelup.mjs";
import { hitPointAuditText } from "../classes/hitpoints.mjs";
import { reopenChargen } from "../classes/reopen-chargen.mjs";
import { openLegacy } from "../classes/legacy.mjs";
import { ensureExperienceTables } from "../classes/xp-bonus.mjs";
import { isZeroLevel } from "../classes/zero-level.mjs";
import { BANDS_TABLE, ensureSizeTables } from "../monsters/sizes.mjs";
import { setActorPath } from "../classes/paths.mjs";
import { electDamageBonus } from "../classes/apply.mjs";
import { classForActor, classForActorAsync } from "../classes/registry.mjs";
import { adjustPool, bedRest, castingStripElement } from "../classes/casting.mjs";
import { toggleTraining, toggleTrainingShortcut, resetTraining } from "../classes/training.mjs";
import { nextTrainingView, TRAINING_VIEWS } from "../equipment/training-view.mjs";
import { LANGUAGE_ACTIONS } from "../abilities/language-slots.mjs";
import { addProficiency } from "../abilities/add-proficiency.mjs";
import { openRosterApp } from "../henchmen/apps/roster-app.mjs";
import { dismissMonster } from "../henchmen/apps/hirelings-grid.mjs";
import { dismissHireling } from "../henchmen/engine/dismiss.mjs";
import { openLoyaltyRoll, openObedienceRoll, payWagesFor, setPermanentCompensated } from "../henchmen/engine/events.mjs";
import { buildServicePanel, wageLineKey } from "../henchmen/service-view.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";
import { marketSets } from "../markets/rules.mjs";
import { serviceNodes, serviceReads } from "../henchmen/engine/service-tree.mjs";
import { ORG_ACTIONS, serviceChartContext, serviceLocationsContext } from "../lib/org-chart-ui.mjs";
import { getManager } from "../henchmen/acks-adapter.mjs";
import { actorInFight, hirelingRoster, inService } from "../lib/actor-read.mjs";
import { spellSourcesReady } from "../lib/spell-sources.mjs";
import { openStashDialog } from "../location/apps/stash-dialog.mjs";
import { setPinnedPlace, pinnedPlaces } from "../location/reach.mjs";
import { setDown } from "../location/ground.mjs";
import { isGroundPile } from "../lib/place.mjs";
import { mountOf, ride, dismount } from "../lib/mount.mjs";
import { ITEM_TYPE, ACTOR_TYPE } from "../lib/vocab.mjs";
import { reachStripFor, pressStripSave } from "../lib/item-run-strip.mjs";
import { ensureEquipmentTables } from "../equipment/tables.mjs";
import { bindItemRunRows, openItemRunCard, pressItemRun } from "../lib/item-run-row-view.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const T = `modules/${MODULE_ID}/templates/character-sheet`;
/** Every template the body includes as a partial, preloaded at init; the frame's own are the lib's. */
export const CHARACTER_SHEET_TEMPLATES = Object.freeze([
  "body", "rolls", "abilities", "equipment", "gear-row", "stats", "class", "magic", "spell-row", "service", "followers", "notes", "effects",
].map((n) => `${T}/${n}.hbs`));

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
  t.kind === "record" ? loc(`cast.track.${t.state}`, { name: t.name, clock: t.clock }) : t.kind === "more" ? loc("cast.track.more", { n: t.n }) : loc("cast.track.pad");

const attr = (o) => Object.entries(o).map(([k, v]) => `data-${k}="${foundry.utils.escapeHTML(String(v))}"`).join(" ");

/** The ACKS character sheet: the window the file header describes, registered as the default for `character`. */
export class AcksCharacterSheet extends SecretsMixin(FrameMixin(WatchMixin(PicksMixin(HandlebarsApplicationMixin(ActorSheetV2))))) {
  static DEFAULT_OPTIONS = {
    // no-scroll: this sheet scrolls at its PART root, not at `.window-content`.
    // The shared contract would move the scroller onto `.window-content`, which
    // is not a part — and ApplicationV2 restores scroll per part, so the body's
    // `scrollable: [""]` below would stop working. A sheet whose fields submit
    // on change needs the retention; the scroller lives in styles/lib-frame.css.
    classes: ["acks-ui", "acks-extras", FRAME_CLASS, SHEET_CLASS],
    position: { width: 900, height: "auto" },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    window: { resizable: true, contentClasses: [`${FRAME_CLASS}__content`] },
    actions: {
      ...DISGUISE_ACTIONS,
      roll: AcksCharacterSheet.#onRoll,
      reachStripSave: (_event, target) => pressStripSave(target),
      itemRunPress: (_event, target) => pressItemRun(target),
      itemRunCard: (_event, target) => openItemRunCard(target),
      pinRoll: AcksCharacterSheet.#onPinRoll,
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
      editTags: AcksCharacterSheet.#onEditTags,
      writeAge: AcksCharacterSheet.#onWriteAge,
      source: AcksCharacterSheet.#onSource,
      modifiers: AcksCharacterSheet.#onModifiers,
      generateScores: AcksCharacterSheet.#onGenerateScores,
      rollHitDice: AcksCharacterSheet.#onRollHitDice,
      itemEdit: AcksCharacterSheet.#onItemEdit,
      itemDelete: AcksCharacterSheet.#onItemDelete,
      itemShow: AcksCharacterSheet.#onItemShow,
      itemCreate: AcksCharacterSheet.#onItemCreate,
      proficiencyCreate: AcksCharacterSheet.#onProficiencyCreate,
      itemFavorite: AcksCharacterSheet.#onItemFavorite,
      toggleEquip: AcksCharacterSheet.#onToggleEquip,
      toggleWear: AcksCharacterSheet.#onToggleWear,
      cycleGrip: AcksCharacterSheet.#onCycleGrip,
      weaponSetRemember: AcksCharacterSheet.#onWeaponSetRemember,
      weaponSetSwitch: AcksCharacterSheet.#onWeaponSetSwitch,
      pickUpItem: AcksCharacterSheet.#onPickUpItem,
      cycleStrap: AcksCharacterSheet.#onCycleStrap,
      lightAction: AcksCharacterSheet.#onLightAction,
      readyTorch: AcksCharacterSheet.#onReadyTorch,
      takeOut: AcksCharacterSheet.#onTakeOut,
      splitStack: AcksCharacterSheet.#onSplitStack,
      divideStack: AcksCharacterSheet.#onDivideStack,
      useStack: AcksCharacterSheet.#onUseStack,
      consolidateStack: AcksCharacterSheet.#onConsolidateStack,
      containerToggle: AcksCharacterSheet.#onContainerToggle,
      containerLock: AcksCharacterSheet.#onContainerLock,
      containerPick: AcksCharacterSheet.#onContainerPick,
      containerBash: AcksCharacterSheet.#onContainerBash,
      containerEmpty: AcksCharacterSheet.#onContainerEmpty,
      containerSetDown: AcksCharacterSheet.#onContainerSetDown,
      annotateAll: AcksCharacterSheet.#onAnnotateAll,
      companionOpen: AcksCharacterSheet.#onCompanionOpen,
      companionChoose: AcksCharacterSheet.#onCompanionChoose,
      companionRelease: AcksCharacterSheet.#onCompanionRelease,
      placeOpen: AcksCharacterSheet.#onPlaceOpen,
      placeDeposit: AcksCharacterSheet.#onPlaceDeposit,
      placeRetrieveAll: AcksCharacterSheet.#onPlaceRetrieveAll,
      placeFold: AcksCharacterSheet.#onPlaceFold,
      pileTake: AcksCharacterSheet.#onPileTake,
      placePin: AcksCharacterSheet.#onPlacePin,
      mountOpen: AcksCharacterSheet.#onMountOpen,
      mountDismount: AcksCharacterSheet.#onMountDismount,
      toggleTraining: AcksCharacterSheet.#onToggleTraining,
      toggleTrainingShortcut: AcksCharacterSheet.#onToggleTrainingShortcut,
      toggleBucket: AcksCharacterSheet.#onToggleBucket,
      trainingEdit: AcksCharacterSheet.#onTrainingEdit,
      trainingView: AcksCharacterSheet.#onTrainingView,
      trainingReset: AcksCharacterSheet.#onTrainingReset,
      classPick: AcksCharacterSheet.#onClassPick,
      classReopen: AcksCharacterSheet.#onClassReopen,
      classOpen: AcksCharacterSheet.#onClassOpen,
      levelUp: AcksCharacterSheet.#onLevelUp,
      legacy: AcksCharacterSheet.#onLegacy,
      abilityFilter: AcksCharacterSheet.#onAbilityFilter,
      pickLanguage: AcksCharacterSheet.#onPickLanguage,
      spellCast: AcksCharacterSheet.#onSpellCast,
      spellDismiss: AcksCharacterSheet.#onSpellDismiss,
      spellRepertoire: AcksCharacterSheet.#onSpellRepertoire,
      spellReset: AcksCharacterSheet.#onSpellReset,
      rest: AcksCharacterSheet.#onRest,
      poolSlot: AcksCharacterSheet.#onPoolSlot,
      poolPoints: AcksCharacterSheet.#onPoolPoints,
      roster: AcksCharacterSheet.#onRoster,
      payWages: AcksCharacterSheet.#onPayWages,
      serviceThrow: AcksCharacterSheet.#onServiceThrow,
      serviceObedience: AcksCharacterSheet.#onServiceObedience,
      serviceEmployer: AcksCharacterSheet.#onServiceEmployer,
      servicePay: AcksCharacterSheet.#onServicePay,
      toggleCompensated: AcksCharacterSheet.#onToggleCompensated,
      followersView: AcksCharacterSheet.#onFollowersView,
      hirelingShow: AcksCharacterSheet.#onHirelingShow,
      hirelingLoyalty: AcksCharacterSheet.#onHirelingLoyalty,
      hirelingMorale: AcksCharacterSheet.#onHirelingMorale,
      hirelingDelete: AcksCharacterSheet.#onHirelingDelete,
      relationshipOpen: AcksCharacterSheet.#onRelationshipOpen,
      relationshipDelete: AcksCharacterSheet.#onRelationshipDelete,
      effectCreate: AcksCharacterSheet.#onEffectCreate,
      effectToggle: AcksCharacterSheet.#onEffectToggle,
      effectEdit: AcksCharacterSheet.#onEffectEdit,
      effectDelete: AcksCharacterSheet.#onEffectDelete,
      woundAdd: AcksCharacterSheet.#onWoundAdd,
      woundDelete: AcksCharacterSheet.#onWoundDelete,
      woundApply: AcksCharacterSheet.#onWoundApply,
      woundLoyalty: AcksCharacterSheet.#onWoundLoyalty,
      fateAdjust: AcksCharacterSheet.#onFateAdjust,
      ...TRADER_TAB_ACTIONS,
      ...FOLLOWERS_ORG_ACTIONS,
    },
  };

  /**
   * Actions that only LOOK — open a menu or another window, make a roll as
   * the system's own sheet lets an observer — beside the frame's fold and
   * tab change, and so stay live on a sheet the viewer cannot edit.
   */
  static VIEW_ACTIONS = new Set([
    ...FRAME_VIEW_ACTIONS, ...DISGUISE_VIEW_ACTIONS,
    "roll", "moveMenu", "escapeMenu", "cycleAc", "abilityFilter", "toggleBucket", "trainingView", "formation", "partyMenu", "influence",
    "placeOpen", "placeFold", "companionOpen", "mountOpen", "itemEdit", "hirelingShow", "relationshipOpen", "classOpen", "legacy", "effectEdit", "source",
    "serviceEmployer", "followersView", ...FOLLOWERS_ORG_VIEW_ACTIONS,
  ]);

  static PARTS = {
    band: { template: `modules/${MODULE_ID}/templates/lib/frame/band.hbs` },
    body: { template: `${T}/body.hbs`, scrollable: [""] },
  };

  tabGroups = { primary: "rolls" };

  /** Sheet-local state that survives the re-render every form change causes. */
  #ui = { moveMode: "exploration", abilityFilter: "all", openBuckets: new Set(), openPiles: new Set(), trainingEdit: false, followersView: "cards" };

  /** The roll inventory of the last render — what the folded bar and the row ids read against. */
  #rolls = null;

  /** The wage line's figures at the last render (`wageLineKey`). */
  #wageLine = "";

  /** Which piles the character reached at the last render (`pileReachKey`). */
  #pileReach = "";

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
    const watchActor = (doc) => related(doc);
    // A pile that is deleted is already out of `providers()` when the hook
    // fires, so `related` no longer names it; its own flag still says it was
    // one. Any pile, since the tab also lists one the character stands at.
    // What a pile holds changing needs no hook of its own: every provider's
    // id is in `related`, so `watchItem` answers, and the watch folds a
    // burst of rows (a take of several) into one render.
    const watchPile = (doc) => doc?.documentName === "Actor" && isGroundPile(doc);
    const watchItem = (doc) => related(doc?.parent);
    const watchMine = (actor) => actor?.id === this.actor.id;
    // The party cell counts tokens on the scene, so the scene's tokens, the
    // scene change itself and the formation record all re-count it.
    const watchToken = (doc) => doc?.parent?.id === currentScene()?.id;
    // Of a token's own changes the cell reads only which actor it is, what it
    // is called and shows, and an unlinked token's actor data (whose summons it
    // is). A move changes none of those and is nearly every token update on a
    // live scene; answering every one would re-render every open sheet on every
    // seat.
    // A move answers only when it is this character's or a pile's and changes
    // which piles the character stands at: the bystander row and its Take come
    // and go with it.
    const watchTokenUpdate = (doc, changes) => {
      if (PARTY_TOKEN_KEYS.some((k) => k in (changes ?? {}))) return watchToken(doc);
      return movesForPiles(this.actor, doc, changes) && pileReachKey(this.actor) !== this.#pileReach;
    };
    const watchSetting = (setting) => setting?.key === `${MODULE_ID}.formations`;
    // The wage line counts days on the world's clock. Nearly every advance of
    // the clock leaves the line reading what it read, so only one that
    // changes its figures re-renders. The cast column's trackers run down on
    // the same clock: a fill or a clock that moved is drawn on the cells in
    // place, because a running clock moves one every few seconds and a
    // re-render closes an open menu; a tracker that came or went re-renders.
    // The actor's own effects and spells re-render the sheet through core, so
    // no hook of theirs is watched here.
    const watchClock = () => {
      if (wageLineKey(this.actor) !== this.#wageLine) return true;
      const records = castOf(this.actor).records;
      const key = castTrackerKey(records);
      if (key === this.#castKey) return false;
      const trackers = castTrackers(records);
      if (castTrackerShape(trackers) !== this.#castShape || !this.#paintTrackers(trackers)) return true;
      this.#castKey = key;
      return false;
    };
    return [
      ["updateActor", watchActor], ["deleteActor", watchActor], ["deleteActor", watchPile],
      ["createItem", watchItem], ["updateItem", watchItem], ["deleteItem", watchItem],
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

  /** @override */
  async _prepareContext(options) {
    // The homeland tags and the Abilities tab's homeland line read the homeland the actor stores, so the people document is not loaded here.
    // The class tab's experience note and 0th-level threshold, and the vitals' size bands, read tables the first frame is built from.
    // The Rolls tab's throws and the healing rate read the formation and survival documents, which the sheet loads as an explanation.
    // The wounds section reads the wounds document where a wound is listed, so a sheet with none loads nothing; the escape rows are drawn without figures.
    await Promise.all([
      characterSheetSets.frame.load(),
      woundEffects(this.actor).length ? characterSheetSets.wounds.load() : null,
      ensureEquipmentTables(),
      ensureExperienceTables(isZeroLevel(this.actor) ? ["keyAttributeXp", "zeroLevelXp"] : ["keyAttributeXp"]),
      ensureSizeTables([BANDS_TABLE]),
    ]);
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const editable = this.isEditable;
    const gm = game.user.isGM;
    const folded = this.folded;

    // A class evicted from its pack is loaded back before anything reads it:
    // the snapshot, the tabs and the casting strip all deref `classItem.system`.
    await classForActorAsync(actor);
    // The Rolls tab lists the throws a self-cast would grant, which read what the castable-spell sources hold.
    await spellSourcesReady(actor, { viewer: game.user });
    // One loadout serves every builder of this render; one that cannot be read
    // is left for each builder to meet as it always has. Never kept past it.
    let loadout;
    try {
      loadout = getLoadout(actor);
    } catch {
      loadout = undefined;
    }
    const snap = snapshotFrame(actor, { loadout });
    snap.trader = traderTabShown(actor);
    const frame = buildFrameModel(snap, {
      editable,
      folded,
      activeTab: this.tabGroups.primary,
      acMode: snap.acMode,
      moveMode: this.#ui.moveMode,
    });
    if (frame.active) this.tabGroups.primary = frame.active;
    context.reachStrip = reachStripFor(actor);
    this.#decorateFrame(frame, snap);

    const rolls = rollInventory(actor, { loadout });
    this.#rolls = rolls;

    const tabs = Object.fromEntries(frame.tabs.map((t) => [t.key, t]));
    const panels = {};
    panels.rolls = { columns: this.#rollColumns(rolls.groups) };
    panels.abilities = buildAbilitiesTab(actor, { filter: this.#ui.abilityFilter });
    panels.equipment = buildEquipmentTab(actor, { openPiles: this.#ui.openPiles, loadout });
    panels.stats = buildStatsTab(actor, { openBuckets: this.#ui.openBuckets, editing: this.#ui.trainingEdit, view: this.#trainingView(), loadout });
    panels.class = buildClassTab(actor);
    if (tabs.magic) panels.magic = buildMagicTab(actor);
    if (tabs.trade) {
      // The tab names each good by the catalogue's label, whose table rows load first.
      await marketSets.catalogue.load();
      panels.trade = buildTraderTab(actor, { compare: this._traderCompare });
    }
    const followReads = serviceReads();
    const followNodes = serviceNodes(actor, followReads);
    // The wage line, the service panel and the followers' bill read the wage and troop tables: a hireling's sheet, and an employer's with a roster or a unit, load them first.
    if (inService(actor) || followNodes.length) await henchmenSets.pay.load();
    if (tabs.service) panels.service = buildServicePanel(actor, { pins: snap.pins });
    panels.followers = await buildFollowersTab(actor, { view: this.#ui.followersView, nodes: followNodes, reads: followReads });
    if (panels.followers.showChart) panels.followers.orgChart = await serviceChartContext(actor, followNodes, this, { isGM: gm });
    if (panels.followers.showLocations) panels.followers.orgLocations = serviceLocationsContext(actor, followNodes, { isGM: gm });
    this.#wageLine = wageLineKey(actor, followReads);
    this.#pileReach = pileReachKey(actor);
    this.#castKey = castTrackerKey(snap.cast.records);
    this.#castShape = castTrackerShape(castTrackers(snap.cast.records));
    panels.notes = await buildNotesTab(actor);
    panels.effects = buildEffectsTab(actor, { openBuckets: this.#ui.openBuckets });

    const bio = String(actor.system?.details?.biography ?? "");
    const art = {
      img: actor.img,
      alt: actor.name,
      changeTitle: loc("tools.changeArt"),
      overline: [snap.cls.name, actor.system?.details?.alignment].filter(Boolean).join(" · "),
      prose: await enrich(bio, actor),
      proseSource: bio,
      proseField: "system.details.biography",
      tags: [
        actor.system?.details?.alignment ? String(actor.system.details.alignment) : null,
        loc("art.level", { n: snap.cls.level }),
        ageTag(actor),
        heroicFateOn() ? loc("art.fate", { n: num(actor.system?.details?.fatepoints) }) : null,
        ...vitalsTags(actor, { language: await homelandLanguageNote(actor) }),
      ].filter(Boolean),
    };

    return Object.assign(context, {
      actor,
      editable,
      isGM: gm,
      folded,
      frame,
      cells: this.#railCells(frame),
      disguise: disguiseSection(this),
      band: {
        glyph: { img: snap.cls.img, icon: "fa-solid fa-graduation-cap", action: "goTab", attrs: attr({ tab: "class" }), title: snap.cls.name },
        rank: snap.cls.title,
        rankTitle: loc("band.rankTitle"),
        ...bandIdentity(actor, editable),
        folded,
        chips: [...this.#serviceChips(snap), freeChip(actor), disguiseChip(actor, "notes")].filter(Boolean),
        bar: {
          pct: frame.xp.pct,
          full: frame.xp.full,
          title: loc(snap.retainer ? "band.xpTitleHenchman" : "band.xpTitle"),
          label: frame.xp.full
            ? loc("band.levelUp", { xp: frame.xp.value })
            : frame.xp.next ? loc("band.xp", { xp: frame.xp.value, next: frame.xp.next }) : loc("band.xpOnly", { xp: frame.xp.value }),
        },
      },
      foldTitle: frame.rails.foldTitle,
      tabsLabel: loc("tabsLabel"),
      art,
      pins: this.#pinBar(rolls, panels.effects),
      panels,
      sheetTools: frame.rails.tools.map((t) => ({
        ...t,
        title: loc(t.key === "editTags" && !heroicFateOn() ? "tools.editTagsNoFate" : `tools.${t.key}`),
      })),
    });
  }

  /**
   * The band's chips: in service, one naming the employer that opens the
   * Service tab, with the red dot while a calamity's loyalty throw is owed.
   */
  #serviceChips(snap) {
    if (!snap.retainer) return [];
    const employer = getManager(this.actor);
    const name = employer?.name ?? loc("band.inService");
    const pending = snap.pendingCalamity > 0;
    return [
      {
        action: "goTab",
        attrs: attr({ tab: "service" }),
        icon: "fa-solid fa-handshake",
        label: name,
        title: loc(pending ? "band.inServicePending" : "band.inServiceTitle", { name }),
        dot: pending,
      },
    ];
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
      t.label = loc(`tab.${t.key}`);
      t.pTitle = t.p ? loc("tab.pending", { n: t.p }) : "";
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
      { key: "influence", action: "influence", cls: "is-btn", icon: "fa-solid fa-comments", title: r.influenceTitle },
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
    ];
    const hp = r.hp.zero
      ? { key: "hp", action: "mortalWounds", cls: "is-bad", title: r.hp.title, inside: { icon: "fa-solid fa-heart", n: r.hp.n } }
      : { key: "hp", action: "goTab", attrs: attr({ tab: "stats" }), cls: r.hp.on ? "is-on" : "", fill: r.hp.pct, title: r.hp.title, inside: { icon: "fa-solid fa-heart", n: r.hp.n } };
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
        inside: r.ac.mode === "none" ? { n: r.ac.n, dash: true } : { icon: r.ac.mode === "shield" ? "fa-solid fa-shield-halved" : "fa-solid fa-shirt", n: r.ac.n },
      },
      // One chevron in the corner for slowed, two for badly slowed; the cell's name says it in words.
      { key: "move", action: "moveMenu", cls: r.move.tone ? `is-${r.move.tone}` : "", title: r.move.title, label: r.move.title, icon: r.move.icon, sub: moveFigure(r.move.key, r.move.value), corner: SLOWED_MARK[r.move.level] ?? null },
      { key: "grip", action: "gripMenu", cls: r.grip.tone ? `is-${r.grip.tone}` : "", title: r.grip.title, hands: r.grip.hands.map((h) => HAND[h]), joined: r.grip.joined, sub: r.grip.sub },
      { key: "light", action: "lightMenu", cls: r.light.tone ? `is-${r.light.tone}` : "", fill: r.light.pct, title: r.light.title, icon: r.light.icon, sub: r.light.sub },
      this.#partyCellDef(r),
    ];
    return { left, right, cast: r.cast ? this.#castCells(r.cast) : null };
  }

  /**
   * The casters' column: the cast entry on top, which opens the cast menu for
   * the character's owner and is a pad with no action for any other seat, then
   * the tracker cells. A tracker with a cast behind it, and the `+n` cell, go
   * to the Effects tab; an unfilled one is an inert pad.
   */
  #castCells(cast) {
    const effects = { action: "goTab", attrs: attr({ tab: "effects" }) };
    const entry = { key: "cast", icon: "fa-solid fa-wand-magic-sparkles", title: cast.entryTitle, label: cast.entryTitle };
    const cells = [cast.owner ? { ...entry, action: "castMenu", cls: "is-btn" } : { ...entry, cls: "is-pad" }];
    cast.trackers.forEach((t, i) => {
      const named = { tipText: t.tip, label: t.tip };
      if (t.kind === "record") cells.push({ key: `cast-${t.id}`, ...effects, attrs: attr({ "tab": "effects", "cast-id": t.id }), cls: "is-ts", fill: t.pct, img: t.img, icon: t.img ? null : "fa-solid fa-wand-magic-sparkles", ...named });
      else if (t.kind === "more") cells.push({ key: "cast-more", ...effects, cls: "is-btn", sub: `+${t.n}`, ...named });
      else cells.push({ key: `cast-pad-${i}`, cls: "is-pad", ...named });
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
    return {
      rolls: rows.map((r) => ({ id: r.id, label: r.label, value: r.value, eq: r.eq, post: Boolean(r.post), title: r.post ? frameLoc("post") : r.value })),
      timers: effects.timers.filter((t) => t.pinned).map((t) => ({ id: t.id, label: t.name, pct: t.pct, tone: t.tone, toneIcon: t.toneIcon, toneLabel: t.toneLabel, icon: t.icon ?? null, img: t.img ?? null })),
      resources: effects.resources.filter((r) => r.pinned).map((r) => ({ id: r.id, label: r.name, count: r.count, icon: r.icon })),
      any: rows.length + effects.timers.filter((t) => t.pinned).length + effects.resources.filter((r) => r.pinned).length > 0,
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
      ["drops", () => this.#markDropZones()],
      ["itemInputs", () => this.#bindItemInputs()],
      ["paths", () => this.#bindPathSelects()],
      ["woundTiers", () => this.#bindWoundTiers()],
      ["woundPrimes", () => this.#bindWoundPrimes()],
      ["woundLoyalty", () => this.#bindWoundLoyalty()],
      ["woundDue", () => this.#bindWoundDue()],
      ["weaponSets", () => this.#bindWeaponSetSelects()],
      ["healRate", () => this.#bindHealRate()],
      ["overrides", () => this.#markOverriddenInputs()],
      ["runRows", () => bindItemRunRows(this.element)],
      ["disguise", () => bindDisguiseSection(this)],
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

  #mountCasting() {
    const mount = this.element.querySelector('[data-mount="casting"]');
    if (!mount || mount.children.length) return;
    const strip = castingStripElement(this.actor, this, { traditions: false });
    if (strip) mount.append(strip);
  }

  #markDropZones() {
    for (const zone of this.element.querySelectorAll("[data-drop]")) {
      if (zone.dataset.wired) continue;
      zone.dataset.wired = "1";
      zone.addEventListener("dragenter", () => zone.classList.add("is-over"));
      zone.addEventListener("dragleave", () => zone.classList.remove("is-over"));
      zone.addEventListener("drop", () => zone.classList.remove("is-over"));
    }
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
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        const figure = select.closest("[data-wound-loyalty]")?.querySelector("[data-wound-loyalty-figure]");
        if (figure) figure.textContent = select.selectedOptions[0]?.dataset.figure ?? "";
      });
    }
  }

  /**
   * A Weapon sets select records its choice on the set (`setSlot`), not on the
   * form. A choice the set refuses leaves the select as it was: the redraw
   * restores the stored value.
   */
  #bindWeaponSetSelects() {
    for (const select of this.element.querySelectorAll("select[data-weapon-set-slot]")) {
      if (select.dataset.wired) continue;
      select.dataset.wired = "1";
      select.addEventListener("change", (ev) => {
        ev.stopImmediatePropagation();
        const { set, slot } = select.dataset;
        setSlot(this.actor, set, slot, select.value || null)
          .then((result) => {
            if (!result.ok) this.render();
          })
          .catch((error) => console.error(`${MODULE_ID} | weapon set choice failed`, error));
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
   * An item of this actor's dropped on a zone moves it: onto a place it is
   * worn there, onto a container it is stored, onto the loose column it is
   * taken off or out. A stack dropped on another row of the same thing joins
   * it (`joinInTurn`). A bundle arrives as the goods it lists (`dropBundle`),
   * never as a bundle this sheet cannot show. Coin is never copied: off
   * another actor it is handed over, and from nobody it lands on the row of
   * its own kind (`landCoin`). Anything else is the ordinary arrival.
   */
  async _onDropItem(event, item) {
    if (!this.actor.isOwner) return null;
    const zone = event.target?.closest?.("[data-drop]")?.dataset.drop ?? null;
    if (this.actor.uuid === item.parent?.uuid) {
      const own = this.actor.items.get(item.id);
      if (!own || !zone) return null;
      const [kind, key] = zone.split(":", 2);
      try {
        if (kind === "container") {
          const box = this.actor.items.get(key);
          if (box && box.id !== own.id && isContainer(box)) await storeIn(this.actor, own, box);
        } else if (kind === "slot") {
          // The spanning row is keyed by the main hand and draws there. A
          // refused wear says so: the model declines gear that declares no
          // place, or not this one, and a drop that bounces in silence reads as
          // a sheet that ignored it.
          if (!(await placeItem(this.actor, own, key))) notifyGuidance("warn", loc("equipment.notWearable", { name: own.name, slot: wearLabel(key) }));
        } else if (kind === "loose") {
          if (containedIn(own)) await takeOut(own);
          else if (own.type === ITEM_TYPE.weapon) await looseWeapon(own);
          else if (isEquippable(own) && own.system?.equipped) await own.update({ "system.equipped": false });
          else await removeItem(own);
        }
        // A stack let go on another row of the same thing joins it, once the
        // move above has put the two in the same place. The move may have
        // queued a fold of the same two rows, so the join takes its turn after it.
        const onto = this.#itemOf(event.target);
        if (onto && onto.id !== own.id) await joinInTurn(own, onto);
      } catch (error) {
        console.error(`${MODULE_ID} | drop move failed`, error);
      }
      return own;
    }
    if (item.type === ITEM_TYPE.bundle) {
      return dropBundle(this.actor, item);
    }
    if (isCurrency(item)) {
      await landCoin(this.actor, item);
      return null;
    }
    return super._onDropItem(event, item);
  }

  /**
   * A place dropped on the sheet is pinned to it, a monster let go on the Mount
   * line is ridden, and any other actor is hired, as core does. An animal never
   * arrives here: the lib's drop hook seats the character on it first.
   */
  async _onDropActor(event, dropped) {
    if (!this.actor.isOwner || !dropped) return null;
    const storage = libStorage();
    if (storage?.isProvider?.(dropped)) {
      await setPinnedPlace(this.actor, dropped.uuid, true);
      ui.notifications.info(game.i18n.format("ACKS-LOCATION.storage.pinned", { name: dropped.name }));
      return null;
    }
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
        if (type === "lantern") items.push({ kind: "lightShield", lightId: held.id, icon: "fa-solid fa-lightbulb", label: item.name, value: game.i18n.localize("ACKS-EQUIPMENT.light.shutter") });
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
    });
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
    const [cls] = await Promise.all([classForActorAsync(this.actor), raceDocuments(), characterSheetSets.homeland.load()]);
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

  static #onItemEdit(event, target) {
    this.#itemOf(target)?.sheet?.render(true);
  }

  static async #onItemDelete(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    if (!(await confirmDelete({ name: item.name }))) return;
    await item.delete();
  }

  static #onItemShow(event, target) {
    this.#itemOf(target)?.showChatCard?.();
  }

  static async #onItemCreate(event, target) {
    const type = target.dataset.type;
    if (!type) return;
    const [created] = await this.actor.createEmbeddedDocuments("Item", [{ name: loc(`items.new.${type}`), type }]);
    created?.sheet?.render(true);
  }

  /** The Abilities tab's per-list add: a class or general proficiency, picked from the list or made blank. */
  static async #onProficiencyCreate(event, target) {
    await addProficiency(this.actor, target.dataset.list);
  }

  static async #onItemFavorite(event, target) {
    const item = this.#itemOf(target);
    if (item && "favorite" in (item.system ?? {})) await item.update({ "system.favorite": !item.system.favorite });
  }

  static async #onToggleEquip(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    if (item.type === ITEM_TYPE.weapon) await (item.system?.equipped ? sheatheItem(item) : drawItem(item));
    else await item.update({ "system.equipped": !item.system?.equipped });
  }

  static async #onToggleWear(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const worn = Boolean(item.getFlag(MODULE_ID, "gear")?.wornAt);
    await (worn ? removeItem(item) : wearItem(item, target.dataset.slot));
  }

  static async #onCycleGrip(event, target) {
    const item = this.#itemOf(target);
    if (item) await cycleGrip(item);
  }

  /** Save what is in the character's hands as the set the button names. */
  static async #onWeaponSetRemember(event, target) {
    if (!this.actor.isOwner) return;
    await rememberSet(this.actor, target.dataset.set);
  }

  /** Switch to the set the button names, by the gesture it names, and tell the table. */
  static async #onWeaponSetSwitch(event, target) {
    if (!this.actor.isOwner) return;
    await runSwitch(this.actor, target.dataset.set, target.dataset.gesture);
  }

  /** Pick an away weapon up from its row. */
  static async #onPickUpItem(event, target) {
    const item = this.#itemOf(target);
    if (item && this.actor.isOwner) await runPickUp(this.actor, item);
  }

  static async #onCycleStrap(event, target) {
    const item = this.#itemOf(target);
    if (item) await cycleStrap(item);
  }

  static async #onLightAction(event, target) {
    const { light, lightId, lightType } = target.dataset;
    const payload = light === "light" ? { lightType, bearerId: this.actor.id } : { lightId };
    await declareLightAction(this.actor, light, payload);
  }

  static async #onReadyTorch(event, target) {
    const item = this.#itemOf(target);
    if (item) await prepareTorch(this.actor, item);
  }

  static async #onTakeOut(event, target) {
    const item = this.#itemOf(target);
    if (item) await takeOut(item);
  }

  static async #onSplitStack(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const created = await splitOne(item);
    if (created) ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.itemSheet.equip.splitDone", { name: created.name }));
  }

  static async #onDivideStack(event, target) {
    await promptDivide(this.#itemOf(target));
  }

  /** Use… on a row: ask how much and spend it through the stack's own store, in a fight or out of one. */
  static async #onUseStack(event, target) {
    const item = this.#itemOf(target);
    if (!item || !this.actor.isOwner) return;
    const fill = fillOf(item);
    if (fill?.unseen && !game.user?.isGM) return;
    await promptUse(item, { omitCount: blindTo(fill) });
  }

  /**
   * Consolidate on a row. In a fight a player is told it waits and nothing is
   * written; the Judge is warned and it goes ahead, as does a draw from a locked
   * container the seat holds no key to (`passLock`).
   */
  static async #onConsolidateStack(event, target) {
    const item = this.#itemOf(target);
    if (!item || !this.actor.isOwner) return;
    const plan = planConsolidate(this.actor, item);
    if (!plan.draws.length) return;
    if (actorInFight(this.actor)) {
      const judge = Boolean(game.user?.isGM);
      notifyGuidance("warn", game.i18n.format(judge ? "ACKS-EQUIPMENT.consolidate.inFightJudge" : "ACKS-EQUIPMENT.consolidate.inFightPlayer", { name: this.actor.name }));
      if (!judge) return;
    }
    for (const box of plan.bypassed) await passLock(this.actor, box, "consolidate");
    await consolidate(this.actor, item);
  }

  static async #onContainerToggle(event, target) {
    const item = this.#itemOf(target);
    if (item) await setConcealed(item, !item.getFlag(MODULE_ID, "container")?.concealed);
  }

  static async #onContainerLock(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const locked = isLocked(item);
    if (locked && !(await passLock(this.actor, item, "unlock"))) return;
    await (locked ? setOpened(item, true) : setLocked(item, true));
  }

  static async #onContainerPick(event, target) {
    const item = this.#itemOf(target);
    if (item) await pickLock(this.actor, item);
  }

  static async #onContainerBash(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const fragile = Boolean(item.getFlag(MODULE_ID, "container")?.fragile);
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize("ACKS-EQUIPMENT.container.bash") },
      content: `<p>${game.i18n.format(fragile ? "ACKS-EQUIPMENT.container.bashConfirmFragile" : "ACKS-EQUIPMENT.container.bashConfirm", { name: item.name })}</p>`,
    });
    if (ok) await bashOpen(this.actor, item);
  }

  static async #onContainerEmpty(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    if (!(await passLock(this.actor, item, "empty"))) return;
    const n = await emptyContainer(this.actor, item);
    if (n) ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.container.emptied", { n, name: item.name }));
  }

  // `setDown` says how it went itself (a refusal, or the Judge's warning), so
  // nothing is notified here.
  static async #onContainerSetDown(event, target) {
    const item = this.#itemOf(target);
    if (item) await setDown(this.actor, item);
  }

  static async #onAnnotateAll() {
    let n = 0;
    for (const item of this.actor.items) {
      if (!isGoods(item)) continue;
      if (await annotateItem(item)) n++;
    }
    ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.container.annotated", { n }));
  }

  #placeOf(target) {
    const uuid = target?.closest?.("[data-place-uuid]")?.dataset.placeUuid;
    return uuid ? libStorage()?.resolveActorSync?.(uuid) ?? null : null;
  }

  /** The companion slot a row names: its ability and the effect's index. */
  #companionSlotOf(target) {
    const row = target.closest("[data-ability-id]");
    const item = this.actor.items.get(row?.dataset.abilityId ?? "");
    return item ? { item, index: Number(row.dataset.slot) } : null;
  }

  static #onCompanionOpen(event, target) {
    const slot = this.#companionSlotOf(target);
    const found = slot && companionSlots(this.actor).find((s) => s.item.id === slot.item.id && s.index === slot.index);
    found?.companion?.sheet?.render(true);
  }

  static async #onCompanionChoose(event, target) {
    const slot = this.#companionSlotOf(target);
    if (slot) await openCompanionPicker(this.actor, slot.item, slot.index);
  }

  static async #onCompanionRelease(event, target) {
    const slot = this.#companionSlotOf(target);
    if (slot) await releaseCompanion(this.actor, slot.item, slot.index);
  }

  static #onPlaceOpen(event, target) {
    this.#placeOf(target)?.sheet?.render(true);
  }

  static async #onPlaceDeposit(event, target) {
    const place = this.#placeOf(target);
    if (place) await openStashDialog(this.actor, place);
  }

  static async #onPlaceRetrieveAll(event, target) {
    const place = this.#placeOf(target);
    const api = libStorage();
    if (!place || !api) return;
    const spec = api.storedItems(place, { ownerUuid: this.actor.uuid }).map((i) => ({ id: i.id }));
    if (spec.length) await api.retrieve(place, this.actor, spec);
  }

  /** Unfold or fold the list of what lies in a pile. */
  static #onPlaceFold(event, target) {
    const uuid = target.closest("[data-place-uuid]")?.dataset.placeUuid;
    if (!uuid) return;
    if (this.#ui.openPiles.has(uuid)) this.#ui.openPiles.delete(uuid);
    else this.#ui.openPiles.add(uuid);
    this.render();
  }

  /** Take one line of a pile onto this character, loose (`takeFromPile`). */
  static async #onPileTake(event, target) {
    const line = target.closest("[data-pile-line]");
    const pile = this.#placeOf(target);
    if (!line || !pile) return;
    await takeFromPile(this.actor, pile, line.dataset.pileLine, line);
  }

  static async #onPlacePin(event, target) {
    const place = this.#placeOf(target);
    if (!place) return;
    await setPinnedPlace(this.actor, place.uuid, !pinnedPlaces(this.actor).has(place.uuid));
    this.render();
  }

  static #onMountOpen() {
    mountOf(this.actor)?.sheet?.render(true);
  }

  static async #onMountDismount() {
    await dismount(this.actor);
  }

  /* -------------------------------------------- */
  /*  Actions — stats, class, abilities            */
  /* -------------------------------------------- */

  static async #onToggleTraining(event, target) {
    const { group, slot } = target.dataset;
    if (!group || !slot || !this.#ui.trainingEdit) return;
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
    if (!shortcut || !this.#ui.trainingEdit) return;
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

  /** The pencil: arm the training pills, or put them back to rest. */
  static #onTrainingEdit() {
    this.#ui.trainingEdit = !this.#ui.trainingEdit;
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

  static #onSpellCast(event, target) {
    const item = this.#itemOf(target);
    if (typeof item?.use !== "function") return;
    // The system's `use` on a spell counts the casting and shows its card. A row under a list's heading names that list, so a spell on two lists spends the slot of the one it was pressed under. The control shows a busy mark while the cast window is not yet open, and a second press then is ignored.
    const tradition = target.closest("[data-item-id]")?.dataset?.tradition;
    void useWithBusy(item, target, { skipDialog: skipDialogFor(event), ...(tradition ? { tradition } : {}) });
  }

  /** A summoning spell's Dismiss: every creature its casts left standing on the scene the party cell counts on, riding in a party token included. */
  static async #onSpellDismiss(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const scene = currentScene();
    const entries = standingBySpell(summonsOnScene(this.actor, scene)).get(item.id) ?? [];
    await promptDismiss(this.actor, { entries, scene });
  }

  /** A spell row's repertoire toggle: a spell in the repertoire is kept in the spell book only, and one kept there goes back, the flag cleared rather than written false. */
  static async #onSpellRepertoire(event, target) {
    const item = this.#itemOf(target);
    if (!item) return;
    const path = `flags.${MODULE_ID}.${FLAG_BOOK_ONLY}`;
    await item.update({ [path]: isBookOnly(item) ? unset() : true });
  }

  static async #onSpellReset() {
    const updates = this.actor.items.filter((i) => i.type === ITEM_TYPE.spell).map((i) => ({ "_id": i.id, "system.cast": 0, "system.memorized": 0 }));
    if (updates.length) await this.actor.updateEmbeddedDocuments("Item", updates);
  }

  static async #onRest() {
    await bedRest(this.actor);
  }

  /** A hand slot pip under a tradition's heading: a filled one (`data-spent`) gives the slot back, an empty one spends it. */
  static async #onPoolSlot(event, target) {
    await adjustPool(this.actor, target.dataset.tradition, target.dataset.slot, target.dataset.spent === "true" ? -1 : 1);
  }

  /** A points tradition's heading control: its `data-delta` is the change to the spent total. */
  static async #onPoolPoints(event, target) {
    await adjustPool(this.actor, target.dataset.tradition, "points", Number(target.dataset.delta) || 0);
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

  static async #onFateAdjust(event, target) {
    if (!heroicFateOn()) return;
    const delta = num(target.dataset.delta);
    const cur = num(this.actor.system?.details?.fatepoints);
    await this.actor.update({ "system.details.fatepoints": Math.max(0, cur + delta) });
  }
}

export { TAB_ORDER };
