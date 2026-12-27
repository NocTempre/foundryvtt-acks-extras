// @ts-check
/**
 * Whose ground a place is, and the walls drawn in that faction's color. A Judge drops
 * or picks the faction on the place's Factions tab; the rooms inside follow the area,
 * a room's own faction wins, and Nobody turns it off. A wall between two factions, a
 * door, a window and a terrain wall keep Foundry's color. A change of the color, the
 * faction, a Region or the switch draws the walls again and writes nothing to them. No
 * player sees any of it. Every document is the test's own.
 */
// owner-asked: "About 550 older checks by hand that never ran. Why are there any of these left?"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, act: () => Promise<unknown>) => Promise<void>} redrawn
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page) => Promise<Record<string, string>>} wallInks
 * @property {(page: Page, uuid: string, into: string) => Promise<void>} reparent
 * @property {(page: Page, uuid: string, box: { x?: number, y?: number, width?: number, height?: number, levels?: string[] }) => Promise<void>} reshape
 * @property {(page: Page, uuid: string) => Promise<string>} copyScene
 * @property {(page: Page, uuid: string) => Promise<string[]>} levelsOf
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, sidebarTab, fillSocket, stored, putSetting, viewScene, wholeOf, removeDoc, redrawn, wallInks, reparent, reshape, copyScene, levelsOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const OBSERVER = 2;
const PLACE = "acks-extras.location";
const FACTION = "acks-extras.faction";
const SPACE = "acks-extras";
/** Bright enough to stand on the Walls layer's black as they are. */
const INK = { reed: "#f0c060", moss: "#70e0d0", sedge: "#ffb0c0" };
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const G = (key, data) => label(`ACKS-LOCATION.place.ground.${key}`, data);
const socketOf = (/** @type {Locator} */ sheet) => sheet.locator('[data-bucket="ground"]');

async function groundOf(/** @type {Page} */ page, /** @type {Made} */ place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "factions");
  return { sheet, socket: socketOf(sheet) };
}
/** Take a holder from the list its socket offers. */
async function hold(/** @type {Page} */ judge, /** @type {Made} */ place, /** @type {string} */ name) {
  const { socket } = await groundOf(judge, place);
  const list = await opens(socket.locator('[data-action="socketList"]'));
  await list.locator("li").filter({ hasText: name }).locator('input[type="radio"]').check();
  await list.locator('button[data-action="ok"]').click();
  await expect(socket).toContainText(name);
}

test("a place's Held by socket takes a faction by drop or from its list, opens it, empties, says Nobody, and refuses what is no faction of the world", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const guild = await ledger.create("Actor", { name: `Reed guild ${tag}`, type: FACTION });
  const watch = await ledger.create("Actor", { name: `Moss watch ${tag}`, type: FACTION });
  const place = await ledger.create("Actor", { name: `Reed yard ${tag}`, type: PLACE, ownership: { default: OBSERVER } });
  const { socket } = await groundOf(judge, place);
  await expect(socket).toContainText(G("drop"));
  await fillSocket(socket, guild.uuid);
  await expect(socket).toContainText(guild.name);
  // The faction's own sheet shows the holding.
  await stored(judge, guild.uuid, "system.holdings.0.uuid").toBe(place.uuid);
  await opens(socket.locator('[data-action="socketOpen"]'));
  await expect(judge.locator(`[id*="${guild.id}"]`).filter({ hasText: place.name }).first()).toBeAttached();

  await hold(judge, place, watch.name);
  await stored(judge, watch.uuid, "system.holdings.0.uuid").toBe(place.uuid);
  await stored(judge, guild.uuid, "system.holdings").toHaveLength(0);
  // The list offers no place, so one can only be dropped.
  await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${place.id}"]`).dragTo(socket);
  await expect(socket, "a place is no holder").toContainText(watch.name);

  await hold(judge, place, G("nobody"));
  await stored(judge, watch.uuid, "system.holdings").toHaveLength(0);
  await socket.locator('[data-action="socketClear"]').click();
  await expect(socket).toContainText(G("drop"));
  // A room inside a held place says whose it is and through what.
  await hold(judge, place, guild.name);
  const room = await ledger.create("Actor", { name: `Reed cell ${tag}`, type: PLACE, system: { parentUuid: place.uuid } });
  await expect((await groundOf(judge, room)).socket).toContainText(G(`from`, { faction: guild.name, place: place.name }));

  const theirs = await openSheet(player, place.uuid);
  await expect(theirs).toBeVisible();
  await expect(socketOf(theirs)).toHaveCount(0);
});

