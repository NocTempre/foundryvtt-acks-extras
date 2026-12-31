// @ts-check
/**
 * A caravan's trip along a trade route: the record on its party, the ground of
 * its way and the days it takes, a day walked through the journey engine, and
 * what each of the window's four pages reads. The world and every figure in it
 * are made up; nothing here is a printed value.
 */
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
  fromUuidSync: (/** @type {string} */ uuid) => actors.get(uuid.slice("Actor.".length)) ?? null,
});

const { registerTable } = await import("../scripts/lib/tables.mjs");
const { registerAttachmentIndex } = await import("../scripts/lib/attachment.mjs");
const { tradeRoutes } = await import("../scripts/markets/engine/trade-routes.mjs");
const { addTradeRoute } = await import("../scripts/markets/engine/new-route.mjs");
const { performCaravan, tripOf } = await import("../scripts/markets/engine/caravan-trips.mjs");
const { changeDay, moveByHand, nextDay } = await import("../scripts/markets/engine/caravan-day.mjs");
const { setDayKind } = await import("../scripts/formation/travel.mjs");
const { tripOn, tripPage, tripLayer } = await import("../scripts/markets/apps/trip-pages.mjs");
const { tripWriters } = await import("../scripts/markets/apps/trip-acts.mjs");
const { dayAhead, daysAhead, editedStretches, kindsOf, stretchesOf, wayDays } = await import("../scripts/markets/rules/caravan-trip.mjs");

/* --- the arithmetic, over bare figures --- */
{
  const [open, wood] = [{ ground: "plains", road: "none" }, { ground: "forest", road: "none" }];
  const read = stretchesOf([open, open, wood, open], 40);
  same("a way is cut where its ground changes, its miles kept", read.map(({ key, miles }) => [key, miles]), [["plains none", 20], ["forest none", 10], ["plains none", 10]]);
  same("each kind once, with all its miles", kindsOf(read).map(({ key, miles }) => [key, miles]), [["plains none", 30], ["forest none", 10]]);
  same("a kind's typed miles are shared out as they lay", editedStretches(read, [{ key: "plains none", miles: 60 }]).map(({ miles }) => miles), [40, 10, 20]);
  const paced = read.map((stretch) => ({ ...stretch, perDay: stretch.ground === "forest" ? 5 : 20 }));
  same("a day ends where its time is spent", dayAhead(paced, { done: 0, share: 1.5 }).miles, 22.5);
  same("each day's end, the last at the market", daysAhead(paced, { done: 0 }), [20, 25, 30, 40]);
  same("the days are what each ground takes", wayDays(paced), 3.5);
  same("ground nobody has a pace for has no days", [wayDays([{ ...open, key: "x", miles: 5, perDay: null }]), daysAhead([{ ...open, key: "x", miles: 5, perDay: null }], { done: 0 })], [null, []]);
}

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
const TRIP_PREFIX = "ACKS-MARKETS.trip";
const JUDGE = { trader: null, judge: true };
const held = () => tripOf(/** @type {never} */ (actors.get("band")));
/** @type {(route: Route, page: string, seat?: typeof JUDGE) => Read} what a page reads now */
const read = (route, page, seat = JUDGE) => /** @type {Read} */ (/** @type {unknown} */ (tripPage(page, { seat: /** @type {never} */ (seat), route, trip: tripOn(/** @type {never} */ (seat), route, ""), rests: {} })));

/* --- planning --- */
{
  const { route, harbor } = await fresh();
  same("before a party is dropped the page asks for one", [read(route, "caravan").ready, tripOn(/** @type {never} */ (JUDGE), route, "")], [false, null]);
  same("a party put on the route plans its trip", [await performCaravan({ partyUuid: BAND, act: "plan", routeId: route.id }), held()?.stage], [{ ok: true }, "planning"]);
  const page = read(route, "caravan");
  same("each walker with the miles a day they make", page.rows.map((row) => [row.name, row.pace.value]), [["ada", 24], ["bo", 18]]);
  same("the caravan is as fast as its slowest", [page.pace.value, page.canSetOut], [18, true]);
  await performCaravan({ partyUuid: BAND, act: "change", change: { mover: { uuid: "Actor.bo", miles: 30 } } });
  same("a typed pace counts, marked as typed", [read(route, "caravan").rows[1]?.pace, read(route, "caravan").pace.value], [{ value: 30, byHand: true }, 24]);
  // A browser's write takes a while to land, and the next figure is typed meanwhile.
  const band = /** @type {{setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>}} */ (/** @type {unknown} */ (actors.get("band")));
  const { setFlag } = band;
  band.setFlag = async (...said) => {
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
    return setFlag(...said);
  };
  const typing = [{ kind: { key: "a", perDay: 18 } }, { kind: { key: "b", perDay: 8 } }, { mover: { uuid: "Actor.ada", miles: 26 } }];
  await Promise.all(typing.map((change) => performCaravan({ partyUuid: BAND, act: "change", change })));
  same("figures typed in one breath all stay", [held()?.kinds.map(({ key, perDay }) => [key, perDay]), held()?.paces.map(({ miles }) => miles)], [[["a", 18], ["b", 8]], [30, 26]]);
  await performCaravan({ partyUuid: BAND, act: "change", change: { kind: { key: "a", perDay: null } } });
  await performCaravan({ partyUuid: BAND, act: "change", change: { kind: { key: "b", perDay: null } } });
  await performCaravan({ partyUuid: BAND, act: "change", change: { mover: { uuid: "Actor.ada", miles: null } } });
  band.setFlag = setFlag;
  await performCaravan({ partyUuid: BAND, act: "change", change: { from: /** @type {string} */ (harbor["uuid"]) } });
  same("the ends swap", read(route, "caravan").head.ends.map(({ name }) => name), ["Harbor", "Old Ford"]);
  same("the open ground read where no map says", read(route, "journey").kinds.map((kind) => [kind.miles.value, kind.perDay.value, kind.days]), [[60, 24, 2.5]]);
}

