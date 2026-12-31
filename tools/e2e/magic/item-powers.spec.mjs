// @ts-check
/**
 * A magic item's powers, used from the item's own sheet: a dose, a charge, a use
 * a day, what works while the item is worn, the slot a worn thing takes, what an
 * unidentified item tells a player, and the powers group's own editing. Every
 * spell and item but the imported worn one is the test's, with its own figures.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, stored, sidebarTab, card, cardsHolding, advanceToHour, removeDoc, wholeOf, indexRows, blocked, tagOf, casts, play } from "../fixtures.mjs";

live(import.meta.url);

const { PART, recorded, setRecord, dayOf, leftBy, packedEffects } = casts;
const { worked } = play;

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../guide.mjs").Seats["ledger"]} Ledger */
/** @typedef {{id: string, uuid: string, name: string}} Made */

/** @type {(text: string) => object} */
const parseData = JSON.parse;
const openBy = /** @type {(control: Locator, button?: "left"|"right") => Promise<Locator>} */ (opens);
const close = /** @type {(win: Locator) => Promise<void>} */ (shut);
const turnTo = /** @type {(win: Locator, id: string) => Promise<void>} */ (tab);
const sidebar = /** @type {(page: Page, id: string) => Promise<Locator>} */ (sidebarTab);
const newestCard = /** @type {(page: Page, text: string) => Promise<Locator>} */ (card);
const entries = /** @type {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} */ (indexRows);

/** Create through the ledger, keeping the name the data states. */
const make = async (/** @type {Ledger} */ ledger, /** @type {string} */ kind, /** @type {object} */ data, /** @type {object} */ options = {}) =>
  ({ ...(await ledger.create(kind, data, options)), name: /** @type {{name?: string}} */ (data).name ?? "" });

/** A row that puts a condition on the caster for as long as the spell lasts. */
const SELF_ROW = { key: "r1", type: "conditionGrant", appliesTo: "self", conditions: ["hidden"], lasts: "duration", saveEffect: "none" };

/** What a timed cast on its own caster leaves, each record once and for as long: the cast's own (docs/magic/DECISIONS.md, ruling 44), then the condition it put on them. */
const RUNNING = (/** @type {object} */ duration) => [{ role: "caster", duration }, { role: "recipient", duration }];

/** A world spell with one effect row and a duration of the test's own, in minutes. */
const spellOf = (/** @type {Ledger} */ ledger, /** @type {string} */ name, /** @type {object} */ row = SELF_ROW, minutes = 90) =>
  make(ledger, "Item", recorded({ name, type: "spell", system: { lvl: 1 } }, { spell: { duration: { shape: "fixed", value: minutes, unit: "minutes" }, save: { category: "none" }, effects: [row] } }));

/** An item on `actor` holding the given powers. */
const itemOf = (/** @type {Ledger} */ ledger, /** @type {Made} */ actor, /** @type {string} */ name, /** @type {object[]} */ powers, /** @type {{system?: object, flags?: object}} */ more = {}) =>
  make(ledger, "Item", recorded({ name, type: "item", system: { quantity: 1, ...more.system } }, { magicItem: { powers }, ...more.flags }), { parent: actor.uuid });

/** The item's sheet and its powers group. */
async function powersOn(/** @type {Page} */ page, /** @type {Made} */ item) {
  const sheet = await openSheet(page, item.uuid);
  const group = sheet.getByRole("group", { name: label("ACKS-MAGIC.itemPower.title") });
  return { sheet, group, use: group.locator('[data-item-power="use"]') };
}

/** The toast saying `text` on a seat. */
const toast = (/** @type {Page} */ page, /** @type {string} */ text) => page.locator("#notifications li").filter({ hasText: text }).first();

