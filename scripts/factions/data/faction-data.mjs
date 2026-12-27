/* global foundry */
/**
 * FactionData — the `acks-extras.faction` actor sub-type: AN ORGANISATION.
 *
 * A guild, a temple, a syndicate, a noble house, the watch. It is an actor so
 * that everything that deals with people can deal with it: a reaction roll can
 * target it and a token of it can stand on a map. It adds a ledger — the
 * Judge's record of how it stands toward a party and its members, with the one
 * row that has a consequence of its own (`wanted`) — and what it holds: a seat
 * (a place), a leader, members, and the quarters it controls.
 *
 * Every value is what the Judge typed; nothing is derived from a rule.
 *
 * See docs/factions/DECISIONS.md, "A faction is an Actor sub-type (2026-09-16)".
 */
import { headcountOf, strengthColumnTotals, strengthRevenue, strengthTotal } from "../standing-logic.mjs";
import { acksCompatStubs } from "../../lib/actor-compat.mjs";
import { liveRows } from "../../lib/group-logic.mjs";
import { affiliationRows } from "../../lib/org-tree-logic.mjs";
import { docOf } from "../../lib/util.mjs";
import { num, str, int, occupantField, unitField } from "../../lib/fields.mjs";
import { MARKS } from "../../lib/record-strip.mjs";
import { schoolField } from "../../location/school/fields.mjs";
import { schoolPeople } from "../../location/school/logic.mjs";
import { FACTION_KINDS, RELATION_STANCES, STANDING_SOURCES, SUBJECT_SCOPES } from "../constants.mjs";
import { BRIBES, PHASES } from "../hijinks-logic.mjs";
import { dealingsFields } from "./dealings-data.mjs";
import { senateFields } from "./senate-data.mjs";
import { isWanted, rowsFor, sumStanding } from "../standing-logic.mjs";

const fields = foundry.data.fields;

/** Whom a row is about. */
const subjectField = () => new fields.SchemaField({
  scope: new fields.StringField({ required: true, initial: "party", choices: SUBJECT_SCOPES }),
  uuid: str(),
  name: str(),
});

/**
 * One standing row: who it is about, how much, why, when, and where it came
 * from. The subject's name is stored beside its uuid so a row about a vanished
 * party still says whom it was about.
 */
function standingField() {
  return new fields.SchemaField({
    subject: subjectField(),
    value: int(0),
    reason: str(),
    // World time, in seconds, when the row was written.
    time: int(0),
    source: new fields.StringField({ required: true, initial: "manual", choices: STANDING_SOURCES }),
    // Whether the row is the Judge's alone: shown and counted on no player's seat.
    hidden: new fields.BooleanField({ initial: false }),
  });
}

/**
 * One relation row: how THIS organisation regards another. Directed — the
 * other side's view is its own row on its own sheet. The name is stored beside
 * the uuid.
 */
function relationField() {
  return new fields.SchemaField({
    uuid: str(),
    name: str(),
    stance: new fields.StringField({ required: true, initial: "neutral", choices: RELATION_STANCES }),
    note: str(),
    // A relation a player must not read off the sheet.
    hidden: new fields.BooleanField({ initial: false }),
  });
}

/**
 * One holding: a place this organisation keeps beyond its seat. The seat stays
 * its own field.
 */
function holdingField() {
  return new fields.SchemaField({
    uuid: str(),
    name: str(),
    note: str(),
    hidden: new fields.BooleanField({ initial: false }),
  });
}

/**
 * The body's STRENGTH: its unnamed people, counted. A column per kind (a
 * class, an order, a troop type) and a row per level, or per posting where no
 * level applies, with a count under each column and the revenue that row
 * brings in where one is stated. The named roster is the other list; the two
 * are shown side by side and never added. Nothing here is derived from a rule.
 *
 * See docs/factions/DECISIONS.md, "The unnamed people are a table, and it is the body's (2026-09-30)".
 */
function strengthField() {
  return new fields.SchemaField({
    columns: new fields.ArrayField(new fields.SchemaField({ label: str() })),
    rows: new fields.ArrayField(
      new fields.SchemaField({
        level: num({ integer: true, min: 0 }),
        label: str(),
        counts: new fields.ArrayField(int(0)),
        revenue: num(),
      }),
    ),
    // Where the figures come from: a page reference, or the Judge's word.
    note: str(),
    // Display gating, like a concealed roster row.
    hidden: new fields.BooleanField({ initial: false }),
  });
}

/** A syndicate's own figures: where it works, its hideout and coin, and the boss it was taken from. A blank market class is its seat's. */
function syndicateField() {
  return new fields.SchemaField({
    marketClass: num({ integer: true, min: 1, max: 6 }),
    hideoutGp: num({ min: 0 }),
    treasuryGp: num(),
    // What each month's hijinks brought in, less what they cost, by the month's first second.
    income: new fields.ArrayField(new fields.SchemaField({ at: int(0), gp: int(0) })),
    // World time of the last month's tribute.
    tributeAt: num({ integer: true }),
    formerLevel: num({ integer: true, min: 0 }),
    formerCha: int(0),
    takeoverModifier: int(0),
  });
}

