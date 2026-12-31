// @ts-check
/**
 * The lines of a place's roster on every seat. One creature dropped twice holds two
 * lines, each with its own count, note and hit points; a count is typed, or rolled
 * on the die, whose right click changes the dice first; a line marked as a lair
 * uses the in-lair number; two lines go on the map and come back. A lair not yet
 * rolled shows a line with a die, and a roll or the party's arrival writes one
 * hidden line, once. Every document is the test's own but one imported variant.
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
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(field: Locator, want: string) => Promise<unknown>} pickFrom
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(wandering: string, lair: string, more?: object) => object} numbersMet
 * @property {(of: string, group?: string) => object} lairOfMonster
 * @property {(uuid: string) => object} mapOfPlace
 * @property {(page: Page) => Promise<{ id: string, name: string }>} importedVariant
 * @property {(page: Page, name: string) => Promise<string[]>} actorsNamed
 * @property {(page: Page, uuid: string) => Promise<{ uuid: string, name: string, hidden: boolean, x: number, y: number, actor: string, type: string }[]>} tokensOn
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, pickFrom, opens, sidebarTab, card, cardsHolding, stored, playerIds, viewScene, numbersMet, lairOfMonster, mapOfPlace, importedVariant, actorsNamed, tokensOn } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [OBSERVER, OWNER] = [2, 3];
const PLACE = "acks-extras.location";
const ROSTER = "system.roster";
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.line.${key}`, data);

/** A place's sheet on its Who is here tab. */
async function people(/** @type {Page} */ page, /** @type {Made} */ place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "people");
  return sheet;
}
const lines = (/** @type {Locator} */ sheet) => sheet.locator("tr[data-occupant-uuid]");

/** A hound met 2 at a time abroad and 5 in its lair: dice with one face each, so a count says which was read. */
const hound = (/** @type {Ledger} */ ledger, /** @type {string} */ name, more = {}) => ledger.create("Actor", { name, type: "monster", ownership: { default: OBSERVER }, flags: numbersMet("2d1", "5d1", more) });

test("one creature dropped twice holds two lines of its own, and taking one off leaves the other", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const beast = await hound(ledger, `Reed hound ${tag}`);
  const place = await ledger.create("Actor", { name: `Reed kennel ${tag}`, type: PLACE });
  const sheet = await people(judge, place);
  const entry = (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${beast.id}"]`);
  await entry.dragTo(sheet);
  await expect(lines(sheet)).toHaveCount(1);
  await entry.dragTo(sheet);
  await expect(lines(sheet)).toHaveCount(2);

  // Each line is written alone: a typed count on the first, everything the pencil holds on the second.
  const [first, second] = [lines(sheet).first(), lines(sheet).last()];
  await first.locator('[data-field="occupantCount"]').fill("7");
  await first.locator('[data-field="occupantCount"]').press("Tab");
  await stored(judge, place.uuid, `${ROSTER}.0.quantity`).toBe(7);
  const board = await opens(second.locator('[data-action="editOccupant"]'));
  await board.locator('[name="quantity"]').fill("3");
  await board.locator('[name="formula"]').fill("4d1");
  await board.locator('[name="hp"]').fill("6, 5, 4");
  await board.locator('[name="notes"]').fill("Asleep by the door");
  await board.locator('button[data-action="once"]').click();
  await expect(second).toContainText("Asleep by the door");
  await expect(second).toContainText("6, 5, 4");
  await stored(judge, place.uuid, `${ROSTER}.1.formula`).toBe("4d1");
  await stored(judge, place.uuid, `${ROSTER}.1.quantity`).toBe(3);
  await stored(judge, place.uuid, `${ROSTER}.0.notes`).toBe("");
  await stored(judge, place.uuid, `${ROSTER}.0.quantity`).toBe(7);

  await first.locator('[data-action="removeOccupant"]').click();
  await expect(lines(sheet)).toHaveCount(1);
  await expect(lines(sheet)).toContainText("Asleep by the door");
  await stored(judge, place.uuid, `${ROSTER}.0.quantity`).toBe(3);
});

