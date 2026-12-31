// @ts-check
/* global game */
/**
 * The table's question and the hours that run (`lib/table-count.mjs`), as a rest asks and counts them, on the Judge's
 * client with the clock and the timers held by hand. Every figure is INVENTED.
 *
 * Run: node tools/test-table-count.mjs
 */
import assert from "node:assert/strict";
import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";
import { stage } from "./foundry-mock.mjs";
import { passed, testRound } from "./suite.mjs";

/** @typedef {{id: string, name: string, isGM: boolean, active: boolean, avatar?: string, hasPermission?: () => boolean, query?: (name: string, data: object) => unknown}} Who */
/** @typedef {{from: number, to: number}} Span */
/** @typedef {Record<string, Record<string, unknown>>} Flags */
/** @typedef {{party: string, at: number, entry?: {kind: string, summary: string}}} Met */
/** @typedef {{encounter: {formationId: string, night: boolean}, restMet: Met | null, restMetAt?: number}} CardFlags */
/** @typedef {{whisper?: string[], content?: string, flags?: {"acks-extras": CardFlags}, id?: string, update?: (patch: Record<string, unknown>) => Promise<void>}} Card */
/** @typedef {{id: string, uuid: string, name: string, flags: Flags}} Body */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{mode?: string, day?: {kind?: string, miles?: number}} & Record<string, unknown>} Travel */
/** @typedef {{id: string, name: string, members: {id: string, actorId: string}[], travel: Travel, tokenId?: string, sceneId?: string, clock?: {lastPosition: Point, pausedBy?: string | null}}} Party */
/** @typedef {(...args: unknown[]) => unknown} Listener */

/** @type {{token: ReturnType<typeof hexToken> | null, scene: object | null}} The party's token on its map, for the journeys. */
const tokenNow = { token: null, scene: null };
/** What the stage's stand-ins answer with. */
function Stub() {
  return null;
}
const later = () => Promise.resolve("later");
const HOUR = 3600;
/** @type {{formations: Record<string, Party>, tableCount: object, advanceWorldTime: boolean, automateTableTime?: boolean, travelEncounters?: boolean} & Record<string, unknown>} */
const settings = { formations: {}, advanceWorldTime: true, dawnHour: 6, duskHour: 18, tableCount: {} };
/** @type {Map<string, Body>} */
const actors = new Map();
/** @type {Map<string, Listener[]>} */
const hooks = new Map();
/** @type {Card[]} */
const chat = [];
/** @returns {{CONFIG: {queries: Record<string, ((data: object, options: object) => unknown) | undefined>}, game: {user: Who}}} The stage as the asking seat has it now. */
const seatNow = () => /** @type {never} */ (globalThis);
/** @returns {Who} */
const person = (/** @type {string} */ id, active = true, isGM = false) => ({ id, name: id, isGM, active, hasPermission: () => true, query: (/** @type {string} */ name, /** @type {object} */ data) => seatNow().CONFIG.queries[name]?.(data, { user: seatNow().game.user }) });
/** @type {Who[]} */
let users = [];
const seat = (/** @type {number} */ n) => /** @type {Who} */ (users[n]);
const list = () => Object.assign([...users], { get: (/** @type {string} */ id) => users.find((user) => user.id === id), get activeGM() {
  return users.find((user) => user.isGM && user.active) ?? null;
} });
/** @type {Map<string, (value: unknown) => void>} */
const onChange = new Map();

stage({ foundry: {
  utils: {
    isEmpty: (/** @type {object | null | undefined} */ v) => Object.keys(v ?? {}).length === 0, mergeObject: Object.assign, randomID: () => `c${chat.length}${Math.random()}`,
    deepClone: structuredClone, fromUuid: (/** @type {string} */ uuid) => Promise.resolve(actors.get(uuid) ?? null), fromUuidSync: (/** @type {string} */ uuid) => (uuid === "token" ? tokenNow.token : actors.get(uuid)) ?? null,
  },
  data: { operators: { ForcedDeletion: Set }, fields: new Proxy({}, { get: () => Stub }) },
  applications: {
    api: { DialogV2: { wait: later } },
    apps: { DocumentSheetConfig: { registerSheet: Stub }, FilePicker: { implementation: Stub } },
    handlebars: { renderTemplate: () => Promise.resolve("<card/>") },
    ux: { DragDrop: { implementation: Stub }, TextEditor: { implementation: {} } },
  },
  documents: { collections: { Items: { registerSheet: Stub } } },
} });
const add = (/** @type {string} */ name, /** @type {Listener} */ fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]);
/** @type {Map<string, string>} */
const kept = new Map();
/** @type {Card[]} */
const cards = [];
/** @type {number[]} */
const advances = [];
/** @type {(data: Card) => Card} A card only the Judge has, whose flags are written by path. */
const judgeCard = (data) => Object.assign(data, { id: `m${cards.length}`, update(/** @type {Record<string, unknown>} */ patch) {
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.split(".").slice(1);
    const last = keys.pop() ?? "";
    /** @type {Record<string, unknown>} */
    let at = data.flags ?? {};
    for (const key of keys) at = /** @type {Record<string, unknown>} */ (at[key]);
    at[last] = value;
  }
  return Promise.resolve();
} });
/** @type {(data: Card) => Promise<Card>} */
function create(data) {
  chat.push(data);
  if (data.whisper) cards.push(judgeCard(data));
  return Promise.resolve(data);
}
Object.assign(globalThis, {
  Hooks: { on: add, off: Stub, once: add, callAll: (/** @type {string} */ name, /** @type {unknown[]} */ ...args) => (hooks.get(name) ?? []).map((fn) => fn(...args)) },
  CONFIG: { queries: {}, Actor: { dataModels: {} }, Item: { dataModels: {} }, RegionBehavior: { dataModels: {}, typeIcons: {} } },
  CONST: { GRID_TYPES: {}, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OWNER: 3 } },
  canvas: { scene: null, tokens: { controlled: [] } },
  ChatMessage: { getSpeaker: () => ({}), create },
  localStorage: { getItem: (/** @type {string} */ key) => kept.get(key) ?? null, setItem: (/** @type {string} */ key, /** @type {string} */ value) => kept.set(key, value) },
});
const components = (/** @type {number} */ at) => ({ hour: Math.floor(at / HOUR) % 24, minute: Math.floor(at / 60) % 60, second: at % 60 });
/** The world as the test reads and moves it. */
const world = {
  worldTime: 0,
  get serverTime() {
    return Date.now();
  },
  get components() {
    return components(world.worldTime);
  },
  calendar: { days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: 365 }, timeToComponents: components },
  advance(/** @type {number} */ seconds) {
    advances.push(seconds);
    world.worldTime += seconds;
    call("updateWorldTime", world.worldTime, seconds);
    return Promise.resolve();
  },
};
const call = (/** @type {string} */ name, /** @type {unknown[]} */ ...args) => (hooks.get(name) ?? []).map((fn) => fn(...args));
stage({ game: {
  settings: {
    get: (/** @type {string} */ _m, /** @type {string} */ key) => settings[key],
    register(/** @type {string} */ _m, /** @type {string} */ key, /** @type {{onChange?: (value: unknown) => void} | undefined} */ data) {
      if (data?.onChange) onChange.set(key, data.onChange);
    },
    set(/** @type {string} */ _m, /** @type {string} */ key, /** @type {unknown} */ value) {
      settings[key] = structuredClone(value);
      onChange.get(key)?.(value);
      return Promise.resolve(value);
    },
  },
  i18n: { localize: (/** @type {string} */ key) => key, format: (/** @type {string} */ key, data = {}) => `${key} ${JSON.stringify(data)}`, has: () => true },
  time: world,
  get users() {
    return list();
  },
  actors: Object.assign([], { get: (/** @type {string} */ id) => actors.get(id) ?? null, contents: [] }),
  packs: [],
  messages: { contents: cards },
  scenes: { get: () => tokenNow.scene }, tables: { get: () => null },
} });
mock.timers.enable({ apis: ["setTimeout", "Date"] });

