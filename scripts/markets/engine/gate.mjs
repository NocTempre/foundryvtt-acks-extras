/* global game, Roll, Hooks */
/**
 * The gate a party passes to enter a market (RR ch. 8, Entering the Market,
 * step 3). It assesses what the book assesses and nothing more: the toll on
 * the capacity the party brings, the tariff on the merchandise it brings in
 * to sell, the daily moorage and stabling of its ships, vehicles and animals
 * (Engaging in Mercantile Ventures), and the Ruler's Privilege that waives
 * all three. A market may instead charge its city's toll on the merchandise
 * and a duty on what comes in (`gateTollOf`, AX3 p. 56). A good the party
 * smuggles is not assessed, and a party that
 * sneaks in pays neither toll nor tariff; its stay is still charged. The
 * attempt is the Judge's to resolve. One quote serves the entry form's
 * preview and the entry that pays it. The entry quotes again on the seat
 * that writes, which can see every load the previewing seat may not. A
 * Judge's own rules join through the `acksExtras.marketGateQuote` hook
 * (`entryQuote`), never through this file.
 */
import { parseTollCpPerSt, parseTariffPct, tariffOn, diceRange } from "../rules/arbitrage.mjs";
import { cityTollOn, dutyOn, merchandiseStonesOf } from "../rules/gate-toll.mjs";
import { roundHalfEven } from "../../lib/hp-logic.mjs";
import { formulaBounds } from "../../lib/dice-bounds.mjs";
import { marketsFlagOf } from "../rules/goods.mjs";
import { stayPerDay, defaultStabledAs, STABLED_AS } from "../rules/stay.mjs";
import { merchandiseTierOf } from "../merchandise-keys.mjs";
import { MODULE_ID, HOOKS, ITEM_FLAG, STABLED_FLAG } from "../constants.mjs";
import { getSetting } from "../settings.mjs";
import { coinReach } from "../../lib/money.mjs";
import { cookbookId } from "../../lib/library.mjs";
import { isMagical, stackCountOf, weightStoneOf } from "../../lib/item-model.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { judgeDeclares, requesterOf } from "../../lib/sockets.mjs";
import { costSeenBy } from "../../equipment/properties.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { merchandiseFor } from "./merchandise.mjs";
import { withCaravan } from "./caravan-company.mjs";
import { CARGO, cargoAboard } from "./carried-cargo.mjs";
import { merchandiseBrought } from "./manifest.mjs";
import { partyOf, partyMembers } from "./parties.mjs";
import { categoryOf, marketMonthStart, buyQuote } from "./trade.mjs";
import { tariffDice, printedError, stayRates } from "./printed.mjs";
import { characteristicsFor } from "./printed-trade.mjs";
import { cityGateTolls } from "./gate-toll-figure.mjs";

export { characteristicsFor };

const TIERS = Object.freeze(["precious", "common"]);
const tierOf = (load) => (load.tier === "precious" ? "precious" : "common");
const SALE_TYPES = new Set([ITEM_TYPE.item, ITEM_TYPE.weapon, ITEM_TYPE.armor]);

/**
 * The trader's party at the gate: the trader first, then every other member
 * (`partyMembers`) the user can see. The Judge sees the whole party.
 */
export function gateParty(trader, user = game.user) {
  const party = [trader];
  for (const actor of partyMembers(partyOf(trader).id)) {
    if (!actor?.uuid || party.some((a) => a.uuid === actor.uuid)) continue;
    if (user?.isGM || actor.testUserPermission(user, "LIMITED")) party.push(actor);
  }
  return party;
}

/** `withCaravan`, over the system's own actors. */
const companions = /** @type {(trader: unknown, present: unknown, user: unknown) => Actor[]} */ (/** @type {unknown} */ (withCaravan));

/**
 * Whose packs come through the gate with the party: the trader, every other
 * member of the party (`gateParty`) who stands at the market (`coinReach`),
 * and those who came in the trader's caravan. A member elsewhere is not
 * arriving with it.
 */
