/* global game, foundry, fromUuid, fromUuidSync, ui */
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
import { MODULE_ID, LANG_PREFIX, CHASSIS_KEYS, CASTING_KINDS, REPERTOIRE_KINDS } from "./constants.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { dropBlank } from "../lib/util.mjs";
import { pathGroups } from "./paths.mjs";
import { AWARD_KINDS } from "./class-data.mjs";
import ClassData from "./class-data.mjs";
import { classByKey, classCredit, redrawClassReaders, refName, refRow } from "./registry.mjs";
import { setClassTraining } from "./training.mjs";
import { classTrainingEffect, trainingOf, trainingTokens } from "./training-logic.mjs";
import { grantWords } from "../equipment/training-view.mjs";
import { SLOT_VOCAB } from "../lib/proficiency-strip.mjs";
import { armourOptionsFor, bindDropHighlight, rejectDrop, rowActions } from "./sheet-helpers.mjs";
import { refOf } from "./grants.mjs";
import { classesSets } from "./rules.mjs";
import { sourceOf, sourcePageOf } from "../lib/source-stamp.mjs";
import { levelCap } from "./level-cap.mjs";
import { dieSpan, templateDie } from "./chargen-values.mjs";
import { raceItems, raceDocuments, raceForClass, applyBuilder } from "./builder.mjs";
import { builderFigures, settledFigures } from "./builder-panel.mjs";
import { skillLevel } from "./builder-powers.mjs";
import { addPower, askPower, bindSkillLevels, dropPower } from "./power-pick.mjs";
import { canBuildTemplates, materializeTemplates, detachTemplatePackages, unbindTemplateRow, stripRepresented, warmTemplateBundles, warmBundleRows } from "./template-packages.mjs";
import { CHOICE_SOURCES, CHOICE_FILTERS } from "../lib/choice-spec.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { ITEM_TYPE, RUNG_OUTCOMES, VALUE_ROUNDING } from "../lib/vocab.mjs";
import { KEY_ATTRIBUTES, REQUIREMENT_ATTRIBUTES } from "./attributes.mjs";
import { listedLevel } from "../magic/spell-logic.mjs";
import { seesSecrets } from "../lib/secrets.mjs";
import { serialLane } from "../lib/lanes.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { describedPart } from "../lib/bundles.mjs";
import { ShownRows } from "../lib/shown-rows.mjs";
import { TabGroupsMixin } from "../lib/tab-groups.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/** The builder's pages, each a part of its own under its tab's id; all but the first wait for the builder to be on. */
const BUILDER_TABS = ["builder", "buildMagic", "buildSkills", "buildTrades", "buildPowers"];

const TAB_IDS = ["overview", "combat", "description", ...BUILDER_TABS, "progression", "saves", "attack", "ladders", "awards", "paths", "casting", "spells", "inventory", "powers", "skills", "languages", "templates"];

/** The builder's running count, at the head of each of its pages. */
const BUILDER_SUM = `modules/${MODULE_ID}/templates/classes/class-builder-sum.hbs`;

