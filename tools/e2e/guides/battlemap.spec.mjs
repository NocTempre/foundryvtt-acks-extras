// @ts-check
/** The map setup guide walked as written, each test on a scene of its own. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, drawRegion, label, live, openSheet, stored, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */

const SETUP = "flags.acks-extras.battlemap";

/** @type {(judge: Seats["judge"], ledger: Seats["ledger"], data?: object) => Promise<{ id: string, uuid: string }>} A viewed scene of the test's own. */
async function fields(judge, ledger, data = {}) {
  const scene = await ledger.create("Scene", { name: "Reed fields", width: 1000, height: 1000, ...data });
  await viewScene(judge, scene.id);
  return scene;
}

/** @type {(judge: Seats["judge"], tool: string) => Promise<void>} Enter the Battlemap scene controls, which no step can press, and pick a tool there. */
async function controls(judge, tool) {
  await judge.locator('button[data-action="control"][data-control="acksBattlemap"]').click();
  await judge.locator(`button[data-tool="${tool}"]`).click();
}

test("Open Map setup and say what kind of map", { annotation: { type: "replaces", description: "guide:battlemap#open-map-setup, #what-kind-of-map-is-this" } }, async ({ judge, ledger }) => {
  const { uuid } = await fields(judge, ledger);
  await walkGuide(judge, "battlemap", "open-map-setup");
  await walkGuide(judge, "battlemap", "what-kind-of-map-is-this");
  await stored(judge, uuid, SETUP).toBe(null);
});

test("Say what the cells are worth", { annotation: { type: "replaces", description: "guide:battlemap#say-what-a-cell-is-worth, #set-the-squares-foundry-writes" } }, async ({ judge, ledger }) => {
  await fields(judge, ledger);
  await walkGuide(judge, "battlemap", "open-map-setup");
  await walkGuide(judge, "battlemap", "say-what-a-cell-is-worth");
  await expect(judge.locator('input[name="outputFeet"]')).toHaveValue("3");
  await walkGuide(judge, "battlemap", "set-the-squares-foundry-writes");
  await expect(judge.locator('input[name="gridSizePx"]')).toHaveValue("100");
  await expect(judge.locator('input[name="allowSkew"]')).toBeChecked();
});

test("Stop sampling from the window", { annotation: { type: "replaces", description: "guide:battlemap#teach-it-the-grid" } }, async ({ judge, ledger }) => {
  await fields(judge, ledger);
  await controls(judge, "square");
  await expect(judge.locator('button[data-action="disarm"]')).toHaveCount(1);
  const board = /** @type {{ x: number, y: number, width: number, height: number }} */ (await judge.locator("#board").boundingBox());
  const [x, y] = [board.x + board.width / 2, board.y + board.height / 2];
  for (const [dx, dy] of /** @type {[number, number][]} */ ([[-120, -120], [40, -120], [-120, 40], [40, 40]])) {
    await judge.mouse.move(x + dx, y + dy);
    await judge.mouse.down();
    await judge.mouse.move(x + dx + 80, y + dy + 80, { steps: 10 });
    await judge.mouse.up();
  }
  await walkGuide(judge, "battlemap", "teach-it-the-grid");
  await expect(judge.locator('button[data-action="disarm"]')).toHaveCount(0);
});

test("Say how a party travels, and size tokens", { annotation: { type: "replaces", description: "guide:battlemap#say-how-a-party-travels-here, #size-the-tokens-already-placed, #turn-token-sizing-on-or-off" } }, async ({ judge, ledger }) => {
  const { uuid } = await fields(judge, ledger);
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const token = await ledger.create("Token", { name: "Marcus", actorId: marcus.id, x: 200, y: 200, width: 2, height: 2 }, { parent: uuid });
  await walkGuide(judge, "battlemap", "open-map-setup");
  await walkGuide(judge, "battlemap", "say-how-a-party-travels-here");
  await stored(judge, uuid, `${SETUP}.mapSystem`).toBe("journey");
  await stored(judge, uuid, `${SETUP}.country.territory`).toBe("borderlands");
  await walkGuide(judge, "battlemap", "size-the-tokens-already-placed");
  await stored(judge, token.uuid, "width").toBe(1);
  await walkGuide(judge, "battlemap", "turn-token-sizing-on-or-off");
  await stored(judge, uuid, `${SETUP}.autoScale`).toBe(true);
});

test("Say what country a Region is, and set the map mode", { annotation: { type: "replaces", description: "guide:battlemap#painting-the-country, #map-modes" } }, async ({ judge, ledger }) => {
  const { uuid } = await fields(judge, ledger, { grid: { type: 2, size: 100 } });
  const { width, height } = judge.viewportSize() ?? { width: 0, height: 0 };
  const win = await drawRegion(judge, { x: width / 2, y: height / 2 });
  await walkGuide(judge, "battlemap", "painting-the-country");
  await win.locator('button[type="submit"]').click();
  await stored(judge, uuid, "regions.0.flags.acks-extras").toEqual({ terrain: "swampMarshy", territory: "borderlands", domain: "" });
  await stored(judge, uuid, "regions.0.name").toBe(label("ACKS-FORMATION.travel.enc.terrain.swampMarshy"));
  await controls(judge, "mapModes");
  await walkGuide(judge, "battlemap", "map-modes");
  await expect(judge.locator('[data-action="pickMode"][data-mode="terrain"]')).toHaveAttribute("aria-pressed", "true");
});

test("Make a wall a river", { annotation: { type: "replaces", description: "guide:battlemap#rivers-and-coasts" } }, async ({ judge, ledger }) => {
  const scene = await fields(judge, ledger);
  const wall = await ledger.create("Wall", { c: [100, 100, 400, 100], move: 0, sight: 0, light: 0, sound: 0 }, { parent: scene.uuid });
  await openSheet(judge, wall.uuid);
  await walkGuide(judge, "battlemap", "rivers-and-coasts");
  await stored(judge, wall.uuid, "flags.acks-extras.water.name").toBe("Old ford");
  await stored(judge, wall.uuid, "flags.acks-extras.water.navigable").toBe(false);
});

test("Pick a party system from the navigation bar", { annotation: { type: "replaces", description: "guide:battlemap#say-it-from-the-navigation-bar" } }, async ({ judge, ledger }) => {
  const { id, uuid } = await fields(judge, ledger, { navigation: true });
  const icon = judge.locator(`#scene-navigation [data-scene-id="${id}"][data-action="viewScene"] button[data-system]`);
  if (!(await icon.isVisible())) await judge.locator('[data-action="toggleExpand"]').click();
  await icon.click();
  await walkGuide(judge, "battlemap", "say-it-from-the-navigation-bar");
  await stored(judge, uuid, `${SETUP}.mapSystem`).toBe("settlement");
});
