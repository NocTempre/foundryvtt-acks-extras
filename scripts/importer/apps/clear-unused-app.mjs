/* global foundry, game, ui, fromUuid, Hooks */
/**
 * The Clear Unused window: what `clearUnused` lists as removable and as kept,
 * grouped by type, with each kept row's reasons, and the one write that removes
 * the list. It holds the Judge's hand-kept uuids and the last plan, nothing
 * else. Every change of the list (Keep, Let go, Scan again) is a fresh dry run,
 * since what a document names moves with what stays, though the spare copies are
 * read again only after a change (`clear-sheets.mjs`). A dry run can take
 * seconds, so the window opens in its working state and disables its controls
 * until the run answers. Remove runs the plan again and
 * passes the uuids shown as `only`, so only a document in both the new plan and
 * the list goes. A seat that is not the active Judge's lists and cannot remove.
 * One window per seat.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { isActiveGMSeat, makeLoc } from "../../lib/util.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** The types a list is grouped by, in the order its groups show. */
const TYPE_ORDER = Object.freeze(["Scene", "Actor", "Item", "JournalEntry", "RollTable"]);

const TEXT_PREFIX = `${LANG_PREFIX}.clear`;
const loc = makeLoc(TEXT_PREFIX);

let instance = null;

/**
 * The words of one reason of staying, `{code, ...data}` as `clearUnused` reports it.
 * @returns {{text: string, tip: string, handKept: boolean}}
 */
export function reasonText(reason) {
  const code = reason?.code ?? "";
  const data = { name: reason?.name ?? "", n: reason?.n ?? 0 };
  const key = code === "explored" && reason.unread ? "exploredUnread" : code;
  let tip = "";
  if (code === "added") {
    tip = Object.entries(reason.counts ?? {})
      .map(([kind, n]) => `${game.i18n.has(`${LANG_PREFIX}.clear.kind.${kind}`) ? loc(`kind.${kind}`) : kind}: ${n}`)
      .join(", ");
  }
  return { text: loc(`reason.${key}`, data), tip, handKept: code === "handKept" };
}

