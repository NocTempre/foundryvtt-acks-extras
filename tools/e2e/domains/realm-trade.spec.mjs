// @ts-check
/**
 * A realm's trade as the Judge works it on a lord's window: a charter of
 * monopoly granted to a vassal, its goods picked, a second grant of the same
 * good asked about, and the charter revoked; and a vassal's distance and
 * loyalty set by hand and kept. Every figure is typed by the walk.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ dialog: (page: Page, text: string) => Locator, card: (page: Page, text: string) => Promise<Locator>, playerIds: (page: Page) => Promise<{ player: string }> }} Windows */

const { test, expect, live, fillSocket, label, openSheet, stored, tab } = fixtures;
const { trading } = fixtures;
const { dialog, card, playerIds } = /** @type {Windows} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const DOMAIN = "acks-extras.domain";

/** @type {(key: string, data?: object) => string} */
const D = (key, data) => label(`ACKS-DOMAINS.${key}`, data);

/** @type {(judge: Page, sheet: Locator) => Promise<void>} Pick the first good a charter's list offers. */
async function firstGood(judge, sheet) {
  await sheet.locator('[data-tab="monopolies"] [data-bucket^="charterGoods-"] [data-action="socketList"]').first().click();
  const list = judge.locator("dialog[open]").last();
  await list.locator('input[name="choice"]').first().check();
  await list.locator('[data-action="ok"]').click();
}

test("a charter is granted, asked about when it clashes, and revoked @corpus", NEW, async ({ judge, ledger }) => {
  const crown = await ledger.create("Actor", { name: "Crown of Reed", type: DOMAIN });
  const vassal = (/** @type {string} */ name) => ledger.create("Actor", { name, type: DOMAIN, system: { parentUuid: crown.uuid } });
  const [duchy, march] = [await vassal("Duchy of Sedge"), await vassal("March of Fen")];
  const lord = await openSheet(judge, crown.uuid);
  await tab(lord, "monopolies");
  await fillSocket(lord.locator('[data-bucket="grantCharter"]'), duchy.uuid);
  await stored(judge, duchy.uuid, "system.favors.length").toBe(1);
  const first = await openSheet(judge, duchy.uuid);
  await tab(first, "monopolies");
  await firstGood(judge, first);
  await stored(judge, duchy.uuid, "system.favors.0.charter.goods.length").toBe(1);

  // The same good to a second vassal of the same lord is the Judge's to allow.
  const second = await openSheet(judge, march.uuid);
  await tab(second, "monopolies");
  await second.locator('[data-action="addCharter"]').click();
  await stored(judge, march.uuid, "system.favors.length").toBe(1);
  await firstGood(judge, second);
  await dialog(judge, D("charter.clash.ask")).locator('[data-action="yes"]').click();
  await stored(judge, march.uuid, "system.favors.0.charter.goods.length").toBe(1);

  // A typed figure is kept and marked.
  await second.locator('[name="system.favors.0.charter.volume"]').fill("3");
  await second.locator('[name="system.favors.0.charter.volume"]').press("Tab");
  await stored(judge, march.uuid, "system.favors.0.charter.volume").toBe(3);
  await expect(second.locator('[data-tab="monopolies"] [data-charter]').getByText(D("charter.byHand"), { exact: true })).toHaveCount(1);

  await second.locator('[data-tab="monopolies"] [data-charter] [data-action="revokeCharter"]').click();
  await dialog(judge, D("charter.revokeAsk", { goods: "", name: "" }).slice(0, 18)).locator('[data-action="yes"]').click();
  await stored(judge, march.uuid, "system.favors.length").toBe(0);
  await expect(await card(judge, D("charter.endedLine"))).toBeVisible();
});

/** @type {(good: string, figures?: object) => object} a charter in force over one good, as a domain holds it */
const chartered = (good, figures = {}) => ({ label: "Charter", lasts: true, pays: "none", charter: { on: true, goods: [good], ...figures } });

