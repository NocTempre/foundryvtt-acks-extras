/**
 * The import manager: the Books tab folded into it, and who sees what.
 *
 * Connecting a book is a per-seat act, so the Books tab is the only one a seat
 * that is not a GM has; the other four write the world. The panel is built by
 * the importer (`booksPanel`) and handed over as `{html, wire}`: the manager
 * renders the markup, attaches the listeners after each render, and builds the
 * panel again, carrying a report, when a listener asks. No Foundry; the
 * application base is a small mock that renders the way a real one calls its
 * hooks, and the entry points of the importer are read from its source.
 */
import { readFileSync } from "node:fs";
import { holds as ok, passed as pass } from "../suite.mjs";

/* --- a mock application base ---------------------------------------------------------- */

class MockApplication {
  static DEFAULT_OPTIONS = {};
  static RENDER_STATES = { ERROR: -1, CLOSED: 0, CLOSING: 1, RENDERING: 2, RENDERED: 3 };
  state = 0;
  rendered = false;
  element = { id: "root", querySelector: () => null, querySelectorAll: () => [] };
  focused = 0;
  tab = null;
  renders = 0;
  _prepareTabs(group) {
    const tabs = this.constructor.TABS[group].tabs;
    return Object.fromEntries(tabs.map((t) => [t.id, { id: t.id, cssClass: "", label: `L.${t.id}` }]));
  }

  async render() {
    this.renders++;
    this.state = MockApplication.RENDER_STATES.RENDERING;
    this.context = await this._prepareContext();
    for (const part of ["tabs", "body"]) this._attachPartListeners(part, this.element, {});
    this.rendered = true;
    this.state = MockApplication.RENDER_STATES.RENDERED;
    await this._onRender(this.context, { parts: ["tabs", "body"] });
    return this;
  }

  _attachPartListeners() {
    /* Foundry has none of its own on a bare window. */
  }

  async _onRender() {}
  _onClose() {
    this.rendered = false;
    this.state = MockApplication.RENDER_STATES.CLOSED;
  }

  bringToFront() {
    this.focused++;
  }

  changeTab(tab, group) {
    this.tab = [tab, group];
  }
}

const notices = [];
globalThis.ui = { notifications: { warn: (m) => notices.push(["warn", m]), info: (m) => notices.push(["info", m]), error: (m) => notices.push(["error", m]) } };
globalThis.game = {
  user: { isGM: true },
  i18n: { localize: (k) => k, format: (k, d) => (d ? `${k}|${JSON.stringify(d)}` : k) },
};

globalThis.Hooks = { on: () => 1, off: () => 1, once: () => 1 };
globalThis.foundry = { applications: { api: { ApplicationV2: MockApplication, HandlebarsApplicationMixin: (Base) => class extends Base {} } } };

const { progressBar } = await import("../../scripts/lib/progress.mjs");
const { runLost } = await import("../../scripts/importer/progress.mjs");
const { ImportManagerApp, installImportManager, openImportManager } = await import("../../scripts/importer/apps/import-manager.mjs");

/* --- the host: an api that counts what is read, and a panel that counts its build ------ */

const reads = { rebuild: 0, adventures: 0 };
const built = [];
const wired = [];
const api = {
  rebuildOptions: () => (reads.rebuild++, [{ key: "shelves", label: "Shelves", options: [] }]),
  adventureShelf: async () => (reads.adventures++, []),
};
installImportManager({
  api,
  steps: [["stepOne", () => {}]],
  booksPanel: async (opts) => {
    built.push(opts);
    return {
      html: `<div data-books-panel>built ${built.length}</div>`,
      wire: (element, hooks) => wired.push({ element, hooks }),
    };
  },
});