/** The Clear Unused window. */
export class ClearUnusedApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "acks-extras-clear-unused",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-clear-unused", "acks-extras-flush", "acks-extras-win--board", "acks-extras-win--tall"],
    window: { title: `${LANG_PREFIX}.clear.title`, icon: "fa-solid fa-broom", resizable: true },
    actions: {
      openRow: ClearUnusedApp.#onOpenRow,
      keepRow: ClearUnusedApp.#onKeep,
      letGo: ClearUnusedApp.#onLetGo,
      scan: ClearUnusedApp.#onScan,
      cancel: ClearUnusedApp.#onCancel,
      remove: ClearUnusedApp.#onRemove,
    },
  };

  // The body is the scroller; the footer is its own part so Remove stays in reach.
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/importer/clear-unused.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/importer/clear-unused-footer.hbs` },
  };

  /** `clearUnused`, as the importer's api gives it. */
  #run;
  /** A book id's label. */
  #labelOf;
  /** The last plan, or null before the first answer. */
  #plan = null;
  /** The uuids the Judge asked to keep. */
  #keep = new Set();
  /** What the window is doing, as "scan" or "remove", or "". */
  #working = "scan";
  /** The text of a run that threw, or "". */
  #error = "";

  /** The `userConnected` hook's id while the window is open, or null. */
  #userHook = null;
  /** Called with the removed uuids after a Remove that took something out, or null. */
  #onRemoved;

  constructor({ run, labelOf = (id) => id, onRemoved = null, ...options } = {}) {
    super(options);
    this.#run = run;
    this.#labelOf = labelOf;
    this.#onRemoved = onRemoved;
  }

  /** @override */
  async _prepareContext() {
    const plan = this.#plan;
    const activeGM = game.users.activeGM;
    const isActive = isActiveGMSeat();
    const rowOf = (r) => ({
      uuid: r.uuid,
      name: r.name,
      book: this.#labelOf(r.book),
      keepLabel: loc("keepLabel", { name: r.name }),
      reasons: (r.reasons ?? []).map(reasonText),
    });
    const groups = TYPE_ORDER.map((type) => {
      const rows = (plan?.remove ?? []).filter((r) => r.type === type).map(rowOf);
      return { type, rows, heading: `${loc(`type.${type}`)} (${rows.length})` };
    }).filter((g) => g.rows.length);
    const kept = (plan?.keep ?? []).map((r) => {
      const row = rowOf(r);
      return { ...row, canLetGo: row.reasons.some((x) => x.handKept) };
    });
    const total = plan?.remove.length ?? 0;
    const counts = [
      ...groups.map((g) => loc("count", { what: loc(`type.${g.type}`), n: g.rows.length })),
      ...(plan?.folders.length ? [loc("count", { what: loc("type.Folder"), n: plan.folders.length })] : []),
    ];
    const working = this.#working;
    return {
      scanned: Boolean(plan),
      working: Boolean(working),
      workingText: loc(working === "remove" ? "removing" : "scanning"),
      error: this.#error,
      groups,
      kept,
      removeHeading: loc("removeHeading", { n: total }),
      keptHeading: loc("keptHeading", { n: kept.length }),
      countText: counts.join(", "),
      notActive: !isActive,
      notActiveText: loc("notActive", { user: activeGM?.name ?? "" }),
      noRemove: Boolean(working) || !total || !isActive,
      removeLabel: loc("removeButton", { n: total }),
    };
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // A seat joining or leaving moves the active Judge, which the footer's notice and Remove follow without a new scan.
    this.#userHook = Hooks.on("userConnected", () => {
      if (this.state >= ApplicationV2.RENDER_STATES.RENDERING) this.render({ parts: ["footer"] });
    });
    this.#scan({ redraw: false });
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    if (this.#userHook !== null) Hooks.off("userConnected", this.#userHook);
    this.#userHook = null;
    if (instance === this) instance = null;
  }

  /** Redraw both parts, if the window is rendering or rendered (a run that outlives its window draws nothing). */
  #draw() {
    return this.state >= ApplicationV2.RENDER_STATES.RENDERING ? this.render({ parts: ["body", "footer"] }) : null;
  }

  /**
   * The row buttons that can take focus when the pressed one is gone: those of
   * the same action in the same list, the ones after it first and then the ones
   * before it, nearest first.
   * @returns {{action: string, uuids: string[]}}
   */
  static #focusAfter(target) {
    const action = target.dataset.action;
    const list = target.closest("ul");
    const all = [...(list?.querySelectorAll(`[data-action="${action}"]`) ?? [])];
    const at = all.indexOf(target);
    const order = [...all.slice(at + 1), ...all.slice(0, Math.max(at, 0)).reverse()];
    return { action, uuids: order.map((el) => el.dataset.uuid) };
  }

  /** Put focus on the first of `focus.uuids` still drawn with its button, else on Scan again; a focus the user has since moved elsewhere in the page stays. */
  #restoreFocus(focus) {
    const root = this.element;
    if (!root) return;
    const active = root.ownerDocument.activeElement;
    if (active && active !== root.ownerDocument.body && !root.contains(active)) return;
    const buttons = [...root.querySelectorAll(`[data-action="${focus.action}"]`)];
    for (const uuid of focus.uuids) {
      const next = buttons.find((el) => el.dataset.uuid === uuid && !el.disabled);
      if (next) return next.focus({ preventScroll: true });
    }
    root.querySelector('[data-action="scan"]')?.focus({ preventScroll: true });
  }

  /**
   * One dry run with the hand-kept uuids, then the redraw. `redraw: false` is
   * the first render's own call, whose render already shows the working state.
   * `focus` is `#focusAfter`'s answer: the redraw replaces the pressed button,
   * so focus is put back on a neighbour once the run's list is drawn.
   */
  async #scan({ redraw = true, focus = null } = {}) {
    this.#working = "scan";
    this.#error = "";
    if (redraw) await this.#draw();
    try {
      const plan = await this.#run({ dryRun: true, keep: [...this.#keep] });
      this.#plan = plan;
      const live = new Set([...plan.remove, ...plan.keep].map((r) => r.uuid));
      for (const uuid of [...this.#keep]) if (!live.has(uuid)) this.#keep.delete(uuid);
    } catch (error) {
      console.error(`${MODULE_ID} | clear unused: the scan failed`, error);
      this.#error = loc("scanFailed", { error: error?.message ?? error });
    } finally {
      this.#working = "";
      await this.#draw();
      if (focus) this.#restoreFocus(focus);
    }
  }

  static async #onScan() {
    if (!this.#working) await this.#scan();
  }

  static async #onKeep(_event, target) {
    if (this.#working) return;
    const focus = ClearUnusedApp.#focusAfter(target);
    this.#keep.add(target.dataset.uuid);
    await this.#scan({ focus });
  }

  static async #onLetGo(_event, target) {
    if (this.#working) return;
    const focus = ClearUnusedApp.#focusAfter(target);
    this.#keep.delete(target.dataset.uuid);
    await this.#scan({ focus });
  }

  static async #onCancel() {
    await this.close();
  }

  /** Show a row's document: a map on the canvas, any other document's sheet. */
  static async #onOpenRow(_event, target) {
    const doc = await fromUuid(target.dataset.uuid).catch(() => null);
    if (!doc) return notifyGuidance("warn", `${MODULE_ID} | ${loc("gone")}`);
    if (doc.documentName === "Scene") return doc.view();
    return doc.sheet?.render(true);
  }

  /** Remove what is shown: the run recomputes the plan and takes the shown uuids that are still in it. */
  static async #onRemove() {
    if (this.#working || !this.#plan?.remove.length) return;
    this.#working = "remove";
    this.#error = "";
    await this.#draw();
    const shown = this.#plan.remove.map((r) => r.uuid);
    try {
      const result = await this.#run({ dryRun: false, keep: [...this.#keep], only: shown });
      if (result.reason) {
        notifyGuidance("warn", `${MODULE_ID} | ${loc(result.reason === "gmOnly" ? "gmOnly" : "notActiveGM")}`);
      } else {
        const refused = result.refused ?? [];
        const stayed = result.stayed ?? [];
        const removed = (result.removed ?? []).filter((uuid) => !uuid.startsWith("Folder."));
        if (removed.length) this.#onRemoved?.(removed);
        if (refused.length) console.warn(`${MODULE_ID} | clear unused: not removed`, refused);
        const text = [
          loc("removed", { n: removed.length }),
          ...(stayed.length ? [loc("stayed", { k: stayed.length })] : []),
          ...(refused.length ? [loc("refused", { r: refused.length })] : []),
        ].join(" ");
        notifyFault(refused.length ? "warn" : "info", `${MODULE_ID} | ${text}`);
      }
    } catch (error) {
      console.error(`${MODULE_ID} | clear unused: the removal failed`, error);
      notifyFault("error", `${MODULE_ID} | ${loc("removeFailed", { error: error?.message ?? error })}`);
    }
    await this.#scan();
  }
}

/**
 * Open the Clear Unused window, or raise the open one. A seat that is not a GM
 * gets a warning instead.
 * @param {{run: Function, labelOf?: Function, onRemoved?: Function}} options `run` is the importer's `clearUnused`; `labelOf` turns a book id into its label; `onRemoved` hears the removed uuids after a Remove that took something out
 * @returns {ClearUnusedApp|null}
 */
export function openClearUnused(options) {
  if (!game.user?.isGM) {
    notifyGuidance("warn", `${MODULE_ID} | ${loc("gmOnly")}`);
    return null;
  }
  // `instance` clears on close, so a window still rendering is reused rather than doubled.
  if (instance) {
    instance.bringToFront();
    return instance;
  }
  instance = new ClearUnusedApp(options);
  instance.render(true);
  return instance;
}
