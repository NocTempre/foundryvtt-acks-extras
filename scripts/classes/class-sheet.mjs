/* global game, foundry, fromUuid */
/**
 * The class CONSTRUCTOR sheet — the editable face of `acks-extras.class`.
 *
 * Composition-first: the overview picks chassis from the published set, the
 * awards tab configures fixed grants and ChoiceSpec offers, and the inventory
 * tab assembles the class's ability pool from what the world already carries
 * (imported or hand-made) — with plain inputs underneath as the fallback for
 * anything a picker cannot say. Imported documents open in the same sheet, so
 * review-and-tweak and from-scratch homebrew are one workflow.
 *
 * The tabs are Foundry's own (`static TABS`, the generic tab-navigation
 * partial inside the one `form` part): a press runs `changeTab`, which
 * toggles `.active` on the nav and the panes with no redraw, and `tabGroups`
 * keeps the last tab for as long as the sheet object lives. Every pane stays
 * in the DOM, so submitOnChange carries every field the sheet renders. An
 * array row renders only some of its fields and an array update replaces its
 * rows whole, so `_processFormData` fills the rest from the stored row.
 */
import { LIST_LOOKS } from "../lib/magic-vocab.mjs";
import { raceLookOf, TRAINING } from "../lib/looks.mjs";
import { MODULE_ID, LANG_PREFIX, CHASSIS_KEYS, CASTING_KINDS, REPERTOIRE_KINDS } from "./constants.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { dropBlank, onlyTicked } from "../lib/util.mjs";
import ClassData from "./class-data.mjs";
import { classByKey, classCredit, redrawClassReaders, refRow } from "./registry.mjs";
import { setClassTraining } from "./training.mjs";
import { classTrainingEffect, trainingOf, trainingTokens } from "./training-logic.mjs";
import { grantWords } from "../equipment/training-view.mjs";
import { SLOT_VOCAB } from "../lib/proficiency-strip.mjs";
import { SOURCE_FIELDS, armourOptionsFor, bindDropHighlight, rowActions } from "./sheet-helpers.mjs";
import { refOf, spellListOptions } from "./grants.mjs";
import { classesSets } from "./rules.mjs";
import { sourceOf, sourcePageOf } from "../lib/source-stamp.mjs";
import { levelCap } from "./level-cap.mjs";
import { raceItems, raceDocuments, raceForClass, applyBuilder } from "./builder.mjs";
import { builderFigures, pricedWordsOf, settledFigures } from "./builder-panel.mjs";
import { bindSkillLevels } from "./power-pick.mjs";
import { ROW_FIELDS, classLists } from "./class-lists.mjs";
import { inOrder, itemChoices, listSockets, listViews } from "./ref-sockets.mjs";
import { bindSockets, isRollTable, pickDocument, socketView } from "../lib/document-socket.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "../lib/bucket.mjs";
import { canBuildTemplates, linkTemplate, newTemplate } from "./template-packages.mjs";
import { readTemplates, templateTableOf } from "./starting-templates.mjs";
import { pathField, tableRows } from "./template-view.mjs";
import { openTemplate } from "./starting-template-sheet.mjs";
import { libraryRows } from "../lib/library.mjs";
import { CHOICE_SOURCES, CHOICE_FILTERS } from "../lib/choice-spec.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { ITEM_TYPE, RUNG_OUTCOMES, VALUE_ROUNDING } from "../lib/vocab.mjs";
import { KEY_ATTRIBUTES, REQUIREMENT_ATTRIBUTES } from "./attributes.mjs";
import { seesSecrets } from "../lib/secrets.mjs";
import { serialLane } from "../lib/lanes.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ShownRows } from "../lib/shown-rows.mjs";
import { MISSING_ICON, TabGroupsMixin } from "../lib/tab-groups.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/** The builder's pages, each a part of its own under its tab's id; all but the first wait for the builder to be on. */
const BUILDER_TABS = ["builder", "buildRace", "buildMagic", "buildSkills", "buildTrades", "buildPowers"];

const TAB_IDS = ["overview", "combat", "description", "source", ...BUILDER_TABS, "progression", "saves", "attack", "ladders", "awards", "offers", "paths", "casting", "spells", "inventory", "powers", "skills", "languages", "templates"];

/** The builder's running count, at the head of each of its pages. */
const BUILDER_SUM = `modules/${MODULE_ID}/templates/classes/class-builder-sum.hbs`;

