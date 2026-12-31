/* global foundry */
/**
 * The GOODS subtree of a location's market: everything the item-market
 * engine owns. Authored here and composed into `marketSchema()` by
 * location-data.mjs — location owns the schema file, markets owns these
 * fields' semantics and every writer (the GM-routed handlers in
 * scripts/markets/engine/).
 *
 * Campaign state only — availability cells, price steps and transaction
 * counts live in world-imported tables, never here. All money fields are
 * integer copper (1 gp = 100 cp), matching the coin adapter's math.
 *
 * Non-nullable with empty defaults: every ACKS market can trade goods, so
 * the presence of `system.market` is the only gate. `clean()` fills a missing
 * `goods` key with these defaults on load (verified live; the offline harness
 * has no DataField mock).
 */
import { num, str, int } from "../../lib/fields.mjs";
import { DEMAND_WATER, DEMAND_BIOMES, DEMAND_ELEVATIONS } from "../rules/demand.mjs";
import { NETWORK_MODES } from "../rules/arbitrage.mjs";
import { HAGGLE_STATES } from "../rules/haggle.mjs";
import { INVESTMENT_KINDS } from "../rules/investments.mjs";
import { MAGIC_STOCK_MODES } from "../rules/magic-stock.mjs";
import { STAY_AT } from "../rules/stay.mjs";
import { GATE_TOLLS } from "../rules/gate-toll.mjs";
import { treasureFields } from "./treasure-fields.mjs";

const fields = () => foundry.data.fields;

/** One demand layer: a modifier per merchandise-type key. */
const demandRows = (f) => new f.ArrayField(new f.SchemaField({ category: str(), modifier: int(0) }));