/** A map 2000 across: an area with two rooms in it, a second area beside it, and walls. */
async function mapped(/** @type {Page} */ judge, /** @type {Ledger} */ ledger) {
  const tag = tagOf();
  const reed = await ledger.create("Actor", { name: `Reed guild ${tag}`, type: FACTION, system: { color: INK.reed } });
  const moss = await ledger.create("Actor", { name: `Moss watch ${tag}`, type: FACTION, system: { color: INK.moss } });
  const place = (/** @type {string} */ name, /** @type {object} */ system = {}) => ledger.create("Actor", { name: `${name} ${tag}`, type: PLACE, system });
  const area = await place("Reed area");
  const far = await place("Moss area");
  const hall = await place("Reed hall", { parentUuid: area.uuid });
  const cell = await place("Reed cell", { parentUuid: area.uuid });
  const scene = await ledger.create("Scene", { name: `Reed walls ${tag}`, width: 2000, height: 2000, padding: 0, tokenVision: false, ownership: { default: OBSERVER } });
  const ground = (/** @type {Made} */ of, /** @type {number[]} */ [x = 0, y = 0, width = 0, height = 0]) => ledger.create("Region", {
    name: of.name, flags: { [SPACE]: { location: of.uuid } }, shapes: [{ type: "rectangle", x, y, width, height, rotation: 0, hole: false }],
  }, { parent: scene.uuid });
  const wall = (/** @type {number[]} */ c, /** @type {object} */ more = {}) => ledger.create("Wall", { c, ...more }, { parent: scene.uuid });
  const regions = { area: await ground(area, [0, 0, 1000, 2000]), far: await ground(far, [1000, 0, 600, 2000]), hall: await ground(hall, [100, 100, 400, 400]), cell: await ground(cell, [100, 1000, 400, 400]) };
  const walls = {
    hall: await wall([200, 300, 400, 300]), cell: await wall([200, 1200, 400, 1200]), area: await wall([700, 300, 700, 700]),
    between: await wall([1000, 600, 1000, 1200]), outside: await wall([1850, 300, 1850, 700]),
    door: await wall([200, 200, 400, 200], { door: 1 }), window: await wall([200, 400, 400, 400], { sight: 30, light: 30 }), terrain: await wall([300, 150, 300, 450], { sight: 10, light: 10 }),
  };
  await viewScene(judge, scene.id);
  return { tag, reed, moss, area, far, hall, cell, scene, regions, walls };
}

test("rooms follow the area that holds them, their own faction or Nobody wins, and what is not a plain wall of one faction keeps Foundry's color", NEW, async ({ judge, player, ledger }) => {
  const at = await mapped(judge, ledger);
  const { walls } = at;
  /** Every wall as drawn, by the names given here. */
  const inks = async (page = judge) => {
    const all = await wallInks(page);
    return Object.fromEntries(Object.entries(walls).map(([name, { uuid }]) => [name, all[uuid] ?? ""]));
  };
  const plain = await inks();
  const drawn = (/** @type {Record<string, string>} */ want, /** @type {string} */ message) => expect.poll(inks, { message }).toEqual({ ...plain, ...want });
  const held = { hall: INK.reed, cell: INK.reed, area: INK.reed };
  const before = await Promise.all(Object.values(walls).map(({ uuid }) => wholeOf(judge, uuid)));

  await hold(judge, at.area, at.reed.name);
  // The wall between has one side held, so it is that faction's until the other side is held too.
  await drawn({ ...held, between: INK.reed }, "the area's rooms follow it");
  await hold(judge, at.far, at.moss.name);
  await drawn(held, "a wall between two factions keeps its own color");
  await hold(judge, at.cell, at.moss.name);
  await drawn({ ...held, cell: INK.moss }, "a room's own faction wins");
  await hold(judge, at.hall, G("nobody"));
  await drawn({ area: INK.reed, cell: INK.moss, hall: plain["hall"] ?? "" }, "Nobody turns a room back");

  // A new color is on the walls at once.
  const sheet = await openSheet(judge, at.reed.uuid);
  await tab(sheet, "identity");
  const field = sheet.locator('color-picker[name="system.color"] input[type="text"]');
  await field.fill(INK.sedge);
  await field.press("Tab");
  await stored(judge, at.reed.uuid, "system.color").toBe(INK.sedge);
  await drawn({ area: INK.sedge, cell: INK.moss }, "a changed color");

  await putSetting(judge, SPACE, "colorFactionWalls", false);
  try {
    await drawn({}, "the switch off");
  } finally {
    await putSetting(judge, SPACE, "colorFactionWalls", true);
  }
  await drawn({ area: INK.sedge, cell: INK.moss }, "the switch on again");
  expect(await Promise.all(Object.values(walls).map(({ uuid }) => wholeOf(judge, uuid))), "nothing is written to a wall").toEqual(before);

  await viewScene(player, at.scene.id);
  expect(new Set(Object.values(await inks(player)).filter((ink) => ink === INK.sedge || ink === INK.moss)), "colors on a player's seat").toEqual(new Set());
});

