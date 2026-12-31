// @ts-check
/**
 * A caravan's trip and the markets at its ends: what is aboard and what the gate
 * looks at are one list, and a day of work left behind is not worked. The world and every figure in it
 * are made up; nothing here is a printed value.
 */
import { setImmediate } from "node:timers/promises";
import { clone, dottedDoc, marchActor, marchWorld, marketSystem, partyFoundry, seatParty } from "./foundry-mock.mjs";
import { same, passed } from "./suite.mjs";

/**
 * @typedef {import("../scripts/markets/engine/trade-routes.mjs").Route} Route
 * @typedef {Record<string, unknown>} Bag
 * @typedef {{value: number, byHand: boolean}} Field
 * @typedef {{ready: boolean, may: boolean, judge: boolean, canSwap: boolean, canSetOut: boolean, unread: boolean, head: {ends: {name: string}[]}, pace: Field, rows: {name: string, pace: Field}[], stage: {press: string}, kinds: {miles: Field, perDay: Field, days: number}[], cannot: boolean, cannotMove: boolean, go: string, left: string, settled: boolean}} Read what the pages answer, each its own part of it
 */

const nothing = () => undefined;
let count = 0;
Object.assign(globalThis, {
  Hooks: { on: nothing, once: nothing, off: nothing, callAll: nothing },
  foundry: partyFoundry({ utils: { randomID: () => `id${++count}`, deepClone: (/** @type {unknown} */ held) => (held === undefined ? held : clone(held)) } }),
  CONFIG: { Actor: { dataModels: {}, documentClass: { prototype: {} } }, Item: { dataModels: {} }, RegionBehavior: { dataModels: {}, typeIcons: {} }, Token: { documentClass: nothing }, time: {} },
});
/** @type {Bag} */
const settings = { formations: {}, travelEncounters: false, advanceWorldTime: false, dawnHour: 6, duskHour: 18, marketParties: [] };
/** @type {Map<string, Bag>} */
const actors = new Map();
marchWorld(/** @type {never} */ ({ settings, actors, users: [{ id: "gm1", isGM: true }, { id: "p1", isGM: false }] }));
/** @type {{content: string}[]} */
const cards = [];
Object.assign(globalThis, {
  ChatMessage: { create: (/** @type {{content: string}} */ card) => Promise.resolve(cards.push(card)), getSpeaker: () => ({}) },
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(actors.get(uuid.slice("Actor.".length)) ?? null),
  fromUuidSync: (/** @type {string} */ uuid) => actors.get(uuid.slice("Actor.".length)) ?? null,
});

const { registerTable } = await import("../scripts/lib/tables.mjs");
const { registerAttachmentIndex } = await import("../scripts/lib/attachment.mjs");
const { tradeRoutes } = await import("../scripts/markets/engine/trade-routes.mjs");
const { addTradeRoute } = await import("../scripts/markets/engine/new-route.mjs");
const { performCaravan } = await import("../scripts/markets/engine/caravan-trips.mjs");
const { enteringLoads, enteringMembers } = await import("../scripts/markets/engine/gate.mjs");
const { registerAutomations } = await import("../scripts/lib/automations.mjs");
const { stayDays, stayStart } = await import("../scripts/markets/rules/stay.mjs");
const { arrivedWith } = await import("../scripts/markets/engine/caravan-trips.mjs");
const { cargoAboard, seizeCargo } = await import("../scripts/markets/engine/carried-cargo.mjs");
const { processVentureActions } = await import("../scripts/markets/engine/ventures.mjs");
const { tripOn, tripPage } = await import("../scripts/markets/apps/trip-pages.mjs");

/* --- the made-up world: two markets, a party of two walkers, its actor, and invented paces --- */
registerAttachmentIndex();
registerTable({ id: "travel", tables: { expedition: { feetPerMilePerDay: 5, dedicatedHours: 8, forcedHours: 12, ancillaryHours: 4 } } }, { source: "world" });

