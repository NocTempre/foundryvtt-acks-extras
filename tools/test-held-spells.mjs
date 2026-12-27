// @ts-check
/**
 * What a party holds by concentration (`magic/held-view.mjs`,
 * `formation/held-spells.mjs`) and what the party's pace does about it: who
 * holds what off a cast's record and off a condition set by hand, that a held
 * spell never slows a party that explores, that hurrying and a still hold are
 * warned of, and where the token's pictures lie. Stand-in documents; every
 * name and figure is invented.
 *
 * Usage: node tools/test-held-spells.mjs
 */
import assert from "node:assert/strict";
import { partyFoundry } from "./foundry-mock.mjs";
import { fileWords } from "./lang-mock.mjs";
import { testAsync as t } from "./suite.mjs";

const nothing = () => null;
const world = /** @type {Record<string, unknown>} */ (globalThis);
/** @type {Map<string, object>} */
const actors = new Map();
world["Hooks"] = { callAll: nothing, on: nothing, once: nothing, off: nothing };
world["foundry"] = partyFoundry();
world["CONFIG"] = { Actor: { dataModels: {}, documentClass: { prototype: {} } }, Item: { dataModels: {} }, RegionBehavior: { dataModels: {}, typeIcons: {} }, Token: { documentClass: { prototype: {} } } };
world["CONST"] = { GRID_TYPES: {}, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OWNER: 3 } };
world["canvas"] = { scene: null, tokens: { controlled: [] } };
world["ui"] = { notifications: { info: nothing, warn: nothing, error: nothing } };
world["game"] = {
  settings: { get: () => ({}) },
  i18n: fileWords,
  user: { id: "gm", isGM: true },
  users: [],
  actors: { get: (/** @type {string} */ id) => actors.get(id) ?? null, [Symbol.iterator]: () => /** @type {Iterator<object>} */ (actors.values()) },
  scenes: { get: () => null },
  tables: { get: () => null, contents: [] },
};

const { heldSpellsOf } = await import("../scripts/magic/held-view.mjs");
const { conditionLabel } = await import("../scripts/lib/conditions.mjs");
const { heldRecordData } = await import("../scripts/magic/cast-held.mjs");
const { heldView, holdersOf } = await import("../scripts/formation/held-spells.mjs");
const { heldSlots } = await import("../scripts/formation/held-glyph.mjs");
const { partySpeed } = await import("../scripts/formation/formation-model.mjs");

/** A walker of the given speeds. */
function walker(/** @type {string} */ id, exploration = 113, combat = 37) {
  const actor = {
    id, uuid: `Actor.${id}`, name: id, type: "character", items: [], flags: {}, statuses: new Set(), effects: /** @type {object[]} */ ([]),
    system: { config: { movementAuto: true }, encumbrance: { value: 0, max: 20 }, movement: { mod: 0, base: exploration }, movementacks: { exploration, combat }, hp: { value: 5, max: 5 } },
    getFlag: nothing, testUserPermission: () => true, isOwner: true,
  };
  actors.set(id, actor);
  return actor;
}
const record = (/** @type {string} */ held, name = "Quill Bolt") => heldRecordData({ spell: { uuid: "Item.q", name, img: "quill.webp" }, caster: { uuid: "Actor.c" }, castId: "c1", role: "caster" }, { held, now: 0 });
const party = (/** @type {string} */ pace, /** @type {string[]} */ ...ids) => ({ id: "f", members: ids.map((actorId) => ({ actorId, roles: [] })), stance: { pace }, lights: [], clock: {} });

await t("a cast's record names its spell, and always shows its icon on the caster's own token", () => {
  const data = record("mobile");
  assert.equal(/** @type {{showIcon?: number}} */ (data).showIcon, 2);
  assert.deepEqual(heldSpellsOf({ effects: [data] }), [{ name: "Quill Bolt", img: "quill.webp", stationary: false }]);
  assert.deepEqual(heldSpellsOf({ effects: [{ ...data, disabled: true }] }), []);
});

await t("a condition set by hand is a hold, named by the effect that sets it if by anything, and nothing held is nothing", () => {
  assert.equal(heldSpellsOf({ statuses: new Set(["concentrating"]) }).length, 1);
  assert.equal(heldSpellsOf({ statuses: new Set(["concentrating-and-stationary", "concentrating"]) })[0]?.stationary, true);
  assert.deepEqual(heldSpellsOf(null), []);
  const named = { name: "Moss veil", img: "veil.webp", statuses: ["concentrating-and-stationary"] };
  assert.deepEqual(heldSpellsOf({ effects: [named, { ...named, disabled: true }], statuses: new Set(named.statuses) }), [{ name: "Moss veil", img: "veil.webp", stationary: true }], "an effect a hand named names the spell");
  assert.deepEqual(heldSpellsOf({ effects: [record("mobile"), named] }).map(({ name }) => name), ["Quill Bolt", "Moss veil"]);
  assert.equal(heldSpellsOf({ effects: [{ name: conditionLabel("concentrating"), img: "eye.svg", statuses: ["concentrating"] }], statuses: new Set(["concentrating"]) })[0]?.img, null, "the bare condition names none");
});

await t("a held spell does not slow a party that explores, and warns of nothing", () => {
  const mage = walker("Mage");
  walker("Guard", 71, 23);
  const order = party("careful", "Mage", "Guard");
  const before = [partySpeed(party("careful", "Mage"), { dark: false }), partySpeed(order, { dark: false })];
  mage.effects.push(record("mobile"));
  assert.deepEqual([partySpeed(party("careful", "Mage"), { dark: false }), partySpeed(order, { dark: false })], before);
  assert.deepEqual(before, [113, 71]);
  const view = heldView(order);
  assert.deepEqual([view.count, view.risk, view.lines], [1, false, ["Mage is holding Quill Bolt"]]);
});

await t("a hurried party is warned with both speeds, and a journey of its day's travel instead", () => {
  const order = party("hurried", "Mage", "Guard");
  const [warning = ""] = heldView(order).warnings;
  assert.match(warning, /Quill Bolt.*23'.*37'/u);
  const [travel = ""] = heldView(order, { journey: true }).warnings;
  assert.match(travel, /Quill Bolt.*day/u);
  assert.doesNotMatch(travel, /23'/u);
});

await t("a still hold is warned of at any pace, and a member left behind holds nothing for the party", () => {
  walker("Seer").effects.push(record("stationary", "Quill Wall"));
  const order = party("careful", "Seer");
  assert.match(heldView(order).warnings[0] ?? "", /Quill Wall/u);
  assert.deepEqual(holdersOf({ ...order, members: [{ actorId: "Seer", roles: [], left: true }] }), []);
});

await t("the token's pictures stay inside its height, and one is always drawn", () => {
  const slots = heldSlots({ h: 100, ui: 1, count: 5 });
  assert.equal(slots.length, 3);
  assert.ok(slots.every(({ y, size }) => y >= 0 && y + size <= 100));
  assert.equal(heldSlots({ h: 20, ui: 1, count: 2 }).length, 1);
});