test("the walls follow a deleted faction, a deleted, reshaped or moved room, a new wall and a copy of the scene", NEW, async ({ judge, ledger }) => {
  const at = await mapped(judge, ledger);
  const { walls } = at;
  const ink = (/** @type {Made} */ wall) => expect.poll(async () => (await wallInks(judge))[wall.uuid]);
  const plain = (await wallInks(judge))[walls.outside.uuid] ?? "";
  await hold(judge, at.area, at.reed.name);
  await hold(judge, at.cell, at.moss.name);
  await ink(walls.cell).toBe(INK.moss);

  const late = await ledger.create("Wall", { c: [250, 1100, 450, 1100] }, { parent: at.scene.uuid });
  await ink(late).toBe(INK.moss);
  // The room's Region goes: its walls are the area's again.
  await removeDoc(judge, at.regions.cell.uuid);
  await ink(walls.cell).toBe(INK.reed);
  await ink(late).toBe(INK.reed);

  // The room is moved to the other faction's area, whose own ground lies elsewhere.
  await hold(judge, at.far, at.moss.name);
  await reparent(judge, at.hall.uuid, at.far.uuid);
  await ink(walls.hall).toBe(INK.moss);
  // The area's Region is drawn smaller, and leaves a wall behind.
  await reshape(judge, at.regions.area.uuid, { x: 0, y: 0, width: 600, height: 2000 });
  await ink(walls.area).toBe(plain);

  const copy = await copyScene(judge, at.scene.uuid);
  await ledger.track(copy, "Scene");
  await viewScene(judge, copy.replace("Scene.", ""));
  await expect.poll(async () => Object.values(await wallInks(judge)).filter((one) => one === INK.moss).length, { message: "the copy's walls" }).toBeGreaterThan(0);

  await viewScene(judge, at.scene.id);
  await ink(walls.between).toBe(INK.moss);
  await removeDoc(judge, at.moss.uuid);
  await ink(walls.between).toBe(plain);
  // The hall is nobody's now, and its wall still lies on the reed area's ground.
  await ink(walls.hall).toBe(INK.reed);
});

test("on a map of several levels a wall is colored by the ground of its own level", NEW, async ({ judge, ledger }) => {
  const at = await mapped(judge, ledger);
  await hold(judge, at.area, at.reed.name);
  await hold(judge, at.hall, at.moss.name);
  const levels = await levelsOf(judge, at.scene.uuid);
  const upper = await ledger.create("Level", { name: `Upper ${at.tag}`, elevation: { bottom: 20, top: 40 } }, { parent: at.scene.uuid });
  await reshape(judge, at.regions.hall.uuid, { levels: [upper.id] });
  // The hall's ground is upstairs now: a wall of the first level lies on the area's.
  const below = await ledger.create("Wall", { c: [150, 350, 450, 350], levels }, { parent: at.scene.uuid });
  const above = await ledger.create("Wall", { c: [150, 450, 450, 450], levels: [upper.id] }, { parent: at.scene.uuid });
  await expect.poll(async () => (await wallInks(judge))[below.uuid]).toBe(INK.reed);
  // Foundry draws the walls of the level in view alone.
  await redrawn(judge, () => judge.locator('#scene-navigation-levels [data-action="viewLevel"]').filter({ hasText: upper.name }).click());
  await expect.poll(async () => (await wallInks(judge))[above.uuid]).toBe(INK.moss);
});
