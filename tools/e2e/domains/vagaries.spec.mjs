// @ts-check
/**
 * Every kind of vagary thrown through the controls a Judge has (JJ 111-117).
 * Each entry of the recruitment and war tables is picked on the board in turn
 * and posts its card; the die is rolled by a plain click; an army on campaign is
 * thrown for as the clock moves and not where its switch is off; and a foray
 * posts its vagaries, whose button has the fight throw what each round brings.
 * What lasts is read back from the Vagaries window, changed there and ended.
 */
// owner-asked: "Don't forget vagaries automation"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(why: string) => never} blocked
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toBeGreaterThan: (than: number) => Promise<void> }} stored
 */
const { expect, pickFrom, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, blocked, label, coreLabel, openSheet, opens, shut, tab, sidebarTab, viewScene, card, cardsHolding, advanceMonths, putSetting, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const V = (/** @type {string} */ key, data = {}) => label(`ACKS-DOMAINS.vagary.${key}`, data);
const FLAG = "flags.acks-extras.vagaries";
/** A board's entries, the first of which leaves it to the die. */
const entriesOn = async (/** @type {Locator} */ board, /** @type {string} */ name) => (await Promise.all((await board.locator(`select[name="${name}"] option`).all()).map((one) => one.getAttribute("value")))).flatMap((value) => (value === null || value === "" ? [] : [value]));
const rollOnce = (/** @type {Locator} */ board) => board.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }).click();

/**
 * Throw every entry of a kind by hand, one after another, and answer how many there were.
 * @param {Page} judge
 * @param {Locator} press
 * @param {string} title
 * @param {string} source what the table is imported from
 */
async function throwEach(judge, press, title, source = "the vagaries of the Judges Journal") {
  const first = await opens(press, "right");
  const ids = await entriesOn(first, "entry");
  await shut(first);
  if (ids.length === 0) blocked(`needs import: ${source}`);
  for (const id of ids) {
    const before = await cardsHolding(judge);
    const board = await opens(press, "right");
    await board.locator('select[name="entry"]').selectOption(id);
    await rollOnce(board);
    await expect.poll(() => cardsHolding(judge), { message: `${title}: ${id}` }).toBeGreaterThan(before);
    await expect(await card(judge, title)).toBeVisible();
  }
  return ids.length;
}

