// @ts-check
/**
 * The hiring boards of a market, driven through the one door every press takes: one fee and one throw for a search
 * two boards make, the free wait and the take-over, a search that runs out its paid week, no second throw in a month,
 * and what a place offers, openly or hidden. Every figure and name is invented.
 *
 * Run: node tools/test-hiring-boards.mjs
 */
import assert from "node:assert";
import { CALENDAR, DAY, MONTH_DAYS } from "./time-unit-fixture.mjs";
import { echoWords, hiringHere, marketFoundry, statedTables } from "./foundry-mock.mjs";
import { holding, testAsync } from "./suite.mjs";

/** @typedef {import("../scripts/henchmen/engine/boards.mjs").Answer} Answer */
/** @typedef {import("../scripts/henchmen/engine/boards.mjs").Place} Place */
/** @typedef {import("../scripts/henchmen/engine/boards.mjs").Posting} Posting */
/** @typedef {import("../scripts/henchmen/rules/searches.mjs").Spec} Spec */
/** @typedef {import("../scripts/henchmen/rules/offers.mjs").Offer} Offer */
/** @typedef {{id?: string, name?: string, segment: string, status: string, level?: number, quantity: number, wageGp?: number, foundBy?: string, privateToUuid: string, networkFor?: string, refusals?: object[], availableFromTime?: number}} Head */
/** @typedef {{marketRolls: {segment: string, total: number}[], directedRolls: {time: number, total: number}[], candidates: Head[], postings: Posting[], offers: Offer[], blockedClasses: string[], hiddenClasses: string[], rarityOverrides: {classKey: string, rarity: string}[]}} Lists */
/** @typedef {Omit<Place, "system"> & {system: Lists, update: (changes: Record<string, unknown>) => Promise<unknown>}} Town */
/** @typedef {{id: string, isGM: boolean, name: string, character?: Person | undefined}} Seat */

const WEEK = 7 * DAY;
const FEE = 6;
const nothing = () => undefined;

/**
 * @param {string} id
 * @param {number} level
 */
const person = (id, level) => ({ id, uuid: `Actor.${id}`, name: id, type: "character", isOwner: true, system: { details: { level } }, effects: [], items: [], getFlag: nothing, flags: {}, testUserPermission: (/** @type {Seat} */ user) => user.isGM || user.id === id.slice(0, 1) });
/** @typedef {ReturnType<typeof person>} Person */
/** @type {<T extends {id: string}>(rows: T[]) => T[] & {get: (id: string) => T | undefined}} */
const collection = (rows) => Object.assign(rows, { get: (/** @type {string} */ id) => rows.find((row) => row.id === id) });
const people = collection([person("a1", 5), person("a2", 2), person("b1", 5), person("c1", 5)]);
const player = (/** @type {string} */ id) => ({ id, name: `Player ${id}`, isGM: false, character: people.get(`${id}1`) });
/** @type {Seat} */
const JUDGE = { id: "gm", isGM: true, name: "Judge" };
const [ANN, BEA, CAL] = [player("a"), player("b"), player("c")];
const users = Object.assign(collection([JUDGE, ANN, BEA, CAL]), { activeGM: JUDGE });

let ids = 0;
/** @type {{whisper: string[], content: string}[]} */
const cards = [];
/** @type {string[]} */
const said = [];
let throws = 0;
/** @type {[string, number][]} */
let paid = [];
/** @type {Set<string>} */
const broke = new Set();
/** @type {Map<string, boolean>} */
const switches = new Map();
/** @type {Town} */
let town;
const clock = { worldTime: 0, calendar: CALENDAR };
const table = {
  i18n: { ...echoWords, lang: "en" }, user: JUDGE, users, actors: people, time: clock, modules: new Map(), packs: [], items: [],
  settings: { get: (/** @type {string} */ _scope, /** @type {string} */ key) => switches.get(key) ?? (key === "playerMarketVisibility" ? "owned" : true), register: nothing },
};
const mock = marketFoundry();
Object.assign(mock.utils, { randomID: () => `id${ids++}` });
const byUuid = (/** @type {string} */ uuid) => (uuid === "Actor.place" ? town : people.find((one) => one.uuid === uuid) ?? null);

/** Dice that come up as the number they are written as. */
class PlainRoll {
  /** @type {object[]} */
  terms = [];
  /** @type {object[]} */
  dice = [];

  constructor(/** @type {string} */ formula) {
    this.formula = formula;
    this.total = Number(formula);
  }

  evaluate() {
    throws++;
    return Promise.resolve(this);
  }

