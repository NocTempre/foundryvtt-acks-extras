/**
 * "Pay the house", on both seats. A place's Storage tab carries a Pay the house
 * control for a seat that owns a character, whether or not the place holds
 * goods; the picker it opens offers the chosen character's coin, totals the
 * picks with a tooltip naming each coin, and moves exactly those coins into
 * the place's own coin, which the place's House figure then tells by its coins.
 * Which characters a seat may pay from is ownership: a player's chooser lists
 * the characters they own and the Judge's lists them all. A player out of reach
 * of the place is told why and cannot press Pay; the Judge is warned and can.
 * Every name and figure is the test's own and every document is swept at its
 * end.
 */
import { test, expect, live, label, openSheet, tab, dialog, shut, coin, playerIds, person, tagOf, OWNER, pickFrom } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */
/** @typedef {{uuid: string, actor: Doc, row: Doc}} Person */

const OBSERVER = 2;
/** The test's own coin rates, in copper: the larger coin and the smaller. */
const BIG = 100;
const SMALL = 10;
const JOIN = " · ";
/** @type {(key: string, data?: Record<string, string | number>) => string} */
const S = (key, data) => label(`ACKS-LOCATION.storage.${key}`, data);

/**
 * A place, a payer holding `held` larger coins and 20 smaller ones (its name
 * carries markup, which the picker must show as text), a second character the
 * player owns, and one they do not. The place is the player's own where
 * `reachable`, and only observed by them where not.
 * @param {Page} judge
 * @param {{create: (type: string, data: object, options?: object) => Promise<Doc>}} ledger
 * @param {{reachable: boolean, held?: number}} wanted
 */
