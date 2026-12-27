// @ts-check
/**
 * A gladiator school, and the games of a place, built by hand through their
 * windows until they hold what a filled one holds: everything stored is
 * compared, and a school of each kind is then run through the same month.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: import("@playwright/test").Page, ledger: Ledger }} Seats */

const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, ring } = /** @type {{ live: (url: string) => void, tagOf: () => string, ring: typeof import("../by-hand-school.mjs") }} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const CLONE = { annotation: { type: "replaces", description: "hand-built against filled, gladiator schools and their games" } };
const DAY = 86_400;
/** Every term a school has, each figure its own, so that two swapped fields show. */
const TERMS = {
  candidate: 21, kit: 11, months: 2, worth: 130, upkeep: 3, healEach: 4, perTrainer: 6, wageTrainer: 31, perMaster: 12, wageMaster: 52, perGuard: 5, wageGuard: 13, perHealer: 20, wageHealer: 41,
  rent: 50, rentVeteran: 90, deathTimes: 3, prize: 20, roundTo: 5, fightsYear: 7, freeWins: 9, freeFights: 14, fund: 2, rivals: 8, gradRoll: "1d10", gradFail: 2, gradFailUnfit: 6, fateRoll: "1d8", slain: 1, lost: 4, slainDeath: 5,
};

/**
 * A school with everything its windows can hold, and the people, places and town it names.
 * @param {import("@playwright/test").Page} judge
 * @param {Ledger} ledger
 */
async function filledSchool(judge, ledger) {
  const tag = tagOf();
  const now = await ring.nowOf(judge);
  const person = (/** @type {string} */ name) => ledger.create("Actor", { name: `${name} ${tag}`, type: "character", system: { details: { level: 0 } } });
  const town = await ledger.create("Actor", { name: `Test town ${tag}`, type: "acks-extras.location", system: { market: { urbanFamilies: 900 } } });
  const yard = await ledger.create("Actor", { name: `Test yard ${tag}`, type: "acks-extras.location", system: { parentUuid: town.uuid } });
  const rivals = await ledger.create("Actor", { name: `Rival school ${tag}`, type: "acks-extras.faction" });
  const [keeper, clerk, trainer, first, second, third, fourth, fifth] = [await person("Person A"), await person("Person B"), await person("Person C"), await person("Person D"), await person("Person E"), await person("Person F"), await person("Person G"), await person("Person H")];
  await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 500 } }, { parent: keeper.uuid });
  const member = { img: "icons/svg/mystery-man.svg", kind: "actor", hidden: false, quantity: 1, title: "" };
  const fighter = (/** @type {Made} */ { uuid }, /** @type {object} */ more = {}) => ({ id: `row${uuid.slice(-13)}`, uuid, state: "ready", ...more });
  const filled = await ledger.create("Actor", { name: `Test school ${tag}`, img: "icons/svg/statue.svg", type: "acks-extras.faction", system: {
    kind: "school", seatUuid: yard.uuid, leaderUuid: keeper.uuid, color: "#40300f", banner: "icons/svg/combat.svg", paidTo: now - 3 * DAY,
    aims: [{ text: "Win the spring games", when: "", page: "p. 3", hidden: false }, { text: "Buy the rival out", when: "When the purse is full", page: "", hidden: true }],
    members: [{ ...member, uuid: clerk.uuid, name: clerk.name, title: "Clerk", hidden: true }, { ...member, uuid: first.uuid, name: first.name, title: "First sword", hidden: true }, { ...member, uuid: trainer.uuid, name: trainer.name, title: "Old hand", quantity: 2 }],
    relations: [{ uuid: rivals.uuid, name: rivals.name, stance: "rival", note: "They bid for the same fighters.", hidden: true }],
    gmNotes: "<p>The yard floods.</p>",
    log: [{ id: "testmoneyrow0001", time: now, what: "hand", who: "A gift from the town", gp: 75 }, { id: "testmoneyrow0002", time: now, what: "hand", who: "New sand", gp: -12 }],
    school: {
      terms: TERMS,
      staff: [
        { id: "teststaff0000001", role: "trainer", uuid: trainer.uuid, name: "", count: 1, wage: 33, note: "" }, { id: "teststaff0000002", role: "guard", uuid: "", name: "The gate watch", count: 4, wage: null, note: "Nights" },
        { id: "teststaff0000003", role: "healer", uuid: "", name: "", count: 1, wage: 41, note: "" }, { id: "teststaff0000004", role: "other", uuid: "", name: "", count: 1, wage: 8, note: "Cook" },
      ],
      fighters: [
        fighter(first, { style: "Net", worth: 200, rent: 60, prize: 15, fights: [now, now] }), fighter(second, { style: "Trident" }), fighter(fifth, { style: "Bow" }),
        fighter(third, { style: "Axe", state: "training", unfit: true, ready: now + 14 * DAY }), fighter(fourth, { state: "out" }),
      ],
    },
  } });
  await ledger.create("Actor", { name: `Test patron ${tag}`, type: "acks-extras.faction", system: { relations: [{ uuid: filled.uuid, name: filled.name, stance: "allied", note: "They fill our stands.", hidden: false }] } });
  return { filled, keeper, ready: [first, second, fifth], everyone: [keeper, clerk, trainer, first, second, fifth, third, fourth], tag };
}

