// @ts-check
/**
 * The skirmish against the pages it is played by, case by case: the cases of a
 * reader of the books who had not seen the code. Each says in its steps which
 * one it is. Every figure of the article and of the books is read from the
 * world the Judge imported them into; the rest are the test's own.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("../wilds.mjs").Stood} Stood */
/** @typedef {import("../play.mjs").Seats} Seats */

const { expect, play, skirmishes, wilds } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live } = /** @type {{ live: (url: string) => void }} */ (/** @type {unknown} */ (fixtures));
const { word } = wilds;
const { article, bearer, begun, costOn, drawn, fellsBy, fielded, figuresOf, inWindow, LOW, orderBy, RUN, shows, turnsTo, WALK, went, worksOut } = skirmishes;

live(import.meta.url);

/** A body that hits whatever it strikes at. */
const SURE = { attack: { throw: -20 } };
const upOf = async (/** @type {import("@playwright/test").Page} */ judge, /** @type {string} */ uuid, /** @type {number} */ platoon) => wilds.upIn(await wilds.groundOf(judge, uuid), platoon).length;
/** The first whole number that is at least this part of a platoon. */
const partOf = (/** @type {number} */ men, /** @type {number} */ share) => Math.ceil(men * share);

test("horse count by their size at their mounts' speed, a giant met alone counts as one, and no platoon holds more than its size allows @corpus", { annotation: { type: "replaces", description: "skirmish cases 3, 4 and 13: who counts for how many, and the most in a platoon" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { figures: { combatants: from = 0 }, man, large, huge } = await article(judge);
  const pony = await play.beast(ledger, `Ford pony ${play.tagOf()}`, { movement: { base: 2 * RUN } }, { size: "large" });
  const horse = { men: 15, formation: "formedMounted", mounted: true, service: { type: "mediumCavalry" }, gen: { mount: { label: pony.name, uuid: pony.uuid } } };
  // Thirty foot, fifteen riders, one giant and the two commanders, and one fewer raider than the scale asks for.
  const raiders = from - 1 - (30 * man.counts + 15 * large.counts + 1 + 2);
  const { fight } = await drawn({ judge, ledger }, { ours: [{}, horse], foes: [{ count: raiders }, { count: 1, size: "gigantic", body: { hp: { value: 90, max: 90, hd: "20d8" } } }] });
  const { units, foes } = await wilds.held(judge, fight.uuid);
  const step = (/** @type {string} */ name) => wilds.pageOf(fight.sheet, "forces").locator(`[data-action="fightScale"][data-step="${name}"]`);
  await test.step("case 13: riders are large and go at their mounts' speed", () => {
    expect(units.map(({ size }) => size)).toEqual(["man", "large"]);
    expect(units[1]?.speed).toBe(2 * WALK);
  });
  await test.step("case 3: one below the scale, and on it", async () => {
    await play.tab(fight.sheet, "forces");
    await expect(step("combat")).toHaveAttribute("aria-pressed", "true");
    await wilds.types(judge, fight, raiders + 1, { on: "figures", field: "count", row: `foes.${foes[0]?.id}` });
    await play.tab(fight.sheet, "forces");
    await expect(step("skirmish")).toHaveAttribute("aria-pressed", "true");
  });
  await play.shut(fight.sheet);
  const crowd = [{ count: 78, size: "man", most: man.most }, { count: 18, size: "large", most: large.most }, { count: 7, size: "huge", most: huge.most }];
  const { fight: other } = await drawn({ judge, ledger }, { ours: [], foes: crowd.map(({ count, size }) => ({ count, size: size === "man" ? "" : size })) });
  const { foes: rows, bands } = await wilds.held(judge, other.uuid);
  for (const [at, { count, size, most }] of crowd.entries()) {
    const own = bands.filter(({ foeId }) => foeId === rows[at]?.id);
    const said = `case 4: ${count} ${size}`;
    expect(own.map((unit) => unit.size), said).toEqual(Array.from({ length: Math.ceil(count / most) }, () => size));
    expect(Math.max(...own.map(({ men }) => men)), said).toBeLessThanOrEqual(most);
    expect(own.reduce((sum, { men }) => sum + men, 0), said).toBe(count);
  }
});

test("a commander's points, reach and strategy come of the sheet, held to the page's most, and an adjutant's are typed @corpus", { annotation: { type: "replaces", description: "skirmish cases 5 and 6: leadership and strategic ability" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { figures: { reachPer = 0 } } = await article(judge);
  await figuresOf(judge, "wages", "henchmanLimit", "the Revised Rulebook's henchmen");
  const page = await figuresOf(judge, "battles", "figures", "the Revised Rulebook's battle tables");
  const { leadershipMost = NaN, leadershipBase = NaN, leadershipPer = NaN, strategicMost = NaN, strategicPer = NaN } = page;
  expect(leadershipMost, "the battle tables are imported again for the officers' figures").toEqual(expect.any(Number));
  const tag = play.tagOf();
  const led = (/** @type {string} */ name, /** @type {Record<string, number>} */ scores) => play.person(ledger, `${name} ${tag}`, { details: { level: 6 }, scores: Object.fromEntries(Object.entries(scores).map(([key, value]) => [key, { value }])) });
  const [plain, bold, great] = [await led("Orla", { cha: 10, int: 10, wis: 10 }), await led("Mira", { cha: 16, int: 16, wis: 8 }), await led("Tobin", { cha: 18, int: 10, wis: 10 })];
  await ledger.create("Item", play.knack(`Ford voice ${tag}`, [{ type: "modifier", target: "retainBonus", value: 9 }]), { parent: great.uuid });
  const fight = await wilds.blankFight(judge, ledger, `The reeds ${tag}`);
  const modOf = async (/** @type {{ uuid: string }} */ { uuid }, /** @type {string} */ key) => Number(await play.worked(judge, uuid, `system.scores.${key}.mod`));
  const read = async (/** @type {{ uuid: string }} */ { uuid }, side = "ours") => {
    await wilds.choose(judge, fight, "forces", `fight-commander-${side}`, uuid);
    return { points: await shows(fight.sheet, "forces", `skirmish.${side}.points`), reach: await shows(fight.sheet, "forces", `skirmish.${side}.reach`), strategic: await shows(fight.sheet, "figures", `skirmish.${side}.strategic`) };
  };
  const first = await read(plain);
  const second = await read(bold);
  await test.step("case 5: a sharper commander has more points and is heard farther", async () => {
    expect(await modOf(bold, "cha")).toBeGreaterThan(0);
    expect(second.points - first.points).toBe(await modOf(bold, "cha") - await modOf(plain, "cha"));
    expect(second.reach).toBe(second.points * reachPer);
    expect(second.strategic).toBe(Math.max(await modOf(bold, "int"), await modOf(bold, "wis"), 0) + Math.min(await modOf(bold, "int"), await modOf(bold, "wis"), 0));
    await wilds.types(judge, fight, second.points - 1, { on: "forces", field: "skirmish.ours.points" });
    await expect.poll(() => shows(fight.sheet, "forces", "skirmish.ours.reach"), "an adjutant's are typed").toBe((second.points - 1) * reachPer);
  });
  await test.step("case 6: nobody passes the page's most, and a creature leads by its Hit Dice", async () => {
    const other = await wilds.blankFight(judge, ledger, `The far reeds ${tag}`);
    await wilds.choose(judge, other, "forces", "fight-commander-ours", great.uuid);
    expect(await shows(other.sheet, "forces", "skirmish.ours.points")).toBe(leadershipMost);
    expect(await shows(other.sheet, "forces", "skirmish.ours.reach")).toBe(leadershipMost * reachPer);
    await play.shut(other.sheet);
    for (const hd of [4, 12]) {
      const beast = await play.beast(ledger, `Reed chief of ${hd} ${tag}`, { hp: { value: 20, max: 20, hd: `${hd}d8` } });
      const { points, reach, strategic } = await read(beast, "theirs");
      const own = Math.min(leadershipMost, leadershipBase + Math.floor(hd / leadershipPer));
      expect([points, reach, strategic], `${hd} Hit Dice`).toEqual([own, own * reachPer, Math.min(strategicMost, Math.floor(hd / strategicPer))]);
    }
  });
  await test.step("a commander chosen as a free hero goes free, and commands no more", async () => {
    await wilds.choose(judge, fight, "heroes", "fight-heroes", bold.uuid);
    expect((await wilds.held(judge, fight.uuid)).skirmish.ours.commander).toBe("");
    await expect(wilds.pageOf(fight.sheet, "heroes")).toContainText(bold.name);
  });
});

test("a commander's initiative goes by strategy alone, and a free hero's by quickness and seasoning @corpus", { annotation: { type: "replaces", description: "skirmish cases 9 and 10: initiative" } }, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const { figures: { heroicBonus = 0, heroicPer = 1 } } = await article(judge);
  const field = await drawn({ judge, ledger }, { leader: { details: { level: 10 }, scores: { dex: { value: 16 } } } });
  const { fight, captain } = field;
  const hero = await play.person(ledger, `Orla ${play.tagOf()}`, { details: { level: 9 }, scores: { dex: { value: 13 } } });
  await wilds.choose(judge, fight, "heroes", "fight-heroes", hero.uuid);
  await wilds.types(judge, fight, 1, { on: "figures", field: "skirmish.ours.strategic" });
  await wilds.tracksActors(judge, ledger, async () => {
    await fielded(judge, field);
    const quick = Number(await play.worked(judge, hero.uuid, "system.initiative.value"));
    expect(quick).toBeGreaterThan(0);
    expect(Number(await play.worked(judge, captain.uuid, "system.initiative.value"))).toBeGreaterThan(1);
    expect(await skirmishes.throwsInitiative(judge, fight.uuid, captain, 4), "case 9").toBe(4 + 1);
    expect(await skirmishes.throwsInitiative(judge, fight.uuid, hero, 3), "case 10").toBe(3 + quick + heroicBonus * Math.floor(9 / heroicPer));
  });
});

test("every reason to pay more for an order adds up, a lieutenant takes his off his own platoon's sum, and what is spent leaves the rest @corpus", { annotation: { type: "replaces", description: "skirmish cases 8, 14, 15 and 16: what orders cost together" } }, async ({ judge, ledger }) => {
  test.setTimeout(500_000);
  const { figures: { orderCost: base = 0, extraCost: extra = 0, lieutenantLess: less = 0, leastCost = 0 } } = await article(judge);
  const cost = (/** @type {number} */ reasons, led = false) => Math.max(leastCost, base + reasons * extra - (led ? less : 0));
  const field = await drawn({ judge, ledger }, { ours: [{ formation: "irregularFoot" }, { formation: "irregularFoot" }, { formation: "looseFoot" }, { formation: "looseFoot" }] });
  const { fight, ours: [rough = "", wild = "", spears = "", bows = ""] } = field;
  const { uuid } = fight;
  for (const [name, platoon] of [["Tobin", rough], ["Orla", spears]]) {
    const second = await play.person(ledger, `${name} ${play.tagOf()}`, { details: { level: 3 } });
    await wilds.drags(judge, fight, `fight-lieutenant-${platoon}`, second.uuid);
  }
  await wilds.tracksActors(judge, ledger, async () => {
    const board = await begun(judge, field);
    const costs = async (/** @type {string} */ said, /** @type {Record<string, number>} */ all) => {
      for (const [id, one] of Object.entries(all)) await expect(costOn(board, id), said).toContainText(new RegExp(String.raw`(?<!\d)${one}(?!\d)\s*${word(one === 1 ? "point" : "points_n")}`, "u"));
    };
    await inWindow(judge, fight, async () => {
      for (const id of [rough, spears, bows]) await wilds.stands(judge, fight, id, { disordered: true });
    });
    await costs("case 15: the lieutenant of one platoon is no help to another", { [rough]: cost(2, true), [wild]: cost(1), [spears]: cost(1, true), [bows]: cost(1) });
    await inWindow(judge, fight, () => wilds.types(judge, fight, 0, { on: "forces", field: "skirmish.ours.reach" }));
    await costs("case 14: irregular, out of reach and disordered, less the lieutenant's", { [rough]: cost(3, true), [wild]: cost(2), [spears]: cost(2, true) });
    await wilds.says(board, { platoon: wild, move: "hold", act: "cast" });
    await costs("case 14: irregular, out of reach and casting", { [wild]: cost(3) });

    await wilds.order(judge, uuid, "ours", { platoon: spears, move: "hold", act: "defend" });
    expect((await wilds.held(judge, uuid)).skirmish.ours.spent, "case 16").toBe(cost(2, true));
    await expect(board).toContainText(word("pointsLeft", { left: String(skirmishes.POINTS - cost(2, true)), all: String(skirmishes.POINTS) }));

    // A new round: four irregular platoons in reach, one of them with its lieutenant, and points for that one and one more.
    await wilds.atTurn(judge, uuid, "ours", 2);
    await play.stored(judge, uuid, "system.skirmish.ours.spent").toBe(0);
    const all = cost(1, true) + cost(1);
    await inWindow(judge, fight, async () => {
      await wilds.types(judge, fight, 500, { on: "forces", field: "skirmish.ours.reach" });
      await wilds.types(judge, fight, all, { on: "forces", field: "skirmish.ours.points" });
      for (const id of [rough, bows]) await wilds.stands(judge, fight, id, { formation: "irregularFoot", disordered: false });
    });
    await costs("case 8", { [rough]: cost(1, true), [wild]: cost(1), [bows]: cost(1) });
    for (const platoon of [rough, wild]) await wilds.order(judge, uuid, "ours", { platoon, move: "hold", act: "defend" });
    expect((await wilds.held(judge, uuid)).skirmish.ours.spent, "case 8").toBe(all);
    await costOn(board, bows).click();
    const give = board.locator('[data-action="giveOrder"]');
    await expect(give, "case 8").toHaveAttribute("aria-disabled", "true");
    await expect(give, "case 8").toHaveAttribute("data-tooltip-text", word("lock.points", { cost: String(cost(1)), left: "0" }));
  });
});

test("one attack alone disorders, enough losses in all shake a platoon and each one after asks again, until it fights to the death @corpus", { annotation: { type: "replaces", description: "skirmish cases 17 to 20: disorder and morale by losses" } }, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const { figures: { moraleShare = 1 }, man: { felled: disorder }, large } = await article(judge);
  const field = await drawn({ judge, ledger }, { ours: [{}, {}], foes: [{ count: 30 }, { count: 24 }, { count: 9, size: "large" }] });
  const { fight: { uuid }, ours: [first = "", second = ""] } = field;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field);
    const { bands } = await wilds.held(judge, uuid);
    const [raiders, few, ogres] = [30, 24, 9].map((men) => bands.find((unit) => unit.men === men)?.id ?? "");
    const at = /** @type {const} */ ({ uuid, side: "ours" });
    const disordered = async (/** @type {string | undefined} */ id) => (await wilds.held(judge, uuid)).bands.find((unit) => unit.id === id)?.states.includes("disordered");
    const attack = async (/** @type {string} */ platoon, /** @type {string | undefined} */ against, /** @type {number} */ count) => fellsBy(judge, at, { platoon, against: against ?? "" }, count);
    const owes = async (/** @type {import("@playwright/test").Locator} */ card, /** @type {boolean} */ due, /** @type {string} */ said) => expect(wilds.moraleOwed(card), said).toHaveCount(due ? 1 : 0);

    // Two attacks that each fall short of disorder, and one that does not, with too few gone for morale.
    const short = disorder - 2;
    for (const platoon of [first, second]) {
      await attack(platoon, raiders, short);
      expect(await disordered(raiders), "case 17: two attacks never add up").toBe(false);
    }
    await owes(await attack(first, raiders, disorder), 2 * short + disorder >= partOf(30, moraleShare), "case 17");
    expect(await disordered(raiders), "case 17: enough in one attack").toBe(true);

    await test.step("case 19: at its share it is thrown for, again after each loss, and never after none", async () => {
      await owes(await attack(first, raiders, partOf(30, moraleShare) - 2 * short - disorder), true, "at its share");
      await owes(await attack(second, raiders, 0), false, "none fell");
      await owes(await attack(second, raiders, 1), true, "one more fell");
    });
    await test.step("case 20: one that fights to the death is never thrown for again", async () => {
      const win = await skirmishes.moraleWindow(judge, skirmishes.attackCard(judge));
      await win.locator('[name="finalTotal"]').fill("40");
      await win.locator('[data-action="roll"]').click();
      await expect.poll(async () => (await wilds.held(judge, uuid)).bands.find(({ id }) => id === raiders)?.states).toContain("steadfast");
      if (await win.count()) await play.shut(win);
      await owes(await attack(first, raiders, 3), false, "three more fell");
    });
    /** @type {[string | undefined, number, number][]} */
    const others = [[few, 24, disorder], [ogres, 9, large.felled]];
    for (const [id, men, breaks] of others) {
      const half = partOf(men, moraleShare);
      const said = `case 18: ${men} of them`;
      await owes(await attack(second, id, half - 1), false, `${said}, one short of its share`);
      expect(await disordered(id), said).toBe(half - 1 >= breaks);
      await owes(await attack(second, id, 1), true, `${said}, at its share`);
    }
  });
});

