// @ts-check
/**
 * What an ability does to the character who holds it, read where the player
 * reads it: the Stats tab's figures, a hireling's morale on its Service tab,
 * the count of uses and the ally button on the Abilities tab, and the effect
 * row editor. A power of the books is copied off the imported document and its
 * figure compared with what that document holds; the counted ability and its
 * uses are the test's own.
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
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator) => Locator} shownPage
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 * @property {(win: Locator) => Promise<void>} drawnOut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, tab, shut, shownPage, stored, removeDoc, tagOf, blocked, drawnOut, card, cardsHolding, advanceDay, viewScene } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART } = fixtures.casts;
const { knack } = fixtures.play;

/** @type {(text: string) => Power & {_id?: string}} */
const parsePower = JSON.parse;
/** @type {(text: string) => {effects: unknown[]}} */
const parseHeld = JSON.parse;

/** @typedef {{type: string, target?: string, value?: {flat?: number | null}}} Row an effect row */
/** @typedef {{name: string, flags: {"acks-extras": {extras: {effects: Row[]}}}}} Power an imported ability's data */

const OBSERVER = 2;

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

/** The figure the imported data's modifier row on `target` holds; the test is blocked where the import read none. */
/** @type {(data: Power, target: string) => number} */
function figureOf(data, target) {
  const flat = data.flags["acks-extras"].extras.effects.find((row) => row.target === target)?.value?.flat;
  if (typeof flat !== "number") return blocked(`needs import: the figure of ${data.name} on ${target}`);
  return flat;
}

/** @type {(ledger: Ledger, name: string, system?: object, extra?: object) => Promise<Doc>} */
const character = (ledger, name, system = {}, extra = {}) => ledger.create("Actor", { name, type: "character", system: { details: { level: 1 }, ...system }, ...extra });
/** @type {(ledger: Ledger, actor: Doc, data: object) => Promise<Doc>} */
const give = (ledger, actor, data) => ledger.create("Item", data, { parent: actor.uuid });

/** The Stats tab's figures that carry a breakdown: armor class among them. */
async function vitals(/** @type {Locator} */ sheet) {
  await tab(sheet, "stats");
  await drawnOut(sheet);
  return shownPage(sheet).locator(PART.worked).allInnerTexts();
}

/** The hit point maximum the Stats tab shows. */
async function maxHp(/** @type {Locator} */ sheet) {
  await tab(sheet, "stats");
  await drawnOut(sheet);
  const fact = shownPage(sheet).locator(PART.fact).filter({ hasText: label("ACKS-CHARACTER.vitals.hp") }).first();
  return Number(await fact.locator(PART.factValue).innerText());
}

