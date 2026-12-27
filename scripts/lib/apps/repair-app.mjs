// @ts-check
/* global foundry, game, fromUuid */

/**
 * The repair window: every registered check, grouped by feature, with what its
 * last scan found and what its last fix did. It writes nothing itself — "Fix
 * selected" hands the chosen findings to `fixRepairs`, which fixes them from a
 * fresh scan and rescans — and it holds no state a re-render can lose: the
 * scans, the outcomes and the picks live on the instance. One window per
 * world, however it was opened.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { makeLoc } from "../util.mjs";
import { openSingleton, raiseOpenSibling } from "../open-window.mjs";
import { failureText, fixRepairs, postRepairReport, repairChecks, scanRepairs } from "../repair.mjs";
import { notifyFault, notifyGuidance } from "../notify.mjs";

/** @typedef {import("../repair.mjs").ScanResult} ScanResult */
/** @typedef {Awaited<ReturnType<typeof fixRepairs>>} FixOutcome */
/** @typedef {import("../repair.mjs").Finding} Finding */
/** @typedef {import("../repair-logic.mjs").RepairCheck} RepairCheck */
/** @typedef {{only?: string[] | null, scan?: boolean}} RepairOptions What the window is opened with: the checks it shows, and whether it scans at once. */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {NonNullable<Parameters<RepairApp["render"]>[1]>} RenderArg The render options Foundry's `render` takes. */
/** @typedef {{name: string, text: string}} OutcomeLine one finding fixed or failed, as the template prints it */
/** @typedef {{id: string, label: string, hint: string, reportOnly: boolean, scanned: boolean, error: string | null, findings: Array<Finding & {pick: string, checked: boolean}>, anyFixable: boolean, outcome: {fixed: OutcomeLine[], failed: OutcomeLine[], counts: string} | null}} RepairRow one check as the template prints it */
/** @typedef {{label: string, checks: RepairRow[]}} RepairGroup */

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;
const loc = makeLoc(LANG_PREFIX);

/**
 * A pick names a finding across checks. Check ids hold no `|`, so the first one splits it.
 * @param {string} checkId
 * @param {string} key
 * @returns {string}
 */
const pickOf = (checkId, key) => `${checkId}|${key}`;

/**
 * The check id and the finding key a pick names.
 * @param {string} pick
 * @returns {[string, string]}
 */
const splitPick = (pick) => [pick.slice(0, pick.indexOf("|")), pick.slice(pick.indexOf("|") + 1)];

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Whether an event target is a checkbox input.
 * @param {EventTarget | null} node
 * @returns {node is HTMLInputElement}
 */
function isCheckbox(node) {
  const element = /** @type {Element | null} */ (node);
  return element?.nodeType === 1 && element.matches("input[type=checkbox]");
}

/**
 * What a thrown value says, as notification text.
 * @param {unknown} err
 * @returns {string}
 */
const messageOf = (err) => (err instanceof Error ? err.message : String(err));

