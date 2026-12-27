// @ts-check
/**
 * What windows hold in sockets where they once took typed names: the lists a
 * socket offers, and what a room, a unit, a defeated creature, a monster's
 * related stat line and a spell's reverse keep of the document put there, and
 * the card of the creatures a throw met. Every name and figure is invented.
 *
 * Usage: node tools/test-typed-things.mjs
 */
import assert from "node:assert/strict";
import { echoWords, partyFoundry } from "./foundry-mock.mjs";
import { sourceDoc } from "./lib-shelf-mock.mjs";
import { passed, test, testAsync } from "./suite.mjs";

const M = "acks-extras";
/** @type {Map<string, object>} */
const docs = new Map();
/** @type {Map<string, object>} */
const world = new Map();
/**
 * A world actor, invented.
 * @param {string} id
 * @param {string} name
 * @param {string} [type]
 * @param {object} [over]
 */
const actor = (id, name, type = "monster", over = {}) => {
  const made = { .../** @type {object} */ (sourceDoc(id, name, type, `zz.${id}`)), documentName: "Actor", type, uuid: `Actor.${id}`, visible: true, getFlag: () => undefined, ...over };
  docs.set(made.uuid, made);
  world.set(id, made);
  return made;
};
const docAt = (/** @type {string} */ uuid) => docs.get(uuid) ?? null;
Object.assign(world, { [Symbol.iterator]: () => world.values() });
Object.assign(globalThis, {
  CONFIG: { Item: { compendiumIndexFields: [] }, Actor: { compendiumIndexFields: [] } },
  Hooks: { on: () => 0, once: () => 0, call: () => true, callAll: () => true },
  foundry: partyFoundry(),
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(docAt(uuid)),
  fromUuidSync: docAt,
  game: { packs: [], actors: world, items: new Map(), journal: [], tables: [], folders: [], user: { isGM: true }, settings: { get: () => undefined }, i18n: echoWords },
});

const { creatureChoices, creatureOrGroupChoices, creatureOrVariantChoices, isCreatureOrGroup } = await import("../scripts/lib/library-choices.mjs");
const { heldView } = await import("../scripts/lib/document-socket.mjs");
const { heroFigures, platoonsFrom } = await import("../scripts/formation/unit-source.mjs");
const { heldAt, kindSaid, thingAt } = await import("../scripts/formation/rooms.mjs");
const { levelsOf } = await import("../scripts/formation/room-logic.mjs");
const { registerTable, PRIORITY } = await import("../scripts/lib/tables.mjs");
const { countIn, readCount, viewFoes } = await import("../scripts/formation/foes-logic.mjs");
const { countCard } = await import("../scripts/lib/occupant-count.mjs");
const { variantsView } = await import("../scripts/monsters/variant-sockets.mjs");
const { reverseView } = await import("../scripts/magic/spell-reverse.mjs");

const group = actor("grp", "Reed band", `${M}.group`, { system: { stacks: [
  { template: { label: "Spears", snapshot: { flags: { [M]: { extras: { hd: { count: 1, bonus: 0 } } } }, system: { saves: { death: { value: 14 } } } } }, size: { current: 12 } },
  { template: { label: "Fallen", snapshot: {} }, size: { current: 0 } },
  { template: { label: "Whelps", snapshot: { flags: { [M]: { extras: { hd: { count: 1, bonus: -1 } } } } } }, size: { current: 4 } },
] } });
const newt = actor("newt", "Marsh newt", "monster", { flags: { [M]: { extras: { hd: { count: 3, bonus: 1 } } } }, system: { ac: { value: 4 } } });
const cleric = actor("wren", "Wren", "character", { system: { ac: { value: 6 } } });
actor("moth", "Moth", "monster", { visible: false });

await testAsync("a list offers every creature a seat may see, and groups only where one fits", async () => {
  assert.deepEqual((await creatureChoices()).map(({ name }) => name), ["Marsh newt", "Wren"]);
  assert.deepEqual((await creatureOrGroupChoices()).map(({ name }) => name), ["Marsh newt", "Reed band", "Wren"]);
  assert.equal(isCreatureOrGroup({ documentName: "Item", type: "monster" }), false);
  assert.equal(isCreatureOrGroup({ documentName: "Actor", type: `${M}.location` }), false);
});

