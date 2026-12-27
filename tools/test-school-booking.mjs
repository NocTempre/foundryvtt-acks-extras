// @ts-check
/**
 * A gladiator school's contest booked by a seat that is reloaded part way:
 * whichever write is the last to land, no coin is gone without a contest on
 * the card whose every fighter is marked as sent with its rent, whether a
 * sponsor holds the games or the school sends the fighter itself. A purse that
 * refuses the coin takes the contests off again and gives the plan back.
 * A school's open window is drawn again once the contest it sent to is on the card.
 *
 * Stand-in documents and invented figures.
 */
import assert from "node:assert/strict";
import { Blank, Coll, echoWords, partyFoundry, stage } from "./foundry-mock.mjs";
import { passed, testAsync } from "./suite.mjs";

/** @typedef {import("../scripts/location/games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("../scripts/location/school/fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {Record<string, unknown>} Bag */
/** @typedef {{ring: GamesPlace, house: SchoolHouse, card: () => {id: string, paid: number}[], sent: () => number}} World */

const PLACE = "acks-extras.location";
const HOUSE = "acks-extras.faction";
const RENT = 50;
const PURSE = 500;

/** The writes that still land before the seat is gone. */
let left = Infinity;
let coin = PURSE;
let refuses = false;
let ids = 0;
/** @type {string[]} */ const said = [];
/** @type {boolean[]} For each time a document's windows were drawn again, whether one of its fighters stood as away. */ const drawn = [];
let sentNow = (/** @type {{system: Bag}} */ _doc) => false;

/**
 * One write to the server.
 * @template T
 * @param {() => T} write
 */
async function lands(write) {
  await Promise.resolve();
  if (left <= 0) throw new Error("the seat is gone");
  left -= 1;
  return write();
}

/**
 * @param {unknown} value
 * @returns {value is Bag}
 */
const isBag = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @type {(into: Bag, from: Bag) => void} */
function merge(into, from) {
  for (const [key, value] of Object.entries(from)) {
    const held = into[key];
    if (isBag(held) && isBag(value)) merge(held, value);
    else into[key] = structuredClone(value);
  }
}

/** @type {(id: string, type: string, name: string, system: Bag) => {id: string, uuid: string, system: Bag, items: Map<unknown, unknown>}} */
function doc(id, type, name, system) {
  const own = { id, uuid: `Actor.${id}`, documentName: "Actor", type, name, img: "", system: structuredClone(system), items: new Coll(), effects: new Coll(), statuses: new Set(), flags: {},
    getFlag: () => undefined, testUserPermission: () => true,
    toObject: () => structuredClone({ name, type, system: own.system }),
    update: (/** @type {{system: Bag}} */ data) => lands(() => {
      merge(own.system, data.system);
      for (const heard of watchers) heard(own, data);
    }), render: () => { drawn.push(sentNow(own)); } };
  return own;
}

const actors = new Coll();
const foundry = partyFoundry({ utils: { randomID: () => `id${++ids}` } });
stage({
  game: { actors, user: { id: "gm", isGM: true, isActiveGM: true }, users: Object.assign(new Coll(), { activeGM: { id: "gm", isSelf: true } }), time: { worldTime: 0 }, i18n: { ...echoWords, lang: "en", getListFormatter: () => new Intl.ListFormat("en") }, settings: { get: () => ({}) }, modules: new Map(), packs: new Coll(), journal: new Coll(), items: new Coll() },
  ui: { notifications: { info: () => undefined, warn: (/** @type {string} */ text) => said.push(text), error: () => undefined } },
  foundry,
});
const byUuid = (/** @type {string} */ uuid) => /** @type {unknown} */ (actors.get(uuid.replace("Actor.", "")) ?? null);
Object.assign(globalThis, {
  CONFIG: { Combat: {}, Actor: { dataModels: {} }, time: { worldCalendarClass: Blank } },
  CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OBSERVER: 2, OWNER: 3 } },
  Actor: Blank, Item: Blank, Roll: Blank,
  ChatMessage: { create: () => lands(() => undefined), getSpeaker: () => ({}) },
  fromUuidSync: byUuid,
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(byUuid(uuid)),
  acksExtras: { lib: { money: { spendableGp: () => coin, sinkCoin: (/** @type {unknown} */ _purse, /** @type {number} */ gp) => lands(() => {
    if (!refuses) coin -= gp;
    return { ok: !refuses };
  }) } } },
});

/** @type {((actor: unknown, changes: unknown) => void)[]} */ const watchers = [];
Object.assign(globalThis, { Hooks: { once: () => undefined, on: (/** @type {string} */ name, /** @type {(actor: unknown, changes: unknown) => void} */ heard) => {
  if (name === "updateActor") watchers.push(heard);
} } });

const { askSponsor } = await import("../scripts/location/games/sponsor.mjs");
const { storedGames, takeOff } = await import("../scripts/location/games/acts.mjs");
const { ask } = await import("../scripts/location/school/acts.mjs");
const { installSchools } = await import("../scripts/location/school/move.mjs");

