/**
 * A place's market anchor reads 0 for two things: never rolled, and anchored at
 * the clock's start (a world's first calendar month). `marketAnchored` tells
 * them apart by the market's own rolls and log, so the whole-market month roll
 * fires once in a first month and not at every advance of world time. Covers
 * the helper, `processLocation` in a calendar world and a day-counted one,
 * `createPosting`, `addSpecialHire` and `nextMarketRollTime`. Every figure
 * below is invented.
 *
 * The location sheet's market-week readout is the one reader not run here; it
 * is `marketAnchored` plus the lib's `nextMonthStart`, which `nextMarketRollTime`
 * wraps and this file covers.
 *
 * Run: node tools/test-market-anchor.mjs
 */
import assert from "node:assert";
import { Semaphore } from "./semaphore-mock.mjs";

class Field {
  constructor(options = {}) {
    this.options = options;
  }
}
const fieldsProxy = new Proxy({}, { get: () => Field });
const DAY = 86_400;
const MONTH_DAYS = 30;
const MONTHS = 12;

globalThis.foundry = {
  abstract: { TypeDataModel: class {}, DataModel: class {} },
  data: { fields: fieldsProxy },
  utils: { Semaphore, randomID: () => "id1", deepClone: (v) => structuredClone(v), mergeObject: (a, b) => Object.assign(a, b), getProperty: () => undefined, setProperty() {} },
  applications: { api: { HandlebarsApplicationMixin: (c) => c, ApplicationV2: class {}, DialogV2: class {} }, handlebars: { renderTemplate: async () => "" } },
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
  settings: { get: (_mod, key) => (key === "enableSlavery" ? true : null) },
  users: { filter: () => [], get: () => null },
};
globalThis.Hooks = { once() {}, on() {}, callAll() {} };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.ChatMessage = { create: async (m) => void cards.push(m), getSpeaker: () => ({}) };
globalThis.Roll = class {
  constructor(formula) {
    this.formula = formula;
  }

  async evaluate() {
    this.total = Number(this.formula);
    return this;
  }

  async render() {
    return "";
  }
};

// Only the arrival shares and one slavery row: a month rolls no segment, and the card has a line to post.
const TABLES = {
  "availability.arrivalProse": { firstShare: 0.5, secondShare: 0.5, secondMin: 1 },
  "availability.searchFees": { byMarketClass: { 3: "7" } },
  "slavery.commonSlaves": { laborerCost: 1 },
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
    money: { transferCoin: async () => ({ ok: true }) },
  },
};

const { marketAnchored, nextMarketRollTime } = await import("../scripts/henchmen/time.mjs");
const { processLocation, createPosting } = await import("../scripts/henchmen/engine/recruitment.mjs");
const { addSpecialHire } = await import("../scripts/henchmen/engine/hire.mjs");

const FIELDS = new Set(["monthAnchorTime", "marketRolls", "marketLog", "postings", "candidates", "networkRolls", "searchLedger", "specialHires"]);

/** A place whose market holds `market`; `update` writes into `system` as Foundry would and records each write. */
function place(market = {}) {
  const writes = [];
  const system = {
    hasMarket: true,
    marketClass: 3,
    market: {},
    monthAnchorTime: 0,
    marketRolls: [],
    marketLog: [],
    postings: [],
    candidates: [],
    networkRolls: [],
    searchLedger: [],
    specialHires: [],
    ...market,
  };
  return {
    writes,
    name: "Market",
    system,
    update: async (data) => {
      writes.push(data);
      for (const [path, value] of Object.entries(data)) {
        const key = path.replace("system.market.", "");
        if (FIELDS.has(key)) system[key] = value;
      }
    },
  };
}
const ROLL_ENTRY = { time: 0, type: "monthRoll", note: "" };
const monthRolls = (loc) => loc.system.marketLog.filter((e) => e.type === "monthRoll").length;
const month = (n) => n * MONTH_DAYS * DAY;