test("a commander at hand steadies a platoon, else its lieutenant, never both, and neither is struck in its ranks @corpus", { annotation: { type: "replaces", description: "skirmish cases 13, 21 and 33: officers among their men, and what breaks horse" } }, async ({ judge, ledger }) => {
  test.setTimeout(500_000);
  const { figures: { moraleShare = 1 }, large } = await article(judge);
  const horse = { men: 15, formation: "formedMounted", mounted: true, service: { type: "mediumCavalry" } };
  const field = await drawn({ judge, ledger }, { ours: [{}, {}, horse], leader: { scores: { cha: { value: 18 } } } });
  const { fight, captain, ours: [led = "", alone = "", riders = ""], theirs: [band = ""] } = field;
  const { uuid } = fight;
  const second = await play.person(ledger, `Tobin ${play.tagOf()}`, { details: { level: 3 }, scores: { cha: { value: 13 } } });
  await wilds.drags(judge, fight, `fight-lieutenant-${led}`, second.uuid);
  const voice = async (/** @type {{ uuid: string }} */ who) => Number(await play.worked(judge, who.uuid, "system.scores.cha.mod"));
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field, "theirs");
    const at = /** @type {const} */ ({ uuid, side: "theirs" });
    expect(await worksOut(judge, at, { platoon: band, against: riders, move: "hold" }, ["disorder", "morale"]), "case 13").toEqual({ disorder: large.felled, morale: partOf(15, moraleShare) });
    /** What the morale window of a card adds in all, and whom it names, with the captain set down there. */
    const read = async (/** @type {import("@playwright/test").Locator} */ card, /** @type {{ x: number, y: number }} */ place) => {
      await skirmishes.setsDown(judge, uuid, captain, place);
      const win = await skirmishes.moraleWindow(judge, card);
      const text = await win.innerText();
      const said = { total: await skirmishes.totalOf(win), named: [captain, second].filter(({ name }) => text.includes(name)).map(({ name }) => name) };
      await play.shut(win);
      return said;
    };
    const beside = async (/** @type {number} */ platoon) => {
      const { x, y } = bearer(await wilds.groundOf(judge, uuid), platoon);
      return { x, y: y - 100 };
    };
    const away = { x: 500, y: 5500 };
    const half = partOf(30, moraleShare);
    const card = await fellsBy(judge, at, { platoon: band, against: led }, half);
    const near = await read(card, await beside(0));
    const far = await read(card, away);
    expect(near.named, "case 21: the commander beside them").toEqual([captain.name]);
    expect(far.named, "case 21: the lieutenant, once the commander is away").toEqual([second.name]);
    expect(near.total - far.total, "case 21").toBe(await voice(captain) - await voice(second));
    expect((await read(await fellsBy(judge, at, { platoon: band, against: alone }, half), away)).named, "case 21: nobody at hand").toEqual([]);
    await fellsBy(judge, at, { platoon: band, against: led }, 30 - half);
    expect(await upOf(judge, uuid, 0), "case 33: the last trooper has fallen").toBe(0);
    for (const who of [captain, second]) await play.stored(judge, who.uuid, "system.hp.value").toBe(20);
  });
});

