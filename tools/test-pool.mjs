// @ts-check
/**
 * Draws without putting back (`scripts/location/pool.mjs`): a body comes off
 * what is left, stands on its room's roster, and both are written in one update,
 * or nothing is. Foundry is stood in for; every name and count is invented.
 *
 * Run: node tools/test-pool.mjs
 */
import assert from "node:assert/strict";
import { clone, partyFoundry, setProperty } from "./foundry-mock.mjs";
import { passed, test, testAsync } from "./suite.mjs";

/** @typedef {{uuid: string, name: string, notes: string, quantity: number, hidden?: boolean}} Line */
/** @typedef {{tableUuid: string, taken: import("../scripts/location/pool-logic.mjs").Taken[], draws: number, night: boolean, entered: boolean}} Pool */
/** @typedef {{uuid: string, documentName: string, system: {roster: Line[], pool: Pool, parentUuid: string}}} Doc */
/** @typedef {{documentName: string, uuid: string, results: import("../scripts/location/pool-logic.mjs").PoolResult[]}} Table */
/** @typedef {{table: Table, before: string, hold: Place, a: Place, b: Place}} Block */
/** @typedef {import("../scripts/location/pool.mjs").Place & Doc} Place */

const TYPE = "acks-extras.location";
const world = /** @type {Map<string, Doc | Table>} */ (new Map());
const cards = /** @type {{content: string}[]} */ ([]);
let writes = 0;
/** @type {number[]} */
let throws = [];
let ids = 0;
let breakWrite = false;

const nothing = () => undefined;
const later = (/** @type {unknown} */ value) => Promise.resolve(value);
const judge = { id: "gm", isGM: true, active: true };
const post = (/** @type {{content: string}} */ data) => later(cards.push(data));

/** Write every change, or refuse them all. */
function updateDocuments(/** @type {{_id: string}[]} */ changes) {
  if (breakWrite) return Promise.reject(new Error("the write was refused"));
  writes += 1;
  for (const { _id, ...change } of changes) {
    const doc = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (world.get(`Actor.${_id}`)));
    for (const [path, value] of Object.entries(change)) setProperty(doc, path, clone(value));
  }
  return later([]);
}

/** A die that throws what the case says next, else its highest face. */
class Die {
  total = 0;

  constructor(/** @type {string} */ formula) {
    this.formula = formula;
    this.faces = Number(formula.slice(2));
  }

  evaluate() {
    this.total = throws.shift() ?? this.faces;
    assert.ok(this.total <= this.faces, `threw ${this.total} on ${this.formula}`);
    return later(this);
  }
}

Object.assign(globalThis, {
  foundry: partyFoundry({ utils: { randomID: () => `id${++ids}`, deepClone: clone } }),
  CONFIG: { queries: {}, RegionBehavior: { dataModels: {}, typeIcons: {} }, Dice: { rolls: [] }, Actor: {} },
  Hooks: { on: nothing, once: nothing, off: nothing, callAll: nothing },
  ui: { notifications: { warn: nothing, info: nothing } },
  CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 }, CHAT_MESSAGE_STYLES: { OTHER: 0 } },
  game: {
    user: judge,
    users: Object.assign([judge], { activeGM: judge, get: (/** @type {string} */ id) => (id === "gm" ? judge : { id, isGM: false }) }),
    actors: { get contents() { return [...world.values()].filter((doc) => doc.documentName === "Actor"); } },
    i18n: { localize: (/** @type {string} */ key) => key, format: (/** @type {string} */ key, /** @type {unknown} */ data) => `${key} ${JSON.stringify(data)}` },
    settings: { get: nothing },
    packs: [],
    modules: new Map(),
  },
  fromUuidSync: (/** @type {string} */ uuid) => world.get(uuid) ?? null,
  fromUuid: (/** @type {string} */ uuid) => later(world.get(uuid) ?? null),
  Roll: Die,
  ChatMessage: { create: post, implementation: { create: post }, getWhisperRecipients: () => [judge] },
  Actor: { implementation: { updateDocuments } },
});

const { drawForRoom, drawOnEntry, poolPlaceOf, putOneBack, resetPool } = await import("../scripts/location/pool.mjs");
const { poolRows, standing } = await import("../scripts/location/pool-logic.mjs");

/** @type {(id: string, type: string, system?: Record<string, unknown>) => Place} */
const actor = (id, type, system = {}) => {
  const doc = { documentName: "Actor", id, uuid: `Actor.${id}`, name: id, img: "", type, system, isOwner: true, getFlag: () => null, flags: {}, update: later, toObject: () => clone({ system: doc.system }) };
  const place = /** @type {Place} */ (/** @type {unknown} */ (doc));
  world.set(doc.uuid, place);
  return place;
};
const place = (/** @type {string} */ id, parent = "", pool = {}) => actor(id, TYPE, { parentUuid: parent && `Actor.${parent}`, roster: [], pool: { tableUuid: "", taken: [], draws: 0, night: false, entered: false, ...pool } });

