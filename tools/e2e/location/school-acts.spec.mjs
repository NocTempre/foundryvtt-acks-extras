// @ts-check
/**
 * What a gladiator school's window does past a plain month: a training that
 * fails, a fighter sold and one of the staff dismissed, the buttons that wait
 * and what a Judge's right click on them does, two schools that share a town's
 * purse, a fighter who stands in two, sums halfway between two steps, dice nobody can throw, a rent handed back where the crowd is ashamed of a fighter, a copied
 * school, and a page that follows the clock and its fighters. Every document is the test's own.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {typeof import("../by-hand-school.mjs")} ring
 * @property {typeof import("../school-kit.mjs")} yard
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, card, stored, tab, advanceMonths, ring, yard } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "the school's hand checks: grey buttons, copies, open windows" } };
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.school.${key}`, data);
const { TERMS, holds, schoolOf } = yard;

test("a training that fails puts the fighter among the gone, and the Judge can take it back", NEW, async ({ judge, ledger }) => {
  const { house, fighters: [wren = { uuid: "", name: "" }] } = await schoolOf(ledger, [{ state: "training" }], { school: { terms: { ...TERMS, gradFail: 1 } } });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  const panel = await ring.pickFighter(win, wren.uuid);
  await panel.locator('[data-action="finishTraining"]').click();
  await expect(await card(judge, L("failed"))).toBeVisible();
  await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("out");
  await expect(win.locator('[data-zone="gone"]')).toContainText(wren.name);
  const own = await opens(panel.locator('[data-action="editFighter"]'));
  await own.locator('[name="state"]').selectOption("ready");
  await own.locator('button[data-action="once"]').click();
  await expect(win.locator('[data-zone="ready"]')).toContainText(wren.name);
});

test("a fighter is sold into the keeper's purse, and one of the staff is dismissed", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = { uuid: "", name: "" }] } = await schoolOf(ledger, [{}, {}], { school: { staff: [{ id: "reedstaff0000001", role: "trainer", name: "Sedge", count: 1, wage: 5 }] } });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  const panel = await ring.pickFighter(win, wren.uuid);
  const sale = await opens(panel.locator('[data-action="letGo"]'));
  await sale.locator('[name="gp"]').fill("80");
  await sale.locator('button[data-action="once"]').click();
  await stored(judge, house.uuid, "system.school.fighters").toHaveLength(1);
  await holds(judge, keeper, 280);
  await tab(win, "money");
  await expect(win.locator("[data-money]").filter({ hasText: wren.name })).toContainText("80");
  await tab(win, "staff");
  const asked = await opens(win.locator('[data-role="trainer"] [data-action="socketClear"]'));
  await asked.locator('button[data-action="yes"], button[data-action="ok"]').first().click();
  await stored(judge, house.uuid, "system.school.staff").toHaveLength(0);
});

test("a button that waits is grey for a player, and a Judge's right click goes past it", NEW, async ({ judge, player, ledger }) => {
  const { house, keeper, fighters: [abed = { uuid: "" }, out = { uuid: "" }] } = await schoolOf(ledger, [{}, { state: "out" }], { school: { staff: [{ id: "reedstaff0000001", role: "guard", name: "The watch", count: 1, wage: 900 }] }, system: { paidTo: 0 } });
  await ledger.create("ActiveEffect", { ...ring.BED }, { parent: abed.uuid });
  await advanceMonths(judge, 1);

  const theirs = await openSheet(player, house.uuid);
  await tab(theirs, "yard");
  for (const { uuid } of [abed, out]) {
    const panel = await ring.pickFighter(theirs, uuid);
    for (const act of ["rentOut", "sendToGames"]) await expect(panel.locator(`[data-action="${act}"]`)).toBeDisabled();
  }
  await tab(theirs, "money");
  await expect(theirs.locator('[data-action="payMonth"]')).toBeDisabled();

  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  const bed = await ring.pickFighter(win, abed.uuid);
  // A plain press does nothing: the fighter's record is still clean when the right click has gone through.
  await bed.locator('[data-action="rentOut"]').click();
  const rent = await opens(bed.locator('[data-action="rentOut"]'), "right");
  await rent.locator('[name="fate"]').selectOption("won");
  await rent.locator('button[data-action="once"]').click();
  await holds(judge, keeper, 240);
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  const gone = await ring.pickFighter(win, out.uuid);
  const own = await opens(gone.locator('[data-action="rentOut"]'), "right");
  await expect(own.locator('[name="state"]')).toHaveValue("out");
  await own.locator('button[data-action="cancel"]').click();

  await tab(win, "money");
  await expect(win.locator('[data-action="payMonth"]')).toHaveClass(/is-locked/u);
  const bill = await opens(win.locator('[data-action="payMonth"]'), "right");
  await bill.locator('[name="wages"]').fill("40");
  await bill.locator('button[data-action="once"]').click();
  await holds(judge, keeper, 200);
  // Paid, it greys for another reason and stays.
  await expect(win.locator('[data-action="payMonth"]')).toHaveAttribute("data-tooltip-text", L("nothingOwedJudge"));
  await expect(theirs.locator('[data-action="payMonth"]')).toBeDisabled();
});

test("two schools share their town's purse, and a rent past it is paid with a warning", NEW, async ({ judge, ledger }) => {
  const town = await ledger.create("Actor", { name: `Reed town ${tagOf()}`, type: "acks-extras.location", system: { market: { urbanFamilies: 100 } } });
  // A hundred gold pieces a month for four fighters: three of one school, one of the other.
  const share = (/** @type {number} */ rivals) => ({ system: { seatUuid: town.uuid }, school: { terms: { ...TERMS, fund: 1, rivals } } });
  const [big, small] = [await schoolOf(ledger, [{}, {}, {}], share(1)), await schoolOf(ledger, [{}], share(3))];
  for (const [{ house }, gp] of /** @type {const} */ ([[big, "75"], [small, "25"]])) {
    const win = await openSheet(judge, house.uuid);
    await tab(win, "money");
    await expect(win.locator('[data-tab="money"] dl')).toContainText(gp);
  }
  const win = await openSheet(judge, small.house.uuid);
  await tab(win, "yard");
  await win.locator('[data-action="rentOut"]').click();
  await expect(await card(judge, L("pastPurse", { gp: 25 }))).toBeVisible();
  await holds(judge, small.keeper, 240);
  // What one school took is not off the other's share.
  await stored(judge, big.house.uuid, "system.school.fighters").toHaveLength(3);
  const other = await openSheet(judge, big.house.uuid);
  await tab(other, "money");
  await expect(other.locator('[data-tab="money"] dl dd').last()).toHaveText("75");
});