/* --- a GM sees six tabs and the panel -------------------------------------------------- */
{
  const app = new ImportManagerApp();
  await app.render();
  const ctx = app.context;
  ok("a GM has the six tabs, Books first", Object.keys(ctx.tabs).join() === "books,files,import,rebuild,adventures,tools", Object.keys(ctx.tabs).join());
  ok("and the importer's panel markup is handed to the template", ctx.booksHtml === "<div data-books-panel>built 1</div>", ctx.booksHtml);
  ok("the panel is built with no walkthrough forced and no notice", JSON.stringify(built[0]) === JSON.stringify({ firstRun: false, notice: "" }), JSON.stringify(built[0]));
  ok("a GM's rebuild options and adventure shelf are read", reads.rebuild === 1 && reads.adventures === 1);
  ok("the chain's steps are listed", ctx.steps.length === 1 && ctx.steps[0].key === "stepOne");
  ok("no mode is offered: the context carries no mode list", !("modes" in ctx) && !("importModes" in ctx), Object.keys(ctx).join());
  ok("the listeners are attached once the window is in the page", wired.length === 1 && wired[0].element === app.element);

  // The listener asks for a rebuild with a report: the manager renders again and
  // the panel is built with it, once.
  await wired[0].hooks.rerender("shelf report");
  ok("a rerender builds the panel again", built.length === 2 && app.renders === 2);
  ok("carrying the report it was given", built[1].notice === "shelf report", JSON.stringify(built[1]));
  await app.render();
  ok("and the report is spent after one build", built[2].notice === "" && built[2].firstRun === false, JSON.stringify(built[2]));
  ok("every build is wired again", wired.length === 3);
}

/* --- the Rebuild tab keeps the pick across the renders a run makes ------------------------ */
{
  api.rebuildOptions = () => [{ key: "shelves", label: "Shelves", options: [{ value: "shelf:Alpha", label: "Alpha" }, { value: "shelf:Beta", label: "Beta" }] }];
  const app = new ImportManagerApp();
  let onChange = null;
  const form = {
    addEventListener: (type, fn) => type === "change" && (onChange = fn),
    querySelector: (sel) => ({ "select[name=pick]": { value: "shelf:Beta" } })[sel] ?? null,
  };
  app.element = { id: "root", querySelector: (sel) => (sel === "[data-rebuild-form]" ? form : null), querySelectorAll: () => [] };
  await app.render();
  const pickedOf = (ctx) => ctx.rebuild[0].options.filter((o) => o.selected).map((o) => o.value).join();
  ok("before any choice nothing is picked", pickedOf(app.context) === "", pickedOf(app.context));
  onChange?.({ target: { name: "pick", value: "shelf:Alpha" } });
  await app.render();
  ok("a pick the user changes is drawn selected on the next render", pickedOf(app.context) === "shelf:Alpha", pickedOf(app.context));
  // A rebuild press stores what the form reads, then the run renders before its confirm.
  let renderedDuringRun = null;
  const handed = [];
  api.runRebuildPick = async (...args) => {
    handed.push(args);
    renderedDuringRun = pickedOf(app.context);
  };
  await app.constructor.DEFAULT_OPTIONS.actions.rebuild.call(app, {}, { closest: () => form });
  ok("the render a run makes before its confirm still shows the user's pick", renderedDuringRun === "shelf:Beta", String(renderedDuringRun));
  ok("and the run is handed the pick alone, with no mode", handed.length === 1 && handed[0].length === 1 && handed[0][0] === "shelf:Beta", JSON.stringify(handed));
  api.rebuildOptions = () => (reads.rebuild++, [{ key: "shelves", label: "Shelves", options: [] }]);
}

