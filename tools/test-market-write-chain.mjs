/**
 * One writer per market, writing in order: the goods trade and the order
 * placements. A market's lists (`marketLog`, the goods ledger, the import
 * orders, the commissions, the item searches) are replaced whole on every
 * write, so `purchase`, `sell`, `placeImportOrder`, `placeCommission`,
 * `createItemSearch` and `cancelItemSearch` each run entirely inside the
 * market's write chain (`serializeMarketWrite`), and while a GM is connected
 * the seat's dispatch relays them to that GM's client (`executeAsGM`).
 * Every figure, name and table below is invented.
 *
 * Run: node tools/test-market-write-chain.mjs
 */
import assert from "node:assert";
import { Semaphore } from "./semaphore-mock.mjs";

class Field {
  constructor(options = {}) {
    this.options = options;
  }
}
const clone = (v) => structuredClone(v);
globalThis.foundry = {
  abstract: { TypeDataModel: class {}, DataModel: class {} },
  data: { fields: new Proxy({}, { get: () => Field }) },
  utils: {
    Semaphore,
    deepClone: clone,
    randomID: () => "rid",
    escapeHTML: (s) => String(s),
    mergeObject: (a, b) => Object.assign(a, b),
    getProperty: () => undefined,
    setProperty() {},
  },
  applications: { api: { HandlebarsApplicationMixin: (c) => c, ApplicationV2: class {}, DialogV2: class {} }, handlebars: { renderTemplate: async () => "" }, sheets: { ItemSheetV2: class {}, ActorSheetV2: class {} } },
};
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } };

const GM = { id: "gm", isGM: true };
const PLAYER = { id: "player", isGM: false };
const cards = [];
globalThis.game = {
  i18n: { localize: (k) => k, format: (k) => k },
  // A calendar that names its day and month list and nothing that bounds a month: a
  // commission's wage divides by its average month, and the market month stays one span.
  time: {
    worldTime: 0,
    calendar: {
      days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: 366 },
      months: { values: Array.from({ length: 12 }, (_, i) => ({ days: i % 2 ? 30 : 31 })) },
    },
  },
  settings: { get: () => null },
  users: { filter: () => [], get: () => null, activeGM: null },
  user: GM,
  actors: [],
};
globalThis.Hooks = { once() {}, on() {}, off() {}, callAll() {} };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.ChatMessage = { create: async (m) => void cards.push(m), getSpeaker: () => ({}) };

// One invented construction rate and one coin transfer that always lands.
const TABLES = { "construction.wageAndConstructionRates": { rows: [{ worker: "smith", ratePerDay: "5gp", wagePerMonth: "30gp" }] } };
globalThis.acksExtras = {
  lib: {
    tables: {
      hasDoc: (doc) => Object.keys(TABLES).some((k) => k.startsWith(`${doc}.`)),
      getTable: (doc, id) => {
        const t = TABLES[`${doc}.${id}`];
        if (!t) throw new Error(`no table ${doc}.${id}`);
        return t;
      },
    },
    money: { transferCoin: async () => ({ ok: true }) },
  },
};

const rope = { id: "rope", toObject: () => ({ name: "Rope", type: "item", system: { cost: 1, quantity: 3 } }) };
const buyer = { uuid: "Actor.buyer", id: "buyer", name: "Buyer", items: Object.assign([], { get: (id) => (id === "rope" ? rope : null) }), isOwner: true, testUserPermission: () => true };
const items = {
  "Item.rope": { uuid: "Item.rope", documentName: "Item", parent: null, pack: null, toObject: () => ({ name: "Rope", type: "item", system: { cost: 1 } }) },
  "Item.lamp": { uuid: "Item.lamp", documentName: "Item", parent: null, pack: null, toObject: () => ({ name: "Lamp", type: "item", system: { cost: 2 } }) },
};
globalThis.fromUuid = async (uuid) => (uuid === buyer.uuid ? buyer : items[uuid] ?? null);
globalThis.fromUuidSync = globalThis.fromUuid;

const trade = await import("../scripts/markets/engine/trade.mjs");
const imports = await import("../scripts/markets/engine/imports.mjs");
const writes = await import("../scripts/markets/engine/market-writes.mjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A market place. Its `system` is read through a getter that notes each read in
 * `trace`, and its `update` lands after a lag, as a socket round trip does: the
 * data changes only when the update resolves.
 */
function place({ goods = {}, trace = [], lagMs = 5 } = {}) {
  const data = {
    hasMarket: true,
    marketClass: 3,
    market: {
      marketLog: [],
      goods: { imports: [], commissions: [], actions: [], ventures: [], merchPrices: [], solicitations: [], searches: [], ledger: [], ...goods },
    },
  };
  const loc = {
    uuid: "Actor.place",
    name: "Place",
    updates: [],
    items: [],
    isOwner: true,
    testUserPermission: () => true,
    async update(patch) {
      await sleep(lagMs);
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.replace(/^system\./, "").split(".");
        let at = data;
        for (const k of keys.slice(0, -1)) at = at[k];
        at[keys.at(-1)] = clone(value);
      }
      this.updates.push(patch);
    },
  };
  Object.defineProperty(loc, "system", {
    get() {
      trace.push("read");
      return data;
    },
  });
  return loc;
}
const refs = (loc) => loc.system.market.marketLog.map((l) => l.ref);