  render() {
    return Promise.resolve("");
  }
}

const cells = (/** @type {string} */ text) => Array.from({ length: 6 }, () => text);
const RARITIES = ["ubiquitous", "common", "uncommon", "rare", "veryRare", "extremelyRare", "legendary"];
const TABLES = {
  "availability.arrivalProse": { firstShare: 0.5, secondShare: 0.25, secondMin: 1 },
  "availability.searchFees": { byMarketClass: { 3: String(FEE) } },
  "availability.henchmanAvailability": { rows: [1, 2, 3, 4].map((level) => ({ level, wage: 10 * level, byMarketClass: cells("8") })) },
  "availability.mercenaryAvailability": { rows: [{ type: "plain", byMarketClass: cells("4") }, { type: "sandy", desert: true, byMarketClass: cells("4") }, { type: "absent", byMarketClass: cells("-") }] },
  "availability.specialistAvailability": { rows: [{ type: "expert", wage: 5, wageUnit: "month", byMarketClass: cells("2") }] },
  "rarity.classRarityTables": { variants: { default: { tiers: { common: ["Alpha"], rare: ["Beta"], legendary: ["Gamma"] } } } },
  "rarity.rarityAvailability": { rows: RARITIES.map((rarity) => ({ rarity, byMarketClass: cells("2") })) },
  "rarity.specificQualificationMods": { levelPerAbove1: 1, cpPerRank: 1, commissionedShift: 1, gpRank1: "common", gpRank2: "rare", gpRank3: "legendary" },
  "wages.employerLevelCap": { rungs: [{ min: 1, max: 3, cap: 1 }, { min: 4, max: null, cap: 3, perLevel: 0 }] },
  "people.cultures": { list: { hill: { label: "Hill", male: ["Aro", "Bel"], female: ["Cia"] } } },
  "wages.mercenaryWages": { rows: [{ type: "plain", wages: { man: 3 } }] },
};
/** @param {{from: Person, gp: number}} coin */
function transferCoin({ from, gp }) {
  if (broke.has(from.id)) return Promise.resolve({ ok: false });
  paid.push([from.id, gp]);
  return Promise.resolve({ ok: true });
}
Object.assign(globalThis, {
  foundry: mock, game: table, Roll: PlainRoll,
  CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } },
  Hooks: { once: nothing, on: nothing, off: nothing, callAll: nothing },
  ui: { notifications: { warn: (/** @type {string} */ text) => said.push(text), info: nothing, error: nothing } },
  ChatMessage: { create: (/** @type {typeof cards[number]} */ card) => Promise.resolve(cards.push(card)), getSpeaker: () => ({}) },
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(byUuid(uuid)), fromUuidSync: byUuid,
  acksExtras: { lib: { tables: statedTables(TABLES), money: { transferCoin } } },
});

const { followMarketClass, processLocation, marketView } = await import("../scripts/henchmen/engine/recruitment.mjs");
const { performHere } = await import("../scripts/lib/market-acts.mjs");
const boards = await import("../scripts/henchmen/engine/boards.mjs");
const { countHere, searchKey } = await import("../scripts/henchmen/rules/searches.mjs");
const { refusalOf } = await import("../scripts/henchmen/rules/board-reach.mjs");

/**
 * A market whose month was rolled at 0, holding ten people of each level.
 * @param {object} [market]
 * @returns {Town}
 */
function place(market = {}) {
  const heads = [1, 2, 3].flatMap((level) => Array.from({ length: 10 }, (_, at) => ({ id: `h${level}-${at}`, segment: `henchman:${level}`, kind: "henchman", level, status: "available", monthLong: true, availableFromTime: 0, quantity: 1, privateToUuid: "", highlightFor: "", networkFor: "" })));
  const system = { hasMarket: true, marketClass: 3, monthAnchorTime: 1, marketLog: [], searchLedger: [], specialHires: [], networkRolls: [], directedRolls: [], offers: [], boards: [], postings: [], rarityOverrides: [], blockedClasses: [], hiddenClasses: [],
    marketRolls: [["henchman:1", 10], ["mercenary:plain", 4]].map(([segment, total]) => ({ segment, total, detail: "", monthStartTime: 1 })), candidates: heads, ...market };
  const update = (/** @type {Record<string, unknown>} */ data) => Promise.resolve(Object.assign(system, Object.fromEntries(Object.entries(data).map(([path, value]) => [path.replace("system.market.", ""), value]))));
  return /** @type {Town} */ (/** @type {unknown} */ ({ uuid: "Actor.place", name: "Town", isOwner: true, system: Object.assign(system, { market: system }), update }));
}