/** @type {Record<string, object>} The builder's parts, by tab id. */
const BUILDER_PARTS = Object.fromEntries(BUILDER_TABS.map((id) => [id, {
  template: `modules/${MODULE_ID}/templates/classes/class-${id === "builder" ? "sheet-builder" : id.replace("build", "builder-").toLowerCase()}.hbs`,
  templates: [BUILDER_SUM],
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
 * @param {(ref: string) => unknown} name an ability's name by its reference, nothing where it does not resolve
 * @returns {(rung: unknown) => object[]} the options for one rung, its own marked
 */
function restsOnOptions(awards, name) {
  const rungs = /** @type {RungRefs[]|undefined} */ (awards) ?? [];
  /** @type {Record<string, {label: unknown}>} */
  const labels = {};
  const refs = new Set(rungs.flatMap((rung) => [rung.ref, rung.needs, ...(rung.choice?.refs ?? [])]));
  for (const ref of refs) if (ref) labels[ref] = { label: name(ref) ?? ref };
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

/**
 * The spells a tradition lists, each with the level the class lists it at.
 * @param {unknown} row the tradition
 * @param {object} sheet the sheet a late name redraws
 */
const spellRows = (row, sheet) => {
  const tradition = /** @type {Tradition} */ (row);
  return tradition.spellList.map((ref, index) => ({ index, ref, name: ref ? refName(ref, sheet) : null, level: listedLevel(tradition, ref) }));
};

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
      ...rowActions(() => ClassSheet.#ROW_DEFAULTS, (path) => (path === "templates" ? classesSets.chargen.load() : undefined)),
      ...classesSets.builder.actions({ builderDerive: ClassSheet.#onBuilderDerive }),
      builderPickPower: ClassSheet.#onBuilderPickPower,
      templatesBuild: ClassSheet.#onTemplatesBuild,
      templatesDetach: ClassSheet.#onTemplatesDetach,
      templateOpen: ClassSheet.#onTemplateOpen,
      templateUnbind: ClassSheet.#onTemplateUnbind,
      listSpellDelete: ClassSheet.#onListSpellDelete,
      showRow: ClassSheet.#onShowRow,
    },
  };

  static PARTS = {
    head: {
      template: `modules/${MODULE_ID}/templates/classes/class-sheet-head.hbs`,
    },
    tabs: { template: TAB_NAV_PARTIAL },
    form: {
      template: `modules/${MODULE_ID}/templates/classes/class-sheet.hbs`,
      templates: [`modules/${MODULE_ID}/templates/lib/row-list.hbs`],
      scrollable: [""],
    },
    ...BUILDER_PARTS,
  };

  /** The tabs' groups down the side (lib/tab-groups.mjs). */
  static TAB_GROUPS = [
    { id: "overview", icon: "fa-chess-rook", label: "ACKS-LIB.tabGroup.overview", tabs: ["overview", "combat", "description"] },
    { id: "builder", icon: "fa-gears", label: "ACKS-LIB.tabGroup.builder", tabs: BUILDER_TABS },
    { id: "levels", icon: "fa-stairs", label: "ACKS-LIB.tabGroup.levels", tabs: ["progression", "saves", "attack", "ladders", "awards", "paths"] },
    { id: "magic", icon: "fa-wand-sparkles", label: "ACKS-LIB.tabGroup.magic", tabs: ["casting", "spells"] },
    { id: "choices", icon: "fa-list-check", label: "ACKS-LIB.tabGroup.choices", tabs: ["inventory", "powers", "skills", "languages", "templates"] },
  ];

  /** The one tab group; core prepares `context.tabs` from it and keeps the active id in `tabGroups`. */
  static TABS = {
    primary: { tabs: TAB_IDS.map((id) => ({ id, label: `${LANG_PREFIX}.sheet.tab.${id}` })), initial: "overview" },
  };

  /** Training writes land in order: each edit rewrites the effect the last one left. */
  #trainingLane = serialLane();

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
    context.canBuildTemplates = canBuildTemplates(this.item);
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
    // An experience column the import priced from the class's build names the
    // build it came from, while it still holds the priced figure at 2nd level.
    const build = this.document.getFlag(MODULE_ID, "xpBuild");
    const second = (sys.levels ?? []).find((r) => r.level === 2)?.xp;
    context.xpTip
      = build && second === build.base
        ? game.i18n.format(`${LANG_PREFIX}.sheet.xpBuildTip`, {
            ...build,
            magic: build.magic || game.i18n.localize(`${LANG_PREFIX}.sheet.xpBuildNoMagic`),
          })
        : "";
    // Ladders are read through the class key; a class with ladders and no key
    // has tables nothing can reach.
    context.keyMissing = !sys.key && (sys.ladders ?? []).length > 0;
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
    context.builderRaces = raceItems().map((race) => {
      const value = refOf(race);
      return { value, label: race.name, selected: race === boundRace };
    });
    // The stored race stays an option whatever the list holds: a select with
    // none for it submits the first option and the next edit blanks the field.
    if (sys.race && !boundRace) context.builderRaces.unshift({ value: sys.race, label: sys.race, selected: true });
    context.raceUnresolved = Boolean(sys.race) && !boundRace && !races.failed?.length;
    context.builderPowers = (b.powers ?? []).map((p, index) => ({
      index,
      ...p,
      refName: refName(p.ref, this),
    }));
    context.builderSkills = (b.thievery?.skills ?? []).map((ref, index) => ({
      index,
      ref,
      name: refName(ref, this),
      atLevel: skillLevel(/** @type {import("./builder-powers.mjs").Builder} */ (b), ref),
    }));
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

    // --- languages (RR §I.10): what the class speaks, and how many it may
    // still choose. The race's own list adds to this at grant time. ---
    context.languageRows = (sys.languages?.granted ?? []).map((ref, index) => ({ index, ref }));
    context.tonguesRace = this.item.getFlag(MODULE_ID, "tongues")?.race ?? "";

    // --- awards ---
    const needsOptions = restsOnOptions(sys.awards, (ref) => refName(ref, this));
    context.awards = (sys.awards ?? []).map((award, index) => ({
      index,
      atLevel: award.atLevel,
      ref: award.ref,
      name: award.name,
      note: award.note,
      isChoice: award.kind === "choice",
      kindOptions: optionsOf(AWARD_KINDS, award.kind),
      refName: refName(award.ref, this),
      needsOptions: needsOptions(award),
      choice: award.choice,
      choiceRefs: (award.choice?.refs ?? []).map((ref, ri) => ({ index: ri, ref, name: refName(ref, this) })),
      fromOptions: optionsOf(CHOICE_SOURCES, award.choice?.from),
      filterOptions: optionsOf(CHOICE_FILTERS, award.choice?.filter),
    }));

    // --- inventory ---
    const resolveList = (refs) =>
      (refs ?? []).map((ref, index) => ({ index, ref, name: refName(ref, this) }));
    context.inventory = {
      classProfs: resolveList(sys.inventory?.classProfs),
      powers: resolveList(sys.inventory?.powers),
      skills: (sys.inventory?.skills ?? []).map((row, index) => ({
        index,
        ref: row.ref,
        ladderKey: row.ladderKey,
        name: refName(row.ref, this),
      })),
    };
    context.unresolvedProfs = sys.unresolvedProfs ?? [];

    // --- casting ---
    context.casting = (sys.casting ?? []).map((t, index) => ({
      index,
      key: t.key,
      label: t.label,
      casterLevel: t.casterLevel,
      levelCapOptions: ladderOptionsOf(sys.ladders, t.levelCap),
      kindOptions: optionsOf(CASTING_KINDS, t.kind),
      repertoireOptions: optionsOf(REPERTOIRE_KINDS, t.repertoire, { blankLabel: "—" }),
      // The list the picker narrows to, and the level the class lists each spell at.
      spellListCount: (t.spellList ?? []).length,
      spellRows: spellRows(t, this),
      slots: (t.slots ?? []).map((row, rowIndex) => ({ index: rowIndex, ...row })),
      pool: (t.pool ?? []).map((row, rowIndex) => ({ index: rowIndex, ...row })),
    }));

    // --- paths: the groups of mutually exclusive options this class offers.
    // A `templates` group is shown with the rows it POINTS AT, so the sheet
    // says plainly that the eight starting templates are one of these groups
    // and not a separate mechanism.
    // The RAW rows are what the form edits (indices are the write paths); the
    // resolved ones are what a `templates` group has instead of options of its
    // own, and are shown read-only because the rows are edited on their own tab.
    const resolved = pathGroups(sys);
    context.pathsEdit = (sys.paths ?? []).map((g, index) => {
      const fromTemplates = g.source === "templates";
      return {
        index,
        key: g.key,
        label: g.label,
        note: g.note,
        source: g.source ?? "",
        fromTemplates,
        // A templates group borrows the rows; an authored one owns its options.
        borrowed: fromTemplates ? (resolved[index]?.options ?? []) : null,
        options: fromTemplates
          ? []
          : (g.options ?? []).map((o, oIndex) => ({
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
      };
    });

    // --- templates ---
    await warmTemplateBundles(sys.templates);
    /** @type {{rollMin?: number, rollMax?: number, name: string}[]} */
    const templateRows = (sys.templates ?? []).map((t, index) => {
      const bundleDoc = t.bundle ? fromUuidSync(t.bundle) : null;
      const leftovers = [
        ...(t.abilities ?? []).map((a) => a.name || a.ref),
        ...(t.items ?? []).map((it) => it.name || it.ref),
        ...(t.spells ?? []).map((s) => s.name || s.uuid),
      ].filter(Boolean);
      return {
        index,
        rollMin: t.rollMin,
        rollMax: t.rollMax,
        name: t.name,
        annotation: t.annotation,
        caste: t.caste,
        gp: t.gp,
        sp: t.sp,
        enc: t.enc,
        bundle: t.bundle,
        bundleName: bundleDoc?.name ?? null,
        bundleMissing: Boolean(t.bundle) && !bundleDoc,
        bundleContents: (bundleDoc?.system?.itemList ?? []).map((r) =>
          (r.quantity || 1) > 1 ? `${r.name} ×${r.quantity}` : r.name,
        ),
        // The printed entries always stay on the row; when a package is bound
        // they are the RECORD and the fallback, not what applies.
        leftoverNames: t.bundle ? leftovers.join(", ") : "",
        abilities: (t.abilities ?? []).map((a, ai) => ({
          index: ai,
          ...a,
          refName: refName(a.ref, this),
        })),
        items: (t.items ?? []).map((it, ii) => ({
          index: ii,
          ...it,
          // A `name:` reference is matched at build time and names nothing yet.
          refByName: it.ref?.startsWith("name:") ? it.ref.slice(5) : null,
          refName: it.ref && !it.ref.startsWith("name:") ? refName(it.ref, this) : null,
        })),
        spells: (t.spells ?? []).map((s, si) => ({
          index: si,
          ...s,
          uuidName: s.uuid ? (fromUuidSync(s.uuid)?.name ?? null) : null,
        })),
      };
    });
    context.templatesEdit = this.#shown.mark("templates", templateRows, (row) => [[row.rollMin, row.rollMax].filter((n) => n != null).join("–"), row.name].filter(Boolean).join(" "));
    const tableDoc = sys.templateTable ? fromUuidSync(sys.templateTable) : null;
    context.templateTable = tableDoc ? { name: tableDoc.name, uuid: tableDoc.uuid } : null;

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
    dropBlank(data, `flags.${MODULE_ID}.tongues.race`, this.item.getFlag(MODULE_ID, "tongues")?.race);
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

  /** Ask for a power of the library and put it on the builder with its own cost. */
  static async #onBuilderPickPower() {
    await /** @type {foundry.applications.api.ApplicationV2} */ (this).submit();
    await addPower(this.item, await askPower());
  }

  static async #onBuilderDerive() {
    await applyBuilder(this.item);
    this.render();
  }

  /**
   * The builder pane's figures that read the tables, once they have landed: the magic types, the tradeoffs, and the plan's summary and issues. A load that failed leaves the pane as a sheet with no tables draws it (`builderHasTables` false). Every other part is its stored data as it stands.
   * @override
   * @param {string} partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  _prepareRulesPart(partId, context) {
    const item = /** @type {import("./builder-panel.mjs").ClassItem} */ (this.item);
    if (!BUILDER_TABS.includes(partId) || !item.system.builder?.enabled) return Promise.resolve(context);
    return Promise.resolve({ ...context, ...settledFigures(item, item.system.builder) });
  }

  /** Materialize this class's template packages (bundles, contents, table). */
  static async #onTemplatesBuild() {
    const report = await materializeTemplates(this.item);
    ui.notifications?.info(
      game.i18n.format(`${LANG_PREFIX}.sheet.templates.package.buildDone`, {
        created: report.created.length,
        relinked: report.relinked.length,
        skipped: report.skippedEdited.length,
      }),
    );
    if (report.tableLeft) notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.sheet.templates.package.tableLeft`));
    // A weapon nothing could identify is worth its own warning: the build
    // reports success, the item looks complete, and the only symptom is a
    // proficiency badge on a character sheet built from it weeks later.
    if (report.unidentified.length) {
      notifyGuidance("warn",
        game.i18n.format(`${LANG_PREFIX}.sheet.templates.package.unidentified`, {
          items: report.unidentified.join(", "),
        }),
      );
    }
    this.render();
  }

  /** Detach every package: the class applies from its printed entries again. */
  static async #onTemplatesDetach() {
    await detachTemplatePackages(this.item);
    ui.notifications?.info(game.i18n.localize(`${LANG_PREFIX}.sheet.templates.package.detachDone`));
    this.render();
  }

  /** Open a linked document (a template's bundle, or the template table). */
  static async #onTemplateOpen(event, target) {
    const uuid = target.dataset.uuid ?? "";
    // Loaded first: `fromUuidSync` of an idle compendium's document is an index row with no sheet.
    const doc = uuid ? await fromUuid(uuid).catch(() => null) : null;
    doc?.sheet?.render(true);
  }

  /** Detach a row's bundle — what it carried is written back onto the row, which applies from its own entries again. */
  static async #onTemplateUnbind(event, target) {
    const index = Number(target.dataset.index);
    if (!Number.isInteger(index)) return;
    const templates = foundry.utils.deepClone(this.item.system.toObject().templates ?? []);
    if (!templates[index]) return;
    await unbindTemplateRow(templates[index]);
    await this.item.update({ "system.templates": templates });
  }

  /**
   * Take one spell, and the level it is listed at, off a tradition's list.
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #onListSpellDelete(event, target) {
    await this.submit();
    await updateTradition(this.item, Number(target.dataset.tradition), (tradition) => {
      const [ref] = tradition.spellList.splice(Number(target.dataset.index), 1);
      tradition.spellLevels = tradition.spellLevels.filter((row) => row.ref !== ref);
    });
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
    "awards": (sys) => ({ atLevel: sys.awards?.at(-1)?.atLevel ?? 1 }),
    "requirements": () => ({}),
    "ladders": () => ({}),
    "casting": () => ({ key: "arcane", kind: "vancian" }),
    "templates": (sys) => {
      const last = sys.templates?.at(-1);
      // The first band opens at the lowest total the imported template die can
      // roll, or at 1 with none imported; each next one follows the last.
      const min = last ? (Number(last.rollMax) || 0) + 1 : (dieSpan(templateDie())?.min ?? 1);
      return { rollMin: min, rollMax: min };
    },
    "paths": () => ({ key: "", label: "", source: "", options: [] }),
    "paths.N.options": () => ({ key: "", label: "", training: { weapons: [], armour: "", styles: [] } }),
    "casting.N.slots": () => ({ atLevel: 1 }),
    "casting.N.spellList": () => "",
    "casting.N.pool": () => ({ atLevel: 1 }),
    "templates.N.items": () => ({ qty: 1 }),
    "templates.N.abilities": () => ({ rank: 1 }),
    "templates.N.spells": () => ({}),
    "languages.granted": () => "",
    "inventory.classProfs": () => "",
    "inventory.powers": () => "",
    "inventory.skills": () => ({}),
    "builder.magic": () => ({ type: "", value: 0 }),
    "builder.powers": () => ({}),
    "builder.trades": () => ({}),
    "builder.thievery.skills": () => "",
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

  /**
   * Add a dropped spell to the list of the tradition at `index`; another kind of item is refused.
   * @param {unknown} spell
   * @param {number} index
   */
  async #dropOnSpellList(spell, index) {
    const dropped = /** @type {Item} */ (spell);
    if (dropped.type !== ITEM_TYPE.spell) {
      rejectDrop(dropped, "templateSpell");
      return;
    }
    const ref = refOf(dropped);
    await updateTradition(this.item, index, ({ spellList }) => !spellList.includes(ref) && spellList.push(ref) > 0);
  }

  /**
   * What lands where. On a template: a bundle binds the package, an ability,
   * a piece of equipment or a spell fills the row of its kind under the cursor
   * or adds one. Elsewhere only an ability is taken: into the list, into the
   * award row (a custom choice lists it; a fixed award becomes it), or onto
   * the awards as a fixed grant at the last level listed. A drop a list does
   * not take says so.
   */
  async #onDrop(event) {
    // A row zone sits inside a list zone and both are bound; the innermost takes the drop alone.
    event.stopPropagation();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Item" || !data.uuid) return;
    const dropped = await fromUuid(data.uuid);
    if (!dropped) return;
    const templateRow = event.target.closest("[data-template-row]");
    if (templateRow) return this.#dropOnTemplate(event, templateRow, dropped);
    const spells = event.target.closest("[data-spell-list]")?.dataset.spellList;
    if (spells !== undefined) {
      await this.#dropOnSpellList(dropped, Number(spells));
      return;
    }
    if (dropped.type !== ITEM_TYPE.ability) return rejectDrop(dropped, "abilityDoc");
    const ref = refOf(dropped);
    const zone = event.target.closest("[data-accept-drop]");
    await this.#dropAbility(dropped, ref, zone);
  }

  /** The ability half of a drop: the list or the award row it landed on takes `ref`. */
  async #dropAbility(dropped, ref, zone) {
    const list = zone?.dataset.list;
    const sys = this.item.system.toObject();
    if (list === "classProfs" || list === "powers") {
      const current = sys.inventory?.[list] ?? [];
      if (current.includes(ref)) return;
      await this.item.update({ [`system.inventory.${list}`]: [...current, ref] });
    } else if (list === "builderPowers") {
      await dropPower(this.item, ref, dropped);
    } else if (list === "builderSkills") {
      const current = sys.builder?.thievery?.skills ?? [];
      if (current.includes(ref)) return;
      await this.item.update({ "system.builder.thievery.skills": [...current, ref] });
    } else if (list === "skills") {
      const current = sys.inventory?.skills ?? [];
      if (current.some((row) => row.ref === ref)) return;
      await this.item.update({ "system.inventory.skills": [...current, { ref, ladderKey: "" }] });
    } else if (zone?.dataset.award != null) {
      const awards = sys.awards ?? [];
      const award = awards[Number(zone.dataset.award)];
      if (!award) return;
      if (award.kind === "choice" && award.choice?.from === "custom") {
        const refs = award.choice.refs ?? [];
        if (refs.includes(ref)) return;
        award.choice.refs = [...refs, ref];
      } else {
        award.ref = ref;
        award.name = dropped.name;
      }
      await this.item.update({ "system.awards": awards });
    } else if (list === "awards") {
      const awards = sys.awards ?? [];
      awards.push({ kind: "fixed", ref, name: dropped.name, atLevel: awards.at(-1)?.atLevel ?? 1 });
      await this.item.update({ "system.awards": awards });
    }
  }

  /** The template-row half of a drop: the row of the dropped kind under the cursor is filled, else one is added. */
  async #dropOnTemplate(event, templateRow, dropped) {
    const templates = this.item.system.toObject().templates ?? [];
    const t = templates[Number(templateRow.dataset.templateRow)];
    if (!t) return;
    const rowUnder = (kind) => {
      const at = Number(event.target.closest(`[data-template-${kind}]`)?.dataset[`template${kind[0].toUpperCase()}${kind.slice(1)}`]);
      return Number.isInteger(at) ? at : null;
    };
    const fill = (rows, kind, row) => {
      const at = rowUnder(kind);
      if (at !== null && rows[at]) rows[at] = { ...rows[at], ...row };
      else rows.push(row);
      return rows;
    };
    if (dropped.type === ITEM_TYPE.bundle) {
      // Whatever the bundle carries leaves the row, so a grant never hands it over twice.
      // Nothing is written from a bundle whose rows could not be read: what it
      // carries would stay on the row beside it and be granted twice.
      if (!(await warmBundleRows(dropped))) {
        console.warn(`${MODULE_ID} | the bundle's contents could not be read, so it was not bound`);
        notifyFault("warn", game.i18n.format(`${LANG_PREFIX}.sheet.templates.bundleUnread`, { name: dropped.name }));
        return;
      }
      t.bundle = dropped.uuid;
      stripRepresented(t, dropped);
    } else if (dropped.type === ITEM_TYPE.ability) t.abilities = fill(t.abilities ?? [], "ability", { ref: refOf(dropped), name: dropped.name, rank: 1 });
    else if ([ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item].includes(dropped.type)) t.items = fill(t.items ?? [], "item", { ref: refOf(dropped), name: dropped.name, qty: 1 });
    else if (describedPart(dropped)) t.items = fill(t.items ?? [], "item", { ref: describedPart(dropped).base, name: dropped.name, qty: 1 });
    else if (dropped.type === ITEM_TYPE.spell) t.spells = fill(t.spells ?? [], "spell", { uuid: dropped.uuid, name: dropped.name });
    else return rejectDrop(dropped, "templateDrop");
    await this.item.update({ "system.templates": templates });
  }
}
