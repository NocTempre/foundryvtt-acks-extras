// @ts-check
/**
 * A place's draw pool on the Judge's seat, and what a player sees of it. A block
 * holds a table of six and two rooms each draw three when the party walks in:
 * the room's roster gains them, the pool loses them, a second visit draws none,
 * and the table's stored data is the same afterwards. A right click draws a row
 * picked by hand, a spent row offers none, one body goes back and a reset
 * puts back all. A table or a creature that is gone stops the draw with a reason
 * and leaves the room owing. Every document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, uuid: string, to: { x: number, y: number }) => Promise<void>} walkToken
 * @property {(page: Page, hour: number) => Promise<void>} advanceToHour
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, card, stored, wholeOf, removeDoc, walkToken, advanceToHour } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OBSERVER = 2;
const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.pool.${key}`, data);
const TAKEN = "system.pool.taken";
const die = (/** @type {Locator} */ sheet) => sheet.locator('[data-action="drawPool"]');

/**
 * A block holding a pool of two kinds and two rooms that draw three each.
 * @param {Ledger} ledger
 * @param {{archers: number, lancers: number}} counts
 */
async function block(ledger, { archers, lancers }) {
  const tag = tagOf();
  const archer = await ledger.create("Actor", { name: `Reed archer ${tag}`, type: "monster" });
  const lancer = await ledger.create("Actor", { name: `Reed lancer ${tag}`, type: "monster" });
  const table = await ledger.create("RollTable", {
    name: `Reed watch ${tag}`, formula: "1d2", replacement: true,
    results: [[archer, archers], [lancer, lancers]].map(([who, weight], i) => ({ type: "document", name: /** @type {Made} */ (who).name, documentUuid: /** @type {Made} */ (who).uuid, weight, range: [i + 1, i + 1] })),
  });
  const place = (/** @type {string} */ name, /** @type {object} */ system) => ledger.create("Actor", { name: `${name} ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system });
  const hold = await place("Reed block", { pool: { tableUuid: table.uuid } });
  const near = await place("Near room", { parentUuid: hold.uuid, pool: { draws: 3 } });
  const far = await place("Far room", { parentUuid: hold.uuid, pool: { draws: 3 } });
  return { tag, archer, lancer, table, hold, near, far };
}

/**
 * A map with a region for each room, and the party's token outside them both.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {Awaited<ReturnType<typeof block>>} at
 */
async function mapped(judge, ledger, at) {
  const scene = await ledger.create("Scene", { name: `Reed map ${at.tag}`, width: 2000, height: 1000, ownership: { default: OBSERVER } });
  const party = await ledger.create("Actor", { name: `Reed party ${at.tag}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
  const token = await ledger.create("Token", { name: party.name, actorId: party.id, x: 100, y: 400 }, { parent: scene.uuid });
  for (const [i, room] of [at.near, at.far].entries()) {
    const region = await ledger.create("Region", { name: room.name, shapes: [{ type: "rectangle", x: 600 + i * 600, y: 200, width: 400, height: 500, rotation: 0, hole: false }] }, { parent: scene.uuid });
    const config = await openSheet(judge, region.uuid);
    await pickFrom(config.locator("select").filter({ has: judge.locator(`option[value="${room.uuid}"]`) }), room.uuid);
    await stored(judge, room.uuid, "system.regionUuid").toBe(region.uuid);
  }
  return token;
}

/** A place's sheet on its Draw pool tab. */
async function contents(/** @type {Page} */ page, /** @type {Made} */ place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "draws");
  return sheet;
}

test("the party's first entry draws three for a room, a second visit draws none, and the table is not written to", NEW, async ({ judge, player, ledger }) => {
  const at = await block(ledger, { archers: 3, lancers: 3 });
  const before = await wholeOf(judge, at.table.uuid);
  const token = await mapped(judge, ledger, at);

  await walkToken(judge, token.uuid, { x: 700, y: 400 });
  await stored(judge, at.near.uuid, "system.pool.entered").toBe(true);
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(3);
  await expect(await card(judge, L("card.left", { n: 3, place: at.hold.name }))).toContainText(at.near.name);
  await expect(await card(player, L("card.title"))).toHaveCount(0);

  await walkToken(judge, token.uuid, { x: 100, y: 400 });
  await walkToken(judge, token.uuid, { x: 700, y: 400 });
  await walkToken(judge, token.uuid, { x: 1300, y: 400 });
  await stored(judge, at.far.uuid, "system.pool.entered").toBe(true);
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(6);
  await expect((await contents(judge, at.far)).locator("[data-pool]")).toContainText(L("drawsFrom", { place: at.hold.name, n: 0 }));
  expect(await wholeOf(judge, at.table.uuid)).toBe(before);

  // A player's sheet of the room has no Draws tab and no pool, and names nobody drawn.
  const theirs = await openSheet(player, at.near.uuid);
  await expect(theirs.locator('[data-tab="contents"]').first()).toBeAttached();
  await expect(theirs.locator('[data-tab="draws"]')).toHaveCount(0);
  await expect(theirs.locator("[data-pool]")).toHaveCount(0);
  await expect(theirs.locator("[data-occupant-uuid]")).toHaveCount(0);
});

test("a room that draws only at night is empty by day and draws at the first entry after dark", NEW, async ({ judge, ledger }) => {
  const at = await block(ledger, { archers: 3, lancers: 3 });
  const sheet = await contents(judge, at.near);
  await sheet.locator("[data-pool-night]").check();
  await stored(judge, at.near.uuid, "system.pool.night").toBe(true);
  const token = await mapped(judge, ledger, at);
  await advanceToHour(judge, 12);
  await walkToken(judge, token.uuid, { x: 700, y: 400 });
  await walkToken(judge, token.uuid, { x: 100, y: 400 });
  await stored(judge, at.near.uuid, "system.pool.entered").toBe(false);
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(0);
  await advanceToHour(judge, 23);
  await walkToken(judge, token.uuid, { x: 700, y: 400 });
  await stored(judge, at.near.uuid, "system.pool.entered").toBe(true);
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(3);
});

test("a right click draws a row picked by hand, offers none of a row that is spent, and what was drawn can be put back", NEW, async ({ judge, ledger }) => {
  const at = await block(ledger, { archers: 5, lancers: 1 });
  const sheet = await contents(judge, at.near);
  const board = await opens(die(sheet), "right");
  await board.locator('input[name="total"]').fill("1");
  await board.locator('input[name="hand.1"]').fill("1");
  await board.locator('button[data-action="once"]').click();
  await expect(await card(judge, L("card.byHand"))).toContainText(at.lancer.name);
  await expect(sheet.locator("[data-occupant-uuid]")).toContainText(at.lancer.name);

  // The one lancer is out: the other room's board offers none of it, and throws for the two it was not given by hand.
  const other = await contents(judge, at.far);
  const spent = await opens(die(other), "right");
  await expect(spent.locator('input[name="hand.1"]')).toHaveAttribute("max", "0");
  await spent.locator('input[name="hand.0"]').fill("1");
  await spent.locator('button[data-action="once"]').click();
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(4);

  // The other room's window stands over this one.
  await (await contents(judge, at.near)).locator('[data-action="putBackPool"]').first().click();
  await expect(sheet.locator("[data-occupant-uuid]")).toHaveCount(0);
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(3);

  // The far room's three are killed off its lines: they stay off the count, and putting everyone back says so first.
  await tab(await contents(judge, at.far), "people");
  await other.locator('[data-action="removeOccupant"]').click();
  await stored(judge, at.far.uuid, "system.roster").toHaveLength(0);
  await tab(other, "draws");
  await expect(other.locator("[data-pool]")).toContainText(L("gone"));
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(3);

  const whole = await contents(judge, at.hold);
  const ask = await opens(whole.locator('[data-action="resetPool"]'));
  await expect(ask).toContainText(L("resetGone", { n: 3 }));
  await ask.locator('button[data-action="yes"]').click();
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(0);
  await stored(judge, at.far.uuid, "system.roster").toHaveLength(0);
});

test("a creature or a table that is gone stops the draw, says so, and leaves the room as it was", NEW, async ({ judge, ledger }) => {
  const at = await block(ledger, { archers: 4, lancers: 0 });
  const said = (/** @type {string} */ text) => judge.locator("#notifications li").filter({ hasText: text });
  const sheet = await contents(judge, at.near);
  await removeDoc(judge, at.archer.uuid);
  await die(sheet).click();
  await expect(said(L("refuse.creatureGone", { name: at.archer.name }))).toBeVisible();
  await removeDoc(judge, at.table.uuid);
  await die(sheet).click();
  await expect(said(L("refuse.tableGone", { place: at.hold.name }))).toBeVisible();
  await stored(judge, at.hold.uuid, TAKEN).toHaveLength(0);
  await stored(judge, at.near.uuid, "system.roster").toHaveLength(0);
  await stored(judge, at.near.uuid, "system.pool.entered").toBe(false);
  await expect(die(sheet)).toBeEnabled();
});
