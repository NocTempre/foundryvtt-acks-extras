// @ts-check
/* global game, foundry, fromUuid, Hooks */
/**
 * A hiring board: what one player looks for in one market, a button for each
 * search. A press lights a search, a second stops it at the end of its paid
 * week, and a right click opens its own terms (`search-board.mjs`). Another
 * player's board is read and not changed. It draws again with the place and
 * with the clock.
 */
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { actingActors, mayActAs } from "../../lib/acting-actors.mjs";
import { BUCKET_TEMPLATE } from "../../lib/bucket.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { unswitched } from "../../lib/automations.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { SCALE_TEMPLATE, scaleOf } from "../../lib/scale.mjs";
import { sceneOf } from "../../lib/scene-art.mjs";
import { keyboardTabs } from "../../lib/tab-keys.mjs";
import { isShut, passOf } from "../../lib/greyed.mjs";
import { asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc, numOrNull } from "../../lib/util.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import * as adapter from "../acks-adapter.mjs";
import { MODULE_ID } from "../constants.mjs";
import { boardName, onBoard } from "../engine/boards.mjs";
import { henchmenSets } from "../rules.mjs";
import { classOffer } from "../rules/offers.mjs";
import { userBoard } from "../rules/searches.mjs";
import { RARITY_TIERS } from "../config.mjs";
import { BoardView, classRows, folded } from "./board-view.mjs";
import { searchedProficiencies } from "./proficiency-choices.mjs";
import { refused } from "./refused.mjs";
import { askSearch } from "./search-board.mjs";

