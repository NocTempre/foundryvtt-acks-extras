/* global game, ui, foundry, fromUuid, Actor, Hooks */
/**
 * DomainSheet — ActorSheetV2 for the `acks-extras.domain` sub-type, in the
 * character sheet's frame as the party sheet takes it. The band — the
 * heraldry, the title before the name, the morale figures — is the window
 * header (lib `moveBandIntoHeader`). Under it stands one frame over every
 * page: the ruler, the liege, the classification and the alignment, then one
 * row of the domain's sums and its treasury (domain-frame.mjs decides them).
 * The pages are grouped down the side (lib/tab-groups.mjs), one matter to a
 * page: Month (what waits this month, its events, morale, the months past),
 * Territory, Holdings with Troops, Ledger, Encounters for the Judge alone, Realm and
 * Notes. Each page is a part of its own that scrolls at its root, so each
 * keeps its place across the re-render every edit makes, and what the frame
 * shows no page repeats.
 *
 * The sheet is as editable as Foundry says the seat may make it: an owner
 * edits and anyone else reads. What the Judge keeps from a seat that is not the
 * Judge's is what that seat is not shown: the Judge's notes, the monsters that come, a hidden holding,
 * the Hidden and Revealed columns, and a land value not revealed. The writers
 * that must check every other domain — the liege and the holdings — or that
 * make a document — a vassal row promoted to a domain, a settlement founded —
 * ask Foundry's own rights for the seat (`domains.mjs`).
 *
 * Drops are read by what is dropped: a place is held, a domain dropped on the
 * liege chip becomes the liege and anywhere else becomes a vassal, and any
 * other actor becomes the ruler. Items are refused: a domain carries nothing.
 * The two chips also take a picker, for an actor not to hand to drag.
 *
 * The lists are named form rows (`system.territory.0.families`), written whole
 * on submit: `_processFormData` fills each row's unrendered fields from the
 * stored document and turns the index-keyed objects a form submits back into
 * rows before the model cleans them.
 */
import {
  MODULE_ID, LANG_PREFIX, DOMAIN_TYPE, CLASSIFICATIONS, EXPENSE_LINES, HOLDING_ROLES, REVENUE_LINES,
} from "../constants.mjs";
import { askOne, pickOne as askPick } from "../../lib/ask.mjs";
import { ROW_LISTS, alignRowsById, hexCountOf, keepCandidates, keepPaintedRow } from "../domain-logic.mjs";
import { DOMAIN_FLAG, territoryOf } from "../domain-map.mjs";
import { buildDomainFrame, shownFigure } from "../domain-frame.mjs";
import {
  allDomains, familiesOf, foundSettlement, hold, isDomain, promoteVassal, rulerNameOf, seenVassalsOf, setLiege, shelfRealmReady, wouldCycle,
} from "../domains.mjs";
import { COURT_ACTIONS } from "../court.mjs";
import { monthLedger, monthSet, strongholdOf } from "../month.mjs";
import { FAVOR_ACTIONS, bondRows } from "./favor-board.mjs";
import { isGroupActor } from "../../lib/group-logic.mjs";
import { BUILDING_ACTIONS, buildingView } from "./building-board.mjs";
import { CLAIM_ACTIONS } from "./claim-board.mjs";
import { RULER_ACTIONS, moraleView, needsOf } from "./ruler-board.mjs";
import { LAND_ACTIONS, landView } from "./land-board.mjs";
import { LEVY_ACTIONS, bindLevies, levyView } from "./levy-board.mjs";
import { INCURSION_ACTIONS, incursionView } from "./incursion-board.mjs";
import { MONTH_ACTIONS, monthView } from "./month-board.mjs";
import { REALM_ACTIONS, realmMonthView } from "./realm-board.mjs";
import { PLAN_ACTIONS, realmPlanView } from "./realm-plan-board.mjs";
import { SCALE_TEMPLATE } from "../../lib/scale.mjs";
import { keepUnrenderedFields, rowListUpdate, rowsOf } from "../../lib/sheet-rows.mjs";
import { isLocation, isMarkerActor } from "../../lib/place.mjs";
import { docOf, escape, makeLoc, refOf } from "../../lib/util.mjs";
import { isGoods } from "../../lib/item-model.mjs";
import { refuseGoods } from "../../lib/bundles.mjs";
import { TabGroupsMixin } from "../../lib/tab-groups.mjs";
import { moveBandIntoHeader } from "../../lib/header-band.mjs";
import { ALIGNMENTS } from "../../lib/vocab.mjs";
import { enrichFor } from "../../lib/secrets.mjs";
import { FACTION_TYPE } from "../../factions/constants.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const loc = makeLoc(LANG_PREFIX);
const ROMAN = ["I", "II", "III", "IV", "V", "VI"];
const T = `modules/${MODULE_ID}/templates/domains`;

