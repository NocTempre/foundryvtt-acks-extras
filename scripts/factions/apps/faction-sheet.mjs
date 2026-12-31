/* global game, ui, foundry, fromUuid, fromUuidSync, Actor */
/**
 * FactionSheet — ActorSheetV2 for the `acks-extras.faction` sub-type.
 *
 * Its tabs, in groups. PROFILE (`front-page.mjs`): what it wants, what lies between it and
 * the party, whom to talk to and where it is strong. GROUND: seat, places and
 * quarters. IDENTITY: kind, parent, colour and pictures, for a seat that may edit. ORG CHART and LOCATIONS: the organisation's rows as a
 * tree of cards with the tools that roll, add, edit and send them out, and as
 * the places they stand on (lib's org-chart-ui.mjs draws both). MEMBERS and RECORD
 * (`members-tab.mjs`): everyone the organisation affiliates as portraits, by where
 * they stand, and what each did. STAFF (`staff-tab.mjs`): its posts and who holds
 * them. MONEY (`money-tab.mjs`): treasury, wages and ledger, for a seat that owns it.
 * STRENGTH: the unnamed people counted by level; the Judge edits it cell by cell
 * and a player reads it unless it is hidden whole.
 * RELATIONS: its own stance toward other organisations, the reverse view, and
 * totals per subject. SERVICES, JOINING and INTERVIEW:
 * what it does for outsiders, how one gets in and what counts there (`dealings-tab.mjs`). STANDING: the Judge's ledger of valued, reasoned rows
 * about a party, a character or an organisation, totalled per subject. HIJINKS,
 * TRIALS, SYNDICATE: a syndicate's work (`hijinks-board.mjs`). PETITIONS, SENATORS,
 * SENATE: a realm's senate (`senate-board.mjs`). NOTES: the shared record and, for the Judge, a private one.
 *
 * Drops are read by what is dropped and by the tab showing: a place seats the
 * organisation or joins its holdings, a faction becomes a relation, a ledger
 * row or the parent, anyone else joins the membership or opens a ledger row.
 * Goods are refused.
 *
 * Array rows are rewritten whole on every edit. A schema array cannot be
 * patched by index through the form, so the row controls carry no `name` and
 * answer to their own change listeners, which stop the event before the form's
 * submit-on-change sees it.
 */
import { MODULE_ID, LANG_PREFIX, FACTION_TYPE, FACTION_KINDS, RELATION_STANCES } from "../constants.mjs";
import {
  addHolding, allFactions, isFaction, mayCurate, regardedByFactions, removeHolding, removeRelation,
  setRelation,
} from "../standing.mjs";
import {
  factionRecord, headcountOf, normalizeStrength, readableLeaderUuid, readableRows, strengthColumnTotals, strengthRevenue,
  strengthTotal,
} from "../standing-logic.mjs";
import { acksExtras } from "../../namespace.mjs";
import { liveRows } from "../../lib/group-logic.mjs";
import { ORG_ACTIONS, actorExists, bindOfficerDrops, chartContext, hostLeaderLine, locationsContext, restoreHeldDrafts } from "../../lib/org-chart-ui.mjs";
import { indexPlaces, wouldCycle } from "../../lib/place-logic.mjs";
import { occupantRow } from "../../lib/place.mjs";
import { isLocation } from "../../lib/place-kind.mjs";
import { keyboardTabs } from "../../lib/tab-keys.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import { docOf, makeLoc, refOf } from "../../lib/util.mjs";
import { isGoods } from "../../lib/item-model.mjs";
import { refuseGoods } from "../../lib/bundles.mjs";
import { DISTRICT_TYPE } from "../../formation/district-zone.mjs";
import { PicksMixin } from "../../lib/picks.mjs";
import { enrichFor } from "../../lib/secrets.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { TabGroupsMixin } from "../../lib/tab-groups.mjs";
import { EditModeMixin } from "../../lib/edit-mode.mjs";
import { WatchMixin } from "../../lib/watch-mixin.mjs";
import { actorSocket, isBeing } from "../../lib/actor-socket.mjs";
import { bindSockets } from "../../lib/document-socket.mjs";
import { abstractHead } from "../../lib/scene-art.mjs";
import { hijinksSet, plain } from "../hijinks.mjs";
import { HIJINK_ACTIONS, bindHijinks, hijinksView, worksHijinks } from "./hijinks-board.mjs";
import { DEALING_ACTIONS, bindDealings, dealingsView, pressAsk, waitsClock } from "./dealings-tab.mjs";
import { FRONT_ACTIONS, frontView, wearColor } from "./front-page.mjs";
import { NEWCOMER, PEOPLE_ACTIONS, bindPeople, peopleView } from "./members-tab.mjs";
import { STAFF_ACTIONS, bindStaff, staffView } from "./staff-tab.mjs";
import { MONEY_ACTIONS, moneyView } from "./money-tab.mjs";
import { CAROUSING_ACTIONS, MENU_PAGES, bindMenus, menuView } from "../../location/apps/carousing-tab.mjs";
import { FIRE_ACTIONS, HOUSE_CONTROLS, PLACE_TABS, bindFire, fireClock, fireView, houseTab, houseTabs, loadFire } from "../../location/apps/fire-pages.mjs";
import { houseOf, onHouse, seatOf } from "../../location/apps/house.mjs";
import { SCHOOL_ACTIONS, bindSchool, pressTake, runsSchool, schoolPages, schoolUuids, showsActor } from "../../location/apps/school-pages.mjs";
import { isSchool } from "../../location/school/store.mjs";
import { TRACKER_ACTIONS, TRACKER_PAGES, bindTracker, trackAbout, trackerView } from "./tracker-tab.mjs";
import { STANDING_ACTIONS, recordAbout, standingView } from "./standing-tab.mjs";
import { SENATE_ACTIONS, bindSenate, isSenate, senateView } from "./senate-board.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const loc = makeLoc(LANG_PREFIX);

