// @ts-check
/** A leader's card on a faction's Org chart tab: a long name wraps, and every figure stays inside the card. */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ create: (kind: string, data: object) => Promise<{ uuid: string }> }} Ledger */

const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut } = /** @type {{ live: (url: string) => void, label: (key: string) => string, tagOf: () => string, openSheet: (page: Page, uuid: string) => Promise<Locator>, tab: (win: Locator, id: string) => Promise<void>, shut: (win: Locator) => Promise<void> }} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @type {(part: Locator) => Promise<{ x: number, width: number, height: number }>} Where a drawn part stands. */
const boxOf = async (part) => (await part.boundingBox()) ?? { x: Infinity, width: 0, height: 0 };

test("a leader with a long name keeps every figure inside its card, and its name is read whole", { annotation: { type: "replaces", description: "release sweep: a leader's card cut at its right" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const name = `Warden Of The Seven Northern Lamps And Of Every Bridge Between Them ${tag}`;
  const leader = await ledger.create("Actor", { name, type: "character" });
  const gang = await ledger.create("Actor", { name: `Lamp gang ${tag}`, type: "acks-extras.group", system: { unit: { officerUuid: leader.uuid } } });
  const units = [{ key: "g1", parentKey: "", label: "Lamp gang", holderUuid: gang.uuid, kind: "", notes: "", hidden: false, gen: {} }];
  const faction = await ledger.create("Actor", { name: `Lamp host ${tag}`, type: "acks-extras.faction", system: { units } });

  const sheet = await openSheet(judge, faction.uuid);
  await tab(sheet, "orgChart");
  const card = sheet.locator('li[role="treeitem"][data-key="g1"] > div');
  const title = card.locator('[data-action="hirelingShow"]').filter({ hasText: name });
  await expect(title).toHaveText(name);
  // The name stands on several lines, never on one that ends short.
  const { height } = await boxOf(title);
  expect(height).toBeGreaterThan(40);
  const edge = await boxOf(card);
  const eye = card.locator('[data-action="hirelingShow"]').filter({ hasNotText: name });
  const figures = ["speed", "moraleShort", "loyaltyShort"].map((key) => card.getByText(label(`ACKS-LIB.followerCard.${key}`), { exact: true }));
  for (const part of [title, eye, ...figures]) {
    await expect(part).toHaveCount(1);
    const { x, width } = await boxOf(part);
    expect.soft(x + width, "a part ends inside the card").toBeLessThanOrEqual(edge.x + edge.width);
  }
  await shut(sheet);
});
