/* global game, foundry, document, CSS */
import { skillsView } from "./skills-view.mjs";
import { ATTITUDE_TYPE } from "../influence/constants.mjs";
import { STANDING_TAB_ACTIONS, standingTabView, stirsStanding } from "./standing-view.mjs";
import { REGARD_VIEW_ACTIONS, openRows } from "../influence/regard-actions.mjs";
import { MODULE_ID, PANEL_FLAG, PARTY_TYPE } from "./constants.mjs";
import { CROSSING_CHANGES, SHARED_ACTIONS, dropMember, onChangeForm } from "./formation-actions.mjs";
import { GROUP_CHANGES, bindGroups } from "./subgroup-actions.mjs";
import { TRAIN_CHANGES, bindTrain } from "./train-actions.mjs";
import { changesOnlyFeed, sightingsView } from "./sightings.mjs";
import { MEASURE_OVERRIDE_FLAG } from "./measure-fuzz.mjs";
import { MEASURE_CHANGES, buildMeasureView } from "./measure-override.mjs";
import { SEA_CHANGES } from "./sea-actions.mjs";
import { ALL_KINDS, buildFeedView } from "./sightings-tab.mjs";
import { leftOutOf } from "./subgroups.mjs";
import { treeTotals } from "../lib/group-logic.mjs";
import { stackTip } from "./order-tips.mjs";
import { cellBodies, getFormations, getMemberActor, isStackMember, memberHp, partyHeadcount, realMembers } from "./formation-model.mjs";
import { campTabStands } from "./camp.mjs";
import { seatChanged } from "./conveyance.mjs";
import { LIGHT_CAST_CHANGES, drawLightCast, lightCastContext } from "./light-cast.mjs";
import { FLAG_CLASSES } from "../classes/constants.mjs";
import { STOCK_FLAG } from "./hex-stock-run.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { buildFormationView, buildGMExtras, buildPlayerPanel, buildSpellTracker, hostileReadingMoved } from "./formation-view.mjs";
import { userOwnsMember } from "./membership.mjs";
import { participantsOf } from "./xp-shares.mjs";
import { TabGroupsMixin } from "../lib/tab-groups.mjs";
import { MODE_TEMPLATES, TAB_IDS, buildFrameView, framePartIds, frameTabs, modeTabOf } from "./frame-view.mjs";
import { aboard } from "./sea.mjs";
import { baseShown } from "./base-view.mjs";
import { crossingShown } from "./crossing.mjs";
import { drawPlate } from "./plate.mjs";
import { attachPlanNotes } from "./turn-plan.mjs";
import { travelOf } from "./travel.mjs";
import { isNotInHand, peeking } from "../lib/tables.mjs";
import { acksCompatStubs } from "../lib/actor-compat.mjs";
import { refuseGoods } from "../lib/bundles.mjs";
import { moveBandIntoHeader } from "../lib/header-band.mjs";
import { PicksMixin } from "../lib/picks.mjs";
import { PressFocus } from "../lib/press-focus.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { clockText } from "../lib/world-time.mjs";
import { seesSecrets } from "../lib/secrets.mjs";
import { proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { onOpenLedger } from "../lib/ledger.mjs";
import { formationSets } from "./rules.mjs";

/**
 * The dedicated "party" actor sub-type backing party tokens, and its sheet.
 * The sheet is the one formation UI. A Judge's seat takes the Judge-only
 * context (`buildGMExtras`) and any other seat the owned-member context
 * (`buildPlayerPanel`); a control that writes a member or the party actor is
 * drawn on what the seat owns (`seatOf`).
 */

export { PARTY_TYPE };

/** The controls the sheet writes by itself on a change, by selector: the first whose selector the changed control matches handles it. */
const CHANGE_HANDLERS = Object.entries({ ...CROSSING_CHANGES, ...GROUP_CHANGES, ...TRAIN_CHANGES, ...MEASURE_CHANGES, ...LIGHT_CAST_CHANGES, ...SEA_CHANGES });

/**
 * The party actor's data model: the compat stub from the lib's
 * `acksCompatStubs()` (so the acks system's per-actor compute does not error on
 * a non-character), a `movement` block re-declared for the party (`base`
 * synced from members on the first formation sync, `value` the label
 * formation-model.mjs writes), and `description`, the one field the sheet
 * writes to the actor. Everything else lives on the formation record; see
 * docs/formation/DECISIONS.md, "A party actor holds almost no data".
 */
export class PartyData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const { HTMLField, NumberField, SchemaField, StringField } = foundry.data.fields;
    return {
      ...acksCompatStubs(),
      movement: new SchemaField({
        base: new NumberField({ required: true, integer: true, initial: 120 }),
        value: new StringField({ required: true, blank: true, initial: "" }),
        encounter: new NumberField({ required: true, integer: true, initial: 0 }),
      }),
      description: new HTMLField({ required: true, blank: true }),
    };
  }

  /**
   * A party actor made anywhere, the sidebar or a compendium included, gives
   * its token sight as the module's own party actor does, unless the creation
   * data says otherwise. The token's range and mode are the party sync's.
   */
  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    if (foundry.utils.getProperty(data, "prototypeToken.sight.enabled") === undefined) {
      this.parent.updateSource({ "prototypeToken.sight.enabled": true });
    }
  }
}

