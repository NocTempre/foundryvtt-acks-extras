// @ts-check
/**
 * What a tester without sight of the code asked of a caravan's trip: days that
 * end between two grounds, whole days that come out even, the short last day,
 * a hand past either end, a log set right, a wagon at ground it cannot cross,
 * two caravans in one day, a second route, a trip turned round, and the switch
 * turned off on the way. Every figure is the test's own, and nothing is thrown.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ live: (url: string) => void, shut: (win: Locator) => Promise<void>, label: (key: string, data?: object) => string }} Helpers */

const { expect, trading, play, fillSocket, opens } = fixtures;
const { clock, figure, groundIn, milesLogged, moveByHand, pane, patchedWay, planOn, planTrip, routeByHand, setOut, town, tripAt, turnTo, type, typeWay, walkDay } = trading;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, shut, label } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** @type {(key: string, data?: object) => string} */
const says = (key, data) => label(`ACKS-MARKETS.trip.${key}`, data);

/** @type {(judge: Page, ledger: Ledger, name: string, people?: Made[]) => Promise<string>} A travel party, its own window shut. */
async function band(judge, ledger, name, people) {
  const { sheet, uuid } = await play.party(judge, ledger, name, people ?? [await play.person(ledger, `${name}'s guide`)]);
  await shut(sheet);
  return uuid;
}

/** @type {(judge: Page, ledger: Ledger, on: { miles: number, pace: number, surfaces?: string[], people?: Made[] }) => Promise<{ party: string, ford: string, harbor: string, journey: Locator }>} A party planned on a new route at a typed pace, its Journey page open. The pace is the one on open ground, which a drawn road quickens. */
async function planned(judge, ledger, { miles, pace, surfaces = ["none"], people }) {
  const { ford, harbor } = await patchedWay(ledger, surfaces);
  const party = await band(judge, ledger, "Old caravan", people);
  await planOn(judge, party, { from: ford, to: harbor }, miles);
  await paceTyped(judge, party, pace);
  await turnTo(judge, "journey");
  return { party, ford, harbor, journey: pane(judge, "journey") };
}

/** @type {(judge: Page, party: string, pace: number) => Promise<void>} Type a pace and press Enter, which keeps the one the caravan works out already too. */
async function paceTyped(judge, party, pace) {
  await turnTo(judge, "caravan");
  const box = figure(pane(judge, "caravan"), "pace", "");
  await box.fill(String(pace));
  await box.press("Enter");
  await tripAt(judge, party, "pace").toBe(pace);
}

/** @type {(judge: Page, party: string, days: number[]) => Promise<void>} Walk whole days and see what each comes to. */
async function walks(judge, party, days) {
  const before = await milesLogged(judge, party);
  for (const at of days.keys()) {
    await walkDay(judge, party);
    expect(await milesLogged(judge, party)).toEqual([...before, ...days.slice(0, at + 1)]);
  }
}

/** @type {(judge: Page, harbor: string) => Promise<void>} Open a route from the window's list by the market it leads to. */
async function openRouteTo(judge, harbor) {
  await turnTo(judge, "all");
  await pane(judge, "all").locator('button[data-action="pickRoute"]').filter({ hasText: harbor }).first().click();
}

test("a day that starts on the road and ends in the hills is shared between them @corpus", NEW, async ({ judge, ledger }) => {
  const { party, journey } = await planned(judge, ledger, { miles: 29, pace: 18, surfaces: ["paved", "none"] });
  await typeWay(judge, [["grassland", "paved", 9, 18], ["hills", "none", 20, 8]]);
  await expect(journey).toContainText(says("dayOf", { day: 1, days: 3 }));
  await setOut(judge, party);
  await walks(judge, party, [13, 8, 8]);
  await tripAt(judge, party, "stage").toBe("arrived");
});

test("a trip of exactly three days says three, whatever its pieces add up to @corpus", NEW, async ({ judge, ledger }) => {
  const { party, journey } = await planned(judge, ledger, { miles: 36, pace: 12, surfaces: ["none", "earth", "paved"] });
  await typeWay(judge, [["grassland", "none", 12, 12], ["hills", "earth", 14, 12], ["scrubland", "none", 10, 12]]);
  await expect(journey).toContainText(says("dayOf", { day: 1, days: 3 }));
  await setOut(judge, party);
  await walks(judge, party, [12, 12, 12]);
  await tripAt(judge, party, "stage").toBe("arrived");
  await expect(journey).toContainText(says("arrivedIn", { days: 3 }));
});

