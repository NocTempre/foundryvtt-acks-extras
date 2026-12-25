// @ts-check
/* global foundry, game, ui, canvas, Hooks */
/**
 * The hit-point window: one change — damage, healing or a value set outright
 * — applied to every ticked row, each row with its own multiplier and, where
 * the user types one, its own amount. A seat lists and writes the rows it owns,
 * a Judge's every row. It writes through `adjustHp` and keeps the values from
 * before the last change, so that change can be undone while the window is
 * open. One window per client; opening it again re-seeds its rows.
 */
import { MODULE_ID, LANG_PREFIX, STATUS_NONLETHAL } from "../constants.mjs";
import { makeLoc } from "../util.mjs";
import { openCoreWindow } from "../core-windows.mjs";
import { openSingleton } from "../open-window.mjs";
import { writeOnChange } from "../press-safe-change.mjs";
import { ACTOR_TYPE } from "../vocab.mjs";
import { HP_MODE, planHpChange } from "../hp-logic.mjs";
import {
  adjustHp,
  isFlatAmount,
  multiplierLabel,
  postHpReport,
  refreshTarget,
  resolveForSeat,
  restoreHp,
  rollAmounts,
} from "../hp.mjs";
import { conditionStacksOf } from "../status-effects.mjs";
import { temporaryOf } from "../temporary-hp.mjs";
import { notifyFault, notifyGuidance } from "../notify.mjs";

/** @typedef {import("../hp.mjs").HpTarget} HpTarget */
/** @typedef {import("../hp.mjs").HpSelection} HpSource What the window is opened on. */
/** @typedef {{include: boolean, multiplier: number, amount: string}} HpRow One row's settings. */
/** @typedef {import("../hp.mjs").HpResult} HpResult */
/** @typedef {{results: HpResult[], mode: string, visible: boolean}} HpChange The last change written. */
/** @typedef {NonNullable<ConstructorParameters<typeof foundry.applications.api.ApplicationV2>[0]> & {from?: HpSource | null}} HpOptions */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {{name: string, title?: string | undefined, icon?: string | undefined, button?: boolean | undefined, visible?: boolean | undefined, onChange?: ((...args: never[]) => unknown) | undefined}} HpTool A scene-control tool. */
/** @typedef {{tools?: Record<string, HpTool> | undefined}} ControlGroup A scene control and its tools. */
/** @typedef {HTMLInputElement | HTMLSelectElement} FormField */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(LANG_PREFIX);

/** The halving choice among a row's multipliers. */
const HALF = 0.5;

/** The multipliers a row offers: none, half, whole, double. */
const MULTIPLIERS = Object.freeze([0, HALF, 1, 2]);

/** @typedef {{tokens?: {controlled: Token.Implementation[]} | null | undefined, scene?: {tokens: Iterable<{isOwner: boolean}>} | null | undefined}} CanvasView The canvas as this window reads it: layers and scene are absent until it is drawn. */

/** @returns {CanvasView | undefined} the canvas, undefined before the game has one */
function liveCanvas() {
  return typeof canvas === "undefined" ? undefined : canvas;
}

/**
 * The canvas's selected tokens, when there is a canvas.
 * @returns {Token.Implementation[]}
 */
const selectedTokens = () => liveCanvas()?.tokens?.controlled ?? [];

/**
 * Whether an event target is a form field this window reads.
 * @param {EventTarget | null} node
 * @returns {node is FormField}
 */
function isField(node) {
  const element = /** @type {Element | null} */ (node);
  return element?.nodeType === 1 && element.matches("input, select");
}

/**
 * `refreshTarget` typed: the target as it stands now, hit points re-read.
 * @param {HpTarget} target
 * @returns {HpTarget}
 */
function refreshed(target) {
  /** @type {unknown} */
  const fresh = refreshTarget(target);
  return /** @type {HpTarget} */ (fresh);
}

/**
 * A row's hit points as the list prints them.
 * @param {HpTarget} target
 * @returns {string}
 */
function hpText({ hp }) {
  /** @type {{value: number, max?: number | null} | null} */
  const shown = hp;
  return shown ? `${shown.value} / ${shown.max ?? "—"}` : "—";
}

/**
 * Why a row cannot be adjusted, as words; blank for a row that can.
 * @param {HpTarget} target
 * @returns {string}
 */
function reasonText({ reason, hp }) {
  if (reason) return loc(`hp.reason.${reason}`);
  return hp ? "" : loc("hp.why.gone");
}

/**
 * What a thrown value says, as notification text.
 * @param {unknown} err
 * @returns {string}
 */
const messageOf = (err) => (err instanceof Error ? err.message : String(err));

