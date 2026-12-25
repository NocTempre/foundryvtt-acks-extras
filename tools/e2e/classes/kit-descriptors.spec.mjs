// @ts-check
/**
 * A class kit's gear is the library's own item with the kit's printed wording inside it as a variation, in title case and without the item's own name:
 * from the build of its starting template, through the Scores Generator, to the inventory row, an equip and a put-away, the attack's dialog
 * and card, and a name of the player's own. A thing bundled in twenties arrives as twenty pieces. Every name is the test's own and carries its tag.
 */
// owner-asked: "Live walks are approved"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ toEqual: (want: unknown) => Promise<void>, toMatch: (like: RegExp) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(page: Page, uuid: string, rows: object[]) => Promise<void>} printTemplates
 * @property {() => string} tagOf
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string, name: string) => Promise<number>} units
 * @property {(page: Page, tag: string) => Promise<{ uuid: string, kind: string }[]>} tagged
 * @property {(page: Page, type: string, fields: string[]) => Promise<{ name: string, at: Record<string, unknown> }[]>} indexRows
 */
const { test, expect, pickFrom, editing } = fixtures;
const { live, printTemplates, tagOf, rig, card, openSheet, opens, shut, tab, stored, units, tagged, indexRows } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const SCOPE = "acks-extras";
const VARIATION = `${SCOPE}.variation`;
const PIECES = 20;

/** @type {(want: Record<string, unknown>) => unknown} A stored row that holds at least `want`. */
const having = (want) => expect.objectContaining(want);
/** @type {(name: string, quantity: number, id?: string) => unknown} A goods row as stored: its name, its count and, where it is the handled one, its id. */
const goods = (name, quantity, id) => having({ name, system: having({ quantity }), ...(id ? { _id: id } : {}) });
/** @type {(name: string, holder: string) => unknown} A wording as stored, inside the row `holder`. */
const wording = (name, holder) => having({ name, type: VARIATION, flags: having({ [SCOPE]: having({ containedIn: holder }) }) });

