/**
 * What a player seat must not see, for places. A Judge stocks the hex the party
 * stands in, adds a point of its own and presses Make it a place on the party
 * sheet's Wilderness tab. A place made from a point nobody has found is the
 * Judge's until its token is shown: its directory row, its sheet and its token's
 * HUD are the Judge's alone, each asserted beside the same thing on the player's
 * seat, which gets them the moment the Judge shows the token and keeps them when
 * the token is hidden again. A place made from a point the party has found is the
 * table's from the start. Every name is the test's own and every document,
 * the made places included, is swept at its end.
 */
import { test, expect, live, openSheet, opens, tab, shut, sidebarTab, stored, storedSetting, actorRows, tokenPoint, viewScene, coreLabel, playerIds, tagOf, sheetSight, OWNER, travelMode } from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => Promise<void> }} Ledger */

live(import.meta.url);

const NONE = 0;
const OBSERVER = 2;
const replaces = { annotation: { type: "replaces", description: "formation-hidden-place" } };
const HIDDEN_FLAG = "flags.acks-extras.hiddenPlace";
const hud = (page) => page.locator("#token-hud");
const entry = (directory, place) => directory.locator(`[data-entry-id="${place.id}"]`);

/** The record id the world made for a party actor, once its create hook has made one. */
async function formationOf(/** @type {Page} */ judge, /** @type {Made} */ party) {
  let fid = null;
  await expect(async () => {
    const rows = await actorRows(judge, "acks-extras.party", ["flags.acks-extras.formationId"]);
    fid = rows.find((row) => row.uuid === party.uuid)?.at["flags.acks-extras.formationId"] ?? null;
    expect(fid).toBeTruthy();
  }).toPass();
  return fid;
}

/**
 * A party journeying on a hex scene, its sheet open on the Points tab with
 * the hex it stands in stocked by the Judge's own press: a count of none typed,
 * so the stock holds only the points the Judge adds.
 */
async function ground(/** @type {Page} */ judge, /** @type {Ledger} */ ledger) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const scene = await ledger.create("Scene", { name: `Hidden place scene ${tag}`, width: 2200, height: 1600, padding: 0, tokenVision: false, grid: { type: 2, size: 100 }, ownership: { default: OBSERVER } });
  const party = await ledger.create("Actor", { name: `Hidden place party ${tag}`, type: "acks-extras.party", ownership: { default: NONE, [ids.player]: OBSERVER } });
  const partyToken = await ledger.create("Token", { name: party.name, actorId: party.id, x: 500, y: 500 }, { parent: scene.uuid });
  const fid = await formationOf(judge, party);
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { tokenId: partyToken.id, sceneId: scene.id } });

  const sheet = await openSheet(judge, party.uuid);
  await travelMode(sheet, "journey");
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { travel: { mode: "journey" } } });
  await tab(sheet, "points");
  const stocking = await opens(sheet.locator('[data-action="hexStock"]'));
  await stocking.locator('input[name="judgeCount"]').fill("0");
  await stocking.locator('[data-action="stock"]').click();
  await expect(stocking).toHaveCount(0);
  await expect(sheet.locator('[data-action="hexAddPoint"]')).toBeVisible();
  return { scene, partyToken, sheet, tag };
}

/** The Judge adds a point of its own to the stocked hex and answers its row on the sheet. */
async function addPoint(/** @type {Locator} */ sheet, /** @type {string} */ name) {
  const asking = await opens(sheet.locator('[data-action="hexAddPoint"]'));
  await asking.locator('input[name="name"]').fill(name);
  await asking.locator('[data-action="ok"]').click();
  await expect(asking).toHaveCount(0);
  const row = sheet.locator('[data-section="points"] li').filter({ hasText: name });
  await expect(row).toBeVisible();
  return row;
}

/** The Judge presses the row's Make it a place; the row then names the place, which is tracked for the sweep. */
async function makePlace(/** @type {Ledger} */ ledger, /** @type {Locator} */ row) {
  await row.locator('[data-action="hexPlace"]').click();
  const uuid = await row.locator('[data-action="openPlace"]').getAttribute("data-uuid") ?? "";
  await ledger.track(uuid, "Actor");
  return { uuid, id: uuid.split(".").pop() ?? "" };
}

/** The stored scene holds a token of the place that is hidden, or is not. */
const tokenOf = (judge, scene, place, hidden) => stored(judge, scene.uuid, "tokens").toContainEqual(expect.objectContaining({ actorId: place.id, hidden }));

