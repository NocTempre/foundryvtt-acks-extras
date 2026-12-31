/* global foundry */
/**
 * DomainData — the `acks-extras.domain` actor sub-type: A RULER'S DOMAIN.
 *
 * The record a printed domain sheet keeps: who rules it and under whom, the
 * territory and its peasant families, the places it holds and the stronghold
 * it has raised, the month's revenue and expense lines, its morale, and the
 * vassals below it. Places are held BY REFERENCE: a settlement stays where it
 * stands in the place tree, and the domain lists it.
 *
 * Every figure is the record's or the Judge's. A line left blank is unset —
 * not zero — and the sums in `domain-logic.mjs` say so. The shape and its
 * normaliser are `domain-logic.mjs`'s; this file only declares the fields.
 */
import { acksCompatStubs } from "../../lib/actor-compat.mjs";
import { num, str, int, bool, choice } from "../../lib/fields.mjs";
import { ALIGNMENTS } from "../../lib/vocab.mjs";
import { PEOPLES } from "../../lib/peoples.mjs";
import { ARRIVALS, BOND_PAYS, CLASSIFICATIONS, DOMAIN_KINDS, EXPENSE_LINES, HOLDING_ROLES, LEVIES, MONTH_RELIGIONS, REVENUE_LINES, TRADE_RANGES } from "../constants.mjs";
import { ATTITUDES, BORDERS, METHODS, STAYS, TERRITORIES } from "../incursion-logic.mjs";
import { LAND_WAYS } from "../land-logic.mjs";
import { REALM_KINDS } from "../realm-plan-logic.mjs";
import { OUTCOMES } from "../recon-logic.mjs";
import { hexCountOf, holdsIn, peasantFamiliesOf, strongholdValueOf } from "../domain-logic.mjs";
import { structuresIn } from "../structures.mjs";

const fields = foundry.data.fields;

const enumOf = (keys) => Object.fromEntries(keys.map((k) => [k, { label: k }]));
const count = (initial = 0) => int(initial, { min: 0 });
const countOrNull = (opts = {}) => num({ integer: true, min: 0, ...opts });

/** One revenue or expense line: a rate per family and a flat figure for each side, all unset to begin. */
function lineField() {
  return new fields.SchemaField({
    peasantPer: num(),
    urbanPer: num(),
    peasantGp: num(),
    urbanGp: num(),
    note: str(),
  });
}

const linesField = (keys) => new fields.SchemaField(Object.fromEntries(keys.map((k) => [k, lineField()])));

/** Hexes a vassal row names: a count, the labels where known, the classifications they carry. */
function hexesField() {
  return new fields.SchemaField({
    count: countOrNull(),
    labels: new fields.ArrayField(new fields.StringField({ blank: false })),
    classes: new fields.ArrayField(new fields.StringField({ choices: CLASSIFICATIONS })),
  });
}

/** A favor held or a duty owed: what it is worth or costs, how it is paid, and when it was given. */
function bondField() {
  return new fields.SchemaField({
    id: str(),
    label: str(),
    note: str(),
    gp: num({ min: 0 }),
    pays: choice(enumOf(BOND_PAYS), { initial: "none", blank: false }),
    garrison: bool(),
    lasts: new fields.BooleanField({ initial: true }),
    // What of it reaches the lord in parts, blank for a bond that sends nothing.
    arrives: choice(enumOf(ARRIVALS)),
    // Where a duty ends once it has cost so much: the limit, and what was paid.
    capGp: num({ min: 0 }),
    paidGp: num({ initial: 0, min: 0 }),
    at: num(),
    charter: charterField(),
  });
}

/** A monopoly a favor grants: the goods it covers, who trades under it (blank: the ruler), and the figures typed over the page's. */
function charterField() {
  return new fields.SchemaField({
    on: bool(),
    goods: new fields.ArrayField(str()),
    holderUuid: str(),
    volume: num({ min: 0 }),
    steps: countOrNull(),
  });
}

