// @ts-check
/**
 * A class kit's gear is the library's own item with the kit's printed wording
 * inside it as a variation, in title case, followed from the class sheet's Build packages to
 * the character. The build makes the wording a variation that names its base and
 * makes no second weapon. A character generated from the kit holds one row of
 * the base item for the two the kit prints, the wording inside it, and twenty
 * pieces of a thing the library bundles in twenties, not twenty bundles. The
 * inventory row shows the wording after the name, a weapon taken from the stack
 * and put back keeps it, and the attack's dialog, its card and the item's own
 * card name the item with it.
 *
 * Every name and figure is the test's own. What the build and the generator
 * write carries the test's tag, is tracked by its uuid and swept at the test's end.
 */
// owner-asked: "Live walks are approved"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ _id: string, name: string, type: string, system: { quantity: number }, flags: { "acks-extras"?: { containedIn?: string } } }} Row */
/** @typedef {{ uuid: string, name?: string, type: string, documentName: string, content?: string, system: { key?: string }, flags: { "acks-extras"?: { templatePart?: { base?: string } } } }} Doc */
/** @typedef {{ update: (data: object) => Promise<unknown>, items: { map: <T>(fn: (item: { toObject: () => Row }) => T) => T[], get: (id: string) => { showChatCard: () => Promise<unknown> } } }} Found */
/** @typedef {{ game: { items: Doc[], folders: Doc[], tables: Doc[], messages: Doc[] }, fromUuid: (uuid: string) => Promise<Found> }} World what a seat's page offers */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, uuid: string, at: string) => { toMatch: (like: RegExp) => Promise<void> }} stored
 */
const { test, expect } = fixtures;
const { live, tagOf, rig, card, openSheet, opens, shut, tab, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const VARIATION = "acks-extras.variation";
const PIECES = 20;

/** @type {(page: Page, tag: string) => Promise<{ uuid: string, kind: string }[]>} Every world document that carries the test's tag, so a peer's on the same node is never among them. */
const written = (page, tag) => page.evaluate((own) => {
  const { game } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  return [game.items, game.folders, game.tables, game.messages].flatMap((set) => set.filter((doc) => `${doc.name ?? ""} ${doc.content ?? ""}`.includes(own)).map((doc) => ({ uuid: doc.uuid, kind: doc.documentName })));
}, tag);

/** @type {(page: Page, uuid: string) => Promise<Row[]>} An actor's embedded rows, as the world stores them. */
const rowsOf = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const actor = await fromUuid(ref);
  return actor.items.map((item) => item.toObject());
}, uuid);

