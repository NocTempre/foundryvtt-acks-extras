/* global foundry */
/**
 * LocationData — the `acks-extras.location` actor sub-type: a place.
 *
 * A place is four things, and only the first is universal:
 *
 *   1. **Identity and nesting** — a name, a region, notes, and the place it is
 *      inside of.
 *   2. **Contents** — goods (embedded items, stamped by the lib storage
 *      primitive) and a roster of the living things kept here.
 *   3. **A stack count** — identical instances are one actor until one of them
 *      diverges (`lib/place-logic.mjs`, `planSplit`).
 *   4. **A market**, optionally — the henchmen recruitment domain and the
 *      markets feature's goods trade.
 *
 * `system.market` is a nullable subtree: `null` on a place with no market, and
 * its presence is the flag (there is no `hasMarket` boolean). Adding a market
 * is one write of a defaults object (`emptyMarket`); removing one is a write of
 * `null`. See docs/location/DECISIONS.md, "A location is a PLACE, and a market is an option on one".
 *
 * Another module stores its own data in its own flag namespace on the same
 * location actor, so this schema stays minimal. Candidates are plain records,
 * not actors: an Actor is created only on hire.
 */
import { marketClassFromFamilies, clampMarketClass } from "../../henchmen/rules/availability.mjs";
import { acksCompatStubs } from "../../lib/actor-compat.mjs";
import { liveRows } from "../../lib/group-logic.mjs";
import { headcount } from "../../lib/place-logic.mjs";
import { enrichFor } from "../../lib/secrets.mjs";
import { matchesSubject } from "../../lib/subject-logic.mjs";
// `num`/`str`/`int` are the lib's leaf field-builders; `fields` serves the
// non-leaf types. `occupantField` is the roster row a place and a faction share.
import { num, str, int, occupantField } from "../../lib/fields.mjs";
import { workField } from "../../domains/data/site-data.mjs";
import { battleField, buildingField, forayField, quarterField, masteryField, roomField, siegeField, stockingField, townField } from "../../formation/data/foray-data.mjs";
import { goodsSchema } from "../../markets/data/goods-schema.mjs";
import { PLACE_ROLES, FLAG_MARKET_CLASS, MODULE_ID } from "../constants.mjs";
import { gamesField } from "../games/fields.mjs";
import { placeSchoolField } from "../school/fields.mjs";
import { fireField } from "../fire/fields.mjs";
import { citesField, returnsField, waysField } from "../secret-fields.mjs";
import { unrestField } from "../unrest/fields.mjs";
import { movedClass } from "../class-shifts.mjs";
import { peeking } from "../../lib/tables.mjs";
import { marketLedger, SEARCH_LEDGER } from "./market-log.mjs";

const fields = foundry.data.fields;

/**
 * One recruitment posting — a recruiter's PAID SEARCH (fee per week per
 * hireling type, RR 162). Generic searches (by level / troop / specialist)
 * grant access to the LOCATION's shared monthly pool for that segment;
 * specific searches (by class / proficiency, JJ 118) are rolled separately
 * and privately for the paying recruiter.
 */
