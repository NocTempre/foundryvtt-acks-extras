/* global game, foundry, fromUuidSync */
/**
 * The scene screen: one window per party that shows a scene search, drawn from
 * `screen-logic.mjs`'s model for the seat that opened it. A Judge sees every
 * entry and the Judges' log; a player sees what `acksExtras.sceneSearch.read`
 * projects for that seat, once the Judge has shown the scene. The window holds
 * no state of the search: every write goes through the session api and every
 * change to the party, its place or its pot draws the window again.
 *
 * One member is looking at a time (`#looker`): their checks are lit and the rest
 * say why not. A press assigns them, and so does a drag of any member's tile
 * onto an entry or a check; both end in `assignSceneCheck`, which a player's seat
 * declares to the Judge for their own characters only.
 *
 * What is still to look into, what was found, what is looked through, the notes
 * and what happened are a page each. On the Judge's seat pressing an entry's name
 * opens it in a column beside the first: what still waits there, a body's parts, and the
 * keying rail (`keying.mjs`, the partial the place sheet's Things tab
 * shares). A player's names are text.
 *
 * The window scrolls at its pages and columns; `.window-content` scrolls only where the
 * window is too short for the board's floor (`styles/scene-search.css`).
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { isVisible, layerState } from "./scene-logic.mjs";
import { formationSets } from "../formation/rules.mjs";
import { PicksMixin, spendPicks } from "../lib/picks.mjs";
import { PressFocus } from "../lib/press-focus.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { executeForOthers, registerHandler } from "../lib/sockets.mjs";
import { enrichFor } from "../lib/secrets.mjs";
import { pressBody } from "../monsters/body-press.mjs";
import { bodyActorOf } from "../treasure/search-logic.mjs";
import { askBoard, askThrows, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { writeOnChange } from "../lib/press-safe-change.mjs";
import { countKey, docOf, escape as esc, numOrNull } from "../lib/util.mjs";
import { SETTING_FORMATIONS, getFormation, getPartyActor, realMembers } from "../formation/formation-model.mjs";
import { getMemberActor } from "../lib/member-speed.mjs";
import { resolvePlanTurn } from "../formation/turn-plan.mjs";
import { THING_KINDS } from "../lib/place-things-logic.mjs";
import { capabilityLabel } from "../abilities/ability-sheet.mjs";
import { cardView, isFound } from "../treasure/pot-logic.mjs";
import { isPot, viewOf } from "../treasure/pot.mjs";
import { bodySheetExists, openBodySheet } from "../treasure/search.mjs";
import { askScenePress, assignSceneCheck, endSceneSearch, hideInScene, moveSceneLot, readSceneSearch, sceneAssignments, sceneOptions, showSceneSearch, unassignSceneCheck } from "./api.mjs";
import { sceneThrowRows, setSceneCheck } from "./activities.mjs";
import { findsByFinder, haulByEntry } from "./finds.mjs";
import { questionsOf, tellParts } from "./parts-known.mjs";
import { drawVenom } from "./venom.mjs";
import { harvestPart, moveBody, moveChance, partKinds, partRefusals, partsAsTaken, partsKnown, seatParts, setScenePart, venomOf } from "./harvest.mjs";
import { resolveSceneRound } from "./round.mjs";
import { LAYER, REFUSAL } from "./constants.mjs";
import { railPageIds } from "./keying-logic.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { KEYING_RAIL_ACTIONS, KEYING_TEMPLATES, bindKeyingRail, railFor, railTabs } from "./keying.mjs";
import { placeOfSession, plateNamesOf, readSession, readWorld, refImageOf, writeEntryState } from "./session.mjs";
import { ROOT, buildScreen, firstOpenLayer, memberDragData, memberDropOf } from "./screen-logic.mjs";
import { ROLL_FLAG, sceneReasonText } from "./words.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The socket action that tells the table's other seats the Judge showed the scene. */
const SHOWN_ACTION = "sceneSearchShown";

const TEMPLATES = `modules/${MODULE_ID}/templates/scene-search`;

/** The window id every scene screen takes before its party's id is added. */
const WINDOW_ROOT = "acks-extras-scene-search";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("../treasure/pot-logic.mjs").PotView} PotView */

