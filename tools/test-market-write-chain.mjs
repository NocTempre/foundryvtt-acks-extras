/**
 * The one way to write to a market (`lib/market-acts.mjs`): whose computer writes an act, in what order,
 * once, and what is told of one that was refused, lost or stopped part-way; and the goods trade's acts on it.
 * Every figure, name and table below is invented.
 *
 * Run: node tools/test-market-write-chain.mjs
 */
import assert from "node:assert";
import { besideJudge as seatedBeside, echoWords as i18n, marketCalendar as calendar, marketGoods, marketFoundry, pause as sleep, purse, sevens, stage, statedTables, stoodMarket as place } from "./foundry-mock.mjs";
import { testAsync as section } from "./suite.mjs";

/**
 * @typedef {{error?: string, ok?: boolean, thrown?: number}} Answer
 * @typedef {import("./foundry-mock.mjs").StoodMarket} Place
 * @typedef {(place: Place, request: object) => Promise<Answer | undefined>} Press
 * @typedef {{act: string, locationUuid: string, request: {resolutionId: string}}} Sent
 * @typedef {(name: string, data: {payload: Sent}) => Promise<unknown>} Query
 */
Object.assign(globalThis, { foundry: marketFoundry(), CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } } });
/** @type {{user: object, settings?: object, users: {get: (id: string) => object | null, filter: () => object[], activeGM: object | null}}} */
const seats = { user: {}, users: { filter: () => [], get: () => null, activeGM: null } };
const GM = { id: "gm", isGM: true, hasPermission: () => true };
const PLAYER = { id: "player", isGM: false, hasPermission: () => true };
/** @type {{content: string, whisper: string[]}[]} */
const cards = [];
stage({ game: Object.assign(seats, { time: { calendar }, i18n, settings: { get: () => null }, user: GM, actors: [] }) });
// One invented construction rate and one coin transfer, which lands unless a case refuses it.
const coin = { ok: true };
const TABLES = { "construction.wageAndConstructionRates": { rows: [{ worker: "smith", ratePerDay: "5gp", wagePerMonth: "30gp" }] } };
const { buyer, ware } = marketGoods();
/** @type {Map<string, object>} */
const world = new Map([buyer, ware("Rope", 1), ware("Lamp", 2)].map((doc) => [doc.uuid, doc]));
const found = (/** @type {string} */ uuid) => world.get(uuid) ?? null;
Object.assign(globalThis, {
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(found(uuid)), fromUuidSync: found, getDocumentClass: () => ({ canUserCreate: () => false }),
  ChatMessage: { create: (/** @type {typeof cards[0]} */ card) => Promise.resolve(cards.push(card)), getSpeaker: () => ({}) },
  acksExtras: { lib: { tables: statedTables(TABLES), money: { transferCoin: () => Promise.resolve({ ...coin }) } } },
});
const trade = await import("../scripts/markets/engine/trade.mjs");
const imports = await import("../scripts/markets/engine/imports.mjs");
await import("../scripts/markets/engine/class-shifts.mjs");
await import("../scripts/markets/engine/carriage.mjs");
const { defineActs, perform, performHere, refusalOf, writeInTurn } = await import("../scripts/lib/market-acts.mjs");
const { pressMoves } = await import("../scripts/lib/market-queue.mjs");
const { pressOf } = await import("../scripts/markets/engine/market-writes.mjs");
defineActs({ "test.row": { run: ({ save, request }) => save({}, [{ type: "test", note: "", ref: String(request["name"]) }]).then(() => ({ ok: true })) } });
const refs = (/** @type {Place} */ loc) => loc.system.market.marketLog.map((l) => l.ref);

const rope1 = { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1 };
const [search, order] = /** @type {Press[]} */ ([imports.createItemSearch, imports.placeCommission]);
/** The active GM, whose window answers a query with nothing. */
const judge = { id: "judge", active: true, query: /** @type {Query} */ (() => Promise.resolve()) };
const besideJudge = () => seatedBeside(judge, PLAYER);

// ---- postings issued together on one market all land: the second reads what the first wrote ----
await section("a commission, searches, a cancel and a refusal issued together", async () => {
  const loc = place({ goods: { searches: [{ id: "S0", status: "active", buyerUuid: buyer.uuid, itemKey: "old", partyId: "default" }] } });
  const answers = await Promise.all([
    /** @type {Press} */ (imports.cancelItemSearch)(loc, { searchId: "S0" }),
    search(loc, { ...rope1, buyerUuid: "Actor.gone" }),
    search(loc, { ...rope1, resolutionId: "A0000001" }),
    search(loc, { ...rope1, itemName: "Lamp", sourceUuid: "Item.lamp", resolutionId: "B0000001" }),
    order(loc, { ...rope1, worker: "smith", resolutionId: "C0000002" }),
  ]);
  assert.deepStrictEqual(answers.map((a) => a?.error ?? a?.ok), [true, "noBuyer", true, true, true], "a refusal does not stop the next write");
  assert.deepStrictEqual(loc.system.market.goods.searches.map((s) => [s.id, s.status]), [["S0", "cancelled"], ["A0000001", "active"], ["B0000001", "active"]], "the cancel and both postings stand, in the order the writes ran");
  assert.deepStrictEqual(loc.system.market.goods.commissions.map((o) => o.id), ["C0000002"], "the commission stands");
  // The commission loads its set before it takes the lane, so a search, which loads nothing, may take it first.
  assert.deepStrictEqual(refs(loc).toSorted(), ["A0000001", "B0000001", "C0000002"], "and every ledger row");
});

// ---- a purchase and a sale read the log the write before them saved: a resolution already in it is refused ----
for (const [name, write, request] of /** @type {[string, Press, object][]} */ ([["a purchase", trade.purchase, rope1], ["a sale", trade.sell, { sellerUuid: buyer.uuid, itemId: "rope", qty: 1 }]])) {
  await section(`${name} reads the log a write before it saved`, async () => {
    const loc = place();
    const answers = await Promise.all([performHere("test.row", loc, { name }), write(loc, { ...request, resolutionId: name })]);
    assert.deepStrictEqual(answers[1], { error: "duplicate" }, "the row lands first and the trade behind it sees it");
  });
}

