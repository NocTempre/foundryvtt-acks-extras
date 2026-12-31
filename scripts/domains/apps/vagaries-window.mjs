// @ts-check
/* global foundry, game */
/**
 * The Vagaries window of a domain or an army, a Judge's: what is in force on it
 * and until when, each figure his to change, and for an army where it stands,
 * whom it faces and the artillery with it, which is what the vagaries of war
 * read (JJ 112-115), on a tab of its own. A field writes as it changes. One window serves one actor.
 */
import { MODULE_ID } from "../constants.mjs";
import { EFFECT_KEYS, WHERE } from "../vagary-logic.mjs";
import { VAGARY_PREFIX, recordOf, writeRecord } from "../vagary-throw.mjs";
import { pressWar, warThrowAt } from "../war-vagaries.mjs";
import { pressPeace } from "../peace.mjs";
import { pressVagary } from "../vagaries.mjs";
import { worldGroups } from "../../lib/group-logic.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import * as services from "../../lib/services.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc, numOrNull } from "../../lib/util.mjs";
import { WatchMixin } from "../../lib/watch-mixin.mjs";
import { dateLabel, dateOnOrAfter, parseDate, secondsPerDay, spanSeconds } from "../../lib/world-time.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const loc = makeLoc(VAGARY_PREFIX);

/** @typedef {import("../vagary-throw.mjs").VagaryRecord} VagaryRecord */
/** @typedef {HTMLInputElement | HTMLSelectElement} Box */

/** The windows open now, by the actor's uuid. */
const openWindows = /** @type {Map<string, VagariesWindow>} */ (new Map());

/** The type of an army's group, beside a domain's. */
const isArmy = (/** @type {Actor.Stored} */ actor) => /** @type {Actor.Stored[]} */ (worldGroups()).some(({ uuid }) => uuid === actor.uuid);

/** @type {(actor: Actor.Stored) => {uuid: string, name: string}[]} the pieces of artillery of the world this army has not listed */
function piecesFor(actor) {
  const listed = new Set(recordOf(actor).engines.map(({ uuid }) => uuid));
  return /** @type {{contents: Actor.Stored[]}} */ (/** @type {unknown} */ (game.actors)).contents
    .filter((one) => /** @type {{kind?: string}} */ (/** @type {unknown} */ (one.system)).kind === "engine" && !listed.has(one.uuid))
    .map(({ uuid, name }) => ({ uuid, name }));
}

/**
 * What the window draws of an army's campaign.
 * @param {Actor.Stored} actor
 */
function campaignView(actor) {
  const { where, since, foe, engines, modifier } = recordOf(actor);
  const next = warThrowAt(actor);
  return {
    places: WHERE.map((value) => ({ value, label: loc(`where.${value}`), selected: value === where })),
    away: where !== "garrison",
    since: since === null ? "" : dateLabel(since),
    next: next === null ? "" : loc("window.next", { when: dateLabel(next) }),
    modifier,
    foes: /** @type {Actor.Stored[]} */ (worldGroups()).filter(({ uuid }) => uuid !== actor.uuid).map(({ uuid, name }) => ({ uuid, name, selected: uuid === foe })),
    engines: engines.map(({ uuid, manned }) => ({ uuid, manned, name: docOf(uuid)?.name ?? "—" })),
    pieces: piecesFor(actor),
  };
}

/**
 * The vagaries on record, a row each with its figures; one whose time is up says so.
 * @param {Actor.Stored} actor
 */
const rowsFor = (actor) => recordOf(actor).rows.map(({ id, name, from, until, note, effects, then }) => ({
  id, name, note,
  until: until === null ? "" : dateLabel(until),
  begins: from > game.time.worldTime ? loc("window.begins", { when: dateLabel(from) }) : "",
  past: until !== null && until <= game.time.worldTime,
  leaves: then?.act === "drop" ? loc("window.leaves", { name: then.name, n: String(then.count) }) : "",
  effects: Object.entries(effects).map(([key, value]) => ({ key, value, label: loc(`figure.${key}`) })),
  more: EFFECT_KEYS.filter((key) => !(key in effects)).map((key) => ({ key, label: loc(`figure.${key}`) })),
}));