/** The actor types the ruler picker offers: the system's own people. A drop takes any actor that is not a marker. */
const RULER_TYPES = new Set(["character", "monster"]);

/**
 * The presses a reader keeps on a sheet core has disabled: the tab pills, the
 * rail cells that open a tab, and the names that open another sheet. Each
 * reads; none writes.
 */
const VIEW_ACTIONS = new Set(["tab", "goTab", "openDoc"]);

/** The pages drawn for the Judge's seat alone: what roams the domain, and the Judge's own plans. */
const JUDGE_TABS = new Set(["odds", "monsters", "realmMonth", "plan", "judgeNotes"]);

/** The classes a dialog this sheet opens wears: the design system's, and the scroll contract. */
const DIALOG_CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll"];

const opt = (value, label, selected) => ({ value, label, selected });

/** Fresh-row templates; the schema's initials fill the rest. */
const ROW_DEFAULTS = {
  territory: () => ({ id: foundry.utils.randomID() }),
  holdings: () => ({ id: foundry.utils.randomID(), role: "settlement" }),
  structures: () => ({ id: foundry.utils.randomID() }),
  vassalRows: () => ({ id: foundry.utils.randomID() }),
  favors: () => ({ id: foundry.utils.randomID() }),
  duties: () => ({ id: foundry.utils.randomID() }),
  arrivals: () => ({ id: foundry.utils.randomID() }),
  encounters: () => ({ id: foundry.utils.randomID(), at: game.time.worldTime }),
  otherRevenue: () => ({ id: foundry.utils.randomID() }),
  otherExpenses: () => ({ id: foundry.utils.randomID() }),
};

/** A modal yes-or-no, resolving true only on yes. */
async function confirm(title, text) {
  const ok = await DialogV2.confirm({
    classes: DIALOG_CLASSES,
    window: { title },
    content: `<p>${escape(text)}</p>`,
    modal: true,
  });
  return ok === true;
}

/**
 * Ask for one of `options` (`{value, label}`), or null when the dialog is
 * closed. The select is wrapped by its caption, so it is named without an id.
 */
async function pickOne({ title, label, options }) {
  if (!options.length) {
    ui.notifications.info(loc("frame.pickNone"));
    return null;
  }
  const picked = await askPick({ title, label, options, labelClass: "acks-extras-domain-sheet__pick", okLabel: loc("frame.choose"), modal: true });
  return typeof picked === "string" && picked ? picked : null;
}