const L = await import("../scripts/lib/table-count-logic.mjs");
const TC = await import("../scripts/lib/table-count.mjs");
const { registerRestCount } = await import("../scripts/formation/rest-count.mjs");
const { paceOfWalk, registerTravelCount } = await import("../scripts/formation/travel-count.mjs");
const { joinSeatElection } = await import("../scripts/lib/automation-client.mjs");
const { stepsOf } = await import("../scripts/formation/travel-route.mjs");
const { onPartyTokenMoved } = await import("../scripts/formation/journey.mjs");
const { askNightRest } = await import("../scripts/formation/rest-ask.mjs");
const { tableSeats } = await import("../scripts/formation/table-seats.mjs");
const { registerTable, PRIORITY } = await import("../scripts/lib/tables.mjs");
const { sleepCountsFrom, weighSleep } = await import("../scripts/classes/sleep-logic.mjs");
registerTable({ id: "survival", source: { book: "invented" }, tables: { fatigue: { sleepHours: 5 } } }, { priority: PRIORITY.WORLD, source: "test" });
registerRestCount();
registerTravelCount();
TC.registerTableCount({});

const count = () => /** @type {import("../scripts/lib/table-count-logic.mjs").Count} */ (TC.countNow());
const phase = () => TC.countNow()?.phase ?? null;
const hill = () => /** @type {Party & {clock: object, travel: {day: object, dayCount: number}}} */ (settings.formations["hill"]);
const spent = () => /** @type {{steps?: unknown[], spent?: boolean}} */ (count().args);
const daysOf = (/** @type {string} */ id) => settings.formations[id]?.travel["dayCount"];
async function settle() {
  for (let n = 0; n < 60; n++) await Promise.resolve();
  await setImmediate();
}
async function run(/** @type {number} */ hours) {
  for (let n = 0; n < hours * 2; n++) {
    mock.timers.tick(L.PACE / 2);
    await settle();
  }
}
async function press(/** @type {string} */ who, /** @type {string} */ op, extra = {}) {
  await TC.pressCount({ op, id: TC.countNow()?.id ?? "", requestUserId: who, ...extra });
  await settle();
}
function makeActor(/** @type {string} */ id, /** @type {string[]} */ owners) {
  /** @type {Flags} */
  const flags = {};
  const actor = {
    id, uuid: id, name: id, type: "character", items: [], system: { config: { movementAuto: false }, details: { level: 1 }, encumbrance: { value: 0, value6: 0, max: 20 }, movement: { mod: 0, base: 80 }, movementacks: { exploration: 80 }, hp: { value: 5, max: 5 } }, allApplicableEffects: () => [], flags, effects: [], isOwner: true,
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => flags[scope]?.[key],
    setFlag(/** @type {string} */ scope, /** @type {string} */ key, /** @type {unknown} */ value) {
      flags[scope] = { ...flags[scope], [key]: value };
      return Promise.resolve();
    },
    testUserPermission: (/** @type {Who} */ user) => user.isGM || owners.includes(user.id), update: () => Promise.resolve(null),
  };
  actors.set(id, actor);
}
const makeParty = (/** @type {string} */ id, /** @type {string[]} */ members, mode = "together") => Object.assign(settings.formations, {
  [id]: { id, name: id, members: members.map((actorId) => ({ id: actorId, actorId })), travel: { mode, day: { kind: "camp" }, dayCount: 0 } },
});

/** A card that holds an encounter of the night until its hour. */
function met(/** @type {string} */ party, /** @type {number} */ hour) {
  /** @type {CardFlags} */
  const flags = { encounter: { formationId: party, night: true }, restMet: { entry: { kind: "encounter", summary: "encounterJudge" }, party, at: hour } };
  cards.push(judgeCard({ whisper: ["gm"], flags: { "acks-extras": flags } }));
  return flags;
}
async function ask(/** @type {string} */ party, /** @type {string} */ who) {
  const asked = await askNightRest({ id: party }, {}, users.find(({ id }) => id === who));
  await settle();
  return asked;
}