/** One hijink from its order to the end of its lying low. `days` and each hand's `lowDays` are the rolled lengths, which the sheet shows the Judge alone. */
function hijinkField() {
  return new fields.SchemaField({
    id: str(),
    kind: str(),
    phase: new fields.StringField({ required: true, initial: "ordered", choices: PHASES }),
    crew: new fields.ArrayField(new fields.SchemaField({
      uuid: str(),
      name: str(),
      level: int(0, { min: 0 }),
      target: num({ integer: true }),
      lowDays: num({ integer: true, min: 0 }),
      // This hand's part of what the hijink took, and the world time it was taken.
      earnedGp: num({ min: 0 }),
      earnedAt: num({ integer: true }),
    })),
    victimLevel: num({ integer: true, min: 0 }),
    extra: int(0, { min: 0 }),
    particular: new fields.BooleanField({ initial: false }),
    hasty: new fields.BooleanField({ initial: false }),
    hot: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "yes", "no"] }),
    modifier: int(0),
    // World time the phase opened.
    since: num({ integer: true }),
    days: num({ integer: true, min: 0 }),
    takingsGp: num(),
  });
}

/** One perpetrator caught: the charge, the wait for the trial, the defence, and the sentence once there is one. */
function arrestField() {
  return new fields.SchemaField({
    id: str(),
    uuid: str(),
    name: str(),
    level: int(0, { min: 0 }),
    crime: str(),
    since: num({ integer: true }),
    days: num({ integer: true, min: 0 }),
    priors: int(0, { min: 0 }),
    lawyer: int(0, { min: 0, max: 3 }),
    bribe: int(0, { min: 0, max: BRIBES.length - 1 }),
    briber: new fields.BooleanField({ initial: false }),
    branded: new fields.BooleanField({ initial: false }),
    maimed: new fields.BooleanField({ initial: false }),
    proscribed: new fields.BooleanField({ initial: false }),
    modifier: int(0),
    sentence: str(),
  });
}

/** One deed of one person: what it was, how it ended, and the coin it brought in. */
function deedField() {
  return new fields.SchemaField({
    id: str(),
    uuid: str(),
    name: str(),
    at: int(0),
    what: str(),
    mark: new fields.StringField({ required: true, initial: "won", choices: MARKS }),
    gp: num(),
    // Somebody the players were never told of.
    hidden: new fields.BooleanField({ initial: false }),
  });
}

