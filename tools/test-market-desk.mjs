// @ts-check
/**
 * A place's Goods page and the gate's smuggling card: what a day of asking opens and who is told, why a button is
 * grey, the market a report says wants a good more, a day that came to nothing, and the throw for smuggled goods with
 * the goods of one caught. Every figure and table below is invented.
 *
 * Run: node tools/test-market-desk.mjs
 */
import assert from "node:assert";
import { queue, runQueued } from "./suite.mjs";
import { CALENDAR, DAY } from "./time-unit-fixture.mjs";
import { marketFoundry, stage, statedTables } from "./foundry-mock.mjs";

const mock = marketFoundry();
Object.assign(mock.utils, { escapeHTML: String, randomID: () => "id" });
Object.assign(globalThis, { foundry: mock, CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } } });
/** @typedef {{content: string, flags?: Record<string, Record<string, unknown>>}} Card  a chat message's data, as posted */
const cards = /** @type {Card[]} */ ([]);
const good = (/** @type {string} */ key, more = {}) => ({ type: "acks-extras.merchandise", name: key, uuid: `Item.${key}`, system: { key, pricePerStoneGp: 1, priceStepGp: 0.1, dailyStones: [9, 9, 5, 4, 3, 2], scarceIn: [], ...more } });
const everywhere = [true, true, true, true, true, true];
const settings = /** @type {{get: (id: string, key: string) => unknown, register?: () => void}} */ ({ get: () => null });
const user = { isGM: false, id: "seat" };
stage({ game: {
  time: { calendar: CALENDAR, worldTime: 3 * DAY },
  settings,
  i18n: { localize: (/** @type {string} */ k) => k, format: (/** @type {string} */ k, data = {}) => `${k}${Object.values(data).map((v) => ` ${v}`).join("")}`, has: () => true, lang: "en" },
  users: { filter: () => [], get: () => null, activeGM: { isSelf: true, id: "seat" } },
  user,
  actors: [], items: [good("salt"), good("silk", { scarceIn: everywhere }), good("pots", { scarceIn: [false, false, true, true, true, true] })],
} });
Object.assign(globalThis, { ChatMessage: { create: (/** @type {Card} */ m) => Promise.resolve(cards.push(m)), getSpeaker: () => ({}) } });
const TABLES = /** @type {Record<string, unknown>} */ ({
  "mercantile.scarceDemandProse": { sellFrom: 3, buyTo: 3 },
  "mercantile.impactProse": { impactCap: 9, familyScaledClass: 2, familiesPerImpact: 3 },
  "mercantile.marketCharacteristics": { rows: [{ marketClass: 3, baselineCargo: "10" }] },
  "hijinks.kinds": { rows: [{ id: "smuggling", skill: "sneaking", payGp: 100, aids: "", aidBonus: 2, particular: 7, extraPenalty: 5, againstAc: null }] },
  "hijinks.crimes": { rows: [] },
  "hijinks.figures": { dayPenalty: 3, caughtBy: 6, caughtLow: 1, hotBy: 4, hotLow: 2 },
});
const extras = /** @type {{lib: {tables: ReturnType<typeof statedTables>}, location?: object}} */ ({ lib: { tables: statedTables(TABLES) } });
Object.assign(globalThis, { acksExtras: extras });

const MODULE = "acks-extras";
const person = (/** @type {string} */ id, /** @type {object[]} */ items = []) => ({ id, uuid: `Actor.${id}`, name: id, type: "character", isOwner: true, documentName: "Actor", items, effects: [], system: { details: { level: 1 }, scores: {} }, testUserPermission: () => true, getFlag: () => undefined, flags: {} });
const trader = person("trader");
const asTrader = /** @type {never} */ (trader); // as the module's own signatures take an actor
const places = /** @type {Record<string, object>} */ ({});
const fromUuidSync = (/** @type {string} */ uuid) => places[uuid] ?? (uuid === trader.uuid ? trader : null);
Object.assign(globalThis, { fromUuid: (/** @type {string} */ uuid) => Promise.resolve(fromUuidSync(uuid)), fromUuidSync });

