// @ts-check
/**
 * How a body is dealt with and joined, from both seats: a player asks, pays,
 * waits for the interview, faces it, sells part of a stack and sends goods off;
 * the Judge's boards change the terms once or for good; a table of the Judge's
 * decides; and with the two automations off everything goes by hand. Every
 * figure is the test's own. owner-asked: "Why are there any of these left?"
 * (the checks by hand, 2026-12-25).
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ actor: Made, row: Made | null, uuid: string }} Person */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, judge2: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void> }} Asked */
/** @typedef {{ page: () => Promise<Page>, errors: () => string[], drop: () => Promise<void> }} SeatOfCrew */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, what: string) => Promise<unknown>} look
 * @property {(page: Page) => Promise<void>} leave
 * @property {(page: Page) => Promise<void>} rejoin
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(ledger: Ledger, name: string, said: { gp?: number | null, owners?: Record<string, number> }) => Promise<Person>} person
 * @property {new (browser: import("@playwright/test").Browser) => SeatOfCrew} Crew
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, { browser: import("@playwright/test").Browser }> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, card, coin, rig, advanceDay, sidebarTab, putSetting, stored, look, leave, rejoin, playerIds, person, Crew } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "the factions' dealings by hand, slices 3 and 4" } };
const [OBSERVER, OWNER] = [2, 3];
/** What the asking costs, what a comer carries, and the share paid of a jar's worth, all in gp and hundredths. */
const [FEE, PURSE, WORTH, SHARE] = [10, 50, 20, 50];
/** The best and the worst face a die can show. */
const [HIGHEST, LOWEST] = [0, 0.999];
const TARGET = 11;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-FACTIONS.dealings.${key}`, data);
const blankService = { does: "", text: "", note: "", page: "", percent: null, friendPercent: null, alignment: "", classes: "", hidden: false };

/** @type {(ledger: Ledger, name: string, joining?: object, more?: object) => Promise<Made>} A body anybody may look at. */
const body = (ledger, name, joining = {}, more = {}) => ledger.create("Actor", {
  name, type: "acks-extras.faction", ownership: { default: OBSERVER },
  system: { joining: { fee: FEE, wait: "", waitUnit: "day", dice: "1d20", target: TARGET, title: "Oar", ...joining }, ...more },
});

/** @type {(win: Locator, actor: { uuid: string }) => Locator} The card of one who asked. */
const comer = (win, actor) => win.locator(`article[data-uuid="${actor.uuid}"]`);

/**
 * Press a control that acts for a character, and say which where the seat has several.
 * @param {Page} page
 * @param {Locator} control
 * @param {string} uuid
 * @param {"left" | "right"} [button]
 */
async function actAs(page, control, uuid, button = "left") {
  const asked = page.locator('select[name="choice"]').filter({ has: page.locator(`option[value="${uuid}"]`) });
  await control.click({ button });
  await asked.first().waitFor({ state: "attached", timeout: 3000 }).catch(() => null);
  if (await asked.count() === 0) return;
  await pickFrom(asked.first(), uuid);
  await page.locator('[data-action="ok"]').last().click();
  await expect(asked).toHaveCount(0);
}

/** @type {(page: Page, key: string) => Promise<void>} The line a refused press is told. */
const told = (page, key) => expect(page.locator("#notifications")).toContainText(L(`refused.${key}`));

/** @type {(page: Page) => Locator} The board a right click or an early press opened. */
const board = (page) => page.locator("dialog").filter({ has: page.locator('[data-action="once"]') }).last();

test("a player asks, pays once, waits, faces the interview and deals; what is hidden stays hidden", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ids = await playerIds(judge);
  const mine = await person(ledger, `Wren ${tag}`, { gp: PURSE, owners: { [ids.player]: OWNER } });
  const jars = await ledger.create("Item", { name: `Reed jar ${tag}`, type: "item", system: { cost: WORTH, quantity: 5 } }, { parent: mine.uuid });
  const secret = [`Sells the tide ${tag}`, `Owes the tide ${tag}`];
  const guild = await body(ledger, `Reed guild ${tag}`, { wait: "2" }, {
    services: [
      { ...blankService, does: "buy", text: "Buys jars", percent: SHARE },
      { ...blankService, does: "carry", text: "Carries jars", percent: 10 },
      { ...blankService, text: secret[0], hidden: true },
    ],
    duties: [{ text: "A song a month", figure: "", page: "", hidden: false }, { text: secret[1], figure: "", page: "", hidden: true }],
  });
  let sheet = await openSheet(player, guild.uuid);
  await tab(sheet, "joining");
  for (const line of secret) await expect(sheet).not.toContainText(line);
  const ask = sheet.locator('[data-action="joiningAsk"]');
  await actAs(player, ask, mine.uuid);
  await expect.poll(() => coin(judge, mine.uuid), { message: "the fee is paid" }).toBe((PURSE - FEE) * 100);
  await expect(await card(player, L("card.asks", { name: `Wren ${tag}` }))).toContainText(L("card.paid", { gp: FEE }));
  // Asked twice, paid once.
  await actAs(player, ask, mine.uuid);
  await told(player, "asked");
  await expect.poll(() => coin(judge, mine.uuid)).toBe((PURSE - FEE) * 100);
  await stored(judge, guild.uuid, "system.applicants").toHaveLength(1);
  const own = comer(sheet, mine);
  await expect(own).toContainText(L("interviewIn", { days: 2 }));
  await expect(own.locator('[data-action="joiningFace"]')).toBeDisabled();
  await advanceDay(judge);
  await advanceDay(judge);
  // The day has come: the sheet left open says so by itself.
  await expect.soft(own.locator('[data-action="joiningFace"]'), "an open sheet follows the clock").toBeEnabled({ timeout: 5000 });
  await shut(sheet);
  sheet = await openSheet(player, guild.uuid);
  await tab(sheet, "joining");
  for (const page of [judge, player]) await rig(page, HIGHEST);
  await comer(sheet, mine).locator('[data-action="joiningFace"]').click();
  await stored(judge, guild.uuid, "system.members.0").toMatchObject({ uuid: mine.uuid });
  await stored(judge, guild.uuid, "system.applicants").toHaveLength(0);

  // Two of the five are sold; the rest stay, and the share is paid.
  await tab(sheet, "services");
  for (const line of secret) await expect(sheet).not.toContainText(line);
  const before = await coin(judge, mine.uuid);
  const services = sheet.locator('[data-dealing-list="services"]');
  await actAs(player, services.locator('[data-index="0"] [data-action="serviceUse"]'), mine.uuid);
  let form = board(player);
  await pickFrom(form.locator('select[name="item"]'), jars.uuid);
  await form.locator('input[name="count"]').fill("2");
  await form.locator('[data-action="once"]').click();
  await stored(judge, jars.uuid, "system.quantity").toBe(3);
  await expect.poll(() => coin(judge, mine.uuid)).toBe(before + 2 * WORTH * SHARE);
  // Sent off, a load is paid for and stays its owner's.
  await actAs(player, services.locator('[data-index="1"] [data-action="serviceUse"]'), mine.uuid);
  form = board(player);
  await pickFrom(form.locator('select[name="item"]'), jars.uuid);
  await form.locator('input[name="count"]').fill("3");
  await form.locator('[data-action="once"]').click();
  await expect.poll(() => coin(judge, mine.uuid)).toBe(before + 2 * WORTH * SHARE - 3 * WORTH * 10);
  await stored(judge, jars.uuid, "system.quantity").toBe(3);
});

test("a purse too light is refused, and nothing is paid or written down", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const poor = await person(ledger, `Sedge ${tag}`, { gp: FEE - 1, owners: { [ids.player]: OWNER } });
  const guild = await body(ledger, `Reed guild ${tag}`);
  const sheet = await openSheet(player, guild.uuid);
  await tab(sheet, "joining");
  await actAs(player, sheet.locator('[data-action="joiningAsk"]'), poor.uuid);
  await told(player, "purse");
  await expect.poll(() => coin(judge, poor.uuid)).toBe((FEE - 1) * 100);
  await stored(judge, guild.uuid, "system.applicants").toHaveLength(0);
});

test("the Judge's boards: terms once or for good, an early throw warned of, a fee alone, and a door the Judge opens", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ids = await playerIds(judge);
  const owners = { [ids.player]: OWNER };
  const [first, second, third] = [await person(ledger, `Wren ${tag}`, { gp: PURSE, owners }), await person(ledger, `Sedge ${tag}`, { gp: PURSE, owners }), await person(ledger, `Teal ${tag}`, { gp: PURSE, owners })];
  const guild = await body(ledger, `Reed guild ${tag}`, { wait: "3" });
  const sheet = await openSheet(judge, guild.uuid);
  await tab(sheet, "joining");
  const ask = sheet.locator('[data-action="joiningAsk"]');
  // Once: another fee and wait for this one, and the body's own terms stand.
  await actAs(judge, ask, first.uuid, "right");
  let form = board(judge);
  await form.locator('input[name="fee"]').fill("4");
  await form.locator('input[name="days"]').fill("7");
  await form.locator('[data-action="once"]').click();
  await expect.poll(() => coin(judge, first.uuid)).toBe((PURSE - 4) * 100);
  await expect(comer(sheet, first)).toContainText(L("interviewIn", { days: 7 }));
  await stored(judge, guild.uuid, "system.joining.fee").toBe(FEE);
  // Saved: the body asks the new fee from now on, and nobody has asked.
  await actAs(judge, ask, second.uuid, "right");
  form = board(judge);
  await form.locator('input[name="fee"]').fill("6");
  await form.locator('[data-action="save"]').click();
  await stored(judge, guild.uuid, "system.joining.fee").toBe(6);
  await stored(judge, guild.uuid, "system.applicants").toHaveLength(1);
  // Thrown before the day, the Judge is told so first and may go on; a miss turns the comer down.
  await rig(judge, LOWEST);
  await comer(sheet, first).locator('[data-action="joiningFace"]').click();
  form = board(judge);
  await expect(form).toContainText(L("early"));
  await form.locator('[data-action="once"]').click();
  await stored(judge, guild.uuid, "system.members").toHaveLength(0);
  await expect(await card(judge, L("missed"))).toContainText(`Wren ${tag}`);

  // A fee and nothing thrown: paid and in. With a door the Judge keeps, asking waits for the Judge.
  const open = await body(ledger, `Open hall ${tag}`, { dice: "", target: null });
  const kept = await body(ledger, `Kept hall ${tag}`, { dice: "", target: null, who: "Those who can row" });
  for (const [hall, who] of /** @type {[Made, Person][]} */ ([[open, second], [kept, third]])) {
    const win = await openSheet(player, hall.uuid);
    await tab(win, "joining");
    await actAs(player, win.locator('[data-action="joiningAsk"]'), who.uuid);
    await expect.poll(() => coin(judge, who.uuid)).toBe((PURSE - FEE) * 100);
    await shut(win);
  }
  await stored(judge, open.uuid, "system.members.0").toMatchObject({ uuid: second.uuid });
  await stored(judge, kept.uuid, "system.members").toHaveLength(0);
  const win = await openSheet(judge, kept.uuid);
  await tab(win, "joining");
  await comer(win, third).locator('[data-action="joiningTakeIn"]').click();
  await stored(judge, kept.uuid, "system.members.0").toMatchObject({ uuid: third.uuid });
});

test("a table of the Judge's turns one down, keeps one waiting and takes one in, and can be put aside", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const rows = ["Sent off", "Come again", "Welcome"].map((description, i) => ({ type: "text", description, range: [i + 1, i + 1] }));
  const table = await ledger.create("RollTable", { name: `Reed answers ${tag}`, formula: "1d3", replacement: true, results: rows });
  const other = await ledger.create("RollTable", { name: `Sedge answers ${tag}`, formula: "1d3", replacement: true, results: rows });
  const guild = await body(ledger, `Reed guild ${tag}`, { fee: null, dice: "1d3", target: null });
  const sheet = await openSheet(judge, guild.uuid);
  const drop = async (/** @type {Made} */ one) => {
    // A card is read in the chat, which hides the tables: their tab is opened for each drag.
    const tables = await sidebarTab(judge, "tables");
    await tables.locator(`[data-entry-id="${one.id}"]`).dragTo(sheet.locator('[data-bucket-drop="outcomes"]'));
    await stored(judge, guild.uuid, "system.joining.tableUuid").toBe(one.uuid);
  };
  await tab(sheet, "interview");
  await drop(table);
  const leads = sheet.locator("[data-dealing-table]");
  for (const [at, does] of [[1, "refuse"], [2, "wait"], [3, "admit"]]) {
    await leads.locator(`[data-index="${at}"] [data-outcome="does"]`).selectOption(String(does));
    await expect(leads.locator(`[data-index="${at}"] [data-outcome="does"]`)).toHaveValue(String(does));
  }
  await leads.locator('[data-index="2"] [data-outcome="wait"]').fill("4");
  await leads.locator('[data-index="2"] [data-outcome="wait"]').press("Tab");
  await expect.poll(() => leads.locator('[data-index="2"] [data-outcome="wait"]').inputValue()).toBe("4");

  await tab(sheet, "joining");
  /** @type {[number, "refuse" | "wait" | "admit"][]} */
  const faces = [[LOWEST, "refuse"], [0.5, "wait"], [HIGHEST, "admit"]];
  for (const [face, led] of faces) {
    const name = `${led} ${tag}`;
    const one = await person(ledger, name, {});
    await actAs(judge, sheet.locator('[data-action="joiningAsk"]'), one.uuid);
    await rig(judge, face);
    await comer(sheet, one).locator('[data-action="joiningFace"]').click();
    await expect(await card(judge, L(`led.${led}`, { name }))).toBeVisible();
    if (led !== "wait") {
      await expect(comer(sheet, one)).toHaveCount(0);
      continue;
    }
    await expect(comer(sheet, one)).toContainText(L("answerIn", { days: 4 }));
    await comer(sheet, one).locator('[data-action="joiningTakeIn"]').click();
    await expect(comer(sheet, one)).toHaveCount(0);
  }
  await stored(judge, guild.uuid, "system.members").toHaveLength(2);

  // Another table comes with no answers of the old one, and none at all leaves the throw to a target.
  await tab(sheet, "interview");
  await sheet.locator('[data-bucket="outcomes"] [data-action="socketClear"]').click();
  await stored(judge, guild.uuid, "system.joining.tableUuid").toBe("");
  await expect(leads.locator("[data-outcome]")).toHaveCount(0);
  await drop(other);
  await stored(judge, guild.uuid, "system.joining.outcomes").toHaveLength(0);
});

test("with both automations off no coin moves and nothing is thrown, and the Judge does it by hand", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const [one, two] = [await person(ledger, `Wren ${tag}`, { gp: PURSE }), await person(ledger, `Sedge ${tag}`, { gp: PURSE })];
  const jar = await ledger.create("Item", { name: `Reed jar ${tag}`, type: "item", system: { cost: WORTH, quantity: 5 } }, { parent: one.uuid });
  const guild = await body(ledger, `Reed guild ${tag}`, { wait: "2" }, { services: [{ ...blankService, does: "buy", text: "Buys jars", percent: SHARE }] });
  const switches = ["automateJoining", "automateDealings"];
  /** @type {unknown[]} */
  const were = [];
  for (const key of switches) were.push(await putSetting(judge, "acks-extras", key, false));
  try {
    const sheet = await openSheet(judge, guild.uuid);
    await tab(sheet, "joining");
    for (const who of [one, two]) {
      await actAs(judge, sheet.locator('[data-action="joiningAsk"]'), who.uuid);
      await expect(comer(sheet, who)).toBeVisible();
      await expect(comer(sheet, who).locator('[data-action="joiningFace"]')).toHaveCount(0);
      expect(await coin(judge, who.uuid)).toBe(PURSE * 100);
    }
    await expect(await card(judge, L("card.asks", { name: `Sedge ${tag}` }))).toContainText(L("card.owes", { gp: FEE }));
    const days = comer(sheet, one).locator('[data-applicant="days"]');
    await days.fill("3");
    await days.press("Tab");
    await expect(comer(sheet, one)).toContainText(L("interviewIn", { days: 3 }));
    await comer(sheet, one).locator('[data-action="joiningTakeIn"]').click();
    await stored(judge, guild.uuid, "system.members.0").toMatchObject({ uuid: one.uuid });
    await comer(sheet, two).locator('[data-action="joiningTurnDown"]').click();
    await stored(judge, guild.uuid, "system.applicants").toHaveLength(0);
    await stored(judge, guild.uuid, "system.members").toHaveLength(1);

    await tab(sheet, "services");
    await actAs(judge, sheet.locator('[data-dealing-list="services"] [data-index="0"] [data-action="serviceUse"]'), one.uuid);
    const form = board(judge);
    await pickFrom(form.locator('select[name="item"]'), jar.uuid);
    await form.locator('[data-action="once"]').click();
    await expect(await card(judge, L("card.byHand"))).toContainText(`Wren ${tag}`);
    await stored(judge, jar.uuid, "system.quantity").toBe(5);
    expect(await coin(judge, one.uuid)).toBe(PURSE * 100);
  } finally {
    for (const [i, key] of switches.entries()) await putSetting(judge, "acks-extras", key, were[i]);
  }
});

test("two players who ask at the same moment are both written down, and with no Judge there a player is told", NEW, async ({ judge, judge2, player, ledger, browser }) => {
  test.setTimeout(900_000);
  const tag = tagOf();
  const ids = await playerIds(judge);
  const [mine, theirs] = [await person(ledger, `Wren ${tag}`, { gp: PURSE, owners: { [ids.player]: OWNER } }), await person(ledger, `Sedge ${tag}`, { gp: PURSE, owners: { [ids.trusted]: OWNER } })];
  const guild = await body(ledger, `Reed guild ${tag}`);
  const crew = new Crew(browser);
  try {
    const trusted = await crew.page();
    const press = async (/** @type {Page} */ page, /** @type {Person} */ who) => {
      const sheet = await openSheet(page, guild.uuid);
      await tab(sheet, "joining");
      return () => actAs(page, sheet.locator('[data-action="joiningAsk"]'), who.uuid);
    };
    const [first, second] = [await press(player, mine), await press(trusted, theirs)];
    await Promise.all([first(), second()]);
    await stored(judge, guild.uuid, "system.applicants").toHaveLength(2);
    for (const who of [mine, theirs]) await expect.poll(() => coin(judge, who.uuid)).toBe((PURSE - FEE) * 100);
    expect(crew.errors(), "errors the other player's page logged").toEqual([]);
  } finally {
    await crew.drop();
  }
  const late = await body(ledger, `Late guild ${tag}`);
  await leave(judge);
  await leave(judge2);
  try {
    await expect.poll(() => look(player, "activeGM")).toBeNull();
    const sheet = await openSheet(player, late.uuid);
    await tab(sheet, "joining");
    await actAs(player, sheet.locator('[data-action="joiningAsk"]'), mine.uuid);
    await expect(player.locator("#notifications")).toContainText(label("ACKS-LIB.socket.noGm"));
  } finally {
    await rejoin(judge);
    await rejoin(judge2);
  }
  await stored(judge, late.uuid, "system.applicants").toHaveLength(0);
  await expect.poll(() => coin(judge, mine.uuid)).toBe((PURSE - FEE) * 100);
});