// The cap warning belongs to the seat that asked, not to the writer's: the result carries it.
await section("a waived cap is told by the asking seat", async () => {
  /** @type {string[]} */
  const told = [];
  Object.assign(ui.notifications, { warn: (/** @type {string} */ text) => told.push(text) });
  for (const answer of [{ ok: true, capWaived: 4 }, { ok: true }, { error: "noBuyer" }, undefined]) assert.strictEqual(trade.noteCapWaived(answer), answer, "the result passes through unchanged");
  assert.strictEqual(told.length, 1, "one warning, for the result that carried a figure");
});

// ---- the writer: acts of the table, asked for by a player's seat that a Judge's client writes for ----
let held = purse();
let rolls = 0;
/** What fails in the next press: "goods", "receipt" or "late". */
let fails = "";
const row = { type: "test", note: "a test" };
const failing = (/** @type {string} */ what) => (fails === what ? Promise.reject(new Error(`the ${what} fail`)) : Promise.resolve());
defineActs({
  "test.pay": {
    steps: ["coin", "goods"],
    writes: () => Promise.resolve([held]),
    refuses: (_place, /** @type {{much?: number}} */ { much = 1 }) => (much > 5 ? { error: "capExceeded", remaining: 5 } : null),
    run: async ({ request, step, save, dice, keep }) => {
      const much = Number(request["much"] ?? 1);
      const thrown = await dice("price", () => Promise.resolve(++rolls));
      keep({ "system.market.goods.totals": [{ thrown }] });
      if (held.coin < much) return { error: "insufficientGold" };
      if (!(await step("coin", () => held.pay(much), `${much}gp`))) return { error: "insufficientGold" };
      await step("goods", () => failing("goods"));
      await save({}, [row]);
      if (fails === "late") await step("goods", () => failing("late"), "a late one");
      await failing("receipt");
      return { ok: true, thrown };
    },
  },
  // A service that pays by itself, as `lib/money.mjs` does: the payment names the market.
  "test.service": { run: async ({ location, request }) => {
    await pressMoves(location, "coin", "Purse");
    await held.pay(Number(request["much"]));
    await writeInTurn(location, {}, [{ time: 0, ...row }]);
    return { ok: true };
  } },
  "test.given": { yours: (loc) => Promise.resolve([loc]), run: ({ given }) => Promise.resolve({ ok: true, given }) },
  "test.make": { creates: ["Actor"], run: ({ save }) => save({}, [row]).then(() => ({ ok: true })) },
});
/**
 * Seats a player beside a Judge whose client runs what it is asked, and answers as `answers` lets it.
 * @param {(run: () => Promise<unknown>) => Promise<unknown>} [answers]
 */