test("a charter counts in its realm's markets and its vassals', for its holder alone, and nowhere else @corpus", NEW, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const [here, below, beyond] = [await ledger.create("Actor", trading.town("Old ford", 4, { pottery: 0 })), await ledger.create("Actor", trading.town("Old mill", 4, { pottery: 0 })), await ledger.create("Actor", trading.town("Old harbor", 4, { pottery: 0 }))];
  const coin = { name: "Gold", type: "money", system: { quantity: 5000, coppervalue: 100 } };
  const [marcus, quinta] = [await ledger.create("Actor", trading.traveller("Marcus", [])), await ledger.create("Actor", trading.traveller("Quinta", []))];
  for (const { uuid } of [marcus, quinta]) await ledger.create("Item", coin, { parent: uuid });
  // A trader deals only where they stand.
  for (const [place, trader] of /** @type {const} */ ([[below, marcus], [beyond, marcus], [here, quinta]])) await trading.mapOf(ledger, [place, trader], 0);
  const holding = (/** @type {{ uuid: string }} */ { uuid }) => [{ id: "one", uuid }];
  const crown = await ledger.create("Actor", { name: "Crown of Reed", type: DOMAIN, system: { rulerUuid: marcus.uuid, holdings: holding(here), favors: [{ id: "one", ...chartered("pottery", { volume: 3, steps: 2 }) }] } });
  await ledger.create("Actor", { name: "Duchy of Sedge", type: DOMAIN, system: { parentUuid: crown.uuid, holdings: holding(below) } });
  await ledger.create("Actor", { name: "Isle of Salt", type: DOMAIN, system: { holdings: holding(beyond) } });

  const lord = await openSheet(judge, crown.uuid);
  await tab(lord, "monopolies");
  const page = lord.locator('[data-tab="monopolies"]:not([data-action])');
  for (const place of ["Old ford", "Old mill"]) await expect(page).toContainText(place);
  await expect(page).not.toContainText("Old harbor");

  const chip = label("ACKS-MARKETS.ventures.charter.chip");
  const potteryAt = async (/** @type {{ uuid: string }} */ market, /** @type {{ uuid: string }} */ trader) => (await trading.tradeAt(judge, { market: market.uuid, trader: trader.uuid, good: "pottery" })).rows.filter(([name = ""]) => name.includes(chip)).length;
  // Marcus rules the crown, so the vassal's market honors the charter; the isle does not, nor does either for anyone else.
  expect(await potteryAt(below, marcus)).toBe(1);
  expect(await potteryAt(beyond, marcus)).toBe(0);
  expect(await potteryAt(here, quinta)).toBe(0);
});

test("a clash stops a player who holds the vassal and is only asked of the Judge, and goods that differ clash with nothing @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const crown = await ledger.create("Actor", { name: "Crown of Reed", type: DOMAIN });
  await ledger.create("Actor", { name: "Duchy of Sedge", type: DOMAIN, system: { parentUuid: crown.uuid, favors: [{ id: "one", ...chartered("pottery") }] } });
  const march = await ledger.create("Actor", { name: "March of Fen", type: DOMAIN, ownership: { default: 0, [seat]: 3 }, system: { parentUuid: crown.uuid, favors: [{ id: "two", ...chartered("salt") }] } });
  const give = async (/** @type {Page} */ page, /** @type {string} */ good) => {
    const sheet = await openSheet(page, march.uuid);
    await tab(sheet, "monopolies");
    await fillSocket(sheet.locator('[data-bucket="charterGoods-two"]'), await fixtures.goodRef(judge, good));
  };
  await give(player, "pottery");
  await expect(player.locator("#notifications")).toContainText(D("charter.clash.given", { good: "" }).trim().slice(0, 12));
  await stored(judge, march.uuid, "system.favors.0.charter.goods.length").toBe(1);
  await give(player, "tools");
  await stored(judge, march.uuid, "system.favors.0.charter.goods.length").toBe(2);
  await give(judge, "pottery");
  await dialog(judge, D("charter.clash.ask")).locator('[data-action="yes"]').click();
  await stored(judge, march.uuid, "system.favors.0.charter.goods.length").toBe(3);
});

test("a vassal's distance and loyalty are taken by hand and kept", NEW, async ({ judge, ledger }) => {
  const crown = await ledger.create("Actor", { name: "Crown of Reed", type: DOMAIN });
  const duchy = await ledger.create("Actor", { name: "Duchy of Sedge", type: DOMAIN, system: { parentUuid: crown.uuid } });
  const lord = await openSheet(judge, crown.uuid);
  await tab(lord, "vassals");
  const row = lord.locator(`[data-tab="vassals"] tr[data-uuid="${duchy.uuid}"]`);
  await expect(row).toContainText(D("fealty.range.unknown"));
  await row.locator('[data-action="vassalLoyalty"]').click({ button: "right" });
  const board = dialog(judge, D("fealty.board.miles"));
  await board.locator('[name="range"]').selectOption("far");
  await board.locator('[name="loyalty"]').fill("2");
  await board.getByRole("button", { name: label("ACKS-LIB.throwDialog.save"), exact: true }).click();
  await stored(judge, duchy.uuid, "system.fealty.range").toBe("far");
  await stored(judge, duchy.uuid, "system.fealty.loyalty").toBe(2);
  await expect(row).toContainText(D("fealty.range.far"));
  await expect(row).toContainText("+2");
});
