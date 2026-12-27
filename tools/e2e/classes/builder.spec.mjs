// @ts-check
/**
 * The class builder's picks and a magic type of the test's own, from the
 * class sheet and the magic type sheet. A drawback and a power are dropped on
 * the Powers page from the Items directory, and the picks left are read against
 * what stood before. A thief skill given a later level and a magic type the
 * class spends a value on are derived, which needs the imported builder tables,
 * charts and thief class, and is read against what those documents hold. Every
 * document written is the test's and is swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toContain: (want: unknown) => Promise<void>, not: { toEqual: (want: unknown) => Promise<void> } }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator) => Locator} shownPage
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(win: Locator) => Promise<void>} drawnOut
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, openSheet, tab, shut, shownPage, sidebarTab, stored, tagOf, blocked, dialog, drawnOut, wholeOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { recorded } = fixtures.casts;

/** @type {(text: string) => {system: {ladders: {key: string, values: {atLevel: number}[]}[]}}} */
const parseBuilt = JSON.parse;

const CLASS = "acks-extras.class";
/** @type {(tag: string, builder: object) => object} */
const classOf = (tag, builder) => ({ name: `Built class ${tag}`, type: CLASS, system: { key: `built${tag}`, builder: { enabled: true, ...builder } } });

/** Drag the Items directory's entry for `doc` onto `onto`. */
async function bring(/** @type {Page} */ judge, /** @type {Doc} */ doc, /** @type {Locator} */ onto) {
  const directory = await sidebarTab(judge, "items");
  await directory.getByRole("searchbox").fill(doc.name);
  await directory.locator(`[data-entry-id="${doc.id}"]`).dragTo(onto);
}

/** Press Derive on the builder page and confirm; the test is blocked where the builder tables are not imported. */
async function derive(/** @type {Page} */ judge, /** @type {Locator} */ sheet) {
  await tab(sheet, "builder");
  await drawnOut(sheet);
  const press = sheet.locator('[data-action="builderDerive"]');
  if (await press.isDisabled()) blocked("needs import: the Judges Journal's class builder tables");
  await press.click();
  const confirm = dialog(judge, label("ACKS-CLASSES.builder.confirmTitle"));
  await confirm.locator('button[data-action="yes"]').click();
  await expect(confirm).toHaveCount(0);
}

test("a drawback dropped on the builder's powers gives a pick back, and a power takes one", { annotation: { type: "replaces", description: "hand check: class builder: a drawback gives a pick back" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  /** @type {(name: string, category: string, powerValue: number) => Promise<Doc>} */
  const own = (name, category, powerValue) =>
    ledger.create("Item", recorded({ name: `${name} ${tag}`, type: "ability" }, { extras: { category, powerValue } }));
  const drawback = await own("Built drawback", "drawback", -1);
  const power = await own("Built power", "classPower", 1);
  const cls = await ledger.create("Item", classOf(tag, {}));
  const sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "buildPowers");
  const words = `${label("ACKS-CLASSES.builder.powersLeft")}: `;
  const sum = shownPage(sheet).locator("p").filter({ hasText: words });
  const left = async () => Number.parseInt((await sum.innerText()).split(words, 2)[1] ?? "", 10);
  const before = await left();

  await bring(judge, drawback, sheet.locator('[data-bucket="builderPowers"]'));
  await stored(judge, cls.uuid, "system.builder.powers").toMatchObject([{ ref: `uuid:${drawback.uuid}`, cost: -1 }]);
  await expect.poll(left).toBe(before + 1);

  await bring(judge, power, sheet.locator('[data-bucket="builderPowers"]'));
  await stored(judge, cls.uuid, "system.builder.powers.length").toBe(2);
  await expect.poll(left).toBe(before);
});

test("a tick on the class sheet's \"magic items as\" row saves and is still ticked when reopened", { annotation: { type: "replaces", description: "hand check: class builder: magic items as ticks" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", { name: `Ticked class ${tag}`, type: CLASS, system: { key: `ticked${tag}` } });
  /** @type {(sheet: Locator) => Locator} */
  const boxes = (sheet) => sheet.locator('input[name="system.magicItemsAs"]');
  let sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "combat");
  const first = boxes(sheet).first();
  const value = await first.getAttribute("value");
  await first.check();
  await stored(judge, cls.uuid, "system.magicItemsAs").toEqual([value]);
  await shut(sheet);
  sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "combat");
  await expect(boxes(sheet).first()).toBeChecked();
  await boxes(sheet).first().uncheck();
  await stored(judge, cls.uuid, "system.magicItemsAs").toEqual([]);
});