test("long weapons reach over the first rank or not by the formation, others change places, and there are fewer cleaves in the ranks @corpus", { annotation: { type: "replaces", description: "skirmish cases 22 and 23: who strikes second, and cleaves in a platoon" } }, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  await article(judge);
  const { fewer = 0, least = 0 } = await figuresOf(judge, "fightTables", "unitCleaves", "the Revised Rulebook's rules tables");
  const seasoned = (/** @type {number} */ hd) => ({ hp: { value: 4, max: 4, hd: `${hd}d8` } });
  const spear = { special: { long: true } };
  const field = await drawn({ judge, ledger }, { ours: [{ weapon: spear }, { body: seasoned(2) }, { body: seasoned(4) }], met: 60 });
  const { fight, ours: [spears = "", swords = "", veterans = ""] } = field;
  const { uuid } = fight;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field);
    const at = /** @type {const} */ ({ uuid, side: "ours" });
    const { bands } = await wilds.held(judge, uuid);
    const [left = "", right = ""] = bands.filter(({ men }) => men === 30).map(({ id }) => id);
    for (const [hd, platoon] of /** @type {[number, string][]} */ ([[1, spears], [2, swords], [4, veterans]])) {
      const { cleaves } = await worksOut(judge, at, { platoon, against: left, move: "hold" }, ["cleaves"]);
      expect(cleaves, `case 23: ${hd} Hit Dice`).toBe(Math.max(least, hd - fewer));
    }
    await play.faces(judge, LOW);
    await wilds.order(judge, uuid, "ours", { platoon: spears, against: left, move: "charge" });
    await play.faces(judge, LOW);
    await wilds.order(judge, uuid, "ours", { platoon: swords, against: right, move: "charge" });
    /** @type {[string, string, string, string, "" | "reach" | "rotate"][]} */
    const ranks = [
      ["a: rough foot with spears", spears, left, "irregularFoot", ""],
      ["b: rough foot with swords", swords, right, "irregularFoot", "rotate"],
      ["c: a phalanx with spears", spears, left, "phalanxFoot", "reach"],
      ["d: loose foot", swords, right, "looseFoot", "rotate"],
      ["e: close horse with lances", spears, left, "formedMounted", "reach"],
    ];
    for (const [said, platoon, against, formation, next] of ranks) {
      await inWindow(judge, fight, () => wilds.stands(judge, fight, platoon, { formation }));
      const from = (await wilds.cards(judge)).length;
      await play.faces(judge, LOW);
      await orderBy(judge, at, { platoon, against, move: "hold" }, { cost: 0 });
      const [card = ""] = await skirmishes.attacksSince(judge, from);
      const named = ["reach", "rotate"].filter((key) => card.includes(word(`attack.${key}`)));
      expect(card, `case 22 ${said}`).toContain(word("attack.front"));
      expect(named, `case 22 ${said}`).toEqual(next ? [next] : []);
    }
  });
});