test("the last day is as short as the way, and a press after it walks nothing @corpus", NEW, async ({ judge, ledger }) => {
  const { party, journey } = await planned(judge, ledger, { miles: 60, pace: 24 });
  await setOut(judge, party);
  await walks(judge, party, [24, 24, 12]);
  await tripAt(judge, party, "stage").toBe("arrived");
  const go = journey.locator('[data-action="caravanDay"]');
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await expect(journey).toContainText(says("arrivedIn", { days: 3 }));
  const stood = await clock(judge);
  // Not even the Judge's right click walks a caravan on from its market.
  const board = await opens(go, "right");
  await board.locator('[data-action="once"]').click();
  await expect(play.told(judge, label("ACKS-MARKETS.trade.error.tripOver"))).toBeVisible();
  expect(await clock(judge)).toBe(stood);
  expect(await milesLogged(judge, party)).toEqual([24, 24, 12]);
});

test("moved by hand past either end, a caravan stops at the market @corpus", NEW, async ({ judge, ledger }) => {
  const { party, journey } = await planned(judge, ledger, { miles: 60, pace: 18 });
  await setOut(judge, party);
  await walks(judge, party, [18]);
  const stood = await clock(judge);
  await moveByHand(judge, party, 68);
  expect(await milesLogged(judge, party)).toEqual([18, 42]);
  await tripAt(judge, party, "stage").toBe("arrived");
  await expect(journey).toContainText(says("milesLeft", { miles: 0 }));
  await moveByHand(judge, party, 18);
  await tripAt(judge, party, "stage").toBe("underway");
  await moveByHand(judge, party, -7);
  expect(await milesLogged(judge, party)).toEqual([0, 0]);
  await expect(journey).toContainText(says("milesLeft", { miles: 60 }));
  expect(await clock(judge)).toBe(stood);
});

test("a day cut short in the log moves the caravan back, and the next days go on from there @corpus", NEW, async ({ judge, ledger }) => {
  const { party, journey } = await planned(judge, ledger, { miles: 60, pace: 24 });
  await setOut(judge, party);
  await walks(judge, party, [24, 24]);
  const stood = await clock(judge);
  await turnTo(judge, "log");
  const log = pane(judge, "log");
  await type(figure(log, "dayNote", "1"), "A fight");
  await tripAt(judge, party, "days.1.note").toBe("A fight");
  await type(figure(log, "dayMiles", "1"), 9);
  await tripAt(judge, party, "days.1.miles").toBe(9);
  await tripAt(judge, party, "days.1.note").toBe("A fight");
  expect(await clock(judge)).toBe(stood);
  await turnTo(judge, "journey");
  await expect(journey).toContainText(says("milesLeft", { miles: 27 }));
  await walks(judge, party, [24, 3]);
  await tripAt(judge, party, "stage").toBe("arrived");
});

test("a wagon at a forest with no road is stopped by name, the Judge goes past, and hills never stop it @corpus", NEW, async ({ judge, ledger }) => {
  const wagon = await ledger.create("Actor", trading.wagonOf("Old cart", { tiers: [], team: { heavyHorse: 2 }, room: 100 }));
  const driver = await play.person(ledger, "Tam");
  await play.aboard(judge, driver, wagon, "crew");
  const { party, journey } = await planned(judge, ledger, { miles: 24, pace: 12, surfaces: ["paved", "none"], people: [driver, await play.person(ledger, "Bo")] });
  await typeWay(judge, [["grassland", "none", 12, 12], ["forest", "none", 12, 8]]);
  await setOut(judge, party);
  await walks(judge, party, [12]);
  const forest = says("barred", { wagon: "Old cart", ground: label("ACKS-VEHICLES.terrain.forest") });
  await expect(journey).toContainText(forest);
  const go = journey.locator('[data-action="caravanDay"]');
  await expect(go).toHaveAttribute("aria-disabled", "true");
  const stood = await clock(judge);
  await go.dispatchEvent("click");
  expect(await clock(judge)).toBe(stood);
  expect(await milesLogged(judge, party)).toEqual([12]);
  // In hills it is not held; back in the forest, the Judge's board takes it on.
  const second = groundIn(journey, 1);
  await second.selectOption("hills");
  await expect(go).not.toHaveAttribute("aria-disabled", "true");
  await expect(journey).not.toContainText(says("barred", { wagon: "Old cart", ground: label("ACKS-VEHICLES.terrain.hills") }));
  await second.selectOption("forest");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await walks(judge, party, [8, 4]);
});

test("two caravans walk the same day and the date moves once @corpus", NEW, async ({ judge, ledger }) => {
  const { party: one, journey } = await planned(judge, ledger, { miles: 60, pace: 18 });
  await setOut(judge, one);
  await moveByHand(judge, one, 18);
  const two = await band(judge, ledger, "Salt sellers");
  await planTrip(judge, two);
  await paceTyped(judge, two, 18);
  await pane(judge, "caravan").locator('[data-action="swapEnds"]').click();
  await setOut(judge, two);
  await moveByHand(judge, two, 31);

  const show = async (/** @type {string} */ party, /** @type {number} */ left) => {
    await journey.locator(`button[data-action="pickCaravan"][data-uuid="${party}"]`).click();
    await expect(journey).toContainText(says("milesLeft", { miles: left }));
  };
  await show(one, 42);
  const morning = await clock(judge);
  await walkDay(judge, one);
  await expect(journey).toContainText(says("milesLeft", { miles: 24 }));
  const evening = await clock(judge);
  expect(evening).toBeGreaterThan(morning);
  // The first press moved nobody else, and the second caravan's day is the same one.
  await show(two, 29);
  await expect(journey).toContainText(says("clockPassed"));
  await walkDay(judge, two);
  await expect(journey).toContainText(says("milesLeft", { miles: 11 }));
  expect(await clock(judge)).toBe(evening);
  await expect(journey).not.toContainText(says("clockPassed"));
});

