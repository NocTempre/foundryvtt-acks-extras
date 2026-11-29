/* global game, foundry, document, CSS, Hooks */
import { MODULE_ID, PANEL_FLAG, PARTY_TYPE } from "./constants.mjs";
import { SHARED_ACTIONS, bindCampRungs, bindCrossingLead, bindCrossingPace, bindCrossingRescuer, bindMemberDrop, onChangeForm } from "./formation-actions.mjs";
import { treeTotals } from "../lib/group-logic.mjs";
import { stackTip } from "./order-tips.mjs";
import { cellBodies, getFormations, getMemberActor, isStackMember, memberHp, partyHeadcount, realMembers } from "./formation-model.mjs";
import { seatChanged } from "./conveyance.mjs";
import { bindLightCast, lightCastContext } from "./light-cast.mjs";
import { FLAG_CLASSES } from "../classes/constants.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { buildFormationView, buildGMExtras, buildPlayerPanel, buildSpellTracker, hostileReadingMoved } from "./formation-view.mjs";
import { userOwnsMember } from "./player-requests.mjs";
import { participantsOf } from "./xp-shares.mjs";
import { MODE_TEMPLATES, TAB_IDS, buildFrameView, framePartIds, frameTabs } from "./frame-view.mjs";
import { drawPlate } from "./plate.mjs";
import { attachPlanNotes } from "./turn-plan.mjs";
import { travelOf } from "./travel.mjs";
import { acksCompatStubs } from "../lib/actor-compat.mjs";
import { refuseGoods } from "../lib/bundles.mjs";
import { isPick, readPicks, restorePicks } from "../lib/picks.mjs";
import { PressFocus } from "../lib/press-focus.mjs";
import { atTypeScale } from "../lib/util.mjs";
import { clockReading } from "../lib/world-time.mjs";
import { proficiencyTermsReady } from "../lib/typed-modifiers.mjs";

/**
 * The dedicated "party" actor sub-type backing party tokens, and its sheet.
 * The sheet is the one formation UI. A Judge's seat takes the Judge-only
 * context (`buildGMExtras`) and any other seat the declaration panel
 * (`buildPlayerPanel`); a control that writes a member or the party actor is
 * drawn on what the seat owns (`seatOf`).
 */

export { PARTY_TYPE };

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
  const own = !!partyTokenId && token?.id === partyTokenId;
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
const VIEW_ACTIONS = new Set(["tab", "goTab", "togglePanel", "toggleKey", "openSheet", "stationChipOpen", "openMapItem"]);

const enrich = (html, actor) =>
  foundry.applications.ux.TextEditor.implementation.enrichHTML(html, { relativeTo: actor, secrets: actor.isOwner });