/** The hit-point window. */
export class HpApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-hp",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-hp", "acks-extras-flush", "acks-extras-win--form", "acks-extras-win--low"],
    window: { title: `${LANG_PREFIX}.hp.title`, icon: "fa-solid fa-heart", resizable: true },
    actions: {
      apply: HpApp.#onApply,
      undo: HpApp.#onUndo,
      addSelected: HpApp.#onAddSelected,
      mortalWounds: HpApp.#onMortalWounds,
      openRow: HpApp.#onOpenRow,
    },
  };

  // The body is its own scroller so a re-render keeps its place; the footer
  // is a second part so Apply never scrolls away.
  /** @override */
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/lib/hp.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/lib/hp-footer.hbs` },
  };

  /** @type {HpTarget[]} */
  #targets = [];
  /** @type {Map<string, HpRow>} target key → its row's settings. */
  #rows = new Map();
  /** @type {string} */
  #mode = HP_MODE.damage;
  #amount = "";
  #perTarget = false;
  #floorAtZero = false;

  /** Whether the change is of nonlethal damage. */
  #nonlethal = false;

  /** Whether the change is of temporary hit points. */
  #temporary = false;
  #visible = false;
  /** @type {HpChange | null} The last change, for Undo and for the results list. */
  #last = null;
  #busy = false;

  /** @param {HpOptions} [options] */
  constructor(options = {}) {
    super(options);
    this.#seedRows(resolveForSeat(options.from ?? {}).targets);
  }

  /**
   * Replace the rows with the targets `from` names, keeping the change being set up.
   * @param {HpSource | null | undefined} from
   * @returns {Promise<this>}
   */
  seed(from) {
    this.#last = null;
    this.#targets = [];
    this.#rows.clear();
    this.#seedRows(resolveForSeat(from ?? {}).targets);
    return this.render({ force: true });
  }

  /**
   * Add targets as rows, each ticked when it can be adjusted.
   * @param {HpTarget[]} targets
   */
  #seedRows(targets) {
    for (const target of targets) {
      if (this.#rows.has(target.key)) continue;
      this.#targets.push(target);
      this.#rows.set(target.key, { include: !target.reason, multiplier: 1, amount: "" });
    }
  }

  /**
   * The amount a row takes: its own when typed, else the window's.
   * @param {HpRow} row
   * @returns {string}
   */
  #amountFor(row) {
    return row.amount.trim() || this.#amount.trim();
  }

  /**
   * @override
   * @returns {Promise<RenderContext & Record<string, unknown>>}
   */
  _prepareContext() {
    this.#targets = this.#targets.map(refreshed);
    const rows = this.#targets.map((target, index) => {
      const row = this.#rows.get(target.key) ?? { include: false, multiplier: 1, amount: "" };
      const amount = this.#amountFor(row);
      const carried = target.document ? conditionStacksOf(target.document, STATUS_NONLETHAL) : 0;
      const spare = temporaryOf(target.document);
      /** @type {ReturnType<typeof planHpChange>} */
      let plan = null;
      if (target.hp && isFlatAmount(amount)) {
        plan = planHpChange(target.hp, { mode: this.#mode, amount, multiplier: row.multiplier, floorAtZero: this.#floorAtZero, nonlethal: this.#nonlethal, recorded: carried, temporary: this.#temporary, spare });
      }
      const unavailable = Boolean(target.reason) || !target.hp;
      return {
        index,
        key: target.key,
        name: target.name,
        img: target.img,
        partyName: target.partyName,
        openable: Boolean(target.document),
        hp: hpText(target),
        carried: carried ? loc("hp.carried", { amount: carried }) : "",
        spare: spare ? loc("hp.spare", { amount: spare }) : "",
        reason: reasonText(target),
        unavailable,
        include: row.include && !unavailable,
        multipliers: MULTIPLIERS.map((m) => ({
          value: m,
          label: multiplierLabel(m) || "×1",
          selected: m === row.multiplier,
        })),
        amount: row.amount,
        after: plan ? plan.after : "?",
        carriedAfter: plan && plan.nonlethal !== carried ? loc("hp.carried", { amount: plan.nonlethal }) : "",
        spareAfter: plan && plan.spare !== spare ? loc("hp.spare", { amount: plan.spare }) : "",
        down: plan !== null && plan.after <= 0,
      };
    });
    const picked = rows.filter((r) => r.include).length;
    const results = (this.#last?.results ?? []).map((r) => {
      const actor = r.target.document;
      return {
        name: r.target.name,
        text: r.ok ? `${r.before} → ${r.after}` : loc(`hp.why.${r.why}`),
        failed: !r.ok,
        down: Boolean(r.crossedDown),
        key: r.target.key,
        mortalWounds: Boolean(r.crossedDown && actor?.type === ACTOR_TYPE.character),
      };
    });
    return Promise.resolve({
      modes: Object.values(HP_MODE).map((value) => ({
        value,
        label: loc(`hp.mode.${value}`),
        checked: value === this.#mode,
      })),
      amount: this.#amount,
      formula: Boolean(this.#amount.trim()) && !isFlatAmount(this.#amount),
      perTarget: this.#perTarget,
      floorAtZero: this.#floorAtZero,
      floorDisabled: this.#mode !== HP_MODE.damage,
      nonlethal: this.#nonlethal,
      temporary: this.#temporary,
      visible: this.#visible,
      rows,
      results,
      busy: this.#busy,
      ownedOnly: !game.user.isGM,
      pickedLabel: loc("hp.picked", { count: picked, total: rows.length }),
      cannotApply: this.#cannotApply(),
      cannotUndo: this.#busy || !this.#last?.results.some((r) => r.ok && (r.after !== r.before || (r.nonlethal ?? r.temporary))),
    });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // A figure is taken as it is typed and drawn after the press, so an amount typed and then Apply clicked applies it.
    for (const type of ["input", "change"]) {
      this.element.addEventListener(type, (event) => {
        this.#onChange(event);
      });
    }
    writeOnChange(this.element, () => {
      void this.render();
    });
  }

  /**
   * A control changed: the change being set up, or one row's settings.
   * @param {Event} event
   */
  #onChange(event) {
    const el = event.target;
    if (!isField(el)) return;
    const key = el.closest("[data-row]")?.getAttribute("data-row");
    const checked = "checked" in el && el.checked;
    if (key) this.#applyRowField(key, el, checked);
    else this.#applyWindowField(el, checked);
    const apply = /** @type {HTMLButtonElement | null} */ (this.element.querySelector('[data-action="apply"]'));
    if (apply) apply.disabled = this.#cannotApply();
  }

  /** Nothing to apply, or no one to apply it to. */
  #cannotApply() {
    return this.#busy || !this.#amount.trim() || !this.#picked().length;
  }

  /** The targets ticked that can take the change. */
  #picked() {
    return this.#targets.filter((t) => this.#rows.get(t.key)?.include && !t.reason && t.hp);
  }

  /**
   * One row's control changed.
   * @param {string} key the row's target key
   * @param {FormField} el
   * @param {boolean} checked
   * @returns {boolean} whether a row was changed
   */
  #applyRowField(key, el, checked) {
    const row = this.#rows.get(key);
    if (!row) return false;
    const { field } = el.dataset;
    if (field === "include") row.include = checked;
    else if (field === "multiplier") row.multiplier = Number(el.value);
    else if (field === "amount") row.amount = el.value;
    return true;
  }

  /**
   * One of the window's own controls changed.
   * @param {FormField} el
   * @param {boolean} checked
   * @returns {boolean} whether it is a control of the window's
   */
  #applyWindowField(el, checked) {
    switch (el.name) {
      case "mode":
        this.#mode = el.value;
        return true;
      case "amount":
        this.#amount = el.value;
        return true;
      case "perTarget":
        this.#perTarget = el.value === "each";
        return true;
      case "floorAtZero":
        this.#floorAtZero = checked;
        return true;
      case "nonlethal":
        this.#nonlethal = checked;
        return true;
      case "temporary":
        this.#temporary = checked;
        return true;
      case "visible":
        this.#visible = checked;
        return true;
      default:
        return false;
    }
  }

  /**
   * Roll what needs rolling, write every ticked row, and report.
   * @this {HpApp}
   */
  static async #onApply() {
    if (this.#busy) return;
    const picked = this.#picked();
    if (!picked.length || !this.#amount.trim()) return;
    this.#busy = true;
    await this.render({ parts: ["footer"] });
    try {
      // Rows with an amount of their own take it as typed; the rest share the
      // window's amount, rolled once or once each.
      const shared = picked.filter((t) => !this.#rows.get(t.key)?.amount.trim());
      /** @type {Awaited<ReturnType<typeof rollAmounts>>} */
      const rolled = shared.length
        ? await rollAmounts(this.#amount, shared.length, { perTarget: this.#perTarget })
        : { amounts: [], rolls: [], formula: null };
      /** @type {{target: HpTarget, amount: number, multiplier: number}[]} */
      const entries = [];
      for (const target of picked) {
        const row = this.#rows.get(target.key);
        if (!row) continue;
        const own = row.amount.trim();
        if (own && !isFlatAmount(own)) throw new Error(loc("hp.badRowAmount", { name: target.name }));
        const amount = own ? parseInt(own, 10) : (rolled.amounts[shared.indexOf(target)] ?? 0);
        entries.push({ target, amount, multiplier: row.multiplier });
      }
      const results = await adjustHp(entries, { mode: this.#mode, floorAtZero: this.#floorAtZero, nonlethal: this.#nonlethal, temporary: this.#temporary });
      this.#last = { results, mode: this.#mode, visible: this.#visible };
      await postHpReport(results, { mode: this.#mode, formula: rolled.formula, rolls: rolled.rolls, visible: this.#visible, alsoTo: [game.user.id] });
    } catch (error) {
      notifyFault("error", messageOf(error));
    } finally {
      this.#busy = false;
      void this.render();
    }
  }

  /**
   * Put back what the last change wrote, and say so where its report went.
   * @this {HpApp}
   */
  static async #onUndo() {
    if (this.#busy || !this.#last) return;
    this.#busy = true;
    await this.render({ parts: ["footer"] });
    try {
      const restored = await restoreHp(this.#last.results);
      await postHpReport(restored, { mode: HP_MODE.set, visible: this.#last.visible, undone: true, alsoTo: [game.user.id] });
      this.#last = null;
    } catch (error) {
      notifyFault("error", messageOf(error));
    } finally {
      this.#busy = false;
      void this.render();
    }
  }

  /**
   * Add the canvas's selected tokens as rows.
   * @this {HpApp}
   */
  static #onAddSelected() {
    const tokens = selectedTokens();
    if (!tokens.length) {
      ui.notifications.info(loc("hp.noneSelected"));
      return;
    }
    const { targets, refused } = resolveForSeat({ tokens });
    if (refused) {
      notifyGuidance("warn", loc("hp.noneOwned"));
      return;
    }
    this.#seedRows(targets);
    void this.render();
  }

  /**
   * Open core's Mortal Wounds window for a character the last change took to 0 or below.
   * @this {HpApp}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   */
  static #onMortalWounds(_event, target) {
    const result = this.#last?.results.find((r) => r.target.key === target.dataset["key"]);
    const actor = result && refreshed(result.target).document;
    if (!actor) {
      notifyGuidance("warn", loc("hp.why.gone"));
      return;
    }
    openCoreWindow("mortalWounds", actor);
  }

  /**
   * Open a row's sheet.
   * @this {HpApp}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   */
  static #onOpenRow(_event, target) {
    const row = this.#targets.find((t) => t.key === target.dataset["key"]);
    const doc = row && refreshed(row).document;
    if (!doc?.sheet) {
      notifyGuidance("warn", loc("hp.why.gone"));
      return;
    }

    void doc.sheet.render(true);
  }
}

/**
 * Open the hit-point window on the targets `from` names — tokens, actors and
 * party ids — or on the canvas's selected tokens when it names none. The window
 * lists the rows the seat owns, and a seat that owns none of what `from` names
 * is told so and gets no window; a second call re-seeds the open window.
 * @param {HpSource | null} [from]
 * @returns {HpApp|null}
 */
export function openHpTool(from = null) {
  const seed = from ?? { tokens: selectedTokens() };
  if (resolveForSeat(seed).refused) {
    notifyGuidance("warn", loc("hp.noneOwned"));
    return null;
  }
  return openSingleton(HpApp, { from: seed }, (open) => {
    void open.seed(seed);
  });
}

/**
 * Adds the hit-point button to the Tokens scene controls, for a GM and for a
 * seat that owns a token on this scene; it opens the window seeded with the
 * selection.
 */
export function installHpControl() {
  Hooks.on("getSceneControlButtons", addHpTool);
}

/**
 * The `getSceneControlButtons` handler: puts the hit-point tool on the Tokens control.
 * @param {Record<string, ControlGroup>} controls
 */
function addHpTool(controls) {
  const tools = controls["tokens"]?.tools;
  if (!tools) return;
  /** @type {HpTool} */
  const tool = {
    name: "acksHitPoints",
    title: game.i18n.localize(`${LANG_PREFIX}.hp.tool`),
    icon: "fa-solid fa-heart",
    button: true,
    visible: game.user.isGM || [...(liveCanvas()?.scene?.tokens ?? [])].some((token) => token.isOwner),
    // One handler only: v13+ calls BOTH `onChange` and `onClick` on a
    // `button: true` tool, so a second window opens over the first.
    onChange: () => openHpTool(),
  };
  // Core hands the controls, and each control's tools, over as objects keyed by name.
  tools[tool.name] = tool;
}
