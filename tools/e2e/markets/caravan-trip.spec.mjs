// @ts-check
/**
 * A caravan's trip along a trade route, played in the routes window: a party
 * is put on it, walks its days along the road, is moved and corrected by hand,
 * and arrives; what is left with the automation off; and what a player sees of
 * it. Every figure is the test's own, and no encounter is thrown.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(judge: Page, ledger: Ledger, scene: string, points: number[][]) => Promise<unknown>} drawRoad
 * @property {(key: string, data?: object) => string} label
 */

const { expect, trading, play, fillSocket } = fixtures;
const { clock, standsAt, pane, figure, type, town, traveller, routeByHand, planTrip, setOut, tripAt, turnTo, walkDay, walkQuietly } = trading;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, shut, playerIds, drawRoad, label } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [OBSERVER, OWNER] = [2, 3];
const WAY = 30;

/** @type {(judge: Page, ledger: Ledger, people?: (markets: string[]) => Promise<Made[]>) => Promise<{ ford: Made, harbor: Made, scene: Made, party: Made }>} Two markets on a bent road, a route laid along it, and a party beside them; the routes window open on the route. */
async function onTheRoute(judge, ledger, people) {
  const ford = await ledger.create("Actor", town("Old ford", 3));
  const harbor = await ledger.create("Actor", town("Old harbor", 5));
  const scene = await ledger.create("Scene", { name: "Old road", width: 1200, height: 800, padding: 0, ownership: { default: OBSERVER }, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  for (const [{ id }, x] of /** @type {[Made, number][]} */ ([[ford, 300], [harbor, 700]])) await ledger.create("Token", { actorId: id, actorLink: true, x, y: 300 }, { parent: scene.uuid });
  await drawRoad(judge, ledger, scene.uuid, [[350, 350], [550, 200], [750, 350]]);
  const members = await people?.([ford.uuid, harbor.uuid]) ?? [await play.person(ledger, "Ada"), await play.person(ledger, "Bo")];
  const { sheet, ...party } = await play.party(judge, ledger, "Old caravan", members);
  await shut(sheet);
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: WAY });
  return { ford, harbor, scene, party };
}

/** @type {(page: Page, party: string, miles: number) => Promise<void>} Say on the Move by hand board how far along its way a caravan stands. */
async function moveTo(page, party, miles) {
  const open = await fixtures.opens(pane(page, "journey").locator('[data-action="moveCaravan"]'));
  await open.locator('[name="miles"]').fill(String(miles));
  await open.locator('[data-action="once"]').click();
  await expect(open).toHaveCount(0);
  await expect(pane(page, "journey")).toContainText(label("ACKS-MARKETS.trip.milesLeft", { miles: WAY - miles }));
  await tripAt(page, party, "stage").toBe(miles < WAY ? "underway" : "arrived");
}

test("a caravan walks its days along the road, is set right by hand, and arrives @corpus", NEW, async ({ judge, ledger }) => {
  const { party, scene } = await onTheRoute(judge, ledger);
  await planTrip(judge, party.uuid);
  const caravan = pane(judge, "caravan");
  await type(figure(caravan, "pace", ""), 15);
  await tripAt(judge, party.uuid, "pace").toBe(15);
  // The two open hands put the worked pace back.
  await caravan.locator('[data-action="ownFigure"][data-name="pace"]').click();
  await tripAt(judge, party.uuid, "pace").toBe(null);
  const journey = await setOut(judge, party.uuid);

  const before = await clock(judge);
  await walkDay(judge, party.uuid, 12);
  await tripAt(judge, party.uuid, "days.0.miles").toBe(12);
  expect(await clock(judge)).toBeGreaterThan(before);
  // The party's own token has come along the road, off the ford and short of the harbor.
  const stands = await standsAt(judge, scene.uuid, party.id);
  expect(stands).toHaveLength(1);
  expect(stands[0]).toBeGreaterThan(300);
  expect(stands[0]).toBeLessThan(700);

  // Back by hand: the clock stands, and the miles come off the log.
  const stood = await clock(judge);
  await moveTo(judge, party.uuid, 5);
  await tripAt(judge, party.uuid, "days.0.miles").toBe(5);
  expect(await clock(judge)).toBe(stood);

  // A day of the log set right moves the caravan with it.
  await turnTo(judge, "log");
  await type(figure(pane(judge, "log"), "dayMiles", "0"), 20);
  await tripAt(judge, party.uuid, "days.0.miles").toBe(20);
  await type(figure(pane(judge, "log"), "dayNote", "0"), "A ferry");
  await tripAt(judge, party.uuid, "days.0.note").toBe("A ferry");

  // The last day ends at the harbor, whatever miles are typed.
  await turnTo(judge, "journey");
  await walkQuietly(journey, 40);
  await tripAt(judge, party.uuid, "stage").toBe("arrived");
  await tripAt(judge, party.uuid, "days.1.miles").toBe(10);
});

