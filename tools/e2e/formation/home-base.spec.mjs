// @ts-check
/**
 * The party's home base: a camp set up beside the party with a guard, gear left
 * there, the way back measured, a member sent for a thing, the guards' own
 * stores and light, the wandering monster's throw, the guards on the map, the
 * base moved, everyone gathered in; the same with a wagon, set up from the party
 * and from the wagon; and what a player may press.
 */
import { test, expect, live, play, stage } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, OBSERVER, OWNER, blocked, chat, countOf, drag, faces, field, label, openSheet, opens, party, person, pickFrom, playerIds, posts, provision, put,
  rollOnce, tab, tagOf, tokensOn, told, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: the home base" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ made: Made & { sheet: Locator }, scene: Made, token: Made, guard: Made, runner: Made, rope: Made, base: () => Promise<Locator> }} Camp */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const B = (key, data) => label(`ACKS-FORMATION.base.${key}`, data);
const ONCE = '[data-action="once"]';
const COMMON = ["baseStay", "baseSend", "baseGear"];
const JUDGE_ONLY = ["baseStand", "baseMove", "baseEncounter", "baseGather"];

/** @type {(judge: Page, ledger: Ledger, tag: string, wagon?: boolean) => Promise<Camp>} A party of three on a map, with rope to leave, the player owning its runner. */
async function company(judge, ledger, tag, wagon = false) {
  const { player } = await playerIds(judge);
  const guard = await person(ledger, `Reed guard ${tag}`);
  const runner = await person(ledger, `Reed runner ${tag}`, {}, { ownership: { default: OBSERVER, [player]: OWNER } });
  const third = await person(ledger, `Reed marcher ${tag}`);
  await put(judge, guard.uuid, { "ownership.default": 0 });
  await put(judge, third.uuid, { "ownership.default": 0 });
  const rope = await ledger.create("Item", { name: `Reed rope ${tag}`, type: "item", system: { weight6: 6, quantity: 3 } }, { parent: runner.uuid });
  const people = [guard, runner, third];
  if (wagon) people.push(await ledger.create("Actor", { name: `Reed wagon ${tag}`, type: "acks-extras.vehicle", system: { kind: "land" } }));
  const made = await party(judge, ledger, `Reed camp ${tag}`, people);
  const { scene, tokens: [token] } = await field(judge, ledger, `Reed deep ${tag}`, [{ actor: made, column: 5, row: 5, side: FRIENDLY }]);
  if (!token) throw new Error("the party has no token");
  const base = async () => {
    const sheet = await openSheet(judge, made.uuid);
    await tab(sheet, "base");
    return sheet.locator(':is(section, div)[data-tab="base"]:visible');
  };
  return { made, scene, token, guard, runner, rope, base };
}

/** @type {(at: Camp, how?: { wagon?: boolean }) => Promise<void>} Set the base up with the guard left at it. */
async function setUp({ base, guard }, { wagon = false } = {}) {
  const page = await base();
  const asks = await opens(page.locator('[data-action="baseSetUp"]'));
  await pickFrom(asks.locator('select[name="vehicle"]'), wagon ? { index: 0 } : "");
  await asks.locator(`input[name="stay.${guard.id}"]`).check();
  await asks.locator(ONCE).click();
  await expect(asks).toHaveCount(0);
  await expect(page.locator(`[data-action="baseBring"][data-actor-id="${guard.id}"]`)).toBeVisible();
}

/** @type {(page: Locator, ask: { who?: string, things?: Record<string, number>, there?: number, back?: number }, action: string) => Promise<void>} Name the member on the board that asks for one, then fill the next. */
async function answers(page, { who, things = {}, there, back }, action) {
  let asks = await opens(page.locator(`[data-action="${action}"]`));
  const first = asks.locator('select[name="who"]');
  if (who && await first.count()) {
    await pickFrom(first, who);
    await asks.locator(ONCE).click();
    asks = page.page().locator("dialog.application").filter({ has: page.page().locator('input[name^="n."]') });
    await expect(asks).toBeVisible();
  }
  for (const [name, n] of Object.entries(things)) await asks.locator("div:has(> label)").filter({ hasText: name }).locator('input[name^="n."]').fill(String(n));
  if (there) await asks.locator('input[name="there"]').fill(String(there));
  if (back) await asks.locator('input[name="back"]').fill(String(back));
  await asks.locator(ONCE).click();
}