/** How this domain stands to its lord's trade, as typed over what the map gives. */
function fealtyField() {
  return new fields.SchemaField({
    miles: num({ min: 0 }),
    water: bool(),
    range: choice(enumOf(TRADE_RANGES)),
    loyalty: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null }),
  });
}

/** What sets this domain's land apart: its kind and its people, and what a stronghold must secure beyond the hexes it holds. */
function landField() {
  return new fields.SchemaField({
    how: choice(enumOf(LAND_WAYS)),
    kind: choice(enumOf(DOMAIN_KINDS)),
    people: choice(enumOf(PEOPLES)),
    // Hexes between the parts of a scattered domain, and the sea hexes it counts as its own.
    gapHexes: count(),
    seaHexes: count(),
    navyGp: num({ min: 0 }),
    // A hand's limit of families to a hex, blank for the classification's own.
    familiesPerHex: num({ min: 0 }),
    // Whether a road joins it to a small town near enough to raise its classification.
    townByRoad: bool(),
  });
}

/** What a vassal has sent that is still on its way to this domain. */
function arrivalField() {
  return new fields.SchemaField({
    id: str(),
    label: str(),
    from: str(),
    kind: choice(enumOf(ARRIVALS), { initial: "coin", blank: false }),
    gp: num({ min: 0 }),
    dueAt: num(),
  });
}

/** Troops called up and still on their way: how many, of what kind, and the body at home they answer from, blank for new ones. */
function levyField() {
  return new fields.SchemaField({
    id: str(),
    kind: choice(enumOf(LEVIES), { initial: LEVIES[0], blank: false }),
    type: str(),
    // Whose troops they are; blank is human.
    people: str(),
    troops: count(),
    calledAt: num(),
    dueAt: num(),
    // What the domain's mood moves their morale and loyalty by, once and for good.
    shift: int(0),
    // How many times the usual share of them can learn a trade.
    qualify: num({ initial: 1, min: 0 }),
    groupUuid: str(),
    stackKey: str(),
  });
}

/** The open month: when it began, what the Judge says of it, and the figures a hand set for it on the board. */
function monthField() {
  return new fields.SchemaField({
    since: num(),
    // When the lord's favor or duty was last rolled.
    favorAt: num(),
    // Whether the ruler raises troops this month, and what befell them for it.
    recruiting: bool(),
    vagary: str(),
    adventured: bool(),
    administered: bool(),
    // Whether the ruler or a magistrate stood over the month's investments.
    oversaw: bool(),
    repressGp: num({ min: 0 }),
    occupiedMonths: count(),
    // Months of bandits, this one included, and whether a challenger risen from them is still unmet.
    banditMonths: count(),
    challenger: bool(),
    pillaged: bool(),
    religion: new fields.StringField({ required: true, blank: true, initial: "", choices: MONTH_RELIGIONS }),
    calamity: num({ integer: true }),
    // What a vagary adds to this month's morale roll.
    vagaryMorale: num({ integer: true }),
    investGp: num({ min: 0 }),
    urbanInvestGp: num({ min: 0 }),
    // What a blessing of the fields adds to each family's land value this month, and what the ruler's consecration adds to base morale for the months left of it (RR 422).
    blessedGp: num({ integer: true }),
    sacred: num({ integer: true }),
    sacredMonths: count(),
    growthBands: num({ integer: true }),
    edits: new fields.ObjectField(),
  });
}

/** A month the domain has run. */
function pastMonthField() {
  return new fields.SchemaField({
    id: str(),
    at: num(),
    // World time the month it answers for began.
    since: num(),
    revenueGp: num(),
    expensesGp: num(),
    spentGp: num(),
    // The experience administering the domain adds to its income's.
    administeredXp: num(),
    treasuryGp: num(),
    peasants: countOrNull(),
    urban: countOrNull(),
    base: num({ integer: true }),
    morale: num({ integer: true }),
  });
}