export function enteringMembers(location, trader, user = game.user) {
  return companions(trader, gateParty(trader, user).filter((a) => a.uuid === trader.uuid || coinReach(a, location).can), user);
}

/**
 * Whose goods the gate looks at for an entry: `members`, whose packs and
 * items brought to sell come through, and `owners`, whose loads in the
 * entering holds do. Entering as one, both are the members entering
 * (`enteringMembers`). Entering separately (RR ch. 8, Entering the Market,
 * step 2, Parties), the packs are the entrant's own, and a hold still brings
 * in the loads of every member arriving. Who is `leftOut` stays outside with
 * their pack.
 * @returns {{members: Actor[], owners: Actor[]}}
 */
export function gateHolders(location, trader, { separately = false, leftOut = [], user = game.user } = {}) {
  const owners = enteringMembers(location, trader, user);
  return { members: separately ? [trader] : owners.filter((a) => a.uuid === trader.uuid || !leftOut.includes(a.uuid)), owners };
}

/** The key a good at the gate goes by in `forSale` and `smuggled`: its holder's uuid and its item id. */
export const goodKey = (holderUuid, itemId) => `${holderUuid}|${itemId}`;

/**
 * The items a member may declare for sale at the gate. Each is something
 * they carry that is not a load and not magic, has a merchandise type
 * (`categoryOf`: the item's own override, else the type its kind belongs
 * to), has a cost, and is in hand.
 * `weightSt` is the stack's weight in stone. `costGp` is the unit price the
 * declaring seat reads (`costSeenBy`): a player's leaves out a concealed
 * variation, so the duty the gate takes on it is on the price they were shown.
 * @param {Actor} member
 * @param {{gm?: boolean}} [seat]  whether the declaring seat is a Judge's; a seat not told is a player's
 * @returns {{itemId: string, name: string, category: string, quantity: number, costGp: number, weightSt: number}[]}
 */
export function saleCandidates(member, { gm = false } = {}) {
  const out = [];
  for (const item of member?.items ?? []) {
    if (!SALE_TYPES.has(item.type)) continue;
    const data = item.toObject();
    if (marketsFlagOf(data).merchandise || isMagical(item)) continue;
    const category = categoryOf(data);
    if (!category || !merchandiseFor(category)) continue;
    const quantity = stackCountOf(item) ?? 1;
    const costGp = Number(costSeenBy(item, { gm })) || 0;
    if (quantity > 0 && costGp > 0) out.push({ itemId: item.id, name: item.name, category, quantity, costGp, weightSt: weightStoneOf(item) });
  }
  return out;
}

/**
 * What the gate looks at, sorted into what it assesses (`loads`) and what is
 * smuggled past it (`smuggled`):
 * - every merchandise load they bring (`merchandiseBrought`). A load kept for
 *   anybody but `owners` is left out;
 * - every load they carry for others (`cargoAboard`), which owes no tariff;
 * - every item `members` bring to sell (`saleCandidates`): declared in
 *   `forSale`, or named in `smuggled`.
 * A good named in `smuggled` (`goodKey`) is smuggled, and so is everything
 * where the party sneaks in. Each row carries its key, its good's base price
 * per unit (the catalogue's per stone for a load, else the load's own cost;
 * an item's cost), its tier and its exemption. An item's `stones` counts its
 * pieces and its `weightSt` weighs the stack.
 * @param {object} o
 * @param {Actor[]} o.members - `gateHolders`' members
 * @param {Actor[]} [o.owners] - `gateHolders`' owners; `members` where omitted
 * @param {Actor[]} [o.vehicles]
 * @param {string[]} [o.forSale] - `goodKey`s of items declared for sale
 * @param {string[]} [o.smuggled] - `goodKey`s of goods smuggled
 * @param {boolean} [o.sneak] - the party sneaks in
 * @param {boolean} [o.gm] - the declaring seat is a Judge's (`saleCandidates`' seat)
 * @returns {{loads: object[], smuggled: object[]}}
 */