test("a platoon that breaks off is struck by each foe it cannot outrun, unless that foe is in disorder @corpus", { annotation: { type: "replaces", description: "skirmish case 24: free attacks" } }, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  await article(judge);
  if (!(await figuresOf(judge, "battles", "figures", "the Revised Rulebook's battle tables"))["withdrawShare"]) play.blocked("needs import: the figures of battles");
  const field = await drawn({ judge, ledger }, { ours: [{ formation: "looseFoot" }] });
  const { fight, ours: [guard = ""], theirs: [band = ""] } = field;
  const { uuid } = fight;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field);
    /** @type {[string, string, number, boolean, number][]} */
    const ways = [
      ["loose foot from a slower foe", "looseFoot", WALK / 2, false, 0],
      ["loose foot from one as fast", "looseFoot", WALK, false, 1],
      ["loose foot from one as fast in disorder", "looseFoot", WALK, true, 0],
      ["close foot from a slower foe", "formedFoot", WALK / 2, false, 1],
    ];
    let round = 1;
    for (const [said, formation, speed, disordered, free] of ways) {
      await inWindow(judge, fight, async () => {
        await wilds.stands(judge, fight, guard, { formation });
        await wilds.stands(judge, fight, band, { disordered });
        await wilds.types(judge, fight, speed, { on: "figures", field: "speed", row: `bands.${band}` });
      });
      await play.faces(judge, LOW);
      await wilds.order(judge, uuid, "ours", { platoon: guard, move: "charge" });
      await wilds.atTurn(judge, uuid, "ours", round + 1);
      const from = (await wilds.cards(judge)).length;
      await play.faces(judge, LOW);
      await wilds.order(judge, uuid, "ours", { platoon: guard, move: "withdraw", act: "defend" });
      expect(await skirmishes.attacksSince(judge, from, "attack.freeTitle"), `case 24: ${said}`).toHaveLength(free);
      round += 2;
      await wilds.atTurn(judge, uuid, "ours", round);
    }
  });
});

