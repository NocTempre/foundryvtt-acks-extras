/**
 * A world's clock starts at 0, and a stored time of 0 is a real time. The
 * markets' due-work reads a till watermark, a venture entry's posted time and
 * the import sweep's stamp: an unset watermark is never "refreshed", an entry
 * posted at 0 is dated 0 (a missing time falls back to the sweep's clock), and
 * an advance with nothing due writes no place. Covers `refreshTill`,
 * `storedTime`, `processVentureActions` and `processImports`. Every figure and
 * table below is invented.
 *
 * Run: node tools/test-market-time-zero.mjs
 */
import assert from "node:assert";
import { Semaphore } from "./semaphore-mock.mjs";

class Field {
  constructor(options = {}) {
    this.options = options;
  }
}
const DAY = 86_400;
const MONTH_DAYS = 30;
const MONTHS = 12;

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

/** An invented calendar in core's shape: twelve months of thirty days, `day` of the year and `dayOfMonth` counted from 0. */
const CALENDAR = {
  months: { values: Array.from({ length: MONTHS }, (_, i) => ({ name: `m${i}`, days: MONTH_DAYS })) },
  days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: MONTH_DAYS * MONTHS },
  timeToComponents(t) {
    const total = Math.floor(t / DAY);
    const rest = t - total * DAY;
    const year = Math.floor(total / (MONTH_DAYS * MONTHS));
    const day = total - year * MONTH_DAYS * MONTHS;
    return {
      year,
      day,
      month: Math.floor(day / MONTH_DAYS),
      dayOfMonth: day % MONTH_DAYS,
      leapYear: false,
      hour: Math.floor(rest / 3600),
      minute: Math.floor((rest % 3600) / 60),
      second: rest % 60,
    };
  },
  componentsToTime({ year = 0, day = 0 }) {
    return (year * MONTH_DAYS * MONTHS + day) * DAY;
  },
};

const cards = [];
globalThis.game = {
  i18n: { localize: (k) => k, format: (k) => k },
  time: { worldTime: 0, calendar: CALENDAR },
  settings: { get: () => null },
  users: { filter: () => [], get: () => null, activeGM: null },
  user: { isGM: true, id: "gm" },
  actors: [],
};
globalThis.Hooks = { once() {}, on() {}, callAll() {} };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.ChatMessage = { create: async (m) => void cards.push(m), getSpeaker: () => ({}) };
// One class, one baseline, one impact cap: the entry branch needs nothing else.
const TABLES = {
  "mercantile.marketCharacteristics": { rows: [{ marketClass: 3, baselineCargo: "10" }] },
  "mercantile.impactProse": { impactCap: 7, familyScaledClass: 2, familiesPerImpact: 3 },
};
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
  },
};
const actors = { "Actor.trader": { uuid: "Actor.trader", id: "trader", name: "Trader", items: [], testUserPermission: () => true } };
globalThis.fromUuid = async (uuid) => actors[uuid] ?? null;
globalThis.fromUuidSync = (uuid) => actors[uuid] ?? null;

const { refreshTill } = await import("../scripts/markets/engine/till.mjs");
const trade = await import("../scripts/markets/engine/trade.mjs");
const { storedTime } = trade;
const { processVentureActions } = await import("../scripts/markets/engine/ventures.mjs");
const { processImports } = await import("../scripts/markets/engine/imports.mjs");

/** A market place whose `update` writes dotted paths back into `system` as Foundry would, and records each. */
function place({ market = {}, goods = {} } = {}) {
  const writes = [];
  const system = {
    hasMarket: true,
    marketClass: 3,
    market: {
      urbanFamilies: 0,
      tillTargetGp: null,
      tillRefreshTime: null,
      marketLog: [],
      ...market,
      goods: { imports: [], commissions: [], actions: [], ventures: [], merchPrices: [], solicitations: [], searches: [], lastProcessedTime: 0, ...goods },
    },
  };
  return {
    writes,
    uuid: "Actor.place",
    name: "Place",
    system,
    update: async (data) => {
      writes.push(data);
      for (const [path, value] of Object.entries(data)) {
        const keys = path.replace(/^system\./, "").split(".");
        let at = system;
        for (const k of keys.slice(0, -1)) at = at[k];
        at[keys.at(-1)] = value;
      }
    },
  };
}
const advance = (to) => {
  game.time.worldTime = to;
};