export function enteringLoads({ members, owners = members, vehicles = [], forSale = [], smuggled = [], sneak = false, gm = false }) {
  const hidden = new Set(smuggled);
  const out = { loads: [], smuggled: [] };
  const place = (row) => (sneak || hidden.has(row.key) ? out.smuggled : out.loads).push(row);
  const goodOf = (category) => {
    const good = merchandiseFor(category);
    return { good, tier: good?.tier ?? merchandiseTierOf(category) ?? "common", exempt: Boolean(good?.tariffExempt) };
  };
  for (const row of merchandiseBrought({ members, owners, vehicles })) {
    const { good, tier, exempt } = goodOf(row.category);
    const basePriceGp = Number(good?.pricePerStoneGp) || row.unitGp;
    place({ key: goodKey(row.holderUuid, row.itemId), category: row.category, label: row.label, holderName: row.holderName, stones: row.stones, basePriceGp, tier, exempt, kind: "load" });
  }
  for (const row of cargoAboard(members, vehicles)) place({ ...row, key: goodKey(row.holderUuid, row.itemId), category: "", basePriceGp: 0, tier: "common", exempt: true, kind: CARGO });
  const brought = new Set([...(forSale ?? []), ...hidden]);
  for (const member of members) {
    for (const c of saleCandidates(member, { gm })) {
      const key = goodKey(member.uuid, c.itemId);
      if (!brought.has(key)) continue;
      const { tier, exempt } = goodOf(c.category);
      place({ key, category: c.category, label: c.name, holderName: member.name, stones: c.quantity, weightSt: c.weightSt, basePriceGp: c.costGp, tier, exempt, kind: "item" });
    }
  }
  return out;
}

/**
 * The domain the market lies in, where one of the members entering rules
 * it. Read through the domains feature's api at call time. Null without
 * that feature, where no domain holds the market or anything it stands in,
 * or where its ruler is none of them.
 * @param {Actor} location
 * @param {Actor|string|Array<Actor|string>} entering - the members entering, or their uuids
 */
export function privilegeDomain(location, entering) {
  let domain = null;
  try {
    domain = globalThis.acksExtras?.domains?.domainOf?.(location) ?? null;
  } catch {
    domain = null;
  }
  const ruler = domain?.system?.rulerUuid;
  if (!ruler) return null;
  const uuids = new Set((Array.isArray(entering) ? entering : [entering]).map((a) => (typeof a === "string" ? a : a?.uuid)).filter(Boolean));
  return uuids.has(ruler) ? domain : null;
}

/**
 * How a land vehicle is stabled at a market: as its owner last declared it
 * at a gate (`STABLED_FLAG`), else by its carriage (`defaultStabledAs`).
 */
export function stabledAsOf(vehicle) {
  const kept = vehicle?.getFlag?.(MODULE_ID, ITEM_FLAG)?.[STABLED_FLAG];
  return STABLED_AS.includes(kept) ? kept : defaultStabledAs(vehicle?.system?.carriage);
}

/**
 * The party's daily moorage and stabling (`stayPerDay`) at the imported
 * rates: each sea vehicle a ship of its size (its maximum shp, else its
 * current), each land vehicle stabled as `stabled` names it by uuid, else
 * `stabledAsOf`, and the animals counted.
 */
function stayOf(vehicles, { at, animals, stabled }) {
  const ships = [];
  const land = [];
  for (const v of vehicles) {
    if (v.system?.kind === "sea") ships.push({ name: v.name, shp: Number(v.system.shp?.max) || Number(v.system.shp?.value) || 0 });
    else land.push({ name: v.name, as: STABLED_AS.includes(stabled?.[v.uuid]) ? stabled[v.uuid] : stabledAsOf(v) });
  }
  return stayPerDay({ rates: stayRates(), at, ships, vehicles: land, animals });
}

