// @ts-check
/**
 * The fires of a place, on invented figures: when it burns, what is written
 * and who is told, when it opens, which encounter table its town reads, who may
 * carouse there, which places a party's return asks about, and that a menu read
 * off a page holds what one typed by hand does. Beside them, a place's secrets:
 * who wakes again after a death and which ways out a side has found.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Coll, throwWorld } from "./foundry-mock.mjs";
import { Semaphore } from "./semaphore-mock.mjs";
import { passed, test, testAsync } from "./suite.mjs";

/** @typedef {import("../scripts/location/fire/fields.mjs").Fire} Fire */
/** @typedef {import("../scripts/location/fire/fields.mjs").FirePlace} FirePlace */

const WEEK = 7 * 86_400;
throwWorld();
/** @type {{content: string, whisper: string[]}[]} */
const posted = [];
let face = 1;
/** @type {Record<string, unknown>} */
const docs = {};
const actors = new Coll();
class FixedRoll {
  constructor(/** @type {string} */ formula) {
    Object.assign(this, { formula, total: face, dice: [], render: () => Promise.resolve("") });
  }

  evaluate() {
    return Promise.resolve(this);
  }
}
const world = /** @type {{game: Record<string, unknown>, foundry: {utils: object}}} */ (/** @type {unknown} */ (globalThis));
world.game = { ...world.game, actors, scenes: new Coll(), time: { worldTime: 1000 }, users: [{ id: "judge", isGM: true }], user: { id: "judge", isGM: true } };
world.foundry = { ...world.foundry, utils: { ...world.foundry.utils, randomID: () => "id", Semaphore, parseUuid: (/** @type {string} */ uuid) => ({ type: uuid.split(".", 1)[0] }) } };
const make = (/** @type {{content: string, whisper: string[]}} */ data) => {
  posted.push(data);
  return Promise.resolve(data);
};
Object.assign(globalThis, {
  CONFIG: { statusEffects: [] },
  Roll: FixedRoll,
  ChatMessage: { create: make, implementation: { create: make } },
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(docs[uuid] ?? null),
  fromUuidSync: (/** @type {string} */ uuid) => docs[uuid] ?? null,
});

const { blameAnew, burn, isShut, meetFire, openRebuilt, putOut, reopen, spare, throwForFire } = await import("../scripts/location/fire/acts.mjs");
const { encounterTableDue } = await import("../scripts/location/fire/store.mjs");
const { STAGES, choose } = await import("../scripts/location/fire/choices.mjs");
const { daysToOpen, openingAt, setDaysLeft, workNow } = await import("../scripts/location/fire/rebuild.mjs");
const { atRisk } = await import("../scripts/location/fire/cards.mjs");
const { FIRE, HOW } = await import("../scripts/location/fire/fields.mjs");
const { catches, dueTable, isRebuilt, mayCatch, opensAt } = await import("../scripts/location/fire/logic.mjs");
const { dies, followMark, wakeAtDawn } = await import("../scripts/location/returns.mjs");
const { zoneOf } = await import("../scripts/location/returns-logic.mjs");
const { foundWays } = await import("../scripts/location/ways.mjs");
const { offerOf } = await import("../scripts/factions/apps/tracker-tab.mjs");
const { houseOf, seatOf } = await import("../scripts/location/apps/house.mjs");
const { wholeDoc } = await import("../scripts/lib/util.mjs");
const { addTonight, tonightFor, turnStanding } = await import("../scripts/factions/ledger.mjs");
const { movedOf } = await import("../scripts/factions/night-logic.mjs");
const { awardsOf } = await import("../scripts/importer/transforms/carousing-records.mjs");

/** @type {Fire} */
const BLANK = { state: "", due: false, dueFor: "", until: null, weeks: null, roll: "", on: null, causeUuid: "", blameUuid: "", beforeUuid: "", afterUuid: "", cost: null, buildingUuid: "", img: "", workId: "", fires: [] };

/** A project's fields as their schema fills them. */
const WORK = { material: "", design: "", times: null, curved: false, volume: null, haul: null, bought: 0, scavenged: 0, crewMost: null, mud: "", mudDays: null, walls: 0, casts: 0, rate: null, wages: null, done: 0, spent: 0 };

/**
 * A place of the world.
 * @param {string} name
 * @param {Partial<Fire>} [fire]
 * @returns {import("../scripts/location/returns.mjs").ReturnPlace & {system: {works: import("../scripts/domains/site-logic.mjs").Work[]}}}
 */