/** Whether a token carries a light of its own: core's bright or dim radius above zero. */
export function tokenEmitsLight(token) {
  const light = token?.light;
  return (Number(light?.bright) || 0) > 0 || (Number(light?.dim) || 0) > 0;
}

/**
 * Whether a token's change stirs the Kit tab's Light here line: its own light
 * changing, or it moving, being hidden or changing elevation (the party's own
 * token also by its size) while it is the party's token or emits light. Pass
 * `changes` null for a token created or deleted, which stirs it on the same
 * terms. A token that neither is the party's nor emits light stirs nothing but
 * a change to its light.
 * @param {TokenDocument} token
 * @param {object|null} changes the update's changes, null for a create or delete
 * @param {string|null} partyTokenId the formation's linked token
 */
export function tokenStirsLight(token, changes, partyTokenId) {
  const own = Boolean(partyTokenId) && token?.id === partyTokenId;
  if (changes == null) return own || tokenEmitsLight(token);
  if (foundry.utils.hasProperty(changes, "light")) return true;
  const keys = own ? ["x", "y", "hidden", "elevation", "width", "height"] : ["x", "y", "hidden", "elevation"];
  return keys.some((key) => key in changes) && (own || tokenEmitsLight(token));
}

/** The formation record backed by a given party actor. */
export function formationForActor(actor) {
  if (!actor) return null;
  return Object.values(getFormations()).find((f) => f.actorId === actor.id) ?? null;
}

const { HandlebarsApplicationMixin } = foundry.applications.api;

const T = `modules/${MODULE_ID}/templates/formation`;

/**
 * Actions that only LOOK — switch a tab, jump to one from a figure, hide the
 * panel, open the Key — and so stay live on a sheet the viewer cannot edit.
 * DocumentSheetV2 disables every form control on a read-only sheet; these are
 * re-enabled after it does.
 */
const VIEW_ACTIONS = new Set(["tab", "goTab", "togglePanel", "toggleKey", "openSheet", "stationChipOpen", "openMapItem", "sightingsKind", "sightingCard", ...Object.keys(REGARD_VIEW_ACTIONS)]);

const enrich = (html, actor) =>
  foundry.applications.ux.TextEditor.implementation.enrichHTML(html, { relativeTo: actor, secrets: seesSecrets() });

/**
 * What the viewing seat owns of what the frame's presses write, each field
 * Foundry's own test or a fold of it: `ownsMember` (a save, a ration, a check
 * or the mode head's clock, pace and day presses act for the members the seat
 * owns), `ownsEveryMember` (Deal XP credits
 * every participant), `ownsParty` (the description and the image are writes to
 * the party actor), `canBrowse` (the file picker refuses a seat without it),
 * `canSaveOrders` (the saved marching orders are one world setting every party
 * shares, so writing it needs the world-settings permission).
 * A Judge's seat holds every ownership field, an empty party's included.
 * @param {Actor} partyActor
 * @param {object} formation
 * @returns {{isGM: boolean, ownsMember: boolean, ownsEveryMember: boolean, ownsParty: boolean, canBrowse: boolean, canSaveOrders: boolean}}
 */
function seatOf(partyActor, formation) {
  const isGM = game.user.isGM;
  const everyOwned = () => {
    const participants = participantsOf(formation);
    return participants.length > 0 && participants.every((actor) => actor.isOwner);
  };
  return {
    isGM,
    ownsMember: isGM || userOwnsMember(formation, game.user),
    ownsEveryMember: isGM || everyOwned(),
    ownsParty: partyActor.isOwner,
    canBrowse: game.user.can("FILES_BROWSE"),
    canSaveOrders: game.user.can("SETTINGS_MODIFY"),
  };
}

/**
 * What a stack calls itself: its own collective noun, else the default for the
 * kind of unit it is, the word the group sheet uses.
 */
