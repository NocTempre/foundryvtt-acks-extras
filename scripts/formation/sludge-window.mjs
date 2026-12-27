// @ts-check
/* global foundry, game */
/**
 * The sludge window, the Judge's: who the fumes have got to, who may sicken and
 * who has, and the figures it goes by. It opens as somebody owes a save and
 * from the party's Judge tab, and draws again as the people it lists change.
 */
import { MODULE_ID } from "./constants.mjs";
import { automationOn } from "../lib/automations.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { SECONDS_PER_HOUR } from "../lib/time-unit.mjs";
import { getFormation, getPartyToken } from "./formation-model.mjs";
import { isParty } from "./party-record.mjs";
import { SLUDGE_FIGURES, breathSpan } from "./sludge-logic.mjs";
import { SLUDGE_PREFIX, sludgeCite, sludgeFigures, sludgeLoaded, sludgeUnder } from "./sludge-place.mjs";
import { breathers, clearHead, cure, onSludgeCalls, owe, owedIn, passTurn, settleSickness, sicken, sludgeEffect, sludgeState, throwSaves, toggleCloth } from "./sludge.mjs";

/** @typedef {import("./sludge-logic.mjs").SludgeSave} SludgeSave */
/** @typedef {import("./sludge-logic.mjs").Figures} Figures */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {{handler: (this: SludgeWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(SLUDGE_PREFIX);
const FOLDER = `modules/${MODULE_ID}/templates/formation`;

/** The grid the picture, the tabs and their pages stand in. */
// no-scroll: a grid inside the window, whose tabs scroll at their own roots
const BODY = Object.freeze({ id: "body", classes: ["acks-extras-sludge-body"] });

/**
 * What a save last came to, as its row says it.
 * @param {import("./sludge-logic.mjs").Thrown | null | undefined} last
 */
const rolledText = (last) => (last ? loc("rolled", { rolled: last.rolled, target: last.target }) : "");

/**
 * One person as the fumes' tab draws them.
 * @param {Actor.Stored} actor
 * @param {Figures} figures
 */
function airRow(actor, figures) {
  const state = sludgeState(actor);
  const weak = sludgeEffect(actor, "air") !== null;
  const owes = state.owes.air > 0;
  const span = breathSpan(state, figures);
  const next = weak || owes || span === null ? "" : loc("air.next", { turns: Math.max(1, span - state.turns) });
  return { id: actor.id, name: actor.name, img: actor.img, cloth: state.cloth, weak, owes, count: state.owes.air > 1 ? state.owes.air : 0, note: [rolledText(state.last.air), next].filter(Boolean).join(". "), saved: !weak && !owes && state.last.air?.saved === true };
}

/**
 * One person as the sickness's tab draws them.
 * @param {Actor.Stored} actor
 */
function sickRow(actor) {
  const { sickness, owes, last } = sludgeState(actor);
  const row = { id: actor.id, name: actor.name, img: actor.img, fell: owes.fall > 0, days: owes.day, sick: sickness !== null, shows: sickness?.shown === true, ripe: false, note: "" };
  if (!sickness) return { ...row, note: rolledText(last.fall) };
  const hours = Math.ceil((sickness.showsAt - game.time.worldTime) / SECONDS_PER_HOUR);
  if (sickness.shown) return { ...row, note: loc("sick.since", { day: Math.max(1, Math.ceil((sickness.nextAt - sickness.showsAt) / SECONDS_PER_HOUR / game.time.calendar.days.hoursPerDay)) }) };
  return { ...row, ripe: hours <= 0, note: hours > 0 ? loc("sick.in", { hours }) : loc("sick.ripe") };
}

/** The window over one party. */
class SludgeWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-sludge", "acks-extras-win--board", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-droplet", title: `${SLUDGE_PREFIX}.title`, resizable: true },
    actions: {
      sludgeSave: /** @type {RollPress} */ (rollAction(SludgeWindow.#save)),
      sludgeSaveAll: /** @type {RollPress} */ (rollAction(SludgeWindow.#saveAll)),
      sludgeSwallow: /** @type {RollPress} */ (rollAction(SludgeWindow.#swallow)),
      sludgeTurn: SludgeWindow.#turn,
      sludgeCloth: SludgeWindow.#cloth,
      sludgeClear: SludgeWindow.#clear,
      sludgeFell: SludgeWindow.#fell,
      sludgeShow: SludgeWindow.#show,
      sludgeCure: SludgeWindow.#cure,
    },
  };

  /** @override */
  static PARTS = {
    scene: { template: `${FOLDER}/sludge-scene.hbs`, container: BODY },
    tabs: { template: "templates/generic/tab-navigation.hbs", container: BODY },
    air: { template: `${FOLDER}/sludge-air.hbs`, container: BODY, scrollable: [""] },
    sick: { template: `${FOLDER}/sludge-sick.hbs`, container: BODY, scrollable: [""] },
    figures: { template: `${FOLDER}/sludge-figures.hbs`, container: BODY, scrollable: [""] },
    foot: { template: `${FOLDER}/sludge-foot.hbs` },
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [{ id: "air", icon: "fa-solid fa-wind" }, { id: "sick", icon: "fa-solid fa-virus" }, { id: "figures", icon: "fa-solid fa-sliders" }],
      labelPrefix: `${SLUDGE_PREFIX}.tab`,
      initial: "air",
    },
  };

  /** @type {string} */
  #formationId;

  /** @param {string} formationId */
  constructor(formationId) {
    super({ id: `acks-extras-sludge-${formationId}` });
    this.#formationId = formationId;
  }

  /** The party this window is for, or null once it is gone. */
  get #formation() {
    /** @type {unknown} */
    const held = getFormation(this.#formationId);
    return isParty(held) ? held : null;
  }

  /** The sludge the party stands in. */
  get #place() {
    const formation = this.#formation;
    return formation ? sludgeUnder(getPartyToken(formation)) : null;
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const [context] = await Promise.all([super._prepareContext(options), sludgeLoaded()]);
    const place = this.#place;
    const figures = sludgeFigures(place);
    const people = breathers(this.#formation);
    return Object.assign(context, {
      picture: place?.system.picture ?? "",
      cite: sludgeCite(),
      placed: place !== null,
      slow: figures.runShare === null ? "" : loc("slow", { share: Math.round(figures.runShare * 100) }),
      air: people.map((actor) => airRow(actor, figures)),
      sick: people.map((actor) => sickRow(actor)),
      owed: owedIn(this.#formation).length,
      byHand: !automationOn("automateSludge") || place === null,
      figures: SLUDGE_FIGURES.map((key) => ({ key, label: loc(`FIELDS.${key}.label`), value: figures[key] ?? "" })),
      onset: figures.onset,
    });
  }

  /**
   * @override
   * @param {string} partId
   * @param {RenderContext} context
   * @param {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} options
   */
  async _preparePartContext(partId, context, options) {
    const part = await super._preparePartContext(partId, context, options);
    return Object.assign(part, { tab: /** @type {Record<string, object | undefined>} */ (this._prepareTabs("primary"))[partId] });
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (partId !== "figures") return;
    element.addEventListener("change", (event) => {
      const { name, value } = /** @type {HTMLInputElement} */ (event.target);
      const typed = name === "onset" ? value.trim() : numOrNull(value);
      this.#place?.update({ system: { [name]: typed } }).then(() => this.render()).catch(console.error);
    });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    for (const { apps } of breathers(this.#formation)) /** @type {Record<string, unknown>} */ (apps)[this.id] = this;
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    for (const { apps } of breathers(this.#formation)) Reflect.deleteProperty(apps, this.id);
  }

  /**
   * The person a control stands beside.
   * @param {HTMLElement} target
   */
  #personOf(target) {
    const id = /** @type {HTMLElement | null} */ (target.closest("[data-person]"))?.dataset["person"];
    return breathers(this.#formation).find((actor) => actor.id === id) ?? null;
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #save(event, target) {
    const actor = this.#personOf(target);
    if (actor) await throwSaves([{ actor, kind: /** @type {SludgeSave} */ (target.dataset["kind"]) }], event);
    await this.render();
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} event
   */
  static async #saveAll(event) {
    await throwSaves(owedIn(this.#formation), event);
    await this.render();
  }

  /**
   * Somebody swallowed the sludge: they sicken with no save. A right click, or a blank onset, asks for the hours.
   * @this {SludgeWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #swallow(event, target) {
    const actor = this.#personOf(target);
    if (!actor) return;
    const figures = sludgeFigures(this.#place);
    const hours = asksBoard(event) || !(await sicken(actor, figures, { eaten: true })) ? /** @type {number | null} */ (await askBoard({ title: loc("swallow"), content: fieldHtml({ name: "hours", label: loc("hours"), value: "" }), read: (/** @type {(name: string) => string | null} */ valueOf) => numOrNull(valueOf("hours")) })) : null;
    if (hours !== null && !(await sicken(actor, figures, { eaten: true, hours }))) notifyGuidance("warn", loc("noOnset"));
    await this.render();
  }

  /** @this {SludgeWindow} */
  static async #turn() {
    if (this.#formation) await passTurn(this.#formation, { byHand: true });
    await this.render();
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #cloth(_event, target) {
    const actor = this.#personOf(target);
    if (actor) await toggleCloth(actor);
    await this.render();
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #clear(_event, target) {
    const actor = this.#personOf(target);
    if (actor) await clearHead(actor);
    await this.render();
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #fell(_event, target) {
    const actor = this.#personOf(target);
    if (actor) await owe(actor, "fall");
    await this.render();
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #show(_event, target) {
    const actor = this.#personOf(target);
    if (actor) await settleSickness(actor, { owing: true, now: Math.max(game.time.worldTime, sludgeState(actor).sickness?.showsAt ?? 0) });
    await this.render();
  }

  /**
   * @this {SludgeWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #cure(_event, target) {
    const actor = this.#personOf(target);
    if (actor) await cure(actor);
    await this.render();
  }
}

/** @type {Map<string, SludgeWindow>} */
const open = new Map();

/**
 * Open a party's sludge window, or bring the open one to a tab.
 * @param {string} formationId
 * @param {string} [tab]
 */
function openSludge(formationId, tab = "air") {
  if (!game.user.isGM) return;
  const app = open.get(formationId) ?? new SludgeWindow(formationId);
  open.set(formationId, app);
  app.tabGroups["primary"] = tab;
  app.render({ force: true }).catch(console.error);
}

/**
 * Open the window of a party's record.
 * @param {unknown} formation
 */
export function openSludgeOf(formation) {
  if (isParty(formation)) openSludge(formation.id);
}

/** Open the window whenever somebody owes a save. Once, at `init`. */
export function installSludgeWindow() {
  onSludgeCalls(openSludge);
}
