// @ts-check
/* global foundry, game */
/**
 * The Style window: which style the world draws, in a socket over the others on
 * offer, and every value of the one open here. A change is drawn at once on this
 * seat alone and kept on Save, in the style's own table or, for a shipped look,
 * in a new one. The draft holds the values changed here and nothing else, so what
 * another GM changes meanwhile comes in beside it. One window per world: the
 * settings menu opens it on the style in use, a style's table on itself.
 */
import { BUCKET_TEMPLATE } from "../bucket.mjs";
import { DIALOG_CLASSES } from "../ask.mjs";
import { MODULE_ID } from "../constants.mjs";
import { bindSockets, socketView } from "../document-socket.mjs";
import { notifyFault, notifyGuidance } from "../notify.mjs";
import { openSingleton, openWindowOf, raiseOpenSibling } from "../open-window.mjs";
import { STYLE_PREFIX, drawWorlds, isIcon, isStyle, ownLook, previewStyle, saveStyle, seenAs, styleOf, stylesOffered, useStyle, valuesOf, worldStyleKey } from "../style.mjs";
import { STYLE_ROWS, VALUE_PAGES } from "../style-catalog.mjs";
import { SHIPPED, VALUES, WORDS_FLOOR, fitting, hardToRead, papersOf, rangeOf, withDraft } from "../style-logic.mjs";
import { keyboardTabs } from "../tab-keys.mjs";
import { makeLoc } from "../util.mjs";

/** @typedef {import("../style.mjs").Style} Style */
/** @typedef {import("../style-catalog.mjs").StyleRow} StyleRow */
/** @typedef {import("../document-socket.mjs").Linked} Linked */
/** @typedef {{changes: import("../style-logic.mjs").Changes, now: Map<string, string>}} Drawn */
/** @typedef {(this: StyleApp, event: Event, target: HTMLElement) => void | Promise<void>} Press */

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;
const loc = makeLoc(STYLE_PREFIX);
const TEMPLATES = `modules/${MODULE_ID}/templates/lib`;
const SOCKET = "styleInUse";

/** @type {(style: Style) => string} What a socket and a drag call a style: its table's uuid, or a shipped look's key. */
const refOf = ({ key, table }) => table?.uuid ?? key;
/** @type {(ref: string) => string} */
const keyOf = (ref) => ref.split(".").at(-1) ?? "";

/** The parts a sample shows: buttons by what they do, tags by what they mean. */
const SAMPLE_BUTTONS = Object.freeze([{ id: "main", look: "" }, { id: "other", look: "acks-btn--secondary" }, { id: "on", look: "", on: true }, { id: "off", look: "", off: true }]);
const SAMPLE_TAGS = Object.freeze({ given: "acks-extras-bucket__chip is-gold", errata: "acks-extras-frame__chip is-errata", worked: "acks-extras-bucket__chip is-ok", careful: "acks-extras-bucket__chip is-warn", harm: "acks-extras-bucket__chip is-bad" });

/** The faces on offer, the look's own among them. */
const facesWith = (/** @type {string} */ now) => [...new Set([now, ...Object.keys(foundry.applications.settings.menus.FontConfig.getAvailableFontChoices())])].filter(Boolean).sort((a, b) => a.localeCompare(b));