/** The repair window. */
export class RepairApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-repair",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-repair", "acks-extras-flush", "acks-extras-win--board", "acks-extras-win--tall"],
    window: { title: `${LANG_PREFIX}.repair.title`, icon: "fa-solid fa-screwdriver-wrench", resizable: true },
    actions: {
      scanAll: RepairApp.#onScanAll,
      scanOne: RepairApp.#onScanOne,
      fixSelected: RepairApp.#onFixSelected,
      openSubject: RepairApp.#onOpenSubject,
    },
  };

  // The checks are the body's one scroller, so a re-render after a scan keeps its place;
  // the footer is a second part so the fix button never scrolls away.
  /** @override */
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/lib/repair.hbs`, scrollable: [".acks-extras-repair-list"] },
    footer: { template: `modules/${MODULE_ID}/templates/lib/repair-footer.hbs` },
  };

  /** @type {Map<string, ScanResult>} check id → its last scan `{findings, error}`. */
  #scans = new Map();
  /** @type {Map<string, FixOutcome>} check id → its last fix outcome. */
  #outcomes = new Map();
  /** @type {Set<string>} Picked findings, as `pickOf` spells them. */
  #picked = new Set();
  /** @type {string[] | null} The check ids this window shows, or null for all. */
  #only = null;
  #busy = false;
  /** Whether the first render scans what it shows (a launcher's opening). */
  #scanOnOpen = false;

  /** @param {NonNullable<ConstructorParameters<typeof foundry.applications.api.ApplicationV2>[0]> & RepairOptions} [options] */
  constructor(options = {}) {
    super(options);
    this.#only = Array.isArray(options.only) && options.only.length ? [...options.only] : null;
    this.#scanOnOpen = Boolean(options.scan);
  }

  /**
   * Limit the window to `only` (null for every check) and redraw it.
   * @param {string[] | null | undefined} only
   * @returns {Promise<this>}
   */
  showOnly(only) {
    this.#only = Array.isArray(only) && only.length ? [...only] : null;
    return this.render({ force: true });
  }

  /**
   * Scan `ids` (null: every check this window shows) as the Scan buttons do.
   * @param {string[] | null} [ids]
   * @returns {Promise<void>}
   */
  scan(ids = null) {
    return this.#scan(ids);
  }

  /**
   * One check's row of the window: its findings with their picks, and what its last fix did.
   * @param {RepairCheck} check
   * @param {Set<string>} live  Gains the pick of each fixable finding.
   * @returns {RepairRow}
   */
  #rowOf(check, live) {
    const scan = this.#scans.get(check.id) ?? null;
    const outcome = this.#outcomes.get(check.id) ?? null;
    const findings = (scan?.findings ?? []).map((f) => {
      const pick = pickOf(check.id, f.key);
      if (f.fixable) live.add(pick);
      return { ...f, pick, checked: this.#picked.has(pick) };
    });
    return {
      id: check.id,
      label: game.i18n.localize(check.label),
      hint: check.hint ? game.i18n.localize(check.hint) : "",
      reportOnly: !check.fix,
      scanned: Boolean(scan),
      error: scan?.error ?? null,
      findings,
      anyFixable: findings.some((f) => f.fixable),
      outcome: outcome && {

        fixed: outcome.fixed.map((f) => ({ name: f.name, text: f.summary || f.detail })),
        failed: outcome.failed.map((f) => ({ name: f.name, text: failureText(f) })),
        counts: loc("repair.report.counts", { fixed: outcome.fixed.length, failed: outcome.failed.length }),
      },
    };
  }

  /**
   * @override
   * @returns {Promise<RenderContext & {groups: RepairGroup[], busy: boolean, nonePicked: boolean, pickedLabel: string}>}
   */
  _prepareContext() {
    /** @type {Set<string>} */
    const live = new Set();
    /** @type {Map<string, RepairGroup>} */
    const groups = new Map();
    for (const check of repairChecks({ only: this.#only })) {
      const row = this.#rowOf(check, live);
      const group = groups.get(check.feature) ?? { label: loc(`repair.feature.${check.feature}`), checks: [] };
      group.checks.push(row);
      groups.set(check.feature, group);
    }
    // A pick outlives its finding once a rescan stops reporting it.
    for (const pick of [...this.#picked]) if (!live.has(pick)) this.#picked.delete(pick);
    return Promise.resolve({
      groups: [...groups.values()],
      busy: this.#busy,
      nonePicked: !this.#picked.size || this.#busy,
      pickedLabel: loc("repair.picked", { count: this.#picked.size }),
    });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("change", (event) => {
      this.#onPick(event);
    });
    if (this.#scanOnOpen) {
      this.#scanOnOpen = false;
      void this.#scan(null);
    }
  }

  /**
   * A checkbox changed: one finding, or every fixable finding of a check.
   * @param {Event} event
   */
  #onPick(event) {
    const box = event.target;
    if (!isCheckbox(box)) return;
    const { pick, pickAll } = box.dataset;
    if (pick) {
      if (box.checked) this.#picked.add(pick);
      else this.#picked.delete(pick);
    } else if (pickAll) {
      for (const row of this.element.querySelectorAll(`[data-check="${pickAll}"] input[data-pick]`)) {
        if (!isCheckbox(row)) continue;
        row.checked = box.checked;
        const { pick: rowPick } = row.dataset;
        if (!rowPick) continue;
        if (box.checked) this.#picked.add(rowPick);
        else this.#picked.delete(rowPick);
      }
    } else {
      return;
    }
    void this.render({ parts: ["footer"] });
  }

  /**
   * Scan `ids` (null: every check this window shows), then redraw.
   * @param {string[] | null} ids
   * @returns {Promise<void>}
   */
  async #scan(ids) {
    if (this.#busy) return;
    this.#busy = true;
    await this.render({ parts: ["footer"] });
    try {
      for (const result of await scanRepairs({ only: ids ?? this.#only })) {
        this.#scans.set(result.id, result);
        this.#outcomes.delete(result.id);
      }
    } catch (error) {
      notifyFault("error", messageOf(error));
    } finally {
      this.#busy = false;
      void this.render();
    }
  }

  /** @this {RepairApp} */
  static async #onScanAll() {
    await this.#scan(null);
  }

  /**
   * @this {RepairApp}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   */
  static async #onScanOne(_event, target) {
    const { check } = target.dataset;
    if (check) await this.#scan([check]);
  }

  /**
   * What a check's list holds after a fix: the rescan, with the findings it was not asked about where it read the chosen ones alone.
   * @param {string} id
   * @param {string[]} keys the findings chosen
   * @param {ScanResult} rescan
   * @returns {ScanResult}
   */
  #withRest(id, keys, rescan) {
    if (!repairChecks({ only: id })[0]?.recheck) return rescan;
    const rest = (this.#scans.get(id)?.findings ?? []).filter((f) => !keys.includes(f.key));
    return { ...rescan, findings: [...rescan.findings, ...rest] };
  }

  /** @this {RepairApp} */
  static async #onFixSelected() {
    if (this.#busy || !this.#picked.size) return;
    /** @type {Map<string, string[]>} */
    const byCheck = new Map();
    for (const pick of this.#picked) {
      const [id, key] = splitPick(pick);
      byCheck.set(id, [...(byCheck.get(id) ?? []), key]);
    }
    const count = this.#picked.size;
    const confirmed = await DialogV2.confirm({
      window: { title: loc("repair.confirmTitle") },
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      content: `<p>${foundry.utils.escapeHTML(loc("repair.confirm", { count }))}</p>`,
    });
    if (!confirmed) return;
    this.#busy = true;
    await this.render({ parts: ["footer"] });
    /** @type {FixOutcome[]} */
    const outcomes = [];
    try {
      for (const [id, keys] of byCheck) {
        const outcome = await fixRepairs(id, keys, { report: false });
        this.#outcomes.set(id, outcome);
        this.#scans.set(id, this.#withRest(id, keys, outcome.rescan));
        outcomes.push(outcome);
      }
      if (outcomes.some((o) => o.fixed.length || o.failed.length)) await postRepairReport(outcomes);
    } catch (error) {
      notifyFault("error", messageOf(error));
    } finally {
      this.#picked.clear();
      this.#busy = false;
      void this.render();
    }
  }

  /**
   * @this {RepairApp}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   */
  static async #onOpenSubject(_event, target) {
    const { uuid } = target.dataset;
    /** @type {{documentName?: string, sheet?: {render: (force: boolean) => unknown} | null} | null} */
    const doc = await fromUuid(uuid ?? "").catch(() => null);
    const sheet = doc?.sheet;
    if (!sheet) {
      notifyGuidance("warn", loc("repair.subjectGone"));
      return;
    }
    void sheet.render(true);
  }
}

/** The settings-menu entry: Foundry builds its own instance, which hands off to the open one. */
export class RepairMenu extends RepairApp {
  /**
   * @override
   * @param {boolean | RenderArg} [options]
   * @param {RenderArg} [_options]
   * @returns {Promise<this>}
   */
  async render(options, _options) {
    if (raiseOpenSibling(this)) return this;
    return super.render(typeof options === "boolean" ? { ..._options, force: options } : options);
  }
}

/**
 * Open the repair window, showing every check or only those in `only`, and
 * with `scan` scanning what it shows at once. GM only; a second call raises
 * the open window instead of making another.
 * @param {RepairOptions} [options]
 * @returns {RepairApp|null}
 */
export function openRepairTool({ only = null, scan = false } = {}) {
  if (!seatUser()?.isGM) {
    notifyGuidance("warn", loc("repair.gmOnly"));
    return null;
  }
  return openSingleton(RepairApp, { only, scan }, (open) => {
    void open.showOnly(only);
    if (scan) void open.scan(null);
  });
}
