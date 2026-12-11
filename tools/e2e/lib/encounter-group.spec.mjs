/**
 * An encounter group placed, deployed and recalled. A monster dragged from the
 * Actors directory onto a group's sheet makes its row; the row's Roll is pressed
 * and its dialog answered, which sizes the stack and posts a card to the Judges
 * alone; the row's Deploy, or its grip dragged onto the map, puts bodies on the
 * viewed scene as unlinked tokens; the sheet's Recall folds them back. Each
 * write is read back on the Judge's seat, and the controls a Player seat is
 * offered are read on that seat beside the Judge's. The monster's number
 * appearing, a count and every name are the test's own, and every document is
 * swept at its end.
 */
import { test, expect, live, label, openSheet, opens, sidebarTab, stored, viewScene, card, rig, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;
const replaces = { annotation: { type: "replaces", description: "group-encounter" } };
const G = (key, data) => label(`ACKS-LIB.group.${key}`, data);
/** An invented number appearing, whose top is the sum of its faces. */
const FORMULA = "2d4";
const TOP = 8;
/** An invented headcount. */
const COUNT = 3;
const GRIP = '[data-tooltip="ACKS-LIB.group.dragRow"]';
const GRIP_MOVE = '[data-tooltip="ACKS-LIB.group.dragRowMove"]';

/** A sheet's one stack row. */
const rowOf = (sheet) => sheet.locator("[data-stack-key]");
/** A control of a sheet by its action. */
const control = (sheet, action) => sheet.locator(`[data-action="${action}"]`);

/** The Actors directory on a seat, its tab pressed only where another tab is up, since pressing the open one folds the sidebar. */
async function actorsOf(page) {
  return (await page.locator("#actors").isVisible()) ? page.locator("#actors") : sidebarTab(page, "actors");
}

/**
 * A monster whose number appearing is `formula`, a group whose ownership is `ownership` beside nobody's
 * default, and the group's open sheet, with the monster not dropped yet.
 */
async function band(judge, ledger, { formula = FORMULA, ownership = {} } = {}) {
  const tag = tagOf();
  const beast = await ledger.create("Actor", { name: `Encounter beast ${tag}`, type: "monster", system: { details: { appearing: { w: formula } } } });
  const group = await ledger.create("Actor", { name: `Encounter band ${tag}`, type: "acks-extras.group", ownership: { default: 0, ...ownership } });
  return { tag, beast, group, sheet: await openSheet(judge, group.uuid) };
}

/** The monster dragged from the Actors directory onto the sheet, which gives it one row. */
async function drop(judge, made) {
  await (await actorsOf(judge)).locator(`[data-entry-id="${made.beast.id}"]`).dragTo(made.sheet);
  await expect(rowOf(made.sheet)).toHaveCount(1);
}

/** One of the row's two counts typed as a user types it, and read back as stored before the next is typed. */
async function count(judge, made, field, n) {
  const input = made.sheet.locator(`input[data-stack-size="${field}"]`);
  await input.fill(String(n));
  await input.press("Tab");
  await stored(judge, made.group.uuid, `system.stacks.0.size.${field}`).toBe(n);
}

/** A group of three bodies, and a scene of the test's own that the Judge views. */
async function ground(judge, ledger) {
  const made = await band(judge, ledger);
  await drop(judge, made);
  await count(judge, made, "current", COUNT);
  await count(judge, made, "initial", COUNT);
  const scene = await ledger.create("Scene", { name: `Encounter scene ${made.tag}`, width: 1200, height: 800, grid: { size: 100 }, tokenVision: false });
  await viewScene(judge, scene.id);
  return { ...made, scene };
}

test("a monster dropped on a group's sheet gives its row a Roll, whose dialog sizes the stack and posts its card to the Judges alone", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const made = await band(judge, ledger, { ownership: { [ids.player]: OBSERVER } });
  const { sheet, group, beast } = made;
  await expect(control(sheet, "rollEncounter")).toHaveCount(0);
  await drop(judge, made);
  await expect(control(sheet, "rollEncounter")).toHaveText(G("roll.press"));

  // The dialog is that monster's, its line read out before the press; every die lands on its top face.
  await rig(judge, 0);
  const dialog = await opens(control(sheet, "rollEncounter"));
  await expect(dialog).toContainText(G("roll.title", { name: beast.name }));
  await expect(dialog.locator("[data-roll-line]")).toContainText(FORMULA);
  await dialog.locator('select[name="context"]').selectOption("wilderness");
  await dialog.locator('select[name="state"]').selectOption("wandering");
  await dialog.locator('[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);

  await stored(judge, group.uuid, "system.stacks").toMatchObject([{ size: { current: TOP, initial: TOP, formula: FORMULA }, rolled: { total: TOP, state: "wandering", context: "wilderness" } }]);
  await stored(judge, group.uuid, "system.reveal").toBe("noun");
  await expect(control(sheet, "rollEncounter")).toHaveText(G("roll.again"));
  await expect(sheet.locator('select[name="system.reveal"]')).toBeVisible();

  // The card shows the work and its page, on the Judge's seat; the Player's chat holds none of it.
  const posted = await card(judge, group.name);
  await expect(posted).toContainText(FORMULA);
  await expect(posted).toContainText(`= ${TOP}`);
  await expect(posted).toContainText(G("roll.cardCite"));
  await ledger.track(await posted.getAttribute("data-message-id"), "ChatMessage");

  // An Observer reads the row's count as text and is offered no field, no grip and none of the Judge's presses.
  const seen = await openSheet(player, group.uuid);
  await expect(rowOf(seen)).toContainText(`${TOP} / ${TOP}`);
  await expect(seen.locator("input[data-stack-size]")).toHaveCount(0);
  for (const action of ["rollEncounter", "deploy", "recall"]) await expect(control(seen, action)).toHaveCount(0);
  await expect(seen.locator('select[name="system.reveal"]')).toHaveCount(0);
  await expect(seen.locator(`${GRIP}, ${GRIP_MOVE}`)).toHaveCount(0);
  await expect(await card(player, group.name)).toHaveCount(0);
  await stored(judge, group.uuid, "system.stacks").toMatchObject([{ size: { current: TOP, initial: TOP } }]);

  // The Judge's own sheet is offered all of them.
  for (const action of ["deploy", "recall"]) await expect(control(sheet, action)).toBeVisible();
  await expect(sheet.locator("input[data-stack-size]")).toHaveCount(2);
  await expect(rowOf(sheet).locator(GRIP)).toBeVisible();
});

test("a row's Deploy puts its bodies on the viewed scene as unlinked tokens, and Recall folds them back", replaces, async ({ judge, ledger }) => {
  const made = await ground(judge, ledger);
  const out = made.sheet.locator('[data-pick^="deployCount-"]');
  await out.fill("2");
  await control(rowOf(made.sheet), "deploy").click();

  await stored(judge, made.scene.uuid, "tokens").toMatchObject([{ actorLink: false }, { actorLink: false }]);
  await stored(judge, made.group.uuid, "system.stacks").toMatchObject([{ size: { current: COUNT, initial: COUNT }, roster: [{ state: "deployed" }, { state: "deployed" }] }]);

  await control(made.sheet, "recall").click();
  await stored(judge, made.scene.uuid, "tokens").toEqual([]);
  await stored(judge, made.group.uuid, "system.stacks").toMatchObject([{ size: { current: COUNT, initial: COUNT }, roster: [{ state: "materialized" }, { state: "materialized" }] }]);
});

test("a row's grip dragged onto the map places every body of the stack, and Recall folds them back", replaces, async ({ judge, ledger }) => {
  const made = await ground(judge, ledger);
  // The map left of the sheet, which stands over the middle of it.
  const sheetBox = await made.sheet.boundingBox();
  await rowOf(made.sheet).locator(GRIP).dragTo(judge.locator("#board"), { targetPosition: { x: Math.round(sheetBox.x - 100), y: Math.round(sheetBox.y + sheetBox.height / 2) } });

  const bodies = Array.from({ length: COUNT }, () => ({ actorLink: false }));
  await stored(judge, made.scene.uuid, "tokens").toMatchObject(bodies);
  await stored(judge, made.group.uuid, "system.stacks").toMatchObject([{ size: { current: COUNT, initial: COUNT }, roster: bodies.map(() => ({ state: "deployed" })) }]);

  await control(made.sheet, "recall").click();
  await stored(judge, made.scene.uuid, "tokens").toEqual([]);
  await stored(judge, made.group.uuid, "system.stacks").toMatchObject([{ size: { current: COUNT, initial: COUNT }, roster: bodies.map(() => ({ state: "materialized" })) }]);
});

test("a Player who owns a group types its counts and is offered no Roll, Deploy or Recall, and a grip that moves the row alone", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const made = await band(judge, ledger, { ownership: { [ids.player]: OWNER } });
  await drop(judge, made);
  // The Judge's own row has the Roll, and Deploy and Recall beside it.
  for (const action of ["rollEncounter", "deploy", "recall"]) await expect(control(made.sheet, action)).toBeVisible();

  const mine = await openSheet(player, made.group.uuid);
  await expect(rowOf(mine)).toBeVisible();
  await expect(mine.locator("input[data-stack-size]")).toHaveCount(2);
  await expect(rowOf(mine).locator(GRIP_MOVE)).toBeVisible();
  await expect(mine.locator(GRIP)).toHaveCount(0);
  for (const action of ["rollEncounter", "deploy", "recall"]) await expect(control(mine, action)).toHaveCount(0);

  const field = mine.locator('input[data-stack-size="current"]');
  await field.fill(String(COUNT));
  await field.press("Tab");
  await stored(judge, made.group.uuid, "system.stacks.0.size.current").toBe(COUNT);
});
