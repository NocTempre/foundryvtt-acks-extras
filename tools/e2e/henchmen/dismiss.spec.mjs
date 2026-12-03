/**
 * Dismissing a hireling is one act from every place that offers it: the
 * Roster's Dismiss, the Remove from roster button of a loyalty result's chat
 * card, and the Followers tab of the employer's sheet. Each takes the hireling
 * off the employer's list, ends a monster's retainer and writes the
 * "Dismissed" entry to its record. A character is enrolled by dropping it on
 * the Roster and a monster is attached from its Service tab; every document
 * here is the test's own and is swept at its end.
 */
import { test, expect, live, label, openSheet, opens, tab, dialog, stored, sidebarTab, shut, rig, card } from "../fixtures.mjs";

live(import.meta.url);

/** An employer, a character to enrol and a monster to attach. */
async function staff(ledger, { loyalty = 0 } = {}) {
  const employer = await ledger.create("Actor", { name: "Dismiss employer", type: "character" });
  const hand = await ledger.create("Actor", { name: "Dismiss character", type: "character" });
  const beast = await ledger.create("Actor", { name: "Dismiss monster", type: "monster", system: { retainer: { loyalty } } });
  return { employer, hand, beast };
}

/** The employer's sheet on its Followers tab, and the Roster window opened from it. */
async function openRoster(judge, employer) {
  const sheet = await openSheet(judge, employer.uuid);
  await tab(sheet, "followers");
  const roster = await opens(sheet.locator('[data-action="roster"]'));
  return { sheet, roster };
}

/** Enrol the character by dragging it from the Actors directory onto the open Roster. */
async function enrol(judge, roster, hand) {
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${hand.id}"]`).dragTo(roster.locator("[data-roster-drop]"));
  await expect(roster.locator(`[data-actor-id="${hand.id}"]`)).toBeVisible();
}

/** Attach the monster to the employer from the Service tab of its sheet. */
async function attach(judge, employer, beast) {
  const card = await openSheet(judge, beast.uuid);
  await card.locator('[data-action="fcOpenFull"]').last().click();
  const sheet = judge.locator(`[id*="${beast.id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="henchman"]') });
  await tab(sheet, "henchman");
  await sheet.locator('[data-action="serveAsHenchman"]').click();
  const prompt = dialog(judge, label("ACKS-MONSTERS.henchman.servePrompt"));
  await prompt.locator('select[name="managerId"]').selectOption(employer.id);
  await prompt.getByRole("button", { name: label("ACKS-MONSTERS.henchman.serve") }).click();
  await shut(sheet);
  await shut(card);
  await stored(judge, employer.uuid, "flags.acks-extras.monsterHenchmenList").toEqual([beast.id]);
  await stored(judge, beast.uuid, "system.retainer.enabled").toBe(true);
  await stored(judge, beast.uuid, "system.retainer.managerid").toBe(employer.id);
}

/** The stored result of a dismissal: off the employer's lists, retainer off for a monster, and the entry on the record. */
async function expectDismissed(judge, employer, hireling, { monster = false } = {}) {
  if (monster) {
    await stored(judge, employer.uuid, "flags.acks-extras.monsterHenchmenList").toEqual([]);
    await stored(judge, hireling.uuid, "system.retainer.enabled").toBe(false);
    await stored(judge, hireling.uuid, "system.retainer.managerid").toBe("");
  } else {
    await stored(judge, employer.uuid, "system.henchmenList").toEqual([]);
    await stored(judge, hireling.uuid, "system.retainer.managerid").toBe("");
  }
  await stored(judge, hireling.uuid, "flags.acks-extras.record.events").toEqual(expect.arrayContaining([expect.objectContaining({ type: "dismissed" })]));
}

test("the Roster's Dismiss takes a monster off the list", { annotation: { type: "replaces", description: "T-1107" } }, async ({ judge, ledger }) => {
  const { employer, beast } = await staff(ledger);
  await attach(judge, employer, beast);
  const { roster } = await openRoster(judge, employer);
  const row = roster.locator(`[data-actor-id="${beast.id}"]`);
  await expect(row).toBeVisible();

  await row.locator('[data-action="dismiss"]').click();
  await dialog(judge, label("ACKS-HENCHMEN.roster.dismissBody", { name: beast.name })).locator('[data-action="yes"]').click();
  await expect(row).toHaveCount(0);
  await expectDismissed(judge, employer, beast, { monster: true });
});

test("the loyalty card's Remove from roster takes a monster off the list @corpus", { annotation: { type: "replaces", description: "T-1107" } }, async ({ judge, ledger }) => {
  const { employer, beast } = await staff(ledger, { loyalty: 2 });
  await attach(judge, employer, beast);
  const { roster } = await openRoster(judge, employer);
  const row = roster.locator(`[data-actor-id="${beast.id}"]`);

  // Every die at its lowest, which the imported loyalty results answer with a departure.
  await rig(judge, 0.999);
  const throwing = await opens(row.locator('[data-action="loyaltyRoll"]'));
  await throwing.locator('[data-action="roll"]').click();
  await shut(throwing);
  await shut(roster);

  const departure = await card(judge, label("ACKS-HENCHMEN.card.leavesService", { name: beast.name }));
  await departure.getByRole("button", { name: label("ACKS-HENCHMEN.card.dismiss") }).click();
  await expectDismissed(judge, employer, beast, { monster: true });
});

test("the Followers tab's Dismiss takes a character off the list", { annotation: { type: "replaces", description: "T-1107" } }, async ({ judge, ledger }) => {
  const { employer, hand } = await staff(ledger);
  const { sheet, roster } = await openRoster(judge, employer);
  await enrol(judge, roster, hand);
  await shut(roster);

  const cardOf = sheet.locator(`[data-actor-id="${hand.id}"]`);
  await expect(cardOf).toBeVisible();
  // Core's Confirm Deletion setting is off at its default, so the press dismisses at once.
  await cardOf.locator('[data-action="hirelingDelete"]').click();
  await expect(cardOf).toHaveCount(0);
  await expectDismissed(judge, employer, hand);
});
