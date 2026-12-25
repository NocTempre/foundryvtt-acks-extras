// @ts-check
/* global foundry, game */
/**
 * The Automations form: every switch of `automation-catalog.mjs`, grouped by
 * area, over a search field. A row draws the world setting it stands for, a tick
 * box or a list of choices, and a change is stored at once; nothing is kept
 * here. One window per world, however it was opened.
 */
import { MODULE_ID } from "../constants.mjs";
import { AUTOMATION_PREFIX } from "../automations.mjs";
import { FEATURE, OWN } from "../automation-catalog.mjs";
import { makeLoc } from "../util.mjs";
import { raiseOpenSibling } from "../open-window.mjs";

/** @typedef {{name: string, hint?: string, default?: unknown, choices?: Record<string, string>, requiresReload?: boolean}} Setting */
/** @typedef {{settings: Map<string, Setting>, get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>}} Store */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(AUTOMATION_PREFIX);
const store = () => /** @type {Store} */ (/** @type {unknown} */ (game.settings));

/** The rows of the form by area, an area's own switches first. */
const AREAS = Object.keys(FEATURE).map((area) => ({ area, keys: [.../** @type {Record<string, readonly string[]>} */ (OWN)[area] ?? [], .../** @type {Record<string, readonly string[]>} */ (FEATURE)[area] ?? []] }));

/**
 * One switch as the template draws it; null for a setting its feature did not register.
 * @param {string} key
 */
function rowOf(key) {
  const setting = store().settings.get(`${MODULE_ID}.${key}`);
  if (!setting) return null;
  const value = store().get(MODULE_ID, key);
  const choices = setting.choices && Object.entries(setting.choices).map(([id, label]) => ({ id, label: game.i18n.localize(label), selected: id === value }));
  return { key, name: game.i18n.localize(setting.name), hint: game.i18n.localize(setting.hint ?? ""), choices, on: value === true };
}

/** The Automations form, as the settings menu opens it. */
export class AutomationsMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-automations",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-automations", "acks-extras-flush", "acks-extras-win--form", "acks-extras-win--tall"],
    window: { title: `${AUTOMATION_PREFIX}.title`, icon: "fa-solid fa-toggle-on", resizable: true },
  };

  /** @override */
  static PARTS = {
    find: { template: `modules/${MODULE_ID}/templates/lib/automations-find.hbs` },
    list: { template: `modules/${MODULE_ID}/templates/lib/automations.hbs`, scrollable: [""] },
  };

  #search = new foundry.applications.ux.SearchFilter({
    inputSelector: "[data-find]",
    contentSelector: "[data-automations]",
    callback: (_event, _query, rgx, content) => {
      if (content) AutomationsMenu.#filter(rgx, content);
    },
  });

  /**
   * @override
   * @param {boolean | object} [options]
   * @param {object} [_options]
   * @returns {Promise<this>}
   */
  async render(options, _options) {
    if (raiseOpenSibling(/** @type {foundry.applications.api.ApplicationV2.Any} */ (/** @type {unknown} */ (this)))) return this;
    return super.render(typeof options === "boolean" ? { ..._options, force: options } : options);
  }

  /**
   * @override
   * @returns {Promise<Record<string, unknown> & foundry.applications.api.ApplicationV2.RenderContext>}
   */
  _prepareContext() {
    const groups = AREAS.map(({ area, keys }) => ({ area, label: loc(`area.${area}`), rows: keys.map(rowOf).filter((row) => row !== null) }));
    return Promise.resolve({ groups });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("change", (event) => {
      const input = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (event.target);
      const key = input?.dataset["automation"];
      if (input && key) void AutomationsMenu.#store(key, input.matches("select") ? input.value : /** @type {HTMLInputElement} */ (input).checked);
    });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#search.bind(this.element);
  }

  /**
   * Store one switch, and offer the reload a setting read once at the start needs.
   * @param {string} key
   * @param {string | boolean} value
   */
  static async #store(key, value) {
    await store().set(MODULE_ID, key, value);
    if (store().settings.get(`${MODULE_ID}.${key}`)?.requiresReload) await foundry.applications.settings.SettingsConfig.reloadConfirm({ world: true });
  }

  /**
   * Show the rows whose name or hint holds the words, and the areas that still have one.
   * @param {RegExp} rgx
   * @param {HTMLElement} content
   */
  static #filter(rgx, content) {
    const clean = foundry.applications.ux.SearchFilter.cleanQuery;
    for (const group of content.querySelectorAll("section")) {
      const rows = [...group.querySelectorAll("li")];
      for (const row of rows) row.hidden = !rgx.test(clean(row.dataset["words"] ?? ""));
      group.hidden = rows.every((row) => row.hidden);
    }
    const nothing = content.querySelector("[data-nothing]");
    nothing?.toggleAttribute("hidden", [...content.querySelectorAll("section")].some((group) => !group.hidden));
  }
}
