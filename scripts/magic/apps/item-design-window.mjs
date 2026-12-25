// @ts-check
/* global game, foundry */
/**
 * The item design window of an item project on the Research tab: the item's
 * effects, bonus and drawbacks, and what they come to (`item-design.mjs`). The
 * window holds the design until one of its two acts writes it to the project:
 * alone, or with the cost and the level it comes to.
 */
import { MODULE_ID } from "../constants.mjs";
import { cleanDesign } from "../item-design.mjs";
import { DESIGN_PREFIX, designView, projectPatch } from "../item-design-view.mjs";
import { magicSets, refuseUnloaded } from "../rules.mjs";
import { announce, liveDeps, recordOf, researchApi } from "../research-project-live.mjs";
import { readDesignTables } from "../research-aftermath.mjs";
import { makeLoc } from "../../lib/util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const loc = makeLoc(DESIGN_PREFIX);

/** How a price or a part of a level is written. */
const SHOWN = Object.freeze({ maximumFractionDigits: 3 });

/** The lists a row is added to or taken from. */
const LISTS = Object.freeze(/** @type {const} */ (["effects", "drawbacks"]));

/**
 * @typedef {import("../item-design.mjs").ItemDesign} ItemDesign
 * @typedef {foundry.documents.Actor.Implementation} LocationActor
 * @typedef {{id: string, researcher: string, status: string, subject: {name: string}, itemDesign: ItemDesign | null}} ItemProject
 * @typedef {typeof LISTS[number]} List
 */

/**
 * A form's rows, which its fields number, as a list.
 * @param {unknown} rows
 * @returns {unknown[]}
 */
const listed = (rows) => (rows && typeof rows === "object" ? Object.values(rows) : []);

/** The item design window. */
class ItemDesignWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @type {LocationActor} */
  #location;

  /** @type {string} */
  #projectId;

  /** @type {ItemDesign} */
  #design;

  /**
   * @param {LocationActor} location
   * @param {ItemProject} project
   */
  constructor(location, project) {
    super({ id: windowId(location, project.id) });
    this.#location = location;
    this.#projectId = project.id;
    this.#design = project.itemDesign ?? /** @type {ItemDesign} */ (cleanDesign({}));
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-panes", "acks-extras-win--wide", "acks-extras-win--tall"],
    tag: "form",
    window: { icon: "fa-solid fa-wand-sparkles", resizable: true },
    form: { handler: ItemDesignWindow.#onForm, submitOnChange: true, closeOnSubmit: false },
    actions: { addRow: ItemDesignWindow.#onAdd, removeRow: ItemDesignWindow.#onRemove, keep: ItemDesignWindow.#onKeep, use: ItemDesignWindow.#onUse },
  };

  /** @override */
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/magic/item-design.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/magic/item-design-footer.hbs` },
  };

  /** The project as the place holds it now, undefined once it is gone. */
  get #project() {
    return projectAt(this.#location, this.#projectId);
  }

  /** @override */
  get title() {
    return loc("title", { name: nameOf(this.#project) });
  }

  /** @override */
  async _prepareContext(/** @type {foundry.applications.api.ApplicationV2.RenderOptions & {isFirstRender: boolean}} */ options) {
    const project = this.#project;
    const editable = project?.status === "open" && (game.user.isGM || /** @type {(uuid: string) => boolean} */ (liveDeps().owns)(project.researcher));
    const number = (/** @type {number} */ n) => n.toLocaleString(game.i18n.lang, SHOWN);
    return {
      ...(await super._prepareContext(options)),
      ...designView(this.#design, { tables: readDesignTables(), loc, number, gold: (gp) => (gp === null ? "" : loc("gold", { n: number(gp) })), editable }),
    };
  }

  /**
   * A changed box: the design is read off the form, and what it comes to is drawn again.
   * @this {ItemDesignWindow}
   * @param {Event} _event
   * @param {HTMLFormElement} _form
   * @param {foundry.applications.ux.FormDataExtended} formData
   */
  static async #onForm(_event, _form, formData) {
    const said = /** @type {Record<string, unknown>} */ (foundry.utils.expandObject(formData.object));
    this.#design = cleanDesign({ ...said, ...Object.fromEntries(LISTS.map((list) => [list, listed(said[list])])) }) ?? this.#design;
    await this.render();
  }

  /**
   * @this {ItemDesignWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onAdd(_event, target) {
    const list = LISTS.find((name) => name === target.dataset["list"]);
    if (!list) return;
    this.#design = cleanDesign({ ...this.#design, [list]: [...this.#design[list], { id: foundry.utils.randomID() }] }) ?? this.#design;
    await this.render();
  }

  /**
   * @this {ItemDesignWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onRemove(_event, target) {
    const list = LISTS.find((name) => name === target.dataset["list"]);
    if (!list) return;
    this.#design = cleanDesign({ ...this.#design, [list]: this.#design[list].filter((_, i) => String(i) !== target.dataset["at"]) }) ?? this.#design;
    await this.render();
  }

  /**
   * Write to the project, and close once it took.
   * @param {Record<string, unknown>} patch
   */
  async #write(patch) {
    const result = await writeProject(this.#location, this.#projectId, patch);
    announce(result);
    if (result.ok) await this.close();
  }

  /** @this {ItemDesignWindow} */
  static async #onKeep() {
    await this.#write({ itemDesign: this.#design });
  }

  /** @this {ItemDesignWindow} */
  static async #onUse() {
    await this.#write(projectPatch(this.#design, readDesignTables()));
  }
}

/** @param {ItemProject | undefined} project */
function nameOf(project) {
  const name = project?.subject.name ?? "";
  return name === "" ? loc("unnamed") : name;
}

/**
 * @param {LocationActor} location
 * @param {string} projectId
 */
const windowId = (location, projectId) => `acks-extras-item-design-${location.id}-${projectId}`;

/**
 * @param {LocationActor} location
 * @param {string} projectId
 * @returns {ItemProject | undefined}
 */
function projectAt(location, projectId) {
  const record = /** @type {{projects: ItemProject[]}} */ (/** @type {unknown} */ (recordOf(location)));
  return record.projects.find((project) => project.id === projectId);
}

/** A write of a project's fields, relayed where this seat may not write the place. */
const writeProject = /** @type {(location: LocationActor, projectId: string, patch: object) => Promise<{ok: boolean}>} */ (researchApi.update);

const research = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (magicSets["research"]);

/** Open the design of an item project, or bring the one already open to the front. */
export const openItemDesign = research.command(
  /**
   * @param {LocationActor} location
   * @param {string} projectId
   */
  async (location, projectId) => {
    const project = projectAt(location, projectId);
    if (!project) return;
    const held = foundry.applications.instances.get(windowId(location, projectId));
    if (held) await held.render({ force: true });
    else await new ItemDesignWindow(location, project).render({ force: true });
  },
  { refuse: refuseUnloaded(undefined) },
);
