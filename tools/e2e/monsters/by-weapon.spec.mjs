// @ts-check
/**
 * A creature whose stat line leaves its damage to whatever it wields: the first
 * attack asks, the weapon picked from the list becomes its strike and its
 * fellows', and the next one's attack asks no more. A typed damage alone does
 * for one of them, and a closed window attacks with nothing.
 */
import { test, expect, frames, label, live, opens, play, shut, stored, tab, tagOf } from "../fixtures.mjs";

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "hand check: a creature armed by weapon" } };

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */

/** @type {(page: Page, uuid: string) => Promise<{ sheet: Locator, row: Locator }>} A body's own sheet, and its attack there. */
async function strikeRow(page, uuid) {
  const sheet = await play.fullSheet(page, uuid);
  await tab(sheet, "statblock");
  return { sheet, row: sheet.locator('[data-action="roll"][data-roll*="atk:"]').filter({ visible: true }).first() };
}

/** @type {(judge: Page, ledger: import("../fixtures.mjs").play.Ledger, tag: string) => Promise<{ bodies: string[], strike: string, victim: play.Made, mark: string }>} Two bodies of one creature on a map, each apart from the creature itself, and one to strike at. */
async function pair(judge, ledger, tag) {
  const imp = await play.beast(ledger, `Reed imp ${tag}`, { attack: { throw: 10 } });
  const strike = await play.weapon(ledger, imp, `Arms ${tag}`, "By weapon");
  const victim = await play.beast(ledger, `Moss victim ${tag}`);
  const { scene, tokens } = await play.field(judge, ledger, `Reed field ${tag}`, [{ actor: victim, column: 6 }]);
  /** @type {string[]} */
  const bodies = [];
  for (const x of [500, 900]) {
    const token = await ledger.create("Token", { name: imp.name, actorId: imp.id, actorLink: false, x, y: 500 }, { parent: scene.uuid });
    bodies.push(`${token.uuid}.Actor.${imp.id}`);
  }
  return { bodies, strike: strike.id, victim, mark: tokens[0]?.id ?? "" };
}

test("the first attack of a creature armed by weapon offers the ordinary weapons and arms its fellows too", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const pike = await ledger.create("Item", { name: `Reed pike ${tag}`, type: "weapon", system: { melee: true, missile: false, damage: { base: { formula: "5d1" } } } });
  const { bodies: [first = "", second = ""], strike, victim, mark } = await pair(judge, ledger, tag);
  await play.target(judge, mark);

  const { sheet, row } = await strikeRow(judge, first);
  const asks = await opens(row);
  await expect(asks.locator('input[name="all"]')).toBeChecked();
  const list = await opens(asks.locator('[data-bucket="wielded"] [data-action="socketList"]'));
  await list.locator(`input[name="choice"][value="${pike.uuid}"]`).check();
  await list.locator('[data-action="ok"]').click();
  await expect(asks.locator('input[name="formula"]')).toHaveValue("5d1");
  const attack = await opens(asks.getByRole("button", { name: label("ACKS-EQUIPMENT.wieldedPrompt.go") }));
  // The same press rolls the weapon's own damage: five dice of one side.
  await play.throwIt(judge, attack, [[20, 20]]);
  await play.chat(judge, victim.name).filter({ has: judge.locator(play.PRESS.apply) }).last().locator(play.PRESS.apply).first().click();
  await stored(judge, victim.uuid, "system.hp.value").toBe(25);
  for (const body of [first, second]) {
    await stored(judge, `${body}.Item.${strike}`, "name").toBe(pike.name);
    await stored(judge, `${body}.Item.${strike}`, "system.damage.base.formula").toBe("5d1");
  }

  await shut(sheet);
  const fellow = await strikeRow(judge, second);
  const next = await opens(fellow.row);
  await expect(next.locator('[data-bucket="wielded"]')).toHaveCount(0);
  await shut(next);
});

test("a typed damage arms one creature alone, and a closed window arms none", NEW, async ({ judge, ledger }) => {
  const { bodies: [first = "", second = ""], strike } = await pair(judge, ledger, tagOf());
  const { row } = await strikeRow(judge, first);
  await shut(await opens(row));
  await stored(judge, `${first}.Item.${strike}`, "system.damage.base.formula").toBe("By weapon");

  const asks = await opens(row);
  await asks.locator('input[name="formula"]').fill("1d6");
  await asks.locator('input[name="all"]').uncheck();
  await shut(await opens(asks.getByRole("button", { name: label("ACKS-EQUIPMENT.wieldedPrompt.go") })));
  await expect(frames(judge).filter({ has: judge.locator('[data-bucket="wielded"]') })).toHaveCount(0);
  await stored(judge, `${first}.Item.${strike}`, "system.damage.base.formula").toBe("1d6");
  await stored(judge, `${second}.Item.${strike}`, "system.damage.base.formula").toBe("By weapon");
});