/** @type {(id: string, name: string, marketClass: number) => Bag} */
const market = (id, name, marketClass) => Object.assign(dottedDoc(marchActor(/** @type {never} */ (actors), { id, type: "acks-extras.location", system: marketSystem(marketClass) })), { name, img: "" });
/** @type {(id: string, feet: number, mine?: boolean) => Bag} */
const walker = (id, feet, mine = false) => Object.assign(marchActor(/** @type {never} */ (actors), { id, type: "character", system: { config: { movementAuto: false }, details: { level: 1 }, encumbrance: { value: 0, value6: 0, max: 20 }, movement: { mod: 0, base: feet }, movementacks: { exploration: feet }, hp: { value: 5, max: 5 } } }, /** @type {never} */ ({ permits: (/** @type {{isGM: boolean}} */ user) => user.isGM || mine })), { allApplicableEffects: () => [], effects: [] });

/** A fresh world with one route of 60 miles and the party on it. */
async function fresh() {
  actors.clear();
  cards.length = 0;
  Object.assign(settings, { formations: {}, marketsCaravanDays: true });
  Object.assign(game, { user: { id: "gm1", isGM: true } });
  const [ford, harbor] = [market("ford", "Old Ford", 3), market("harbor", "Harbor", 4)];
  walker("ada", 120, true);
  walker("bo", 90);
  marchActor(/** @type {never} */ (actors), { id: "band", type: "acks-extras.party", system: {} }, { permits: () => false });
  seatParty(settings, "band", /** @type {never[]} */ ([actors.get("ada"), actors.get("bo")]));
  for (const party of Object.values(/** @type {Bag} */ (settings["formations"]))) Object.assign(/** @type {Bag} */ (party), { actorId: "band" });
  await addTradeRoute(/** @type {never} */ (ford), /** @type {never} */ ({ marketUuid: harbor["uuid"], miles: 60, water: false }));
  return { ford, harbor, route: /** @type {Route} */ (tradeRoutes()[0]) };
}
const BAND = "Actor.band";
const JUDGE = { trader: null, judge: true };
/** @type {(route: Route, page: string, seat?: typeof JUDGE) => Read} what a page reads now */
const read = (route, page, seat = JUDGE) => /** @type {Read} */ (/** @type {unknown} */ (tripPage(page, { seat: /** @type {never} */ (seat), route, trip: tripOn(/** @type {never} */ (seat), route, ""), rests: {} })));

/** @type {(id: string, stones: number, ownerUuid?: string) => Bag} */
const load = (id, stones, ownerUuid = "") => {
  const flags = { "acks-extras": { markets: { merchandise: true, category: "salt" }, ...(ownerUuid ? { storage: { ownerUuid } } : {}) } };
  const plain = { _id: id, id, type: "item", name: id, flags, system: { quantity: stones, cost: 1 } };
  return { ...plain, toObject: () => plain, getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => /** @type {Record<string, Bag>} */ (flags)[scope]?.[key] };
};
const carry = (/** @type {string} */ id, /** @type {Bag[]} */ ...loads) => Object.assign(/** @type {Bag} */ (actors.get(id)), { items: Object.assign(loads, { get: (/** @type {string} */ one) => loads.find((row) => row["id"] === one) }) });
const plan = async () => {
  const world = await fresh();
  Object.assign(/** @type {Bag} */ (actors.get("ada")), { hasPlayerOwner: true });
  Object.assign(/** @type {{game: {actors: object}}} */ (/** @type {unknown} */ (globalThis)).game.actors, { filter: (/** @type {(actor: Bag) => boolean} */ keep) => [...actors.values()].filter(keep) });
  await performCaravan({ partyUuid: BAND, act: "plan", routeId: world.route.id });
  return world;
};