const seat = (answers = (run) => run(), trace = /** @type {string[]} */ ([])) => {
  const loc = place({ trace });
  world.set(loc.uuid, loc);
  judge.query = async (_name, { payload }) => {
    seats.user = GM; // the Judge's client, for as long as it works on the call
    const answer = await answers(() => performHere(payload.act, loc, { ...payload.request, requestUserId: "player" }));
    seats.user = PLAYER;
    return answer;
  };
  Object.assign(seats, { user: PLAYER, users: besideJudge() });
  [held, rolls, fails, cards.length] = [purse(), 0, "", 0];
  return loc;
};
const typesOf = (/** @type {Place} */ loc) => loc.system.market.marketLog.map(({ type }) => type);
const logOf = (/** @type {Place} */ loc) => loc.system.market.marketLog.length;
const pay = async (/** @type {Place} */ loc, /** @type {object | undefined} */ request = {}) => /** @type {Answer | undefined} */ (await perform("test.pay", loc, request));
await section("a press whose answer is lost is told so, and the next one never does it twice", async () => {
  let lost = true;
  const loc = seat(async (run) => {
    const answer = await run();
    return lost ? undefined : answer;
  });
  assert.deepStrictEqual(await pay(loc), { error: "answerLost" }, "never silence");
  lost = false;
  assert.deepStrictEqual([(await pay(loc, { much: 2 }))?.ok, held.coin, logOf(loc)], [true, 7, 2], "a press for something else is its own");
  assert.deepStrictEqual([await pay(loc), held.coin, logOf(loc)], [{ error: "wentThrough" }, 7, 2], "the same press again is told the lost one was done, and did nothing itself");
  assert.deepStrictEqual([(await pay(loc))?.ok, held.coin, logOf(loc)], [true, 6, 3], "a press after that is a new one");
});
await section("a press lost before it ran is done by the next like it that is not refused, once", async () => {
  let lost = true;
  /** @type {string[]} */
  const keys = [];
  const loc = seat((run) => (lost ? Promise.resolve() : run()));
  const { query } = judge;
  judge.query = (name, data) => {
    keys.push(data.payload.request.resolutionId);
    return query(name, data);
  };
  await pay(loc, { much: 3 });
  lost = false;
  held.coin = 2;
  assert.deepStrictEqual([(await pay(loc, { much: 3 }))?.error, (await pay(loc))?.ok], ["insufficientGold", true], "one refused, and one for something else between");
  held.coin = 10;
  assert.strictEqual((await pay(loc, { much: 3 }))?.ok, true);
  assert.deepStrictEqual([held.coin, logOf(loc), keys.map((key) => key === keys[0])], [7, 2, [true, true, false, true]], "the lost one's key is its own alone");
});
await section("a key in the market's ledger is not written again, whichever client is asked", async () => {
  const loc = seat();
  loc.system.market.marketLog.push({ ...row, ref: "K1" });
  assert.deepStrictEqual([await pay(loc, { resolutionId: "K1" }), held.coin], [{ error: "duplicate" }, 10]);
});
await section("a double press is one, through the services' own entry too, whose rows take the press's key", async () => {
  const loc = seat();
  const press = pressOf("test");
  for (const twice of [() => pay(loc), () => press(loc, "service", { much: 1 })]) await Promise.all([twice(), twice()]);
  assert.deepStrictEqual([held.coin, logOf(loc), refs(loc).filter(Boolean).length], [8, 2, 2]);
});
await section("a refused press keeps its dice", async () => {
  const loc = seat();
  held.coin = 0;
  assert.deepStrictEqual(await pay(loc), { error: "insufficientGold" });
  assert.deepStrictEqual(loc.system.market.goods.totals, [{ thrown: 1 }], "what it found out about the market is saved");
  held.coin = 5;
  assert.strictEqual((await pay(loc, { much: 2 }))?.thrown, 1, "the next press, for another sum, reads the same throw");
  assert.strictEqual((await pay(loc))?.thrown, 2, "and one after a done act throws anew");
});
await section("a write that fails after payment leaves the Judge a note and undoes nothing", async () => {
  const loc = seat();
  fails = "goods";
  assert.deepStrictEqual(await pay(loc, { resolutionId: "K2" }), { error: "halfDone" });
  assert.deepStrictEqual([held.coin, typesOf(loc), cards.length, cards[0]?.whisper], [9, ["cutShort"], 1, ["judge"]], "a ledger row, and a note for the Judges alone");
  assert.match(cards[0]?.content ?? "", /marketActs\.done.*marketActs\.left/su);
  assert.deepStrictEqual(await pay(loc, { resolutionId: "K2" }), { error: "halfDone" }, "the same press again pays nothing");
  fails = "receipt";
  assert.deepStrictEqual(await pay(loc), { error: "receiptFailed" }, "a receipt that fails is no half-done act");
  assert.deepStrictEqual([held.coin, typesOf(loc), cards.length], [8, ["cutShort", "test"], 1]);
  fails = "late";
  assert.deepStrictEqual(await pay(loc), { error: "halfDone" }, "a part that fails after the books are saved is told as well");
  assert.deepStrictEqual([typesOf(loc), cards.length, cards[1]?.content.includes("(a late one)")], [["cutShort", "test", "test", "cutShort"], 2, true]);
});
await section("a Judge's computer that closes between the payment and the books is told of, and no press pays again", async () => {
  for (const [act, amount] of /** @type {const} */ ([["test.pay", 1], ["test.service", 2]])) {
    let closes = true;
    const loc = seat((run) => (closes ? Promise.race([run(), sleep(60)]) : run()));
    loc.uuid = `Actor.${act}`;
    const mine = held;
    const { pay: payOut } = mine;
    // The coin is gone, and nothing after it ever runs on that computer.
    held.pay = (much) => payOut.call(mine, much).then(() => Promise.withResolvers().promise);
    assert.deepStrictEqual([await perform(act, loc, { much: amount }), held.coin, typesOf(loc)], [{ error: "answerLost" }, 10 - amount, ["begun"]], "the ledger says it began before the coin moved");
    closes = false;
    held.pay = payOut;
    const back = place(); // the Judge's next session: the same market, and nothing remembered but what it saved
    back.uuid = `${loc.uuid}.again`;
    back.system.market.marketLog.push(...loc.system.market.marketLog);
    const { ref: key } = /** @type {{ref: string}} */ (loc.system.market.marketLog[0]);
    const again = (/** @type {string} */ resolutionId) => performHere(act, back, { much: amount, resolutionId, requestUserId: "player" });
    const { get } = seats.users;
    seats.users.get = () => ({ active: true });
    await performHere("test.given", back);
    seats.users.get = get;
    assert.deepStrictEqual(typesOf(back), ["begun"], "another Judge's computer leaves it, while the one that began it is connected");
    assert.deepStrictEqual([await again("NEW"), await again(key)], [{ error: "cutShort" }, { error: "cutShort" }], "the player is told once, though their computer forgot the press");
    assert.deepStrictEqual([held.coin, typesOf(back), cards.length, cards[0]?.whisper], [10 - amount, ["cutShort"], 1, ["judge"]], "nothing paid, and the Judges told once");
    assert.match(cards[0]?.content ?? "", /marketActs\.begun.*marketActs\.cutShort/su);
    assert.deepStrictEqual(["error" in await again(`NEXT.${act}`), typesOf(back)], [false, ["cutShort", "test"]], "a new press is done, and leaves no mark");
  }
});
await section("a press refused at the payment leaves no mark on the ledger", async () => {
  const loc = seat();
  held.pay = () => Promise.resolve(false);
  assert.deepStrictEqual([(await pay(loc))?.error, typesOf(loc), cards.length], ["insufficientGold", [], 0]);
});
await section("a rule refuses a press and greys by the same answer; only the Judge's right click passes it, marked by hand", async () => {
  const loc = seat();
  const refusal = { error: "capExceeded", remaining: 5 };
  assert.deepStrictEqual([await pay(loc, { much: 6 }), refusalOf("test.pay", loc, { much: 6 })], [refusal, refusal]);
  assert.deepStrictEqual([await pay(loc, { much: 6, passes: true }), held.coin], [refusal, 10], "a player's request that says it passes is not heeded");
  held = purse("other");
  assert.deepStrictEqual(await pay(loc), { error: "notYours" }, "nor does a player write what they don't own");
  assert.deepStrictEqual(await perform("test.given", loc, { given: { free: 1 } }), { ok: true, given: {} }, "nor says what only the writer's seat may");
  loc.testUserPermission = () => false;
  assert.deepStrictEqual(await perform("test.given", loc), { error: "notYours" }, "nor acts where the asker must own the market");
  [seats.user, seats.users.activeGM] = [GM, GM];
  Object.assign(held, purse(), { testUserPermission: () => true });
  assert.deepStrictEqual([await pay(loc, { much: 6 }), held.coin], [{ ...refusal, passable: true }, 10], "a plain click of the Judge's is refused too, and told how to pass");
  assert.deepStrictEqual([(await pay(loc, { much: 6, passes: true }))?.ok, held.coin], [true, 4]);
  assert.ok(String(loc.system.market.marketLog.at(-1)?.note).includes("byHand"), "the ledger says it was done past a rule");
  await pay(loc, { passes: true });
  assert.ok(!String(loc.system.market.marketLog.at(-1)?.note).includes("byHand"), "a right click that passed no rule leaves no mark");
});

