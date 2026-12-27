// @ts-check
/* global foundry, game, ui, CONST */
/**
 * What the problem report reads from a running world: versions, counts, ids
 * and choices, never a document's name, a figure or a book's text. Each
 * section is read on its own, and one that fails says so in its place, since a
 * report is written when something is already broken.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { droppedErrors, recordedErrors } from "./error-recorder.mjs";
import { errorLines, renderReport } from "./report-logic.mjs";
import { expectedTables, missingCoverage, peeking } from "./tables.mjs";
import { escape as esc, makeLoc } from "./util.mjs";

const loc = makeLoc(LANG_PREFIX);

/** The page a report is filed from: the kinds, what to tell for each, and their forms. */
const REPORT_PAGE = "https://noctempre.github.io/foundryvtt-acks-extras/start/report-a-bug/";

/** @typedef {import("./report-logic.mjs").ReportSection} ReportSection */
/** @typedef {import("./report-logic.mjs").ReportLine} ReportLine */

/** User names that say a role and are nobody's name; engine messages use the same words. */
const ROLE_NAME = /^(?:gamemaster|assistant|player|trusted|user|gm)[\s\d]*$/iu;

/**
 * A section, or one line saying it could not be read.
 * @param {string} heading
 * @param {() => ReportSection["lines"] | Promise<ReportSection["lines"]>} read
 * @returns {Promise<ReportSection>}
 */
async function section(heading, read) {
  try {
    return { heading, lines: await read() };
  } catch (error) {
    return { heading, lines: [`could not be read (${error instanceof Error ? error.name : "error"})`] };
  }
}

/** @returns {ReportLine[]} */
function versionLines() {
  return [
    { label: loc("report.line.module"), value: `${MODULE_ID} ${game.modules.get(MODULE_ID).version}` },
    { label: loc("report.line.system"), value: `${game.system.id} ${game.system.version}` },
    { label: loc("report.line.foundry"), value: game.version },
    { label: loc("report.line.seat"), value: Object.entries(CONST.USER_ROLES).find(([, role]) => role === game.user.role)?.[0] ?? null },
    { label: loc("report.line.language"), value: game.i18n.lang },
  ];
}

/** @returns {Promise<ReportLine[]>} core's own support figures, without the script and picture paths it lists */
async function clientLines() {
  const core = await foundry.applications.sidebar.apps.SupportDetails.generateSupportReport();
  const look = /** @type {{fontScale?: number, uiScale?: number}} */ (game.settings.get("core", "uiConfig"));
  return [
    { label: loc("report.line.os"), value: core.os },
    { label: loc("report.line.browser"), value: core.client },
    { label: loc("report.line.graphics"), value: core.gpu },
    { label: loc("report.line.largestTextureAllowed"), value: core.maxTextureSize },
    { label: loc("report.line.screen"), value: `${core.screen}, window ${core.viewport}` },
    { label: loc("report.line.performanceMode"), value: core.performanceMode },
    { label: loc("report.line.fontSize"), value: look.fontScale },
    { label: loc("report.line.interfaceScale"), value: look.uiScale },
  ];
}

/** @returns {ReportLine[]} */
function worldLines() {
  const count = [game.actors, game.items, game.scenes, game.journal, game.messages].map((c) => `${c.size} ${c.documentName}`);
  // A Foundry collection iterates its values, not name and value pairs.
  const held = /** @type {Iterable<{documentName: string, invalidDocumentIds: Set<string>}>} */ (/** @type {unknown} */ (game.collections));
  const invalid = [...held].flatMap(({ documentName, invalidDocumentIds: bad }) => (bad.size ? [`${bad.size} ${documentName}`] : []));
  return [
    { label: loc("report.line.documents"), value: count.join(", ") },
    { label: loc("report.line.documentsFoundryRefusedToLoad"), value: invalid.join(", ") },
    { label: loc("report.line.inAFight"), value: game.combat?.started ? "yes" : "no" },
  ];
}

/** @returns {ReportLine[]} the books open on this seat, by id, and the rule tables not imported */
function bookLines() {
  const api = /** @type {{importer?: {openBookIds?: () => string[]}} | undefined} */ (/** @type {unknown} */ (globalThis.acksExtras));
  const open = api?.importer?.openBookIds?.() ?? [];
  const expected = expectedTables().map((d) => d.docId);
  const missing = peeking(() => missingCoverage(expected));
  return [
    { label: loc("report.line.booksOpenOnThisSeat"), value: open.length ? open.join(", ") : "none" },
    { label: loc("report.line.ruleTables"), value: `${expected.length - missing.length} of ${expected.length} complete` },
    { label: loc("report.line.incomplete"), value: missing.length === expected.length ? "all" : missing.map((d) => d.docId).join(", ") },
  ];
}

/** @returns {string[]} each framed window by its classes, with the kind of document it shows */
function windowLines() {
  return [...foundry.applications.instances.values()].flatMap((app) => {
    if (!app.hasFrame) return [];
    const { document: doc } = /** @type {{document?: {documentName?: string, type?: string}}} */ (/** @type {unknown} */ (app));
    const shows = doc?.documentName ? ` (${[doc.documentName, doc.type].filter(Boolean).join(" ")})` : "";
    return [`${app.options.classes.join(" ") || "a window with no class"}${shows}`];
  });
}