function postingField() {
  return new fields.SchemaField({
    id: str(),
    createdTime: int(),
    monthStartTime: int(), // start of the current availability month (private searches)
    segment: str(), // shared-pool key for generic searches, e.g. "henchman:1"
    employerUuid: str(),
    dedicatedSearcherUuid: str(), // occupies one ancillary activity per day (informational)
    spec: new fields.SchemaField({
      kind: new fields.StringField({
        required: true,
        initial: "henchman",
        choices: ["henchman", "henchmanByClass", "henchmanByClassProficiency", "henchmanByProficiency", "mercenary", "specialist"],
      }),
      general: new fields.BooleanField({ initial: false }), // the player-facing "adventuring henchmen" post
      level: num({ integer: true, min: 0 }),
      classKey: str(),
      rarityOverride: str(),
      proficiencyName: str(),
      proficiencyRanks: num({ integer: true, min: 1 }),
      troopType: str(),
      specialistType: str(),
      // A kind found only here: its row in the market's `offers`.
      localId: str(),
    }),
    // The board it stands on (`boards`); "" for one made before boards, which goes by its employer.
    boardId: str(),
    // When the search began, where another board paid for its first weeks; null is `createdTime`.
    since: num({ integer: true }),
    // Turned off: it runs to the end of the week already paid for.
    ending: new fields.BooleanField({ initial: false }),
    fee: str(), // the week's fee as dice, set by hand; "" reads the market's
    number: str(), // how many the month's throw may find, set by hand for a directed search
    // The employer hires as the ruler of a domain (RR 168).
    domainRuler: new fields.BooleanField({ initial: false }),
    commissioned: new fields.BooleanField({ initial: false }),
    renew: new fields.BooleanField({ initial: false }), // roll a fresh pool at month end
    // Ran a whole market month unchanged: marked on the sheet (post color) and
    // renews as a commissioned search for the whole location.
    advertVeteran: new fields.BooleanField({ initial: false }),
    // The level the employer presents as (RR 168); null = honest.
    presentedLevel: num({ integer: true, min: 0 }),
    totalAvailable: int(0),
    rollDetail: str(),
    arrivalPlan: new fields.ArrayField(
      new fields.SchemaField({
        week: int(1),
        count: int(0),
        materialized: new fields.BooleanField({ initial: false }),
      }),
    ),
    feesPaid: new fields.ArrayField(
      new fields.SchemaField({ time: int(), gp: int(0) }),
    ),
    lastProcessedTime: int(),
    status: new fields.StringField({ required: true, initial: "active", choices: ["active", "waiting", "closed", "exhausted"] }), // "waiting": another board pays for the same search
    playersSeeDetails: new fields.BooleanField({ initial: true }),
    // The employer searches with their mercantile network: the market reads
    // one class larger for them, at the fee of the class it reads as.
    network: new fields.BooleanField({ initial: false }),
  });
}

/**
 * One candidate — an individual in the market (name, age, culture,
 * appearance, occupation generated from the location's demographics). Only
 * troop-scale entries (mercenaries, mass laborers) stay aggregated with a
 * quantity.
 */
function candidateField() {
  return new fields.SchemaField({
    id: str(),
    segment: str(), // shared-pool key ("" for private specific searches)
    privateToUuid: str(), // employer uuid for JJ specific searches ("" = public)
    name: str(),
    gender: str(),
    culture: str(),
    age: num({ integer: true }),
    occupation: str(),
    appearance: str(),
    hitDice: str(), // 0th-level HD line (JJ 252)
    profCount: num({ integer: true }), // JJ 253 general-proficiency count by age
    // The key of the last offer this row answered: the same press again is refused.
    lastResolutionId: str(),
    // Directed-search replacement (JJ): who this candidate is highlighted
    // for, and month-long availability (exempt from weekly churn).
    highlightFor: str(),
    foundBy: str(), // the directed search that found them (henchmen `searchKey`)
    monthLong: new fields.BooleanField({ initial: false }),
    // A person only one employer's mercantile network reaches: shown to and
    // hired by that employer alone; otherwise a shared-pool row.
    networkFor: str(),
    kind: new fields.StringField({ required: true, initial: "henchman" }),
    quantity: int(1), // >1 only for aggregated troop-scale rows
    level: num({ integer: true }),
    classKey: str(),
    classRarity: str(),
    template: str(),
    attributes: new fields.SchemaField({
      str: num({ integer: true }),
      int: num({ integer: true }),
      wil: num({ integer: true }),
      dex: num({ integer: true }),
      con: num({ integer: true }),
      cha: num({ integer: true }),
    }),
    hpRoll: num({ integer: true }),
    doubleD100: new fields.ArrayField(new fields.NumberField({ integer: true })),
    wageGp: num(),
    wageUnit: str(),
    wageTyped: new fields.BooleanField({ initial: false }), // a hand set the wage, so the stack hired from the row bills it
    troopType: str(),
    people: str(), // whose troops they are, blank for humans
    specialistType: str(),
    availableFromTime: int(),
    status: new fields.StringField({
      required: true,
      initial: "pending",
      // "reserved": accepted with no GM online and no actor-create permission —
      // the hire is QUEUED (pendingHires) and materializes at next GM connect.
      choices: ["pending", "available", "hired", "reserved", "refused", "slandered", "withdrawn"],
    }),
    refusals: new fields.ArrayField(
      new fields.SchemaField({
        employerUuid: str(),
        time: int(),
        result: str(),
      }),
    ),
    notes: str(),
  });
}