function playAs(/** @type {Who | undefined} */ user) {
  Object.assign(game, { user });
}
const t = testRound(() => {
  settings.formations = {};
  settings.tableCount = {};
  settings.automateTableTime = true;
  settings.advanceWorldTime = true;
  actors.clear();
  cards.length = 0;
  chat.length = 0;
  advances.length = 0;
  kept.clear();
  users = [person("gm", true, true), person("anna"), person("carl"), person("dora")];
  playAs(users[0]);
  world.worldTime = 22 * HOUR;
  makeActor("livia", ["anna"]);
  makeActor("marcus", ["carl"]);
  makeActor("balbus", []);
  makeActor("drusus", ["dora"]);
  makeParty("hill", ["livia", "marcus"]);
  makeParty("river", ["drusus"]);
});

await t("everybody connected who plays in any party is asked, once each, and the clock moves once", async () => {
  await ask("hill", "anna");
  assert.deepEqual(tableSeats("hill").players.map(({ id }) => id), ["anna", "carl", "dora"]);
  assert.deepEqual(count().answers, { anna: "yes" });
  await press("carl", "yes");
  assert.equal(phase(), "asking", "the other party has not agreed");
  await press("dora", "yes");
  assert.equal(phase(), "running");
  await run(7.5);
  assert.deepEqual([phase(), advances.length], ["running", 0], "no write while the hours run");
  await run(1);
  assert.equal(TC.countNow(), null);
  assert.deepEqual([advances.reduce((a, b) => a + b, 0), world.worldTime], [8 * HOUR, 30 * HOUR]);
  assert.deepEqual([daysOf("hill"), daysOf("river")], [1, 0], "only the resting party's day closes");
});

await t("not yet holds it, a player who leaves is no longer waited for, and one who joins is", async () => {
  await ask("hill", "anna");
  await press("dora", "no");
  await press("carl", "yes");
  assert.equal(phase(), "asking");
  seat(3).active = false;
  call("userConnected", users[3], false);
  await settle();
  assert.equal(phase(), "running", "the river party has nobody left to ask");
  assert.deepEqual(tableSeats("hill").away, ["river"]);
  await press("gm", "stop");
  await press("anna", "more");
  users.push(person("eve"));
  makeActor("felix", ["eve"]);
  makeParty("hill", ["livia", "marcus", "felix"]);
  await press("carl", "yes");
  assert.equal(phase(), "asking", "the new player is asked too");
  await press("eve", "yes");
  assert.equal(phase(), "running");
});

await t("a character nobody connected plays is the Judge's to answer for, and the Judge may start at once", async () => {
  makeParty("hill", ["livia", "balbus"]);
  delete settings.formations["river"];
  await ask("hill", "anna");
  assert.deepEqual(L.askedKeys(tableSeats("hill"), "anna"), ["anna", "judge"]);
  await press("anna", "start");
  assert.equal(phase(), "asking", "a player cannot start it");
  await press("gm", "hours", { hours: 12 });
  assert.deepEqual([count().seconds, count().answers], [12 * HOUR, {}], "other hours are another question");
  await press("gm", "start");
  await run(12.5);
  assert.deepEqual([TC.countNow(), world.worldTime], [null, 34 * HOUR]);
});

await t("only a seat that was asked may press, and nobody else's count is touched", async () => {
  users.push(person("guest"));
  await ask("hill", "anna");
  await press("guest", "no");
  await press("guest", "withdraw");
  await press("carl", "withdraw");
  assert.deepEqual([phase(), count().answers], ["asking", { anna: "yes" }]);
  await ask("river", "dora");
  assert.equal(count().party, "hill", "one question at a time");
  await press("anna", "withdraw");
  assert.equal(TC.countNow(), null);
});

await t("the count stops at what is met, on whole hours, and no player's record says so before", async () => {
  await ask("hill", "anna");
  const card = met("hill", 25 * HOUR);
  await press("gm", "start");
  await run(2.5);
  assert.doesNotMatch(JSON.stringify([settings.tableCount, settings.formations]), /encounterJudge|restMet|90000/u);
  assert.equal(phase(), "running");
  await run(1);
  assert.deepEqual([phase(), L.inHours(L.passed(count())), world.worldTime, advances.length], ["stopped", 3, 25 * HOUR, 1]);
  assert.equal(card.restMet, null);
  assert.equal(card.restMetAt, 25 * HOUR, "the Judge's window links the card now");
  assert.equal(daysOf("hill"), 0);
  await press("gm", "more");
  await press("gm", "start");
  await run(5.5);
  assert.deepEqual([TC.countNow(), world.worldTime, daysOf("hill")], [null, 30 * HOUR, 1]);
});

await t("a journey's night is thrown for once, before its hours run, and its hour is only on the Judge's card", async () => {
  registerTable({ id: "travel", source: { book: "invented" }, tables: { encounterFrequency: { restingNight: { unsettled: { kind: "perPeriod", hours: 12 } } } } }, { priority: PRIORITY.WORLD, source: "test" });
  registerTable({ id: "encounters", source: { book: "invented" }, tables: {
    "territory": { unsettled: [{ min: null, max: null, outcome: "monster" }] },
    "monsters.grassland": { common: [{ min: null, max: null, name: "QQ Prowler" }], uncommon: [{ min: null, max: null, name: "QQ Prowler" }] },
  } }, { priority: PRIORITY.WORLD, source: "test" });
  settings.travelEncounters = true;
  makeParty("hill", ["livia", "marcus"], "journey");
  Object.assign(settings.formations["hill"]?.travel ?? {}, { territory: "unsettled", terrain: "grassland" });
  await ask("hill", "anna");
  assert.equal(cards.length, 0, "nothing is thrown while the table is asked");
  await press("gm", "start");
  const thrown = cards.filter((card) => card.flags?.["acks-extras"].encounter);
  assert.equal(thrown.length, 1);
  const { restMet, encounter } = /** @type {Required<Card>} */ (thrown[0]).flags["acks-extras"];
  assert.equal(encounter.night, true);
  assert.ok(restMet && restMet.at > 22 * HOUR && restMet.at < 30 * HOUR);
  assert.doesNotMatch(JSON.stringify([settings.tableCount, settings.formations]), /Prowler|restMet/u);
  for (let n = 0; n < 4; n++) {
    await run(9);
    if (!TC.countNow()) break;
    await press("gm", "more");
    await press("gm", "start");
  }
  assert.deepEqual([TC.countNow(), world.worldTime, daysOf("hill")], [null, 30 * HOUR, 1]);
  assert.equal(cards.filter((card) => card.flags?.["acks-extras"].encounter.night).length, 1, "the day's close throws for the night no second time");
});