/* --- the road --- */
{
  const { route } = await fresh();
  await performCaravan({ partyUuid: BAND, act: "plan", routeId: route.id });
  same("nobody walks a trip that has not set out", read(route, "journey").cannot, true);
  await performCaravan({ partyUuid: BAND, act: "setOut" });
  same("under way it can", [read(route, "journey").cannot, held()?.stage], [false, "underway"]);
  await nextDay(BAND);
  same("a day's miles are logged and the next day waits", [held()?.days.map(({ miles }) => miles), read(route, "journey").go, cards.length > 0], [[18], `${TRIP_PREFIX}.nextDay {}`, true]);
  await nextDay(BAND, { miles: 30 });
  same("miles typed for a day are what it makes", held()?.days.map(({ miles }) => miles), [18, 30]);
  same("the day's ends ahead stop short of the market", tripLayer(route, tripOn(/** @type {never} */ (JUDGE), route, "")).caravans.length, 0);
  await changeDay(BAND, { at: 0, miles: 20 });
  same("a logged day can be corrected", read(route, "journey").left, `${TRIP_PREFIX}.milesLeft {"miles":10}`);
  await nextDay(BAND);
  same("the last day arrives with what was left", [held()?.stage, held()?.days.at(-1)?.miles], ["arrived", 10]);
  same("nothing is owed, so it is settled", [read(route, "log").settled, read(route, "log").cannot], [true, true]);
  await moveByHand(BAND, 5);
  same("moved back by hand it is on the road again", [held()?.stage, held()?.days.map(({ miles }) => miles), read(route, "journey").left], ["underway", [5, 0, 0], `${TRIP_PREFIX}.milesLeft {"miles":55}`]);
}

/* --- how a day is spent --- */
{
  const { route } = await fresh();
  await performCaravan({ partyUuid: BAND, act: "plan", routeId: route.id });
  await performCaravan({ partyUuid: BAND, act: "setOut" });
  await setDayKind("band", "forced", { override: true });
  await nextDay(BAND);
  same("a forced march goes further by its longer day", held()?.days.map(({ miles }) => miles), [27]);
  await setDayKind("band", "camp");
  await nextDay(BAND);
  same("a day in camp passes and goes nowhere", held()?.days.map(({ miles }) => miles), [27, 0]);
  await performCaravan({ partyUuid: BAND, act: "change", change: { from: "Actor.harbor" } });
  same("a trip turned round goes back the miles it came, its days kept", [held()?.stage, held()?.days.length, read(route, "journey").left], ["underway", 2, `${TRIP_PREFIX}.milesLeft {"miles":27}`]);
}

/* --- a load's stone typed on the Load page --- */
{
  const { route } = await fresh();
  await performCaravan({ partyUuid: BAND, act: "plan", routeId: route.id });
  /** @type {object[]} */
  const wrote = [];
  const load = (/** @type {object} */ flags) => ({ flags, update: (/** @type {object} */ changes) => Promise.resolve(wrote.push(changes)) });
  Object.assign(/** @type {Bag} */ (actors.get("ada")), { items: new Map([["own", load({ "acks-extras": { markets: { merchandise: true } } })], ["paid", load({})]]) });
  const trip = /** @type {never} */ (tripOn(/** @type {never} */ (JUDGE), route, ""));
  for (const id of ["own", "paid"]) await tripWriters(trip, { raw: "12", key: `Actor.ada|${id}` })["aboard"]?.();
  same("a trade good by its count, one for each stone, and a load for others by its weight", wrote, [{ "system.quantity": 12 }, { "system.weight6": 72 }]);
}

console.log(`test-caravan-trip: OK (${passed} checks)`);