/* --- Import everything runs the chain; Repair everything runs the repair ------------------ */
{
  const app = new ImportManagerApp();
  await app.render();
  const ran = [];
  installImportManager({ api, steps: [["stepOne", () => {}]], booksPanel: async () => ({ html: "", wire: () => {} }), runEverything: async (...args) => ran.push(args) });
  await app.constructor.DEFAULT_OPTIONS.actions.importAll.call(app, {}, {});
  ok("Import everything runs the chain, naming no mode", ran.length === 1 && ran[0].length === 0, JSON.stringify(ran));
  /** @type {(lost: string[]) => Promise<string>} the finished line a chain that loses `lost` leaves */
  const finishedLosing = async (lost) => {
    const runEverything = () => {
      for (const id of lost) runLost.add(id);
      progressBar("a job", 1, { toast: false }).finish();
      return Promise.resolve();
    };
    installImportManager({ api, steps: [["stepOne", String]], booksPanel: () => Promise.resolve({ html: "", wire: String }), runEverything });
    const seat = /** @type {{context: {finished: string}, render: () => Promise<void>, constructor: {DEFAULT_OPTIONS: {actions: {importAll: () => Promise<void>}}}}} */ (app);
    await seat.constructor.DEFAULT_OPTIONS.actions.importAll.call(app);
    await seat.render();
    return seat.context.finished;
  };
  const lossy = await finishedLosing(["zz.one", "zz.two"]);
  ok("a chain that lost entries says how many", lossy.includes("finishedStepsLost") && lossy.includes('"lost":2'), lossy);
  const whole = await finishedLosing([]);
  ok("and the next one starts its count anew", whole.includes("manager.finishedSteps|"), whole);
  installImportManager({ api, steps: [["stepOne", String]], booksPanel: () => Promise.resolve({ html: "", wire: String }), runEverything: (...args) => Promise.resolve(ran.push(args)) });
  await app.constructor.DEFAULT_OPTIONS.actions.repairAll.call(app, {}, {});
  ok("Repair everything runs the repair over every open book", ran.length === 2 && JSON.stringify(ran[1]) === '["repair"]', JSON.stringify(ran));
  installImportManager({
    api,
    steps: [["stepOne", () => {}]],
    booksPanel: async (opts) => {
      built.push(opts);
      return { html: `<div data-books-panel>built ${built.length}</div>`, wire: (element, hooks) => wired.push({ element, hooks }) };
    },
  });
}

/* --- a seat that is not a GM sees the Books and Tools tabs -------------------------------- */
{
  game.user.isGM = false;
  reads.rebuild = 0;
  reads.adventures = 0;
  const app = new ImportManagerApp();
  await app.render();
  const ctx = app.context;
  ok("a player has the Books, Files and Tools tabs and no other", Object.keys(ctx.tabs).join() === "books,files,tools", Object.keys(ctx.tabs).join());
  ok("the template is told so", ctx.isGM === false);
  ok("the world-writing lists are not read for it", reads.rebuild === 0 && reads.adventures === 0 && ctx.steps.length === 0 && ctx.rebuild.length === 0 && ctx.adventures.length === 0);
  ok("the panel is still built and wired for it", ctx.booksHtml.includes("data-books-panel"));

  // A press that writes the world refuses, whatever opened the window.
  const before = notices.length;
  await app.constructor.DEFAULT_OPTIONS.actions.importAll.call(app);
  ok("importing from a player's window warns and runs nothing", notices.length === before + 1 && notices.at(-1)[0] === "warn" && notices.at(-1)[1] === "acks-extras | ACKS-IMPORTER.manager.gmOnly", JSON.stringify(notices.at(-1)));

  // Opening it is open to every seat: on Books, or on Tools when asked, and never on a Judge's tab.
  const opened = openImportManager({ tab: "rebuild", firstRun: true });
  await new Promise((r) => setTimeout(r, 0));
  ok("a player asking for a Judge's tab is put on Books", opened.tab?.[0] === "books" && opened.tab?.[1] === "primary", JSON.stringify(opened.tab));
  ok("the walkthrough request reaches the panel", built.at(-1).firstRun === true, JSON.stringify(built.at(-1)));
  ok("and a second open raises the same window", openImportManager({ tab: "tools" }) === opened);
  await new Promise((r) => setTimeout(r, 0));
  ok("a player asking for Tools is on Tools", opened.tab?.[0] === "tools" && opened.tab?.[1] === "primary", JSON.stringify(opened.tab));
  game.user.isGM = true;
}

/* --- a GM's open lands on the tab asked for, one window per seat ------------------------ */
{
  const first = openImportManager({ tab: "books" });
  await new Promise((r) => setTimeout(r, 0));
  ok("a GM's open lands on the tab it names", first.tab?.[0] === "books");
  const second = openImportManager({ tab: "rebuild" });
  await new Promise((r) => setTimeout(r, 0));
  ok("a second call raises the window and moves its tab", second === first && second.tab?.[0] === "rebuild" && second.focused >= 2);
}