// ---- the goods trade, whose press names no seat of its own ----
const buyRope = /** @type {Press} */ (trade.performPurchase);
/** @type {[string, Press, object][]} */
const TRADES = [
  ["marketsTrade.buy", buyRope, rope1], ["marketsTrade.sell", trade.performSell, { sellerUuid: buyer.uuid, itemId: "rope", qty: 1 }], ["marketsTrade.searchDay", trade.performSearchDay, { actorUuid: buyer.uuid }],
  ["marketsImports.order", imports.performImportOrder, { ...rope1, hub: "local" }], ["marketsImports.commission", imports.performCommission, { ...rope1, worker: "smith" }],
  ["marketsImports.search", imports.performItemSearch, rope1], ["marketsImports.cancelSearch", imports.performSearchCancel, { searchId: "S0" }],
  ["marketsImports.sweep", (loc) => perform("marketsImports.sweep", loc), {}],
];
await section("a trade, an order, a commission and a search are the Judge's client's to write, for the trader's owner alone", async () => {
  const [trace, asked] = [/** @type {string[]} */ ([]), /** @type {unknown[]} */ ([])];
  const loc = seat((run) => run(), trace);
  const { query } = judge;
  judge.query = (name, data) => {
    asked.push([name, data.payload.act, data.payload.locationUuid, trace.length]);
    return query(name, data);
  };
  loc.system.market.goods.searches.push({ id: "S0", status: "active", buyerUuid: buyer.uuid });
  for (const doc of [buyer, loc]) doc.testUserPermission = () => false;
  for (const user of [PLAYER, { ...GM, id: "second" }]) {
    for (const [, press, request] of TRADES) {
      [seats.user, trace.length] = [user, 0];
      assert.deepStrictEqual(await press(loc, request), { error: "notYours" });
    }
  }
  buyer.testUserPermission = () => true;
  assert.deepStrictEqual([asked, loc.updates.length], [[...TRADES, ...TRADES].map(([act]) => ["acks-extras.marketsAct", act, loc.uuid, 0]), 0], "one query each, and nothing read or written before it");
});
await section("scarce goods: the shelf shown is the shelf charged, and a refused buy keeps the throw", async () => {
  const loc = seat();
  Object.assign(TABLES, {
    "availability.marketRulesProse": { marketTotalMultiplier: 2 },
    "availability.equipmentAvailability": { rows: [{ band: "all", minCost: 0, maxCost: 100, byMarketClass: ["9", "9", "50%", "50%", "50%", "50%"] }] },
  });
  /** @type {string[]} */
  const made = [];
  Object.assign(globalThis, { Roll: sevens("7", { made }) });
  const shown = () => /** @type {(at: Place, asked: object) => {status: string, remaining?: number}} */ (trade.availabilityFor)(loc, { itemName: "Rope", costGp: 1, trader: buyer });
  assert.strictEqual(shown().status, "pending");
  coin.ok = false;
  assert.deepStrictEqual([(await buyRope(loc, rope1))?.error, typesOf(loc)], ["insufficientGold", []]);
  const [{ status, remaining }, thrownOnce] = [shown(), made.length];
  assert.deepStrictEqual([status, thrownOnce > 0], ["available", true], "the market is known to have it");
  coin.ok = true;
  Object.assign(buyer, { createEmbeddedDocuments: () => Promise.reject(new Error("the goods fail")) });
  assert.deepStrictEqual([await buyRope(loc, rope1), made.length], [{ error: "halfDone" }, thrownOnce], "paid, not delivered, and nothing thrown anew");
  assert.deepStrictEqual([typesOf(loc), cards.at(-1)?.whisper], [["cutShort"], ["judge"]], "the ledger row and the Judge's note stay");
  assert.match(cards.at(-1)?.content ?? "", /marketActs\.done.*part\.coin.*marketActs\.left[^;]*part\.goods[^;]*; ACKS-LIB\.marketActs\.part\.market/su);
  Object.assign(seats, { settings: { get: (/** @type {string} */ _scope, /** @type {string} */ key) => (key === "marketsEnforceCaps" ? true : null) } });
  assert.deepStrictEqual(await buyRope(loc, { ...rope1, qty: 50 }), { error: "capExceeded", remaining }, "refused by the figure the preview showed");
  const { buyRule } = await import("../scripts/markets/engine/why-not.mjs");
  const greyed = buyRule(loc, { name: "Rope", costGp: 1 })({ buyerUuid: buyer.uuid, qty: 50 });
  assert.deepStrictEqual(greyed, { error: "capExceeded", remaining }, "and its window greys the press by the same");
  const other = seat(); // the Judge's own, at a market with the same shelf
  other.system.market.goods = loc.system.market.goods;
  [seats.user, seats.users.activeGM] = [GM, GM];
  Object.assign(buyer, { createEmbeddedDocuments: () => Promise.resolve([{ id: "new", name: "Rope" }]) });
  const many = { ...rope1, qty: 50 };
  assert.deepStrictEqual(await buyRope(other, many), { ...greyed, passable: true });
  assert.strictEqual((await buyRope(other, { ...many, passes: true }))?.ok, true, "the right click buys them");
  assert.match(cards.at(-1)?.content ?? "", /is-gold.*byHandChip/su, "and the receipt is marked");
  assert.match(String(other.system.market.marketLog.at(-1)?.note), /byHand/u);
  for (const key of Object.keys(TABLES)) if (key.startsWith("availability.")) Reflect.deleteProperty(TABLES, key);
});
await section("with no Judge connected a seat writes only what it owns and may create", async () => {
  const loc = seat();
  seats.users.activeGM = null;
  assert.strictEqual((await pay(loc))?.ok, true, "all of it is this seat's");
  held = purse("other");
  assert.deepStrictEqual([await pay(loc), await perform("test.make", loc)], [undefined, undefined], "the seat is told no Judge is there");
  assert.deepStrictEqual([held.coin, logOf(loc)], [10, 1]);
});