/** @type {Spec} */
const fighter = { kind: "henchmanByClass", classKey: "Alpha", level: 2 };
/** @type {Spec} */
const pikes = { kind: "mercenary", troopType: "plain" };
const bare = (/** @type {object} */ answer) => /** @type {Answer} */ (Object.fromEntries(Object.entries(answer).filter(([key]) => key !== "ok")));
/** The town as the module reads it. */
const here = () => /** @type {Place} */ (/** @type {unknown} */ (town));
/**
 * Act as a player's press does on the Judge's seat, with the sender the server names; the answer without its `ok`.
 * @param {string} id
 * @param {string} act
 * @param {object} [args]
 * @param {string} [board]
 */
const as = async (id, act, args = {}, board = `user.${id}`) => bare(await hiringHere(`board.${act}`, town, { boardId: board, args, requestUserId: id }));
/** @type {(act: "press" | "keep" | "set" | "open" | "close", board: string, args?: object, passes?: boolean) => Promise<Answer>} */
const judged = async (act, board, args, passes) => bare(await boards.onBoard(here(), act, board, args, passes));
const press = (/** @type {string} */ id, /** @type {Spec} */ spec, values = {}) => as(id, "press", { spec, values });
const why = async (/** @type {string} */ id, /** @type {Spec} */ spec) => (await press(id, spec)).why?.why;
const at = async (/** @type {number} */ time) => {
  clock.worldTime = time;
  await processLocation(/** @type {never} */ (town), time);
};
const mine = (/** @type {string} */ id) => boards.searchesOf(here(), `user.${id}`);
/** @type {<K extends keyof Posting>(id: string, field: K) => Posting[K][]} */
const each = (id, field) => mine(id).map((one) => one[field]);
const fresh = (/** @type {object} */ market = {}) => {
  town = place(market);
  clock.worldTime = DAY;
  paid = [];
  cards.length = 0;
  broke.clear();
  switches.clear();
  table.user = JUDGE;
};
const foundRows = () => town.system.candidates.filter((c) => c.foundBy === searchKey(fighter));
const found = () => foundRows().length;
const offerId = () => town.system.offers[0]?.id;

// ---- one search, one fee, one throw ----
for (const spec of [fighter, pikes]) {
  fresh();
  assert.deepStrictEqual(await press("a", spec), { waiting: false, posting: { totalAvailable: spec === fighter ? 2 : 4 } }, "the first board pays and throws");
  const thrown = found();
  assert.strictEqual((await press("b", spec)).waiting, true, "the second stands beside it");
  assert.deepStrictEqual(paid, [["a1", FEE]], "one fee, from the first");
  assert.strictEqual(found(), thrown, "and one throw");
  assert.strictEqual(each("b", "status")[0], "waiting", "shown as waiting, not paid for");
  await at(DAY + WEEK);
  assert.deepStrictEqual(paid, [["a1", FEE], ["a1", FEE]], "a week on, the first pays again and the second still nothing");
}

await testAsync("the payer stops: the other pays from the next week, on the same throw", async () => {
  fresh();
  await press("a", fighter);
  await press("b", fighter);
  await press("c", fighter);
  await press("a", fighter);
  assert.strictEqual(each("a", "ending")[0], true, "a second press turns it off at the end of the paid week");
  await at(DAY + WEEK - 1);
  assert.strictEqual(paid.length, 1, "until then nobody pays more");
  const before = found();
  await at(DAY + WEEK);
  assert.deepStrictEqual(paid.at(-1), ["b1", FEE], "the one who waited longest takes over");
  assert.deepStrictEqual([mine("a").length, each("b", "status")[0], each("c", "status")[0]], [0, "active", "waiting"], "and the third waits on");
  assert.strictEqual(found(), before, "with no second throw that month");
  assert.strictEqual(each("b", "since")[0], DAY, "and the search is as old as it was");
  await press("c", fighter);
  assert.strictEqual(mine("c").length, 0, "a waiting board leaves for free");
});

await testAsync("a purse that fails hands on too, down the line in one pass", async () => {
  fresh();
  for (const id of ["a", "b", "c"]) await press(id, fighter);
  broke.add("a1").add("b1");
  await at(DAY + WEEK);
  assert.deepStrictEqual(paid.at(-1), ["c1", FEE], "past two empty purses to the third");
  assert.strictEqual(mine("a").length + mine("b").length, 0, "whose searches are over");
});

