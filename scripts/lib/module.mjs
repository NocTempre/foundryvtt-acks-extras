/* global game, CONFIG, Hooks, Actor, foundry */
/**
 * The shared library — primitives every feature uses, and the module's PATCH
 * LAYER on the acks system.
 *
 * The system is an unmodifiable reference (this repo's CLAUDE.md). Anything
 * the module needs that the system does not provide — a new actor sub-type, a
 * compatibility stub the system's own code demands, a baseline the system spells
 * out per type instead of sharing — lands here, once, rather than in each
 * feature that happens to need it first. A feature patches core directly only
 * for behaviour unique to its own domain.
 *
 * Scope:
 *   - the effect/ability vocabulary and field-builders
 *   - the scoping primitives the social rolls need
 *   - the layered tables registry, service registry, ruledata loader
 *   - **actor compatibility stubs** — one definition of the fields the system
 *     touches on every actor
 *   - **the `acks-extras.animal` actor sub-type** — an animal is a monster you can
 *     also buy, load and ride, so its combat block uses the monster's own field
 *     paths and everything that reads a monster reads it unchanged
 *   - **mount binding** — the "who is riding what" fact the equipment
 *     feature's mounted-combat overlay reads
 *   - **the shared item baseline** — one answer to "is this physical / can it
 *     be equipped / what does it weigh", which the system spells out per type
 */
import { acksExtras } from "../namespace.mjs";
import { movementScales, vocab, wallGeometry, wallLayers, fields, library, tables, tableCodecs, services, itemModel, mount, attachment, capacity, money, bucketModel, bucketValue, moneyLogic, storage, places, actorRead, groups, groupEncounter, org, templateLogic, damageType, auraReachLogic, itemRunLogic, senses, light, timeUnit, perception, conditions, movementModes, survival } from "./published.mjs";
import { MODULE_ID, LANG_PREFIX, ANIMAL_TYPE, GROUP_TYPE, TEMPLATE_TYPE, STATES_LOST_HOOK, FLAG_ROLL_MODS, FLAG_TURN_LIFE, FLAG_ENDS_ON, ROUND_ENDED_HOOK, TURN_BEGAN_HOOK, TURN_ENDED_HOOK } from "./constants.mjs";
import { turnLifeStep, readTurnLife, turnEdges, TURN_LIFE_EDGES } from "./turn-life.mjs";
import { ENDS_ON_CAUSES, readEndsOn, endedBy } from "./ends-on.mjs";
import { elementOf, isPrimaryGM, primaryGMSettled } from "./util.mjs";
import { registerUiPresetSettings, promptUiPreset, refreshSheetDefaults } from "./ui-preset.mjs";
import { drawStyle, effectiveLook, followPreset, registerStyle } from "./style.mjs";
import { StyleApp, openStyle, refreshStyle } from "./apps/style-app.mjs";
import { registerStyleSheet } from "./apps/style-table-sheet.mjs";
import { declareLibraryIndexFields } from "./library.mjs";
import REFUSING_DOCS from "./rules/refusing-docs.mjs";
import { RuleSet, ruleSets } from "./rules/rule-set.mjs";
import { RulesMixin } from "./rules/rules-mixin.mjs";
import { StoredFigure } from "./rules/stored-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";
import "./carried-light-figure.mjs";
import "./carry-figure.mjs";
import "./ledger-page.mjs";
import "./load-rule-figure.mjs";
import "./disguise-figure.mjs";
import "./defenses-figure.mjs";
import "./wound-codecs.mjs";
import "./encounter-codecs.mjs";
import "./people-codecs.mjs";
import "./treasure-codecs.mjs";
import "./harvest-codecs.mjs";
import "./calendar-codecs.mjs";
import "./equipment-codecs.mjs";
import "./henchmen-codecs.mjs";
import "./magic-item-codecs.mjs";
import "./rules/catalog.mjs";
import { COIN_SCOPE_SETTING } from "./money.mjs";
import { COIN_ORDER_TEMPLATE, bindCoinOrder, coinOrderView, installCoinOrder } from "./coin-order.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "./bucket.mjs";
import { applySettlement } from "./bucket-apply.mjs";
import {
  restoreCompendiumLibrary,
  fileImportedPack,
} from "./compendium-folders.mjs";
import { installPolyglotBridge, publishWorldLanguages } from "./polyglot.mjs";
import { registerManagedEffectGuard, lockManagedEffectRows } from "./managed-effects.mjs";
import { associateLabels } from "./a11y.mjs";
import { keyboardWindow } from "./tab-keys.mjs";
import { hideEditorSecrets, keepHiddenSecrets } from "./secrets.mjs";
import { watchWindowTitle } from "./window-title.mjs";
import { installWindowResize } from "./window-resize.mjs";
import { installGlyphs } from "./glyph.mjs";
import { markGameIcons } from "./icons.mjs";
import { installSelectSockets } from "./select-socket.mjs";
import { installTypingKept } from "./typing-kept.mjs";
import { installPressKept } from "./press-safe-change.mjs";
import { installOpeningWatched } from "./watch-mixin.mjs";
import { installCompactTabs } from "./compact-tabs.mjs";
import { installDocumentRecord } from "./document-record.mjs";
import { installAmbientDaylightField } from "./ambient-daylight.mjs";
import { installHelpLinks } from "./help-links.mjs";
import { installPlayersOnlyTiles } from "./players-only-tile.mjs";
import { keepDetachedMarks } from "./client-pins.mjs";
import { summonerOf, summonsOf, placeSummons, pickPlacement, summonVerdict, dismissSummons, pickSummon, registerSummonPolicy, registerSummons } from "./summons.mjs";
import { creatureOpens, packIdOfUuid } from "./summons-logic.mjs";
import { loadRuledata } from "./ruledata.mjs";
import { resolveLevelValue } from "./vocab.mjs";
import { acksCompatStubs, carryLook, savingThrowFields, clearNewOnModuleType } from "./actor-compat.mjs";
import AnimalData from "./data/animal-data.mjs";
import GroupData from "./data/group-data.mjs";
import TemplateData from "./data/template-data.mjs";
import { ORG_PARTIALS, redrawWindowsNaming } from "./org-chart-ui.mjs";
import { CONFIRM_REMOVE_SETTING } from "./org-chart-ui-logic.mjs";
import { CONFIRM_DELETE_SETTING } from "./confirm-delete.mjs";
import { DELETE_LINKED_SETTING, WARN_DELETE_SETTING } from "./org-delete-logic.mjs";
import { GroupSheet } from "./apps/group-sheet.mjs";
import { TemplateSheet } from "./apps/template-sheet.mjs";
import { registerMountDrop } from "./mount.mjs";
import { registerTrainingStamp } from "./animal-training.mjs";
import { registerStorageCleanup, registerStorageRelay, DELETE_POLICY_SETTING } from "./storage.mjs";
import { registerGroupCleanup, registerStackDrop } from "./group.mjs";
import { registerEncounterTokens } from "./group-encounter.mjs";
import { FollowerCardSheet, fullSheetOf } from "./apps/follower-card-sheet.mjs";
import { followerCardContext, renderFollowerCard, FOLLOWER_CARD_TEMPLATE, FOLLOWER_CARD_HOOK } from "./follower-card.mjs";
import { FRAME_TEMPLATES } from "./frame.mjs";
import {
  installAttackThrowPatch,
  addAttackContributor,
  attackInFlight,
  carrierOf,
  isSpellCarrier,
  magicDamageSpec,
  spellCarrier,
  MAGIC_ATTACK_TYPE,
  PRE_ATTACK_HOOK,
  POST_ATTACK_HOOK,
  TARGET_AC_FLAG,
  ATTACK_BARS_FLAG,
} from "./patches/attack-throw.mjs";
import * as saves from "./saves.mjs";
import { drawQuietly } from "./roll-audience.mjs";
import { installGoodsDrag } from "./patches/goods-drag.mjs";
import { installSurpriseCardPatch, SETTING_SURPRISE_CARD } from "./patches/surprise-card.mjs";
import { installAnimationBridge } from "./animations.mjs";
import { installAttackApply } from "./attack-apply.mjs";
import { installAttackBars } from "./attack-bars.mjs";
import { installAttackCardTargetAc } from "./attack-card-target-ac.mjs";
import { installRunMark } from "./run-mark.mjs";
import { installZeroHp } from "./zero-hp.mjs";
import { installAttackSide, SETTING_ATTACK_SIDE, SETTING_ATTACK_SIDE_PICK } from "./attack-side.mjs";
import { installAttackRetarget } from "./attack-retarget.mjs";
import { installReferredNames } from "./referred-names.mjs";
import { installDelayedDamage } from "./delayed-damage.mjs";
import { declareDefenseTables } from "./defenses.mjs";
import { declareThrowTables } from "./throws.mjs";
import { declareEscapeTables } from "./escape.mjs";
import { declareWoundTables } from "./wounds.mjs";
import { declareDisguiseTables } from "./disguise-rule.mjs";
import { installInitiativeCardPatch, SETTING_INITIATIVE_CARD } from "./patches/initiative-card.mjs";
import { installHeadScene, registerSceneSettings } from "./scene-art.mjs";
import { installWindowHeads } from "./header-band.mjs";
import { installActorlessTokenPatch } from "./patches/actorless-token.mjs";
import { installCombatRoundPatch } from "./patches/combat-round.mjs";
import { installCombatStartPatch } from "./patches/combat-start.mjs";
import { installTurnOrderPatch } from "./patches/turn-order.mjs";
import { installGroupInitiativePatch } from "./patches/group-initiative.mjs";
import { installExperienceAwardPatch } from "./patches/experience-award.mjs";
import { installHealingRatePatch } from "./patches/healing-rate.mjs";
import { installLeavingGuard } from "./leaving.mjs";
import { installMoraleRollPatch, SETTING_MORALE_PAGE } from "./patches/morale-roll.mjs";
import { installLoyaltyRollPatch } from "./patches/loyalty-roll.mjs";
import { installAdventuringRollPatch } from "./patches/adventuring-roll.mjs";
import { installReactionRollPatch } from "./patches/reaction-roll.mjs";
import { installRollModesPatch } from "./patches/roll-modes.mjs";
import { installStoredInputs } from "./patches/stored-inputs.mjs";
import { installWallTintPatch } from "./patches/wall-tint.mjs";
import { installTokenLightPaddingPatch } from "./patches/token-light-padding.mjs";
import { installPackBufferOrphan } from "./patches/pack-buffer-orphan.mjs";
import { installCompendiumEmptyLoadPatch } from "./patches/compendium-empty-load.mjs";
import { installWornEffectsPatch } from "./patches/worn-effects.mjs";
import { installPreparedChangesPatch } from "./patches/prepared-changes.mjs";
import { installWelcomeVersionPatch } from "./patches/welcome-version.mjs";
import { addSpellUseClaimant, installSpellUsePatch, removeSpellUseClaimant } from "./patches/spell-use.mjs";
import { addItemUseClaimant, installItemUsePatch, removeItemUseClaimant } from "./patches/item-use.mjs";
import * as auraReach from "./aura-reach.mjs";
import { installPowerPlace, registerPowerPlace } from "./power-place-live.mjs";
import { POWER_DOC, POWER_TABLE } from "./power-place.mjs";
import * as itemRun from "./item-run.mjs";
import { installItemRunPresenter } from "./item-run-presenter.mjs";
import { installCardAreas } from "./card-areas.mjs";
import { installItemRunCardIndex } from "./item-run-card-index.mjs";
import { installItemRunStrip, reachStripFor } from "./item-run-strip.mjs";
import { SCALE_TEMPLATE } from "./scale.mjs";
import { installReachGlyph } from "./reach-glyph.mjs";
import { installItemRunHud } from "./item-run-hud.mjs";
import { installInLair } from "./in-lair.mjs";
import { installGearEffectSheet } from "./gear-effect-sheet.mjs";
import { declareCreatureTables } from "./creature-tables.mjs";
import { declareHarvestTables } from "./harvest.mjs";
import { registerPerceptionModes } from "./perception.mjs";
import {
  STATUS_PALETTE_SETTING, attackBarVerdict, installConditionRolls, lift, loseRecords, loseStates, lossInFlight, onStatusPaletteChange, readStatusPalette, registerStatusEffects,
} from "./status-effects.mjs";
import { installAttackBoard } from "./attack-board.mjs";
import { SETTING_ERRATA } from "./errata.mjs";
import { installStaticInitiative, SETTING_STATIC_INITIATIVE, STATIC_RULES, staticInitiativePicked } from "./static-initiative.mjs";
import { installRollGates } from "./roll-gates.mjs";
import { countsOnce, ownSaveParts, partHolds, recordImmunity, recordParts, registerItemBonusSource, rollModsOf, throwResolution } from "./roll-mods.mjs";
import { installRollMods } from "./roll-mod-rows.mjs";
import { availableRollMods, castableSpells, registerSpellReach, registerSpellSource, spellSourcesReady, spellRefOf, SPELL_CAPACITY } from "./spell-sources.mjs";
import { StatusPaletteMenu, openStatusPalette, refreshStatusPalette } from "./apps/status-palette-app.mjs";
import {
  SETTING_MANAGE_VISION,
  installBlindHold,
  migrateWorldVision,
  syncActorTokens,
  syncNightVisionTokens,
  syncSceneTokens,
  syncTokenFromActor,
} from "./token-sync.mjs";
import {
  SETTING_ADVANCE_WORLD_TIME, SETTING_DAWN_HOUR, SETTING_DUSK_HOUR,
  mayAdvanceWorldTime, onWorldTimeAdvanced, clockReading, isNightOf, isNightNow, darkBounds, isDarkAt,
  secondsToNextDawn, untilNextDawn, dawnWithin, warnCalendarDay,
  DAYS_PER_WEEK, currentCalendar, secondsPerDay, daysPerWeek, secondsPerWeek, monthsPerYear,
  averageMonthDays, monthsToDays, spanSeconds, spanDays, perMonth, ofMonth, monthKey,
  monthStart, nextMonthStart, monthsBetween, weekOfMonth, daysUntil,
} from "./world-time.mjs";
import { SETTING_ROUNDS_PER_TURN, SETTING_TURNS_PER_HOUR } from "./time-unit.mjs";
import { installWorldCalendar } from "./world-calendar.mjs";
import { wearDisguise, takeOffDisguise, disguiseOf, revealAllDisguises, installDisguiseTracker } from "./actor-disguise.mjs";
import { installFollowerCardDisguiseChip } from "./actor-disguise-sheet.mjs";
import { danglingRefCheck, fixEach, fixRepairs, registerRepairCheck, repairChecks, scanRepairs } from "./repair.mjs";
import { registerLibRepairChecks } from "./repair-checks.mjs";
import { RepairMenu, openRepairTool } from "./apps/repair-app.mjs";
import { AutomationsMenu } from "./apps/automations-app.mjs";
import { registerAutomations } from "./automations.mjs";
import { registerTableCount } from "./table-count.mjs";
import { drawTableCount, showTableCount } from "./apps/table-count-app.mjs";
import { reportProblem } from "./report-data.mjs";
import { adjustTargets, installRecreatedHitPoints } from "./hp.mjs";
import { hpEligibility, planHpChange } from "./hp-logic.mjs";
import { installHpControl, openHpTool } from "./apps/hp-app.mjs";