/**
 * The MARKET subtree: the henchmen recruitment domain's fields, plus the
 * markets feature's `goods` fragment (authored in
 * scripts/markets/data/goods-schema.mjs; every writer lives there).
 * Gathered under one nullable field so a place without a market carries none of it.
 */
function marketSchema() {
  return {
    // Market-class derivation inputs: explicit override wins, then the urban families.
    marketClassOverride: num({ integer: true, min: 1, max: 6 }),
    // The Judge's word on denomination exchange here, outranking the derived
    // rule (a market changes freely; anywhere else barters): "market" | "none".
    // Null defers to the derivation — see lib money's exchangeTermsAt.
    exchangeOverride: str(),
    urbanFamilies: num({ integer: true, min: 0 }),
    // What moves the class for some months, over the override or the families (JJ 112).
    classShifts: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        steps: int(0), // classes larger; a minus is smaller
        months: int(1),
        since: int(0),
        note: str(),
      }),
    ),
    // The till float this market keeps in coin, in gp, stored and not derived.
    // Null means "derive once and write it back": families × income from the
    // imported tables, a placeholder setting otherwise. The month sweep tops
    // the house coin up to it; `tillRefreshTime` is that sweep's watermark.
    // See docs/location/DECISIONS.md, "A market's till float is stored, and a null one derives once".
    tillTargetGp: num({ min: 0 }),
    tillRefreshTime: num({ min: 0 }),
    domainUuid: str(),
    classRarityTableId: new fields.StringField({ required: true, initial: "default" }),
    // The Judge's word on a class's rarity in THIS market, consulted before
    // the rarity table on every directed search (henchmen `overrideRarity`).
    rarityOverrides: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        classKey: str(),
        rarity: str(),
        uuid: str(), // the class dropped here, where it is no row of the table
      }),
    ),
    // Classes THIS market never offers: every class draw here rolls again on
    // one, and a search directed at one is refused (henchmen `classBlocked`).
    blockedClasses: new fields.ArrayField(str()),
    // The classes whose rarity or absence here only the Judge knows.
    hiddenClasses: new fields.ArrayField(str()),
    // What this market offers of henchman levels, troops and specialists where
    // it departs from the tables, and the kinds found only here (henchmen `offerOf`).
    offers: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        key: str(), // the segment, or "" for a kind found only here
        kind: str(), // "mercenary" | "specialist", of a kind found only here
        uuid: str(),
        name: str(),
        off: new fields.BooleanField({ initial: false }),
        number: str(), // how many a month, as dice; "" reads the table
        wage: num({ min: 0 }), // gp a month, of a kind found only here
        hidden: new fields.BooleanField({ initial: false }),
      }),
    ),
    // One hiring board for each player, and those the Judge opened. A player's
    // is `user.<id>` and is stored once something on it is changed.
    boards: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        name: str(),
        hirerUuid: str(),
        waits: new fields.BooleanField({ initial: false }), // a press posts a search that waits a month
        presentedLevel: num({ integer: true, min: 0 }),
        domainRuler: new fields.BooleanField({ initial: false }),
        network: new fields.BooleanField({ initial: true }),
        playersSeeDetails: new fields.BooleanField({ initial: true }),
        profs: new fields.ArrayField(
          new fields.SchemaField({ id: str(), uuid: str(), name: str(), ofClass: new fields.BooleanField({ initial: false }), classKey: str() }),
        ),
      }),
    ),
    // The month's throw of each directed search: one for all the boards that make it.
    directedRolls: new fields.ArrayField(
      new fields.SchemaField({ key: str(), time: int(), total: int(0), detail: str() }),
    ),
    people: str(), // who prevails here, blank for its domain's people
    desertRealm: new fields.BooleanField({ initial: false }), // camel troops available
    compositeVariant: new fields.StringField({
      required: true,
      initial: "composite",
      choices: ["composite", "longbow"],
    }),
    // Demographics: weighted culture mix driving candidate identity
    // generation (RR 495-503). Empty = uniform random across all cultures.
    demographics: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        culture: str(),
        weight: int(1),
      }),
    ),
    // Start of the location's current market month. The whole market (every
    // henchman level, troop type and specialist type) is rolled at each
    // month's beginning even if nobody is hiring.
    monthAnchorTime: int(0),
    // What the market did and when (month rolls, directed replacements, hires):
    // the ledger's rows on their way to its journal (markets/engine/market-ledger.mjs).
    marketLog: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        time: int(),
        type: str(), // monthRoll | replace | hire | reserve
        note: str(),
        // The actor a row is about, so a trader can read their own history out
        // of the market's ledger; gp is that actor's coin movement, signed
        // (paid negative), where the row is one.
        actorUuid: str(),
        gp: num(0),
        // What the goods of a sale had cost, null where nobody kept it.
        costGp: new fields.NumberField({ nullable: true, initial: null }),
        // What a trade moved: the good, and its stone signed as the coin is (sold positive).
        category: str(),
        stones: num(0),
        // The resolution that wrote the row: what a repeated request is
        // refused on, kept off the note a reader sees.
        ref: str(),
      }),
    ),
    // Hires accepted with no GM online and no actor-create permission —
    // materialized into real actors at the next GM connect. An entry is one
    // row or special hire, or a Hire as Group press (`press`).
    pendingHires: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        candidateId: str(),
        specialHireId: str(),
        employerUuid: str(),
        signingGp: num(),
        time: int(),
        result: new fields.SchemaField({
          outcome: str(),
          natural: num({ integer: true }),
          total: num({ integer: true }),
        }),
        // The user whose seat queued a press, as whom the GM's client hires it.
        userId: str(),
        // A queued press: its picks as `hireAsGroup` takes them, naming the
        // rows it holds reserved; null for a single hire.
        press: new fields.ObjectField({ required: false, nullable: true, initial: null }),
      }),
    ),
    // The location's monthly availability ledger: one entry per generic
    // segment rolled this month, shared by all recruiters (RR 162).
    marketRolls: new fields.ArrayField(
      new fields.SchemaField({
        segment: str(),
        monthStartTime: int(),
        total: int(0),
        detail: str(),
        // The class and the time it was rolled at: another class rolls it again.
        marketClass: num({ integer: true }),
        rolledTime: num(),
      }),
    ),
    // One employer's roll of a segment at the class their network reads the
    // market as, once per market month; what it finds beyond the town's own
    // roll is theirs alone (`networkFor`). Kept here, not on the posting, so
    // closing a notice and posting again finds the month's roll.
    networkRolls: new fields.ArrayField(
      new fields.SchemaField({
        employerUuid: str(),
        segment: str(),
        monthStartTime: int(),
        marketClass: int(0),
        total: int(0),
        detail: str(),
        rolledTime: num(),
      }),
    ),
    postings: new fields.ArrayField(postingField()),
    candidates: new fields.ArrayField(candidateField()),
    // Special hires: real actors the GM drags in (notable NPCs for hire) plus
    // recruits the party found on adventures (RR 162). GM entries stay
    // available until an optional time limit; found recruits default to the
    // end of the market month. Hiring attempts are tracked per NPC in `refusals`.
    specialHires: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        actorUuid: str(),
        name: str(),
        img: str(),
        addedTime: int(),
        expiresTime: int(0), // 0 = no limit
        origin: new fields.StringField({ required: true, initial: "gm", choices: ["gm", "owner", "found"] }),
        status: new fields.StringField({
          required: true,
          initial: "available",
          choices: ["available", "hired", "expired"],
        }),
        refusals: new fields.ArrayField(
          new fields.SchemaField({
            employerUuid: str(),
            time: int(),
            result: str(),
          }),
        ),
        lastResolutionId: str(), // as a candidate's
        // Caller-supplied via `addSpecialHire`; stored, not rendered.
        // See docs/location/DECISIONS.md, "Occupant and special-hire `notes` stay: they are write-only, not dead".
        notes: str(),
      }),
    ),
    slander: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        // Who the entry applies to: everyone, a party (its party actor's uuid),
        // or one character (the recruiter a refusal was made to).
        subject: new fields.SchemaField({
          scope: new fields.StringField({
            required: true,
            initial: "all",
            choices: ["all", "party", "character"],
          }),
          uuid: str(), // party actor uuid, or character uuid; "" when scope="all"
        }),
        npcName: str(),
        npcUuid: str(), // who spreads it, "" where only the name is known
        time: int(),
        note: str(),
      }),
    ),
    searchLedger: new fields.ArrayField(
      new fields.SchemaField({
        id: str(),
        time: int(),
        gp: int(0),
        postingId: str(),
        paidByUuid: str(),
      }),
    ),
    // The item-market subtree, authored by the markets feature (its writers
    // live there). Non-nullable: `system.market`'s presence is the only gate,
    // and clean() fills it on a market saved without one.
    goods: goodsSchema(),
  };
}