const failures = [];
const section = async (name, fn) => {
  try {
    await fn();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
};

// ---- each of the six reads the market only once the write before it has landed ----
const SIX = {
  purchase: (loc) => trade.purchase(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1, resolutionId: "P0000001" }),
  sell: (loc) => trade.sell(loc, { sellerUuid: buyer.uuid, itemId: "rope", qty: 1, resolutionId: "S0000001" }),
  placeImportOrder: (loc) => imports.placeImportOrder(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1, hub: "local", resolutionId: "I0000001" }),
  placeCommission: (loc) => imports.placeCommission(loc, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, worker: "smith", resolutionId: "C0000001" }),
  createItemSearch: (loc) => imports.createItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, resolutionId: "F0000001" }),
  cancelItemSearch: (loc) => imports.cancelItemSearch(loc, { searchId: "F0000001" }),
};
for (const [name, call] of Object.entries(SIX)) {
  await section(`${name} runs in the chain`, async () => {
    const trace = [];
    const loc = place({ trace });
    const blocker = writes.serializeMarketWrite(loc, async () => {
      trace.push("blocker:start");
      await sleep(20);
      trace.push("blocker:end");
    });
    const asked = call(loc);
    await Promise.allSettled([blocker, asked]);
    const firstRead = trace.indexOf("read");
    assert.ok(firstRead !== -1, `${name} reads the market`);
    assert.ok(firstRead > trace.indexOf("blocker:end"), `${name} waits for the write queued before it (trace: ${trace.slice(0, 4).join(", ")})`);
  });
}

// ---- postings issued together on one market all land: the second reads what the first wrote ----
await section("searches and a cancel issued together", async () => {
  const loc = place({ goods: { searches: [{ id: "S0", status: "active", buyerUuid: buyer.uuid, itemKey: "old", partyId: "default" }] } });
  const [cancelled, rope, lamp] = await Promise.all([
    imports.cancelItemSearch(loc, { searchId: "S0" }),
    imports.createItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, resolutionId: "A0000001" }),
    imports.createItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Lamp", sourceUuid: "Item.lamp", qty: 1, resolutionId: "B0000001" }),
  ]);
  assert.deepStrictEqual([cancelled, rope, lamp], [{ ok: true }, { ok: true }, { ok: true }], "all three are accepted");
  assert.deepStrictEqual(loc.system.market.goods.searches.map((s) => [s.id, s.status]), [["S0", "cancelled"], ["A0000001", "active"], ["B0000001", "active"]], "the cancel and both postings stand");
  assert.deepStrictEqual(refs(loc), ["A0000001", "B0000001"], "and both ledger rows, in the order the writes ran");
});

await section("a commission and a search issued together", async () => {
  const loc = place();
  const [commissioned, searched] = await Promise.all([
    imports.placeCommission(loc, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, worker: "smith", resolutionId: "C0000002" }),
    imports.createItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Lamp", sourceUuid: "Item.lamp", qty: 1, resolutionId: "F0000002" }),
  ]);
  assert.strictEqual(commissioned.ok, true, `the commission is accepted (${JSON.stringify(commissioned)})`);
  assert.strictEqual(searched.ok, true, "the search is accepted");
  assert.deepStrictEqual(loc.system.market.goods.commissions.map((o) => o.id), ["C0000002"], "the commission stands");
  assert.deepStrictEqual(loc.system.market.goods.searches.map((o) => o.id), ["F0000002"], "the search stands");
  // The commission loads its set before it takes the lane, so the search, which loads nothing, may take it first.
  assert.deepStrictEqual([...refs(loc)].sort(), ["C0000002", "F0000002"], "both ledger rows stand");
});

// ---- a purchase and a sale read the log the write before them saved: a resolution already in it is refused ----
for (const [name, call] of [
  ["purchase", (loc, resolutionId) => trade.purchase(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1, resolutionId })],
  ["sell", (loc, resolutionId) => trade.sell(loc, { sellerUuid: buyer.uuid, itemId: "rope", qty: 1, resolutionId })],
]) {
  await section(`${name} reads the log a write before it saved`, async () => {
    const loc = place();
    const [posted, answered] = await Promise.all([
      imports.createItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, resolutionId: "R0000001" }),
      call(loc, "R0000001"),
    ]);
    assert.strictEqual(posted.ok, true, "the search lands first");
    assert.deepStrictEqual(answered, { error: "duplicate" }, `the ${name} behind it sees the search's ledger row`);
  });
}