test("a platoon told to be ready stays so into the next round, and strikes a charge before it lands @corpus", { annotation: { type: "replaces", description: "skirmish cases 29 and 30: ready, and the charge that meets it" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { man: { felled: disorder } } = await article(judge);
  const field = await drawn({ judge, ledger }, { ours: [{ body: SURE }], foes: [{ count: 30, body: SURE }] });
  const { fight: { uuid }, ours: [guard = ""], theirs: [band = ""] } = field;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field, "theirs");
    const theirs = /** @type {const} */ ({ uuid, side: "theirs" });
    // The front that stands ready strikes once each, and fells just enough to disorder.
    await orderBy(judge, theirs, { platoon: band, against: guard, move: "hold" }, { front: disorder, second: 0, cleaves: 0 }, true);
    await wilds.order(judge, uuid, "theirs", { platoon: band, against: guard, move: "hold", act: "ready" });
    await turnsTo(judge, uuid, "ours", 2);
    const states = async () => (await wilds.held(judge, uuid)).bands.find(({ id }) => id === band)?.states;
    expect(await states(), "case 29: ready into the next round").toContain("readied");
    const from = (await wilds.cards(judge)).length;
    await play.faces(judge, []);
    await wilds.order(judge, uuid, "ours", { platoon: guard, against: band, move: "charge" });
    const { units: [own], bands } = await wilds.held(judge, uuid);
    const foe = bands.find(({ id }) => id === band);
    const told = await skirmishes.attacksSince(judge, from);
    const subtitle = (/** @type {string | undefined} */ name, /** @type {string | undefined} */ other) => word("attack.subtitle", { name: name ?? "", foe: other ?? "" });
    expect(told, "case 30").toHaveLength(2);
    expect(told[0], "case 30: the ready strike first").toContain(subtitle(foe?.name, own?.name));
    expect(told[1], "case 30: then those who still stand").toContain(subtitle(own?.name, foe?.name));
    expect(await upOf(judge, uuid, 0), "case 30").toBe(30 - disorder);
    expect(own?.states, "case 30: the charge arrives in disorder").toEqual(expect.arrayContaining(["charging", "disordered"]));
    expect(await upOf(judge, uuid, 1), "case 30: the survivors strike").toBeLessThan(30);
    expect(await states(), "case 29: a ready strike is made once").not.toContain("readied");
  });
});