await testAsync("several weeks at once: each week has one payer", async () => {
  fresh();
  await press("a", pikes);
  await press("b", pikes);
  await press("a", pikes);
  await at(DAY + 3 * WEEK);
  assert.deepStrictEqual(paid.map(([who]) => who), ["a1", "b1", "b1", "b1"], "the week paid for, then three of the next board's");
});

await testAsync("off and on again in one month throws no more", async () => {
  fresh();
  await press("a", fighter);
  const first = found();
  await press("a", fighter);
  await at(DAY + WEEK);
  assert.strictEqual(mine("a").length, 0, "the search is over");
  await press("a", fighter);
  assert.deepStrictEqual([paid.length, found()], [2, first], "made again it costs its fee and finds no more");
  await press("b", { ...fighter, level: 3 });
  assert.strictEqual(town.system.directedRolls.length, 2, "another level is another search");
  await at(MONTH_DAYS * DAY);
  assert.strictEqual(town.system.directedRolls.every((roll) => roll.time === MONTH_DAYS * DAY), true, "a new month throws again");
});

await testAsync("pressed again before its week is over it goes on, for nothing", async () => {
  fresh();
  for (let n = 0; n < 3; n++) await press("a", fighter);
  assert.deepStrictEqual([mine("a").length, each("a", "ending")[0], paid.length], [1, false, 1]);
});

await testAsync("the take-over is a switch", async () => {
  fresh();
  switches.set("automateSearchTakeover", false);
  const { registerAutomations } = await import("../scripts/lib/automations.mjs");
  registerAutomations();
  await press("a", fighter);
  await press("b", fighter);
  await press("a", fighter);
  await at(DAY + WEEK);
  assert.deepStrictEqual([paid.length, each("b", "status")[0]], [1, "waiting"], "switched off, the other board is asked, not charged");
  await press("b", fighter);
  assert.deepStrictEqual([paid.at(-1)?.[0], each("b", "status").join()], ["b1", "active"], "and a press takes the search over");
});

await testAsync("another hirer on the board", async () => {
  fresh();
  await press("a", { ...fighter, level: 3 });
  await press("a", { ...fighter, level: 1 });
  assert.strictEqual((await as("a", "set", { patch: { hirerUuid: "Actor.b1" } })).error, "not-yours", "nobody hires with another player's character");
  await as("a", "set", { patch: { hirerUuid: "Actor.a2" } });
  assert.deepStrictEqual(each("a", "ending"), [true, false], "a level the new hirer may not hire runs out");
  assert.strictEqual(town.system.candidates.some((c) => c.privateToUuid === "Actor.a1"), false, "whom the board found goes with it");
  await at(DAY + WEEK);
  assert.deepStrictEqual(paid.slice(2), [["a2", FEE]], "and the next fee is the new hirer's");
});

await testAsync("whose board it is", async () => {
  fresh();
  assert.strictEqual((await as("a", "press", { spec: fighter }, "user.b")).error, "not-yours");
  assert.strictEqual((await as("a", "open", { id: "x", name: "Mine" }, "x")).error, "not-yours");
  assert.strictEqual((await as("a", "close", {}, "x")).error, "not-yours");
  assert.strictEqual(await why("a", { ...fighter, level: 4 }), "cap", "nobody searches above the hirer's reach");
  await press("a", fighter, { fee: "1", number: "9" });
  assert.deepStrictEqual([paid[0]?.[1], town.system.directedRolls[0]?.total], [FEE, 2], "a player sets neither the fee nor the number");
  const judge = await judged("press", "user.b", { spec: { ...fighter, level: 1 }, values: { fee: "1", number: "5", once: true } });
  assert.deepStrictEqual([judge.posting?.totalAvailable, paid.at(-1), each("b", "ending")[0]], [5, ["b1", 1], true], "the Judge sets both, for one week");
});

await testAsync("one search's terms and its end: the board's player or the Judge", async () => {
  fresh();
  await press("a", { kind: "henchman", level: 1 });
  const id = each("a", "id")[0] ?? "";
  const keep = (/** @type {string} */ who, postingId = id) => as(who, "keep", { postingId, values: { playersSeeDetails: false, fee: "1" } }, "user.a");
  assert.strictEqual((await keep("b")).error, "not-yours", "another player sets nothing on it");
  assert.strictEqual((await as("b", "press", { spec: { kind: "henchman", level: 1 } }, "user.a")).error, "not-yours", "nor stops it");
  assert.deepStrictEqual([each("a", "playersSeeDetails")[0], each("a", "ending")[0]], [true, false]);
  assert.strictEqual((await keep("a", "gone")).error, "no-posting", "a search that is not there is named");
  await keep("a");
  assert.deepStrictEqual([each("a", "playersSeeDetails")[0], each("a", "status")[0], each("a", "fee")[0]], [false, "active", ""], "its own player shows or hides who is found, the fee stays the Judge's");
  await judged("keep", "user.a", { postingId: id, values: { playersSeeDetails: true } });
  await judged("press", "user.a", { spec: { kind: "henchman", level: 1 } });
  assert.deepStrictEqual([each("a", "playersSeeDetails")[0], each("a", "ending")[0]], [true, true], "the Judge does both on any board");
});