test("a dose is drunk: the effect lands on the drinker, one leaves the stack and the item's shorter time holds", { annotation: { type: "replaces", description: "hand check: potion cast on the drinker, one off the stack, ends at the shorter time" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await make(ledger, "Actor", { name: `Dose drinker ${tag}`, type: "character" });
  const spell = await spellOf(ledger, `Dose spell ${tag}`);
  const potion = await itemOf(ledger, hero, `Dose bottle ${tag}`, [{ key: "p", spell: spell.uuid, spend: "item", casterLevel: 7, cap: { dice: "7", unit: "minutes" } }], { system: { quantity: 3 } });
  const { use, sheet } = await powersOn(judge, potion);
  await use.click();
  await stored(judge, potion.uuid, "system.quantity").toBe(2);
  // 7 minutes of the item against 90 of the spell.
  await expect.poll(() => leftBy(judge, hero, potion)).toMatchObject(RUNNING({ value: 420, units: "seconds" }));
  await expect(await newestCard(judge, potion.name)).toContainText(label("ACKS-MAGIC.cast.note.level", { value: 7 }));
  await close(sheet);

  // An imported dose's spell is written for a recipient: drunk with nothing targeted, the drinker is the recipient.
  const other = await spellOf(ledger, `Dose other spell ${tag}`, { ...SELF_ROW, appliesTo: "recipient" });
  const second = await itemOf(ledger, hero, `Dose second bottle ${tag}`, [{ key: "p", spell: other.uuid, spend: "item" }], { system: { quantity: 2 } });
  const drunk = await powersOn(judge, second);
  await drunk.use.click();
  await expect.poll(() => leftBy(judge, hero, second)).toMatchObject(RUNNING({}));
  await stored(judge, second.uuid, "system.quantity").toBe(1);
});

test("a charged item spends a charge a use and, empty, stops a player and warns a Judge", { annotation: { type: "replaces", description: "hand check: wand, charge spent; at none left warns a Judge, stops a player; card states caster level" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await make(ledger, "Actor", { name: `Wand bearer ${tag}`, type: "character", ownership: { default: 3 } });
  const spell = await spellOf(ledger, `Wand spell ${tag}`);
  const wand = await itemOf(ledger, hero, `Wand rod ${tag}`, [{ key: "w", spell: spell.uuid, spend: "charges", cost: 1, casterLevel: 7 }], { system: { charges: { value: 1, max: 1 } } });
  const spent = label("ACKS-MAGIC.itemPower.refused.spent", { name: wand.name });

  const mine = await powersOn(player, wand);
  await mine.use.click();
  await stored(judge, wand.uuid, "system.charges.value").toBe(0);
  await expect(await newestCard(player, wand.name)).toContainText(label("ACKS-MAGIC.cast.note.level", { value: 7 }));
  const cards = await cardsHolding(judge, wand.name);

  await mine.use.click();
  await expect(toast(player, spent)).toBeVisible();
  expect(await cardsHolding(judge, wand.name)).toBe(cards);

  const judged = await powersOn(judge, wand);
  await judged.use.click();
  await expect(toast(judge, spent)).toBeVisible();
  await expect.poll(() => cardsHolding(judge, wand.name)).toBeGreaterThan(cards);
});

test("a use a day stays spent until the next dawn", { annotation: { type: "replaces", description: "hand check: daily ring, spent, back next dawn" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await make(ledger, "Actor", { name: `Daily bearer ${tag}`, type: "character", ownership: { default: 3 } });
  const spell = await spellOf(ledger, `Daily spell ${tag}`);
  const ring = await itemOf(ledger, hero, `Daily ring ${tag}`, [{ key: "d", spell: spell.uuid, limit: { count: 1, per: "day" } }]);
  const resting = label("ACKS-MAGIC.itemPower.refused.resting", { name: ring.name });
  const { dawn, hoursPerDay } = await dayOf(judge);
  await advanceToHour(judge, (dawn + 1) % hoursPerDay);

  const { use } = await powersOn(player, ring);
  await use.click();
  await expect.poll(() => leftBy(judge, hero, ring)).toMatchObject(RUNNING({}));
  // The first record lands before the cast's card does.
  const cards = 1;
  await expect.poll(() => cardsHolding(judge, ring.name), "the first use's card").toBe(cards);

  // The hour before the next dawn it is still spent.
  await advanceToHour(judge, (dawn + hoursPerDay - 1) % hoursPerDay);
  await use.click();
  await expect(toast(player, resting)).toBeVisible();
  expect(await cardsHolding(judge, ring.name)).toBe(cards);

  await advanceToHour(judge, dawn);
  await use.click();
  await expect.poll(() => cardsHolding(judge, ring.name)).toBe(cards + 1);
});

test("what works while worn comes and goes with the item, and a worn thing takes its slot", { annotation: { type: "replaces", description: "hand check: worn item on when worn, off when taken off or deleted; ring, helm, talisman and brooch slots" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await make(ledger, "Actor", { name: `Worn bearer ${tag}`, type: "character" });
  const spell = await spellOf(ledger, `Worn spell ${tag}`);
  const ring = await itemOf(ledger, hero, `Ring ${tag}`, [{ key: "r", spell: spell.uuid, activation: "worn" }]);
  const others = [];
  for (const [name, slot] of [["Helm", "head"], ["Talisman", "neck"], ["Brooch", "neck"]]) {
    others.push({ item: await make(ledger, "Item", { name: `${name} ${tag}`, type: "item", system: { quantity: 1 } }, { parent: hero.uuid }), slot });
  }
  const sheet = await openSheet(judge, hero.uuid);
  await turnTo(sheet, "equipment");
  const wear = (/** @type {Made} */ item) => sheet.locator(`[data-item-id="${item.id}"] [data-action="toggleWear"]`).first().click();

  await wear(ring);
  await stored(judge, ring.uuid, "flags.acks-extras.gear.wornAt").toBe("ring");
  await expect.poll(() => leftBy(judge, hero, ring)).toHaveLength(1);
  await wear(ring);
  await expect.poll(() => leftBy(judge, hero, ring)).toHaveLength(0);
  await wear(ring);
  await expect.poll(() => leftBy(judge, hero, ring)).toHaveLength(1);
  await removeDoc(judge, ring.uuid);
  await expect.poll(() => leftBy(judge, hero, ring)).toHaveLength(0);

  // The neck holds one, so the talisman comes off before the brooch goes on.
  for (const { item, slot } of others) {
    await wear(item);
    await stored(judge, item.uuid, "flags.acks-extras.gear.wornAt").toBe(slot);
    if (slot === "neck") await wear(item);
  }
});

test("an unidentified item tells a player no powers", { annotation: { type: "replaces", description: "hand check: unidentified item shows a player no powers" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await make(ledger, "Actor", { name: `Hidden bearer ${tag}`, type: "character", ownership: { default: 3 } });
  const spell = await spellOf(ledger, `Hidden spell ${tag}`);
  const item = await itemOf(ledger, hero, `Hidden rod ${tag}`, [{ key: "h", spell: spell.uuid }], { flags: { markets: { magic: true, identified: "none" } } });

  const judged = await powersOn(judge, item);
  await expect(judged.group.locator(PART.power)).toHaveCount(1);
  const mine = await powersOn(player, item);
  await expect(mine.group).toHaveCount(0);
  await expect(mine.sheet).not.toContainText(spell.name);

  await setRecord(judge, item.uuid, "markets.identified", "full");
  await expect(mine.group.locator(PART.power)).toHaveCount(1);
});

test("a power is added, given a dropped spell, edited, opened on the cast window and removed from the item's sheet", { annotation: { type: "replaces", description: "hand check: add, edit, remove a power and drop a spell on it; right click on Use opens the whole cast window" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await make(ledger, "Actor", { name: `Editing bearer ${tag}`, type: "character" });
  const spell = await spellOf(ledger, `Editing spell ${tag}`);
  const item = await itemOf(ledger, hero, `Editing rod ${tag}`, []);
  const { group, use } = await powersOn(judge, item);
  const none = group.getByText(label("ACKS-MAGIC.itemPower.none"));
  await expect(none).toBeVisible();

  await group.locator('[data-item-power="add"]').click();
  const power = group.locator(PART.power);
  await expect(power).toHaveCount(1);
  const items = await sidebar(judge, "items");
  await items.locator(`[data-entry-id="${spell.id}"]`).dragTo(power.locator("[data-spell-drop]"));
  await stored(judge, item.uuid, "flags.acks-extras.magicItem.powers").toMatchObject([{ spell: spell.uuid }]);
  await expect(power.locator(PART.powerName)).toContainText(spell.name);

  await power.locator("summary").click();
  await power.locator('[data-field="casterLevel"]').fill("7");
  await power.locator('[data-field="casterLevel"]').blur();
  await expect.poll(async () => Number(await worked(judge, item.uuid, "flags.acks-extras.magicItem.powers.0.casterLevel"))).toBe(7);
  await power.locator('[data-field="name"]').fill(`Named power ${tag}`);
  await power.locator('[data-field="name"]').blur();
  await expect(power.locator(PART.powerName)).toHaveText(`Named power ${tag}`);

  const opened = await openBy(power.locator('[data-item-power="edit"]'));
  await expect(opened).toContainText(spell.name);
  await close(opened);

  const board = await openBy(use, "right");
  await expect(board.locator('[data-action="cast"]')).toBeVisible();
  await board.locator('[data-action="cancel"]').click();
  await expect(board).toHaveCount(0);
  await expect.poll(() => leftBy(judge, hero, item)).toHaveLength(0);

  await power.locator('[data-item-power="remove"]').click();
  await expect(power).toHaveCount(0);
  await expect(none).toBeVisible();
});

test("a worn item added to an actor in a compendium is left alone, with nothing said", { annotation: { type: "replaces", description: "hand check: worn powers, no was not matched in the console" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const spell = await spellOf(ledger, `Packed spell ${tag}`);
  const ring = recorded({ name: `Ring ${tag}`, type: "item" }, { gear: { wornAt: "ring" }, magicItem: { powers: [{ key: "r", spell: spell.uuid, activation: "worn" }] } });
  const left = await packedEffects(judge, `Packed bearer ${tag}`, ring);
  expect(left).toBe(0);
});

test("an imported worn item's effect comes on when it is worn and goes when it is taken off @corpus", { annotation: { type: "replaces", description: "hand check: the effect of one imported worn item comes and goes" } }, async ({ judge, ledger }) => {
  const ID = "flags.acks-extras.cookbook.id";
  const found = (await entries(judge, "item", [ID])).find((row) => ["jj.item29", "tt.item223"].includes(String(row.at[ID])));
  if (!found) blocked("needs import: the worn water walking ring");
  if ((await entries(judge, "spell", [ID])).every((row) => row.at[ID] !== "def.spell.waterWalking")) blocked("needs import: the Water Walking spell");
  const hero = await make(ledger, "Actor", { name: `Imported bearer ${tagOf()}`, type: "character" });
  const data = parseData(await wholeOf(judge, found.uuid));
  const item = await make(ledger, "Item", data, { parent: hero.uuid });
  const sheet = await openSheet(judge, hero.uuid);
  await turnTo(sheet, "equipment");
  const wear = sheet.locator(`[data-item-id="${item.id}"] [data-action="toggleWear"]`).first();
  await wear.click();
  await expect.poll(() => leftBy(judge, hero, item)).not.toHaveLength(0);
  await wear.click();
  await expect.poll(() => leftBy(judge, hero, item)).toHaveLength(0);
});
