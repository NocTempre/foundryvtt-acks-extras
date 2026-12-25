// @ts-check
/**
 * Payday bills the wage typed on a hireling's own sheet, and the Roster and
 * the Service panel show that same figure. A character is enrolled by dropping
 * it on the Roster, which is where an older record kept the wage agreed at the
 * drop; a monster is attached from its Service tab. Every document here is the
 * test's own and is swept at its end, so each run enrols afresh.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 */
const { expect, editing, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, openSheet, tab, dialog, coin, stored, advanceMonths, shut, sidebarTab } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

test("payday bills the wage typed on the sheet", { annotation: [{ type: "replaces", description: "T-1106" }, { type: "replaces", description: "T-1172" }] }, async ({ judge, ledger }) => {
  // Wages fall due at a calendar month's end, so the clock starts on a month's first second: every month passed below is one month owed.
  await advanceMonths(judge, 1);

  // Arbitrary figures of the test's own: the character's differs from the one it held when enrolled.
  const wageAtDrop = 10 + Math.floor(Math.random() * 40);
  const wageTyped = wageAtDrop + 7;
  const wageMonster = 60 + Math.floor(Math.random() * 40);
  const owed = wageTyped + wageMonster;

  const employer = await ledger.create("Actor", { name: "Payday employer", type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { coppervalue: 100, quantity: 5000 } }, { parent: employer.uuid });
  const hand = await ledger.create("Actor", { name: "Payday character", type: "character", system: { retainer: { wage: String(wageAtDrop) } } });
  const beast = await ledger.create("Actor", { name: "Payday monster", type: "monster" });

  // The Roster, from the employer's Followers tab.
  const sheet = await openSheet(judge, employer.uuid);
  await tab(sheet, "followers");
  await sheet.locator('[data-action="roster"]').click();
  const roster = judge.locator("[data-application-part]").filter({ has: judge.locator("[data-roster-drop]") });
  await expect(roster).toBeVisible();

  // Enrol the character: drag it from the Actors directory onto the Roster.
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${hand.id}"]`).dragTo(roster.locator("[data-roster-drop]"));
  const handRow = roster.locator(`[data-actor-id="${hand.id}"]`);
  await expect(handRow).toBeVisible();

  // Type the wage on the character's Stats tab, "As a retainer".
  const handSheet = await openSheet(judge, hand.uuid);
  await tab(handSheet, "stats");
  await editing(handSheet);
  await handSheet.locator('input[name="system.retainer.wage"]').fill(String(wageTyped));
  await handSheet.locator('input[name="system.retainer.wage"]').blur();
  await stored(judge, hand.uuid, "system.retainer.wage").toBe(String(wageTyped));

  // Attach the monster from its Service tab, and type its wage there. Its wage clock starts at the first payday check.
  const card = await openSheet(judge, beast.uuid);
  await card.locator('[data-action="fcOpenFull"]').last().click();
  const beastSheet = judge.locator(`[id*="${beast.id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="henchman"]') });
  await tab(beastSheet, "henchman");
  await beastSheet.locator('[data-action="serveAsHenchman"]').click();
  const attach = dialog(judge, label("ACKS-MONSTERS.henchman.servePrompt"));
  await pickFrom(attach.locator('select[name="managerId"]'), employer.id);
  await attach.getByRole("button", { name: label("ACKS-MONSTERS.henchman.serve") }).click();
  await beastSheet.locator('input[name="system.retainer.wage"]').fill(String(wageMonster));
  await beastSheet.locator('input[name="system.retainer.wage"]').blur();
  await stored(judge, beast.uuid, "system.retainer.wage").toBe(String(wageMonster));
  await beastSheet.locator('[data-action="servicePay"]').click();
  await expect(beastSheet.getByText(label("ACKS-HENCHMEN.service.wageValue", { gp: wageMonster }))).toBeVisible();
  await shut(beastSheet);
  await shut(card);

  // The character's Service panel and the Roster's row show the typed wage.
  await tab(handSheet, "service");
  await expect(handSheet.getByText(label("ACKS-HENCHMEN.service.wageValue", { gp: wageTyped }))).toBeVisible();
  await shut(handSheet);
  await expect(handRow.getByText(label("ACKS-HENCHMEN.roster.gp", { gp: wageTyped }))).toBeVisible();

  // A month on, the Roster shows what is owed, and Pay moves exactly that from the employer's coin.
  await advanceMonths(judge, 1);
  await expect(roster.getByText(label("ACKS-HENCHMEN.roster.wagesDue", { due: owed, monthly: owed }))).toBeVisible();
  const before = await coin(judge, employer.uuid);
  await roster.locator('[data-action="payWages"]').click();
  await expect(roster.getByText(label("ACKS-HENCHMEN.roster.wagesMonthly", { monthly: owed }))).toBeVisible();
  await expect.poll(() => coin(judge, employer.uuid)).toBe(before - owed * 100);
  await expect.poll(() => coin(judge, hand.uuid)).toBe(wageTyped * 100);

  // T-1172: twelve calendar month starts on, twelve months are owed, however long the calendar's months run.
  await advanceMonths(judge, 12);
  await expect(roster.getByText(label("ACKS-HENCHMEN.roster.wagesDue", { due: owed * 12, monthly: owed }))).toBeVisible();
});