// The documents whose reads refuse a table no entry loaded (`rules/refusing-docs.mjs`).
for (const docId of REFUSING_DOCS) tables.setReadMode(docId, "refuse");

/** The actor sub-types this library adds to the system (named in constants.mjs). */
export { ANIMAL_TYPE, GROUP_TYPE, TEMPLATE_TYPE };

/**
 * The actor types whose face can be flipped to the Follower Card per instance
 * (`setFollowerSheet`, the directory menu). Nothing flips one on its own: a
 * hireling opens on its type's sheet like anyone else.
 */
const FOLLOWER_TYPES = new Set([vocab.ACTOR_TYPE.character, vocab.ACTOR_TYPE.monster]);
const FOLLOWER_SHEET_KEY = `${MODULE_ID}.FollowerCardSheet`;

/** The library's own implementation of its API surface. */
const localImpl = Object.freeze({
  // Rises whenever the surface below changes shape; a consumer gates on it.
  apiVersion: 123,
  vocab,
  fields,
  /**
   * Segments and the graph a set of them draws (wall-geometry.mjs): crossings,
   * distances, an endpoint-tolerant graph, and how far it is ALONG the lines.
   * Foundry-free, so a macro can measure a route without a canvas.
   */
  wallGeometry,
  /**
   * A LAYER over a wall (wall-layers.mjs) — what a drawn line MEANS to this
   * module. The flag read and write, the non-blocking shape, core's one
   * drawing-preset slot, and the region a selection's loop encloses.
   */
  wallLayers,
  /**
   * The imported library, wherever it lives (library.mjs): `libraryItems` /
   * `libraryActors` / `libraryDocs(type)` read the sidebar AND the importer's
   * world packs and the documents they hold now, and load nothing. `loadLibrary(types)`
   * awaits the whole shelves of any types, `whenReady()` is `loadLibrary()` of
   * every type, and `libraryDocsWhere(type, match)` reads only the documents a
   * test on the index row picks, with no whole-shelf load. A shelf
   * answers the documents it holds, so an outside caller
   * awaits `loadLibrary` or `whenReady()` before a synchronous read. Every "what has this world
   * imported?" question goes through it — a bare `game.items` finds an empty
   * shelf, because imports are written to a pack.
   */
  library,
  resolveLevelValue,
  tables,
  /**
   * The seams that load rules tables at an update's entry (lib/rules/):
   * `RuleSet` (a feature's rules documents: `load`, `inHand`, `command(fn,
   * {refuse})`, `actions(map)`, `api(namespace)` for the members of a public
   * namespace that read a table), `ruleSets(definitions)` (a `rule-sets.mjs`
   * made into sets), `RulesMixin(Base)` (a window that loads its sets when it
   * opens and writes nothing), `StoredFigure` (the base
   * of a figure an object stores, recomputed when a table is written) and
   * `figureKeeper` (the one keeper: `register(figure)`, `run(figureId)`,
   * `marks()`, `catchUp()`).
   */
  rules: { RuleSet, ruleSets, RulesMixin, StoredFigure, figureKeeper },
  /**
   * The codec registry of imported rules tables held in the rules compendium, and
   * the column, digest and re-import helpers (table-codecs.mjs). Foundry-free.
   */
  tableCodecs,
  /**
   * Which modifiers a thing meets, and in what order. The middle the three
   * speed derivations were missing: a vehicle adjusts the march, a vessel is
   * an independent layer, and a flier is neither.
   */
  movementModes,
  /** Hunger and thirst, a day at a time. Formation automates it for a group. */
  survival,
  /**
   * A person's apparent identity (actor-disguise.mjs): `wearDisguise(actor,
   * {kind, name, img, of})` puts a name and face on an actor, its prototype
   * token and its linked tokens (an unlinked token's synthetic actor takes it
   * on that token alone), keeping the truth in a flag; `takeOffDisguise(actor)`
   * puts the truth back; `disguiseOf(actor)` reads the mask or null;
   * `revealAllDisguises()` lifts every mask in the world, as an uninstall must.
   * Foundry's own permissions gate who may write.
   */
  wearDisguise,
  takeOffDisguise,
  disguiseOf,
  revealAllDisguises,
  /**
   * The standing repair tool (repair.mjs, repair-logic.mjs): `register` a
   * check, `checks` lists them, `scan` and `fix` run them as the window does
   * (fix rescans, and judges by what it finds), `open` shows the window,
   * `danglingRefCheck` builds the commonest check, and `fixEach` shapes a
   * per-finding fix's results. GM only.
   */
  repair: {
    register: registerRepairCheck,
    checks: repairChecks,
    scan: scanRepairs,
    fix: fixRepairs,
    open: openRepairTool,
    danglingRefCheck,
    fixEach,
  },
  /**
   * The group hit-point tool (hp.mjs, hp-logic.mjs): `open` shows the window
   * on tokens, actors or party ids (the selection when given none), `adjust`
   * makes one change without it, `plan` computes a change as core's
   * `applyDamage` would, and `eligibility` says why an actor is left out.
   * `open` and `adjust` take the rows the calling seat owns, a Judge's every row.
   */
  hp: {
    open: openHpTool,
    adjust: adjustTargets,
    plan: planHpChange,
    eligibility: hpEligibility,
  },
  /**
   * The world clock as this module reads it (world-time.mjs): whether it may
   * move the clock, the one watcher for a clock that moved, and `clockReading`
   * — the hour, the day's length, the dark's bounds from the two hour settings,
   * and whether it is dark now — and `isNightNow` / `isNightOf`, which put a
   * Judge's word on the hour over that. `isDarkAt`, `darkBounds`, `secondsToNextDawn`
   * and `dawnWithin` are the pure halves; `untilNextDawn` is the seconds from
   * the clock now to the next dawn. The calendar's units are read here too: the
   * day, the week, the average month, a duration or rate in months, and a
   * calendar month's boundaries, each the live calendar's (docs/lib/API.md,
   * "`worldTime`").
   */
  worldTime: {
    SETTING_ADVANCE_WORLD_TIME,
    SETTING_DAWN_HOUR,
    SETTING_DUSK_HOUR,
    mayAdvanceWorldTime,
    onWorldTimeAdvanced,
    clockReading,
    isNightOf,
    isNightNow,
    darkBounds,
    isDarkAt,
    secondsToNextDawn,
    untilNextDawn,
    dawnWithin,
    DAYS_PER_WEEK,
    currentCalendar,
    secondsPerDay,
    daysPerWeek,
    secondsPerWeek,
    monthsPerYear,
    averageMonthDays,
    monthsToDays,
    spanSeconds,
    spanDays,
    perMonth,
    ofMonth,
    monthKey,
    monthStart,
    nextMonthStart,
    monthsBetween,
    weekOfMonth,
    daysUntil,
  },
  /**
   * A RollTable drawn with nothing posted (roll-audience.mjs): the dice show
   * to the GMs and the caller renders the results on a card of its own.
   */
  drawQuietly,
  services,
  loadRuledata,
  // --- patch layer ---
  acksCompatStubs,
  savingThrowFields,
  AnimalData,
  ANIMAL_TYPE,
  /** The `acks-extras.group` stackable actor: model + lifecycle ops. */
  GroupData,
  GROUP_TYPE,
  groups,
  /**
   * An encounter: a group rolled up from its creature's ecology
   * (group-encounter.mjs). `rollEncounter`, `makeEncounter`, `createEncounterGroup`, `rollRefusal`, and
   * `ROLL_CONTEXT_HOOK`, where a feature answers which line a scene reads.
   */
  groupEncounter,
  /**
   * The organisation chart (org.mjs, org-host.mjs, org-tree-logic.mjs): the rows a
   * faction or a group hosts in `units`, `orgHostOf` (which host and row a holder
   * stands on), `addRow`, `setHolder`, `sendOut`, `recall`, `sendOutHolder` and `recallHolder` (a follower sent out and recalled by its own uuid), `join`, `leave`, `deleteRow` and the plan runner
   * `runPlan`, a group's own gestures (`joinFaction`, `makeFaction`, `leaveFaction`, `factionLineOf`, `worldFactions`), the Foundry-free plans, the
   * two views `orgChart` and `locations` (the places they read are `placesOf`), and the morale part a group takes from
   * the units above it. docs/lib/ORGANISATION.md.
   */
  org,
  /** The `acks-extras.template` generator actor: model + pure roll/resolve. */
  TemplateData,
  TEMPLATE_TYPE,
  templateLogic,
  /**
   * One actor attached to another in a role (attachment.mjs): the single
   * carry model — attach / detach / attachedTo / attachmentOf / carrierOf /
   * carrierChain / rootCarrierOf / ATTACH_ROLES. Mounting, boarding,
   * harnessing and lashed-on cargo are all this one flag.
   */
  attachment,
  /**
   * Mount binding: mountOf / riderOf / isMounted / mountActor / dismount /
   *  unseat — the rider-role FACADE over `attachment`, kept for the
   *  mounted-combat vocabulary.
   */
  mount,
  /**
   * Capacity over any document (capacity.mjs): capacity6/load6/overCapacity
   * in sixths of a stone, capacityStone/loadStone for display. One answer for
   * a character, a monster or mount (rider included), and a container item;
   * borneBy6 and the load of a mount answer null where a rider's body weight
   * is not imported.
   */
  capacity,
  /**
   * Money as a physical thing (money.mjs + money-logic.mjs): transferCoin —
   * the location-gated payment that lands coin on the payee's row of its
   * kind and makes exact change — with mintCoin and sinkCoin for coin from
   * nowhere and to nobody, the spend planner and the change planner, exchange
   * terms by place, the HOUSE_OWNER sentinel and creditCoin. Where a holder's
   * coin is kept is coinStores; the order they pay from and receive into is
   * coinOrderOf / setCoinOrder, and gatherCoin folds duplicate rows.
   */
  money: { ...moneyLogic, ...money },
  /**
   * The coin-order controls a sheet draws (coin-order.mjs): `view` builds what
   * the `TEMPLATE` partial is handed — the two option lists, the rows a fold
   * would take away, the world's standing reach — and `bind` wires a block a
   * sheet injected after its render hooks ran. Every actor sheet's own blocks
   * are bound as it renders.
   */
  coinOrder: { view: coinOrderView, bind: bindCoinOrder, TEMPLATE: COIN_ORDER_TEMPLATE },
  /**
   * The inventory bucket (bucket.mjs, bucket-value.mjs, bucket-apply.mjs):
   * the entry a drop makes, the total against an amount due, the fit a row
   * opens on, the valuation of an item, a monster part, a creature and a
   * character victim (every figure passed in), the settlement plan for an
   * outcome and its writer, and `bucketView` for `TEMPLATE`, the partial a
   * window draws. A window's policy decides what it accepts, owes and does with
   * its rows; the bucket states no rule (docs/lib/API.md, "The inventory bucket").
   */
  bucket: { ...bucketModel, ...bucketValue, applySettlement, TEMPLATE: BUCKET_TEMPLATE },
  /**
   * The compendium sidebar: where every ACKS pack sits
   * (compendium-folders.mjs). `restoreCompendiumLibrary` is the macro's call
   * and OVERRULES a Judge's arrangement; `fileImportedPack` shelves a world
   * pack the importer has just made and leaves one that has a folder, or a
   * cleared one, as it is. Nothing here hides a pack — every compendium a
   * world has stays in the sidebar.
   */
  packs: {
    restoreCompendiumLibrary,
    fileImportedPack,
  },
  /**
   * Handing Polyglot the world's own imported languages (polyglot.mjs). The
   * system's provider already answers what a character speaks; exposed so a
   * world that imports through its own automation can refresh the selector
   * without waiting for a reload.
   */
  polyglot: { publishWorldLanguages },
  /**
   * What a creature perceives (senses.mjs): canSeeInDark for the movement
   * rules, senseProfile for the Foundry sight a token should carry.
   */
  senses,
  /** The kinds of light, their imported figures, and who is bearing one (light.mjs). */
  light,
  /** The dungeon turn and the round: the rounds to a turn and turns to an hour, and the seconds they make (time-unit.mjs). */
  timeUnit,
  /** The ACKS senses as Foundry vision/detection modes (perception.mjs). */
  perception,
  /**
   * Writing those senses onto tokens (token-sync.mjs). `migrateWorld` is the
   * world-wide sweep, and this key is its only route: no hook runs it and no
   * shipped macro calls it. The rest are the per-scene and per-actor passes
   * the hooks run, exposed so a world with its own automation can drive them
   * at a moment this module has no hook for.
   */
  vision: {
    SETTING: SETTING_MANAGE_VISION,
    migrateWorld: migrateWorldVision,
    syncScene: syncSceneTokens,
    syncActor: syncActorTokens,
    syncNightVision: syncNightVisionTokens,
  },
  /**
   * Storage at a place (storage.mjs): goods that belong to a character but are
   * not on them. Any actor flagged a PROVIDER holds real embedded items stamped
   * with whose they are — settlements today, base camps and wagons later.
   * stash / retrieve / moveStored, plus the deletion fallback.
   */
  storage,
  /**
   * PLACES (place.mjs) — the layer above storage: what a place is inside of,
   * what living thing is in it, and how many of it there are. A location actor,
   * a provider actor and an equipment container item all reduce to one
   * node shape, so a chest is the trivial case of a duchy rather than a
   * separate mechanism. Nesting (cycle-guarded), rosters, stack splitting.
   */
  places,
  /**
   * A character's summoned creatures (summons.mjs): `summonerOf` reads whose
   * summon a creature is, `summonsOf` lists a character's on a scene,
   * `placeSummons` has the seat click where each stands (`pickPlacement`, the
   * clicks alone; `summonVerdict`, the checks before them) and the GM's client
   * make the tokens, `dismissSummons` confirms and has the GM remove them,
   * `pickSummon` asks the creature and count of a spell's cast, and
   * `registerSummonPolicy` adds a feature's refusal to the placement check, and
   * `creatureOpens` says whether a user can open a creature (the test the
   * placement applies), for a surface that names it only to a seat that can.
   */
  summons: {
    summonerOf, summonsOf, placeSummons, pickPlacement, summonVerdict, dismissSummons, pickSummon, registerSummonPolicy,
    // An index entry's pack is read from the world's registry unless the caller hands its own lookup.
    creatureOpens: (doc, user, { packOf = (uuid) => game.packs?.get(packIdOfUuid(uuid)) ?? null } = {}) => creatureOpens(doc, user, { packOf }),
  },
  /** Shared item baseline: isPhysical / isEquippable / weight6Of / … */
  itemModel,
  /** System actor reads: abilityMod / classLevel / monsterHd / hitDiceOrLevel. */
  actorRead,
  /**
   * The printed "Follower Card": build context, render to HTML, the sheet, the
   *  template, and setSheet(actor, useCard) — the one sanctioned card↔full
   *  switch (consumed by the henchmen roster's bulk buttons).
   */
  followerCard: {
    context: followerCardContext,
    render: renderFollowerCard,
    Sheet: FollowerCardSheet,
    TEMPLATE: FOLLOWER_CARD_TEMPLATE,
    /** The hook a feature answers with what it alone knows of the actor. */
    HOOK: FOLLOWER_CARD_HOOK,
    setSheet: setFollowerSheet,
    SHEET_KEY: FOLLOWER_SHEET_KEY,
  },
  /**
   * The attack seam (patches/attack-throw.mjs) over the system's own attack
   * throw. `PRE_ATTACK_HOOK` fires with the attack's mutable context as it
   * begins, `POST_ATTACK_HOOK` with the system's outcome once it has resolved;
   * `addContributor` registers an object answering the throw's questions
   * (`attack`, `damage`, `attackTypes`, `damageModes`, `damageFormula`) with
   * the attack's context in hand, and may refuse the attack outright (`refuses`); `inFlight(actor)` is that context, or null
   * outside an attack. A spell's damage is a fourth kind of attack,
   * `MAGIC_ATTACK_TYPE`, made with a carrier: `spellCarrier(actor, row,
   * cast)` builds one, `isSpellCarrier` and `carrierOf` read it by identity,
   * and `magicDamageSpec` is the damage it would roll with no throw. A
   * contributor is asked for a carrier's attack or damage only where its
   * `carriers` list names that question.
   */
  attack: {
    PRE_ATTACK_HOOK,
    POST_ATTACK_HOOK,
    MAGIC_ATTACK_TYPE,
    addContributor: addAttackContributor,
    inFlight: attackInFlight,
    spellCarrier,
    isSpellCarrier,
    carrierOf,
    magicDamageSpec,
    TARGET_AC_FLAG,
    ATTACK_BARS_FLAG,
  },
  /**
   * A saving throw as named parts (saves.mjs): `saveSpec` composes the
   * formula, the target and the parts a throw is made from, with no roll;
   * `saveThrow` rolls it. Neither takes a state off the creature; a failed
   * save's loss is `loseStates`. `saveSpec` also reads the saver's records'
   * `save` parts, scoped against its `against` option and narrowed by the
   * save it rolls, and tests the rows of a spell's own save per saver
   * (`ownRows`).
   */
  saves: { saveSpec: saves.saveSpec, saveThrow: saves.saveThrow },
  /**
   * The modifiers an Active Effect carries for a roll (roll-mods.mjs), in
   * its flag `FLAG` (`flags["acks-extras"].rollMods`): the attack seam adds
   * them to the weapon's attack and damage and to an attack against the
   * bearer, resolved against the weapon's own bonus. `rollModsOf(actor)`
   * reads them; `registerItemBonusSource(source)` reports a weapon's own bonus
   * parts so a record's part can stack with or yield to them, and returns
   * the function that unregisters it. `recordParts(actor, on, options)` reads
   * one kind of part (`throw`, `reaction`, `grant`, `save`, `ac`) narrowed,
   * tested and resolved; `throwResolution` is its throw reading (bonuses, a
   * set target, `auto`, `bar`); `recordImmunity` reads `immune` parts;
   * `partHolds` tests one part or row for an actor; `ownSaveParts` tests the
   * rows of a spell's own save for one saver. `countsOnce(effect, change)` is
   * whether a condition's change applies on its effect or an earlier effect of
   * the actor already carries that condition's change on that field.
   */
  rollMods: {
    registerItemBonusSource,
    rollModsOf,
    recordParts,
    throwResolution,
    recordImmunity,
    partHolds,
    ownSaveParts,
    countsOnce,
    FLAG: FLAG_ROLL_MODS,
  },
  /**
   * The castable-spell register (spell-sources.mjs): what an actor can cast,
   * from every kind of place it gets a spell. `registerSpellSource(kind, fn)`
   * adds a provider and `registerSpellReach(fn)` sets the one reader of what a
   * cast on itself would write; both return their unregister.
   * `castableSpells(actor, {viewer, kinds})` is the merged answer, one entry per
   * spell, and `availableRollMods(actor, {viewer})` the parts those casts would
   * write, in `rollMods.rollModsOf`'s entry shape, for `recordParts`' `entries`
   * option. `spellSourcesReady(actor, {viewer, kinds})` awaits what the sources
   * and the reach read, for a caller that can wait before it asks.
   * `spellRefOf(spell, twin)` is a spell's identity.
   */
  spellSources: {
    registerSpellSource,
    registerSpellReach,
    spellSourcesReady,
    castableSpells,
    availableRollMods,
    spellRefOf,
    SPELL_CAPACITY,
  },
  /**
   * Take off an actor the states a `cause` (`damage`, `save`, `moved`)
   * costs it; `STATES_LOST_HOOK` fires with `(actor, ids, cause)` when any
   * were lost. `lossInFlight(actor)` is the `{cause, ids}` being lifted
   * right now, readable by a delete hook that lift fires on the same client.
   */
  loseStates,
  lossInFlight,
  STATES_LOST_HOOK,
  /**
   * `lift(actor, ids)` takes statuses off an actor through the system's toggle.
   * `loseRecords(actor, cause)` deletes, by id, the actor's records whose flag
   * `flags["acks-extras"][FLAG_ENDS_ON]` lists `cause` (`damage` or `attack`)
   * and returns the ids; the loss hooks run it on damage and, on the attacker's
   * client, after an attack resolves. `endsOn` is the pure reading:
   * `readEndsOn(flag)` the known causes, `endedBy(effects, cause)` the ids.
   */
  lift,
  /**
   * `attackBarVerdict(actor, {kind, isGM})`: what the actor's conditions say of
   * one kind of attack, `{conditions, severity}`, `severity` `"block"` for a
   * Player, `"warn"` for a Judge and `null` where nothing rules the kind out.
   */
  attackBarVerdict,
  loseRecords,
  endsOn: { FLAG: FLAG_ENDS_ON, CAUSES: ENDS_ON_CAUSES, readEndsOn, endedBy },
  /**
   * The tracker's turn edges. `TURN_BEGAN_HOOK` and `TURN_ENDED_HOOK` fire
   * with `(combat, combatantId, {round})` on the primary GM's client, the second
   * as the tracker leaves a turn that began; `round` is the round the turn
   * began or ended in. The second carries `path` too, the waypoints its token
   * moved by. `ROUND_ENDED_HOOK` fires with `(combat, {round})` as a round is
   * over, after its last turn's end. A record carrying `flags["acks-extras"]`
   * `[FLAG_TURN_LIFE]`, `{combatId, combatantId, edge, count, seen}`, is lifted
   * at its edge by the tracker once its combatant's turns reach `count`;
   * `turnLife` is the pure reading: `readTurnLife(flag)` the well-formed record
   * or null, `turnLifeStep(flag, {kind, combatId, combatantId})` the `{seen,
   * lift}` a `began`, `ended` or `roundEnded` event gives it, `turnEdges(prior, current,
   * {unrolled})` the `{ended, began}` a change of the tracker crosses.
   */
  TURN_BEGAN_HOOK,
  TURN_ENDED_HOOK,
  ROUND_ENDED_HOOK,
  turnLife: { FLAG: FLAG_TURN_LIFE, EDGES: TURN_LIFE_EDGES, readTurnLife, turnLifeStep, turnEdges },
  /**
   * The cast seam (patches/spell-use.mjs) over the system's `Item#_useSpell`.
   * `addClaimant({key, claims, cast})` registers a feature that takes a cast
   * over: the first claimant whose `claims(item, options)` is true runs
   * `cast(item, options, spend)`, and `spend()` is the system's own cast count
   * and card, once. `removeClaimant(key)` drops one.
   */
  spellUse: { addClaimant: addSpellUseClaimant, removeClaimant: removeSpellUseClaimant },
  /**
   * The item seam (patches/item-use.mjs) over the system's `Item#use`, and the
   * carrier that takes the use of an item whose `flags["acks-extras"].itemRun.activation`
   * is set. `addClaimant({key, claims, run})` registers a feature that takes an
   * item's use over; the carrier's claimant declines every spell, every ability
   * with no activation and every unflagged item. `registerRunner(kind, fn)` adds
   * an activation kind's runner, `setPresenter` posts a use's result, `setFuseBurst`
   * runs a fuse's burst (`burstFuse` is lib's own), `pressRoll` and `undoEntry` are a card row's press (with
   * `declared`, the Judge's verdict on a card that names no save) and Undo, `rowsOf` is an item's one row list, and `logic` is the pure half.
   * `registerPressOutcome(cardKind, fn)` names what writes a card kind's outcome,
   * and `registerStructureDamage(fn)` what writes a structure's damage when a
   * burst is handed on (`handOn`); `applyEntry` and `applyAllEntries` apply a
   * burst card's rows, and `moveFuseSpot` and `setFuseOffNow` are a lit fuse's
   * owner's controls, and `litStateOf(effects, itemUuid)` reads whether an item
   * is lit on an actor and for how long.
   * A card's presses are on the block too, each callable from any seat and run
   * on the GM's window, which checks the relayed seat's ownership again:
   * `undoCardEntry` takes one entry back, `tickBearer` and `untickBearer` count
   * the bearer in and out, `tickSubject` counts an undetermined body in, and
   * `reachStrip(actor)` reads the "In reach of" strip. `postOutcomeCard` posts
   * a prompt card of a registered outcome kind for the actor it speaks for (any
   * seat: a Player's relays and the GM checks the seat owns that actor), and
   * `swigHeal` and `swigAskSave` are the presses of an unknown drinker's card.
   */
  itemUse: { addClaimant: addItemUseClaimant, removeClaimant: removeItemUseClaimant },
  itemRun: {
    useItem: itemRun.useItem,
    registerRunner: itemRun.registerActivationRunner,
    setPresenter: itemRun.setUsePresenter,
    setFuseBurst: itemRun.setFuseBurst,
    registerPressOutcome: itemRun.registerPressOutcome,
    registerStructureDamage: itemRun.registerStructureDamage,
    burstFuse: itemRun.burstFuse,
    moveFuseSpot: itemRun.moveFuseSpot,
    setFuseOffNow: itemRun.setFuseOffNow,
    litStateOf: itemRunLogic.litStateOf,
    applyEntry: itemRun.applyEntry,
    applyAllEntries: itemRun.applyAllEntries,
    handOn: itemRun.handOn,
    pressRoll: itemRun.pressRoll,
    undoEntry: itemRun.undoEntry,
    undoCardEntry: itemRun.undoCardEntry,
    tickBearer: itemRun.tickBearer,
    untickBearer: itemRun.untickBearer,
    tickSubject: itemRun.tickSubject,
    postOutcomeCard: itemRun.postOutcomeCard,
    swigHeal: itemRun.swigHeal,
    swigAskSave: itemRun.swigAskSave,
    reachStrip: reachStripFor,
    rowsOf: itemRunLogic.itemRunRowsOf,
    logic: itemRunLogic,
  },
  /**
   * A live reach (aura-reach.mjs): a Region attached to a bearer's token that
   * carries the `aura` behavior. `raise` and `lower` create and delete it,
   * `snapshot(scene, centre, rangeFeet)` answers which tokens an area contains
   * now, `support()` says whether this build of core has what a reach needs,
   * and `logic` is the pure filter (`reachAdmits`, `registerUnitAncestry`).
   */
  auraReach: {
    raise: auraReach.raiseReach,
    lower: auraReach.lowerReach,
    snapshot: auraReach.reachSnapshot,
    support: auraReach.auraSupport,
    logic: auraReachLogic,
  },
  /**
   * Conditions (conditions.mjs): the catalogue the token palette is built
   * from, and what a creature's conditions do to an attack (`attackMath`, both
   * sides), to its own rolls (`rollMath`), its AC and its speed. Read from an
   * actor through `subjectOf`. `conditionValues` reads the modifier rows, so it
   * loads the conditions document and answers a promise, `null` where it did not load.
   */
  conditions: { ...conditions, ...RuleSet.of(["conditions"], "conditions").api({ conditionValues: conditions.conditionValues }) },
  /**
   * The token palette as the Judge arranged it (status-palette.mjs): `read`
   * lists every status the palette can offer with whether it is on it and
   * where, and `open` shows the window that arranges it. `open` is GM only.
   */
  statusPalette: { read: readStatusPalette, open: openStatusPalette },
  /** The Style window (apps/style-app.mjs): `open` shows it on the style in use, or on the one whose key is given. GM only. */
  style: { open: openStyle },
  /**
   * Weapon damage typing (damage-type.mjs): resolves a type LIVE through
   * the equipment feature's classifier — no annotate step, no second copy of
   * the weapon table — plus per-type icons and the equipped-weapon attack
   * option list.
   */
  damageType,
});