/* --- one list of goods aboard and at the gate --- */
{
  const { route, harbor } = await plan();
  carry("ada", load("hers", 5));
  carry("bo", load("his", 7, "Actor.bo"), load("strangers", 9, "Actor.nobody"));
  const aboard = (/** @type {{rows: {uuid: string}[]}} */ (/** @type {unknown} */ (read(route, "load")))).rows.map(({ uuid }) => uuid.split(".").at(-1));
  const members = enteringMembers(/** @type {never} */ (harbor), /** @type {never} */ (actors.get("ada")));
  const gate = /** @type {{loads: {key: string}[]}} */ (enteringLoads({ members: /** @type {never} */ (members) })).loads.map(({ key }) => key.split("|").at(-1));
  same("a drover's own goods are aboard and at the gate, a stranger's at neither", [aboard, gate], [["hers", "his"], ["hers", "his"]]);
  settings["marketParties"] = [{ id: "others", name: "Others", memberUuids: ["Actor.bo"] }];
  const entering = /** @type {{uuid: string}[]} */ (/** @type {unknown} */ (enteringMembers(/** @type {never} */ (harbor), /** @type {never} */ (actors.get("ada")))));
  same("one of another covenant goes through the gate on their own", entering.map(({ uuid }) => uuid), ["Actor.ada"]);
  settings["marketParties"] = [];
}

/* --- a day of work left behind --- */
{
  const { ford } = await plan();
  walker("cy", 90, true);
  const at = /** @type {{game: {time: {worldTime: number}}}} */ (/** @type {unknown} */ (globalThis)).game.time.worldTime;
  const day = (/** @type {string} */ who) => ({ id: who, kind: "rumors", category: "", partyId: "default", entrantUuid: "", actorUuid: `Actor.${who}`, status: "pending", postedTime: at, resolveTime: at });
  const goods = /** @type {Bag} */ (/** @type {{system: {market: Bag}}} */ (/** @type {unknown} */ (ford)).system.market["goods"]);
  const told = async () => {
    Object.assign(goods, { actions: [day("ada"), day("cy")], ventures: [], solicitations: [], merchPrices: [] });
    cards.length = 0;
    await processVentureActions(/** @type {never} */ (ford), [], at);
    return cards.map(({ content }) => content.includes("failed.left"));
  };
  same("before it sets out nobody has left", await told(), [false, false]);
  await performCaravan({ partyUuid: BAND, act: "setOut" });
  same("who is on the road worked no day; who stayed did", await told(), [true, false]);
}

