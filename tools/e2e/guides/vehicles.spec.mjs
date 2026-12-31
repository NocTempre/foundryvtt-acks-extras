// @ts-check
/** The vehicles guide walked as written: one made, loaded, deployed, ridden, harnessed and thrown for. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, actorRows, advanceDay, advanceMonths, live, openSheet, putSetting, stored, tab, trading, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */
/** @typedef {import("../guide.mjs").Seats} Seats */

/** @type {(ledger: Seats["ledger"]) => Promise<{ id: string, uuid: string }>} A whole vessel. */
const vessel = (ledger) => ledger.create("Actor", { name: "Grey Gull", type: "acks-extras.vehicle", system: { kind: "sea", shp: { value: 60, max: 60 }, speeds: { sail: 90 }, cargo: { capacityStone: 500 } } });

/** @type {(ledger: Seats["ledger"]) => Promise<{ id: string, uuid: string }>} A cart. */
const cart = (ledger) => ledger.create("Actor", { name: "Old cart", type: "acks-extras.vehicle", system: { kind: "land", cargo: { capacityStone: 100 } } });

test("Set one up, deploy it", { annotation: { type: "replaces", description: "guide:vehicles#setting-one-up, #deploying-it-as-a-place" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The vehicles in the Actors directory. */
  const vehicles = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.vehicle", ["system.kind"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await vehicles()).map((r) => r.uuid));
  const made = async () => (await vehicles()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "vehicles", "setting-one-up");
    await expect.poll(async () => (await made()).length).toBe(1);
    const uuid = (await made())[0]?.uuid ?? "";
    await stored(judge, uuid, "system.cargo.capacityStone").toBe(500);
    await stored(judge, uuid, "system.ac").toBe(5);
    await walkGuide(judge, "vehicles", "deploying-it-as-a-place");
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Fill her stations", { annotation: { type: "replaces", description: "guide:vehicles#stations-and-loading-it" } }, async ({ judge, ledger }) => {
  // Made first, so she is deleted last: her crew are taken off her when she goes.
  const { uuid } = await vessel(ledger);
  await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Actor", { name: "Elena", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "vehicles", "stations-and-loading-it");
  await stored(judge, uuid, "system.cargo.passengers").toBe(2);
  await stored(judge, uuid, "system.crew.roles.0.required").toBe(4);
  await stored(judge, uuid, "system.crew.roles.0.label").toBe("Rower");
});

test("Fill and empty the hold", { annotation: { type: "replaces", description: "guide:vehicles#the-hold" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Coil of rope", type: "item" });
  const { uuid } = await vessel(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "vehicles", "the-hold");
  await stored(judge, uuid, "system.cargo.passengerStone").toBe(3);
  await stored(judge, uuid, "items.length").toBe(0);
});

test("File her under a place", { annotation: { type: "replaces", description: "guide:vehicles#file-her-under-a-place" } }, async ({ judge, ledger }) => {
  await ledger.create("Actor", { name: "Old quay", type: "acks-extras.location" });
  const { uuid } = await vessel(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "vehicles", "file-her-under-a-place");
  await expect(judge.locator('[data-action="deploy"]')).toBeVisible();
});

test("Ride an animal, then harness it", { annotation: { type: "replaces", description: "guide:vehicles#say-an-animal-can-be-ridden, #mount-a-rider, #get-off-the-mount, #harness-an-animal-to-a-wagon" } }, async ({ judge, ledger }) => {
  const animal = await ledger.create("Actor", { name: "Bess", type: "acks-extras.animal" });
  const rider = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const wagon = await cart(ledger);
  await openSheet(judge, animal.uuid);
  await walkGuide(judge, "vehicles", "say-an-animal-can-be-ridden");
  await stored(judge, animal.uuid, "system.animal.mountable").toBe(true);
  await openSheet(judge, rider.uuid);
  await walkGuide(judge, "vehicles", "mount-a-rider");
  await walkGuide(judge, "vehicles", "get-off-the-mount");
  await expect(judge.locator('[data-action="mountDismount"]')).toHaveCount(0);
  await openSheet(judge, wagon.uuid);
  await walkGuide(judge, "vehicles", "harness-an-animal-to-a-wagon");
  await expect(judge.locator('[data-station="team"]')).toContainText("Bess");
});

test("Change the ground and the wind, hole her, throw", { annotation: { type: "replaces", description: "guide:vehicles#change-the-ground, #change-the-wind, #damage-and-what-it-costs, #getting-lost-and-getting-holed" } }, async ({ judge, ledger }) => {
  const wagon = await ledger.create("Actor", {
    name: "Old cart", type: "acks-extras.vehicle",
    system: { kind: "land", cargo: { capacityStone: 100 }, speeds: { tiers: [{ maxLoadStone: 100, feetPerTurn: 70, team: 1 }] }, team: { animals: [{ kind: "heavyHorse", count: 1, pulling: true }] } },
  });
  const ship = await vessel(ledger);
  await openSheet(judge, wagon.uuid);
  await walkGuide(judge, "vehicles", "change-the-ground");
  await expect(judge.locator('select[name="ground.terrain"]')).toHaveValue("forest");
  await openSheet(judge, ship.uuid);
  await walkGuide(judge, "vehicles", "change-the-wind");
  await expect(judge.locator('select[name="wind"]')).toHaveValue("strong");
  await walkGuide(judge, "vehicles", "damage-and-what-it-costs");
  await stored(judge, ship.uuid, "system.shp.value").toBe(30);
  await walkGuide(judge, "vehicles", "getting-lost-and-getting-holed");
});

test("See the save a hurt rider owes", { annotation: { type: "replaces", description: "guide:vehicles#see-the-save-a-hurt-rider-owes" } }, async ({ judge, ledger }) => {
  const was = await putSetting(judge, "acks-extras", "overlayMounted", true);
  try {
    const scene = await ledger.create("Scene", { name: "Old road", width: 1000, height: 1000, tokenVision: false });
    await viewScene(judge, scene.id);
    const animal = await ledger.create("Actor", { name: "Bess", type: "acks-extras.animal", system: { hp: { value: 12, max: 12 } } });
    const rider = await ledger.create("Actor", { name: "Marcus", type: "character", system: { hp: { value: 8, max: 8 } } });
    await ledger.create("Token", { name: "Marcus", actorId: rider.id, actorLink: true, x: 400, y: 400 }, { parent: scene.uuid });
    await openSheet(judge, animal.uuid);
    await walkGuide(judge, "vehicles", "say-an-animal-can-be-ridden");
    const sheet = await openSheet(judge, rider.uuid);
    await walkGuide(judge, "vehicles", "mount-a-rider");
    await tab(sheet, "stats");
    const points = sheet.locator('input[name="system.hp.value"]');
    await points.fill("5");
    await points.press("Tab");
    await stored(judge, rider.uuid, "system.hp.value").toBe(5);
    await walkGuide(judge, "vehicles", "see-the-save-a-hurt-rider-owes");
  } finally {
    await putSetting(judge, "acks-extras", "overlayMounted", was);
  }
});

/** @type {(judge: import("@playwright/test").Page) => Promise<void>} A day the market waits on: what was asked is on its list, and is done once the day's tables are read. */
async function dayPasses(judge) {
  const waiting = judge.locator('[data-action="ventureCancel"]');
  await expect(waiting).toHaveCount(1);
  await advanceDay(judge);
  await expect(waiting).toHaveCount(0, { timeout: 60_000 });
}

test("Bring a cart to the gate @corpus", { annotation: { type: "replaces", description: "guide:vehicles#bring-a-cart-to-the-gate, #load-the-cart" } }, async ({ judge, ledger }) => {
  // The two days' work and the trade fall in one month of the world calendar.
  await advanceMonths(judge, 1);
  const { id: standing, uuid: marcus } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 5000, coppervalue: 100 } }, { parent: marcus });
  await ledger.create("Actor", { name: "Oswin", type: "character" });
  const wagon = await cart(ledger);
  const { id, uuid } = await ledger.create("Actor", { name: "Ford market", type: "acks-extras.location" });
  await trading.mapOf(ledger, [{ id }, { id: standing }], 0);
  await openSheet(judge, uuid);
  await walkGuide(judge, "location", "add-a-market");
  await walkGuide(judge, "vehicles", "bring-a-cart-to-the-gate");
  await expect(judge.locator(`[data-entry="vehicle"][value="${wagon.uuid}"]`)).toBeChecked();
  // The day at the gate, then a day finding who sells.
  await judge.locator('[data-action="ventureEnter"]').click();
  await stored(judge, uuid, "system.market.goods.actions.length").toBe(1);
  await dayPasses(judge);
  await judge.locator('[data-good-row="pottery"] [data-action="ventureSolicit"]').click();
  await stored(judge, uuid, "system.market.goods.actions.length").toBe(2);
  await dayPasses(judge);
  await walkGuide(judge, "vehicles", "load-the-cart");
  await stored(judge, wagon.uuid, "items.length").toBe(1);
});