await t("the Judge moves the stop, and a player cannot", async () => {
  await ask("hill", "anna");
  met("hill", 25 * HOUR);
  await press("gm", "start");
  await press("anna", "moveStop", { at: 29 * HOUR });
  await press("gm", "moveStop", { at: 27 * HOUR });
  await run(4.5);
  assert.equal(phase(), "running");
  await run(1);
  assert.equal(world.worldTime, 27 * HOUR);
});

await t("any asked player stops it at the last whole hour, and the Judge ends it there", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  await run(3.5);
  await press("dora", "stop");
  assert.deepEqual([phase(), world.worldTime], ["stopped", 25 * HOUR]);
  await press("anna", "end");
  assert.equal(phase(), "stopped", "ending is the Judge's");
  await press("gm", "end");
  assert.deepEqual([TC.countNow(), world.worldTime, daysOf("hill")], [null, 25 * HOUR, 0]);
});

await t("a fight's first round and a pause stop it", async () => {
  for (const [hook, args] of /** @type {[string, unknown[]][]} */ ([["pauseGame", [true]], ["updateCombat", [{}, { round: 1 }]]])) {
    settings.tableCount = {};
    world.worldTime = 22 * HOUR;
    await ask("hill", "anna");
    await press("gm", "start");
    await run(2.5);
    call(hook, ...args);
    await settle();
    assert.deepEqual([phase(), world.worldTime], ["stopped", 24 * HOUR], hook);
  }
});

await t("a Judge who reloads finds the count at the hour it was, not run out", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  await run(3);
  const before = TC.runSeconds(count());
  seat(0).active = false;
  mock.timers.tick(200);
  TC.runSeconds(count());
  playAs(users[1]);
  await run(10);
  assert.ok(TC.runSeconds(count()) <= before + HOUR, "the players' hours stand still");
  assert.equal(phase(), "running");
  seat(0).active = true;
  playAs(users[0]);
  call("ready");
  await settle();
  assert.ok(Math.abs(TC.runSeconds(count()) - before) <= HOUR);
  await run(5.5);
  assert.deepEqual([TC.countNow(), world.worldTime], [null, 30 * HOUR]);
});

await t("hours the clock is moved by while a party rests are hours it rested", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  await run(2.2);
  await world.advance(HOUR);
  await run(1);
  await press("anna", "stop");
  assert.deepEqual([count().legs, world.worldTime], [[{ from: 22 * HOUR, to: 23 * HOUR }, { from: 23 * HOUR, to: 26 * HOUR }], 26 * HOUR]);
  assert.equal(L.left(count()), 4 * HOUR, "the dawn it was asked to is the dawn it wakes at");
});

await t("a caravan's day beside a rest closes the resting party's day at its dawn, and the rest adds no hours", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  await run(1);
  for (const hours of [3, 5, 24]) await world.advance(hours * HOUR);
  await settle();
  await run(0.5);
  assert.deepEqual([TC.countNow(), world.worldTime, daysOf("hill"), daysOf("river")], [null, 54 * HOUR, 1, 0]);
});

await t("a clock moved past an encounter's hour stops the rest there, and one set back takes no rest away", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  const card = met("hill", 24 * HOUR);
  await world.advance(3 * HOUR);
  await run(0.5);
  assert.deepEqual([phase(), world.worldTime, card.restMet, L.passed(count())], ["stopped", 25 * HOUR, null, 3 * HOUR]);
  await press("anna", "more");
  await press("gm", "start");
  await world.advance(-HOUR);
  await settle();
  assert.deepEqual([L.passed(count()), daysOf("hill")], [3 * HOUR, 0]);
});

await t("a rest nobody ends at a dawn is over once the clock has passed it, and its castings are told", async () => {
  await TC.askTable({ kind: "rest", party: null, by: "judge", who: "gm", seconds: 5 * HOUR, args: { actor: "livia" } });
  await press("gm", "start");
  await world.advance(9 * HOUR);
  await run(0.5);
  assert.deepEqual([TC.countNow(), world.worldTime, chat.length], [null, 31 * HOUR, 1]);
});

await t("a second Judge's browser takes the count over where the first left it", async () => {
  users.push(person("gm2", true, true));
  await ask("hill", "anna");
  await press("gm", "start");
  playAs(users[4]);
  onChange.get("tableCount")?.(count());
  await run(3);
  seat(0).active = false;
  call("userConnected", users[0], false);
  await settle();
  const hours = TC.runSeconds(count()) / HOUR;
  assert.ok(hours > 2 && hours < 4, String(hours));
  await run(5.5);
  assert.deepEqual([TC.countNow(), world.worldTime], [null, 30 * HOUR]);
});

await t("an encounter whose hour went by awake is told to the Judge and stops no later rest", async () => {
  await ask("hill", "anna");
  const card = met("hill", 23 * HOUR);
  world.worldTime = 25 * HOUR;
  await press("gm", "start");
  await run(1.2);
  assert.deepEqual([phase(), card.restMet], ["running", null]);
});

await t("a clock set back leaves nobody waiting for sleep that has yet to happen", async () => {
  const { sleepNeed, sleepOf } = await import("../scripts/classes/casting.mjs");
  const actor = /** @type {Body} */ (actors.get("livia"));
  actor.flags["acks-extras"] = { classes: { rested: { day: 5, by: "bed", time: 126 * HOUR, sleep: [{ from: 121 * HOUR, to: 126 * HOUR }] } } };
  const rule = /** @type {import("../scripts/classes/sleep-logic.mjs").SleepRule} */ (sleepNeed());
  assert.deepEqual(sleepCountsFrom(sleepOf(/** @type {never} */ (actor), rule.need), 22 * HOUR, rule), { at: 22 * HOUR, sleep: 5 * HOUR });
});

