// @ts-check
/** Every actor and item sub-type the module declares, made with a name alone and stored again from what it holds. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { configOf, create, reset, said, systemModels, writes } from "./world.mjs";

/** @type {Record<string, Record<string, () => Promise<Record<string, unknown>>>>} */
const FILES = {
  Actor: {
    animal: () => import("../../scripts/lib/data/animal-data.mjs"),
    group: () => import("../../scripts/lib/data/group-data.mjs"),
    template: () => import("../../scripts/lib/data/template-data.mjs"),
    party: () => import("../../scripts/formation/party-actor.mjs"),
    location: () => import("../../scripts/location/data/location-data.mjs"),
    faction: () => import("../../scripts/factions/data/faction-data.mjs"),
    domain: () => import("../../scripts/domains/data/domain-data.mjs"),
    vehicle: () => import("../../scripts/vehicles/vehicle-data.mjs"),
  },
  Item: {
    attitude: () => import("../../scripts/influence/attitude-data.mjs"),
    class: () => import("../../scripts/classes/class-data.mjs"),
    race: () => import("../../scripts/classes/race-data.mjs"),
    magicType: () => import("../../scripts/classes/magic-type-data.mjs"),
    trap: () => import("../../scripts/formation/data/trap-data.mjs"),
    fight: () => import("../../scripts/formation/data/fight-data.mjs"),
    hazard: () => import("../../scripts/formation/data/hazard-data.mjs"),
    door: () => import("../../scripts/formation/data/door-data.mjs"),
    variation: () => import("../../scripts/equipment/data/variation-data.mjs"),
    merchandise: () => import("../../scripts/markets/data/merchandise-data.mjs"),
    marketReport: () => import("../../scripts/markets/data/report-data.mjs"),
    tradeRoute: () => import("../../scripts/markets/data/route-data.mjs"),
    venture: () => import("../../scripts/markets/data/venture-data.mjs"),
    structure: () => import("../../scripts/domains/data/structure-data.mjs"),
    spellPiece: () => import("../../scripts/magic/data/spell-piece-data.mjs"),
  },
};
await systemModels();

for (const [kind, files] of Object.entries(FILES)) {
  const { dataModels, documentClass } = configOf(kind);
  await test(`every ${kind} sub-type of the manifest is tried`, () => {
    const declared = documentClass.TYPES.filter((type) => type.startsWith("acks-extras."));
    assert.deepEqual(new Set(declared), new Set(Object.keys(files).map((type) => `acks-extras.${type}`)));
  });
  for (const [name, load] of Object.entries(files)) {
    const type = `acks-extras.${name}`;
    await test(`a blank ${name} is stored, and storing what it holds changes nothing`, async () => {
      reset();
      const loaded = await load();
      const model = loaded["default"] ?? Object.values(loaded).find((what) => typeof what === "function" && what.prototype instanceof foundry.abstract.TypeDataModel);
      dataModels[type] = model;
      const blank = await create(kind, { name: "Blank", type });
      assert.equal(blank.system.constructor, model);
      writes.length = 0;
      await blank.update({ system: blank.toObject().system });
      assert.deepEqual({ writes, said }, { writes: [], said: [] });
    });
  }
}