/** How monsters find their way into the domain: the Judge's own words in place of what the record works out, and when the last throw was made. */
function incursionsField() {
  return new fields.SchemaField({
    method: choice(enumOf(METHODS), { initial: METHODS[0], blank: false }),
    borders: choice(enumOf(BORDERS)),
    // Blank: the domain's own, a worse one where it is not secured.
    classification: choice(enumOf(TERRITORIES)),
    hexes: countOrNull(),
    terrain: str(),
    // A dungeon with room for a lair, and the monsters already in it.
    dungeon: bool(),
    dungeonXp: countOrNull(),
    garrisonTroops: countOrNull(),
    garrisonBr: num({ min: 0 }),
    chance: num({ min: 0, max: 100 }),
    every: str(),
    since: num(),
    nextAt: num(),
  });
}

/** A group of monsters in the domain. */
function encounterField() {
  return new fields.SchemaField({
    id: str(),
    at: num(),
    name: str(),
    uuid: str(),
    count: countOrNull(),
    size: str(),
    br: num({ min: 0 }),
    stay: choice(enumOf(STAYS), { initial: STAYS[0], blank: false }),
    alignment: choice(ALIGNMENTS),
    instinct: bool(),
    flies: bool(),
    attitude: choice(enumOf(ATTITUDES)),
    deployed: bool(),
    // Whether the unease of leaving them alone was laid on the month.
    uneasy: bool(),
    rulerSaw: choice(enumOf(OUTCOMES)),
    monstersSaw: choice(enumOf(OUTCOMES)),
    note: str(),
    // The reconnaissance figures a hand saved, by `ruler.<modifier>` and `monsters.<modifier>`.
    edits: new fields.ObjectField(),
  });
}

/** The realm the domain heads, as the plan on the Realm tab starts from it; a blank is worked out. */
function realmField() {
  return new fields.SchemaField({
    kind: choice(enumOf(REALM_KINDS)),
    // The families and the settled hexes of the whole realm.
    families: countOrNull(),
    hexes: countOrNull(),
    vassals: countOrNull(),
    // Families to a hex, of the realm and of the ruler's own land.
    density: countOrNull(),
    ownDensity: countOrNull(),
    // How far the domain lies from a city or a large town.
    miles: num({ min: 0 }),
  });
}

