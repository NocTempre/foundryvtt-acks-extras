// @ts-check
/**
 * A land survey is told to the party once, whichever Judge's window the card is
 * pressed in. The Judge stocks the party's hex by its dialog (Party sheet,
 * Wilderness tab, Stock this hex) with a count of the test's own, surveys it,
 * and presses Tell the party on the whispered card; a second Judge presses the
 * same card after it. The party hears one public line, the Sightings tab holds
 * the survey marked told and one telling, and a chat log drawn afresh shows the
 * button spent. Every document here is the test's own and is swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, judge2: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(text: string) => string} drawnWords
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, drawnWords, label, openSheet, tab, dialog, sidebarTab, rig, shut, card, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @type {(low: number, high: number) => number} */
const randomInt = (low, high) => low + ((crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % (high - low));

/** @type {(judge: Page, ledger: Ledger, tag: string) => Promise<{ party: Made, sheet: Locator }>} A party with a surveyor enrolled, its token on a hex map, on a journey: the party and its open sheet. */
async function journey(judge, ledger, tag) {
  // Foundry's hexagonal grid, odd rows.
  const scene = await ledger.create("Scene", { name: `Survey tell ${tag}`, width: 2000, height: 2000, grid: { type: 2, size: 100 } });
  const surveyor = await ledger.create("Actor", { name: `Survey tell member ${tag}`, type: "character" });
  await ledger.create("Item", { name: label("ACKS-FORMATION.hexStock.survey.title"), type: "ability" }, { parent: surveyor.uuid });
  const party = await ledger.create("Actor", { name: `Survey tell party ${tag}`, type: "acks-extras.party" });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });

  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${surveyor.id}"]`).dragTo(sheet);
  await expect(sheet.getByText(surveyor.name).first()).toBeVisible();
  await tab(sheet, "mode");
  await sheet.locator('select[name="travel.mode"]').selectOption("journey");
  await tab(sheet, "points");
  return { party, sheet };
}

test("a survey's count is told once from two Judges' windows @corpus", { annotation: { type: "replaces", description: "T-1108" } }, async ({ judge, judge2, player, ledger }) => {
  // Chat keeps the cards of earlier runs, so this run's party has a name of its own; the count is the test's own.
  const tag = tagOf();
  const count = randomInt(3, 9);
  const { party, sheet } = await journey(judge, ledger, tag);
  /** @type {(page: Page) => Locator} The public lines of this run's party on a seat's chat log. */
  const lines = (page) => page.locator("#chat [data-message-id]").filter({ hasText: party.name }).filter({ hasText: label("ACKS-FORMATION.hexStock.survey.public", { count }) });
  /** @type {(shown: Locator) => Locator} */
  const tellOn = (shown) => shown.getByRole("button", { name: label("ACKS-FORMATION.hexStock.survey.tell") });

  // Stock the hex with a typed count: one row for each point.
  await sheet.locator('[data-action="hexStock"]').click();
  const stocking = dialog(judge, drawnWords(label("ACKS-FORMATION.hexStock.dialog.countHint")));
  await stocking.locator('input[name="judgeCount"]').fill(String(count));
  await stocking.locator('[data-action="stock"]').click();
  await expect(sheet.locator('[data-action="hexRemovePoint"]')).toHaveCount(count);

  // Survey it on the highest face of the die: the feed holds the Judge's entry, and its card is the newest.
  await rig(judge, 0);
  await sheet.locator('[data-action="hexSurvey"]').click();
  await tab(sheet, "sightings");
  const rows = sheet.locator("[data-sighting-id]");
  await expect(rows).toHaveCount(1);
  const surveyId = /** @type {string} */ (await rows.getAttribute("data-sighting-id"));
  const first = await card(judge, label("ACKS-FORMATION.hexStock.survey.told", { count }));
  const messageId = /** @type {string} */ (await first.getAttribute("data-message-id"));
  await stored(judge, party.uuid, `flags.acks-extras.sightings.${surveyId}`).toMatchObject({ summary: "survey", messageId, revealed: false });

  // Both Judges have the card with its button live; the player has none.
  await card(judge2, label("ACKS-FORMATION.hexStock.survey.told", { count }));
  const second = judge2.locator(`#chat [data-message-id="${messageId}"]`);
  await expect(tellOn(first)).toBeEnabled();
  await expect(tellOn(second)).toBeEnabled();
  await sidebarTab(player, "chat");

  // The first Judge tells the party.
  await tellOn(first).click();
  await expect(tellOn(first)).toBeDisabled();
  await expect(lines(judge)).toHaveCount(1);
  await expect(lines(player)).toBeVisible();
  await expect(player.locator(`#chat [data-message-id="${messageId}"]`)).toHaveCount(0);

  const telling = rows.filter({ hasText: label("ACKS-FORMATION.sighting.title.surveyTold") }).filter({ hasText: label("ACKS-FORMATION.hexStock.survey.public", { count }) });
  await expect(telling).toHaveCount(1);
  const toldId = /** @type {string} */ (await telling.getAttribute("data-sighting-id"));

  // The second Judge presses the same card. Once the press has run its button is spent, and that seat's own copy holds no second telling.
  await tellOn(second).click();
  await expect(tellOn(second)).toBeDisabled();
  await stored(judge2, party.uuid, "flags.acks-extras.sightings").toEqual({
    [surveyId]: expect.objectContaining({ summary: "survey", secret: true, revealed: true, messageId }),
    [toldId]: expect.objectContaining({ summary: "surveyTold", secret: false, data: { count } }),
  });
  for (const page of [judge2, judge, player]) await expect(lines(page)).toHaveCount(1);

  // The feed lists the two alone, the survey marked told and with nothing left to reveal.
  await expect(rows).toHaveCount(2);
  const survey = sheet.locator(`[data-sighting-id="${surveyId}"]`);
  await expect(survey.getByText(label("ACKS-FORMATION.sightingsTab.told"))).toBeVisible();
  await expect(survey.locator('[data-action="sightingReveal"]')).toHaveCount(0);
  await shut(sheet);

  // The chat log popped out (a right click on its tab) draws the card afresh, its button spent.
  await judge.locator('#sidebar-tabs [data-tab="chat"]').click({ button: "right" });
  const popped = judge.locator(`#chat-popout [data-message-id="${messageId}"]`);
  await expect(tellOn(popped)).toBeDisabled();
});