test("every vagary of recruitment is thrown from the realm's month, and what lasts is changed and ended in its window @corpus", { annotation: { type: "replaces", description: "jj-r1684" } }, async ({ judge, ledger }) => {
  test.slow();
  const ruler = await ledger.create("Actor", { name: "Osric of Reed", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain", system: { rulerUuid: ruler.uuid } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "realmMonth");
  await sheet.locator('[data-action="realmRecruiting"]').first().click();
  const press = sheet.locator('[data-action="realmVagaries"][data-uuid]').first();
  expect(await throwEach(judge, press, V("title.recruitment"))).toBeGreaterThan(1);
  const forces = sheet.locator('[data-action="realmForces"][data-uuid]').first();
  await expect.poll(() => forces.isVisible()).toBe(true);
  const win = await opens(forces);
  const rows = win.locator("[data-vagary]");
  const held = await rows.count();
  expect(held).toBeGreaterThan(0);
  await rows.first().locator('[data-field="name"]').fill("Rain of frogs");
  await rows.first().locator('[data-field="name"]').press("Tab");
  await stored(judge, uuid, `${FLAG}.rows.0.name`).toBe("Rain of frogs");
  await rows.first().locator('[data-field="more"]').selectOption({ index: 1 });
  await expect(rows.first().locator('[data-field="effect"]').first()).toBeVisible();
  await rows.first().locator('[data-action="vagaryEnd"]').click();
  await expect(rows).toHaveCount(held - 1);
});

test("a vagary of peace is owed as a month is run only while its switch is on, and every one is thrown from the domain's Events @corpus", { annotation: { type: "replaces", description: "vop-1" } }, async ({ judge, ledger }) => {
  test.slow();
  const ruler = await ledger.create("Actor", { name: "Osric of Reed", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain", system: { rulerUuid: ruler.uuid, territory: [{ label: "Reedmoor", count: 2, families: 400 }] } });
  const sheet = await openSheet(judge, uuid);
  const was = await putSetting(judge, "acks-extras", "peaceVagaries", false);
  try {
    await tab(sheet, "month");
    const before = await cardsHolding(judge, V("title.peace"));
    await sheet.locator('[data-action="runMonth"]').first().click();
    await stored(judge, uuid, "system.months.length").toBe(1);
    expect(await cardsHolding(judge, V("title.peace"))).toBe(before);
    await putSetting(judge, "acks-extras", "peaceVagaries", true);
    await advanceMonths(judge, 1);
    await sheet.locator('[data-action="runMonth"]').first().click();
    await expect.poll(() => cardsHolding(judge, V("title.peace"))).toBeGreaterThan(before);
  } finally {
    await putSetting(judge, "acks-extras", "peaceVagaries", was);
  }
  await tab(sheet, "events");
  expect(await throwEach(judge, sheet.locator('[data-action="domainPeace"]'), V("title.peace"), "the Vagaries of Peace article")).toBeGreaterThan(1);
  const win = await opens(sheet.locator('[data-action="realmForces"]').first());
  await expect(win.locator("[data-vagary]").first()).toBeVisible();
});

test("every vagary of war is thrown from an army's window, and a week's falls due as the clock moves only while its switch is on @corpus", { annotation: { type: "replaces", description: "jj-r1684" } }, async ({ judge, ledger }) => {
  test.slow();
  const foe = await ledger.create("Actor", { name: "Eel host", type: "acks-extras.group" });
  const { uuid } = await ledger.create("Actor", { name: "Reed host", type: "acks-extras.group" });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "unit");
  const win = await opens(sheet.locator('[data-action="armyVagaries"]'));
  await pickFrom(win.locator('[data-field="foe"]'), foe.uuid);
  await stored(judge, uuid, `${FLAG}.foe`).toBe(foe.uuid);
  expect(await throwEach(judge, win.locator('[data-action="vagaryRoll"]'), V("title.war"))).toBeGreaterThan(1);
  await win.locator('[data-field="where"]').selectOption("besieged");
  await stored(judge, uuid, `${FLAG}.where`).toBe("besieged");
  const was = await putSetting(judge, "acks-extras", "automateWarVagaries", false);
  try {
    const still = await cardsHolding(judge, V("title.war"));
    await advanceMonths(judge, 1);
    await putSetting(judge, "acks-extras", "automateWarVagaries", true);
    await advanceMonths(judge, 1);
    await expect.poll(() => cardsHolding(judge, V("title.war"))).toBeGreaterThan(still);
  } finally {
    await putSetting(judge, "acks-extras", "automateWarVagaries", was);
  }
});

test("a foray's vagaries are posted with it, and the fight on screen throws each round's @corpus", { annotation: { type: "replaces", description: "jj-r1684" } }, async ({ judge, ledger }) => {
  test.slow();
  const unit = (/** @type {string} */ id, /** @type {"a" | "b"} */ side) => ({ id, side, name: `${side} foot`, kind: "infantry", troops: 60, br: 2, zone: "center" });
  const { uuid } = await ledger.create("Actor", { name: "Reedmoor", type: "acks-extras.location", system: { battles: [{ id: "reedmoorfight001", name: "Reedmoor", stage: "fight", units: [unit("reedmoorunit0001", "a"), unit("reedmoorunit0002", "b")] }] } });
  const heron = await ledger.create("Actor", { name: "Heron", type: "character", system: { hp: { value: 200, max: 200 } } });
  const scene = await ledger.create("Scene", { name: "Reedmoor field", width: 1000, height: 1000 });
  const combat = await ledger.create("Combat", { scene: scene.id, active: true });
  // The system throws surprise for both sides, so each has somebody on it.
  const eel = await ledger.create("Actor", { name: "Marsh eel", type: "monster", system: { hp: { value: 200, max: 200 } } });
  for (const [actor, disposition, x] of /** @type {const} */ ([[heron, play.FRIENDLY, 300], [eel, play.HOSTILE, 700]])) {
    const token = await ledger.create("Token", { name: actor.name, actorId: actor.id, actorLink: true, disposition, x, y: 300 }, { parent: scene.uuid });
    await ledger.create("Combatant", { tokenId: token.id, sceneId: scene.id, actorId: actor.id }, { parent: combat.uuid });
  }
  await viewScene(judge, scene.id);
  /** @type {(key: string) => Promise<void>} Press the tracker's button of this core wording. */
  const press = async (key) => (await sidebarTab(judge, "combat")).getByRole("button", { name: await coreLabel(judge, key), exact: true }).click();
  await press("COMBAT.Begin");
  // The system asks how the sides meet, then whether everybody has declared, before the first round.
  await judge.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
  await judge.locator('button[data-action="yes"]').click();
  await stored(judge, combat.uuid, "round").toBe(1);
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "battles");
  const heroic = sheet.locator('[data-action="battleForay"]');
  if (await heroic.count() === 0) blocked("needs import: the battle tables");
  const first = await opens(heroic);
  const ids = await entriesOn(first, "vagary");
  await shut(first);
  if (ids.length === 0) blocked("needs import: the vagaries of the Judges Journal");
  for (const id of ids) {
    const board = await opens(heroic);
    await board.locator('[name="vagary"]').selectOption(id);
    await board.locator('[name="vagaries"]').fill("1");
    const before = await cardsHolding(judge);
    const titled = await cardsHolding(judge, V("title.battle"));
    await rollOnce(board);
    // The vagary's card and the foray's own; what the vagary before it throws into the round can post later than its press.
    await expect.poll(() => cardsHolding(judge, V("title.battle")), { message: id }).toBe(titled + 1);
    await expect.poll(() => cardsHolding(judge), { message: id }).toBeGreaterThanOrEqual(before + 2);
    const posted = await card(judge, V("title.battle"));
    const follow = posted.getByRole("button", { name: V("press.follow") });
    if (await follow.count() > 0) await follow.click();
  }
  await stored(judge, combat.uuid, "flags.acks-extras.forayVagaries.length").toBeGreaterThan(5);
  await press("COMBAT.RoundNext");
  await expect(await card(judge, V("battle.arrive", { n: "2" }))).toBeVisible();
  // Ended before the scene's token is taken away.
  await press("COMBAT.End");
  await judge.locator('button[data-action="yes"]').click();
});