/* --- setting out leaves the market for those who go --- */
/** @type {(who: string, extra?: Bag) => Bag} */
const visit = (who, extra = {}) => ({ partyId: "default", entrantUuid: "", monthStartTime: monthStart(), entered: true, enteredTime: 0, stayFromTime: null, stayAt: "berth", stayCpPerDay: 0, staySettled: false, payerUuid: `Actor.${who}`, vehicleUuids: [], ...extra });
const { marketMonthStart: monthStart } = await import("../scripts/markets/engine/trade.mjs");
/** @type {(ford: Bag, who: string[]) => Bag} the market's book with one visit and a day queued by each */
const entered = (ford, who) => {
  const goods = /** @type {Bag} */ (/** @type {{system: {market: Bag}}} */ (/** @type {unknown} */ (ford)).system.market["goods"]);
  const at = /** @type {{game: {time: {worldTime: number}}}} */ (/** @type {unknown} */ (globalThis)).game.time.worldTime;
  return Object.assign(goods, { ventures: [visit("ada")], solicitations: [], merchPrices: [], actions: who.map((id) => ({ id, kind: "solicit", category: "salt", partyId: "default", entrantUuid: "", actorUuid: `Actor.${id}`, status: "pending", postedTime: at, resolveTime: at + 1e9 })) });
};
const bookOf = (/** @type {Bag} */ place) => /** @type {{system: {market: {goods: Bag}}}} */ (/** @type {unknown} */ (place)).system.market.goods;
/** @type {(goods: Bag) => unknown} */
const standing = (goods) => [/** @type {Bag[]} */ (goods["ventures"]).map((row) => [row["entered"], row["payerUuid"]]), /** @type {Bag[]} */ (goods["actions"]).map((row) => row["status"])];
{
  const { ford } = await plan();
  Object.assign(settings, { marketsLeaveOnSetOut: true });
  entered(ford, ["ada"]);
  cards.length = 0;
  const answer = await performCaravan({ partyUuid: BAND, act: "setOut" });
  same("setting out ends the visit nobody stays for, its queued day withdrawn, on one card", [answer, standing(bookOf(ford)), cards.length], [{ ok: true }, [[[false, "Actor.ada"]], ["cancelled"]], 1]);
}
{
  const { ford } = await plan();
  Object.assign(walker("cy", 90, true), { hasPlayerOwner: true });
  entered(ford, ["ada", "cy"]);
  await performCaravan({ partyUuid: BAND, act: "setOut" });
  same("a visit somebody stays for goes on, theirs to pay, their day still waiting", standing(bookOf(ford)), [[[true, "Actor.cy"]], ["cancelled", "pending"]]);
}
{
  const { ford } = await plan();
  Object.assign(walker("cy", 90, true), { hasPlayerOwner: true });
  const goods = entered(ford, []);
  const time = /** @type {{game: {time: {worldTime: number}}}} */ (/** @type {unknown} */ (globalThis)).game.time;
  const day = 86_400;
  goods["ventures"] = [visit("ada", { enteredTime: time.worldTime, stayCpPerDay: 200 })];
  time.worldTime += 2 * day;
  const coin = { id: "gold", _id: "gold", type: "money", name: "Gold", flags: {}, system: { coppervalue: 100, quantity: 6 }, getFlag: nothing };
  carry("ada", { ...coin, toObject: () => coin });
  /** @type {{gp: number, from: Bag}[]} */
  const paid = [];
  Object.assign(/** @type {{acksExtras: object}} */ (/** @type {unknown} */ (globalThis)).acksExtras, { lib: { money: { transferCoin: (/** @type {{gp: number, from: Bag}} */ ask) => Promise.resolve({ ok: paid.push(ask) > 0 }) } } });
  await performCaravan({ partyUuid: BAND, act: "setOut" });
  const [row] = /** @type {{stayFromTime: number, staySettled: boolean, enteredTime: number}[]} */ (bookOf(ford)["ventures"]);
  const [today, next] = [Math.floor(time.worldTime / day), Math.floor(stayStart(/** @type {never} */ (row)) / day)];
  same("three days are paid by the one who goes, and the next is the stayer's first", [paid.map(({ gp, from }) => [gp, from["uuid"]]), row?.staySettled, stayDays(next, today), stayDays(next, today + 1)], [[[6, "Actor.ada"]], false, 0, 1]);
  time.worldTime -= 2 * day;
}
{
  const { ford } = await plan();
  entered(ford, ["ada"]);
  await performCaravan({ partyUuid: BAND, act: "setOut", leave: [{ key: "default|", goes: false, stayGp: null }] });
  same("the Judge's board keeps a visit standing", standing(bookOf(ford)), [[[true, "Actor.ada"]], ["pending"]]);
}
{
  const { ford } = await plan();
  Object.assign(settings, { marketsLeaveOnSetOut: false, automateSmuggling: true });
  Object.assign(/** @type {{game: {settings: object}}} */ (/** @type {unknown} */ (globalThis)).game.settings, { register: nothing });
  registerAutomations();
  entered(ford, ["ada"]);
  await performCaravan({ partyUuid: BAND, act: "setOut" });
  same("with the switch off setting out touches no visit", standing(bookOf(ford)), [[[true, "Actor.ada"]], ["pending"]]);
}