test("a row with no document keeps its words and opens nothing", () => {
  const [bare] = heldView({ key: "a", legend: "Unit", uuid: "", name: "Hill militia" }).rows;
  assert.deepEqual([bare?.uuid, bare?.name, bare?.openAction, bare?.locked], ["", "Hill militia", "", true]);
  const [linked] = heldView({ key: "a", legend: "Unit", uuid: newt.uuid, name: "Called so" }).rows;
  assert.deepEqual([linked?.name, linked?.openAction !== "", linked?.locked], ["Called so", true, true]);
});

test("a hero's board is filled from the sheet, and left alone where it says nothing", () => {
  assert.equal(heroFigures(newt).ac, 4);
  assert.equal(heroFigures(newt).hd, 3);
  assert.equal(heroFigures(cleric).abilities, null, "no page read, no count");
  registerTable({ id: "battles", tables: { figures: { classAbilities: 3, casterAbilities: 5 } } }, { priority: PRIORITY.WORLD, source: "test" });
  assert.equal(heroFigures(cleric).abilities, 3);
  docs.set("Item.sage", { documentName: "Item", type: "acks-extras.class", uuid: "Item.sage", system: { casting: [{ key: "arcane" }] } });
  assert.equal(heroFigures(actor("sage", "Sage", "character", { getFlag: () => ({ uuid: "Item.sage" }) })).abilities, 5);
  assert.deepEqual(heroFigures({ type: "monster" }), { ac: null, hd: null, abilities: null });
});

await testAsync("a group joins a fight as one platoon for each body still standing", async () => {
  const units = await platoonsFrom(group.uuid);
  assert.deepEqual(units.map(({ name, uuid, groupUuid, level, save, br }) => [name, uuid, groupUuid, level, save, br]), [
    ["Spears (Reed band)", group.uuid, group.uuid, null, 14, null],
    ["Whelps (Reed band)", group.uuid, group.uuid, null, null, null],
  ]);
  assert.deepEqual((await platoonsFrom(newt.uuid)).map(({ name, groupUuid, men }) => [name, groupUuid, men]), [["Marsh newt", "", 1]]);
  assert.deepEqual(await platoonsFrom("Actor.gone"), []);
});

await testAsync("a room keeps the creature or trap put in it, and what it holds says its kind", async () => {
  docs.set("Item.pit", { documentName: "Item", name: "Reed pit", uuid: "Item.pit" });
  assert.deepEqual(await heldAt("Item.pit"), { what: "Reed pit", uuid: "Item.pit", xp: null });
  assert.equal((await thingAt("Item.pit"))?.kind, "trap");
  assert.equal((await thingAt(newt.uuid))?.held.uuid, newt.uuid);
  assert.deepEqual(await heldAt("Actor.gone"), { what: "", uuid: "", xp: null });
  assert.equal(kindSaid({ kind: "unique" }, "monster"), "unique");
  assert.equal(kindSaid({}, "monster"), "monster");
});

test("a creature or a trap put in a room makes it that kind, whatever was said, and a room of another kind counts no creature", () => {
  assert.deepEqual([kindSaid({ kind: "trap" }, "monster"), kindSaid({ kind: "monster" }, "trap"), kindSaid({ kind: "empty" }, "monster"), kindSaid({ kind: "trap" })], ["monster", "trap", "empty", "trap"]);
  const room = (/** @type {import("../scripts/formation/room-logic.mjs").RoomKind} */ kind) => /** @type {import("../scripts/formation/room-logic.mjs").Room} */ (/** @type {unknown} */ ({ id: kind, kind, level: 1, count: 2, xp: 7, letter: "" }));
  assert.deepEqual(levelsOf([room("monster"), room("trap"), room("empty"), room("unique")], {}, null).map(({ xp, unknown }) => [xp, unknown]), [[28, 0]]);
});

test("a defeated creature keeps its sheet when more of it fall, and a broken link is refused", () => {
  const facts = { rating: null, stated: 5 };
  const rows = countIn([{ id: "a", name: "Newt", met: 1, down: 1, count: null, xp: null, facts, uuid: "" }], [{ name: "Newt", met: 2, down: 2, facts, uuid: newt.uuid }], () => "b");
  assert.deepEqual(rows.map(({ uuid, down }) => [uuid, down]), [[newt.uuid, 3]]);
  assert.equal(viewFoes(rows, {}, { table: null, beyond: null }).rows[0]?.uuid, newt.uuid);
  assert.equal(readCount({ name: "Newt", met: 1, down: 1, uuid: "<b>Actor.x</b>" })?.uuid, "");
  assert.equal(readCount({ name: "Newt", met: 1, down: 1, uuid: "Compendium.acks-extras.people.Actor.abc" })?.uuid, "Compendium.acks-extras.people.Actor.abc");
});