const { goodsContext } = await import("../scripts/markets/apps/goods-desk.mjs");
const { wantedElsewhere } = await import("../scripts/markets/engine/party-reports.mjs");
const { processVentureActions } = await import("../scripts/markets/engine/ventures.mjs");
const { TRADE_HOUSE_SETTING } = await import("../scripts/markets/constants.mjs");
const { marketMonthStart } = await import("../scripts/markets/engine/trade.mjs");

const venture = (more = {}) => ({ partyId: "default", entrantUuid: "", monthStartTime: marketMonthStart(), entered: true, enteredTime: 0, impact: 2, rawImpact: 2, impactCap: 9, effectiveClass: 3, networkMode: "auto", stayCpPerDay: 0, vehicleUuids: [], handled: [], ...more });
const placeOf = (goods = {}) => {
  const own = { uuid: "Actor.place", name: "Place", type: `${MODULE}.location`, documentName: "Actor", items: [], getFlag: () => undefined, testUserPermission: () => true, system: { hasMarket: true, marketClass: 3, market: { marketLog: [], goods: { demand: [], demandOverrides: [], demandShifts: [], tradeRoutes: [], solicitations: [], merchPrices: [], haggles: [], actions: [], ventures: [venture()], imports: [], commissions: [], searches: [], warehouses: [], loans: [], ...goods } } }, update: () => Promise.resolve() };
  places[own.uuid] = own;
  return own;
};
const LISTED = [{ key: "salt", label: "salt" }, { key: "silk", label: "silk" }, { key: "pots", label: "pots" }];
/** @typedef {{key: string, shut: string, opens: {text: string, judge?: string}, stand: {text: string, tone: string}}} Row  a good's row, as far as it is read here */
/** @typedef {{rows: Row[], picked: {why: Record<"haggle" | "trade" | "solicit", string>, outraged: boolean}}} Desk */
const desk = (/** @type {object} */ goods, { isGM = false, more = {} } = {}) => {
  user.isGM = isGM;
  const place = placeOf(goods);
  const drawn = /** @type {Desk} */ (goodsContext(/** @type {never} */ ({ actor: place }), LISTED, /** @type {never} */ ({ marketUuid: place.uuid, place, goods: place.system.market.goods, key: { partyId: "default", entrantUuid: "" }, monthStart: marketMonthStart(), trader, entered: true, isGM, demandShown: false, holders: [trader], holds: [], demandRows: [], queued: [], outside: false, ...more })));
  return { ...drawn, row: (/** @type {string} */ key) => /** @type {Row} */ (drawn.rows.find((row) => row.key === key)) };
};
const wants = (/** @type {number} */ dm) => ({ demand: [{ category: "silk", modifier: dm }] });
const price = (/** @type {string} */ category) => ({ category, priceCp: 100, monthStartTime: marketMonthStart() });
const opened = (/** @type {string} */ category, /** @type {number} */ stones, way = "") => ({ partyId: "default", entrantUuid: "", category, stones, way, monthStartTime: marketMonthStart() });
const talks = (/** @type {string} */ category, /** @type {string} */ state) => ({ actorUuid: trader.uuid, category, monthStartTime: marketMonthStart(), state, steps: 0, direction: "buy" });

queue("a good opened to buy at an extreme is shut once the demand moves back", () => {
  const shut = [-3, 0].map((dm) => desk({ ...wants(dm), solicitations: [opened("silk", 20, "buy")], merchPrices: [price("silk")] }).row("silk").shut);
  assert.deepStrictEqual(shut, ["sell", "buy sell"]);
});

