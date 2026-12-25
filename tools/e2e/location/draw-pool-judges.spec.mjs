// @ts-check
/**
 * Which table an encounter is read from, and what a room draws where other hands are at
 * work. A map's table comes before the party's own and the party's before the book's, in
 * a city and on a journey. Two Judges at two rooms of one pool take no more than it holds
 * and one entry posts one card; the party draws in a city too, by night on the board's own
 * hour; a table of ranges alone counts each row by its range. The book's own tables lead to
 * one another, and a level past its last says so. Every document is the test's own.
 */
// owner-asked: "About 550 older checks by hand that never ran. Why are there any of these left?"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, judge2: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(page: Page, uuid: string, to: { x: number, y: number }) => Promise<void>} walkToken
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, hour: number) => Promise<void>} advanceToHour
 * @property {(at: Locator, name: string) => Promise<void>} picture
 * @property {(page: Page, key: string) => Promise<{ uuid: string, name: string } | null>} rulesTable
 * @property {(page: Page, uuid: string) => Promise<{ tables: number, gone: number }>} linksOf
 * @property {(page: Page, terrain: string, at: number) => Promise<string | null>} civilizedAt
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, shut, fillSocket, card, cardsHolding, stored, walkToken, viewScene, advanceToHour, picture, rulesTable, linksOf, civilizedAt, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const OBSERVER = 2;
const PLACE = "acks-extras.location";
const PARTY = "acks-extras.party";
const SPACE = "acks-extras";
const MAP = "flags.acks-extras.battlemap";
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const U = (key, data) => label(`ACKS-FORMATION.encounterUse.${key}`, data);
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const P = (key, data) => label(`ACKS-LOCATION.pool.${key}`, data);
const choice = (/** @type {Locator} */ win) => win.locator('[data-bucket="tableChoice"]');
const encounter = (/** @type {Locator} */ sheet) => sheet.locator('[data-action="encounterNow"]').first();
const one = (/** @type {Ledger} */ ledger, /** @type {string} */ name) => ledger.create("RollTable", { name, formula: "1d1", results: [{ type: "text", description: `${name}: one row`, range: [1, 1] }] });
/** Take a table from the list a map's socket offers, and keep the map. */
async function setTable(/** @type {Page} */ judge, /** @type {Made} */ scene, /** @type {Made} */ table) {
  const config = await openSheet(judge, scene.uuid);
  const list = await opens(choice(config).locator('[data-action="socketList"]'));
  await list.locator("li").filter({ hasText: table.name }).locator('input[type="radio"]').check();
  await list.locator('button[data-action="ok"]').click();
  await config.locator('button[type="submit"]').click();
}
/** Mark the open map as a city, as the Judge does from its tab. */
async function asCity(/** @type {Page} */ judge, /** @type {Made} */ scene) {
  await viewScene(judge, scene.id);
  await judge.locator(`#scene-navigation [data-scene-id="${scene.id}"] button[data-system]`).click();
  await judge.locator("#context-menu li").filter({ hasText: label("ACKS-BATTLEMAP.system.settlement") }).click();
  await stored(judge, scene.uuid, `${MAP}.mapSystem`).toBe("settlement");
}

for (const mode of ["journey", "settlement"]) {
  test(`on a ${mode} the map's table comes first, then the party's, then the book's`, NEW, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [maps, partys] = [await one(ledger, `Reed map table ${tag}`), await one(ledger, `Moss party table ${tag}`)];
    const scene = await ledger.create("Scene", { name: `Reed way ${tag}`, width: 2000, height: 2000, ...(mode === "journey" ? { grid: { type: 2, size: 100 } } : {}) });
    if (mode === "settlement") await asCity(judge, scene);
    const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: PARTY });
    await ledger.create("Token", { name: party.name, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });
    const sheet = await openSheet(judge, party.uuid);
    if (mode === "journey") await sheet.locator('select[name="travel.mode"]').selectOption("journey");
    /** The board says where its table comes from, and its socket names it. */
    const reads = async (/** @type {string} */ from, /** @type {Made | null} */ table) => {
      const board = await opens(encounter(sheet), "right");
      await expect(board).toContainText(from);
      if (table) await expect(choice(board)).toContainText(table.name);
      await shut(board);
    };
    await reads(U("from.book"), null);
    const tweaks = await opens(sheet.locator('[data-action="tweaks"]').first());
    await fillSocket(tweaks.locator('[data-bucket="encounterTable"]'), partys.uuid);
    await expect(tweaks.locator('[data-bucket="encounterTable"]')).toContainText(partys.name);
    await tweaks.locator('button[data-action="ok"]').click();
    await reads(U("from.party"), partys);
    await setTable(judge, scene, maps);
    await reads(U("from.scene", { name: scene.name }), maps);
  });
}