test("Instinctive Dodge raises the armor class of an unladen character and does not add to Swashbuckling or Blade-Dancing @corpus", { annotation: { type: "replaces", description: "hand check: custom powers: Instinctive Dodge" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const dodge = await imported(judge, "def.power.instinctiveDodge");
  for (const id of ["def.prof.swashbuckling", "def.power.bladeDancing"]) {
    const other = await imported(judge, id);
    const hero = await character(ledger, `Dodger ${tag} ${other.name}`);
    const sheet = await openSheet(judge, hero.uuid);
    const bare = await vitals(sheet);
    const first = await give(ledger, hero, dodge);
    const dodging = await vitals(sheet);
    expect(dodging, "armor class with the power").not.toEqual(bare);
    await give(ledger, hero, other);
    const both = await vitals(sheet);
    await removeDoc(judge, first.uuid);
    const alone = await vitals(sheet);
    expect([dodging, alone], `${other.name} and the power are not added together`).toContainEqual(both);
    await shut(sheet);
  }
});

test("Utter Domination raises a henchman's morale by the power's figure @corpus", { annotation: { type: "replaces", description: "hand check: custom powers: Utter Domination" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const power = await imported(judge, "def.power.utterDomination");
  const bonus = figureOf(power, "moraleBase");
  const employer = await character(ledger, `Dominator ${tag}`);
  const hand = await character(ledger, `Dominated ${tag}`, { retainer: { enabled: true, managerid: employer.id, category: "henchman" } });
  const morale = async () => {
    const sheet = await openSheet(judge, hand.uuid);
    await tab(sheet, "service");
    await drawnOut(sheet);
    const value = Number(await sheet.locator('[data-roll="morale"]').locator(PART.rowValue).innerText());
    await shut(sheet);
    return value;
  };
  const before = await morale();
  await give(ledger, employer, power);
  expect(await morale()).toBe(before + bonus);
});

test("Dagger Nails is a note: the drawback is listed and no figure moves @corpus", { annotation: { type: "replaces", description: "hand check: custom powers: Dagger Nails" } }, async ({ judge, ledger }) => {
  const data = await imported(judge, "def.drawback.daggerNails");
  const hero = await character(ledger, `Clawed ${tagOf()}`);
  const sheet = await openSheet(judge, hero.uuid);
  const before = await vitals(sheet);
  const held = await give(ledger, hero, data);
  expect(await vitals(sheet)).toEqual(before);
  await tab(sheet, "abilities");
  await expect(sheet.locator(`[data-item-id="${held.id}"]`)).toBeVisible();
});

test("Elven Bloodline and Longeval add their hit points once, and removing the ability takes them back @corpus", { annotation: { type: "replaces", description: "hand check: Elven Bloodline and Longeval hit points once" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  for (const id of ["def.prof.elvenBloodline", "def.power.longeval"]) {
    const data = await imported(judge, id);
    const bonus = figureOf(data, "hp");
    const hero = await character(ledger, `Hardy ${tag} ${data.name}`, { hp: { value: 4, max: 4 } });
    const sheet = await openSheet(judge, hero.uuid);
    const before = await maxHp(sheet);
    const held = await give(ledger, hero, data);
    await expect.poll(() => maxHp(sheet), { message: data.name }).toBe(before + bonus);
    await removeDoc(judge, held.uuid);
    await expect.poll(() => maxHp(sheet), { message: `${data.name} removed` }).toBe(before);
    await shut(sheet);
  }
});

test("uses fall with each press, warn at none, come back with the day, and a seat that does not own the character only sees the count", { annotation: { type: "replaces", description: "hand check: uses fall, warn at none, return by the clock; a player sees the count and no button" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await character(ledger, `Counted ${tag}`, {}, { ownership: { default: OBSERVER } });
  const held = await give(ledger, hero, knack(`Counted power ${tag}`, [{ type: "capability", frequency: "perDay", value: { flat: 2 } }]));
  const when = label("ACKS-ABILITIES.uses.when.perDay");
  /** @type {(n: number, max?: number) => string} */
  const left = (n, max = 2) => label("ACKS-ABILITIES.uses.left", { left: n, max, when });
  /** @type {(page: Page) => Promise<{sheet: Locator, row: Locator, press: Locator}>} */
  const open = async (page) => {
    const sheet = await openSheet(page, hero.uuid);
    await tab(sheet, "abilities");
    return { sheet, row: sheet.locator(`[data-item-id="${held.id}"]`), press: sheet.locator(`[data-item-id="${held.id}"] [data-action="abilityUse"]`) };
  };

  const seen = await open(player);
  await expect(seen.row.getByText(left(2))).toBeVisible();
  await expect(seen.press).toHaveCount(0);
  await shut(seen.sheet);

  let own = await open(judge);
  await own.press.click();
  await expect(own.row.getByText(left(1))).toBeVisible();
  await expect(await card(judge, `Counted power ${tag}`)).toContainText(left(1));
  await own.press.click();
  await expect(own.row.getByText(left(0))).toBeVisible();
  await own.press.click();
  await expect(judge.locator("#notifications").getByText(label("ACKS-ABILITIES.uses.none", { ability: `Counted power ${tag}`, when }))).toBeVisible();
  await expect(own.row.getByText(left(0))).toBeVisible();
  await shut(own.sheet);

  await advanceDay(judge);
  own = await open(judge);
  await expect(own.row.getByText(left(2))).toBeVisible();

  // Save changes keeps the typed count and spends nothing.
  const board = await opens(own.press, "right");
  await board.locator('input[name="allowed"]').fill("3");
  await board.locator('[data-action="save"]').click();
  await expect(board).toHaveCount(0);
  await expect(own.row.getByText(left(3, 3))).toBeVisible();
});

test("an effect row keeps its value, its wait and its unit, and \"Only on an ambush\" saves and locks behind another gate", { annotation: { type: "replaces", description: "hand check: effect row fields Value, Time between uses and unit; Only on an ambush ticks, saves, locks" } }, async ({ judge, ledger }) => {
  const item = await ledger.create("Item", { name: `Edited power ${tagOf()}`, type: "ability" });
  const sheet = await openSheet(judge, item.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  const row = "flags.acks-extras.extras.effects.0";
  /** @type {(name: string, value: string) => Promise<void>} */
  const set = async (name, value) => {
    await editor.locator(`input[name="${name}"]`).fill(value);
    await editor.locator(`input[name="${name}"]`).blur();
  };
  await editor.locator('select[name="type"]').selectOption("spellLike");
  await editor.locator('select[name="frequency"]').selectOption({ index: 1 });
  const frequency = await editor.locator('select[name="frequency"]').inputValue();
  await set("value.flat", "3");
  await set("wait", "2");
  await editor.locator('select[name="waitUnit"]').selectOption({ index: 1 });
  const unit = await editor.locator('select[name="waitUnit"]').inputValue();
  await stored(judge, item.uuid, row).toMatchObject({ type: "spellLike", frequency, wait: 2, waitUnit: unit, value: { flat: 3 } });
  await shut(editor);
  const again = await opens(sheet.locator('[data-action="effectEdit"]'));
  await expect(again.locator('input[name="value.flat"]')).toHaveValue("3");
  await expect(again.locator('input[name="wait"]')).toHaveValue("2");
  await expect(again.locator('select[name="waitUnit"]')).toHaveValue(unit);

  await again.locator('select[name="type"]').selectOption("modifier");
  const ambush = again.locator('input[name="gate.ambush"]');
  await ambush.check();
  await stored(judge, item.uuid, `${row}.gate.kind`).toBe("ambush");
  await ambush.uncheck();
  await again.locator('select[name="gate.status"]').selectOption({ index: 1 });
  await expect(again.locator('input[name="gate.ambush"]')).toBeDisabled();
});

test("an ally button gives the bonus to a friend in reach, a second use does not stack, and the card's Undo takes it back @corpus", { annotation: { type: "replaces", description: "hand check: ally button, Undo; Inspire Hope second use replaces the first" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  for (const id of ["def.power.inspireCourage", "def.power.inspireHope"]) {
    const data = await imported(judge, id);
    const hero = await character(ledger, `Speaker ${tag} ${data.name}`, { details: { level: 2 } });
    const ally = await character(ledger, `Listener ${tag} ${data.name}`, { hp: { value: 4, max: 4 } });
    const held = await give(ledger, hero, data);
    const scene = await ledger.create("Scene", { name: `Rally ${tag} ${data.name}`, width: 2000, height: 2000 });
    for (const [at, actor] of [hero, ally].entries()) await ledger.create("Token", { actorId: actor.id, x: 300 + 100 * at, y: 300, actorLink: true, disposition: 1 }, { parent: scene.uuid });
    await viewScene(judge, scene.id);
    const sheet = await openSheet(judge, hero.uuid);
    await tab(sheet, "abilities");
    const press = sheet.locator(`[data-item-id="${held.id}"] [data-action="abilityUse"]`);
    const effects = async () => parseHeld(await wholeOf(judge, ally.uuid)).effects.length;

    await press.click();
    await expect.poll(effects, { message: `${data.name} reaches the ally` }).toBeGreaterThan(0);
    const once = await effects();
    const cards = await cardsHolding(judge, data.name);
    await press.click();
    await expect.poll(() => cardsHolding(judge, data.name)).toBe(cards + 1);
    await drawnOut(sheet);
    expect(await effects(), `a second ${data.name} replaces the first`).toBe(once);
    await (await card(judge, data.name)).locator('[data-action="allyPowerUndo"]').click();
    await expect.poll(effects, { message: `${data.name} undone` }).toBeLessThan(once);
    await shut(sheet);
  }
});