/**
 * The nullable market field. The three options make the subtree absent rather
 * than an object of empty arrays: `clean()` short-circuits on null via
 * `_validateSpecial` before it casts, so a market-less place stores `null`.
 */
const marketField = () =>
  new fields.SchemaField(marketSchema(), { required: false, nullable: true, initial: null });

/**
 * A fresh, fully-defaulted market — what "add a market to this place" writes.
 *
 * Built from a throwaway non-nullable field: a SchemaField takes ownership of
 * the field instances handed to it (`_initialize` throws if one is reused), so
 * the schema is rebuilt rather than borrowed from the live one.
 */
export const emptyMarket = () => new fields.SchemaField(marketSchema()).clean({});

/** `ownMarketClass` of a place's data. */
function ownClassOf(place) {
  const market = place.market;
  if (!market) return null;
  if (market.marketClassOverride) return clampMarketClass(market.marketClassOverride);
  if (market.urbanFamilies === null || market.urbanFamilies === undefined) return null;
  const stored = place.parent?.flags?.[MODULE_ID]?.[FLAG_MARKET_CLASS];
  if (stored !== undefined) return stored === null ? null : clampMarketClass(stored);
  return peeking(() => marketClassFromFamilies(market.urbanFamilies));
}

/** @type {(place: unknown, options: foundry.applications.ux.TextEditor.EnrichmentOptions) => Promise<string>} A place's shared notes as its own sheet shows them. */
function shownNotes(place, options) {
  const doc = /** @type {foundry.abstract.Document.Any & {system: {notes: string}}} */ (place);
  return enrichFor(doc, doc.system.notes, { ...options, relativeTo: doc });
}

