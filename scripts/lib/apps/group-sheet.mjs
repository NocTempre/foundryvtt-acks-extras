/* global game, foundry, ui, fromUuid, fromUuidSync */
/**
 * The `acks-extras.group` sheet.
 *
 * A group is not a creature you read a stat block off — it is one or more
 * STACKS, each a HEADCOUNT and a ROSTER — so it gets its own sheet rather than
 * the monster sheet an animal borrows. A uniform pack is one stack; a mixed unit
 * (10 swordsmen + 10 spearmen) is several, each with its own prototype, count,
 * and roster. Drop an actor to add a stack; drop onto a stack to re-point it. A
 * family template dropped here picks a variant first, and the stack is of that.
 * A row dragged from another group's sheet moves here, the bodies beneath it too.
 *
 * The group's coin is listed as its purse: a paid unit's wage lands on the
 * group's own actor, and this is the sheet that shows it. A purse row drags
 * off like any goods row, and coin dropped on the sheet joins the purse.
 *
 * Where a stack has a creature whose line gives bodies, a Judge has a Roll on its
 * row, which sizes that stack from its ecology, and once the group is an encounter
 * the reveal, a schema field the form writes (group-encounter.mjs).
 *
 * Group-level fields (noun, unit bookkeeping) submit through the default
 * document-sheet pipeline. Per-stack COUNTS do NOT: a partial form write to
 * `system.stacks` would replace the whole array and lose the other stacks'
 * templates and rosters, so counts are data-attribute inputs handled by explicit
 * `patchStack` writes, and the lifecycle buttons call group.mjs, which owns each
 * stack's `size.current` and roster so the invariant is never edited into an
 * inconsistent state.
 */
import { GROUP_LANG_PREFIX, GROUP_TYPE, MODULE_ID, TEMPLATE_TYPE } from "../constants.mjs";
import { GROUP_CATEGORY, GROUP_STATE } from "../data/group-data.mjs";
import { markFor, pressStackLair, stackIn } from "../in-lair.mjs";
import * as groups from "../group.mjs";
import { stackBaseUuids, treeTotals } from "../group-logic.mjs";
import { blankLoyaltyCite, schemaBounds } from "../score-bounds.mjs";
import { citeOf, countTip, defaultRollContext, groupNoun, judgeCaption, rollEncounter, rollRefusal, stackSource } from "../group-encounter.mjs";
import {
  BY_LAIR_CHANCE,
  REVEAL,
  ROLL_CONTEXTS,
  ROLL_STATES,
  isCreatureStack,
  lairChanceOf,
  lineReading,
  offersRoll,
  rollsOver,
  statesACount,
  unitSides,
} from "../group-encounter-logic.mjs";
import { factionView, pressJoin, pressLeave, pressMakeOwn, pressOpen } from "../group-faction.mjs";
import { genChipsFor } from "../gen-chips.mjs";
import { ORG_ACTIONS, bindOfficerDrops, chartContext, groupChartShown, nestedGroups, officerFiguresTipOf, restoreHeldDrafts, startChartShown } from "../org-chart-ui.mjs";
import { generateFromTemplate } from "../template-generate.mjs";
import { pinOptionRows } from "../template-logic.mjs";
import { bindPinLabels, pinContext } from "../template-pins.mjs";
import * as services from "../services.mjs";
import { docOf, makeLoc } from "../util.mjs";
import { ACTOR_TYPE } from "../vocab.mjs";
import { coinCount, coinTotalGC } from "../money-logic.mjs";
import { gpText } from "../figure-text.mjs";
import { ownCoin } from "../money.mjs";
import { coinOrderView } from "../coin-order.mjs";
import { isCurrency } from "../item-model.mjs";
import { landCoin, refuseGoods } from "../bundles.mjs";
import { PicksMixin } from "../picks.mjs";
import { keyboardTabs } from "../tab-keys.mjs";
import { WatchMixin } from "../watch-mixin.mjs";
import { getPath } from "../dotted-path.mjs";
import { RulesMixin } from "../rules/rules-mixin.mjs";
import { loadable } from "../rules/rule-set.mjs";
import { enrichFor } from "../secrets.mjs";
import { notifyGuidance } from "../notify.mjs";
import { rollAction } from "../throw-dialog.mjs";

const { DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;

export { GROUP_TYPE };

/** @typedef {import("../rules/part-waits.mjs").RulesFields & {partNotImported?: string} & Record<string, unknown>} PartContext a part's context: the shared fields and the part's own */

const loc = makeLoc(GROUP_LANG_PREFIX);

/** The classes a dialog this sheet opens carries. */
const DIALOG_CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-lib-group-dialog"];

/** A template in this sheet's folder, rendered for a dialog. */
const dialogContent = (name, view) =>
  foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/lib/${name}.hbs`, view);

/**
 * The sheet for a STACK — a headcount plus a roster of the individuals in it,
 * which is a different shape from a single creature and so gets its own sheet
 * rather than an alternate character one.
 */
export class GroupSheet extends RulesMixin(WatchMixin(PicksMixin(HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2)))) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-lib-group-sheet", "acks-extras-win--board", "acks-extras-least--page"],
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      deploy: GroupSheet.#onDeploy,
      stackControl: rollAction(GroupSheet.#onStackControl, (target) => target.dataset.board === "1"),
      recall: GroupSheet.#onRecall,
      materialize: GroupSheet.#onMaterialize,
      addCasualty: GroupSheet.#onAddCasualty,
      detach: GroupSheet.#onDetach,
      openMember: GroupSheet.#onOpenMember,
      deleteRecord: GroupSheet.#onDeleteRecord,
      removeStack: GroupSheet.#onRemoveStack,
      stackLair: GroupSheet.#onStackLair,
      rollEncounter: GroupSheet.#onRollEncounter,
      kitsOpen: GroupSheet.#onKitsOpen,
      kitBody: GroupSheet.#onKitBody,
      inspectUnit: GroupSheet.#onInspectUnit,
      armyVagaries: GroupSheet.#onArmyVagaries,
      ...ORG_ACTIONS,
      joinFaction: GroupSheet.#onJoinFaction,
      makeFaction: GroupSheet.#onMakeFaction,
      leaveFaction: GroupSheet.#onLeaveFaction,
      openFaction: GroupSheet.#onOpenFaction,
    },
  };

  /** The picture and name, the tab row, and one part to a page, its id the tab's; the totals are the Stacks page's own first part, drawn before the wage tables load. */
  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    totals: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-totals.hbs` },
    stacks: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-stacks.hbs`, scrollable: [""] },
    order: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-org.hbs`, scrollable: ["", ".acks-extras-org__scroll"] },
    groups: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-groups.hbs`, scrollable: [""] },
    unit: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-foot.hbs`, scrollable: [""] },
    purse: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-purse.hbs`, scrollable: [""] },
    description: { template: `modules/${MODULE_ID}/templates/lib/group-sheet-description.hbs`, scrollable: [""] },
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "stacks", icon: "fa-solid fa-layer-group" },
        { id: "order", icon: "fa-solid fa-sitemap" },
        { id: "groups", icon: "fa-solid fa-people-group" },
        { id: "unit", icon: "fa-solid fa-shield-halved" },
        { id: "purse", icon: "fa-solid fa-coins" },
        { id: "description", icon: "fa-solid fa-book" },
      ],
      initial: "stacks",
      labelPrefix: "ACKS-LIB.group.tab",
    },
  };

  /**
   * What each keyed wait last loaded for, by wait name: a wait is held while the group still asks for what it loaded.
   * @type {Map<string, string>}
   */
  #loadedFor = new Map();

  /**
   * A wait that loads what this group's rows ask for, and takes itself back to unsettled when that changes.
   * @param {string} name
   * @param {(actor: Actor) => Promise<unknown> | undefined} load
   * @returns {import("../rules/loadable.mjs").Loadable}
   */
  #keyedWait(name, load) {
    return loadable(
      name,
      async () => {
        const key = this.#needs();
        await load(this.actor);
        this.#loadedFor.set(name, key);
      },
      () => this.#loadedFor.get(name) === this.#needs(),
    );
  }

  /** The wage and troop tables of a hired unit or a stack that draws a service row. */
  #wages = this.#keyedWait("group wages", async (actor) => {
    await services.get("unit-command")?.ready?.(actor);
  });

  /** The kits' own tables. */
  #kits = this.#keyedWait("group kits", async (actor) => {
    await services.get("group-kits")?.ready?.(actor);
  });

  /** The troop figures the org chart and the officer's figures read. */
  #troops = loadable("troop capability", async () => {
    await services.get("troop-capability")?.ready?.();
  });

  /** What this group's rows ask the tables for: its employer and its stacks' creatures. */
  #needs() {
    const stacks = getPath(this.actor.system, "stacks");
    const rows = Array.isArray(stacks) ? stacks.map((stack) => [getPath(stack, "key"), getPath(stack, "template.uuid")]) : [];
    return JSON.stringify([getPath(this.actor.system, "unit.employerUuid") ?? "", rows]);
  }

  /**
   * What each part waits on: the header, the totals, the reveal, the purse and the description draw from the actor alone; the chart reads the troop figures, the stacks read the wage tables and the kits, and the unit part reads the wage tables and the troop figures.
   * @override
   */
  _ruleParts() {
    return { order: [this.#troops], stacks: [this.#wages, this.#kits], unit: [this.#wages, this.#troops] };
  }

  /**
   * Each press that reads tables waits for the tables of the part it sits in, and is refused while the window is busy before it waits; the waits are this window's own, so the handlers are wrapped here and not in `DEFAULT_OPTIONS`.
   * @param {...unknown} args
   */
  constructor(...args) {
    super(...args);
    const actions = this.options.actions;
    /**
     * @param {string[]} names
     * @param {...import("../rules/loadable.mjs").Loadable} waits
     */
    const guard = (names, ...waits) => {
      for (const name of names) {
        let held = { [name]: actions[name] };
        for (const wait of waits) held = wait.actions(held);
        const entry = held[name];
        Object.assign(actions, { [name]: typeof entry === "function" ? this._refuseWhileBusy(entry) : { ...entry, handler: this._refuseWhileBusy(entry.handler) } });
      }
    };
    guard(["stackControl", "rollEncounter", "kitsOpen", "kitBody"], this.#wages, this.#kits);
    guard(["inspectUnit"], this.#wages, this.#troops);
    guard(Object.keys(ORG_ACTIONS), this.#troops);
  }

  /** @override */
  async _prepareContext(options) {
    // Everything read here comes from the actor; each table a part reads is read in `_prepareRulesPart`.
    const context = await super._prepareContext(options);
    const sys = this.actor.system;
    const judge = game.user.isGM && this.isEditable;

    context.editable = this.isEditable;
    context.system = sys;
    context.actor = this.actor;
    context.biographyHTML = await enrichFor(this.actor, sys.details?.biography);
    context.noun = groupNoun(this.actor);
    context.invariantBroken = !sys.invariantHolds;
    const tree = treeTotals(this.actor);
    context.totals = { current: tree.current, pristine: tree.pristine, dead: tree.dead };
    context.totalsTip = tree.parts.map((part) => `${part.label} ${part.current}`).join(" · ");
    context.canDeploy = this.isEditable && groups.canDeploy(this.actor);
    context.canRecall = this.isEditable && groups.canRecall(this.actor);
    context.dragTip = `ACKS-LIB.group.${context.canDeploy ? "dragRow" : "dragRowMove"}`;

    // The purse: the coin the group holds, which is where a unit's pay lands.
    const coin = ownCoin(this.actor);
    const order = coinOrderView(this.actor);
    const gold = (rows) => gpText(coinTotalGC(rows));
    context.isMonsterBand = sys.unit?.category === "monster";
    // A blank unit loyalty carries the page that prints the figures, nothing else.
    // The three unit score inputs hold the ranges this group's own fields do.
    context.unitBounds = Object.fromEntries(["morale", "officerMoraleBonus", "loyalty"].map((k) => [k, schemaBounds(this.actor.type, `unit.${k}`)]));
    const purseShown = !context.isMonsterBand || coin.length > 0;
    context.purse = {
      shown: purseShown,
      rows: coin.map((row) => ({ id: row.id, name: row.name, img: row.img, count: coinCount(row), gp: gold([row]) })),
      gp: gold(coin),
      order: order.shown ? order : null,
    };

    const stackRows = getPath(sys, "stacks");
    context.hasStacks = Array.isArray(stackRows) && stackRows.length > 0;
    context.categories = Object.fromEntries(
      Object.entries(GROUP_CATEGORY).map(([k, label]) => [k, game.i18n.has(label) ? game.i18n.localize(label) : k]),
    );
    context.employers = GroupSheet.#employerChoices(sys.unit?.employerUuid ?? "");
    context.reveal = judge && sys.reveal ? this.#revealView() : null;
    context.faction = factionView(this.actor, this.isEditable);
    const startChart = startChartShown(this.actor);
    context.startChart = startChart;
    const inside = nestedGroups(this.actor);
    context.nestedGroups = inside;
    context.tabs = this.#pagesShown({
      order: startChart || groupChartShown(this.actor),
      groups: inside.length > 0,
      unit: this.isEditable || Boolean(context.faction),
      purse: purseShown,
    });
    return context;
  }

  /**
   * The tabs of the pages that have something on them; an open page that has lost its own gives way to the stacks.
   * @param {Record<string, boolean>} shown whether a page is there, by its id; a page not named always is
   */
  #pagesShown(shown) {
    if (shown[this.tabGroups.primary ?? ""] === false) this.tabGroups.primary = "stacks";
    return Object.fromEntries(Object.entries(this._prepareTabs("primary")).filter(([id]) => shown[id] !== false));
  }

  /**
   * Build a part once its waits have settled; a part whose load failed says so where its content would be.
   * @override
   * @param {string} partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  async _prepareRulesPart(partId, context) {
    context.partNotImported = "";
    const waits = /** @type {unknown[]} */ (this._ruleParts()[partId] ?? []);
    if ((context.rulesUnloaded ?? []).some((entry) => waits.includes(entry.set))) {
      context.partNotImported = context.rulesNotImported;
      return context;
    }
    if (partId === "order") context.orgChart = await chartContext(this.actor, this, { isGM: game.user.isGM });
    else if (partId === "stacks") await this.#stacksPart(context);
    else if (partId === "unit") this.#footPart(context);
    return context;
  }

  /**
   * The kit strip and each stack's row: the creature lines, the kits and the rolls read the tables.
   * @param {PartContext} context
   */
  async #stacksPart(context) {
    const sys = this.actor.system;
    const sources = await Promise.all(sys.stacks.map(stackSource));
    const judge = game.user.isGM && this.isEditable;
    // What the feature that gives kits says of the group and of a body's kit; lib names no kit. Drawn for the group's owner, who needs no token permission.
    const kits = this.isEditable && this.actor.isOwner ? services.get("group-kits") : null;
    context.kitStrip = kits?.strip?.(this.actor) ?? null;

    const viewFor = (stack) => (m) => ({
      key: m.key,
      ordinal: m.ordinal,
      name: groups.memberName(stack, m),
      state: m.state,
      stateLabel: loc(`memberState.${m.state}`),
      note: m.note,
      hp: m.delta?.system?.hp ?? null,
      hasActor: Boolean(m.actorUuid),
      kit: m.state === GROUP_STATE.materialized ? (kits?.member?.(this.actor, stack, m) ?? null) : null,
    });

    context.stacks = sys.stacks.map((stack, i) => {
      const view = viewFor(stack);
      const tmpl = stack.template ?? {};
      return {
        key: stack.key,
        img: tmpl.snapshot?.img || "",
        label: tmpl.label || "",
        type: tmpl.type || "",
        lair: stackIn(this.actor, stack),
        hasTemplate: Boolean(tmpl.uuid || tmpl.label),
        size: { current: stack.size?.current ?? 0, initial: stack.size?.initial ?? 0, pristine: sys.pristineCountOf(stack) },
        countTip: GroupSheet.#countTip(stack, sources[i]),
        chips: genChipsFor([stack], { redraw: this }),
        rollLabel: judge && offersRoll(stack, sources[i]) ? loc(stack.rolled?.total != null ? "roll.again" : "roll.press") : null,
        rollNotes: judge ? GroupSheet.#rollNotes(stack, sources[i]) : [],
        // What a feature puts on the row, without the press functions; each control is drawn where this seat may press it (`canPressControl`).
        controls: this.isEditable ? groups.stackRowControls(this.actor, stack).filter((c) => groups.canPressControl(this.actor, c)).map(({ press, ...shown }) => shown) : [],
        members: sys.livingRecordedOf(stack).map(view).sort((a, b) => a.ordinal - b.ordinal),
        dead: sys.deadOf(stack).map(view).sort((a, b) => a.ordinal - b.ordinal),
        detached: (stack.roster ?? []).filter((m) => m.state === GROUP_STATE.detached).map(view),
      };
    });
  }

  /**
   * The unit bookkeeping's reads of the tables: the page a blank loyalty cites, the officer's figures, who leads the bodies and the Inspect press.
   * @param {PartContext} context
   */
  #footPart(context) {
    const sys = this.actor.system;
    // The officer's two figures say where they came from: the stored figures and what the officer reads as now, or the pages alone where the unit has no officer to read.
    context.unitLoyaltyTip = sys.unit?.loyalty == null ? blankLoyaltyCite() : "";
    context.officerFiguresTip = officerFiguresTipOf(this.actor, docOf(sys.unit?.officerUuid)) || game.i18n.localize("ACKS-LIB.org.officer.figuresCite");
    // What the feature that hires units says of who leads this one's bodies; blank where the unit is hired by nobody or no feature answers.
    context.unitCommand = this.isEditable ? (services.get("unit-command")?.of(this.actor) ?? null) : null;
    // The Inspect press of the feature that trains units: a label and a tooltip, or none where no feature answers or this unit has nothing to inspect.
    context.armyVagaries = this.isEditable && game.user.isGM && services.get("army-vagaries") !== null;
    context.unitInspect = this.isEditable ? (services.get("unit-inspect")?.of(this.actor) ?? null) : null;
  }

  /** The Judge's control over what a seat reads off the token. */
  #revealView() {
    const sys = this.actor.system;
    const option = (value) => ({ value, label: loc(`reveal.${value}`), selected: sys.reveal === value });
    return {
      options: Object.values(REVEAL).map(option),
      reads: loc("reveal.reads", { name: this.actor.prototypeToken?.name ?? "" }),
    };
  }

  /**
   * The Employer field's choices, each `{uuid, name, selected}`: the characters this seat owns, and the
   * stored employer where this seat does not own it or the world no longer holds it, so a submit of any
   * other field writes it back as it was.
   */
  static #employerChoices(stored) {
    const bases = stackBaseUuids();
    const rows = game.actors
      .filter((a) => a.type === ACTOR_TYPE.character && a.isOwner && !bases.has(a.uuid))
      .map((a) => ({ uuid: a.uuid, name: a.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (stored && rows.every((r) => !(r.uuid === stored))) rows.push({ uuid: stored, name: fromUuidSync(stored)?.name ?? stored });
    return rows.map((r) => ({ ...r, selected: r.uuid === stored }));
  }

  /** Where a stack's count came from, with the group's own numbers. */
  static #countTip(stack, source) {
    return countTip(stack, source);
  }

  /** What a Roll cannot do with this stack, said on the sheet before anyone presses it. */
  static #rollNotes(stack, source) {
    if (groups.isGeneratedStack(stack)) return [loc("roll.note.gen", { part: stack.gen.part, cite: stack.gen.cite || citeOf(source) || loc("roll.noCite") })];
    if (!isCreatureStack(stack)) return [];
    if (!rollsOver(stack)) return [loc("roll.note.hand")];
    if (!statesACount(source)) return [];
    const sides = unitSides(source).map(({ context, state, count }) =>
      `${loc(`roll.context.${context}`)}, ${loc(`roll.state.${state}`)}: ${count}`);
    return sides.length ? [loc("roll.note.units", { sides: sides.join(" · ") })] : [];
  }

  /** How long a burst of changes to the groups inside the tree settles before the one draw. */
  static WATCH_SETTLE_MS = 150;

  /**
   * @override — a group nested in this one is written by its own actor's update, which
   * redraws only its own sheet; this sheet's tree totals and strips read it, so a
   * change to a group inside the tree draws this sheet again, the burst once.
   */
  _watchList() {
    return [["updateActor", (actor) => actor.id !== this.actor.id && groups.isGroupActor(actor) && groups.groupTree(this.actor).some((g) => g.id === actor.id)]];
  }

  /**
   * @override — wire the officers' drops. The base class binds the
   * drag and the one drop of every actor sheet, a stack's grip and a purse row
   * alike.
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    bindOfficerDrops(this);
    restoreHeldDrafts(this);
  }

  /**
   * The stacks part's per-stack count inputs, which are NOT form fields (see the class note): an edit goes straight to that ONE stack, never the form, which would rewrite the whole stacks array. A blank or NaN reads as 0.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {object} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (partId !== "stacks" || !this.isEditable) return;
    for (const input of element.querySelectorAll("input[data-stack-size]")) {
      input.addEventListener("change", async (ev) => {
        ev.stopPropagation();
        const stackKey = ev.target.closest("[data-stack-key]")?.dataset.stackKey;
        const field = ev.target.dataset.stackSize; // "current" | "initial"
        const val = Math.max(0, Math.floor(Number(ev.target.value) || 0));
        if (stackKey) await groups.patchStack(this.actor, stackKey, (s) => (s.size[field] = val));
        this.render();
      });
    }
  }

  /** @override — a stack's grip carries its stack; a purse row is the base class's. */
  async _onDragStart(event) {
    const stackKey = GroupSheet.#stackKey(event.currentTarget);
    if (!stackKey) return super._onDragStart(event);
    const drag = { type: groups.STACK_DRAG_TYPE, group: this.actor.uuid, stackKey };
    event.dataTransfer.setData("text/plain", JSON.stringify(drag));
  }

  /**
   * Coin dropped from elsewhere joins the purse by the one rule every sheet
   * uses (`landCoin`). A group lists nothing else it holds, so any other item
   * is refused in the words every such sheet uses (`refuseGoods`), and a
   * purse row dropped back on its own sheet moves nothing. What the feature that
   * gives kits takes (the `group-kits` service's `drop`, told the stack and the
   * body the drop landed on) is its own; lib names no kit.
   */
  async _onDropItem(_event, item) {
    if (!item || item.parent?.uuid === this.actor.uuid) return null;
    if (isCurrency(item)) await landCoin(this.actor, item);
    else if (!(await services.get("group-kits")?.drop?.(this.actor, item, this.#dropWhere))) refuseGoods(this.actor);
    return null;
  }

  /** Another group's row moves here. Its own row dropped back moves nothing. */
  async #onDropStack({ group, stackKey }) {
    if (group === this.actor.uuid) return;
    const from = await fromUuid(group);
    const result = await groups.moveStack(from, this.actor, stackKey);
    if (!result.ok) return notifyGuidance("warn", loc(`move.refused.${result.reason}`, result));
    ui.notifications.info(loc("move.done", { name: result.name, group: this.actor.name }));
  }

  /** The stack and body rows the drop in hand landed on, read before core awaits (the event's target does not outlive it). */
  #dropWhere = { stackKey: "", memberKey: "" };

  /**
   * @override — every seat takes a drop, so a stack row dropped on a sheet this
   * seat cannot edit says why it did not move (`moveStack` refuses it); `_onDrop`
   * lets nothing else through there.
   */
  _canDragDrop() {
    return true;
  }

  /**
   * @override — a stack dragged from another group is this sheet's own drag type,
   * which core cannot resolve to a document, so it is answered here. Everything
   * else is core's drop: the `dropActorSheetData` hook, then the document
   * (`_onDropItem`, `_onDropActor`), on a sheet this seat can edit.
   */
  async _onDrop(event) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type === groups.STACK_DRAG_TYPE) return this.#onDropStack(data);
    if (!this.isEditable) return;
    const target = event.target?.closest ? event.target : null;
    this.#dropWhere = {
      stackKey: target?.closest("[data-stack-key]")?.dataset.stackKey ?? "",
      memberKey: target?.closest("[data-member-key]")?.dataset.memberKey ?? "",
    };
    return super._onDrop(event);
  }

  /** @override — a group keeps no effects or folders; an item or an actor is the whole of what it takes. */
  async _onDropDocument(event, document) {
    if (document?.documentName !== "Item" && document?.documentName !== "Actor") return null;
    return super._onDropDocument(event, document);
  }

  /**
   * @override — an actor dropped onto a stack re-points it, elsewhere adds a
   * stack; a group or the group itself is no prototype.
   */
  async _onDropActor(_event, dropped) {
    if (!dropped) return null;
    if (dropped.uuid === this.actor.uuid || groups.isGroup(dropped)) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.group.warn.badPrototype"));
      return null;
    }
    // Read before the dialog a family opens.
    const { stackKey } = this.#dropWhere;
    const source = dropped.type === TEMPLATE_TYPE ? await GroupSheet.#pickVariant(dropped) : dropped;
    if (!source) return null;
    // Dropped ONTO a stack → re-point that stack; dropped elsewhere → add a stack.
    if (stackKey) {
      await groups.setStackPrototype(this.actor, stackKey, source);
      ui.notifications.info(game.i18n.format("ACKS-LIB.group.info.stackRepointed", { name: source.name }));
    } else {
      await groups.addStack(this.actor, source, { lair: markFor(source) });
      ui.notifications.info(game.i18n.format("ACKS-LIB.group.info.stackAdded", { name: source.name }));
    }
    this.render();
    return dropped;
  }

  /**
   * A family dropped here is no body until it is one variant: the Judge picks
   * along its axes, and what generates is the creature the stack copies.
   * @returns {Promise<Actor|null>} null where the dialog closed or nothing generated
   */
  static async #pickVariant(template) {
    const pins = await GroupSheet.askVariantPins(template);
    if (!pins) return null;
    const created = await generateFromTemplate(template, { pins });
    if (!created) notifyGuidance("warn", game.i18n.localize("ACKS-LIB.template.warn.rejected"));
    return created;
  }

  /**
   * The variant a family is to be made as: one choice per single axis, a blank
   * one left to the axis's default or roll. Nothing is generated here; the
   * caller makes the creature, on whichever client may create it.
   * @param {Actor} template  an `acks-extras.template` actor
   * @param {{title?: string}} [o]  the window's title, already localized; the stack's own by default
   * @returns {Promise<Record<string, string>|null>} the pins by axis key; null where the family is a stub or the dialog closed
   */
  static async askVariantPins(template, { title = "" } = {}) {
    const sys = template.system;
    if (sys.isStub) return null;
    // An axis that names a default takes it when left alone, so its blank
    // choice says which. An option the variant's tables do not give is listed
    // with its marking words and may still be picked (`template-pins.mjs`).
    const singles = (sys.axes ?? []).filter((axis) => !axis.multi);
    const context = pinContext();
    const axes = singles.map((axis) => {
      const fallback = axis.default ? (axis.options ?? []).find((o) => o.key === axis.default) : null;
      return {
        key: axis.key,
        label: axis.label || axis.key,
        rollLabel: fallback
          ? game.i18n.format("ACKS-LIB.template.defaultTo", { option: fallback.label || fallback.key })
          : axis.roll
            ? game.i18n.format("ACKS-LIB.template.rollDie", { die: axis.roll })
            : game.i18n.localize("ACKS-LIB.template.rollUniform"),
        options: pinOptionRows(sys, axis, {}, context),
      };
    });
    const pins = await DialogV2.prompt({
      classes: DIALOG_CLASSES,
      window: { title: title || loc("variant.title", { name: template.name }) },
      content: await dialogContent("group-variant", { axes }),
      render: (_event, dialog) => bindPinLabels(dialog.element, sys, singles, context),
      ok: {
        label: loc("variant.press"),
        callback: (_event, button) =>
          Object.fromEntries(axes.map(({ key }) => [key, button.form.elements.namedItem(key).value]).filter(([, value]) => value)),
      },
    });
    return pins || null;
  }

  /** One monster's choice, its line read out beside it. Null where the dialog closed. */
  static async #askRoll(stack) {
    const source = await stackSource(stack);
    const chance = lairChanceOf(source);
    const opening = defaultRollContext();
    const count = (context, state) => lineReading(source, context, state).count || "—";
    const content = await dialogContent("group-roll", {
      contexts: ROLL_CONTEXTS.map((value) => ({ value, label: loc(`roll.context.${value}`), selected: value === opening })),
      states: [
        ...ROLL_STATES.map((value) => ({ value, label: loc(`roll.state.${value}`) })),
        {
          value: BY_LAIR_CHANCE,
          label: chance == null ? loc("roll.state.chanceBare") : loc("roll.state.chance", { n: chance }),
          disabled: chance == null,
        },
      ],
      lineTip: loc("roll.lineTip", { cite: citeOf(source) || loc("roll.noCite") }),
      lines: ROLL_CONTEXTS.map((context) => loc("roll.line", {
        where: loc(`roll.context.${context}`),
        wandering: count(context, "wandering"),
        lair: count(context, "lair"),
      })),
    });
    return DialogV2.prompt({
      classes: DIALOG_CLASSES,
      window: { title: loc("roll.title", { name: stack.template?.label ?? "" }) },
      content,
      ok: {
        label: loc("roll.press"),
        class: "acks-btn--roll",
        callback: (_event, button) => ({ context: button.form.elements.context.value, state: button.form.elements.state.value }),
      },
    });
  }

  /* -------------------------------------------- */
  /*  Action helpers                              */
  /* -------------------------------------------- */

  static #stackKey(target) {
    return target.closest("[data-stack-key]")?.dataset.stackKey ?? null;
  }

  /** The count typed in THIS stack's control row (deploy / casualties). */
  static #count(target, fallback = 1) {
    const input = target.closest("[data-stack-key]")?.querySelector("input.deploy-count");
    const n = Number(input?.value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  static async #onDeploy(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    if (!stackKey) return;
    const scene = game.scenes?.viewed;
    if (!scene) return notifyGuidance("warn", game.i18n.localize("ACKS-LIB.group.warn.noScene"));
    const made = await groups.deploy(this.actor, scene, { stackKey, count: GroupSheet.#count(target), ...groups.deployAnchor(this.actor, scene) });
    ui.notifications.info(game.i18n.format("ACKS-LIB.group.info.deployed", { n: made.length }));
    this.render();
  }

  /**
   * A control on a stack's row, from the sheet: the registered control is read
   * again by its key and run. The button is held off while the press runs, so a
   * double press sends one body out, not two.
   */
  static async #onStackControl(/** @type {Event} */ event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    const key = target.dataset.controlKey;
    if (!stackKey || !key || target.getAttribute("aria-disabled") === "true" || target.dataset.busy === "1") return;
    target.dataset.busy = "1";
    try {
      await groups.pressStackRowControl(this.actor, stackKey, key, event);
    } finally {
      if (target.isConnected) delete target.dataset.busy;
      this.render();
    }
  }

  /** The strip's Kits…: the kit feature opens its window onto the whole group. */
  static async #onKitsOpen() {
    await services.get("group-kits")?.open?.(this.actor, { scope: "group" });
  }

  /** The vagaries of war this army has met, in their own window (the `army-vagaries` contract). */
  static async #onArmyVagaries() {
    await services.get("army-vagaries")?.open(this.actor);
  }

  /** The Unit section's Inspect: the feature that trains units asks who inspects and writes what the inspection gives. */
  static async #onInspectUnit() {
    await services.get("unit-inspect")?.press?.(this.actor);
  }

  /** A body's Kit: the same window, onto that body of its stack. */
  static async #onKitBody(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    const memberKey = target.closest("[data-member-key]")?.dataset.memberKey;
    if (stackKey && memberKey) await services.get("group-kits")?.open?.(this.actor, { scope: "body", stackKey, memberKey });
  }

  static async #onRecall() {
    const { recalled, casualties } = await groups.recall(this.actor);
    ui.notifications.info(game.i18n.format("ACKS-LIB.group.info.recalled", { n: recalled, dead: casualties }));
    this.render();
  }

  static async #onMaterialize(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    if (!stackKey) return;
    const member = await groups.materializeMember(this.actor, stackKey);
    if (!member) notifyGuidance("warn", groups.materializeRefusal(this.actor, stackKey));
    this.render();
  }

  static async #onAddCasualty(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    if (!stackKey) return;
    const n = await groups.applyCasualties(this.actor, stackKey, GroupSheet.#count(target));
    if (!n) notifyGuidance("warn", game.i18n.localize("ACKS-LIB.group.warn.noBodies"));
    this.render();
  }

  static async #onDetach(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    const key = target.closest("[data-member-key]")?.dataset.memberKey;
    if (!stackKey || !key) return;
    const actor = await groups.detach(this.actor, stackKey, key);
    if (actor) {
      actor.sheet.render(true);
      ui.notifications.info(game.i18n.format("ACKS-LIB.group.info.detached", { name: actor.name }));
    }
    this.render();
  }

  static async #onOpenMember(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    const key = target.closest("[data-member-key]")?.dataset.memberKey;
    const member = this.actor.system.stackOf(stackKey)?.roster.find((m) => m.key === key);
    if (member?.actorUuid) {
      const actor = await fromUuid(member.actorUuid);
      actor?.sheet?.render(true);
    }
  }

  static async #onDeleteRecord(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    const key = target.closest("[data-member-key]")?.dataset.memberKey;
    if (!stackKey || !key) return;
    // Dropping a DEAD or DETACHED record is pure bookkeeping — it never touches
    // size.current (those bodies already left the headcount).
    await groups.patchStack(this.actor, stackKey, (s) => {
      s.roster = s.roster.filter((m) => m.key !== key);
    });
    this.render();
  }

  static async #onRemoveStack(event, target) {
    const stackKey = GroupSheet.#stackKey(target);
    if (!stackKey) return;
    await groups.removeStack(this.actor, stackKey);
    this.render();
  }

  /** Mark a stack's bodies as in their lair, or not. */
  static async #onStackLair(event, target) {
    await pressStackLair(this.actor, GroupSheet.#stackKey(target), target);
  }

  /** The faction line's four presses (group-faction.mjs): each writes through lib's org and the sheet redraws. */
  static async #onJoinFaction() {
    await pressJoin(this.actor);
    this.render();
  }

  static async #onMakeFaction() {
    await pressMakeOwn(this.actor);
    this.render();
  }

  static async #onLeaveFaction() {
    await pressLeave(this.actor);
    this.render();
  }

  static #onOpenFaction() {
    pressOpen(this.actor);
  }

  /** A row's Roll: a refusal says why before the dialog opens, and the side chosen may still give no bodies. */
  static async #onRollEncounter(event, target) {
    const stack = this.actor.system.stackOf(GroupSheet.#stackKey(target));
    if (!stack) return;
    const refused = (result) => result.reason === "noChance" || notifyGuidance("warn", loc(`roll.refused.${result.reason}`, result));
    const refusal = rollRefusal(this.actor, stack);
    if (refusal) return refused(refusal);
    const choice = await GroupSheet.#askRoll(stack);
    if (!choice) return;
    const result = await rollEncounter(this.actor, stack.key, choice);
    if (!result.ok) refused(result);
    this.render();
  }
}