/* --- a press during the first render hands off, so one app opens -------------------- */
{
  const prev = openImportManager();
  await new Promise((r) => setTimeout(r, 0));
  prev._onClose(); // the previous blocks' window is closed
  const opening = openImportManager(); // first render starts: state RENDERING, not yet rendered
  ok("the opening window is mid-render", opening.state === 2 && !opening.rendered);
  ok("a press during the first render makes no second window", openImportManager() === opening);
  await new Promise((r) => setTimeout(r, 0));
  ok("the window rendered is the one open", opening.rendered && openImportManager() === opening);
  await new Promise((r) => setTimeout(r, 0));
  const turn = () => new Promise((r) => {
    setTimeout(r, 0);
  });
  const raise = opening.focused;
  openImportManager();
  await turn();
  ok("a press on a rendered window raises it", opening.focused === raise + 1);
  opening._onClose();
  const reopened = openImportManager();
  await turn();
  ok("a press with nothing open renders a window of its own", reopened !== opening && reopened.renders === 1);
  reopened._onClose();
  const stub = readFileSync(new URL("../../scripts/importer-stub/module.mjs", import.meta.url), "utf8");
  ok("the settings menu opens that window and draws none itself", /class ImporterMenu [\s\S]*?async render\(\) \{\s*await openImportManager\(\);\s*return this;/u.test(stub) && /registerMenu\(MODULE_ID, "importManager", \{[^}]*\btype: ImporterMenu,/u.test(stub));
  const standIn = readFileSync(new URL("../../scripts/importer-stub/api.mjs", import.meta.url), "utf8");
  ok("and the stand-in's open passes on to the importer's own", stub.includes('import { openImportManager, standIn } from "./api.mjs";') && /async function openImportManager\(options = \{\}\) \{\s*const \{ api, pending \} = await loadImporter\(\);\s*return api\["openImportManager"\]\?\.\(/u.test(standIn));
}

/* --- the importer's entry points all open this tab, and no window of its own ------------- */
{
  const src = readFileSync(new URL("../../scripts/importer/module.mjs", import.meta.url), "utf8");
  for (const name of ["connectBook", "reconnectBooks", "bookStatus"]) {
    ok(`${name} still exists for macros already imported into worlds`, new RegExp(`\\b${name}\\b`).test(src));
  }
}

/* --- the template: one panel in the Books section, the rest GM-only, no literal id ------- */
{
  const hbs = ["", "-progress"].map((part) => readFileSync(new URL(`../../templates/importer/import-manager${part}.hbs`, import.meta.url), "utf8")).join("");
  ok("the Books section prints the panel unescaped", /data-tab="books">[\s\S]*?\{\{\{booksHtml\}\}\}[\s\S]*?<\/section>/.test(hbs));
  ok("the other four sections sit under the GM check", /\{\{#if isGM\}\}[\s\S]*data-tab="import"[\s\S]*data-tab="tools"[\s\S]*\{\{\/if\}\}/.test(hbs));
  ok("no literal id", !/\sid=/.test(hbs));
  ok("no Books table or button that opened another window is left", !/openBooks|manager-table/.test(hbs));
  ok("no mode select is left on any tab", !/name="(mode|importMode)"/.test(hbs));
  const adventureActions = [...hbs.matchAll(/data-action="(adventure\w+)"/g)].map((m) => m[1]);
  ok("each adventure book offers Repair, Write Adventure, Take out all, Restore missing, and each map Open or Take out", adventureActions.join() === "adventureRepair,adventureWrite,adventureTakeAll,adventureRestore,adventureOpenMap,adventureTakeOut", adventureActions.join());
  const actions = ImportManagerApp.DEFAULT_OPTIONS.actions;
  const pressed = [...new Set([...hbs.matchAll(/data-action="(\w+)"/g)].map((m) => m[1]))];
  ok("every button the template draws has a handler", pressed.every((a) => typeof actions[a] === "function"), pressed.filter((a) => typeof actions[a] !== "function").join());
  ok("and every handler has a button", Object.keys(actions).every((a) => pressed.includes(a)), Object.keys(actions).filter((a) => !pressed.includes(a)).join());
}

delete globalThis.foundry;
delete globalThis.game;
delete globalThis.Hooks;
delete globalThis.ui;
console.log(`test-import-manager: ${pass} checks passed`);