/** What vehicles are charged a day where a visit waits, in coppers; 0 where the page is not imported. */
export const stayFeeOf = (vehicles, at) => /** @type {(vehicles: unknown, o: {at: string}) => {cpPerDay: number | null}} */ (stayOf)(vehicles, { at }).cpPerDay ?? 0;

/** Which charge a market's gate takes: `"city"` where its goods say so, else the class's (`"class"`). */
export const gateTollOf = (location) => (location?.system?.market?.goods?.gateToll === "city" ? "city" : "class");

/**
 * Whether the gate-toll switch is this seat's to press. The Judge's always. A
 * market imported from a book (the place carries the importer's stamp, and so
 * does a copy of one) keeps the page's toll, so only the Judge changes it. On a
 * hand-made market the switch follows Foundry's own ownership of the place,
 * as the sheet's Settings tab does; the click handler asks this too, so the
 * write is refused here and not only hidden in the template.
 * @param {Actor} location  The market's place.
 * @param {User} [user]
 * @returns {boolean}
 */
export function gateTollSwitchOpenTo(location, user = game.user) {
  if (!location || !user) return false;
  if (user.isGM) return true;
  return cookbookId(location) === "" && Boolean(location.testUserPermission?.(user, "OWNER"));
}

/**
 * The city's charges on the goods assessed (`rules/gate-toll.mjs`): the toll
 * on their stones and, where the page prints a duty, the duty on their value.
 * A load is priced at `prices`' row for its category this month and an item
 * at what the market sells it for (`buyQuote`); a good with no price is named
 * in `unpriced` and leaves the duty's range null.
 */
function cityCharges({ location, loads, prices, tolls }) {
  const merchandiseSt = merchandiseStonesOf(loads);
  const { dice, perStones } = tolls.toll;
  const toll = { dice, perStones, merchandiseSt, ...cityTollOn({ merchandiseSt, dice, perStones }) };
  if (!tolls.duty) return { toll, duty: null };
  const monthStart = marketMonthStart();
  const goods = location.system.market?.goods;
  const unpriced = [];
  // Cargo carried for others is not theirs to be taxed on: it only weighs (RR 372, 382).
  const lines = loads.flatMap((l) => {
    if (l.kind === CARGO) return [];
    const stones = Math.max(0, Number(l.stones) || 0);
    let unitCp = null;
    if (l.kind === "item") {
      const itemData = { flags: { [MODULE_ID]: { [ITEM_FLAG]: { category: l.category } } } };
      const priced = buyQuote({ itemData, costGp: l.basePriceGp, magic: false, magicBaseGp: null, goods });
      unitCp = priced.error ? null : priced.unitCp;
    } else {
      const row = (prices ?? []).find((p) => p.category === l.category && Number(p.monthStartTime) === monthStart);
      unitCp = row ? Number(row.priceCp) : null;
    }
    const known = Number.isFinite(unitCp) && unitCp >= 0;
    if (!known && !unpriced.includes(l.category)) unpriced.push(l.category);
    return [{ category: l.category, label: l.label, holderName: l.holderName ?? "", kind: l.kind ?? "load", stones, valueCp: known ? stones * unitCp : null }];
  });
  const pctRange = formulaBounds(tolls.duty.dicePercent);
  const at = (end) => dutyOn(lines, pctRange[end]).totalCp;
  const range = unpriced.length || !pctRange ? null : { minCp: at("min"), maxCp: at("max") };
  return { toll, duty: { dice: tolls.duty.dicePercent, pctRange, lines, range, unpriced } };
}

/** The charges a Judge's script added through the hook: each kept where it has a label and a whole number of coppers above none. */
function judgeCharges(extra) {
  return (Array.isArray(extra) ? extra : [])
    .map((c) => ({ label: String(c?.label ?? "").trim(), cp: Math.round(Number(c?.cp)) }))
    .filter((c) => c.label && Number.isFinite(c.cp) && c.cp > 0);
}