test("a kit's worded gear arrives as the library item with its wording inside, counted as printed, and an attack names both", async ({ judge, ledger }) => {
  // Opens with a capital, so the title case a wording takes leaves the tag as it is.
  const tag = `K${tagOf()}`;
  const [bladeName, quiverName, worded] = [`Kit blade ${tag}`, `Kit quiver ${tag}`, `Old Notched Edge ${tag}`];
  const keep = async () => {
    for (const { uuid, kind } of await written(judge, tag)) await ledger.track(uuid, kind);
  };
  const blade = await ledger.create("Item", { name: bladeName, type: "weapon", system: { damage: { base: { formula: "1d6" } } } });
  const quiver = await ledger.create("Item", { name: quiverName, type: "item", flags: { "acks-extras": { gear: { per: PIECES } } } });
  const cls = await ledger.create("Item", { name: `Kit class ${tag}`, type: "acks-extras.class", system: { key: `kit${tag}`, hitDie: "1d6" } });
  // Set after the create: the schema fills a row's other fields, which the ledger's read-back would take for a wrong store.
  await judge.evaluate(async ({ uuid, system }) => {
    const { fromUuid } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
    const doc = await fromUuid(uuid);
    await doc.update({ system });
  }, {
    uuid: cls.uuid,
    system: {
      levels: [{ level: 1, xp: 0, title: "", hd: "1d6" }],
      templates: [{
        name: `Kit ${tag}`, rollMin: 1, rollMax: 18,
        items: [{ ref: `uuid:${blade.uuid}`, name: `old notched edge ${tag}`, qty: 2 }, { ref: `uuid:${quiver.uuid}`, name: quiverName, qty: PIECES }],
      }],
    },
  });

  // Build packages: the wording is a variation that names its base, and no second weapon is made.
  const sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "templates");
  try {
    await sheet.locator('[data-action="templatesBuild"]').click();
    await stored(judge, cls.uuid, "system.templates.0.bundle").toMatch(/^Item\./u);
  } finally {
    await keep();
  }
  const made = await judge.evaluate(({ own, type }) => {
    const { game } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
    return game.items.filter((i) => i.name?.endsWith(own) && [type, "weapon"].includes(i.type))
      .map((i) => ({ name: i.name, key: i.system.key ?? null, base: i.flags["acks-extras"]?.templatePart?.base ?? null }));
  }, { own: tag, type: VARIATION });
  expect(made.toSorted((a, b) => String(a.name).localeCompare(String(b.name)))).toEqual([
    { name: bladeName, key: null, base: null },
    { name: worded, key: "descriptor.printed", base: `uuid:${blade.uuid}` },
  ]);
  await shut(sheet);

  // The Scores Generator hands the kit over.
  const actor = await ledger.create("Actor", { name: `Kit holder ${tag}`, type: "character" });
  const person = await openSheet(judge, actor.uuid);
  await tab(person, "stats");
  const page = await opens(person.locator('[data-action="generateScores"]').first());
  await rig(judge, 0.5);
  /** @type {(button: Locator, field: string) => Promise<void>} Press a die and wait for what it wrote. */
  const roll = async (button, field) => {
    await button.click();
    await expect(page.locator(`input[name="scores.${field}"]`)).not.toHaveValue("");
  };
  for (const key of ["str", "int", "wis", "dex", "con", "cha"]) await roll(page.locator(`[data-action="rollScore"][data-score="${key}"]:enabled`).first(), key);
  await roll(page.locator('[data-action="rollTemplate"]'), "template");
  await page.locator('select[name="acks-class"]').selectOption(cls.uuid);
  await expect(page.locator('select[name="acks-template"]')).toHaveValue("1");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveCount(0);

  const given = async () => (await rowsOf(judge, actor.uuid)).filter((i) => i.name.endsWith(tag));
  const count = async () => Object.fromEntries((await given()).map((i) => [i.name, i.type === VARIATION ? null : i.system.quantity]));
  await expect.poll(count, "each row once, with the pieces the kit prints").toEqual({ [bladeName]: 2, [quiverName]: PIECES, [worded]: null });
  await keep();
  expect(await given()).toHaveLength(3);
  const weapon = (await given()).find((i) => i.type === "weapon")?._id ?? "";

  // The inventory row shows both, and the stack keeps its wording through an equip and a put-away.
  await tab(person, "equipment");
  const row = person.locator(`[data-item-id="${weapon}"]`).first();
  await expect(row).toContainText(bladeName);
  await expect(row).toContainText(worded);
  /** Each weapon row's count, with how many wordings are inside it. */
  const worn = async () => {
    const now = await given();
    return now.filter((i) => i.type === "weapon").map((w) => [w.system.quantity, now.filter((v) => v.name === worded && v.flags["acks-extras"]?.containedIn === w._id).length]);
  };
  const equip = row.locator('[data-action="toggleEquip"]').first();
  await expect.poll(worn, "one stack with one wording").toEqual([[2, 1]]);
  await equip.click();
  await expect.poll(worn, "one drawn and one resting, each with its wording").toEqual([[1, 1], [1, 1]]);
  await equip.click();
  await expect.poll(worn, "one stack again, with one wording").toEqual([[2, 1]]);
  await equip.click();
  await expect.poll(worn).toEqual([[1, 1], [1, 1]]);

  // The attack: its dialog's header and its card name the item with its wording.
  const full = `${bladeName} (${worded})`;
  /** @type {(kind: string) => Promise<void>} The one chat card of `kind` that names the item in full. */
  const named = async (kind) => {
    await card(judge, full);
    const shown = judge.locator(`#chat [data-message-id]:has(.${kind})`).filter({ hasText: full });
    await expect(shown).toHaveCount(1);
    await keep();
  };
  const ask = await opens(row.locator('[data-action="roll"]').first());
  await expect(ask.locator(".attack-throw-header__attacker")).toContainText(full);
  await ask.locator('button[type="submit"]').click();
  await named("attack-throw-card");

  // The card of the item shown to chat.
  await judge.evaluate(async ({ uuid, id }) => {
    const { fromUuid } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
    const holder = await fromUuid(uuid);
    await holder.items.get(id).showChatCard();
  }, { uuid: actor.uuid, id: weapon });
  await named("item-card");
});
