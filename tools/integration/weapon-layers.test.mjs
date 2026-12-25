// @ts-check
/** What a weapon carries while it is scavenged, named or both, and what clearing each leaves, on the system's own weapon. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { create, reset, said, systemModels } from "./world.mjs";

await systemModels();
const { recomputeItemFields } = await import("../../scripts/equipment/properties.mjs");

const LAYERS = {
  scavenged: { damage: -1, attack: 0, encumbrance: 0, ac: 0, valueMultiplier: 0.5 },
  named: { ladder: ["damage", "hit"], unlocked: 1 },
};

/** @type {["scavenged" | "named", "scavenged" | "named"][]} */
const ORDERS = [["scavenged", "named"], ["named", "scavenged"]];
for (const order of ORDERS) {
  await test(`two layers hold together and clear apart, ${order[0]} put on first`, async () => {
    reset();
    const blade = await create("Item", { name: "Blade", type: "weapon", system: { cost: 10, weight6: 1, bonus: { attack: 0, damage: 2 } } });
    const recompute = () => recomputeItemFields(/** @type {Item.Stored} */ (/** @type {unknown} */ (blade)));
    const figures = () => {
      const { bonus, cost } = /** @type {{bonus: {attack: number, damage: number}, cost: number}} */ (blade.system);
      return { attack: bonus.attack, damage: bonus.damage, cost };
    };
    const bare = figures();
    for (const key of order) {
      await blade.setFlag("acks-extras", key, LAYERS[key]);
      await recompute();
    }
    assert.deepEqual(figures(), { attack: 0, damage: 2, cost: 5 }, "both layers count");
    await blade.unsetFlag("acks-extras", "scavenged");
    await recompute();
    assert.deepEqual(figures(), { attack: 0, damage: 3, cost: 10 }, "clearing the wear keeps the name's bonus");
    await blade.unsetFlag("acks-extras", "named");
    await recompute();
    assert.deepEqual(figures(), bare, "clearing both restores the weapon");
    assert.equal(blade.getFlag("acks-extras", "pristine"), undefined);
    assert.deepEqual(said, []);
  });
}
