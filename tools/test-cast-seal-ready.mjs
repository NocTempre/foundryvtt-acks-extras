/**
 * Offline test of the door-seal sweep a GM's window runs at `ready`
 * (scripts/magic/cast-seal-live.mjs `registerCastSeal`, `sweepSeals`): the
 * sweep waits until the window knows who leads its seat, so a window still
 * joining the election neither skips the sweep nor runs it as a follower.
 *
 * Run: node tools/test-cast-seal-ready.mjs
 */
import assert from "node:assert/strict";

let failed = 0;
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n     ${err?.stack ?? err}`);
  }
}

const once = new Map();
globalThis.Hooks = {
  once(name, fn) {
    if (!once.has(name)) once.set(name, []);
    once.get(name).push(fn);
  },
  on() {},
};
const fire = (name) => {
  for (const fn of once.get(name) ?? []) fn();
  once.delete(name);
};
const listeners = new Map();
const unload = [];
globalThis.socketlib = { registerModule: () => ({ register: () => {} }) };
globalThis.window = { addEventListener: (type, fn) => unload.push([type, fn]), removeEventListener() {} };
globalThis.foundry = { utils: { randomID: () => "self" }, data: { operators: { ForcedDeletion: class ForcedDeletion {} } } };

const writes = [];
/** A scene whose one door carries a seal stamp naming a cast that no record holds. */
const orphanedDoor = () => {
  const wall = {
    id: "w1",
    ds: 2,
    c: [0, 0, 100, 0],
    flags: { "acks-extras": { sealedBy: { was: 0, casts: ["gone"] } } },
    update: async (data) => {
      writes.push(data);
    },
  };
  return { id: "s1", walls: [wall], tokens: [] };
};
globalThis.game = {
  view: "game",
  user: { id: "gm", isGM: true },
  users: { activeGM: { isSelf: true }, get: (id) => ({ id, isGM: id === "gm" }) },
  scenes: [orphanedDoor()],
  actors: [],
  socket: {
    connected: true,
    io: { engine: {} },
    on: (event, fn) => listeners.set(event, [...(listeners.get(event) ?? []), fn]),
    emit() {},
  },
};

const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const deliver = (op, from) => {
  for (const fn of listeners.get("module.acks-extras") ?? []) fn({ seatElection: { op, from } }, "gm");
};

await import("../scripts/lib/sockets.mjs");
const { registerCastSeal } = await import("../scripts/magic/cast-seal-live.mjs");
registerCastSeal();
fire("socketlib.ready");

await test("a seal due before the page loaded is swept once the window learns it leads", async () => {
  fire("ready");
  await settle();
  assert.equal(writes.length, 0, "a window still joining the election writes nothing yet");
  deliver("claim", "self");
  await settle();
  assert.equal(writes.length, 1, "the sweep that waited runs when the window leads its seat");
  assert.equal(writes[0].ds, 0, "the door goes back to the state it was found in");
});

await test("a window that follows its seat's lead never sweeps", async () => {
  writes.length = 0;
  game.scenes = [orphanedDoor()];
  const { sweepSeals } = await import("../scripts/magic/cast-seal-live.mjs");
  deliver("claim", "other");
  assert.equal(await sweepSeals(), 0);
  assert.equal(writes.length, 0, "only the lead writes a wall");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