/** Builds the `SchemaField` for a market's goods subtree, which `marketSchema()` composes. */
export function goodsSchema() {
  const f = fields();
  const word = () => str({ nullable: true, initial: null });
  return new f.SchemaField({
    // Per-party, per-distinct-item monthly ledger. Rows carry their month
    // start; stale rows are ignored on read and pruned on write. `itemKey`
    // is the case-folded item name — the same distinct-item identity the
    // gear-grant lookup uses, because the RAW cap is per specific item.
    ledger: new f.ArrayField(
      new f.SchemaField({
        partyId: str(),
        itemKey: str(),
        band: str(), // availability band key, denormalized for display
        monthStartTime: int(),
        bought: int(0),
        sold: int(0),
      }),
    ),
    // %-cell existence rolls, cached per (party, item, month) so a re-ask
    // can never re-roll the answer.
    existenceRolls: new f.ArrayField(
      new f.SchemaField({
        partyId: str(),
        itemKey: str(),
        monthStartTime: int(),
        exists: new f.BooleanField({ initial: false }),
        detail: str(), // GM-only roll record
      }),
    ),
    // Cross-party market totals enforcing the 10× monthly cap. For %-cells
    // the market's whole stock is rolled once per item-month at ten times
    // the cell's chance (230% → 2 units + 30% for a third), floored by any
    // party's own successful existence roll.
    totals: new f.ArrayField(
      new f.SchemaField({
        itemKey: str(),
        band: str(),
        monthStartTime: int(),
        bought: int(0),
        sold: int(0),
        pctStock: int(0),
        pctStockRolled: new f.BooleanField({ initial: false }),
        pctStockDetail: str(), // GM-only roll record
      }),
    ),
    // Per-party month state: extended-search days spent (each grants one
    // further increment of the base per-item cap, setting-gated) and the
    // 12+-adventurer dedicated-shopping claim that doubles the month's
    // purchasing power (RR §IV.3).
    partyMonths: new f.ArrayField(
      new f.SchemaField({
        partyId: str(),
        monthStartTime: int(),
        searchDays: int(0),
        dedicated: new f.BooleanField({ initial: false }),
      }),
    ),
    // The Judge's-discretion gate on masterwork purchases (RR §IV.6):
    // masterwork gear enters this market's catalog only when the party has
    // the right contact or skilled help here.
    masterworkContact: new f.BooleanField({ initial: false }),
    // Which charge the market's gate takes on entry (engine/gate.mjs): the
    // class's toll and tariff, or the city's toll and duty. Null defers to "class".
    gateToll: new f.StringField({ required: false, nullable: true, initial: null, choices: [...GATE_TOLLS] }),
    ...treasureFields(),
    // Demand modifiers, one row per merchandise-type key; price shifts one
    // step per point. Three layers, read only through `trueDemand`
    // (rules/demand.mjs): `demand` is the BASE (generated, or supplied by a
    // book), `demandShifts` what each trade route adds to it
    // (engine/trade-routes.mjs), `demandOverrides` are the Judge's pins.
    demand: demandRows(f),
    demandOverrides: demandRows(f),
    // `modifier` is worked out; `byHand` is the Judge's figure over it, null for none; an `off` row waits for its route to open again.
    demandShifts: new f.ArrayField(new f.SchemaField({ routeId: str(), category: str(), modifier: int(0), byHand: num({ integer: true }), off: new f.BooleanField({ initial: false }) })),
    // The trade routes entered from this end: the other market, and the way between in miles.
    // `typed` marks miles the Judge wrote over the map's, and `kept` a route that stands though it is out of range.
    tradeRoutes: new f.ArrayField(new f.SchemaField({
      id: str(), marketUuid: str(), miles: num({ min: 0 }), water: new f.BooleanField({ initial: false }),
      typed: new f.BooleanField({ initial: false }), kept: new f.BooleanField({ initial: false }),
      // Whether the markets' own figures hold its part already, so it moves nothing: null until a hand says, which reads it off where those figures came from.
      counted: new f.BooleanField({ required: false, nullable: true, initial: null }),
      // What a hand wrote over a route that passes other markets, which is itself read off the routes between them.
      through: new f.BooleanField({ initial: false }),
      // What a hand wrote over one kind of ground or water of the way, by its key (rules/caravan-trip.mjs, `kindKey`); null reads the map.
      stretches: new f.ArrayField(new f.SchemaField({ key: str(), ground: word(), road: word(), miles: num({ min: 0 }), depth: num({ min: 0 }), current: word(), flow: word() })),
      // The road that could be built along it: which of the page's roads, "" for the first, and a price typed over the worked one.
      build: new f.SchemaField({ road: str(), gp: num({ min: 0 }) }),
      // What a covenant moved over it in a month, where the Judge wrote it over the ledger's figure.
      loads: new f.ArrayField(new f.SchemaField({ partyId: str(), month: int(0), stones: num({ min: 0 }) })),
    })),
    // How far the market trades by road and by water, where the Judge wrote it over its class's range.
    reach: new f.SchemaField({ road: num({ min: 0 }), water: num({ min: 0 }) }),
    demandDerivedTime: num(),
    demandInputsKey: str(),
    // The generator's inputs and its stored Step A and C results, so a
    // regeneration repeats and a Judge's edit survives it.
    dmProfile: new f.SchemaField({
      ageBand: num({ integer: true, min: 1, max: 5 }),
      water: new f.ArrayField(new f.StringField({ blank: false, choices: [...DEMAND_WATER] })),
      biome: new f.ArrayField(new f.StringField({ blank: false, choices: [...DEMAND_BIOMES] })),
      elevation: new f.StringField({ required: false, nullable: true, initial: null, choices: [...DEMAND_ELEVATIONS] }),
      landRevenueGp: num(),
      races: new f.ArrayField(new f.StringField({ blank: false })),
      rolls: new f.ArrayField(new f.SchemaField({ category: str(), a: int(0) })),
      landPicks: new f.ArrayField(new f.SchemaField({ category: str(), delta: int(0) })),
      // Set when a book supplied the base ({book, page}); null once the
      // generator wrote it.
      source: new f.SchemaField({ book: str(), page: str() }, { required: false, nullable: true, initial: null }),
      time: num(),
    }),
    playersSeeDemand: new f.BooleanField({ initial: false }),
    // Import orders in transit. Arrival and loss are rolled AT PLACEMENT
    // (loss stays hidden until due) so resolution is deterministic under
    // clock adjustments; the processor delivers straight to the buyer.
    imports: new f.ArrayField(
      new f.SchemaField({
        id: str(),
        partyId: str(),
        buyerUuid: str(),
        itemKey: str(),
        itemName: str(),
        // The document the order was placed for, which delivery takes
        // (engine/catalog-sources.mjs); "" on an order that names no document.
        sourceUuid: str(),
        qty: int(0),
        unitPriceCp: int(0),
        totalCp: int(0),
        hub: str({ choices: ["", "local", "regional"] }),
        placedTime: int(),
        arrivalTime: int(),
        lost: new f.BooleanField({ initial: false }),
        status: new f.StringField({
          required: true,
          initial: "ordered",
          choices: ["ordered", "delivered", "lostRevealed"],
        }),
        rollDetail: str(), // GM-only roll record
        lastResolutionId: str(), // the last key the order was settled under
      }),
    ),
    // Directed searches: a standing ask for one specific item, re-examined
    // at each market month's fresh availability until found (the recruiters
    // analog — the merchant keeps looking so the party need not re-ask).
    searches: new f.ArrayField(
      new f.SchemaField({
        id: str(),
        partyId: str(),
        buyerUuid: str(),
        itemKey: str(),
        itemName: str(),
        sourceUuid: str(), // as on an import order
        qty: int(1),
        createdTime: int(),
        lastRolledMonth: int(0),
        status: new f.StringField({ required: true, initial: "active", choices: ["active", "found", "cancelled"] }),
      }),
    ),
    // Item commissions (RR §IV.11): a craftsman builds the item at their
    // construction rate; wages paid up front, delivery at completion.
    commissions: new f.ArrayField(
      new f.SchemaField({
        id: str(),
        buyerUuid: str(),
        itemKey: str(),
        itemName: str(),
        sourceUuid: str(), // as on an import order
        qty: int(1),
        worker: str(), // wageAndConstructionRates row key
        wagesCp: int(0),
        placedTime: int(),
        completionTime: int(),
        status: new f.StringField({ required: true, initial: "building", choices: ["building", "delivered"] }),
        lastResolutionId: str(),
      }),
    ),
    // Time-queued dedicated-day venture actions (RR §VIII.6): posted now,
    // resolved by the due-work sweep when their day has passed.
    actions: new f.ArrayField(
      new f.SchemaField({
        id: str(),
        kind: new f.StringField({ required: true, initial: "assess", choices: ["enter", "assess", "solicit", "shippers", "travellers", "rumors", "extraSearch"] }),
        partyId: str(),
        actorUuid: str(),
        category: str(), // solicit: merchandise-type key
        tripId: str(), // shippers, travellers: the trip they are asked for
        cargoSt: int(0), // enter: declared cargo capacity, the vehicles' included
        // enter: the vehicles the capacity was counted from (vehicles/hold.mjs).
        vehicleUuids: new f.ArrayField(str()),
        postedTime: int(),
        resolveTime: int(),
        // A day withdrawn before it resolved keeps its row (and what it cost): the queue is a record.
        status: new f.StringField({ required: true, initial: "pending", choices: ["pending", "done", "cancelled"] }),
        detail: str(),
        // assess: the Judge's roll, made when the day was posted (the influence page), read by the sweep.
        natural: new f.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        total: new f.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        bribeGp: num(0),
        // solicit, shippers, travellers: the class and impact a hand typed over the worked ones.
        useClass: num({ integer: true }),
        useImpact: num({ integer: true }),
        // enter: how the party's solicitations use a mercantile network this visit.
        networkMode: new f.StringField({ required: true, initial: "auto", choices: NETWORK_MODES }),
        // enter: what the gate took when the day was posted (engine/gate.mjs) —
        // the toll (null on a row that stores none), the tariff (the duty, at
        // a market set to its city's own toll), and the domain whose ruler's
        // privilege waived both.
        tollCp: new f.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        tariffCp: int(0),
        // enter: which toll the gate charged; null where none is stored.
        gateToll: new f.StringField({ required: false, nullable: true, initial: null, choices: [...GATE_TOLLS] }),
        privilegeUuid: str(),
        // enter: the party sneaked in, so the gate charged neither toll nor tariff.
        sneaked: new f.BooleanField({ initial: false }),
        // The venture the day is posted in: "" for the party's, else the
        // character who entered separately (rules/arbitrage.mjs ventureKey).
        entrantUuid: str(),
        // enter, separately: the party's characters the maximum impact is shared among; 0 entering as one.
        entrants: int(0),
        // enter: where the party's ships and animals wait, and the daily
        // moorage and stabling the gate figured for them (0 where waived).
        stayAt: new f.StringField({ required: true, initial: "berth", choices: STAY_AT }),
        stayCpPerDay: int(0),
      }),
    ),
    // Venture state per party-month, or per character-month where the party
    // entered separately: entered, cargo, impact, toll and tariff paid.
    ventures: new f.ArrayField(
      new f.SchemaField({
        partyId: str(),
        // "" for the party entered as one, else the character who entered separately.
        entrantUuid: str(),
        // Where entered separately, the party's characters the maximum is shared among; 0 entering as one.
        entrants: int(0),
        monthStartTime: int(),
        cargoSt: int(0),
        // The vehicles the party entered with: where its loads are bought into
        // and sold from.
        vehicleUuids: new f.ArrayField(str()),
        impact: int(0),
        effectiveClass: int(0),
        tollCp: int(0),
        // The tariff the entry paid, and the domain whose ruler's privilege
        // waived toll and tariff ("" where none did).
        tariffCp: int(0),
        // Which toll the entry was charged; null where none is stored.
        gateToll: new f.StringField({ required: false, nullable: true, initial: null, choices: [...GATE_TOLLS] }),
        privilegeUuid: str(),
        entered: new f.BooleanField({ initial: false }),
        // When the entry that opened this visit was posted: the day a known
        // market's earlier visits are counted back from (rules/known.mjs).
        // 0 on a row that stores none.
        enteredTime: int(0),
        // What a mercantile network's options are built from at each
        // solicitation (rules/arbitrage.mjs networkOptions): the impact earned
        // at the market's own class before any drop, the maximum, and the mode
        // the entry declared.
        rawImpact: int(0),
        impactCap: int(0),
        networkMode: new f.StringField({ required: true, initial: "auto", choices: NETWORK_MODES }),
        // The visit's moorage and stabling (engine/ventures.mjs): where it
        // waits, the daily fee the gate figured (0 where waived, and on a row
        // that stores none, which is never charged), whose purse
        // pays it at the month's end, and, once settled on leaving or at the
        // month's end, the days charged and the coppers paid.
        stayAt: new f.StringField({ required: true, initial: "berth", choices: STAY_AT }),
        stayCpPerDay: int(0),
        payerUuid: str(),
        stayDays: int(0),
        stayPaidCp: int(0),
        staySettled: new f.BooleanField({ initial: false }),
        // Where the visit went on from an earlier month, when this month's days are counted from; null for the entry's own day.
        stayFromTime: num({ integer: true }),
        // The day the last load traded this visit is delivered; null with none waiting.
        loadedDay: num({ integer: true }),
        // Who watches those loads being handled; "" while nobody is named.
        watchUuid: str(),
        // The lots handled with nobody watching, each until the Judge says what it lost (rules/handled-goods.mjs).
        handled: new f.ArrayField(
          new f.SchemaField({ id: str(), kind: str(), actorUuid: str(), category: str(), label: str(), stones: int(0), valueCp: int(0), holdUuid: str(), doneDay: int(0) }),
        ),
      }),
    ),
    // The month's rolled market price per merchandise type (step 4 — one
    // price per type per market per month).
    merchPrices: new f.ArrayField(
      new f.SchemaField({
        category: str(),
        monthStartTime: int(),
        priceCp: int(0),
        detail: str(),
        // The trading days its price has stood since it last turned (engine/price-drift.mjs), and the last day counted.
        wornTries: int(0),
        wornDay: num({ integer: true }),
      }),
    ),
    // The optional price rules in force here, and the weeks the prices have stood.
    wearPrices: new f.BooleanField({ initial: false }),
    resetPrices: new f.BooleanField({ initial: false }),
    priceWatch: new f.SchemaField({ since: num(), tries: int(0) }),
    // Coin borrowed here (engine/capital.mjs), its interest in `monthlyCp` and what went unpaid in `owedCp`; and what the market lent in the month `lent` names.
    loans: new f.ArrayField(
      new f.SchemaField({
        id: str(), actorUuid: str(), principalCp: int(0), pledge: str(), borrowedTime: int(), nextDueTime: int(), monthlyCp: int(0), owedCp: int(0),
      }),
    ),
    lent: new f.SchemaField({ month: num(), cp: int(0) }),
    // Coin put out at a return (engine/investments.mjs): `waiting` the months whose fortune the Judge has not settled, `accruedCp` what waits to be
    // collected, `factorPct` what the rate is worth for `factorMonths` more, `idleMonths` the months that neither pay nor roll.
    investments: new f.ArrayField(
      new f.SchemaField({
        id: str(), actorUuid: str(), name: str(), kind: str({ choices: ["", ...INVESTMENT_KINDS] }), risk: int(1), worthCp: int(0), ratePct: num({ min: 0 }), madeTime: int(), nextDueTime: int(),
        waiting: int(0), accruedCp: int(0), factorPct: int(100), factorMonths: int(0), idleMonths: int(0), closesTime: num(), closed: new f.BooleanField({ initial: false }), note: str(),
      }),
    ),
    // A venturer's guildhouse here (engine/guildhouses.mjs): `sharePct` a typed share of the monopoly's revenue, blank for an even one, and `accruedCp` what waits to be collected.
    guildhouses: new f.ArrayField(
      new f.SchemaField({ id: str(), actorUuid: str(), worthCp: int(0), monopoly: new f.BooleanField({ initial: false }), sharePct: num({ min: 0, max: 100 }), nextDueTime: int(), accruedCp: int(0) }),
    ),
    // Space rented by the month (engine/warehouses.mjs); the loads in it are the place's stored goods.
    warehouses: new f.ArrayField(
      new f.SchemaField({ id: str(), actorUuid: str(), stones: int(0), rentedTime: int(), nextDueTime: int(), monthlyCp: int(0), owedCp: int(0) }),
    ),
    // Solicited quantities: what a venture's days of soliciting opened up,
    // spendable in its month. Less than a stone adds up past it
    // (rules/arbitrage.mjs openedStones).
    solicitations: new f.ArrayField(
      new f.SchemaField({
        partyId: str(),
        // The venture's entrant: "" for the party entered as one.
        entrantUuid: str(),
        category: str(),
        monthStartTime: int(),
        stones: num({ min: 0 }),
        // The market offers the good only at an extreme of demand, so it trades one way or not at all (rules/arbitrage.mjs scarceWays).
        scarce: new f.BooleanField({ initial: false }),
        // Which way such a good was last solicited, and what is gathered for the opposite one (rules/arbitrage.mjs gatherStones).
        way: str(),
        other: num({ min: 0 }),
      }),
    ),
    // What a character's haggling over a good left standing this month
    // (rules/haggle.mjs): `steps` is the price steps it moves, `extraRank`
    // whether the merchant they met knows the trade better than most.
    haggles: new f.ArrayField(
      new f.SchemaField({
        actorUuid: str(),
        category: str(),
        monthStartTime: int(),
        state: new f.StringField({ required: true, initial: "continue", choices: [...HAGGLE_STATES] }),
        steps: int(0),
        extraRank: new f.BooleanField({ initial: false }),
      }),
    ),
    // The magic items rolled for sale: how the place stocks them, the month last
    // and class last rolled, the place's items they became, the rolls that named
    // none, and by type what stood for sale after the roll and what of the month had sold before it.
    magicStock: new f.SchemaField({
      mode: str({ choices: [...MAGIC_STOCK_MODES] }),
      divisor: num({ integer: true, min: 1 }),
      month: num(),
      marketClass: num({ integer: true, min: 1, max: 6 }),
      listed: new f.ArrayField(new f.SchemaField({ type: str(), itemId: str() })),
      counts: new f.ArrayField(new f.SchemaField({ type: str(), stood: int(0), sold: int(0) })),
      unlisted: new f.ArrayField(new f.SchemaField({ type: str(), name: str(), qty: int(1) })),
    }),
    // The month's limit on magic items the market buys (engine/magic-sales.mjs): what each covenant sold of a rarity in a
    // month, and by rarity a limit typed over the grid's, kept until cleared, with the month's throw for a chance of one more.
    magicSales: new f.ArrayField(new f.SchemaField({ rarity: str(), partyId: str(), monthStartTime: int(), sold: int(0) })),
    magicLimits: new f.ArrayField(new f.SchemaField({ rarity: str(), typed: num({ integer: true, min: 0 }), monthStartTime: int(), roll: num() })),
    // The share of the market counted for sales, as one part in this many; blank for the stock's (`magicStock.divisor`).
    salesDivisor: num({ integer: true, min: 1 }),
    // Spellcasting services (engine/spell-services.mjs): the castings a day each
    // service has, rolled for the month at a market class; the days characters spend selling their
    // own; and the perpetual spells the market's casters sustain for a fee.
    spells: new f.SchemaField({
      month: num(),
      marketClass: num({ integer: true, min: 1, max: 6 }),
      stock: new f.ArrayField(new f.SchemaField({ service: str(), total: int(0), detail: str(), day: int(0), used: int(0) })),
      days: new f.ArrayField(new f.SchemaField({ id: str(), actorUuid: str(), kind: str(), resolveTime: int() })),
      perpetual: new f.ArrayField(
        new f.SchemaField({ id: str(), buyerUuid: str(), spell: str(), service: str(), qty: int(1), monthlyCp: int(0), nextDueTime: int(), owedCp: int(0) }),
      ),
    }),
    // Magic items spellcasters are making to order (engine/magic-commission.mjs). `made` is one that waits for its price.
    enchanting: new f.ArrayField(
      new f.SchemaField({ id: str(), buyerUuid: str(), itemName: str(), sourceUuid: str(), level: int(), target: int(), researchCp: int(0), completionTime: int(), made: new f.BooleanField() }),
    ),
    // Trips a carrier announced from here (RR pp. 378-382, engine/carriage.mjs):
    // the plan its impact is figured from, and what its days of asking turned up.
    trips: new f.ArrayField(
      new f.SchemaField({
        id: str(),
        partyId: str(),
        actorUuid: str(),
        destination: str(),
        destinationUuid: str(),
        destClass: num({ integer: true, min: 1, max: 6 }),
        miles: new f.SchemaField({ road: num({ min: 0, initial: 0 }), river: num({ min: 0, initial: 0 }), sea: num({ min: 0, initial: 0 }) }),
        departTime: int(),
        flags: new f.ArrayField(str()),
        hardHexes: int(0),
        adjust: int(0),
        // The cargo space a charterer pays for, and whether for the way back too; 0 on a trip of the carrier's own.
        charterSt: int(0),
        charterBack: new f.BooleanField({ initial: false }),
        status: new f.StringField({ required: true, initial: "open", choices: ["open", "delivered"] }),
        deliveredTime: int(0),
        offers: new f.ArrayField(
          new f.SchemaField({
            id: str(),
            kind: new f.StringField({ required: true, initial: "shippers", choices: ["shippers", "travellers", "charter"] }),
            actorUuid: str(),
            time: int(),
            detail: str(),
            amount: int(0),
            // What a reluctant answer leaves of it.
            less: int(0),
            state: new f.StringField({ required: true, initial: "open", choices: ["open", "asked", "proof", "agreed", "refused", "declined", "taken"] }),
            cutPct: num({ initial: 0 }),
            // Less than a warm welcome: shippers send somebody along.
            agent: new f.BooleanField({ initial: false }),
            taken: int(0),
            feeCp: int(0),
            paidCp: int(0),
            holdUuid: str(),
          }),
        ),
      }),
    ),
    // The world time of the last due-work sweep that wrote this market; no reader
    // gates on it, so a sweep that resolved nothing leaves it behind.
    lastProcessedTime: int(0),
  });
}
