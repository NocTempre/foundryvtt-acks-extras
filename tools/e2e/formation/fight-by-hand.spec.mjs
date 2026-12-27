// @ts-check
/**
 * One fight in the wilds made two ways, from an encounter's card and from
 * nothing in its own window, is the same fight: whole records as it is made and
 * once it is dressed for a skirmish, the same platoons on the map, the same
 * orders and cards at the same dice, and the same aftermath, of the skirmish and
 * of the one roll. Every name and figure is the test's own.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("../wilds.mjs").Fight} Fight */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {Pick<import("../play.mjs").Seats, "judge" | "ledger">} Seats */
/** @typedef {import("@playwright/test").Page} Page */

const { expect, play, wilds } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live } = /** @type {{ live: (url: string) => void }} */ (/** @type {unknown} */ (fixtures));
const { label, stored, tab } = play;

live(import.meta.url);

const MET = 43;
const MIDDLE = { x: 3000, y: 3000 };
const scores = (/** @type {number} */ level) => ({ details: { level }, scores: { int: { value: 13 }, wis: { value: 12 }, cha: { value: 16 } } });

/** @type {(seats: Seats, tag: string) => Promise<{ captain: Made, second: Made, friend: Made, last: Made, chief: Made, spears: Made, party: Made, place: Made, met: { uuid: string, name: string, count: number, lair: boolean }[] }>} Everybody both fights are had by, in the world before either is made. */
async function people({ judge, ledger }, tag) {
  const named = (/** @type {string} */ name) => `${name} ${tag}`;
  const [captain, second, friend, last] = [await play.person(ledger, named("Mira"), scores(6)), await play.person(ledger, named("Tobin"), scores(4)), await play.person(ledger, named("Ansa"), scores(3)), await play.person(ledger, named("Pell"), scores(2))];
  const body = { hp: { value: 5, max: 5, hd: "1d8" }, ac: { value: 2 }, attack: { throw: 9 }, movement: { base: 120 } };
  const reed = await play.beast(ledger, named("Reed raider"), body);
  const heron = await play.beast(ledger, named("Heron hound"), body);
  const chief = await play.beast(ledger, named("Reed chief"), body);
  for (const one of [reed, heron]) await ledger.create("Item", { name: "Reed spear", type: "weapon", system: { equipped: true, melee: true, missile: false, damage: { base: { formula: "1d6" } } } }, { parent: one.uuid });
  const spears = await ledger.create("Actor", wilds.troop(named("River guard"), 34, { system: body }));
  const place = await ledger.create("Actor", { name: named("The toll bridge"), type: "acks-extras.location" });
  const party = await play.party(judge, ledger, named("The bridge company"), [captain, second, friend, last]);
  return { captain, second, friend, last, chief, spears, party, place, met: [{ uuid: reed.uuid, name: reed.name, count: MET, lair: true }, { uuid: heron.uuid, name: heron.name, count: 1, lair: false }] };
}

/** @type {(seats: Seats, who: Awaited<ReturnType<typeof people>>) => Promise<[Fight, Fight]>} The fight the card makes, and the same one made in its window from nothing. */
async function bothWays({ judge, ledger }, { met, party, place }) {
  const opened = await wilds.cardFight(judge, ledger, { party, met, place });
  const { name } = /** @type {{ name: string }} */ (await wilds.recordOf(judge, opened.uuid));
  const mine = await wilds.blankFight(judge, ledger, name);
  await wilds.choose(judge, mine, "heroes", "fight-parties", party.uuid);
  await wilds.choose(judge, mine, "heroes", "fight-place", place.uuid);
  for (const { uuid } of met) await wilds.choose(judge, mine, "forces", "fight-foes", uuid);
  const { foes } = await wilds.held(judge, mine.uuid);
  for (const [at, { count }] of met.entries()) if (count > 1) await wilds.types(judge, mine, count, { on: "figures", field: "count", row: `foes.${foes[at]?.id}` });
  await tab(mine.sheet, "figures");
  await wilds.figure(mine.sheet, "figures", "lair").check();
  await stored(judge, mine.uuid, "system.lair").toBe(true);
  return [opened, mine];
}

/** @type {(judge: Page, fight: Fight, who: Awaited<ReturnType<typeof people>>) => Promise<void>} Dress a fight for a skirmish: troops, officers, who goes with whom, formations and figures. */
async function dressed(judge, fight, { captain, second, friend, last, chief, spears }) {
  await wilds.choose(judge, fight, "forces", "fight-units", spears.uuid);
  await wilds.choose(judge, fight, "forces", "fight-commander-ours", captain.uuid);
  await wilds.choose(judge, fight, "forces", "fight-commander-theirs", chief.uuid);
  const { units: [guard], bands: [band] } = await wilds.held(judge, fight.uuid);
  await wilds.drags(judge, fight, `fight-lieutenant-${guard?.id}`, second.uuid);
  await wilds.drags(judge, fight, `fight-with-${guard?.id}`, friend.uuid);
  await wilds.stands(judge, fight, guard?.id ?? "", { formation: "phalanxFoot" });
  await wilds.stands(judge, fight, band?.id ?? "", { formation: "looseFoot", size: "man" });
  const rear = wilds.socket(wilds.pageOf(fight.sheet, "heroes"), "fight-rear");
  await tab(fight.sheet, "heroes");
  if (await rear.count()) await wilds.choose(judge, fight, "heroes", "fight-rear", last.uuid);
  for (const [field, value] of /** @type {[string, number][]} */ ([["skirmish.ours.points", 7], ["skirmish.ours.reach", 90], ["skirmish.theirs.points", 6], ["skirmish.theirs.reach", 80]])) await wilds.types(judge, fight, value, { on: "forces", field });
  await wilds.types(judge, fight, 1, { on: "figures", field: "skirmish.theirs.strategic" });
  await wilds.types(judge, fight, 40, { on: "figures", field: "speed", row: `units.${guard?.id}` });
}

