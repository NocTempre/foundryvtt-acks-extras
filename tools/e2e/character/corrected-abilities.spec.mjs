// @ts-check
/**
 * What corrected class and proficiency powers do, read on the holder's sheet, the
 * party's boards and the token: surprise, situational saves, the Adventuring
 * figures, attack and armor, disease, languages, sight, Consolation and Magical
 * Music. A power is copied off the imported document and its figures are read
 * from that copy.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ not: { toBe: (want: unknown) => Promise<void> } }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator) => Locator} shownPage
 * @property {(sheet: Locator) => Promise<void>} editing
 * @property {(sheet: Locator, classUuid: string) => Promise<void>} chooseClass
 * @property {(page: Page, uuid: string, name: string) => Promise<string>} heldItem
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {() => string} tagOf
 * @property {() => string} moduleVersion
 * @property {(why: string) => never} blocked
 * @property {(win: Locator) => Promise<void>} drawnOut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page) => Promise<number>} cardsHolding
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, guide: string, anchor: string) => Promise<void>} walkGuide
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, coreLabel, indexRows, wholeOf, openSheet, opens, tab, shut, shownPage, editing, chooseClass, heldItem, stored, tagOf, moduleVersion, blocked, drawnOut, card, cardsHolding, sidebarTab, viewScene, rig, walkGuide } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART } = fixtures.casts;
const { printed, provision, withSettings } = fixtures.play;

/** @typedef {{type: string, target?: string, value?: {flat?: number | null}}} Row an effect row */
/** @typedef {{name: string, _id?: string, flags: {"acks-extras": {languageGrant?: number, cookbook?: {run?: string}, extras: {effects: Row[], provides?: string[]}}}}} Power an imported ability's data */
/** @typedef {{system: {hp: {value: number}}, items: {type: string, flags?: {"acks-extras"?: {languageSlots?: {capacity: number}}}}[]}} Held */

/** @type {(text: string) => Power} */
const parsePower = JSON.parse;
/** @type {(text: string) => Held} */
const parseHeld = JSON.parse;

/** A stored target bad enough that any held power's own is the better. */
const POOR = 18;

/**
 * The imported ability of a cookbook id, as data to make again; the test is blocked where the world has none.
 * @param {Page} judge
 * @param {string} id
 * @returns {Promise<Power>}
 */
async function imported(judge, id) {
  const at = "flags.acks-extras.cookbook.id";
  const rows = await indexRows(judge, "ability", [at]);
  const found = rows.find((row) => row.at[at] === id);
  if (!found) return blocked(`needs import: ${id}`);
  const data = parsePower(await wholeOf(judge, found.uuid));
  delete data._id;
  return data;
}

/** What the import of `data` left out: a fault where the module that stands now wrote it, and the test is blocked where an older one did. */
/** @type {(data: Power, what: string) => never} */
function leftOut(data, what) {
  if (data.flags["acks-extras"].cookbook?.run === moduleVersion()) throw new Error(`the import of this version left out ${what} of ${data.name}`);
  return blocked(`needs import: ${what} of ${data.name}`);
}

/** The figure the imported data's modifier row on `target` holds. */
/** @type {(data: Power, target: string) => number} */
function figureOf(data, target) {
  const flat = data.flags["acks-extras"].extras.effects.find((row) => row.type === "modifier" && row.target === target)?.value?.flat;
  if (typeof flat !== "number") return leftOut(data, `the figure on ${target}`);
  return flat;
}

/** The imported data says it gives this capability. */
/** @type {(data: Power, capability: string) => void} */
function gives(data, capability) {
  if (!data.flags["acks-extras"].extras.provides?.includes(capability)) leftOut(data, capability);
}

/** @type {(ledger: Ledger, name: string, system?: object) => Promise<Doc>} */
const character = (ledger, name, system = {}) => ledger.create("Actor", { name, type: "character", system: { details: { level: 1 }, ...system } });
/** @type {(ledger: Ledger, actor: Doc, data: object) => Promise<Doc>} */
const give = (ledger, actor, data) => ledger.create("Item", data, { parent: actor.uuid });

/** A row of the Rolls tab, by its roll id or the start of it. */
const rollRow = (/** @type {Locator} */ sheet, /** @type {string} */ id) => sheet.locator(`${PART.row}[data-roll${id.endsWith(":") ? "^" : ""}="${id}"]`).first();