test("a caravan under way is refused a second route by the name of the first, and taken once it has arrived @corpus", NEW, async ({ judge, ledger }) => {
  const { party, ford, journey } = await planned(judge, ledger, { miles: 30, pace: 18 });
  await setOut(judge, party);
  await walks(judge, party, [18]);
  const way = await trading.partOf(judge, party, "routeId");
  const hill = await ledger.create("Actor", town("Old hill", 5));
  await routeByHand(judge, { from: ford, to: hill.uuid, miles: 10 });
  await turnTo(judge, "caravan");
  const caravan = pane(judge, "caravan");
  await fillSocket(caravan.locator('[data-bucket="caravan"]'), party);
  await expect(play.told(judge, label("ACKS-MARKETS.trade.error.caravanAway", { from: "Old ford", to: "Old harbor" }))).toBeVisible();
  await tripAt(judge, party, "routeId").toBe(way);
  expect(await milesLogged(judge, party)).toEqual([18]);
  await openRouteTo(judge, "Old harbor");
  await turnTo(judge, "journey");
  await expect(journey).toContainText(says("milesLeft", { miles: 12 }));
  await walks(judge, party, [12]);
  await tripAt(judge, party, "stage").toBe("arrived");
  await openRouteTo(judge, "Old hill");
  await planTrip(judge, party);
  expect(await milesLogged(judge, party)).toEqual([]);
  expect(await trading.partOf(judge, party, "routeId")).not.toBe(way);
});

test("turned round on its way, a caravan goes back the miles it came and keeps its log @corpus", NEW, async ({ judge, ledger }) => {
  const { party, journey } = await planned(judge, ledger, { miles: 96, pace: 24, surfaces: ["paved", "earth", "gravel"] });
  await typeWay(judge, [["grassland", "paved", 24, 24], ["hills", "paved", 24, 16], ["forest", "paved", 48, 16]]);
  await setOut(judge, party);
  await walks(judge, party, [24, 16]);
  await turnTo(judge, "caravan");
  await pane(judge, "caravan").locator('[data-action="swapEnds"]').click();
  await tripAt(judge, party, "turned").toBe(2);
  await tripAt(judge, party, "stage").toBe("underway");
  await turnTo(judge, "journey");
  await expect(journey).toContainText(says("milesLeft", { miles: 40 }));
  await expect(journey).toContainText(says("dayOf", { day: 3, days: 4 }));
  await walks(judge, party, [16, 24]);
  await tripAt(judge, party, "stage").toBe("arrived");
  await turnTo(judge, "log");
  await expect(pane(judge, "log")).toContainText(says("nothingDue"));
});

test("the switch turned off on the way leaves the trip where it stands and gives it back @corpus", NEW, async ({ judge, ledger }) => {
  const wagon = await ledger.create("Actor", trading.wagonOf("Old cart", { stone: 111, tiers: [], team: { heavyHorse: 2 }, room: 100 }));
  const driver = await play.person(ledger, "Tam");
  await play.aboard(judge, driver, wagon, "crew");
  const { party, journey } = await planned(judge, ledger, { miles: 60, pace: 18, people: [driver] });
  await setOut(judge, party);
  await walks(judge, party, [18]);
  const go = journey.locator('[data-action="caravanDay"]');
  const over = async () => {
    await turnTo(judge, "load");
    await expect(pane(judge, "load")).toContainText(says("overBy", { stone: 11 }));
    await turnTo(judge, "journey");
  };
  await play.withSettings(judge, { marketsCaravanDays: false }, async () => {
    const stood = await clock(judge);
    await expect(go).toHaveAttribute("aria-disabled", "true");
    await moveByHand(judge, party, 28);
    await expect(journey).toContainText(says("milesLeft", { miles: 32 }));
    expect(await clock(judge)).toBe(stood);
    // What was typed stays; no wagon pace is worked out, and none reads as nought.
    await turnTo(judge, "caravan");
    await expect(figure(pane(judge, "caravan"), "pace", "")).toHaveValue("18");
    await expect(figure(pane(judge, "caravan"), "moverPace").first()).toHaveValue("");
    await over();
  });
  await expect(go).not.toHaveAttribute("aria-disabled", "true");
  await expect(journey).toContainText(says("milesLeft", { miles: 32 }));
  expect(await milesLogged(judge, party)).toEqual([18, 10]);
  await over();
});
