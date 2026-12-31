// @ts-check
/**
 * Tables that hang on a window of their own: a market's class rarity table, the troop
 * table of a class's followers on a Judge's seat and on a player's, and the leaders and
 * village tables of the Group generator, which change what it will make. Buckets of the
 * cast and the sacrifice window start where their frame does. Every document is the
 * test's own; the tables are the world's import.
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
 * @property {(why: string) => never} blocked
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(field: Locator, want: string) => Promise<unknown>} pickFrom
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, key: string) => Promise<{ uuid: string, name: string } | null>} rulesTable
 * @property {(page: Page, uuid: string) => Promise<void>} openFollowers
 * @property {(page: Page, uuid: string) => Promise<void>} openSacrificeOf
 * @property {(win: Locator) => Promise<number>} rowInset
 * @property {(at: Locator, name: string) => Promise<void>} picture
 * @property {(page: Page) => Promise<string[]>} actorIds
 * @property {(page: Page, type: string) => Promise<{ uuid: string, name: string }[]>} actorRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(select: Locator) => Promise<string[]>} offers
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, blocked, tagOf, label, openSheet, tab, opens, shut, fillSocket, pickFrom, card, dialog, stored, sidebarTab, playerIds, rulesTable, openFollowers, openSacrificeOf, rowInset, picture, actorIds, actorRows, wholeOf, offers } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** A family with villages and leaders, which both tables of the Group generator speak of. */
const [FAMILY, PEOPLE] = ["Beastman", "Orc"];
const OWNER = 3;
const PLACE = "acks-extras.location";
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const F = (key, data) => label(`ACKS-HENCHMEN.followers.${key}`, data);
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const G = (key, data) => label(`ACKS-MONSTERS.generator.${key}`, data);
/** @type {(whole: string) => string | undefined} Where a made creature's leader figures come from. */
const leaderSourceOf = (whole) => {
  /** @type {unknown} */
  const parsed = JSON.parse(whole);
  const one = /** @type {{ flags?: { "acks-extras"?: { extras?: { derived?: { leader?: { source?: string } } } } } }} */ (parsed);
  return one.flags?.["acks-extras"]?.extras?.derived?.leader?.source;
};
const at = (/** @type {Locator} */ win, /** @type {string} */ key) => win.locator(`[data-bucket="${key}"]`);
const press = (/** @type {Locator} */ socket, /** @type {string} */ action) => socket.locator(`[data-action="${action}"]`);

test("a market's rarity socket names the table in use, opens it, takes another, refuses the wrong one, and the default has nothing to take off @corpus", NEW, async ({ judge, ledger }) => {
  const plain = await ledger.create("RollTable", { name: `Reed plain ${tagOf()}`, formula: "1d6", results: [{ type: "text", description: "Reed", range: [1, 6] }] });
  const town = await ledger.create("Actor", { name: `Reed town ${tagOf()}`, type: PLACE, system: { market: { marketClassOverride: 4 } } });
  const sheet = await openSheet(judge, town.uuid);
  await tab(sheet, "offered");
  await tab(sheet, "classes");
  const socket = at(sheet, "rarityTable");
  if (!(await press(socket, "socketOpen").count())) return blocked("needs import: the class rarity tables");
  await expect(press(socket, "socketClear")).toHaveCount(0);
  const own = await press(socket, "socketOpen").innerText();
  expect(own.trim(), "the default is named in words").not.toMatch(/^[\w-]+(?:\.[\w-]+)+$/u);
  const table = await opens(press(socket, "socketOpen"));
  await expect(table).toContainText(own.trim());
  await expect(table.locator("tbody"), "its classes are read as words").not.toContainText('["');
  await shut(table);

  const list = await opens(press(socket, "socketList"));
  const others = list.locator("li:not(:has(input:checked))");
  if (!(await others.count())) return blocked("needs import: a second class rarity table");
  await others.first().locator('input[type="radio"]').check();
  await list.locator('button[data-action="ok"]').click();
  await expect(press(socket, "socketClear")).toBeVisible();
  const taken = (await press(socket, "socketOpen").innerText()).trim();
  expect(taken).not.toBe(own.trim());
  await fillSocket(socket, plain.uuid);
  await expect(socket, "a table of another kind is refused").toContainText(taken);
  await press(socket, "socketClear").click();
  await expect(press(socket, "socketClear")).toHaveCount(0);
  await expect(socket).toContainText(own.trim());
  return stored(judge, town.uuid, "system.market.classRarityTableId").toBe("default");
});