/** The card a press posts for this character, told by the log growing: core words its own Adventuring card. */
async function posted(/** @type {Page} */ judge, /** @type {Doc} */ actor, /** @type {Locator} */ control) {
  const before = await cardsHolding(judge);
  await control.click();
  await expect.poll(() => cardsHolding(judge)).toBeGreaterThan(before);
  return card(judge, actor.name);
}

/** What the Rolls tab's rows of these ids read, once the tab is drawn. */
async function rollTexts(/** @type {Locator} */ sheet, /** @type {string[]} */ ids) {
  await tab(sheet, "rolls");
  await drawnOut(sheet);
  return Promise.all(ids.map((id) => rollRow(sheet, id).innerText()));
}

/** The note beside a Stats figure: what is in force, by the field's name. */
async function inForce(/** @type {Locator} */ sheet, /** @type {string} */ field) {
  await editing(sheet);
  await tab(sheet, "targets");
  await drawnOut(sheet);
  const note = shownPage(sheet).locator(PART.fact).filter({ has: sheet.page().locator(`[name="${field}"]`) }).locator(PART.factNote);
  return Number((await note.innerText()).replaceAll(/[^\d+-]/gu, ""));
}

/** The Stats tab's figures that carry a breakdown: armor class among them. */
async function vitals(/** @type {Locator} */ sheet) {
  await tab(sheet, "stats");
  await drawnOut(sheet);
  return shownPage(sheet).locator(PART.worked).allInnerTexts();
}

/** Start every situational row of a held ability from its own sheet; answers how many it offered. */
async function startRows(/** @type {Page} */ judge, /** @type {Doc} */ held) {
  const sheet = await openSheet(judge, held.uuid);
  await tab(sheet, "mechanics");
  await expect(sheet.getByText(label("ACKS-ABILITIES.mech.disposition.situational"), { exact: true }).first()).toBeVisible();
  const start = sheet.locator('[data-action="quickEffectStart"]');
  const count = await start.count();
  for (let left = count; left > 0; left -= 1) {
    await start.first().click();
    await expect(start).toHaveCount(left - 1);
  }
  await shut(sheet);
  return count;
}

/** Switch on every effect of this name on the character's Effects tab. */
async function switchOn(/** @type {Locator} */ sheet, /** @type {string} */ name) {
  await tab(sheet, "effects");
  await drawnOut(sheet);
  const off = sheet.locator(PART.row).filter({ hasText: name }).locator(PART.switchedOff);
  await expect(off.first(), `${name} stands switched off`).toBeVisible();
  for (let left = await off.count(); left > 0; left -= 1) {
    await off.first().click();
    await expect(off).toHaveCount(left - 1);
  }
}

/**
 * A party holding these characters, dragged in from the sidebar; its sheet stays open.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {Doc[]} members
 */
async function partyOf(judge, ledger, members) {
  const party = await ledger.create("Actor", { name: `Company ${tagOf()}`, type: "acks-extras.party" });
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  for (const member of members) {
    await directory.locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
    await expect(sheet.locator(`li[data-actor-id="${member.id}"]`)).toBeVisible();
  }
  return { party, sheet };
}

test("a holder of two surprise powers has each one's bonus to avoid surprise once @corpus", { annotation: { type: "replaces", description: "hand check: Explorer: the surprise bonus on the Stats tab is Animal Reflexes once" } }, async ({ judge, ledger }) => {
  const powers = [await imported(judge, "def.power.alertness"), await imported(judge, "def.power.animalReflexes")];
  const hero = await character(ledger, `Watchful ${tagOf()}`);
  const sheet = await openSheet(judge, hero.uuid);
  const before = await inForce(sheet, "system.surprise.avoidsurprise");
  for (const power of powers) await give(ledger, hero, power);
  const want = powers.reduce((sum, power) => sum + figureOf(power, "surprise"), before);
  await expect.poll(() => inForce(sheet, "system.surprise.avoidsurprise")).toBe(want);
});

/** Every save the Rolls tab reads, with the save modifier the Stats tab has in force. */
async function saves(/** @type {Locator} */ sheet) {
  await tab(sheet, "rolls");
  await drawnOut(sheet);
  const rows = await sheet.locator(`${PART.row}[data-roll^="save:"]`).allInnerTexts();
  return JSON.stringify([rows, await inForce(sheet, "system.save.mod")]);
}