/** The actor sheet for the `acks-extras.domain` sub-type; the file header says how it is laid out. */
export class DomainSheet extends TabGroupsMixin(HandlebarsApplicationMixin(ActorSheetV2)) {
  static DEFAULT_OPTIONS = {
    // no-scroll: this sheet scrolls at its tab PART roots, not at
    // `.window-content`. ApplicationV2 restores scroll per part, and a sheet
    // whose fields submit on change re-renders on every edit; the scroller
    // lives in styles/domains.css.
    classes: ["acks-ui", "acks-extras", "acks-extras-domain-sheet", "acks-extras-scroll", "acks-extras-flush", "acks-extras-win--sheet", "acks-extras-win--tall"],
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      openDoc: DomainSheet.#onOpenDoc,
      goTab: DomainSheet.#onGoTab,
      editHeraldry: DomainSheet.#onEditHeraldry,
      pickRuler: DomainSheet.#onPickRuler,
      clearRuler: DomainSheet.#onClearRuler,
      pickLiege: DomainSheet.#onPickLiege,
      clearLiege: DomainSheet.#onClearLiege,
      rowAdd: DomainSheet.#onRowAdd,
      rowDelete: DomainSheet.#onRowDelete,
      keepTract: DomainSheet.#onKeepTract,
      releaseVassal: DomainSheet.#onReleaseVassal,
      promoteVassal: DomainSheet.#onPromoteVassal,
      foundSettlement: DomainSheet.#onFoundSettlement,
      ...MONTH_ACTIONS,
      ...LAND_ACTIONS,
      ...CLAIM_ACTIONS,
      ...BUILDING_ACTIONS,
      ...RULER_ACTIONS,
      ...LEVY_ACTIONS,
      ...FAVOR_ACTIONS,
      ...INCURSION_ACTIONS,
      ...COURT_ACTIONS,
      ...REALM_ACTIONS,
      ...PLAN_ACTIONS,
    },
  };

  /** The band, the frame, the tab row, then one part per page, each its own scroller. */
  static PARTS = {
    band: { template: `${T}/domain-band.hbs` },
    frame: { template: `${T}/domain-frame.hbs` },
    tabs: { template: `${T}/domain-tabs.hbs` },
    month: { template: `${T}/domain-tab-month.hbs`, scrollable: [""] },
    events: { template: `${T}/domain-tab-events.hbs`, scrollable: [""] },
    morale: { template: `${T}/domain-tab-morale.hbs`, templates: [SCALE_TEMPLATE], scrollable: [""] },
    past: { template: `${T}/domain-tab-past.hbs`, scrollable: [""] },
    hexes: { template: `${T}/domain-tab-hexes.hbs`, scrollable: [""] },
    people: { template: `${T}/domain-tab-people.hbs`, scrollable: [""] },
    places: { template: `${T}/domain-tab-places.hbs`, scrollable: [""] },
    stronghold: { template: `${T}/domain-tab-stronghold.hbs`, scrollable: [""] },
    troops: { template: `${T}/domain-tab-troops.hbs`, scrollable: [""] },
    revenue: { template: `${T}/domain-tab-revenue.hbs`, templates: [`${T}/domain-lines.hbs`], scrollable: [""] },
    expenses: { template: `${T}/domain-tab-expenses.hbs`, templates: [`${T}/domain-lines.hbs`], scrollable: [""] },
    odds: { template: `${T}/domain-tab-odds.hbs`, scrollable: [""] },
    monsters: { template: `${T}/domain-tab-monsters.hbs`, templates: [SCALE_TEMPLATE], scrollable: [""] },
    vassals: { template: `${T}/domain-tab-vassals.hbs`, scrollable: [""] },
    others: { template: `${T}/domain-tab-others.hbs`, scrollable: [""] },
    favors: { template: `${T}/domain-tab-favors.hbs`, templates: [`${T}/domain-bonds.hbs`], scrollable: [""] },
    duties: { template: `${T}/domain-tab-duties.hbs`, templates: [`${T}/domain-bonds.hbs`], scrollable: [""] },
    arrivals: { template: `${T}/domain-tab-arrivals.hbs`, scrollable: [""] },
    realmMonth: { template: `${T}/domain-tab-realm-month.hbs`, scrollable: [""] },
    plan: { template: `${T}/domain-tab-plan.hbs`, scrollable: [""] },
    notes: { template: `${T}/domain-tab-notes.hbs`, scrollable: [""] },
    judgeNotes: { template: `${T}/domain-tab-judge-notes.hbs`, scrollable: [""] },
  };

  /** The pages' groups down the side (lib/tab-groups.mjs). */
  static TAB_GROUPS = [
    { id: "month", icon: "fa-hourglass-half", label: `${LANG_PREFIX}.sheet.group.month`, tabs: ["month", "events", "morale", "past"] },
    { id: "territory", icon: "fa-map", label: `${LANG_PREFIX}.sheet.group.territory`, tabs: ["hexes", "people"] },
    { id: "holdings", icon: "fa-city", label: `${LANG_PREFIX}.sheet.group.holdings`, tabs: ["places", "stronghold", "troops"] },
    { id: "ledger", icon: "fa-coins", label: `${LANG_PREFIX}.sheet.group.ledger`, tabs: ["revenue", "expenses"] },
    { id: "encounters", icon: "fa-dragon", label: `${LANG_PREFIX}.sheet.group.encounters`, tabs: ["odds", "monsters"] },
    { id: "realm", icon: "fa-sitemap", label: `${LANG_PREFIX}.sheet.group.realm`, tabs: ["vassals", "others", "favors", "duties", "arrivals", "realmMonth", "plan"] },
    { id: "notes", icon: "fa-book", label: `${LANG_PREFIX}.sheet.group.notes`, tabs: ["notes", "judgeNotes"] },
  ];

  static TABS = {
    primary: {
      tabs: [
        { id: "month", icon: "fa-solid fa-hourglass-half" },
        { id: "events", icon: "fa-solid fa-bolt" },
        { id: "morale", icon: "fa-solid fa-face-smile" },
        { id: "past", icon: "fa-solid fa-clock-rotate-left" },
        { id: "hexes", icon: "fa-solid fa-map" },
        { id: "people", icon: "fa-solid fa-wheat-awn" },
        { id: "places", icon: "fa-solid fa-city" },
        { id: "stronghold", icon: "fa-solid fa-chess-rook" },
        { id: "troops", icon: "fa-solid fa-flag" },
        { id: "revenue", icon: "fa-solid fa-coins" },
        { id: "expenses", icon: "fa-solid fa-receipt" },
        { id: "odds", icon: "fa-solid fa-dice-d20" },
        { id: "monsters", icon: "fa-solid fa-dragon" },
        { id: "vassals", icon: "fa-solid fa-sitemap" },
        { id: "others", icon: "fa-solid fa-user-group" },
        { id: "favors", icon: "fa-solid fa-gift" },
        { id: "duties", icon: "fa-solid fa-scroll" },
        { id: "arrivals", icon: "fa-solid fa-truck" },
        { id: "realmMonth", icon: "fa-solid fa-calendar" },
        { id: "plan", icon: "fa-solid fa-compass-drafting" },
        { id: "notes", icon: "fa-solid fa-book" },
        { id: "judgeNotes", icon: "fa-solid fa-eye" },
      ],
      initial: "month",
      labelPrefix: `${LANG_PREFIX}.sheet.tab`,
    },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    // A shelf domain reads its vassals and held places as documents, not index rows.
    await shelfRealmReady(actor);
    // The unset ledger lines are worked out from the imported tables.
    await monthSet.load();
    const sys = actor.system;
    const isGM = game.user.isGM;
    context.actor = actor;
    context.system = sys;
    context.isGM = isGM;
    // Core's answer: an owner edits and a reader with the sheet open does not.
    context.canEdit = this.isEditable;
    // Promote and Found make an actor.
    context.canCreate = context.canEdit && game.user.can("ACTOR_CREATE");
    context.lock = context.canEdit ? "" : "disabled";
    context.tabs = Object.fromEntries(Object.entries(this._prepareTabs("primary")).filter(([id]) => isGM || !JUDGE_TABS.has(id)));
    for (const [id, tab] of Object.entries(context.tabs)) tab.label = loc(`sheet.tab.${id}`);

    // --- who rules it, and under whom -----------------------------------
    context.ruler = refOf(sys.rulerUuid);
    context.liege = refOf(sys.parentUuid);
    context.classificationOptions = [
      opt("", loc("sheet.unclassified"), !sys.classification),
      ...CLASSIFICATIONS.map((k) => opt(k, loc(`classification.${k}`), k === sys.classification)),
    ];
    context.alignmentOptions = [
      opt("", loc("sheet.rulersAlignment"), !sys.alignment),
      ...Object.keys(ALIGNMENTS).map((k) => opt(k, loc(`alignment.${k}`), k === sys.alignment)),
    ];

    // --- the sums ----------------------------------------------------------
    // The territory with the map read in: the hexes painted into this domain
    // count beside the stored rows, and add no families.
    const territory = territoryOf(actor);
    const hexCount = hexCountOf(territory);
    const families = familiesOf(actor);
    const ledger = monthLedger(/** @type {never} */ (actor));
    const partialNote = loc("sheet.partial", { unset: ledger.unset, unknown: ledger.unknown });
    context.families = families;
    context.hexCount = hexCount;
    const { minimumGp } = strongholdOf(actor);
    context.frame = buildDomainFrame({
      ruler: context.ruler,
      rulerName: sys.rulerName,
      liege: context.liege,
      liegeName: sys.liegeName,
      canEdit: context.canEdit,
      families,
      hexCount,
      strongholdValue: sys.strongholdValue,
      minimumGp,
      ledger,
      partialNote,
    }, loc);

    // --- the land ----------------------------------------------------------
    // A stored row renders as named form rows under its stored index; a row
    // read from the map renders as text, since a named input would store it
    // on the next submit, and is kept only by its Keep press.
    context.territory = territory.map((row) => ({
      ...row,
      hexLabelsText: (row.hexLabels ?? []).join(", "),
      painted: row.mapState === "painted",
      stale: row.mapState === "stale",
      landShown: isGM || row.revealed,
      believedShown: row.believed ?? "—",
    }));

    // --- what it holds -----------------------------------------------------
    context.holdings = rowsOf(sys.holdings)
      .map((row, index) => {
        const doc = row.uuid ? docOf(row.uuid) : null;
        const market = doc?.system?.market ?? null;
        return {
          ...row,
          index,
          placed: Boolean(row.uuid),
          missing: Boolean(row.uuid) && !doc,
          shownName: doc?.name ?? (row.name || loc("sheet.unnamed")),
          placeFamilies: shownFigure(market?.urbanFamilies),
          placeMarketClass: market ? (ROMAN[(doc.system.marketClass ?? 0) - 1] ?? "—") : "—",
          roleOptions: HOLDING_ROLES.map((r) => opt(r, loc(`role.${r}`), r === row.role)),
          marketClassOptions: [opt("", "—", row.marketClass === null), ...ROMAN.map((n, i) => opt(i + 1, n, row.marketClass === i + 1))],
        };
      })
      .filter((row) => isGM || !row.hidden);
    context.structures = rowsOf(sys.structures).map((row, index) => ({ ...row, index }));

    // --- the month -----------------------------------------------------------
    const lineView = (side, keys, amounts) => keys.map((key, i) => ({
      key,
      path: `system.${side}.${key}`,
      label: loc(`line.${key}`),
      line: sys[side][key],
      amount: amounts[i],
      totalShown: shownFigure(amounts[i].total),
    }));
    context.ledger = {
      revenue: lineView("revenue", REVENUE_LINES, ledger.revenue),
      expenses: lineView("expenses", EXPENSE_LINES, ledger.expenses),
      otherRevenue: rowsOf(sys.otherRevenue).map((row, index) => ({ ...row, index })),
      otherExpenses: rowsOf(sys.otherExpenses).map((row, index) => ({ ...row, index })),
      tributeIn: { ...ledger.tributeIn, shown: shownFigure(ledger.tributeIn.total) },
      tributeOwed: ledger.tributeOut.owed,
      banditsShown: ledger.lost === 0 ? "" : shownFigure(ledger.lost),
      revenueShown: shownFigure(ledger.totals.revenue),
      expensesShown: shownFigure(ledger.totals.expenses),
    };
    context.month = monthView(actor);
    context.land = landView(actor);
    context.levy = await levyView(actor);
    const projects = await buildingView(actor);
    const raising = projects.filter(({ kind, finished }) => kind === "structure" && !finished).length;
    context.raising = raising > 0 ? loc("build.raising", { n: String(raising) }) : "";
    context.needs = needsOf(actor, { canEdit: context.canEdit, projects, leftOut: context.frame.leftOut });
    context.morale = moraleView(/** @type {never} */ (actor));
    Object.assign(context.tabs.month, { pending: context.needs.length, pendingTip: loc("needs.pending") });
    Object.assign(context.tabs.events, { pending: context.month.told, pendingTip: loc("month.told", { n: context.month.told }) });
    if (isGM) {
      context.incursion = await incursionView(actor);
      context.realmMonth = realmMonthView(actor);
      context.realmPlan = await realmPlanView(actor);
    }

    // --- the realm -----------------------------------------------------------
    context.vassalDomains = seenVassalsOf(actor).map((d) => {
      const f = familiesOf(d);
      return {
        uuid: d.uuid,
        name: d.name,
        // Releasing writes the vassal, so it is drawn where this seat owns that one.
        canRelease: context.canEdit && d.isOwner,
        ruler: rulerNameOf(d),
        families: f.peasant + f.urban,
        tributeShown: shownFigure(d.system.tributeGp),
      };
    });
    const classChecks = (hexes) => CLASSIFICATIONS.map((k) => ({ key: k, label: loc(`classification.${k}`), checked: (hexes?.classes ?? []).includes(k) }));
    context.vassalRows = rowsOf(sys.vassalRows).map((row, index) => ({
      ...row,
      index,
      domainLabels: (row.domainHexes?.labels ?? []).join(", "),
      realmLabels: (row.realmHexes?.labels ?? []).join(", "),
      domainClasses: classChecks(row.domainHexes),
      realmClasses: classChecks(row.realmHexes),
    }));
    context.favors = bondRows(sys.favors);
    context.duties = bondRows(sys.duties);

    const enrich = (html) => enrichFor(actor, html);
    context.notesHTML = await enrich(sys.notes);
    context.gmNotesHTML = isGM ? await enrich(sys.gmNotes) : "";
    return context;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // Core disables every control of a sheet its reader cannot edit, the
    // pills and the presses that only read among them.
    if (!this.isEditable) {
      for (const button of this.element.querySelectorAll("button[data-action]")) {
        if (VIEW_ACTIONS.has(button.dataset.action)) button.disabled = false;
      }
    }
    bindLevies(this.element);
    try {
      moveBandIntoHeader(this.element);
    } catch (error) {
      console.error(`${MODULE_ID} | domain sheet: band failed`, error);
    }
  }

  /**
   * A fold a reader opened stays open across the re-render every edit makes.
   * @param {string} partId
   * @param {HTMLElement} newElement
   * @param {HTMLElement} priorElement
   * @param {foundry.applications.api.HandlebarsApplicationMixin.PartState} state
   */
  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    for (const fold of newElement.querySelectorAll("details[data-domain-fold]")) {
      fold.open = priorElement.querySelector(`details[data-domain-fold="${fold.dataset.domainFold}"]`)?.open ?? fold.open;
    }
  }

  /* -------------------------------------------- */
  /*  Form                                         */
  /* -------------------------------------------- */

  /**
   * @override — every list is written whole. Each submitted list is first
   * matched to the stored one by row id (`alignRowsById`), which also puts a
   * hidden holding and an unrevealed land value back for a seat that is not the
   * Judge's, so a row added or removed since the render moves no other; then a
   * row's unrendered fields keep their stored values, and each list is turned
   * back into rows and normalised before the model cleans it.
   */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const source = this.actor._source;
    const seesSecrets = game.user.isGM;
    // A seat that is not shown the Judge's notes cannot write them either.
    if (!seesSecrets && data.system) delete data.system.gmNotes;
    if (data.system) {
      for (const key of Object.keys(ROW_LISTS)) {
        if (key in data.system) data.system[key] = alignRowsById(data.system[key], source.system?.[key], { list: key, seesSecrets });
      }
    }
    keepUnrenderedFields(data, source);
    if (data.system) {
      for (const [key, normalize] of Object.entries(ROW_LISTS)) {
        if (key in data.system) data.system[key] = rowsOf(data.system[key]).map((row) => normalize(row));
      }
    }
    return data;
  }

  /* -------------------------------------------- */
  /*  Drops                                        */
  /* -------------------------------------------- */

  /** @override — a domain carries nothing; goods are refused in the words every such sheet uses. */
  async _onDropItem(event, item) {
    if (isGoods(item)) refuseGoods(this.actor);
    return null;
  }

  /** @override */
  async _onDropActor(event, actor) {
    if (!actor || actor.uuid === this.actor.uuid || !this.isEditable) return;
    if (isLocation(actor)) return this.#hold(actor);
    if (isDomain(actor)) {
      if (event?.target?.closest?.('[data-drop-zone="liege"]')) return this.#setLiege(this.actor, actor);
      return this.#setLiege(actor, this.actor);
    }
    if (actor.type === FACTION_TYPE) {
      notifyGuidance("warn", loc("sheet.notARuler", { name: actor.name }));
      return;
    }
    await this.#setRuler(actor);
  }

  async #setRuler(actor) {
    await this.actor.update({ "system.rulerUuid": actor.uuid, "system.rulerName": actor.name });
    ui.notifications.info(loc("sheet.rulerSet", { name: actor.name }));
  }

  async #hold(place) {
    const result = await hold(this.actor, place);
    if (result.ok) ui.notifications.info(loc("sheet.held", { name: place.name }));
    else this.#refused(result, place.name);
  }

  /**
   * Say in words why a writer refused. Only the Judge's seat is told which
   * domain holds a place already held, since a seat that is not the Judge's
   * may not be shown that domain's row.
   */
  #refused(result, name) {
    if (result.reason === "notOwner") notifyGuidance("warn", loc("sheet.notOwner", { name: this.actor.name }));
    else if (result.reason === "noCreate") notifyGuidance("warn", loc("sheet.noCreate"));
    else if (result.reason === "heldElsewhere") {
      notifyGuidance("warn", result.other
        ? loc("sheet.heldElsewhere", { name, other: result.other.name })
        : loc("sheet.heldElsewhereUnnamed", { name }));
    }
  }

  /** Make `liege` the liege of `vassal`, with the loop refused in words. */
  async #setLiege(vassal, liege) {
    const result = await setLiege(vassal, liege);
    if (result.ok) ui.notifications.info(loc("sheet.liegeSet", { vassal: vassal.name, liege: liege.name }));
    else if (result.reason === "cycle") notifyGuidance("warn", loc("sheet.cycle", { vassal: vassal.name, liege: liege.name }));
    else if (result.reason === "notOwner") notifyGuidance("warn", loc("sheet.notOwner", { name: vassal.name }));
  }

  /* -------------------------------------------- */
  /*  Actions                                      */
  /* -------------------------------------------- */

  static async #onOpenDoc(_event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid).catch(() => null);
    doc?.sheet?.render(true);
  }

  /** A press that opens the page its figure is kept on. */
  static #onGoTab(_event, target) {
    const tab = target.dataset.tab;
    if (tab) this.changeTab(tab, "primary");
  }

  /** The heraldry: the domain's picture, and its token's where the token still wears the old one. */
  static async #onEditHeraldry() {
    const actor = this.actor;
    const FilePickerCls = foundry.applications.apps.FilePicker.implementation;
    await new FilePickerCls({
      type: "image",
      current: actor.img,
      callback: async (path) => {
        const update = { img: path };
        if (actor.prototypeToken?.texture?.src === actor.img) update["prototypeToken.texture.src"] = path;
        await actor.update(update);
      },
    }).browse();
  }

  /** Choose the ruler from the world's people the seat can see, for one not to hand to drag. */
  static async #onPickRuler() {
    if (!this.isEditable) return;
    const options = (game.actors?.contents ?? [])
      .filter((a) => RULER_TYPES.has(a.type) && !isMarkerActor(a) && a.permission >= CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => ({ value: a.uuid, label: a.name }));
    const uuid = await pickOne({ title: loc("frame.pickRuler"), label: loc("field.ruler"), options });
    const actor = uuid ? docOf(uuid) : null;
    if (actor) await this.#setRuler(actor);
  }

  static async #onClearRuler() {
    await this.actor.update({ "system.rulerUuid": "", "system.rulerName": "" });
  }

  /** Choose the liege from every other domain the seat can see that would not close a loop. */
  static async #onPickLiege() {
    if (!this.isEditable) return;
    const actor = this.actor;
    const options = allDomains()
      .filter((d) => d.uuid !== actor.uuid && d.uuid !== actor.system.parentUuid && d.testUserPermission(game.user, "LIMITED") && !wouldCycle(actor, d))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({ value: d.uuid, label: d.name }));
    const uuid = await pickOne({ title: loc("frame.pickLiege"), label: loc("field.liege"), options });
    const liege = uuid ? docOf(uuid) : null;
    if (liege) await this.#setLiege(actor, liege);
  }

  static async #onClearLiege() {
    const result = await setLiege(this.actor, null);
    if (result.ok) ui.notifications.info(loc("frame.liegeCleared", { vassal: this.actor.name }));
  }

  /* A row control submits the form first: it writes a whole list from the
   * stored document, so an edit still in flight would be written over. */
  static async #onRowAdd(_event, target) {
    const path = target.dataset.array;
    if (!path || !(path in ROW_DEFAULTS)) return;
    await this.submit();
    const update = rowListUpdate(this.actor.system.toObject(), path, (list) => list.push(ROW_DEFAULTS[path]()));
    if (update) await this.actor.update(update);
  }

  static async #onRowDelete(_event, target) {
    const path = target.dataset.array;
    const index = Number(target.dataset.index);
    const id = target.dataset.id;
    if (!path || !(path in ROW_LISTS) || !Number.isInteger(index)) return;
    if (!(await confirm(loc("sheet.removeRowTitle"), loc("sheet.removeRow")))) return;
    await this.submit();
    // The row is found by its id, so a row removed or added while the dialog
    // was open cannot make this remove another; a row with no id (written
    // before rows had them) is found by its index.
    const update = rowListUpdate(this.actor.system.toObject(), path, (list) => {
      const at = id ? list.findIndex((row) => row.id === id) : index;
      if (at >= 0) list.splice(at, 1);
    });
    if (update) await this.actor.update(update);
  }

  /**
   * Keep a hex read from the map as a stored row, so it can carry figures:
   * tied to a stored row naming no hex on a map and covering one hex at most,
   * where the Judge picks one (a record's row for that hex), else a row of its
   * own. Either way the row names the hex, and wins it from then on.
   */
  static async #onKeepTract(_event, target) {
    if (!this.isEditable) return;
    const { scene: sceneUuid, key, label = "" } = target.dataset;
    if (!sceneUuid || !key) return;
    await this.submit();
    const territory = rowsOf(this.actor.system.territory);
    const candidates = keepCandidates(territory);
    let rowId = null;
    if (candidates.length) {
      const tractName = (row) => row.label || (row.hexLabels ?? []).join(", ") || loc("sheet.tractN", { n: territory.findIndex((r) => r.id === row.id) + 1 });
      const picked = await pickOne({
        title: loc("sheet.keepTitle", { hex: label }),
        label: loc("sheet.keepAs"),
        options: [
          { value: "new", label: loc("sheet.keepNew") },
          ...candidates.map(({ row }) => ({ value: row.id, label: tractName(row) })),
        ],
      });
      if (!picked) return;
      rowId = picked === "new" ? null : picked;
    }
    const hex = { sceneUuid, key, label };
    const update = rowListUpdate(this.actor.system.toObject(), "territory", (list) => {
      list.splice(0, list.length, ...keepPaintedRow(list, hex, rowId, () => foundry.utils.randomID()));
    });
    if (update) await this.actor.update(update);
  }

  /** Cut a vassal domain loose: it keeps its record and answers to no liege. */
  static async #onReleaseVassal(_event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    const vassal = uuid ? await fromUuid(uuid).catch(() => null) : null;
    if (isDomain(vassal)) await this.#setLiege(vassal, null);
  }

  /** Make a vassal row a domain of its own, answering to this one; the row goes. */
  static async #onPromoteVassal(_event, target) {
    if (!this.isEditable || !game.user.can("ACTOR_CREATE")) return;
    const rowId = target.closest("[data-row-id]")?.dataset.rowId;
    const row = rowsOf(this.actor.system.vassalRows).find((r) => r.id === rowId);
    if (!row) return;
    const name = row.name || loc("sheet.unnamed");
    if (!(await confirm(loc("frame.promoteTitle"), loc("frame.promoteConfirm", { name })))) return;
    await this.submit();
    const result = await promoteVassal(this.actor, rowId, { label: (key) => loc(key) });
    if (result.ok) ui.notifications.info(loc("frame.promoted", { name: result.domain.name }));
    else this.#refused(result, name);
  }

  /** Found a settlement: a world location with a market, held here at once, its sheet opened for its families. */
  static async #onFoundSettlement() {
    if (!this.isEditable || !game.user.can("ACTOR_CREATE")) return;
    const asked = await askOne({
      title: loc("frame.foundTitle"),
      label: loc("field.name"),
      labelClass: "acks-extras-domain-sheet__pick",
      name: "settlement",
      value: loc("sheet.newSettlement"),
      okLabel: loc("frame.found"),
      trim: true,
      modal: true,
    });
    if (asked === null) return;
    const name = asked || loc("sheet.newSettlement");
    const result = await foundSettlement(this.actor, { name });
    if (result.ok) {
      ui.notifications.info(loc("frame.founded", { name: result.place.name }));
      result.place.sheet?.render(true);
    } else this.#refused(result, result.place?.name ?? name);
  }
}