// ---- a refusal inside the chain leaves it open ----
await section("a refusal does not stop the next write", async () => {
  const loc = place();
  const [refused, kept] = await Promise.all([
    imports.createItemSearch(loc, { buyerUuid: "Actor.gone", itemName: "Rope", qty: 1 }),
    imports.createItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, resolutionId: "K0000001" }),
  ]);
  assert.deepStrictEqual(refused, { error: "noBuyer" }, "the first is refused as before");
  assert.strictEqual(kept.ok, true, "the second still lands");
});

// ---- the seat's dispatch relays all six while a GM is connected ----
const DISPATCH = {
  performPurchase: [(loc) => trade.performPurchase(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1 }), "marketsPurchase"],
  performSell: [(loc) => trade.performSell(loc, { sellerUuid: buyer.uuid, itemId: "rope", qty: 1 }), "marketsSale"],
  performImportOrder: [(loc) => imports.performImportOrder(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1, hub: "local" }), "marketsImportOrder"],
  performCommission: [(loc) => imports.performCommission(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1, worker: "smith" }), "marketsCommission"],
  performItemSearch: [(loc) => imports.performItemSearch(loc, { buyerUuid: buyer.uuid, itemName: "Rope", qty: 1 }), "marketsSearch"],
  performSearchCancel: [(loc) => imports.performSearchCancel(loc, { searchId: "F0000001" }), "marketsSearchCancel"],
};
const savedUser = game.user;
const savedUsers = game.users;
const emitted = [];
/** The active GM, whose window answers a query with nothing. */
const judge = { id: "judge", active: true, query: async (name, data) => (emitted.push({ name, payload: data.payload }), undefined) };
PLAYER.hasPermission = () => true;
for (const [name, [call, handler]] of Object.entries(DISPATCH)) {
  await section(`${name} relays`, async () => {
    // A player's seat that owns the market and the buyer, with a GM connected.
    emitted.length = 0;
    const trace = [];
    const owned = place({ trace });
    game.user = PLAYER;
    game.users = { get: (id) => (id === "judge" ? judge : null), filter: () => [], activeGM: judge };
    assert.strictEqual(await call(owned), undefined, "the relay answers what the GM's window answers: nothing");
    assert.deepStrictEqual([owned.updates.length, trace.length], [0, 0], "an owner's seat neither reads nor writes a market a GM is connected to");
    assert.deepStrictEqual(emitted.map((m) => [m.name, m.payload.locationUuid]), [[`acks-extras.${handler}`, "Actor.place"]], "it asks the GM; the sender is the one the server attests (runRelayed), not a payload field");

    // A GM who is not the active one asks the active one and writes nothing here.
    emitted.length = 0;
    game.user = { id: "second", isGM: true, hasPermission: () => true };
    assert.strictEqual(await call(owned), undefined, "a GM who is not the active one gets what the active GM's window answers: nothing");
    assert.deepStrictEqual([owned.updates.length, trace.length, emitted.length], [0, 0, 1], "and writes nothing here: it asks the active GM, as a player's seat does");
  });
}

// The cap warning belongs to the seat that asked, not to the writer's: the result carries it.
await section("a waived cap is told by the asking seat", async () => {
  const told = [];
  const saved = ui.notifications.warn;
  ui.notifications.warn = (text) => told.push(text);
  const answer = { ok: true, capWaived: 4 };
  assert.strictEqual(trade.noteCapWaived(answer), answer, "the result passes through unchanged");
  trade.noteCapWaived({ ok: true });
  trade.noteCapWaived({ error: "noBuyer" });
  trade.noteCapWaived(undefined);
  ui.notifications.warn = saved;
  assert.strictEqual(told.length, 1, "one warning, for the result that carried a figure");
});

// With no GM connected, an owning seat writes here, through the chain.
await section("no GM connected", async () => {
  game.user = PLAYER;
  game.users = { get: (id) => (id === PLAYER.id ? PLAYER : null), filter: () => [], activeGM: null };
  const owned = Object.assign(place(), { documentName: "Actor", type: "acks-extras.location" });
  const result = await imports.performItemSearch(owned, { buyerUuid: buyer.uuid, itemName: "Rope", sourceUuid: "Item.rope", qty: 1, resolutionId: "L0000001" });
  assert.strictEqual(result?.ok, true, "the owner writes here");
  assert.deepStrictEqual(owned.system.market.goods.searches.map((o) => o.id), ["L0000001"], "and the search landed");
});
game.user = savedUser;
game.users = savedUsers;

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  console.error(`test-market-write-chain: ${failures.length} section(s) failed`);
  process.exit(1);
}
console.log("test-market-write-chain: all sections passed");