function place(name, fire = {}) {
  const system = { parentUuid: "", fire: { ...BLANK, ...fire }, works: /** @type {import("../scripts/domains/site-logic.mjs").Work[]} */ ([]), returns: { wakeUuid: "", ended: false, wonLabel: "", rows: /** @type {import("../scripts/location/secret-fields.mjs").ReturnRow[]} */ ([]) }, toObject: () => structuredClone({ works: system.works }) };
  const doc = {
    id: name, name, uuid: `Actor.${name}`, type: "acks-extras.location", documentName: "Actor", system, flags: {},
    getFlag: () => undefined,
    toObject: () => ({ system: structuredClone({ ...system, toObject: null }) }),
    update: (/** @type {{system?: {fire?: Partial<Fire>, returns?: object}, "system.works"?: typeof system.works}} */ data) => {
      Object.assign(system.fire, data.system?.fire);
      Object.assign(system.returns, data.system?.returns);
      system.works = (data["system.works"] ?? system.works).map((work) => ({ ...WORK, ...work }));
      return Promise.resolve();
    },
  };
  actors.set(name, doc);
  docs[doc.uuid] = doc;
  return /** @type {ReturnType<typeof place>} */ (/** @type {unknown} */ (doc));
}
/** @param {string[]} texts one row for each face */
const table = (texts) => ({ formula: `1d${texts.length}`, results: { contents: texts.map((description, i) => ({ range: [i + 1, i + 1], description, documentUuid: null, name: "" })) } });
docs["RollTable.cause"] = table(["A candle", "A cook"]);
docs["RollTable.blame"] = table(["The Reeds", "The Mosses<section class=\"secret\">Sedge paid them</section>"]);

test("a throw burns at its figure and above, and never without one", () => {
  assert.deepEqual([3, 4, 5].map((total) => catches(total, 4)), [false, true, true]);
  assert.equal(catches(9, null), false);
  assert.deepEqual([{ roll: "1d4", on: 4 }, { roll: "1d4", on: null }, { roll: "", on: 4 }, { roll: "1d4", on: 4, state: FIRE.rebuilding }, { roll: "1d4", on: 4, due: true }].map((fire) => mayCatch({ ...BLANK, ...fire })), [true, false, false, false, false]);
});

test("rebuilding ends on its day, and not at all where no length is given", () => {
  assert.equal(opensAt(5, 2, WEEK), 5 + 2 * WEEK);
  assert.equal(opensAt(5, null, WEEK), null);
  const fire = { state: FIRE.rebuilding, until: 10 };
  assert.deepEqual([isRebuilt(fire, 9), isRebuilt(fire, 10), isRebuilt({ ...fire, until: null }, 99), isRebuilt({ ...fire, state: FIRE.burning }, 99)], [false, true, false, false]);
});

test("a town reads the table its place's state calls for, whichever of the two is named", () => {
  const pair = { beforeUuid: "before", afterUuid: "after" };
  for (const [state, due] of [[FIRE.standing, "before"], [FIRE.burning, "after"], [FIRE.rebuilding, "after"]]) {
    assert.deepEqual(["before", "after", "other", ""].map((uuid) => dueTable(uuid, [{ ...pair, state: state ?? "" }])), [due, due, "other", ""]);
  }
  assert.equal(dueTable("before", [{ beforeUuid: "before", afterUuid: "", state: FIRE.burning }]), "before");
});

await testAsync("a fire is told to all and its cause to the Judges alone; once it is out, so is who is blamed", async () => {
  const hall = place("Hall", { causeUuid: "RollTable.cause", blameUuid: "RollTable.blame" });
  face = 2;
  await burn(hall, HOW.carouse);
  assert.equal(hall.system.fire.state, FIRE.burning);
  const [row] = hall.system.fire.fires;
  assert.deepEqual([row?.at, row?.how, row?.cause, row?.blame], [1000, HOW.carouse, "A cook", ""]);
  const open = posted.splice(0);
  assert.deepEqual(open.map(({ whisper }) => whisper), [[], ["judge"]]);
  assert.ok(!open[0]?.content.includes("cook") && open[1]?.content.includes("A cook"));
  await putOut(hall);
  const out = posted.splice(0);
  const told = out.filter(({ whisper }) => !whisper.length).map(({ content }) => content).join("");
  assert.ok(told.includes("blamed") && !told.includes("Sedge") && !told.includes("opens"), "neither the day nor what the blame hides is told");
  assert.ok(out.some(({ whisper, content }) => whisper.includes("judge") && content.includes("Sedge paid them")));
  assert.equal(hall.system.fire.fires[0]?.blame, "The Mosses");
});

