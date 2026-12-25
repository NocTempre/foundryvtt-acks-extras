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
import { notifyFault } from "./notify.mjs";
import { errorLines, renderReport } from "./report-logic.mjs";
import { expectedTables, missingCoverage, peeking } from "./tables.mjs";
import { makeLoc } from "./util.mjs";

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
 * Copy the report and open the page it is filed from. The copy goes first,
 * since a browser writes to the clipboard only from the tab in front, and the
 * address carries nothing: a report leaves the client by its reader's paste.
 */
export async function reportProblem() {
  try {
    await game.clipboard.copyPlainText(await buildReport());
    ui.notifications.info(loc("report.copied"));
  } catch (error) {
    console.error(`${MODULE_ID} | copying the report failed`, error);
    notifyFault("error", loc("report.copyFailed"));
  }
  window.open(REPORT_PAGE, "_blank", "noopener");
}