test("a skirmish made by hand equals the one an encounter's card makes, whole and in play", { annotation: { type: "replaces", description: "hand-built against made, the skirmish of a wilderness encounter" } }, async ({ judge, ledger }) => {
  test.setTimeout(900_000);
  const who = await people({ judge, ledger }, "of the skirmish");
  const both = await bothWays({ judge, ledger }, who);
  const [made, mine] = both;
  expect(await wilds.recordOf(judge, mine.uuid)).toEqual(await wilds.recordOf(judge, made.uuid));
  for (const fight of both) await dressed(judge, fight, who);
  const before = await wilds.recordOf(judge, made.uuid);
  expect(await wilds.recordOf(judge, mine.uuid)).toEqual(before);

  /** @type {{ laid: object, round: object, felled: object, after: object }[]} */
  const played = [];
  await wilds.tracksActors(judge, ledger, async () => {
    for (const fight of both) {
      const { sheet, uuid } = fight;
      const scene = await ledger.create("Scene", { name: "Reed ford", width: 6000, height: 6000, grid: { type: 1, size: 100, distance: 5, units: "ft" }, tokenVision: false });
      await play.viewScene(judge, scene.id);
      await wilds.lookAt(judge, MIDDLE);
      await wilds.seeded(judge, 1977);
      const card = (await wilds.cards(judge)).length;
      await play.openSheet(judge, uuid);
      await wilds.begins(judge, fight);
      const laid = await wilds.groundOf(judge, uuid);
      expect(wilds.upIn(laid, 0).length).toBeGreaterThan(0);
      const { units, bands } = await wilds.held(judge, uuid);
      await play.shut(sheet);
      /** @type {string[]} */
      const moves = [];
      for (const [side, platoons] of /** @type {["ours" | "theirs", typeof units][]} */ ([["ours", units], ["theirs", bands.filter(({ men }) => men > 1)]])) {
        await wilds.atTurn(judge, uuid, side);
        await wilds.opensOrders(judge, uuid, side);
        for (const { id } of platoons) moves.push(await wilds.closes(judge, uuid, side, id));
      }
      // Ours close with them, and those met then have a foe in contact.
      expect(moves[0]).toBe("charge");
      const round = await wilds.groundOf(judge, uuid);
      const said = await wilds.cards(judge, card);
      const { skirmish } = await wilds.held(judge, uuid);
      const again = { uuid, sheet: await play.openSheet(judge, uuid) };
      await wilds.finishes(judge, again);
      await play.shut(again.sheet);
      played.push({ laid, round: { moves, round, said }, felled: { ours: skirmish.ours.spent, theirs: skirmish.theirs.spent }, after: await wilds.recordOf(judge, uuid) });
      expect(await wilds.groundOf(judge, uuid)).toEqual([]);
    }
  });
  const [first, second] = played;
  expect(second?.laid).toEqual(first?.laid);
  expect(second?.round).toEqual(first?.round);
  expect(second?.felled).toEqual(first?.felled);
  expect(second?.after).toEqual(first?.after);
});

test("the one roll of a fight made by hand comes to what the card's comes to @corpus", { annotation: { type: "replaces", description: "hand-built against made, the wilderness fight window" } }, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const outcomes = await play.printed(judge, "forays", "outcomes");
  if (!outcomes) play.blocked("needs import: the results of a fight in the wilds");
  const who = await people({ judge, ledger }, "of the one roll");
  const both = await bothWays({ judge, ledger }, who);
  for (const fight of both) await wilds.choose(judge, fight, "forces", "fight-units", who.spears.uuid);
  /** @type {object[]} */
  const played = [];
  for (const { uuid, sheet } of both) {
    await play.openSheet(judge, uuid);
    // A worth at which these dice bring the expedition back, so that there is experience to compare.
    await wilds.types(judge, { uuid, sheet }, 560, { on: "figures", field: "hand.xpTotal" });
    await tab(sheet, "roll");
    const shown = await wilds.pageOf(sheet, "roll").innerText();
    const card = (await wilds.cards(judge)).length;
    await wilds.seeded(judge, 1979);
    await wilds.foot(sheet, "fightRoll").click();
    await stored(judge, uuid, "system.state").toBe("rolled");
    await expect(wilds.foot(sheet, "fightApply")).toBeVisible();
    await expect(wilds.pageOf(sheet, "after")).toContainText(label("ACKS-FORMATION.fight.experience"));
    const after = await wilds.pageOf(sheet, "after").innerText();
    await wilds.settles(judge, uuid);
    played.push({ shown, after, said: await wilds.cards(judge, card), record: await wilds.recordOf(judge, uuid) });
    // A fight counts among its people's of the day, so the first is gone before the other is rolled.
    await play.shut(sheet);
    await ledger.sweepTracked({ only: [uuid] });
  }
  expect(played[1]).toEqual(played[0]);
});