await testAsync("a place with a cost is rebuilt by its own people in its weeks, sooner with hired hands and timber", async () => {
  const DAY = 86_400;
  const start = Math.floor(1000 / DAY);
  const hall = place("Hall", { state: FIRE.burning, weeks: 3, cost: 210 });
  await putOut(hall);
  const [work] = hall.system.works;
  assert.ok(work);
  assert.equal(openingAt(hall), (start + 21) * DAY);
  work.crew.push({ worker: "skilledLaborer", count: 5, load: null, rate: 2, wage: 0, until: start + 7 });
  assert.equal(daysToOpen(hall), 14, "seven days at 20 a day, then seven at 10");
  Object.assign(/** @type {object} */ (world.game["time"]), { worldTime: 10 * DAY });
  assert.equal(workNow(hall)?.done, 170, "the hired hands left on their day");
  Object.assign(work, { bought: 30 });
  assert.equal(daysToOpen(hall), 1);
  await setDaysLeft(hall, 6);
  assert.equal(daysToOpen(hall), 6);
  await setDaysLeft(hall, 40);
  assert.equal(daysToOpen(hall), 40, "slower than its own people were");
  await reopen(hall);
  assert.deepEqual([hall.system.works.length, hall.system.fire.workId], [0, ""]);
  Object.assign(/** @type {object} */ (world.game["time"]), { worldTime: 1000 });
  posted.splice(0);
});

await testAsync("a choice is told to all, made once, and moves the hidden standing by its deed alone", async () => {
  const hall = place("Hall", { state: FIRE.burning, fires: [{ id: "a", at: 1, how: "", cause: "", blame: "" }] });
  const crew = place("Crew");
  const house = { uuid: "Actor.House", documentName: "Actor", type: "acks-extras.faction", isOwner: true, name: "House", system: { seatUuid: hall.uuid, standing: /** @type {{value: number, hidden: boolean, reason: string}[]} */ ([]), deeds: [{ value: 3, text: "Carried water", act: "fire.help" }, { value: -5, text: "Stood by", act: "" }] }, toObject: () => structuredClone({ system: house.system }), update: (/** @type {Record<string, never>} */ data) => Promise.resolve(Object.assign(house.system, { standing: data["system.standing"] })) };
  actors.set("House", house);
  const ask = { placeUuid: hall.uuid, subject: crew.uuid, stage: "fire", act: "help" };
  assert.equal((await choose(ask)).ok, true);
  assert.deepEqual(house.system.standing.map(({ value, hidden, reason }) => [value, hidden, reason]), [[3, true, "Carried water"]]);
  const told = posted.splice(0).find(({ whisper }) => !whisper.length);
  assert.ok(told?.content.includes("did.help") && !told.content.includes("Carried"));
  assert.deepEqual(await choose({ ...ask, act: "burn" }), { ok: false, reason: "chosen" });
  await choose({ ...ask, act: "burn", again: true, edit: { at: 1, value: -4 } });
  assert.deepEqual(house.system.standing.map(({ value, reason }) => [value, reason]), [[-4, "Stood by"]], "the first deed is taken back");
  assert.equal((await choose({ ...ask, stage: "villain", act: "stand" })).reason, "past");
  Object.assign(house.system, { deeds: [{ value: 2, text: "Spoke up", act: "blamed.stand.1" }, { value: -2, text: "Took their side", act: "blamed.stand.2" }] });
  Object.assign(hall.system.fire, { blameUuid: "RollTable.blame" });
  await putOut(hall);
  for (const [row, value] of [[1, 2], [2, -2]]) {
    face = row ?? 0;
    await blameAnew(hall);
    assert.equal(house.system.standing.length, 1, "a new throw takes the deed about somebody else back");
    await choose({ ...ask, stage: "blamed", act: "stand" });
    assert.equal(house.system.standing.at(-1)?.value, value, "the same words are worth what the row says");
  }
  posted.splice(0);
});

