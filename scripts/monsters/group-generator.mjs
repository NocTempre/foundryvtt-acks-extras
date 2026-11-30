/* global foundry, game, ui, Hooks, fromUuid, document */
/**
 * The Group generator window: one place to start a group from a family template. The Judge picks
 * the family and its variant, where it is found and in what state, how much of it is made and the
 * choices the page leaves, reads what the press will make, and presses Generate; only then is
 * anything rolled or made, and closing the window makes nothing. The window reads, and
 * `group-generator-run.mjs` decides and presses: a new group is a host group the Roll fills
 * (`generateHost`, then `rollOrganisation`), and a refusal leaves nothing behind.
 *
 * A preview is a reading of the imported line (`orgRollService.describe`), never a staged die.
 * The body is its own scroller (`scrollable: [""]`) and the footer a second part, so the primary
 * press stays pinned. The root is a form, so the radios of two open windows are two groups.
 * Opened from the Actors directory's header button (`installGroupGenerator`) and through
 * lib's `group-generator` service; a template carries no way in, and dropping one on the
 * window is the Family select's shortcut.
 */
import { MODULE_ID } from "./constants.mjs";
import { TEMPLATE_TYPE } from "../lib/constants.mjs";
import { defaultRollContext } from "../lib/group-encounter.mjs";
import { libraryRows } from "../lib/library.mjs";
import { templateCite } from "../lib/template-logic.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { generateHost } from "./generate-host.mjs";
import { GENERATOR_CONTEXTS, GENERATOR_RULES, GENERATOR_STATES, makeGroup, openingVariant, unavailableReason, variantsOf } from "./group-generator-run.mjs";
import { importedOrganisation } from "./organisation.mjs";
import { orgRollService, rulesCarried } from "./org-roll-service.mjs";
import { rollOrganisation } from "./organisation-run.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const T = `modules/${MODULE_ID}/templates/monsters`;
const say = makeLoc("ACKS-MONSTERS");
const has = (key) => game.i18n.has(`ACKS-MONSTERS.${key}`);

/** The line a refusal is worded with: the generator's own, else the Roll's, else the plain one. */
function refusalText(reason, name = "") {
  if (has(`generator.refused.${reason}`)) return say(`generator.refused.${reason}`);
  const lib = `ACKS-LIB.org.roll.refused.${reason}`;
  if (game.i18n.has(lib)) return game.i18n.format(lib, { name });
  const owner = `ACKS-LIB.org.refused.${reason}`;
  if (game.i18n.has(owner)) return game.i18n.format(owner, { name });
  return say("generator.refused.other");
}

/** Delete documents by uuid, one at a time, skipping any that is already gone. */
async function removeAll(uuids) {
  for (const uuid of uuids) {
    const doc = await fromUuid(uuid).catch(() => null);
    if (doc) await doc.delete().catch((err) => console.warn(`${MODULE_ID} | ${uuid} could not be deleted`, err));
  }
}