/** What an inventory of the sheet is drawn from. */
const LIST_TEMPLATES = [BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE, ROW_FIELDS];

/** @type {Record<string, object>} The builder's parts, by tab id. */
const BUILDER_PARTS = Object.fromEntries(BUILDER_TABS.map((id) => [id, {
  template: `modules/${MODULE_ID}/templates/classes/class-${id === "builder" ? "sheet-builder" : id.replace("build", "builder-").toLowerCase()}.hbs`,
  templates: [BUILDER_SUM, ...LIST_TEMPLATES],
  // no-scroll: a part's classes, not a window's; the pane scrolls at its own root.
  classes: ["tab", "acks-extras-classes-tabpane", "acks-extras-classes-builder-part"],
  scrollable: [""],
}]));

/** Core's tab bar, the markup the module's ability sheets render through their `tabs` part. */
const TAB_NAV_PARTIAL = "templates/generic/tab-navigation.hbs";

/** Options list from a vocab enum, with the current value marked selected. */
const optionsOf = (enumObj, current, { blankLabel } = {}) => {
  const out = Object.entries(enumObj).map(([value, def]) => ({
    value,
    label: def.label,
    selected: value === current,
  }));
  if (blankLabel != null) out.unshift({ value: "", label: blankLabel, selected: !current });
  return out;
};

/** @typedef {{ref?: string, needs?: string, choice?: {refs?: string[]}|null}} RungRefs  The abilities a rung of the award ladder names. */

/**
 * The choices of what a rung rests on: every ability the ladder grants, offers or already rests on.
 * @param {unknown} awards the class's ladder
 * @param {(ref: string) => unknown} row an ability's index row by its reference, nothing where it does not resolve
 * @returns {(rung: unknown) => object[]} the options for one rung, its own marked
 */
function restsOnOptions(awards, row) {
  const rungs = /** @type {RungRefs[]|undefined} */ (awards) ?? [];
  /** @type {Record<string, {label: unknown}>} */
  const labels = {};
  const refs = new Set(rungs.flatMap((rung) => [rung.ref, rung.needs, ...(rung.choice?.refs ?? [])]));
  for (const ref of refs) {
    const held = /** @type {{name?: string, type?: string} | null} */ (ref ? row(ref) : null);
    if (ref && held?.type !== ITEM_TYPE.spell) labels[ref] = { label: held?.name ?? ref };
  }
  const blankLabel = game.i18n.localize(`${LANG_PREFIX}.sheet.awardRow.needsNone`);
  return (rung) => optionsOf(labels, /** @type {RungRefs} */ (rung).needs, { blankLabel });
}

/**
 * A select's options over the class's own ladders: a blank row, one per ladder
 * key, and the stored key itself when it names no ladder here, so a submit
 * never wipes a value the select could not show.
 */
const ladderOptionsOf = (ladders, current) => {
  const keys = (ladders ?? []).map((l) => l.key).filter(Boolean);
  if (current && !keys.includes(current)) keys.push(current);
  return [{ value: "", label: "—", selected: !current }, ...keys.map((key) => ({ value: key, label: key, selected: key === current }))];
};

/** A training's grants as a reader's words, for the line under each field; a style no key names stands as written. */
const trainingWords = (training) => {
  const t = game.i18n;
  const { words, unknown } = grantWords(trainingTokens(training?.weapons), (key) => t.localize(key));
  const styles = trainingTokens(training?.styles).map((s) => {
    const style = SLOT_VOCAB.styles.find((v) => v.key === s.toLowerCase());
    return style ? t.localize(style.label) : s;
  });
  const join = (list) => list.join(" · ");
  return { weapons: join(words), unknown: join(unknown), styles: join([...new Set(styles)]) };
};

/**
 * The context a part draws from: the shared pass's fields, and the builder pane's figures once its tables are in hand.
 * @typedef {foundry.applications.api.ApplicationV2.RenderContext & Partial<import("./builder-panel.mjs").BuilderFigures> & {builderSummary?: unknown, builderIssues?: string[]}} PartContext
 */

/**
 * A spellcasting tradition as the class stores it, in the fields the spell list's controls write.
 * @typedef {{spellList: string[], spellLevels: {ref: string, level: number}[], slots?: object[], pool?: object[]}} Tradition
 */

