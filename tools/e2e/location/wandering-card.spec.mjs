// @ts-check
/**
 * The creatures of a wandering encounter on a card of the Judge's own. Drawn off a
 * scene's table in a room, they are counted on one extra card; Keep it here adds
 * them to the room's roster, Put on the map stands them hidden beside the party, a
 * right click changes the count first, and once either is pressed neither is offered
 * again on the card or in Sightings. No player sees any of it. In no place the first
 * is grey and says why, a hex map gets the group's one token, and a throw at the
 * party's base stands them at the base. Every document is the test's own.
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
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(page: Page, uuid: string, to: { x: number, y: number }) => Promise<void>} walkToken
 * @property {(page: Page, ledger: Ledger, name: string, people: Made[], more?: object) => Promise<Made & { sheet: Locator }>} partyOf
 * @property {(wandering: string, lair: string, more?: object) => object} numbersMet
 * @property {(page: Page) => Promise<{ id: string, name: string }>} importedVariant
 * @property {(page: Page, name: string) => Promise<string[]>} actorsNamed
 * @property {(page: Page) => Promise<string[]>} actorIds
 * @property {(page: Page, uuid: string) => Promise<{ uuid: string, name: string, hidden: boolean, x: number, y: number, actor: string, type: string }[]>} tokensOn
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, card, cardsHolding, stored, walkToken, partyOf, numbersMet, importedVariant, actorsNamed, actorIds, tokensOn } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const OBSERVER = 2;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const M = (key, data) => label(`ACKS-FORMATION.met.${key}`, data);
const settled = (/** @type {"kept" | "placed"} */ how, /** @type {string} */ where) => label(`ACKS-FORMATION.sighting.line.met_${how}`, { where });
const keep = (/** @type {Locator} */ told) => told.locator('[data-action="acks-extras-met-keep"]');
const place = (/** @type {Locator} */ told) => told.locator('[data-action="acks-extras-met-place"]');

/**
 * A map whose table is one creature's, met three at a time, and a party on it; `room` lays a place's area under the party.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {{ room?: boolean, grid?: object, row?: { name: string, uuid?: string } }} [of]
 */
async function ground(judge, ledger, { room = false, grid = {}, row } = {}) {
  const tag = tagOf();
  const beast = await ledger.create("Actor", { name: `Pale newt ${tag}`, type: "monster", flags: numbersMet("3d1", "8d1") });
  const { name, uuid } = row ?? beast;
  const table = await ledger.create("RollTable", { name: `Cistern ${tag}`, formula: "1d1", replacement: true, results: [{ ...(uuid ? { type: "document", documentUuid: uuid, name } : { type: "text", name }), range: [1, 1], weight: 1 }] });
  const scene = await ledger.create("Scene", { name: `Cistern map ${tag}`, width: 2000, height: 2000, ownership: { default: OBSERVER }, ...grid });
  const member = await ledger.create("Actor", { name: `Moss ${tag}`, type: "character" });
  const party = await partyOf(judge, ledger, `Cistern party ${tag}`, [member], { ownership: { default: OBSERVER } });
  const hall = await ledger.create("Actor", { name: `Cistern hall ${tag}`, type: "acks-extras.location" });
  if (room) {
    const area = await ledger.create("Region", { name: hall.name, shapes: [{ type: "rectangle", x: 200, y: 200, width: 800, height: 800, rotation: 0, hole: false }] }, { parent: scene.uuid });
    const config = await openSheet(judge, area.uuid);
    await pickFrom(config.locator("select").filter({ has: judge.locator(`option[value="${hall.uuid}"]`) }), hall.uuid);
    await stored(judge, hall.uuid, "system.regionUuid").toBe(area.uuid);
  }
  const token = await ledger.create("Token", { name: party.name, actorId: party.id, x: 500, y: 500 }, { parent: scene.uuid });
  const config = await openSheet(judge, scene.uuid);
  const list = await opens(config.locator('[data-bucket="tableChoice"] [data-action="socketList"]'));
  await list.locator(`input[value="${table.uuid}"]`).check();
  await list.locator('button[data-action="ok"]').click();
  await config.locator('button[type="submit"]').click();
  const sheet = await openSheet(judge, party.uuid);
  return { tag, beast, table, scene, party, hall, token, sheet };
}

/** Meet an encounter with no throw for it, and answer the Judge's card of who was met. */
async function meet(/** @type {Page} */ judge, /** @type {Locator} */ sheet) {
  const before = await cardsHolding(judge, M("title"));
  const board = await opens(sheet.locator('[data-action="encounterNow"]').first(), "right");
  await board.locator('select[name="met"]').selectOption("1");
  await board.locator('button[data-action="once"]').click();
  await expect.poll(() => cardsHolding(judge, M("title")), { message: "one card of who was met" }).toBe(before + 1);
  return card(judge, M("title"));
}

/** The actors a press made are the test's own, and go with the rest. */
async function owned(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string[]} */ before) {
  for (const uuid of await actorIds(judge)) if (!before.includes(uuid)) await ledger.track(uuid, "Actor");
}