test("a platoon presses forward once enough of those who struck have felled somebody, and not at one fewer @corpus", { annotation: { type: "replaces", description: "skirmish case 31: dressing the lines" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { figures: { dressShare = 1 } } = await article(judge);
  const field = await drawn({ judge, ledger }, { ours: [{ body: SURE }] });
  const { fight: { uuid }, ours: [guard = ""], theirs: [band = ""] } = field;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field);
    const NINE = 9;
    const most = Math.floor(NINE * dressShare);
    /** Nine strike once each, and just so many of them hit: a throw and its damage are two dice, the misses first. */
    const strikes = async (/** @type {number} */ fell) => {
      const before = await upOf(judge, uuid, 1);
      await play.faces(judge, LOW.slice(0, 2 * (NINE - fell)));
      await orderBy(judge, { uuid, side: "ours" }, { platoon: guard, against: band, move: "hold" }, { cost: 0, front: NINE, second: 0, cleaves: 0 });
      expect(before - await upOf(judge, uuid, 1), `case 31: ${fell} of ${NINE} fell somebody`).toBe(fell);
      return skirmishes.attackCard(judge);
    };
    await expect(skirmishes.pressesOn(await strikes(most)), "case 31: not enough of them").toHaveCount(0);
    const press = skirmishes.pressesOn(await strikes(most + 1));
    await expect(press, "case 31: enough of them").toHaveCount(1);
    const before = await wilds.groundOf(judge, uuid);
    await play.sidebarTab(judge, "chat");
    await press.click();
    // Both go the five feet of one body, the pressed one back and the pressing one after it.
    await expect.poll(async () => went(before, await wilds.groundOf(judge, uuid), 0), "case 31: forward").toBe(5);
    await expect.poll(async () => went(before, await wilds.groundOf(judge, uuid), 1), "case 31: and back").toBe(5);
  });
});

