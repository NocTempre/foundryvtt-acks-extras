// @ts-check
/**
 * An imported faction a Judge has changed by hand: a member's title and an aim of the Judge's own stand after the
 * adventure is repaired, the repair makes no second faction, and Clear Unused lists the faction as kept. Clear Unused is only read,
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
 * @property {(page: Page) => Promise<Locator>} settingsMenus
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, stored, wholeOf, actorRows, blocked, settingsMenus } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @typedef {{ system: { members: { title: string }[], aims: { text: string }[] } }} Faction */
const TYPE = "acks-extras.faction";
const BOOKS = ["ax1", "ax3", "ax5"];
const ID = "flags.acks-extras.cookbook.id";

/** @type {(page: Page) => Promise<{ uuid: string, id: string }[]>} The factions an adventure's import made. */
async function imported(page) {
  /** @type {unknown} */
  const rows = await actorRows(page, TYPE, [ID]);
  return /** @type {(Row & { at: Record<string, string | null> })[]} */ (rows).filter(({ pack }) => pack === null).map(({ uuid, at }) => ({ uuid, id: at[ID] ?? "" }));
}

/** @type {(page: Page, uuid: string) => Promise<Faction["system"]>} */
async function systemNow(page, uuid) {
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(page, uuid));
  return /** @type {Faction} */ (parsed).system;
}

for (const book of BOOKS) {
  test(`${book}: a Judge's own changes to a faction stand after Repair and keep it from Clear Unused @world-wide @corpus`, { annotation: { type: "replaces", description: "hand: imported factions, edits kept" } }, async ({ judge }) => {
    test.setTimeout(600_000);
    const own = (await imported(judge)).filter(({ id }) => id.startsWith(`${book}.`));
    /** @type {{ uuid: string, title: string } | null} */
    let picked = null;
    for (const { uuid } of own) {
      const { members } = await systemNow(judge, uuid);
      if (picked === null && members.length > 0) picked = { uuid, title: members[0]?.title ?? "" };
    }
    if (!picked) blocked(`needs import: the adventure ${book}, with its factions`);
    const { uuid, title } = picked ?? { uuid: "", title: "" };
    const [mine, aim] = [`Title ${tagOf()}`, `Aim ${tagOf()}`];
    const field = async () => {
      const sheet = await openSheet(judge, uuid);
      await tab(sheet, "members");
      return { sheet, box: sheet.locator('[data-row-field="members.title"]').first() };
    };
    const { sheet, box } = await field();
    await box.fill(mine);
    await box.blur();
    await stored(judge, uuid, "system.members.0.title").toBe(mine);
    await tab(sheet, "overview");
    const held = (await systemNow(judge, uuid)).aims.length;
    await sheet.locator('[data-action="addAim"]').click();
    const board = judge.locator("dialog[open]");
    await board.locator('[name="text"]').fill(aim);
    await board.locator('button[data-action="ok"], button[type="submit"]').first().click();
    await stored(judge, uuid, `system.aims.${String(held)}.text`).toBe(aim);
    await shut(sheet);

    try {
      const menus = await settingsMenus(judge);
      const manager = await opens(menus.filter({ hasText: label("ACKS-IMPORTER.manager.menuLabel") }));
      await tab(manager, "adventures");
      const repair = manager.locator(`[data-action="adventureRepair"][data-book="${book}"]`);
      if ((await repair.count()) === 0) blocked(`needs import: the book of ${book}, open in this session, so its entries can be repaired`);
      await repair.click();
      await expect(repair).toBeDisabled();
      await expect(repair).toBeEnabled({ timeout: 420_000 });
      await stored(judge, uuid, "system.members.0.title").toBe(mine);
      await stored(judge, uuid, `system.aims.${String(held)}.text`).toBe(aim);
      const after = (await imported(judge)).filter(({ id }) => id.startsWith(`${book}.`)).map(({ id }) => id);
      expect(after, "no faction is doubled or lost").toHaveLength(own.length);
      expect(new Set(after)).toEqual(new Set(own.map(({ id }) => id)));

      // The list of what may be cleared names it among what stays, with its reason.
      await tab(manager, "tools");
      const clear = await opens(manager.locator('[data-action="clearUnused"]'));
      const subject = clear.locator(`[data-action="openRow"][data-uuid="${uuid}"]`);
      await expect(clear.locator('[data-action="scan"]')).toBeEnabled({ timeout: 120_000 });
      await expect(clear.locator(`[data-action="keepRow"][data-uuid="${uuid}"]`), "it is not offered for removal").toHaveCount(0);
      await expect(subject, "it is listed as kept").toHaveCount(1);
      await clear.screenshot({ path: test.info().outputPath(`clear-unused-${book}.png`) });
      await clear.locator('[data-action="cancel"]').click();
      await shut(manager);
    } finally {
      const back = await field();
      await back.box.fill(title);
      await back.box.blur();
      await stored(judge, uuid, "system.members.0.title").toBe(title);
      await tab(back.sheet, "overview");
      await back.sheet.locator('[data-action="removeAim"]').last().click();
      const sure = judge.locator('dialog[open] button[data-action="yes"]');
      if ((await sure.count()) > 0) await sure.click();
      await stored(judge, uuid, "system.aims.length").toBe(held);
      await shut(back.sheet);
    }
  });
}
