// @ts-check
/**
 * Troops raised from a domain and taken through a battle to its result, by the
 * troops guide as written and then the visible controls: conscripts and militia
 * called up, brought in by the clock, one company led to a battle, fought until
 * an army breaks, and its losses read back on the company and the domain.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, label, openSheet, tab, stored, wholeOf, actorRows, advanceMonths, blocked, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ size: { current: number }, service: { source?: string, rest?: object } }} Stack */
/** @typedef {{ id: string, groupUuid: string, side: string, troops: number, left: number | null, state: string, written: boolean }} Unit */

/** @typedef {{ system: { stacks: Stack[], levies: { troops: number }[], levyDead: { conscript: number }, battles: { stage: string, loser: string, units: Unit[] }[] } }} Kept */

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<Kept>} */
const read = async (page, uuid) => {
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(page, uuid));
  return /** @type {Kept} */ (whole);
};

const B = (/** @type {string} */ key) => label(`ACKS-FORMATION.battle.${key}`);
/** More phases than any battle of so few units lasts. */
const MOST_PHASES = 80;

test("Raise troops from a domain and fight a battle with them @corpus", { annotation: [{ type: "replaces", description: "guide:troops#call-up-a-domains-people" }, { type: "replaces", description: "guide:troops#take-companies-into-a-battle" }] }, async ({ judge, ledger }) => {
  test.slow();
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const ford = await ledger.create("Actor", { name: "The Ford", type: "acks-extras.location" });
  const reed = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain", system: { rulerUuid: marcus.uuid, territory: [{ families: 1200 }] } });
  /** @returns {Promise<Row[]>} The companies this walk raised. */
  const companies = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.group");
    return /** @type {Row[]} */ (rows).filter((row) => row.pack === null && row.name.endsWith("of Barony of Reed"));
  };
  const bodies = async (/** @type {string} */ uuid) => (await read(judge, uuid)).system.stacks;
  const headcount = async (/** @type {string} */ uuid) => (await bodies(uuid)).reduce((n, { size }) => n + size.current, 0);

  const sheet = await openSheet(judge, reed.uuid);
  await tab(sheet, "troops");
  const most = sheet.locator('[data-tab="troops"] tbody tr').first().locator("td").first();
  if ((await most.innerText()).trim() === "—") blocked("needs import: the levy figures of the Revised Rulebook");
  try {
    await walkGuide(judge, "troops", "call-up-a-domains-people");
    await expect.poll(async () => (await read(judge, reed.uuid)).system.levies.reduce((n, { troops }) => n + troops, 0)).toBe(150);

    // The clock brings every part in, each kind to one company the ruler leads.
    await advanceMonths(judge, 3);
    await stored(judge, reed.uuid, "system.levies.length").toBe(0);
    await expect.poll(async () => (await companies()).map(({ name }) => name).toSorted((a, b) => a.localeCompare(b))).toEqual(["Conscripts of Barony of Reed", "Militia of Barony of Reed"]);
    const conscripts = /** @type {Row} */ ((await companies()).find(({ name }) => name.startsWith("Conscripts")));
    await expect.poll(() => headcount(conscripts.uuid)).toBe(90);
    // The parts stand as one body, so they make one unit.
    await expect.poll(async () => (await bodies(conscripts.uuid)).length).toBe(1);
    await expect(sheet.locator(`[data-tab="troops"] tr[data-uuid="${conscripts.uuid}"]`)).toBeVisible();

    const place = await openSheet(judge, ford.uuid);
    await walkGuide(judge, "troops", "take-companies-into-a-battle");
    const battle = place.locator("[data-battle-id]");
    const held = async () => (await read(judge, ford.uuid)).system.battles[0] ?? { stage: "", loser: "", units: [] };
    await expect.poll(async () => (await held()).units.length).toBe(3);

    // Every unit stands in the center, and the phases are fought until an army breaks.
    for (const { id } of (await held()).units) {
      const zone = battle.locator(`tr[data-unit-id="${id}"] [data-battle-field="zone"]`);
      await zone.selectOption("center");
      await expect(zone).toHaveValue("center");
    }
    for (let phase = 0; phase < MOST_PHASES && (await held()).stage === "fight"; phase += 1) {
      const cards = judge.locator("#chat [data-message-id]");
      const before = await cards.count();
      await battle.locator('[data-action="battleNext"]').click();
      await expect.poll(() => cards.count()).toBeGreaterThan(before);
    }
    if ((await held()).stage === "pursuit") await battle.getByRole("button", { name: B("pursue") }).click();
    await expect.poll(async () => (await held()).stage).toBe("aftermath");
    await battle.getByRole("button", { name: B("count") }).click();
    await expect.poll(async () => (await held()).stage).toBe("done");

    // The company holds what its unit has left, and the domain counts the fallen.
    const unit = /** @type {Unit} */ ((await held()).units.find(({ groupUuid }) => groupUuid === conscripts.uuid));
    await expect.poll(async () => (await held()).units.find(({ groupUuid }) => groupUuid === conscripts.uuid)?.written).toBe(true);
    await expect.poll(() => headcount(conscripts.uuid)).toBe(unit.left ?? unit.troops);
    if (unit.state === "destroyed" || unit.state === "routed") await expect.poll(async () => (await read(judge, reed.uuid)).system.levyDead.conscript).toBeGreaterThan(0);
  } finally {
    for (const { uuid } of await companies()) await ledger.track(uuid, "Actor");
  }
});