test("a platoon's shots lose one penalty at any distance past the nearest, stop at the longest, and fall on friends in the melee too @corpus", { annotation: { type: "replaces", description: "skirmish case 32: missiles at a platoon" } }, async ({ judge, ledger }) => {
  test.setTimeout(500_000);
  await article(judge);
  const { missileMedium = NaN } = await figuresOf(judge, "battles", "figures", "the Revised Rulebook's battle tables");
  const bow = (/** @type {number} */ short, /** @type {number} */ long) => ({ body: SURE, formation: "looseFoot", weapon: { melee: false, missile: true, range: { short, medium: short, long } } });
  const field = await drawn({ judge, ledger }, { ours: [{}, bow(300, 900), bow(20, 900), bow(20, 30)] });
  const { fight: { uuid }, ours: [spears = "", near = "", far = "", short = ""], theirs: [band = ""] } = field;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, field);
    const at = /** @type {const} */ ({ uuid, side: "ours" });
    const shot = (/** @type {string} */ platoon) => worksOut(judge, at, { platoon, against: band, move: "hold" }, ["front", "bonus"]);
    const [first, second, third] = [await shot(near), await shot(far), await shot(short)];
    expect(Number(second["bonus"]) - Number(first["bonus"]), "case 32: past the nearest range").toBe(0 - missileMedium);
    expect(first["front"], "case 32").toBeGreaterThan(0);
    expect(third["front"], "case 32: past the longest").toBe(0);

    await play.faces(judge, LOW);
    await wilds.order(judge, uuid, "ours", { platoon: spears, against: band, move: "charge" });
    const up = async () => [await upOf(judge, uuid, 0), await upOf(judge, uuid, 4)];
    const [friends = 0, foes = 0] = await up();
    const from = (await wilds.cards(judge)).length;
    await wilds.seeded(judge, 1979);
    await orderBy(judge, at, { platoon: near, against: band, move: "hold" }, { cost: 0, front: 30, second: 0, cleaves: 0 });
    const [friendsNow = 0, foesNow = 0] = await up();
    expect(friends - friendsNow, "case 32: friends in contact with the foe are struck").toBeGreaterThan(0);
    expect(foes - foesNow, "case 32").toBeGreaterThan(0);
    const [card = ""] = await skirmishes.attacksSince(judge, from);
    const name = (await wilds.held(judge, uuid)).bands.find(({ id }) => id === band)?.name ?? "";
    expect(card, "case 32: and the card says how many").toContain(word("attack.astray", { foe: name, n: String(friends - friendsNow) }));
  });
});

test("the worth of everyone met, chiefs too, sets the danger, and it grows by a step at the page's quotient @corpus", { annotation: { type: "replaces", description: "skirmish cases 11 and 35: the one roll's danger and experience" } }, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const { levels, by, times } = await foray(judge);
  const row = levels.find((one) => Number(one["monsterMin"]) > 0 && Number(one["divisor"]) > 0);
  const each = Number(row?.["monsterMin"]);
  const divisor = Number(row?.["divisor"]);
  const { fight, chief } = await drawn({ judge, ledger }, { ours: [], foes: [{ count: 78 }, { count: 9 }, { count: 1 }] });
  const { foes } = await wilds.held(judge, fight.uuid);
  const worth = [each, 130, 70];
  for (const [at, xp] of worth.entries()) await wilds.types(judge, fight, xp, { on: "figures", field: "xp", row: `foes.${foes[at]?.id}` });
  await wilds.types(judge, fight, 190, { on: "figures", field: "xp", row: `foes.${foes.find(({ uuid }) => uuid === chief.uuid)?.id}` });
  expect(await shows(fight.sheet, "figures", "hand.xpTotal"), "case 35: raiders, ogres, subchief and chief").toBe(78 * each + 9 * 130 + 70 + 190);
  // A worth just under three steps' of the page's quotient, and just on it.
  for (const { total, steps } of [{ total: 3 * by * divisor - 1, steps: 2 }, { total: 3 * by * divisor, steps: 3 }]) {
    await wilds.types(judge, fight, total, { on: "figures", field: "hand.xpTotal" });
    expect(await shows(fight.sheet, "roll", "hand.challenge"), `case 11: ${steps} steps`).toBe(0 - steps * times);
  }
});