/** @type {(counts: Record<string, number>) => Block} A block of two rooms over a pool of `counts`, each room drawing three. */
const block = (counts) => {
  world.clear();
  cards.length = 0;
  writes = 0;
  throws = [];
  breakWrite = false;
  for (const id of Object.keys(counts)) actor(id, "monster");
  const results = Object.entries(counts).map(([id, weight]) => ({ id, name: id, description: `<p>${id} trunk</p>`, weight, documentUuid: `Actor.${id}` }));
  const table = { documentName: "RollTable", uuid: "RollTable.t", results };
  world.set(table.uuid, table);
  return { table, before: JSON.stringify(table), hold: place("block", "", { tableUuid: table.uuid }), a: place("roomA", "block", { draws: 3 }), b: place("roomB", "block", { draws: 3 }) };
};
const lines = (/** @type {Place} */ room) => room.system.roster.map((line) => `${line.name} ${line.quantity}`);
const left = (/** @type {Block} */ { table, hold }) => poolRows(table.results, hold.system.pool.taken).map((row) => row.left);
const cardText = () => cards.map((card) => card.content).join("\n");

await testAsync("the first entry draws three off what is left, hidden, on the room, and another entry draws none", async () => {
  const at = block({ archer: 4, lancer: 1 });
  throws = [5, 1, 3];
  await drawOnEntry([at.a.uuid]);
  assert.deepEqual([lines(at.a), at.a.system.roster.every((l) => l.hidden && l.notes.endsWith("trunk"))], [["lancer 1", "archer 2"], true], "with what the row says of them");
  assert.deepEqual(left(at), [2, 0]);
  assert.equal(writes, 1, "room and pool in one write");
  await drawOnEntry([at.a.uuid]);
  assert.deepEqual([writes, cards.length], [1, 1]);
  assert.equal(JSON.stringify(at.table), at.before, "the table is as it was");
});

await testAsync("each throw is over the bodies left, so a row that has none is never thrown again", async () => {
  const at = block({ archer: 1, lancer: 2 });
  throws = [1, 1, 1];
  await drawOnEntry([at.a.uuid]);
  assert.deepEqual([lines(at.a), left(at)], [["archer 1", "lancer 2"], [0, 0]]);
});

await testAsync("a pool that runs out inside a room gives what it has and says how many are short", async () => {
  const at = block({ archer: 2 });
  await drawOnEntry([at.a.uuid]);
  assert.deepEqual(lines(at.a), ["archer 2"]);
  assert.match(cardText(), /card\.short \{"n":1\}/u);
  await drawOnEntry([at.b.uuid]);
  assert.deepEqual([lines(at.b), at.b.system.pool.entered], [[], true]);
  assert.match(cardText(), /card\.short \{"n":3\}/u, "an empty pool is said, not passed over");
});

await testAsync("two rooms opened at once, or one room twice, never take the same body", async () => {
  const at = block({ archer: 5 });
  await Promise.all([drawOnEntry([at.a.uuid]), drawOnEntry([at.b.uuid]), drawOnEntry([at.a.uuid])]);
  assert.equal(at.hold.system.pool.taken.length, 5);
  assert.deepEqual([...lines(at.a), ...lines(at.b)], ["archer 3", "archer 2"]);
  assert.equal(cards.length, 2, "and the second try at a room says nothing");
});

await testAsync("bodies picked by hand come off the pool with no throw, and the rest are thrown", async () => {
  const at = block({ archer: 4, lancer: 1 });
  assert.deepEqual(await drawForRoom({ roomUuid: at.a.uuid, total: 1, byHand: { lancer: 1 } }), { ok: true });
  assert.deepEqual(left(at), [4, 0]);
  assert.match(cardText(), /card\.byHand/u);
  assert.equal(at.a.system.pool.entered, false, "the room still owes two");
  await drawOnEntry([at.a.uuid]);
  assert.deepEqual(lines(at.a), ["lancer 1", "archer 2"]);
});

/** @type {(at: Block, ask: {byHand?: Record<string, number>, requestUserId?: string}, why: RegExp) => Promise<void>} A draw that must be refused in words, with nothing written. */
const refused = async (at, ask, why) => {
  const was = JSON.stringify([...world.values()]);
  const answer = await drawForRoom({ roomUuid: at.a.uuid, ...ask });
  assert.equal(answer.ok, false);
  assert.match(answer.reason ?? "", why);
  assert.equal(writes, 0);
  assert.equal(JSON.stringify([...world.values()]), was);
};

await testAsync("a hand pick of a row with too few left, or no longer in the table, draws nothing at all", async () => {
  const at = block({ archer: 4, lancer: 1 });
  await refused(at, { byHand: { archer: 1, lancer: 2 } }, /rowEmpty.*lancer.*1/u);
  await refused(at, { byHand: { archer: 1, ghost: 1 } }, /rowGone/u);
});