// ---- what comes due, and cargo seized from a trip of another market ----
const { seizeCargo } = await import("../scripts/markets/engine/carried-cargo.mjs");
await section("goods that fail to arrive are told of once, never sent twice, and hold up no other market", async () => {
  const loc = seat();
  [seats.user, seats.users.activeGM] = [GM, GM];
  const sent = /** @type {string[]} */ ([]);
  const pack = (/** @type {string} */ _type, /** @type {{name: string}[]} */ [item]) => Promise.resolve(sent.push(item?.name ?? "")).then(() => sweep(other)).then(() => (sent.length === 1 ? Promise.reject(new Error("the goods fail")) : []));
  Object.assign(buyer, { createEmbeddedDocuments: pack });
  const due = (/** @type {string} */ name) => ({ id: name, buyerUuid: buyer.uuid, itemName: name, sourceUuid: `Item.${name.toLowerCase()}`, qty: 1, status: "ordered", lost: false, arrivalTime: 0 });
  Object.assign(loc.system.market.goods, { imports: [due("Rope"), due("Lamp")] });
  const other = Object.assign(place({ goods: { imports: [{ ...due("Lamp"), lost: true }] } }), { uuid: "Actor.other" });
  const sweep = (at = loc) => /** @type {Press} */ (imports.processImports)(at, {});
  assert.deepStrictEqual(await sweep(), { resolved: 0, error: "halfDone" });
  assert.deepStrictEqual([typesOf(loc), cards.length, cards[1]?.content.includes("(Buyer, 1× Rope)"), typesOf(other)], [["cutShort"], 2, true, ["importLost"]], "the Judges are told what was on its way, and another market swept to its end meanwhile");
  assert.deepStrictEqual([await sweep(), await sweep(), sent], [{ resolved: 1 }, { resolved: 0 }, ["Rope", "Lamp"]], "the rest comes at the next sweep, once");
});
await section("two markets that seize each other's cargo at once do not wait on each other", async () => {
  seats.user = GM;
  const [here, there] = ["a", "b"].map((id) => {
    const offers = [{ id: "o", state: "taken", kind: "cargo", taken: 1, feeCp: 9, paidCp: 4 }];
    const market = Object.assign(place({ goods: { trips: [{ id, status: "open", offers }] } }), { uuid: `Actor.${id}` });
    const load = { id, system: { weight6: 6 }, flags: { "acks-extras": { markets: { tripId: id } } } };
    world.set(`Actor.hold.${id}`, { items: new Map([[id, load]]), deleteEmbeddedDocuments: () => sleep(1) });
    return market;
  });
  Object.assign(seats, { actors: [here, there] });
  defineActs({ "test.seize": { run: ({ request }) => seizeCargo({ holdUuid: `Actor.hold.${String(request["id"])}`, itemId: String(request["id"]), count: 1 }).then(() => ({ ok: true })) } });
  const both = Promise.all([performHere("test.seize", here, { id: "b" }), performHere("test.seize", there, { id: "a" })]);
  assert.notStrictEqual(await Promise.race([both, sleep(200).then(() => "stuck")]), "stuck");
  await sleep(50);
  assert.deepStrictEqual([here, there].map((at) => /** @type {{trips: {offers: {feeCp: number}[]}[]}} */ (/** @type {unknown} */ (at.system.market.goods)).trips[0]?.offers[0]?.feeCp), [4, 4], "and each keeps only the part paid");
});

