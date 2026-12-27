// @ts-check
/**
 * What stirs in a place, on the Judge's seat: a noise wakes the lair in reach
 * and leaves the one past it asleep, the woken join the encounter table from
 * the card, the throw meets them, a dawn throw wakes the sleeper, a room is
 * cleared at a loss, and an altar smashed and a pool pleased. Every
 * document is the test's own and every figure invented.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(app: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, name: string) => Promise<Locator>} sidebarTab
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, card, stored, sidebarTab } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.unrest.${key}`, data);
const WHO = "Moss folk (3)";
const lair = (/** @type {string} */ id, /** @type {string} */ name, /** @type {number} */ feet) => ({ id, name, who: WHO, minds: 0, feet });
/** @type {(page: Page, uuid: string, on: string) => Promise<Locator>} */
async function unrest(page, uuid, on) {
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "people");
  const section = sheet.locator("[data-unrest]");
  const win = await opens(section.locator('[data-action="openUnrest"]'));
  await win.locator(`nav [data-tab="${on}"]`).click();
  return win;
}

test("a noise wakes what it reaches, and the woken walk on the encounter table", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const table = await ledger.create("RollTable", { name: `Reed halls ${tag}`, formula: "1d1", replacement: true, results: [] });
  // A throw of 1 always makes a need of 1.
  const noise = { levels: [{ id: "loud", name: "Loud", steps: [{ feet: 50, needs: 1 }] }], causes: [{ id: "drum", name: "A drum", level: "loud" }], lairs: [lair("near", "Reed cell", 40), lair("past", "Sedge cell", 90)] };
  const place = await ledger.create("Actor", { name: `Reed vault ${tag}`, type: "acks-extras.location", system: { unrest: { noise, kept: { uuid: table.uuid, arrive: "2" } } } });
  const win = await unrest(judge, place.uuid, "noise");
  await win.locator('[data-action="pickCause"]').click();
  await stored(judge, place.uuid, "system.unrest.noise.level").toBe("loud");
  await win.locator('[data-action="makeNoise"]').click();
  await stored(judge, place.uuid, "system.unrest.noise.lairs.0.state").toBe("stirring");
  await stored(judge, place.uuid, "system.unrest.noise.lairs.1.state").toBe("");
  const told = await card(judge, L("noiseTitle", { level: "Loud" }));
  await expect(told).toContainText("Reed cell");
  await expect(told).not.toContainText("Sedge cell");
  await told.getByRole("button", { name: L("join") }).click();
  await stored(judge, place.uuid, "system.unrest.noise.lairs.0.state").toBe("walking");
  await win.locator('nav [data-tab="encounters"]').click();
  await expect(win.locator("tr[data-row]")).toContainText(WHO);
  await win.locator('[data-action="encounterThrow"]').click();
  await expect(await card(judge, L("encounterTitle"))).toContainText(WHO);
});

test("a dawn throw wakes the sleeper, and a hand lays them down again", NEW, async ({ judge, ledger }) => {
  const sleeper = { chance: 100, wakes: [{ id: "guard", name: "Reed guard", roll: "2", unit: "round" }] };
  const place = await ledger.create("Actor", { name: `Reed bed ${tagOf()}`, type: "acks-extras.location", system: { unrest: { sleeper } } });
  const win = await unrest(judge, place.uuid, "sleeper");
  await win.locator('[data-action="rollDawn"]').click();
  await stored(judge, place.uuid, "system.unrest.sleeper.up").toBe(true);
  await expect(await card(judge, "Reed guard")).toBeVisible();
  await win.locator('[data-action="backToSleep"]').click();
  await stored(judge, place.uuid, "system.unrest.sleeper.up").toBe(false);
});

test("a room is cleared at a loss, and the loss stops the work", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const table = await ledger.create("RollTable", { name: `Reed tries ${tag}`, formula: "1d1", replacement: true, results: [{ type: "text", range: [1, 1], weight: 1, name: "Cleared", description: "All of it falls." }] });
  const clearing = {
    uuid: table.uuid, first: 1, bands: [{ id: "reeve", name: "Reeve", here: 9, stops: 2, come: 1, most: 4 }],
    rooms: [{ id: "cell", name: "Reed cell", who: WHO }, { id: "loft", name: "Reed loft", who: WHO }],
    outcomes: [{ at: 1, beats: "all", losses: [{ band: "reeve", roll: "2" }] }],
  };
  const place = await ledger.create("Actor", { name: `Reed hold ${tag}`, type: "acks-extras.location", system: { unrest: { clearing } } });
  const win = await unrest(judge, place.uuid, "clearing");
  await win.locator('footer [data-action="clearNext"]').click();
  await stored(judge, place.uuid, "system.unrest.clearing.rooms.0.done").toBe(true);
  await stored(judge, place.uuid, "system.unrest.clearing.rooms.1.tries").toBe(0);
  await stored(judge, place.uuid, "system.unrest.clearing.bands.0.here").toBe(7);
  await stored(judge, place.uuid, "system.unrest.clearing.bands.0.stopped").toBe(true);
  await expect(await card(judge, "Reeve")).toContainText("Reed cell");
  await win.locator('nav [data-tab="warband"]').click();
  await expect(win.locator('[name="band.reeve.lost"]')).toHaveValue("2");
});

test("an altar is smashed and its rubble cleansed, and a pool pleased with blood is quiet", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const giver = await ledger.create("Actor", { name: `Odo ${tag}`, type: "character" });
  const altars = {
    list: [{ id: "slab", name: "Moss slab" }, { id: "well", name: "Moss well", pool: true }], brings: [{ id: "shade", name: "Moss shade" }],
    harm: "1", pleasedAt: 2, quiet: 3, pleasers: [{ id: "clean", name: "Clean hands", bonus: 1 }],
  };
  const place = await ledger.create("Actor", { name: `Moss shrine ${tag}`, type: "acks-extras.location", system: { unrest: { altars } } });
  const win = await unrest(judge, place.uuid, "altars");
  await win.locator('[data-action="pickDeed"][data-deed="smash"]').click();
  await win.locator('footer [data-action="doDeed"]').click();
  await stored(judge, place.uuid, "system.unrest.altars.list.0.state").toBe("smashed");
  await expect(await card(judge, "Moss slab")).toContainText("Moss shade");
  await win.locator('[data-action="pickDeed"][data-deed="cleanse"]').click();
  await win.locator('footer [data-action="doDeed"]').click();
  await stored(judge, place.uuid, "system.unrest.altars.list.0.state").toBe("gone");
  await win.locator('[data-action="pickAltar"][data-id="well"]').click();
  await sidebarTab(judge, "actors");
  await judge.locator(`#actors [data-entry-id="${giver.id}"]`).dragTo(win.locator('[data-bucket-drop="givers"]'));
  await win.locator('footer [data-action="giveBlood"]').click();
  await expect(await card(judge, L("bloodTitle", { name: "Moss well" }))).toContainText(giver.name);
  await expect(win.locator('[data-action="pickAltar"][data-id="well"]')).toContainText(L("poolQuiet", { n: 3 }));
});