// ---- the helper: a stored anchor, month rolls, or a monthRoll log entry each say "rolled" ----
assert.strictEqual(marketAnchored({}), false, "a market with nothing recorded was never rolled");
assert.strictEqual(marketAnchored({ monthAnchorTime: 0, marketRolls: [], marketLog: [] }), false, "an anchor of 0 alone says nothing");
assert.strictEqual(marketAnchored({ monthAnchorTime: 5 }), true, "a positive anchor is a rolled month");
assert.strictEqual(marketAnchored({ monthAnchorTime: 0, marketRolls: [{ segment: "henchman:1" }] }), true, "month rolls on file are a rolled month");
assert.strictEqual(marketAnchored({ monthAnchorTime: 0, marketLog: [{ type: "posting" }, ROLL_ENTRY] }), true, "a monthRoll log entry is a rolled month with no segment");
assert.strictEqual(marketAnchored({ monthAnchorTime: 0, marketLog: [{ type: "posting" }] }), false, "other log entries are not");
assert.strictEqual(marketAnchored(null), false, "no system is never rolled");

// ---- a first month at worldTime 0: one roll, then quiet until the calendar month turns ----
{
  const loc = place();
  game.time.worldTime = 0;
  const first = await processLocation(loc, 0);
  assert.strictEqual(first.changed, true, "first contact rolls the market");
  assert.strictEqual(loc.writes.length, 1, "with one write");
  assert.strictEqual(monthRolls(loc), 1, "and one monthRoll entry");
  assert.strictEqual(loc.system.monthAnchorTime, 0, "the anchor is the calendar's first second");
  assert.strictEqual(cards.length, 1, "and one slave-market card");
  for (const t of [DAY, 5 * DAY, month(1) - 1]) {
    const again = await processLocation(loc, t);
    assert.strictEqual(again.changed, false, `no roll at t=${t}, still the first month`);
  }
  assert.strictEqual(loc.writes.length, 1, "three more advances in the first month write nothing");
  assert.strictEqual(monthRolls(loc), 1, "and add no monthRoll entry");
  assert.strictEqual(cards.length, 1, "and post no card");

  const turned = await processLocation(loc, month(1));
  assert.strictEqual(turned.changed, true, "the month turning from 0 rolls");
  assert.strictEqual(loc.system.monthAnchorTime, month(1), "anchored at the new month's first second");
  assert.strictEqual(monthRolls(loc), 2, "one more monthRoll entry");
  assert.strictEqual(cards.length, 2, "one more card");
  await processLocation(loc, month(1) + DAY);
  assert.strictEqual(loc.writes.length, 2, "and the new month is quiet in its turn");
}

// ---- a first-contact market mid-world still rolls once, anchored at its calendar month's start ----
{
  const loc = place();
  const t = month(2) + 3 * DAY;
  assert.strictEqual((await processLocation(loc, t)).changed, true, "an unrolled market rolls on first contact");
  assert.strictEqual(loc.system.monthAnchorTime, month(2), "anchored at its calendar month's first second");
  assert.strictEqual((await processLocation(loc, t + DAY)).changed, false, "and not again in the same month");
}

// ---- anchor 0 is anchored by a monthRoll entry, or by month rolls on file ----
for (const [label, market] of [
  ["a monthRoll log entry", { marketLog: [ROLL_ENTRY] }],
  ["month rolls on file", { marketRolls: [{ segment: "henchman:1", monthStartTime: 0, total: 2, detail: "" }] }],
]) {
  const loc = place(market);
  const cardsBefore = cards.length;
  const r = await processLocation(loc, 4 * DAY);
  assert.strictEqual(r.changed, false, `anchor 0 with ${label} is not rolled again`);
  assert.deepStrictEqual([loc.writes.length, cards.length - cardsBefore], [0, 0], `with ${label}: no write and no card`);
  assert.strictEqual((await processLocation(loc, month(1))).changed, true, `with ${label}: the next calendar month rolls it`);
}