/** @returns {string[]} the module's switches and choices that differ from how they come; typed text and numbers are left out */
function settingLines() {
  const settings = /** @type {{get: (namespace: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings));
  return [...game.settings.settings.values()].flatMap((registered) => {
    const s = /** @type {{namespace: string, key: string, type?: unknown, choices?: unknown, default?: unknown}} */ (/** @type {unknown} */ (registered));
    if (s.namespace !== MODULE_ID || (s.type !== Boolean && !s.choices)) return [];
    const value = settings.get(MODULE_ID, s.key);
    return value === s.default ? [] : [`${s.key} = ${String(value)}`];
  });
}

/** @returns {string[]} */
function moduleLines() {
  const others = [...game.modules.values()].filter((m) => m.active && m.id !== MODULE_ID);
  return others.map((m) => `${m.id} ${m.version}`).sort((a, b) => a.localeCompare(b));
}

/** @returns {string[]} */
function recentErrorLines() {
  const names = game.users.contents.map((u) => u.name).filter((name) => !ROLE_NAME.test(name));
  const lines = errorLines(recordedErrors(), { names, worlds: [game.world.id, game.world.title] });
  const more = droppedErrors();
  if (more) lines.push(`(${more} more not kept)`);
  return lines.length ? lines : ["none caught"];
}

/** @returns {Promise<string>} the report as plain text */
async function buildReport() {
  const sections = await Promise.all([
    section(loc("report.heading.versions"), versionLines),
    section(loc("report.heading.computer"), clientLines),
    section(loc("report.heading.world"), worldLines),
    section(loc("report.heading.books"), bookLines),
    section(loc("report.heading.openWindows"), windowLines),
    section(loc("report.heading.changedSettings"), settingLines),
    section(loc("report.heading.otherModules"), moduleLines),
    section(loc("report.heading.recentErrors"), recentErrorLines),
  ]);
  const stamp = new Date().toISOString().replace("T", " ").replace(/:\d{2}\.\d+Z$/u, "");
  return renderReport(`ACKS II — Extras report, ${stamp} UTC`, sections);
}

/**
 * Copy a text on the press being handled. A browser lets a page copy only for a
 * few seconds after a press, and core's own copy drops a refusal in silence, so
 * the copy event is what tells that it went through where the browser offers no
 * clipboard to a page, as on a server without https.
 * @param {string} text
 * @returns {Promise<boolean>} whether the browser took it
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* Refused, or a page without https, which has no clipboard: core's older way is tried below. */ }
  /** @type {Event[]} */
  const copied = [];
  const note = (/** @type {Event} */ event) => {
    copied.push(event);
  };
  document.addEventListener("copy", note, { once: true });
  await game.clipboard.copyPlainText(text);
  document.removeEventListener("copy", note);
  return copied.length > 0;
}

/**
 * Show the report, and copy it on the window's own press. After a refused copy
 * the window stands again with the text marked, to copy by keyboard, and its
 * button opens the page alone.
 * @param {string} text
 * @param {{refused?: boolean}} [state]
 * @returns {Promise<void>}
 */
async function showReport(text, { refused = false } = {}) {
  const lead = refused
    ? `<div class="acks-callout acks-callout--warning" role="alert"><span><span class="acks-callout-label">${esc(loc("report.refused"))}</span> ${esc(loc("report.copyFailed"))}</span></div>`
    : `<p>${esc(loc("report.lead"))}</p>`;
  /** @type {Promise<unknown>} */
  let closed = Promise.resolve();
  const copied = /** @type {boolean | null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--form"],
    window: { title: loc("help.bug.label"), icon: "fa-solid fa-bug" },
    content: `${lead}<textarea name="report" rows="9" readonly aria-label="${esc(loc("report.text"))}">${esc(text)}</textarea>`,
    render: (/** @type {Event} */ _event, /** @type {foundry.applications.api.DialogV2} */ dialog) => {
      closed = new Promise((resolve) => {
        dialog.addEventListener("close", resolve, { once: true });
      });
      if (refused) dialog.element.querySelector("textarea")?.select();
    },
    ok: refused
      ? { label: loc("report.page"), icon: "fa-solid fa-up-right-from-square", callback: () => true }
      : { label: loc("report.copy"), icon: "fa-solid fa-copy", callback: () => copyText(text) },
  })));
  if (copied === null) return;
  // The answer comes while the window is still closing: the page waits, so that it never opens over a window half gone.
  await closed;
  if (!copied) {
    await showReport(text, { refused: true });
    return;
  }
  if (!refused) ui.notifications.info(loc("report.copied"));
  window.open(REPORT_PAGE, "_blank", "noopener");
}

/**
 * Gather the report and show it. Gathering may outlast the seconds a press lets
 * a page copy, so the copy waits for a press in the window that shows it. The
 * page's address carries nothing: a report leaves the client by its reader's paste.
 */
export async function reportProblem() {
  const wait = ui.notifications.info(loc("report.gathering"));
  const text = await buildReport();
  ui.notifications.remove(wait);
  await showReport(text);
}