/** The Style window. */
export class StyleApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-style-window",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-style", "acks-extras-flush", "acks-extras-win--wide", "acks-extras-win--tall", "acks-extras-least--wide", "acks-extras-least--letters"],
    window: { title: `${STYLE_PREFIX}.title`, icon: "fa-solid fa-palette", resizable: true },
    actions: /** @type {never} */ (/** @type {Record<string, Press>} */ ({ putBack: StyleApp.#onPutBack, openStyle: StyleApp.#onOpen, pickStyle: StyleApp.#onPick, ok: StyleApp.#onSave })),
  };

  /** @override */
  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    use: { template: `${TEMPLATES}/style-use.hbs`, templates: [BUCKET_TEMPLATE] },
    ...Object.fromEntries(VALUE_PAGES.map((page) => [page, { template: `${TEMPLATES}/style-values.hbs` }])),
    footer: { template: `${TEMPLATES}/style-footer.hbs` },
  };

  /** @override */
  static TABS = { primary: { tabs: [
    { id: "use", icon: "fa-solid fa-palette" },
    { id: "controls", icon: "fa-solid fa-fill-drip" },
    { id: "meanings", icon: "fa-solid fa-tags" },
    { id: "kinds", icon: "fa-solid fa-gem" },
    { id: "shape", icon: "fa-solid fa-ruler-combined" },
    { id: "letters", icon: "fa-solid fa-font" },
  ], initial: "use", labelPrefix: `${STYLE_PREFIX}.tab` } };

  /** The key of the style open here. */
  #open = worldStyleKey();
  /** The key of the world's style when this was last drawn. */
  #world = this.#open;
  /** @type {Style | null} The style open here as last read, kept while something here is not saved: its table may go meanwhile. */
  #held = null;
  /** Whether a save is on its way. */
  #saving = false;
  /** Whether a press is under way, and whether the window is to be drawn once it is over. */
  #press = { down: false, owed: false };
  /** @type {import("../style-logic.mjs").Draft} */
  #draft = new Map();
  /** What finds the control the keyboard was last on. */
  #at = "";
  /** The name typed for it, "" while it keeps its own. */
  #name = "";
  /** @type {Drawn} */
  #drawn = { changes: new Map(), now: new Map() };

  /** @override */
  get title() {
    return loc("titleOf", { name: this.#style.name });
  }

  /**
   * The settings menu builds an instance of its own at each press, which hands off to the open one.
   * @override
   */
  _canRender(/** @type {never} */ options) {
    return raiseOpenSibling(/** @type {never} */ (/** @type {unknown} */ (this))) ? false : super._canRender(options);
  }

  /** The style open here. Where its table is gone it is still held while something here is not saved, and else gives way to the one in use. */
  get #style() {
    const style = styleOf(this.#open);
    if (style.key === this.#open) this.#held = style;
    else if (this.dirty && this.#held?.key === this.#open) return { ...this.#held, table: null };
    return style.key === this.#open ? style : styleOf(worldStyleKey());
  }

  /** With nothing unsaved the window goes where the world goes: to a style newly in use, and away from one that is gone. */
  #follow() {
    const world = worldStyleKey();
    if (!this.dirty && (this.#open === this.#world || styleOf(this.#open).key !== this.#open)) this.#open = world;
    this.#world = world;
  }

  /** Whether anything here is not kept yet. */
  get dirty() {
    return this.#draft.size > 0 || this.#name !== "";
  }

  /**
   * Go to a style, once what is not kept of the one open is let go.
   * @param {string} key
   */
  async show(key) {
    if (key === this.#open || !(await this.#letGo())) return;
    this.#open = key;
    await this.refresh(true);
  }

  /** Draw the window and, while something here is not kept or is not the style in use, this seat's preview. The control in use keeps the keyboard. */
  async refresh(force = false) {
    this.#follow();
    await this.render({ force, window: { title: this.title } });
    const drawn = /** @type {HTMLElement | null} */ (this.element);
    if (!this.#at || !drawn || drawn.ownerDocument.activeElement !== drawn.ownerDocument.body) return;
    /** @type {HTMLElement | null} */
    const control = drawn.querySelector(this.#at);
    control?.focus();
  }

  /** A window drawn again between a press and its release would lose the press, so it waits for that. */
  #refreshSoon() {
    if (this.#press.down) this.#press.owed = true;
    else void this.refresh();
  }

  /** @override */
  async _prepareContext(/** @type {never} */ options) {
    const style = this.#style;
    const changes = withDraft(style.changes, this.#draft);
    this.#drawn = { changes, now: valuesOf({ base: style.base, changes }) };
    const world = worldStyleKey();
    const offered = stylesOffered();
    const inUse = styleOf(world);
    return Object.assign(await super._prepareContext(options), {
      tabs: this._prepareTabs("primary"),
      socket: socketView({ key: SOCKET, legend: loc("inUse"), icon: "fa-palette", uuid: refOf(inUse), name: inUse.name, glyph: "fa-palette", caption: this.#caption(inUse), removable: false, listed: true }),
      offered: offered.filter(({ key }) => key !== inUse.key).map((one) => ({
        uuid: refOf(one), kind: "style", name: one.name, glyph: "fa-palette", caption: this.#caption(one), openAction: "openStyle", locked: true,
        fit: { key: one.key, changeable: true, label: loc("use"), aria: loc("useThis", { name: one.name }), tip: loc("useTip") }, fitAction: "pickStyle",
      })),
      samples: this.#samples(), name: this.#name || style.name, shipped: !style.table, ownLook: ownLook() !== "world",
      dirty: this.dirty && !this.#saving, says: `${loc(style.key === inUse.key ? "isInUse" : "notInUse")} ${loc(this.dirty ? `${this.#savesAs(style)}Saves` : "unchanged")}`,
    });
  }

  /** The real parts as each paper draws them, under what this seat previews. */
  #samples() {
    return (/** @type {const} */ (["light", "dark"])).map((paper) => ({
      paper, name: loc(`paper.${paper}`), ground: seenAs(this.#drawn.now.get(`${paper} --acks-paper`) ?? "", paper),
      buttons: SAMPLE_BUTTONS.map((one) => ({ ...one, name: loc(`row.${one.id}`) })),
      tags: Object.entries(SAMPLE_TAGS).map(([id, look]) => ({ look, name: loc(`row.${id}`), icon: this.#drawn.now.get(`both --acks-extras-${id}-icon`) })),
    }));
  }

  /** @type {(style: Style) => string} What a save does to a style. */
  #savesAs({ key, table }) {
    if (table) return "own";
    return Object.hasOwn(SHIPPED, key) ? "shipped" : "gone";
  }

  /** @type {(style: Style) => string} A shipped look, or how many values a GM's own changes of which, and how many of its rows say nothing here. */
  #caption({ table, base, changes, unread }) {
    if (!table) return loc("asShipped");
    return loc(unread > 0 ? "changesUnread" : "changes", { n: changes.size, base: loc(`shipped.${base}`), unread });
  }

  /**
   * @override
   * @param {string} partId
   * @param {Record<string, unknown>} context
   */
  async _preparePartContext(partId, context, /** @type {never} */ options) {
    const own = await super._preparePartContext(partId, /** @type {never} */ (context), options);
    const tab = /** @type {Record<string, unknown>} */ (context["tabs"])[partId];
    if (!VALUE_PAGES.includes(partId)) return Object.assign(own, { tab });
    const rows = STYLE_ROWS.filter(({ page }) => page === partId);
    const lines = rows.reduce((n, { parts }) => n + parts.length, 0);
    /** @type {object[][]} */
    const columns = [[], []];
    let at = 0;
    for (const row of rows) {
      columns[at + row.parts.length / 2 < lines / 2 ? 0 : 1]?.push(this.#rowView(row));
      at += row.parts.length;
    }
    return Object.assign(own, { tab, columns, papers: papersOf(rows[0]?.kind ?? "color").length > 1, value: loc(partId === "shape" ? "pixels" : "value") });
  }

  /** @param {StyleRow} row */
  #rowView({ id, kind, parts }) {
    const name = loc(`row.${id}`);
    return { name, lines: parts.map(([part, token]) => ({ part: loc(`part.${part}`), values: papersOf(kind).map((paper) => this.#valueView(`${paper} ${token}`, `${name}, ${loc(`part.${part}`)}`)) })) };
  }

  /**
   * One value's control.
   * @param {string} key
   * @param {string} says
   */
  #valueView(key, says) {
    const { kind, paper } = /** @type {import("../style-logic.mjs").Value} */ (VALUES.get(key));
    const value = this.#drawn.now.get(key) ?? "";
    const aria = paper === "both" ? says : loc("onPaper", { what: says, paper: loc(`paper.${paper}`) });
    /** @type {Record<string, string>} */
    const shown = { color: paper === "both" ? value : seenAs(value, paper), icon: value.replace(/^fa-/u, "") };
    const { least, most } = rangeOf(key);
    /** @type {Record<string, {id: string, label: string}[]>} */
    const choices = { font: facesWith(value).map((face) => ({ id: face, label: face })), caps: ["uppercase", "none"].map((id) => ({ id, label: loc(`caps.${id}`) })) };
    return {
      key, aria, changed: this.#drawn.changes.has(key), back: loc("putBack", { what: aria }), icon: kind === "icon" ? value : "", range: kind === "px" ? { least, most } : null,
      value: shown[kind] ?? value, type: /** @type {Record<string, string>} */ ({ color: "color", px: "number" })[kind] ?? "text",
      choices: choices[kind]?.map((one) => ({ ...one, selected: one.id === value })),
    };
  }

  /** @override */
  async _onFirstRender(/** @type {never} */ context, /** @type {never} */ options) {
    await super._onFirstRender(context, options);
    const root = this.element;
    root.addEventListener("input", (event) => {
      this.#onInput(event);
    });
    root.addEventListener("change", (event) => {
      this.#onChange(event);
    });
    root.addEventListener("focusin", (event) => {
      const { value, action } = /** @type {HTMLElement} */ (event.target).dataset;
      this.#at = value ? `:is(input, select)[data-value="${value}"]` : `[data-action="${action ?? ""}"]`;
    });
    root.addEventListener("pointerdown", () => {
      this.#press.down = true;
      for (const over of ["pointerup", "pointercancel"]) {
        root.ownerDocument.addEventListener(over, () => {
          // The click comes after the release, and is answered first.
          setTimeout(() => {
            const { owed } = this.#press;
            this.#press = { down: false, owed: false };
            if (owed) void this.refresh();
          });
        }, { once: true });
      }
    }, { capture: true });
    root.addEventListener("dragstart", (event) => {
      const row = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest("[data-uuid][draggable]"));
      if (row) event.dataTransfer?.setData("text/plain", JSON.stringify({ type: "RollTable", uuid: row.dataset["uuid"] }));
    });
    // A shipped look is no document, so its drop is answered here before the socket looks for one.
    root.addEventListener("drop", (event) => {
      const { uuid = "" } = /** @type {{uuid?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
      const zone = /** @type {Element} */ (event.target).closest(`[data-bucket="${SOCKET}"]`);
      if (!uuid || uuid.includes(".") || !zone) return;
      event.preventDefault();
      event.stopPropagation();
      void this.#use(uuid);
    }, { capture: true });
  }

  /** @override */
  async _onRender(/** @type {never} */ context, /** @type {never} */ options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    const style = this.#style;
    // Every render is a chance the style in use has moved, so what this seat draws is settled here: its own look, or the world's, until another style is opened or a value changed.
    previewStyle(this.#draft.size > 0 || style.key !== worldStyleKey() ? { base: style.base, changes: this.#drawn.changes } : null);
    // Foundry default's paper lets its window through, so a sample is given the ground each paper has there.
    for (const sample of /** @type {NodeListOf<HTMLElement>} */ (this.element.querySelectorAll("[data-ground]"))) {
      sample.style.background = sample.dataset["ground"] ?? "";
      const head = `${sample.dataset["paper"]} --acks-extras-table-head-fill`;
      sample.style.setProperty("--acks-extras-table-head-fill", this.#drawn.now.get(head) ?? "");
    }
    for (const row of this.element.querySelectorAll('[data-kind="style"]')) row.setAttribute("draggable", "true");
    bindSockets(this.element, { [SOCKET]: {
      takes: (/** @type {Linked} */ doc) => isStyle(/** @type {never} */ (doc)), refusal: loc("notAStyle"),
      write: (uuid) => this.#use(keyOf(uuid)),
      choices: () => stylesOffered().map((one) => ({ uuid: refOf(one), name: one.name, caption: this.#caption(one), glyph: "fa-palette" })),
    } });
    const name = this.element.querySelector(`[data-bucket="${SOCKET}"] .acks-extras-bucket__open`);
    name?.addEventListener("click", (event) => {
      // The table's own sheet is this window, which a name in it has only to turn.
      event.stopImmediatePropagation();
      void this.show(worldStyleKey());
    }, { capture: true });
  }

  /** @override */
  async close(options = {}) {
    // A value typed and not yet left is settled first, so it is asked about too.
    const drawn = /** @type {HTMLElement | null} */ (this.element);
    /** @type {HTMLElement | null | undefined} */
    const typing = drawn?.querySelector(":focus");
    typing?.blur();
    if (!(await this.#letGo())) return this;
    previewStyle(null);
    return super.close(options);
  }

  /** Whether what is not kept may go: asked where there is any. */
  async #letGo() {
    if (this.dirty) {
      const sure = await DialogV2.confirm({ classes: [...DIALOG_CLASSES, "acks-extras-scroll", "acks-extras-win--prompt"], window: { title: loc("discardTitle") }, content: `<p>${foundry.utils.escapeHTML(loc("discard", { name: this.#style.name }))}</p>` });
      if (!sure) return false;
    }
    this.#draft = new Map();
    this.#name = "";
    return true;
  }

  /** @param {string} key */
  async #use(key) {
    const inUse = key === worldStyleKey();
    if ((inUse && ownLook() === "world") || !(await this.#letGo())) return;
    this.#open = key;
    if (!inUse) await useStyle(key);
    await StyleApp.#showHere();
    await this.refresh();
  }

  /** Let this seat draw the style just put in use, and say so where that ends a look of its own. */
  static async #showHere() {
    if (await drawWorlds()) notifyGuidance("info", loc("drawsWorlds"));
  }

  /** @type {(target: EventTarget | null) => {key: string, value: string} | null} The value a control states, "" for one that does not fit. */
  static #stated(target) {
    const field = /** @type {HTMLInputElement} */ (target);
    const key = field.dataset["value"];
    if (!key) return null;
    const said = field.value.trim();
    return { key, value: fitting(key, VALUES.get(key)?.kind === "icon" ? `fa-${said.replace(/^fa-/u, "")}` : said) };
  }

  /** A color followed as it is picked: the page is redrawn, the window's controls are not. */
  #onInput(/** @type {Event} */ event) {
    const stated = StyleApp.#stated(event.target);
    // Save can be pressed as soon as something is typed: its press is what settles the value.
    const save = /** @type {HTMLButtonElement | null} */ (this.element.querySelector('footer [data-action="ok"]'));
    if (save && !this.#saving) save.disabled = false;
    if (!stated?.value || VALUES.get(stated.key)?.kind !== "color") return;
    this.#draft.set(stated.key, stated.value);
    previewStyle({ base: this.#style.base, changes: withDraft(this.#style.changes, this.#draft) });
  }

  /** A value settled, or the name. */
  #onChange(/** @type {Event} */ event) {
    if (/** @type {HTMLElement} */ (event.target).matches("[data-style-name]")) {
      const name = /** @type {HTMLInputElement} */ (event.target).value.trim();
      this.#name = name === this.#style.name ? "" : name;
    } else {
      const stated = StyleApp.#stated(event.target);
      if (!stated) return;
      const { key, value } = stated;
      if (!value || (VALUES.get(key)?.kind === "icon" && !isIcon(value))) notifyGuidance("warn", StyleApp.#refusal(key));
      else {
        this.#draft.set(key, value);
        this.#warnOf(key);
      }
    }
    this.#refreshSoon();
  }

  /** Why a value is refused: for a size, what it may be. */
  static #refusal(/** @type {string} */ key) {
    const { least, most } = rangeOf(key);
    return VALUES.get(key)?.kind === "px" ? loc("notASize", { least, most }) : loc("notAValue");
  }

  /** Say so where a color just picked leaves words too close to what is behind them. */
  #warnOf(/** @type {string} */ key) {
    const { paper, kind } = VALUES.get(key) ?? {};
    if (kind !== "color" || (paper !== "light" && paper !== "dark")) return;
    const { base, changes } = this.#style;
    const now = valuesOf({ base, changes: withDraft(changes, this.#draft) });
    const hard = hardToRead(key, (one) => seenAs(now.get(one) ?? "", paper));
    if (hard) notifyGuidance("warn", loc("hardToRead", { what: StyleApp.#nameOf(hard.key), paper: loc(`paper.${paper}`), ratio: hard.ratio.toFixed(1), least: WORDS_FLOOR }));
  }

  /** What a value is for, by its row and its part. */
  static #nameOf(/** @type {string} */ key) {
    const token = VALUES.get(key)?.token;
    const row = STYLE_ROWS.find(({ parts }) => parts.some(([, own]) => own === token));
    return `${loc(`row.${row?.id}`)}, ${loc(`part.${row?.parts.find(([, own]) => own === token)?.[0]}`)}`;
  }

  /** @type {Press} */
  static #onPutBack(_event, target) {
    const key = target.dataset["value"] ?? "";
    if (this.#style.changes.has(key)) this.#draft.set(key, null);
    else this.#draft.delete(key);
    void this.refresh();
  }

  /** @type {Press} */
  static #onOpen(_event, target) {
    return this.show(keyOf(target.dataset["uuid"] ?? ""));
  }

  /** @type {Press} */
  static #onPick(_event, target) {
    return this.#use(target.dataset["fit"] ?? "");
  }

  /** @type {Press} */
  static async #onSave(_event, target) {
    if (this.#saving || !this.dirty) return;
    this.#saving = true;
    /** @type {HTMLButtonElement} */ (target).disabled = true;
    const [sent, name] = [new Map(this.#draft), this.#name];
    try {
      const kept = await saveStyle(this.#style, sent, name);
      // What was changed while the save ran is still to be kept.
      for (const [key, value] of sent) {
        if (!this.#draft.has(key)) this.#draft.set(key, null);
        else if (this.#draft.get(key) === value) this.#draft.delete(key);
      }
      if (this.#name === name) this.#name = "";
      this.#open = kept;
      if (kept === worldStyleKey()) await StyleApp.#showHere();
    } catch (error) {
      notifyFault("error", error instanceof Error ? error.message : String(error));
    }
    this.#saving = false;
    await this.refresh();
  }
}

/** Open the Style window, on a style where one is named. A GM's alone, since what it keeps is the world's. */
export function openStyle(/** @type {string} */ key = worldStyleKey()) {
  if (!game.user.isGM) return null;
  const app = openSingleton(StyleApp, {}, (open) => {
    void open.show(key);
  });
  void app.show(key);
  return app;
}

/** Something the window shows moved: draw it again, its unsaved values standing. */
export function refreshStyle() {
  void openWindowOf(StyleApp)?.refresh();
}