/** @type {(partyId: string) => string} The window id of one party's scene screen: one screen per party, however often it is opened. */
export const screenWindowId = (partyId) => `${WINDOW_ROOT}-${partyId}`;

/** @type {(key: string, data?: Record<string, unknown>) => string} A word from the screen's lang file, formatted where it carries data. */
const say = (key, data = {}) => game.i18n.format(key, data);

/**
 * The figures a Judge's whispered card carries for one throw, or null where the card is gone or holds none.
 * @param {string} cardId
 * @returns {{total?: number, target?: number|null}|null}
 */
function throwOf(cardId) {
  const figures = game.messages.get(cardId)?.getFlag(MODULE_ID, ROLL_FLAG);
  return figures && typeof figures === "object" ? figures : null;
}

/**
 * The lots of a pot nobody has found.
 * @param {PotView|null} view
 */
const unfoundOf = (view) => (view?.cards ?? []).filter((card) => card.truth.lot && !isFound(card));

/**
 * A pot's view by its uuid, or null where the uuid names no pot.
 * @param {string|null|undefined} uuid
 * @returns {PotView|null}
 */
function potViewOf(uuid) {
  const pile = docOf(uuid);
  return isPot(pile) ? viewOf(pile) : null;
}

/**
 * The scene screen of one party's search. Opened by `openSceneScreen`, and on a
 * player's seat by the Judge showing the scene.
 */
export default class SceneSearchScreen extends RulesMixin(WatchMixin(PicksMixin(HandlebarsApplicationMixin(ApplicationV2)))) {
  /** @type {string} */
  #partyId;

  /**
   * The entry the Judge's keying rail has open, by key, or null.
   * @type {string | null}
   */
  #selected = null;

  /** Whether the window has shown a search. */
  #searching = false;

  /** The press whose render is pending: where keyboard focus returns once the HTML is replaced. */
  #press = new PressFocus();

  /**
   * The member the checks are lit for, by actor id; the first this seat may assign until one is picked.
   * @type {string | null}
   */
  #looker = null;

  /**
   * The looked-through entries this seat opened again, by key.
   * @type {string[]}
   */
  #reopened = [];

  constructor(options = {}) {
    super({ ...options, id: options.id ?? screenWindowId(options.partyId) });
    this.#partyId = options.partyId;
  }