/** @type {(text: string, from: number) => number | null | undefined} a typed date: null for none, undefined for one that cannot be read */
function dateOf(text, from) {
  if (text.trim() === "") return null;
  const date = parseDate(text.trim());
  return (date && dateOnOrAfter(from, date)) ?? undefined;
}

/** The window. */
class VagariesWindow extends WatchMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  /** @type {Actor.Stored} */
  #actor;

  /**
   * @param {Actor.Stored} actor
   * @param {object} [options]
   */
  constructor(actor, options = {}) {
    super(options);
    this.#actor = actor;
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-frame-vars", "acks-extras-sacrifice", "acks-extras-flush", "acks-extras-panes"],
    window: { icon: "fa-solid fa-cloud-bolt", resizable: true },
    position: { height: /** @type {const} */ ("auto") },
    actions: {
      vagaryRoll: /** @type {never} */ (rollAction(/** @type {never} */ (VagariesWindow.#onRoll))),
      vagaryAdd: /** @type {never} */ (VagariesWindow.#onAdd),
      vagaryEnd: /** @type {never} */ (VagariesWindow.#onEnd),
      vagaryEngineOut: /** @type {never} */ (VagariesWindow.#onEngineOut),
    },
  };

  /** @override */
  static TABS = {
    primary: { tabs: [{ id: "campaign", icon: "fa-solid fa-flag" }, { id: "inForce", icon: "fa-solid fa-cloud-bolt" }], initial: "campaign", labelPrefix: `${VAGARY_PREFIX}.window` },
  };

  /** @override */
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/domains/vagaries-window.hbs`, templates: ["templates/generic/tab-navigation.hbs"], scrollable: [""] } };

  /** @override */
  get title() {
    return loc("window.title", { name: this.#actor.name });
  }

  /** @override */
  _prepareContext() {
    const actor = this.#actor;
    const army = isArmy(actor);
    return /** @type {never} */ (Promise.resolve({ headed: { name: this.title, img: actor.img }, army, tabs: army ? this._prepareTabs("primary") : null, campaign: army ? campaignView(actor) : null, rows: rowsFor(actor) }));
  }

  /**
   * @override
   * @returns {import("../../lib/watch-mixin.mjs").WatchEntry[]}
   */
  _watchList() {
    const mine = (/** @type {Actor.Stored} */ actor, /** @type {{flags?: Record<string, object>}} */ changes) => actor.uuid === this.#actor.uuid && "vagaries" in (changes.flags?.[MODULE_ID] ?? {});
    return [["updateActor", /** @type {import("../../lib/watch-mixin.mjs").WatchTest} */ (/** @type {unknown} */ (mine))]];
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(/** @type {never} */ (context), /** @type {never} */ (options));
    for (const box of /** @type {NodeListOf<Box>} */ (this.element.querySelectorAll("[data-field]"))) {
      box.addEventListener("change", () => {
        this.#write(box).catch(console.error);
      });
    }
  }

  /**
   * @override
   * @param {object} options
   */
  async _onClose(options) {
    await super._onClose(/** @type {never} */ (options));
    openWindows.delete(this.#actor.uuid);
  }

  /** Say a date could not be read and put back the one that stands. */
  async #badDate(/** @type {string} */ text) {
    notifyGuidance("warn", loc("refused.date", { text }));
    await this.render();
  }

  /**
   * Write one field's change.
   * @param {Box} box
   */
  async #write(box) {
    const { row, field = "" } = box.dataset;
    if (row) return this.#writeRow(row, field, box);
    const actor = this.#actor;
    const { value } = box;
    if (field === "since") {
      // The latest day of that date up to today: a campaign began in the year gone by.
      const at = dateOf(value, game.time.worldTime - (spanSeconds(1, "year") ?? 0) + secondsPerDay());
      return at === undefined ? this.#badDate(value) : writeRecord(actor, () => ({ since: at, thrownTo: null }));
    }
    if (field === "where") return writeRecord(actor, ({ since, thrownTo }) => ({ where: /** @type {import("../vagary-logic.mjs").Where} */ (value), ...(value === "garrison" ? { since: null, thrownTo: null } : { since: since ?? game.time.worldTime, thrownTo }) }));
    if (field === "modifier") return writeRecord(actor, () => ({ modifier: numOrNull(value) }));
    if (field === "foe") return writeRecord(actor, () => ({ foe: value }));
    if (field === "engine" && value) return writeRecord(actor, ({ engines }) => ({ engines: [...engines, { uuid: value, manned: true }] }));
    if (field === "manned") return writeRecord(actor, ({ engines }) => ({ engines: engines.map((one) => (one.uuid === box.dataset["uuid"] ? { ...one, manned: /** @type {HTMLInputElement} */ (box).checked } : one)) }));
    return undefined;
  }

  /**
   * Write one field of a vagary in force.
   * @param {string} id
   * @param {string} field
   * @param {Box} box
   */
  async #writeRow(id, field, { value, dataset }) {
    /** @type {(change: (row: import("../vagary-logic.mjs").Force) => Partial<import("../vagary-logic.mjs").Force>) => Promise<void>} */
    const write = (change) => writeRecord(this.#actor, ({ rows }) => ({ rows: rows.map((row) => (row.id === id ? { ...row, ...change(row) } : row)) }));
    if (field === "until") {
      const at = dateOf(value, game.time.worldTime);
      return at === undefined ? this.#badDate(value) : write(() => ({ until: at }));
    }
    if (field === "effect") return write(({ effects }) => ({ effects: { ...effects, [dataset["key"] ?? ""]: numOrNull(value) } }));
    if (field === "more") return value ? write(({ effects }) => ({ effects: { ...effects, [value]: null } })) : undefined;
    return write(() => ({ [field]: value }));
  }

  /** @this {VagariesWindow} */
  static async #onRoll(/** @type {Event} */ event, /** @type {HTMLElement} */ target) {
    const actor = this.#actor;
    const press = target.dataset["kind"] === "peace" ? pressPeace : pressVagary;
    await (isArmy(actor) ? pressWar(actor, event) : press(/** @type {never} */ (actor), event));
  }

  /**
   * A row by hand.
   * @this {VagariesWindow}
   */
  static async #onAdd() {
    await writeRecord(this.#actor, ({ rows }) => ({ rows: [...rows, { id: foundry.utils.randomID(), kind: "", does: "", name: loc("window.newName"), from: game.time.worldTime, until: null, note: "", effects: {}, then: null }] }));
  }

  /** @this {VagariesWindow} */
  static async #onEnd(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await writeRecord(this.#actor, ({ rows }) => ({ rows: rows.filter(({ id }) => id !== target.dataset["row"]) }));
  }

  /** @this {VagariesWindow} */
  static async #onEngineOut(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await writeRecord(this.#actor, ({ engines }) => ({ engines: engines.filter(({ uuid }) => uuid !== target.dataset["uuid"]) }));
  }
}

/**
 * Open the window for a domain or an army, or bring the one already open to the front.
 * @param {Actor.Stored} actor
 */
export async function openVagaries(actor) {
  const window = openWindows.get(actor.uuid) ?? new VagariesWindow(actor, { id: `acks-extras-vagaries-${actor.id}`, classes: ["acks-extras-scroll", `acks-extras-win--${isArmy(actor) ? "board" : "form"}`] });
  openWindows.set(actor.uuid, window);
  await window.render({ force: true });
}

/** Let the group sheet open the window. Called once, at init. */
export function installVagariesWindow() {
  services.register("army-vagaries", { open: openVagaries });
}
