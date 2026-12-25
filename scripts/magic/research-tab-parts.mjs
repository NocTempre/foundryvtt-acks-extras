// @ts-check
/**
 * The Research tab's Pay button and its replaced-spell sockets, and what a
 * dropped document makes a project's subject.
 */
import { bindSockets } from "../lib/document-socket.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { replaceable } from "./research-books.mjs";
import { payMaterial } from "./research-pay.mjs";
import { announce, liveDeps, loc, recordOf, researchApi } from "./research-project-live.mjs";
import { REPLACES_KEY } from "./research-view.mjs";

/**
 * @typedef {{id: string, kind: string, researcher: string, level: number | null, subject: {uuid: string}}} Project
 * @typedef {{uuid: string, name: string, img?: string | null, type?: string, system?: {lvl?: number}}} Doc
 * @typedef {{ok: boolean}} Written
 * @typedef {{id: string, study?: boolean, experiment?: {show?: boolean} | null, shown?: boolean, pages?: object}} Shown a drawn project
 */

/** @type {(location: unknown) => Project[]} */
const projectsOf = (location) => /** @type {{projects: Project[]}} */ (recordOf(location)).projects;

/** @type {(location: unknown, id: string, patch: object) => Promise<Written>} */
const update = (location, id, patch) => /** @type {Promise<Written>} */ (researchApi.update(location, id, patch));

/**
 * Press of Pay: what is owed of the material cost leaves the researcher's purse.
 * @this {{actor: unknown, render: () => unknown}}
 * @param {Event} event
 * @param {HTMLElement} target
 */
export async function onPayMaterial(event, target) {
  const id = /** @type {HTMLElement | null} */ (target.closest("[data-project-id]"))?.dataset["projectId"] ?? "";
  const project = projectsOf(this.actor).find((p) => p.id === id);
  if (!project) return;
  await payMaterial(project, event, async (material) => {
    const written = await update(this.actor, id, { paid: { material } });
    announce(written);
    return written;
  });
  this.render();
}

/**
 * Wire the socket of the spell each new one replaces.
 * @param {unknown} root
 * @param {unknown} location
 * @param {(writing: Promise<Written>) => Promise<unknown>} write
 */
export function bindReplaces(root, location, write) {
  const { owns } = /** @type {{owns: (uuid: string) => boolean}} */ (liveDeps());
  for (const project of projectsOf(location)) {
    const spells = replaceable(project);
    bindSockets(/** @type {HTMLElement} */ (root), {
      [`${REPLACES_KEY}${project.id}`]: {
        takes: ({ uuid }) => spells.some((spell) => spell.uuid === uuid),
        refusal: loc("replacesHint"),
        write: (uuid) => write(update(location, project.id, { replaces: uuid })),
        choices: () => spells.map(({ uuid, name, img }) => ({ uuid: String(uuid), name, img: img ?? "" })),
      },
    }, { editable: owns(project.researcher) });
  }
}

/**
 * Whether a drop zone is a replaced-spell socket, which takes its own drops.
 * @param {unknown} zone
 */
export const isReplaces = (zone) => /** @type {HTMLElement} */ (zone).dataset["bucketDrop"]?.startsWith(REPLACES_KEY) === true;

/**
 * What a dropped document changes of its project: the subject, and a spell's own level.
 * @param {unknown} dropped
 */
export function subjectPatch(dropped) {
  const { uuid, name, img, type, system } = /** @type {Doc} */ (dropped);
  return { subject: { uuid, name, img: img ?? "" }, ...(type === ITEM_TYPE.spell && system?.lvl ? { level: system.lvl } : {}) };
}

/** The tab group of a project's pages. */
const PAGES = "research";

/** The sheet's tabs for the pages of a project, the most used first. */
export const RESEARCH_PAGES = Object.freeze({
  tabs: [
    { id: "days" },
    { id: "components" },
    { id: "costs" },
    { id: "subject" },
    { id: "people" },
    { id: "experiment" },
  ],
  initial: "days",
  labelPrefix: "ACKS-MAGIC.research.page",
});

/**
 * Show a project just started, on the page of what it is about.
 * @param {unknown} sheet
 */
export function showNewProject(sheet) {
  showProject(sheet, "");
  /** @type {{tabGroups: Record<string, string>}} */ (sheet).tabGroups[PAGES] = "subject";
}

/**
 * The project each window shows, held by the window and never written to the record.
 * @type {WeakMap<object, string>}
 */
const shownMemory = new WeakMap();

/**
 * Pick the project a window shows; blank for the newest.
 * @param {unknown} sheet
 * @param {string} id
 */
export function showProject(sheet, id) {
  shownMemory.set(/** @type {object} */ (sheet), id);
}

/**
 * The pages of a project, with the one the window has open: a study has no components and keeps its one cost with its subject, and not every kind is experimented with.
 * @param {unknown} sheet
 * @param {Shown} project
 */
function pagesOf(sheet, { study, experiment }) {
  const absent = new Set([...(study === true ? ["components", "costs"] : []), ...(experiment?.show === true ? [] : ["experiment"])]);
  const pages = /** @type {{_prepareTabs: (group: string) => Record<string, {active: boolean, cssClass: string}>}} */ (sheet)._prepareTabs(PAGES);
  const shown = Object.fromEntries(Object.entries(pages).filter(([id]) => !absent.has(id)));
  const { days } = shown;
  if (days && Object.values(shown).every((page) => !page.active)) Object.assign(days, { active: true, cssClass: "active" });
  return shown;
}

/** What the window holds in place of a project's id while it shows the facilities. */
const FACILITIES = "facilities";

/**
 * Mark the one entry a window shows: the project picked there or the newest where it has closed, else the facilities.
 * @param {unknown} sheet
 * @param {unknown} panel  the drawn panel (`panelModel`)
 */
export function showOne(sheet, panel) {
  const view = /** @type {{projects: Shown[], facilitiesShown?: boolean}} */ (panel);
  const held = shownMemory.get(/** @type {object} */ (sheet));
  const picked = held === FACILITIES ? undefined : view.projects.find((p) => p.id === held) ?? view.projects.at(-1);
  for (const p of view.projects) p.shown = p === picked;
  view.facilitiesShown = picked === undefined;
  if (picked) picked.pages = pagesOf(sheet, picked);
}

/**
 * Press of an entry in the list.
 * @this {{render(): unknown}}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
export function onShowProject(_event, target) {
  showProject(this, target.dataset["pickProject"] ?? FACILITIES);
  this.render();
}