test("a drawn encounter is counted on a Judge's card, kept in the room or put on the map once, and no player sees it", NEW, async ({ judge, player, ledger }) => {
  const at = await ground(judge, ledger, { room: true });
  const before = await actorIds(judge);
  const told = await meet(judge, at.sheet);
  await expect(told).toContainText(at.beast.name);
  await expect(told).toContainText("3");
  await expect(told).toContainText(M("judgeOnly"));
  await expect(told).toContainText(M("stands", { place: at.hall.name }));
  await expect(await card(player, M("title"))).toHaveCount(0);
  const theirs = await openSheet(player, at.party.uuid);
  await tab(theirs, "sightings");
  await expect(theirs).not.toContainText(at.beast.name);
  await expect(theirs.locator('[data-action="sightingKeep"], [data-action="sightingPlace"]')).toHaveCount(0);

  await tab(at.sheet, "sightings");
  await expect(at.sheet.locator('[data-action="sightingKeep"]')).toHaveCount(1);
  await keep(told).click();
  await expect(told).toContainText(settled("kept", at.hall.name));
  await stored(judge, at.hall.uuid, "system.roster").toHaveLength(1);
  await stored(judge, at.hall.uuid, "system.roster.0.quantity").toBe(3);
  await stored(judge, at.hall.uuid, "system.roster.0.hidden").toBe(true);
  // Neither press is offered again, on the card or in Sightings.
  await expect(keep(told).or(place(told))).toHaveCount(0);
  await expect(at.sheet.locator('[data-action="sightingKeep"], [data-action="sightingPlace"]')).toHaveCount(0);

  // The next is put on the map from Sightings, its count changed on a right click.
  const second = await meet(judge, at.sheet);
  await tab(at.sheet, "sightings");
  const board = await opens(at.sheet.locator('[data-action="sightingPlace"]').first(), "right");
  await board.locator('[name="count.0"]').fill("2");
  await board.locator('button[data-action="once"]').click();
  await expect(second).toContainText(settled("placed", at.scene.name));
  await expect(keep(second).or(place(second))).toHaveCount(0);
  const bodies = (await tokensOn(judge, at.scene.uuid)).filter(({ uuid }) => uuid !== at.token.uuid);
  expect(bodies).toHaveLength(2);
  expect(bodies.every(({ hidden }) => hidden)).toBe(true);
  await stored(judge, at.hall.uuid, "system.roster").toHaveLength(1);
  await owned(judge, ledger, before);
});

test("met in no place, Keep it here is grey and says why; on a hex map the bodies are one hidden group", NEW, async ({ judge, ledger }) => {
  const at = await ground(judge, ledger, { grid: { grid: { type: 2, size: 100 } } });
  const before = await actorIds(judge);
  const told = await meet(judge, at.sheet);
  await expect(keep(told)).toBeDisabled();
  await expect(keep(told).and(judge.locator("[data-tooltip], [data-tooltip-text]"))).toHaveAttribute("data-tooltip-text", M("noPlace"));
  await place(told).click();
  await expect(told).toContainText(settled("placed", at.scene.name));
  const bodies = (await tokensOn(judge, at.scene.uuid)).filter(({ uuid }) => uuid !== at.token.uuid);
  expect(bodies).toHaveLength(1);
  expect(bodies.map(({ hidden, type }) => [hidden, type])).toEqual([[true, "acks-extras.group"]]);
  await owned(judge, ledger, before);
});

test("at the party's base the throw offers the base's place and stands the bodies beside the base, not the party @corpus", NEW, async ({ judge, ledger }) => {
  const at = await ground(judge, ledger, { room: true });
  await tab(at.sheet, "base");
  const asked = await opens(at.sheet.locator('[data-action="baseSetUp"]'));
  await asked.locator('button[data-action="once"]').click();
  await expect(at.sheet.locator('[data-action="baseEncounter"]')).toBeVisible();
  await walkToken(judge, at.token.uuid, { x: 1700, y: 1700 });
  const before = await actorIds(judge);
  const cards = await cardsHolding(judge, M("title"));
  const board = await opens(at.sheet.locator('[data-action="baseEncounter"]'), "right");
  // A target of one is met on any face.
  await board.locator('[name="target"]').fill("1");
  await board.locator('button[data-action="once"]').click();
  await expect.poll(() => cardsHolding(judge, M("title"))).toBe(cards + 1);
  const told = await card(judge, M("title"));
  await expect(told).toContainText(M("stands", { place: at.hall.name }));
  await expect(keep(told)).toBeEnabled();
  const there = new Set((await tokensOn(judge, at.scene.uuid)).map(({ uuid }) => uuid));
  await place(told).click();
  await expect(told).toContainText(settled("placed", at.scene.name));
  const bodies = (await tokensOn(judge, at.scene.uuid)).filter(({ uuid }) => !there.has(uuid));
  expect(bodies).toHaveLength(3);
  for (const { x, y, hidden } of bodies) {
    expect(hidden).toBe(true);
    expect(Math.max(Math.abs(x - 500), Math.abs(y - 500)), "beside the base").toBeLessThan(600);
  }
  await owned(judge, ledger, before);
});

test("a creature that is a template's variant is named and counted, and its actor is made only when it is kept @corpus", NEW, async ({ judge, ledger }) => {
  const variant = await importedVariant(judge);
  const at = await ground(judge, ledger, { room: true, row: { name: variant.name } });
  const [before, had] = [await actorIds(judge), await actorsNamed(judge, variant.name)];
  const told = await meet(judge, at.sheet);
  await expect(told).toContainText(variant.name);
  expect(await actorsNamed(judge, variant.name), "no actor made by the draw").toEqual(had);
  await keep(told).click();
  await expect(told).toContainText(settled("kept", at.hall.name));
  await owned(judge, ledger, before);
  const made = await actorsNamed(judge, variant.name);
  expect(made).toHaveLength(Math.max(1, had.length));
  await stored(judge, at.hall.uuid, "system.roster.0.uuid").toBe(made.at(-1));
});