// ---- ventures: the gate, the load, the leave, the haggle and the magic shelf ----
/** @typedef {(place: Place, request: object, given?: object) => Promise<Answer | undefined>} Venture */
const ventures = /** @type {Record<"performVentureAction" | "performVentureTrade" | "leaveVentureMarket", Venture>} */ (/** @type {unknown} */ (await import("../scripts/markets/engine/ventures.mjs")));
const SALT = { "mercantile.merchandiseTypes": { rows: [{ type: "salt", tier: "common", pricePerStone: 1, priceStep: 0.1, byMarketClass: [9, 9, 9, 9, 9, 9] }] } };
/** A trader who holds two stones of salt, in a market of a city that throws its toll. */
const trading = () => {
  const loc = seat();
  Object.assign(TABLES, SALT, {
    "mercantile.marketCharacteristics": { rows: [{ marketClass: 3, baselineCargo: "10", toll: "1cp", tariff: "0%" }] },
    "mercantile.impactProse": { impactCap: 7, familyScaledClass: 2, familiesPerImpact: 3 },
    "mercantile.priceShiftProse": { stepDie: "1d4", stepLess: 2, largeClassEdge: 1, largeClassShift: 0, smallClassEdge: 6, smallClassShift: 0, sowingShift: 0, harvestShift: 0 },
    "mercantile.cargoHandlingProse": { stonesPerHour: 7, stonesPerGp: 9, outsideTimes: 3 }, "mercantile.priceDriftProse": { hoursPerDay: 5 },
    "mercantile.negotiationProse": { commonCha: 0, commonRanks: 0, preciousCha: 0, preciousRanks: 0, preciousWil: 0, extraRanks: 1, rankStep: 1, priceSteps: 1, extraRankDie: "1d6", bands: [{ min: null, max: 20 }, { min: 21, max: 30 }, { min: 31, max: 40 }, { min: 41, max: 50 }, { min: 51, max: null }] },
  });
  const load = { type: "item", name: "Salt", system: { quantity: 2, cost: 1 }, flags: { "acks-extras": { markets: { merchandise: true, category: "salt" } } } };
  const stack = { id: "salt", ...load, getFlag: () => load.flags["acks-extras"].markets, toObject: () => structuredClone(load) };
  Object.assign(buyer, { items: [stack], updateEmbeddedDocuments: () => Promise.resolve() });
  Object.assign(loc.system.market.goods, { gateToll: "city", haggles: [] });
  Object.assign(loc, { flags: { "acks-extras": { gateTolls: { toll: { dice: "1d6", perStones: 1 }, duty: { dicePercent: "1d8" }, cite: null } } } });
  return loc;
};
const salt = { actorUuid: buyer.uuid, category: "salt", direction: "sell", stones: 2 };
/** @type {(loc: Place) => {merchPrices: {priceCp: number}[], actions: {tollCp: number}[], ventures: {payerUuid: string, vehicleUuids: string[]}[]}} what the market's goods hold, as they stand */
const goodsOf = (loc) => /** @type {never} */ (loc.system.market.goods);
/** @type {(loc: Place) => void} */
const entered = (loc) => {
  const own = { partyId: "default", entrantUuid: "", monthStartTime: 0, enteredTime: 0, category: "salt" };
  Object.assign(loc.system.market.goods, { ventures: [{ ...own, entered: true, handled: [], vehicleUuids: [], payerUuid: buyer.uuid, stayCpPerDay: 100 }], solicitations: [{ ...own, stones: 9 }], merchPrices: [{ category: "salt", monthStartTime: 0, priceCp: 100, detail: "" }] });
};
/** @type {string[]} every formula thrown in the case; each throw comes up one more than the last */
const throws = [];
/** A `Roll` that reads as the dice it names, at its ends too, and scales as Foundry's does. */
const thrower = () => {
  throws.length = 0;
  Object.assign(globalThis, { Roll: function Roll(/** @type {string} */ formula) {
    const [count = 0, faces = 0] = formula.split("d").map(Number);
    return {
      formula, dice: [{ total: 7 }], alter: (/** @type {number} */ times) => ({ formula: `${count * times}d${faces}` }),
      evaluateSync: (/** @type {{minimize?: boolean}} */ { minimize }) => ({ total: minimize ? count : count * faces }),
      evaluate() {
        throws.push(formula);
        return Promise.resolve(Object.assign(this, { total: throws.length, result: String(throws.length) }));
      },
    };
  } });
};
await section("an entry the purse falls short of keeps the toll, the duty and the month's price it threw", async () => {
  const loc = trading();
  thrower();
  coin.ok = false;
  const enter = () => ventures.performVentureAction(loc, { kind: "enter", actorUuid: buyer.uuid });
  assert.deepStrictEqual(await enter(), { error: "insufficientGold" });
  const { merchPrices, actions } = goodsOf(loc);
  assert.deepStrictEqual([throws, merchPrices.length, actions, typesOf(loc)], [["1d4", "2d6", "1d8"], 1, [], []], "the price is the market's now, and nothing else is written");
  coin.ok = true;
  assert.deepStrictEqual([(await enter())?.ok, throws.length, goodsOf(loc).actions[0]?.tollCp], [true, 3, 200], "the same gate asks the same sum");
  loc.system.market.goods.actions = [];
  assert.deepStrictEqual([(await enter())?.ok, throws.length], [true, 5], "and an entry after it throws its own");
});
await section("a trade names its hold, and a sale worth less than the workers says so", async () => {
  const loc = trading();
  entered(loc);
  const cart = { ...buyer, uuid: "Actor.cart", name: "Cart", type: "acks-extras.vehicle", isOwner: false, testUserPermission: () => false };
  world.set(cart.uuid, cart);
  Object.assign(goodsOf(loc).ventures[0] ?? {}, { vehicleUuids: [cart.uuid] });
  const fromCart = () => ventures.performVentureTrade(loc, { ...salt, holdUuid: cart.uuid });
  assert.strictEqual((await fromCart())?.error, "notYourHold", "a hold that is another's is not sold from");
  seats.users.activeGM = null;
  assert.deepStrictEqual([await fromCart(), loc.updates.length], [undefined, 0], "with no Judge, a hold this seat can't write stops the trade before the coin");
  Object.assign(loc, { items: buyer.items.map((stack) => Object.assign(stack, { system: { quantity: 200 } })) });
  Object.assign(goodsOf(loc).merchPrices[0] ?? {}, { priceCp: 1 });
  assert.strictEqual((await ventures.performVentureTrade(loc, { ...salt, holdUuid: loc.uuid }))?.error, "workersCost", "the market can pay; the goods aren't worth the work");
});
await section("some of a visit set out, and it goes on for the rest", async () => {
  const loc = trading();
  entered(loc);
  const parting = { uuids: ["Actor.other"], payerUuid: "Actor.stays", vehicleUuids: [], stayCpPerDay: 40 };
  const asked = seat();
  entered(asked);
  const { performVentureLeave } = await import("../scripts/markets/engine/ventures.mjs");
  await /** @type {Venture} */ (/** @type {unknown} */ (performVentureLeave))(asked, { actorUuid: buyer.uuid, parting });
  assert.strictEqual(goodsOf(asked).ventures[0]?.payerUuid, buyer.uuid, "a player's own words do not say who stays");
  world.set(loc.uuid, loc);
  seats.user = GM;
  seats.users.activeGM = GM;
  const answer = await ventures.leaveVentureMarket(loc, { actorUuid: buyer.uuid }, { parting });
  assert.deepStrictEqual([answer?.ok, goodsOf(loc).ventures[0]?.payerUuid, typesOf(loc)], [true, "Actor.stays", ["ventureLeft"]], "one receipt, the visit goes on under the one who stays");
});
await section("a haggle whose answer is lost is not thrown again", async () => {
  let lost = true;
  const loc = trading();
  entered(loc);
  const { query } = judge;
  judge.query = async (name, data) => {
    const answer = await query(name, data);
    return lost ? undefined : answer;
  };
  thrower();
  const { performHaggle } = await import("../scripts/markets/engine/haggling.mjs");
  const talk = () => /** @type {Venture} */ (/** @type {unknown} */ (performHaggle))(loc, { actorUuid: buyer.uuid, category: "salt" });
  assert.deepStrictEqual(await talk(), { error: "answerLost" });
  const thrown = throws.length;
  lost = false;
  assert.deepStrictEqual([thrown > 0, await talk(), throws.length, typesOf(loc)], [true, { error: "wentThrough" }, thrown, ["ventureHaggled"]]);
  const back = place(); // the Judge's next session, which knows the press by the history alone
  back.uuid = "Actor.place.again";
  back.system.market.marketLog.push(...loc.system.market.marketLog);
  Object.assign(back.system.market.goods, loc.system.market.goods);
  const { ref } = /** @type {{ref: string}} */ (loc.system.market.marketLog[0]);
  assert.deepStrictEqual([await performHere("marketsVenture.haggle", back, { actorUuid: buyer.uuid, category: "salt", resolutionId: ref }), throws.length], [{ error: "duplicate" }, thrown]);
});
await section("a shelf drawn is rolled for nobody: quiet with no Judge, and no player's message goes with it", async () => {
  const { performStockMagic } = await import("../scripts/markets/engine/magic-stock.mjs");
  const draw = () => /** @type {(at: Place) => Promise<Answer | undefined>} */ (/** @type {unknown} */ (performStockMagic))(loc);
  const loc = trading();
  /** @type {string[]} */
  const told = [];
  const tell = (/** @type {string} */ text) => told.push(text);
  Object.assign(globalThis, { ui: { notifications: { warn: tell, info: tell, error: tell } } });
  Object.assign(loc, { isOwner: false });
  seats.users.activeGM = null;
  assert.deepStrictEqual([await draw(), told], [undefined, []], "no Judge: it waits, and nobody is told");
  seats.users.activeGM = judge;
  // A press of the player's that a closed computer cut short: theirs to hear of, not the shelf's.
  loc.system.market.marketLog.push({ ...row, type: "begun", ref: "CUT", id: "gm|player" });
  const drawn = await draw();
  assert.notStrictEqual(drawn?.error, "cutShort");
  assert.deepStrictEqual(await pay(loc), { error: "cutShort" }, "the player's own next press is told");
});
await section("the same press after a lost answer, with other dice thrown on the asking computer, is told the first went through", async () => {
  let lost = true;
  const loc = seat(async (run) => {
    const answer = await run();
    return lost ? undefined : answer;
  });
  defineActs({ "test.thrown": { thrown: ["pct"], run: ({ save }) => save({}, [row]).then(() => ({ ok: true })) } });
  const press = (/** @type {number} */ pct, id = "lot") => perform("test.thrown", loc, { id, pct });
  assert.deepStrictEqual(await press(30), { error: "answerLost" });
  lost = false;
  assert.deepStrictEqual([(await press(60, "another"))?.ok, await press(70), logOf(loc)], [true, { error: "wentThrough" }, 2], "and one for another lot is its own");
  assert.deepStrictEqual([(await press(70))?.ok, logOf(loc)], [true, 3], "the one after that is new");
});
await section("a market's lists take no write outside a turn", async () => {
  const loc = place();
  await assert.rejects(writeInTurn(loc, {}, [{ time: 0, ...row }]), /turn/u);
  assert.deepStrictEqual(typesOf(loc), []);
});
await section("a class shift leaves its key in the history, where a computer that never saw it finds it", async () => {
  const loc = seat();
  loc.system.market.classShifts = [];
  seats.user = GM;
  const begin = (at = loc, resolutionId = "S1") => performHere("marketsClassShift.begin", at, { steps: -1, months: 2, note: "a flood", resolutionId });
  assert.deepStrictEqual([(await begin()).ok, typesOf(loc), refs(loc)], [true, ["classShiftBegun"], ["S1"]]);
  loc.system.market.marketLog.push({ ...row, ref: "S2" });
  assert.deepStrictEqual([await begin(loc, "S2"), typesOf(loc)], [{ error: "duplicate" }, ["classShiftBegun", "test"]]);
});
await section("two Judges who settle the same month of an investment settle it once", async () => {
  const loc = seat();
  Object.assign(loc.system.market.goods, { investments: [{ id: "I", actorUuid: "", name: "Mill", worthCp: 1000, ratePct: 10, factorPct: 100, factorMonths: 0, idleMonths: 0, accruedCp: 0, waiting: 2, closed: false, note: "" }] });
  seats.user = GM;
  await import("../scripts/markets/engine/investments.mjs");
  const settle = (/** @type {number} */ returnPct) => performHere("marketsInvestment.fortune", loc, { id: "I", waiting: 2, fortune: { note: "", returnPct, worthPct: 0, factorPct: 100, factorMonths: 0, idleMonths: 0, closed: false } });
  assert.deepStrictEqual((await Promise.all([settle(0), settle(50)])).map((a) => a.error ?? a.ok), [true, "notPending"]);
});
await section("the unloading takes no relayed press", async () => {
  const loc = seat();
  assert.deepStrictEqual(await performHere("marketsCarriage.unloaded", loc, { carrierUuid: buyer.uuid, lot: { id: "x", stones: 9 }, requestUserId: "player" }), { error: "notYours" });
});
await section("treasure terms correct only the parties a sum was typed for", async () => {
  const loc = seat();
  seats.user = GM;
  const { performTerms, soldHere } = await import("../scripts/markets/engine/treasure-terms.mjs");
  Object.assign(loc.system.market.goods, { treasureSales: [{ partyId: "p", time: 0, gp: 40 }, { partyId: "q", time: 0, gp: 7 }], treasureTax: {}, treasureFence: { friends: [] } });
  seats.users.activeGM = GM;
  assert.deepStrictEqual(await performTerms(loc, { treasureTax: {}, treasureFence: /** @type {never} */ ({ friends: [] }), sold: { q: 10 } }), { ok: true });
  assert.deepStrictEqual([soldHere(loc, "p"), soldHere(loc, "q")], [40, 10]);
});
await section("a seized load's fee that cannot be lowered is told to the Judges", async () => {
  const market = seat();
  seats.user = GM;
  Object.assign(market.system.market.goods, { trips: [{ id: "t", status: "open", offers: [{ id: "o", state: "taken", kind: "cargo", taken: 1, feeCp: 9, paidCp: 4 }] }] });
  const load = { id: "t", name: "Salt", system: { weight6: 6 }, flags: { "acks-extras": { markets: { tripId: "t" } } } };
  world.set("Actor.hold.t", { items: new Map([["t", load]]), deleteEmbeddedDocuments: () => sleep(1) });
  Object.assign(seats, { actors: [market] });
  market.update = () => Promise.reject(new Error("no write"));
  await seizeCargo({ holdUuid: "Actor.hold.t", itemId: "t", count: 1 });
  await sleep(20);
  assert.deepStrictEqual(cards.map(({ content }) => content.includes("feeLeft")), [true], "in one note, which names it");
});

