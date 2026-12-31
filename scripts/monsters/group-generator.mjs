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
 * The window content scrolls and the footer is a part of its own that sticks to its foot, so the
 * primary press stays pinned. The first two pages draw at once; the choices, the units, the reading of the line and the footer fill
 * when the monsters document lands. The root is a form, so the radios of two open windows are two groups.
 * Opened from the Actors directory's header button (`installGroupGenerator`) and through
 * lib's `group-generator` service (the encounter card's Stand up… among its callers); a template
 * or a monster sheet carries no way in, and dropping a template or a monster on the window is the
 * Family select's shortcut. A creature stands up as what `stand-up.mjs` finds: its family and
 * variant, its leader template, or a lone monster, which has no variant, units or choices and is
 * made a group of by `makeEncounter` and a Roll of its own line (`makeLone`).
 *
 * Opened on a chart (a host, and a card or the chart's root), the window fills what is already
 * there: the Into pick fills every empty card or the one it was opened on, the family the chart
 * began with is shown and fixed, a unit row's share and troop may be picked beforehand, and a seat
 * that does not own the chart sees it read-only with the reason. The chart's host is never deleted by a refusal.
 */
import { MODULE_ID, MONSTER_TYPE } from "./constants.mjs";
import { ANIMAL_TYPE, TEMPLATE_TYPE } from "../lib/constants.mjs";
import { defaultRollContext, makeEncounter, rollEncounter } from "../lib/group-encounter.mjs";
import { bindSockets, rulesTableUuid, socketView } from "../lib/document-socket.mjs";
import { libraryRows } from "../lib/library.mjs";
import * as org from "../lib/org.mjs";
import { emptyKeys, familyOfRows, subtreeView } from "../lib/org-chart-ui-logic.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { ownPicture } from "../lib/scene-art.mjs";
import { templateCite } from "../lib/template-logic.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { generateHost } from "./generate-host.mjs";
import { GENERATOR_CONTEXTS, GENERATOR_RULES, GENERATOR_STATES, fillChart, fillKeys, makeGroup, makeLone, openingVariant, unavailableReason, unitSlots, variantsOf } from "./group-generator-run.mjs";
import { ORGANISATION_DOC, ORGANISATION_TABLES, importedOrganisation } from "./organisation.mjs";
import { orgRollService, rulesCarried } from "./org-roll-service.mjs";
import { rollOrganisation } from "./organisation-run.mjs";
import { resolveStandUp, standsUp } from "./stand-up.mjs";
import { RenderMemo } from "../lib/rules/render-memo.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { monsterSets } from "./rules.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const T = `modules/${MODULE_ID}/templates/monsters`;
const say = makeLoc("ACKS-MONSTERS");
/** The actor types the window stands up as a lone monster. */
const CREATURE_TYPES = [MONSTER_TYPE, ANIMAL_TYPE];
const has = (key) => game.i18n.has(`ACKS-MONSTERS.${key}`);

/** @typedef {import("../lib/rules/part-waits.mjs").RulesFields & Record<string, unknown>} PartContext a part's context: the shared fields and the part's own */
/** @typedef {NonNullable<ReturnType<typeof orgRollService.describe>>} Described what a roll of the picks makes, as the line reads it */
/** @typedef {{shareKind?: string, troop?: string}} UnitPick the share and troop the Judge picked for one unit row */
/** @typedef {{described: Described | null, reason: ReturnType<typeof unavailableReason>}} LineRead */
/** @typedef {{family: Actor | null, lone: Actor | null, variants: ReturnType<typeof variantsOf>, variant: ReturnType<typeof variantsOf>[number] | null, chart: {keys: string[], started: boolean} | null, into: boolean, slots: ReturnType<typeof unitSlots>, readOnly: boolean}} Facts what the draw read from the family and the chart */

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
    if (doc) await doc.delete().catch((error) => console.warn(`${MODULE_ID} | ${uuid} could not be deleted`, error));
  }
}