test("a kit's worded gear arrives as the library item with its wording inside, counted as printed, and an attack names both", { annotation: { type: "replaces", description: "classes-kit-descriptors" } }, async ({ judge, ledger }) => {
  // Opens with a capital, so the title case a wording takes leaves the tag as it is.
  const tag = `K${tagOf()}`;
  const [blade, quiver, printed, worded] = [`Kit blade ${tag}`, `Kit quiver ${tag}, ${PIECES} arrows`, `Old Notched ${tag}q Kit Blade ${tag}`, `Old Notched ${tag}q`];
  const keep = async () => {
    for (const { uuid, kind } of await tagged(judge, tag)) await ledger.track(uuid, kind);
  };
  const edge = await ledger.create("Item", { name: blade, type: "weapon", system: { damage: { base: { formula: "1d6" } } } });
  const shafts = await ledger.create("Item", { name: quiver, type: "item" });
  const cls = await ledger.create("Item", {
    name: `Kit class ${tag}`, type: "acks-extras.class",
    system: {
      key: `kit${tag}`, hitDie: "1d6", levels: [{ level: 1, xp: 0, title: "", hd: "1d6" }],
    },
  });

  const items = [{ ref: `uuid:${edge.uuid}`, name: printed.toLowerCase().replaceAll(tag.toLowerCase(), tag), qty: 2 }, { ref: `uuid:${shafts.uuid}`, name: quiver, qty: PIECES }];

  // The build: the whole wording is a variation in the library, and no second weapon is made.
  const sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "templates");
  try {
    await printTemplates(judge, cls.uuid, [{ rollMin: 1, rollMax: 18, name: `Kit ${tag}`, items }]);
    await stored(judge, cls.uuid, "system.templateTable").toMatch(/^RollTable\./u);
    await expect(sheet.locator('[data-action="templateOpen"]')).toHaveText(`Kit ${tag}`);
  } finally {
    await keep();
  }
  /** @type {(type: string) => Promise<unknown[]>} The test's own items of a type, each with its key. */
  const made = async (type) => (await indexRows(judge, type, ["system.key"])).filter((r) => r.name.endsWith(tag)).map((r) => [r.name, r.at["system.key"]]);
  expect(await made(VARIATION)).toEqual([[printed, "descriptor.printed"]]);
  expect(await made("weapon")).toEqual([[blade, null]]);
  await shut(sheet);

  // The Scores Generator hands the kit over.
  const actor = await ledger.create("Actor", { name: `Kit holder ${tag}`, type: "character" });
  const person = await openSheet(judge, actor.uuid);
  await tab(person, "stats");
  await editing(person);
  const page = await opens(person.locator('[data-action="generateScores"]:visible').first());
  await rig(judge, 0.5);
  /** @type {(button: Locator, field: string) => Promise<void>} Press a die and wait for what it wrote. */
  const roll = async (button, field) => {
    await button.click();
    await expect(page.locator(`input[name="scores.${field}"]`)).not.toHaveValue("");
  };
  for (const key of ["str", "int", "wis", "dex", "con", "cha"]) await roll(page.locator(`[data-action="rollScore"][data-score="${key}"]:enabled`).first(), key);
  await roll(page.locator('[data-action="rollTemplate"]'), "template");
  await pickFrom(page.locator('select[name="acks-class"]'), cls.uuid);
  await expect(page.locator('select[name="acks-template"]')).toHaveValue("1");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveCount(0);
  // The blade starts drawn, one of the two in the hand.
  await expect.poll(() => units(judge, actor.uuid, blade)).toBe(2);
  await stored(judge, actor.uuid, "items").toEqual(expect.arrayContaining([having({ name: blade, system: having({ quantity: 1, equipped: true }) }), goods(quiver, PIECES)]));
  await keep();

  // The inventory row shows both, and the stack keeps its wording through an equip and a put-away.
  await tab(person, "equipment");
  const id = await person.locator("[data-item-id]").filter({ hasText: worded }).first().getAttribute("data-item-id") ?? "";
  const row = person.locator(`[data-item-id="${id}"]`).first();
  await expect(row).toContainText(blade);
  /** @type {(...want: unknown[]) => Promise<void>} The character's rows as stored hold `want`, and two of the weapon in all. */
  const holds = async (...want) => {
    await stored(judge, actor.uuid, "items").toEqual(expect.arrayContaining(want));
    expect(await units(judge, actor.uuid, blade)).toBe(2);
  };
  const equip = row.locator('[data-action="toggleEquip"]').first();
  const stack = [goods(blade, 2, id), wording(worded, id)];
  const parted = [goods(blade, 1, id), wording(worded, id), having({ name: blade, _id: expect.not.stringMatching(id), system: having({ quantity: 1 }) }), having({ name: worded, flags: having({ [SCOPE]: having({ containedIn: expect.not.stringMatching(id) }) }) })];
  await holds(...parted);
  for (const want of [stack, parted]) {
    await equip.click();
    await holds(...want);
  }

  // The attack: its dialog and the one card more that it posts name the item with its wording.
  const full = `${worded} ${blade}`;
  await card(judge, full);
  const cards = judge.locator("#chat [data-message-id]").filter({ hasText: full });
  const before = await cards.count();
  const ask = await opens(row.locator('[data-action="roll"]').first());
  await expect(ask).toContainText(full);
  await ask.locator('button[type="submit"]').click();
  await expect(cards).toHaveCount(before + 1);

  // The player's own name stands in the row's place of both, and a blank one gives them back.
  const item = await openSheet(judge, `${actor.uuid}.Item.${id}`);
  await tab(item, "details");
  await item.locator('[data-action="edit"]').click();
  const shownAs = item.locator('input[name="flags.acks-extras.displayName"]');
  await expect(shownAs).toHaveAttribute("placeholder", full);
  const called = row.locator('[data-action="itemEdit"]').first();
  for (const [typed, reads] of [[`Named ${tag}`, `Named ${tag}`], ["", full]]) {
    await shownAs.fill(typed ?? "");
    await shownAs.press("Tab");
    await expect(called).toHaveText(reads ?? "");
  }
  await keep();
});