queue("what a day opens, and who is told", () => {
  assert.strictEqual(desk({}).row("salt").opens.text, "ACKS-MARKETS.goods.opens 10", "the stones a day at this class and impact opens");
  const drawn = /** @type {[string, string, string]} */ ([-3, 0, 3].map((dm) => JSON.stringify(desk(wants(dm)).row("silk"))));
  assert.ok(drawn[0].includes("goods.extremeOnly") && drawn.every((row) => row === drawn[0]), "a player's row of a scarce good is the same at every demand");
  assert.ok(!drawn[0].includes("judgeOpens"), "and holds nothing of the Judge's line");
  const judged = [-3, 0, 3].map((dm) => desk(wants(dm), { isGM: true }).row("silk").opens.judge);
  assert.strictEqual(new Set(judged).size, 3, "the Judge reads the way and the stones");
  assert.strictEqual(judged[1], "ACKS-MARKETS.goods.judgeOpens.nothing");
  assert.strictEqual(desk({ solicitations: [opened("silk", 0)] }).row("silk").stand.text, "ACKS-MARKETS.goods.fruitless");
  assert.strictEqual(desk({ solicitations: [opened("salt", 0)] }).row("salt").stand.text, "ACKS-MARKETS.goods.notAsked", "a common good asked for in vain is no sign of demand");
});

queue("why a button is grey", () => {
  const picked = (/** @type {string} */ state, extra = {}) => desk({ solicitations: [opened("salt", 20)], merchPrices: [price("salt")], haggles: state ? [talks("salt", state)] : [] }, extra).picked;
  assert.deepStrictEqual(picked("").why, { haggle: "", trade: "", solicit: "" });
  const angry = picked("outraged");
  assert.deepStrictEqual(Object.values(angry.why), Array.from({ length: 3 }, () => "ACKS-MARKETS.goods.why.outraged"));
  assert.strictEqual(angry.outraged, true, "with the page beside it");
  assert.strictEqual(picked("grudging").why.haggle, "ACKS-MARKETS.goods.why.answer");
  assert.ok(picked("agreed").why.haggle.includes("haggleClosed"));
  const gone = desk({ haggles: [talks("salt", "outraged")] }).row("salt");
  assert.deepStrictEqual([gone.stand.tone, gone.opens.text], ["neg", ""], "the merchant's refusal stands with nothing open, and no day is offered");
});

queue("the market that wants a good more", async () => {
  const report = (/** @type {string} */ id, /** @type {string} */ market, /** @type {number} */ time, /** @type {{category: string, dm: number}[]} */ beliefs, more = {}) => {
    const system = { marketUuid: market, marketName: market, partyId: "default", assessorUuid: trader.uuid, ownerUuid: trader.uuid, time, outcome: "full", beliefs, ...more };
    return { id, uuid: `Item.${id}`, type: `${MODULE}.marketReport`, name: id, isOwner: true, system, toObject: () => ({ system }), flags: { "acks-extras": { storage: { ownerUuid: system.ownerUuid } }, "acks-lib": { storage: { ownerUuid: system.ownerUuid } } }, testUserPermission: () => true };
  };
  const { plainReport } = await import("../scripts/markets/engine/trade-objects.mjs");
  assert.ok(plainReport(/** @type {never} */ (report("r", "M", 1, []))));
  const house = { uuid: "Actor.house", documentName: "Actor", items: [report("hill", "Hill", 5, [{ category: "salt", dm: 3 }, { category: "silk", dm: 2 }]), report("quay", "Quay", 4, [{ category: "salt", dm: 1 }]), report("here", "Actor.place", 3, [{ category: "salt", dm: 1 }, { category: "silk", dm: 4 }]), report("old", "Hill", 1, [{ category: "salt", dm: 9 }]), report("theirs", "Far", 9, [{ category: "salt", dm: 9 }], { partyId: "other", assessorUuid: "Actor.stranger", ownerUuid: "Actor.stranger" })] };
  places[house.uuid] = house;
  settings.get = (_id, key) => (key === TRADE_HOUSE_SETTING ? house.uuid : null);
  const best = wantedElsewhere(asTrader, "Actor.place");
  assert.deepStrictEqual([best.get("salt")?.market, best.get("salt")?.dm, best.get("salt")?.uuid], ["Hill", 3, "Item.hill"], "the newest word of the market that wants it most, and no other party's");
  assert.strictEqual(best.get("silk"), undefined, "nothing where this market wants it more");
  assert.strictEqual(wantedElsewhere(asTrader, "Actor.place", new Map([["salt", 5]])).get("salt"), undefined, "the figure shown here is the one it must beat");
  assert.strictEqual(wantedElsewhere(asTrader, "Actor.place", new Map()).get("silk")?.market, "Hill", "and an unknown one it always does");
});

