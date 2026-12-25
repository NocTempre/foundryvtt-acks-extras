// @ts-check
/**
 * What the module tells the table stands in one shared card: a level gained, a
 * hireling taken on and a spell that has ended, each with its title in the
 * card's head. The ended spell's Dismiss takes the creature it left standing
 * off the scene. Every document and figure is the walk's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(reason: string) => never} blocked
 * @property {(page: Page) => Promise<unknown>} advanceDay
 * @property {(page: Page, id: string) => Promise<unknown>} viewScene
 */
const { expect, looks } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, card, blocked, advanceDay, viewScene } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

/**
 * The chat card that shows `text` is the shared card, under the notice's own title.
 * @param {Page} page
 * @param {Ledger} ledger
 * @param {string} kind the last part of the title's language key
 * @param {string} text
 * @returns {Promise<Locator>}
 */
async function notice(page, ledger, kind, text) {
  const told = await card(page, text);
  await expect(told).toBeVisible();
  await ledger.track(`ChatMessage.${(await told.getAttribute("data-message-id")) ?? ""}`, "ChatMessage");
  const { title, body } = looks.sharedCard(told);
  await expect(title).toHaveText(label(`ACKS-LIB.notice.${kind}`));
  await expect(body).toContainText(text);
  return told;
}

test("a level gained is told in the shared card", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", { name: `Reed Warden ${tag}`, ...looks.WARDEN });
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const sheet = await openSheet(judge, hero.uuid);
  await looks.readyToRise(sheet, cls.uuid);
  const wizard = await opens(sheet.locator('[data-action="levelUp"]'));
  await wizard.getByRole("button", { name: label("ACKS-CLASSES.levelup.apply"), exact: true }).click();
  await notice(judge, ledger, "level", hero.name);
});

test("a hireling taken on is told in the shared card @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const name = `Sedge ${tag}`;
  const town = await ledger.create("Actor", { name: `Reed ford ${tag}`, type: "acks-extras.location", system: { market: { marketClassOverride: 4, candidates: [{ ...looks.CANDIDATE, id: "reedhand", name }] } } });
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const answer = await looks.hireFrom(judge, town.uuid, "reedhand", hero.uuid);
  if (answer.error === "tablesUnloaded") blocked("needs import: the Revised Rulebook's hirelings");
  expect(answer.error).toBe("");
  await ledger.track(answer.uuid, "Actor");
  await notice(judge, ledger, "hired", name);
});

test("a spell that has ended is told in the shared card, and Dismiss takes its creature away", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const caster = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const scene = await ledger.create("Scene", { name: `Reed field ${tag}`, width: 1000, height: 1000, tokenVision: false });
  await viewScene(judge, scene.id);
  await looks.summoned(judge, ledger, { caster, scene, castId: `reed${tag}`, spell: `Still water ${tag}`, creature: `Moss shade ${tag}` });
  await advanceDay(judge);
  const told = await notice(judge, ledger, "spellEnds", caster.name);
  await told.getByRole("button", { name: label("ACKS-MAGIC.castEnded.dismiss") }).click();
  await expect.poll(() => looks.tokenCount(judge, scene.id)).toBe(0);
});
