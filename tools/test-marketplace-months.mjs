// @ts-check
/**
 * A market's whole shift between two parties' months, on the markets engine's
 * own lane, calendar and rosters: what is written on the way out comes back.
 * Every figure, good and place below is INVENTED.
 *
 * Run: npm test
 */
import assert from "node:assert/strict";
import { marketFoundry, echoWords } from "./foundry-mock.mjs";
import { passed, testAsync } from "./suite.mjs";
import { CALENDAR, DAY, MONTH_DAYS } from "./time-unit-fixture.mjs";

const MONTH = MONTH_DAYS * DAY;
class ForcedDeletion {}

/** Foundry's `update`, for dotted keys and forced deletions. */
function write(/** @type {any} */ target, /** @type {any} */ changes) {
  for (const [path, value] of Object.entries(changes)) {
    const parts = path.split(".");
    const last = String(parts.pop());
    let at = target;
    for (const p of parts) at = at[p] ??= {};
    if (value instanceof ForcedDeletion) delete at[last];
    else at[last] = structuredClone(value);
  }
}

const mock = marketFoundry();
const judge = { id: "gm", isGM: true, active: true };
const m1 = MONTH;
const m2 = 2 * MONTH;
let active = "a";
const rosters = ["a", "b"].map((id) => ({ id, name: id, memberUuids: [`Actor.${id}`] }));
/** @type {Record<string, unknown>} */
const settings = { marketParties: rosters };
Object.assign(globalThis, {
  foundry: { ...mock, data: { ...mock.data, operators: { ForcedDeletion } } },
  Hooks: { on: () => 0, once: () => 0, callAll: () => true },
  CONFIG: {}, Item: class {}, Actor: class {}, ChatMessage: class {}, Roll: class {}, ui: {},
  fromUuidSync: (/** @type {any} */ uuid) => ({ uuid, type: "character", name: uuid, items: [], getFlag: () => undefined, system: {} }),
  game: {
    i18n: { ...echoWords, lang: "en" }, user: judge, users: Object.assign([judge], { activeGM: judge }), actors: [], items: [], packs: [], modules: new Map(),
    time: { worldTime: m2 + DAY, calendar: CALENDAR },
    settings: { register: () => undefined, get: (/** @type {any} */ _scope, /** @type {any} */ key) => (key === "marketplacePartyClocks" ? { active, clocks: { a: { time: m2 + DAY }, b: { time: m1 + DAY } } } : settings[key]) },
  },
});
const { shiftOne } = await import("../scripts/marketplace/month-bookmarks.mjs");

await testAsync("a market goes to another party's month and comes back as it was", async () => {
  const standing = (/** @type {any} */ list) => ["a", "b"].map((p) => ({ id: `${list}-${p}`, actorUuid: `Actor.${p}`, nextDueTime: m2 }));
  /** @type {any} */
  const market = {
    monthAnchorTime: m2,
    candidates: [{ id: "c" }], marketRolls: [{ key: "r" }], networkRolls: [], directedRolls: [{ key: "mage", time: m2, total: 1 }],
    goods: {
      ledger: [], existenceRolls: [], totals: [], partyMonths: [], actions: [],
      ventures: ["a", "b"].map((p) => ({ partyId: p, entrantUuid: "", monthStartTime: m2, entered: true, staySettled: false, stayCpPerDay: 50, payerUuid: `Actor.${p}` })),
      haggles: [{ actorUuid: "Actor.a", category: "salt", monthStartTime: m2, steps: 2 }],
      loans: standing("loan"), investments: standing("inv"), guildhouses: standing("guild"), warehouses: standing("ware"),
      lent: { month: m2, cp: 700 },
      spells: { month: m2, marketClass: 3, stock: [{ service: "cure", total: 4, detail: "", day: 61, used: 1 }], days: [], perpetual: [] },
    },
  };
  /** @type {any} */
  const location = {
    name: "Harbour", flags: {}, items: new Map(), system: { marketClass: 3, market },
    getFlag(/** @type {any} */ module, /** @type {any} */ key) { return this.flags[module]?.[key]; },
    async update(/** @type {any} */ changes) { write(this, changes); },
  };
  const start = structuredClone(market);

  active = "b";
  await shiftOne(location, { from: m2 + DAY, to: m1 + DAY, active: "b" });
  const goods = location.system.market.goods;
  for (const k of ["loans", "investments", "guildhouses", "warehouses"]) assert.deepEqual(goods[k].map((/** @type {any} */ r) => r.actorUuid), ["Actor.b"], k);
  assert.deepEqual(goods.ventures.map((/** @type {any} */ v) => [v.stayCpPerDay, v.payerUuid]), [[0, ""], [50, "Actor.b"]]);
  assert.deepEqual(location.system.market.directedRolls, []);

  // Meanwhile, party b's month: the module drops the other month's haggling, and lends and rolls for this one.
  goods.haggles = [];
  goods.lent = { month: m1, cp: 100 };
  goods.spells = { ...goods.spells, month: m1, marketClass: 4 };

  active = "a";
  await shiftOne(location, { from: m1 + DAY, to: m2 + DAY, active: "a" });
  const now = location.system.market;
  assert.deepEqual([now.candidates, now.marketRolls, now.directedRolls, now.monthAnchorTime], [start.candidates, start.marketRolls, start.directedRolls, m2]);
  assert.deepEqual(now.goods.haggles, start.goods.haggles);
  assert.deepEqual(now.goods.lent, start.goods.lent);
  assert.deepEqual([now.goods.spells.month, now.goods.spells.marketClass, now.goods.spells.stock], [m2, 3, start.goods.spells.stock]);
  assert.deepEqual(now.goods.ventures.map((/** @type {any} */ v) => [v.stayCpPerDay, v.payerUuid]), [[50, "Actor.a"], [0, ""]]);
  for (const k of ["loans", "investments", "guildhouses", "warehouses"]) assert.deepEqual(now.goods[k].map((/** @type {any} */ r) => r.actorUuid), ["Actor.a"], k);

  // One timeline again: everyone's agreements are back.
  await shiftOne(location, { from: m2 + DAY, to: m2 + DAY, active: null });
  for (const k of ["loans", "investments", "guildhouses", "warehouses"]) assert.deepEqual(location.system.market.goods[k].map((/** @type {any} */ r) => r.actorUuid).sort(), ["Actor.a", "Actor.b"], k);
  assert.deepEqual(location.system.market.goods.ventures, start.goods.ventures);
});

console.log(`\n${passed} passed`);