queue("a day that came to nothing", async () => {
  cards.length = 0;
  user.isGM = true;
  extras.location = { reach: { depositReach: () => ({ can: true }) } };
  const day = { id: "a", kind: "solicit", category: "salt", partyId: "default", entrantUuid: "", actorUuid: trader.uuid, status: "pending", postedTime: 0, resolveTime: 2 * DAY };
  const place = placeOf({ actions: [day], ventures: [] });
  Object.assign(TABLES, { "mercantile.priceShiftProse": { stepDie: "1d4", stepLess: 1, largeClassEdge: 0, largeClassShift: 0, smallClassEdge: 9, smallClassShift: 0, sowingShift: 0, harvestShift: 0 } });
  const swept = await processVentureActions(/** @type {never} */ (place), [], 3 * DAY);
  assert.ok(swept, "the day is spent");
  assert.strictEqual(cards.length, 1);
  for (const part of ["failed.title", "failed.act.solicit", "failed.left"]) assert.ok(cards[0]?.content.includes(part), `the card says ${part}`);
});

queue("the throw for smuggled goods", async () => {
  await import("../scripts/factions/module.mjs").catch(() => undefined);
  const { smugglingThrow } = await import("../scripts/factions/smuggling-throw.mjs");
  const ways = { left: 0, extra: 0, particular: false };
  const plain = smugglingThrow.rowOf(asTrader, ways);
  assert.strictEqual(plain.target, null, "nobody sneaks without the skill");
  const less = (/** @type {Partial<typeof ways>} */ more) => plain.modifier - smugglingThrow.rowOf(asTrader, { ...ways, ...more }).modifier;
  assert.ok(less({ left: 1 }) > 0 && less({ left: 2 }) === 2 * less({ left: 1 }), "each day of planning left undone counts");
  assert.ok(less({ extra: 1 }) > 0 && less({ particular: true }) > 0, "as do each share over the limit and a chosen kind");
  assert.deepStrictEqual([100, 101, 350].map((gp) => smugglingThrow.sharesOver(asTrader, gp)), [0, 1, 3], "shares past what the level moves");
  const two = { formula: "1d20", total: 2, dice: [{ total: 2, results: [{ result: 2, active: true }] }], terms: [] };
  Object.assign(globalThis, { Roll: function Roll() {
    return { evaluate: () => Promise.resolve(two) };
  } });
  const caught = async (/** @type {boolean} */ hot) => (await smugglingThrow.throwFor(asTrader, { ...ways, hot }, { target: 5, modifier: 0 })).caught;
  assert.deepStrictEqual([await caught(false), await caught(true)], [false, true], "one who never lay low is caught more easily");
});