await t("the switch off, or a clock the module may not move, asks nobody", async () => {
  settings.advanceWorldTime = false;
  assert.equal(await ask("hill", "anna"), false);
  assert.equal(TC.countNow(), null);
});

await t("sleep counts for no more than the need in a day, and the hours before a break are kept", () => {
  const rule = { need: 5 * HOUR, day: 24 * HOUR };
  const span = (/** @type {number} */ from, /** @type {number} */ to) => ({ from: from * HOUR, to: to * HOUR });
  const first = weighSleep({ counted: [], restoredAt: null }, [span(22, 27)], rule);
  assert.equal(first.restoredAt, 27 * HOUR);
  assert.equal(weighSleep(first, [span(30, 35)], rule).restoredAt, null, "the same day again gives nothing");
  assert.deepEqual(sleepCountsFrom(first, 30 * HOUR, rule), { at: 46 * HOUR, sleep: 5 * HOUR });
  const broken = weighSleep({ counted: [], restoredAt: null }, [span(22, 25)], rule);
  assert.equal(broken.restoredAt, null);
  assert.equal(weighSleep({ ...broken, restoredAt: null }, [span(26, 28)], rule).restoredAt, 28 * HOUR);
});

await t("a clock moved while the table is asked puts the question anew, with the hours to the next dawn", async () => {
  await ask("hill", "anna");
  const put = count().id;
  await world.advance(3 * HOUR);
  await settle();
  assert.deepEqual([phase(), count().seconds, count().answers], ["asking", 5 * HOUR, {}]);
  assert.equal(await TC.pressCount({ op: "yes", id: put, requestUserId: "carl" }), false, "an answer to the old question is none to this one");
  await press("carl", "yes");
  await world.advance(5 * HOUR);
  await settle();
  assert.deepEqual([phase(), count().seconds, count().answers], ["asking", 24 * HOUR, {}], "the dawn went by with nobody asleep: the next is a day on");
  await press("gm", "hours", { hours: 6 });
  await press("anna", "yes");
  await world.advance(HOUR);
  await settle();
  assert.deepEqual([count().seconds, count().answers], [6 * HOUR, { anna: "yes" }], "the Judge's own hours stand");
  await press("gm", "start");
  await run(6.5);
  assert.deepEqual([TC.countNow(), world.worldTime, daysOf("hill")], [null, 37 * HOUR, 1]);
});

await t("a dawn that goes by while the table is asked ends the resting party's day once, and nobody has slept", async () => {
  await ask("hill", "anna");
  await world.advance(7 * HOUR);
  await settle();
  assert.equal(daysOf("hill"), 0, "the dawn is still to come");
  await world.advance(2 * HOUR);
  await settle();
  assert.deepEqual([phase(), daysOf("hill"), daysOf("river"), world.worldTime], ["asking", 1, 0, 31 * HOUR], "the clock is left where the other hand put it");
  const { fatigue, survival } = /** @type {{fatigue?: {sleeplessDays: number}, survival?: {noFoodRun: number}}} */ (actors.get("livia")?.flags["acks-extras"] ?? {});
  assert.deepEqual([fatigue?.sleeplessDays, survival?.noFoodRun], [1, 1], "the day's meals are reckoned, and the night is one without sleep");
  await world.advance(HOUR);
  await settle();
  assert.equal(daysOf("hill"), 1, "no other dawn, no other day");
  await press("gm", "hours", { hours: 6 });
  await press("gm", "start");
  await run(6.5);
  assert.deepEqual([TC.countNow(), daysOf("hill")], [null, 1], "the dawn that ended the day ends no second one");
});

await t("a party whose day another hand closed at that dawn is not closed twice, and the next dawn counts again", async () => {
  await ask("hill", "anna");
  hill().travel.dayCount = 1;
  await world.advance(8 * HOUR);
  await settle();
  assert.equal(daysOf("hill"), 1);
  await world.advance(24 * HOUR);
  await settle();
  assert.equal(daysOf("hill"), 2);
});

await t("a rest stopped and asked again ends one day at a dawn the question stands through", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  await run(2.2);
  await press("anna", "stop");
  await press("anna", "more");
  await world.advance(9 * HOUR);
  await settle();
  assert.deepEqual([phase(), daysOf("hill")], ["asking", 1]);
  await press("gm", "hours", { hours: 3 });
  await press("gm", "start");
  await run(3.5);
  assert.deepEqual([TC.countNow(), daysOf("hill")], [null, 1]);
});

await t("a night broken off before the dawn went by is without sleep short of the need, and slept once it is met", async () => {
  const sleepless = () => /** @type {{sleeplessDays: number} | undefined} */ (actors.get("livia")?.flags["acks-extras"]?.["fatigue"])?.sleeplessDays;
  for (const [hours, nights] of [[3, 1], [6, 0]]) {
    makeActor("livia", ["anna"]);
    makeParty("hill", ["livia", "marcus"]);
    settings.tableCount = {};
    world.worldTime = 22 * HOUR;
    await ask("hill", "anna");
    await press("gm", "start");
    await run(Number(hours) + 0.2);
    await press("anna", "stop");
    await press("anna", "more");
    await world.advance(9 * HOUR);
    await settle();
    assert.deepEqual([phase(), daysOf("hill"), sleepless()], ["asking", 1, nights], `${hours} hours slept`);
  }
});

await t("a clock set back past the dawn that ended the day ends no second day at it", async () => {
  await ask("hill", "anna");
  await world.advance(9 * HOUR);
  await settle();
  await world.advance(-8 * HOUR);
  await settle();
  await press("gm", "start");
  await run(7.5);
  assert.deepEqual([TC.countNow(), world.worldTime, daysOf("hill")], [null, 30 * HOUR, 1]);
});