// ---- a day-counted world (no calendar): the same first-month reading ----
{
  game.time.calendar = undefined;
  try {
    const perMonth = MONTH_DAYS * DAY;
    const loc = place();
    assert.strictEqual((await processLocation(loc, 0)).changed, true, "first contact rolls");
    assert.strictEqual(loc.system.monthAnchorTime, 0, "anchored at the clock's start");
    assert.strictEqual(monthRolls(loc), 1, "with one monthRoll entry");
    assert.strictEqual((await processLocation(loc, perMonth - 1)).changed, false, "no roll before a month has passed");
    assert.strictEqual(loc.writes.length, 1, "and no write");
    assert.strictEqual((await processLocation(loc, perMonth)).changed, false, "a clock with no calendar has no month to turn, so it never rolls over");
    assert.strictEqual(loc.system.monthAnchorTime, 0, "and the anchor stays");
    assert.strictEqual(loc.writes.length, 1, "with no write");

    // ---- a clock with no calendar has no month, so no next roll ----
    assert.strictEqual(nextMarketRollTime(5 * DAY), null, "with no calendar there is no next roll");
  } finally {
    game.time.calendar = CALENDAR;
  }
}
assert.strictEqual(nextMarketRollTime(5 * DAY), month(1), "in a calendar world the next roll is the next calendar month's start");
assert.strictEqual(nextMarketRollTime(month(1) + DAY), month(2), "and from a later month the one after");
{
  const noMonths = { ...CALENDAR, months: { values: [] } };
  game.time.calendar = noMonths;
  try {
    assert.strictEqual(nextMarketRollTime(5 * DAY), null, "a calendar with an empty month list has no next roll");
  } finally {
    game.time.calendar = CALENDAR;
  }
}

// ---- createPosting: an anchored market at 0 is not rolled again by a posting ----
{
  const employer = { uuid: "Actor.e", name: "Employer", testUserPermission: () => true };
  const level2 = { kind: "henchman", level: 2 };
  const rolled = place({ marketLog: [ROLL_ENTRY], marketRolls: [{ segment: "henchman:2", monthStartTime: 0, total: 3, detail: "2: 3" }] });
  game.time.worldTime = 2 * DAY;
  const posted = await createPosting(rolled, level2, employer, {});
  assert.strictEqual(posted.error, undefined, "a post on a market anchored at 0 is made");
  const written = rolled.writes[0];
  assert.strictEqual("system.market.marketRolls" in written, false, "the market's month is not rolled again");
  assert.strictEqual("system.market.candidates" in written, false, "and no candidates are written");
  assert.strictEqual(posted.posting.totalAvailable, 3, "the pool read is the month already on file");

  const fresh = place();
  const first = await createPosting(fresh, level2, employer, {});
  assert.strictEqual(first.error, undefined, "a post on a never-rolled market is made");
  assert.strictEqual("system.market.marketRolls" in fresh.writes[0], true, "and rolls its month once");
  game.time.worldTime = 0;
}

// ---- addSpecialHire: a found recruit expires at the calendar month's end ----
{
  const actor = { uuid: "Actor.s", name: "Sam", img: "" };
  game.time.worldTime = 5 * DAY;
  const anchoredAtZero = place({ marketLog: [ROLL_ENTRY] });
  const found = await addSpecialHire(anchoredAtZero, actor, { origin: "found" });
  assert.strictEqual(found.expiresTime, month(1), "a found recruit's offer ends at the calendar month's end");
  const neverRolled = place();
  const late = await addSpecialHire(neverRolled, actor, { origin: "found" });
  assert.strictEqual(late.expiresTime, month(1), "and so does one at a never-rolled market");
  const placed = await addSpecialHire(place(), actor, { origin: "gm" });
  assert.strictEqual(placed.expiresTime, 0, "a Judge's entry has no limit");
  game.time.worldTime = 0;
}

console.log("test-market-anchor: OK (helper, first month at worldTime 0, month turn, first contact, anchored-at-0 shapes, day-counted world, nextMarketRollTime, posting, special hire)");