queue("the gate's card, its throw and the goods of one caught", async () => {
  const services = await import("../scripts/lib/services.mjs");
  const { registerAutomations } = await import("../scripts/lib/automations.mjs");
  const { postSmuggling } = await import("../scripts/markets/engine/smuggling-card.mjs");
  const { installSmuggling } = await import("../scripts/markets/engine/smuggling.mjs");
  /** @typedef {(message: Card, root: object) => unknown} Render */
  const hooks = /** @type {{renderChatMessageHTML: Render}} */ ({});
  Object.assign(globalThis, { Hooks: { on: (/** @type {string} */ name, /** @type {Render} */ fn) => Object.assign(hooks, { [name]: fn }), once: () => undefined, callAll: () => undefined } });
  settings.register = () => undefined;
  settings.get = (_id, key) => key === "automateSmuggling";
  registerAutomations();
  installSmuggling();
  let end = { success: false, caught: true };
  const thrownWith = /** @type {unknown[]} */ ([]);
  services.register("smuggling-throw", { ready: () => Promise.resolve(), sharesOver: () => 1, rowOf: () => ({ key: trader.uuid, name: "trader", source: "", modifier: 0, target: 12 }), throwFor: (/** @type {{name: string}} */ actor, /** @type {unknown} */ ways) => {
    thrownWith.push(ways);
    return Promise.resolve({ name: actor.name, detail: "", trace: "", total: 3, target: 12, changed: false, charge: "Contraband", rolls: [], ...end });
  } });
  const load = { id: "bale", name: "salt", type: "item", system: { quantity: 30 }, flags: {}, getFlag: () => undefined };
  const crate = { ...load, id: "crate", name: "lamp", system: { quantity: 5 }, toObject: () => ({ system: { quantity: 5 } }) };
  const items = [load, crate];
  const taken = /** @type {unknown[]} */ ([]);
  const take = (/** @type {string} */ _kind, /** @type {unknown[]} */ rows) => Promise.resolve(taken.push(...rows));
  Object.assign(trader, { items: Object.assign(items, { get: (/** @type {string} */ id) => items.find((row) => row.id === id) }), updateEmbeddedDocuments: take, deleteEmbeddedDocuments: take });
  const market = Object.assign(placeOf(), { isOwner: true });
  /** Draw a posted card on this seat and answer its presses. */
  const drawnOn = (/** @type {Card} */ message) => {
    const presses = /** @type {Map<string, (event: object) => unknown>} */ (new Map());
    const button = (/** @type {string} */ action) => ({ dataset: {}, addEventListener: (/** @type {string} */ type, /** @type {(event: object) => unknown} */ fn) => presses.set(`${action} ${type}`, fn), closest: () => ({ remove: () => presses.delete(`${action} click`) }), remove: () => undefined });
    const actions = [...message.content.matchAll(/data-action="(?<action>smuggle\w+)"/gu)].map((found) => found.groups?.["action"] ?? "");
    const all = (/** @type {string} */ selector) => actions.filter((action) => selector.includes(action)).map((action) => button(action));
    const root = { nodeType: 1, querySelectorAll: all, querySelector: (/** @type {string} */ selector) => all(selector)[0] ?? null };
    hooks.renderChatMessageHTML(message, root);
    return (/** @type {string} */ action, type = "click") => presses.get(`${action} ${type}`)?.({ type, preventDefault: () => undefined, stopPropagation: () => undefined });
  };
  const messageOf = (/** @type {Card} */ data) => Object.assign(data, { getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => data.flags?.[scope]?.[key], update: (/** @type {Card} */ more) => Promise.resolve(Object.assign(data, { content: more.content, flags: more.flags })) });
  const smuggled = [{ key: `${trader.uuid}|crate`, kind: "item", category: "", label: "lamp", stones: 2, basePriceGp: 60 }];
  const attempt = async (gate = { sneaked: false, smuggled }) => {
    cards.length = 0;
    await postSmuggling(/** @type {never} */ (market), asTrader, gate);
    return messageOf(/** @type {Card} */ (cards[0]));
  };
  user.isGM = true;
  let card = await attempt();
  await drawnOn(card)("smuggleThrow");
  assert.strictEqual(cards.length, 2, "a click throws and says how it ended");
  assert.deepStrictEqual(thrownWith, [{ left: 0, extra: 1, particular: false }], "with the shares over the limit counted");
  await drawnOn(card)("smuggleThrow");
  assert.strictEqual(cards.length, 2, "a second click throws nothing");
  const caught = messageOf(/** @type {Card} */ (cards[1]));
  assert.deepStrictEqual(taken, [], "nothing leaves the trader until the Judge presses");
  user.isGM = false;
  await drawnOn(caught)("smuggleTake");
  assert.deepStrictEqual(taken, [], "and no player's press takes it");
  user.isGM = true;
  await drawnOn(caught)("smuggleTake");
  assert.strictEqual(taken.length, 1, "the Judge's takes the pieces brought");
  assert.ok(JSON.stringify(taken[0]).includes("3"), "and leaves the rest");
  await drawnOn(caught)("smuggleTake");
  assert.strictEqual(taken.length, 1, "once");
  end = { success: false, caught: false };
  card = await attempt();
  await drawnOn(card)("smuggleThrow");
  assert.ok(cards[1]?.content.includes("line.stuck") && !cards[1].content.includes("smuggleTake"), "goods not moved are only said to be");
  assert.ok(!(await attempt({ sneaked: true, smuggled: [] })).content.includes("smuggleThrow"), "somebody with no goods has nothing to throw for");
  settings.get = () => false;
  assert.ok(!(await attempt()).content.includes("smuggleThrow"), "and with the automation off the card only tells");
});

