// @ts-check
/* global game, foundry */
/**
 * The window a woken group is met in: whether one of them can think, what
 * speaks for the party, and the throw. The picks are this window's own and go
 * when it closes; the reasons and figures are the place's.
 */
import { MODULE_ID } from "../constants.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { bindSockets, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc, numOrNull } from "../../lib/util.mjs";
import { reactionRows, rollReaction, wordOf } from "../unrest/acts.mjs";
import { mindsOf, thinkersIn } from "../unrest/groups.mjs";
import { reasonsWorth } from "../unrest/logic.mjs";
import { UNREST_PREFIX, keptTable, rowsOf, storedUnrest, whoIn, writeUnrest } from "../unrest/store.mjs";
import { askReason, editArt, pressMeeting } from "./unrest-boards.mjs";

/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Waking} Waking */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {{handler: (this: MeetingWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(UNREST_PREFIX);
/** A figure's field: "result", the row, the column. */
const PARTS_OF_NAME = 3;
const FOLDER = `modules/${MODULE_ID}/templates`;

/**
 * Each result of the table of how they woke, with what it does to the reaction.
 * @param {Waking} waking
 */
const wakings = ({ uuid, results }) => [.../** @type {Partial<import("../unrest/store.mjs").TableLike> | null} */ (/** @type {unknown} */ (docOf(uuid)))?.results ?? []]
  .toSorted((a, b) => a.range[0] - b.range[0])
  .map((result) => ({ at: result.range[0], name: wordOf(result), shift: null, fights: false, ...results.find(({ at }) => at === result.range[0]) }));

/** The window over one meeting. */
class MeetingWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-unrest-meeting",
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-panes", "acks-extras-flush", "acks-extras-unrest", "acks-extras-win--sheet"],
    window: { icon: "fa-solid fa-comments", resizable: true },
    form: { handler: MeetingWindow.#onSubmit, submitOnChange: true, closeOnSubmit: false },
    actions: {
      canThink: MeetingWindow.#canThink,
      pickReason: MeetingWindow.#pickReason,
      addReason: MeetingWindow.#editReason,
      editReason: MeetingWindow.#editReason,
      onlyReaction: /** @type {RollPress} */ (rollAction(MeetingWindow.#onlyReaction)),
      rollMeeting: /** @type {RollPress} */ (rollAction(MeetingWindow.#rollMeeting)),
      editArt: MeetingWindow.#editArt,
    },
  };

  /** @override */
  static PARTS = { meeting: { template: `${FOLDER}/location/unrest-meet.hbs`, templates: [`${FOLDER}/lib/bucket.hbs`, `${FOLDER}/location/unrest-art.hbs`], scrollable: [""] } };

  /** @type {UnrestPlace} */
  #place;
  /** @type {string} */
  #who;
  /** @type {boolean} */
  #thinks;
  /** @type {Set<string>} */
  #picked = new Set();
  #other = 0;

  /**
   * @param {UnrestPlace} place
   * @param {{who: string, thinks: boolean}} met
   */
  constructor(place, { who, thinks }) {
    super();
    this.#place = place;
    this.#who = who;
    this.#thinks = thinks;
  }

  /** @override */
  get title() {
    return loc("justWoken", { who: this.#who });
  }

  /** What was picked here. */
  get #meeting() {
    return { who: this.#who, thinks: this.#thinks, picked: this.#picked, other: this.#other };
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { waking, pictures, cites } = storedUnrest(this.#place);
    const thinks = this.#thinks;
    const worth = reasonsWorth(waking, this.#meeting);
    return Object.assign(context, {
      thinks, art: pictures.meeting, cite: cites.meeting, other: this.#other, passAt: waking.passAt,
      table: socketView({ key: "waking", legend: loc("howTheyWoke"), icon: "fa-table-list", hint: loc("dropTable"), uuid: waking.uuid }),
      wakings: wakings(waking),
      worth: waking.cap === null ? signed(worth) : loc("worthOf", { worth: signed(worth), cap: waking.cap }),
      reasons: waking.reasons.map((reason) => ({ ...reason, worth: signed(reason.bonus), on: this.#picked.has(reason.id) && (thinks || !reason.talk), off: reason.talk && !thinks })),
    });
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    bindSockets(element, { waking: { takes: isRollTable, refusal: loc("dropTable"), write: (/** @type {string} */ uuid) => writeUnrest(this.#place, { waking: { uuid } }) } });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    /** @type {Record<string, unknown>} */ (this.#place.apps)[this.id] = this;
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    Reflect.deleteProperty(this.#place.apps, this.id);
  }

  /**
   * @this {MeetingWindow}
   * @param {Event | SubmitEvent} event
   * @param {HTMLFormElement} _form
   * @param {{object: Record<string, unknown>}} said
   */
  static async #onSubmit(event, _form, said) {
    const { object } = said;
    const { name = "" } = /** @type {{name?: string}} */ (/** @type {unknown} */ (event.target) ?? {});
    const typed = numOrNull(object[name]);
    if (name === "other") {
      this.#other = Math.round(typed ?? 0);
      await this.render();
    } else if (name === "passAt") await writeUnrest(this.#place, { waking: { passAt: typed } });
    else if (name.startsWith("result.")) {
      const [, at, key = ""] = name.split(".", PARTS_OF_NAME);
      const { waking } = storedUnrest(this.#place);
      const rows = wakings(waking).map(({ at: from, shift, fights }) => ({ at: from, shift, fights, ...(String(from) === at ? { [key]: key === "fights" ? Boolean(object[name]) : typed } : {}) }));
      await writeUnrest(this.#place, { waking: { results: rows } });
    }
  }

  /**
   * @this {MeetingWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #canThink(_event, target) {
    this.#thinks = target.dataset["thinks"] === "1";
    await this.render();
  }

  /**
   * @this {MeetingWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #pickReason(_event, target) {
    const { id = "" } = target.dataset;
    if (!this.#picked.delete(id)) this.#picked.add(id);
    await this.render();
  }

  /**
   * Add a reason, or change the one beside the pen; one left with no name goes.
   * @this {MeetingWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editReason(_event, target) {
    const held = storedUnrest(this.#place).waking.reasons.find(({ id }) => id === target.dataset["id"]);
    const said = await askReason(held);
    if (!said) return;
    const { reasons } = storedUnrest(this.#place).waking;
    const next = held ? reasons.map((one) => (one.id === held.id ? said : one)) : [...reasons, said];
    await writeUnrest(this.#place, { waking: { reasons: next.filter(({ name }) => name) } });
  }

  /**
   * @this {MeetingWindow}
   * @param {Event} event
   */
  static async #onlyReaction(event) {
    await rollReaction(reactionRows({ worth: reasonsWorth(storedUnrest(this.#place).waking, this.#meeting) }), event);
  }

  /**
   * @this {MeetingWindow}
   * @param {Event} event
   */
  static async #rollMeeting(event) {
    await pressMeeting(this.#place, this.#meeting, event);
  }

  /** @this {MeetingWindow} */
  static async #editArt() {
    await editArt(this.#place, "meeting");
  }
}

/**
 * Meet a lair's sleepers, or a group of the encounter table, in a window of its own.
 * @param {UnrestPlace} place
 * @param {{lair?: string, group?: string}} who
 */
export function openMeeting(place, { lair = "", group = "" }) {
  if (!game.user.isGM) return;
  if (!automationOn("automateWaking")) {
    rollReaction([], new Event("click"));
    return;
  }
  const { noise, waking } = storedUnrest(place);
  const walks = rowsOf(keptTable(place)).flatMap(({ groups }) => groups).find(({ id, lair: from }) => (group ? id === group : from === lair));
  const sleeps = noise.lairs.find(({ id }) => id === lair);
  if (!walks && !sleeps) {
    notifyGuidance("warn", loc("goneGroup"));
    return;
  }
  const who = walks?.text ?? (sleeps ? whoIn(sleeps) || sleeps.name : "");
  const minds = walks?.minds ?? (sleeps ? mindsOf(sleeps, waking.minds) : thinkersIn(who, waking.minds));
  void new MeetingWindow(place, { who, thinks: minds > 0 }).render({ force: true });
}
