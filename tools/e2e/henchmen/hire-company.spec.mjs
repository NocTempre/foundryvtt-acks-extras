// @ts-check
/**
 * The ways to hire a mercenary company beside the Judge's own press with no
 * roll, which the guide walks: a player hires for their own character, those
 * asked answer the offer and the ones who refuse stay on the market, and a troop
 * of the book bills the book's wage where one the Judge made up bills what its
 * offer said. The troop, its number and its wage are the walk's own unless said.
 */
// owner-asked: "is hiring a group of mercs fixed?"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ quantity: number, status: string, refusals: object[] }} Row */
/** @typedef {{ ownership: Record<string, number>, system: { stacks: { size: { current: number } }[], market: { candidates: Row[] } } }} Kept */
const { expect, rig, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live } = /** @type {{ live: (url: string) => void }} */ (/** @type {unknown} */ (fixtures));
const { OBSERVER, OWNER, actorRows, blocked, hireUnit, label, openSheet, playerIds, printed, tagOf, wholeOf, windowWith } = play;

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

/** Dice that show their highest face, and their lowest. */
const [HIGHEST, LOWEST] = [0, 0.999];
const PIKES = "Reed pikes";
const FOOT = "lightInfantry";

/** @type {(row: object) => object} Troops on offer, found for whoever `highlightFor` names. */
const troops = (row) => ({ kind: "mercenary", name: PIKES, quantity: 5, level: 0, wageGp: 5, wageUnit: "month", status: "available", monthLong: true, ...row });
/** @type {(ledger: Ledger, name: string, candidates: object[]) => Promise<Made>} A town every seat may look at, with these troops on its market. */
const town = (ledger, name, candidates) => ledger.create("Actor", { name, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { market: { marketClassOverride: 4, candidates } } });

/** @type {(page: Page, uuid: string) => Promise<Kept>} */
const read = async (page, uuid) => {
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(page, uuid));
  return /** @type {Kept} */ (whole);
};
const strength = async (/** @type {Page} */ page, /** @type {string} */ uuid) => (await read(page, uuid)).system.stacks.reduce((n, { size }) => n + size.current, 0);
const market = async (/** @type {Page} */ page, /** @type {Made} */ place) => (await read(page, place.uuid)).system.market.candidates;
const heads = (/** @type {Row[]} */ rows) => rows.reduce((n, { quantity }) => n + quantity, 0);

/** @type {(judge: Page, tag: string) => Promise<string[]>} The companies a test's characters lead, by the tag in their names. */
const companies = async (judge, tag) => (await actorRows(judge, "acks-extras.group")).filter((row) => row.pack === null && row.name.includes(tag)).map(({ uuid }) => uuid);

/** @type {(seats: { judge: Page, ledger: Ledger, tag: string }, work: () => Promise<void>) => Promise<void>} Run a test's steps and hand the companies it raised to the ledger, whatever happened. */
async function sweeping({ judge, ledger, tag }, work) {
  try {
    await work();
  } finally {
    for (const uuid of await companies(judge, tag)) await ledger.track(uuid, "Actor");
  }
}

/** @type {(judge: Page) => Promise<void>} The throw's figures, without which no offer is answered. */
async function needsOffer(judge) {
  if (await printed(judge, "influence", "hiringOffer") === null) blocked("needs import: the Reaction to Hiring Offer of the Revised Rulebook");
}

test("a player hires troops for their own character, and the company is theirs @corpus", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  await needsOffer(judge);
  const tag = tagOf();
  const ids = await playerIds(judge);
  const marcus = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character", ownership: { default: 0, [ids.player]: OWNER } });
  const place = await town(ledger, `Reed ford ${tag}`, [troops({ id: "reedpikes0000001", highlightFor: marcus.uuid })]);
  await sweeping({ judge, ledger, tag }, async () => {
    const sheet = await openSheet(player, place.uuid);
    await rig(player, HIGHEST);
    await hireUnit(player, sheet, {
      employer: marcus.name, heads: { [PIKES]: 3 }, rolls: true,
      // Hiring without the throw is the Judge's alone.
      meanwhile: (win) => expect(win.locator('input[name="noRoll"]')).toHaveCount(0),
    });
    await expect.poll(async () => (await companies(judge, tag)).length).toBe(1);
    const [company = ""] = await companies(judge, tag);
    await expect.poll(() => strength(judge, company)).toBe(3);
    expect((await read(judge, company)).ownership[ids.player]).toBe(OWNER);
    // The company opens on the player's own seat, and the two not asked stay for hire.
    await expect(windowWith(player, '[data-tab="unit"]').filter({ hasText: PIKES })).toBeVisible();
    await expect.poll(async () => heads((await market(judge, place)).filter(({ status }) => status === "available"))).toBe(2);
  });
});

