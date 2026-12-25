// @ts-check
/** The equipment guide walked as written: its settings, weapon sets, a lamp, where gear is worn, containers, a silver flaw, variations and the item sheet. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, label, live, indexRows, openSheet, putSetting, stored, storedSetting, tab, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Change the equip limit and the proficiency penalties", { annotation: { type: "replaces", description: "guide:equipment#change-the-equip-limit, #proficiency" } }, async ({ judge }) => {
  const limit = await putSetting(judge, "acks-extras", "enforceMode", "resolve");
  const penalties = await putSetting(judge, "acks-extras", "proficiencyEnforcement", "on");
  try {
    await walkGuide(judge, "equipment", "change-the-equip-limit");
    await storedSetting(judge, "acks-extras", "enforceMode").toBe("veto");
    await walkGuide(judge, "equipment", "proficiency");
    await storedSetting(judge, "acks-extras", "proficiencyEnforcement").toBe("off");
    await expect(judge.locator("dialog[open]")).toHaveCount(0);
  } finally {
    await putSetting(judge, "acks-extras", "enforceMode", limit);
    await putSetting(judge, "acks-extras", "proficiencyEnforcement", penalties);
  }
});

test("See the penalty on the attack card @corpus", { annotation: { type: "replaces", description: "guide:equipment#the-penalty-on-the-attack-card" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character", ownership: { default: 3 }, system: { scores: { str: { value: 16 } } } });
  await ledger.create("Item", { name: "Two-Handed Sword", type: "weapon", system: { melee: true, missile: false, equipped: true } }, { parent: uuid });
  const win = await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "edit-the-training");
  await tab(win, "rolls");
  await win.locator('[data-action="roll"][data-roll^="wpn:"]').first().click({ modifiers: ["Shift"] });
  await walkGuide(judge, "equipment", "the-penalty-on-the-attack-card");
  await stored(judge, uuid, "effects.length").toBe(1);
});

test("Find the overlay settings", { annotation: { type: "replaces", description: "guide:equipment#named-items-and-overlays" } }, async ({ judge }) => {
  await walkGuide(judge, "equipment", "named-items-and-overlays");
  await storedSetting(judge, "acks-extras", "enforceMode").not.toBeNull();
});

test("Weapon sets", { annotation: { type: "replaces", description: "guide:equipment#weapon-sets" } }, async ({ judge, ledger }) => {
  const actor = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const sword = await ledger.create("Item", { name: "Sword", type: "weapon", system: { melee: true, missile: false } }, { parent: actor.uuid });
  await ledger.create("Item", { name: "Sling", type: "weapon", system: { melee: false, missile: true } }, { parent: actor.uuid });
  await openSheet(judge, actor.uuid);
  await walkGuide(judge, "equipment", "weapon-sets");
  await stored(judge, sword.uuid, "system.equipped").toBe(true);
});

test("Light a lamp", { annotation: { type: "replaces", description: "guide:equipment#lighting-a-lamp-from-your-own-sheet" } }, async ({ judge, ledger }) => {
  const actor = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Item", { name: "Lantern", type: "item" }, { parent: actor.uuid });
  await ledger.create("Item", { name: "Flask of oil", type: "item" }, { parent: actor.uuid });
  const win = await openSheet(judge, actor.uuid);
  await walkGuide(judge, "equipment", "lighting-a-lamp-from-your-own-sheet");
  await expect(win.locator('[data-action="lightAction"][data-light="lightShield"]').first()).toBeVisible();
});

test("Annotate gear and keep a container", { annotation: { type: "replaces", description: "guide:equipment#where-gear-is-worn, #stow-lock-and-empty" } }, async ({ judge, ledger }) => {
  const actor = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Item", { name: "Backpack", type: "item" }, { parent: actor.uuid });
  const rope = { name: "Coil of rope", type: "item" };
  await ledger.create("Item", rope);
  const win = await openSheet(judge, actor.uuid);
  await walkGuide(judge, "equipment", "where-gear-is-worn");
  await walkGuide(judge, "equipment", "stow-lock-and-empty");
  await expect(win.getByText(rope.name).first()).toBeVisible();
});

test("Declare what an item is", { annotation: { type: "replaces", description: "guide:equipment#declare-where-an-item-is-worn, #declare-clothing, #containers" } }, async ({ judge, ledger }) => {
  for (const anchor of ["declare-where-an-item-is-worn", "declare-clothing", "containers"]) {
    const { uuid } = await ledger.create("Item", { name: "Keepsake", type: "item" });
    const win = await openSheet(judge, uuid);
    if (anchor === "declare-where-an-item-is-worn") await walkGuide(judge, "equipment", "declare-where-an-item-is-worn");
    else if (anchor === "declare-clothing") await walkGuide(judge, "equipment", "declare-clothing");
    else await walkGuide(judge, "equipment", "containers");
    await stored(judge, uuid, "name").toBe("Keepsake");
    await win.locator('[data-action="close"]').first().click();
    await expect(win).toHaveCount(0);
  }
});

test("Give a monster the silver flaw", { annotation: { type: "replaces", description: "guide:equipment#give-a-monster-the-silver-flaw" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Bog runner", type: "monster" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "equipment", "give-a-monster-the-silver-flaw");
  await expect(judge.locator('input[name$="immunities.silverFlaw"]')).toBeChecked();
});

test("Write a variation and put it on an item", { annotation: { type: "replaces", description: "guide:equipment#writing-your-own, #put-a-variation-on-an-item" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.variation", ["system.key", "system.deltas.bonus", "system.cost.add"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "equipment", "writing-your-own");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.key": "quality.heirloom", "system.deltas.bonus": 1, "system.cost.add": 50 }]);
    const item = await ledger.create("Item", { name: "Keepsake", type: "item" });
    const win = await openSheet(judge, item.uuid);
    await walkGuide(judge, "equipment", "put-a-variation-on-an-item");
    await expect(win.locator('[data-action="removeVariation"]')).toHaveCount(1);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});

test("Chart a scene", { annotation: { type: "replaces", description: "guide:equipment#chart-a-scene" } }, async ({ judge, ledger }) => {
  await ledger.create("Scene", { name: "Reed fields", width: 1000, height: 1000 });
  const { uuid } = await ledger.create("Item", { name: "Keepsake", type: "item" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "equipment", "chart-a-scene");
  await stored(judge, uuid, "name").toBe("Keepsake");
});

test("Disguise an item", { annotation: { type: "replaces", description: "guide:equipment#disguise-an-item" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Item", { name: "Keepsake", type: "item" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "equipment", "disguise-an-item");
  await stored(judge, uuid, "name").toBe("Keepsake");
});

test("Say what an item provides", { annotation: { type: "replaces", description: "guide:equipment#what-an-item-provides" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Item", { name: "Keepsake", type: "item" });
  const win = await openSheet(judge, uuid);
  await walkGuide(judge, "equipment", "what-an-item-provides");
  const PROVISION_PREFIX = "ACKS-EQUIPMENT.itemSheet.provision";
  const reads = label(`${PROVISION_PREFIX}.readsSized`, { kind: label(`${PROVISION_PREFIX}.provides.food`), size: label(`${PROVISION_PREFIX}.sizeMany`, { n: 3 }), source: label(`${PROVISION_PREFIX}.sourceHand`) });
  await expect(win.getByText(reads)).toBeVisible();
});

test("Look a weapon over", { annotation: { type: "replaces", description: "guide:equipment#the-item-sheet, #silvered-weapons" } }, async ({ judge, ledger }) => {
  const weapon = { name: "Reed knife", type: "weapon", system: { melee: true } };
  const first = await ledger.create("Item", weapon);
  await openSheet(judge, first.uuid);
  await walkGuide(judge, "equipment", "the-item-sheet");
  const second = await ledger.create("Item", weapon);
  await openSheet(judge, second.uuid);
  await walkGuide(judge, "equipment", "silvered-weapons");
  await stored(judge, second.uuid, "name").toBe("Reed knife");
});
