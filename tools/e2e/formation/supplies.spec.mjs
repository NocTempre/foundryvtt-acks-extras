// @ts-check
/**
 * What a party eats, drinks and carries: days without food and water and what
 * they cost, typed over and taken back; a member with no Constitution left told
 * to the Judge once; a day ended in a dungeon; skins filled at the water; stacks
 * of rations split, handed over and joined; a barrel; the weight of what is
 * foraged; and the two switches that leave it all to the table.
 */
import { test, expect, live, play, stage, travelMode } from "../fixtures.mjs";

live(import.meta.url);

const {
  OWNER, PART, blocked, chat, countOf, drunkTo, faces, holder, itemsOf, label, openSheet, packed, party, person, posts, postsNothing, provision, dragApart, statuses, stored,
  tab, tagOf, told, withSettings, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: hunger, water and stacks of supplies" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const W = (key, data) => label(`ACKS-FORMATION.without.${key}`, data);
const SWITCHES = { automateGoingWithout: true, automateDrinkAtWater: true, automateTableTime: false };

/** @type {(page: Page, uuids: string[], kind: string) => Promise<number>} The days of one supply several actors hold between them. */
async function daysOf(page, uuids, kind) {
  let sum = 0;
  for (const uuid of uuids) {
    for (const { system, flags } of await itemsOf(page, uuid)) {
      const held = flags["acks-extras"]?.provision;
      if (held?.kind !== kind) continue;
      const full = (system.quantity ?? 0) * (held.perUnit ?? 1);
      sum += (held.left ?? full) - (flags["acks-extras"]?.uses ?? 0);
    }
  }
  return sum;
}
/** @type {(judge: Page, ledger: Ledger, tag: string, mode: string) => Promise<{ made: Made & { sheet: Locator }, people: [Made, Made] }>} */
async function company(judge, ledger, tag, mode) {
  /** @type {[Made, Made]} */
  const people = [await person(ledger, `Reed walker ${tag}`, { scores: { con: { value: 12 } } }), await person(ledger, `Reed porter ${tag}`, { scores: { con: { value: 12 } } })];
  const made = await party(judge, ledger, `Reed column ${tag}`, people);
  await travelMode(made.sheet, mode);
  return { made, people };
}
/** @type {(sheet: Locator) => Promise<void>} */
async function endDay(sheet) {
  await tab(sheet, "mode");
  await sheet.locator('[data-action="travelEndDay"]:visible').first().click();
}
const conOf = (/** @type {Page} */ page, /** @type {Made} */ { uuid }) => worked(page, uuid, "system.scores.con.value");

test("days unfed mark the token and cost Constitution, a typed 0 takes both off, and a member with none left is told to the Judge once @corpus", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { made, people: [walker] } = await company(judge, ledger, tag, "journey");
  await withSettings(judge, SWITCHES, async () => {
    const before = Number(await conOf(judge, walker));
    await endDay(made.sheet);
    await endDay(made.sheet);
    // Pressed one on the other, both days are closed: the third has begun.
    await expect(made.sheet).toContainText(label("ACKS-FORMATION.travel.dayN", { n: 3 }));
    await expect.poll(async () => (await statuses(judge, walker.uuid)).length).toBeGreaterThan(0);
    await tab(made.sheet, "stores");
    const lost = made.sheet.locator(`[data-con-lost-for="${walker.id}"]`);
    if (Number(await lost.inputValue()) === 0) blocked("needs import: the Revised Rulebook's hunger and thirst (what a day unfed costs)");
    await expect.poll(async () => Number(await conOf(judge, walker))).toBeLessThan(before);

    await lost.fill("0");
    await lost.press("Tab");
    for (const ladder of ["nourishment", "hydration"]) await made.sheet.locator(`[data-pick="rung-${walker.id}-${ladder}"]`).selectOption({ index: 0 });
    await expect.poll(async () => Number(await conOf(judge, walker))).toBe(before);
    await expect.poll(() => statuses(judge, walker.uuid)).toEqual([]);

    // One short of the whole score, the next unfed day spends it.
    for (let day = 0; day < 2; day += 1) await endDay(made.sheet);
    await tab(made.sheet, "stores");
    await lost.fill(String(before - 1));
    await lost.press("Tab");
    await expect.poll(async () => Number(await conOf(judge, walker))).toBe(1);
    const title = W("spent.title");
    const theirs = await chat(judge, title).filter({ hasText: walker.name }).count();
    const hp = await worked(judge, walker.uuid, "system.hp.value");
    await endDay(made.sheet);
    const spent = chat(judge, title).filter({ hasText: walker.name });
    await expect(spent).toHaveCount(theirs + 1);
    await expect(spent.last()).toContainText(W("spent.judge"));
    await expect(chat(player, title).filter({ hasText: walker.name })).toHaveCount(0);
    await stored(judge, walker.uuid, "system.hp.value").toBe(hp);
    await endDay(made.sheet);
    await expect(spent).toHaveCount(theirs + 1);
  });
});