test("a situational save bonus changes no save until it is switched on @corpus", { annotation: { type: "replaces", description: "hand check: Elven Nightblade and Nobiran Wonderworker: situational save bonuses change no save, each can be switched on" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  for (const id of ["def.power.acrobatics", "def.power.connectionToNature", "def.power.favorOfTheGods"]) {
    const data = await imported(judge, id);
    const hero = await character(ledger, `Saver ${tag} ${data.name}`);
    const sheet = await openSheet(judge, hero.uuid);
    const bare = await saves(sheet);
    const held = await give(ledger, hero, data);
    expect(await saves(sheet), `${data.name} alone`).toBe(bare);
    await shut(sheet);
    expect(await startRows(judge, held), `${data.name} offers its rows`).toBeGreaterThan(0);
    const again = await openSheet(judge, hero.uuid);
    await switchOn(again, label("ACKS-ABILITIES.quick.nameOff", { name: data.name, target: label("ACKS-ABILITIES.quick.target.save") }));
    await shut(again);
    const on = await openSheet(judge, hero.uuid);
    await expect.poll(() => saves(on), { message: `${data.name} switched on` }).not.toBe(bare);
    await shut(on);
  }
});

test("Sensitivity to Rock and Stone gives the Adventuring search and listen figures, and is named on the Searching throw @corpus", { annotation: { type: "replaces", description: "hand check: Dwarf: search and listen figures from Sensitivity to Rock and Stone; the Searching throw names it" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const power = await imported(judge, "def.power.sensitivityToRockAndStone");
  const skill = await imported(judge, "def.skill.searching");
  const ids = ["adv:searching", "adv:listening"];
  const hero = await character(ledger, `Delver ${tag}`, { adventuring: { searching: POOR, listening: POOR } });
  await give(ledger, hero, power);
  const sheet = await openSheet(judge, hero.uuid);
  for (const text of await rollTexts(sheet, ids)) {
    expect(text).toContain(power.name);
    expect(text).not.toContain(`${POOR}+`);
  }
  await give(ledger, hero, skill);
  await tab(sheet, "rolls");
  await drawnOut(sheet);
  await expect(await posted(judge, hero, rollRow(sheet, "adv:searching"))).toContainText(power.name);
});

test("Attention to Detail is named on a Healing throw and on climbing, not on searching @corpus", { annotation: { type: "replaces", description: "hand check: Craftpriest: a Healing throw card names Attention to Detail; an Adventuring search does not" } }, async ({ judge, ledger }) => {
  const power = await imported(judge, "def.power.attentionToDetail");
  const healing = await imported(judge, "def.prof.healing");
  const hero = await character(ledger, `Careful ${tagOf()}`);
  await give(ledger, hero, power);
  const held = await give(ledger, hero, healing);
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "rolls");
  await drawnOut(sheet);
  await expect(await posted(judge, hero, rollRow(sheet, `abl:${held.id}:`))).toContainText(power.name);
  await expect(await posted(judge, hero, rollRow(sheet, "adv:climb"))).toContainText(power.name);
  await expect(await posted(judge, hero, rollRow(sheet, "adv:searching"))).not.toContainText(power.name);
});

test("holders of Divine Health and Fungal Humors open unticked on the disease board @corpus", { annotation: { type: "replaces", description: "hand check: Priestess opens unticked on the disease board; Fungal Humors: disease exposure is refused" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const plain = await character(ledger, `Common ${tag}`);
  /** @type {Doc[]} */
  const safe = [];
  for (const id of ["def.power.divineHealth", "def.power.fungalHumors"]) {
    const data = await imported(judge, id);
    gives(data, "kw:divinehealth");
    const hero = await character(ledger, `Hale ${tag} ${data.name}`);
    await give(ledger, hero, data);
    safe.push(hero);
  }
  const { sheet } = await partyOf(judge, ledger, [plain, ...safe]);
  await tab(sheet, "judge");
  const board = await opens(sheet.locator('[data-action="exposeDisease"]'), "right");
  await expect(board.locator(`input[name="who-${plain.id}"]`)).toBeChecked();
  for (const hero of safe) await expect(board.locator(`input[name="who-${hero.id}"]`), hero.name).not.toBeChecked();
  await shut(board);
});

test("Accuracy changes the missile attack throw and no other @corpus", { annotation: { type: "replaces", description: "hand check: Accuracy changes missile attack throws only" } }, async ({ judge, ledger }) => {
  const data = await imported(judge, "def.power.accuracy");
  const hero = await character(ledger, `Marksman ${tagOf()}`, { attack: { throw: 12 } });
  const sheet = await openSheet(judge, hero.uuid);
  const [melee, missile] = await rollTexts(sheet, ["atk:melee", "atk:missile"]);
  await give(ledger, hero, data);
  await expect.poll(async () => (await rollTexts(sheet, ["atk:missile"]))[0]).not.toBe(missile);
  expect((await rollTexts(sheet, ["atk:melee"]))[0]).toBe(melee);
});

test("Berserkergang's attack bonus and armor penalty are each switched on from the sheet @corpus", { annotation: { type: "replaces", description: "hand check: Berserkergang: attack bonus and AC penalty can each be switched on" } }, async ({ judge, ledger }) => {
  const data = await imported(judge, "def.prof.berserkergang");
  const hero = await character(ledger, `Raging ${tagOf()}`, { attack: { throw: 12 } });
  const held = await give(ledger, hero, data);
  const bare = await openSheet(judge, hero.uuid);
  const [melee] = await rollTexts(bare, ["atk:melee"]);
  const armor = await vitals(bare);
  await shut(bare);
  expect(await startRows(judge, held)).toBe(2);
  /** @type {(target: string) => string} */
  const off = (target) => label("ACKS-ABILITIES.quick.nameOff", { name: data.name, target });

  const sheet = await openSheet(judge, hero.uuid);
  await switchOn(sheet, off(label("ACKS-ABILITIES.quick.target.attackThrow")));
  await expect.poll(async () => (await rollTexts(sheet, ["atk:melee"]))[0]).not.toBe(melee);
  expect(await vitals(sheet), "armor waits for its own switch").toEqual(armor);
  await switchOn(sheet, off(await coreLabel(judge, "ACKS.ArmorClass")));
  await expect.poll(async () => JSON.stringify(await vitals(sheet))).not.toBe(JSON.stringify(armor));
});

test("Multilingual and Bestial Tongues raise the count of languages to choose @corpus", { annotation: { type: "replaces", description: "hand check: Multilingual and an orc bestial tongues raise the count of languages to choose" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", { name: `Tongue class ${tag}`, type: "acks-extras.class", system: { key: `tongue${tag}`, levels: [{ level: 1, hd: "1d4" }] } });
  /** The open slots a character is left with once the class is chosen. */
  const slots = async (/** @type {string} */ name, /** @type {Power | null} */ power, late = false) => {
    const hero = await character(ledger, `${name} ${tag}`);
    if (power && !late) await give(ledger, hero, power);
    const sheet = await openSheet(judge, hero.uuid);
    await chooseClass(sheet, cls.uuid);
    if (power && late) await give(ledger, hero, power);
    if (power) await heldItem(judge, hero.uuid, label("ACKS-CLASSES.languages.openName"));
    await drawnOut(sheet);
    const actor = parseHeld(await wholeOf(judge, hero.uuid));
    await shut(sheet);
    return actor.items.reduce((sum, item) => sum + (item.flags?.["acks-extras"]?.languageSlots?.capacity ?? 0), 0);
  };
  const bare = await slots("Plain", null);
  for (const id of ["def.power.multilingual", "def.power.axcOrcBestialTongues"]) {
    const data = await imported(judge, id);
    const grant = data.flags["acks-extras"].languageGrant;
    if (!grant) blocked(`needs import: the language count of ${data.name}`);
    expect(await slots(data.name, data), data.name).toBe(bare + (grant ?? 0));
    expect(await slots(`${data.name} later`, data, true), `${data.name} given after the class`).toBe(bare + (grant ?? 0));
  }
});

test("an orc's Subterranean power lets its token see in the dark @corpus", { annotation: { type: "replaces", description: "hand check: an AXC orc sees in the dark on its token" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const data = await imported(judge, "def.power.axcOrcSubterranean");
  gives(data, "kw:lightlessvision");
  const orc = await character(ledger, `Tunneller ${tag}`);
  const scene = await ledger.create("Scene", { name: `Burrow ${tag}`, width: 2000, height: 2000 });
  await viewScene(judge, scene.id);
  const token = await ledger.create("Token", { name: orc.name, actorId: orc.id, actorLink: true, x: 300, y: 300, sight: { enabled: true, visionMode: "basic", range: 0 } }, { parent: scene.uuid });
  await give(ledger, orc, data);
  await stored(judge, token.uuid, "sight.visionMode").not.toBe("basic");
});

test("Consolation heals more for those of the consoler's alignment or none, and the day's card says who consoled them @corpus", { annotation: { type: "replaces", description: "hand check: Consolation: a camp day with a priestess" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const power = await imported(judge, "def.power.consolation");
  if (!(await printed(judge, "survival", "healing"))?.["restDay"]) blocked("needs import: the natural healing of a day's rest");
  /** @type {(name: string, alignment: string) => Promise<Doc>} */
  const hurt = (name, alignment) => character(ledger, `${name} ${tag}`, { details: { level: 1, alignment }, hp: { value: 1, max: 40 } });
  const priest = await hurt("Priestess", "Lawful");
  await give(ledger, priest, power);
  const same = await hurt("Fellow", "Lawful");
  const unset = await hurt("Stranger", "");
  const other = await hurt("Rival", "Chaotic");
  // A day without water ends in dehydration, which bars natural healing (RR p. 276).
  for (const { uuid } of [priest, same, unset, other]) {
    await ledger.create("Item", provision(`Bread ${tag}`, "food", 3), { parent: uuid });
    await ledger.create("Item", provision(`Skin ${tag}`, "water", 3), { parent: uuid });
  }
  const { party, sheet } = await partyOf(judge, ledger, [priest, same, unset, other]);
  await shut(sheet);
  const scene = await ledger.create("Scene", { name: `Camp ${tag}`, width: 3000, height: 3000, grid: { type: 2, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  await viewScene(judge, scene.id);
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 1400, y: 1400 }, { parent: scene.uuid });
  const road = await openSheet(judge, party.uuid);
  await walkGuide(judge, "formation", "take-the-party-on-a-journey");
  await rig(judge, 0.5);
  await tab(road, "day");
  await road.locator('[data-action="dayKind"][data-kind="camp"]').click();
  await tab(road, "mode");
  /** @type {Locator | undefined} */
  let rest;
  // The table's question before the hours pass is walked in rest-together.spec.mjs; here the day closes at the press.
  await withSettings(judge, { automateTableTime: false }, async () => {
    await shownPage(road).locator('[data-action="travelEndDay"]').click();
    rest = await card(judge, same.name);
  });
  if (!rest) throw new Error("the night's rest posted no card");

  /** @type {(doc: Doc) => Promise<number>} */
  const gained = async (doc) => parseHeld(await wholeOf(judge, doc.uuid)).system.hp.value - 1;
  // The card goes out once everyone is healed; the press answers before it.
  await expect(rest).toContainText(label("ACKS-FORMATION.rest.title"));
  const plain = await gained(other);
  expect(plain, `a day's rest: ${await rest.innerText()}`).toBeGreaterThan(0);
  expect(await gained(priest), "the consoler").toBe(plain);
  expect(await gained(same), "the same alignment").toBeGreaterThan(plain);
  expect(await gained(unset), "no alignment").toBeGreaterThan(plain);
  const told = label("ACKS-FORMATION.rest.healing.consoled", { by: priest.name, name: power.name }).split("{points}", 2)[1]?.replace(/\)$/u, "") ?? "";
  await expect(rest).toContainText(told);
});

test("Magical Music's throw falls with each level, and its board offers the Performance bonus @corpus", { annotation: { type: "replaces", description: "hand check: Magical Music: its throw falls by level and the board offers the Performance bonus" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const data = await imported(judge, "def.prof.magicalMusic");
  figureOf(data, "proficiencyThrow");
  /** @type {number[]} */
  const targets = [];
  for (const level of [1, 2, 3]) {
    const hero = await character(ledger, `Minstrel ${tag} ${level}`, { details: { level } });
    const held = await give(ledger, hero, data);
    const sheet = await openSheet(judge, hero.uuid);
    const [text] = await rollTexts(sheet, [`abl:${held.id}:`]);
    const target = /(?<target>\d+)\+/u.exec(text ?? "")?.groups?.["target"];
    if (!target) blocked(`needs import: the throw of ${data.name}`);
    targets.push(Number(target));
    if (level === 3) {
      const board = await opens(rollRow(sheet, `abl:${held.id}:`), "right");
      await expect(board.getByRole("checkbox", { name: new RegExp(data.name, "u") })).toBeVisible();
      await shut(board);
    }
    await shut(sheet);
  }
  const [first = 0, second = 0, third = 0] = targets;
  expect(first - second, "it falls").toBeGreaterThan(0);
  expect(second - third, "by the same step").toBe(first - second);
});