await testAsync("a creature or a table that is gone stops the draw, tells the Judges, and leaves the room owing", async () => {
  const at = block({ archer: 4 });
  world.delete("Actor.archer");
  await refused(at, {}, /creatureGone/u);
  world.delete("RollTable.t");
  await refused(at, {}, /tableGone/u);
  await drawOnEntry([at.a.uuid]);
  assert.equal(at.a.system.pool.entered, false);
  assert.match(cardText(), /tableGone/u);
});

await testAsync("a room with no pool around it, or places that hold each other, says there is none", async () => {
  const at = block({ archer: 4 });
  at.hold.system.pool.tableUuid = "";
  at.hold.system.parentUuid = at.a.uuid;
  assert.equal(poolPlaceOf(at.a), null);
  await refused(at, {}, /noPool/u);
});

await testAsync("a write that fails, or a player's ask, changes nothing and is answered in words", async () => {
  const at = block({ archer: 4 });
  breakWrite = true;
  const heard = console.error;
  const logged = /** @type {unknown[]} */ ([]);
  console.error = (/** @type {unknown[]} */ ...said) => logged.push(said);
  await refused(at, {}, /refuse\.failed/u);
  console.error = heard;
  assert.equal(logged.length, 1, "and the error is logged");
  breakWrite = false;
  await refused(at, { requestUserId: "player" }, /refuse\.judge/u);
  assert.deepEqual(await drawForRoom({ roomUuid: at.a.uuid }), { ok: true }, "the queue goes on after both");
});

await testAsync("a creature taken off the room stays out of the pool; one put back returns to it", async () => {
  const at = block({ archer: 4 });
  await drawOnEntry([at.a.uuid]);
  at.a.system.roster = [];
  assert.deepEqual(left(at), [1]);
  assert.deepEqual(await putOneBack({ roomUuid: at.a.uuid, takenId: at.hold.system.pool.taken[0]?.id ?? "" }), { ok: true });
  assert.deepEqual([left(at), lines(at.a)], [[2], []]);
});

await testAsync("a reset empties the rooms of what they drew, keeps what else stands there, and lets them draw again", async () => {
  const at = block({ archer: 6 });
  await drawOnEntry([at.a.uuid, at.b.uuid]);
  at.a.system.roster.push({ uuid: "Actor.cook", name: "cook", notes: "", quantity: 1 });
  assert.deepEqual(await resetPool({ placeUuid: at.hold.uuid }), { ok: true });
  assert.deepEqual([left(at), lines(at.a), lines(at.b)], [[6], ["cook 1"], []]);
  await drawOnEntry([at.b.uuid]);
  assert.deepEqual(lines(at.b), ["archer 3"]);
  Object.assign(at.a.system.pool, { night: true });
  await drawOnEntry([at.a.uuid]);
  assert.deepEqual([lines(at.a), at.a.system.pool.entered], [["cook 1"], false], "one that draws only at night is empty by day, and still owes");
  await drawOnEntry([at.a.uuid], { night: true });
  assert.deepEqual(lines(at.a), ["cook 1", "archer 3"]);
});

await testAsync("a table changed after draws is read as it now is, never below none", async () => {
  const at = block({ archer: 4, lancer: 3 });
  throws = [1, 1, 1];
  await drawOnEntry([at.a.uuid]);
  const [archers] = at.table.results;
  if (archers) archers.weight = 2;
  assert.deepEqual(left(at), [0, 3]);
  at.table.results.shift();
  await drawOnEntry([at.b.uuid]);
  assert.deepEqual(lines(at.b), ["lancer 3"]);
});

test("a row's weight is its count, and its range where the weight was never set", () => {
  const counts = (/** @type {[number, number, number][]} */ ...rows) => poolRows(rows.map(([weight, from, to], i) => ({ id: `r${i}`, name: "", weight, range: [from, to] })), []).map(({ count }) => count);
  assert.deepEqual(counts([1, 1, 18], [1, 19, 24], [1, 25, 25]), [18, 6, 1]);
  assert.deepEqual(counts([5, 1, 1], [0, 1, 6], [3, 1, 9]), [5, 0, 3], "a weight somebody set stands, none at all included");
});

await testAsync("a body its room no longer holds is told apart, one for each that is gone", async () => {
  const at = block({ archer: 3 });
  await drawOnEntry([at.a.uuid]);
  const gone = () => standing(at.hold.system.pool.taken, (uuid) => /** @type {Doc | undefined} */ (world.get(uuid))?.system.roster ?? []).filter((one) => !one.stands).length;
  assert.equal(gone(), 0);
  at.a.system.roster = at.a.system.roster.map((line) => ({ ...line, quantity: 1 }));
  assert.equal(gone(), 2);
  world.delete(at.a.uuid);
  assert.equal(gone(), 3, "a room that is gone holds nobody");
});

console.log(`${passed} passed`);
