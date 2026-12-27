// @ts-check
/**
 * What keeping a gladiator school comes to over time, each a case somebody who
 * knew only the books and the guide thought would break: how a training ends
 * and when, a price that is the whole purse, the staff a yard needs at each
 * size, months owed after the yard changed, a clock turned back, absurd terms,
 * a payment pressed on two seats, one keeper of two schools, copies, a fighter's
 * own sheet against the yard, a month's end, a yard of a hundred, and what each
 * player sees. Every document is the test's own.
 */
// owner-asked: "For clarity the must pass list includes antagonistic tests"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(win: Locator) => Locator} shownPage
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, uuid: string, data: object) => Promise<string>} refusedWrite
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {typeof import("../by-hand-school.mjs")} ring
 * @property {typeof import("../school-kit.mjs")} yard
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, openSheet, opens, shownPage, stored, tab, advanceMonths, removeDoc, refusedWrite, cardsHolding, ring, yard } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "the antagonist's cases on running a school, which only a reading of the code answered" } };
const NOBODY = Object.freeze({ id: "", uuid: "", name: "" });
const DAY = 86_400;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.school.${key}`, data);
const { board, holds, keep, pageOf, rentOut, ringOf, schoolOf, setTerm, townFigure } = yard;
/** @type {(n: number) => { name: string }[]} So many fighters nobody has made actors of. */
const crowd = (n) => Array.from({ length: n }, (_, i) => ({ name: `Gladiator ${i + 1}` }));
/** @type {(role: string, count: number, wage?: number) => object} */
const staffRow = (role, count, wage = 0) => ({ id: `reedstaff${role}`.padEnd(16, "0").slice(0, 16), role, name: role, count, wage });

test("a training ends as its throw says, a poor candidate's by their own figure, and moves no coin", NEW, async ({ judge, ledger }) => {
  const throws = /** @type {const} */ ([["the last that fails", 2, false, "out"], ["the first that passes", 3, false, "ready"], ["a poor candidate, the last that fails", 7, true, "out"], ["a poor candidate, the first that passes", 8, true, "ready"]]);
  const { house, keeper, fighters } = await schoolOf(ledger, throws.map(([, , unfit]) => ({ state: "training", unfit })), { terms: { gradFail: 2, gradFailUnfit: 7 } });
  const win = await pageOf(judge, house);
  for (const [i, [what, face, , state]] of throws.entries()) {
    await test.step(what, async () => {
      await tab(win, "terms");
      await setTerm(judge, win, house, "gradRoll", `1d1 + ${face - 1}`);
      await tab(win, "yard");
      const panel = await ring.pickFighter(win, fighters[i]?.uuid ?? "");
      await panel.locator('[data-action="finishTraining"]').click();
      await stored(judge, house.uuid, `system.school.fighters.${i}.state`).toBe(state);
    });
  }
  await holds(judge, keeper, 200);
});

test("a player takes a trainee for the whole purse, is refused the next, and nothing is half made", NEW, async ({ judge, player, ledger }) => {
  const { house, keeper, tag } = await schoolOf(ledger, [], { gp: 30, terms: { candidate: 20, kit: 10, months: 7.5 } });
  const names = [`Flint ${tag}`, `Bramble ${tag}`];
  const made = async () => (await ring.actorsNamed(judge, names)).toSorted((one, other) => one.name.localeCompare(other.name));
  try {
    const win = await pageOf(player, house);
    for (const name of names) {
      const asked = await opens(win.getByRole("button", { name: L("takeTrainee") }));
      await expect(asked).toContainText("30");
      await asked.locator('input[name="name"]').fill(name);
      await keep(asked);
      if (name === names[0]) await stored(judge, house.uuid, "system.school.fighters").toHaveLength(1);
    }
    await expect(player.locator("#notifications")).toContainText(L("refused.purse"));
    await stored(judge, house.uuid, "system.school.fighters").toHaveLength(1);
    await holds(judge, keeper, 0);
    expect((await made()).map(({ name }) => name)).toEqual([names[0]]);

    // Half a month counts, and a term changed later does not move who is in training already.
    const ready = async () => Number(/** @type {{ system: { school: { fighters: { ready: number }[] } } }} */ (/** @type {unknown} */ (await ring.sourceOf(judge, house.uuid))).system.school.fighters[0]?.ready);
    const ends = await ready();
    const days = (ends - await ring.nowOf(judge)) / DAY;
    expect(days).toBeGreaterThan(215);
    expect(days).toBeLessThan(240);
    const theirs = await pageOf(judge, house, "terms");
    await setTerm(judge, theirs, house, "months", 6);
    expect(await ready()).toBe(ends);
    await expect(win.locator('[data-action="finishTraining"]')).toBeDisabled();
    await tab(theirs, "yard");
    await expect(theirs.locator('[data-action="finishTraining"]')).not.toHaveClass(/is-locked/u);
  } finally {
    for (const { uuid } of await made()) await ledger.track(uuid, "Actor");
  }
});

test("the staff a yard needs steps up one past each full load, those in training counted and the gone not", NEW, async ({ player, ledger }) => {
  const terms = { perTrainer: 4, perGuard: 10, perHealer: 30, perMaster: 50 };
  /** @type {[string, object[], number, number, number, number][]} what stands in the yard, then the trainers, guards, healers and masters it needs */
  const yards = [
    ["nobody", [], 0, 0, 0, 0], ["one", crowd(1), 1, 1, 1, 1], ["a full load of a trainer", crowd(4), 1, 1, 1, 1], ["one past it", crowd(5), 2, 1, 1, 1],
    ["one past a guard's", crowd(11), 3, 2, 1, 1], ["a healer's full load", crowd(30), 8, 3, 1, 1], ["one past a healer's", crowd(31), 8, 4, 2, 1], ["one past a master's", crowd(51), 13, 6, 2, 2],
    ["four and a trainee, with one slain and one who failed", [...crowd(4), { name: "Rush", state: "training" }, { name: "Sedge", state: "dead" }, { name: "Fern", state: "out" }], 2, 1, 1, 1],
  ];
  for (const [what, rows, trainer, guard, healer, master] of yards) {
    await test.step(what, async () => {
      const { house } = await schoolOf(ledger, /** @type {{ name: string }[]} */ (rows), { terms });
      const win = await pageOf(player, house, "staff");
      for (const [role, need] of Object.entries({ trainer, guard, healer, master })) await expect(win.locator(`[data-role="${role}"]`)).toContainText(L("have", { have: 0, need }));
      await win.locator('[data-action="close"]').first().click();
    });
  }
  await test.step("one healer where two are needed", async () => {
    const { house } = await schoolOf(ledger, crowd(31), { terms: { ...terms, healEach: 3 }, school: { staff: [staffRow("healer", 1, 40), staffRow("trainer", 8), staffRow("guard", 4), staffRow("master", 1)] } });
    const win = await pageOf(player, house, "staff");
    await expect(win.locator("[data-role]").getByText(L("short"))).toHaveCount(1);
    await tab(win, "money");
    // The healer's wage and no visiting fee beside it.
    await expect(shownPage(win)).not.toContainText(L("eachOf", { n: 31, gp: 3 }));
    await expect(shownPage(win)).toContainText(L("eachOf", { n: 1, gp: 40 }));
  });
});

test("months owed are one payment at today's yard, every sum of it the Judge's to change", NEW, async ({ judge, ledger }) => {
  const now = await ring.nowOf(judge);
  const { house, keeper, fighters: [, heron = NOBODY] } = await schoolOf(ledger, [{}, {}, {}], { terms: { upkeep: 4, healEach: 1 }, school: { staff: [staffRow("trainer", 2, 5)] }, system: { paidTo: now } });
  await advanceMonths(judge, 1);
  const win = await pageOf(judge, house);
  const pay = win.locator('[data-action="payMonth"]');
  await rentOut(win, heron.uuid, { fate: "slain", rent: 0 });
  await advanceMonths(judge, 1);
  await tab(win, "money");
  // Two at five each, and ten in wages, for two months.
  await expect(pay).toHaveText(L("payMonths.other", { n: 2, gp: 40 }));
  const bill = await opens(pay, "right");
  await expect(bill).toContainText(L("payFrom", { fighters: 2, gp: 20 }));
  for (const [part, gp] of [["upkeep", "16"], ["wages", "20"], ["healer", "4"]]) await expect(bill.locator(`[name="${part}"]`)).toHaveValue(gp ?? "");
  // The month the slain one still ate in.
  await bill.locator('[name="upkeep"]').fill("20");
  await keep(bill);
  await holds(judge, keeper, 156);
  await expect(pay).toHaveText(L("payNone"));
  await advanceMonths(judge, 1);
  await expect(pay).toHaveText(L("payMonths.one", { n: 1, gp: 20 }));
});

test("a school first opened owes nothing, nor does one paid up to a day still to come", NEW, async ({ judge, ledger }) => {
  const now = await ring.nowOf(judge);
  const terms = { upkeep: 4 };
  const { house } = await schoolOf(ledger, [{}], { terms });
  const win = await pageOf(judge, house, "money");
  await stored(judge, house.uuid, "system.paidTo").toBe(now);
  await expect(win.locator('[data-action="payMonth"]')).toHaveClass(/is-locked/u);
  // As after a payment and a clock turned back forty days.
  const { house: early, keeper } = await schoolOf(ledger, [{}], { terms, system: { paidTo: now + 40 * DAY } });
  const other = await pageOf(judge, early, "money");
  const pay = other.locator('[data-action="payMonth"]');
  await expect(pay).toHaveClass(/is-locked/u);
  await advanceMonths(judge, 1);
  await expect(win.locator('[data-action="payMonth"]')).toHaveText(L("payMonths.one", { n: 1, gp: 4 }));
  await expect(pay).toHaveClass(/is-locked/u);
  // A plain press does nothing: the purse is whole when the right click's sum comes out of it.
  await pay.click();
  await holds(judge, keeper, 200);
  const bill = await opens(pay, "right");
  await bill.locator('[name="upkeep"]').fill("7");
  await keep(bill);
  await holds(judge, keeper, 193);
  await stored(judge, early.uuid, "system.paidTo").toBe(now + 40 * DAY);
});

test("absurd terms are refused as they are typed or do no harm, and never break a sum", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{ worth: 45 }], { terms: { roundTo: 5, perTrainer: 5 } });
  const win = await pageOf(judge, house, "terms");
  /** @type {(rent: string, prize: string) => Promise<void>} */
  const reads = async (rent, prize) => {
    await tab(win, "yard");
    const asked = await opens(win.locator('[data-action="rentOut"]'), "right");
    await expect(asked.locator('[name="rent"]')).toHaveValue(rent);
    await expect(asked.locator('[name="prize"]')).toHaveValue(prize);
    await asked.locator('[data-action="close"]').first().click();
    await tab(win, "terms");
  };
  // Half of forty-five is 22.5, and a fifth of that 4.5.
  for (const [what, key, value, rent, prize] of /** @type {const} */ ([["no rounding", "roundTo", 0, "22.5", "4.5"], ["rounding left blank", "roundTo", null, "22.5", "4.5"], ["a prize above the rent", "prize", 150, "22.5", "33.75"]])) {
    await test.step(what, async () => {
      await setTerm(judge, win, house, key, value);
      await reads(rent, prize);
    });
  }
  await test.step("nobody to a trainer", async () => {
    await setTerm(judge, win, house, "perTrainer", 0);
    await tab(win, "staff");
    await expect(win.locator('[data-role="trainer"]')).not.toContainText("Infinity");
    await expect(win.locator('[data-role="trainer"]')).not.toContainText(L("short"));
    await tab(win, "terms");
  });
  await test.step("a rent below nothing", async () => {
    expect(await win.locator('input[name="system.school.terms.rent"]').getAttribute("min")).toBe("0");
    // Written past the field, it is raised to nothing: Foundry holds a number to its least value.
    expect(await refusedWrite(judge, house.uuid, { "system.school.terms.rent": -60 })).toBe("");
    await stored(judge, house.uuid, "system.school.terms.rent").toBe(0);
    await setTerm(judge, win, house, "rent", 50);
  });
  await test.step("beaten below slain", async () => {
    for (const [key, value] of /** @type {const} */ ([["prize", 20], ["roundTo", 5], ["slain", 5], ["lost", 2], ["fateRoll", "1d1 + 5"]])) await setTerm(judge, win, house, key, value);
    await tab(win, "yard");
    await rentOut(win, wren.uuid);
    // Six is past both, so it wins: a rent of twenty, a prize of five.
    await holds(judge, keeper, 215);
    await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("ready");
  });
});

test("a payment pressed on two seats at once is taken once, and so is the end of a training", NEW, async ({ judge, player, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{ state: "training" }], { terms: { upkeep: 120 }, system: { paidTo: await ring.nowOf(judge) } });
  await advanceMonths(judge, 1);
  const seats = await Promise.all([judge, player].map((page) => pageOf(page, house, "money")));
  for (const win of seats) await expect(win.locator('[data-action="payMonth"]')).toBeEnabled();
  // The seat that comes second may find the button grey already.
  await Promise.allSettled(seats.map((win) => win.locator('[data-action="payMonth"]').dispatchEvent("click", {}, { timeout: 3000 })));
  await holds(judge, keeper, 80);
  for (const win of seats) await expect(win.locator('[data-action="payMonth"]')).toHaveText(L("payNone"));
  const win = await pageOf(judge, house, "money");
  await expect(win.locator("[data-money]")).toHaveCount(1);
  await tab(win, "yard");
  const panel = await ring.pickFighter(win, wren.uuid);
  const before = await cardsHolding(judge, house.name);
  await panel.locator('[data-action="finishTraining"]').dblclick();
  await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("ready");
  await expect.poll(() => cardsHolding(judge, house.name)).toBe(before + 1);
  await holds(judge, keeper, 80);
});

test("a level without a worth is asked for, never rented as a plain fighter", NEW, async ({ judge, player, ledger }) => {
  const { house, keeper } = await schoolOf(ledger, [{}], { level: 1, terms: { rentVeteran: 80 } });
  const theirs = await pageOf(player, house);
  await theirs.locator('[data-action="rentOut"]').click();
  await expect(player.locator("#notifications")).toContainText(L("refused.askJudge"));
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(0);
  const win = await pageOf(judge, house);
  const asked = await opens(win.locator('[data-action="rentOut"]'));
  await expect(asked.locator('[name="rent"]')).toHaveValue("");
  await asked.locator('[name="rent"]').fill("75");
  await asked.locator('[name="prize"]').fill("15");
  await keep(asked);
  await holds(judge, keeper, 260);
});

test("a keeper is master of their own yard at the terms' wage, and pays two schools from one purse", NEW, async ({ judge, player, ledger }) => {
  const paidTo = await ring.nowOf(judge);
  const first = await schoolOf(ledger, [{}], { terms: { upkeep: 20, wageMaster: 130 }, system: { paidTo } });
  const second = await schoolOf(ledger, [{}], { terms: { upkeep: 120 }, system: { paidTo, leaderUuid: first.keeper.uuid } });
  const win = await pageOf(judge, first.house, "staff");
  await ring.bring(judge, first.keeper.uuid, win.locator('[data-role="master"] [data-bucket-drop]'));
  await stored(judge, first.house.uuid, "system.school.staff.0.uuid").toBe(first.keeper.uuid);
  await expect(win.locator('[data-role="master"]')).toContainText(L("eachMonth", { gp: 130 }));
  await tab(win, "money");
  // The keeper is no fighter: one is fed.
  await expect(shownPage(win)).toContainText(L("eachOf", { n: 1, gp: 20 }));
  await advanceMonths(judge, 1);
  const theirs = await pageOf(player, second.house, "money");
  const pay = theirs.locator('[data-action="payMonth"]');
  await expect(pay).toBeEnabled();
  await win.locator('[data-action="payMonth"]').click();
  await holds(judge, first.keeper, 50);
  // The other school's open window follows the purse.
  await expect(pay).toBeDisabled();
  await expect(shownPage(theirs)).toContainText(L("keptBy", { name: first.keeper.name, gp: 50 }));
});

test("a copied fighter has a record and a fate of their own", NEW, async ({ judge, ledger }) => {
  const { house, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{}]);
  const win = await pageOf(judge, house);
  await rentOut(win, wren.uuid, { fate: "won" });
  await expect(win.locator("[data-fighter]")).toContainText(L("record", { won: 1, lost: 0 }));
  const copy = await ring.copyOf(judge, wren.uuid);
  await ledger.track(copy, "Actor");
  await ring.bring(judge, copy, win.locator('[data-bucket-drop="schoolTake"]'));
  await board(judge).locator('[name="trained"]').check();
  await board(judge).locator('[name="gp"]').fill("0");
  await keep(board(judge));
  await stored(judge, house.uuid, "system.school.fighters").toHaveLength(2);
  await stored(judge, house.uuid, "system.school.fighters.1.fights").toHaveLength(0);
  await rentOut(win, copy, { fate: "slain" });
  await stored(judge, house.uuid, "system.school.fighters.1.state").toBe("dead");
  await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("ready");
  const panel = await ring.pickFighter(win, wren.uuid);
  await expect(panel).toContainText(L("record", { won: 1, lost: 0 }));
  await expect(win.locator('[data-zone="ready"]')).toContainText(wren.name);
});

test("a fighter's own sheet and the yard agree on who is dead, in bed and back again", NEW, async ({ judge, ledger }) => {
  const { house, fighters: [wren = NOBODY, heron = NOBODY] } = await schoolOf(ledger, [{}, { state: "training" }]);
  const win = await pageOf(judge, house);
  const dead = await ledger.create("ActiveEffect", { name: "Dead", statuses: ["dead"] }, { parent: wren.uuid });
  const stands = (/** @type {string} */ zone, /** @type {Made} */ who) => expect(win.locator(`[data-zone="${zone}"] [data-uuid="${who.uuid}"]`)).toHaveCount(1);
  await stands("gone", wren);
  // The yard's own word does not raise the dead.
  const panel = await ring.pickFighter(win, wren.uuid);
  const own = await opens(panel.locator('[data-action="editFighter"]'));
  await own.locator('[name="state"]').selectOption("ready");
  await keep(own);
  await stands("gone", wren);
  await removeDoc(judge, dead.uuid);
  await stands("ready", wren);
  await rentOut(win, wren.uuid, { fate: "won" });
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  // A training that ends in bed is one throw, and the fighter rests first.
  const bed = await ledger.create("ActiveEffect", { ...ring.BED }, { parent: heron.uuid });
  const training = await ring.pickFighter(win, heron.uuid);
  await training.locator('[data-action="finishTraining"]').click();
  await stands("resting", heron);
  await expect(training.locator('[data-action="finishTraining"]')).toHaveCount(0);
  await removeDoc(judge, bed.uuid);
  await stands("ready", heron);
  // One slain in a contest stays gone though their body is healed, until the Judge says otherwise.
  await rentOut(win, wren.uuid, { fate: "slain" });
  await stands("gone", wren);
  await ring.raise(judge, wren.uuid);
  await stands("gone", wren);
  await expect(panel).toContainText(L("state.dead"));
});

test("a rent counts in the month it is paid in", NEW, async ({ judge, ledger }) => {
  const town = await ringOf(ledger);
  const { house, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{}], { system: { seatUuid: town.uuid }, terms: { fund: 2, rivals: 3 } });
  const win = await pageOf(judge, house);
  await rentOut(win, wren.uuid, { fate: "won" });
  await tab(win, "money");
  // A quarter of the town's two hundred, all of it taken.
  for (const [key, gp] of [["share", "50"], ["taken", "50"], ["left", "0"]]) await expect(townFigure(win, L(`purse.${key}`))).toHaveText(gp ?? "");
  await advanceMonths(judge, 1);
  for (const [key, gp] of [["taken", "0"], ["left", "50"]]) await expect(townFigure(win, L(`purse.${key}`))).toHaveText(gp ?? "");
});

test("one of a hundred and twenty is found by name", NEW, async ({ player, ledger }) => {
  const { house } = await schoolOf(ledger, crowd(120));
  const win = await pageOf(player, house);
  const ready = win.locator('[data-zone="ready"] [data-says]');
  await expect(ready).toHaveCount(120);
  await win.locator("[data-board-filter]").fill("Gladiator 77");
  await expect(ready.filter({ visible: true })).toHaveCount(1);
  await expect(ready.filter({ visible: true })).toContainText("Gladiator 77");
});

test("a keeper's player sees all of their own school, and nothing of another's", NEW, async ({ player, ledger }) => {
  const mine = await schoolOf(ledger, [{}, {}], { terms: { upkeep: 7 } });
  const [wren = NOBODY, heron = NOBODY] = mine.fighters;
  const hid = await schoolOf(ledger, [{ uuid: wren.uuid }, { uuid: heron.uuid }], { terms: { upkeep: 7 }, own: 0, system: { members: [{ uuid: heron.uuid, name: heron.name, hidden: true, quantity: 1 }] } });
  const win = await pageOf(player, mine.house);
  for (const { name } of [wren, heron]) await expect(win.locator('[data-zone="ready"]')).toContainText(name);
  await expect(win.locator('[data-action="tab"][data-tab="terms"]')).toHaveCount(0);
  await tab(win, "money");
  await expect(shownPage(win)).toContainText(L("eachOf", { n: 2, gp: 7 }));
  const theirs = await openSheet(player, hid.house.uuid);
  await expect(theirs.locator('[data-tab="yard"], [data-tab="staff"], [data-tab="money"], [data-tab="terms"]')).toHaveCount(0);
  for (const { name } of [wren, heron]) await expect(theirs).not.toContainText(name);
});