/** The coppers a quote's added charges come to. */
export const extraCpOf = (quote) => (quote?.extra ?? []).reduce((n, c) => n + c.cp, 0);

/**
 * What the gate charges `trader`'s party entering `location`.
 *
 * The book's assessment:
 * - the toll is the class's per-stone toll on the whole capacity: the
 *   vehicles, plus `otherSt` stone of other capacity (porters, pack
 *   animals);
 * - the tariff is `tariffOn` the goods assessed (`enteringLoads`) at the
 *   class's printed rates. Where the Judge randomizes it
 *   (`marketsRandomTariff`) and a good is taxable, the rates are thrown per
 *   tier at the gate instead: `dice` names each tier's throw (null for a
 *   tier the class does not tariff), `range` gives the totals they can come
 *   to, and `tariff` stays null until `settleTariff` throws them;
 * - the stay (`stay`) is the moorage and stabling of the vehicles and of
 *   `animals` where the party waits (`stayAt`), per day (`stayOf`), charged
 *   for the days the visit lasts when it ends;
 * - a member entering who rules the market's domain waives all three
 *   (`privilege`, and `stay.privilege`); entering separately (`separately`),
 *   only the entrant's own rule does, and the goods are those `gateHolders`
 *   gives;
 * - a party that sneaks in (`sneak`) is charged no toll and no tariff, and
 *   everything it brings is smuggled. Its stay is figured as any other's;
 * - a market whose gate charges the city's way (`gateTollOf`) takes, in place
 *   of the class toll and tariff, the imported toll on the stones of
 *   merchandise assessed (`toll`: whole units, one scaled throw, so `tollCp`
 *   is null until `settleToll` throws it, or 0 where no unit is owed) and the
 *   duty on those goods at this month's market price (`duty`: lines, the range
 *   of what it can come to, and the categories with no price this month in
 *   `unpriced`, which leave the range null). `rates`, `dice` and `tariff`
 *   stay null; `settleTariff` throws the duty. The waivers above hold.
 *
 * Then the `acksExtras.marketGateQuote` hook is called with
 * `(quote, {location, trader, separately})` on every seat that quotes, the
 * preview's and the paying one's alike. A handler may push charges of its own onto
 * `quote.extra` as `{label, cp}` in whole coppers. The trader pays them with
 * the book's, whatever the privilege. What a handler leaves in
 * `quote.stay.cpPerDay` is the day's fee the visit is charged, unless the
 * privilege waives it. A handler must answer the same on every seat, or the
 * preview and the payment disagree.
 *
 * Refuses `noCharacteristics` where the class's row is unread; the printed
 * error where its tariff cell, the dice a randomized tariff needs, the city's
 * gate tolls, or a moorage rate something brought needs cannot be read; and `stayNoShp` with
 * the `vehicle` where a ship's rate is by size and it has none.
 * @param {Actor} location
 * @param {Actor} trader - the member the entry is posted under, who pays
 * @param {object} [o]
 * @param {Actor[]} [o.vehicles]
 * @param {number} [o.otherSt]
 * @param {string[]} [o.forSale] - `goodKey`s of items declared for sale (`saleCandidates`)
 * @param {string[]} [o.smuggled] - `goodKey`s of goods smuggled
 * @param {boolean} [o.sneak]
 * @param {boolean} [o.separately] - the trader enters apart from the party
 * @param {"berth"|"anchor"} [o.stayAt] - within the market, or outside it (`STAY_AT`)
 * @param {Record<string, number>} [o.animals] - animals brought besides the vehicles' teams, by `STAY_ANIMALS` key
 * @param {Record<string, string>} [o.stabled] - how each land vehicle is stabled, by uuid (`STABLED_AS`)
 * @param {string[]} [o.leftOut] - uuids of the caravan's people who do not go in
 * @param {string|null} [o.requestUserId] - the seat declaring, whose sight bounds the party (`gateParty`)
 * @param {object[]} [o.prices] - the market's `merchPrices` rows the duty prices loads from; the location's own where omitted
 * @returns {{error: string, table?: string, vehicle?: string}|{capacitySt: number, sneaked: boolean, gateToll: "class"|"city", privilege: {uuid: string, name: string}|null, tollCp: number|null, toll: {dice: string, perStones: number, merchandiseSt: number, units: number, formula: string|null, range: {minCp: number, maxCp: number}}|null, duty: {dice: string, pctRange: {min: number, max: number}|null, lines: object[], range: {minCp: number, maxCp: number}|null, unpriced: string[]}|null, loads: object[], smuggled: object[], rates: {precious: number, common: number}|null, dice: {precious: string|null, common: string|null}|null, range: {minCp: number, maxCp: number}|null, tariff: {totalCp: number, lines: object[]}|null, stay: {at: string, cpPerDay: number, lines: object[], privilege: {uuid: string, name: string}|null}, extra: {label: string, cp: number}[]}}
 */