await testAsync("a Judge's board with nobody on it holds nobody else's search up", async () => {
  fresh();
  await judged("open", "judges", { id: "judges", name: "Harbor" });
  await judged("press", "judges", { spec: pikes });
  assert.strictEqual(paid.length, 0, "the fee is shown and not charged");
  assert.strictEqual((await press("a", pikes)).waiting, false, "a player pays for their own");
  assert.strictEqual((await judged("close", "judges")).error, "still-looking");
});

await testAsync("one that waits a month and one that finds people now are two searches", async () => {
  fresh();
  await press("a", fighter, { commissioned: true });
  assert.strictEqual((await press("b", fighter)).waiting, false, "whoever wants them now pays for a throw of their own");
  assert.deepStrictEqual([paid.length, found()], [2, 2]);
  assert.strictEqual((await press("c", fighter, { commissioned: true })).waiting, true, "and two that wait a month share theirs");
  table.user = ANN;
  people.forEach((one) => {
    one.isOwner = one.id.startsWith("a");
  });
  const { shown } = marketView(/** @type {never} */ (town.system.postings));
  assert.strictEqual(foundRows().some((c) => shown(/** @type {never} */ (c))), false, "the month's search does not see whom the other found");
  people.forEach((one) => {
    one.isOwner = true;
  });
  table.user = JUDGE;
  assert.strictEqual((await press("a", pikes, { commissioned: true })).waiting, false);
  assert.strictEqual((await press("b", pikes)).waiting, true, "a troop has no such choice, and is shared either way");
});

await testAsync("nobody left to pay, and one character on two boards", async () => {
  fresh();
  await press("a", fighter);
  await as("a", "set", { patch: { hirerUuid: "" } });
  assert.strictEqual(each("a", "ending")[0], true, "with no hirer the search runs out its paid week");
  assert.strictEqual((await press("a", fighter)).error, "no-hirer", "and is not kept on for nothing");
  await at(DAY + WEEK);
  assert.deepStrictEqual([paid.length, mine("a").length], [1, 0]);

  fresh();
  await judged("open", "rival", { id: "rival", name: "Rival" });
  await judged("set", "rival", { patch: { hirerUuid: "Actor.a1" } });
  await press("a", pikes);
  await judged("press", "rival", { spec: pikes });
  await press("a", pikes);
  await at(DAY + WEEK);
  assert.deepStrictEqual([paid, mine("a").length, boards.searchesOf(here(), "rival")[0]?.status], [[["a1", FEE], ["a1", FEE]], 0, "active"], "one fee a week, and the second board goes on");
});

await testAsync("a payer deleted from the world hands on", async () => {
  fresh();
  await press("a", pikes);
  await press("b", pikes);
  const gone = people.splice(0, 1);
  await at(DAY + WEEK);
  people.unshift(...gone);
  assert.deepStrictEqual([paid.at(-1), each("b", "status")[0]], [["b1", FEE], "active"]);
});

await testAsync("searches made before there were boards", async () => {
  fresh({ postings: [{ id: "old", status: "active", segment: "henchman:1", spec: { kind: "henchman", level: 1 }, employerUuid: "Actor.b1", createdTime: 0, monthStartTime: 1, feesPaid: [{ time: 0, gp: 1 }] }] });
  assert.strictEqual(each("b", "id")[0], "old", "stand on the board of the player whose character pays");
  assert.strictEqual((await press("a", { kind: "henchman", level: 1 })).waiting, true, "and are shared like any other");
});