// Core-deferral shim (acks-module-template docs/DECISIONS.md): if/when a surface
// is upstreamed into the system, `game.acks.lib` provides it and consumers
// transparently defer. Merged key-by-key, not replaced wholesale — core's
// version of a name wins; everything core does not define stays local. At
// module-evaluation time `game` is undefined, so this resolves to localImpl.
function resolveApi() {
  const fromCore = globalThis.game?.acks?.lib;
  // Movement scales are this module's own vocabulary; re-merged on every
  // resolution rather than once at init, so a later core merge cannot drop them.
  const withScales = (api) => Object.freeze({ ...api, movementScales });
  return fromCore ? withScales({ ...localImpl, ...fromCore }) : withScales(localImpl);
}

acksExtras.lib = resolveApi();

Hooks.once("init", () => {
  installLeavingGuard();
  const api = resolveApi();
  acksExtras.lib = api;

  // The sub-type data models register HERE, never at `setup` — see
  // docs/lib/DECISIONS.md, "2026-08-05 — Sub-type data models register at
  // `init`, never at `setup`." A model missing when `initializeDocuments()`
  // runs leaves the actor's `system` a plain Object for the session.
  CONFIG.Actor.dataModels[ANIMAL_TYPE] = AnimalData;
  CONFIG.Actor.dataModels[GROUP_TYPE] = GroupData;
  CONFIG.Actor.dataModels[TEMPLATE_TYPE] = TemplateData;
  // The family plate joins the Actor compendium index fields. The field reaches
  // an index only through a client `pack.getIndex()`: the server's startup
  // index carries the document class's core fields alone, so a template held in
  // a pack answers `fromUuidSync(...).flags` with nothing until a reader has
  // awaited `getIndex()` (org-chart-ui-logic.mjs `readAfterIndex`). Declared at
  // init so that call is built with the field.
  const indexed = CONFIG.Actor.compendiumIndexFields;
  const plateField = `flags.${MODULE_ID}.plate`;
  if (!indexed.includes(plateField)) indexed.push(plateField);
  // The library's stamp joins the Item index fields, for the same reason: the
  // narrow reader `libraryDocsWhere` tests an index row, and a row carries the
  // stamp only where it is declared before the pack's first `getIndex()`.
  declareLibraryIndexFields();
  light.declareLightTables();
  senses.declareSenseTables();
  declareDefenseTables();
  declareThrowTables();
  declareEscapeTables();
  declareWoundTables();
  declareDisguiseTables();
  declareHarvestTables();
  tables.expectTables(POWER_DOC, [POWER_TABLE]);
  declareCreatureTables();
  movementScales.declareMovementTables();
  vocab.declareWearSlotTables();
  vocab.declareGearAccessTables();
  capacity.declareCapacityTables();
  // Before any canvas builds a token's light source.
  installTokenLightPaddingPatch();
  // Before any canvas draws a wall.
  installWallTintPatch();
  // Core's fog readback reuses a pack buffer the browser has fenced; see patches/pack-buffer-orphan.mjs.
  installPackBufferOrphan();
  // Before the first write to a compendium document.
  installCompendiumEmptyLoadPatch();
  // Before the first actor prepares: a transferred effect asks the wrapped getter as it applies.
  installWornEffectsPatch();
  // Before the first actor prepares: a feature's held changes reach the `initial` phase through it.
  installPreparedChangesPatch();
  // Before the system's ready handler stores its welcome version.
  installWelcomeVersionPatch();
  installSpellUsePatch();
  // The seam on `Item#use`, with the carrier its one claimant, and the reach's behavior type.
  installItemUsePatch();
  itemRun.registerItemRunClaimant();
  auraReach.registerAuraReach();
  registerPowerPlace();

  registerMountDrop();
  registerTrainingStamp();
  attachment.registerAttachmentIndex();
  registerStorageCleanup();
  void registerStorageRelay();
  void registerSummons();
  registerGroupCleanup();
  org.registerOrgIndex();
  foundry.applications.handlebars.loadTemplates([...ORG_PARTIALS]);
  registerStackDrop();
  registerEncounterTokens();

  // Refuse hand-deletion of the effects this module maintains (managed-effects.mjs).
  registerManagedEffectGuard();

  // Coin is goods the system forgets to make draggable, so it cannot be dropped
  // into a container or a place at all until the row is bound.
  installGoodsDrag();

  // The coin-order block on every actor sheet that includes it.
  installCoinOrder();

  // Vision and detection modes for the ACKS senses. At init, not ready: a
  // token drawn against an unregistered vision mode silently falls back to
  // basic.
  registerPerceptionModes();
  installBlindHold();

  // A person's mask reaches the combat tracker rows made before it.
  installDisguiseTracker();

  // The Disguise chip on the Follower Card's title band.
  installFollowerCardDisguiseChip();

  // The token palette: the conditions, in the order and with the additions the
  // Judge arranged. The arrangement is registered first because the palette is
  // written from it, and at init because a token's HUD reads the palette.
  game.settings.register(MODULE_ID, STATUS_PALETTE_SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: () => {
      onStatusPaletteChange();
      refreshStatusPalette();
    },
  });
  registerStatusEffects();
  game.settings.registerMenu(MODULE_ID, "statusPaletteEditor", {
    name: `${LANG_PREFIX}.statusPalette.menuName`,
    label: `${LANG_PREFIX}.statusPalette.menuLabel`,
    hint: `${LANG_PREFIX}.statusPalette.menuHint`,
    icon: "fa-solid fa-table-cells",
    type: StatusPaletteMenu,
    restricted: true,
  });

  // Warm the Follower Card template so the hirelings-tab grid (rendered by
  // the henchmen feature) has no fetch miss on first paint — and the
  // station chip, the coin-order block and the sheet frame's partials, which
  // other sheets include as partials by path.
  foundry.applications.handlebars
    .loadTemplates([FOLLOWER_CARD_TEMPLATE, `modules/${MODULE_ID}/templates/lib/station-chip.hbs`, `modules/${MODULE_ID}/templates/vehicles/vehicle-stations.hbs`, `modules/${MODULE_ID}/templates/lib/ledger-link.hbs`, `modules/${MODULE_ID}/templates/lib/glyph.hbs`, SCALE_TEMPLATE, `modules/${MODULE_ID}/templates/lib/window-head.hbs`, ...["edit-switch", "spell-corners"].map((n) => `modules/${MODULE_ID}/templates/lib/${n}.hbs`), COIN_ORDER_TEMPLATE, BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE, `modules/${MODULE_ID}/templates/lib/item-reach-strip.hbs`, `modules/${MODULE_ID}/templates/lib/item-run-row.hbs`, `modules/${MODULE_ID}/templates/lib/gear-effect-rows.hbs`, `modules/${MODULE_ID}/templates/lib/disguise-section.hbs`, ...FRAME_TEMPLATES])
    .catch((error) => console.warn(`${MODULE_ID} | lib template preload skipped`, error));

  registerSceneSettings();
  installHeadScene();

  // The Surprise Matrix's results on one card (patches/surprise-card.mjs; docs/lib/DECISIONS.md,
  // "2026-08-11 — Surprise results consolidate onto one card"). Read at click
  // time, so toggling takes effect on the next encounter with no reload.
  game.settings.register(MODULE_ID, SETTING_SURPRISE_CARD, {
    name: `${LANG_PREFIX}.settings.surpriseCard.name`,
    hint: `${LANG_PREFIX}.settings.surpriseCard.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // A round's initiative on one card (patches/initiative-card.mjs; docs/lib/DECISIONS.md,
  // "2026-08-24 — Initiative reuses the roll CARD, not an invented grouping").
  // Read per roll, so the toggle takes effect on the next roll.
  game.settings.register(MODULE_ID, SETTING_INITIATIVE_CARD, {
    name: `${LANG_PREFIX}.settings.initiativeCard.name`,
    hint: `${LANG_PREFIX}.settings.initiativeCard.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // Who rolls again in a fight whose initiative the system keeps (static-initiative.mjs; JJ 393).
  game.settings.register(MODULE_ID, SETTING_STATIC_INITIATIVE, {
    name: `${LANG_PREFIX}.settings.${SETTING_STATIC_INITIATIVE}.name`,
    hint: `${LANG_PREFIX}.settings.${SETTING_STATIC_INITIATIVE}.hint`,
    scope: "world",
    config: false,
    type: String,
    choices: Object.fromEntries(STATIC_RULES.map((key) => [key, `${LANG_PREFIX}.settings.${SETTING_STATIC_INITIATIVE}.${key}`])),
    default: "none",
    onChange: staticInitiativePicked,
  });

  // Rules played by their errata (errata.mjs). Read per press, so the toggle takes effect on the next one.
  game.settings.register(MODULE_ID, SETTING_ERRATA, {
    name: `${LANG_PREFIX}.settings.${SETTING_ERRATA}.name`,
    hint: `${LANG_PREFIX}.settings.${SETTING_ERRATA}.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });

  // A sheet's Morale button opens the morale page (patches/morale-roll.mjs;
  // docs/lib/DECISIONS.md, "One owner for the morale roll, and the page is a
  // provider's"). Read per roll, so the toggle takes effect on the next one.
  game.settings.register(MODULE_ID, SETTING_MORALE_PAGE, {
    name: `${LANG_PREFIX}.settings.moralePage.name`,
    hint: `${LANG_PREFIX}.settings.moralePage.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // The attack dialog's Direction row read from the two tokens on the map and
  // picked where the facing is held (attack-side.mjs). Read per attack, so the
  // toggle takes effect on the next one.
  game.settings.register(MODULE_ID, SETTING_ATTACK_SIDE, {
    name: `${LANG_PREFIX}.settings.attackSide.name`,
    hint: `${LANG_PREFIX}.settings.attackSide.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // A user's own opt-out of that pick; the dialog's "Pick it for me" box writes it too.
  game.settings.register(MODULE_ID, SETTING_ATTACK_SIDE_PICK, {
    name: `${LANG_PREFIX}.settings.attackSidePick.name`,
    hint: `${LANG_PREFIX}.settings.attackSidePick.hint`,
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
  });

  // Token vision and light derived from the sheet (senses.mjs / light.mjs).
  // Off restores nothing — tokens keep
  // whatever they were last set to.
  game.settings.register(MODULE_ID, SETTING_MANAGE_VISION, {
    name: `${LANG_PREFIX}.settings.manageVision.name`,
    hint: `${LANG_PREFIX}.settings.manageVision.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
    onChange: () =>
      syncSceneTokens(game.scenes?.current).catch((error) => console.warn(`${MODULE_ID} | scene sense sync failed`, error)),
  });

  // Whether this module may write to game.time (world-time.mjs). Registered
  // here, not in either feature that advances the clock — see docs/lib/DECISIONS.md,
  // "The world clock has one owner, and it is lib (2026-08-04)".
  game.settings.register(MODULE_ID, SETTING_ADVANCE_WORLD_TIME, {
    name: `${LANG_PREFIX}.settings.advanceWorldTime.name`,
    hint: `${LANG_PREFIX}.settings.advanceWorldTime.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // The hours that bound the dark on the world clock (world-time.mjs
  // `clockReading`): the calendar keeps no sunrise, so the Judge states the
  // pair, and a blank one stands at the day's quarter points. Nullable fields,
  // because an hour of 0 is midnight and not "unstated". Two literal calls:
  // the docs site reads registrations statically and cannot follow a loop.
  game.settings.register(MODULE_ID, SETTING_DAWN_HOUR, {
    name: `${LANG_PREFIX}.settings.dawnHour.name`,
    hint: `${LANG_PREFIX}.settings.dawnHour.hint`,
    scope: "world",
    config: true,
    type: new foundry.data.fields.NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
    default: null,
  });
  game.settings.register(MODULE_ID, SETTING_DUSK_HOUR, {
    name: `${LANG_PREFIX}.settings.duskHour.name`,
    hint: `${LANG_PREFIX}.settings.duskHour.hint`,
    scope: "world",
    config: true,
    type: new foundry.data.fields.NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
    default: null,
  });

  // The two counts the time units read (time-unit.mjs); blank keeps the
  // module's own count. Two literal calls, for the same reason as above.
  game.settings.register(MODULE_ID, SETTING_ROUNDS_PER_TURN, {
    name: `${LANG_PREFIX}.settings.roundsPerTurn.name`,
    hint: `${LANG_PREFIX}.settings.roundsPerTurn.hint`,
    scope: "world",
    config: true,
    type: new foundry.data.fields.NumberField({ required: false, nullable: true, integer: true, min: 1, initial: null }),
    default: null,
  });
  game.settings.register(MODULE_ID, SETTING_TURNS_PER_HOUR, {
    name: `${LANG_PREFIX}.settings.turnsPerHour.name`,
    hint: `${LANG_PREFIX}.settings.turnsPerHour.hint`,
    scope: "world",
    config: true,
    type: new foundry.data.fields.NumberField({ required: false, nullable: true, integer: true, min: 1, initial: null }),
    default: null,
  });

  // The world calendar an import sets, and the switch that applies it
  // (world-calendar.mjs); it is put in place at i18nInit, before core builds
  // its clock.
  installWorldCalendar();

  // The stored figures a rules-table write recomputes, on one seat (lib/rules/figure-keeper.mjs).
  figureKeeper.install();

  // Polyglot reads what a character speaks off the system's own language items
  // and needs nothing from us; this only tells it about the tongues a world
  // imported from its own books (polyglot.mjs).
  installPolyglotBridge();

  // What happens to goods stored at a place when that place is deleted
  // (docs/lib/API.md's storage section): a fallback default, not a rule.
  game.settings.register(MODULE_ID, DELETE_POLICY_SETTING, {
    name: `${LANG_PREFIX}.settings.storageDeletePolicy.name`,
    hint: `${LANG_PREFIX}.settings.storageDeletePolicy.hint`,
    scope: "world",
    config: true,
    type: String,
    choices: {
      return: `${LANG_PREFIX}.settings.storageDeletePolicy.return`,
      lose: `${LANG_PREFIX}.settings.storageDeletePolicy.lose`,
    },
    default: "return",
  });

  // How far a payment reaches into coin kept away from the payer, where the
  // transaction itself states nothing (money.mjs, `scopeOf`).
  game.settings.register(MODULE_ID, COIN_SCOPE_SETTING, {
    name: `${LANG_PREFIX}.settings.coinScope.name`,
    hint: `${LANG_PREFIX}.settings.coinScope.hint`,
    scope: "world",
    config: true,
    type: String,
    choices: {
      all: `${LANG_PREFIX}.settings.coinScope.all`,
      scene: `${LANG_PREFIX}.settings.coinScope.scene`,
      hand: `${LANG_PREFIX}.settings.coinScope.hand`,
    },
    default: "all",
  });

  registerAutomations();
  registerTableCount({ draw: drawTableCount, show: showTableCount });
  game.settings.registerMenu(MODULE_ID, "automations", {
    name: `${LANG_PREFIX}.automation.menuName`,
    label: `${LANG_PREFIX}.automation.menuLabel`,
    hint: `${LANG_PREFIX}.automation.menuHint`,
    icon: "fa-solid fa-toggle-on",
    type: AutomationsMenu,
    restricted: true,
  });

  // The repair tool: lib's own checks, and the GM's way in from settings.
  // Every other feature registers its checks in its own init.
  registerLibRepairChecks();
  game.settings.registerMenu(MODULE_ID, "repairTool", {
    name: `${LANG_PREFIX}.repair.menuName`,
    label: `${LANG_PREFIX}.repair.menuLabel`,
    hint: `${LANG_PREFIX}.repair.menuHint`,
    icon: "fa-solid fa-screwdriver-wrench",
    type: RepairMenu,
    restricted: true,
  });

  // The hit-point tool's button on the Tokens layer, for the GM.
  installHpControl();
  // A token moved to another scene, or brought back, keeps its own hit points.
  installRecreatedHitPoints();

  // WHOSE DEFAULTS the world opens on — Foundry's, the system's or this
  // module's — for every seat (ui-preset.mjs).
  // Registered here, during init, so the ladder's ready hook lands
  // after every other feature's own ready-time sheet registration.
  registerUiPresetSettings({ onLookChange: applyLook, onPreset: followPreset });
  registerStyle(applyLook, refreshStyle);
  registerStyleSheet();
  game.settings.registerMenu(MODULE_ID, "styleWindow", {
    name: `${LANG_PREFIX}.styleWindow.menuName`,
    label: `${LANG_PREFIX}.styleWindow.menuLabel`,
    hint: `${LANG_PREFIX}.styleWindow.menuHint`,
    icon: "fa-solid fa-palette",
    type: StyleApp,
    restricted: true,
  });
  Hooks.once("ready", () => {
    refreshSheetDefaults();
    promptUiPreset().catch((error) => console.error(`${MODULE_ID} | the UI preset prompt failed`, error));
  });

  // A Judge is told when the world calendar's day is not the day the rules count in.
  Hooks.once("ready", () => warnCalendarDay());

  // Which palette the ACKS surfaces draw in; stands down under `look: core`.
  game.settings.register(MODULE_ID, CONFIRM_REMOVE_SETTING, {
    name: `${LANG_PREFIX}.settings.confirmRemoveRows.name`,
    hint: `${LANG_PREFIX}.settings.confirmRemoveRows.hint`,
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
  });

  // Whether a press that deletes or dismisses asks first (confirm-delete.mjs); the dialog's
  // "Don't ask again" turns it off for this client, and this entry turns it back on.
  game.settings.register(MODULE_ID, CONFIRM_DELETE_SETTING, {
    name: `${LANG_PREFIX}.settings.confirmDelete.name`,
    hint: `${LANG_PREFIX}.settings.confirmDelete.hint`,
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
  });

  // Gates the warning a chart row's Delete shows; off makes Delete one-click, applying the saved linked-actor choice.
  game.settings.register(MODULE_ID, WARN_DELETE_SETTING, {
    name: `${LANG_PREFIX}.settings.warnBeforeDeletingRows.name`,
    hint: `${LANG_PREFIX}.settings.warnBeforeDeletingRows.hint`,
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
  });
  // The linked-actor choice a one-click Delete applies; only the warning's "Don't warn me again" writes it.
  game.settings.register(MODULE_ID, DELETE_LINKED_SETTING, {
    name: `${LANG_PREFIX}.settings.deleteLinkedWithRow.name`,
    hint: `${LANG_PREFIX}.settings.deleteLinkedWithRow.hint`,
    scope: "client",
    config: false,
    type: Boolean,
    default: true,
  });

  // Whose look the family draws in at all — the outer of the two look
  // settings, governing `sheetStyle` below it. `world` (default)
  // defers to the world's UI preset via `effectiveLook()`.
  game.settings.register(MODULE_ID, "look", {
    name: `${LANG_PREFIX}.settings.look.name`,
    hint: `${LANG_PREFIX}.settings.look.hint`,
    scope: "client",
    config: true,
    type: String,
    choices: {
      world: `${LANG_PREFIX}.settings.look.world`,
      book: `${LANG_PREFIX}.settings.look.book`,
      core: `${LANG_PREFIX}.settings.look.core`,
    },
    default: "world",
    onChange: () => applyLook(),
  });

  // How much of the ACKS look the SYSTEM's own windows take (both carry the
  // same palette).
  game.settings.register(MODULE_ID, "sheetStyle", {
    name: `${LANG_PREFIX}.settings.sheetStyle.name`,
    hint: `${LANG_PREFIX}.settings.sheetStyle.hint`,
    scope: "client",
    config: true,
    type: String,
    choices: {
      full: `${LANG_PREFIX}.settings.sheetStyle.full`,
      palette: `${LANG_PREFIX}.settings.sheetStyle.palette`,
    },
    default: "full",
    onChange: () => applyLook(),
  });

  installGlyphs();
  markGameIcons();
  installTypingKept();
  installPressKept();
  installOpeningWatched();
  installSelectSockets();
  installCompactTabs();
  installDocumentRecord();

  console.log(`${MODULE_ID} | primitives ready (apiVersion ${api.apiVersion}).`);
});

/**
 * Which classes an application root should be wearing right now.
 *
 * One answer for both the render hook and the re-dress sweep, so a window
 * already open when a setting changes cannot end up dressed differently from
 * one opened a moment later. Under the `core` look, nothing is worn.
 *
 * @param {boolean} owned whether the application DECLARED itself an ACKS surface.
 * @returns {{ui: boolean, palette: boolean}} which of the two dress classes belong on the root.
 */
function dressFor(owned) {
  if (effectiveLook() === "core") return { ui: false, palette: false };
  // A DECLARED surface always wears the full dress: several of this module's
  // own sheets extend a core sheet and inherit `acks`/`acks2` into their class
  // list, so `options.classes` (set once at construction) is the only signal
  // the class list itself cannot fake.
  if (owned) return { ui: true, palette: false };
  const style = game.settings.get(MODULE_ID, "sheetStyle");
  return { ui: style === "full", palette: style === "palette" };
}

/**
 * Apply the `look` / `sheetStyle` pair to the whole client: every page it
 * draws in (client-pins.mjs), and the windows already open — otherwise a
 * setting change appears to do nothing until each window is closed and
 * reopened. The `core` look also withholds `body.acks-lib-sheet-theme`, the
 * only vehicle for surfaces that are not application roots (core's chat
 * cards, every window header).
 */
function applyLook() {
  drawStyle();
  for (const app of foundry.applications.instances.values()) {
    const root = app.element;
    if (!root?.classList) continue;
    const owned = app.options?.classes?.includes("acks-ui");
    if (!owned && !root.classList.contains("acks") && !root.classList.contains("acks2")) continue;
    const { ui, palette } = dressFor(owned);
    root.classList.toggle("acks-ui", ui);
    root.classList.toggle("acks-palette", palette);
  }
}

/**
 * Mark every ACKS surface the SYSTEM renders as an ACKS surface, so the
 * system's own sheets and dialogs take the same colour remap as this
 * module's windows. `acks2` is included
 * because the system's dialogs carry it without `acks`. Every root marked has
 * its title watched (window-title.mjs).
 */
Hooks.on("renderApplicationV2", (app, element) => {
  const root = elementOf(element);
  if (!root?.classList) return;
  const owned = app?.options?.classes?.includes("acks-ui");
  if (!owned && !root.classList.contains("acks") && !root.classList.contains("acks2")) return;
  const { ui, palette } = dressFor(owned);
  root.classList.toggle("acks-ui", ui);
  root.classList.toggle("acks-palette", palette);
  watchWindowTitle(root);
});

// The tabs of this module's windows are reached from the keyboard, and a list longer than its room is scrolled with the arrow keys.
Hooks.on("renderApplicationV2", (_app, element) => keyboardWindow(elementOf(element)));

// A Secret block stays out of a Player's editor, and in the text a Player writes.
Hooks.on("renderApplicationV2", (app, element) => hideEditorSecrets(app, elementOf(element)));
for (const type of ["Item", "Actor"]) Hooks.on(`preUpdate${type}`, keepHiddenSecrets);

// A window is measured with its head in the title bar, so the head moves first.
installWindowHeads();
installWindowResize();

// The Daylight radius field on core's Light Source configuration window.
installAmbientDaylightField();

// The guide link and the Report a problem button in core's Settings tab, under Help and Documentation.
installHelpLinks(reportProblem);

// Players-only tiles: the Tile HUD eye button's right-click, and the GM's faint draw.
installPlayersOnlyTiles();

/**
 * Lock the trash control on module-managed effect rows, wherever core lists
 * them — an actor's Effects tab and an item's own share one partial, so this
 * gates on "the sheet's document has effects" rather than on a document type.
 * The REFUSAL is the preDelete guard in managed-effects.mjs; this is only the
 * sheet declining to offer a gesture that is refused.
 */
Hooks.on("renderApplicationV2", (app, element) => {
  const root = elementOf(element);
  const doc = app?.document;
  if (!root?.querySelectorAll || !doc?.effects?.get) return;
  try {
    lockManagedEffectRows(doc, root);
  } catch (error) {
    console.error(`${MODULE_ID} | locking managed effect rows failed; core's controls stand`, error);
  }
});

/**
 * Apply the client's whole state: the look and the dress of every open
 * window, and put each detached page's own mark from core under watch.
 */
function applyClientPins() {
  applyLook();
  keepDetachedMarks();
}

/**
 * Give animals the system's own monster sheet — this library ships no sheet
 * of its own, since the animal schema mirrors the monster's field paths. A
 * floor, not the final answer: monsters/module.mjs registers the Full
 * Monster sheet for `animal` too, later in the same hook, and takes the
 * default over. Registered at ready, not init, because `CONFIG.Actor.sheetClasses`
 * is empty until then. A lookup that fails leaves the type with no sheet
 * rather than failing the world, and the console says which.
 */
Hooks.once("ready", () => {
  // `body.acks-lib-sheet-theme` is the marker that ACKS surfaces are themed;
  // it stays a class so these rules
  // out-specify the system's own unscoped window-header selectors.
  applyClientPins();

  // Core copies the main page's attributes into a detached browser window
  // before it lists the window, so a setting changed while one opens is
  // applied to it here.
  Hooks.on("openDetachedWindow", applyClientPins);

  // Bind every caption in every rendered window to the control it fronts —
  // this module's windows, the system's sheets, and Foundry's own config
  // windows alike.
  Hooks.on("renderApplicationV2", (app, element) => associateLabels(element, { seed: app.id }));

  if (game.system?.id !== "acks") return;

  // The attack seam over the system's own throw; see docs/lib/DECISIONS.md,
  // "The attack seam rides the system's labelled modifiers". At ready: the
  // system's Actor class and data models are final here.
  installAttackThrowPatch();
  installAttackApply();
  installAttackCardTargetAc();
  installAttackBars();
  installDelayedDamage();
  auraReach.installAuraReach();
  itemRun.installItemRun();
  installItemRunPresenter();
  installItemRunCardIndex();
  installCardAreas();
  installItemRunStrip();
  installReachGlyph();
  installItemRunHud();
  installInLair();
  installGearEffectSheet();
  installAnimationBridge();

  // Conditions on every roll they reach; the attack half registers into the
  // seam installed above.
  installConditionRolls();
  installAttackBoard();
  installStaticInitiative();
  // A run in a fight marks its maker Running.
  installRunMark();
  installZeroHp();
  installPowerPlace();

  // The attack dialog's direction read from the tokens' places and rotation;
  // its stand-down reads the conditions installed above.
  installAttackSide();

  // The attack dialog opened again when the user targets another token.
  installAttackRetarget();
  installReferredNames();

  // Typed modifiers gated by a roll gate (a light), read on the attack throw.
  installRollGates();

  // The parts an Active Effect carries for a roll (the `rollMods` flag), read
  // on the weapon's attack and damage and on an attack against the bearer.
  installRollMods();

  // The consolidated surprise card; see docs/lib/DECISIONS.md, "2026-08-11 —
  // Surprise results consolidate onto one card".
  installSurpriseCardPatch();

  // The consolidated initiative card; see docs/lib/DECISIONS.md, "2026-08-24
  // — Initiative reuses the roll CARD, not an invented grouping".
  installInitiativeCardPatch();

  // The round counter's guard against a combatant whose actor was deleted;
  // see docs/lib/DECISIONS.md, "2026-09-07 — extras guards the system's
  // round counter, and the guard is scoped to core's synchronous prefix".
  installCombatRoundPatch();

  // A token that stands for no actor can be placed; see patches/actorless-token.mjs.
  installActorlessTokenPatch();

  // A combat abandoned at its declaration prompt is left unstarted and its
  // surprise lifted; see patches/combat-start.mjs.
  installCombatStartPatch();

  // Combatants tied on initiative sort the same on every seat; see
  // docs/lib/DECISIONS.md, "Tied initiative sorts the same on every seat".
  installTurnOrderPatch();

  // The group control keeps each group's own initiative modifier and returns
  // its write; see patches/group-initiative.mjs.
  installGroupInitiativePatch();

  // The morale roll's one owner; see docs/lib/DECISIONS.md, "One owner for
  // the morale roll, and the page is a provider's".
  installMoraleRollPatch();
  installReactionRollPatch();

  // The system's own experience award, to the nearest point; see patches/experience-award.mjs.
  installExperienceAwardPatch();
  installHealingRatePatch();

  // The loyalty roll's one owner: a blank Loyalty field is refused with a
  // warning, never rolled; see patches/loyalty-roll.mjs.
  installLoyaltyRollPatch();

  // The adventuring throw's one owner; see docs/lib/DECISIONS.md, "The throws
  // the Judge makes in secret are posted blind by the adventuring throw's one
  // wrapper".
  installAdventuringRollPatch();

  // The system's dice rolls no other patch of ours wraps (check, hit
  // dice, healing rate, appearing, damage): the legacy roll vocabulary answered
  // without core's deprecated accessors; see patches/roll-modes.mjs.
  installRollModesPatch();

  // The system's sheets show a field's stored value where an effect changes
  // it, so a save cannot write the effect back into the base; see
  // docs/lib/DECISIONS.md, "The system's sheets show the stored value of a
  // field an effect changes".
  installStoredInputs();
  const registered = CONFIG.Actor?.sheetClasses?.monster ?? {};
  const entries = Object.values(registered);
  const defaulted = entries.find((e) => e.default) ?? null;
  const MonsterSheet = defaulted?.cls ?? entries[0]?.cls ?? null;
  // A failed lookup costs only the ANIMAL_TYPE alias its sheet; the rest of
  // this hook's registrations and sweeps still run.
  if (!MonsterSheet) {
    console.warn(`${MODULE_ID} | could not resolve the acks monster sheet; ${ANIMAL_TYPE} has no sheet.`);
  } else {
    // Named so an ambiguous pick (no entry flagged default) is diagnosable.
    if (!defaulted && entries.length > 1) {
      console.warn(`${MODULE_ID} | no monster sheet is flagged default; ${ANIMAL_TYPE} adopts ${MonsterSheet.name} by registry order.`);
    }
    foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, MonsterSheet, {
      types: [ANIMAL_TYPE],
      makeDefault: true,
      label: "ACKS-LIB.sheet.animal",
    });
    console.log(`${MODULE_ID} | ${ANIMAL_TYPE} uses the system's monster sheet.`);
  }

  // The group ships its OWN sheet: a stack is a headcount and a roster, not a
  // stat block, so unlike the animal it does not borrow the monster sheet.
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, GroupSheet, {
    types: [GROUP_TYPE],
    makeDefault: true,
    label: "ACKS-LIB.sheet.group",
  });
  console.log(`${MODULE_ID} | ${GROUP_TYPE} sheet registered.`);

  // The template is a BUILDER, not a stat block: axis pins, an optional base
  // actor, and Generate (see apps/template-sheet.mjs).
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, TemplateSheet, {
    types: [TEMPLATE_TYPE],
    makeDefault: true,
    label: "ACKS-LIB.sheet.template",
  });
  console.log(`${MODULE_ID} | ${TEMPLATE_TYPE} sheet registered.`);

  // The Follower Card for a CHARACTER is an alternative, never the type
  // default — a PC and a hireling alike keep the type's sheet until someone
  // picks the card (`setFollowerSheet`).
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, FollowerCardSheet, {
    types: ["character"],
    makeDefault: false,
    label: "ACKS-LIB.sheet.follower",
  });

  // For a MONSTER it is the type default, and the extended block opens behind
  // it. `makeDefault` decides only where an actor with no recorded choice
  // lands, so this changes no stored document.
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, FollowerCardSheet, {
    types: ["monster"],
    makeDefault: true,
    label: "ACKS-LIB.sheet.follower",
  });
  console.log(`${MODULE_ID} | FollowerCardSheet registered (character; default for monster).`);
});

