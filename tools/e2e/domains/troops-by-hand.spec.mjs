// @ts-check
/**
 * The ways to troops that the guide's walk leaves out: mercenaries sought and
 * offered on a market, troops a vassal or a name sends, the button on a vassal's
 * card, the militia sent home and called back, a clanhold's warriors, and a
 * player who owns the domain. Every figure is the test's own. owner-asked:
 * "Why are there any of these left?" (the checks by hand, 2026-12-25).
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, type: string, fields?: string[]) => Promise<Row[]>} actorRows
 * @property {(why: string) => never} blocked
 */
const { expect, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, card, stored, playerIds, fillSocket, wholeOf, actorRows, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "raise-troops, step 3 of its tests to run" } };
const [OBSERVER, OWNER] = [2, 3];
/** What the treasury holds and the search costs, in gp. */
const [TREASURY, FEE] = [500, 40];
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-DOMAINS.levy.${key}`, data);
/** @typedef {{ size: { current: number }, service: { source?: string, home?: boolean, veteran?: boolean, unpaid?: boolean } }} Body */

/** @type {(page: Page, uuid: string) => Promise<Body[]>} The bodies of troops in a company. */
const bodies = async (page, uuid) => {
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(page, uuid));
  return /** @type {{ system: { stacks: Body[] } }} */ (whole).system.stacks;
};
/** @type {(page: Page, tag: string) => Promise<Row[]>} The companies a test raised, all named after its domain. */
const companies = async (page, tag) => (await actorRows(page, "acks-extras.group")).filter((row) => row.pack === null && row.name.includes(tag));

/**
 * Run a test's steps and hand the companies it raised to the ledger, whatever happened.
 * @param {{ judge: Page, ledger: Ledger, tag: string }} at
 * @param {() => Promise<void>} work
 */
async function sweeping({ judge, ledger, tag }, work) {
  try {
    await work();
  } finally {
    for (const { uuid } of await companies(judge, tag)) await ledger.track(uuid, "Actor");
  }
}

/** @type {(page: Page) => Locator} The board a press opened. */
const board = (page) => page.locator("dialog").filter({ has: page.locator('[data-action="once"]') }).last();

/** @type {(sheet: Locator, kind: string, count: number) => Promise<void>} Call up so many of a kind. */
async function callUp(sheet, kind, count) {
  const row = sheet.locator("tr").filter({ has: sheet.page().locator(`[data-action="levyCall"][data-kind="${kind}"]`) });
  await row.locator("[data-levy-count]").fill(String(count));
  await row.locator('[data-action="levyCall"]').click();
}

/** @type {(sheet: Locator) => Promise<void>} Bring in every part on its way. */
async function bringIn(sheet) {
  const joins = sheet.locator('[data-action="levyJoin"]');
  await expect(joins.first()).toBeVisible();
  while (await joins.count() > 0) {
    const left = await joins.count();
    await joins.first().click();
    await expect(joins).toHaveCount(left - 1);
  }
}

test("mercenaries are sought for a fee and wait on the largest town's market, or for a town", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ruler = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  const town = (/** @type {string} */ name, /** @type {number} */ urbanFamilies) => ledger.create("Actor", { name: `${name} ${tag}`, type: "acks-extras.location", system: { market: { urbanFamilies } } });
  const [small, large] = [await town("Reed ford", 80), await town("Reed harbor", 900)];
  const { uuid } = await ledger.create("Actor", { name: `Barony of Reed ${tag}`, type: "acks-extras.domain", system: { rulerUuid: ruler.uuid, treasuryGp: TREASURY, territory: [{ families: 1200 }] } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "troops");
  const seek = async () => {
    await sheet.locator('[data-action="levySeek"]').click();
    await board(judge).locator('input[name="troops"]').fill("12");
    await board(judge).locator('input[name="gp"]').fill(String(FEE));
    await board(judge).locator('[data-action="once"]').click();
  };
  await sweeping({ judge, ledger, tag }, async () => {
    await seek();
    await stored(judge, uuid, "system.treasuryGp").toBe(TREASURY - FEE);
    await expect(await card(judge, L("fee", { gp: FEE }))).toContainText(`Barony of Reed ${tag}`);
    // With no town, those found wait on the list for one.
    await sheet.locator('[data-action="levyJoin"]').first().click();
    await expect(sheet.locator('[data-tab="troops"]').last()).toContainText(L("waiting"));
    await expect(await card(judge, L("noTown"))).toBeVisible();
    // The domain comes to hold two towns: the larger one's market gets them.
    for (const { uuid: place } of [small, large]) {
      const win = await openSheet(judge, uuid);
      await tab(win, "places");
      await fillSocket(win.locator('[data-bucket="addPlace"]'), place);
    }
    await tab(sheet, "troops");
    await bringIn(sheet);
    // They come in as many parts as the imported table spreads them over, or in one without it.
    const found = async () => {
      /** @type {unknown} */
      const whole = JSON.parse(await wholeOf(judge, large.uuid));
      return /** @type {{ system: { market: { candidates: { kind: string, quantity: number, status: string }[] } } }} */ (whole).system.market.candidates;
    };
    await expect.poll(async () => (await found()).reduce((n, { quantity }) => n + quantity, 0)).toBe(12);
    const parts = await found();
    expect(parts.every(({ kind }) => kind === "mercenary")).toBe(true);
    await stored(judge, small.uuid, "system.market.candidates.length").toBe(0);
    const market = await openSheet(judge, large.uuid);
    await tab(market, "mercenaries");
    await expect(market.locator('[data-tab="mercenaries"] [data-candidate-id] [data-action="recruit"]')).toHaveCount(parts.length);
    // Sought and found is not hired: no company stands yet.
    expect(await companies(judge, tag)).toEqual([]);
    // Every one of them is hired from there, into a company of the ruler's.
    await play.hireUnit(judge, market, { employer: `Marcus ${tag}`, heads: { [label("ACKS-HENCHMEN.troop.lightInfantry")]: null } });
    await expect.poll(async () => (await companies(judge, tag)).length).toBe(1);
    const [company] = await companies(judge, tag);
    await expect.poll(async () => (await bodies(judge, company?.uuid ?? "")).reduce((n, { size }) => n + size.current, 0)).toBe(12);
    await expect.poll(async () => (await found()).every(({ status }) => status === "hired")).toBe(true);
  });
});

test("troops a vassal or a name sends stand in a company of their own, and the vassal's card opens the board", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ruler = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  const sender = `Sedge ${tag}`;
  const { uuid } = await ledger.create("Actor", {
    name: `Barony of Reed ${tag}`, type: "acks-extras.domain",
    system: { rulerUuid: ruler.uuid, territory: [{ families: 1200 }], arrivals: [{ id: "reedarrival00001", label: "Favor", from: sender, kind: "troops", gp: 600, dueAt: null }] },
  });
  const sheet = await openSheet(judge, uuid);
  await sweeping({ judge, ledger, tag }, async () => {
    for (const [source, count, name] of /** @type {[string, string, string][]} */ ([["vassal", "30", `Vassal pikes ${tag}`], ["follower", "20", `Name's own ${tag}`]])) {
      await tab(sheet, "troops");
      await sheet.locator('[data-action="levyMuster"]').click();
      await board(judge).locator('select[name="source"]').selectOption(source);
      await board(judge).locator("input[name=from]").fill(name);
      await board(judge).locator('input[name="troops"]').fill(count);
      await board(judge).locator('[data-action="once"]').click();
      await expect(await card(judge, L("mustered"))).toContainText(name);
      await expect.poll(async () => (await companies(judge, tag)).some((row) => row.name === name)).toBe(true);
      const made = /** @type {Row} */ ((await companies(judge, tag)).find((row) => row.name === name));
      const [body] = await bodies(judge, made.uuid);
      expect(body?.size.current).toBe(Number(count));
      // Whoever sent them pays a vassal's troops; those a name attracted draw wages.
      expect(Boolean(body?.service.unpaid)).toBe(source === "vassal");
      await expect(sheet.locator(`tr[data-uuid="${made.uuid}"]`)).toContainText(L(`source.${source}`));
    }
    // A press that names no number says so and raises nobody.
    await sheet.locator('[data-action="levyMuster"]').click();
    await board(judge).locator('input[name="troops"]').fill("0");
    await board(judge).locator('[data-action="once"]').click();
    await expect(judge.locator("#notifications")).toContainText(L("none"));
    expect(await companies(judge, tag)).toHaveLength(2);

    // The month brings what the vassal owes: the card's button opens the same board, filled in.
    await tab(sheet, "month");
    await sheet.locator('[data-action="runMonth"]').first().click();
    await stored(judge, uuid, "system.months.length").toBe(1);
    await stored(judge, uuid, "system.arrivals").toHaveLength(0);
    const sent = await card(judge, label("ACKS-DOMAINS.month.arrived.muster", { name: sender }));
    await sent.getByRole("button", { name: label("ACKS-DOMAINS.month.arrived.muster", { name: sender }) }).click();
    await expect(board(judge).locator("input[name=from]")).toHaveValue(sender);
    await board(judge).locator('input[name="troops"]').fill("15");
    await board(judge).locator('[data-action="once"]').click();
    await expect.poll(async () => (await companies(judge, tag)).some((row) => row.name === sender)).toBe(true);
  });
});

