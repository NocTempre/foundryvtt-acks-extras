// @ts-check
/**
 * The Build tab of a custom spell: what Write does to the spell's own rows, its
 * board, and a row typed by hand. The pieces are the test's own, so no book is
 * needed and no figure of one stands here.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ judge: Page, ledger: { create: (kind: string, data: object) => Promise<Doc>, track: (uuid: string, kind: string) => void } }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void> }} Asked */
/** @typedef {{ key: string, type: string, roll?: string, conditions?: string[], origin?: string }} Row */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {() => string} tagOf
 */
const { expect, reach } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, fillSocket, tab, shut, stored, sidebarTab, tagOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART } = fixtures.casts;

const PIECE = "acks-extras.spellPiece";
const FLAG = "flags.acks-extras.spell";
/** @type {(text: string) => { flags: { "acks-extras": { spell: { effects?: Row[], save?: { effect?: string } } } } }} */
const parseSpell = JSON.parse;

const spellOf = async (/** @type {Page} */ judge, /** @type {Doc} */ spell) => parseSpell(await wholeOf(judge, spell.uuid)).flags["acks-extras"].spell;
const rowsOf = async (/** @type {Page} */ judge, /** @type {Doc} */ spell) => (await spellOf(judge, spell)).effects ?? [];
const once = async (/** @type {Locator} */ board) => {
  await board.locator('[data-action="once"]').click();
  await expect(board).toHaveCount(0);
};
const bucket = (/** @type {Locator} */ sheet, /** @type {string} */ part) => sheet.locator(`[data-bucket="${part}"]`);
/** Put a wound in the Effects and answer the window that asks for the harm it leaves open. */
async function fillHurt(/** @type {Locator} */ sheet, /** @type {Doc} */ hurt, /** @type {Doc} */ spell) {
  await fillSocket(bucket(sheet, "effect"), hurt.uuid);
  const harm = sheet.page().locator('select[name="system.kind"]');
  await harm.selectOption("fire");
  await sheet.page().locator('[data-action="once"]').click();
  await expect(harm).toHaveCount(0);
  await stored(sheet.page(), spell.uuid, `${FLAG}.build.rows.0.kind`).toBe("fire");
}
const write = (/** @type {Locator} */ sheet) => sheet.locator('[data-action="buildWrite"]');

/** Three pieces of the test's own and a spell, open on its Build tab as a blast. */
async function bench(/** @type {Page} */ judge, /** @type {Seats["ledger"]} */ ledger) {
  const tag = tagOf();
  const piece = (/** @type {string} */ name, /** @type {object} */ system) => ledger.create("Item", { name: `${name} ${tag}`, type: PIECE, system: { types: ["blast"], ...system } });
  const hurt = await piece("Hurt", { part: "effect", figure: 3, piece: "damageLevel", numbers: "1d4" });
  const blind = await piece("Blind", { part: "effect", figure: 2, piece: "conditionHeld", kind: "blinded" });
  const two = await piece("Two creatures", { part: "target", figure: 2, times: true, piece: "creatures", numbers: "2" });
  const spell = await ledger.create("Item", { name: `Own spell ${tag}`, type: "spell", system: { lvl: 1 } });
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  await sheet.locator('[data-action="buildType"][data-key="blast"]').click();
  await stored(judge, spell.uuid, `${FLAG}.build.school`).toBe("blast");
  return { tag, hurt, blind, two, spell, sheet };
}