/* -------------------------------------------- */
/*  Token senses & light                        */
/* -------------------------------------------- */

// A creature's sight follows its sheet, so every route that can change what
// it perceives re-derives the token. `syncActorTokens` enforces the primary
// GM alone, since token updates are GM writes.
Hooks.on("createToken", (tokenDoc) => {
  if (game.system?.id !== "acks" || !isPrimaryGM()) return;
  syncTokenFromActor(tokenDoc).catch((error) => console.error(`${MODULE_ID} | token sense sync failed`, error));
});

// A token's sight derives nothing while it is off (`visionDelta`), so turning
// it on is a route that changes what the creature perceives.
Hooks.on("updateToken", (tokenDoc, changes) => {
  if (!isPrimaryGM() || foundry.utils.getProperty(changes, "sight.enabled") !== true) return;
  syncTokenFromActor(tokenDoc).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | token sense sync failed`, error);
  });
});

for (const hook of ["createItem", "updateItem", "deleteItem"]) {
  Hooks.on(hook, (item) => {
    if (game.system?.id !== "acks" || !item?.parent?.id) return;
    syncActorTokens(item.parent).catch((error) => console.warn(`${MODULE_ID} | actor sense sync failed`, error));
    if (item.effects?.size) relightPartyOf(item.parent);
  });
}

for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
  Hooks.on(hook, (effect) => {
    const actor = effect?.parent instanceof Actor ? effect.parent : effect?.parent?.parent;
    if (game.system?.id !== "acks" || !actor?.id) return;
    syncActorTokens(actor).catch((error) => console.warn(`${MODULE_ID} | actor sense sync failed`, error));
    relightPartyOf(actor);
  });
}

// A module sub-type is never created flagged as the system's new actor.
Hooks.on("preCreateActor", (doc) => clearNewOnModuleType(doc));
Hooks.on("preUpdateActor", carryLook);

// A stat block edited on the Full Monster Sheet changes the creature's vision
// modes too. Matches on `flags.${MODULE_ID}` only, never `system` — see
// docs/lib/DECISIONS.md, "A sense-and-light re-derive matches on its own flag,
// never on `system` (2026-09-22)".
Hooks.on("updateActor", (actor, changes) => {
  if (game.system?.id !== "acks") return;
  if (!foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) return;
  syncActorTokens(actor).catch((error) => console.warn(`${MODULE_ID} | actor sense sync failed`, error));
});

/* Catch up a scene the GM was not on when any of the above happened. The first
 * draw comes before this window has joined its seat's election, so the sweep
 * waits to learn whether this window automates. */
Hooks.on("canvasReady", (canvas) => {
  if (game.system?.id !== "acks") return;
  const scene = canvas?.scene;
  primaryGMSettled()
    .then((primary) => primary && syncSceneTokens(scene))
    .catch((error) => console.error(`${MODULE_ID} | scene sense sync failed`, error));
});

// Night Vision's reach depends on a light nobody's sheet tracks, so these
// hooks watch the light instead.
// Every scene asked for inside one debounce window is swept, not only the last.
const pendingNightVision = new Set();
const flushNightVision = foundry.utils.debounce(() => {
  const scenes = [...pendingNightVision];
  pendingNightVision.clear();
  for (const scene of scenes) {
    syncNightVisionTokens(scene).catch((error) => console.error(`${MODULE_ID} | night vision sync failed`, error));
  }
}, 250);
const relightNightVision = (scene) => {
  if (!scene) return;
  pendingNightVision.add(scene);
  flushNightVision();
};

for (const hook of ["createAmbientLight", "updateAmbientLight", "deleteAmbientLight", "deleteToken"]) {
  Hooks.on(hook, (doc) => {
    if (game.system?.id !== "acks") return;
    relightNightVision(doc?.parent);
  });
}

Hooks.on("updateToken", (tokenDoc, changes) => {
  if (game.system?.id !== "acks") return;
  // Only a move, a light change, or hidden toggling can change who stands in
  // light. The sync's own light writes land here too and should — but they
  // settle rather than loop, since the next pass finds every delta already
  // satisfied.
  // A party token's trail moves the column's lights behind it.
  const trail = foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.trail`);
  if (!("x" in changes || "y" in changes || "light" in changes || "hidden" in changes || trail)) return;
  relightNightVision(tokenDoc?.parent);
});