/** The `acks-extras.faction` actor sub-type. */
export class FactionData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // The fields the system touches on every actor (lib actor-compat).
      ...acksCompatStubs(),

      // --- identity ------------------------------------------------------
      kind: new fields.StringField({ required: true, initial: "other", choices: FACTION_KINDS }),
      // Its one colour, `#rrggbb`; blank until a Judge picks one or a book gives it.
      color: new fields.ColorField({ required: true, nullable: true, initial: null }),
      // The picture across the top of its sheet; blank until one is picked.
      banner: str(),
      // What it wants, each with when it comes up and the page that says so.
      aims: new fields.ArrayField(new fields.SchemaField({ text: str(), when: str(), page: str(), hidden: new fields.BooleanField({ initial: false }) })),
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
      // The Judge's own record, rendered only inside the sheet's GM region —
      // the same convention a place's `gmNotes` follows.
      gmNotes: new fields.HTMLField({ required: false, blank: true, initial: "" }),

      // --- what it holds -------------------------------------------------
      // Its seat: the place it is found at. A uuid, so a place in a
      // compendium serves as readily as one in the world.
      seatUuid: str(),
      // The other places it holds.
      holdings: new fields.ArrayField(holdingField()),
      // How it regards other organisations. One row per other faction.
      relations: new fields.ArrayField(relationField()),
      // Who leads it — any actor.
      leaderUuid: str(),
      // The organisation this one is part of. Cycles are refused at the write.
      parentUuid: str(),
      // Its members: the roster row a place uses, and what each is called here.
      members: new fields.ArrayField(occupantField({ title: str(), post: str() })),
      // The posts it has to fill, each with how many it needs and a month's wage. Who holds one is `post` on the member's own row.
      posts: new fields.ArrayField(new fields.SchemaField({ id: str(), name: str(), need: num({ integer: true, min: 0 }), wage: num({ min: 0 }) })),
      // What its people did, each deed with the mark it ended in (`lib/record-strip.mjs`).
      record: new fields.ArrayField(deedField()),
      // Its organisation chart: one row per unit, each naming the group that holds
      // its bodies (docs/lib/ORGANISATION.md). `affiliation` reads these with `members`.
      units: new fields.ArrayField(unitField()),
      // Its unnamed people, counted by kind and level.
      strength: strengthField(),
      // The scene Regions it controls — quarters drawn as Districts, by uuid.
      controls: new fields.ArrayField(new fields.StringField({ blank: false })),

      // --- a syndicate's work --------------------------------------------
      syndicate: syndicateField(),
      hijinks: new fields.ArrayField(hijinkField()),
      arrests: new fields.ArrayField(arrestField()),

      // --- a gladiator school's work --------------------------------------
      school: schoolField(),

      // --- its money -----------------------------------------------------
      // The newest rows of its ledger; the rest go to a journal (`money.mjs`). `gp` is below zero where it pays.
      log: new fields.ArrayField(new fields.SchemaField({ id: str(), time: int(0), what: str(), who: str(), gp: num({ nullable: false, initial: 0 }), hidden: new fields.BooleanField({ initial: false }) })),
      // World time its staff are paid up to.
      paidTo: num({ integer: true }),

      // What it asks of its members (`terms.mjs`), and until when each has paid.
      terms: new fields.SchemaField({ dues: num({ min: 0 }), share: num({ min: 0 }), copies: new fields.BooleanField(), barred: new fields.ArrayField(new fields.StringField({ blank: false })) }),
      duesPaid: new fields.ArrayField(new fields.SchemaField({ uuid: str(), at: int(0) })),

      // --- a senate's votes ----------------------------------------------
      ...senateFields(),
      ...dealingsFields(),

      // --- the ledger ----------------------------------------------------
      standing: new fields.ArrayField(standingField()),
      // The deeds the Judge watches for, each with the standing it is worth, the choice after a fire that records it, and when its page offers it.
      deeds: new fields.ArrayField(new fields.SchemaField({ value: int(0), text: str(), act: str(), offer: str() })),
      // The nights of carousing that turned deeds over (`night-logic.mjs`).
      nights: new fields.ArrayField(new fields.SchemaField({ subject: subjectField(), at: int(0), moved: int(0), who: new fields.ArrayField(str()) })),
      // What the Judge calls the hidden standing; blank, the page's own word.
      trackerLabel: str(),
      // The book pages it is played by.
      trackerCite: str(),

      schemaVersion: int(1),
    };
  }

  /* -------------------------------------------- */
  /*  Derived                                      */
  /* -------------------------------------------- */

  /** The standing this faction holds toward a subject set (standing-logic). */
  standingFor(subjects, opts) {
    return sumStanding(this.standing, subjects, opts);
  }

  /** The rows that concern a subject set. */
  standingRowsFor(subjects, opts) {
    return rowsFor(this.standing, subjects, opts);
  }

  /** Does this faction hold a `wanted` row for anyone in the subject set? */
  wants(subjects) {
    return isWanted(this.standing, subjects);
  }

  /** Does this faction control the region? */
  controlsRegion(regionUuid) {
    return Boolean(regionUuid) && this.controls.includes(regionUuid);
  }

  /**
   * Everyone this organisation affiliates, as roster rows: its `members`, then the
   * holder of each row of its chart (`units`) that no member row names, then a
   * school's fighters and staff. The one answer to "who belongs"; `hasMember`, `headcount`, `factionRecord`,
   * `readableLeaderUuid` and the reaction listener's concealed-member test all read
   * it. A holder the world no longer resolves affiliates nobody.
   * docs/lib/ORGANISATION.md, "Who a faction affiliates".
   */
  get affiliation() {
    const rows = affiliationRows(this.members, this.units, docOf);
    return [...rows, ...schoolPeople(this, new Set(rows.map(({ uuid }) => uuid)), docOf)];
  }

  /** Is this actor affiliated: on the membership, or the holder of a row of its chart? */
  hasMember(uuid) {
    return Boolean(uuid) && this.affiliation.some((m) => m.uuid === uuid);
  }

  /** This organisation's own row about another, or null when it holds none. */
  relationTo(uuid) {
    if (!uuid) return null;
    const row = (this.relations ?? []).find((r) => r.uuid === uuid);
    return row ? (row.toObject?.() ?? row) : null;
  }

  /** Is this place the seat or one of the holdings? */
  holdsPlace(uuid) {
    return Boolean(uuid) && (this.seatUuid === uuid || (this.holdings ?? []).some((h) => h.uuid === uuid));
  }

  /** Every place it is behind the door of, seat first, deduped. */
  get placeUuids() {
    return [...new Set([this.seatUuid, ...(this.holdings ?? []).map((h) => h.uuid)].filter((u) => Boolean(u)))];
  }

  /** Everyone affiliated, counted with their stacks the way a place counts its roster: a group row is the group's living bodies now, nested groups included, each body once. */
  get headcount() {
    return headcountOf(liveRows(this.affiliation));
  }

  /** Everyone the strength block counts; 0 when no figures are recorded. */
  get strengthTotal() {
    return strengthTotal(this.strength);
  }

  /** The strength under each column, in column order. */
  get strengthColumnTotals() {
    return strengthColumnTotals(this.strength);
  }

  /** The revenue the strength rows state, summed, or null when none states one. */
  get strengthRevenue() {
    return strengthRevenue(this.strength);
  }
}
