// @ts-check
/**
 * Figures the importer reads that a surface acts on: the class builder's
 * experience past 2nd level and a halfling's hit die, a proficiency rank no
 * rarity row holds, a master mariner's point of sail, and the morale figure of
 * Military Genius offered on a follower's throw. Each compares what the
 * imported documents give with what the same surface gives without them.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, name: string) => Promise<Locator>} sidebarTab
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator) => Locator} shownPage
 * @property {(field: Locator, want: { index: number }) => Promise<unknown>} pickFrom
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, dialog, sidebarTab, tab, shut, shownPage, pickFrom, stored, tagOf, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART, recorded } = fixtures.casts;

const ID = "flags.acks-extras.cookbook.id";
const CLASS = "acks-extras.class";

/** @type {(text: string) => {system: {hitDie?: string, levels: {level: number, xp: number}[]}}} */
const parseClass = JSON.parse;
/** @type {(text: string) => {_id?: string, flags?: {"acks-extras"?: {effects?: {value?: unknown}[]}}}} */
const parseItem = JSON.parse;

/** Make a built class, press Derive on its builder page, and answer what was written. */
async function derived(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string} */ name, /** @type {object} */ system) {
  const cls = await ledger.create("Item", { name, type: CLASS, system });
  const sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "builder");
  const press = sheet.locator('[data-action="builderDerive"]');
  if (await press.isDisabled()) blocked("needs import: the Judges Journal's class builder tables");
  await press.click();
  await dialog(judge, label("ACKS-CLASSES.builder.confirmTitle")).locator('button[data-action="yes"]').click();
  const read = async () => parseClass(await wholeOf(judge, cls.uuid)).system;
  // The class has a hit die of its own before Derive writes one; its ladder of levels it has not.
  await expect.poll(async () => (await read()).levels.length).toBeGreaterThan(2);
  await shut(sheet);
  return read();
}

test("a built class has a threshold for each level past 2nd, and a halfling class of the lowest hit die value takes a smaller die @corpus",
  { annotation: { type: "replaces", description: "hand check: class builder: experience runs past 2nd level; halfling class with the lowest hit die value gets the smaller die" } }, async ({ judge, ledger }) => {
    const races = await indexRows(judge, "acks-extras.race", ["system.key"]);
    if (races.every((row) => row.at["system.key"] !== "halfling")) blocked("needs import: the halfling race");
    const tag = tagOf();
    // The whole base budget is spent: a halfling class of fewer points has no greatest level, so no levels.
    const builder = { enabled: true, hdValue: 0, fighting: { value: 2 }, thievery: { value: 2 } };
    const plain = await derived(judge, ledger, `Plain build ${tag}`, { key: `plain${tag}`, builder });
    const halfling = await derived(judge, ledger, `Small build ${tag}`, { key: `small${tag}`, race: "halfling", builder: { ...builder, race: { value: 0 } } });

    for (const made of [plain, halfling]) {
      const xp = made.levels.map((row) => row.xp);
      expect(xp.length, "levels with a threshold").toBeGreaterThan(2);
      expect(xp.slice(1).every((one, at) => one > (xp[at] ?? 0)), `thresholds rise at every level: ${xp.join(", ")}`).toBe(true);
    }
    const size = (/** @type {string | undefined} */ die) => Number(die?.split("d", 2)[1]);
    expect(size(halfling.hitDie), `${halfling.hitDie} against ${plain.hitDie}`).toBeLessThan(size(plain.hitDie));
  });

test("a place's Someone for hire takes the ranks as a number, and a rank past the rarity rows finds nobody @corpus",
  { annotation: { type: "replaces", description: "hand check: henchman posting: the ranks box is a number field; a rank past the page rows finds nobody" } }, async ({ judge, ledger }) => {
    const town = await ledger.create("Actor", { name: `Reed town ${tagOf()}`, type: "acks-extras.location", system: { market: { marketClassOverride: 4 } } });
    const sheet = await openSheet(judge, town.uuid);
    await tab(sheet, "recruitment");
    await sheet.locator('[data-action="placeSomeone"]').click();
    const asked = dialog(judge, label("ACKS-HENCHMEN.board.someoneForHire"));
    const proficiency = asked.locator('select[name="proficiencyName"]');
    if (await proficiency.locator("option").count() < 2) blocked("needs import: a proficiency to search for");
    await pickFrom(proficiency, { index: 1 });
    const ranks = asked.locator('[name="ranks"]');
    await expect(ranks).toHaveAttribute("type", "number");
    // Far past any rank a rarity table has a row for.
    await ranks.fill("40");
    await asked.locator('button[data-action="once"]').click();
    await expect(asked).toHaveCount(0);
    // The refusal is told in words: a warning, or a raw key, fails the run.
    await stored(judge, town.uuid, "system.market.candidates.length").toBe(0);
  });

/**
 * The miles the voyage's point of sail line makes on a heading, and the point it names.
 * @param {Locator} sheet
 * @param {string} heading a compass key
 * @param {string} point the point of sail the heading comes to
 * @returns {Promise<number>}
 */