test("the die writes the count with a card for the Judge alone, its right click rolls other dice once or keeps them, and a lair uses the in-lair number", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const beast = await hound(ledger, `Reed hound ${tag}`);
  const place = await ledger.create("Actor", { name: `Reed kennel ${tag}`, type: PLACE, ownership: { default: OBSERVER }, system: { roster: [{ uuid: beast.uuid, name: beast.name, quantity: 1 }] } });
  const sheet = await people(judge, place);
  const line = lines(sheet).first();
  const die = line.locator('[data-action="rollOccupant"]');
  const count = async (/** @type {number} */ n) => {
    await stored(judge, place.uuid, `${ROSTER}.0.quantity`).toBe(n);
    await expect(line.locator('[data-field="occupantCount"]')).toHaveValue(String(n));
  };
  await die.click();
  await count(2);
  await expect(await card(judge, place.name)).toContainText(beast.name);
  await expect(await card(judge, place.name)).toContainText(L("cardTitle"));
  await expect(await card(player, place.name)).toHaveCount(0);

  const once = await opens(die, "right");
  await expect(once.locator('[name="formula"]')).toHaveValue("2d1");
  await once.locator('[name="formula"]').fill("9d1");
  await once.locator('button[data-action="once"]').click();
  await count(9);
  await stored(judge, place.uuid, `${ROSTER}.0.formula`).toBe("");

  const cards = await cardsHolding(judge, place.name);
  const kept = await opens(die, "right");
  await kept.locator('[name="formula"]').fill("6d1");
  await kept.locator('button[data-action="save"]').click();
  await stored(judge, place.uuid, `${ROSTER}.0.formula`).toBe("6d1");
  expect(await cardsHolding(judge, place.name), "a save rolls nothing").toBe(cards);
  await die.click();
  await count(6);

  // With no dice of its own the line reads the creature's: the in-lair number once the line is a lair.
  const back = await opens(die, "right");
  await back.locator('[name="formula"]').fill("");
  await back.locator('button[data-action="save"]').click();
  await stored(judge, place.uuid, `${ROSTER}.0.formula`).toBe("");
  await line.locator('[data-action="toggleOccupantLair"]').click();
  await stored(judge, place.uuid, `${ROSTER}.0.lair`).toBe(true);
  await expect(line).toContainText(L("lair"));
  await die.click();
  await count(5);
});

test("a player who owns the place edits its lines and is offered no hide button, and an observer edits nothing", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { player: seat } = await playerIds(judge);
  const beast = await hound(ledger, `Reed hound ${tag}`);
  const roster = [{ uuid: beast.uuid, name: beast.name, quantity: 2 }];
  const owned = await ledger.create("Actor", { name: `Moss house ${tag}`, type: PLACE, ownership: { default: 0, [seat]: OWNER }, system: { roster } });
  const seen = await ledger.create("Actor", { name: `Sedge house ${tag}`, type: PLACE, ownership: { default: OBSERVER }, system: { roster } });
  const mine = lines(await people(player, owned)).first();
  await expect(mine.locator('[data-action="editOccupant"]')).toBeVisible();
  await expect(mine.locator('[data-action="toggleOccupantHidden"]')).toHaveCount(0);
  await mine.locator('[data-field="occupantCount"]').fill("4");
  await mine.locator('[data-field="occupantCount"]').press("Tab");
  await stored(judge, owned.uuid, `${ROSTER}.0.quantity`).toBe(4);

  const theirs = lines(await people(player, seen)).first();
  await expect(theirs).toContainText(beast.name);
  await expect(theirs.locator("button")).toHaveCount(0);
  await expect(theirs.locator('[data-field="occupantCount"]')).toBeDisabled();
});

