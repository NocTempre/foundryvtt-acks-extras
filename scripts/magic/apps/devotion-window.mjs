// @ts-check
/* global foundry */
/**
 * The Congregation window of a divine caster (`devotion.mjs`): who worships,
 * the domain served, and the presses that gain, keep and spend divine power. A
 * field writes the caster's record as it changes, and every window open for the
 * caster draws again. One window serves one caster.
 */
import { WatchMixin } from "../../lib/watch-mixin.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { writeOnChange } from "../../lib/press-safe-change.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";
import { FLAG_FLOCK, FLAG_POWER, MODULE_ID } from "../constants.mjs";
import { DEVOTION_PREFIX, devotionView, pressDevotion, writeFlock } from "../devotion.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const loc = makeLoc(DEVOTION_PREFIX);

/** @typedef {{element: HTMLElement, options: object}} Drawn */
/** @typedef {HTMLInputElement | HTMLSelectElement} FlockBox */

/** The windows open now, by the caster's uuid. */
const openWindows = /** @type {Map<string, DevotionWindow>} */ (new Map());

/** The window's press, plain or with dice, by the name its button carries; a right click reaches it too. */
const PRESS = /** @type {{handler: (this: DevotionWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} */ (rollAction(function press(/** @type {Event} */ event, /** @type {HTMLElement} */ target) {
  return /** @type {DevotionWindow} */ (/** @type {unknown} */ (this)).press(event, target);
}));

/** The Congregation window. */
class DevotionWindow extends WatchMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  /** @type {Actor.Stored} */
  #actor;

  /** @type {FlockBox | null} The field changed and not yet written. */
  #typed = null;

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
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-frame-vars", "acks-extras-sacrifice", "acks-extras-flush", "acks-extras-panes", "acks-extras-win--form", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-hands-praying", resizable: true },
    position: { height: /** @type {const} */ ("auto") },
    actions: { devote: PRESS, devoteRoll: PRESS },
  };

  /** @override */
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/magic/devotion.hbs`, scrollable: [""] } };

  /** @override */
  get title() {
    return loc("title", { name: this.#actor.name });
  }

  /** @override */
  async _prepareContext() {
    return { ...(await devotionView(this.#actor)), headed: { name: this.title, img: this.#actor.img }, owns: this.#actor.isOwner };
  }

  /**
   * The caster's record and power, whichever seat wrote them.
   * @override
   * @returns {import("../../lib/watch-mixin.mjs").WatchEntry[]}
   */
  _watchList() {
    const mine = (/** @type {Actor.Stored} */ actor, /** @type {{flags?: Record<string, object>}} */ changes) => {
      const flags = changes.flags?.[MODULE_ID] ?? {};
      return actor.uuid === this.#actor.uuid && (FLAG_FLOCK in flags || FLAG_POWER in flags);
    };
    return [["updateActor", /** @type {import("../../lib/watch-mixin.mjs").WatchTest} */ (/** @type {unknown} */ (mine))]];
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(/** @type {never} */ (context), /** @type {never} */ (options));
    this.element.addEventListener("input", (event) => {
      const box = /** @type {FlockBox} */ (event.target);
      if (box.matches("[data-flock]")) this.#typed = box;
    });
    // Held while a button is pressed, so the press lands on the button it was aimed at.
    writeOnChange(this.element, () => {
      this.#keepTyped().catch(console.error);
    });
  }

  /** Write the field changed last, once: a press that has written it leaves nothing for the held change. */
  async #keepTyped() {
    const box = this.#typed;
    this.#typed = null;
    if (box) await writeFlock(this.#actor, changeOf(box));
  }

  /**
   * @override
   * @param {object} options
   */
  async _onClose(options) {
    await super._onClose(/** @type {never} */ (options));
    openWindows.delete(this.#actor.uuid);
  }

  /**
   * A press: what is being typed is kept first, and the figure beside the button goes with it.
   * @param {Event} event
   * @param {HTMLElement} target
   */
  async press(event, target) {
    const { devote = "" } = target.dataset;
    const beside = /** @type {HTMLInputElement | null} */ (this.element.querySelector(`[data-typed="${devote}"]`));
    const figure = numOrNull(beside?.value ?? "");
    await this.#keepTyped();
    await pressDevotion(this.#actor, devote, figure, event);
  }
}

/**
 * One field's change as the record keeps it.
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @returns {Partial<import("../devotion.mjs").Flock>}
 */
function changeOf(box) {
  const { flock: key = "" } = box.dataset;
  if ("checked" in box && box.type === "checkbox") return { [key]: box.checked };
  if (box.type !== "number") return { [key]: box.value };
  return { [key]: numOrNull(box.value) ?? (key === "count" ? 0 : null) };
}

/**
 * Open the window for a caster, or bring the one already open to the front.
 * @param {Actor.Stored} actor
 */
export async function openDevotion(actor) {
  const window = openWindows.get(actor.uuid) ?? new DevotionWindow(actor, { id: `acks-extras-devotion-${actor.id}` });
  openWindows.set(actor.uuid, window);
  await window.render({ force: true });
}