/** The world clock as HH:MM, or "" where the world keeps no calendar. */
function clockTime() {
  const reading = clockReading();
  if (!reading) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(reading.hour)}:${pad(reading.minute)}`;
}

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
export class PartySheet extends HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    // no-scroll: this sheet scrolls at its tab PART roots, not at
    // `.window-content`. The shared contract would move the scroller onto
    // `.window-content`, which is not a part — and ApplicationV2 restores
    // scroll per part, so the tabs' `scrollable: [""]` below would stop
    // working on a sheet whose fields submit on every change. The scroller
    // lives in styles/formation.css, "The frame".
    classes: ["acks-ui", "acks-extras", "acks-extras-party-sheet", "party-sheet"],
    position: { width: 920, height: "auto" },
    tag: "form",
    window: { contentClasses: ["acks-extras-party-sheet__content"] },
    // Replace the document sheet's submit pipeline: form inputs configure the
    // FORMATION record (rename, mode, the travel fields); the description, the
    // one actor field, is routed by the same handler.
    form: { submitOnChange: true, closeOnSubmit: false, handler: PartySheet.#onSubmit },
    actions: {
      ...SHARED_ACTIONS,
      goTab: PartySheet.#onGoTab,
      togglePanel: PartySheet.#onTogglePanel,
      toggleKey: PartySheet.#onToggleKey,
      toggleMagical: PartySheet.#onToggleMagical,
      editDescription: PartySheet.#onEditDescription,
      ownership: PartySheet.#onOwnership,
    },
  };

  /**
   * The band, the frame (the art row, the Key, the warnings), the tab row, and
   * one part per tab. `_configureRenderParts` drops what a seat or a formation
   * does not have and picks the mode tab's template.
   */
  static PARTS = {
    band: { template: `${T}/formation-band.hbs` },
    frame: { template: `${T}/formation-frame.hbs`, templates: [`${T}/formation-cell.hbs`, `${T}/formation-plate.hbs`], scrollable: [".acks-extras-party-sheet__prose"] },
    tabs: { template: `${T}/formation-tabs.hbs` },
    mode: {
      template: `${T}/${MODE_TEMPLATES.journey}`,
      templates: [
        `${T}/formation-strip.hbs`, `${T}/formation-camp-night.hbs`, `${T}/formation-player-actions.hbs`, `${T}/formation-crossing.hbs`, `${T}/formation-country.hbs`, `${T}/formation-country-card.hbs`,
      ],
      scrollable: [""],
    },
    order: { template: `${T}/formation-tab-order.hbs`, scrollable: ["", ".members"] },
    kit: { template: `${T}/formation-tab-kit.hbs`, scrollable: [""] },
    sightings: { template: `${T}/formation-tab-sightings.hbs`, scrollable: [""] },
    judge: {
      template: `${T}/formation-tab-judge.hbs`,
      templates: [`${T}/formation-plate.hbs`, `${T}/formation-country.hbs`, `${T}/formation-country-card.hbs`],
      scrollable: [""],
    },
  };

  static TABS = {
    primary: { tabs: TAB_IDS.map((id) => ({ id })), initial: "mode" },
  };

  tabGroups = { primary: "mode" };

  /**
   * Open at the canvas width for the seat's type size. `DEFAULT_OPTIONS` is
   * evaluated before settings exist, so the scale is applied here at
   * construction instead; core clamps the result to the viewport. `min-width`
   * does not follow (styles/formation.css, "The frame").
   */
  _initializeApplicationOptions(options) {
    const opts = super._initializeApplicationOptions(options);
    if (opts.position?.width) opts.position.width = atTypeScale(opts.position.width);
    return opts;
  }

  /** Sheet-local state that survives the re-render every form change causes. */
  #ui = { keyOpen: false, magical: true, editing: false };

  /**
   * The Turn plan rows' notes by actor id (`turn-plan.mjs` `planNote`): the
   * Judge's warning after a lock past a refusal, a player's reason for the
   * lock that was refused. Held here so the re-render a lock causes keeps them.
   */
  planNotes = new Map();

  /** The key of the offer the Kit tab's "Cast a light spell" select was last left on; the first offer stands in once it is gone. */
  lightCastPick = "";

  /** Hook ids for the watch on the members' hit points, which the figures rail reads. */
  #watch = [];

  /** The press whose render is pending: where keyboard focus returns once the part's HTML is replaced. */
  #press = new PressFocus();

  /** The debounced re-render the watch calls, made at first render. */
  #renderSoon = null;

  /** Drops the band field's commit-on-blur hook (`#restoreBandField`). */
  #bandBlur = null;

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
    for (const app of foundry.applications.instances.values()) {
      if (!(app instanceof PartySheet) || !app.rendered) continue;
      app.#askedAt = generation;
      app.render();
    }
  }

  /** Redraw the frame, which holds the overline's clock, on every open party sheet in dungeon mode: the only part there that reads world time. */
  static refreshClocks() {
    for (const app of foundry.applications.instances.values()) {
      if (app instanceof PartySheet && app.rendered && !app.#editorOpen) app.render({ parts: ["frame"] });
    }
  }

  /** Stamp the generation before `_configureRenderParts`, the render's first read of the formation. */
  _configureRenderOptions(options) {
    this.#readAt = PartySheet.#generation;
    super._configureRenderOptions(options);
  }

  get formation() {
    return formationForActor(this.actor);
  }

  /**
   * The form is live for the GM and for any player who owns a MEMBER of the
   * formation, whatever the party actor grants them: Foundry disables every
   * control on a non-editable sheet. Per-control gating (`canControl` in the
   * view) still decides which controls each user may touch.
   */
  get isEditable() {
    if (super.isEditable) return true;
    const formation = this.formation;
    if (!formation) return false;
    return formation.members.some((m) => {
      const actor = m?.actorId ? getMemberActor(m) : null;
      return actor?.testUserPermission(game.user, "OWNER") ?? false;
    });
  }

  /** Is the panel under the tab row hidden for the viewing user? */
  get panelHidden() {
    return !!game.user.getFlag(MODULE_ID, PANEL_FLAG)?.[this.actor.id];
  }

  /** Whether a party save is against a magical source: the saves rail's toggle, on until turned off. */
  get magical() {
    return this.#ui.magical;
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#renderSoon ??= foundry.utils.debounce(() => {
      if (this.rendered) this.render();
    }, 60);
    // The primary GM's formation refresh does not reach other seats when only a
    // member's hit points or seat move, and the hurt figure and the pace read them.
    const isMember = (actorId) => !!actorId && (this.formation?.members ?? []).some((m) => m?.actorId === actorId);
    // An ownership change redraws too: the shutter button is drawn from the
    // effect's `isOwner`, which changes with no other write.
    // A member's spell list and class record move the light-cast row's offers and their slot lines.
    const castChanged = (changes) => foundry.utils.hasProperty(changes, "system.spells") || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${FLAG_CLASSES}`);
    const onActor = (actor, changes) => {
      if (isMember(actor?.id) && (foundry.utils.hasProperty(changes, "system.hp") || foundry.utils.hasProperty(changes, "ownership") || seatChanged(changes) || castChanged(changes))) this.#renderSoon();
    };
    // A member's deployed token turning hostile or hidden moves the hostile-member warning.
    const isMemberToken = (token) => (this.formation?.members ?? []).some((m) => m?.deployedTokenId === token?.id && m.deployedSceneId === token?.parent?.id);
    const onToken = (token, changes) => {
      if (isMember(token?.actorId) && foundry.utils.hasProperty(changes, "delta.system.hp")) this.#renderSoon();
      else if (hostileReadingMoved(changes) && isMemberToken(token)) this.#renderSoon();
    };
    // The warning reads the scene the seat is viewing, and drawing another scene changes it.
    const onCanvasReady = () => this.#renderSoon();
    // A magic light's state follows where its item sits (worn, in a container),
    // and the primary GM's item refresh does not reach other seats either.
    const onItem = (item) => {
      if (item?.effects?.size && isMember(item.parent?.id)) this.#renderSoon();
    };
    // A member's spell is drawn in the light-cast row: its slot spent (`system.cast`), its list, its light row and its name. An update names what it changed; a create or a delete passes no changes.
    const onSpell = (item, changes) => {
      if (item?.type !== ITEM_TYPE.spell || !isMember(item.parent?.id)) return;
      if (changes && !["system", "flags", "name"].some((path) => foundry.utils.hasProperty(changes, path))) return;
      this.#renderSoon();
    };
    // The Kit tab's Light here line reads the party scene's darkness, its placed lights, the party token's place and the light any token there carries; none of those writes the formation.
    const onPartyScene = (sceneId) => !!sceneId && this.formation?.sceneId === sceneId;
    const onSceneLight = (scene, changes) => {
      if (onPartyScene(scene?.id) && (foundry.utils.hasProperty(changes, "environment") || foundry.utils.hasProperty(changes, "darkness"))) this.#renderSoon();
    };
    const onPlacedLight = (light) => {
      if (onPartyScene(light?.parent?.id)) this.#renderSoon();
    };
    const onLightToken = (token, changes) => {
      if (onPartyScene(token?.parent?.id) && tokenStirsLight(token, changes, this.formation?.tokenId)) this.#renderSoon();
    };
    const onTokenPresence = (token) => {
      if (onPartyScene(token?.parent?.id) && tokenStirsLight(token, null, this.formation?.tokenId)) this.#renderSoon();
    };
    this.#watch = [
      ["updateActor", Hooks.on("updateActor", onActor)],
      ["updateToken", Hooks.on("updateToken", onToken)],
      ["canvasReady", Hooks.on("canvasReady", onCanvasReady)],
      ["updateToken", Hooks.on("updateToken", onLightToken)],
      ["createToken", Hooks.on("createToken", onTokenPresence)],
      ["deleteToken", Hooks.on("deleteToken", onTokenPresence)],
      ["updateScene", Hooks.on("updateScene", onSceneLight)],
      ["createAmbientLight", Hooks.on("createAmbientLight", onPlacedLight)],
      ["updateAmbientLight", Hooks.on("updateAmbientLight", onPlacedLight)],
      ["deleteAmbientLight", Hooks.on("deleteAmbientLight", onPlacedLight)],
      ["createItem", Hooks.on("createItem", onItem)],
      ["updateItem", Hooks.on("updateItem", onItem)],
      ["deleteItem", Hooks.on("deleteItem", onItem)],
      ["createItem", Hooks.on("createItem", (item) => onSpell(item))],
      ["updateItem", Hooks.on("updateItem", onSpell)],
      ["deleteItem", Hooks.on("deleteItem", (item) => onSpell(item))],
    ];
  }

  /** @override */
  async _onClose(options) {
    for (const [hook, id] of this.#watch) Hooks.off(hook, id);
    this.#watch = [];
    await super._onClose(options);
  }

  /**
   * The parts this seat renders (`framePartIds`): a player's list never holds
   * `judge`, so nothing Judge-only reaches a player's DOM. The mode tab's
   * template follows the formation's travel mode.
   */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    const formation = this.formation;
    const keep = new Set(framePartIds({ isGM: game.user.isGM, hasFormation: !!formation }));
    for (const id of Object.keys(parts)) if (!keep.has(id)) delete parts[id];
    if (parts.mode) parts.mode.template = `${T}/${MODE_TEMPLATES[travelOf(formation).mode] ?? MODE_TEMPLATES.delve}`;
    // An open description editor lives in the frame part, and replacing the part
    // destroys the edit in progress: the frame is left as drawn until the editor
    // closes, unless a press of the frame's own asked for the redraw.
    if (parts.frame && !this.#forceFrame && this.#editorOpen) delete parts.frame;
    this.#forceFrame = false;
    return parts;
  }

  /** Whether the description editor is open with an edit that a redraw of the frame would lose. */
  get #editorOpen() {
    return this.#ui.editing && !!this.element?.querySelector("prose-mirror.acks-extras-party-sheet__editor[open]");
  }

  /**
   * The tab row follows the parts: labels by mode, Judge on a GM seat only.
   * The active tab is remembered per instance, so one that is not on this
   * row falls back to the first rather than leaving every panel inactive.
   */
  _prepareTabs(group) {
    if (group !== "primary") return super._prepareTabs(group);
    const formation = this.formation;
    const tabs = frameTabs({ mode: formation ? travelOf(formation).mode : "delve", isGM: game.user.isGM });
    if (!tabs.some((t) => t.id === this.tabGroups.primary)) this.tabGroups.primary = tabs[0].id;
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
      this.#showTab(tab);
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
    if (isGM) Object.assign(context, buildGMExtras(formation));
    else Object.assign(context, buildPlayerPanel(formation));
    Object.assign(context, buildSpellTracker(formation));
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
    const editing = this.actor.isOwner && this.#ui.editing;
    context.description = { source, html: source ? await enrich(source, this.actor) : "", editing };
    const seat = seatOf(this.actor, formation);
    context.seat = seat;
    context.frame = buildFrameView({
      view: context,
      seat,
      headcount: context.headcount,
      hitPoints: realMembers(formation).map((member) => memberHp(member)),
      clockTime: clockTime(),
      magical: this.#ui.magical,
      keyOpen: this.#ui.keyOpen,
      editing,
      panelHidden: context.panelHidden,
    });
    return context;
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
   * @override — a party carries nothing itself; its members do. The GM's
   * seat refuses an item in the member drop (`bindMemberDrop`), which
   * replaces the base class's on this element. Every other seat reaches this,
   * where the base class would create a copy on the party actor.
   */
  async _onDropItem(_event, _item) {
    refuseGoods(this.actor);
    return null;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.classList.toggle("is-panel-hidden", !!context.panelHidden);
    if (!this.isEditable) {
      for (const button of this.element.querySelectorAll("button[data-action]")) {
        if (VIEW_ACTIONS.has(button.dataset.action)) button.disabled = false;
      }
    }
    const steps = [
      ["band", () => this.#moveBandIntoHeader()],
      ["parts", () => this.#dropStaleParts()],
      ["drop", () => bindMemberDrop(this)],
      ["rescuer", () => bindCrossingRescuer(this)],
      ["pace", () => bindCrossingPace(this)],
      ["lead", () => bindCrossingLead(this)],
      ["rungs", () => bindCampRungs(this)],
      ["lightcast", () => bindLightCast(this)],
      ["stacks", () => this.#markStacks(context)],
      ["plates", () => this.#paintPlates(context)],
    ];
    for (const [what, step] of steps) {
      try {
        step();
      } catch (err) {
        console.error(`${MODULE_ID} | party sheet: ${what} failed`, err);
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
    } catch (err) {
      console.error(`${MODULE_ID} | party sheet: restoring focus failed`, err);
    }
  }

  /**
   * Move the fresh band into the window header, before the header's controls,
   * and remove the stale copy. A press on the band's own controls stops at the
   * band; anywhere else it falls through and drags the window.
   */
  #moveBandIntoHeader() {
    const header = this.element.querySelector(":scope > .window-header");
    const bands = [...this.element.querySelectorAll('[data-application-part="band"]')];
    const band = bands.find((b) => b.parentElement !== header) ?? bands[0];
    if (!header || !band) return;
    // The stale band's blur hook must not fire when that band is removed below.
    this.#bandBlur?.abort();
    this.#bandBlur = null;
    const held = this.#heldBandField(bands.filter((b) => b !== band));
    for (const stale of bands) if (stale !== band) stale.remove();
    const controls = header.querySelector("button[data-action=toggleControls]");
    if (band.parentElement !== header) header.insertBefore(band, controls ?? null);
    if (held) this.#restoreBandField(band, held);
    if (!band.dataset.guarded) {
      band.dataset.guarded = "1";
      for (const type of ["pointerdown", "dblclick"]) {
        band.addEventListener(type, (ev) => {
          if (ev.target.closest("input, button, a, select, textarea, label")) ev.stopPropagation();
        });
      }
    }
  }

  /**
   * The band field that holds focus inside a stale band, with its caret and any
   * text typed into it and not yet committed. Core finds a part's prior copy
   * only inside the content box, so a band in the header is replaced by
   * removal and the field would otherwise lose focus and its text. A node is
   * told by `nodeType`, since a detached window builds its own.
   */
  #heldBandField(stale) {
    const active = this.element.ownerDocument?.activeElement;
    if (!active || active.nodeType !== 1 || !active.name || !stale.some((b) => b.contains(active))) return null;
    const text = active.matches("input");
    return {
      name: active.name,
      text,
      dirty: text && active.value !== active.defaultValue,
      value: active.value,
      start: text ? active.selectionStart : null,
      end: text ? active.selectionEnd : null,
      direction: text ? active.selectionDirection : null,
    };
  }

  /**
   * Put focus, caret and uncommitted text back on the fresh band's field of the
   * same name. A value set by script is not a user edit, so the browser would
   * fire no `change` when the field is left; the text is committed from `blur`
   * instead.
   */
  #restoreBandField(band, held) {
    const field = band.querySelector(`[name="${CSS.escape(held.name)}"]`);
    if (!field || field.disabled) return;
    if (held.dirty) field.value = held.value;
    field.focus({ preventScroll: true });
    if (held.start !== null) {
      try {
        field.setSelectionRange(held.start, held.end, held.direction ?? undefined);
      } catch {
        // A field type without a caret keeps focus alone.
      }
    }
    if (!held.dirty) return;
    // Armed until the user leaves the field or commits it by hand, and dropped
    // by the next redraw, so it never fires on a band that is being replaced.
    this.#bandBlur = new AbortController();
    const { signal } = this.#bandBlur;
    field.addEventListener("change", () => this.#bandBlur?.abort(), { once: true, signal });
    field.addEventListener("blur", () => {
      if (field.value === field.defaultValue) return;
      const Change = field.ownerDocument.defaultView?.Event ?? Event;
      field.dispatchEvent(new Change("change", { bubbles: true }));
    }, { once: true, signal });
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

  /** @override — a staging pick's value is read off the part being replaced (lib/picks.mjs). */
  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    state.picks = readPicks(priorElement);
    // A redraw of the frame the Judge asked for while the editor was open keeps the text typed so far.
    state.draft = partId === "frame" ? (priorElement.querySelector("prose-mirror.acks-extras-party-sheet__editor[open]")?.value ?? null) : null;
  }

  /** @override — and written into its replacement, so a redraw keeps the member or spell picked. */
  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    restorePicks(newElement, state.picks);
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
    const keep = new Set(framePartIds({ isGM: game.user.isGM, hasFormation: !!this.formation }));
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

  /**
   * The form's submit: the formation's own handler, and the description editor
   * closed once a submit has carried its field. A change to a staging pick is
   * no submit, refused before the closing below: core submits on every
   * control's change, and the travel write and redraw would put the pick back
   * on its first option and close an open description editor.
   */
  static async #onSubmit(event, form, formData) {
    if (isPick(event?.target)) return;
    const closing = this.#ui.editing && "system.description" in (formData?.object ?? {});
    if (closing) this.#ui.editing = false;
    await onChangeForm.call(this, event, form, formData);
    if (closing) this.render();
  }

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

  static #onEditDescription() {
    if (!this.actor.isOwner) return;
    this.#ui.editing = !this.#ui.editing;
    this.render();
  }

  static #onOwnership() {
    if (!game.user.isGM) return;
    const Config = foundry.applications.apps.DocumentOwnershipConfig;
    if (Config) new Config({ document: this.actor }).render(true);
  }
}