test("two lines of one creature go on the map, each with its own number, and come back", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const beast = await hound(ledger, `Reed hound ${tag}`);
  const scene = await ledger.create("Scene", { name: `Reed yard ${tag}`, width: 1500, height: 1500 });
  const place = await ledger.create("Actor", { name: `Reed kennel ${tag}`, type: PLACE, system: { roster: [2, 1].map((quantity) => ({ uuid: beast.uuid, name: beast.name, quantity })) } });
  await viewScene(judge, scene.id);
  const sheet = await people(judge, place);
  const win = await opens(sheet.locator('[data-action="openOccupants"]'));
  const rows = win.locator("tr[data-key]");
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('[data-field="count"]')).toHaveValue("2");
  await expect(rows.last().locator('[data-field="count"]')).toHaveValue("1");
  await win.locator('select[data-field="anchor"]').selectOption("view");
  for (const row of await rows.all()) await row.locator('[data-field="tick"]').check();
  await win.locator('[data-action="placeOut"]').click();
  await expect.poll(async () => (await tokensOn(judge, scene.uuid)).length).toBe(3);
  await sheet.locator('[data-action="recallOccupants"]').click();
  await expect.poll(async () => (await tokensOn(judge, scene.uuid)).length).toBe(0);
  // Lines put on a map become one group's stacks, and that group's own line stands where theirs were.
  const group = (await actorsNamed(judge, place.name)).find((uuid) => uuid !== place.uuid) ?? "";
  await ledger.track(group, "Actor");
  await stored(judge, place.uuid, ROSTER).toHaveLength(1);
  await stored(judge, place.uuid, `${ROSTER}.0.uuid`).toBe(group);
  await stored(judge, place.uuid, `${ROSTER}.0.quantity`).toBe(3);
  await stored(judge, group, "system.stacks").toHaveLength(2);
  await stored(judge, group, "system.stacks.0.size.current").toBe(2);
  await stored(judge, group, "system.stacks.1.size.current").toBe(1);
});

test("creatures put out from a pin that stands beside its room come out in the room", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const beast = await hound(ledger, `Reed hound ${tag}`);
  const scene = await ledger.create("Scene", { name: `Reed cellar ${tag}`, width: 1500, height: 1500 });
  const place = await ledger.create("Actor", { name: `Reed vault ${tag}`, type: PLACE, system: { roster: [{ uuid: beast.uuid, name: beast.name, quantity: 3 }] } });
  const [left, top, side] = [800, 800, 400];
  const area = await ledger.create("Region", { name: place.name, shapes: [{ type: "rectangle", x: left, y: top, width: side, height: side, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const config = await openSheet(judge, area.uuid);
  await pickFrom(config.locator("select").filter({ has: judge.locator(`option[value="${place.uuid}"]`) }), place.uuid);
  await stored(judge, place.uuid, "system.regionUuid").toBe(area.uuid);
  await shut(config);
  await ledger.create("Token", { name: place.name, actorId: place.id, x: 600, y: 600 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  const win = await opens((await people(judge, place)).locator('[data-action="openOccupants"]'));
  await win.locator('[data-field="tick"]').first().check();
  await win.locator('[data-action="placeOut"]').click();
  // Each is named for its creature, with a number of its own.
  const out = async () => (await tokensOn(judge, scene.uuid)).filter(({ name }) => name.startsWith(`${beast.name} #`));
  await expect.poll(async () => (await out()).length).toBe(3);
  expect((await out()).filter(({ x, y }) => x < left || y < top || x >= left + side || y >= top + side)).toEqual([]);
  const group = (await actorsNamed(judge, place.name)).find((uuid) => uuid !== place.uuid) ?? "";
  await ledger.track(group, "Actor");
});

test("a lair not yet rolled says so, writes one hidden line on its die or when the party comes to its map, and rolls again only once that line is off", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const of = `reed.hound-${tag}`;
  const beast = await hound(ledger, `Reed hound ${tag}`, { cookbook: { id: of } });
  const lair = (/** @type {string} */ name) => ledger.create("Actor", { name: `${name} ${tag}`, type: PLACE, ownership: { default: OBSERVER }, flags: lairOfMonster(of) });
  const den = await lair("Reed den");
  const sheet = await people(judge, den);
  const waiting = sheet.locator("[data-lair-line]");
  await expect(waiting).toContainText(beast.name);
  await expect(waiting).toContainText(L("notRolled"));
  // A player is told of no lair that waits.
  await expect((await people(player, den)).locator("[data-lair-line]")).toHaveCount(0);
  await waiting.locator('[data-action="rollLair"]').click();
  await expect(waiting).toHaveCount(0);
  await stored(judge, den.uuid, ROSTER).toHaveLength(1);
  await stored(judge, den.uuid, `${ROSTER}.0.quantity`).toBe(5);
  await stored(judge, den.uuid, `${ROSTER}.0.hidden`).toBe(true);
  await stored(judge, den.uuid, `${ROSTER}.0.lair`).toBe(true);
  await expect(await card(judge, den.name)).toContainText(beast.name);
  await expect(await card(player, den.name)).toHaveCount(0);
  await expect(lines(await people(player, den))).toHaveCount(0);
  await lines(sheet).first().locator('[data-action="removeOccupant"]').click();
  await expect(waiting).toBeVisible();
  await waiting.locator('[data-action="rollLair"]').click();
  await stored(judge, den.uuid, ROSTER).toHaveLength(1);

  // The party's token set on the lair's own map rolls it, and a second arrival adds nobody.
  const hollow = await lair("Reed hollow");
  const scene = await ledger.create("Scene", { name: hollow.name, width: 1000, height: 1000, flags: mapOfPlace(hollow.uuid) });
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: "acks-extras.party" });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 400, y: 400 }, { parent: scene.uuid });
  await stored(judge, hollow.uuid, ROSTER).toHaveLength(1);
  await stored(judge, hollow.uuid, `${ROSTER}.0.hidden`).toBe(true);
  const other = await ledger.create("Actor", { name: `Sedge party ${tag}`, type: "acks-extras.party" });
  await ledger.create("Token", { name: other.name, actorId: other.id, x: 700, y: 400 }, { parent: scene.uuid });
  await expect((await people(judge, hollow)).locator("[data-lair-line]")).toHaveCount(0);
  await stored(judge, hollow.uuid, ROSTER).toHaveLength(1);
});

