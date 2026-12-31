// @ts-check
/**
 * An imported faction a Judge has changed by hand. Repair makes the library's own the book's again, a member's title and an aim
 * of the Judge's own gone with it; a copy, set up in the world by the book's Adventure or brought out of the compendium,
 * keeps both. A map of the book renamed in the world has the book's name again, and a duplicate of it its own. The repair makes no second faction, and Clear Unused lists the copies as kept. Clear Unused is only read,
 * never pressed, so nothing leaves the world, and every change is put back.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, type: string, fields?: string[]) => Promise<Row[]>} actorRows
 * @property {(why: string) => never} blocked
 * @property {(page: Page, pack: string, name: string, id?: string) => Promise<string>} importEntry
 * @property {(page: Page) => Promise<void>} agreeRepair
 * @property {(page: Page, book: string) => Promise<{ uuid: string, name: string }[]>} ownMapsOf
 * @property {(page: Page, uuid: string) => Promise<string>} copyScene
 * @property {(page: Page) => Promise<Locator>} settingsMenus
 * @property {(book: string) => void} onlyWhenOn
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, stored, wholeOf, actorRows, blocked, settingsMenus, importEntry, agreeRepair, ownMapsOf, copyScene, onlyWhenOn } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @typedef {{ system: { members: { title: string }[], aims: { text: string }[] } }} Faction */
const TYPE = "acks-extras.faction";
const BOOKS = ["ax1", "ax3", "ax5"];
const ID = "flags.acks-extras.cookbook.id";
/** The mark of what a book's Adventure set up in the world. */
const SET_UP = "flags.acks-extras.worldCopy";

/** @type {(page: Page, book: string) => Promise<{ uuid: string, id: string, name: string, pack: string | null, setUp: boolean }[]>} The factions an adventure's import made: the library's, in a compendium, and the copies in the world. */
async function imported(page, book) {
  /** @type {unknown} */
  const rows = await actorRows(page, TYPE, [ID, SET_UP]);
  return /** @type {(Row & { at: Record<string, unknown> })[]} */ (rows).map(({ uuid, name, pack, at }) => ({ uuid, name, pack, id: typeof at[ID] === "string" ? at[ID] : "", setUp: at[SET_UP] === true })).filter(({ id }) => id.startsWith(`${book}.`));
}

/** @type {(page: Page, uuid: string) => Promise<Faction["system"]>} */
async function systemNow(page, uuid) {
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(page, uuid));
  return /** @type {Faction} */ (parsed).system;
}

/** @type {<T extends { uuid: string }>(page: Page, rows: T[]) => Promise<T | null>} The first of them with a member. */
async function peopled(page, rows) {
  for (const row of rows) if ((await systemNow(page, row.uuid)).members.length > 0) return row;
  return null;
}

/** @type {(page: Page, uuid: string) => Promise<{ sheet: Locator, box: Locator }>} The faction's sheet on its Members tab, and the first member's title. */
async function titleField(page, uuid) {
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "members");
  return { sheet, box: sheet.locator('[data-row-field="members.title"]').first() };
}

/** @typedef {{ uuid: string, title: string, held: number, mine: string, aim: string }} Edit a faction's title and count of aims as they were, and the Judge's own */

/** @type {(page: Page, uuid: string, edits: Edit[]) => Promise<Edit>} A Judge's title for the first member and an aim of the Judge's own, noted among `edits` before the first is typed. */
async function change(page, uuid, edits) {
  const was = await systemNow(page, uuid);
  const edit = { uuid, title: was.members[0]?.title ?? "", held: was.aims.length, mine: `Title ${tagOf()}`, aim: `Aim ${tagOf()}` };
  edits.push(edit);
  const { sheet, box } = await titleField(page, uuid);
  await box.fill(edit.mine);
  await box.blur();
  await stored(page, uuid, "system.members.0.title").toBe(edit.mine);
  await tab(sheet, "overview");
  await sheet.locator('[data-action="addAim"]').click();
  const board = page.locator("dialog[open]");
  await board.locator('[name="text"]').fill(edit.aim);
  await board.locator('button[data-action="ok"], button[type="submit"]').first().click();
  await stands(page, edit);
  await shut(sheet);
  return edit;
}

/** @type {(page: Page, edit: Edit, uuid?: string) => Promise<void>} The Judge's title and aim are on the faction. */
async function stands(page, { uuid: own, held, mine, aim }, uuid = own) {
  await stored(page, uuid, "system.members.0.title").toBe(mine);
  await stored(page, uuid, `system.aims.${String(held)}.text`).toBe(aim);
}