export function entryQuote(location, trader, { vehicles = [], otherSt = 0, forSale = [], smuggled = [], sneak = false, separately = false, stayAt = "berth", animals = {}, stabled = {}, leftOut = [], requestUserId = null, prices = location.system.market?.goods?.merchPrices ?? [] } = {}) {
  const capacitySt = Math.round(Math.round(Math.max(0, Number(otherSt) || 0)) + vehicles.reduce((n, v) => n + Math.max(0, holdOf(v)?.capacity ?? 0), 0));
  const ch = characteristicsFor(location.system.marketClass);
  if (!ch) return { error: "noCharacteristics" };
  const { members, owners } = gateHolders(location, trader, { separately, leftOut, user: requesterOf(requestUserId) });
  const sneaked = Boolean(sneak);
  const sorted = enteringLoads({ members, owners, vehicles, forSale, smuggled, sneak: sneaked, gm: judgeDeclares(requestUserId) });
  const stay = stayOf(vehicles, { at: stayAt, animals, stabled });
  if (stay.error === "noShp") return { error: "stayNoShp", vehicle: stay.name };
  if (stay.error) return printedError("moorageRates");
  const ruled = privilegeDomain(location, members);
  const ruledBy = ruled ? { uuid: ruled.uuid, name: ruled.name } : null;
  const city = gateTollOf(location) === "city";
  const quote = { capacitySt, sneaked, gateToll: city ? "city" : "class", privilege: null, tollCp: 0, toll: null, duty: null, loads: sorted.loads, smuggled: sorted.smuggled, rates: null, dice: null, range: null, tariff: null, stay: { ...stay, privilege: ruledBy }, extra: [] };
  const domain = sneaked ? null : ruled;
  if (sneaked || domain) {
    const free = { precious: 0, common: 0 };
    Object.assign(quote, { privilege: domain ? ruledBy : null, rates: free, tariff: tariffOn(quote.loads, free) });
  } else if (city) {
    const tolls = cityGateTolls(location);
    if (!tolls) return printedError("gateTolls");
    const charges = cityCharges({ location, loads: quote.loads, prices, tolls });
    Object.assign(quote, { toll: charges.toll, duty: charges.duty, tollCp: charges.toll.units > 0 ? null : 0 });
  } else {
    quote.tollCp = roundHalfEven(parseTollCpPerSt(ch.toll) * capacitySt);
    const printed = parseTariffPct(ch.tariff);
    if (!printed) return printedError("marketCharacteristics");
    const taxable = quote.loads.some((l) => !l.exempt && l.stones > 0 && l.basePriceGp > 0 && printed[tierOf(l)] > 0);
    if (!taxable || !getSetting("marketsRandomTariff")) {
      Object.assign(quote, { rates: printed, tariff: tariffOn(quote.loads, printed) });
    } else {
      const thrown = tariffDice();
      if (!thrown) return printedError("tariffProse");
      const dice = Object.fromEntries(TIERS.map((tier) => [tier, printed[tier] > 0 ? thrown[tier] : null]));
      const at = (end) => Object.fromEntries(TIERS.map((tier) => [tier, dice[tier] ? diceRange(dice[tier])[end] : 0]));
      Object.assign(quote, { dice, range: { minCp: tariffOn(quote.loads, at("min")).totalCp, maxCp: tariffOn(quote.loads, at("max")).totalCp } });
    }
  }
  Hooks.callAll(HOOKS.GATE_QUOTE, quote, { location, trader, separately: Boolean(separately) });
  quote.extra = judgeCharges(quote.extra);
  // The lines and the waiver stay the gate's; only the day's fee is the handler's to change.
  quote.stay = { ...stay, privilege: ruledBy, cpPerDay: Math.max(0, Math.round(Number(quote.stay?.cpPerDay) || 0)) };
  return quote;
}