test("only the best platoons, one to a seasoned leader, count in the one roll, and wounds grow with everyone who takes part @corpus", { annotation: { type: "replaces", description: "skirmish cases 12 and 34: platoons and wounds of the one roll" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { outcomes, expeditionBy, leaderLevel, scalingBy, unitRound } = await foray(judge);
  const { fight, captain } = await drawn({ judge, ledger }, { ours: Array.from({ length: 5 }, () => ({})), leader: { details: { level: leaderLevel + 3 } } });
  const { uuid, sheet } = fight;
  const others = [leaderLevel + 2, leaderLevel - 1, leaderLevel - 1, leaderLevel - 1];
  for (const [at, level] of others.entries()) {
    const hero = await play.person(ledger, `Reed hero ${at + 1} ${play.tagOf()}`, { details: { level } });
    await wilds.choose(judge, fight, "heroes", "fight-heroes", hero.uuid);
  }
  const { units } = await wilds.held(judge, uuid);
  const rate = async (/** @type {number[]} */ ratings) => {
    for (const [at, br] of ratings.entries()) await wilds.types(judge, fight, br, { on: "figures", field: "br", row: `units.${units[at]?.id}` });
  };
  // The best are the last on the list, and the danger is far below what caps the army's part.
  await rate([0.5, 1, 2, 3, 6]);
  for (const { id } of units) await wilds.types(judge, fight, 1, { on: "figures", field: "level", row: `units.${id}` });
  await play.tab(sheet, "roll");
  await wilds.types(judge, fight, 1, { on: "roll", field: "hand.level" });
  await wilds.types(judge, fight, -20, { on: "roll", field: "hand.challenge" });
  expect(await shows(sheet, "roll", "hand.strength"), "case 34").toBe(Math.floor((leaderLevel + 3 + others.reduce((sum, level) => sum + level, 0)) / expeditionBy));
  expect(await shows(sheet, "roll", "hand.army"), "case 34: the two best").toBe(9);

  await test.step("case 12: the die is multiplied before it is rounded", async () => {
    const poor = outcomes.find(({ id }) => id === "unsatisfactory");
    const open = await play.board(wilds.foot(sheet, "fightRoll"));
    await open.locator('select[name="outcome"]').selectOption(poor?.id ?? "");
    await play.faces(judge, []);
    await play.rollOnce(open);
    await play.stored(judge, uuid, "system.state").toBe("rolled");
    const { result } = await wilds.held(judge, uuid);
    const { times = "1", sides = "0", less = "0" } = /(?<times>\d*)d(?<sides>\d+)(?:\s*[-\u{2212}]\s*(?<less>\d+))?/u.exec(poor?.wounds ?? "")?.groups ?? {};
    const thrown = Number(times || "1") * Number(sides) - Number(less);
    expect(new Set(result.units.map(({ id }) => id)), "case 34: the other three are not in the draw").toEqual(new Set([units[3]?.id, units[4]?.id]));
    const wounded = /** @type {{ happened: string }[]} */ (/** @type {unknown} */ (result.units)).filter(({ happened }) => happened === "wounded").length;
    expect(result.hurt.length + wounded, "case 12").toBe(Math.round((thrown * (5 + 2)) / scalingBy));
    expect(result.hurt.every((who) => who !== "") && captain.uuid !== "").toBe(true);
  });
  await play.shut(sheet);

  await test.step("case 34: a platoon under strength is worth its part, rounded up", async () => {
    const { fight: other } = await drawn({ judge, ledger }, { ours: [{}], met: 1, leader: { details: { level: leaderLevel } } });
    const { units: [unit] } = await wilds.held(judge, other.uuid);
    await wilds.types(judge, other, 24, { on: "forces", field: "men", row: `units.${unit?.id}` });
    await wilds.types(judge, other, 1, { on: "figures", field: "level", row: `units.${unit?.id}` });
    // As above, a danger far below what caps the army's part, which the page would say beside the rating.
    await play.tab(other.sheet, "roll");
    await wilds.types(judge, other, -20, { on: "roll", field: "hand.challenge" });
    for (const br of [2.5, 1]) {
      await wilds.types(judge, other, br, { on: "figures", field: "br", row: `units.${unit?.id}` });
      await play.tab(other.sheet, "roll");
      await expect(wilds.pageOf(other.sheet, "roll"), `${br} at 24 of 30`).toContainText(play.label("ACKS-FORMATION.fight.from.rating", { n: String(Math.ceil((br * 24) / 30 / unitRound) * unitRound) }));
    }
  });
});

test("losses typed over the map's are the ones written, once, and are still there when the fight is opened again", { annotation: { type: "replaces", description: "skirmish case 36: finishing with a hand's figure" } }, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const field = await drawn({ judge, ledger }, { ours: [{ men: 24 }] });
  const { fight, guards: [guard], ours: [unit = ""] } = field;
  const { uuid, sheet } = fight;
  await wilds.tracksActors(judge, ledger, async () => {
    await fielded(judge, field);
    await wilds.fells(judge, uuid, 0, 4);
    await expect.poll(() => upOf(judge, uuid, 0)).toBe(20);
    await play.openSheet(judge, uuid);
    await wilds.finishes(judge, fight, async (board) => {
      const fell = board.locator(`input[name="felled-${unit}"]`);
      await expect(fell, "case 36: the map has four down").toHaveValue("4");
      await fell.fill("5");
    });
    await wilds.foot(sheet, "fightApply").click();
    await play.stored(judge, uuid, "system.state").toBe("applied");
    const left = () => play.stored(judge, guard?.uuid ?? "", "system.stacks.0.size.current").toBe(19);
    await left();
    await expect(wilds.foot(sheet, "fightApply"), "case 36: Apply is spent").toHaveCount(0);
    await play.shut(sheet);
    await play.openSheet(judge, uuid);
    await expect.poll(async () => (await wilds.held(judge, uuid)).result.units, "case 36").toMatchObject([{ id: unit, fell: 5 }]);
    await play.tab(sheet, "after");
    await expect(wilds.figure(sheet, "after", "fell", `result.units.${unit}`), "case 36").toHaveValue("5");
    await left();
  });
});

/** The one roll's rows and figures, or the test waits for the import. */
async function foray(/** @type {import("@playwright/test").Page} */ judge) {
  const what = "the Judges Journal's fights in the wilds";
  const figures = await figuresOf(judge, "forays", "figures", what);
  const rows = async (/** @type {string} */ table) => /** @type {{ rows: Record<string, unknown>[] }} */ (/** @type {unknown} */ (await figuresOf(judge, "forays", table, what))).rows;
  const { quotientBy: by = NaN, quotientTimes: times = NaN, expeditionBy = NaN, leaderLevel = NaN, scalingBy = NaN, unitRound = NaN } = figures;
  return { by, times, expeditionBy, leaderLevel, scalingBy, unitRound, levels: await rows("levels"), outcomes: /** @type {{ id: string, wounds?: string }[]} */ (/** @type {unknown} */ (await rows("outcomes"))) };
}