await testAsync("what the place offers", async () => {
  const offer = (/** @type {Partial<Offer>} */ row) => ({ id: "o", key: "", kind: "", uuid: "", name: "", off: false, number: "", wage: null, hidden: false, ...row });
  fresh({ offers: [offer({ key: "mercenary:plain", off: true })], blockedClasses: ["Alpha"] });
  assert.deepStrictEqual([await why("a", pikes), await why("a", fighter), await why("a", { ...pikes, troopType: "sandy" }), await why("a", { ...pikes, troopType: "absent" })], ["off", "off", "desert", "none"]);
  assert.strictEqual(paid.length, 0, "a search refused costs nothing");
  for (const [passes, told] of /** @type {[boolean, string | undefined][]} */ ([[false, "off"], [true, undefined]])) {
    const answer = await judged("press", "user.a", { spec: fighter }, passes);
    assert.deepStrictEqual([answer.why?.why, answer.passable ?? false, paid.length], [told, !passes, passes ? 1 : 0], "the Judge's plain press is refused too, and only the right click passes it");
  }
  assert.strictEqual(bare(await hiringHere("board.press", town, { boardId: "user.b", args: { spec: fighter }, requestUserId: "b", passes: true })).why?.why, "off", "a player's press that says it passes does not");
  const none = { spec: { ...pikes, troopType: "absent" } };
  assert.deepStrictEqual([(await judged("press", "user.a", none, true)).error, paid.length], ["number-needed", 1], "past a table that finds nobody, a number is asked for before the fee");
  assert.strictEqual((await judged("press", "user.a", { ...none, values: { number: "3" } }, true)).posting?.totalAvailable, 3, "and thrown");
  assert.strictEqual(town.system.candidates.filter((c) => c.segment === "mercenary:absent").reduce((sum, c) => sum + c.quantity, 0), 3, "so that many are in town");
  await at(DAY + 31 * DAY);
  assert.strictEqual(town.system.marketRolls.find((roll) => roll.segment === "mercenary:absent")?.total, 3, "and next month too, while the search stands");

  fresh({ blockedClasses: ["Alpha"], hiddenClasses: ["Alpha"] });
  assert.deepStrictEqual(await press("a", fighter), { waiting: false, posting: { totalAvailable: 0 } }, "hidden, the same search costs its fee and finds nobody");
  assert.strictEqual(paid.length, 1);
  assert.deepStrictEqual(cards.map((card) => card.whisper.toSorted((a, b) => a.localeCompare(b)).join()), ["a,gm", "gm"], "the player's card, and one for the Judge alone");
  assert.doesNotMatch(cards[0]?.content ?? "", /hidden/iu, "the player's says nothing of it");
  assert.match(cards[1]?.content ?? "", /hiddenOff/u);

  const rarer = { rarityOverrides: [{ classKey: "Alpha", rarity: "legendary" }] };
  const reach = { marketClass: 3, cap: 3 };
  assert.strictEqual(refusalOf(fighter, { ...reach, market: rarer })?.why, "legendary", "a rarity told to the players greys what is past it");
  assert.strictEqual(refusalOf(fighter, { ...reach, market: { ...rarer, hiddenClasses: ["Alpha"] } }), null, "a hidden one greys nothing");
  assert.strictEqual(refusalOf({ kind: "henchmanByClass", classKey: "Alpha" }, { ...reach, cap: 0, market: null })?.why, "cap", "nobody of a class is below 1st level");
  fresh({ ...rarer, hiddenClasses: ["Alpha"] });
  assert.strictEqual((await press("a", fighter)).posting?.totalAvailable, 0, "and the search finds nobody");

  fresh({ monthAnchorTime: 0, marketRolls: [], candidates: [], offers: [offer({ key: "mercenary:plain", number: "9" }), offer({ key: "henchman:2", off: true }), offer({ id: "boar", kind: "mercenary", name: "Riders", number: "4", wage: 12, uuid: "Actor.x" })] });
  await at(DAY);
  const totals = Object.fromEntries(town.system.marketRolls.map((roll) => [roll.segment, roll.total]));
  assert.deepStrictEqual([totals["mercenary:plain"], totals["henchman:2"], totals["local:boar"], totals["mercenary:sandy"]], [9, 0, 4, undefined], "own numbers, none, and a kind found only here");
  const riders = town.system.candidates.find((c) => c.segment === "local:boar");
  assert.deepStrictEqual([riders?.name, riders?.wageGp], ["Riders", 12]);
  assert.strictEqual((await press("a", { kind: "mercenary", localId: "boar" })).posting?.totalAvailable, 4);
});