{
  Object.assign(settings, { marketsLeaveOnSetOut: true });
  const { ford } = await plan();
  const time = /** @type {{game: {time: {worldTime: number}}}} */ (/** @type {unknown} */ (globalThis)).game.time;
  const own = (/** @type {string} */ who, /** @type {number} */ cp) => visit(who, { entrantUuid: `Actor.${who}`, enteredTime: time.worldTime, stayCpPerDay: cp });
  Object.assign(actors.get("bo") ?? {}, { hasPlayerOwner: true });
  entered(ford, [])["ventures"] = [own("ada", 0), own("bo", 200)];
  const answer = /** @type {Bag} */ (await performCaravan({ partyUuid: BAND, act: "setOut" }));
  const trip = /** @type {{getFlag: (scope: string, key: string) => {stage: string}}} */ (/** @type {unknown} */ (actors.get("band"))).getFlag("acks-extras", "caravanTrip");
  same("one short purse keeps everybody in, and nobody has paid", [answer["error"], standing(bookOf(ford)), trip.stage], ["stayShort", [[[true, "Actor.ada"], [true, "Actor.bo"]], []], "planning"]);
}

/* --- the caravan at the far gate, and cargo it carries for others --- */
{
  const { ford, harbor } = await plan();
  const ada = /** @type {never} */ (actors.get("ada"));
  same("a caravan on the road has come nowhere", arrivedWith(ada, /** @type {never} */ (harbor)), null);
  await performCaravan({ partyUuid: BAND, act: "change", change: { stage: "arrived" } });
  same("one that arrived is at its last market alone", [arrivedWith(ada, /** @type {never} */ (harbor))?.people.map(({ uuid }) => uuid), arrivedWith(ada, /** @type {never} */ (ford))], [["Actor.ada", "Actor.bo"], null]);

  const flags = { "acks-extras": { markets: { tripId: "t1" } } };
  const plain = { _id: "crate", id: "crate", type: "item", name: "crate", flags, system: { quantity: 1, weight6: 72, cost: 0 } };
  carry("ada", { ...plain, toObject: () => plain, getFlag: () => undefined }, load("hers", 5));
  const goods = /** @type {Bag} */ (/** @type {{system: {market: Bag}}} */ (/** @type {unknown} */ (ford)).system.market["goods"]);
  goods["trips"] = [{ id: "t1", status: "open", offers: [{ id: "o1", kind: "shippers", state: "taken", taken: 12, feeCp: 900, paidCp: 450 }] }];
  const members = /** @type {never} */ (enteringMembers(/** @type {never} */ (harbor), ada));
  const rows = (/** @type {string[]} */ smuggled) => {
    const { loads, smuggled: hid } = /** @type {Record<string, {kind: string, stones: number, exempt: boolean}[]>} */ (/** @type {unknown} */ (enteringLoads({ members, smuggled })));
    return [loads, hid].map((list) => (list ?? []).map(({ kind, stones, exempt }) => [kind, stones, exempt]));
  };
  same("cargo for others is weighed at the gate and owes no tariff", rows([]), [[["load", 5, false], ["cargo", 12, true]], []]);
  same("it can be brought past unseen", rows(["Actor.ada|crate"]), [[["load", 5, false]], [["cargo", 12, true]]]);
  same("a pack with no trip behind it is nobody's cargo", (goods["trips"] = [], cargoAboard(members, [])), []);
  goods["trips"] = [{ id: "t1", status: "open", offers: [{ id: "o1", kind: "shippers", state: "taken", taken: 12, feeCp: 900, paidCp: 450 }] }];
  /** @type {string[]} */
  const gone = [];
  Object.assign(/** @type {Bag} */ (actors.get("ada")), { deleteEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {string[]} */ ids) => Promise.resolve(gone.push(...ids)) });
  await seizeCargo({ holdUuid: "Actor.ada", itemId: "crate", count: 12 });
  const offerNow = () => /** @type {{offers: Bag[]}[]} */ (bookOf(ford)["trips"])[0]?.offers[0];
  // The fee's market writes in a turn of its own, after the seizure's.
  for (let turns = 0; turns < 50 && offerNow()?.["taken"] !== 0; turns += 1) await setImmediate();
  const offer = offerNow();
  same("seized, it leaves the pack and only what was paid stays earned", [gone, offer?.["feeCp"], offer?.["paidCp"], offer?.["taken"]], [["crate"], 450, 450, 0]);
}

console.log(`test-trip-gate: OK (${passed} checks)`);