/** Register the sheet as the default for the domain sub-type (called from init). */
export function registerDomainSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, DomainSheet, {
    types: [DOMAIN_TYPE],
    makeDefault: true,
    label: `${LANG_PREFIX}.sheet.name`,
  });
}

/**
 * Re-render the open domain sheets when an actor they read changes. Core
 * re-renders a sheet for its own document only, and a domain's sheet reads
 * others: every other domain (its vassals, its liege, the liege picker), the
 * places (a held settlement's families and market class, a held place
 * deleted), its ruler, and the regions painting hexes into it (its territory
 * read off the map). Renders are gathered and run once per burst of changes.
 * Called from init.
 */
export function registerDomainSheetRefresh() {
  const pending = new Set();
  const flush = foundry.utils.debounce(() => {
    for (const app of pending) if (app.rendered) app.render();
    pending.clear();
  }, 100);
  const reads = (sheetActor, actor) => isDomain(actor) || isGroupActor(actor) || isLocation(actor) || sheetActor?.system?.rulerUuid === actor.uuid;
  const changed = (actor) => {
    if (!actor) return;
    for (const app of DomainSheet.instances()) {
      if (!app.rendered || app.actor === actor) continue;
      if (reads(app.actor, actor)) pending.add(app);
    }
    if (pending.size) flush();
  };
  Hooks.on("updateActor", changed);
  Hooks.on("deleteActor", changed);
  Hooks.on("createActor", (actor) => {
    if (isDomain(actor) || isGroupActor(actor)) changed(actor);
  });
  // A region names the one domain it paints, and its hexes change on every stroke.
  const painted = (region) => {
    const uuid = region?.getFlag?.(MODULE_ID, DOMAIN_FLAG);
    if (!uuid) return;
    for (const app of DomainSheet.instances()) {
      if (app.rendered && app.actor?.uuid === uuid) pending.add(app);
    }
    if (pending.size) flush();
  };
  for (const hook of ["createRegion", "updateRegion", "deleteRegion"]) Hooks.on(hook, painted);
  // A scene deleted takes its regions with it, and no region hook fires for them.
  Hooks.on("deleteScene", () => {
    for (const app of DomainSheet.instances()) {
      if (app.rendered) pending.add(app);
    }
    if (pending.size) flush();
  });
}