/** What a press into a chart reads and writes on it, through lib's writers. */
const CHART = Object.freeze({
  rows: (host) => org.unitsOf(host),
  exists: async (uuid) => Boolean(await fromUuid(uuid).catch(() => null)),
  clear: (host, key) => org.setHolder(host, key, ""),
  edit: (host, key, fields) => org.editRow(host, key, { fields }),
  // A Roll that deleted the host it began on (a root group a village took apart) hands the chart on to the faction it wrote onto.
  after: async (host, run) => (run.deleted?.includes(host.uuid) && run.host ? (await fromUuid(run.host).catch(() => null)) ?? host : host),
  roll: rollOrganisation,
});

/** Open a faction a Roll made or wrote onto, on its Org chart tab: the window the Judge was in held a group the Roll deleted. */
async function showFaction(uuid) {
  const sheet = (uuid ? await fromUuid(uuid).catch(() => null) : null)?.sheet;
  if (!sheet) return;
  if (sheet.tabGroups) sheet.tabGroups.primary = "orgChart";
  sheet.render(true);
}

/** The places a group may be put on a roster of: the world's that this seat owns. */
function placesOf() {
  return [...(game.actors ?? [])]
    .filter((a) => isLocation(a) && Array.isArray(a.system?.roster) && a.isOwner)
    .map((a) => ({ uuid: a.uuid, name: a.name }))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/**
 * The Leaders and Village tables a Roll may read in place of what the variant's page prints: the role each plays and the source an empty socket stands for.
 * @type {{key: string, role: "leaders" | "village", own: string}[]}
 */
const SOURCES = [{ key: "leaderSource", role: "leaders", own: "" }, { key: "villageSource", role: "village", own: "page" }];
/** The source a filled socket stands for. */
const FROM_TABLE = "table";

/** The table one of those sockets takes, as its list offers it. */
const sourceTable = (role) => ({ uuid: rulesTableUuid(ORGANISATION_DOC, ORGANISATION_TABLES[role]), name: say(`generator.${role}.table`), img: "icons/svg/d20-grey.svg" });

/**
 * The Leaders and Village sockets, one for each table that is imported.
 * @param {ReturnType<typeof importedOrganisation>} organisation
 * @param {Record<string, string>} picked the source by socket key
 * @param {boolean} editable
 */
function sourceSockets(organisation, picked, editable) {
  return SOURCES.filter(({ role }) => organisation[role].rows.length).map(({ key, role }) => socketView({
    key, legend: say(`generator.${role}Label`), icon: "fa-table-list", hint: say(`generator.${role}.drop`), editable, listed: true,
    ...(picked[key] === FROM_TABLE ? sourceTable(role) : {}),
  }));
}

/**
 * The Units section's rows: each empty unit row of the chart with the shares and troops the line offers it and what the Judge picked beforehand.
 * @param {ReturnType<typeof unitSlots>} slots
 * @param {Described | null} described
 * @param {Record<string, UnitPick>} picks by row key
 */
function unitRowsOf(slots, described, picks) {
  return slots.map((s) => {
    const unit = described?.slotUnits?.[s.key];
    const unsure = !unit?.sure && !s.kind;
    const pick = picks[s.key] ?? {};
    const shared = !unsure && (described?.shares ?? []).length > 0;
    const troops = shared && Boolean(described?.special) && pick.shareKind === described?.special;
    return {
      key: s.key,
      label: s.label,
      unsure,
      shared,
      troops,
      shares: (described?.shares ?? []).map((o) => ({ key: o.key, label: o.label, selected: o.key === pick.shareKind })),
      troopOptions: (described?.troops ?? []).map((o) => ({ key: o.key, label: o.offBands ? `${o.label} · ${game.i18n.localize("ACKS-LIB.org.edit.offBands")}` : o.label, selected: o.key === pick.troop })),
      word: unit?.word ?? "",
      pick,
      shareLabel: say("generator.unitShareOf", { name: s.label }),
      troopLabel: say("generator.unitTroopOf", { name: s.label }),
      dieLabel: say("generator.unitDie", { name: s.label }),
    };
  });
}

/** The Group generator window. */
export class GroupGenerator extends RulesMixin(WatchMixin(HandlebarsApplicationMixin(ApplicationV2))) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    id: "acks-extras-group-generator-{id}",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-gen", "acks-extras-flush", "acks-extras-beside", "acks-extras-win--board", "acks-extras-win--tall"],
    window: { icon: "fa-solid fa-people-group", resizable: true },
    form: { handler: GroupGenerator.#onSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: { ...monsterSets.generate.actions({ generate: GroupGenerator.#onGenerate, slotRoll: GroupGenerator.#onSlotRoll }), recipe: GroupGenerator.#onRecipe },
  };

  static TABS = { primary: { tabs: [{ id: "what" }, { id: "where" }, { id: "choices" }, { id: "units" }], initial: "what", labelPrefix: "ACKS-MONSTERS.generator.tab" } };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    what: { template: `${T}/group-generator.hbs` },
    where: { template: `${T}/group-generator-where.hbs` },
    choices: { template: `${T}/group-generator-choices.hbs` },
    units: { template: `${T}/group-generator-units.hbs` },
    beside: { template: `${T}/group-generator-reading.hbs` },
    footer: { template: `${T}/group-generator-footer.hbs` },
  };

  /** Templates loaded whole by uuid; an index row carries no `system`. */
  #loaded = new Map();
  /** The drop zones' DragDrop instances, built once; each render binds them to the new element. */
  #drops;
  #source = "";
  #dropped = [];
  #family = null;
  /** The creature the window stands on where it has no family template: a lone monster. */
  #lone = null;
  #variant = "";
  #filter = "";
  #name = "";
  #folder = "";
  #context = defaultRollContext();
  #state = GENERATOR_STATES[0];
  #scope = "all";
  /** Where the Leaders and Village come from, by socket key. */
  #sources = Object.fromEntries(SOURCES.map(({ key, own }) => [key, own]));
  #ticked = Object.fromEntries(GENERATOR_RULES.map((k) => [k, true]));
  #choices = { branch: {} };
  #status = "";
  #busy = false;
  #host = null;
  #rowKey = "";
  #root = "";
  /** The chart's family stands fixed while the press goes into the chart. */
  #fixed = false;
  #where = "new";
  /** Whether the press at the last draw goes into the chart: the pick, and a chart with a card to fill. */
  #into = false;
  #cards = "all";
  #place = "";
  /**
   * The picks of each unit row, by row key, as the Units section holds them.
   * @type {Record<string, UnitPick>}
   */
  #units = {};
  /** What a press tells each unit row, read at the last draw. */
  #unitPicks = {};
  /** The rules the family on the window has an axis for, read at the last draw. */
  #carried = { troops: false, traits: false, gear: false };
  /**
   * What the draw read from the family and the chart, which the reading and the footer build on.
   * @type {Facts}
   */
  #facts = { family: null, lone: null, variants: [], variant: null, chart: null, into: false, slots: [], readOnly: false };
  /**
   * What the reading and the footer share of one render: the line read for the picks and the reason it cannot be pressed.
   * @type {RenderMemo<LineRead>}
   */
  #read = new RenderMemo();

  /**
   * @param {object} [options]
   * @param {string} [options.source] the uuid of the family template (or lone monster) the window opens on; a creature given to `openGroupGenerator` is resolved to one of them
   * @param {Actor|null} [options.family] that template or monster, loaded whole, where the opener has it
   * @param {string} [options.variant] the variant it opens on
   * @param {"dungeon"|"wilderness"} [options.context] the line it opens on, else the viewed scene's
   * @param {"wandering"|"lair"|"chance"} [options.state]
   * @param {Object<string, boolean>} [options.rules] the optional rules ticked
   * @param {object} [options.choices] the choices where the page is silent
   * @param {Actor|null} [options.host] the chart's host: the window then offers to fill it
   * @param {string} [options.rowKey] the card the window is opened on
   * @param {string} [options.root] the key a group's cut chart is rooted at, so the window fills that branch and no more
   * @param {boolean} [options.fixed] the family is the one the chart began with
   */
  constructor({ source = "", family = null, variant = "", context = "", state = "", rules = null, choices = null, host = null, rowKey = "", root = "", fixed = false, ...options } = {}) {
    super(options);
    this.#host = host;
    this.#rowKey = rowKey;
    this.#root = root;
    this.#source = source;
    this.#variant = variant;
    this.#fixed = Boolean(host) && Boolean(source) && fixed;
    if (family) {
      this.#loaded.set(family.uuid, family);
      if (family.type !== TEMPLATE_TYPE) this.#dropped.push({ uuid: family.uuid, name: family.name });
    }
    if (host) {
      this.#where = "into";
      this.#cards = rowKey ? "card" : "all";
    }
    if (GENERATOR_CONTEXTS.includes(context)) this.#context = context;
    if (GENERATOR_STATES.includes(state)) this.#state = state;
    for (const key of GENERATOR_RULES) if (typeof rules?.[key] === "boolean") this.#ticked[key] = rules[key];
    if (choices && typeof choices === "object") this.#choices = { branch: {}, ...choices };
  }

  /** @override */
  get title() {
    return say("generator.title");
  }

  /** @override — a chart's host a unit row's own press changed, and a family the recipe editor changed, are read again. */
  _watchList() {
    return [["updateActor", (actor) => {
      if (this.#host && actor.uuid === this.#host.uuid) return true;
      if (actor.uuid !== this.#source) return false;
      this.#loaded.set(actor.uuid, actor);
      return true;
    }]];
  }

  /**
   * The pages carry the window's fields, so their roots hear its change and input; the first two also bind their drop zones, and the first applies the family filter.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {object} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (!element.classList.contains("tab")) return;
    element.addEventListener("change", (event) => this.#onChange(event));
    element.addEventListener("input", (event) => this.#onInput(event));
    if (partId === "choices") this.#bindSources(element);
    if (partId === "what") this.#applyFilter(element);
    if (partId !== "what" && partId !== "where") return;
    this.#drops ??= [["[data-gen-drop]", (event) => this.#onDrop(event)], ["[data-gen-place-drop]", (event) => this.#onPlaceDrop(event)]].map(
      ([dropSelector, drop]) => new foundry.applications.ux.DragDrop.implementation({ dropSelector, callbacks: { drop } }),
    );
    for (const dragDrop of this.#drops) dragDrop.bind(element);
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
    else if (name === "where") this.#where = t.value;
    else if (name === "cards") this.#cards = t.value;
    else if (name === "place") this.#place = t.value;
    else if (name.startsWith("share-")) this.#units[name.slice("share-".length)] = { ...this.#units[name.slice("share-".length)], shareKind: t.value };
    else if (name.startsWith("troop-")) this.#units[name.slice("troop-".length)] = { ...this.#units[name.slice("troop-".length)], troop: t.value };
    else if (name.startsWith("rules-")) this.#ticked[name.slice("rules-".length)] = t.checked;
    else if (name.startsWith("choice-")) {
      const key = name.slice("choice-".length);
      if (key.startsWith("branch:")) this.#choices.branch[key.slice("branch:".length)] = t.value;
      else this.#choices[key] = t.value;
    } else return;
    this.#status = "";
    this.render();
  }

  /** Wire the Leaders and Village sockets: each takes its one table, and emptied goes back to the variant's own. */
  #bindSources(element) {
    const sockets = SOURCES.map(({ key, role, own }) => [key, {
      takes: (doc) => doc.uuid === sourceTable(role).uuid,
      refusal: say(`generator.${role}.refused`),
      choices: () => [sourceTable(role)],
      write: (uuid) => {
        this.#sources[key] = uuid ? FROM_TABLE : own;
        this.#status = "";
        this.render();
      },
    }]);
    bindSockets(element, Object.fromEntries(sockets), { editable: !this.#facts.readOnly });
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
  #applyFilter(root = this.element) {
    const needle = this.#filter.trim().toLowerCase();
    for (const option of root?.querySelectorAll('select[name="source"] option') ?? []) {
      option.hidden = Boolean(needle) && Boolean(option.value) && !option.textContent.toLowerCase().includes(needle);
    }
  }

  /** Take a family: load it whole and open on the variant asked for, else its first variant with a line. */
  #select(uuid, variant = "") {
    this.#source = uuid;
    this.#family = null;
    this.#lone = null;
    this.#variant = variant;
    this.#choices = { branch: {} };
    this.#status = "";
    this.render();
  }

  /** A template or a monster dropped on the What section: a template as it is, a monster as what it stands up as. */
  async #onDrop(event) {
    event.preventDefault();
    if (this.#fixed && this.#where === "into") return;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const doc = data?.type === "Actor" && data.uuid ? await fromUuid(data.uuid).catch(() => null) : null;
    const stood = standsUp(doc, CREATURE_TYPES) ? await resolveStandUp(doc) : null;
    if (!stood) {
      this.#status = say("generator.dropRefused");
      return this.render();
    }
    const taken = stood.kind === "lone" ? stood.monster : stood.template;
    this.#loaded.set(taken.uuid, taken);
    if (this.#dropped.every((d) => !(d.uuid === taken.uuid))) this.#dropped.push({ uuid: taken.uuid, name: taken.name });
    this.#select(taken.uuid, stood.variant ?? "");
  }

  /** A place dropped on the Standing at row: taken where it is one this seat may put a group on, else refused and said. */
  async #onPlaceDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const doc = data?.type === "Actor" && data.uuid ? await fromUuid(data.uuid).catch(() => null) : null;
    if (doc && placesOf().some((p) => p.uuid === doc.uuid)) this.#place = doc.uuid;
    else this.#status = say("generator.placeRefused");
    return this.render();
  }

  /** The chart the press goes into, read from the host as it stands: its rows, the cards a press fills and the unit rows. Null where the window is on no chart. */
  #chartFacts(family) {
    if (!this.#host) return null;
    const rows = org.unitsOf(this.#host);
    const hostGen = org.hostGenOf(this.#host);
    let view = org.orgChart(this.#host, { isGM: true });
    if (this.#root) view = subtreeView(view, this.#root);
    const keys = fillKeys({ view, rows, hostGen, rowKey: this.#cards === "card" ? this.#rowKey : "", familyUuid: family?.uuid ?? "" });
    return { rows, view, keys, started: view.rows.length > 0 };
  }

  /** The family template or lone monster the window stands on, loaded whole (an index row has no axes) and kept. */
  async #ensureFamily() {
    const held = this.#source ? this.#loaded.get(this.#source) ?? (await fromUuid(this.#source).catch(() => null)) : null;
    if (held) this.#loaded.set(this.#source, held);
    this.#lone = held && held.type !== TEMPLATE_TYPE ? held : null;
    this.#family = this.#lone ? null : held;
  }

  /**
   * The picked creature's own picture: a lone monster's, else the variant's, else the family's.
   * @param {Facts["variant"]} variant
   * @returns {string} "" where none has one, or nothing is picked
   */
  #picture(variant) {
    if (this.#lone) return ownPicture(this.#lone);
    const family = this.#family;
    const plate = /** @type {string | undefined} */ (family?.flags?.[MODULE_ID]?.plate);
    return family ? variant?.img || plate || ownPicture(family) : "";
  }

  /** The families the Family select lists: every template of the world and the library, by name, with a dropped one that neither holds. */
  #families() {
    const rows = libraryRows("Actor", (r) => r.type === TEMPLATE_TYPE, { redraw: this }).map((r) => ({ uuid: r.uuid, name: r.name }));
    for (const d of this.#dropped) if (rows.every((r) => !(r.uuid === d.uuid))) rows.push(d);
    return rows.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)).map((r) => ({ ...r, selected: r.uuid === this.#source }));
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.#ensureFamily();
    // A window on no chart has no unit rows to pick for.
    if (!this.#host) delete /** @type {{tabs?: Record<string, unknown>}} */ (context).tabs?.["units"];
    const family = this.#family;
    const lone = this.#lone;
    const variants = variantsOf(family);
    if (variants.every((v) => !(v.key === this.#variant))) this.#variant = openingVariant(variants);
    const variant = variants.find((v) => v.key === this.#variant) ?? null;
    const chart = this.#chartFacts(family);
    // A chart with cards but none this press can fill is not offered; the press then makes a new group.
    const intoOffered = !lone && Boolean(chart) && (!chart.started || chart.keys.length > 0);
    const into = this.#where === "into" && intoOffered;
    this.#into = into;
    const slots = into ? unitSlots(chart.keys, chart.rows, chart.view) : [];
    const carried = rulesCarried(family);
    const readOnly = into && !this.#host.isOwner;
    this.#carried = carried;
    this.#facts = { family, lone, variants, variant, chart, into, slots, readOnly };

    const families = this.#families();
    context.noFamilies = !families.length;
    context.source = this.#source;
    context.families = families;
    context.filter = this.#filter;
    context.variants = variants.map((v) => ({ key: v.key, label: v.hasLine ? v.label : say("generator.noLineMark", { label: v.label }), selected: v.key === this.#variant }));
    const standing = lone ?? family;
    context.head = { name: standing?.name ?? say("generator.title"), picture: this.#picture(variant), cite: templateCite(standing?.flags?.[MODULE_ID]?.cookbook) };
    context.headed = { name: context.head.name, img: context.head.picture };
    context.lone = Boolean(lone);
    context.name = this.#name;
    context.folder = this.#folder;
    context.folders = [...(game.folders ?? [])].filter((f) => f.type === "Actor").sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)).map((f) => ({ id: f.id, uuid: f.uuid, name: f.name, selected: f.id === this.#folder }));
    context.contexts = GENERATOR_CONTEXTS.map((key) => ({ key, label: say(`generator.context.${key}`), selected: key === this.#context }));
    context.states = GENERATOR_STATES.map((key) => ({
      key,
      label: key === "chance" && variant?.lairChance != null ? say("generator.state.chanceNamed", { n: variant.lairChance }) : say(`generator.state.${key}`),
      selected: key === this.#state,
    }));
    context.scopes = ["all", "top"].map((key) => ({ key, label: say(`generator.scope.${key}`), checked: key === this.#scope }));
    const cardChoice = Boolean(this.#host) && Boolean(this.#rowKey);
    context.chart = Boolean(this.#host);
    context.intoName = this.#host?.name ?? "";
    context.intoOffered = intoOffered;
    context.noEmpty = Boolean(chart) && !intoOffered ? say("generator.noEmpty") : "";
    context.whereNew = !into;
    context.whereInto = into;
    context.cardChoice = cardChoice && into;
    context.cards = ["all", "card"].map((key) => ({ key, label: say(`generator.cards.${key}`), checked: key === this.#cards }));
    context.fixed = this.#fixed && into;
    context.readOnly = readOnly;
    context.place = this.#place;
    context.places = placesOf().map((p) => ({ ...p, selected: p.uuid === this.#place }));
    return context;
  }

  /**
   * The line read for the picks made so far, and the reason it cannot be pressed: what the reading and the footer share of one render. Reads the imported organisation lines.
   * @returns {LineRead}
   */
  #lineRead() {
    return this._rulesShared(this.#read, () => {
      const { family, lone, variants, variant, slots } = this.#facts;
      const described = family && variant?.hasLine
        ? orgRollService.describe({ family, variant: this.#variant, context: this.#context, state: this.#state, rules: this.#ticked, chosen: this.#choices, ...this.#sources, slots: slots.map(({ key, depth, topKind }) => ({ key, depth, topKind })) })
        : null;
      return { described, reason: lone ? null : unavailableReason({ family, variants, variant: this.#variant, described }) };
    });
  }

  /**
   * The choices, the reading of what a press makes and the unit rows, or the footer's note and press, once the monsters document has settled; a load that failed says so where they would be.
   * @override
   * @param {string} partId
   * @param {PartContext} shared
   * @returns {Promise<PartContext>}
   */
  _prepareRulesPart(partId, shared) {
    if (!["choices", "units", "beside", "footer"].includes(partId)) return Promise.resolve(shared);
    const { described, reason } = this.#lineRead();
    return Promise.resolve(partId === "footer" ? this.#footPart({ ...shared }, reason) : this.#readingPart({ ...shared }, described, reason));
  }

  /**
   * The Choices, What it makes and Units sections.
   * @param {PartContext} context
   * @param {Described | null} described
   * @param {string | null} reason why the press is not offered
   * @returns {PartContext}
   */
  #readingPart(context, described, reason) {
    const { family, lone, variant, into, slots, readOnly } = this.#facts;
    const organisation = importedOrganisation();
    const carried = this.#carried;
    const units = unitRowsOf(slots, described, this.#units);
    this.#unitPicks = Object.fromEntries(units.filter((u) => !u.unsure).map((u) => [u.key, { shareKind: u.shared ? u.pick.shareKind ?? "" : "", troop: u.troops ? u.pick.troop ?? "" : "", kind: u.word }]));

    context.lone = Boolean(lone);
    context.loneMake = lone ? say("generator.lone", { name: lone.name }) : "";
    context.readOnly = readOnly;
    context.sockets = sourceSockets(organisation, this.#sources, !readOnly);
    context.rules = GENERATOR_RULES.filter((k) => carried[k]).map((key) => ({ key, label: say(`generator.rules.${key}`), checked: this.#ticked[key] !== false }));
    context.silent = described?.choices ?? [];
    context.choicesShown = !lone && Boolean(context.sockets.length || context.silent.length || context.rules.length);
    context.make = described?.make ?? null;
    context.documents = (described?.documents ?? []).map((d) => say(`generator.doc.${d.key}`)).join("; ");
    context.recipe = Boolean(family && variant?.hasLine);
    context.unavailable = reason ? say(`generator.unavailable.${reason}`) : "";
    context.units = units;
    context.unitsShown = into && units.length > 0;
    return context;
  }

  /**
   * The footer's status note and the primary press.
   * @param {PartContext} context
   * @param {string | null} reason why the press is not offered
   * @returns {PartContext}
   */
  #footPart(context, reason) {
    const { chart, into, readOnly } = this.#facts;
    const fills = into && chart ? chart.keys.length : 0;
    const label = !into || !chart?.started ? say("generator.generate") : say(fills === 1 ? "generator.fillOne" : "generator.fill", { n: fills });
    const unavailable = reason ? say(`generator.unavailable.${reason}`) : "";
    const held = readOnly ? say("generator.readOnly") : unavailable;
    context.foot = {
      note: this.#busy ? say("generator.rolling") : this.#status || held || say("generator.ready"),
      disabled: this.#busy || Boolean(reason) || readOnly,
      label,
    };
    return context;
  }

  /** The picks a press reads. */
  #picks() {
    return {
      name: this.#name, folder: this.#folder, variant: this.#variant, context: this.#context, state: this.#state, scope: this.#scope,
      ...this.#sources, choices: this.#choices, ticked: this.#ticked,
      placeUuid: this.#place, slots: this.#unitPicks,
    };
  }

  /** Fill the chart: the cards listed now (or the one row named), in the chart's own writers. */
  async #fill(keys) {
    return fillChart({ host: this.#host, keys, family: this.#family, picks: this.#picks(), carried: this.#carried, chart: CHART });
  }

  /** Enter in a field presses nothing. */
  static #onSubmit() {}

  /** Generate: make the group under the picks and open what came of it. A refusal leaves nothing and the window stays. */
  static async #onGenerate() {
    if (this.#busy || (!this.#family && !this.#lone)) return;
    this.#busy = true;
    this.#status = "";
    await this.render();
    const lone = this.#lone;
    const into = this.#into && !lone;
    const keys = into ? this.#chartFill() : [];
    if (into && !keys.length) {
      this.#busy = false;
      this.#status = say("generator.noEmpty");
      return this.render();
    }
    let result;
    try {
      if (lone) result = await makeLone({ monster: lone, picks: this.#picks(), make: makeEncounter, roll: rollEncounter, remove: removeAll });
      else if (into) result = await this.#fill(keys);
      else result = await makeGroup({ family: this.#family, picks: this.#picks(), carried: this.#carried, host: generateHost, roll: rollOrganisation, remove: removeAll });
    } catch (error) {
      console.warn(`${MODULE_ID} | the generator stopped`, error);
      result = { ok: false, reason: "failed" };
    }
    this.#busy = false;
    if (into) return this.#afterFill(result, { close: true });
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

  /** The cards a press into the chart fills: what the button is labelled with, read again at the press. */
  #chartFill() {
    return this.#chartFacts(this.#family)?.keys ?? [];
  }

  /**
   * What a press into the chart came to: a refusal is said in the status line and the window stays
   * (what was filled before it stays too); a success opens any faction a village was written
   * onto, says how many cards were filled and, for the whole press, closes the window.
   */
  async #afterFill(result, { close }) {
    if (!result.ok) {
      this.#status = refusalText(result.reason, result.name);
      if (result.filled) {
        ui.notifications.info(say("generator.filled", { n: result.filled }));
        this.#redrawCharts();
      }
      return this.render();
    }
    ui.notifications.info(say("generator.filled", { n: result.filled }));
    for (const uuid of new Set(result.runs.map((r) => r.faction).filter(Boolean))) await showFaction(uuid);
    this.#redrawCharts();
    if (close) return this.close();
    this.#status = "";
    return this.render();
  }

  /** Draw again every other window that shows this chart (a group's sheet reads its faction's rows, which no update of the group announces). */
  #redrawCharts() {
    const uuid = this.#host?.uuid;
    if (!uuid) return;
    for (const app of foundry.applications.instances.values()) {
      if (app !== this && app.element?.querySelector?.(`[data-org-host="${uuid}"]`)) app.render();
    }
  }

  /** A unit row's own die: write its picks and Roll that card alone, with everything beneath it; the window stays for the rest. */
  static async #onSlotRoll(_event, target) {
    const key = target.dataset.key;
    if (this.#busy || !this.#family || !this.#host || !key) return;
    this.#busy = true;
    await this.render();
    let result;
    try {
      result = await this.#fill([key]);
    } catch (error) {
      console.warn(`${MODULE_ID} | the generator stopped`, error);
      result = { ok: false, filled: 0, reason: "failed", runs: [] };
    }
    this.#busy = false;
    return this.#afterFill(result, { close: false });
  }

  /** Recipe…: the recipe editor on the variant, the copy a Roll reads. */
  static async #onRecipe() {
    if (!this.#family) return;
    const { openRecipeEditor } = await import("./recipe-editor.mjs");
    await openRecipeEditor(this.#family, { axisKey: "variant", optionKey: this.#variant });
  }
}

/**
 * Open the Group generator, on a family where one is given. Given a chart's `host`, it opens on
 * what the chart recorded: the family its first card began with (fixed), the variant, place,
 * state, rules and choices of that first Roll; what the caller names is kept over them. A `source`
 * that is a creature opens on what it stands up as (`resolveStandUp`): its family and variant
 * (the variant the caller names kept over it), or the lone monster itself; a source that is
 * neither a template nor a creature opens on none.
 * @param {ConstructorParameters<typeof GroupGenerator>[0]} [options]
 * @returns {Promise<GroupGenerator>}
 */
export async function openGroupGenerator(options = {}) {
  let given = options;
  if (options.source && !options.host && !options.family) {
    const doc = await fromUuid(options.source).catch(() => null);
    const stood = doc && doc.type !== TEMPLATE_TYPE && standsUp(doc, CREATURE_TYPES) ? await resolveStandUp(doc) : null;
    if (stood?.kind === "lone") given = { ...options, source: stood.monster.uuid, family: stood.monster };
    else if (stood) given = { ...options, source: stood.template.uuid, family: stood.template, variant: options.variant || stood.variant };
    else if (doc && doc.type !== TEMPLATE_TYPE) given = { ...options, source: "" };
  }
  if (options.host) {
    const rows = org.unitsOf(options.host);
    let view = org.orgChart(options.host, { isGM: true });
    if (options.root) view = subtreeView(view, options.root);
    const first = options.rowKey || emptyKeys(view)[0] || view.rows[0]?.key || "";
    const { family, defaults } = await familyOfRows(rows, first, fromUuid, org.hostGenOf(options.host));
    given = {
      ...(family ? { family, source: family.uuid, fixed: true } : {}),
      variant: defaults.variant ?? "",
      context: defaults.context ?? "",
      state: defaults.state ?? "",
      rules: defaults.rules ?? null,
      choices: defaults.choices ?? null,
      ...options,
    };
  }
  const app = new GroupGenerator(given);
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
    button.addEventListener("click", () => {
      void openGroupGenerator();
    });
    (root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root).append(button);
  });

  // The sidebar renders before `ready`, so the hook above misses its first pass.
  Hooks.once("ready", () => {
    if (ui.actors?.rendered && !ui.actors.element?.querySelector?.(".acks-extras-generator-open")) ui.actors.render();
  });
}