test("a player who owns the domain calls the militia, sends it home and calls it back, and a clanhold sends its warriors @corpus", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ids = await playerIds(judge);
  const mine = { ownership: { default: OBSERVER, [ids.player]: OWNER } };
  const ruler = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character", ...mine });
  const domain = (/** @type {string} */ name, /** @type {object} */ land) => ledger.create("Actor", { name: `${name} ${tag}`, type: "acks-extras.domain", ...mine, system: { rulerUuid: ruler.uuid, territory: [{ families: 1200 }], ...land } });
  const [barony, clan] = [await domain("Barony of Reed", {}), await domain("Clan of Sedge", { land: { kind: "clanhold" } })];
  const sheet = await openSheet(player, barony.uuid);
  await tab(sheet, "troops");
  const most = sheet.locator("tr").filter({ has: player.locator('[data-kind="militia"]') }).locator("td").first();
  if ((await most.innerText()).trim() === "—") blocked("needs import: the levy figures of the Revised Rulebook");
  await sweeping({ judge, ledger, tag }, async () => {
    // Militia: the player's own presses, start to end.
    await callUp(sheet, "militia", 60);
    await expect.poll(async () => await sheet.locator('[data-action="levyJoin"]').count()).toBeGreaterThan(0);
    await bringIn(sheet);
    await expect.poll(async () => (await companies(judge, tag)).length, { message: "the militia stands in a company" }).toBe(1);
    const [company] = await companies(judge, tag);
    const at = company?.uuid ?? "";
    const row = sheet.locator(`tr[data-uuid="${at}"]`);
    await expect(row).toBeVisible();
    await row.locator('[data-action="levyHome"]').click();
    await expect(row).toContainText(L("atHome"));
    await expect.poll(async () => (await bodies(judge, at)).every(({ service }) => service.home === true)).toBe(true);
    // Called back, they are on their way, and join the same body with nobody lost or doubled.
    await row.locator('[data-action="levyBack"]').click();
    await bringIn(sheet);
    await expect.poll(async () => (await bodies(judge, at)).reduce((n, { size }) => n + size.current, 0)).toBe(60);
    await expect.poll(async () => (await bodies(judge, at)).some(({ service }) => service.home === true)).toBe(false);
    // The sheet is drawn again as each part joins, one row a part until the last has.
    await expect(row).toHaveCount(1);
    await expect(row).not.toContainText(L("atHome"));
    expect(await companies(judge, tag)).toHaveLength(1);

    // A clanhold answers with its warriors alone, unpaid, its veterans apart.
    const hold = await openSheet(player, clan.uuid);
    await tab(hold, "troops");
    for (const kind of ["conscript", "militia"]) await expect(hold.locator(`[data-kind="${kind}"]`)).toHaveCount(0);
    await callUp(hold, "clanhold", 50);
    await bringIn(hold);
    await expect.poll(async () => (await companies(judge, tag)).length).toBe(2);
    const warband = /** @type {Row} */ ((await companies(judge, tag)).find(({ uuid }) => uuid !== at));
    await expect.poll(async () => {
      const came = await bodies(judge, warband.uuid);
      return { heads: came.reduce((n, { size }) => n + size.current, 0), unpaid: came.every(({ service }) => service.unpaid === true), veterans: came.filter(({ service }) => service.veteran === true).length };
    }).toEqual({ heads: 50, unpaid: true, veterans: 1 });
  });
});