  static DEFAULT_OPTIONS = {
    // no-scroll: this window scrolls at its pages, each a part, not at
    // `.window-content`, so a page keeps its place on a window that draws again on
    // every change to the search.
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scene-search", "acks-extras-scroll", "acks-extras-flush", "acks-extras-win--wide", "acks-extras-win--tall"],
    window: { title: `${ROOT}title`, icon: "fa-solid fa-magnifying-glass" },
    actions: {
      // The presses that read the party's figures (a turn's resolve, a round's throws, the assign's refusals) and the rail's writes are entries of its set, refused while it loads.
      ...formationSets.party.actions({
        sceneTurn: rollAction(SceneSearchScreen.#onSpend),
        sceneRound: rollAction(SceneSearchScreen.#onRound),
        assign: SceneSearchScreen.#onAssign,
        setState: SceneSearchScreen.#onSetState,
        reveal: SceneSearchScreen.#onReveal,
        harvestByHand: SceneSearchScreen.#onHarvestByHand,
        moveBody: rollAction(SceneSearchScreen.#onMoveBody),
        workBody: rollAction(SceneSearchScreen.#onWorkBody),
        drawVenom: rollAction(SceneSearchScreen.#onDrawVenom),
        tellParts: rollAction(SceneSearchScreen.#onTellParts),
        ...KEYING_RAIL_ACTIONS,
      }),
      askTurn: SceneSearchScreen.#onAsk,
      askRound: SceneSearchScreen.#onAsk,
      show: SceneSearchScreen.#onShow,
      end: SceneSearchScreen.#onEnd,
      openPot: SceneSearchScreen.#onOpenPot,
      look: SceneSearchScreen.#onLook,
      again: SceneSearchScreen.#onAgain,
      unassign: SceneSearchScreen.#onUnassign,
      select: SceneSearchScreen.#onSelect,
      openSheet: SceneSearchScreen.#onOpenSheet,
    },
  };

  /** The bar and the party over every page, the tab row, and one part to a page, its id the tab's. */
  static PARTS = {
    bar: { template: `${TEMPLATES}/screen/bar.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    search: {
      template: `${TEMPLATES}/screen/search.hbs`,
      templates: [...KEYING_TEMPLATES, `${TEMPLATES}/screen-aside.hbs`],
      scrollable: [".acks-extras-ss-entries", ".acks-extras-ss-aside .tab.active"],
    },
    ...Object.fromEntries(["found", "done", "notes", "log"].map((id) => [id, { template: `${TEMPLATES}/screen/${id}.hbs`, scrollable: [""] }])),
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "search", icon: "fa-solid fa-magnifying-glass" },
        { id: "found", icon: "fa-solid fa-sack-dollar" },
        { id: "done", icon: "fa-solid fa-check" },
        { id: "notes", icon: "fa-solid fa-book" },
        { id: "log", icon: "fa-solid fa-list" },
      ],
      initial: "search",
      labelPrefix: `${ROOT}tab`,
    },
  };

  /** The window's name, with the place it is searching. @override */
  get title() {
    const place = this.formation ? placeOfSession(readSession(this.formation)) : null;
    return place ? say(`${ROOT}titleAt`, { place: place.name }) : super.title;
  }

  /**
   * The party's formation, fresh from the world setting.
   * @returns {import("./constants.mjs").SceneParty|null}
   */
  get formation() {
    return getFormation(this.#partyId);
  }

  /** The place the keying rail writes to: the session's. */
  keyingPlace() {
    return this.formation ? placeOfSession(readSession(this.formation)) : null;
  }

  /**
   * Whoever is looking.
   * @returns {Actor.Stored|null}
   */
  #lookerActor() {
    return this.#looker ? (game.actors.get(this.#looker) ?? null) : null;
  }

  /** The members as this seat reads them: every real member, each marked owned where this user owns the character. */
  #members() {
    const formation = this.formation;
    return formation
      ? realMembers(formation)
          .map((member) => ({ member, actor: getMemberActor(member) }))
          .filter(({ actor }) => Boolean(actor))
          .map(({ actor }) => ({ actorId: actor.id, name: actor.name, owned: Boolean(actor.isOwner) }))
      : [];
  }

  /**
   * The Judge's column for the entry opened in it: what waits there, a body's parts and the keying rail, or null with none open.
   * @param {SceneEntry[]} entries
   * @param {Map<string, string>} names
   * @param {PotView|null} potView
   */
  async #asideFor(entries, names, potView) {
    const entry = entries.find((e) => e.key === this.#selected);
    if (!entry) return null;
    const waiting = unfoundOf(potView);
    const lots = (readSession(this.formation)?.lots ?? [])
      .filter((lot) => lot.thing === entry.key)
      .flatMap((lot) => waiting.filter((card) => card.truth.lot === lot.key).map((card) => ({ lot, name: cardView(card, { isGM: true }).name })))
      .map(({ lot, name }) => ({
        key: lot.key,
        name,
        places: entries.flatMap((e) => Object.values(LAYER).map((layer) => ({ value: `${layer}|${e.key}`, label: say(`${ROOT}aside.place`, { name: names.get(e.key) ?? "", how: say(`${ROOT}how.${layer}`) }), selected: e.key === lot.thing && layer === lot.layer }))),
      }));
    const parts = seatParts(entry, { isGM: true });
    const kinds = [{ key: "", label: say(`${ROOT}part.noKind`) }, ...partKinds()];
    /** @type {(part: import("./harvest-logic.mjs").Part, field: "anyone"|"ruined"|"done") => object} */
    const flag = (part, field) => ({ field, on: part[field], label: say(`${ROOT}part.${field}Flag`), tip: field === "ruined" && part.ruinedBy ? part.ruinedBy : say(`${ROOT}part.${field}Tip`) });
    const isBody = entry.source === "body";
    const rail = isBody ? null : await railFor(entries, entry.key, this);
    const pages = railTabs(this, [...(isBody ? ["body"] : []), ...(parts.length ? ["parts"] : []), ...(rail ? railPageIds(rail) : []), "waiting"]);
    return {
      key: entry.key,
      name: names.get(entry.key) ?? "",
      lots,
      pages,
      body: isBody ? { venom: venomOf(entry) !== null, moves: moveChance(0) !== null && parts.some((part) => !part.body && !part.done) } : null,
      parts: parts.length
        ? {
            known: partsKnown(entry),
            asks: questionsOf(parts),
            rows: parts.map((part) => ({
              ...part,
              kinds: kinds.map(({ key, label }) => ({ value: key, label, selected: key === part.kind })),
              flags: [flag(part, "anyone"), flag(part, "ruined"), flag(part, "done")],
              requires: part.requires.length ? say(`${ROOT}part.requires`, { list: part.requires.join("; ") }) : "",
            })),
          }
        : null,
      rail: rail && { ...rail, pages },
    };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const open = Boolean(this.formation) && Boolean(readSceneSearch(this.#partyId));
    context.open = open;
    this.#searching ||= open;
    context.isGM = game.user.isGM;
    // Ending follows Foundry's permission on the party actor that holds the session, not the Judge's seat.
    context.canEnd = open && Boolean(getPartyActor(this.formation)?.canUserModify(game.user, "update"));
    const model = open ? await this.#model() : null;
    const tabs = this.#pagesShown(model);
    return Object.assign(context, model, { tabs, paged: Object.keys(tabs).length > 0 });
  }

  /**
   * The tabs of the pages that have something on them: none before the scene is shown, and what is looked through and the notes once there are any.
   * @param {{waiting?: boolean, done?: object[], finds?: {rows: object[]}[], gmNotes?: string}|null} model
   */
  #pagesShown(model) {
    if (!model || model.waiting) return {};
    const absent = new Set([model.done?.length ? "" : "done", model.gmNotes ? "" : "notes"]);
    if (absent.has(this.tabGroups.primary ?? "")) this.tabGroups.primary = "search";
    const tabs = Object.entries(this._prepareTabs("primary")).filter(([id]) => !absent.has(id));
    /** @type {Record<string, number>} */
    const counts = { found: (model.finds ?? []).reduce((sum, { rows }) => sum + rows.length, 0), done: model.done?.length ?? 0 };
    return Object.fromEntries(tabs.map(([id, tab]) => [id, counts[id] ? { ...tab, label: `${game.i18n.localize(tab.label)} ${counts[id]}` } : tab]));
  }

  /** The screen's model: the session, the members, the entries and their checks. */
  async #model() {
    const read = readSceneSearch(this.#partyId);
    if (!read) return null;
    const members = this.#members();
    const isGM = game.user.isGM;
    const { entries } = read;
    const names = plateNamesOf(entries);
    const potView = potViewOf(read.session.potUuid);
    const lookers = members.filter((m) => isGM || m.owned);
    if (lookers.every((m) => m.actorId !== this.#looker)) this.#looker = lookers[0]?.actorId ?? null;
    if (entries.every((e) => e.key !== this.#selected)) this.#selected = null;
    const looker = this.#lookerActor();
    const parts = new Map(entries.map((entry) => [entry.key, partsAsTaken(seatParts(entry, { isGM }), looker)]).filter(([, list]) => list.length));
    const barred = new Map(looker ? entries.filter((e) => parts.has(e.key)).map((e) => [e.key, partRefusals(e, looker)]) : []);
    const model = buildScreen({
      isGM,
      read,
      assignments: await sceneAssignments(this.#partyId),
      members,
      names,
      turn: this.formation?.clock?.turnsTotal ?? null,
      lookerId: this.#looker,
      options: new Map(lookers.map((m) => [m.actorId, sceneOptions({ partyId: this.#partyId, actorId: m.actorId })])),
      // A blank figure points at the page it is read from: the search's own, or the proficiency's page its member's ability cites.
      reason: (refusal, name, data) => {
        if (refusal !== REFUSAL.NOT_IMPORTED) return sceneReasonText(refusal, name);
        return data?.cite ? say(`${ROOT}assign.notImportedSkillTip`, { cite: data.cite }) : say(`${ROOT}assign.notImportedTip`);
      },
      parts,
      partReason: (key, partId) => {
        const refusal = barred.get(key)?.get(partId);
        if (!refusal) return "";
        return refusal === REFUSAL.NOT_IMPORTED ? say(`${ROOT}part.notImported`) : sceneReasonText(refusal, looker.name);
      },
      reopened: this.#reopened,
      selected: this.#selected,
      finds: findsByFinder(potView, { isGM }).map((group) => ({ ...group, rows: group.rows.map((row) => ({ name: row.name, state: row.taken ? say("ACKS-LOCATION.sceneSearch.found.taken", { name: row.taken }) : say("ACKS-LOCATION.sceneSearch.found.toShare") })) })),
      haul: haulByEntry(potView),
      unfound: isGM ? unfoundOf(potView).length : 0,
      refOf: (key) => {
        const entry = entries.find((e) => e.key === key);
        return { img: entry ? refImageOf(entry) : null };
      },
      throwOf,
      sheetOf: (key) => bodySheetExists(entries.find((e) => e.key === key)?.ref),
      skillWord: (token) => capabilityLabel(token, this) ?? "",
      t: say,
    });
    /** @type {Actor|null} */
    const place = this.keyingPlace();
    const notes = isGM ? place?.system.gmNotes : "";
    return {
      ...model,
      aside: isGM ? await this.#asideFor(entries, names, potView) : null,
      gmNotes: place && notes ? await enrichFor(place, notes) : "",
    };
  }

  /**
   * Start watching before the first draw reads anything, so a change that lands
   * while that draw is being made still draws again.
   *
   * @override
   */
  _configureRenderOptions(options) {
    super._configureRenderOptions(options);
    this._watchStart();
  }

  /** @override — a change that lands while the first draw is being made still draws again. */
  _watchLive() {
    return this.state >= foundry.applications.api.ApplicationV2.RENDER_STATES.RENDERING;
  }

  /**
   * A search ended on any seat closes the window here; every other change draws it again.
   * @override
   * @returns {Promise<unknown>}
   */
  _watchDraw() {
    const { formation } = this;
    return this.#searching && !(formation && readSession(formation)) ? this.close() : this.render();
  }

  /**
   * Watch what the window draws: the formations record (the plan, the clock,
   * the roster), the party actor (the session), the place (the things) and the
   * pot's cards (the found marks). A change during a draw queues another.
   *
   * @override
   */
  _watchList() {
    const onSetting = (setting) => setting?.key === `${MODULE_ID}.${SETTING_FORMATIONS}`;
    const onActor = (actor) => {
      const formation = this.formation;
      return Boolean(formation) && (actor?.id === getPartyActor(formation)?.id || actor?.uuid === readSceneSearch(this.#partyId)?.place.uuid);
    };
    const onCard = (card) => {
      const potUuid = readSceneSearch(this.#partyId)?.session.potUuid;
      return Boolean(potUuid) && card?.parent?.uuid === potUuid;
    };
    return [
      ["createSetting", onSetting],
      ["updateSetting", onSetting],
      ["updateActor", onActor],
      ["createCard", onCard],
      ["updateCard", onCard],
      ["deleteCard", onCard],
    ];
  }

  /** Note every `[data-action]` press as it lands, so focus returns to its successor after the draw. @override */
  _attachFrameListeners() {
    super._attachFrameListeners();
    const root = this.element;
    root.addEventListener("click", (event) => this.#press.note(event.target, root), { capture: true });
  }

  /**
   * The drag of a member tile, the drops onto an entry and its rails, and the keying rail's fields, on each part's fresh root.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {object} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (game.user.isGM && partId === "search") {
      bindKeyingRail(this);
      const aside = element.querySelector(".acks-extras-ss-aside");
      if (aside) {
        writeOnChange(aside, (control) => {
          void this.#writeAside(control);
        });
      }
    }
    for (const tile of element.querySelectorAll("[data-member-drag]")) {
      tile.addEventListener("dragstart", (event) => {
        event.dataTransfer?.setData("text/plain", memberDragData(tile.dataset.actorId));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "link";
      });
    }
    for (const zone of element.querySelectorAll("[data-drop-entry]")) {
      zone.addEventListener("dragover", (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "link";
      });
      zone.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const actorId = memberDropOf(event.dataTransfer?.getData("text/plain") ?? "");
        /** @type {DOMStringMap} */
        const { dropEntry = "", dropLayer = null, dropOption = "" } = zone.dataset;
        if (actorId) void this.#dropOn(actorId, dropOption || dropEntry, dropLayer);
        else if (game.user.isGM) void this.#hideDrop(event, dropEntry, dropLayer);
      });
    }
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
  }

  /** @override */
  async _postRender(context, options) {
    await super._postRender(context, options);
    try {
      this.#press.restore(this.element);
    } catch (error) {
      console.error(`${MODULE_ID} | ${this.constructor.name}: restoring focus failed`, error);
    }
  }

  /**
   * Tell the seat why a call was refused, in the sentence the reason has; a refusal with no words says nothing.
   * @param {{ok: boolean, reason?: string}} answer
   * @param {string} [name]
   */
  #note(answer, name = "") {
    if (answer.ok) return;
    const text = sceneReasonText(answer.reason ?? "", name);
    if (text) notifyGuidance("warn", text);
  }

  /**
   * A member dropped on an entry: on a rail, that check; on the card, the first check the member may attempt.
   * @param {string} actorId
   * @param {string} entryKey
   * @param {string|null} layer
   */
  async #dropOn(actorId, entryKey, layer) {
    if (formationSets.party.loading()) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.rules.stillLoading"));
      return;
    }
    await formationSets.party.load();
    const name = game.actors.get(actorId)?.name ?? "";
    const check = layer ?? firstOpenLayer(sceneOptions({ partyId: this.#partyId, actorId }).find((o) => o.key === entryKey));
    if (!check) {
      notifyGuidance("warn", sceneReasonText("scene:notOffered", name));
      return;
    }
    this.#note(await assignSceneCheck({ partyId: this.#partyId, actorId, layer: check, entryKey }), name);
    this.render();
  }

  /**
   * An item dropped on an entry is hidden there: at the check it was dropped on, else at the methodical one.
   * @param {DragEvent} event
   * @param {string} thing
   * @param {string|null} layer
   */
  async #hideDrop(event, thing, layer) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const item = data?.type === "Item" && data.uuid ? await foundry.utils.fromUuid(data.uuid) : null;
    if (!item) return;
    this.#note(await hideInScene({ partyId: this.#partyId, item, thing, layer: layer ?? LAYER.METHODICAL }));
    this.render();
  }

  /**
   * A field of the Judge's column changed: a lot moved to another check, or a part's setting. The keying rail writes its own.
   * @param {HTMLInputElement} control
   */
  async #writeAside(control) {
    const { lot, partField } = control.dataset;
    if (!lot && !partField) return;
    if (lot) {
      const [layer = "", thing = ""] = control.value.split("|", 2);
      this.#note(await moveSceneLot({ partyId: this.#partyId, lot, thing, layer }));
    } else {
      const partId = /** @type {HTMLElement|null} */ (control.closest("[data-part]"))?.dataset.part ?? "";
      this.#note(await setScenePart({ formation: this.formation, key: this.#selected, partId, field: partField, value: control.type === "checkbox" ? control.checked : control.value }));
    }
    spendPicks(this.element, [control.dataset.pick]);
    this.render();
  }

  /** The Judge shows the scene to the table: the players' seats open this screen. */
  static async #onShow() {
    this.#note(await showSceneSearch(this.#partyId));
    this.render();
  }

  /** End the search for every seat, once the seat has read what is left: the pot and the finds already given out stay as they are. */
  static async #onEnd() {
    const read = readSceneSearch(this.#partyId);
    if (!read) return;
    const names = plateNamesOf(read.entries);
    const left = read.entries.filter((e) => isVisible(e) && Object.values(LAYER).every((name) => !layerState(e, name).done));
    const view = potViewOf(read.session.potUuid);
    const unfound = game.user.isGM ? unfoundOf(view).length : 0;
    const lines = [
      left.length ? say(countKey(`${ROOT}end.left`, left.length), { n: left.length, names: left.map((e) => names.get(e.key)).join(", ") }) : say(`${ROOT}end.nothingLeft`),
      ...(unfound ? [say(countKey(`${ROOT}end.unfound`, unfound), { n: unfound })] : []),
      say(`${ROOT}end.confirmBody`),
    ];
    const answer = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize(`${ROOT}end.confirmTitle`) },
      content: `${lines.map((line) => `<p>${esc(line)}</p>`).join("")}<label class="checkbox"><input type="checkbox" name="post" checked> ${esc(say(`${ROOT}end.post`))}</label>`,
      yes: { label: `${ROOT}end.button`, callback: (_event, button) => ({ post: button.form.elements.post.checked }) },
      no: { label: `${ROOT}end.keep` },
    });
    if (!answer || typeof answer !== "object") return;
    // The watch closes this window, as it does on every seat.
    this.#note(await endSceneSearch(this.#partyId, answer));
  }

  /**
   * The figures the Judge changed for the checks a press would throw: none on a click, the board's on a right click, null where the board was closed.
   * @param {Event} event
   * @param {string} title
   * @param {(assigned: {layer: string, remaining?: number}) => boolean} due
   */
  async #askEdits(event, title, due) {
    const rows = sceneThrowRows(this.formation, (await sceneAssignments(this.#partyId)).filter((a) => !a.resolved && due(a)));
    return askThrows({ title: say(title), rows, event });
  }

  /** The Round press: the hasty checks assigned resolve. A right click opens their throws first. */
  static async #onRound(event) {
    /** @type {SceneParty|null} */
    const { formation } = this;
    if (!formation) return;
    const edits = await this.#askEdits(event, `${ROOT}throws.round`, (a) => a.layer === LAYER.HASTY);
    if (!edits) return;
    await resolveSceneRound(formation, edits);
    this.render();
  }

  /** Spend a turn: the party's turn plan resolves, as the Dungeon tab's Advance turn does. A right click opens the throws of the checks this turn finishes. */
  static async #onSpend(event) {
    /** @type {SceneParty|null} */
    const { formation } = this;
    if (!formation) return;
    const edits = await this.#askEdits(event, `${ROOT}throws.turn`, (a) => a.layer === LAYER.METHODICAL && (a.remaining ?? 1) <= 1);
    if (!edits) return;
    await resolvePlanTurn(formation, { edits });
    this.render();
  }

  /**
   * A player's press of either: it asks the Judge.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onAsk(_event, target) {
    this.#note(await askScenePress({ partyId: this.#partyId, press: target.dataset.action === "askTurn" ? "turn" : "round" }));
  }

  /** Open the pot's own window. */
  static #onOpenPot() {
    const uuid = readSceneSearch(this.#partyId)?.session.potUuid;
    docOf(uuid)?.sheet.render(true);
  }

  /**
   * Open the sheet of the actor a body entry stands for, where the seat may view
   * it. A body whose actor is gone, or one the seat may not view, opens nothing.
   */
  static #onOpenSheet(_event, target) {
    const entry = readSceneSearch(this.#partyId)?.entries.find((e) => e.key === target.dataset.key);
    if (entry?.kind === THING_KINDS.BODY && bodySheetExists(entry.ref)) openBodySheet(entry.ref);
  }

  /**
   * Open an entry in the Judge's column, or close it where it is open.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onSelect(_event, target) {
    if (!game.user.isGM) return;
    const { key } = target.dataset;
    this.#selected = this.#selected === key ? null : key;
    this.render();
  }

  /**
   * Light the checks for another member.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onLook(_event, target) {
    this.#looker = target.dataset.actorId;
    this.render();
  }

  /**
   * Open a looked-through entry again.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onAgain(_event, target) {
    this.#reopened.push(target.dataset.key ?? "");
    this.render();
  }

  /**
   * Show a hidden entry to the table by hand.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onReveal(_event, target) {
    /** @type {SceneParty|null} */
    const { formation } = this;
    const entry = formation ? readWorld(formation)?.entries.find((e) => e.key === target.dataset.key) : null;
    if (formation && entry) await writeEntryState(formation, entry, { shown: true });
    this.render();
  }

  /**
   * Set a check by the Judge's hand; a find is credited to whoever is looking.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onSetState(_event, target) {
    const { key, layer, to } = target.dataset;
    this.#note(await setSceneCheck({ formation: this.formation, key, layer, to, actor: this.#lookerActor() }));
    this.render();
  }

  /**
   * Take a part off a body by the Judge's hand, with no turn spent.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onHarvestByHand(_event, target) {
    this.#note(await harvestPart({ formation: this.formation, option: target.dataset.option, actor: this.#lookerActor(), byHand: true }));
    this.render();
  }

  /**
   * Carry the picked body as far as its field says; a right click opens the chance it comes to.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   */
  static async #onMoveBody(event, target) {
    const box = /** @type {HTMLInputElement|null|undefined} */ (target.closest(".tab")?.querySelector("[data-move-feet]"));
    let chance = moveChance(numOrNull(box?.value) ?? 0);
    if (chance === null) return;
    if (asksBoard(event)) {
      chance = await askBoard({
        title: say(`${ROOT}part.move`),
        content: `<div class="form-group"><label for="move-chance">${esc(say(`${ROOT}part.moveChance`))}</label><input type="number" id="move-chance" name="chance" min="0" max="100" step="1" value="${chance}"></div>`,
        read: (valueOf) => numOrNull(valueOf("chance")) ?? 0,
      });
      if (chance === null) return;
    }
    this.#note(await moveBody({ formation: this.formation, key: this.#selected, chance }));
    this.render();
  }

  /**
   * Throw for what the member looking can tell of the picked body's parts; a right click opens the throw.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   */
  static async #onTellParts(event, target) {
    const formation = /** @type {import("./constants.mjs").SceneParty} */ (this.formation);
    const looker = /** @type {string|null} */ (this.#looker);
    const entry = readWorld(formation)?.entries.find((e) => e.key === this.#selected);
    if (!entry) return;
    await tellParts({ formation, entry, actor: game.actors.get(looker ?? "") ?? null, asked: target.dataset.asked === "components" ? "components" : "worth" }, event);
  }

  /**
   * Throw to draw the picked body's venom with the member looking; a right click opens the throw.
   * @param {PointerEvent} event
   */
  static async #onDrawVenom(event) {
    const formation = /** @type {import("./constants.mjs").SceneParty} */ (this.formation);
    const looker = /** @type {string|null} */ (this.#looker);
    const entry = readWorld(formation)?.entries.find((e) => e.key === this.#selected);
    if (entry) await drawVenom({ formation, entry, actor: game.actors.get(looker ?? "") ?? null }, event);
  }

  /**
   * Work out what the picked body is worth (the Spoils tab's own press).
   * @param {PointerEvent} event
   */
  static async #onWorkBody(event) {
    const entry = readWorld(this.formation)?.entries.find((e) => e.key === this.#selected);
    const actor = entry ? bodyActorOf(entry.ref, fromUuidSync) : null;
    if (!actor) return;
    await pressBody(actor, event);
    this.render();
  }

  /**
   * Assign whoever is looking to the check or part a button names.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onAssign(_event, target) {
    const { entry, layer } = target.dataset;
    const actorId = this.#looker;
    this.#note(await assignSceneCheck({ partyId: this.#partyId, actorId, layer, entryKey: entry }), game.actors.get(actorId)?.name ?? "");
    this.render();
  }

  /**
   * Take a member off the check a chip shows.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onUnassign(_event, target) {
    const name = game.actors.get(target.dataset.actorId)?.name ?? "";
    this.#note(await unassignSceneCheck({ partyId: this.#partyId, actorId: target.dataset.actorId }), name);
    this.render();
  }
}

/**
 * Open the scene screen for a party, or bring its open one forward.
 * @param {string} partyId the formation's id
 * @returns {SceneSearchScreen}
 */
export function openSceneScreen(partyId) {
  const open = foundry.applications.instances.get(screenWindowId(partyId));
  if (open instanceof SceneSearchScreen) {
    void open.render({ force: true });
    return open;
  }
  const screen = new SceneSearchScreen({ partyId });
  void screen.render({ force: true });
  return screen;
}

/**
 * Tell the table's other seats the Judge showed the scene: a seat that owns one
 * of the party's characters opens its screen. Fire and forget on the module's
 * socket.
 * @param {string} partyId
 */
export function announceSceneShown(partyId) {
  executeForOthers(SHOWN_ACTION, { partyId });
}

/**
 * A seat told the scene was shown: open the screen when this user plays one of the party. Only the Judge shows it (`requestUserId` is a player's).
 * @param {{partyId?: string, requestUserId?: string | null}} [told]
 */
function onSceneShown({ partyId, requestUserId = null } = {}) {
  if (game.user.isGM || requestUserId) return;
  const formation = getFormation(partyId);
  if (!formation) return;
  const plays = realMembers(formation).some((member) => getMemberActor(member)?.isOwner);
  if (plays) openSceneScreen(partyId);
}

/** Register the socket handler the Judge's Show the scene reaches the other seats through. Called once at init. */
export function registerSceneScreen() {
  registerHandler(SHOWN_ACTION, onSceneShown, { broadcast: true });
}