test("a school built by hand holds all a filled one holds, and a month at each goes the same", CLONE, async ({ judge, ledger }) => {
  test.setTimeout(480_000);
  const { filled, keeper, ready, everyone, tag } = await filledSchool(judge, ledger);
  const built = await ring.houseByHand(judge, await ring.sourceOf(judge, filled.uuid));
  await ledger.track(built, "Actor");
  expect.soft(await ring.unmarked(judge, built), "built by hand against filled").toEqual(await ring.unmarked(judge, filled.uuid));

  /** @type {Map<string, Made>} */
  const rings = new Map();
  for (const [i, house] of [filled.uuid, built].entries()) rings.set(house, await ledger.create("Actor", { name: `Test ring ${i} ${tag}`, type: "acks-extras.location", system: { games: { heading: "The ring" } } }));
  const [one, other] = await ring.regardedAlike(judge, filled.uuid, built, () => ring.keptAside(judge, everyone.map(({ uuid }) => uuid), [filled.uuid, built], (house) => ring.monthAt(judge, house, { ring: rings.get(house) ?? { uuid: "", name: "" }, fighters: ready.map(({ uuid }) => uuid), keeper: keeper.uuid })));
  expect.soft(other, "a month at each").toEqual(one);
  // The sums themselves, in copper: a fighter's own rent of 60 less their own prize of 15; half the terms' worth of 130 less a fifth of that, to the nearest five; that half three times to the death; and the bill.
  expect(one?.coin).toEqual([50_000, 54_500, 59_500, 79_000, 78_400]);
});

test("a place's games set up by hand hold all a filled place's hold", CLONE, async ({ judge, ledger }) => {
  test.setTimeout(480_000);
  const tag = tagOf();
  const table = (/** @type {string} */ name, /** @type {number} */ rows) => ledger.create("RollTable", { name: `${name} ${tag}`, formula: `1d${rows}`, results: Array.from({ length: rows }, (_, i) => ({ type: "text", description: `${name} ${i + 1}`, range: [i + 1, i + 1] })) });
  const [bouts, beasts, crowd, levels, shift, kinds] = [await table("Test bouts", 3), await table("Test beasts", 2), await table("Test crowd", 3), await table("Test levels", 2), await table("Test shift", 2), await table("Test kinds", 2)];
  const row = { a: [], b: [], oddsA: null, oddsB: null, value: null, house: false, once: false, again: 0, on: "", times: 1 };
  const art = (/** @type {string} */ name) => `icons/svg/${name}.svg`;
  const filled = await ledger.create("Actor", { name: `Test stand ${tag}`, type: "acks-extras.location", system: { games: {
    heading: "The stand", line: "Every tenth day", paper: art("book"), mark: art("target"), left: art("combat"), right: art("shield"), leftAt: 20, rightAt: 80, marks: [art("skull"), art("fire")],
    lists: [
      { id: "testlist00000001", name: "Pairs", share: 3, prize: 25, tableUuid: bouts.uuid, fighters: false, fresh: true, ends: "crowd" },
      { id: "testlist00000002", name: "Beasts", share: 1, prize: null, tableUuid: beasts.uuid, fighters: false, fresh: false, ends: "death" },
    ],
    rows: [
      { ...row, id: "testrow000000001", list: "testlist00000001", at: 1, a: [{ count: 1, name: "A netter", tableUuid: "" }, { count: 2, name: "", tableUuid: kinds.uuid }], b: [{ count: 3, name: "Spears", tableUuid: "" }], oddsA: 2, oddsB: 1, value: 40, house: true, once: true },
      { ...row, id: "testrow000000002", list: "testlist00000001", at: 3, again: 2, times: 2 },
      { ...row, id: "testrow000000003", list: "testlist00000002", at: 2, again: 1, on: "testlist00000001" },
    ],
    pairs: [{ id: "testpair00000001", list: "testlist00000002", left: art("pawprint"), right: art("combat"), leftAt: 10, rightAt: 60 }, { id: "testpair00000002", list: "", left: art("shield"), right: art("skull"), leftAt: 50, rightAt: 50 }],
    levelUuid: levels.uuid, levelAt: 7, shiftUuid: shift.uuid, initStep: 0.5, count: "1d4+1", budget: 900, fix: 15, fee: 5, visitRoll: "1d6", visitAt: 5, volunteers: true, xpBy: "worth",
    // Every figure is its own, so that two swapped fields show.
    crowd: { tableUuid: crowd.uuid, map: [{ at: 1, verdict: "slain" }, { at: 2, verdict: "open" }, { at: 3, verdict: "spared" }], ordinary: -9, performance: 2, arms: 3, win: 4, loss: -5, maneuver: 6, good: 7, bad: -8, broke: -10, cheated: -11 },
    sponsoring: { open: true, perFamily: 1.5, rent: 12, rentVeteran: 13, deathTimes: 4, roundTo: 5, prisoner: 16, championAt: 6, gap: 17, mostDay: 18 },
  } } });
  const want = await ring.sourceOf(judge, filled.uuid);
  const { games } = /** @type {{ games: import("../../../scripts/location/games/fields.mjs").Games }} */ (want["system"]);
  const built = await ring.gamesByHand(judge, `Test stand ${tag}`, games);
  await ledger.track(built, "Actor");
  expect.soft(await ring.unmarked(judge, built), "built by hand against filled").toEqual(await ring.unmarked(judge, filled.uuid));
});