test("a fighter the crowd is ashamed of is slain, and the school hands the rent back", NEW, async ({ judge, ledger }) => {
  const town = await ledger.create("Actor", { name: `Reed town ${tagOf()}`, type: "acks-extras.location", system: { market: { urbanFamilies: 100 } } });
  const { house, keeper, fighters: [wren = { uuid: "", name: "" }], tag } = await schoolOf(ledger, [{}, {}], { system: { seatUuid: town.uuid }, school: { terms: { ...TERMS, fund: 1, rivals: 0 } } });
  const table = await ledger.create("RollTable", { name: `Reed crowd ${tag}`, formula: "1d1", results: [{ type: "text", description: "Boos", range: [1, 1] }] });
  const place = await ledger.create("Actor", { name: `Reed ring ${tag}`, type: "acks-extras.location", system: { games: { heading: "The ring", crowd: { tableUuid: table.uuid, map: [{ at: 1, verdict: "shamed" }] } } } });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  await ring.pickFighter(win, wren.uuid);
  const send = await opens(win.locator('[data-action="sendToGames"]'));
  await fixtures.pickFrom(send.locator('select[name="ring"]'), { label: place.name });
  await send.locator('button[data-action="once"]').click();
  await expect(win.locator('[data-zone="games"]')).toContainText(wren.name);
  const hall = await openSheet(judge, place.uuid);
  await tab(hall, "games");
  const games = await opens(hall.locator('[data-action="openGames"]'));
  const ruling = await opens(games.locator('[data-action="decideBout"]'), "right");
  await ruling.locator('select[name="winner"]').selectOption("b");
  await ruling.locator('button[data-action="once"]').click();
  await holds(judge, keeper, 250);
  await games.locator('[data-action="askCrowd"]').click();
  await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("dead");
  await holds(judge, keeper, 200);
  await expect(win.locator('[data-zone="gone"]')).toContainText(wren.name);
  // A rent handed back is not taken from the town.
  await yard.pressTitle(win);
  await tab(win, "money");
  await expect(win.locator('[data-tab="money"] dl div').filter({ hasText: L("purse.taken") }).locator("dd")).toHaveText("0");
});

test("a copied school has nobody booked, and a contest is paid to the one that sent the fighter", NEW, async ({ judge, ledger }) => {
  const { house, keeper, tag } = await schoolOf(ledger, [{}]);
  const place = await ledger.create("Actor", { name: `Reed ring ${tag}`, type: "acks-extras.location", system: { games: { heading: "The ring" } } });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  const send = await opens(win.locator('[data-action="sendToGames"]'));
  await fixtures.pickFrom(send.locator('select[name="ring"]'), { label: place.name });
  await send.locator('button[data-action="once"]').click();
  await stored(judge, house.uuid, "system.school.fighters.0.booked.place").toBe(place.uuid);
  const copy = await ring.copyOf(judge, house.uuid);
  await ledger.track(copy, "Actor");
  await stored(judge, copy, "system.school.fighters.0.booked.place").toBe("");
  const hall = await openSheet(judge, place.uuid);
  await tab(hall, "games");
  const games = await opens(hall.locator('[data-action="openGames"]'));
  const ruling = await opens(games.locator('[data-action="decideBout"]'), "right");
  await ruling.locator('select[name="winner"]').selectOption("a");
  await ruling.locator('button[data-action="once"]').click();
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  await holds(judge, keeper, 240);
  await stored(judge, copy, "system.school.fighters.0.fights").toHaveLength(1);
  await stored(judge, copy, "system.log").toHaveLength(0);
});