await testAsync("the Judge sets what the place offers, and the players' boards say only what is open", async () => {
  const { writePlaceList } = await import("../scripts/henchmen/engine/market-lists.mjs");
  const { BoardView } = await import("../scripts/henchmen/apps/board-view.mjs");
  fresh();
  const set = (/** @type {string} */ op, /** @type {object} */ args) => writePlaceList(/** @type {never} */ (town), op, args);
  await set("setOffer", { key: "henchman:1", change: { number: "5", id: "stolen" } });
  assert.deepStrictEqual(town.system.offers.map(({ key, number }) => [key, number]), [["henchman:1", "5"]], "its own number is kept");
  await set("setOffer", { key: "henchman:1", change: { number: "" } });
  assert.deepStrictEqual(town.system.offers, [], "and back at the table it is no entry");
  await set("addOffer", { kind: "mercenary", uuid: "Actor.x", name: "Riders" });
  await set("addOffer", { kind: "mercenary", uuid: "Actor.x", name: "Riders" });
  assert.strictEqual(town.system.offers.length, 1, "the same kind is listed once");
  const id = offerId();
  await set("setOffer", { id, change: { hidden: true } });
  await set("setClass", { classKey: "Alpha", rarity: "legendary" });
  await set("setClass", { classKey: " alpha", hidden: true });
  await set("setClass", { classKey: "Only", rarity: "rare", hidden: true });

  const told = (/** @type {Seat} */ seat) => {
    table.user = seat;
    const view = new BoardView(here(), "user.a");
    const { classes } = view.henchmen(/** @type {never} */ ({ render: nothing }));
    return { names: classes.map((row) => row.name), alpha: classes.find((row) => row.name === "Alpha"), local: view.mercenaries().filter((row) => row.name === "Riders").length };
  };
  const [judges, players] = [told(JUDGE), told(ANN)];
  table.user = JUDGE;
  assert.deepStrictEqual([judges.names.includes("Only"), judges.local], [true, 1], "the Judge's boards list the hidden ones");
  assert.deepStrictEqual([players.names.includes("Only"), players.local], [false, 0], "a player's do not");
  assert.match(players.alpha?.caption ?? "", /common/iu, "a hidden rarity reads as the tables have it");
  assert.doesNotMatch(JSON.stringify(players.alpha), /legendary|secret|hidden/iu, "with nothing in the row that tells");
  assert.match(JSON.stringify(judges.alpha), /legendary/iu);

  await set("setClass", { classKey: "Alpha", rarity: "off" });
  assert.deepStrictEqual([town.system.blockedClasses, town.system.rarityOverrides.map((row) => row.classKey)], [["Alpha"], ["Only"]]);
  await set("setClass", { classKey: "Alpha", rarity: "" });
  assert.deepStrictEqual([town.system.blockedClasses, town.system.hiddenClasses], [[], ["Only"]], "back at the table nothing is left of it");
  await set("dropOffer", { id });
  assert.strictEqual(town.system.offers.length, 0);
});

await testAsync("the town's figure and one hirer's", async () => {
  fresh();
  town.system.candidates.push({ segment: "henchman:1", status: "available", quantity: 3, networkFor: "Actor.b1", privateToUuid: "" });
  const count = (/** @type {string} */ own) => countHere(town.system.candidates, "henchman:1", (uuid) => uuid === own);
  assert.deepStrictEqual([count("Actor.a1"), count("Actor.b1")], [{ town: 10, party: 10 }, { town: 10, party: 13 }]);
  Object.assign(town.system.candidates[0] ?? {}, { status: "hired" });
  assert.deepStrictEqual(count("Actor.a1"), { town: 9, party: 9 }, "whom one hires is gone for all");
  await press("a", fighter);
  await press("b", fighter);
  table.user = BEA;
  people.forEach((one) => {
    one.isOwner = one.id.startsWith("b");
  });
  const { shown } = marketView(/** @type {never} */ (town.system.postings));
  assert.strictEqual(foundRows().every((c) => shown(/** @type {never} */ (c))), true, "a waiting board sees whom the shared search found");
  table.user = CAL;
  people.forEach((one) => {
    one.isOwner = one.id.startsWith("c");
  });
  const theirs = marketView(/** @type {never} */ (town.system.postings));
  assert.strictEqual(foundRows().some((c) => theirs.shown(/** @type {never} */ (c))), false, "and nobody else does");
});

