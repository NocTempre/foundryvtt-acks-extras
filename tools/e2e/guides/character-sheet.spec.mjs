// @ts-check
/** The character sheet guide walked as written: the sheet switched and folded, gear set down and taken, a mount, coin divided and gathered, training, tags, a wound, a disguise, the official sheet window and the status palette. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, actorRows, coin, frames, label, openSheet, playerIds, putSetting, shut, stored, storedSetting, tokenPoint, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Switch the sheet and fold it", { annotation: { type: "replaces", description: "guide:character-sheet#switch-to-the-systems-sheet, #folding" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "switch-to-the-systems-sheet");
  const win = await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "folding");
  await expect(win.locator('[data-action="tab"][data-tab="rolls"]')).toBeVisible();
});

test("Choose what the board counts", { annotation: { type: "replaces", description: "guide:character-sheet#choose-what-the-board-counts" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const rope = await ledger.create("Item", { name: "Rope", type: "item", system: { quantity: 4 } }, { parent: uuid });
  const win = await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "choose-what-the-board-counts");
  const cell = win.locator(`[data-cell="item-${rope.id}"]`);
  await expect(cell).toContainText("4");
  await cell.click();
  await expect(cell).toHaveCount(0);
});

test("Set a pack down, take from it and mount", { annotation: { type: "replaces", description: "guide:character-sheet#set-a-pack-down-and-take-from-it, #mount-an-animal" } }, async ({ judge, ledger }) => {
  const actor = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Item", { name: "Backpack", type: "item" }, { parent: actor.uuid });
  const rope = { name: "Coil of rope", type: "item" };
  await ledger.create("Item", rope);
  await ledger.create("Actor", { name: "Bess", type: "monster" });
  const scene = await ledger.create("Scene", { name: "Reed fields", width: 1000, height: 1000 });
  await ledger.create("Token", { name: "Marcus", actorId: actor.id, actorLink: true, x: 400, y: 400 }, { parent: scene.uuid });
  const places = async () => (await actorRows(judge, "acks-extras.location")).map((r) => r.uuid);
  const before = new Set(await places());
  await viewScene(judge, scene.id);
  try {
    const win = await openSheet(judge, actor.uuid);
    await walkGuide(judge, "character-sheet", "set-a-pack-down-and-take-from-it");
    await expect(win.getByText(rope.name).first()).toBeVisible();
    await walkGuide(judge, "character-sheet", "mount-an-animal");
    await expect(win.locator('[data-action="mountDismount"]')).toHaveCount(0);
  } finally {
    for (const uuid of await places()) if (!before.has(uuid)) await ledger.track(uuid, "Actor");
  }
});

test("Divide coin and gather it", { annotation: { type: "replaces", description: "guide:character-sheet#coin-and-stacks, #where-coin-is-paid-from-and-where-it-lands" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const gold = await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 10, coppervalue: 100 } }, { parent: uuid });
  const win = await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "coin-and-stacks");
  await stored(judge, gold.uuid, "system.quantity").toBe(6);
  await walkGuide(judge, "character-sheet", "where-coin-is-paid-from-and-where-it-lands");
  await expect(win.locator("[data-coin-order-gather]")).toHaveCount(0);
  expect(await coin(judge, uuid)).toBe(1000);
});

test("Edit the training", { annotation: { type: "replaces", description: "guide:character-sheet#edit-the-training" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "edit-the-training");
  await stored(judge, uuid, "effects.length").toBe(1);
});

test("State alignment and homeland", { annotation: { type: "replaces", description: "guide:character-sheet#state-alignment-and-homeland" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "state-alignment-and-homeland");
  await stored(judge, uuid, "system.details.alignment").toBe("Neutral");
});

test("Give a class a starting age", { annotation: { type: "replaces", description: "guide:character-sheet#give-a-class-a-starting-age" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Item", { name: "Reed cutter", type: "acks-extras.class" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "give-a-class-a-starting-age");
  await stored(judge, uuid, "system.startingAge").toBe("3d6");
});

test("Record a wound by hand", { annotation: { type: "replaces", description: "guide:character-sheet#record-a-wound-by-hand" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "record-a-wound-by-hand");
  await stored(judge, uuid, "effects.length").toBe(0);
});

test("Disguise", { annotation: { type: "replaces", description: "guide:character-sheet#disguise" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "disguise");
  await stored(judge, uuid, "name").toBe("Marcus");
});

test("The official sheet windows", { annotation: { type: "replaces", description: "guide:character-sheet#make-a-character-from-a-sheet, #open-the-official-sheet-window" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await walkGuide(judge, "character-sheet", "make-a-character-from-a-sheet");
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "open-the-official-sheet-window");
  await stored(judge, uuid, "name").toBe("Marcus");
});

test("Arrange the palette", { annotation: { type: "replaces", description: "guide:character-sheet#arranging-the-palette" } }, async ({ judge }) => {
  const was = await putSetting(judge, "acks-extras", "statusPalette", {});
  try {
    await walkGuide(judge, "character-sheet", "arranging-the-palette");
    await storedSetting(judge, "acks-extras", "statusPalette").not.toEqual({});
  } finally {
    await putSetting(judge, "acks-extras", "statusPalette", was);
  }
});

test("Look at the throws and the class from a player's seat", { annotation: { type: "replaces", description: "guide:character-sheet#rolls, #class-magic-followers-notes-effects" } }, async ({ judge, player, ledger }) => {
  /** @type {unknown} */
  const seats = await playerIds(judge);
  const ids = /** @type {{ player: string }} */ (seats);
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character", ownership: { default: 0, [ids.player]: 3 } });
  await openSheet(player, uuid);
  await walkGuide(player, "character-sheet", "class-magic-followers-notes-effects");
  await walkGuide(player, "character-sheet", "rolls");
  // The guide ends on the open board.
  await shut(frames(player).filter({ has: player.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }) }));
  await stored(player, uuid, "name").toBe("Marcus");
});

test("See a condition on the palette and the tracker", { annotation: { type: "replaces", description: "guide:character-sheet#conditions" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const runner = await ledger.create("Actor", { name: "Bog runner", type: "monster" });
  const scene = await ledger.create("Scene", { name: "Reed fields", width: 1000, height: 1000, tokenVision: false });
  const token = await ledger.create("Token", { name: "Marcus", actorId: marcus.id, actorLink: true, x: 400, y: 400 }, { parent: scene.uuid });
  const foe = await ledger.create("Token", { name: "Bog runner", actorId: runner.id, x: 600, y: 400 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  await ledger.create("Combat", { active: true, scene: scene.id, combatants: [{ tokenId: token.id, sceneId: scene.id, actorId: marcus.id }, { tokenId: foe.id, sceneId: scene.id, actorId: runner.id }] });
  const at = await tokenPoint(judge, token.id);
  await judge.mouse.click(at.x, at.y);
  await judge.mouse.click(at.x, at.y, { button: "right" });
  await judge.locator('#token-hud [data-action="togglePalette"][data-palette="effects"]').click();
  await judge.locator('#token-hud [data-palette="effects"] img[data-status-id="defending"]').click();
  await stored(judge, marcus.uuid, "effects.length").toBe(1);
  await walkGuide(judge, "character-sheet", "conditions");
});