/**
 * A stance on the shared scale, the worst first as an attitude runs.
 * @param {string} stance
 */
const stanceScale = (stance) => scaleOf({ label: loc("sheet.stance"), steps: RELATION_STANCES.toReversed().map((s) => ({ value: s, label: loc(`stance.${s}`) })), on: stance, small: true });

/**
 * Every quarter drawn as a District in the world, as picker options:
 * `{uuid, label}` with the scene named before the region.
 */
export function districtRegionOptions() {
  const out = [];
  for (const scene of game.scenes ?? []) {
    for (const region of scene.regions ?? []) {
      if (region.behaviors.every((b) => !(b.type === DISTRICT_TYPE))) continue;
      out.push({ uuid: region.uuid, label: `${scene.name} › ${region.name}` });
    }
  }
  return out;
}

/** The fields of a stored row that its own line of the sheet writes, by list. */
const ROW_FIELDS = Object.freeze({ holdings: ["note"], members: ["title", "quantity"] });

/** The actor sheet registered as the default for the faction sub-type. */
export class FactionSheet extends TabGroupsMixin(EditModeMixin(WatchMixin(PicksMixin(HandlebarsApplicationMixin(ActorSheetV2))))) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-flush", "acks-extras-faction-sheet", "acks-extras-win--sheet", "acks-extras-win--tall"],
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      ...ORG_ACTIONS,
      ...HIJINK_ACTIONS,
      ...SENATE_ACTIONS,
      openDoc: FactionSheet.#onOpenDoc,
      clearSeat: FactionSheet.#onClearSeat,
      clearLeader: FactionSheet.#onClearLeader,
      addControl: FactionSheet.#onAddControl,
      removeControl: FactionSheet.#onRemoveControl,
      removeMember: FactionSheet.#onRemoveMember,
      toggleMemberHidden: FactionSheet.#onToggleMemberHidden,
      addStrengthRow: FactionSheet.#onAddStrengthRow,
      removeStrengthRow: FactionSheet.#onRemoveStrengthRow,
      addStrengthColumn: FactionSheet.#onAddStrengthColumn,
      removeStrengthColumn: FactionSheet.#onRemoveStrengthColumn,
      toggleStrengthHidden: FactionSheet.#onToggleStrengthHidden,
      ...STANDING_ACTIONS,
      ...TRACKER_ACTIONS,
      ...FRONT_ACTIONS,
      ...DEALING_ACTIONS,
      ...PEOPLE_ACTIONS,
      ...STAFF_ACTIONS,
      ...MONEY_ACTIONS,
      ...SCHOOL_ACTIONS,
      ...onHouse({ ...CAROUSING_ACTIONS, ...FIRE_ACTIONS }),
      addRelation: FactionSheet.#onAddRelation,
      removeRelation: FactionSheet.#onRemoveRelation,
      toggleRelationHidden: FactionSheet.#onToggleRelationHidden,
      removeHolding: FactionSheet.#onRemoveHolding,
      toggleHoldingHidden: FactionSheet.#onToggleHoldingHidden,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/factions/faction-sheet.hbs`, scrollable: [".tab.active", ".acks-extras-org__scroll"] },
  };

  /** The tabs' groups down the side (lib/tab-groups.mjs). */
  static TAB_GROUPS = [
    { id: "overview", icon: "fa-flag", label: "ACKS-LIB.tabGroup.profile", tabs: ["overview", "ground", "locations", "identity"] },
    { id: "people", icon: "fa-user-group", label: "ACKS-LIB.tabGroup.people", tabs: ["yard", "members", "record", "staff", "money", "strength", "orgChart"] },
    { id: "dealings", icon: "fa-handshake", label: "ACKS-LIB.tabGroup.dealings", tabs: ["services", "joining", "interview", "encounters"] },
    { id: "house", icon: "fa-house", label: "ACKS-LIB.tabGroup.house", onTop: true, tabs: ["carousing", "lodging", "fire", "blame", "rebuilding"] },
    { id: "secrets", icon: "fa-eye-slash", label: "ACKS-LIB.tabGroup.secrets", tabs: ["tracker", "cause", "returns", "ways"] },
    { id: "ways", icon: "fa-stairs", label: "ACKS-LIB.tabGroup.ways", tabs: ["found"] },
    { id: "ties", icon: "fa-link", label: "ACKS-LIB.tabGroup.ties", tabs: ["relations", "standing"] },
    { id: "schemes", icon: "fa-mask", label: "ACKS-LIB.tabGroup.schemes", tabs: ["hijinks", "trials", "syndicate", "petitions", "senators", "senate"] },
    { id: "notes", icon: "fa-note-sticky", label: "ACKS-LIB.tabGroup.notes", tabs: ["notes"] },
  ];

  static TAB_PAGES = true;

  /** The groups of a gladiator school: its money stands with the terms, in a group of its own. */
  static SCHOOL_GROUPS = FactionSheet.TAB_GROUPS.flatMap((group) => (group.id === "people"
    ? [{ ...group, tabs: group.tabs.filter((id) => id !== "money") }, { id: "school", icon: "fa-hand-fist", label: "ACKS-LIB.tabGroup.school", tabs: ["money", "terms"] }]
    : [group]));

  /** @override */
  _tabGroups() {
    return isSchool(/** @type {never} */ (this.actor)) ? FactionSheet.SCHOOL_GROUPS : super._tabGroups();
  }

  static TABS = {
    primary: {
      tabs: [
        { id: "overview", icon: "fas fa-flag" },
        { id: "ground", icon: "fas fa-map" },
        { id: "identity", icon: "fas fa-palette" },
        { id: "orgChart", icon: "fas fa-sitemap" },
        { id: "locations", icon: "fas fa-map-location-dot" },
        { id: "yard", icon: "fas fa-hand-fist" },
        { id: "members", icon: "fas fa-user-group" },
        { id: "record", icon: "fas fa-list-check" },
        { id: "staff", icon: "fas fa-user-tie" },
        { id: "money", icon: "fas fa-sack-dollar" },
        { id: "terms", icon: "fas fa-scale-unbalanced" },
        { id: "strength", icon: "fas fa-people-group" },
        { id: "services", icon: "fas fa-gem" },
        { id: "joining", icon: "fas fa-door-open" },
        { id: "interview", icon: "fas fa-comments" },
        { id: "carousing", icon: "fas fa-wine-glass" },
        { id: "lodging", icon: "fas fa-bed" },
        { id: "fire", icon: "fas fa-fire" },
        { id: "blame", icon: "fas fa-comment-slash" },
        { id: "rebuilding", icon: "fas fa-trowel-bricks" },
        { id: "encounters", icon: "fas fa-table-list" },
        { id: "tracker", icon: "fas fa-eye-slash" },
        { id: "cause", icon: "fas fa-fire" },
        { id: "returns", icon: "fas fa-moon" },
        { id: "ways", icon: "fas fa-stairs" },
        { id: "found", icon: "fas fa-stairs" },
        { id: "relations", icon: "fas fa-link" },
        { id: "standing", icon: "fas fa-scale-balanced" },
        { id: "hijinks", icon: "fas fa-mask" },
        { id: "trials", icon: "fas fa-gavel" },
        { id: "syndicate", icon: "fas fa-coins" },
        { id: "petitions", icon: "fas fa-scroll" },
        { id: "senators", icon: "fas fa-users" },
        { id: "senate", icon: "fas fa-landmark" },
        { id: "notes", icon: "fas fa-book" },
      ],
      initial: "overview",
      labelPrefix: `${LANG_PREFIX}.sheet.tab`,
    },
    carousingPages: MENU_PAGES,
    lodgingPages: MENU_PAGES,
    trackerPages: TRACKER_PAGES,
  };

  /** The day and the waits as last drawn (`waitsClock`). */
  #clock = "";

  /** The seat's rebuilding as last drawn (`fireClock`). */
  #fireClock = "";

  /** @override */
  _watchList() {
    const shown = (/** @type {Actor.Stored} */ actor) => actor.uuid === this.actor.system.seatUuid || showsActor(/** @type {never} */ (this.actor), actor);
    // A mark on somebody, such as slain or in bed, moves them in the yard, and the keeper's coin is an item of theirs.
    const marked = (/** @type {{parent: Actor.Stored}} */ { parent }) => Boolean(parent?.uuid) && shown(parent);
    const passed = () => waitsClock(/** @type {never} */ (this.actor)) !== this.#clock || fireClock(seatOf(this.actor)) !== this.#fireClock;
    return [["updateWorldTime", passed], ["updateActor", shown], ["deleteActor", shown], ...["createActiveEffect", "deleteActiveEffect", "createItem", "updateItem", "deleteItem"].map((hook) => [hook, marked])];
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const sys = actor.system;
    const isGM = game.user.isGM;
    Object.assign(context, abstractHead(actor, docOf(readableLeaderUuid(/** @type {object} */ (sys), isGM))));
    const seat = await this.#house();
    context.house = seat;
    context.editing = game.user.isGM ? this.editSwitch : null;
    context.actor = actor;
    context.system = sys;
    context.isGM = isGM;
    const works = worksHijinks(actor);
    const sits = isSenate(actor);
    this.#clock = waitsClock(/** @type {never} */ (actor));
    const dealings = await dealingsView(/** @type {never} */ (actor), this.isEditable);
    const opt = (value, label, selected) => ({ value, label, selected });
    context.kindOptions = FACTION_KINDS.map((k) => opt(k, loc(`kind.${k}`), k === sys.kind));
    context.kindLabel = loc(`kind.${sys.kind}`);
    // Relations, holdings, the strength table and the ledger are written by a
    // seat Foundry lets edit the faction (a Judge, or a player granted OWNER);
    // the hidden marks are a Judge's alone.
    context.canCurate = this.isEditable;
    context.canHide = isGM && this.isEditable;

    // The subject's own name while it exists; the name stamped on the row is
    // what is left to read once it does not.
    const liveName = (uuid) => docOf(uuid)?.name ?? "";

    // What it holds.
    context.seat = refOf(sys.seatUuid);
    // A leader the sync read cannot find is deleted only where the async read, taken after any pack's index, cannot either.
    const leader = refOf(readableLeaderUuid(sys, isGM));
    context.leader = leader && { ...leader, gone: leader.missing && !(await actorExists(leader.uuid)) };
    // "+ Make the chieftain" stands beside a deleted leader and in a blank leader line, where a village's Roll recorded the leader's role on this faction.
    context.leaderMake = hostLeaderLine(actor, { leaderUuid: sys.leaderUuid, gone: Boolean(context.leader?.gone) });
    context.parent = refOf(sys.parentUuid);
    // The parent picker offers every other faction that would not close a
    // loop. It is a named form field, so it always carries the stored value
    // among its options, or the next submit-on-change writes the field empty.
    const factions = allFactions();
    const index = indexPlaces(factions.map(factionRecord));
    context.parentOptions = [
      opt("", loc("sheet.none"), !sys.parentUuid),
      ...factions
        .filter((f) => f.uuid !== actor.uuid && (f.uuid === sys.parentUuid || !wouldCycle(actor.uuid, f.uuid, index)))
        .map((f) => opt(f.uuid, f.name, f.uuid === sys.parentUuid)),
    ];
    if (sys.parentUuid && factions.every((f) => !(f.uuid === sys.parentUuid))) {
      context.parentOptions.push(opt(sys.parentUuid, context.parent.name, true));
    }

    const held = new Set(sys.controls);
    context.controls = (sys.controls ?? []).map((uuid) => {
      const region = fromUuidSync(uuid);
      const scene = region?.parent;
      return { uuid, label: region ? `${scene?.name ?? ""} › ${region.name}` : uuid, missing: !region };
    });
    context.districtOptions = districtRegionOptions().filter((o) => !held.has(o.uuid));

    // The other places it keeps; a hidden holding is the Judge's own.
    context.holdings = readableRows(sys.holdings, isGM)
      .map((row) => ({ ...row, name: liveName(row.uuid) || row.name || row.uuid, missing: !docOf(row.uuid) }));

    // Relations: its own stance toward each other organisation, then the
    // reverse view. The picker offers every other faction it has no row about.
    const listed = new Set((sys.relations ?? []).map((r) => r.uuid));
    context.relations = readableRows(sys.relations, isGM)
      .map((row) => ({
        ...row,
        name: liveName(row.uuid) || row.name || row.uuid,
        missing: !docOf(row.uuid),
        stanceLabel: loc(`stance.${row.stance}`),
        stanceScale: stanceScale(row.stance),
        stanceOptions: RELATION_STANCES.map((s) => opt(s, loc(`stance.${s}`), s === row.stance)),
      }));
    context.relationOptions = allFactions()
      .filter((f) => f.uuid !== actor.uuid && !listed.has(f.uuid))
      .map((f) => ({ uuid: f.uuid, label: f.name }));
    context.regardedBy = readableRows(regardedByFactions(actor), isGM)
      .map((row) => ({ ...row, stanceLabel: loc(`stance.${row.stance}`), stanceScale: stanceScale(row.stance) }));

    // The organisation's chart and the places its rows stand on.
    context.orgChart = await chartContext(actor, this, { isGM });
    context.orgLocations = locationsContext(actor, { isGM });

    // Members: everyone the organisation affiliates (its roster, then each chart row's holder), with a live check that the actor still exists.
    // A school's own fighters and staff are for whoever runs it.
    const house = /** @type {import("../../location/school/fields.mjs").SchoolHouse} */ (actor);
    const runs = runsSchool(house);
    context.members = liveRows(readableRows(sys.affiliation ?? sys.members, isGM)).filter(({ school }) => runs || !school)
      .map((row) => ({
        ...row,
        missing: !fromUuidSync(row.uuid),
        // A chart row's holder is titled on the chart, and a group's count is its own.
        typed: this.isEditable && !row.derived,
        counted: this.isEditable && !row.derived && row.kind !== "group",
        kindLabel: game.i18n.localize(`ACKS-LOCATION.occupant.kind.${row.kind}`),
      }));
    // The tally counts only what this reader can see.
    context.headcount = isGM ? sys.headcount : headcountOf(context.members);

    // The strength table: hidden whole or shown whole. A row's head is its
    // level, its label, or both; the revenue column is offered to the Judge
    // always and to a reader only when a row states one.
    const strength = normalizeStrength(sys.strength?.toObject?.() ?? sys.strength);
    const revenue = strengthRevenue(strength);
    const rowHead = (r) => {
      const level = r.level === null ? "" : loc("sheet.strengthLevelOf", { n: r.level });
      return [level, r.label].filter(Boolean).join(" · ");
    };
    context.strength = isGM || !strength.hidden
      ? {
          visible: true,
          hidden: strength.hidden,
          note: strength.note,
          columns: strength.columns.map((c, col) => ({ col, label: c.label })),
          rows: strength.rows.map((r, index) => ({
            index,
            level: r.level,
            label: r.label,
            head: rowHead(r),
            counts: r.counts.map((n, col) => ({ col, n })),
            revenue: r.revenue,
          })),
          columnTotals: strengthColumnTotals(strength),
          total: strengthTotal(strength),
          revenue,
          revenueShown: revenue === null ? "" : String(revenue),
          hasRevenue: revenue !== null || context.canCurate,
        }
      : { visible: false };

    if (works) await hijinksSet.load();
    const people = /** @type {import("./members-tab.mjs").Person[]} */ (context.members);
    const elsewhere = runs ? schoolUuids(house) : new Set();
    const leads = /** @type {{uuid: string, name: string} | null} */ (context.leader);
    context.people = peopleView(this, { members: people, leader: leads, elsewhere });
    context.staff = staffView(this, people);
    const school = schoolPages(this, () => moneyView(house));
    context.school = school;
    // What it has and owes is for whoever keeps it, which for a school is its keeper's player.
    context.money = school?.money ?? (house.isOwner && !isSchool(house) ? moneyView(house) : null);
    // Its yard shows a school's people: the members' page is there for anybody else it has, and for whoever may add one.
    const noMembers = runs && !this.isEditable && people.every(({ uuid }) => elsewhere.has(uuid) || uuid === leads?.uuid);

    // A page with nothing to show is left out for a seat that can put nothing there.
    const shown = { identity: false, record: context.people.record.any, staff: context.staff.any || runs, strength: context.strength.visible && context.strength.columns.length > 0 };
    const absent = new Set([
      ...(works ? [] : ["hijinks", "trials", "syndicate"]), ...(sits ? [] : ["petitions", "senators", "senate"]),
      ...(this.isEditable ? [] : Object.keys(shown).filter((id) => !shown[id])), context.strength.visible ? "" : "strength", context.money ? "" : "money",
      ...(runs ? [] : ["yard"]), isGM ? "" : "tracker", school?.terms ? "" : "terms", noMembers ? "members" : "",
      ...PLACE_TABS.filter((id) => !houseTabs(seat).has(id)),
      dealings.showsServices ? "" : "services", dealings.showsJoining ? "" : "joining", dealings.showsInterview ? "" : "interview",
    ]);
    context.dealings = dealings;
    this.tabGroups.primary = houseTab(this.tabGroups.primary, houseTabs(seat));
    if (absent.has(this.tabGroups.primary)) this.tabGroups.primary = "overview";
    const tabs = Object.fromEntries(Object.entries(this._prepareTabs("primary")).filter(([id]) => !absent.has(id)));
    context.tabs = tabs;
    for (const [id, tab] of Object.entries(tabs)) tab.label = game.i18n.localize(`${LANG_PREFIX}.sheet.tab.${id}`);

    context.tracker = isGM ? trackerView(this) : null;
    const ledger = standingView(actor);
    Object.assign(context, ledger, frontView(actor, { leaderUuid: leader?.uuid ?? "", members: context.members, standing: ledger.standing }));

    if (works) context.hijinks = await hijinksView(actor, this.isEditable);
    if (sits) context.senate = await senateView(this);

    const enrich = (html) => enrichFor(actor, html);
    context.notesHTML = await enrich(sys.notes);
    context.gmNotesHTML = isGM ? await enrich(sys.gmNotes) : "";
    return context;
  }

  /** The menus and the fire of the place it is seated at; null where there is no such place. */
  async #house() {
    const house = houseOf(this);
    this.#fireClock = fireClock(seatOf(this.actor));
    if (!house) return null;
    await loadFire();
    return { fire: fireView(house), carousing: menuView(house, "carousing"), lodging: menuView(house, "lodging") };
  }

  /**
   * The seat's menus and fire are played by whoever sees them, each press asking a Judge's seat.
   * @override
   * @param {boolean} disabled
   */
  _toggleDisabled(disabled) {
    super._toggleDisabled(disabled);
    if (!disabled) return;
    for (const control of this.element.querySelectorAll(HOUSE_CONTROLS)) control.disabled = false;
  }

  /* -------------------------------------------- */
  /*  Drops                                        */
  /* -------------------------------------------- */

  /**
   * @override — goods from elsewhere are refused (`refuseGoods`), neither moved
   * nor copied; any other item is the base class's.
   */
  async _onDropItem(event, item) {
    if (isGoods(item) && item.parent?.uuid !== this.actor.uuid) {
      refuseGoods(this.actor);
      return null;
    }
    return super._onDropItem(event, item);
  }

  /** @override */
  async _onDropActor(event, actor) {
    if (!actor || actor.uuid === this.actor.uuid || !this.isEditable) return;
    // A domain is neither a member nor a holding. Asked through the api, so
    // this file imports nothing of domains.
    if (acksExtras.domains?.isDomain?.(actor)) {
      notifyGuidance("warn", loc("sheet.domainDropped", { name: actor.name }));
      return;
    }
    // An officer line takes its own drops (the chart's `bindOfficerDrops`); one that reached here is not the sheet's to file.
    if (event?.target?.closest?.("[data-org-drop]")) return;
    const tab = event?.target?.closest?.(".tab")?.dataset?.tab ?? this.tabGroups.primary;
    if (tab === "yard" && isBeing(actor)) {
      const trainee = /** @type {Actor.Stored} */ (actor);
      await pressTake(/** @type {never} */ (this.actor), trainee);
      return;
    }
    // A place takes the seat when dropped on the seat row or when there is no
    // seat yet, and otherwise joins the holdings — never both.
    if (isLocation(actor)) {
      if (event?.target?.closest?.('[data-drop-zone="seat"]') || !this.actor.system.seatUuid) return this.#setSeat(actor);
      return this.#addHolding(actor);
    }
    /** @type {unknown} */
    const dropped = actor;
    if (tab === "tracker") {
      await trackAbout(/** @type {never} */ (this), /** @type {never} */ (dropped));
      return;
    }
    // An organisation is read by the tab showing: whom we deal with, what the
    // ledger says about them, or whom we answer to.
    if (isFaction(actor)) {
      if (tab === "relations") return this.#addRelation(actor);
      if (tab === "standing") return recordAbout(this.actor, actor);
      return this.#setParent(actor);
    }
    if (event?.target?.closest?.('[data-drop-zone="leader"]')) {
      await this.actor.update({ "system.leaderUuid": actor.uuid });
      return;
    }
    if (tab === "standing") return recordAbout(this.actor, actor);
    if (tab === "joining" || tab === "interview") await pressAsk(/** @type {never} */ (this.actor), /** @type {never} */ (dropped));
    else await this.#addMember(actor);
  }

  async #setSeat(place) {
    await this.actor.update({ "system.seatUuid": place.uuid });
    ui.notifications.info(loc("sheet.seated", { name: place.name }));
  }

  /** Put a place on the holdings. A place already held is a no-op, not a duplicate. */
  async #addHolding(place) {
    if (await addHolding(this.actor, place)) {
      ui.notifications.info(loc("sheet.holdingAdded", { name: place.name }));
      return;
    }
    if (!mayCurate(this.actor)) notifyGuidance("warn", loc("sheet.judgeOnly"));
  }

  /** Open a relation with another organisation, at neutral. A second drop is a no-op. */
  async #addRelation(faction) {
    if (this.actor.system.relationTo(faction.uuid)) return;
    if (await setRelation(this.actor, faction, { stance: "neutral" })) {
      ui.notifications.info(loc("sheet.relationAdded", { name: faction.name }));
      return;
    }
    if (!mayCurate(this.actor)) notifyGuidance("warn", loc("sheet.judgeOnly"));
  }

  async #setParent(faction) {
    const index = indexPlaces(allFactions().map(factionRecord));
    if (wouldCycle(this.actor.uuid, faction.uuid, index)) {
      notifyGuidance("warn", loc("sheet.cycle", { name: faction.name }));
      return;
    }
    await this.actor.update({ "system.parentUuid": faction.uuid });
  }

  /** Put an actor on the membership. A second drop is a no-op, not a duplicate. */
  async #addMember(actor) {
    const rows = (this.actor.system.members ?? []).map((r) => r.toObject?.() ?? r);
    if (rows.some((r) => r.uuid === actor.uuid)) return;
    await this.actor.update({ "system.members": [...rows, occupantRow(actor)] });
    ui.notifications.info(loc("sheet.joined", { name: actor.name }));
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

  static async #onClearSeat() {
    await this.actor.update({ "system.seatUuid": "" });
  }

  static async #onClearLeader() {
    await this.actor.update({ "system.leaderUuid": "" });
  }

  static async #onAddControl() {
    const uuid = this.element.querySelector('[data-pick="controlPick"]')?.value;
    if (!uuid) return;
    const held = [...(this.actor.system.controls ?? [])];
    if (held.includes(uuid)) return;
    await this.actor.update({ "system.controls": [...held, uuid] });
  }

  static async #onRemoveControl(_event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    const held = (this.actor.system.controls ?? []).filter((u) => u !== uuid);
    await this.actor.update({ "system.controls": held });
  }

  static async #onRemoveMember(_event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    const stored = (this.actor.system.members ?? []).map((r) => r.toObject?.() ?? r);
    // A concealed row is not drawn for a player and is not theirs to drop.
    if (!game.user.isGM && stored.some((r) => r.uuid === uuid && r.hidden)) return;
    // The deeds of somebody the players were never told of stay untold once the row is gone.
    const covert = stored.some((r) => r.uuid === uuid && r.hidden);
    const deeds = /** @type {import("../people-logic.mjs").Deed[]} */ (this.actor.system.record);
    const record = plain(deeds).map((deed) => (covert && deed.uuid === uuid ? { ...deed, hidden: true } : deed));
    await this.actor.update({ "system.members": stored.filter((r) => r.uuid !== uuid), ...(covert ? { "system.record": record } : {}) });
  }

  /** The hidden mark is the Judge's secret: any other seat is refused with the sheet's own warning. */
  #judgeOnly() {
    if (game.user.isGM) return false;
    notifyGuidance("warn", loc("sheet.judgeOnly"));
    return true;
  }

  static async #onToggleMemberHidden(_event, target) {
    if (this.#judgeOnly()) return;
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    const rows = (this.actor.system.members ?? []).map((r) => r.toObject?.() ?? r)
      .map((r) => (r.uuid === uuid ? { ...r, hidden: !r.hidden } : r));
    await this.actor.update({ "system.members": rows });
  }

  /* -------------------------------------------- */
  /*  Strength                                     */
  /* -------------------------------------------- */

  /** The stored strength as a plain, normalised object to edit and write back. */
  #strength() {
    const sys = this.actor.system;
    return normalizeStrength(sys.strength?.toObject?.() ?? sys.strength);
  }

  /**
   * Write the whole strength block, normalised, against the stored table. A table
   * the Judge hid is not drawn for another seat and is not theirs to write.
   * @param {object} strength
   */
  async #writeStrength(strength) {
    if (!this.isEditable) return;
    if (!game.user.isGM && this.#strength().hidden) return;
    await this.actor.update({ "system.strength": normalizeStrength(strength) });
  }

  static async #onAddStrengthRow() {
    const s = this.#strength();
    s.rows.push({ level: null, label: "", counts: s.columns.map(() => 0), revenue: null });
    await this.#writeStrength(s);
  }

  static async #onRemoveStrengthRow(_event, target) {
    const index = Number(target.closest("[data-index]")?.dataset.index);
    const s = this.#strength();
    if (!Number.isInteger(index) || index < 0 || index >= s.rows.length) return;
    s.rows.splice(index, 1);
    await this.#writeStrength(s);
  }

  static async #onAddStrengthColumn() {
    const s = this.#strength();
    s.columns.push({ label: "" });
    for (const r of s.rows) r.counts.push(0);
    await this.#writeStrength(s);
  }

  static async #onRemoveStrengthColumn(_event, target) {
    const col = Number(target.closest("[data-col]")?.dataset.col);
    const s = this.#strength();
    if (!Number.isInteger(col) || col < 0 || col >= s.columns.length) return;
    s.columns.splice(col, 1);
    for (const r of s.rows) r.counts.splice(col, 1);
    await this.#writeStrength(s);
  }

  static async #onToggleStrengthHidden() {
    if (this.#judgeOnly()) return;
    const s = this.#strength();
    s.hidden = !s.hidden;
    await this.#writeStrength(s);
  }

  /**
   * One cell of the strength table, named by its path: `column.<c>.label`,
   * `row.<r>.level|label|revenue`, `row.<r>.count.<c>`, or `note`. The block
   * is written whole; normalisation turns a blank level or revenue into none
   * and a blank count into zero.
   */
  async #onStrengthField(target) {
    const [head, i, field, j] = String(target.dataset.strength ?? "").split(".", 4);
    const s = this.#strength();
    const value = target.value;
    if (head === "note") s.note = value;
    else if (head === "column") {
      const c = s.columns[Number(i)];
      if (!c || field !== "label") return;
      c.label = value;
    } else if (head === "row") {
      const r = s.rows[Number(i)];
      if (!r) return;
      if (field === "count") {
        const col = Number(j);
        if (!(col >= 0 && col < r.counts.length)) return;
        r.counts[col] = value;
      } else if (field === "level" || field === "revenue") r[field] = value === "" ? null : value;
      else if (field === "label") r.label = value;
      else return;
    } else return;
    await this.#writeStrength(s);
  }

  static async #onAddRelation() {
    const uuid = this.element.querySelector('[data-pick="relationPick"]')?.value;
    const other = uuid ? await fromUuid(uuid).catch(() => null) : null;
    if (other) await this.#addRelation(other);
  }

  static async #onRemoveRelation(_event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    await removeRelation(this.actor, uuid);
  }

  static async #onToggleRelationHidden(_event, target) {
    if (this.#judgeOnly()) return;
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    await this.#writeRelation(uuid, { hidden: !this.actor.system.relationTo(uuid)?.hidden });
  }

  static async #onRemoveHolding(_event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    await removeHolding(this.actor, uuid);
  }

  static async #onToggleHoldingHidden(_event, target) {
    if (this.#judgeOnly()) return;
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    const rows = (this.actor.system.holdings ?? []).map((r) => r.toObject?.() ?? r)
      .map((r) => (r.uuid === uuid ? { ...r, hidden: !r.hidden } : r));
    await this.actor.update({ "system.holdings": rows });
  }

  /**
   * @override
   * The per-row controls of the two schema arrays bind here rather than to the
   * form: they carry no `name`, because a form patch of an array field would
   * rewrite it by index. Core locks a reader's form at the end of its own pass,
   * so the buttons a reader keeps are opened after it.
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    wearColor(this.element, this.actor);
    keyboardTabs(this.element);
    bindOfficerDrops(this);
    restoreHeldDrafts(this);
    bindHijinks(this);
    bindSenate(this);
    bindTracker(this);
    bindDealings(this);
    bindPeople(this);
    bindStaff(this);
    bindSchool(this);
    const house = houseOf(this);
    if (house) for (const bind of [bindMenus, bindFire]) bind(house);
    bindSockets(this.element, { [NEWCOMER]: actorSocket({
      write: async (uuid) => {
        const actor = docOf(uuid);
        if (actor) await this.#addMember(actor);
      },
    }) }, { editable: this.isEditable });
    for (const el of this.element.querySelectorAll("[data-row-field]")) {
      el.addEventListener("change", (event) => this.#onRowField(event));
    }
    for (const el of this.element.querySelectorAll("[data-strength]")) {
      el.addEventListener("change", (event) => {
        event.stopPropagation();
        void this.#onStrengthField(event.currentTarget);
      });
    }
  }

  /**
   * One field of one row of `system.relations`, `system.holdings` or
   * `system.members`: the note, a relation's stance, a member's title and
   * count, never the hidden mark. The event is stopped so the
   * form's submit-on-change does not race this write with a stale form snapshot.
   * The row is found in the stored list, so a row not drawn for this seat is
   * left as it stands.
   */
  async #onRowField(event) {
    event.stopPropagation();
    const target = event.currentTarget;
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    const [array, field] = String(target.dataset.rowField ?? "").split(".", 2);
    if (!uuid || !field) return;
    if (array === "relations") {
      if (field !== "stance" && field !== "note") return;
      return this.#writeRelation(uuid, { [field]: target.value });
    }
    if (!ROW_FIELDS[array]?.includes(field)) return;
    const stored = (this.actor.system[array] ?? []).map((r) => r.toObject?.() ?? r);
    if (!game.user.isGM && stored.some((r) => r.uuid === uuid && r.hidden)) return;
    const value = field === "quantity" ? Math.max(0, Math.trunc(Number(target.value) || 0)) : target.value;
    const rows = stored.map((r) => (r.uuid === uuid ? { ...r, [field]: value } : r));
    await this.actor.update({ [`system.${array}`]: rows });
  }

  /**
   * Change one relation row through the feature's writer, so the name is
   * refreshed and the relations hook fires from the one place that fires it.
   * A row whose organisation is gone is struck through and can only be
   * removed — there is no document left to write it against.
   */
  async #writeRelation(uuid, changes) {
    const other = uuid ? await fromUuid(uuid).catch(() => null) : null;
    if (other) await setRelation(this.actor, other, changes);
  }
}

/** Register the sheet as the default for the faction sub-type (called from init). */
export function registerFactionSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, FactionSheet, {
    types: [FACTION_TYPE],
    makeDefault: true,
    label: `${LANG_PREFIX}.sheet.name`,
  });
}
