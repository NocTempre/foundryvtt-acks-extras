/* global game, ui, foundry, fromUuid, fromUuidSync, Actor */
/**
 * FactionSheet — ActorSheetV2 for the `acks-extras.faction` sub-type.
 *
 * Seven tabs. OVERVIEW: kind, seat, other holdings, leader, parent organisation
 * and controlled quarters. ORG CHART and LOCATIONS: the organisation's rows as a
 * tree of cards with the tools that roll, add, edit and send them out, and as
 * the places they stand on (lib's org-chart-ui.mjs draws both). MEMBERS: everyone
 * the organisation affiliates, its roster and then each chart row's holder (drag
 * an actor onto the sheet), with the STRENGTH table of unnamed people counted by
 * level beneath it; the Judge edits it cell by cell and a player reads it unless
 * it is hidden whole.
 * RELATIONS: its own stance toward other organisations, the reverse view, and
 * totals per subject. STANDING: the Judge's ledger of valued, reasoned rows
 * about a party, a character or an organisation, totalled per subject. NOTES:
 * the shared record and, for the Judge, a private one.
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
import { MODULE_ID, LANG_PREFIX, FACTION_TYPE, FACTION_KINDS, RELATION_STANCES, STANDING_SOURCES, SUBJECT_SCOPES } from "../constants.mjs";
import {
  addHolding, addStanding, allFactions, isFaction, mayCurate, regardedByFactions, removeHolding, removeRelation, removeStanding,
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
import { isLocation, occupantRow } from "../../lib/place.mjs";
import { keyboardTabs } from "../../lib/tab-keys.mjs";
import { docOf, escape as esc, makeLoc, refOf } from "../../lib/util.mjs";
import { isGoods } from "../../lib/item-model.mjs";
import { refuseGoods } from "../../lib/bundles.mjs";
import { DISTRICT_TYPE } from "../../formation/district-zone.mjs";
import { partyName, readFormations } from "../../formation/formation-model.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { PicksMixin } from "../../lib/picks.mjs";
import { enrichFor } from "../../lib/secrets.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const loc = makeLoc(LANG_PREFIX);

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

/** The actor sheet registered as the default for the faction sub-type. */
export class FactionSheet extends PicksMixin(HandlebarsApplicationMixin(ActorSheetV2)) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-faction-sheet"],
    position: { width: 680, height: 640 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      ...ORG_ACTIONS,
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
      addStanding: FactionSheet.#onAddStanding,
      removeStanding: FactionSheet.#onRemoveStanding,
      addRelation: FactionSheet.#onAddRelation,
      removeRelation: FactionSheet.#onRemoveRelation,
      toggleRelationHidden: FactionSheet.#onToggleRelationHidden,
      removeHolding: FactionSheet.#onRemoveHolding,
      toggleHoldingHidden: FactionSheet.#onToggleHoldingHidden,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/factions/faction-sheet.hbs`, scrollable: ["", ".acks-extras-org__scroll"] },
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "overview", icon: "fas fa-flag" },
        { id: "orgChart", icon: "fas fa-sitemap" },
        { id: "locations", icon: "fas fa-map-location-dot" },
        { id: "members", icon: "fas fa-user-group" },
        { id: "relations", icon: "fas fa-handshake" },
        { id: "standing", icon: "fas fa-scale-balanced" },
        { id: "notes", icon: "fas fa-book" },
      ],
      initial: "overview",
      labelPrefix: `${LANG_PREFIX}.sheet.tab`,
    },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const sys = actor.system;
    const isGM = game.user.isGM;
    context.actor = actor;
    context.system = sys;
    context.isGM = isGM;
    context.tabs = this._prepareTabs("primary");
    for (const [id, tab] of Object.entries(context.tabs)) tab.label = game.i18n.localize(`${LANG_PREFIX}.sheet.tab.${id}`);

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
        stanceOptions: RELATION_STANCES.map((s) => opt(s, loc(`stance.${s}`), s === row.stance)),
      }));
    context.relationOptions = allFactions()
      .filter((f) => f.uuid !== actor.uuid && !listed.has(f.uuid))
      .map((f) => ({ uuid: f.uuid, label: f.name }));
    context.regardedBy = readableRows(regardedByFactions(actor), isGM)
      .map((row) => ({ ...row, stanceLabel: loc(`stance.${row.stance}`) }));

    // The organisation's chart and the places its rows stand on.
    context.orgChart = await chartContext(actor, this, { isGM });
    context.orgLocations = locationsContext(actor, { isGM });

    // Members: everyone the organisation affiliates (its roster, then each chart row's holder), with a live check that the actor still exists.
    context.members = liveRows(readableRows(sys.affiliation ?? sys.members, isGM))
      .map((row) => ({
        ...row,
        missing: !fromUuidSync(row.uuid),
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

    // The ledger, and the running total per subject.
    const subjectLabel = (subject) => {
      if (subject.scope === "all") return loc("subject.all");
      return liveName(subject.uuid) || subject.name || subject.uuid || loc(`subject.${subject.scope}`);
    };
    const totals = new Map();
    context.standing = (sys.standing ?? []).map((r, index) => {
      const row = r.toObject?.() ?? r;
      const key = `${row.subject.scope}:${row.subject.uuid}`;
      const label = subjectLabel(row.subject);
      const prior = totals.get(key);
      totals.set(key, {
        label,
        scopeLabel: loc(`subject.${row.subject.scope}`),
        value: (prior?.value ?? 0) + (Number(row.value) || 0),
        wanted: (prior?.wanted ?? false) || row.source === "wanted",
      });
      return {
        index,
        subjectLabel: label,
        scopeLabel: loc(`subject.${row.subject.scope}`),
        value: row.value,
        valueClass: row.value > 0 ? "is-good" : row.value < 0 ? "is-bad" : "",
        signed: row.value > 0 ? `+${row.value}` : `${row.value}`,
        reason: row.reason,
        sourceLabel: loc(`source.${row.source}`),
        wanted: row.source === "wanted",
        day: dateLabel(Number(row.time) || 0),
      };
    });
    context.totals = [...totals.values()].map((t) => ({
      ...t,
      signed: t.value > 0 ? `+${t.value}` : `${t.value}`,
      valueClass: t.value > 0 ? "is-good" : t.value < 0 ? "is-bad" : "",
    }));
    context.wantedCount = (sys.standing ?? []).filter((r) => r.source === "wanted").length;

    const enrich = (html) => enrichFor(actor, html);
    context.notesHTML = await enrich(sys.notes);
    context.gmNotesHTML = isGM ? await enrich(sys.gmNotes) : "";
    return context;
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
    // A place takes the seat when dropped on the seat row or when there is no
    // seat yet, and otherwise joins the holdings — never both.
    if (isLocation(actor)) {
      if (event?.target?.closest?.('[data-drop-zone="seat"]') || !this.actor.system.seatUuid) return this.#setSeat(actor);
      return this.#addHolding(actor);
    }
    // An organisation is read by the tab showing: whom we deal with, what the
    // ledger says about them, or whom we answer to.
    if (isFaction(actor)) {
      if (tab === "relations") return this.#addRelation(actor);
      if (tab === "standing") return this.#promptStanding(actor);
      return this.#setParent(actor);
    }
    if (event?.target?.closest?.('[data-drop-zone="leader"]')) {
      await this.actor.update({ "system.leaderUuid": actor.uuid });
      return;
    }
    if (tab === "standing") return this.#promptStanding(actor);
    await this.#addMember(actor);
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
    await this.actor.update({ "system.members": stored.filter((r) => r.uuid !== uuid) });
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
   * rewrite it by index.
   */
  _onRender(context, options) {
    super._onRender?.(context, options);
    keyboardTabs(this.element);
    bindOfficerDrops(this);
    restoreHeldDrafts(this);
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
   * One field of one row of `system.relations` or `system.holdings`: the note,
   * and a relation's stance, never the hidden mark. The event is stopped so the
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
    if (array !== "holdings" || field !== "note") return;
    const stored = (this.actor.system.holdings ?? []).map((r) => r.toObject?.() ?? r);
    if (!game.user.isGM && stored.some((r) => r.uuid === uuid && r.hidden)) return;
    const rows = stored.map((r) => (r.uuid === uuid ? { ...r, note: target.value } : r));
    await this.actor.update({ "system.holdings": rows });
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

  static async #onAddStanding() {
    await this.#promptStanding(null);
  }

  static async #onRemoveStanding(_event, target) {
    const index = Number(target.closest("[data-index]")?.dataset.index);
    await removeStanding(this.actor, index);
  }

  /**
   * The ledger-row dialog: who it is about (everyone, a party, a character or
   * another organisation), how much, where it came from, and why. `preset` is
   * an actor dropped on the Standing tab, offered as the subject.
   */
  async #promptStanding(preset) {
    if (!mayCurate(this.actor)) return;
    const parties = Object.values(readFormations())
      .filter((f) => f?.actorId)
      .map((f) => ({ uuid: `Actor.${f.actorId}`, name: partyName(f) || docOf(`Actor.${f.actorId}`)?.name || f.actorId }));
    const characters = (game.actors ?? []).filter((a) => a.type === "character").map((a) => ({ uuid: a.uuid, name: a.name }));
    const factions = allFactions().filter((f) => f.uuid !== this.actor.uuid).map((f) => ({ uuid: f.uuid, name: f.name }));
    const presetFaction = preset && isFaction(preset) ? factions.find((f) => f.uuid === preset.uuid) : null;
    const presetParty = preset && !presetFaction ? parties.find((p) => p.uuid === preset.uuid) : null;
    const presetScope = presetFaction ? "faction" : presetParty ? "party" : preset ? "character" : (parties.length ? "party" : "character");
    if (preset && !presetFaction && !presetParty && characters.every((c) => !(c.uuid === preset.uuid))) {
      characters.unshift({ uuid: preset.uuid, name: preset.name });
    }
    const options = (list, selected) => list.map((o) => `<option value="${esc(o.uuid)}"${o.uuid === selected ? " selected" : ""}>${esc(o.name)}</option>`).join("");
    const scopeOptions = SUBJECT_SCOPES.map((s) => `<option value="${s}"${s === presetScope ? " selected" : ""}>${esc(loc(`subject.${s}`))}</option>`).join("");
    const sourceOptions = STANDING_SOURCES.map((s) => `<option value="${s}"${s === "manual" ? " selected" : ""}>${esc(loc(`source.${s}`))}</option>`).join("");
    const content = `
      <div class="form-group"><label>${esc(loc("standing.about"))}
        <select name="scope">${scopeOptions}</select></label></div>
      <div class="form-group"><label>${esc(loc("subject.party"))}
        <select name="party">${options(parties, presetParty?.uuid)}</select></label></div>
      <div class="form-group"><label>${esc(loc("subject.character"))}
        <select name="character">${options(characters, preset?.uuid)}</select></label></div>
      <div class="form-group"><label>${esc(loc("subject.faction"))}
        <select name="faction">${options(factions, presetFaction?.uuid)}</select></label></div>
      <div class="form-group"><label>${esc(loc("standing.value"))}
        <input type="number" name="value" value="0" step="1"></label></div>
      <div class="form-group"><label>${esc(loc("standing.source"))}
        <select name="source">${sourceOptions}</select></label></div>
      <div class="form-group"><label>${esc(loc("standing.reason"))}
        <input type="text" name="reason" value=""></label></div>`;
    const row = await foundry.applications.api.DialogV2.prompt({
      window: { title: loc("standing.addTitle", { name: this.actor.name }) },
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      content,
      ok: {
        callback: (_event, button) => {
          const f = button.form.elements;
          const scope = f.scope.value;
          const picker = { party: f.party, character: f.character, faction: f.faction }[scope];
          const uuid = picker?.value ?? "";
          return { subject: { scope, uuid }, value: f.value.value, source: f.source.value, reason: f.reason.value.trim() };
        },
      },
    });
    if (!row) return;
    if (row.subject.scope !== "all" && !row.subject.uuid) {
      notifyGuidance("warn", loc("standing.noSubject"));
      return;
    }
    await addStanding(this.actor, row);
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