await t("End day aboard a ship is asked in words for sailing, and ashore in words for resting", async () => {
  const asked = () => TC.kindOf(count()).words(count()).ask.split(" ", 1)[0];
  await ask("hill", "anna");
  assert.equal(asked(), "ACKS-FORMATION.restCount.ask.other");
  makeActor("petrel", []);
  Object.assign(/** @type {object} */ (actors.get("petrel")), { type: "acks-extras.vehicle", system: { kind: "sea" } });
  for (const id of ["livia", "marcus"]) Object.assign(/** @type {Body} */ (actors.get(id)).flags, { "acks-extras": { attachedTo: { uuid: "Actor.petrel", role: "passenger" } } });
  assert.equal(asked(), "ACKS-FORMATION.restCount.sea.ask.other");
});

await t("a dungeon's turns beside the question leave the answers, until an hour of them has gone by", async () => {
  await ask("hill", "anna");
  for (let turn = 1; turn <= 5; turn++) {
    await world.advance(600);
    await settle();
    assert.deepEqual([count().seconds, count().answers], [8 * HOUR - turn * 600, { anna: "yes" }]);
  }
  await world.advance(600);
  await settle();
  assert.deepEqual([count().seconds, count().answers], [7 * HOUR, {}]);
});

await t("sleep a sheet asked for keeps its hours and its answers when the clock is moved", async () => {
  await TC.askTable({ kind: "rest", party: null, by: "judge", who: "gm", seconds: 5 * HOUR, args: { actor: "livia" } });
  await press("anna", "yes");
  const { answers } = count();
  await world.advance(2 * HOUR);
  await settle();
  assert.deepEqual([count().seconds, count().answers, count().from], [5 * HOUR, answers, 24 * HOUR]);
});

await t("a clock moved while the night's dice are thrown, or as the hours end, is counted once", async () => {
  await ask("hill", "anna");
  // The move lands inside the start, before the record says the hours run.
  const started = TC.pressCount({ op: "start", id: count().id, requestUserId: "gm" });
  await Promise.resolve();
  void world.advance(2 * HOUR);
  await started;
  await settle();
  assert.deepEqual([phase(), L.passed(count()) + L.left(count()), count().from + L.left(count())], ["running", 8 * HOUR, 30 * HOUR]);
  await run(5);
  const last = count().from + L.left(count());
  mock.timers.tick(L.PACE);
  void world.advance(HOUR);
  await settle();
  await run(1);
  assert.deepEqual([TC.countNow(), last, world.worldTime, daysOf("hill")], [null, 30 * HOUR, 30 * HOUR, 1]);
});

await t("the hours stay on every screen until the clock has moved", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  /** @type {[string | null, number][]} */
  const seen = [];
  const told = onChange.get("tableCount");
  onChange.set("tableCount", (value) => {
    seen.push([phase(), world.worldTime]);
    told?.(value);
  });
  try {
    await run(8.5);
  } finally {
    if (told) onChange.set("tableCount", told);
  }
  assert.deepEqual(seen[0], ["ending", 22 * HOUR]);
  assert.ok(seen.slice(1).length > 0 && seen.slice(1).every(([is, at]) => is === null && at === 30 * HOUR), JSON.stringify(seen));
});

await t("a Judge's page that closed while it wrote the end leaves no window standing", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  settings.tableCount = { ...count(), phase: "ending" };
  call("userConnected", users[0], true);
  await settle();
  assert.equal(TC.countNow(), null);
  settings.tableCount = {};
  assert.equal(await ask("hill", "anna"), true);
  assert.equal(phase(), "asking");
});

await t("what is passed and what is left add up to the whole that is shown", () => {
  const way = /** @type {import("../scripts/lib/table-count-logic.mjs").Count} */ (/** @type {unknown} */ ({ seconds: 11.94 * HOUR, legs: [{ from: 0, to: 9.16 * HOUR }] }));
  assert.deepEqual([L.inHours(L.passed(way)), L.hoursLeft(way), L.inHours(way.seconds)], [9.2, 2.7, 11.9]);
});

/** A row of hexes 6 miles across, or a map with no grid, and the hill party's token in its first. */
function hexToken(/** @type {"hex" | "gridless"} */ kind = "hex") {
  const cell = (/** @type {{x: number, y: number}} */ { x }) => ({ i: 0, j: Math.floor(x / 100) });
  const grid = {
    isHexagonal: kind === "hex", isGridless: kind === "gridless", type: kind === "hex" ? 2 : 0, size: 100, sizeX: 100, sizeY: 100, distance: 6, units: "mi",
    getOffset: cell, getCenterPoint: (/** @type {{j: number}} */ { j }) => ({ x: j * 100 + 50, y: 50 }),
    getDirectPath(/** @type {[Point, Point]} */ [a, b]) {
      const [from, to] = [cell(a).j, cell(b).j];
      return Array.from({ length: Math.abs(to - from) + 1 }, (_, n) => ({ i: 0, j: from + n * Math.sign(to - from) }));
    },
    measurePath(/** @type {[Point, Point]} */ [a, b]) {
      const spaces = kind === "hex" ? Math.abs(cell(a).j - cell(b).j) : Math.abs(a.x - b.x) / 100;
      return { distance: spaces * 6, spaces };
    },
  };
  const scene = { id: "map", grid, walls: [], regions: Object.assign([], { get: () => null }), drawings: [], notes: [], getFlag: () => undefined, flags: {}, tokens: Object.assign([], { get: () => token, has: () => true }) };
  const token = {
    id: "tok", uuid: "token", parent: scene, x: 0, y: 0, width: 1, height: 1, walks: /** @type {number[]} */ ([]), stuckAt: Infinity,
    getFlag: () => "hill", testUserPermission: (/** @type {Who} */ user) => user.isGM || user.id === "anna",
    async update(/** @type {{x: number, y: number}} */ { x, y }, /** @type {Record<string, unknown>} */ options = {}) {
      Object.assign(token, { x: Math.min(x, token.stuckAt), y });
      token.walks.push(token.x);
      void onPartyTokenMoved(token, "hill", { x: token.x, y }, { primary: true, pace: /** @type {never} */ (paceOfWalk(options)) });
      await Promise.resolve();
    },
  };
  Object.assign(tokenNow, { token, scene });
  return token;
}