test("End day in a dungeon feeds and waters the party each time and the log says so", NEW, async ({ judge, player, ledger }) => {
  test.setTimeout(180_000);
  const tag = tagOf();
  const { made, people } = await company(judge, ledger, tag, "delve");
  for (const { uuid } of people) {
    await ledger.create("Item", provision(`Reed bread ${tag}`, "food", 6), { parent: uuid });
    await ledger.create("Item", provision(`Reed skin ${tag}`, "water", 6), { parent: uuid });
  }
  const uuids = people.map(({ uuid }) => uuid);
  const asked = player.locator("#acks-extras-table-count");
  await withSettings(judge, { automateTableTime: true }, async () => {
    for (let day = 1; day <= 2; day += 1) {
      const [food, water] = [await daysOf(judge, uuids, "food"), await daysOf(judge, uuids, "water")];
      await posts(judge, made.name, async () => {
        await endDay(made.sheet);
        await asked.locator('[data-action="yes"]').click();
        await expect(asked).toHaveCount(0, { timeout: 60_000 });
      });
      await expect.poll(() => daysOf(judge, uuids, "food"), { message: `food on day ${day}` }).toBeLessThan(food);
      await expect.poll(() => daysOf(judge, uuids, "water"), { message: `water on day ${day}` }).toBeLessThan(water);
    }
  });
});

test("with water at hand End day fills the skins; without it Refill warns first and then fills", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { made, people } = await company(judge, ledger, tag, "journey");
  const [walker] = people;
  const skin = await ledger.create("Item", provision(`Reed skin ${tag}`, "water", 4, 1, { left: 0.5 }), { parent: walker.uuid });
  const full = () => expect.poll(async () => Number(await worked(judge, skin.uuid, "flags.acks-extras.provision.left") ?? 4)).toBe(4);
  await withSettings(judge, SWITCHES, async () => {
    await tab(made.sheet, "day");
    const water = made.sheet.locator('[name="travel.camp.water"]');
    await water.check();
    await endDay(made.sheet);
    await full();
    await drunkTo(judge, skin.uuid, 0.5);
    await tab(made.sheet, "day");
    await water.uncheck();
    await tab(made.sheet, "stores");
    await made.sheet.locator('[data-action="refillVessels"]').click();
    await expect(told(judge, label("ACKS-FORMATION.camp.vessels.noWater"))).toBeVisible();
    await full();
  });
});

test("a skin half drunk and rations half eaten are split, handed over and joined with no day gained or lost", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = [await person(ledger, `Reed giver ${tag}`, {}, { ownership: { default: OWNER } }), await person(ledger, `Reed taker ${tag}`, {}, { ownership: { default: OWNER } })];
  const [giver, taker] = people;
  if (!giver || !taker) throw new Error("two to share");
  const uuids = people.map(({ uuid }) => uuid);
  for (const [name, kind, worn] of /** @type {[string, "food" | "water", object][]} */ ([
    [`Reed skins ${tag}`, "water", { left: 5 }], [`Reed loaves ${tag}`, "food", { uses: 1 }],
  ])) {
    await stage(kind, async () => {
      const stack = await ledger.create("Item", provision(name, kind, 3, 3, worn), { parent: giver.uuid });
      const total = await daysOf(judge, uuids, kind);
      const sheet = await openSheet(judge, giver.uuid);
      await tab(sheet, "equipment");
      await sheet.locator(`[data-item-id="${stack.id}"]`).first().locator('[data-action="splitStack"], [data-action="divideStack"]').first().click();
      const asks = judge.locator("dialog[open]");
      await expect.poll(async () => await asks.count() > 0 || (await itemsOf(judge, giver.uuid)).filter((one) => one.name === name).length > 1).toBe(true);
      if (await asks.count()) await asks.locator('button[data-action="ok"], button[data-action="once"], button[type="submit"]').first().click();
      await expect.poll(async () => (await itemsOf(judge, giver.uuid)).filter((one) => one.name === name).length).toBe(2);
      await expect.poll(() => daysOf(judge, uuids, kind)).toBe(total);

      const other = await openSheet(judge, taker.uuid);
      await tab(other, "equipment");
      const parts = sheet.locator("[data-item-id]").filter({ hasText: name });
      await dragApart(sheet, other);
      const carried = (/** @type {Locator} */ win) => win.locator('[data-drop="loose"]');
      const intoIt = { targetPosition: { x: 20, y: 8 } };
      await parts.last().dragTo(carried(other), intoIt);
      await expect.poll(() => countOf(judge, taker.uuid, name)).toBeGreaterThan(0);
      await expect.poll(() => daysOf(judge, uuids, kind)).toBe(total);

      await other.locator("[data-item-id]").filter({ hasText: name }).last().dragTo(carried(sheet), intoIt);
      await expect.poll(() => countOf(judge, giver.uuid, name)).toBe(3);
      const join = sheet.locator('[data-action="consolidateStack"]').first();
      if (await join.count()) await join.click();
      await expect.poll(() => daysOf(judge, uuids, kind)).toBe(total);
    });
  }
});