async function ground(judge, ledger, { reachable, held = 100 }) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const mine = { [ids.player]: OWNER };
  const place = await ledger.create("Actor", { name: `Pay house place ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER, ...(reachable ? mine : {}) } });
  const payer = /** @type {Person} */ (await person(ledger, `Pay house payer ${tag}`, { gp: held, owners: mine }));
  const smallName = `<i>Pay small coin ${tag}</i>`;
  const small = await ledger.create("Item", { name: smallName, type: "money", system: { coppervalue: SMALL, quantity: 20 } }, { parent: payer.uuid });
  const second = /** @type {Person} */ (await person(ledger, `Pay house second ${tag}`, { gp: 5, owners: mine }));
  const stranger = /** @type {Person} */ (await person(ledger, `Pay house stranger ${tag}`, { gp: 5 }));
  return { place, payer, small, smallName, second, stranger, held };
}

/** @type {(page: Page, place: Doc) => Promise<Locator>} The place's sheet on a seat, on its Storage tab. */
async function storageOf(page, place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "storage");
  return sheet;
}

/** @type {(page: Page, sheet: Locator, g: Awaited<ReturnType<typeof ground>>) => Promise<Locator>} The Pay the house picker, opened from the Storage tab, with `payer` chosen. */
async function pickerFor(page, sheet, g) {
  await sheet.locator('[data-action="payHouse"]').click();
  const picker = dialog(page, S("pay.into", { place: g.place.name }));
  await expect(picker).toBeVisible();
  await pickFrom(picker.locator('select[name="source"]'), g.payer.actor.id);
  await expect(picker.locator(`input[name="pick_${g.payer.row.id}"]`)).toBeVisible();
  return picker;
}

/** The names a tooltip joins, sorted: the coins' order is the stack's, not the test's. */
const partsOf = async (where) => (await where.getAttribute("data-tooltip-text")).split(JOIN).sort();

test("a player pays coin into the house, and the House figure tells it by its coins", { annotation: { type: "replaces", description: "test-pay-house" } }, async ({ judge, player, ledger }) => {
  const g = await ground(judge, ledger, { reachable: true });
  const sheet = await storageOf(player, g.place);

  // Storage is off here, and paying coin does not need it: the control is drawn, Deposit is not.
  await expect(sheet.getByText(S("storageOff"))).toBeVisible();
  await expect(sheet.locator('[data-action="depositHere"]')).toHaveCount(0);
  await expect(sheet.locator('[data-action="payHouse"]')).toHaveAttribute("data-tooltip", S("pay.hint"));

  // The chooser lists the characters this seat owns, and not the one it does not.
  const picker = await pickerFor(player, sheet, g);
  const source = picker.locator('select[name="source"]');
  await expect(source.locator(`option[value="${g.second.actor.id}"]`)).toHaveCount(1);
  await expect(source.locator(`option[value="${g.stranger.actor.id}"]`)).toHaveCount(0);

  // A row is a checkbox, the coin by its name as text, what is held and where that came from, and a count box capped at what is held.
  const row = (id) => picker.locator("li").filter({ has: player.locator(`input[name="pick_${id}"]`) });
  const [bigRow, smallRow] = [row(g.payer.row.id), row(g.small.id)];
  await expect(picker.getByText(g.smallName, { exact: true })).toBeVisible();
  await expect(bigRow.getByText(`×${g.held}`, { exact: true })).toBeVisible();
  await expect(bigRow.locator("[data-tooltip-text]")).toHaveAttribute("data-tooltip-text", label("ACKS-LIB.stack.countTip", { n: g.held }));
  const bigCount = picker.locator(`input[name="qty_${g.payer.row.id}"]`);
  await expect(bigCount).toHaveAttribute("max", String(g.held));
  await expect(bigCount).toHaveAttribute("placeholder", String(g.held));
  await expect(bigCount).toHaveAttribute("aria-label", S("quantityPrompt"));

  // Nothing picked pays nothing; a blank count pays the whole stack; a typed one pays that many of it.
  const [total, pay] = [picker.locator("[data-pay-total]"), picker.getByRole("button", { name: S("pay.confirm"), exact: true })];
  await expect(total).toHaveText(S("pay.total", { gp: 0 }));
  await expect(pay).toBeDisabled();
  await picker.locator(`input[name="pick_${g.payer.row.id}"]`).check();
  await expect(total).toHaveText(S("pay.total", { gp: g.held * BIG / 100 }));
  await expect(pay).toBeEnabled();
  const [bigPaid, smallPaid] = [30, 10];
  await bigCount.fill(String(bigPaid));
  await picker.locator(`input[name="pick_${g.small.id}"]`).check();
  await picker.locator(`input[name="qty_${g.small.id}"]`).fill(String(smallPaid));
  const paidCp = bigPaid * BIG + smallPaid * SMALL;
  await expect(total).toHaveText(S("pay.total", { gp: paidCp / 100 }));
  const parts = [S("coinPart", { name: g.payer.row.name, count: bigPaid }), S("coinPart", { name: g.smallName, count: smallPaid })].sort();
  expect(await partsOf(total), "the total's tooltip names each coin and its count").toEqual(parts);
  await expect(smallRow).toBeVisible();

  // Pay moves exactly those coins from the payer into the place.
  await pay.click();
  await expect.poll(() => coin(judge, g.payer.uuid)).toBe((g.held - bigPaid) * BIG + (20 - smallPaid) * SMALL);
  await expect.poll(() => coin(judge, g.place.uuid)).toBe(paidCp);

  // The sheet's House figure is that sum in gold, and its tooltip tells it by its coins.
  const house = sheet.locator("[data-owner-uuid]").filter({ hasText: S("house") });
  const figure = house.getByText(`${paidCp / 100} ${S("gp")}`, { exact: true });
  await expect(figure).toBeVisible();
  expect(await partsOf(figure), "the House figure's tooltip names each coin and its count").toEqual(parts);
  // With something kept here, the page no longer says that nothing is: only that no more goods are taken.
  await expect(sheet.getByText(S("storageOff"))).toHaveCount(0);
  await expect(sheet.getByText(S("storageShut"))).toBeVisible();
  await shut(sheet);
});

test("out of reach, a player is told why and cannot pay while the Judge is warned and can", { annotation: { type: "replaces", description: "test-pay-house" } }, async ({ judge, player, ledger }) => {
  const g = await ground(judge, ledger, { reachable: false });
  const reason = label("ACKS-LIB.money.reach.notYours", { who: g.payer.actor.name, place: g.place.name });
  const pickBig = (picker) => picker.locator(`input[name="pick_${g.payer.row.id}"]`);
  const payOf = (picker) => picker.getByRole("button", { name: S("pay.confirm"), exact: true });

  // The player observes the place and owns the payer, but neither they nor anyone they travel with holds the place: the reason shows and Pay stays off with coin picked.
  const playerSheet = await storageOf(player, g.place);
  const asPlayer = await pickerFor(player, playerSheet, g);
  await pickBig(asPlayer).check();
  await expect(asPlayer.locator("[data-pay-reach]")).toHaveText(reason);
  await expect(payOf(asPlayer)).toBeDisabled();
  await shut(asPlayer);
  await shut(playerSheet);
  expect(await coin(judge, g.place.uuid), "nothing reached the place").toBe(0);

  // The Judge's chooser lists every character, the reason is a warning, and Pay goes through.
  const judgeSheet = await storageOf(judge, g.place);
  const asJudge = await pickerFor(judge, judgeSheet, g);
  await expect(asJudge.locator(`select[name="source"] option[value="${g.stranger.actor.id}"]`)).toHaveCount(1);
  const paid = 5;
  await pickBig(asJudge).check();
  await asJudge.locator(`input[name="qty_${g.payer.row.id}"]`).fill(String(paid));
  await expect(asJudge.locator("[data-pay-reach]")).toHaveText(S("pay.judgeReach", { reason }));
  await expect(payOf(asJudge)).toBeEnabled();
  await payOf(asJudge).click();
  await expect.poll(() => coin(judge, g.place.uuid)).toBe(paid * BIG);
  await expect.poll(() => coin(judge, g.payer.uuid)).toBe((g.held - paid) * BIG + 20 * SMALL);
  await shut(judgeSheet);
});