/**
 * A hold of so many archers, and two rooms that draw three each, on a map with the party outside them both.
 * @param {Ledger} ledger
 * @param {{ archers: number, ranged?: boolean, night?: boolean }} of
 */
async function hold(ledger, { archers, ranged = false, night = false }) {
  const tag = tagOf();
  const archer = await ledger.create("Actor", { name: `Reed archer ${tag}`, type: "monster" });
  const results = [{ type: "document", name: archer.name, documentUuid: archer.uuid, range: [1, archers], weight: ranged ? 1 : archers }];
  const table = await ledger.create("RollTable", { name: `Reed roll ${tag}`, formula: `1d${archers}`, results });
  const place = (/** @type {string} */ name, /** @type {object} */ system) => ledger.create("Actor", { name: `${name} ${tag}`, type: PLACE, ownership: { default: OBSERVER }, system });
  const block = await place("Reed block", { pool: { tableUuid: table.uuid } });
  const [near, far] = [await place("Near room", { parentUuid: block.uuid, pool: { draws: 3, night } }), await place("Far room", { parentUuid: block.uuid, pool: { draws: 3, night } })];
  const scene = await ledger.create("Scene", { name: `Reed map ${tag}`, width: 2000, height: 1000, ownership: { default: OBSERVER } });
  for (const [i, room] of [near, far].entries()) {
    await ledger.create("Region", { name: room.name, flags: { [SPACE]: { location: room.uuid } }, shapes: [{ type: "rectangle", x: 600 + i * 600, y: 200, width: 400, height: 500, rotation: 0, hole: false }] }, { parent: scene.uuid });
  }
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: PARTY, ownership: { default: OBSERVER } });
  const token = await ledger.create("Token", { name: party.name, actorId: party.id, x: 100, y: 400 }, { parent: scene.uuid });
  return { tag, block, near, far, scene, party, token };
}
const taken = (/** @type {Page} */ judge, /** @type {Made} */ block) => stored(judge, block.uuid, "system.pool.taken");
const draws = async (/** @type {Page} */ page, /** @type {Made} */ room) => {
  const sheet = await openSheet(page, room.uuid);
  await tab(sheet, "draws");
  return sheet;
};

test("with two Judges seated an entry draws once, and dice pressed at two rooms at once never take more than is left", NEW, async ({ judge, judge2, ledger }) => {
  const at = await hold(ledger, { archers: 7 });
  await walkToken(judge, at.token.uuid, { x: 700, y: 400 });
  await taken(judge, at.block).toHaveLength(3);
  await expect.poll(() => cardsHolding(judge, at.near.name), { message: "one card for the entry" }).toBe(1);
  const presses = await Promise.all([draws(judge, at.near), draws(judge2, at.far)]);
  await Promise.all(presses.map((sheet) => sheet.locator('[data-action="drawPool"]').first().click()));
  // Four are left for the two presses: one room gets three and the other what remains.
  await taken(judge, at.block).toHaveLength(7);
  for (const sheet of presses) await expect(sheet.locator("[data-pool]")).toContainText(P("drawsFrom", { place: at.block.name, n: 0 }));
  await expect.poll(() => cardsHolding(judge, at.far.name), { message: "one card for the other room" }).toBe(1);
});

test("a room draws while the party moves through a city, by night on the hour its board is set to", NEW, async ({ judge, ledger }) => {
  await advanceToHour(judge, 12);
  const at = await hold(ledger, { archers: 6, night: true });
  await asCity(judge, at.scene);
  const sheet = await openSheet(judge, at.party.uuid);
  await tab(sheet, "streets");
  const hour = sheet.locator('select[name="travel.settlement.hour"]').first();
  await hour.selectOption("day");
  await walkToken(judge, at.token.uuid, { x: 700, y: 400 });
  await walkToken(judge, at.token.uuid, { x: 100, y: 400 });
  await taken(judge, at.block).toHaveLength(0);
  await hour.selectOption("night");
  await expect(hour).toHaveValue("night");
  await walkToken(judge, at.token.uuid, { x: 700, y: 400 });
  await taken(judge, at.block).toHaveLength(3);
});