await testAsync("a new class rolls the month's people again, around whoever was hired", async () => {
  const [plain] = TABLES["availability.mercenaryAvailability"].rows;
  await holding(plain ?? {}, { byMarketClass: ["-", "20", "12", "-", "4", "-"] }, async () => {
    fresh({ monthAnchorTime: 0, marketRolls: [], candidates: [] });
    const { system } = town;
    /** @type {(marketClass: number) => Promise<void>} */
    const becomes = (marketClass) => followMarketClass(/** @type {never} */ (Object.assign(town, { system: Object.assign(system, { marketClass }) })));
    const pool = () => system.candidates.filter((c) => c.segment === "mercenary:plain");
    /** @type {(status: string) => number} */
    const heads = (status) => pool().filter((c) => c.status === status).reduce((sum, c) => sum + c.quantity, 0);
    const counted = () => [heads("hired"), heads("available"), heads("pending")];
    const start = MONTH_DAYS * DAY;
    await at(start);
    assert.deepStrictEqual(counted(), [0, 6, 6], "twelve, half of them in the first week");
    const [here1] = pool();
    system.candidates.push({ ...here1, id: "taken", segment: "mercenary:plain", privateToUuid: "", status: "hired", quantity: 5, availableFromTime: start });
    Object.assign(here1 ?? {}, { quantity: 1 });
    await becomes(2);
    assert.deepStrictEqual(counted(), [5, 5, 10], "of twenty, five are hired already");
    await becomes(2);
    assert.deepStrictEqual(counted(), [5, 5, 10], "the same class rolls nothing");
    clock.worldTime = start + WEEK;
    await becomes(3);
    assert.deepStrictEqual(counted(), [5, 3, 3], "a week on, the first week's people have gone and do not come again");
    await becomes(5);
    assert.deepStrictEqual(counted(), [5, 0, 0], "a small market has no more than were hired");
    system.candidates.push({ id: "no", segment: "mercenary:plain", privateToUuid: "", status: "available", quantity: 2, refusals: [{}] });
    await becomes(2);
    assert.deepStrictEqual(counted(), [5, 7, 5], "two who refused somebody stay, and count among the first week's people");
    assert.strictEqual(system.candidates.some((c) => c.id === "no"), true);
    system.candidates.push({ id: "later", segment: "mercenary:plain", privateToUuid: "", status: "hired", quantity: 3, availableFromTime: start + WEEK });
    await becomes(3);
    assert.deepStrictEqual(counted(), [8, 2, 2], "of twelve, whoever was hired in the second week comes off that week, not off one gone by");
    switches.set("marketsFollowClass", false);
    await becomes(2);
    assert.deepStrictEqual(counted(), [8, 2, 2], "switched off, the month stays as it was rolled");
    await processLocation(/** @type {never} */ (town), clock.worldTime, { byHand: true });
    assert.deepStrictEqual(counted(), [8, 4, 5], "until the Judge asks");
    await becomes(3);
    await at(2 * start);
    assert.deepStrictEqual(counted(), [0, 6, 6], "a new month owes nothing to the last");
  });
});

await testAsync("a press the purse refuses keeps its fee, one done again under its key does nothing, and one that stops after the fee is told", async () => {
  fresh();
  throws = 0;
  broke.add("a1");
  assert.deepStrictEqual([(await press("a", pikes)).error, town.system.postings.length], ["fee-refused", 0]);
  broke.clear();
  const again = { boardId: "user.a", args: { spec: pikes }, requestUserId: "a", resolutionId: "K1" };
  const twice = [await performHere("hiring.board.press", town, again), await performHere("hiring.board.press", town, again)];
  assert.deepStrictEqual([twice[1], paid, throws, mine("a").length], [{ error: "duplicate" }, [["a1", FEE]], 1, 1], "one throw, one fee, one search, still lit");
  town.update = () => Promise.reject(new Error("the place could not be written"));
  assert.deepStrictEqual([await press("b", pikes), cards.at(-1)?.whisper], [{ error: "halfDone" }, ["gm"]]);
});

await testAsync("a player's Catch up is settled on the Judge's seat, to the Judge's clock", async () => {
  fresh({ monthAnchorTime: 0, marketRolls: [], candidates: [] });
  const asked = (/** @type {boolean} */ isOwner) => performHere("hiring.month", Object.assign(town, { testUserPermission: () => isOwner }), { time: 99 * WEEK, requestUserId: "a" });
  assert.deepStrictEqual(await asked(false), { error: "notYours" });
  assert.strictEqual((await asked(true))["changed"], true);
  assert.strictEqual(town.system.candidates.some((c) => c.status === "pending"), true, "the later weeks' people are not here yet");
});

await testAsync("a refused edit of the place's lists is told", async () => {
  const { editPlaceList } = await import("../scripts/henchmen/apps/refused.mjs");
  fresh();
  said.length = 0;
  town.update = () => Promise.reject(new Error("the place could not be written"));
  assert.deepStrictEqual([await editPlaceList(town, "addRow", { list: "slander" }), said.length], [false, 1]);
  assert.match(said[0] ?? "", /halfDone/u);
});

console.log("test-hiring-boards: OK");