/** The hill party on a journey at eight in the morning, two miles an hour and eight hours a day. */
function journey(/** @type {"hex" | "gridless"} */ kind = "hex") {
  registerTable({ id: "travel", source: { book: "invented" }, tables: { expedition: { feetPerMilePerDay: 5, dedicatedHours: 8, forcedHours: 12, ancillaryHours: 4 } } }, { priority: PRIORITY.WORLD, source: "test" });
  world.worldTime = 8 * HOUR;
  settings.travelEncounters = false;
  makeParty("hill", ["livia", "marcus"], "journey");
  Object.assign(hill(), { tokenId: "tok", sceneId: "map", clock: { lastPosition: { x: 0, y: 0 } } });
  Object.assign(hill().travel, { territory: "unsettled", day: { kind: "march" } });
  return hexToken(kind);
}
/** A hand draws the token along these corners; whether the move was held back. */
async function drag(/** @type {ReturnType<typeof hexToken>} */ token, /** @type {Point[]} */ corners, method = "dragging", who = "anna") {
  playAs(users.find(({ id }) => id === who));
  const said = call("preMoveToken", token, { method, passed: { waypoints: corners.slice(0, 1) }, pending: { waypoints: corners.slice(1) } });
  // The press crosses to the Judge's client.
  playAs(users[0]);
  await settle();
  return said.includes(false);
}
const at = (/** @type {number} */ n) => ({ x: n * 100, y: 0 });

await t("a drawn way asks the table and goes hex by hex, the clock written once a hex", async () => {
  const token = journey();
  assert.equal(await drag(token, [at(2)]), true);
  assert.deepEqual([phase(), count().seconds, count().by, token.x, world.worldTime], ["asking", 6 * HOUR, "anna", 0, 8 * HOUR]);
  await press("carl", "yes");
  await press("dora", "yes");
  assert.equal(phase(), "running");
  await run(2.5);
  assert.deepEqual([token.x, advances.length], [0, 0]);
  await run(1);
  assert.deepEqual([token.x, world.worldTime, phase()], [100, 11 * HOUR, "running"]);
  await run(3);
  assert.deepEqual([token.walks, world.worldTime, TC.countNow(), advances], [[100, 200], 14 * HOUR, null, [3 * HOUR, 3 * HOUR]]);
  assert.equal(hill().travel.day.miles, 12);
});

await t("a player alone at the table asks the Judge, to rest and to travel, and nothing starts by itself", async () => {
  makeParty("hill", ["livia"]);
  delete settings.formations["river"];
  await ask("hill", "anna");
  assert.deepEqual([phase(), L.askedKeys(tableSeats("hill"), "anna")], ["asking", ["anna", "judge"]]);
  await press("gm", "yes");
  assert.equal(phase(), "running");
  await press("anna", "stop");
  await press("anna", "more");
  assert.equal(phase(), "asking", "going on is a question too");
  settings.tableCount = {};
  const token = journey();
  makeParty("hill", ["livia"], "journey");
  Object.assign(hill(), { tokenId: "tok", sceneId: "map", clock: { lastPosition: { x: 0, y: 0 } } });
  Object.assign(hill().travel, { territory: "unsettled", day: { kind: "march" } });
  await drag(token, [at(2)]);
  assert.deepEqual([phase(), token.x], ["asking", 0]);
  await press("gm", "yes");
  assert.equal(phase(), "running");
});

await t("a way of less than an hour, a paused clock, another's move and the switch off ask nobody", async () => {
  const token = journey();
  assert.equal(await drag(token, [{ x: 40, y: 0 }]), false, "inside the hex");
  assert.equal(await drag(token, [at(2)], "api"), false);
  hill().clock.pausedBy = "judge";
  assert.equal(await drag(token, [at(2)]), false);
  hill().clock.pausedBy = null;
  hill().travel.mode = "delve";
  assert.equal(await drag(token, [at(2)]), false);
  hill().travel.mode = "journey";
  settings.advanceWorldTime = false;
  assert.equal(await drag(token, [at(2)]), false);
  settings.advanceWorldTime = true;
  assert.equal(TC.countNow(), null);
  const open = journey("gridless");
  assert.equal(await drag(open, [{ x: 20, y: 0 }]), true);
  await run(0.5);
  assert.deepEqual([TC.countNow(), open.x, world.worldTime], [null, 20, 8 * HOUR + 0.6 * HOUR], "a short way is walked at once");
});

await t("a stop leaves the party in the last hex, and going on takes the rest of the way", async () => {
  const token = journey();
  await drag(token, [at(1), at(2)]);
  await press("gm", "start");
  await run(4.5);
  await press("dora", "stop");
  assert.deepEqual([phase(), token.x, world.worldTime, L.passed(count()), count().halted], ["stopped", 100, 11 * HOUR, 3 * HOUR, "dora"]);
  await press("anna", "more");
  assert.equal(count().seconds, 6 * HOUR);
  await press("gm", "start");
  await run(3.5);
  assert.deepEqual([token.x, world.worldTime, TC.countNow()], [200, 14 * HOUR, null]);
});

await t("the walk stops in the hex something is met in, and no player's record says so before", async () => {
  const token = journey();
  settings.travelEncounters = true;
  registerTable({ id: "travel", source: { book: "invented" }, tables: { expedition: { feetPerMilePerDay: 5, dedicatedHours: 8, forcedHours: 12, ancillaryHours: 4 }, encounterFrequency: { travel: { unsettled: { kind: "perHex", miles: 6 } } } } }, { priority: PRIORITY.WORLD, source: "test" });
  registerTable({ id: "encounters", source: { book: "invented" }, tables: {
    "territory": { unsettled: [{ min: null, max: null, outcome: "monster" }] },
    "monsters.grassland": { common: [{ min: null, max: null, name: "QQ Prowler" }], uncommon: [{ min: null, max: null, name: "QQ Prowler" }] },
  } }, { priority: PRIORITY.WORLD, source: "test" });
  await drag(token, [at(3)]);
  await press("gm", "start");
  assert.equal(cards.length, 0, "nothing is thrown before the hex is entered");
  await run(3.5);
  assert.deepEqual([phase(), token.x, world.worldTime], ["stopped", 100, 11 * HOUR]);
  assert.ok(TC.kindOf(count()).card(count()), "the Judge's window links the card");
  assert.doesNotMatch(JSON.stringify([settings.tableCount]), /Prowler/u);
});