/** The coppers a quote's stay is charged per day: none where the privilege waives it. */
export const stayCpPerDayOf = (quote) => (quote?.stay && !quote.stay.privilege ? quote.stay.cpPerDay : 0);

/** @type {(slot: string, formula: string) => Promise<number>} a gate's throw where nobody keeps it: `slot` says which of its throws it is */
const throwTotal = async (_slot, formula) => (await new Roll(formula).evaluate()).total;

/**
 * The toll the gate takes on a quote, in coppers: the class's as quoted, or
 * the city's thrown now, one throw of the scaled dice in gp. Nothing is thrown
 * where no unit of stones is owed. `roll` records the throw, null where none was.
 * `thrown` makes the throw, for an entry that keeps it should the gate refuse.
 * @returns {Promise<{tollCp: number, roll: {formula: string, total: number}|null}>}
 */
export async function settleToll(quote, thrown = throwTotal) {
  if (!quote.toll) return { tollCp: quote.tollCp, roll: null };
  if (!quote.toll.formula) return { tollCp: 0, roll: null };
  const total = await thrown("toll", quote.toll.formula);
  return { tollCp: Math.max(0, Math.round(total * 100)), roll: { formula: quote.toll.formula, total } };
}

/**
 * The tariff the gate takes on a quote: its own where the rates are printed,
 * or thrown now — once per tier the quote has dice for and a good to tax —
 * where the Judge randomizes it. A city quote throws its duty's percent once,
 * and only where it has a good to assess, applying it to every line
 * (`dutyOn`), the same rate under both tiers. `rolls` records each throw, made by `thrown`.
 * @returns {Promise<{totalCp: number, lines: object[], rates: {precious: number, common: number}, rolls: {tier: string, formula: string, total: number}[]}>}
 */
export async function settleTariff(quote, thrown = throwTotal) {
  if (quote.toll) {
    const lines = quote.duty?.lines ?? [];
    if (!lines.length) return { totalCp: 0, lines: [], rates: { precious: 0, common: 0 }, rolls: [] };
    const total = await thrown("duty", quote.duty.dice);
    const pct = Math.max(0, total);
    return { ...dutyOn(lines, pct), rates: { precious: pct, common: pct }, rolls: [{ tier: "duty", formula: quote.duty.dice, total }] };
  }
  if (!quote.dice) return { ...quote.tariff, rates: quote.rates, rolls: [] };
  const rates = { precious: 0, common: 0 };
  const rolls = [];
  for (const tier of TIERS) {
    const formula = quote.dice[tier];
    if (!formula || quote.loads.every((l) => !(tierOf(l) === tier && !l.exempt && l.stones > 0))) continue;
    const total = await thrown(tier, formula);
    rates[tier] = total;
    rolls.push({ tier, formula, total });
  }
  return { ...tariffOn(quote.loads, rates), rates, rolls };
}
