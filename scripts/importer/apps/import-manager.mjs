/* global foundry, game, Hooks, ui */
/**
 * The import manager: one window for the importer's controls, in six tabs.
 * Books — every book this build reads, whether it is open on this seat, the
 * server shelf, and the controls that connect them; the first-run walkthrough
 * heads it. Files — the map files band (`raster-panel.mjs`) beside the web
 * posts the class variants are read from (`posts-panel.mjs`). Import — the chain, in its order, run whole or one step at a time,
 * and every open book repaired at once. Rebuild — a shelf, a book or
 * the rules tables, repaired. Adventures — each adventure book open
 * on this seat, and every book whose Adventure is on a shelf this seat opens,
 * with what the library holds of its Adventure, to repair or write, and each
 * map of it in the world or on the shelf, to take out. Tools — the entry
 * picker, the audit, the repair window, overhead token art from an installed
 * compendium (Apply per source, Restore), the world calendar an import
 * offers (`lib/world-calendar.mjs`: use it, or the world's own), Clear unused
 * (its own window) and Remove All Imports. The window
 * shows the import that stands (`import-run.mjs`) under its tabs, with Pause,
 * Stop here and Resume, on every tab a Judge has, and keeps every other import
 * control greyed until it ends. It holds nothing of its own: every tab reads the importer's api at render, and
 * every press hands off to a run that already exists and asks its own
 * questions. One window per seat, however it was opened.
 *
 * Books and Files are the tabs a seat that is not a GM sees, and Tools with the audit and
 * Refresh alone: connecting a book is a per-seat act and the audit only reads
 * the seat's own open books, while every other control writes the world.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { openClearUnused } from "./clear-unused-app.mjs";
import { postsContext, keptPictures, loadPostFiles, holdPastedPost, savePost, scanPosts } from "./posts-panel.mjs";
import { rastersContext, holdRasterFiles, stageRaster, scanRasters, removeRasters, openPlacement } from "./raster-panel.mjs";
import { sourceOfPost } from "../post-sources.mjs";
import { booksMissing } from "../importing/run-owed.mjs";
import { endSavedImport, resumeImport } from "../getting-started.mjs";
import { cookbookPostRows, data as cookbook } from "../importing/state.mjs";
import { regionOutputs } from "../scene-binding.mjs";
import { parseCite } from "../books.mjs";
import { useImportedCalendar, worldCalendarState } from "../../lib/world-calendar.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { runLost, runNotes, stepOutcomes } from "../progress.mjs";
import { onProgress, publishProgress } from "../../lib/progress.mjs";
import { savedImport } from "../../lib/saved-import.mjs";
import { asksBoard } from "../../lib/throw-dialog.mjs";
import { ImportStopped, pauseElsewhere, pauseRun, resumeLive, runStands, runView, stopLive, takeRan } from "../import-run.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** The runs the window hands off to, given once at ready (`installImportManager`). */
let host = null;
let instance = null;

/** A post's extraction map rows, from the shipped cookbook of the source it belongs to; what every press and the panel's states read. */
const mapOf = (slug) => {
  const source = sourceOfPost(slug);
  return source ? cookbookPostRows(source, slug) : [];
};

const loc = makeLoc(LANG_PREFIX);

const MS = 1000;
const MINUTE = 60;

/**
 * A run's length so far, as minutes and seconds.
 * @param {number} ms
 * @returns {string}
 */
const clock = (ms) => `${Math.floor(ms / MS / MINUTE)}:${String(Math.floor(ms / MS) % MINUTE).padStart(2, "0")}`;

/** The least time between two paints of the progress lines, in milliseconds: a fast loop steps far more often than a window need draw. */
const PAINT_EVERY = 100;

/**
 * A step's name with no ellipsis of its own.
 * @type {(key: string) => string}
 */
const stepName = (key) => loc(`gs.${key}`).replace(/\s*(?:…|\.{3})\s*$/u, "");

/**
 * How a step of the import went, as the step list shows it: on this seat, or as the import the world holds saved it.
 * @param {string} key
 * @param {ReturnType<typeof runView>} view
 * @param {ReturnType<typeof savedImport>} saved
 * @returns {{state: string, message: string}}
 */
function outcomeOf(key, view, saved) {
  if (saved && !view?.here) {
    if (key in saved.failed) return { state: "failed", message: saved.failed[key] ?? "" };
    if (saved.done.includes(key)) return { state: "done", message: "" };
  }
  const { state = "", message = "" } = stepOutcomes.get(key) ?? {};
  if (view?.step === key && view.state !== "running" && (state === "running" || !view.here)) return { state: view.state === "elsewhere" ? "running" : "paused", message };
  return { state, message };
}

/** A notice's text, led by the module id the way every importer notice is. */
const notice = (key) => `${MODULE_ID} | ${loc(key)}`;

/**
 * The World calendar band of the Tools tab: a status line, a detail line (the
 * imported calendar's size and page, and today's date where it is in force)
 * and the one press that switches it. The book named is the one the imported
 * calendar's page reference names; a table with no page reference cites none.
 * @returns {{status: string, detail: string, apply: boolean, restore: boolean}}
 */