test("a barrel stands with the vessels until something is packed in it @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { made, people: [walker] } = await company(judge, ledger, tag, "journey");
  const barrel = await ledger.create("Item", holder("Barrel", 20), { parent: walker.uuid });
  const vessels = made.sheet.locator(PART.vessels);
  await tab(made.sheet, "stores");
  await expect(vessels).toContainText(barrel.name);
  const rations = provision(`Reed week ${tag}`, "food", 1, 7);
  await ledger.create("Item", rations, { parent: walker.uuid });
  expect(await daysOf(judge, [walker.uuid], "food"), "a week keeps its days").toBe(7);
  await ledger.create("Item", packed({ name: `Reed cloth ${tag}`, type: "item", system: { quantity: 1, weight6: 3 } }, barrel.id), { parent: walker.uuid });
  await expect(vessels.filter({ hasText: barrel.name })).toHaveCount(0);
});

test("every find of a day's foraging has a weight @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { made, people } = await company(judge, ledger, tag, "journey");
  // Work the country rolls what the day's hours were given to, so they are given first.
  await tab(made.sheet, "day");
  await made.sheet.locator('[data-action="dayKind"][data-kind="camp"]').click();
  const hours = made.sheet.locator('[name^="travel.day.slot."]');
  if (!(await hours.count())) blocked("needs import: the Revised Rulebook's rules tables (the hours a day leaves for foraging)");
  const boxes = made.sheet.locator(PART.hourBox);
  for (const work of ["forage", "hunt"].slice(0, await hours.count())) {
    await hours.first().selectOption(work);
    await expect(boxes.locator("strong").filter({ hasText: label(`ACKS-FORMATION.travel.activity.${work}`) }).first()).toBeVisible();
  }
  await tab(made.sheet, "forage");
  const kinds = made.sheet.locator('[data-tab="forage"] [data-action="forageDay"]');
  await expect(kinds.first()).toBeVisible();
  for (const kind of await kinds.all()) {
    // Every die at its best, so each throw finds something.
    await faces(judge, []);
    await kind.click();
  }
  const found = async () => (await Promise.all(people.map(({ uuid }) => itemsOf(judge, uuid)))).flat();
  await expect.poll(async () => (await found()).length).toBeGreaterThan(0);
  for (const { name, system } of await found()) expect.soft(system.weight6 ?? 0, `${name} weighs something`).toBeGreaterThan(0);
});

test("with the two supply switches off, End day costs nobody Constitution and fills no skin", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { made, people: [walker] } = await company(judge, ledger, tag, "journey");
  const skin = await ledger.create("Item", provision(`Reed skin ${tag}`, "water", 9, 1, { left: 4 }), { parent: walker.uuid });
  await withSettings(judge, { automateGoingWithout: false, automateDrinkAtWater: false, automateTableTime: false }, async () => {
    const con = await conOf(judge, walker);
    await tab(made.sheet, "day");
    await made.sheet.locator('[name="travel.camp.water"]').check();
    await postsNothing(judge, async () => {
      for (let day = 0; day < 3; day += 1) await endDay(made.sheet);
    }, W("spent.title"));
    expect(await conOf(judge, walker)).toBe(con);
    expect(await statuses(judge, walker.uuid)).toEqual([]);
    expect(Number(await worked(judge, skin.uuid, "flags.acks-extras.provision.left"))).toBeLessThanOrEqual(4);
  });
});