// ---- the month's limit on magic items a market buys: every covenant together, by rarity. Every figure is invented. ----
const grid = [
  { rarity: "common", byMarketClass: ["-", "9", "3", "2", "1", "-"], minCost: 0, maxCost: 100 },
  { rarity: "rare", byMarketClass: ["-", "2", "40%", "-", "-", "-"], minCost: 101, maxCost: null },
];
/** Two sellers of different covenants at one market, each with a stack of cheap magic and a stack of dear. */
async function magicMarket({ enforce = true, on = true, detected = true } = {}) {
  const { performSell, sell } = trade;
  const sales = await import("../scripts/markets/engine/magic-sales.mjs");
  const loc = seat();
  Object.assign(loc.system.market.goods, { totals: [], partyMonths: [], existenceRolls: [], magicSales: [], magicLimits: [], magicStock: { divisor: null } });
  Object.assign(TABLES, { "magicItems.transactionsByRarity": { rows: grid } });
  const parties = [{ id: "one", name: "One", memberUuids: ["Actor.ann"] }, { id: "two", name: "Two", memberUuids: ["Actor.bob"] }];
  /** @type {Record<string, unknown>} */
  const said = { marketsEnforceCaps: enforce, marketsMagicSales: on, marketParties: parties };
  Object.assign(seats, { settings: { get: (/** @type {string} */ _scope, /** @type {string} */ key) => said[key] ?? null } });
  for (const name of ["ann", "bob"]) {
    /** @type {Map<string, object>} */
    const items = new Map();
    for (const [id, cost] of [["cheap", 50], ["dear", 5000]]) {
      const data = { name: `${id}`, type: "item", system: { cost, quantity: 20 }, flags: { "acks-extras": { markets: { magic: true, identified: "full", detected } } } };
      items.set(`${id}`, { id, name: `${id}`, type: "item", system: data.system, flags: data.flags, items: [], getFlag: () => data.flags["acks-extras"].markets, toObject: () => structuredClone(data), update: () => sleep(1), delete: () => sleep(1) });
    }
    world.set(`Actor.${name}`, { uuid: `Actor.${name}`, id: name, name, type: "character", items, isOwner: true, testUserPermission: () => true, system: {} });
  }
  Object.assign(loc, { createEmbeddedDocuments: () => sleep(1) });
  const ask = (/** @type {string} */ who, /** @type {string} */ itemId, qty = 1) => ({ sellerUuid: `Actor.${who}`, itemId, qty });
  const act = async (/** @type {string} */ who, /** @type {string} */ itemId, qty = 1) => {
    const answer = /** @type {Answer & {capWaived?: number}} */ (await sell(loc, { ...ask(who, itemId, qty), requestUserId: "player" }));
    return answer.error ?? answer.capWaived ?? answer.ok;
  };
  return { loc, sales, act, ask, performSell };
}
/** @type {(total: number) => void} */
const throwing = (total) => {
  Object.assign(globalThis, { Roll: sevens(String(total), { total }) });
};