/**
 * Change a class's traditions, as stored, and write them; a `change` that returns false writes nothing.
 * @param {unknown} doc the class item
 * @param {number} index
 * @param {(tradition: Tradition) => boolean | void} change
 */
async function updateTradition(doc, index, change) {
  const item = /** @type {{system: {toObject: () => {casting?: Tradition[]}}, update: (changes: object) => Promise<unknown>}} */ (doc);
  const casting = item.system.toObject().casting ?? [];
  const tradition = casting[index];
  if (tradition && change(tradition) !== false) await item.update({ "system.casting": casting });
}

/**
 * A ladder's rungs as the sheet draws them, each with its choice of result.
 * @param {unknown} rungs
 */
const ladderRungs = (rungs) =>
  /** @type {{outcome?: string}[]} */ (rungs).map((rung, index) => ({ index, ...rung, outcomeOptions: optionsOf(RUNG_OUTCOMES, rung.outcome, { blankLabel: game.i18n.localize(`${LANG_PREFIX}.sheet.outcomeThrow`) }) }));

/** The class constructor sheet. */
export default class ClassSheet extends TabGroupsMixin(RulesMixin(HandlebarsApplicationMixin(ItemSheetV2))) {
  /** The drop zones' one handler, bound again to the nodes of each render. */
  #dragDrop = new foundry.applications.ux.DragDrop.implementation({
    dropSelector: "[data-accept-drop]",
    callbacks: { drop: this.#onDrop.bind(this) },
  });

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-classes-sheet", "acks-extras-win--sheet", "acks-extras-win--tall"],
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    window: { resizable: true },
    actions: {
      ...rowActions(() => ClassSheet.#ROW_DEFAULTS),
      ...classesSets.builder.actions({ builderDerive: ClassSheet.#onBuilderDerive }),
      templateOpen: ClassSheet.#onTemplateOpen,
      templateUnlink: ClassSheet.#onTemplateUnlink,
      templatePick: ClassSheet.#onTemplatePick,
      templateNew: ClassSheet.#onTemplateNew,
      showRow: ClassSheet.#onShowRow,
    },
  };

  static PARTS = {
    head: {
      template: `modules/${MODULE_ID}/templates/lib/window-head.hbs`,
    },
    tabs: { template: TAB_NAV_PARTIAL },
    form: {
      template: `modules/${MODULE_ID}/templates/classes/class-sheet.hbs`,
      templates: [SOURCE_FIELDS, `modules/${MODULE_ID}/templates/lib/row-list.hbs`, ...LIST_TEMPLATES],
      scrollable: [""],
    },
    ...BUILDER_PARTS,
    progression: {
      template: `modules/${MODULE_ID}/templates/classes/class-progression.hbs`,
      // no-scroll: a part's classes, not a window's; the pane scrolls at its own root.
      classes: ["tab", "acks-extras-classes-tabpane", "acks-extras-classes-builder-part"],
      scrollable: [""],
    },
  };

  /** The tabs' groups down the side (lib/tab-groups.mjs). */
  static TAB_GROUPS = [
    { id: "overview", icon: "fa-chess-rook", label: "ACKS-LIB.tabGroup.class", tabs: ["overview", "combat", "description", "source"] },
    { id: "builder", icon: "fa-gears", label: "ACKS-LIB.tabGroup.builder", tabs: BUILDER_TABS },
    { id: "levels", icon: "fa-stairs", label: "ACKS-LIB.tabGroup.levels", tabs: ["progression", "saves", "attack", "ladders", "awards", "offers", "paths"] },
    { id: "magic", icon: "fa-star-shooting acks-extras-gi--star-swirl", label: "ACKS-LIB.tabGroup.magic", tabs: ["casting", "spells"] },
    { id: "choices", icon: "fa-list-check", label: "ACKS-LIB.tabGroup.choices", tabs: ["inventory", "powers", "skills", "languages", "templates"] },
  ];

  static TAB_PAGES = true;

  /** The one tab group; core prepares `context.tabs` from it and keeps the active id in `tabGroups`. */
  static TABS = {
    primary: { tabs: TAB_IDS.map((id) => ({ id, label: `${LANG_PREFIX}.sheet.tab.${id}`, ...(id === "inventory" ? { icon: "fa-solid fa-hands" } : {}) })), initial: "overview" },
  };

  /** Training writes land in order: each edit rewrites the effect the last one left. */
  #trainingLane = serialLane();

  /** @type {import("./ref-sockets.mjs").RefList[]} the lists of documents this class holds, as last drawn */
  #lists = [];

  /** The template and the ladder shown beside their lists. */
  #shown = new ShownRows();

  /**
   * @this {ClassSheet}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   */
  static #onShowRow(_event, target) {
    this.#shown.show(this.element, target);
  }

  /**
   * The builder's later pages have a tab only while the builder is on; their parts stand empty until then.
   * @override
   * @param {string} group
   */
  _prepareTabs(group) {
    const on = Boolean(this.item.system.builder?.enabled);
    if (!on && BUILDER_TABS.slice(1).includes(this.tabGroups[group])) this.tabGroups[group] = "builder";
    /** @type {Record<string, unknown>} */
    const tabs = super._prepareTabs(group);
    return on ? tabs : Object.fromEntries(Object.entries(tabs).filter(([id]) => !BUILDER_TABS.slice(1).includes(id)));
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const sys = this.item.system;
    context.item = this.item;
    context.system = sys;
    context.editable = this.isEditable;
    context.canBuildTemplates = this.isEditable && canBuildTemplates(this.item);
    context.isStub = sys.isStub;
    // Rows whose experience the import could not read (a book that prints its
    // table as a picture): the sheet says so and points at the page, rather
    // than leaving blank cells that read as "no experience needed".
    context.xpUnread = !sys.isStub && (sys.levels ?? []).some((r) => r.level > 1 && r.xp == null);
    // `cite` is the page the notices name (the Judge's, else the import's); the field itself stays the Judge's, with the import's page as its placeholder.
    context.cite = sourcePageOf(this.item);
    // A class made by hand names no page, and one from a web post has only what the post prints: neither has titles left unread.
    context.titlesUnread = Boolean(context.cite) && !sys.isStub && !this.document.getFlag(MODULE_ID, "cookbook")?.url && (sys.levels ?? []).length > 0 && sys.levels.every((r) => !r.title);
    context.citePlaceholder = String(sourceOf(this.item).cite ?? "");
    // The same class in the other edition, where the library holds it: an
    // import stamps `cookbook.sibling` with its cookbook id, on the ACKS I
    // document and on the conversion alike, and the link shows only once that
    // document is there to open.
    const cookbook = this.document.getFlag(MODULE_ID, "cookbook");
    const siblingRow = cookbook?.sibling ? refRow(cookbook.sibling, redrawClassReaders) : null;
    context.sibling = siblingRow
      ? {
          ref: cookbook.sibling,
          name: siblingRow.name,
          label: game.i18n.localize(cookbook.edition === "acks1" ? `${LANG_PREFIX}.sheet.siblingAcks2` : `${LANG_PREFIX}.sheet.siblingAcks1`),
        }
      : null;
    // A class imported from a web post names its author and links the post.
    context.credit = classCredit(this.document);
    // The cap field says where its figure came from; a class with no cap
    // leaves the field blank and its tooltip is the class's page reference
    // alone. A builder class's figure is Derive's unless a hand typed over it,
    // and the sheet cannot tell the two apart, so it names both.
    const capKind = levelCap(sys) == null ? null : context.cite ? "capCiteTip" : sys.builder?.enabled ? "capBuiltTip" : "capHandTip";
    context.capTip = capKind ? game.i18n.format(`${LANG_PREFIX}.sheet.${capKind}`, { cite: context.cite }) : context.cite;
    // Ladders are read through the class key; a class with ladders and no key
    // has tables nothing can reach.
    context.keyWarning = !sys.key && (sys.ladders ?? []).length > 0 ? game.i18n.localize(`${LANG_PREFIX}.sheet.keyMissing`) : "";
    // A page that says something is missing shows it on its tab as well.
    if (context.isStub || context.xpUnread || context.titlesUnread) context.tabs.progression.icon = MISSING_ICON;
    if (context.keyWarning) context.tabs.source.icon = MISSING_ICON;
    // The keys `apply.mjs` reads a damage-bonus ladder by, offered wherever a
    // field must match a ladder key.
    context.ladderKeyHints = ["damageBonus", "meleeDamageBonus", "missileDamageBonus", "electedDamageBonus"];

    // Prose renders ENRICHED — an imported class holds its book text in the
    // field, and enrichment is what resolves the links and rolls written
    // alongside it — inside a toggled prose-mirror, the same view-then-edit
    // element the system's own sheets use. Never reach for the bare
    // TextEditor global.
    const enrich = (html) =>
      foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", {
        relativeTo: this.item,
        secrets: seesSecrets(),
      });
    context.prose = {};
    for (const field of ["description", "codeOfBehavior"]) {
      context.prose[field] = {
        html: await enrich(sys[field]),
        source: sys[field] ?? "",
      };
    }

    // --- overview ---
    const chassisBlank = game.i18n.localize(`${LANG_PREFIX}.sheet.ownTables`);
    // A chassis is named by the class that publishes it, when that class is in
    // the world or the library; its key stands in until it is.
    const chassis = Object.fromEntries(CHASSIS_KEYS.map((k) => [k, { label: classByKey(k)?.name ?? k }]));
    context.saveChassisOptions = optionsOf(chassis, sys.saveChassis, { blankLabel: chassisBlank });
    context.attackChassisOptions = optionsOf(chassis, sys.attackChassis, { blankLabel: chassisBlank });
    /** @type {{kind?: string, round?: string}} */
    const cleaves = sys.cleaves ?? {};
    const cleaveKind = cleaves.kind ?? "flat";
    context.cleaves = {
      kindOptions: ["flat", "perLevel"].map((value) => ({ value, label: game.i18n.localize(`${LANG_PREFIX}.sheet.cleaves.kind.${value}`), selected: value === cleaveKind })),
      byLevel: cleaveKind === "perLevel",
      roundOptions: optionsOf(VALUE_ROUNDING, cleaves.round, { blankLabel: "—" }),
    };
    context.keyAttributes = Object.entries(KEY_ATTRIBUTES).map(([value, def]) => ({
      value,
      label: def.label ?? value,
      checked: sys.keyAttributes?.has?.(value) ?? false,
    }));
    context.magicItemsAs = Object.entries(chassis).map(([value, { label }]) => ({ value, label, checked: (/** @type {string[] | undefined} */ (sys.magicItemsAs) ?? []).includes(value) }));
    context.requirements = (sys.requirements ?? []).map((row, index) => ({
      index,
      min: row.min,
      attrOptions: optionsOf(REQUIREMENT_ATTRIBUTES, row.attr, { blankLabel: "—" }),
    }));

    // --- builder (advanced mode) ---
    const b = /** @type {import("./builder-panel.mjs").BuilderState} */ (sys.builder ?? {});
    context.builderState = b;
    Object.assign(context, builderFigures(b, null));
    const races = await raceDocuments();
    const boundRace = raceForClass(this.item);
    context.raceLook = raceLookOf(/** @type {{key?: string, look?: string} | undefined} */ (boundRace?.system) ?? { key: sys.race });
    context.trainingLooks = TRAINING;
    context.builderRaces = raceItems().map((race) => {
      const value = refOf(race);
      return { value, label: race.name, selected: race === boundRace };
    });
    // The stored race stays an option whatever the list holds: a select with
    // none for it submits the first option and the next edit blanks the field.
    if (sys.race && !boundRace) context.builderRaces.unshift({ value: sys.race, label: sys.race, selected: true });
    context.raceUnresolved = Boolean(sys.race) && !boundRace && !races.failed?.length;
    // --- progression ---
    context.levels = (sys.levels ?? []).map((row, index) => ({ index, ...row }));
    context.saves = (sys.saves ?? []).map((row, index) => ({ index, ...row }));
    context.attack = (sys.attack ?? []).map((row, index) => ({ index, ...row }));
    /** @type {{index: number, key: string, label: string, values: unknown}[]} */
    const ladderRows = (sys.ladders ?? []).map((ladder, index) => ({
      index,
      key: ladder.key,
      label: ladder.label,
      values: ladderRungs(ladder.values ?? []),
    }));
    context.ladders = this.#shown.mark("ladders", ladderRows, (ladder) => (ladder.label === "" ? ladder.key : ladder.label));

    // --- what the class holds by reference: every ability, spell and language, as inventories ---
    const needsOptions = restsOnOptions(sys.awards, (ref) => refRow(ref, this));
    const castingRows = /** @type {{key: string, label: string}[]} */ (sys.casting ?? []);
    const listLabels = Object.fromEntries(castingRows.map(({ key, label }) => [key, { label: label || key }]));
    /** @type {(current: string) => {value: string, label: string, selected: boolean}[]} */
    const heldListOptions = (current) => optionsOf(listLabels, current, { blankLabel: game.i18n.localize(`${LANG_PREFIX}.sheet.awardRow.listOwn`) });
    this.#lists = inOrder(await classLists(sys, { lists: heldListOptions, ladders: (current) => ladderOptionsOf(sys.ladders, current), needs: needsOptions, rowOf: (ref) => refRow(ref, this) }), this);
    context.lists = listViews(this.#lists, this);
    context.spellLists = (sys.casting ?? []).map((_tradition, index) => context.lists[`spells-${index}`]);
    context.offers = (sys.awards ?? []).map((award, index) => ({
      index,
      kind: award.kind,
      atLevel: award.atLevel,
      note: award.note,
      choice: award.choice,
      needs: needsOptions(award),
      narrows: award.choice?.from === "classInventory",
      bucket: context.lists[`offer-${index}`] ?? null,
      fromOptions: optionsOf(CHOICE_SOURCES, award.choice?.from),
      filterOptions: optionsOf(CHOICE_FILTERS, award.choice?.filter),
      listOptions: spellListOptions(sys.casting, award.choice),
    })).filter(({ kind }) => kind === "choice");
    const tongues = this.item.getFlag(MODULE_ID, "tongues")?.race ?? "";
    context.tonguesRaces = raceItems().filter((race) => race.system.key).map((race) => ({ value: race.system.key, uuid: race.uuid, label: race.name, selected: race.system.key === tongues }));
    if (tongues && context.tonguesRaces.every(({ selected }) => !selected)) context.tonguesRaces.push({ value: tongues, uuid: "", label: tongues, selected: true });

    // --- casting ---
    context.casting = (sys.casting ?? []).map((t, index) => ({
      index,
      key: t.key,
      label: t.label,
      casterLevel: t.casterLevel,
      levelCapOptions: ladderOptionsOf(sys.ladders, t.levelCap),
      kindOptions: optionsOf(CASTING_KINDS, t.kind),
      repertoireOptions: optionsOf(REPERTOIRE_KINDS, t.repertoire, { blankLabel: "—" }),
      lookOptions: optionsOf(LIST_LOOKS, t.look, { blankLabel: game.i18n.localize(`${LANG_PREFIX}.sheet.casting.lookName`) }),
      costs: Object.entries(t.costs ?? {}).map(([key, value]) => ({ key, level: key.slice(1), value })),
      slots: (t.slots ?? []).map((row, rowIndex) => ({ index: rowIndex, ...row })),
      pool: (t.pool ?? []).map((row, rowIndex) => ({ index: rowIndex, ...row })),
    }));

    // --- paths: the groups of mutually exclusive options this class offers ---
    context.pathsEdit = (sys.paths ?? []).map((g, index) => ({
      index,
      key: g.key,
      label: g.label,
      note: g.note,
      options: (g.options ?? []).map((o, oIndex) => ({
        oIndex,
        key: o.key,
        label: o.label,
        note: o.note,
        weapons: (o.training?.weapons ?? []).join(", "),
        styles: (o.training?.styles ?? []).join(", "),
        words: trainingWords(o.training),
        // Precomputed the way every other select on this sheet is, so the
        // template needs no comparison helper and no `../../` climbing.
        armourOptions: armourOptionsFor(o.training?.armour),
      })),
    }));

    context.templates = await this.#templatesView();

    // --- training: the class document's own effect, edited as three fields
    // named outside `system` so the form's submit leaves them to the effect.
    const training = trainingOf(classTrainingEffect(this.item)?.changes ?? []);
    context.training = {
      weapons: training.weapons.join(", "),
      armour: training.armour,
      styles: training.styles.join(", "),
      armourOptions: armourOptionsFor(training.armour),
      words: trainingWords(training),
    };
    return context;
  }

  /** @override — a row's fields the form does not render keep their stored values. */
  _processFormData(event, form, formData) {
    const data = keepUnrenderedFields(super._processFormData(event, form, formData), this.item._source);
    delete data.training;
    for (const path of ["system.keyAttributes", "system.magicItemsAs", "system.builder.tradeoffs"]) onlyTicked(data, path);
    // The race is all the flag holds, so a blank one takes the flag with it.
    const tongues = `flags.${MODULE_ID}.tongues`;
    if (foundry.utils.getProperty(data, `${tongues}.race`) === "") foundry.utils.setProperty(data, tongues, "");
    dropBlank(data, tongues, this.item.getFlag(MODULE_ID, "tongues"));
    return data;
  }

  /** @override — an edit inside the training fieldset writes the class's effect, after the system update. */
  async _processSubmitData(event, form, submitData, options) {
    await super._processSubmitData(event, form, submitData, options);
    if (!event?.target?.closest?.("[data-class-training]")) return;
    const read = (name) => form.elements.namedItem(name)?.value ?? "";
    const training = { weapons: read("training.weapons"), armour: read("training.armour"), styles: read("training.styles") };
    await this.#trainingLane(() => setClassTraining(this.item, training)).catch((error) => console.error(error));
  }

  /** @override — reconstruct arrays before the model cleans the submit. */
  _prepareSubmitData(event, form, formData, updateData) {
    const data = super._prepareSubmitData(event, form, formData, updateData);
    if (data.system) data.system = ClassData.normalize(data.system);
    return data;
  }

  static async #onBuilderDerive() {
    await applyBuilder(this.item);
    this.render();
  }

  /**
   * The builder pane's figures that read the tables, once they have landed: the magic types, the tradeoffs, and the plan's summary and issues. The Progression page takes the words of a built class's experience the same way. A load that failed leaves the pane as a sheet with no tables draws it (`builderHasTables` false). Every other part is its stored data as it stands.
   * @override
   * @param {string} partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  _prepareRulesPart(partId, context) {
    const item = /** @type {import("./builder-panel.mjs").ClassItem} */ (this.item);
    if (partId === "progression") return Promise.resolve({ ...context, xpTip: pricedWordsOf(item) });
    if (!BUILDER_TABS.includes(partId) || !item.system.builder?.enabled) return Promise.resolve(context);
    return Promise.resolve({ ...context, ...settledFigures(item, item.system.builder) });
  }

  /** The Templates page: the table the class rolls on, and a row for each template it links. */
  async #templatesView() {
    const { templateTable = "" } = this.item.system;
    const templates = await readTemplates(this.item);
    const table = templateTableOf(this.item);
    // Redrawn with the table and the templates it shows, as they are edited in their own windows.
    for (const doc of [table, ...templates.map(({ bundle }) => bundle)]) if (doc) doc.apps[this.id] = this;
    const say = (key, data) => game.i18n.format(`${LANG_PREFIX}.sheet.templates.${key}`, data ?? {});
    const die = table?.formula || say("noDie");
    return {
      table: socketView({
        key: "templateTable", legend: say("rolledOn"), icon: "fa-table-list", uuid: templateTable, hint: say("dropTable"), editable: this.isEditable, listed: true,
        ...(table ? { caption: say("rolledCaption", { formula: die, n: table.results.size }) } : {}),
      }),
      die: table?.formula || say("roll"),
      path: templates.some(({ path }) => path) ? pathField(this.item, templates.find(({ path }) => path).path).label : "",
      rows: await tableRows(templates),
    };
  }

  /** The socket of the table the class rolls its templates on. */
  #tableSocket() {
    return {
      takes: isRollTable,
      refusal: game.i18n.localize(`${LANG_PREFIX}.sheet.templates.takesTable`),
      choices: async () => {
        await libraryRows("RollTable", () => true).pending;
        const rows = libraryRows("RollTable", () => true).map(({ uuid, name, img }) => ({ uuid, name, img: img ?? "" }));
        return rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      },
      write: async (uuid) => {
        await this.submit();
        await this.item.update({ "system.templateTable": uuid });
      },
    };
  }

  /** Open a template in its own window, a plain bundle a Judge linked too. */
  static async #onTemplateOpen(event, target) {
    // Loaded first: `fromUuidSync` of an idle compendium's document is an index row with no sheet.
    const doc = await fromUuid(target.dataset.uuid ?? "").catch(() => null);
    if (doc) await openTemplate(doc);
  }

  /** Take a template off the class's table; the template itself stays in the library. */
  static async #onTemplateUnlink(event, target) {
    await templateTableOf(this.item)?.deleteEmbeddedDocuments("TableResult", [target.dataset.result ?? ""]);
  }

  /** Add a template from the library's list. */
  static async #onTemplatePick() {
    const uuid = await pickDocument(game.i18n.localize(`${LANG_PREFIX}.sheet.templates.pick`), await itemChoices(({ type }) => type === ITEM_TYPE.bundle));
    const doc = uuid ? await fromUuid(uuid) : null;
    if (doc) await this.#addTemplate(doc);
  }

  /** Make a blank template on the class's table, and open it. */
  static async #onTemplateNew() {
    await this.submit();
    const doc = await newTemplate(this.item);
    await this.render();
    if (doc) await openTemplate(doc);
  }

  /** @param {Item} bundle put on the class's table, on the band after its last */
  async #addTemplate(bundle) {
    const templates = await readTemplates(this.item);
    if (templates.some(({ uuid }) => uuid === bundle.uuid)) {
      notifyGuidance("info", game.i18n.format(`${LANG_PREFIX}.sheet.templates.already`, { name: bundle.name }));
      return;
    }
    await this.submit();
    await linkTemplate(this.item, bundle);
    await this.render();
  }

  /**
   * Write the level a tradition lists a spell at; a blank box lists it at the spell's own.
   * @param {HTMLInputElement} input
   */
  async #writeListedLevel(input) {
    const { listLevel: ref = "", tradition: index } = input.dataset;
    await updateTradition(this.item, Number(index), (tradition) => {
      const others = tradition.spellLevels.filter((row) => row.ref !== ref);
      tradition.spellLevels = input.value === "" ? others : [...others, { ref, level: Number(input.value) }];
    });
  }

  /* Row templates a fresh array entry starts from; the schema's own initials
   * fill everything not named here. String lists push "" (a blank ref row).
   * Nested-array paths are keyed with N standing for any index
   * ("casting.N.slots"), matched after the live path's indices are erased. */
  static #ROW_DEFAULTS = {
    "levels": (sys) => ({ level: (sys.levels?.at(-1)?.level ?? 0) + 1 }),
    "saves": (sys) => ({ minLevel: (sys.saves?.at(-1)?.maxLevel ?? 0) + 1 }),
    "attack": (sys) => ({ minLevel: (sys.attack?.at(-1)?.maxLevel ?? 0) + 1 }),
    "awards": (sys) => ({ kind: "choice", atLevel: sys.awards?.at(-1)?.atLevel ?? 1 }),
    "requirements": () => ({}),
    "ladders": () => ({}),
    "casting": () => ({ key: "arcane", kind: "vancian" }),
    "paths": () => ({ key: "", label: "", options: [] }),
    "paths.N.options": () => ({ key: "", label: "", training: { weapons: [], armour: "", styles: [] } }),
    "casting.N.slots": () => ({ atLevel: 1 }),
    "casting.N.pool": () => ({ atLevel: 1 }),
    "builder.magic": () => ({ type: "", value: 0 }),
    "builder.trades": () => ({}),
  };

  /**
   * The window's own root lights the drop zone under a drag; it is bound once.
   * @override
   * @param {import("../lib/rules/rules-mixin.mjs").RulesContext} context
   * @param {import("../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    if (this.isEditable) bindDropHighlight(this.element);
  }

  /**
   * Bind the part's editors and drop zones; the inventory ACCEPTS ability items and nothing is offered.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {import("../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    bindSockets(element, { ...listSockets(this.#lists, this), templateTable: this.#tableSocket() }, { editable: this.isEditable });
    if (this.isEditable) this.#bindEditors(element);
  }

  /** @param {HTMLElement} element one part of the sheet */
  #bindEditors(element) {
    for (const input of element.querySelectorAll("input[data-list-level]")) {
      input.addEventListener("change", (event) => {
        event.stopPropagation();
        this.#writeListedLevel(/** @type {HTMLInputElement} */ (input)).catch(console.error);
      });
    }
    bindSkillLevels(element, this.item);
    this.#dragDrop.bind(element);
  }

  /** A bundle let go on the Templates page joins the class's table. Every list is a socket (`class-lists.mjs`). */
  async #onDrop(event) {
    event.stopPropagation();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const dropped = data?.type === "Item" && data.uuid ? await fromUuid(data.uuid) : null;
    if (dropped?.type === ITEM_TYPE.bundle) await this.#addTemplate(dropped);
    else notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.sheet.templates.takesBundle`));
  }
}