// A member's effect light is a point of the party's marching column, which
// stands on no token: when an effect or an item's effects change on a member,
// the scene the party token stands on is relit for Night Vision. The formation
// is asked through the namespace, as below; an actor in none relights nothing
// here, its own token being synced by the hooks above.
function relightPartyOf(actor) {
  const formations = acksExtras.formation;
  const formation = formations?.getFormationForActor?.(actor?.id);
  if (formation) relightNightVision(formations.getPartyToken?.(formation)?.parent);
}

// A party record's write can light, douse, shutter or hand over a light in its
// marching column, which stands on no token: relight each scene a party token
// stands on (formation's `getPartyToken`, through the namespace). The first
// save in a world creates the Setting document, so both hooks carry it.
const relightFormations = (setting) => {
  if (game.system?.id !== "acks" || setting?.key !== `${MODULE_ID}.formations`) return;
  const partyToken = acksExtras.formation?.getPartyToken;
  if (typeof partyToken !== "function") return;
  let records = {};
  try {
    records = game.settings.get(MODULE_ID, "formations") ?? {};
  } catch {
    return;
  }
  for (const record of Object.values(records)) relightNightVision(partyToken(record)?.parent);
};
Hooks.on("createSetting", relightFormations);
Hooks.on("updateSetting", relightFormations);