async function sailed(sheet, heading, point) {
  await sheet.locator('select[name="travel.sea.heading"]').selectOption(heading);
  const line = shownPage(sheet).locator("tbody tr").filter({ hasText: label("ACKS-FORMATION.sea.step.point") });
  await expect(line).toContainText(label(`ACKS-FORMATION.sea.point.${point}`));
  return Number.parseFloat((await line.locator(PART.figure).innerText()).replaceAll(",", ""));
}

test("a master mariner's vessel makes more on a point of sail, as much as a freer point makes without one @corpus",
  { annotation: { type: "replaces", description: "hand check: a vessel with a master mariner: the point of sail is better by the imported figure" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    // Made first, so she is deleted last: the member aboard her is taken off when she goes.
    const vessel = await ledger.create("Actor", { name: `Reed hull ${tag}`, type: "acks-extras.vehicle", system: { kind: "sea", shp: { value: 40, max: 40 }, speeds: { sail: 77, voyageSail: 83 } } });
    const member = await ledger.create("Actor", recorded({ name: `Reed hand ${tag}`, type: "character" },
      { attachedTo: { uuid: vessel.uuid, role: "passenger", station: null, kind: null } }));
    const scene = await ledger.create("Scene", { name: `Reed water ${tag}`, width: 2000, height: 2000, grid: { type: 2, size: 100 } });
    const party = await ledger.create("Actor", { name: `Reed crew ${tag}`, type: "acks-extras.party" });
    await ledger.create("Token", { name: party.name, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });

    const sheet = await openSheet(judge, party.uuid);
    await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
    await tab(sheet, "order");
    await expect(sheet.getByText(member.name).filter({ visible: true }).first()).toBeVisible();
    await fixtures.travelMode(sheet, "journey");
    await tab(sheet, "wind");
    await sheet.locator(PART.windFrom).selectOption("n");
    await tab(sheet, "course");
    await sheet.locator('[data-action="seaWay"][data-way="sail"]').click();
    const hauled = await sailed(sheet, "ne", "closeHauled");
    const freer = [await sailed(sheet, "e", "beam"), await sailed(sheet, "se", "broad"), await sailed(sheet, "s", "running")];
    await sailed(sheet, "ne", "closeHauled");
    await shut(sheet);

    const hull = await openSheet(judge, vessel.uuid);
    await tab(hull, "crew");
    const rank = hull.locator('input[name="system.seafaringRank"]');
    const master = await rank.getAttribute("max") ?? blocked("needs import: the master mariner's rank");
    await rank.fill(master);
    await rank.press("Tab");
    await stored(judge, vessel.uuid, "system.seafaringRank").toBe(Number(master));
    await shut(hull);

    const again = await openSheet(judge, party.uuid);
    await tab(again, "course");
    const better = await sailed(again, "ne", "closeHauled");
    expect(better, "close hauled under a master mariner").toBeGreaterThan(hauled);
    expect(freer, "the miles of a freer point").toContain(better);
  });

test("a follower's obedience throw offers its employer's Military Genius, and ticking it adds the imported figure @corpus",
  { annotation: { type: "replaces", description: "hand check: Military Genius dropped on a character: the followers figures move" } }, async ({ judge, ledger }) => {
    const found = (await indexRows(judge, "ability", [ID])).find((row) => row.at[ID] === "def.power.militaryGenius") ?? blocked("needs import: Military Genius");
    const power = parseItem(await wholeOf(judge, found.uuid));
    delete power._id;
    const figure = power.flags?.["acks-extras"]?.effects?.[0]?.value;
    const tag = tagOf();
    const employer = await ledger.create("Actor", { name: `Reed captain ${tag}`, type: "character" });
    await ledger.create("Item", power, { parent: employer.uuid });
    const hand = await ledger.create("Actor", { name: `Reed follower ${tag}`, type: "character" });

    const sheet = await openSheet(judge, employer.uuid);
    await tab(sheet, "followers");
    const roster = await opens(sheet.locator('[data-action="roster"]'));
    const directory = await sidebarTab(judge, "actors");
    await directory.locator(`[data-entry-id="${hand.id}"]`).dragTo(roster.locator("[data-roster-drop]"));
    const row = roster.locator(`[data-actor-id="${hand.id}"]`);
    await expect(row).toBeVisible();
    const press = row.locator('[data-action="obedienceRoll"]');
    if (!await press.isVisible()) await row.locator('[data-action="toggleRow"]').click();
    const asked = await opens(press);

    const offered = asked.locator(PART.modifier).filter({ hasText: found.name });
    await expect(offered).toHaveCount(1);
    const total = asked.locator('input[name="finalTotal"]');
    const before = Number(await total.inputValue());
    await offered.locator('input[type="checkbox"]').check();
    if (typeof figure === "number") await expect(total).toHaveValue(String(before + figure));
    else await expect.poll(async () => Number(await total.inputValue())).toBeGreaterThan(before);
  });