/** @type {(page: Page, edit: Edit) => Promise<void>} Take the Judge's title and aim off again, where they stand. */
async function putBack(page, { uuid, title, held, mine }) {
  if ((await systemNow(page, uuid)).members[0]?.title !== mine) return;
  const { sheet, box } = await titleField(page, uuid);
  await box.fill(title);
  await box.blur();
  await stored(page, uuid, "system.members.0.title").toBe(title);
  await tab(sheet, "overview");
  if ((await systemNow(page, uuid)).aims.length > held) {
    await sheet.locator('[data-action="removeAim"]').last().click();
    const sure = page.locator('dialog[open] button[data-action="yes"]');
    if ((await sure.count()) > 0) await sure.click();
  }
  await stored(page, uuid, "system.aims.length").toBe(held);
  await shut(sheet);
}

/** @type {(page: Page, uuid: string, name: string) => Promise<void>} Rename a map in Foundry's own scene window. */
async function renameMap(page, uuid, name) {
  const config = await openSheet(page, uuid);
  await config.locator('[name="name"]').fill(name);
  await config.locator('button[type="submit"]').click();
  await stored(page, uuid, "name").toBe(name);
}

for (const book of BOOKS) {
  test(`${book}: Repair makes a changed faction the book's again, and a copy in the world keeps its changes and stays out of Clear Unused @world-wide @corpus`, { annotation: { type: "replaces", description: "hand: imported factions, edits and Repair" } }, async ({ judge, ledger }) => {
    onlyWhenOn(book);
    test.setTimeout(600_000);
    const before = await imported(judge, book);
    const own = await peopled(judge, before.filter(({ pack }) => pack !== null));
    const world = await peopled(judge, before.filter(({ pack, setUp }) => pack === null && setUp));
    if (!own || !world) blocked(`needs import: the adventure ${book}, its factions in the library and, set up from its Adventure, in the world`);
    const [map] = await ownMapsOf(judge, book);
    if (!map) blocked(`needs import: a map of ${book}, taken out into the world`);
    const { uuid: mapUuid, name: mapName } = /** @type {NonNullable<typeof map>} */ (map);
    const [library, copy] = [/** @type {NonNullable<typeof own>} */ (own), /** @type {NonNullable<typeof world>} */ (world)];
    /** @type {Edit[]} */
    const edits = [];
    try {
      const reset = await change(judge, library.uuid, edits);
      const kept = await change(judge, copy.uuid, edits);
      const dragged = await importEntry(judge, library.pack ?? "", library.name, library.uuid.split(".").at(-1));
      ledger.track(dragged, "Actor");
      await stands(judge, reset, dragged);
      const mine = `Map ${tagOf()}`;
      await renameMap(judge, mapUuid, mine);
      const duplicate = await copyScene(judge, mapUuid);
      ledger.track(duplicate, "Scene");

      const menus = await settingsMenus(judge);
      const manager = await opens(menus.filter({ hasText: label("ACKS-IMPORTER.manager.menuLabel") }));
      await tab(manager, "adventures");
      const repair = manager.locator(`[data-action="adventureRepair"][data-book="${book}"]`);
      if ((await repair.count()) === 0) blocked(`needs import: the book of ${book}, open in this session, so its entries can be repaired`);
      await repair.click();
      await agreeRepair(judge);
      await expect(repair).toBeDisabled();
      await expect(repair).toBeEnabled({ timeout: 420_000 });

      await stored(judge, library.uuid, "system.members.0.title").toBe(reset.title);
      await stored(judge, library.uuid, "system.aims.length").toBe(reset.held);
      expect(JSON.stringify((await systemNow(judge, library.uuid)).aims), "the Judge's aim is gone").not.toContain(reset.aim);
      await stands(judge, kept);
      await stands(judge, reset, dragged);
      await stored(judge, mapUuid, "name").toBe(mapName);
      await stored(judge, duplicate, "name").toBe(`${mine} copy`);
      const after = await imported(judge, book);
      const shelved = after.filter(({ pack }) => pack !== null);
      const uuids = after.map(({ uuid }) => uuid);
      expect(new Set(shelved.map(({ id }) => id)).size, "the library holds no faction twice").toBe(shelved.length);
      expect(uuids, "none is lost").toEqual(expect.arrayContaining([...before.map(({ uuid }) => uuid), dragged]));
      expect(after.filter(({ pack }) => pack === null), "the world gained the copy alone").toHaveLength(before.filter(({ pack }) => pack === null).length + 1);

      // The list of what may be cleared names both copies among what stays.
      await tab(manager, "tools");
      const clear = await opens(manager.locator('[data-action="clearUnused"]'));
      await expect(clear.locator('[data-action="scan"]')).toBeEnabled({ timeout: 120_000 });
      for (const uuid of [copy.uuid, dragged]) {
        await expect(clear.locator(`[data-action="keepRow"][data-uuid="${uuid}"]`), "it is not offered for removal").toHaveCount(0);
        await expect(clear.locator(`[data-action="openRow"][data-uuid="${uuid}"]`), "it is listed as kept").toHaveCount(1);
      }
      await clear.screenshot({ path: test.info().outputPath(`clear-unused-${book}.png`) });
      await clear.locator('[data-action="cancel"]').click();
      await shut(manager);
    } finally {
      for (const edit of edits) await putBack(judge, edit);
    }
  });
}
