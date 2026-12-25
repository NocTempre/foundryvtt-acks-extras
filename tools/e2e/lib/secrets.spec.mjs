// @ts-check
/**
 * A Judge's unrevealed Secret block shows in the Notes of a domain, a faction
 * and a place, and a player who observes the document never reads it. The notes
 * text is the test's own. Every document is the test's and is swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(win: Locator) => Promise<void>} shut
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, openSheet, tab, stored, shut } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OBSERVER = 2;

for (const [kind, type] of /** @type {[string, string][]} */ ([["domain", "acks-extras.domain"], ["faction", "acks-extras.faction"], ["place", "acks-extras.location"]])) {
  test(`a ${kind}'s notes show the Judge its unrevealed Secret and a player never`, { annotation: { type: "replaces", description: "T-1112" } }, async ({ judge, player, ledger }) => {
    const open = `Notes line ${tagOf()} for everyone`;
    const hidden = `Secret line ${tagOf()} for the Judge`;
    const notes = `<p>${open}</p><section class="secret" id="secret-${Math.random().toString(36).slice(2, 12)}"><p>${hidden}</p></section>`;
    const actor = await ledger.create("Actor", { name: `Secrets ${kind}`, type, system: { notes }, ownership: { default: OBSERVER } });
    await stored(judge, actor.uuid, "system.notes").toBe(notes);

    // The Judge reads both the open line and the Secret.
    const sheet = await openSheet(judge, actor.uuid);
    await tab(sheet, "notes");
    await expect(sheet.getByText(open)).toBeVisible();
    await expect(sheet.getByText(hidden)).toBeVisible();
    await shut(sheet);

    // An observing player reads the open line only; the stored text still holds the Secret.
    const seen = await openSheet(player, actor.uuid);
    await tab(seen, "notes");
    await expect(seen.getByText(open)).toBeVisible();
    await expect(seen.getByText(hidden)).toHaveCount(0);
    await shut(seen);
    await stored(judge, actor.uuid, "system.notes").toBe(notes);
  });
}