test("an open school follows the clock and its fighters, and its pages are links", NEW, async ({ judge, ledger }) => {
  const ready = await ring.nowOf(judge) + 86_400 * 10;
  const { house, fighters: [wren = { uuid: "", name: "" }] } = await schoolOf(ledger, [{ state: "training", ready }]);
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  const over = win.locator('[data-zone="training"]').getByText(L("state.over"));
  await expect(over).toHaveCount(0);
  await advanceMonths(judge, 2);
  await expect(over.first()).toBeVisible();
  const own = await openSheet(judge, wren.uuid);
  await own.locator('input[name="name"]').first().fill(`Heron ${wren.name}`);
  await own.locator('input[name="name"]').first().blur();
  await expect(win.locator('[data-zone="training"]')).toContainText(`Heron ${wren.name}`);
  const next = await openSheet(judge, house.uuid);
  for (const id of ["staff", "money", "terms"]) {
    await tab(next, id);
    await expect(next.locator("a[data-book][data-page]").filter({ visible: true }).first()).toBeVisible();
  }
});

test("a sum halfway between two steps takes the lower, and a bargain leaves the prize whole", NEW, async ({ judge, ledger }) => {
  const terms = { ...TERMS, rentVeteran: 25, prize: 30, roundTo: 5, deathTimes: 3 };
  const { house, keeper } = await schoolOf(ledger, [{ worth: 90 }], { school: { terms }, level: 1 });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  const rent = await opens(win.locator('[data-action="rentOut"]'), "right");
  const reads = async (/** @type {string} */ fee, /** @type {string} */ prize) => {
    await expect(rent.locator('[name="rent"]')).toHaveValue(fee);
    await expect(rent.locator('[name="prize"]')).toHaveValue(prize);
  };
  // A quarter of ninety is 22.5, which rents at 20; to the death is three times that.
  await reads("20", "5");
  await rent.locator('[name="death"]').check();
  await reads("60", "20");
  await rent.locator('[name="rent"]').fill("40");
  await rent.locator('[name="fate"]').selectOption("won");
  await rent.locator('button[data-action="once"]').click();
  await holds(judge, keeper, 220);
});

test("a fighter who stands in two schools is booked in both, and paid to the one that sent them", NEW, async ({ judge, player, ledger }) => {
  const [first, second] = [await schoolOf(ledger, [{}]), await schoolOf(ledger, [])];
  const [wren = { uuid: "", name: "" }] = first.fighters;
  const place = await ledger.create("Actor", { name: `Reed ring ${first.tag}`, type: "acks-extras.location", system: { games: { heading: "The ring" } } });
  const other = await openSheet(judge, second.house.uuid);
  await tab(other, "yard");
  await ring.bring(judge, wren.uuid, other.locator('[data-bucket-drop="schoolTake"]'));
  const taking = judge.getByRole("dialog").last();
  await taking.locator('[name="trained"]').check();
  await taking.locator('[name="gp"]').fill("0");
  await taking.locator('button[data-action="once"]').click();
  await expect(await card(judge, L("alsoAt", { name: first.house.name }))).toBeVisible();

  const win = await openSheet(judge, first.house.uuid);
  await tab(win, "yard");
  const send = await opens(win.locator('[data-action="sendToGames"]'));
  await fixtures.pickFrom(send.locator('select[name="ring"]'), { label: place.name });
  await send.locator('button[data-action="once"]').click();
  await stored(judge, first.house.uuid, "system.school.fighters.0.booked.place").toBe(place.uuid);
  const theirs = await openSheet(player, second.house.uuid);
  await tab(theirs, "yard");
  await expect(theirs.locator('[data-zone="games"]')).toContainText(wren.name);
  await expect(theirs.locator('[data-action="rentOut"]')).toBeDisabled();

  const hall = await openSheet(judge, place.uuid);
  await tab(hall, "games");
  const games = await opens(hall.locator('[data-action="openGames"]'));
  const ruling = await opens(games.locator('[data-action="decideBout"]'), "right");
  await ruling.locator('select[name="winner"]').selectOption("a");
  await ruling.locator('button[data-action="once"]').click();
  await holds(judge, first.keeper, 240);
  await holds(judge, second.keeper, 200);
  // The fighter's year is one wherever they stand; the coin is the sender's.
  await stored(judge, second.house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
});

test("dice nobody can throw are asked for, and one healer does not serve a yard that needs two", NEW, async ({ judge, ledger }) => {
  const terms = { ...TERMS, fateRoll: "a coin", healEach: 1, perHealer: 1 };
  const { house, keeper } = await schoolOf(ledger, [{}, {}], { school: { terms, staff: [{ id: "reedstaff0000001", role: "healer", name: "Sedge", count: 1, wage: 5 }] } });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "staff");
  await expect(win.locator('[data-role="healer"]')).toContainText(L("short"));
  await tab(win, "yard");
  const rent = await opens(win.locator('[data-action="rentOut"]'));
  await rent.locator('[name="fate"]').selectOption("lost");
  await rent.locator('button[data-action="once"]').click();
  await holds(judge, keeper, 250);
});