test("a camp keeps a guard and gear, says how far off it is, sends a member back for a thing and gathers everyone in", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const at = await company(judge, ledger, tag);
  const { made, scene, token, guard, runner, rope, base } = at;
  const load = async () => Number(await worked(judge, runner.uuid, "system.encumbrance.value"));
  const before = await load();
  await stage("set up", async () => {
    await setUp(at);
    expect(await tokensOn(judge, scene.uuid)).toHaveLength(2);
    await tab(made.sheet, "order");
    await expect(made.sheet.getByText(guard.name).filter({ visible: true }).first()).toBeVisible();
    await expect(made.sheet.locator(`li[data-actor-id="${guard.id}"] [data-action="toggleDetach"]`), "out of the marching order").toHaveCount(0);
  });
  await stage("leave gear", async () => {
    await answers(await base(), { who: runner.id, things: { [rope.name]: 2 } }, "baseGear");
    await expect.poll(() => countOf(judge, runner.uuid, rope.name)).toBe(1);
    await expect.poll(load).toBeLessThan(before);
    const page = await base();
    const camp = await opens(page.locator('[data-action="baseOpen"][data-uuid]').first());
    await expect(camp).toContainText(rope.name);
    await camp.locator('[data-action="close"]').first().click();
  });
  await stage("walk away", async () => {
    await drag(judge, token.uuid, { x: 1500, y: 500 });
    // The camp stands in the square on the party's right, so ten squares' walk leaves nine between them.
    await expect(await base()).toContainText(B("feetBack", { n: 45 }));
  });
  await stage("send someone back", async () => {
    await answers(await base(), { who: runner.id, things: { [rope.name]: 1 }, there: 1, back: 1 }, "baseSend");
    const page = await base();
    await expect(page.locator(`[data-action="baseBring"][data-actor-id="${runner.id}"]`)).toBeVisible();
    await tab(made.sheet, "mode");
    const press = made.sheet.locator('[data-action="advanceTurn"]:visible').first();
    await press.click();
    await press.click();
    await expect((await base()).locator(`[data-action="baseBring"][data-actor-id="${runner.id}"]`)).toHaveCount(0);
    await expect.poll(() => countOf(judge, runner.uuid, rope.name), "it comes back with one of the two left there").toBe(2);
  });
  await stage("the guards on the map and off, and the base moved", async () => {
    const page = await base();
    const stand = page.locator('[data-action="baseStand"]');
    await expect(stand).toHaveText(B("standOut"));
    await stand.click();
    await expect.poll(async () => (await tokensOn(judge, scene.uuid)).some(({ actorId }) => actorId === guard.id)).toBe(true);
    await expect(stand).toHaveText(B("standIn"));
    await stand.click();
    await expect.poll(async () => (await tokensOn(judge, scene.uuid)).some(({ actorId }) => actorId === guard.id)).toBe(false);
    await page.locator('[data-action="baseMove"]').click();
    await expect(page, "beside the party again").toContainText(new RegExp(`(?<!\\d)${B("feetBack", { n: 5 })}`, "u"));
  });
  await stage("gather in", async () => {
    const page = await base();
    const asks = await opens(page.locator('[data-action="baseGather"]'));
    await asks.locator('input[name="stores"]').setChecked(true);
    await asks.locator(ONCE).click();
    await expect(page.locator('[data-action="baseSetUp"]')).toBeVisible();
    expect(await tokensOn(judge, scene.uuid)).toHaveLength(1);
    await tab(made.sheet, "order");
    await expect(made.sheet.locator(`li[data-actor-id="${guard.id}"]`)).toBeVisible();
  });
});