test("a related stat line reads its document's name on one line, with the old words beside it", () => {
  const { rows, canDrop } = variantsView([{ label: "Whelp", uuid: newt.uuid }, { label: "Marsh newt", uuid: newt.uuid }, { label: "Elder", uuid: null }, { label: "Whelp", uuid: "Actor.gone" }], true);
  assert.deepEqual(rows.map(({ name, caption }) => [name, caption]), [["Marsh newt (Whelp)", ""], ["Marsh newt", ""], ["Elder", ""], ["Whelp", ""]]);
  assert.equal(canDrop, true);
  assert.equal(variantsView([], false).canDrop, false);
});

test("a spell's reverse shows what is held, else the name the page gives, else an empty socket", () => {
  const [found] = reverseView({ name: "Old" }, { uuid: "Item.x", name: "Glimmer" }, true).rows;
  assert.deepEqual([found?.uuid, found?.name], ["Item.x", "Glimmer"]);
  const [named] = reverseView({ cookbookId: "zz.a", name: "Gloom" }, null, true).rows;
  assert.deepEqual([named?.uuid, named?.name], ["", "Gloom"]);
  assert.deepEqual(reverseView(null, null, true).rows, []);
});

await testAsync("with the pages read, a body of troops splits into platoons, each with its level and rating", async () => {
  const put = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ tables) => {
    registerTable({ id, tables }, { priority: PRIORITY.WORLD, source: "test" });
  };
  put("wages", { commandCapacity: { platoonLevel: 9, platoonInfantry: 10, platoonCavalry: 6, halfLevel: 5, halfInfantry: 5, halfCavalry: 3, squadLevel: 2, squadInfantry: 2, squadCavalry: 1 } });
  put("forays", { levels: { rows: [{ level: 1, monsterMin: 0 }, { level: 4, monsterMin: 70 }] } });
  put("battles", { ratings: { rows: [{ id: "spear", human: 3, ogre: 8 }] } });
  const body = (/** @type {string} */ label, /** @type {number} */ current, /** @type {object} */ over) => ({ template: { label, snapshot: { system: { details: { xp: 90 } } } }, size: { current }, ...over });
  const band = actor("host", "Host", `${M}.group`, { system: { stacks: [body("Men", 23, { service: { type: "spear" } }), body("Riders", 6, { mounted: true, service: { type: "spear" } }), body("Ogres", 7, { service: { type: "spear", people: "ogre" } })] } });
  assert.deepEqual((await platoonsFrom(band.uuid)).map(({ name, men, whole, br, level }) => [name.split(" ", 1)[0], men, whole, br, level]), [
    ["Men", 10, 10, 3, 1], ["Men", 10, 10, 3, 1], ["Men", 3, 10, 3, 1], ["Riders", 6, 6, 3, 1], ["Ogres", 6, 6, 8, 4], ["Ogres", 1, 6, 8, 4],
  ]);
});

await testAsync("a room's list offers a template's variants, and the one picked keeps its own name and figures", async () => {
  const system = { base: { merge: { details: { xp: 5 } } }, axes: [{ key: "variant", options: [
    { key: "tall", label: "Tall", nameLabel: "Wader, Tall", merge: { details: { xp: 40 } } },
    { key: "short", label: "Short", nameLabel: "Marsh newt" },
  ] }] };
  const template = actor("wader", "Wader", `${M}.template`, { system });
  const offered = await creatureOrVariantChoices();
  assert.equal(offered.filter(({ name }) => name === "Marsh newt").length, 1, "a creature of its own stands before a variant of its name");
  const tall = offered.find(({ name }) => name === "Wader, Tall");
  assert.ok(tall && !tall.uuid.includes("."), "the variant is offered by a key no socket reads as a document's");
  const { kind, held } = await thingAt(tall.uuid) ?? {};
  assert.deepEqual([kind, held], ["monster", { what: "Wader, Tall", uuid: template.uuid, xp: 40 }]);
});

test("the card of a count says beside each creature whether it is in its lair, and nothing where that is not known", () => {
  const card = countCard({ title: "Met", lines: [{ name: "Marsh newt", count: 3, source: "1d4", lairText: "At home, by the map" }, { name: "Moth", count: 1 }] });
  assert.equal(card.split("At home, by the map").length, 2);
  assert.ok(!countCard({ title: "Met", lines: [{ name: "Moth", count: 1 }] }).includes("undefined"));
});

console.log(`\ntest-typed-things: ${passed} tests passed`);