await t("the day's march over stops it once, and End day asks for the rest in its place", async () => {
  const token = journey();
  await drag(token, [at(5)]);
  await press("gm", "start");
  await run(9.5);
  assert.deepEqual([phase(), token.x, world.worldTime, spent().spent], ["stopped", 300, 17 * HOUR, true]);
  await press("anna", "more");
  await press("gm", "start");
  await run(3.5);
  assert.deepEqual([phase(), token.x], ["running", 400], "marching on is not stopped again");
  await press("gm", "stop");
  assert.equal(await ask("hill", "anna"), true);
  assert.deepEqual([phase(), count().kind], ["asking", "rest"]);
});

await t("the Judge's own hours are the pace of the way", async () => {
  const token = journey();
  await drag(token, [at(2)]);
  await press("gm", "hours", { hours: 2 });
  await press("gm", "start");
  await run(1.2);
  assert.deepEqual([token.x, world.worldTime], [100, 9 * HOUR]);
  await press("gm", "stop");
  await press("gm", "more");
  await press("gm", "start");
  await run(1.2);
  assert.deepEqual([token.x, world.worldTime, TC.countNow()], [200, 10 * HOUR, null]);
});

await t("a token that cannot go on, or is taken elsewhere, stops it; a way longer than a day is cut", async () => {
  const token = journey();
  token.stuckAt = 140;
  await drag(token, [at(12)]);
  assert.equal(count().seconds, 24 * HOUR);
  await press("gm", "start");
  await run(7);
  assert.deepEqual([phase(), token.x], ["stopped", 140]);
  await press("gm", "more");
  token.stuckAt = Infinity;
  await press("gm", "start");
  hill().tokenId = "other";
  await run(4);
  assert.equal(phase(), "stopped");
});

await t("a hand cannot move the token while the table is asked, nor another's token send it off", async () => {
  const token = journey();
  await drag(token, [at(2)]);
  const { id } = count();
  assert.equal(await drag(token, [at(1)]), true);
  assert.deepEqual([count().id, token.x], [id, 0]);
  await press("anna", "withdraw");
  await TC.pressCount({ op: "ask", kind: "travel", what: { token: "token", way: [at(2)] }, requestUserId: "carl" });
  assert.equal(TC.countNow(), null, "carl does not own the token");
});

await t("a Judge who reloads after a step was walked finds it walked, not owed again", async () => {
  const token = journey();
  await drag(token, [at(3)]);
  await press("gm", "start");
  await run(1);
  await token.update(at(1));
  await settle();
  const before = structuredClone(count());
  settings.tableCount = { ...before, from: 8 * HOUR, legs: [] };
  call("ready");
  await settle();
  assert.deepEqual([L.passed(count()), count().from, spent().steps?.length], [3 * HOUR, 11 * HOUR, 2]);
  await run(6.5);
  assert.deepEqual([token.x, world.worldTime], [300, 17 * HOUR]);
});

await t("pushing on buys a second stop, where the forced march is over too", async () => {
  const token = journey();
  await drag(token, [at(6)]);
  await press("gm", "start");
  await run(9.5);
  assert.deepEqual([phase(), token.x], ["stopped", 300]);
  hill().travel.day.kind = "forced";
  await press("anna", "more");
  await press("gm", "start");
  await run(3.5);
  assert.deepEqual([phase(), token.x, spent().spent], ["stopped", 400, true]);
});

await t("a token set elsewhere while the hours run is not pulled back: the walk stops and goes on from there", async () => {
  const token = journey();
  await drag(token, [at(3)]);
  await press("gm", "start");
  await run(1);
  await token.update(at(2));
  await settle();
  await run(3.5);
  assert.deepEqual([phase(), token.x, L.left(count())], ["stopped", 200, 3 * HOUR]);
  await press("gm", "more");
  await press("gm", "start");
  await run(3.5);
  assert.deepEqual([token.x, TC.countNow(), hill().travel.day.miles], [300, null, 18]);
});

await t("a map with no grid is walked an hour at a time", () => {
  const token = hexToken("gridless");
  assert.deepEqual(stepsOf(token, at(0), [at(1)], (a, b) => (Math.abs(a.x - b.x) / 100) * 2.5).map(({ x }) => x), [33, 67, 100]);
});

await t("a Judge's page that learns late that it leads sets the count going again, and a Stop waits for that", async () => {
  await ask("hill", "anna");
  await press("gm", "start");
  await run(3);
  /** @type {Listener[]} */
  const ears = [];
  const socket = { connected: true, io: {}, on: (/** @type {string} */ name, /** @type {Listener} */ fn) => (name === "module.x" ? ears.push(fn) : null), emit: (/** @type {string} */ _c, /** @type {unknown} */ data) => {
    for (const fn of ears) fn(data, "gm");
  } };
  Object.assign(game, { socket, view: "game" });
  Object.assign(globalThis, { window: { addEventListener: Stub } });
  mock.timers.tick(6 * L.PACE);
  joinSeatElection({ channel: "module.x" });
  call("ready");
  await settle();
  assert.ok(TC.runSeconds(count()) <= 4 * HOUR, "the Judge's own screen stands still too");
  const stop = TC.pressCount({ op: "stop", id: count().id, requestUserId: "anna" });
  mock.timers.tick(3100);
  await settle();
  await stop;
  assert.deepEqual([phase(), world.worldTime], ["stopped", 25 * HOUR], "neither the time away nor the wait has passed");
  await press("anna", "more");
  await press("gm", "start");
  await run(5.5);
  assert.deepEqual([TC.countNow(), world.worldTime], [null, 30 * HOUR]);
});

console.log(`\ntest-table-count: all ${passed} checks passed`);