function stackNoun(actor) {
  const own = actor?.system?.noun;
  if (own) return own;
  const key = `ACKS-LIB.group.noun.${actor?.system?.unit?.category || "monster"}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : "";
}

/**
 * The marching-order rows whose occupant is a stack, by actor id: how many
 * bodies it stands for and what it calls them.
 */
function stackRows(formation) {
  const rows = new Map();
  for (const member of formation.members ?? []) {
    if (!member?.actorId || !isStackMember(member)) continue;
    const actor = getMemberActor(member);
    const bodies = cellBodies(member);
    rows.set(member.actorId, { bodies, noun: stackNoun(actor), tip: stackTip(bodies, actor ? treeTotals(actor).parts : []) });
  }
  return rows;
}

/**
 * The party actor's sheet, the one formation UI. It reads the formation record
 * and takes the character sheet's shape: the band (crest, mode, name, the
 * day's or the rest's bar) is the window header, one art row stands above every
 * tab, and the tabs are named by the mode, with the Judge's tab on a GM seat
 * only. The decisions are frame-view.mjs's; this class binds them to Foundry.
 *
 * The band renders as a part and is then MOVED into `.window-header`. Every
 * part renders inside the one form, so an inactive tab's inputs still submit.
 */
export class PartySheet extends TabGroupsMixin(RulesMixin(WatchMixin(PicksMixin(HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2))))) {
  /** A procedure console: the party's rules tables load when it opens, and it writes nothing of its own (its presses are entries). */
  static RULE_SETS = [formationSets.party];

  static DEFAULT_OPTIONS = {
    // no-scroll: this sheet scrolls at its tab PART roots, not at
    // `.window-content`. The shared contract would move the scroller onto
    // `.window-content`, which is not a part — and ApplicationV2 restores
    // scroll per part, so the tabs' `scrollable: [""]` below would stop
    // working on a sheet whose fields submit on every change. The scroller
    // lives in styles/formation.css, "The frame".
    classes: ["acks-ui", "acks-extras", "acks-extras-party-sheet", "party-sheet", "acks-extras-scroll", "acks-extras-flush", "acks-extras-win--sheet"],
    position: { height: "auto" },
    tag: "form",
    window: { contentClasses: ["acks-extras-party-sheet__content"] },
    // Replace the document sheet's submit pipeline: form inputs configure the
    // FORMATION record (rename, mode, the travel fields); the description, the
    // one actor field, is routed by the same handler.
    form: { submitOnChange: true, closeOnSubmit: false, handler: formationSets.party.command(onChangeForm) },
    actions: {
      ...formationSets.party.actions(SHARED_ACTIONS),
      openLedger: onOpenLedger,
      ...REGARD_VIEW_ACTIONS,
      ...STANDING_TAB_ACTIONS,
      goTab: PartySheet.#onGoTab,
      togglePanel: PartySheet.#onTogglePanel,
      toggleKey: PartySheet.#onToggleKey,
      toggleMagical: PartySheet.#onToggleMagical,
    },
  };

  /**
   * The band, the frame (the art row, the Key, the warnings), the tab row, and
   * one part per tab. `_configureRenderParts` drops what a seat or a formation
   * does not have (the Judge's tabs on a player's seat, the Camp tab with no camp
   * standing, another mode's pages) and picks the mode tab's template.
   */
  static PARTS = {
    band: { template: `${T}/formation-band.hbs` },
    frame: { template: `${T}/formation-frame.hbs`, templates: [`${T}/formation-cell.hbs`, `${T}/formation-plate.hbs`], scrollable: [".acks-extras-party-sheet__prose"] },
    tabs: { template: `${T}/formation-tabs.hbs` },
    mode: {
      template: `${T}/${MODE_TEMPLATES.journey}`,
      templates: [`${T}/formation-strip.hbs`, `${T}/formation-clock-presses.hbs`],
      scrollable: [""],
    },
    plan: { template: `${T}/formation-tab-plan.hbs`, templates: [`${T}/formation-clock-presses.hbs`], scrollable: [""] },
    crossing: { template: `${T}/formation-crossing.hbs`, scrollable: [""] },
    day: { template: `${T}/formation-day.hbs`, templates: [`${T}/formation-camp-party.hbs`], scrollable: [""] },
    movement: { template: `${T}/formation-tab-movement.hbs`, scrollable: [""] },
    course: { template: `${T}/formation-tab-course.hbs`, scrollable: [""] },
    stores: { template: `${T}/formation-tab-stores.hbs`, templates: [`${T}/formation-camp-stores.hbs`], scrollable: [""] },
    streets: { template: `${T}/formation-tab-streets.hbs`, scrollable: [""] },
    night: { template: `${T}/formation-tab-night.hbs`, templates: [`${T}/formation-camp-heads.hbs`], scrollable: [""] },
    base: { template: `${T}/formation-base.hbs`, scrollable: [""] },
    country: { template: `${T}/formation-tab-country.hbs`, templates: [`${T}/formation-country.hbs`, `${T}/formation-country-card.hbs`], scrollable: [""] },
    points: { template: `${T}/formation-tab-points.hbs`, scrollable: [""] },
    forage: { template: `${T}/formation-tab-forage.hbs`, scrollable: [""] },
    waters: { template: `${T}/formation-tab-waters.hbs`, templates: [`${T}/formation-country-card.hbs`], scrollable: [""] },
    wind: { template: `${T}/formation-tab-wind.hbs`, scrollable: [""] },
    sky: { template: `${T}/formation-sky.hbs`, templates: [`${T}/formation-country-card.hbs`], scrollable: [""] },
    order: { template: `${T}/formation-tab-order.hbs`, scrollable: ["", ".members"] },
    skills: { template: `${T}/formation-tab-skills.hbs`, scrollable: ["", ".acks-extras-party-grid"] },
    standing: { template: `${T}/formation-tab-standing.hbs`, scrollable: ["", ".acks-extras-party-grid"] },
    kit: { template: `${T}/formation-tab-kit.hbs`, scrollable: [""] },
    sightings: { template: `${T}/formation-tab-sightings.hbs`, scrollable: [""] },
    camp: { template: `${T}/formation-tab-camp.hbs`, templates: [`${T}/formation-camp-heads.hbs`, `${T}/formation-camp-party.hbs`, `${T}/formation-camp-night.hbs`], scrollable: [""] },
    where: { template: `${T}/formation-tab-where.hbs`, templates: [`${T}/formation-plate.hbs`], scrollable: [""] },
    astray: { template: `${T}/formation-tab-astray.hbs`, scrollable: [""] },
    navigation: { template: `${T}/formation-tab-navigation.hbs`, scrollable: [""] },
    shown: { template: `${T}/formation-tab-shown.hbs`, templates: [`${T}/formation-plate.hbs`, `${T}/formation-country.hbs`, `${T}/formation-country-card.hbs`], scrollable: [""] },
    hand: { template: `${T}/formation-tab-hand.hbs`, scrollable: [""] },
    judge: { template: `${T}/formation-tab-judge.hbs`, scrollable: [""] },
  };

  /** The tabs' groups down the side (lib/tab-groups.mjs). */
  static TAB_GROUPS = [
    { id: "expedition", icon: "fa-shoe-prints", label: "ACKS-LIB.tabGroup.expedition", tabs: ["mode", "plan", "crossing", "day", "movement", "course", "stores", "streets", "night", "base", "sightings", "camp"] },
    { id: "surroundings", icon: "fa-mountain-sun", label: "ACKS-LIB.tabGroup.surroundings", tabs: ["country", "points", "waters", "wind", "forage", "sky"] },
    { id: "people", icon: "fa-user-group", label: "ACKS-LIB.tabGroup.people", tabs: ["order", "skills", "standing"] },
    { id: "gear", icon: "fa-backpack acks-extras-gi--knapsack", label: "ACKS-LIB.tabGroup.gear", tabs: ["kit"] },
    { id: "judge", icon: "fa-eye", label: "ACKS-LIB.tabGroup.judge", tabs: ["where", "astray", "navigation", "shown", "hand", "judge"] },
  ];

  static TABS = {
    primary: { tabs: TAB_IDS.map((id) => ({ id })), initial: "mode" },
  };

  tabGroups = { primary: "mode" };

  /** Sheet-local state that survives the re-render every form change causes. */
  #ui = { keyOpen: false, magical: true };

  /**
   * The Turn plan rows' notes by actor id (`turn-plan.mjs` `planNote`): the
   * Judge's warning after a lock past a refusal, a player's reason for the
   * lock that was refused. Held here so the re-render a lock causes keeps them.
   */
  planNotes = new Map();

  /** The key of the offer the Kit tab's "Cast a light spell" select was last left on; the first offer stands in once it is gone. */
  lightCastPick = "";

  /** The Sightings tab's chosen chip (`sighting-actions.mjs`): a kind, or `all`. */
  sightingsKind = ALL_KINDS;

  /** The press whose render is pending: where keyboard focus returns once the part's HTML is replaced. */
  #press = new PressFocus();

  /** Set by a press that redraws the frame's own readings: the next render replaces the frame even while the description editor is open. */
  #forceFrame = false;

  /** Bumped by every `refreshAll`: the formation changes the sheets have been told of. */
  static #generation = 0;

  /** The generation this sheet's render read the formation at, stamped before its first read. */
  #readAt = -1;

  /** The last generation `refreshAll` queued a render of this sheet for. */
  #askedAt = -1;

  /**
   * Re-render all open party sheets (called on any formation change). A sheet
   * mid-render is not in the registry yet on its first render, or not
   * `rendered` on a later one, so it is passed over here and catches up itself
   * once that render finishes (`_onRender`).
   */
  static refreshAll() {
    const generation = ++PartySheet.#generation;
    for (const app of PartySheet.instances()) {
      if (!app.rendered) continue;
      app.#askedAt = generation;
      app.render();
    }
  }

  /** Redraw the frame, which holds the overline's clock, on every open party sheet in dungeon mode: the only part there that reads world time. */
  static refreshClocks() {
    for (const app of PartySheet.instances()) {
      if (app.rendered && !app.#editorOpen) app.render({ parts: ["frame"] });
    }
  }

  /** Stamp the generation before `_configureRenderParts`, the render's first read of the formation. */
  _configureRenderOptions(options) {
    this.#readAt = PartySheet.#generation;
    // Core redraws every part on each update of the party actor; a write that changed only the feed redraws the tab row, the Sightings tab and the Forage tab, which prints the last foraging.
    if (this.rendered && this.formation && !options.parts && options.renderContext === "updateActor" && changesOnlyFeed(options.renderData)) {
      options.parts = this.#partIds(this.formation).filter((id) => ["tabs", "forage", "sightings"].includes(id));
    }
    super._configureRenderOptions(options);
  }

  get formation() {
    return formationForActor(this.actor);
  }

  /**
   * The form is live for the GM and for any player who owns a MEMBER of the
   * formation or an actor one of its groups has left out, whatever the party
   * actor grants them (a seat that left out all it owns must still reach Bring
   * all): Foundry disables every control on a non-editable sheet. Per-control gating (`canControl` in the
   * view) still decides which controls each user may touch.
   */
  get isEditable() {
    if (super.isEditable) return true;
    const formation = this.formation;
    if (!formation) return false;
    const owns = (actor) => actor?.isOwner ?? false;
    return formation.members.some((m) => owns(m?.actorId ? getMemberActor(m) : null))
      || leftOutOf(formation).some((entry) => owns(game.actors.get(entry.actorId)));
  }

  /** Is the panel under the tab row hidden for the viewing user? */
  get panelHidden() {
    return Boolean(game.user.getFlag(MODULE_ID, PANEL_FLAG)?.[this.actor.id]);
  }

  /** Whether a party save is against a magical source: the saves rail's toggle, on until turned off. */
  get magical() {
    return this.#ui.magical;
  }

  /** @override */
  _watchList() {
    // The primary GM's formation refresh does not reach other seats when only a
    // member's hit points or seat move, and the hurt figure and the pace read them.
    const isMember = (actorId) => Boolean(actorId) && (this.formation?.members ?? []).some((m) => m?.actorId === actorId);
    // An ownership change redraws too: the shutter button is drawn from the
    // effect's `isOwner`, which changes with no other write.
    // A member's spell list and class record move the light-cast row's offers and their slot lines.
    const castChanged = (changes) => foundry.utils.hasProperty(changes, "system.spells") || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${FLAG_CLASSES}`);
    const onActor = (/** @type {{id: string}|null} */ actor, /** @type {object} */ changes) => isMember(actor?.id) && (foundry.utils.hasProperty(changes, "system.hp") || foundry.utils.hasProperty(changes, "ownership") || seatChanged(changes) || castChanged(changes) || (this.#readsMembers && ["system", "flags"].some((path) => foundry.utils.hasProperty(changes, path))));
    // A member's deployed token turning hostile or hidden moves the hostile-member warning.
    const isMemberToken = (token) => (this.formation?.members ?? []).some((m) => m?.deployedTokenId === token?.id && m.deployedSceneId === token?.parent?.id);
    const onToken = (token, changes) => (isMember(token?.actorId) && foundry.utils.hasProperty(changes, "delta.system.hp")) || (hostileReadingMoved(changes) && isMemberToken(token));
    // A magic light's state follows where its item sits (worn, in a container),
    // and the primary GM's item refresh does not reach other seats either.
    const onItem = (/** @type {{effects?: {size: number}, type: string, parent: {id: string}|null}} */ item) => (Boolean(item.effects?.size) || (this.#readsMembers && [ITEM_TYPE.ability, ATTITUDE_TYPE].includes(item.type))) && isMember(item.parent?.id);
    // A member's spell is drawn in the light-cast row: its slot spent (`system.cast`), its list, its light row and its name. An update names what it changed; a create or a delete passes no changes.
    const onSpell = (item, changes) => {
      if (item?.type !== ITEM_TYPE.spell || !isMember(item.parent?.id)) return false;
      return !changes || ["system", "flags", "name"].some((path) => foundry.utils.hasProperty(changes, path));
    };
    // The Kit tab's Light here line reads the party scene's darkness, its placed lights, the party token's place and the light any token there carries; none of those writes the formation.
    const onPartyScene = (sceneId) => Boolean(sceneId) && this.formation?.sceneId === sceneId;
    const onSceneLight = (scene, changes) => onPartyScene(scene?.id) && (foundry.utils.hasProperty(changes, "environment") || foundry.utils.hasProperty(changes, "darkness"));
    // The Points tab's found points read the party scene's hex stock, and its Search and Survey presses read whether a Judge's client is connected.
    const onStock = (scene, changes) => onPartyScene(scene?.id) && foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${STOCK_FLAG}`);
    // The Judge's tools page's ruler select and the Kit tab's chip read the party scene's measurement override, set or taken off from any Judge seat.
    const onMeasure = (scene, changes) => {
      const mine = changes?.flags?.[MODULE_ID];
      return onPartyScene(scene?.id) && Boolean(mine) && MEASURE_OVERRIDE_FLAG in mine;
    };
    const onPlacedLight = (light) => onPartyScene(light?.parent?.id);
    const onLightToken = (token, changes) => onPartyScene(token?.parent?.id) && tokenStirsLight(token, changes, this.formation?.tokenId);
    const onTokenPresence = (token) => onPartyScene(token?.parent?.id) && tokenStirsLight(token, null, this.formation?.tokenId);
    // The Standing tab reads organisations, animals and companies that are no member.
    const onRegard = (/** @type {{type: string}} */ actor) => this.tabGroups.primary === "standing" && stirsStanding(actor);
    return [
      ["updateActor", onRegard],
      ["updateActor", onActor],
      ["updateToken", onToken],
      // The warning reads the scene the seat is viewing, and drawing another scene changes it.
      ["canvasReady"],
      ["updateToken", onLightToken],
      ["createToken", onTokenPresence],
      ["deleteToken", onTokenPresence],
      ["updateScene", onSceneLight],
      ["updateScene", onStock],
      ["updateScene", onMeasure],
      ["userConnected"],
      ["createAmbientLight", onPlacedLight],
      ["updateAmbientLight", onPlacedLight],
      ["deleteAmbientLight", onPlacedLight],
      ["createItem", onItem],
      ["updateItem", onItem],
      ["deleteItem", onItem],
      ["createItem", (item) => onSpell(item)],
      ["updateItem", onSpell],
      ["deleteItem", (item) => onSpell(item)],
    ];
  }

  /**
   * The parts this seat renders (`framePartIds`): a player's list never holds
   * a Judge's page, so nothing Judge-only reaches a player's DOM. The mode tab's
   * template follows the formation's travel mode.
   */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    const formation = this.formation;
    // The parts are chosen before `_prepareContext` loads the party set, so the mode is read where a pending table answers blank and refuses nothing.
    const { keep, mode } = peeking(() => ({ keep: new Set(this.#partIds(formation)), mode: parts.mode ? modeTabOf(travelOf(formation).mode, aboard(formation)) : null }));
    for (const id of Object.keys(parts)) if (!keep.has(id)) delete parts[id];
    if (parts.mode) parts.mode.template = `${T}/${MODE_TEMPLATES[mode] ?? MODE_TEMPLATES.delve}`;
    // An open description editor lives in the frame part, and replacing the part
    // destroys the edit in progress: the frame is left as drawn until the editor
    // closes, unless a press of the frame's own asked for the redraw.
    if (parts.frame && !this.#forceFrame && this.#editorOpen) delete parts.frame;
    this.#forceFrame = false;
    return parts;
  }

  /** The part ids this seat renders for a formation: the one list the render, the tab row and the stale-part sweep share. */
  #partIds(formation) {
    return framePartIds({ ...this.#frameSeat(formation), hasFormation: Boolean(formation) });
  }

  /**
   * What the tab row and the parts are chosen by.
   * @param {ReturnType<typeof formationForActor>} formation
   * @returns {import("./frame-view.mjs").FrameSeat}
   */
  #frameSeat(formation) {
    const without = [
      ...(baseShown(formation) ? [] : ["base"]),
      ...(crossingShown(formation) ? [] : ["crossing"]),
      ...(formation && !userOwnsMember(formation, game.user) && !game.user.isGM ? ["day", "night"] : []),
    ];
    return { mode: formation ? travelOf(formation).mode : "delve", isGM: game.user.isGM, atSea: aboard(formation), camp: campTabStands(formation), without };
  }

  /** Whether the description editor is open with an edit that a redraw of the frame would lose. */
  get #editorOpen() {
    return Boolean(this.element?.querySelector("prose-mirror.acks-extras-party-sheet__editor[open]"));
  }

  /**
   * The tab row follows the parts: labels by mode, Judge on a GM seat only.
   * The active tab is remembered per instance, so one that is not on this
   * row falls back to the first rather than leaving every panel inactive.
   */
  _prepareTabs(group) {
    if (group !== "primary") return super._prepareTabs(group);
    const formation = this.formation;
    const tabs = frameTabs({ ...this.#frameSeat(formation), sightings: formation ? sightingsView(formation).count : 0 });
    if (tabs.every((t) => !(t.id === this.tabGroups.primary))) this.tabGroups.primary = tabs[0].id;
    return Object.fromEntries(
      tabs.map((tab) => {
        const active = tab.id === this.tabGroups.primary;
        return [tab.id, { ...tab, group, active, cssClass: [tab.cssClass, active ? "active" : ""].filter(Boolean).join(" ") }];
      }),
    );
  }

  /** A pill pressed while the panel is hidden opens the panel on that tab. */
  _onClickTab(event) {
    const tab = event.target?.dataset?.tab;
    if (tab && this.panelHidden) {
      void this.#showTab(tab);
      return;
    }
    super._onClickTab(event);
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const formation = this.formation;
    const isGM = game.user.isGM;
    context.isGM = isGM;
    context.formation = formation;
    context.partyName = this.actor.name;
    context.panelHidden = this.panelHidden;
    if (!formation) return context;
    await proficiencyTermsReady();
    Object.assign(context, buildFormationView(formation));
    if (isGM) {
      Object.assign(context, buildGMExtras(formation));
      context.measure = buildMeasureView(formation);
    } else Object.assign(context, buildPlayerPanel(formation));
    Object.assign(context, buildSpellTracker(formation));
    context.feed = buildFeedView(formation, { kind: this.sightingsKind });
    Object.assign(context, await lightCastContext(formation, this.lightCastPick));
    attachPlanNotes(context.plan, this.planNotes, formation.clock?.turnsTotal ?? 0);

    // The party is counted in BODIES; a stack's row says how many it stands for.
    const stacks = stackRows(formation);
    context.headcount = partyHeadcount(formation);
    for (const row of context.members ?? []) {
      const stack = row?.actorId ? stacks.get(row.actorId) : null;
      if (stack) row.stack = stack;
    }

    const source = String(this.actor.system?.description ?? "");
    context.description = { source, html: source ? await enrich(source, this.actor) : "", editable: this.isEditable };
    const seat = seatOf(this.actor, formation);
    context.seat = seat;
    context.frame = buildFrameView({
      view: context,
      seat,
      headcount: context.headcount,
      hitPoints: realMembers(formation).map((member) => memberHp(member)),
      clockTime: clockText(),
      magical: this.#ui.magical,
      keyOpen: this.#ui.keyOpen,
      panelHidden: context.panelHidden,
    });
    return context;
  }

  /** Whether the tab showing is one that reads every member's sheet, so a change to any of them moves it. */
  get #readsMembers() {
    return ["skills", "standing"].includes(this.tabGroups.primary);
  }

  /**
   * A tab that reads every member is worked out only while it shows.
   * @override
   * @param {string} partId
   * @param {{formation?: unknown, seat: {isGM: boolean}, skills?: unknown, standing?: unknown}} context
   * @param {{parts?: string[]}} options
   */
  async _preparePartContext(partId, context, options) {
    const part = await super._preparePartContext(partId, context, options);
    if (partId === "skills" && context.formation && this.#readsMembers) part.skills = await skillsView(context.formation, context.seat);
    if (partId === "standing" && context.formation && this.#readsMembers) part.standing = standingTabView(context.formation, openRows(this));
    return part;
  }

  /**
   * A tab worked out only while it shows is drawn as it is opened.
   * @override
   * @param {string} tab
   * @param {string} group
   * @param {object} [options]
   */
  changeTab(tab, group, options) {
    const before = this.tabGroups[group];
    super.changeTab(tab, group, options);
    if (this.rendered && group === "primary" && this.#readsMembers && before !== tab) void this.render({ parts: [tab] });
  }

  /**
   * Say what a stacked row stands for. The badge's `openSheet` action opens the
   * group's own sheet, where the headcount is edited; skipped where row markup
   * already renders a badge.
   */
  #markStacks(context) {
    for (const row of context.members ?? []) {
      if (!row?.stack || !this.element) continue;
      const cell = this.element.querySelector(`li.member[data-actor-id="${CSS.escape(row.actorId)}"]`);
      if (!cell || cell.querySelector(".acks-extras-stack-badge")) continue;
      cell.classList.add("acks-extras-stacked");
      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = "acks-extras-stack-badge";
      badge.dataset.action = "openSheet";
      badge.textContent = row.stack.noun ? `${row.stack.bodies} ${row.stack.noun}` : `×${row.stack.bodies}`;
      const hint = "ACKS-FORMATION.app.stackHint";
      badge.dataset.tooltipText = game.i18n.has(hint) ? `${row.stack.tip} · ${game.i18n.localize(hint)}` : row.stack.tip;
      (cell.querySelector(".info .name") ?? cell).append(badge);
    }
  }

  /**
   * @override — a party carries nothing itself; its members do. A Judge may
   * drop on it whatever the sheet's lock, and a player who owns it may too.
   */
  _canDragDrop(_selector) {
    return game.user.isGM || this.isEditable;
  }

  /** @override — core's drop has no Token case; a token dropped on the party is its actor's drop, told which token. */
  async _onDropDocument(event, document) {
    if (document?.documentName === "Token") return (await dropMember(this, document.actor, document)) ?? null;
    return super._onDropDocument(event, document);
  }

  /** @override — an actor dropped on the party joins its order (`dropMember`). */
  async _onDropActor(_event, actor) {
    return dropMember(this, actor);
  }

  /**
   * A rendered sheet that this seat can no longer view (the ownership mirror
   * dropped its access, or the member that gave it is gone) closes instead of
   * drawing again: core's check throws for any render of a sheet the seat may
   * not see, and the throw surfaces as a permission warning. Core's own
   * `isVisible` decides; the first render of a sheet the seat may not open
   * still takes core's refusal.
   * @override
   */
  _canRender(options) {
    if (this.rendered && !this.isVisible) {
      this.close().catch(() => {});
      return false;
    }
    return super._canRender(options);
  }

  /** @override — a party carries nothing itself; its members do. */
  async _onDropItem(_event, _item) {
    refuseGoods(this.actor);
    return null;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.classList.toggle("is-panel-hidden", Boolean(context.panelHidden));
    if (!this.isEditable) {
      for (const button of this.element.querySelectorAll("button[data-action]")) {
        if (VIEW_ACTIONS.has(button.dataset.action)) button.disabled = false;
      }
    }
    const steps = [
      ["band", () => moveBandIntoHeader(this.element)],
      ["parts", () => this.#dropStaleParts()],
      ["groups", () => bindGroups(this)],
      ["train", () => bindTrain(this)],
      ["lightcast", () => drawLightCast(this)],
      ["stacks", () => this.#markStacks(context)],
      ["plates", () => this.#paintPlates(context)],
    ];
    for (const [what, step] of steps) {
      try {
        step();
      } catch (error) {
        if (isNotInHand(error)) continue;
        console.error(`${MODULE_ID} | party sheet: ${what} failed`, error);
      }
    }
    // A formation change that landed after this render read the formation, and
    // that `refreshAll` queued no render for, is drawn by one more. Never
    // awaited: the render queues behind the one still running.
    const generation = PartySheet.#generation;
    if (this.#readAt < generation && this.#askedAt < generation) {
      this.#askedAt = generation;
      this.render();
    }
  }

  /**
   * Note every `[data-action]` press as it lands, in the capture phase so it
   * runs ahead of the action's own handler. The root persists across renders;
   * only its parts' HTML is replaced.
   */
  _attachFrameListeners() {
    super._attachFrameListeners();
    const root = this.element;
    root.addEventListener("click", (event) => this.#press.note(event.target, root), { capture: true });
  }

  /** After every hook has run: focus back on the control a press re-rendered (`lib/press-focus.mjs`). */
  async _postRender(context, options) {
    await super._postRender(context, options);
    try {
      this.#press.restore(this.element);
    } catch (error) {
      console.error(`${MODULE_ID} | party sheet: restoring focus failed`, error);
    }
  }

  /**
   * Paint every plate canvas the render drew (`drawPlate`). A canvas names its
   * plate (`data-plate-kind`): the frame's, the Judge's true and believed
   * ones, or the preview of a player's; the context holds what each paints.
   */
  #paintPlates(context) {
    const judge = context.travel?.judge;
    const specs = {
      frame: context.frame?.plate,
      true: judge?.where?.truth,
      believed: judge?.where?.belief,
      preview: judge?.preview?.plate,
    };
    for (const canvasEl of this.element.querySelectorAll("canvas.acks-extras-plate__canvas")) {
      const spec = specs[canvasEl.dataset.plateKind];
      if (spec?.draw) drawPlate(canvasEl, spec);
    }
  }

  /**
   * @override — a change to a control the sheet writes by itself (the crossing,
   * camp, group, train, measurement and light-cast controls, which are staging
   * picks) runs that control's handler in place of the form's submit.
   */
  _onChangeForm(formConfig, event) {
    const target = event?.target;
    for (const [selector, handler] of CHANGE_HANDLERS) {
      if (target?.matches?.(selector)) return handler(this, target);
    }
    return super._onChangeForm(formConfig, event);
  }

  /** @override — a redraw of the frame the Judge asked for while the editor was open keeps the text typed so far; the picks are `PicksMixin`'s. */
  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    state.draft = partId === "frame" ? (priorElement.querySelector("prose-mirror.acks-extras-party-sheet__editor[open]")?.value ?? null) : null;
  }

  /** @override */
  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    // The value is set below the setter, which would write the draft as a change; opening the editor draws it.
    const editor = state.draft == null ? null : newElement.querySelector("prose-mirror.acks-extras-party-sheet__editor");
    if (editor) {
      editor._setValue(state.draft);
      editor.open = true;
    }
  }

  /**
   * Remove a part this render did not configure. Core replaces the parts it
   * renders and appends new ones, but never removes one that left the list, so
   * a sheet whose formation went away would otherwise keep its tab row.
   */
  #dropStaleParts() {
    const keep = new Set(this.#partIds(this.formation));
    for (const part of this.element.querySelectorAll(".window-content > [data-application-part]")) {
      if (!keep.has(part.dataset.applicationPart)) part.remove();
    }
  }

  /** Make `tab` the active tab, and show the panel if this viewer had hidden it. */
  async #showTab(tab) {
    if (!tab || !this.element?.querySelector(`.tabs [data-group="primary"][data-tab="${CSS.escape(tab)}"]`)) return;
    this.changeTab(tab, "primary", { force: true });
    if (this.panelHidden) await this.#setPanelHidden(false);
  }

  /**
   * Hide or show the panel for this viewer, then let the window take its height
   * from what is left. The flag is written as an explicit true or false per
   * actor: `setFlag` MERGES an object, so a key deleted from a copy would
   * survive the write.
   */
  async #setPanelHidden(hidden) {
    await game.user.setFlag(MODULE_ID, PANEL_FLAG, { [this.actor.id]: hidden });
    await this.render();
    if (this.rendered) this.setPosition({ height: "auto" });
  }

  /* -------------------------------------------- */
  /*  Actions — the frame                          */
  /* -------------------------------------------- */

  static #onGoTab(event, target) {
    this.#showTab(target.dataset.tab);
  }

  static async #onTogglePanel() {
    await this.#setPanelHidden(!this.panelHidden);
  }

  static #onToggleKey() {
    this.#ui.keyOpen = !this.#ui.keyOpen;
    this.#forceFrame = true;
    this.render();
  }

  /** Flip the saves rail's Magical toggle: window state only, so every seat holds it. */
  static #onToggleMagical() {
    this.#ui.magical = !this.#ui.magical;
    this.#forceFrame = true;
    this.render();
  }
}