test("a thief skill given a later level starts its ladder there on Derive @corpus", { annotation: { type: "replaces", description: "hand check: class builder: a thief skill later level starts its ladder there" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const rows = await indexRows(judge, CLASS, ["system.key", "system.inventory.skills", "system.ladders"]);
  const thief = rows.find((row) => row.at["system.key"] === "thief") ?? blocked("needs import: the thief class");
  const bindings = /** @type {{ref: string, ladderKey: string}[]} */ (thief.at["system.inventory.skills"] ?? []);
  const ladders = /** @type {{key: string, values: {atLevel: number}[]}[]} */ (thief.at["system.ladders"] ?? []);
  // The thief's own table for the skill, else the ladder the imported skill carries under its own key.
  const skills = await indexRows(judge, "ability", ["flags.acks-extras.cookbook.id", "flags.acks-extras.extras.rolls"]);
  const steps = (/** @type {string} */ ref) => {
    const rolls = /** @type {{target?: {breakpoints?: object[]}}[]} */ (skills.find((row) => row.at["flags.acks-extras.cookbook.id"] === ref)?.at["flags.acks-extras.extras.rolls"] ?? []);
    return Math.max(0, ...rolls.map(({ target }) => target?.breakpoints?.length ?? 0));
  };
  const bound = bindings.map(({ ref, ladderKey }) => (ladders.some((ladder) => ladder.key === ladderKey && ladder.values.length > 3) ? { ref, ladderKey } : { ref, ladderKey: steps(ref) > 3 ? ref.replace("def.skill.", "") : "" }))
    .find(({ ladderKey }) => ladderKey) ?? blocked("needs import: a thief skill with a ladder");
  const cls = await ledger.create("Item", classOf(tag, { hdValue: 1, fighting: { value: 1 }, thievery: { value: 1, skills: [bound.ref] } }));
  const sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "buildSkills");
  const level = sheet.locator("input[data-skill-level]");
  await level.fill("3");
  await level.blur();
  await stored(judge, cls.uuid, "system.builder.thievery.unlocks").toEqual([{ ref: bound.ref, atLevel: 3 }]);
  await derive(judge, sheet);
  await expect.poll(async () => {
    const written = parseBuilt(await wholeOf(judge, cls.uuid)).system.ladders;
    return written.find((ladder) => ladder.key === bound.ladderKey)?.values[0]?.atLevel ?? null;
  }).toBe(3);
});

test("a magic type of one's own fills from the charts, is offered by the class builder and Derive writes its slots, saves and spell list @corpus", { annotation: { type: "replaces", description: "hand check: custom kinds of magic" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const key = `type${tag}`;
  const spell = await ledger.create("Item", { name: `Built spell ${tag}`, type: "spell", system: { lvl: 1 } });
  const magic = await ledger.create("Item", { name: `Built magic ${tag}`, type: "acks-extras.magicType", system: { savesAs: "mage" } });

  // The blank boxes show what the charts work out; a key typed names the type for the builder.
  const type_ = await openSheet(judge, magic.uuid);
  await tab(type_, "factors");
  const factor = type_.locator('input[name^="system.factors."][name$=".factor"]').first();
  if (!(await factor.getAttribute("placeholder"))) blocked("needs import: the Judges Journal's custom magic charts");
  await expect(factor).toHaveValue("");
  await tab(type_, "casting");
  await expect(type_.locator('input[name="system.baseXp"]')).toHaveAttribute("placeholder", /\d/u);
  await tab(type_, "description");
  await type_.locator('input[name="system.key"]').fill(key);
  await type_.locator('input[name="system.key"]').blur();
  await stored(judge, magic.uuid, "system.key").toBe(key);
  await tab(type_, "spells");
  await bring(judge, spell, type_.locator('[data-bucket="spells"]'));
  await stored(judge, magic.uuid, "system.spells.0.ref").toBe(`uuid:${spell.uuid}`);
  await shut(type_);

  // The class spends its largest value on the type, so the type is what it saves by.
  const cls = await ledger.create("Item", classOf(tag, { hdValue: 0, fighting: { value: 1 }, magic: [{ type: key, label: "", value: 3 }] }));
  const sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "buildMagic");
  await expect(sheet.locator(`datalist option[value="${key}"]`)).toHaveCount(1);
  await derive(judge, sheet);
  await stored(judge, cls.uuid, "system.casting.0.spellList").toContain(`uuid:${spell.uuid}`);
  await stored(judge, cls.uuid, "system.casting.0.slots").not.toEqual([]);
  await stored(judge, cls.uuid, "system.saveChassis").toBe("mage");
});