test("the guard eats from its own pack and the base's stores alone, and its torch burns down there @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const at = await company(judge, ledger, tag);
  await ledger.create("Item", provision(`Reed bread ${tag}`, "food", 5), { parent: at.guard.uuid });
  await ledger.create("Item", provision(`Reed cheese ${tag}`, "food", 5), { parent: at.runner.uuid });
  await ledger.create("Item", { name: "Torch", type: "item", system: { quantity: 2 } }, { parent: at.guard.uuid });
  const sheet = await openSheet(judge, at.made.uuid);
  await tab(sheet, "kit");
  await pickFrom(sheet.locator('[data-pick="lightType"]'), "torch");
  await pickFrom(sheet.locator('[data-pick="lightBearer"]'), at.guard.id);
  await sheet.locator('[data-action="addLight"]').click();
  const light = sheet.locator("[data-light-id]").filter({ hasText: at.guard.name });
  await expect(light).toBeVisible();
  const left = () => light.locator("[data-tooltip-text]").first().innerText();
  const burned = await left();
  if (!/\d/u.test(burned)) blocked("needs import: the Revised Rulebook's light sources (a torch's turns)");
  await setUp(at);
  await tab(sheet, "mode");
  await sheet.locator('[data-action="advanceTurn"]:visible').first().click();
  await tab(sheet, "kit");
  await expect.poll(left).not.toBe(burned);
  await sheet.locator('[data-action="consumeRations"]').first().click();
  await expect.poll(() => countOf(judge, at.guard.uuid, `Reed bread ${tag}`)).toBe(4);
  await expect.poll(() => countOf(judge, at.runner.uuid, `Reed cheese ${tag}`)).toBeLessThan(5);
});

test("a wandering monster at the base is thrown at a click, and a right click opens its target @corpus", NEW, async ({ judge, ledger }) => {
  const at = await company(judge, ledger, tagOf());
  await setUp(at);
  const page = await at.base();
  const press = page.locator('[data-action="baseEncounter"]');
  const asks = await opens(press, "right");
  await asks.locator('input[name="target"]').fill("2");
  await faces(judge, [[6, 6]]);
  const before = await chat(judge).count();
  await rollOnce(asks);
  const missing = told(judge, B("noFigures"));
  await expect.poll(async () => (await missing.count()) + (await chat(judge).count()) - before).toBeGreaterThan(0);
  expect(await missing.count(), "the Judges Journal's wandering monsters are imported").toBe(0);
  // One card for the throw and one for the monster it met.
  await expect(chat(judge, at.made.name)).toHaveCount(2);
  await expect(chat(judge, at.made.name).last()).toContainText(label("ACKS-FORMATION.chat.encounterTriggered"));
  // A throw that meets nothing posts its own card alone.
  await faces(judge, [[1, 6]]);
  await posts(judge, at.made.name, () => press.click());
});

test("a wagon is a base from Set up and from its own Deploy, and is packed up again", NEW, async ({ judge, ledger }) => {
  const at = await company(judge, ledger, tagOf(), true);
  const page = await at.base();
  const ends = async () => {
    const asks = await opens(page.locator('[data-action="baseGather"]'));
    await asks.locator(ONCE).click();
    await expect(page.locator('[data-action="baseSetUp"]')).toBeVisible();
  };
  await setUp(at, { wagon: true });
  await expect(page).toContainText("wagon");
  await ends();
  await tab(at.made.sheet, "order");
  await at.made.sheet.locator('[data-action="trainDeploy"]').first().click();
  await expect((await at.base()).locator('[data-action="baseGather"]')).toBeVisible();
  await ends();
});

test("a player leaves, sends and brings back only its own characters, and has none of the Judge's presses at the base", NEW, async ({ judge, player, ledger }) => {
  const at = await company(judge, ledger, tagOf());
  await setUp(at);
  const sheet = await openSheet(player, at.made.uuid);
  await tab(sheet, "base");
  const page = sheet.locator(':is(section, div)[data-tab="base"]:visible');
  for (const action of COMMON) await expect(page.locator(`[data-action="${action}"]`)).toBeVisible();
  for (const action of JUDGE_ONLY) await expect(page.locator(`[data-action="${action}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-action="baseBring"][data-actor-id="${at.guard.id}"]`)).toHaveCount(0);
  const stays = await opens(page.locator('[data-action="baseStay"]'));
  await expect(stays.locator('input[name^="stay."]')).toHaveCount(1);
  await stays.locator(`input[name="stay.${at.runner.id}"]`).check();
  await stays.locator(ONCE).click();
  const bring = page.locator(`[data-action="baseBring"][data-actor-id="${at.runner.id}"]`);
  await expect(bring).toBeVisible();
  await bring.click();
  await expect(bring).toHaveCount(0);
});
