/**
 * Who may write a rules table by hand (scripts/location/table-store.mjs):
 * `setTable` and the contract's `mayWriteTables` ask the permission on the
 * rules compendium, a GM who owns the unlocked pack, never the role alone.
 */
import assert from "node:assert/strict";
import { passed, testAsync as ok } from "./suite.mjs";

const user = { isGM: false };
const game = { user, packs: { get: () => null } };
globalThis.game = game;

const { ruledataImport } = await import("../scripts/location/table-store.mjs");
await import("../scripts/lib/rules/catalog.mjs");

await ok("mayWriteTables is a GM who owns the unlocked rules compendium, and setTable refuses every other seat", async () => {
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } };
  const pack = {
    documentName: "RollTable",
    locked: false,
    level: 3,
    getUserLevel() {
      return this.level;
    },
  };
  game.packs = { get: () => pack };
  user.isGM = true;
  assert.equal(ruledataImport.mayWriteTables(), true);
  const changes = [
    () => {
      user.isGM = false;
    },
    () => {
      user.isGM = true;
      pack.level = 2;
    },
    () => {
      pack.level = 3;
      pack.locked = true;
    },
  ];
  for (const change of changes) {
    change();
    assert.equal(ruledataImport.mayWriteTables(), false);
    await assert.rejects(() => ruledataImport.setTable("equipment", "unarmedStrike", { damage: "1d3" }), /only a GM who owns the unlocked rules compendium/u);
  }
});

await ok("a table with no codec cannot be written by hand", async () => {
  user.isGM = true;
  await assert.rejects(() => ruledataImport.setTable("nowhere", "nothing", {}), /no table codec/u);
});

console.log(`\n${passed} passed`);