/** @typedef {{type: string, flags: {core?: {sheetClass?: string}}}} SheetChoice  What names the sheet an actor opens on. */

/**
 * The sheets registered for an actor's type, by id.
 * @param {SheetChoice} actor
 * @returns {Record<string, {default?: boolean} | undefined>}
 */
const sheetsOf = (actor) => /** @type {{sheetClasses: Record<string, Record<string, {default?: boolean} | undefined> | undefined>}} */ (/** @type {unknown} */ (CONFIG.Actor)).sheetClasses[actor.type] ?? {};

/**
 * Whether the Follower Card is the default sheet of an actor's type.
 * @param {SheetChoice} actor
 * @returns {boolean}
 */
const cardIsDefault = (actor) => sheetsOf(actor)[FOLLOWER_SHEET_KEY]?.default === true;

/**
 * Whether an actor opens on the Follower Card: by its own choice, or by its
 * type's default where it holds no choice core can find.
 * @param {SheetChoice} actor
 * @returns {boolean}
 */
function opensOnCard(actor) {
  const sheetClass = actor.flags.core?.sheetClass;
  return sheetClass && sheetsOf(actor)[sheetClass] ? sheetClass === FOLLOWER_SHEET_KEY : cardIsDefault(actor);
}

/**
 * Switch one actor between the Follower Card and its full system sheet.
 *
 * The per-instance choice is `flags.core.sheetClass` — the same flag core's
 * own Sheet Configuration dialog writes, so the two surfaces can never
 * disagree. "Full sheet" DELETES the flag rather than writing a sheet's
 * id: absence means "the type's default", which keeps following the default if
 * it ever changes. Where that default is the card itself (a monster), the full
 * sheet's id is written, since absence would open the card again. An open sheet is closed and re-opened as the new
 * face by core's sheet-change path (`ClientDocument#_onSheetChange`), which an
 * update of `flags.core.sheetClass` runs itself, a deletion included (core's
 * `unsetFlag` keeps the key in the change). Running the path a second time by
 * hand races two closes of one window.
 *
 * @param {Actor} actor
 * @param {boolean} useCard
 * @returns {Promise<boolean>} whether anything changed
 */