const unbooked = { place: "", bout: "", rent: 0, prize: 0, death: false };
const row = (/** @type {string} */ id) => ({ id: `row${id}`, uuid: `Actor.${id}`, name: "", style: "", state: "ready", unfit: false, ready: null, worth: 100, rent: RENT, prize: 0, fights: [], booked: { ...unbooked }, last: { bout: "", rent: 0 } });
const entrant = (/** @type {string} */ id) => ({ id: `e${id}`, kind: "ordinary", count: 1, name: id, uuid: `Actor.${id}`, school: "Actor.house", worth: 100, rent: RENT, own: false });
const terms = { worth: 100, rent: null, rentVeteran: null, deathTimes: null, prize: null, roundTo: null, fund: null };

/**
 * A ring with one planned contest between two fighters of one school, and the seat back at its post.
 * @returns {World}
 */
function world() {
  left = Infinity;
  coin = PURSE;
  refuses = false;
  actors.clear();
  const plan = { who: "Actor.wren", budget: null, shares: {}, ends: "crowd", matches: [{ id: "m1", ends: "crowd", a: [entrant("flint")], b: [entrant("bramble")] }] };
  const ring = doc("ring", PLACE, "Reed ring", { parentUuid: "", market: null, games: { card: [], lists: [], bets: [], held: [], streaks: [], rows: [], initStep: null, shiftUuid: "", levelUuid: "", sponsoring: { open: true, perFamily: null, championAt: null, gap: null, mostDay: null, prisoner: null, rent: null, rentVeteran: null, deathTimes: null, roundTo: null, plan } } });
  const house = doc("house", HOUSE, "Reed school", { kind: "school", seatUuid: "", leaderUuid: "", banner: "", paidTo: null, log: [], school: { fighters: [row("flint"), row("bramble")], staff: [], terms } });
  const wren = doc("wren", "character", "Wren", { details: { level: 0 } });
  wren.items.set("gold", { id: "gold", type: "money", name: "Gold", system: { coppervalue: 100, quantity: PURSE }, getFlag: () => undefined, flags: {} });
  for (const one of [ring, house, wren, ...["flint", "bramble"].map((id) => doc(id, "character", id, { details: { level: 0 } }))]) actors.set(one.id, one);
  const place = /** @type {GamesPlace} */ (/** @type {unknown} */ (ring));
  const school = /** @type {SchoolHouse} */ (/** @type {unknown} */ (house));
  const card = () => storedGames(place).card;
  return { ring: place, house: school, card, sent: () => school.system.school.fighters.filter(({ booked }) => card().some(({ id }) => id === booked.bout) && booked.place === place.uuid && booked.rent === RENT).length };
}

/** @type {(press: (at: World) => Promise<unknown>, check: (at: World, cut: number) => void) => Promise<number>} Press again and again, the seat gone one write later each time, until the press goes through. */
async function cutEverywhere(press, check) {
  for (let cut = 0; cut < 20; cut++) {
    const at = world();
    left = cut;
    const through = await press(at).then((ok) => {
      assert.equal(ok, true, said.join("; "));
      return true;
    }, () => false);
    check(at, cut);
    if (through) return cut;
  }
  throw new Error("the press never went through");
}

await testAsync("games held for a sponsor: no coin is gone without both fighters marked and their rent agreed", async () => {
  const cuts = await cutEverywhere(({ ring }) => askSponsor(ring, "hold"), ({ card, sent }, cut) => {
    assert.ok(coin === PURSE || (card().length === 1 && sent() === 2), `cut at write ${cut}: ${PURSE - coin} spent, ${card().length} on the card, ${sent()} marked`);
    assert.ok(card().length === 0 || sent() === 2, `cut at write ${cut}: a contest stands with ${sent()} marked`);
  });
  assert.ok(cuts > 3);
  const at = world();
  assert.equal(await askSponsor(at.ring, "hold"), true);
  assert.deepEqual([PURSE - coin, at.card()[0]?.paid, at.sent(), storedGames(at.ring).sponsoring.plan.matches.length], [RENT * 2, RENT * 2, 2, 0]);
});

await testAsync("a purse that refuses the coin leaves the plan, and no contest on the card", async () => {
  const at = world();
  refuses = true;
  assert.equal(await askSponsor(at.ring, "hold"), false);
  assert.deepEqual([coin, at.card().length, at.sent(), storedGames(at.ring).held.length, storedGames(at.ring).sponsoring.plan.matches.length], [PURSE, 0, 0, 0, 1]);
  refuses = false;
  assert.equal(await askSponsor(at.ring, "hold"), true, "the fighters are free to be sent again");
});

await testAsync("a fighter sent by its school is never on the card unmarked", async () => {
  const cuts = await cutEverywhere(({ ring, house }) => ask(house, "send", { id: "rowflint", at: ring.uuid, foe: "Sedge" }), ({ card, sent }, cut) => {
    assert.equal(sent(), card().length, `cut at write ${cut}`);
  });
  assert.ok(cuts > 1);
});

await testAsync("a school's windows are drawn again once its fighter is on the card, and once the contest is off it", async () => {
  installSchools();
  const { sentOut } = await import("../scripts/location/school/store.mjs");
  sentNow = ({ system }) => /** @type {SchoolHouse["system"]} */ (/** @type {unknown} */ (system)).school.fighters.some((one) => sentOut(one) !== null);
  const { ring, house, card } = world();
  assert.equal(await ask(house, "send", { id: "rowflint", at: ring.uuid, foe: "Sedge" }), true);
  assert.deepEqual([card().length, drawn], [1, [true]]);
  await takeOff(ring, () => true);
  assert.deepEqual([card().length, drawn], [0, [true, false]]);
});

console.log(`\n${passed} passed`);