test("each deed the cookbook ties is recorded by a choice a fire offers, and each choice by one deed", () => {
  const read = (/** @type {string} */ file) => {
    /** @type {unknown} */
    const book = JSON.parse(readFileSync(new URL(`../cookbook/${file}`, import.meta.url), "utf8"));
    return /** @type {{entries?: Record<string, {acts?: Record<string, string>}>}} */ (book);
  };
  const books = readdirSync(new URL("../cookbook/", import.meta.url)).filter((file) => file.endsWith(".json")).map(read);
  const acts = books.flatMap(({ entries = {} }) => Object.values(entries).flatMap((entry) => Object.values(entry.acts ?? {})));
  assert.ok(acts.length > 0);
  assert.deepEqual(acts.filter((act, i) => {
    const [stage = "", choice = ""] = act.split(".", 2);
    return !STAGES[stage]?.includes(choice) || acts.indexOf(act) !== i;
  }), []);
});

await testAsync("a row that hands out a table is thrown on that one too, and the players read whom it names", async () => {
  const link = (/** @type {string} */ documentUuid, /** @type {string} */ name) => ({ range: [1, 1], description: "", documentUuid, name });
  const [who, again] = [table(["A cook: short of temper"]), table(["One of the house"])];
  Object.assign(who.results, { contents: [...who.results.contents, link("Actor.cook", "Cook")] });
  Object.assign(again.results, { contents: [...again.results.contents, link("RollTable.who", "Who")] });
  Object.assign(docs, { "RollTable.who": who, "RollTable.again": again, "Actor.cook": { name: "Cook" } });
  const hall = place("Hall", { state: FIRE.burning, blameUuid: "RollTable.again", fires: [{ id: "a", at: 1, how: "", cause: "", blame: "" }] });
  face = 1;
  await putOut(hall);
  const [row] = hall.system.fire.fires;
  assert.deepEqual([row?.blame, row?.whoUuid, row?.row], ["Cook", "Actor.cook", 1]);
  const judges = posted.splice(0).find(({ whisper, content }) => whisper.length && content.includes("One of the house"));
  assert.ok(judges?.content.includes("short of temper"), "the Judges read both rows");
});

await testAsync("a fire put out is rebuilt in its weeks, then the clock opens the place", async () => {
  const hall = place("Hall", { state: FIRE.burning, weeks: 2 });
  assert.equal(isShut(hall), true);
  await putOut(hall);
  assert.deepEqual([hall.system.fire.state, hall.system.fire.until], [FIRE.rebuilding, 1000 + 2 * WEEK]);
  await putOut(hall, 9);
  assert.equal(hall.system.fire.until, 1000 + 2 * WEEK, "a fire already out is not put out again");
  await openRebuilt();
  assert.equal(isShut(hall), true);
  Object.assign(/** @type {object} */ (world.game["time"]), { worldTime: 1000 + 2 * WEEK });
  await openRebuilt();
  assert.deepEqual([isShut(hall), hall.system.fire.until], [false, null]);
});

await testAsync("the throw on a party's return burns on its figure alone, as a hand changed it", async () => {
  const hall = place("Hall", { roll: "1d4", on: 4 });
  face = 3;
  assert.equal(await throwForFire(hall), false);
  assert.equal(hall.system.fire.fires.length, 0);
  posted.splice(0);
  assert.equal(await throwForFire(hall, { on: 3 }, "The Reeds"), true);
  assert.deepEqual([hall.system.fire.state, hall.system.fire.dueFor, hall.system.fire.fires.length], [FIRE.standing, "The Reeds", 0]);
  assert.ok(posted.length === 1 && posted[0]?.whisper.includes("judge"), "nobody else hears of it");
  await spare(hall);
  await meetFire(hall);
  assert.equal(hall.system.fire.state, FIRE.standing, "called off");
  await throwForFire(hall, { on: 3 });
  await meetFire(hall);
  assert.deepEqual([hall.system.fire.state, hall.system.fire.due, hall.system.fire.fires[0]?.how], [FIRE.burning, false, HOW.return]);
  assert.equal(hall.system.fire.on, 4);
});