export async function setFollowerSheet(actor, useCard) {
  if (!actor || !FOLLOWER_TYPES.has(actor.type) || !actor.isOwner) return false;
  if (opensOnCard(actor) === Boolean(useCard)) return false;
  if (useCard) {
    await actor.setFlag("core", "sheetClass", FOLLOWER_SHEET_KEY);
    return true;
  }
  if (cardIsDefault(actor)) {
    const full = fullSheetOf(actor);
    if (!full) return false;
    await actor.setFlag("core", "sheetClass", full.id);
    return true;
  }
  await actor.unsetFlag("core", "sheetClass");
  return true;
}

/* Right-click a directory entry to flip its face — the discoverable version
 * of core's buried Sheet Configuration dialog, for exactly one decision. */
Hooks.on("getActorContextOptions", (application, options) => {
  if (game.system?.id !== "acks") return;
  const actorFor = (li) => game.actors.get(li?.dataset?.entryId);
  options.push(
    {
      label: "ACKS-LIB.sheet.useCard",
      icon: '<i class="fa-solid fa-address-card"></i>',
      visible: (li) => {
        const actor = actorFor(li);
        return Boolean(actor) && actor.isOwner && FOLLOWER_TYPES.has(actor.type) && !opensOnCard(actor);
      },
      onClick: (_event, li) => setFollowerSheet(actorFor(li), true),
    },
    {
      label: "ACKS-LIB.sheet.useFull",
      icon: '<i class="fa-solid fa-file-lines"></i>',
      visible: (li) => {
        const actor = actorFor(li);
        return Boolean(actor) && actor.isOwner && FOLLOWER_TYPES.has(actor.type) && opensOnCard(actor);
      },
      onClick: (_event, li) => setFollowerSheet(actorFor(li), false),
    },
  );
});

/* An actor deleted by hand leaves the chart links that name it. Core fires `deleteActor` on every
 * client, and each redraws its own open windows that draw one (org-chart-ui.mjs); a redraw writes
 * nothing, so no seat's right to write is in question. */
Hooks.once("setup", () => {
  Hooks.on("deleteActor", (actor) => redrawWindowsNaming(actor));
});
