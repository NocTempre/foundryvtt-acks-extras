// @ts-check
/** A repair of an imported creature: what it holds afterwards against a fresh create of the same build. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { create, reset, said, systemModels, writes } from "./world.mjs";

/** @typedef {import("./world.mjs").Doc} Doc */

await systemModels();
const { actorPolicy, asMinted, refreshImported } = await import("../../scripts/importer/refresh.mjs");

/** @type {(name: string, system?: object, flags?: object) => object} */
const weapon = (name, system = {}, flags = {}) => ({ name, type: "weapon", system, flags: { "acks-extras": flags } });
const minted = /** @type {(item: object) => object} */ (asMinted);
/** @type {(items: object[], stamp?: object) => object} */
const build = (items, stamp = {}) => ({
  name: "Trial Beast", type: "monster", system: { details: { alignment: "N" } }, items: items.map(minted),
  flags: { "acks-extras": { cookbook: { id: "trial.beast", cite: "MM p. 1", ...stamp } } },
});
/** @type {(actor: Doc) => object[]} What each item holds, apart from what core gives a document of its own. */
const contents = (actor) => [...actor.items.values()].map((item) => ({ ...item.toObject(), _id: null, _stats: null, ownership: null }));
/** @type {(actor: Doc) => string[]} */
const clawIds = (actor) => [...actor.items.values()].filter((item) => item.name === "Claw").map((item) => item.id);
/** @type {(actor: Doc, data: object) => Promise<void>} */
const repair = async (actor, data) => {
  const plan = /** @type {{refused?: string}} */ (await refreshImported(/** @type {Parameters<typeof refreshImported>[0]} */ (/** @type {unknown} */ (actor)), data, actorPolicy(data)));
  assert.equal(plan.refused, undefined);
};
const beast = () => {
  reset();
  return create("Actor", build([weapon("Claw", { cost: 3 }, { old: { mark: 1 } }), weapon("Claw"), weapon("Tail")], { unaudited: true }));
};

await test("the items equal a fresh create of the build, and a pair keeps its id", async () => {
  const actor = await beast();
  const next = build([weapon("Claw", { weight6: 2 }), weapon("Claw"), weapon("Horn")]);
  const claws = clawIds(actor);
  await repair(actor, next);
  assert.deepEqual(contents(actor), contents(await create("Actor", next)));
  assert.deepEqual(clawIds(actor), claws);
  assert.deepEqual(said, []);
});

await test("a stamp key no import writes any more is gone", async () => {
  const actor = await beast();
  await repair(actor, build([weapon("Claw")]));
  assert.deepEqual(actor.getFlag("acks-extras", "cookbook"), { id: "trial.beast", cite: "MM p. 1" });
});

await test("a second repair from the same build writes nothing to the items", async () => {
  const actor = await beast();
  const next = build([weapon("Claw", { weight6: 2 }), weapon("Tail")]);
  await repair(actor, next);
  writes.length = 0;
  await repair(actor, next);
  assert.deepEqual(writes.filter((write) => write.type === "Item"), []);
});

await test("an item the Judge added stays", async () => {
  const actor = await beast();
  const [own] = await actor.createEmbeddedDocuments("Item", [weapon("Collar")]);
  assert.ok(own);
  await repair(actor, build([weapon("Claw")]));
  assert.ok(actor.items.has(own.id));
});