test("troops answer the offer: those who accept stand in the company, those who refuse are not hired @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  await needsOffer(judge);
  const tag = tagOf();
  const marcus = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  await ledger.create("Actor", { name: `Elena ${tag}`, type: "character" });
  const place = await town(ledger, `Reed ford ${tag}`, [troops({ id: "reedpikes0000001" })]);
  await sweeping({ judge, ledger, tag }, async () => {
    await rig(judge, HIGHEST);
    await hireUnit(judge, await openSheet(judge, place.uuid), { employer: marcus.name, heads: { [PIKES]: 3 }, rolls: true });
    await expect.poll(async () => (await companies(judge, tag)).length).toBe(1);
    const [company = ""] = await companies(judge, tag);
    await expect.poll(() => strength(judge, company)).toBe(3);

    await rig(judge, LOWEST);
    await hireUnit(judge, await openSheet(judge, place.uuid), { employer: marcus.name, heads: { [PIKES]: 2 }, rolls: true, joins: false });
    // The two asked said no: each has it on record, and nobody joined.
    await expect.poll(async () => heads((await market(judge, place)).filter(({ refusals }) => refusals.length > 0))).toBe(2);
    expect(await strength(judge, company)).toBe(3);
    expect(await companies(judge, tag)).toHaveLength(1);
    expect(heads((await market(judge, place)).filter(({ status }) => status === "hired"))).toBe(3);
  });
});

test("a troop of the book bills the book's wage in its company @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const wages = /** @type {{ rows?: { type: string, wages?: { man?: number | null } }[] } | null} */ (await printed(judge, "wages", "mercenaryWages"));
  const wage = wages?.rows?.find(({ type }) => type === FOOT)?.wages?.man ?? null;
  if (wage === null) blocked("needs import: the mercenary wages of the Revised Rulebook");
  const tag = tagOf();
  const marcus = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  await ledger.create("Actor", { name: `Elena ${tag}`, type: "character" });
  const name = label(`ACKS-HENCHMEN.troop.${FOOT}`);
  const place = await town(ledger, `Reed ford ${tag}`, [troops({ id: "reedfoot00000001", name, troopType: FOOT, wageGp: wage })]);
  await sweeping({ judge, ledger, tag }, async () => {
    await hireUnit(judge, await openSheet(judge, place.uuid), { employer: marcus.name, heads: { [name]: null } });
    await expect.poll(async () => (await companies(judge, tag)).length).toBe(1);
    const [company = ""] = await companies(judge, tag);
    await expect.poll(() => strength(judge, company)).toBe(5);
    await expect(await openSheet(judge, company)).toContainText(label("ACKS-HENCHMEN.group.row.wage", { gp: wage }));
  });
});

test("a troop the Judge made up bills what its offer said", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const marcus = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  await ledger.create("Actor", { name: `Elena ${tag}`, type: "character" });
  const place = await town(ledger, `Reed ford ${tag}`, [troops({ id: "reedpikes0000001" })]);
  await sweeping({ judge, ledger, tag }, async () => {
    await hireUnit(judge, await openSheet(judge, place.uuid), { employer: marcus.name, heads: { [PIKES]: null } });
    await expect.poll(async () => (await companies(judge, tag)).length).toBe(1);
    const [company = ""] = await companies(judge, tag);
    await expect.poll(() => strength(judge, company)).toBe(5);
    await expect(await openSheet(judge, company)).toContainText(label("ACKS-HENCHMEN.group.row.wage", { gp: 5 }));
  });
});