test("Write lists its rows on Mechanics, an edited row stays, and a row taken off goes", { annotation: { type: "replaces", description: "hand check: blast: rows and sum, an edited row stays, a row taken off goes" } }, async ({ judge, ledger }) => {
  const { hurt, blind, two, spell, sheet } = await bench(judge, ledger);
  await fillHurt(sheet, hurt, spell);
  await fillSocket(bucket(sheet, "effect"), blind.uuid);
  await fillSocket(bucket(sheet, "target"), two.uuid);
  await expect(sheet.locator(PART.points), "three and two, for two creatures").toContainText(label("ACKS-MAGIC.build.pointsTotal", { points: 10 }).trim());
  const chat = await sidebarTab(judge, "chat");
  const cards = chat.locator("[data-message-id]").filter({ hasText: label("ACKS-MAGIC.build.writtenTitle") }).filter({ hasText: spell.name });
  await write(sheet).click();
  await expect(cards).toHaveCount(1);
  await stored(judge, spell.uuid, `${FLAG}.target.count.flat`).toBe(2);
  const first = await rowsOf(judge, spell);
  expect(first.map(({ type }) => type)).toEqual(["damage", "conditionGrant"]);
  expect(first[0]?.roll).toBe("1d4");
  expect(first[1]?.conditions).toEqual(["blinded"]);

  await tab(sheet, "mechanics");
  await expect(sheet.locator('[data-action="effectEdit"]')).toHaveCount(2);
  const editor = await opens(sheet.locator('[data-action="effectEdit"][data-index="0"]'));
  await (await reach(editor, 'input[name="roll"]')).fill("1d3");
  await editor.locator('input[name="roll"]').blur();
  await stored(judge, spell.uuid, `${FLAG}.effects.0.roll`).toBe("1d3");
  await shut(editor);

  await tab(sheet, "build");
  await write(sheet).click();
  await expect(cards).toHaveCount(2);
  const again = await rowsOf(judge, spell);
  expect(again, "the edited row stands in place of the build's").toHaveLength(2);
  expect(again.find(({ type }) => type === "damage")?.roll).toBe("1d3");

  await bucket(sheet, "effect").locator('[data-action="socketClear"]').last().click();
  await expect(bucket(sheet, "effect").locator('[data-action="buildEdit"]')).toHaveCount(1);
  await write(sheet).click();
  await expect(cards).toHaveCount(3);
  expect((await rowsOf(judge, spell)).map(({ type }) => type), "the row taken off is gone").toEqual(["damage"]);
});

test("a right click on Write opens its board, a part left unticked stands, and a spell with rows of its own is asked about", { annotation: { type: "replaces", description: "hand check: blast: right click on Write opens the board; the spell other rows" } }, async ({ judge, ledger }) => {
  const { hurt, two, spell, sheet } = await bench(judge, ledger);
  await fillHurt(sheet, hurt, spell);
  await fillSocket(bucket(sheet, "target"), two.uuid);
  const board = await opens(write(sheet), "right");
  await expect(board.locator('input[name="clear"]'), "it has no other rows").toHaveCount(0);
  await board.locator('input[name="target"]').uncheck();
  const before = parseSpell(await wholeOf(judge, spell.uuid)).flags["acks-extras"].spell;
  await once(board);
  await expect.poll(async () => (await rowsOf(judge, spell)).length).toBe(1);
  const after = await spellOf(judge, spell);
  expect(/** @type {{target?: unknown}} */ (after).target, "the unticked target stands").toEqual(/** @type {{target?: unknown}} */ (before).target);

  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  await (await reach(editor, 'select[name="type"]')).selectOption("transform");
  await expect.poll(async () => (await rowsOf(judge, spell)).length).toBe(2);
  await shut(editor);
  await tab(sheet, "build");
  const asked = await opens(write(sheet));
  const clear = asked.locator('input[name="clear"]');
  await expect(clear, "its own rows stay unless told").not.toBeChecked();
  await once(asked);
  expect((await rowsOf(judge, spell)).map(({ type }) => type).toSorted((a, b) => a.localeCompare(b))).toEqual(["damage", "transform"]);
  const last = await opens(write(sheet));
  await last.locator('input[name="clear"]').check();
  await once(last);
  await expect.poll(async () => (await rowsOf(judge, spell)).map(({ type }) => type)).toEqual(["damage"]);
});

test("a row typed by hand writes what a piece of the library writes", { annotation: { type: "replaces", description: "hand check: blast: a typed row works as a chart row" } }, async ({ judge, ledger }) => {
  const { tag, hurt, spell, sheet } = await bench(judge, ledger);
  await fillHurt(sheet, hurt, spell);
  const board = await opens(bucket(sheet, "effect").locator('[data-action="socketMake"]'));
  await board.locator('input[name="label"]').fill(`Typed ${tag}`);
  await board.locator('input[name="figure"]').fill("3");
  await board.locator('select[name="system.piece"]').selectOption("damageLevel");
  await board.locator('select[name="system.kind"]').selectOption("fire");
  await board.locator('input[name="numbers.0"]').fill("1d4");
  await once(board);
  await expect(bucket(sheet, "effect").locator('[data-action="buildEdit"]')).toHaveCount(2);
  for (const made of await indexRows(judge, PIECE)) if (made.name === `Typed ${tag}`) ledger.track(made.uuid, "Item");
  await write(sheet).click();
  await expect.poll(async () => (await rowsOf(judge, spell)).length).toBe(2);
  const [chart, typed] = (await rowsOf(judge, spell)).map(({ key: _key, ...row }) => row);
  expect(typed).toEqual(chart);
});