/** One menu of a place: its offers, the tables they are read on, and the faction whose hidden standing counts. */
const menuField = () => new fields.SchemaField({
  // `uuid` is the person or item an offer is about.
  events: new fields.ArrayField(new fields.SchemaField({ id: str(), name: str(), cost: num({ min: 0 }), bonus: int(0), uuid: str() })),
  // What each total of the roll does beside its words: the experience gained, a fire, a change of the hidden standing.
  awards: new fields.ArrayField(new fields.SchemaField({ id: str(), total: int(0), xp: num({ min: 0 }), burns: new fields.BooleanField({ initial: false }), standing: int(0) })),
  outcomeUuid: str(),
  benefitUuid: str(),
  factionUuid: str(),
  // Whether taking an offer turns that faction's hidden deeds over afterwards.
  turns: new fields.BooleanField({ initial: false }),
  // The place a total that burns sets on fire, blank for this one.
  burnsUuid: str(),
});

/**
 * The `acks-extras.location` actor sub-type. Identity, nesting, contents and
 * stack count on every place; a nullable `market` subtree only where there is
 * one.
 */
export class LocationData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // --- acks system compatibility stubs -------------------------------
      // AcksActor.prepareDerivedData runs for every actor type and touches
      // isNew / attack / initiative / movement / saves unguarded; without them
      // every location update logs a failed-data-preparation error. The set is
      // defined once in lib; its values are meaningless for a settlement.
      ...acksCompatStubs(),

      // --- identity ------------------------------------------------------
      region: str(),
      // The picture across the window's header.
      banner: str(),
      // What this place is to a city procedure (PLACE_ROLES). Blank is a listed
      // choice; a key outside the registry is refused at the write.
      role: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(PLACE_ROLES)] }),
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
      // The Judge's own record of what this place actually is. A second field,
      // not a gate on `notes`; rendered only inside the sheet's GM region, a UI
      // convention and not a security boundary.
      // See docs/location/DECISIONS.md, "The Judge's record of a place is a second field, not a gate on the shared notes".
      gmNotes: new fields.HTMLField({ required: false, blank: true, initial: "" }),

      // --- nesting -------------------------------------------------------
      // The place this place is inside of. A uuid, since a parent may be a
      // location actor or any other provider the lib's place layer resolves.
      // Cycles are refused at the write (`lib/place-logic.mjs` `wouldCycle`).
      parentUuid: str(),

      // --- the map -------------------------------------------------------
      // The scene this place is. Set from the scene side (the scene holds the
      // matching flag) and mirrored here so the sheet can offer "open the map"
      // without a world scan; the link is made on demand.
      sceneUuid: str(),
      // The scene region this place is (a quarter of a city drawn as a
      // District): the same link at a finer grain, its mirror kept true by
      // scene-link.mjs.
      regionUuid: str(),

      // --- stacking ------------------------------------------------------
      // `count` is the only stack state: a place cannot express divergence as
      // an ActorDelta, so divergence is a split into a second actor. See
      // docs/lib/GROUPS.md for the invariant this is the place-shaped analogue of.
      stack: new fields.SchemaField({
        count: int(1),
        label: str(), // what one instance is called: "Bay", "Cell", "Stall"
      }),

      // --- occupancy -----------------------------------------------------
      // The living things kept here, held as references (lib `occupantField`)
      // since Foundry has no actor inside an actor. Goods are embedded items.
      roster: new fields.ArrayField(occupantField()),

      // --- the market, if this place has one -----------------------------
      market: marketField(),

      // The forays into it settled by one roll, written by the Forays tab
      // (formation's `foray.mjs`).
      forays: new fields.ArrayField(forayField()),
      // The rooms of its dungeon and what the next are stocked with (formation's `rooms.mjs`).
      rooms: new fields.ArrayField(roomField()),
      stocking: stockingField(),
      // The caster who rules the dungeon (magic's `mastery.mjs`).
      mastery: masteryField(),
      // The buildings met in its streets and what the next is to be (formation's `buildings.mjs`).
      buildings: new fields.ArrayField(buildingField()),
      quarter: quarterField(),
      // The settlement itself, worked out from its families (formation's `town.mjs`).
      town: townField(),
      // The battles fought at it (formation's `battle.mjs`).
      battles: new fields.ArrayField(battleField()),
      // What is being built here, written by the Construction tab (domains' `site.mjs`).
      works: new fields.ArrayField(workField()),
      // The sieges it stands (formation's `siege.mjs`).
      sieges: new fields.ArrayField(siegeField()),
      // Its two menus (`carousing.mjs`): the nights it sells, and the beds.
      carousing: menuField(),
      lodging: menuField(),
      // Its fires, and what its town reads while it is down (`fire/`).
      fire: fireField(),
      // Who of it wakes again after a death, the hidden ways out of it (`returns.mjs`, `ways.mjs`), and the book pages these and its fires are played by.
      returns: returnsField(),
      ways: waysField(),
      cites: citesField(),

      // The contests it holds and the bets on them (`games/`).
      games: gamesField(),
      // The gladiator school it kept before a school was a faction; `school/move.mjs` moves it out.
      school: placeSchoolField(),
      // What stirs in it: noise, its own encounter table, the woken and the sleeper (`unrest/`).
      unrest: unrestField(),

      // Bodies drawn without putting back (`pool.mjs`): the table and what is out of it on the
      // place that holds the pool, and on a room how many it draws when first entered, at any hour or only at `night`.
      pool: new fields.SchemaField({
        tableUuid: str(),
        taken: new fields.ArrayField(new fields.SchemaField({ id: str(), row: str(), name: str(), room: str(), uuid: str(), note: str() })),
        draws: int(0, { min: 0 }),
        night: new fields.BooleanField({ initial: false }),
        entered: new fields.BooleanField({ initial: false }),
      }),

      schemaVersion: int(2),
    };
  }

  /* -------------------------------------------- */
  /*  The market gate                              */
  /* -------------------------------------------- */

  /** The market knows its place, so what is asked of a market alone can read the domain it lies in; no part of the data. */
  prepareBaseData() {
    if (this.market) Object.defineProperty(this.market, "place", { value: this.parent, enumerable: false, configurable: true });
  }

  /** Does this place have a market? The presence of the subtree is the flag. */
  get hasMarket() {
    return this.market != null;
  }

  /** The role key this place carries (a key of PLACE_ROLES), or "" when it has none. */
  get placeRole() {
    return typeof this.role === "string" && Object.hasOwn(PLACE_ROLES, this.role) ? this.role : "";
  }

  /* Read-through conveniences: empty collections for a market-less place.
   * Writers go through `system.market.*`; there is no write-through here. */
  get postings() {
    return this.market?.postings ?? [];
  }

  get candidates() {
    return this.market?.candidates ?? [];
  }

  get specialHires() {
    return this.market?.specialHires ?? [];
  }

  get marketRolls() {
    return this.market?.marketRolls ?? [];
  }

  get networkRolls() {
    return this.market?.networkRolls ?? [];
  }

  get slander() {
    return this.market?.slander ?? [];
  }

  get demographics() {
    return this.market?.demographics ?? [];
  }

  /** The search fees ever paid here: what the journal holds and what waits to go in. */
  get searchLedger() {
    return marketLedger(this.parent, SEARCH_LEDGER);
  }

  /** The market's ledger whole: what the journal holds and what waits to go in. */
  get marketLog() {
    return marketLedger(this.parent);
  }

  get pendingHires() {
    return this.market?.pendingHires ?? [];
  }

  get monthAnchorTime() {
    return this.market?.monthAnchorTime ?? 0;
  }

  /* -------------------------------------------- */
  /*  Derived                                      */
  /* -------------------------------------------- */

  /**
   * Effective market class 1..6 (1 = largest), before per-actor effect shifts:
   * the place's own (`ownMarketClass`), moved by what is running on it (`classShifts`).
   */
  get marketClass() {
    return movedClass(this, ownClassOf);
  }

  /**
   * The market's class before any shift: the Judge's override, else the class stored on the place from its urban
   * families (`market-class.mjs`). A place the figure keeper has not reached
   * reads the settlement table inside `peeking`, which answers null while the
   * table loads. `null` when there is no market or the class is not known.
   */
  get ownMarketClass() {
    return ownClassOf(this);
  }

  /** Living things recorded here, counting a group row as the group's living bodies now. */
  get headcount() {
    return headcount(liveRows((this.roster ?? []).map((r) => r?.toObject?.() ?? r)));
  }

  /** How many identical instances this actor stands for. Always at least 1. */
  get instanceCount() {
    const n = Math.floor(Number(this.stack?.count) || 1);
    return n > 0 ? n : 1;
  }

  /**
   * Count of refuse-and-slander entries that name anyone in a subject set
   * (lib `subjectsOf`): the recruiter, and the party they march in. Each
   * entry matches at most one scope branch, so it is counted once. A place
   * with no market returns 0.
   */
  slanderCountFor(subjects) {
    return (this.slander ?? []).filter((s) => matchesSubject(s.subject, subjects)).length;
  }

  /**
   * What `@Embed` shows of a place in another document's text: its shared notes, never the Judge's own record.
   * @param {object} _config
   * @param {foundry.applications.ux.TextEditor.EnrichmentOptions} [options] core's, which carry how deep the embeds stand
   * @returns {Promise<HTMLElement>}
   */
  async toEmbed(_config, options = {}) {
    const shown = document.createElement("div");
    const { body } = new DOMParser().parseFromString(await shownNotes(this.parent, options), "text/html");
    shown.append(...body.childNodes);
    return shown;
  }
}