/** The Group generator window. */
export class GroupGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    id: "acks-extras-group-generator-{id}",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-gen"],
    position: { width: 720, height: 760 },
    window: { icon: "fa-solid fa-people-group", resizable: true },
    form: { handler: GroupGenerator.#onSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: { generate: GroupGenerator.#onGenerate, recipe: GroupGenerator.#onRecipe },
  };

  static PARTS = {
    body: { template: `${T}/group-generator.hbs`, scrollable: [""] },
    footer: { template: `${T}/group-generator-footer.hbs` },
  };

  /** Templates loaded whole by uuid; an index row carries no `system`. */
  #loaded = new Map();
  #source = "";
  #dropped = [];
  #family = null;
  #variant = "";
  #filter = "";
  #name = "";
  #folder = "";
  #context = defaultRollContext();
  #state = GENERATOR_STATES[0];
  #scope = "all";
  #leaderSource = "";
  #villageSource = "page";
  #ticked = Object.fromEntries(GENERATOR_RULES.map((k) => [k, true]));
  #choices = { branch: {} };
  #status = "";
  #busy = false;
  #hook = null;
  #host = null;
  #rowKey = "";
  /** The rules the family on the window has an axis for, read at the last draw. */
  #carried = { troops: false, traits: false, gear: false };

  /**
   * @param {object} [options]
   * @param {string} [options.source] the uuid of the family template the window opens on
   * @param {string} [options.variant] the variant it opens on
   * @param {"dungeon"|"wilderness"} [options.context] the line it opens on, else the viewed scene's
   * @param {"wandering"|"lair"|"chance"} [options.state]
   * @param {Actor|null} [options.host] the chart's host, held for a window opened on a chart (not read yet)
   * @param {string} [options.rowKey] the card the window is opened on (not read yet)
   */
  constructor({ source = "", variant = "", context = "", state = "", host = null, rowKey = "", ...options } = {}) {
    super(options);
    this.#host = host;
    this.#rowKey = rowKey;
    this.#source = source;
    this.#variant = variant;
    if (GENERATOR_CONTEXTS.includes(context)) this.#context = context;
    if (GENERATOR_STATES.includes(state)) this.#state = state;
  }

  /** @override */
  get title() {
    return say("generator.title");
  }

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.element.addEventListener("change", (event) => this.#onChange(event));
    this.element.addEventListener("input", (event) => this.#onInput(event));
    // A family the recipe editor changed is read again.
    this.#hook = Hooks.on("updateActor", (actor) => {
      if (actor.uuid !== this.#source) return;
      this.#loaded.set(actor.uuid, actor);
      this.#family = actor;
      this.render();
    });
  }

  /** @override */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#applyFilter();
    const zone = this.element.querySelector("[data-gen-drop]");
    if (!zone) return;
    zone.addEventListener("dragover", (event) => event.preventDefault());
    zone.addEventListener("drop", (event) => this.#onDrop(event));
  }

  /** @override */
  _onClose(options) {
    if (this.#hook !== null) Hooks.off("updateActor", this.#hook);
    this.#hook = null;
    super._onClose?.(options);
  }

  /** A change in the window's own fields: what it sets is kept, and the window draws again. The two text fields keep their value as it is typed (`#onInput`) and draw nothing, since a draw would take the button out from under the click that blurred them. */
  #onChange(event) {
    const t = event.target;
    const name = t?.name ?? "";
    if (!name) return;
    if (name === "name" || name === "filter") return;
    if (name === "source") {
      this.#select(t.value);
      return;
    }
    if (name === "variant") this.#variant = t.value;
    else if (name === "folder") this.#folder = t.value;
    else if (name === "context") this.#context = t.value;
    else if (name === "state") this.#state = t.value;
    else if (name === "scope") this.#scope = t.value;
    else if (name === "leaderSource") this.#leaderSource = t.value;
    else if (name === "villageSource") this.#villageSource = t.value;
    else if (name.startsWith("rules-")) this.#ticked[name.slice("rules-".length)] = t.checked;
    else if (name.startsWith("choice-")) {
      const key = name.slice("choice-".length);
      if (key.startsWith("branch:")) this.#choices.branch[key.slice("branch:".length)] = t.value;
      else this.#choices[key] = t.value;
    } else return;
    this.#status = "";
    this.render();
  }

  /** The filter narrows the family list as it is typed, in place: the options that do not match are hidden, and nothing is drawn again. */
  #onInput(event) {
    const t = event.target;
    if (t?.name === "name") this.#name = t.value;
    else if (t?.name === "filter") {
      this.#filter = t.value;
      this.#applyFilter();
    }
  }

  /** Hide the family options the filter text does not match. */
  #applyFilter() {
    const needle = this.#filter.trim().toLowerCase();
    for (const option of this.element?.querySelectorAll('select[name="source"] option') ?? []) {
      option.hidden = !!needle && !!option.value && !option.textContent.toLowerCase().includes(needle);
    }
  }

  /** Take a family: load it whole and open on its first variant with a line. */
  #select(uuid) {
    this.#source = uuid;
    this.#family = null;
    this.#variant = "";
    this.#choices = { branch: {} };
    this.#status = "";
    this.render();
  }

  /** A template dropped on the What section. */
  async #onDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const doc = data?.type === "Actor" && data.uuid ? await fromUuid(data.uuid).catch(() => null) : null;
    if (doc?.type !== TEMPLATE_TYPE) {
      this.#status = say("generator.dropRefused");
      return this.render();
    }
    this.#loaded.set(doc.uuid, doc);
    if (!this.#dropped.some((d) => d.uuid === doc.uuid)) this.#dropped.push({ uuid: doc.uuid, name: doc.name });
    this.#select(doc.uuid);
  }

  /** The family the window stands on, loaded whole (an index row has no axes) and kept. */
  async #ensureFamily() {
    if (!this.#source) {
      this.#family = null;
      return;
    }
    if (!this.#loaded.has(this.#source)) this.#loaded.set(this.#source, (await fromUuid(this.#source).catch(() => null)) ?? null);
    this.#family = this.#loaded.get(this.#source);
  }

  /** The families the Family select lists: every template of the world and the library, by name, with a dropped one that neither holds. */
  #families() {
    const rows = libraryRows("Actor", (r) => r.type === TEMPLATE_TYPE, { redraw: this }).map((r) => ({ uuid: r.uuid, name: r.name }));
    for (const d of this.#dropped) if (!rows.some((r) => r.uuid === d.uuid)) rows.push(d);
    return rows.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)).map((r) => ({ ...r, selected: r.uuid === this.#source }));
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.#ensureFamily();
    const family = this.#family;
    const variants = variantsOf(family);
    if (!variants.some((v) => v.key === this.#variant)) this.#variant = openingVariant(variants);
    const variant = variants.find((v) => v.key === this.#variant) ?? null;
    const described = family && variant?.hasLine
      ? orgRollService.describe({ family, variant: this.#variant, context: this.#context, state: this.#state, rules: this.#ticked, chosen: this.#choices })
      : null;
    const carried = rulesCarried(family);
    const reason = unavailableReason({ family, variants, variant: this.#variant, described });
    const organisation = importedOrganisation();
    const families = this.#families();

    context.noFamilies = !families.length;
    context.source = this.#source;
    context.families = families;
    context.filter = this.#filter;
    context.variants = variants.map((v) => ({ key: v.key, label: v.hasLine ? v.label : say("generator.noLineMark", { label: v.label }), selected: v.key === this.#variant }));
    context.head = { name: family?.name ?? say("generator.title"), plate: family?.flags?.[MODULE_ID]?.plate || family?.img || "", cite: templateCite(family?.flags?.[MODULE_ID]?.cookbook) };
    context.name = this.#name;
    context.folder = this.#folder;
    context.folders = [...(game.folders ?? [])].filter((f) => f.type === "Actor").sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)).map((f) => ({ id: f.id, name: f.name, selected: f.id === this.#folder }));
    context.contexts = GENERATOR_CONTEXTS.map((key) => ({ key, label: say(`generator.context.${key}`), selected: key === this.#context }));
    context.states = GENERATOR_STATES.map((key) => ({
      key,
      label: key === "chance" && variant?.lairChance != null ? say("generator.state.chanceNamed", { n: variant.lairChance }) : say(`generator.state.${key}`),
      selected: key === this.#state,
    }));
    context.scopes = ["all", "top"].map((key) => ({ key, label: say(`generator.scope.${key}`), checked: key === this.#scope }));
    context.leaders = organisation.leaders?.rows?.length ? ["", "table"].map((key) => ({ key, label: say(`generator.leaders.${key || "breed"}`), selected: key === this.#leaderSource })) : null;
    context.village = organisation.village?.rows?.length ? ["page", "table"].map((key) => ({ key, label: say(`generator.village.${key}`), selected: key === this.#villageSource })) : null;
    context.rules = GENERATOR_RULES.filter((k) => carried[k]).map((key) => ({ key, label: say(`generator.rules.${key}`), checked: this.#ticked[key] !== false }));
    context.silent = described?.choices ?? [];
    context.choicesShown = !!(context.leaders || context.village || context.silent.length || context.rules.length);
    context.make = described?.make ?? null;
    context.documents = (described?.documents ?? []).map((d) => say(`generator.doc.${d.key}`)).join("; ");
    context.recipe = !!(family && variant?.hasLine);
    context.unavailable = reason ? say(`generator.unavailable.${reason}`) : "";
    context.foot = {
      note: this.#busy ? say("generator.rolling") : this.#status || context.unavailable || say("generator.ready"),
      disabled: this.#busy || !!reason,
    };
    this.#carried = carried;
    return context;
  }

  /** The picks a press reads. */
  #picks() {
    return {
      name: this.#name, folder: this.#folder, variant: this.#variant, context: this.#context, state: this.#state, scope: this.#scope,
      leaderSource: this.#leaderSource, villageSource: this.#villageSource, choices: this.#choices, ticked: this.#ticked,
    };
  }

  /** Enter in a field presses nothing. */
  static #onSubmit() {}

  /** Generate: make the group under the picks and open what came of it. A refusal leaves nothing and the window stays. */
  static async #onGenerate() {
    if (this.#busy || !this.#family) return;
    this.#busy = true;
    this.#status = "";
    await this.render();
    let result;
    try {
      result = await makeGroup({ family: this.#family, picks: this.#picks(), carried: this.#carried, host: generateHost, roll: rollOrganisation, remove: removeAll });
    } catch (err) {
      console.warn(`${MODULE_ID} | the generator stopped`, err);
      result = { ok: false, reason: "failed" };
    }
    this.#busy = false;
    if (!result.ok) {
      this.#status = refusalText(result.reason, result.name);
      return this.render();
    }
    const made = await fromUuid(result.open).catch(() => null);
    ui.notifications.info(say("generator.done", { name: made?.name ?? "" }));
    if (made?.sheet) {
      if (result.faction && made.sheet.tabGroups) made.sheet.tabGroups.primary = "orgChart";
      made.sheet.render(true);
    }
    await this.close();
  }

  /** Recipe…: the recipe editor on the variant, the copy a Roll reads. */
  static async #onRecipe() {
    if (!this.#family) return;
    const { openRecipeEditor } = await import("./recipe-editor.mjs");
    await openRecipeEditor(this.#family, { axisKey: "variant", optionKey: this.#variant });
  }
}

/**
 * Open the Group generator, on a family where one is given.
 * @param {ConstructorParameters<typeof GroupGenerator>[0]} [options]
 * @returns {Promise<GroupGenerator>}
 */
export async function openGroupGenerator(options = {}) {
  const app = new GroupGenerator(options);
  await app.render({ force: true });
  return app;
}

/** Install the generator's entry points: a header button on the Actors directory, and no control on a template (a template makes one individual). Called once. */
export function installGroupGenerator() {
  Hooks.on("renderActorDirectory", (_app, element) => {
    if (!game.user.can("ACTOR_CREATE")) return;
    const root = elementOf(element);
    if (!root || root.querySelector(".acks-extras-generator-open")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "acks-extras-generator-open";
    button.innerHTML = `<i class="fa-solid fa-people-group" aria-hidden="true"></i> ${game.i18n.localize("ACKS-MONSTERS.generator.open")}`;
    button.dataset.tooltip = game.i18n.localize("ACKS-MONSTERS.generator.openTip");
    button.addEventListener("click", () => openGroupGenerator());
    (root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root).append(button);
  });

  // The sidebar renders before `ready`, so the hook above misses its first pass.
  Hooks.once("ready", () => {
    if (ui.actors?.rendered && !ui.actors.element?.querySelector?.(".acks-extras-generator-open")) ui.actors.render();
  });
}