test("a table typed as ranges alone holds as many of a row as its range is wide", NEW, async ({ judge, ledger }) => {
  const at = await hold(ledger, { archers: 5, ranged: true });
  await expect((await draws(judge, at.near)).locator("[data-pool]")).toContainText(P("drawsFrom", { place: at.block.name, n: 5 }));
  await walkToken(judge, at.token.uuid, { x: 700, y: 400 });
  await walkToken(judge, at.token.uuid, { x: 1300, y: 400 });
  await taken(judge, at.block).toHaveLength(5);
});

test("the book's encounter tables lead to the tables they name @corpus", NEW, async ({ judge }) => {
  for (const key of ["delveEncounters.monsterLevels.1", "encounters.territory.civilized", "encounters.rarity.civilized"]) {
    const table = await rulesTable(judge, key);
    if (!table) return blocked(`needs import: the table ${key}`);
    const { tables, gone } = await linksOf(judge, table.uuid);
    expect(tables, `tables ${key} leads to`).toBeGreaterThan(0);
    expect(gone, `links of ${key} that lead nowhere`).toBe(0);
  }
  return undefined;
});

test("a dungeon level past the book's last, with no table set, says so to the Judge @corpus", NEW, async ({ judge, ledger }) => {
  if (!(await rulesTable(judge, "delveEncounters.monsterLevels.1"))) return blocked("needs import: the dungeon's encounter tables");
  const tag = tagOf();
  const scene = await ledger.create("Scene", { name: `Reed deep ${tag}`, width: 1000, height: 1000 });
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: PARTY });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 500, y: 500 }, { parent: scene.uuid });
  const config = await openSheet(judge, scene.uuid);
  await config.locator(`input[name="${MAP}.encounters.dungeonLevel"]`).fill("60");
  await config.locator('button[type="submit"]').click();
  await stored(judge, scene.uuid, `${MAP}.encounters.dungeonLevel`).toBe(60);
  const board = await opens(encounter(await openSheet(judge, party.uuid)), "right");
  await board.locator('select[name="met"]').selectOption("1");
  await board.locator('button[data-action="once"]').click();
  return expect(await card(judge, U("noLevel", { level: 60 }))).toBeVisible();
});

test("a river through desert is offered beside the jungle's, and meets what the desert's column names @corpus", NEW, async ({ judge, ledger }) => {
  if ((await civilizedAt(judge, "desertSandy", 0.5)) === null) return blocked("needs import: the civilized encounters");
  const at = [0.02, 0.2, 0.4, 0.6, 0.8, 0.97];
  const column = (/** @type {string} */ terrain) => Promise.all(at.map((face) => civilizedAt(judge, terrain, face)));
  expect(await column("riverDesert")).toEqual(await column("desertSandy"));
  expect(await column("riverDesert")).not.toEqual(await column("riverLand"));
  const tag = tagOf();
  const scene = await ledger.create("Scene", { name: `Reed river ${tag}`, width: 2000, height: 2000, grid: { type: 2, size: 100 } });
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: PARTY });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, party.uuid);
  await sheet.locator('select[name="travel.mode"]').selectOption("journey");
  const picks = sheet.locator('select[name="travel.encounterTerrain"] option');
  for (const terrain of ["riverDesert", "riverDesertJungle"]) await expect(picks.filter({ hasText: label(`ACKS-FORMATION.travel.enc.terrain.${terrain}`) }).first()).toBeAttached();
  return undefined;
});

test("the window that assigns a table's rows fits a 1366 by 768 screen @corpus", NEW, async ({ judge, ledger }) => {
  const table = await rulesTable(judge, "encounters.territory.civilized");
  if (!table) return blocked("needs import: the wilderness encounter tables");
  const size = judge.viewportSize();
  await judge.setViewportSize({ width: 1366, height: 768 });
  try {
    const config = await openSheet(judge, (await ledger.create("Scene", { name: `Reed rows ${tagOf()}`, width: 1000, height: 1000 })).uuid);
    await fillSocket(choice(config), table.uuid);
    await expect(choice(config)).toContainText(table.name);
    const rows = await opens(config.locator("[data-table-rows]").first());
    await picture(rows, "table-rows-1366x768");
    const box = await rows.boundingBox();
    expect(box, "the window's place on the screen").not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0), "its foot").toBeLessThanOrEqual(768);
    expect((box?.x ?? 0) + (box?.width ?? 0), "its right edge").toBeLessThanOrEqual(1366);
    await shut(rows);
  } finally {
    if (size) await judge.setViewportSize(size);
  }
  return undefined;
});
