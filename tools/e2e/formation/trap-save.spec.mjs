// @ts-check
/**
 * A trap's saving throw counts the thrower's conditions. A party of two walks
 * into a Trap Zone on a scene; one member is under a condition that moves the
 * save modifier and one is not, and the trap's card shows the first with the
 * condition's figure in its total and the second with the die alone. The trap
 * springs on any die (its own band is typed on the trap), reaches the whole
 * column (an area, with a radius of the test's own) and rolls no damage. Every
 * document here is the test's own and is swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, sidebarTab, rig, shut, card, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

test("a trap's save counts the member's condition @corpus", { annotation: { type: "replaces", description: "T-1109" } }, async ({ judge, ledger }) => {
  // The test's own figures: the condition's step, and the die every roll reads (0.5 reads the middle face of any die).
  const step = -(1 + Math.floor(Math.random() * 3));
  const die = 10;
  // Chat keeps the cards of earlier runs, so this run's trap has a name of its own to find its card by.
  const tag = tagOf();
  const row = { text: "", resolution: "save", onSuccess: "half", saveKey: "paralysis", attackThrow: 0, damageFormula: "", pitDepthFeet: 0, spiked: false, radiusFeet: 150, rider: "" };

  const scene = await ledger.create("Scene", { name: "Trap save scene", width: 2000, height: 2000 });
  const trap = await ledger.create("Item", { name: `Trap save ${tag}`, type: "acks-extras.trap", system: { level: 1, triggerOn: 6, scope: "area", levels: Array.from({ length: 6 }, () => ({ ...row })) } });
  const region = await ledger.create("Region", { name: "Trap save region", shapes: [{ type: "rectangle", x: 500, y: 500, width: 300, height: 300, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const zone = await ledger.create("RegionBehavior", { name: "Trap save zone", type: "acks-extras.trapZone", system: { trapUuid: trap.uuid } }, { parent: region.uuid });
  const tired = await ledger.create("Actor", { name: "Trap save tired", type: "character" });
  const fresh = await ledger.create("Actor", { name: "Trap save fresh", type: "character" });
  // The condition: the system's status on the member, carrying a step of the test's own on the save modifier.
  await ledger.create("ActiveEffect", { name: "Trap save condition", statuses: ["hungry"], changes: [{ key: "system.save.mod", type: "add", value: String(step) }] }, { parent: tired.uuid });
  const party = await ledger.create("Actor", { name: "Trap save party", type: "acks-extras.party" });
  const marker = await ledger.create("Token", { name: "Trap save party", actorId: party.id, x: 100, y: 100 }, { parent: scene.uuid });

  // Enrol both members: drag each from the Actors directory onto the party's sheet.
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  for (const actor of [tired, fresh]) {
    await directory.locator(`[data-entry-id="${actor.id}"]`).dragTo(sheet);
    await expect(sheet.getByText(actor.name).filter({ visible: true }).first()).toBeVisible();
  }
  await shut(sheet);

  // Walk the party into the zone: its token's position, typed on its configuration.
  await rig(judge, 0.5);
  const config = await openSheet(judge, marker.uuid);
  await config.locator('input[name="x"]').fill("600");
  await config.locator('input[name="y"]').fill("600");
  await config.locator('button[type="submit"]').click();
  await stored(judge, marker.uuid, "x").toBe(600);

  // The trap goes off: its card has a row for each member, the one under the condition throwing with the step.
  const fired = await card(judge, label("ACKS-FORMATION.traps.firedTitle", { trap: trap.name, level: 1 }));
  await expect(fired).toBeVisible();
  const tiredRow = fired.locator("tr").filter({ hasText: tired.name });
  const freshRow = fired.locator("tr").filter({ hasText: fresh.name });
  await expect(freshRow.getByRole("cell", { name: String(die), exact: true })).toBeVisible();
  await expect(tiredRow.getByRole("cell", { name: String(die + step), exact: true })).toBeVisible();
  await stored(judge, zone.uuid, "system.state").toBe("discharged");
});