await section("a market buys so many magic items of a rarity a month, from every covenant together", async () => {
  const { loc, sales, act, ask } = await magicMarket();
  assert.deepStrictEqual([await act("ann", "cheap", 2), await act("bob", "cheap", 2), await act("bob", "cheap")], [true, "salesShort", true], "the second covenant has what the first left");
  assert.deepStrictEqual([await act("ann", "cheap"), refusalOf("marketsTrade.sell", loc, ask("ann", "cheap"))?.error], ["salesSpent", "salesSpent"], "the control greys by the same answer");
  const { sellRule } = await import("../scripts/markets/engine/why-not.mjs");
  const [ann, cheap] = [world.get("Actor.ann"), { name: "cheap", plan: { bandValueGp: 50, magic: true }, found: true }];
  assert.deepStrictEqual([sellRule(loc, ann, cheap)({})?.error, sellRule(loc, ann, { ...cheap, plan: { bandValueGp: 5000, magic: true } })({})], ["salesSpent", null], "the Sell controls grey by it, and not for a chance still to throw");
  const [common] = sales.salesStandings(loc, world.get("Actor.ann")) ?? [];
  assert.deepStrictEqual([common?.limit, common?.sold, common?.own, common?.room], [3, 3, 2, 0], "the market's count and the covenant's are kept apart");
  const unseen = await magicMarket({ detected: false });
  await unseen.act("ann", "cheap");
  assert.deepStrictEqual(unseen.loc.system.market.goods.magicSales, [], "magic nobody found sells as any other goods: the count does not give it away");
});
await section("a chance of one more is thrown by the sale that needs it, once a month", async () => {
  const { loc, sales, act, ask } = await magicMarket();
  assert.strictEqual(refusalOf("marketsTrade.sell", loc, ask("ann", "dear")), null, "a chance not thrown yet refuses nobody");
  throwing(41);
  assert.deepStrictEqual([await act("ann", "dear"), await act("bob", "dear")], ["salesSpent", "salesSpent"]);
  throwing(1);
  assert.strictEqual(await act("ann", "dear"), "salesSpent", "the throw stands for the month");
  const { performMagicSales } = sales;
  seats.user = GM;
  seats.users.activeGM = GM;
  assert.deepStrictEqual([(await performMagicSales(loc, "roll", { rarity: "rare" }))?.error, (await performMagicSales(loc, "roll", { rarity: "rare", again: true }))?.error], ["salesRolled", undefined]);
  assert.deepStrictEqual([await act("ann", "dear"), await act("bob", "dear")], [true, "salesSpent"], "one more, and no second");
  const past = await trade.sell(loc, { ...ask("bob", "dear"), passes: true });
  assert.deepStrictEqual([past.error, sales.salesStandings(loc, null)?.[1]?.sold], [undefined, 2], "the Judge's right click goes past it, and the sale still counts");
});
await section("a typed limit and a typed count stand over the worked ones, and a new month starts at none", async () => {
  const { loc, sales, act } = await magicMarket();
  seats.user = GM;
  seats.users.activeGM = GM;
  await sales.performMagicSales(loc, "figures", { rarity: "common", typed: 6, partyId: "two", sold: 5 });
  assert.deepStrictEqual([await act("ann", "cheap", 2), await act("ann", "cheap")], ["salesShort", true]);
  const read = () => (sales.salesStandings(loc, world.get("Actor.ann")) ?? []).map(({ limit, sold }) => [limit, sold])[0];
  assert.deepStrictEqual(read(), [6, 6]);
  const goods = /** @type {{magicSales: object[]}} */ (/** @type {unknown} */ (loc.system.market.goods));
  goods.magicSales = goods.magicSales.map((one) => ({ ...one, monthStartTime: -1 }));
  assert.deepStrictEqual(read(), [6, 0], "the typed limit stays until it is cleared");
  await sales.performMagicSales(loc, "figures", { rarity: "common", typed: null, partyId: "one", sold: null });
  assert.deepStrictEqual(read(), [3, 0]);
});
await section("caps not enforced let the sale through and say so, a share counts less, and the switch off counts nothing", async () => {
  const waived = await magicMarket({ enforce: false });
  assert.deepStrictEqual([await waived.act("ann", "cheap", 5), await waived.act("ann", "cheap")], [3, 0]);
  const shared = await magicMarket();
  Object.assign(shared.loc.system.market.goods.magicStock, { divisor: 3 });
  assert.deepStrictEqual([await shared.act("ann", "cheap"), await shared.act("ann", "cheap")], [true, "salesSpent"]);
  Object.assign(shared.loc.system.market.goods, { salesDivisor: 1 });
  assert.strictEqual(await shared.act("ann", "cheap"), true, "the share typed for sales stands over the stock's");
  Object.assign(shared.loc.system.market.goods, { salesDivisor: 100 });
  throwing(1);
  assert.deepStrictEqual([shared.sales.salesStandings(shared.loc, null)?.[1]?.chance, await shared.act("ann", "dear")], [0.4, true], "a chance under one in a hundred can still come up");
  const off = await magicMarket({ on: false });
  Object.assign(seats.settings ?? {}, { register: () => undefined });
  (await import("../scripts/lib/automations.mjs")).registerAutomations();
  assert.deepStrictEqual([off.sales.salesStandings(off.loc, null), await off.act("ann", "cheap", 9), off.loc.system.market.goods.magicSales], [null, true, []]);
});