/** Each section runs on its own, so one failure does not hide the rest. */
const failures = [];
const section = async (name, fn) => {
  try {
    await fn();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
};

// ---- a stored time reads as itself, and only a missing or non-numeric one falls back ----
await section("storedTime", async () => {
  assert.strictEqual(storedTime(0, 99), 0, "0 is a real time");
  assert.strictEqual(storedTime(5, 99), 5, "a stored time reads as itself");
  assert.strictEqual(storedTime("7", 99), 7, "a numeric string reads as its number");
  assert.strictEqual(storedTime(null, 99), 99, "null is missing");
  assert.strictEqual(storedTime(undefined, 99), 99, "undefined is missing");
  assert.strictEqual(storedTime("soon", 99), 99, "a non-number is missing");
});

// ---- the till: an unset watermark is never refreshed; 0 is a month's start ----
await section("till", async () => {
  advance(0);
  const till = place({ market: { tillTargetGp: 0 } });
  assert.deepStrictEqual(await refreshTill(till), { refreshed: true, addedGp: 0 }, "an unset till refreshes in a world's first month");
  assert.strictEqual(till.system.market.tillRefreshTime, 0, "the month's start 0 is stored as the watermark");
  assert.strictEqual(till.writes.length, 1, "one write for the refresh");
  assert.deepStrictEqual(await refreshTill(till), { refreshed: false }, "a stamped 0 is a refreshed month");
  assert.strictEqual(till.writes.length, 1, "the second call writes nothing");
  advance(2 * DAY);
  assert.strictEqual((await refreshTill(till)).refreshed, false, "later in the same month, still refreshed");
  advance(MONTH_DAYS * DAY);
  assert.strictEqual((await refreshTill(till)).refreshed, true, "the next month refreshes again");
  assert.strictEqual(till.system.market.tillRefreshTime, MONTH_DAYS * DAY, "and stamps its own start");
  const undef = place({ market: { tillTargetGp: 0, tillRefreshTime: undefined } });
  advance(0);
  assert.strictEqual((await refreshTill(undef)).refreshed, true, "an undefined watermark is unset too");
  const forced = place({ market: { tillTargetGp: 0, tillRefreshTime: 0 } });
  assert.strictEqual((await refreshTill(forced, { force: true })).refreshed, true, "force refreshes a stamped month");
});

// ---- a venture entry posted at 0 is dated 0, a missing time is dated by the sweep ----
await section("venture entry", async () => {
  const enter = (extra) => ({ id: "a1", kind: "enter", partyId: "p1", actorUuid: "Actor.trader", cargoSt: 20, vehicleUuids: [], status: "pending", resolveTime: DAY, ...extra });
  const enteredTimeOf = async (action) => {
    const loc = place({ market: { urbanFamilies: 0 }, goods: { actions: [action] } });
    const sweep = await processVentureActions(loc, [], 3 * DAY);
    assert.ok(sweep, "a due entry resolves");
    const row = sweep.ventures.find((v) => v.partyId === "p1");
    assert.ok(row?.entered, "the party is entered");
    return row.enteredTime;
  };
  advance(3 * DAY);
  assert.strictEqual(await enteredTimeOf(enter({ postedTime: 0 })), 0, "an entry posted at world time 0 is dated 0, not the sweep's day");
  assert.strictEqual(await enteredTimeOf(enter({ postedTime: 100 })), 100, "an entry keeps the time it was posted");
  assert.strictEqual(await enteredTimeOf(enter({})), 3 * DAY, "an entry that stores no time is dated by the sweep");
  assert.strictEqual(await enteredTimeOf(enter({ postedTime: null })), 3 * DAY, "a null posted time is missing");
  // An entered row stamped 0 reads as the month's first day, the same day its entry was posted.
  const { visitStartDay } = await import("../scripts/markets/rules/known.mjs");
  const dayOf = (t) => Math.floor(t / DAY);
  const zeroRow = [{ partyId: "p1", monthStartTime: 0, entered: true, enteredTime: 0 }];
  const zeroEntry = [{ kind: "enter", partyId: "p1", status: "done", postedTime: 0 }];
  assert.strictEqual(visitStartDay({ ventures: zeroRow, actions: zeroEntry, partyId: "p1", monthStart: 0, at: 3 * DAY, dayOf }), 0, "a visit entered at time 0 began on day 0");
});

// ---- the import sweep writes a place only when something resolved ----
await section("idle sweep", async () => {
  advance(2 * DAY);
  const idle = place();
  assert.deepStrictEqual(await processImports(idle), { resolved: 0 }, "a sweep with nothing due resolves nothing");
  assert.deepStrictEqual(idle.writes, [], "and writes no place");
  advance(4 * DAY);
  await processImports(idle);
  assert.deepStrictEqual(idle.writes, [], "an advance with nothing due writes no place, however far the clock moved");

  // A till with a target is refreshed once, in the first month, and never again.
  advance(0);
  const stocked = place({ market: { tillTargetGp: 0 } });
  await processImports(stocked);
  assert.strictEqual(stocked.writes.length, 1, "the first sweep of a first month writes the till watermark once");
  advance(2 * DAY);
  await processImports(stocked);
  await processImports(stocked);
  assert.strictEqual(stocked.writes.length, 1, "later advances in that month write nothing");
});

// A long jump still resolves the order that came due inside it, and stamps the sweep.
await section("long jump", async () => {
  const order = { id: "o1", buyerUuid: "Actor.gone", itemName: "Crate", qty: 1, status: "ordered", lost: true, arrivalTime: 5 * DAY, rollDetail: "" };
  const jumped = place({ goods: { imports: [order], lastProcessedTime: DAY } });
  advance(40 * DAY);
  assert.deepStrictEqual(await processImports(jumped), { resolved: 1 }, "an order due during a long jump resolves");
  assert.strictEqual(jumped.system.market.goods.imports[0].status, "lostRevealed", "its row is resolved");
  assert.strictEqual(jumped.system.market.goods.lastProcessedTime, 40 * DAY, "the sweep that resolved it stamps the clock it ran at");
  const before = jumped.writes.length;
  advance(41 * DAY);
  await processImports(jumped);
  assert.strictEqual(jumped.writes.length, before, "nothing further is due, so nothing further is written");
});

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  console.error(`test-market-time-zero: ${failures.length} section(s) failed`);
  process.exit(1);
}
console.log("test-market-time-zero: all sections passed");