function calendarBand() {
  const state = worldCalendarState();
  if (!state.imported) return { status: loc("manager.calendar.none"), detail: "", apply: false, restore: state.on };
  const bookId = parseCite(state.cite)?.book;
  const label = host?.api?.BOOKS?.[bookId]?.label;
  const origin = state.cite ? loc("manager.calendar.from", { source: label ? `${label} (${state.cite})` : state.cite }) : loc("manager.calendar.edited");
  const n = state.counts;
  const counts = loc("manager.calendar.counts", { months: n.months, week: n.week, days: n.days, seasons: n.seasons });
  const size = loc("manager.calendar.size", { origin, counts });
  if (!state.on) return { status: loc("manager.calendar.own"), detail: size, apply: true, restore: false };
  if (!state.applied) return { status: loc("manager.calendar.refused"), detail: size, apply: false, restore: true };
  const cal = game.time?.calendar;
  const at = game.time?.components;
  const name = (row) => (row?.name ? game.i18n.localize(row.name) : "");
  const today = cal && at
    ? ` ${loc("manager.calendar.today", { weekday: name(cal.days.values[at.dayOfWeek]), day: at.dayOfMonth + 1, month: name(cal.months.values[at.month]), year: at.year })}`
    : "";
  return { status: loc("manager.calendar.applied"), detail: `${size}${today}`, apply: false, restore: true };
}

/**
 * Draw an open window again; nothing for one that is shut.
 * @param {unknown} win
 * @returns {void}
 */
function redrawn(win) {
  const open = /** @type {ImportManagerApp | null} */ (win);
  if (open?.rendered) void open.render();
}

/**
 * Give the window what it runs. `api` is the importer's api;
 * `booksPanel({firstRun, notice})` builds the Books tab as `{html, wire}`
 * (the markup, and the listeners to attach once it is in the page); `steps` is
 * the import chain as `[key, run]` pairs and `runStep(key)` runs one;
 * `runEverything()` runs the chain, and `runEverything("repair")` repairs every
 * open book in place instead; `merchandise()` builds the merchandise
 * items; `lib()` returns the shared lib api, for the repair window;
 * `tokenArt` is `{sources(), apply(source), restore(), hasFlag()}` (`hasFlag` is awaited), the overhead
 * token art controls of the Tools tab (`token-art.mjs`).
 */
export function installImportManager(h) {
  host = h;
  // A window opened while the world was still loading drew itself without the runs.
  redrawn(instance);
}

/**
 * The books the import the world holds needs and this seat lacks, by name; none where it runs here.
 * @returns {Promise<string[]>}
 */
async function booksLacked() {
  const saved = savedImport();
  if (!saved || runStands() || runView()?.state !== "paused") return [];
  return (await booksMissing(saved)).map((id) => String(host?.api?.BOOKS?.[id]?.label ?? id));
}

/**
 * The quiet line of the strip: who runs the import, how far it is and for how long, or what it waits for.
 * @param {NonNullable<ReturnType<typeof runView>>} view
 * @param {string[]} missing the books it needs and this seat lacks
 * @returns {string}
 */
function runLine({ state, at, total, ran, who }, missing) {
  if (state === "elsewhere") return loc("run.elsewhere", { who });
  if (state === "pausing" || state === "stopping") return loc("run.inHand");
  if (missing.length > 0) return loc("run.missing", { books: missing.join(", ") });
  const minutes = Math.floor(ran / MS / MINUTE);
  const time = minutes ? loc("run.minutes", { n: minutes }) : loc("run.lessThanMinute");
  const place = total > 1 ? `${loc("run.step", { n: at, total })} ` : "";
  return `${place}${state === "paused" ? loc("run.canPlay") : loc("run.running", { time })}`;
}

/** Brings an open window up to an import that began, waits or ended, here or on another seat. */
export function followRun() {
  /** @type {{followRun: () => void} | null} */ (/** @type {unknown} */ (instance))?.followRun();
}

/**
 * The folds of the Books tab, each with its key.
 * @param {HTMLElement} element
 * @returns {[string, HTMLDetailsElement][]}
 */
const booksFolds = (element) =>
  [.../** @type {NodeListOf<HTMLDetailsElement>} */ (element.querySelectorAll("details[data-books-fold]"))].map((fold) => [fold.dataset["booksFold"] ?? "", fold]);