await testAsync("only a standing place with a throw is asked about, and one in another city is not", () => {
  actors.clear();
  place("Hall", { roll: "1d4", on: 4 });
  place("Down", { roll: "1d4", on: 4, state: FIRE.burning });
  place("Plain");
  const far = place("Far", { roll: "1d4", on: 4 });
  Object.assign(far.system, { parentUuid: "Actor.Elsewhere" });
  assert.deepEqual(atRisk(null).map(({ id }) => id), ["Hall"]);
  return Promise.resolve();
});

test("the town's table follows its place in the world", () => {
  actors.clear();
  place("Hall", { state: FIRE.burning, beforeUuid: "before", afterUuid: "after" });
  assert.deepEqual([encounterTableDue("before"), encounterTableDue("other")], ["after", "other"]);
});

test("what each total does reads the same off a page as typed by hand", () => {
  const rows = [{ section: "r1", text: "Gain 2 XP" }, { section: "r2", text: "Gain 4 XP and +3 to a mood" }, { section: "r3", text: "Gain 6 XP" }];
  const byHand = [{ total: 1, xp: 2, burns: false, standing: 0 }, { total: 2, xp: 4, burns: false, standing: 3 }, { total: 3, xp: 6, burns: true, standing: 0 }];
  assert.deepEqual(awardsOf({ rows }, 5, { burns: [3], standing: { 2: 14 } }), byHand);
  assert.deepEqual(awardsOf({ rows }, 5).map(({ burns, standing }) => [burns, standing]), [[false, 0], [false, 0], [false, 0]]);
});

/**
 * Somebody whose mark of death tells the place's list, as Foundry's hooks do.
 * @param {string} name
 */
function body(name) {
  const statuses = new Set();
  const doc = {
    id: name, name, uuid: `Actor.${name}`, documentName: "Actor", type: "character", statuses, effects: [], system: { hp: { value: 0, max: 7 } },
    update: (/** @type {Record<string, number>} */ data) => Promise.resolve(Object.assign(doc.system.hp, { value: data["system.hp.value"] })),
    toggleStatusEffect: (/** @type {string} */ id, /** @type {{active: boolean}} */ { active }) => {
      if (active === statuses.has(id)) return Promise.resolve();
      statuses[active ? "add" : "delete"](id);
      followMark(/** @type {never} */ ({ statuses: new Set([id]), parent: doc }), active).catch(assert.fail);
      return Promise.resolve();
    },
  };
  actors.set(name, doc);
  docs[doc.uuid] = doc;
  return doc;
}

await testAsync("whoever returns wakes whole at the dawn after a death, won over or not, and the Judges alone are told where", async () => {
  const time = /** @type {{worldTime: number}} */ (world.game["time"]);
  actors.clear();
  posted.splice(0);
  const [hall, ruin, sedge, moss, reed] = [place("Hall"), place("Ruin"), body("Sedge"), body("Moss"), body("Reed")];
  hall.system.returns = { wakeUuid: ruin.uuid, ended: false, wonLabel: "", rows: [sedge, moss].map(({ uuid, name }) => ({ uuid, name, won: name === "Moss", diedAt: null })) };
  time.worldTime = 5000;
  for (const one of [sedge, moss, reed]) await one.toggleStatusEffect("dead", { active: true });
  await dies(hall, sedge.uuid);
  assert.deepEqual(hall.system.returns.rows.map(({ diedAt }) => diedAt), [5000, 5000]);
  await wakeAtDawn();
  assert.equal(posted.length, 0, "not before the dawn");
  time.worldTime += 2 * 86_400;
  await wakeAtDawn();
  assert.deepEqual([sedge, moss, reed].map(({ statuses, system }) => [statuses.has("dead"), system.hp.value]), [[false, 7], [false, 7], [true, 0]], "nobody off the list wakes");
  assert.deepEqual(hall.system.returns.rows.map(({ won, diedAt }) => [won, diedAt]), [[false, null], [true, null]]);
  assert.deepEqual(posted.map(({ whisper }) => whisper), [["judge"]]);
  await moss.toggleStatusEffect("dead", { active: true });
  await dies(hall, moss.uuid);
  Object.assign(hall.system.returns, { ended: true });
  await dies(hall, sedge.uuid);
  const token = body("Token");
  await token.toggleStatusEffect("dead", { active: true });
  /** @type {Coll} */ (world.game["scenes"]).set("map", { tokens: [{ actorId: "Moss", actorLink: false, actor: token }] });
  time.worldTime += 2 * 86_400;
  await wakeAtDawn();
  assert.deepEqual([sedge, moss, token].map(({ statuses }) => statuses.has("dead")), [true, false, false], "whoever was dead at the end wakes once more, on the map too");
});