/** @typedef {import("../engine/boards.mjs").Place} Place */
/** @typedef {import("../engine/boards.mjs").Board} Board */
/** @typedef {import("../engine/boards.mjs").BoardProf} BoardProf */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {{handler: (this: BoardWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const LANG_PREFIX = "ACKS-HENCHMEN.board";
const loc = makeLoc(LANG_PREFIX);
const PARTS_FOLDER = `modules/${MODULE_ID}/templates/henchmen`;
/** The partial that draws one row, on a board and on a place's Hire pages. */
export const ROW_TEMPLATE = `${PARTS_FOLDER}/board-row.hbs`;
/** The heading over a group of rows. */
export const RULE_TEMPLATE = `${PARTS_FOLDER}/board-rule.hbs`;
const ROWS = [ROW_TEMPLATE, RULE_TEMPLATE];

/** What a week's search costs here, or what to import to know it; nothing where the market has no class. */
const feeLine = (/** @type {BoardView} */ { fee, reach }) => {
  if (fee) return loc("feeEach", { fee });
  return reach.marketClass === null ? "" : loc("feeBlank");
};

/** The window over one board. */
export class BoardWindow extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  /** @override */
  static RULE_SETS = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet[]} */ (/** @type {unknown} */ ([henchmenSets["recruit"]]));

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-hire", "acks-extras-win--wide", "acks-extras-win--tall", "acks-extras-least--wide"],
    window: { icon: "fa-solid fa-clipboard-list", title: `${LANG_PREFIX}.title`, resizable: true },
    actions: {
      pressSearch: /** @type {RollPress} */ (rollAction(BoardWindow.#press)),
      editSearch: BoardWindow.#edit,
      openRow: BoardWindow.#openRow,
      setWaits: BoardWindow.#setWaits,
      dropProf: BoardWindow.#dropProf,
    },
  };

  /** @override */
  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    wanted: { template: `${PARTS_FOLDER}/board-wanted.hbs`, templates: [BUCKET_TEMPLATE, ...ROWS], scrollable: [".acks-extras-hire__list"] },
    henchmen: { template: `${PARTS_FOLDER}/board-henchmen.hbs`, templates: [SCALE_TEMPLATE, ...ROWS], scrollable: [""] },
    proficiencies: { template: `${PARTS_FOLDER}/board-proficiencies.hbs`, templates: [SCALE_TEMPLATE, BUCKET_TEMPLATE, ...ROWS], scrollable: [".acks-extras-hire__list"] },
    mercenaries: { template: `${PARTS_FOLDER}/board-kinds.hbs`, templates: ROWS, scrollable: [""] },
    specialists: { template: `${PARTS_FOLDER}/board-kinds.hbs`, templates: ROWS, scrollable: [""] },
  };

  /** @override */
  static TABS = {
    primary: { tabs: [{ id: "wanted" }, { id: "henchmen" }, { id: "proficiencies" }, { id: "mercenaries" }, { id: "specialists" }], initial: "henchmen", labelPrefix: `${LANG_PREFIX}.tab` },
  };

  /** @type {Place} */
  #place;
  /** @type {string} */
  #id;
  /** @type {BoardView | null} the board as last drawn: made by the render, which waits for the tables it reads, and never by the constructor */
  #drawn = null;
  /** @type {number | null} */
  #clock = null;

  /**
   * @param {Place} place
   * @param {string} id
   */
  constructor(place, id) {
    super({ id: `acks-extras-board-${place.uuid}-${id}`.replaceAll(/[^\w-]/gu, "-") });
    this.#place = place;
    this.#id = id;
  }

  /** @returns {BoardView} the board as last drawn, which every press and read follows */
  get #view() {
    if (!this.#drawn) throw new Error("the hiring board is read before its first render");
    return this.#drawn;
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const view = new BoardView(this.#place, this.#id);
    this.#drawn = view;
    const name = loc("in", { board: boardName(view.board), place: this.#place.name });
    const hirer = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(view.board.hirerUuid)));
    return Object.assign(context, {
      tabs: this._prepareTabs("primary"), headed: { name, img: hirer?.img ?? "", icon: "fa-solid fa-clipboard-list" }, may: view.may, judge: view.judge, board: view.board,
      fee: feeLine(view),
      press: scaleOf({ label: loc("press"), steps: [{ value: "0", label: loc("throwsNow") }, { value: "1", label: loc("waitsMonth") }], on: view.board.waits ? "1" : "0", action: "setWaits", locked: !view.may }),
    });
  }

  /**
   * @override
   * @param {string} partId
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesContext} context
   */
  async _prepareRulesPart(partId, context) {
    const view = this.#view;
    /** @type {Record<string, () => object | Promise<object>>} */
    const pages = {
      wanted: async () => ({ rows: view.wanted(this), scene: await sceneOf("market"), hirer: this.#hirerSocket(view.board) }),
      henchmen: () => halved(view.henchmen(this)),
      proficiencies: () => this.#profs(),
      mercenaries: () => ({ page: "mercenaries", ...columns(view.mercenaries()), title: loc("troops"), cite: loc("cite.troops") }),
      specialists: () => ({ page: "specialists", ...columns(view.specialists()), title: loc("tab.specialists"), cite: loc("cite.specialists") }),
    };
    const page = await pages[partId]?.();
    // A page with nothing on it says itself what to import.
    const said = !view.fee && page && "none" in page && page.none ? { fee: "" } : {};
    return Object.assign(context, page, said, { tab: /** @type {{tabs: Record<string, object>}} */ (/** @type {unknown} */ (context)).tabs[partId] });
  }

  /** The windows the place draws again when it changes. */
  #redraws() {
    return /** @type {{apps: Record<string, unknown>}} */ (/** @type {unknown} */ (this.#place)).apps;
  }

  /** The socket of who hires and pays. */
  #hirerSocket(/** @type {Board} */ { hirerUuid }) {
    const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(hirerUuid)));
    const caption = actor && mayActAs(actor) ? loc("purse", { level: String(adapter.getLevel(actor)), gp: gpText(spendableGp(/** @type {never} */ (actor))) }) : "";
    return socketView({ key: "hirer", legend: loc("hirer"), icon: "fa-user", uuid: hirerUuid, caption, hint: loc("dropHirer"), editable: this.#view.may, listed: true });
  }

  /** The Proficiencies page: each row of a class has its class in a socket. */
  #profs() {
    const { general, ofClass } = this.#view.proficiencies();
    const editable = this.#view.may;
    const drop = (/** @type {string} */ key) => socketView({ key, legend: loc(`profs.${key}`), hint: loc("dropProf"), editable, listed: true });
    const docs = classRows(this);
    return {
      general, dropGeneral: drop("general"), dropOfClass: drop("ofClass"),
      ofClass: ofClass.map((row) => {
        const { id, classKey } = /** @type {BoardProf} */ (row.prof);
        return { ...row, socket: socketView({ key: `class-${id}`, legend: loc("class"), uuid: docs.get(folded(classKey))?.uuid ?? "", word: classKey, fillable: false, hint: loc("dropClass"), editable, removable: false, listed: true }) };
      }),
    };
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, /** @type {never} */ (options));
    const editable = this.#view.may;
    const isClass = (/** @type {{documentName?: string, type?: string}} */ doc) => doc.documentName === "Item" && doc.type === CLASS_TYPE;
    if (partId === "wanted") {
      bindSockets(element, { hirer: {
        takes: (doc) => mayActAs(/** @type {never} */ (doc)), refusal: loc("notYourHirer"), write: (uuid) => this.#set({ hirerUuid: uuid }),
        choices: () => actingActors().map(({ uuid, name, img }) => ({ uuid, name, img })),
      } }, { editable });
      for (const field of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-term]"))) {
        field.addEventListener("change", () => {
          void this.#set({ [field.dataset["term"] ?? ""]: field.type === "checkbox" ? field.checked : numOrNull(field.value) });
        });
      }
    }
    if (partId !== "proficiencies") return;
    const list = (/** @type {boolean} */ ofClass) => ({
      takes: (/** @type {{documentName?: string}} */ doc) => doc.documentName === "Item" && Reflect.get(doc, "type") === ITEM_TYPE.ability, refusal: loc("notAProf"),
      write: (/** @type {string} */ uuid) => this.#addProf(uuid, ofClass),
      choices: () => searchedProficiencies(this),
    });
    const classes = Object.fromEntries(this.#view.board.profs.filter((prof) => prof.ofClass).map((prof) => [`class-${prof.id}`, {
      takes: isClass, refusal: loc("notAClass"),
      write: (/** @type {string} */ _uuid, /** @type {{name?: string} | null} */ doc) => this.#setProf(prof.id, { classKey: doc?.name ?? "" }),
      choices: () => this.#classChoices(),
    }]));
    bindSockets(element, { general: list(false), ofClass: list(true), ...classes }, { editable });
  }

  /** The classes this place offers, as a socket's list. */
  #classChoices() {
    return [...classRows(this)].flatMap(([, { uuid, img, name }]) => (classOffer(this.#view.market, name).seen && !classOffer(this.#view.market, name).seenOff ? [{ uuid, name, img }] : []));
  }

  /**
   * List a proficiency; one of a class starts with the most common class here that has it.
   * @param {string} uuid
   * @param {boolean} ofClass
   */
  async #addProf(uuid, ofClass) {
    const doc = /** @type {{name: string} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid))));
    if (!doc) return;
    const { profs } = this.#view.board;
    const classKey = ofClass ? await this.#commonest(doc.name) : "";
    if (ofClass && !classKey) {
      notifyGuidance("warn", loc("noClassHasIt", { name: doc.name }));
      return;
    }
    await this.#set({ profs: [...profs, { id: foundry.utils.randomID(), uuid, name: doc.name, ofClass, classKey }] });
  }

  /** The most common class here whose own list has a proficiency of this name, "" for none. */
  async #commonest(/** @type {string} */ name) {
    const having = await Promise.all(this.#classChoices().map(async (one) => {
      const doc = /** @type {{system?: {inventory?: {classProfs?: string[]}, unresolvedProfs?: string[]}} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (one.uuid))));
      const held = (doc?.system?.inventory?.classProfs ?? []).map((ref) => /** @type {{name?: string} | null} */ (docOf(ref))?.name ?? "");
      return [...held, ...(doc?.system?.unresolvedProfs ?? [])].some((own) => folded(own) === folded(name)) ? [one.name] : [];
    }));
    const rank = (/** @type {string} */ key) => RARITY_TIERS.indexOf(classOffer(this.#view.market, key).seen ?? "");
    return having.flat().sort((a, b) => rank(a) - rank(b))[0] ?? "";
  }

  /**
   * @param {string} id
   * @param {Partial<BoardProf>} change
   */
  #setProf(id, change) {
    return this.#set({ profs: this.#view.board.profs.map((prof) => (prof.id === id ? { ...prof, ...change } : prof)) });
  }

  /** Change the board's own terms. */
  async #set(/** @type {Partial<Board>} */ patch) {
    refused(await onBoard(this.#place, "set", this.#id, { patch }));
  }

  /** The search a control stands for. */
  #specAt(/** @type {HTMLElement} */ target) {
    return this.#view.specs.get(/** @type {HTMLElement | null} */ (target.closest("[data-key]"))?.dataset["key"] ?? "");
  }

  /**
   * @this {BoardWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #press(event, target) {
    const spec = this.#specAt(target);
    if (!spec || target.dataset["busy"] || isShut(event, target)) return;
    if (asksBoard(event)) {
      const { passes = false } = passOf(event);
      // A button no rule greys, as one a wider search covers, has nothing to go past.
      if (target.getAttribute("aria-disabled") !== "true" || this.#view.refusal(spec)) await askSearch(this.#view, spec, passes);
      return;
    }
    // Held until the write has answered, so a second click does not turn it off again.
    target.dataset["busy"] = "true";
    try {
      refused(await onBoard(this.#place, "press", this.#id, { spec }));
    } finally {
      delete target.dataset["busy"];
    }
  }

  /**
   * @this {BoardWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #edit(_event, target) {
    const spec = this.#specAt(target);
    if (spec) await askSearch(this.#view, spec);
  }

  /**
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #openRow(_event, target) {
    const doc = /** @type {{sheet?: {render: (options: object) => unknown}} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (target.dataset["uuid"] ?? ""))));
    doc?.sheet?.render({ force: true });
  }

  /**
   * @this {BoardWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #setWaits(_event, target) {
    await this.#set({ waits: target.dataset["step"] === "1" });
  }

  /**
   * @this {BoardWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropProf(_event, target) {
    await this.#set({ profs: this.#view.board.profs.filter((prof) => prof.id !== target.dataset["prof"]) });
  }

  /**
   * @override
   * @param {never} context
   * @param {never} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
  }

  /**
   * @override
   * @param {never} context
   * @param {never} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#redraws()[this.id] = this;
    this.#clock = Hooks.on("updateWorldTime", unswitched(() => {
      this.render().catch(console.error);
    }));
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(/** @type {never} */ (options));
    Reflect.deleteProperty(this.#redraws(), this.id);
    if (this.#clock !== null) Hooks.off("updateWorldTime", this.#clock);
  }
}

/**
 * Rows in two columns, the first the longer.
 * @template T
 * @param {T[]} rows
 * @returns {{columns: T[][], none: boolean}}
 */
export function columns(rows) {
  const half = Math.ceil(rows.length / 2);
  return { columns: [rows.slice(0, half), rows.slice(half)], none: rows.length === 0 };
}

/** @param {ReturnType<BoardView["henchmen"]>} page */
const halved = ({ everyone, classes }) => ({ everyone, ...columns(classes) });

/**
 * Open a board: this player's own, or the one named.
 * @param {Place} place
 * @param {string} [id]
 */
export function openHiringBoard(place, id = userBoard(game.user.id)) {
  const key = `acks-extras-board-${place.uuid}-${id}`.replaceAll(/[^\w-]/gu, "-");
  const open = foundry.applications.instances.get(key);
  return open ? open.render({ force: true }) : new BoardWindow(place, id).render({ force: true });
}