/** The import manager window. */
export class ImportManagerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "acks-extras-import-manager",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-importer-manager", "acks-extras-flush", "acks-extras-win--board", "acks-extras-win--tall", "acks-extras-least--sheet"],
    window: { title: `${LANG_PREFIX}.manager.title`, icon: "fa-solid fa-sign-hanging", resizable: true },
    actions: {
      importAll: ImportManagerApp.#onImportAll,
      pauseRun: ImportManagerApp.#onPauseRun,
      stopRun: ImportManagerApp.#onStopRun,
      resumeRun: ImportManagerApp.#onResumeRun,
      repairAll: ImportManagerApp.#onRepairAll,
      runStep: ImportManagerApp.#onRunStep,
      rebuild: ImportManagerApp.#onRebuild,
      adventureRepair: ImportManagerApp.#onAdventure,
      adventureWrite: ImportManagerApp.#onAdventure,
      adventureTakeOut: ImportManagerApp.#onAdventure,
      adventureTakeAll: ImportManagerApp.#onAdventure,
      adventureRestore: ImportManagerApp.#onAdventure,
      adventureOpenMap: ImportManagerApp.#onOpenMap,
      entries: ImportManagerApp.#onTool,
      audit: ImportManagerApp.#onTool,
      repair: ImportManagerApp.#onTool,
      removeAll: ImportManagerApp.#onTool,
      clearUnused: ImportManagerApp.#onClearUnused,
      merchandise: ImportManagerApp.#onTool,
      refresh: ImportManagerApp.#onRefresh,
      loadPostFiles: ImportManagerApp.#onLoadPostFiles,
      pickRasterFile: ImportManagerApp.#onPickRasterFile,
      placeRaster: ImportManagerApp.#onPlaceRaster,
      stageRaster: ImportManagerApp.#onStageRaster,
      pickRasterAgain: ImportManagerApp.#onPickRasterAgain,
      scanRasters: ImportManagerApp.#onScanRasters,
      savePost: ImportManagerApp.#onSavePost,
      scanPosts: ImportManagerApp.#onScanPosts,
      removeRasters: ImportManagerApp.#onRemoveRasters,
      tokenArtApply: ImportManagerApp.#onTokenArt,
      tokenArtRestore: ImportManagerApp.#onTokenArt,
      calendarApply: ImportManagerApp.#onCalendar,
      calendarRestore: ImportManagerApp.#onCalendar,
    },
  };

  // The tab strip and the progress strip are parts of their own, so both stay put while a list in the body scrolls.
  static PARTS = {
    tabs: { template: `modules/${MODULE_ID}/templates/importer/import-manager-tabs.hbs` },
    progress: { template: `modules/${MODULE_ID}/templates/importer/import-manager-progress.hbs` },
    body: {
      template: `modules/${MODULE_ID}/templates/importer/import-manager.hbs`,
      scrollable: ["[data-books-list]", "[data-raster-lines]", "[data-posts-lines]", ".acks-extras-importer-manager-steps", ".acks-extras-importer-manager-adventures"],
    },
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "books", icon: "fa-solid fa-book" },
        { id: "files", icon: "fa-solid fa-map" },
        { id: "import", icon: "fa-solid fa-download" },
        { id: "rebuild", icon: "fa-solid fa-rotate" },
        { id: "adventures", icon: "fa-solid fa-book-atlas" },
        { id: "tools", icon: "fa-solid fa-hammer" },
      ],
      initial: "books",
      labelPrefix: `${LANG_PREFIX}.manager.tab`,
    },
  };

  /** What is running, as the status line says it, or "". */
  #busy = "";

  /** Whether the window was last drawn with an import standing. */
  #standing = false;

  /**
   * The books the import that waits needs and this seat lacks, by name.
   * @type {string[]}
   */
  #missing = [];

  /** How many times the books an import lacks were asked for: only the last answer is shown. */
  #asked = 0;

  /** The hook that asks again as a book is connected, while the window is open. */
  #bookHook = 0;

  /** What the last run came to, shown until the next one starts. */
  #finished = "";

  /**
   * Stops following the importer's progress, while the window is open.
   * @type {(() => void) | null}
   */
  #unfollow = null;

  /** When the progress lines were last drawn, and how many there were. */
  #painted = { at: 0, count: 0 };

  /** How many times the run under way reported a running job. */
  #reports = 0;

  /** The Books tab as last built (`booksPanel`): its listeners are attached after each render. */
  #panel = null;

  /** The books whose map list is open: the `<details>` of a book keeps its state through every render. */
  #mapsOpen = new Set();

  /**
   * The Books tab's folds as the user last set each, by `data-books-fold`; one never pressed is drawn as the panel says.
   * @type {Map<string, boolean>}
   */
  #folds = new Map();

  /** Whether the paste box takes the focus back after the redraw of a paste. */
  #pasteFocus = false;

  /** The token-art sources found at the last render, by package id: what Apply is handed. */
  #tokenSources = new Map();

  /** What the next build of the Books tab carries: the walkthrough forced open, and a report to show. */
  #booksOpts = { firstRun: false, notice: "" };

  /** The Rebuild tab's pick as the user last set it: every render, the one a run makes before its confirm included, draws it selected. */
  #rebuildPick = "";

  /**
   * Ask for the Books tab's next build to carry `firstRun` and `notice`.
   * @param {{firstRun?: boolean, notice?: string}} opts
   */
  queueBooks({ firstRun = false, notice = "" } = {}) {
    if (firstRun) this.#folds.delete("intro");
    this.#booksOpts = { firstRun: firstRun || this.#booksOpts.firstRun, notice: notice || this.#booksOpts.notice };
  }

  /** @override */
  async _prepareContext() {
    const isGM = Boolean(game.user?.isGM);
    const api = host?.api ?? null;
    const ready = Boolean(api);
    const steps = isGM ? (host?.steps ?? []).map(([key]) => ({ key, label: loc(`gs.${key}`) })) : [];
    const pick = this.#rebuildPick;
    const rebuild = (ready && isGM ? api.rebuildOptions() : []).map((g) => ({
      ...g,
      options: (g.options ?? []).map((o) => ({ ...o, selected: o.value === pick })),
    }));
    const adventures = ready && isGM ? (await api.adventureShelf()).map((row) => this.#adventureRow(row)) : [];
    // A seat that is not a GM sees the Books and Files tabs and the Tools tab's read-only controls.
    const tabs = Object.fromEntries(Object.entries(this._prepareTabs("primary")).filter(([id]) => isGM || id === "books" || id === "files" || id === "tools"));
    // Asked before the Books tab is built, which offers the picker of a book whose PDF does not open.
    await this.#askMissing();
    this.#panel = ready && host.booksPanel ? await host.booksPanel(this.#booksOpts) : null;
    this.#booksOpts = { firstRun: false, notice: "" };
    // Overhead token art: one Apply per installed package offering it, Restore while any monster carries the mark.
    const found = ready && isGM && host.tokenArt ? await host.tokenArt.sources().catch(() => []) : [];
    this.#tokenSources = new Map(found.map((s) => [s.id, s]));
    this.#standing = isGM && Boolean(runView());
    return {
      tokenArt: found.map((s) => ({ id: s.id, label: loc("manager.tokenArt.applyButton", { title: s.title }) })),
      tokenArtRestore: ready && isGM && Boolean(await host.tokenArt?.hasFlag()),
      tabs,
      ready,
      isGM,
      busy: Boolean(this.#busy) || this.#standing,
      busyText: this.#standing ? "" : this.#busy,
      finished: this.#finished,
      booksHtml: this.#panel?.html ?? "",
      steps,
      rebuild,
      adventures,
    };
  }

  /** @override */
  async _preparePartContext(partId, context, options) {
    const part = await super._preparePartContext(partId, context, options);
    // The map files band and the posts band sit in the Files tab: the first draws from the picture-file shelf, the second from the staging store.
    // The World calendar band sits in the Tools tab, for a GM seat only.
    if (partId === "body") {
      part.rasters = part.ready ? rastersContext() : null;
      part.posts = part.ready ? postsContext({ mapOf, kept: await keptPictures(mapOf) }) : null;
      part.calendar = part.ready && part.isGM ? calendarBand() : null;
    }
    return part;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#unfollow ??= onProgress((jobs) => {
      this.#paintProgress(jobs);
    });
    this.#bookHook ||= Hooks.on("acksExtras.bookOpened", () => {
      this.#paintMissing();
    });
    this.#painted.at = 0;
    publishProgress();
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    // A right click resumes without the PDF that is missing, and takes over the import another Judge runs.
    if (partId === "progress") {
      element.querySelector("[data-action=pauseRun]")?.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        if (runView()?.state === "elsewhere") void pauseElsewhere();
      });
      element.querySelector("[data-action=resumeRun]")?.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        void this.#resume();
      });
    }
    if (partId !== "body") return;
    this.#panel?.wire(element, {
      rerender: (notice = "") => {
        this.queueBooks({ notice });
        return this.render();
      },
    });
    const postsFile = element.querySelector("[data-posts-file]");
    postsFile?.addEventListener("change", () => {
      const files = [...postsFile.files];
      postsFile.value = "";
      if (files.length) this.#run(loc("posts.load"), () => loadPostFiles(files, { mapOf }));
    });
    for (const [key, fold] of booksFolds(element)) {
      // The press comes before the fold turns.
      fold.querySelector("summary")?.addEventListener("click", () => this.#folds.set(key, !fold.open));
    }
    this.#wireRasters(element);
    this.#wirePaste(element);
    // `toggle` does not bubble, so each list is listened to on its own.
    for (const details of element.querySelectorAll("details[data-maps-book]")) {
      details.addEventListener("toggle", () => {
        const book = details.dataset.mapsBook;
        if (details.open) this.#mapsOpen.add(book);
        else this.#mapsOpen.delete(book);
      });
    }
    element.querySelector("[data-rebuild-form]")?.addEventListener("change", (event) => {
      if (event.target?.name === "pick") this.#rebuildPick = event.target.value;
    });
  }

  /**
   * The folds go back as the user set them before the list is scrolled back, which needs its full height.
   * @override
   * @param {string} partId
   * @param {HTMLElement} newElement
   * @param {HTMLElement} priorElement
   * @param {foundry.applications.api.HandlebarsApplicationMixin.PartState} state
   */
  _syncPartState(partId, newElement, priorElement, state) {
    for (const [key, fold] of booksFolds(newElement)) fold.open = this.#folds.get(key) ?? fold.open;
    super._syncPartState(partId, newElement, priorElement, state);
  }

  /**
   * The map files band's pickers and drop targets: each copy's line has its own
   * hidden picker and takes a drop of its own, and a pick or a drop holds the file
   * as that copy. A held copy that has no File in this session has a second
   * picker, which holds the pick again and puts it on the server.
   * @param {HTMLElement} element the body part
   */
  #wireRasters(element) {
    for (const row of element.querySelectorAll("[data-raster-file-row]")) {
      const { source, file } = row.dataset;
      const input = row.querySelector("[data-raster-file]");
      if (!input) continue;
      const again = row.querySelector("[data-raster-again]");
      again?.addEventListener("change", () => {
        const files = [...again.files];
        again.value = "";
        if (files.length) this.#run(loc("rasters.stage"), () => stageRaster(source, file, { files, update: () => this.render() }));
      });
      const hold = (files) => this.#run(loc("rasters.load"), () => holdRasterFiles(source, file, files, { update: () => this.render() }));
      input.addEventListener("change", () => {
        const files = [...input.files];
        input.value = "";
        if (files.length) hold(files);
      });
      row.addEventListener("dragover", (event) => {
        if (!event.dataTransfer?.types?.includes("Files")) return;
        event.preventDefault();
        row.classList.add("is-drop");
      });
      row.addEventListener("dragleave", () => row.classList.remove("is-drop"));
      row.addEventListener("drop", (event) => {
        row.classList.remove("is-drop");
        const files = [...(event.dataTransfer?.files ?? [])];
        if (!files.length) return;
        event.preventDefault();
        event.stopPropagation();
        hold(files);
      });
    }
  }

  /**
   * The posts band's paste box and drop target. A paste is read and never
   * typed into the box; Get leaves the box focused, so a Judge who comes back
   * with a copied post only presses paste, and a hold keeps it focused for the
   * next one.
   * @param {HTMLElement} element the body part
   */
  #wirePaste(element) {
    const band = element.querySelector("[data-posts-band]");
    const box = band?.querySelector("[data-posts-paste]");
    if (!box) return;
    if (this.#pasteFocus) box.focus({ preventScroll: true });
    box.addEventListener("paste", (event) => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      this.#pasteFocus = true;
      this.#hold(() => holdPastedPost(text, { mapOf }));
    });
    for (const link of band.querySelectorAll("[data-posts-data]")) link.addEventListener("click", () => box.focus({ preventScroll: true }));
    band.addEventListener("dragover", (event) => {
      if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
    });
    band.addEventListener("drop", (event) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      this.#hold(() => loadPostFiles(files, { mapOf }));
    });
  }

  /**
   * One book of the Adventures tab as the template draws it: the shelf's row
   * (`adventureShelf`) with its census line and, for each map, the words its
   * tooltips and its button's name are assembled from. A region output's row
   * (the one scene several books add to, listed under each) carries `regionTip`.
   */
  #adventureRow(row) {
    const maps = row.maps;
    const outputs = new Set(regionOutputs([...cookbook.books].map(([id, cb]) => [id, cb?.scenes])).map((o) => o.id));
    const rows = (maps?.rows ?? []).map((m) => ({
      ...m,
      regionTip: outputs.has(m.recipe) ? loc("manager.mapRegionTip") : "",
      worldTip: loc("manager.mapWorldTip", { name: m.name }),
      shelfTip: loc("manager.mapShelfTip", { book: row.label }),
      takeLabel: loc("manager.mapTakeLabel", { name: m.name }),
    }));
    return {
      ...row,
      census: this.#censusText(row.census),
      hasAdventure: Boolean(row.census?.adventure),
      maps: maps ? { ...maps, rows } : null,
      shelvedIds: (maps?.shelved ?? []).join(" "),
      mapsOpen: this.#mapsOpen.has(row.id),
      mapsSummary: maps ? loc("manager.mapsSummary", { held: maps.held, total: rows.length }) : "",
      mapsTip: maps ? loc("manager.mapsSummaryTip", { book: row.label, held: maps.held, total: rows.length }) : "",
    };
  }

  /** One line for what the shelf holds of a book's Adventure. */
  #censusText(census) {
    if (!census?.adventure) return loc("manager.censusNone");
    const contents = census.adventure.contents ?? {};
    const parts = Object.entries(contents)
      .filter(([, n]) => n)
      .map(([kind, n]) => `${n} ${kind}`)
      .join(", ");
    return loc("manager.census", { parts: parts || "—" });
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    this.#unfollow?.();
    this.#unfollow = null;
    Hooks.off("acksExtras.bookOpened", this.#bookHook);
    this.#bookHook = 0;
    if (instance === this) instance = null;
  }

  /**
   * Draw the running jobs, outermost first, and how each step of the chain went,
   * onto the window as it stands: a render would drop what is being typed.
   * @param {readonly import("../../lib/progress.mjs").ProgressJob[]} jobs
   * @returns {void}
   */
  #paintProgress(jobs) {
    if (jobs.length) this.#reports++;
    const now = Date.now();
    if (jobs.length === this.#painted.count && now - this.#painted.at < PAINT_EVERY) return;
    this.#painted = { at: now, count: jobs.length };
    const root = /** @type {HTMLElement} */ (this.element);
    const box = root.querySelector("[data-progress-jobs]");
    if (!box) return;
    const view = game.user?.isGM ? runView() : null;
    this.#paintRun(root, view, jobs);
    const line = (/** @type {string} */ cls, /** @type {string} */ text) => Object.assign(box.ownerDocument.createElement("span"), { className: cls, textContent: text });
    // The strip above counts the steps of an import, and one that waits has no job in hand.
    const shown = view ? jobs.filter((job) => !job.chain && view.here && view.state !== "paused") : jobs;
    box.replaceChildren(...shown.map((job) => {
      const row = box.ownerDocument.createElement("div");
      row.className = "acks-extras-importer-manager-job";
      const count = job.total ? loc("manager.jobCount", { n: job.n, total: job.total }) : "";
      row.append(
        line("acks-extras-importer-manager-job-name", [job.label, job.detail].filter(Boolean).join(" · ")),
        line("acks-extras-importer-manager-job-count", [count, view ? "" : clock(now - job.started)].filter(Boolean).join(" · ")),
      );
      if (job.total) row.append(Object.assign(box.ownerDocument.createElement("progress"), { max: job.total, value: job.n, ariaLabel: job.label }));
      return row;
    }));
    const saved = view && !view.here ? savedImport() : null;
    for (const row of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-step-row]"))) {
      const { state, message } = outcomeOf(row.dataset["stepRow"] ?? "", view, saved);
      const tag = /** @type {HTMLElement} */ (row.querySelector("[data-step-state]"));
      tag.hidden = !state;
      tag.textContent = state ? loc(`manager.stepState.${state}`) : "";
      tag.classList.toggle("acks-tag--solid", state === "running");
      tag.classList.toggle("acks-tag--danger", state === "failed");
      const said = /** @type {HTMLElement} */ (row.querySelector("[data-step-message]"));
      said.hidden = !message;
      said.textContent = message;
    }
  }

  /**
   * Draws the import that stands onto the strip under the tabs.
   * @param {HTMLElement} root
   * @param {ReturnType<typeof runView>} view
   * @param {readonly import("../../lib/progress.mjs").ProgressJob[]} jobs
   * @returns {void}
   */
  #paintRun(root, view, jobs) {
    const strip = /** @type {HTMLElement | null} */ (root.querySelector("[data-run]"));
    if (!strip) return;
    strip.hidden = !view;
    if (!view) return;
    const { state, step, at, total } = view;
    const paused = state === "paused";
    const name = stepName(step);
    const say = (/** @type {string} */ part, /** @type {string} */ text) => {
      const line = /** @type {HTMLElement} */ (strip.querySelector(part));
      if (line.textContent !== text) line.textContent = text;
    };
    say("[data-run-title]", state === "running" || state === "elsewhere" ? name : loc(`run.title.${state}`, { step: name }));
    const missing = paused && !view.here ? this.#missing : [];
    say("[data-run-line]", runLine(view, missing));
    const button = (/** @type {string} */ action, /** @type {boolean} */ shown, /** @type {boolean} */ shut) => {
      const it = /** @type {HTMLElement} */ (strip.querySelector(`[data-action=${action}]`));
      it.hidden = !shown;
      it.toggleAttribute("aria-disabled", shut);
      if (shut) it.setAttribute("aria-disabled", "true");
      return it;
    };
    button("pauseRun", !paused, state !== "running").dataset["tooltipText"] = state === "elsewhere" ? loc("run.pauseElsewhere", { who: view.who }) : loc("run.pauseTip");
    button("stopRun", paused, false);
    const resume = button("resumeRun", paused, missing.length > 0);
    resume.dataset["tooltipText"] = missing.length ? loc("run.resumeAnyway", { books: missing.join(", ") }) : loc("run.resumeTip");
    const inner = jobs.find((job) => !job.chain && job.total);
    const bar = /** @type {HTMLProgressElement} */ (strip.querySelector("[data-run-bar]"));
    bar.value = Math.min(1, (Math.max(0, at - 1) + (inner ? inner.n / inner.total : 0)) / Math.max(1, total));
  }

  /** Asks which books the import that waits needs and this seat lacks; true where it lacks one. */
  async #askMissing() {
    const asked = ++this.#asked;
    const missing = game.user.isGM ? await booksLacked() : [];
    if (asked === this.#asked) this.#missing = missing;
    return missing.length > 0;
  }

  /** `#askMissing`, with its answer drawn on the strip alone: a render would drop what the Books tab is saying. */
  #paintMissing() {
    this.#askMissing().then(() => {
      this.#painted.at = 0;
      if (this.rendered) publishProgress();
    }).catch((/** @type {unknown} */ error) => {
      console.warn(`${MODULE_ID} | the books a paused import needs could not be asked for`, error);
    });
  }

  /** Draws the window again where an import began or ended since it was drawn, else its strip alone. */
  followRun() {
    if (!this.rendered) return;
    if (this.#standing === Boolean(game.user?.isGM && runView())) this.#paintMissing();
    else void this.render();
  }

  /**
   * The line a finished run leaves: its length, and for the whole chain how many steps ran and failed and how many entries were not written.
   * @param {string} what
   * @param {number} ms
   * @param {boolean} chain
   * @returns {string}
   */
  #summary(what, ms, chain) {
    const time = clock(ms);
    if (!chain) return loc("manager.finished", { what, time });
    const failed = [...stepOutcomes.values()].filter((o) => o.state === "failed").length;
    return loc(`manager.${runLost.size ? "finishedStepsLost" : "finishedSteps"}`, { what, time, done: stepOutcomes.size - failed, failed, lost: runLost.size });
  }

  /**
   * Run `fn` as the window's one job at a time, saying what runs, then redraw. A seat that is not a GM runs it only with `anySeat` (a read).
   * @param {string} label
   * @param {() => unknown} fn
   * @param {{anySeat?: boolean, chain?: boolean}} [opts]
   * @returns {Promise<unknown>}
   */
  async #run(label, fn, { anySeat = false, chain = false } = {}) {
    if (this.#busy) return;
    // What the import before this one ran is not this one's time.
    takeRan();
    if (!anySeat && !game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    if (!host?.api) return notifyGuidance("warn", notice("manager.notReady"));
    // The running line adds its own ellipsis, so one a step label carries is dropped.
    const what = label.replace(/\s*(…|\.{3})\s*$/u, "");
    this.#busy = loc("manager.running", { what });
    this.#finished = "";
    this.#reports = 0;
    runNotes.length = 0;
    runLost.clear();
    const started = Date.now();
    await this.render();
    // Keeps the clocks moving while one long read reports nothing.
    const tick = setInterval(publishProgress, MS);
    try {
      // A run its confirm answered No resolves to null, and one that reported no work has nothing to sum up.
      if ((await fn()) !== null && this.#reports > 0) this.#finished = [this.#summary(what, takeRan() ?? Date.now() - started, chain), ...runNotes].join(" ");
    } catch (error) {
      if (error instanceof ImportStopped) {
        this.#finished = [loc(runView() ? "run.takenOver" : "run.stopped"), ...runNotes].join(" ");
        return;
      }
      console.error(`${MODULE_ID} | import manager: ${label}`, error);
      notifyFault("error", `${MODULE_ID} | ${label}: ${error?.message ?? error}`);
      this.#finished = loc("manager.stopped", { what, message: error?.message ?? String(error) });
    } finally {
      clearInterval(tick);
      this.#busy = "";
      this.render();
    }
  }

  static async #onRefresh() {
    await this.render();
  }

  /** Open the file picker of Load saved file (GM seats only); the chosen files are read by the input's change listener. */
  static #onLoadPostFiles() {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    this.element?.querySelector?.("[data-posts-file]")?.click();
  }

  /** Open the picker of Choose… or Replace… on a copy's line (GM seats only); the chosen file is held by the input's change listener. */
  static #onPickRasterFile(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    target.closest("[data-raster-file-row]")?.querySelector?.("[data-raster-file]")?.click();
  }

  /** Open the Placement… dialog of a held copy (GM seats only). */
  static #onPlaceRaster(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    const { source, file } = target.closest("[data-raster-file-row]")?.dataset ?? {};
    return openPlacement(source, file, { update: () => this.render() });
  }

  /** Copy a held copy's file to the server (Add to server on a copy whose File this session holds). */
  static #onStageRaster(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    const { source, file } = target.closest("[data-raster-file-row]")?.dataset ?? {};
    return this.#run(loc("rasters.stage"), () => stageRaster(source, file, { update: () => this.render() }));
  }

  /** Open the second picker of Add to server on a held copy this session holds no File of; the pick is held again and copied by the input's change listener. */
  static #onPickRasterAgain(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    target.closest("[data-raster-file-row]")?.querySelector?.("[data-raster-again]")?.click();
  }

  /** Take the map files back from the server. */
  static #onScanRasters() {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    return this.#run(loc("ui.shelfScanGo"), () => scanRasters({ update: () => this.render() }));
  }

  /** Put a held post's data on the server. */
  static #onSavePost(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    return this.#run(loc("ui.shelfAdd"), () => savePost(target.dataset.slug, { mapOf }));
  }

  /** Take the posts back from the server. */
  static #onScanPosts() {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    return this.#run(loc("ui.shelfScanGo"), () => scanPosts({ mapOf }));
  }

  /** Forget a source's files in this world. */
  static #onRemoveRasters(_event, target) {
    return this.#run(loc("rasters.remove"), () => removeRasters(target.dataset.source));
  }

  /** Hold arrived posts as the window's one job, after any job already running, reporting a failure the way `#run` does. */
  async #hold(fn) {
    while (this.#busy) await new Promise((resolve) => setTimeout(resolve, 200));
    this.#busy = loc("manager.running", { what: loc("posts.load") });
    await this.render();
    try {
      await fn();
    } catch (error) {
      console.error(`${MODULE_ID} | import manager: posts`, error);
      notifyFault("error", `${MODULE_ID} | ${loc("posts.load")}: ${error?.message ?? error}`);
    } finally {
      this.#busy = "";
      await this.render();
      this.#pasteFocus = false;
    }
  }

  static async #onImportAll() {
    await this.#run(loc("manager.importAll"), () => host.runEverything(), { chain: true });
  }

  /** Asks the import to wait once the entries in hand are finished. */
  static #onPauseRun() {
    pauseRun();
  }

  /**
   * Ends the import that waits; what it made stays.
   * @this {ImportManagerApp}
   */
  static async #onStopRun() {
    if (runStands()) stopLive();
    else if (runView()?.state === "paused") {
      await this.#run(loc("run.stop"), async () => {
        await endSavedImport();
        throw new ImportStopped();
      });
    }
  }

  /** @this {ImportManagerApp} */
  static async #onResumeRun(/** @type {Event} */ event, /** @type {HTMLElement} */ target) {
    const anyway = asksBoard(event);
    if (!anyway && target.getAttribute("aria-disabled") === "true") return;
    // The strip says what was so when it was drawn, and a file may have gone since.
    if (!anyway && (await this.#askMissing())) await this.render();
    else await this.#resume();
  }

  /** Goes on with the import that waits, on this seat or as the world holds it. */
  async #resume() {
    if (runStands()) await resumeLive();
    else if (runView()?.state === "paused") await this.#run(loc("manager.importAll"), () => resumeImport(), { chain: savedImport()?.whole });
  }

  static async #onRepairAll() {
    await this.#run(loc("manager.repairAll"), () => host.runEverything("repair"), { chain: true });
  }

  static async #onRunStep(_event, target) {
    const key = target.dataset.step;
    await this.#run(loc(`gs.${key}`), () => host.runStep(key));
  }

  static async #onRebuild(_event, target) {
    const form = target.closest("[data-rebuild-form]");
    const pick = form?.querySelector("select[name=pick]")?.value ?? "";
    if (!pick) return;
    this.#rebuildPick = pick;
    await this.#run(loc("manager.tab.rebuild"), () => host.api.runRebuildPick(pick), { chain: !String(pick).startsWith("tables:") });
  }

  static async #onAdventure(event, target) {
    const book = target.dataset.book;
    const action = target.dataset.action;
    const api = host.api;
    const label = `${target.textContent.trim()} · ${book}`;
    if (action === "adventureWrite") return this.#run(label, () => api.cookbookImportAdventures({ books: [book] }));
    if (action === "adventureTakeOut" || action === "adventureTakeAll") {
      const scenes = String(target.dataset.scenes ?? "").split(" ").filter(Boolean);
      return this.#run(label, () => api.takeOutMaps(book, scenes, { say: true }));
    }
    if (action === "adventureRestore") return this.#run(label, () => api.restoreMissing(book, { say: true }));
    return this.#run(label, () => api.cookbookReimportAdventure(book), { chain: true });
  }

  /** Show a map of this world on the canvas. */
  static #onOpenMap(_event, target) {
    return game.scenes.get(target.dataset.scene)?.view?.();
  }

  static async #onTokenArt(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    if (target.dataset.action === "tokenArtRestore") return this.#run(target.textContent.trim(), () => host.tokenArt.restore());
    const source = this.#tokenSources.get(target.dataset.source);
    if (source) await this.#run(target.textContent.trim(), () => host.tokenArt.apply(source));
  }

  static async #onCalendar(_event, target) {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    const on = target.dataset.action === "calendarApply";
    return this.#run(target.textContent.trim(), () => useImportedCalendar(on));
  }

  /** Open the Clear Unused window, which lists before it removes anything. */
  static #onClearUnused() {
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    const api = host?.api;
    if (!api?.clearUnused) return notifyGuidance("warn", notice("manager.notReady"));
    return openClearUnused({
      run: (options) => api.clearUnused(options),
      labelOf: (id) => api.BOOKS?.[id]?.label ?? String(id ?? "").toUpperCase(),
      // The Adventures tab's map counts read the world at render, so a clear that removed a map redraws the open window.
      onRemoved: () => {
        if (instance?.rendered) instance.render();
      },
    });
  }

  static async #onTool(_event, target) {
    const api = host?.api;
    if (!api) return notifyGuidance("warn", notice("manager.notReady"));
    const tool = target.dataset.action;
    const label = target.textContent.trim();
    // The audit parses the seat's own open books and writes nothing; every other tool writes the world.
    if (tool === "audit") return this.#run(label, () => api.cookbookAudit(), { anySeat: true });
    if (!game.user?.isGM) return notifyGuidance("warn", notice("manager.gmOnly"));
    if (tool === "repair") {
      // The repair window's importer checks, every check where it has none.
      // The lib api is read now, not at install: the two ready hooks race.
      const lib = host.lib?.();
      if (!lib?.repair?.open) return notifyGuidance("warn", notice("manager.notReady"));
      const ids = (lib.repair.checks?.() ?? []).filter((c) => c.feature === "importer").map((c) => c.id);
      return lib.repair.open({ only: ids.length ? ids : null, scan: true });
    }
    if (tool === "merchandise") return this.#run(label, () => host.merchandise?.());
    const run = { entries: api.cookbookReimportEntries, removeAll: api.cookbookRemoveImports }[tool];
    if (run) await this.#run(label, () => run());
  }
}

/**
 * Open the import manager, on `tab` when given. Any seat may open it; a seat
 * that is not a GM is on the Books tab unless it asks for Files or Tools, the
 * only three it has. A second call raises the open window instead of making another. `firstRun`
 * and `notice` are the Books tab's (`booksPanel`).
 * @param {{tab?: string|null, firstRun?: boolean, notice?: string}} [opts]
 * @returns {ImportManagerApp}
 */
export function openImportManager({ tab = null, firstRun = false, notice = "" } = {}) {
  // `instance` clears on close, so a window still rendering is reused rather than doubled.
  if (!instance) instance = new ImportManagerApp();
  const app = instance;
  app.queueBooks({ firstRun, notice });
  const on = game.user?.isGM || tab === "files" || tab === "tools" ? tab : "books";
  Promise.resolve(app.render(true)).then(() => {
    app.bringToFront();
    if (on) app.changeTab(on, "primary");
  });
  return app;
}