test("somebody won over stands with the dead once dead", () => {
  const row = { uuid: "", name: "", won: true, diedAt: null };
  assert.deepEqual([zoneOf(row, false), zoneOf(row, true), zoneOf({ ...row, diedAt: 0 }, false), zoneOf({ ...row, won: false }, false)], ["won", "dead", "dead", "alive"]);
});

test("a side reads the ways it has found and no other", () => {
  const way = (/** @type {string} */ id, /** @type {string[]} */ by) => ({ id, from: "", fromUuid: "", to: "", toUuid: "", how: "", foundBy: by.map((uuid) => ({ uuid, name: uuid })) });
  const ways = [way("a", ["reeds"]), way("b", ["mosses", "reeds"]), way("c", [])];
  assert.deepEqual([["reeds"], ["mosses"], []].map((uuids) => foundWays(ways, uuids.map((uuid) => ({ uuid, name: uuid }))).map(({ id }) => id)), [["a", "b"], ["b"], []]);
});

test("a deed is offered when it says, else by the choice it is tied to", () => {
  assert.deepEqual([{}, { act: "fire.help" }, { act: "blamed.stand.2" }, { act: "fire.help", offer: "cause.3" }].map((deed) => offerOf(deed)), ["any", "fire", "blame.2", "cause.3"]);
});

await testAsync("a night turns a side's deeds over once, and everybody of it rolls on one total", async () => {
  const party = { scope: "party", uuid: "Actor.crew" };
  const system = { nights: [], standing: [{ subject: party, value: 3, source: "deed", hidden: true }] };
  const guild = /** @type {import("../scripts/factions/ledger.mjs").Ledger} */ (/** @type {unknown} */ ({
    uuid: "Actor.guild", isOwner: true, documentName: "Actor", type: "acks-extras.faction", system, toObject: () => structuredClone({ system }),
    update: (/** @type {Record<string, unknown>} */ data) => Promise.resolve(Object.assign(system, Object.fromEntries(Object.entries(data).map(([key, value]) => [key.slice("system.".length), value])))),
  }));
  const total = () => system.standing.reduce((sum, { value }) => sum + value, 0);
  const roll = async (/** @type {string} */ who, award = 0) => {
    const side = { subjects: { partyUuid: party.uuid }, who };
    const rolledOn = total() - movedOf(tonightFor(guild, side));
    await turnStanding(guild, { ...side, reason: "", own: [party] });
    if (award) await addTonight(guild, { subject: party, value: award, source: "deed", hidden: true });
    return [rolledOn, total()];
  };
  assert.deepEqual([await roll("sedge", 1), await roll("moss"), await roll("fern")], [[3, -2], [3, -2], [3, -2]]);
  assert.deepEqual(await roll("sedge"), [-2, 2], "a second roll begins a night");
  assert.deepEqual(await roll("moss"), [-2, 2]);
  /** @type {{worldTime: number}} */ (world.game["time"]).worldTime += 2 * 86_400;
  assert.deepEqual(await roll("fern"), [2, -2], "and so does a dawn");
});

test("a seat still in a compendium is a list entry with no data, and shows no pages of a place", () => {
  const seatUuid = "Compendium.shelf.places.Actor.yard";
  docs[seatUuid] = { uuid: seatUuid, name: "Yard", img: "", type: "acks-extras.location", pack: "shelf.places" };
  const faction = { uuid: "Actor.crew", pack: null, system: { seatUuid } };
  assert.equal(wholeDoc(seatUuid), null);
  assert.equal(seatOf(faction), null);
  assert.equal(houseOf(/** @type {Parameters<typeof houseOf>[0]} */ (/** @type {unknown} */ ({ actor: faction }))), null);
  const loaded = { ...place("Yard"), uuid: seatUuid, documentName: "Actor", type: "acks-extras.location", pack: "shelf.places", testUserPermission: () => true };
  docs[seatUuid] = loaded;
  assert.equal(wholeDoc(seatUuid), loaded, "once loaded it is itself");
  assert.equal(seatOf(faction), null, "a faction of the world still writes nothing there");
  assert.equal(seatOf({ ...faction, pack: "shelf.places" }), loaded, "one of the same compendium shows it");
});

console.log(`location fire: ${passed} passed`);