test("a day in camp passes and makes no miles @corpus", NEW, async ({ judge, ledger }) => {
  const { party } = await onTheRoute(judge, ledger);
  await planTrip(judge, party.uuid);
  const journey = await setOut(judge, party.uuid);
  await figure(journey, "dayKind").selectOption("camp");
  const before = await clock(judge);
  await walkDay(judge, party.uuid);
  await tripAt(judge, party.uuid, "days.0.miles").toBe(0);
  await tripAt(judge, party.uuid, "stage").toBe("underway");
  expect(await clock(judge)).toBeGreaterThan(before);

  // Turned round before its first mile it stands at the market it left, still under way, its day in the log.
  await turnTo(judge, "caravan");
  await pane(judge, "caravan").locator('[data-action="swapEnds"]').click();
  await tripAt(judge, party.uuid, "turned").toBe(1);
  await tripAt(judge, party.uuid, "stage").toBe("underway");
  await tripAt(judge, party.uuid, "days.length").toBe(1);
});

test("with its switch off a caravan's day is greyed, and the Judge moves it by hand", NEW, async ({ judge, ledger }) => {
  const { party, ford } = await onTheRoute(judge, ledger);
  await play.withSettings(judge, { marketsCaravanDays: false }, async () => {
    await planTrip(judge, party.uuid);
    const caravan = pane(judge, "caravan");
    await expect(figure(caravan, "pace", "")).toHaveValue("");
    await expect(caravan).toContainText(label("ACKS-MARKETS.trip.needsPace"));
    await expect(caravan.locator('[data-action="ok"]')).toHaveAttribute("aria-disabled", "true");
    // A pace typed stands for every ground.
    await type(figure(caravan, "pace", ""), 12);
    await tripAt(judge, party.uuid, "pace").toBe(12);
    const journey = await setOut(judge, party.uuid);
    await expect(figure(journey, "kindPace").first()).toHaveValue("12");
    await expect(journey.locator('[data-action="caravanDay"]')).toHaveAttribute("aria-disabled", "true");
    await moveTo(judge, party.uuid, 18);
    // Under way here, it is not taken for another route.
    const way = await trading.partOf(judge, party.uuid, "routeId");
    const hill = await ledger.create("Actor", town("Old hill", 5));
    await routeByHand(judge, { from: ford.uuid, to: hill.uuid, miles: 10 });
    await turnTo(judge, "caravan");
    await fillSocket(caravan.locator('[data-bucket="caravan"]'), party.uuid);
    await expect(play.told(judge, label("ACKS-MARKETS.trade.error.caravanAway", { from: "Old ford", to: "Old harbor" }))).toBeVisible();
    await tripAt(judge, party.uuid, "routeId").toBe(way);
  });
});