test("Generate Followers stands on the class's own troop table and rolls on it, and a player is offered that class's tables alone @corpus", NEW, async ({ judge, player, ledger }) => {
  if (!(await rulesTable(judge, "followers.troopTypeTables"))) return blocked("needs import: the followers tables");
  const seat = (await playerIds(judge)).player;
  const lord = await ledger.create("Actor", { name: `Reed lord ${tagOf()}`, type: "character", system: { details: { class: "Fighter", level: 14 } }, ownership: { default: 0, [seat]: OWNER } });
  await ledger.create("Item", { name: "Stronghold: Castle", type: "item" }, { parent: lord.uuid });
  const title = F("title", { name: lord.name });
  await openFollowers(judge, lord.uuid);
  const board = dialog(judge, title);
  const socket = at(board, "troopTable");
  const own = (await press(socket, "socketOpen").innerText()).trim();
  await expect(press(socket, "socketClear")).toBeVisible();
  const all = await opens(press(socket, "socketList"));
  const every = await all.locator('input[type="radio"]').count();
  await shut(all);
  // A class that raises no troops says so and shows no socket; the fighter's own is back with the fighter.
  const picks = board.locator('select[name="classKey"]');
  const started = await picks.inputValue();
  for (const value of await offers(picks)) {
    await picks.selectOption(value);
    await expect(socket.or(board.getByText(F("troopTableNoTroops"))).filter({ visible: true })).toHaveCount(1);
  }
  await picks.selectOption(started);
  await expect(socket).toContainText(own);
  await board.locator('button[data-action="ok"]').click();
  const said = await card(judge, lord.name);
  await expect(said.locator("[data-tooltip-text]").filter({ visible: true }).and(judge.locator(`[data-tooltip-text*="${own}"]`)).first()).toBeVisible();

  await openFollowers(player, lord.uuid);
  const theirs = dialog(player, title);
  await expect(at(theirs, "troopTable")).toContainText(own);
  await expect(press(at(theirs, "troopTable"), "socketClear")).toHaveCount(0);
  const some = await opens(press(at(theirs, "troopTable"), "socketList"));
  expect(await some.locator('input[type="radio"]').count(), "tables a player may pick").toBeLessThan(every);
  await shut(some);
  return shut(theirs);
});

test("the Group generator's leaders and village sockets change what it will make, and the group is made from them @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const directory = await sidebarTab(judge, "actors");
  const win = await opens(directory.getByRole("button", { name: G("open") }));
  const source = win.locator('select[name="source"]');
  const family = (await actorRows(judge, "acks-extras.template")).find(({ name }) => name === FAMILY)?.uuid;
  if (!family) return blocked("needs import: the families of the Monstrous Manual");
  for (const table of ["beastmanLeaders", "beastmanVillage"]) if (!(await rulesTable(judge, `monsters.${table}`))) return blocked("needs import: the leaders and village tables");
  await pickFrom(source, family);
  await win.locator('select[name="variant"]').selectOption({ label: PEOPLE });
  await win.locator('select[name="context"]').selectOption("wilderness");
  await win.locator('select[name="state"]').selectOption("lair");
  await tab(win, "choices");
  const reading = win.locator("aside").filter({ hasText: G("make") }).last();
  await expect(reading.locator('[data-tooltip-text*="wilderness, lair"]'), "This will make reads the lair").toBeVisible();
  await expect(reading.locator("tbody tr").first()).toBeVisible();
  for (const [key, role] of [["leaderSource", "leaders"], ["villageSource", "village"]]) {
    const socket = at(win, key ?? "");
    await expect(socket).toContainText(G(`${role}.drop`));
    const own = await reading.innerText();
    const fill = async () => {
      const list = await opens(press(socket, "socketList"));
      await list.locator('input[type="radio"]').first().check();
      await list.locator('button[data-action="ok"]').click();
      await expect(socket).toContainText(G(`${role}.table`));
      await expect.poll(() => reading.innerText(), { message: `This will make follows ${key}` }).not.toBe(own);
    };
    await fill();
    await press(socket, "socketClear").click();
    await expect.poll(() => reading.innerText(), { message: `This will make is the page's own again without ${key}` }).toBe(own);
    await fill();
  }
  const before = new Set(await actorIds(judge));
  await win.locator('[data-action="generate"]').click();
  await expect(win, "a roll that worked closes the generator").toHaveCount(0, { timeout: 180_000 });
  const fresh = (await actorIds(judge)).filter((uuid) => !before.has(uuid));
  for (const uuid of fresh) await ledger.track(uuid, "Actor");
  const made = await Promise.all(fresh.map((uuid) => wholeOf(judge, uuid)));
  expect(made.length, "the group's documents").toBeGreaterThan(0);
  expect(made.some((one) => leaderSourceOf(one) === "table"), "a leader made with the table's figures").toBe(true);
  return undefined;
});

test("the buckets of the cast and the sacrifice window start at their frame's left edge, filled and empty", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await ledger.create("Actor", { name: `Reed caster ${tag}`, type: "character", system: { spells: { enabled: true } } });
  const spell = await ledger.create("Item", { name: `Reed light ${tag}`, type: "spell", system: { lvl: 1, class: "arcane", memorized: 1, cast: 0 } }, { parent: hero.uuid });
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  const cast = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  await picture(cast, "buckets-cast");
  expect(await rowInset(cast), "pixels a row of the cast window stands in").toBeLessThanOrEqual(12);
  await shut(cast);
  await openSacrificeOf(judge, hero.uuid);
  const altar = dialog(judge, label("ACKS-MAGIC.sacrifice.title", { name: hero.name })).or(judge.locator("form, section, div").filter({ has: judge.getByRole("heading", { name: label("ACKS-MAGIC.sacrifice.title", { name: hero.name }) }) })).last();
  await expect(altar).toBeVisible();
  await picture(altar, "buckets-sacrifice");
  expect(await rowInset(altar), "pixels a row of the sacrifice window stands in").toBeLessThanOrEqual(12);
});
