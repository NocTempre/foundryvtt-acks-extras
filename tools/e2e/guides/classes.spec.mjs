// @ts-check
/** The classes guide walked as written: classes and a race made or edited, and a character's class controls opened. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, chooseClass, expect, frames, label, live, indexRows, openSheet, opens, shut, stored, tab, tagged, storedSetting, putSetting, systemSheet, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */
/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

/** @type {(judge: Seats["judge"], type: string, fields: string[]) => Promise<Row[]>} What the sidebar's directory holds of this type. */
async function held(judge, type, fields) {
  /** @type {unknown} */
  const rows = await indexRows(judge, type, fields);
  return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
}

test("Build a class", { annotation: { type: "replaces", description: "guide:classes#advanced-mode--the-class-builder" } }, async ({ judge, ledger }) => {
  const rows = () => held(judge, "acks-extras.class", ["system.builder.enabled", "system.builder.fighting.value"]);
  const before = new Set((await rows()).map((r) => r.uuid));
  const made = async () => (await rows()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "classes", "advanced-mode--the-class-builder");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.builder.enabled": true, "system.builder.fighting.value": 2 }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});

test("Build a race", { annotation: { type: "replaces", description: "guide:classes#building-a-race" } }, async ({ judge, ledger }) => {
  const rows = () => held(judge, "acks-extras.race", ["system.hpPastLastDie"]);
  const before = new Set((await rows()).map((r) => r.uuid));
  const made = async () => (await rows()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "classes", "building-a-race");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.hpPastLastDie": 3 }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});

test("A class's awards and paths", { annotation: { type: "replaces", description: "guide:classes#put-an-ability-on-a-class, #paths--when-a-class-offers-a-choice" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Reed Sense", type: "ability" });
  const { uuid } = await ledger.create("Item", { name: "Reed Warden", type: "acks-extras.class" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "classes", "put-an-ability-on-a-class");
  await stored(judge, uuid, "system.awards.length").toBe(1);
  await walkGuide(judge, "classes", "paths--when-a-class-offers-a-choice");
  await stored(judge, uuid, "system.paths.0.options.length").toBe(1);
});

test("A character's class controls", { annotation: { type: "replaces", description: "guide:classes#choose-a-class-for-a-character, #legacy--the-reserve-fund-funerals-and-a-will" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Reed Warden", type: "acks-extras.class" });
  const { uuid } = await ledger.create("Actor", { name: "Oswin", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "classes", "choose-a-class-for-a-character");
  await expect(judge.getByText(label("ACKS-CLASSES.pick.title", { name: "Oswin" }))).toBeVisible();
  await openSheet(judge, uuid);
  await walkGuide(judge, "classes", "legacy--the-reserve-fund-funerals-and-a-will");
  await expect(judge.getByText(label("ACKS-CLASSES.legacy.title", { name: "Oswin" }))).toBeVisible();
});

test("Pick the ACKS I version", { annotation: { type: "replaces", description: "guide:classes#two-versions-of-an-acks-i-class" } }, async ({ judge }) => {
  const was = await putSetting(judge, "acks-extras", "acks1Classes", "community");
  try {
    await walkGuide(judge, "classes", "two-versions-of-an-acks-i-class");
    await storedSetting(judge, "acks-extras", "acks1Classes").toBe("official");
  } finally {
    await putSetting(judge, "acks-extras", "acks1Classes", was);
  }
});

/** A class of the test's own: a caster with four levels, none of its figures a book's. */
const WARDEN = {
  name: "Reed Warden",
  type: "acks-extras.class",
  system: {
    key: "reedWarden",
    hitDie: "1d6",
    levels: [1, 2, 3, 4].map((level) => ({ level, xp: (level - 1) * 1000, title: "", hd: `${level}d6` })),
    casting: [{
      key: "arcane", label: "Arcane", kind: "vancian", repertoire: "", spellList: [], spellLevels: [], pool: [], casterLevel: "", levelCap: "",
      slots: [1, 2, 3, 4].map((atLevel) => ({ atLevel, s1: 2, s2: null, s3: null, s4: null, s5: null, s6: null })),
    }],
  },
};

/** @typedef {{ create: (type: string, data: object) => Promise<{ uuid: string }> }} Maker */

/** @type {(ledger: Maker, casting?: object) => Promise<{ uuid: string }>} The class with its roll table and the one template that links, holding an ability, a thing and a spell of the test's own. */
async function warden(ledger, casting = {}) {
  const itemList = [];
  for (const [name, type] of [["Reed Sense", "ability"], ["Eel spear", "weapon"], ["Still water", "spell"]]) {
    const { uuid } = await ledger.create("Item", { name, type });
    itemList.push({ uuid, name, type, img: "icons/svg/item-bag.svg", quantity: 1 });
  }
  const kit = await ledger.create("Item", { name: "Eel catcher", type: "bundle", system: { itemList } });
  const table = await ledger.create("RollTable", { name: "Reed Warden Templates", formula: "1d6", replacement: true, results: [{ type: "document", documentUuid: kit.uuid, name: "Eel catcher", range: [1, 3] }] });
  const [tradition] = WARDEN.system.casting;
  return ledger.create("Item", { ...WARDEN, system: { ...WARDEN.system, casting: [{ ...tradition, ...casting }], templateTable: table.uuid } });
}

test("Look a class over, then level a character in it", { annotation: { type: "replaces", description: "guide:classes#getting-class-documents, #casting-on-the-sheet, #levels-and-experience, #class-modifiers--what-the-class-trained-them-in" } }, async ({ judge, ledger }) => {
  const cls = await warden(ledger);
  // A player's: the experience of a character nobody plays or hired is not tracked, and it is offered no level.
  const { uuid } = await ledger.create("Actor", { name: "Oswin", type: "character", ownership: { default: 3 }, system: { scores: { con: { value: 10 } } } });
  const classSheet = await openSheet(judge, cls.uuid);
  await walkGuide(judge, "classes", "getting-class-documents");
  await stored(judge, cls.uuid, "effects.length").toBe(1);
  await shut(classSheet);

  const sheet = await openSheet(judge, uuid);
  await chooseClass(sheet, cls.uuid);
  await stored(judge, uuid, "flags.acks-extras.classes.uuid").toBe(cls.uuid);
  await walkGuide(judge, "classes", "casting-on-the-sheet");
  await tab(sheet, "class");
  await sheet.locator('[name="system.details.xp.value"]').fill("1000");
  await sheet.locator('[name="system.details.xp.value"]').press("Tab");
  await stored(judge, uuid, "system.details.xp.value").toBe(1000);
  await walkGuide(judge, "classes", "levels-and-experience");
  // The question is closed unanswered, and no level is taken.
  await judge.locator("dialog[open]").locator('[data-action="close"]').first().click();
  await expect(judge.locator("dialog[open]")).toHaveCount(0);
  await stored(judge, uuid, "system.details.level").toBe(1);

  await shut(sheet);
  await systemSheet(judge, uuid);
  const plain = await openSheet(judge, uuid);
  await tab(plain, "effects");
  await walkGuide(judge, "classes", "class-modifiers--what-the-class-trained-them-in");
});

test("Make a starting template", { annotation: { type: "replaces", description: "guide:classes#make-a-starting-template" } }, async ({ judge, ledger }) => {
  const cls = await warden(ledger);
  const coat = await ledger.create("Item", { name: "Reed coat", type: "armor" });
  await openSheet(judge, cls.uuid);
  try {
    await walkGuide(judge, "classes", "make-a-starting-template");
  } finally {
    for (const { uuid, kind } of await tagged(judge, label("ACKS-CLASSES.templates.newName"))) await ledger.track(uuid, kind);
  }
  const worn = (await held(judge, "bundle", ["flags.acks-extras.startingTemplate.worn"])).map((row) => row.at["flags.acks-extras.startingTemplate.worn"]);
  expect(worn).toContainEqual([{ uuid: coat.uuid, at: "body" }]);
});

test("Generate a character", { annotation: { type: "replaces", description: "guide:classes#generate-a-new-character" } }, async ({ judge, ledger }) => {
  await warden(ledger);
  const { uuid } = await ledger.create("Actor", { name: "Oswin", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "classes", "generate-a-new-character");
  await stored(judge, uuid, "flags.acks-extras.classes.uuid").toBe(null);
});

test("Answer a pick a package left", { annotation: { type: "replaces", description: "guide:classes#picks-a-character-still-owes" } }, async ({ judge, ledger }) => {
  const spellList = [];
  for (const name of ["Ember", "Eel light"]) {
    const { uuid } = await ledger.create("Item", { name, type: "spell", system: { lvl: 1, class: "Arcane" } });
    spellList.push(`uuid:${uuid}`);
  }
  const cls = await warden(ledger, { spellList });
  // The template offers a spell beside the one it names.
  const classSheet = await openSheet(judge, cls.uuid);
  await tab(classSheet, "templates");
  const kit = await opens(classSheet.locator('[data-action="templateOpen"]'));
  const ask = await opens(kit.locator('[data-action="kitOffer"][data-kind="spell"]'));
  await ask.locator('input[name="label"]').fill("Starting spell");
  await ask.locator('button[type="submit"]').click();
  await expect(kit.getByText(label("ACKS-CLASSES.template.offerNamed", { label: "Starting spell" }))).toBeVisible();
  await shut(kit);
  await shut(classSheet);
  const { uuid } = await ledger.create("Actor", { name: "Oswin", type: "character" });
  const sheet = await openSheet(judge, uuid);
  await chooseClass(sheet, cls.uuid, "1");
  await tab(sheet, "abilities");
  // The marker stands on two rows, the pick owed and the ability it is kept as, and either opens it.
  await sheet.getByText(label("ACKS-CLASSES.pending.namedOffer", { label: "Starting spell" })).filter({ visible: true }).first().click();
  await walkGuide(judge, "classes", "picks-a-character-still-owes");
  const chooser = frames(judge).filter({ has: judge.getByText(label("ACKS-CLASSES.pending.title"), { exact: true }) }).last();
  await expect(chooser).toBeVisible();
  // The pick replaces the marker.
  await chooser.locator('button[type="submit"], footer button').first().click();
  await expect(chooser).toHaveCount(0);
  await stored(judge, uuid, "items").toContainEqual(expect.objectContaining({ type: "spell", name: "Ember" }));
  await stored(judge, uuid, "items").not.toContainEqual(expect.objectContaining({ type: "spell", name: "Eel light" }));
});