test("a player follows their own caravan, and neither moves it nor is told what is thrown or met @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  /** @type {Made[]} */
  const own = [];
  const { party } = await onTheRoute(judge, ledger, async (been) => {
    own.push(await ledger.create("Actor", traveller("Marcus", been, { ownership: { default: 0, [seat]: OWNER } })));
    return own;
  });
  const marcus = own[0]?.uuid ?? "";
  await planTrip(judge, party.uuid);
  await type(figure(pane(judge, "caravan"), "pace", ""), 12);
  await tripAt(judge, party.uuid, "pace").toBe(12);
  await trading.openAsTrader(judge, player, marcus);
  // Planning, they may turn it round and leave a figure alone.
  await turnTo(player, "caravan");
  const caravan = pane(player, "caravan");
  await expect(caravan.locator('[data-action="swapEnds"]')).not.toHaveAttribute("aria-disabled", "true");
  await expect(figure(caravan, "pace", "")).toBeDisabled();
  await setOut(judge, party.uuid);
  await turnTo(player, "journey");
  const journey = pane(player, "journey");
  await expect(journey).toContainText("Old caravan");
  await expect(journey).not.toContainText(label("ACKS-MARKETS.trip.throwsHead"));
  await expect(journey.locator('[data-action="moveCaravan"]')).toBeDisabled();
  await expect(journey.locator('[data-action="caravanDay"]')).toHaveAttribute("aria-disabled", "true");
  for (const name of ["kindMiles", "kindPace", "dayKind"]) await expect(figure(journey, name).first()).toBeDisabled();

  // A day later the Judge's log names what was met there. The player's holds the day, and neither the meeting nor that anything was thrown for.
  await trading.metInSecret(judge, party.uuid, "Wolves in the dusk");
  // A typed pace is on open ground, and the way's own page says what it makes of a road.
  await turnTo(judge, "journey");
  const onRoad = Number(await figure(pane(judge, "journey"), "kindPace").first().inputValue());
  expect(onRoad, "a road is quicker than the 12 typed").toBeGreaterThan(12);
  await walkDay(judge, party.uuid);
  const [made] = await trading.milesLogged(judge, party.uuid);
  expect(made, "the day makes the page's miles, to the end of the way at most").toBe(Math.min(onRoad, WAY));
  await turnTo(judge, "log");
  await expect(pane(judge, "log")).toContainText("Wolves in the dusk");
  await turnTo(player, "log");
  const log = pane(player, "log");
  await expect(figure(log, "dayMiles", "0")).toHaveValue(String(made));
  await expect(log).not.toContainText("Wolves in the dusk");
  await expect(log).not.toContainText(label("ACKS-MARKETS.trip.nothingMet"));
  // A right click on a greyed control is the Judge's alone.
  await turnTo(player, "journey");
  await play.postsNothing(player, () => journey.locator('[data-action="caravanDay"]').dispatchEvent("contextmenu", { button: 2 }));
  await expect(player.getByLabel(label("ACKS-MARKETS.trip.withThrows"))).toHaveCount(0);
  await tripAt(judge, party.uuid, "days.length").toBe(1);
});

test("setting out leaves the market, and the gate at the far end is filled in from the caravan", NEW, async ({ judge, ledger }) => {
  /** @type {Made[]} */
  const people = [];
  const { party, ford, harbor, scene } = await onTheRoute(judge, ledger, async () => {
    people.push(await play.person(ledger, "Ada"), await play.person(ledger, "Bo"));
    return people;
  });
  const [ada, bo] = people.map(({ uuid }) => uuid);
  // Ada stands at the market she enters; Bo, of her covenant and her caravan, is in on the same visit and goes with her.
  await ledger.create("Token", { actorId: people[0]?.id, actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  await planTrip(judge, party.uuid);
  await shut(await trading.throughTheGate(judge, ford.uuid, ada ?? ""));
  await play.posts(judge, label("ACKS-MARKETS.trip.hasLeft", { market: "Old ford", names: "Ada, Bo" }), () => setOut(judge, party.uuid));
  await fixtures.stored(judge, ford.uuid, "system.market.goods.ventures.0.entered").toBe(false);

  await moveTo(judge, party.uuid, WAY);
  await turnTo(judge, "log");
  await pane(judge, "log").locator('[data-action="openGate"]').click();
  const gate = judge.locator("[data-venture-entry]");
  const rider = gate.locator(`[data-entry="rider"][value="${bo}"]`);
  await expect(gate.locator("[data-entry-refill]")).toBeVisible();
  await expect(rider).toBeChecked();
  await rider.uncheck();
  await expect(rider).not.toBeChecked();
  await gate.locator("[data-entry-refill]").click();
  await expect(rider).toBeChecked();
  // Nothing is entered until the button is pressed.
  await fixtures.stored(judge, harbor.uuid, "system.market.goods.ventures.length").toBe(0);
});