/** The `acks-extras.domain` actor sub-type. */
export class DomainData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // The fields the system touches on every actor (lib actor-compat).
      ...acksCompatStubs(),

      // --- who rules it, and under whom --------------------------------
      rulerUuid: str(),
      // The ruler as the record names them, for a ruler with no actor.
      rulerName: str(),
      title: str(),
      // The picture across the window's header.
      banner: str(),
      // The liege's domain. Cycles are refused at the write (`setLiege`).
      parentUuid: str(),
      // The liege as the record names them, for a liege with no domain actor.
      liegeName: str(),
      classification: choice(enumOf(CLASSIFICATIONS)),
      // Blank: the ruler's own.
      alignment: choice(ALIGNMENTS),
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
      gmNotes: new fields.HTMLField({ required: false, blank: true, initial: "" }),

      // --- the land ------------------------------------------------------
      territory: new fields.ArrayField(new fields.SchemaField({
        id: str(),
        label: str(),
        hexLabels: new fields.ArrayField(new fields.StringField({ blank: false })),
        // How many hexes, where `hexLabels` does not name them; null is unknown.
        count: countOrNull({ initial: 1 }),
        // Where a painted hex sits; null for a row nobody painted.
        map: new fields.SchemaField({ sceneUuid: str(), key: str() }, { required: false, nullable: true, initial: null }),
        landValue: num(),
        // What a survey made of the land value, true or not; shown to a player while the value itself is not.
        believed: num(),
        improvement: num({ initial: 0 }),
        families: count(),
        // Whether a player is shown the land value.
        revealed: bool(),
        note: str(),
      })),

      land: landField(),

      // --- what it holds -------------------------------------------------
      holdings: new fields.ArrayField(new fields.SchemaField({
        // A row written before rows had ids is blank until a sheet next writes it.
        id: str(),
        // The place; blank for a record's place not yet on any map.
        uuid: str(),
        name: str(),
        role: new fields.StringField({ required: true, initial: "other", choices: HOLDING_ROLES }),
        // An unplaced row's own figures. A placed row reads its place's.
        families: countOrNull(),
        marketClass: num({ integer: true, min: 1, max: 6 }),
        investmentGp: num({ initial: 0, min: 0 }),
        note: str(),
        hidden: bool(),
      })),

      // --- the month -----------------------------------------------------
      revenue: linesField(REVENUE_LINES),
      expenses: linesField(EXPENSE_LINES),
      otherRevenue: new fields.ArrayField(new fields.SchemaField({ id: str(), label: str(), gp: num() })),
      otherExpenses: new fields.ArrayField(new fields.SchemaField({ id: str(), label: str(), gp: num() })),
      // What this domain pays its liege. Unset is not zero.
      tributeGp: num(),
      fealty: fealtyField(),
      morale: new fields.SchemaField({
        current: num({ integer: true }),
        base: num({ integer: true }),
      }),
      treasuryGp: num(),
      month: monthField(),
      // The months run, oldest first, each as it was left.
      months: new fields.ArrayField(pastMonthField()),

      // --- the realm -----------------------------------------------------
      realm: realmField(),
      vassalRows: new fields.ArrayField(new fields.SchemaField({
        id: str(),
        name: str(),
        rulerUuid: str(),
        rulerName: str(),
        families: new fields.SchemaField({ peasant: countOrNull(), urban: countOrNull() }),
        realmFamilies: countOrNull(),
        revenueGp: num(),
        tributeGp: num(),
        extraTaxGp: num({ initial: 0 }),
        domainHexes: hexesField(),
        realmHexes: hexesField(),
        realmGarrisonGp: num(),
        favors: str(),
        duties: str(),
        note: str(),
      })),
      favors: new fields.ArrayField(bondField()),
      duties: new fields.ArrayField(bondField()),
      arrivals: new fields.ArrayField(arrivalField()),
      levies: new fields.ArrayField(levyField()),
      // How many of each kind of levy were lost; only new families make them good.
      levyDead: new fields.SchemaField({ conscript: count(), militia: count(), clanhold: count() }),

      // --- the monsters that come ------------------------------------------
      incursions: incursionsField(),
      encounters: new fields.ArrayField(encounterField()),

      schemaVersion: int(1),
    };
  }

  /* -------------------------------------------- */
  /*  Derived                                      */
  /* -------------------------------------------- */

  /** Peasant families: the territory rows summed. */
  get peasantFamilies() {
    return peasantFamiliesOf(this.territory);
  }

  /** The hexes the territory covers, and how many rows give no count. */
  get hexCount() {
    return hexCountOf(this.territory);
  }

  /** The stronghold's structures: the items the domain holds, as rows (`structures.mjs`). */
  get structures() {
    return structuresIn(this);
  }

  /** The stronghold's value, and how many structures give no cost. */
  get strongholdValue() {
    return strongholdValueOf(this.structures);
  }

  /** Does this domain hold exactly this place? */
  holdsPlace(uuid) {
    return holdsIn(this, uuid);
  }

  /** Every place this domain holds, deduped. */
  get placeUuids() {
    return [...new Set((this.holdings ?? []).map((h) => h.uuid).filter((u) => Boolean(u)))];
  }

  /** Is there a lord this domain answers to — a liege domain, or one the record names? */
  get hasLiege() {
    return Boolean(this.parentUuid || this.liegeName);
  }
}