queue("whose Bargaining is in a price", async () => {
  const { bargainAt, serviceGp, settleBargain } = await import("../scripts/markets/engine/bargain.mjs");
  const { workedPrice, followTerms, termsTyped } = await import("../scripts/markets/apps/terms-fields.mjs");
  const { buyQuote, salePlan } = await import("../scripts/markets/engine/trade.mjs");
  const { hirePrice } = await import("../scripts/markets/engine/spell-services.mjs");
  const on = { marketsMagicBargaining: true, marketsServiceBargaining: true };
  settings.get = (_id, key) => /** @type {Record<string, boolean>} */ (on)[key] ?? null;
  Object.assign(TABLES, { "availability.bargainingProse": { buyPct: 20, sellPct: 30, rankBonus: 1 }, "magicItems.priceProse": { selfMadeTimes: 3, buyPct: 200 } });
  const skilled = (/** @type {string} */ name) => person("haggler", [{ type: "ability", name, system: {}, flags: {}, getFlag: () => undefined }]);
  const haggler = skilled("Bargaining");
  const asHaggler = /** @type {never} */ (haggler);
  for (const name of ["Expert Bargaining", "Expert Bargainer"]) assert.strictEqual(bargainAt({ actor: /** @type {never} */ (skilled(name)), kind: "goods" }).partyRanks, 1, name);
  const pinch = { name: "Pinch", type: "item", system: { cost: 0.01 }, flags: {} };
  const buys = (/** @type {null} */ bargain) => buyQuote({ itemData: pinch, costGp: 0.01, magic: false, magicBaseGp: /** @type {never} */ (null), goods: {}, bargain });
  const trade = { trader: asHaggler, kind: /** @type {const} */ ("goods"), priceAt: /** @type {never} */ (buys) };
  assert.ok(workedPrice(trade, 100, 0).line.startsWith("ACKS-MARKETS.terms.line 0.01 0.8 "), "a swing under a copper each is kept on the whole");
  assert.ok(workedPrice(trade, 1, 0).line.includes("withTrader haggler"));
  assert.ok(workedPrice({ ...trade, trader: asTrader }, 1, 2).line.includes("withMerchant"));
  assert.strictEqual(workedPrice(trade, 100, 1).line, "ACKS-MARKETS.terms.lineOpposed 0.01 0.8 1.2", "both bargain: between which sums the throw decides");
  assert.ok(!workedPrice({ ...trade, fixed: true }, 1, 0).line.includes("with"), "a fence's price takes none");
  const wand = { name: "Wand", type: "item", system: { cost: 10 }, flags: { [MODULE]: { markets: { magic: true, identified: "full" } } } };
  assert.strictEqual(/** @type {{unitCp: number}} */ (buyQuote({ itemData: wand, costGp: 10, magic: true, magicBaseGp: 10, goods: {}, bargain: "party" })).unitCp, 1600);
  const soldFor = (/** @type {"party" | null} */ bargain) => salePlan(wand, /** @type {never} */ ({ costGp: 10, bargain })).unitCp;
  assert.deepStrictEqual([soldFor(null), soldFor("party")], [1000, 1300]);
  assert.deepStrictEqual([serviceGp(asHaggler, 10), serviceGp(asHaggler, 10, "sell"), serviceGp(asTrader, 10)], [8, 13, 10]);
  assert.strictEqual(/** @type {{totalGp: number}} */ (hirePrice(/** @type {never} */ ({ level: 1, costGp: 10 }), { times: 1, perpetual: false, buyer: asHaggler })).totalGp, 8);
  on.marketsMagicBargaining = false;
  on.marketsServiceBargaining = false;
  assert.strictEqual(bargainAt({ actor: asHaggler, kind: "magic" }).winner, null, "a switch off leaves magic at its price");
  assert.strictEqual(serviceGp(asHaggler, 10), 10, "and a service at its fee");
  assert.strictEqual(/** @type {{bargain?: string}} */ (await settleBargain({ trader: asHaggler, kind: "goods", merchantRanks: 0, merchantCha: null, payload: {} })).bargain, "party", "goods take it with both off");

  const heard = /** @type {Record<"change" | "input", (event: object) => unknown>} */ ({});
  const input = (/** @type {string} */ name, /** @type {string} */ value) => ({ name, value, matches: (/** @type {string} */ selector) => selector.includes(`"${name}"`) });
  const fields = { unitGp: input("unitGp", ""), qty: input("qty", "100"), merchantRanks: input("merchantRanks", "0") };
  const line = { textContent: "" };
  const root = { querySelector: (/** @type {string} */ selector) => (selector === "[data-trade-line]" ? line : (/** @type {Partial<Record<string, object>>} */ (fields)[/name="(?<field>\w+)"/u.exec(selector)?.groups?.["field"] ?? ""] ?? null)), addEventListener: (/** @type {string} */ type, /** @type {(event: object) => unknown} */ fn) => Object.assign(heard, { [type]: fn }) };
  const terms = { editable: true, unitGp: null, unitTip: "", bargainBy: 0, typed: false };
  let who = trader;
  followTerms(/** @type {never} */ (root), terms, () => /** @type {never} */ ({ trader: who, kind: "goods", priceAt: (/** @type {never} */ bargain) => buyQuote({ itemData: { ...pinch, system: { cost: 1 } }, costGp: 1, magic: false, magicBaseGp: /** @type {never} */ (null), goods: {}, bargain }) }));
  assert.strictEqual(fields.unitGp.value, "1");
  who = haggler;
  heard.change({ target: input("buyerUuid", "") });
  assert.strictEqual(fields.unitGp.value, "0.8", "the price follows the buyer");
  assert.strictEqual((await termsTyped({ unitGp: 0.8 }, terms, asHaggler)).unitGp, null, "and is not sent as a hand's");
  fields.unitGp.value = "3";
  heard.input({ target: fields.unitGp });
  who = trader;
  heard.change({ target: input("buyerUuid", "") });
  assert.deepStrictEqual([fields.unitGp.value, line.textContent], ["3", "ACKS-MARKETS.terms.lineTyped 300"], "a typed price stays");
  assert.strictEqual((await termsTyped({ unitGp: 3 }, terms, asTrader)).unitGp, 3);
  fields.unitGp.value = "";
  heard.change({ target: fields.unitGp });
  assert.strictEqual(fields.unitGp.value, "1", "cleared, it goes back");
});

await runQueued("test-market-desk");