/** The token's spot on a seat's canvas, once the canvas has stopped panning. */
async function spotOf(/** @type {Page} */ page, /** @type {{ id: string }} */ token) {
  let last = null;
  let at = null;
  await expect(async () => {
    at = await tokenPoint(page, token.id);
    const settled = last && Math.hypot(at.x - last.x, at.y - last.y) < 1;
    last = at;
    expect(settled, "the canvas still pans").toBe(true);
  }).toPass({ timeout: 60_000 });
  return at;
}

/** A press on bare map, which closes a HUD left open by the last press, then a right press on the spot. */
async function pressSpot(/** @type {Page} */ page, /** @type {{ x: number, y: number }} */ at) {
  await page.mouse.click(at.x, at.y + 200);
  await expect(hud(page)).toBeHidden();
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y, { button: "right" });
}

/** The HUD of the token standing on `token`'s spot on a seat. */
async function openHud(/** @type {Page} */ page, /** @type {{ id: string }} */ token) {
  await expect(async () => {
    await pressSpot(page, await spotOf(page, token));
    await expect(hud(page)).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 60_000 });
  return hud(page);
}

/** The seat presses the spot and no HUD opens. */
async function noHud(/** @type {Page} */ page, /** @type {{ id: string }} */ token) {
  await pressSpot(page, await spotOf(page, token));
  await expect(hud(page)).toBeHidden();
}

/** The player's page is pulled to the scene the Judge views: the Judge's own navigation bar offers the pull. */
async function pullPlayer(/** @type {Page} */ judge, /** @type {{ id: string }} */ scene) {
  await viewScene(judge, scene.id);
  await judge.locator(`#scene-navigation-viewed [data-scene-id="${scene.id}"]`).click({ button: "right" });
  await judge.locator("#context-menu").getByText(await coreLabel(judge, "SCENE.PullEveryone"), { exact: true }).click();
}

test("a place made from an unfound point is the Judge's until its token is shown, and hiding the token again closes nothing", replaces, async ({ judge, player, ledger }) => {
  const { scene, partyToken, sheet, tag } = await ground(judge, ledger);
  const place = await makePlace(ledger, await addPoint(sheet, `Unfound point ${tag}`));
  await shut(sheet);

  // The Judge's seat: closed to the table, behind a hidden token, and the Judge has all of it.
  await stored(judge, place.uuid, "ownership.default").toBe(NONE);
  await stored(judge, place.uuid, HIDDEN_FLAG).toBe(true);
  await tokenOf(judge, scene, place, true);
  const judgeDirectory = await sidebarTab(judge, "actors");
  await expect(entry(judgeDirectory, place)).toHaveCount(1);
  await shut(await openSheet(judge, place.uuid));

  await pullPlayer(judge, scene);
  const playerDirectory = await sidebarTab(player, "actors");
  const eye = (await openHud(judge, partyToken)).locator('[data-action="visibility"]');
  await expect(eye).toBeVisible();

  // The player's seat has none of it: no row, no sheet, no HUD on its token.
  await expect(entry(playerDirectory, place)).toHaveCount(0);
  await sheetSight(player, place.uuid).toEqual({ found: true, visible: false });
  await noHud(player, partyToken);

  // The Judge shows the token: the place opens to the table and loses its flag.
  await eye.click();
  await tokenOf(judge, scene, place, false);
  await stored(judge, place.uuid, "ownership.default").toBe(OWNER);
  await stored(judge, place.uuid, HIDDEN_FLAG).toBeNull();
  await expect(entry(playerDirectory, place)).toHaveCount(1);
  await shut(await openSheet(player, place.uuid));
  await expect(await openHud(player, partyToken)).toBeVisible();

  // One way: the Judge hides the token again and the place stays the table's.
  await (await openHud(judge, partyToken)).locator('[data-action="visibility"]').click();
  await tokenOf(judge, scene, place, true);
  await stored(judge, place.uuid, "ownership.default").toBe(OWNER);
  await expect(entry(playerDirectory, place)).toHaveCount(1);
  await expect(entry(judgeDirectory, place)).toHaveCount(1);
});

test("a place made from a point the party has found is the table's from the start", replaces, async ({ judge, player, ledger }) => {
  const { scene, sheet, tag } = await ground(judge, ledger);
  const row = await addPoint(sheet, `Found point ${tag}`);
  await row.locator('[data-action="hexFound"]').click();
  await expect(row.locator('[data-action="hexFound"]')).toHaveCount(0);
  const place = await makePlace(ledger, row);
  await shut(sheet);

  await tokenOf(judge, scene, place, false);
  await stored(judge, place.uuid, "ownership.default").toBe(OWNER);
  await stored(judge, place.uuid, HIDDEN_FLAG).toBeNull();
  await expect(entry(await sidebarTab(judge, "actors"), place)).toHaveCount(1);
  await expect(entry(await sidebarTab(player, "actors"), place)).toHaveCount(1);
  await shut(await openSheet(player, place.uuid));
});