test("a lair an earlier release rolled, its group on the roster, counts as rolled", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const of = `reed.hound-${tag}`;
  await hound(ledger, `Reed hound ${tag}`, { cookbook: { id: of } });
  const group = await ledger.create("Actor", { name: `Reed pack ${tag}`, type: "acks-extras.group" });
  const den = await ledger.create("Actor", { name: `Reed den ${tag}`, type: PLACE, flags: lairOfMonster(of, group.uuid), system: { roster: [{ uuid: group.uuid, name: group.name, kind: "group", quantity: 1 }] } });
  const sheet = await people(judge, den);
  await expect(lines(sheet)).toHaveCount(1);
  await expect(lines(sheet)).toContainText(group.name);
  await expect(lines(sheet)).toContainText(L("lair"));
  await expect(sheet.locator("[data-lair-line]")).toHaveCount(0);
});

test("a lair of a template's variant makes the variant's actor once and writes its line under that name @corpus", NEW, async ({ judge, ledger }) => {
  const variant = await importedVariant(judge);
  const before = await actorsNamed(judge, variant.name);
  const den = await ledger.create("Actor", { name: `Reed den ${tagOf()}`, type: PLACE, flags: lairOfMonster(variant.id) });
  const sheet = await people(judge, den);
  await expect(sheet.locator("[data-lair-line]")).toContainText(variant.name);
  expect(await actorsNamed(judge, variant.name), "no actor before the roll").toEqual(before);
  await sheet.locator('[data-action="rollLair"]').click();
  await expect(lines(sheet)).toHaveCount(1);
  await expect(lines(sheet)).toContainText(variant.name);
  await stored(judge, den.uuid, `${ROSTER}.0.hidden`).toBe(true);
  const made = (await actorsNamed(judge, variant.name)).filter((uuid) => !before.includes(uuid));
  for (const uuid of made) await ledger.track(uuid, "Actor");
  expect(made.length, "one actor made, or the world's own used").toBe(before.length ? 0 : 1);
});
