/**
 * The block on a locked house row: the location sheet's `#houseRowBlocked`
 * follows the place's ownership and the row's retrievable mark, cut out of the
 * source and run against a stand-in sheet. A seat that is not the place's owner
 * is shown no take on a locked row, so the branch is out of a seat's reach. The
 * rest of what a spoil in the house pile shows each seat, and that none is
 * offered a claim, is `tools/e2e/location/spoil.spec.mjs`.
 */
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync("scripts/location/apps/location-sheet.mjs", "utf8");
// `#houseRowBlocked`, cut out of the source and run against a mock sheet.
const head = source.indexOf("#houseRowBlocked(itemId, ownerUuid) {");
const body = source.slice(head + "#houseRowBlocked(itemId, ownerUuid) {".length, source.indexOf("\n  }\n", head));
const blocked = new Function("acksExtras", "MODULE_ID", `return function (itemId, ownerUuid) {${body}\n}`)({ lib: { money: { HOUSE_OWNER: "house" } } }, "acks-extras");
const sheet = (isOwner, retrievable) => ({ actor: { isOwner, items: { get: () => ({ flags: { "acks-extras": { storage: { retrievable } } } }) } } });
assert.equal(blocked.call(sheet(true, false), "r1", "house"), false, "the place's owner is blocked on no house row");
assert.equal(blocked.call(sheet(false, false), "r1", "house"), true, "another seat is blocked on a locked house row");
assert.equal(blocked.call(sheet(false, true), "r1", "house"), false, "and let through once it is marked retrievable");
assert.equal(blocked.call(sheet(false, false), "r1", "Actor.hero"), false, "a row stamped to a character is no house row");

console.log("test-location-spoil: 1 passed");
