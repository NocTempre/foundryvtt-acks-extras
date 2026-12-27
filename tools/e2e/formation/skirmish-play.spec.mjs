// @ts-check
/**
 * A skirmish played by its platoons: the scale its numbers pick, what an order
 * costs and when it is refused, a player's own commander, marches and
 * withdrawals, an attack with its disorder and morale and the way back, the end
 * of it, and its three switches. The article's figures are read from the world
 * the Judge imported them into; every other name and figure is the test's own.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("../wilds.mjs").Stood} Stood */
/** @typedef {import("../play.mjs").Seats} Seats */

const { expect, play, pressIt, skirmishes, wilds } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live } = /** @type {{ live: (url: string) => void }} */ (/** @type {unknown} */ (fixtures));
const { word } = wilds;
const { APART, article, bearer, begun, costOn, drawn, MIDDLE, PIXELS, POINTS, RUN, WALK, went } = skirmishes;

live(import.meta.url);

test("the numbers pick the scale of a fight, and a press picks another @corpus", { annotation: { type: "replaces", description: "skirmish: the scale by numbers and by hand" } }, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const { figures: { combatants: from = 0 } } = await article(judge);
  // The two commanders count too.
  const { fight } = await drawn({ judge, ledger }, { ours: [], met: from - 3 });
  const { uuid, sheet } = fight;
  const step = (/** @type {string} */ name) => wilds.pageOf(sheet, "forces").locator(`[data-action="fightScale"][data-step="${name}"]`);
  await play.tab(sheet, "forces");
  await expect(step("combat")).toHaveAttribute("aria-pressed", "true");
  const { foes: [row] } = await wilds.held(judge, uuid);
  await wilds.types(judge, fight, from - 2, { on: "figures", field: "count", row: `foes.${row?.id}` });
  await play.tab(sheet, "forces");
  await expect(step("skirmish")).toHaveAttribute("aria-pressed", "true");
  await step("combat").click();
  await play.stored(judge, uuid, "system.skirmish.scale").toBe("combat");
  await expect(step("combat")).toHaveAttribute("aria-pressed", "true");
  await step("combat").click();
  await play.stored(judge, uuid, "system.skirmish.scale").toBe("");
  await expect(step("skirmish")).toHaveAttribute("aria-pressed", "true");
  await play.withSettings(judge, { automateSkirmishScale: false }, async () => {
    await play.shut(sheet);
    await play.openSheet(judge, uuid);
    await expect(step("skirmish")).toHaveAttribute("aria-pressed", "false");
    await expect(step("combat")).toHaveAttribute("aria-pressed", "false");
  });
});

test("an order costs what the article says, and is refused where the points run out, twice, and out of turn @corpus", { annotation: { type: "replaces", description: "skirmish: the cost of an order and its refusals" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { figures: { orderCost = 0, extraCost = 0, lieutenantLess = 0, leastCost = 0 } } = await article(judge);
  // Two orders that each cost the extra: one to irregulars, one to cast.
  const points = 2 * (orderCost + extraCost);
  const ground = await drawn({ judge, ledger }, { ours: [{}, { formation: "irregularFoot" }, {}], points });
  const { fight, ours: [formed = "", loose = "", led = ""] } = ground;
  const second = await play.person(ledger, `Tobin ${play.tagOf()}`, { details: { level: 3 } });
  await wilds.drags(judge, fight, `fight-lieutenant-${led}`, second.uuid);
  await wilds.tracksActors(judge, ledger, async () => {
    const board = await begun(judge, ground);
    const least = (/** @type {number} */ cost) => String(Math.max(leastCost, cost));
    await expect(costOn(board, formed)).toContainText(least(orderCost));
    await expect(costOn(board, formed)).toContainText(word("why.near"));
    await expect(costOn(board, loose)).toContainText(least(orderCost + extraCost));
    await expect(costOn(board, loose)).toContainText(word("why.irregular"));
    await expect(costOn(board, led)).toContainText(least(orderCost - lieutenantLess));
    await expect(costOn(board, led)).toContainText(second.name);

    await wilds.order(judge, fight.uuid, "ours", { platoon: loose, move: "hold", act: "defend" });
    const spent = Math.max(leastCost, orderCost + extraCost);
    await play.stored(judge, fight.uuid, "system.skirmish.ours.spent").toBe(spent);
    const give = board.locator('[data-action="giveOrder"]');
    await costOn(board, loose).click();
    await expect(give).toHaveAttribute("aria-disabled", "true");
    await pressIt(give);
    await expect(play.told(judge, word("refused.ordered")).or(judge.locator("#notifications"))).toContainText(/\S/u);
    await play.stored(judge, fight.uuid, "system.skirmish.ours.spent").toBe(spent);

    await wilds.order(judge, fight.uuid, "ours", { platoon: formed, move: "hold", act: "cast" });
    const both = spent + Math.max(leastCost, orderCost + extraCost);
    await play.stored(judge, fight.uuid, "system.skirmish.ours.spent").toBe(both);
    await costOn(board, led).click();
    const left = points - both;
    const dear = Math.max(leastCost, orderCost - lieutenantLess) > left;
    await expect(give).toHaveAttribute("aria-disabled", String(dear));
    if (dear) {
      // The Judge's right click opens the figures of an order that is refused, and gives it.
      const figures = await play.board(give);
      await figures.locator('input[name="cost"]').fill("0");
      await play.rollOnce(figures);
      await expect.poll(async () => (await wilds.held(judge, fight.uuid)).units.find(({ id }) => id === led)?.ordered).toBe(true);
      await play.stored(judge, fight.uuid, "system.skirmish.ours.spent").toBe(both);
    }
    await wilds.settles(judge, fight.uuid);

    await wilds.atTurn(judge, fight.uuid, "theirs");
    await expect(give).toHaveAttribute("aria-disabled", "true");
    await expect(give).toHaveAttribute("data-tooltip-text", word("lock.turn"));
    // A new round gives the points back, and every platoon may be ordered again.
    await wilds.atTurn(judge, fight.uuid, "ours", 2);
    await play.stored(judge, fight.uuid, "system.skirmish.ours.spent").toBe(0);
    await expect.poll(async () => (await wilds.held(judge, fight.uuid)).units.map(({ ordered }) => ordered)).toEqual([false, false, false]);
  });
});

test("a platoon marches, holds, withdraws and retreats, and follows its standard-bearer @corpus", { annotation: { type: "replaces", description: "skirmish: moves by order and by hand" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  await article(judge);
  const share = Number((await play.printed(judge, "battles", "figures"))?.["withdrawShare"] ?? 0);
  if (!share) play.blocked("needs import: the figures of battles");
  const ground = await drawn({ judge, ledger });
  const { fight: { uuid }, ours: [guard = ""] } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, ground);
    const at = [await wilds.groundOf(judge, uuid)];
    const now = () => /** @type {Stood[]} */ (at.at(-1));
    expect((bearer(now(), 0).y - bearer(now(), 1).y) / PIXELS).toBeCloseTo(APART, 0);
    expect(wilds.upIn(now(), 0)).toHaveLength(30);
    /** @type {[string, number, number, string][]} what each move does: its feet, forward or back, which way the platoon then faces, and the act it leaves time for */
    const moves = [["hold", 0, 180, "defend"], ["march", WALK, 180, "defend"], ["withdraw", -Math.floor(WALK * share), 180, "defend"], ["retreat", -RUN, 0, ""]];
    for (const [round, [move, feet, facing, act]] of moves.entries()) {
      if (round > 0) await wilds.atTurn(judge, uuid, "ours", round + 1);
      await wilds.order(judge, uuid, "ours", { platoon: guard, move, act });
      const after = await wilds.groundOf(judge, uuid);
      expect(went(now(), after), move).toBe(feet);
      expect(bearer(after, 0).rotation, move).toBe(facing);
      at.push(after);
    }
    // Nobody but the platoon told to moved.
    expect(wilds.upIn(now(), 1)).toEqual(wilds.upIn(/** @type {Stood[]} */ (at[0]), 1));

    // The standard-bearer is dragged, and the bodies keep their places about it.
    const { units: [unit] } = await wilds.held(judge, uuid);
    const { standard = "" } = /** @type {{ standard?: string }} */ (unit ?? {});
    const from = now();
    const bodies = (/** @type {Stood[]} */ all) => all.filter(({ role, platoon }) => role === "body" && platoon === "0").map(({ x, y }) => [x - bearer(all, 0).x, y - bearer(all, 0).y]);
    await play.drag(judge, `${ground.scene.uuid}.Token.${standard}`, { x: bearer(from, 0).x - 500, y: bearer(from, 0).y });
    await expect.poll(async () => bearer(await wilds.groundOf(judge, uuid), 0).x).toBe(bearer(from, 0).x - 500);
    await expect.poll(async () => bodies(await wilds.groundOf(judge, uuid))).toEqual(bodies(from));
  });
});

test("an attack fells, disorders and owes a morale roll, and is taken back whole @corpus", { annotation: { type: "replaces", description: "skirmish: a platoon's attack, its card and its undoing" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { man: { felled: disorder }, figures: { moraleShare = 1 } } = await article(judge);
  // Every one of ours hits and fells whom it hits.
  const ground = await drawn({ judge, ledger }, { ours: [{ body: { attack: { throw: -20 } } }] });
  const { fight: { uuid }, ours: [guard = ""], theirs: [band = ""] } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, ground);
    await play.faces(judge, []);
    const before = await wilds.groundOf(judge, uuid);
    const from = (await wilds.cards(judge)).length;
    await wilds.order(judge, uuid, "ours", { platoon: guard, move: "charge" });
    const after = await wilds.groundOf(judge, uuid);
    const fell = wilds.upIn(before, 1).length - wilds.upIn(after, 1).length;
    expect(fell).toBeGreaterThan(0);
    const said = await wilds.cards(judge, from);
    const told = said.find((text) => text.startsWith("(whispered)")) ?? "";
    expect(told).toContain(word("attack.title"));
    const { bands: [unit] } = await wilds.held(judge, uuid);
    expect(unit?.states.includes("disordered")).toBe(fell >= disorder);
    const wavers = fell >= Math.ceil(30 * moraleShare);
    const card = play.chat(judge, word("attack.title")).filter({ hasText: unit?.name ?? "" }).first();
    await expect(wilds.moraleOwed(card)).toHaveCount(wavers ? 1 : 0);
    // The table's card says how many fell and gives no die away.
    const open = said.find((text) => !text.startsWith("(whispered)") && text.includes(word("attack.title"))) ?? "";
    expect(open).toContain(word("attack.fell", { foe: unit?.name ?? "", felled: String(fell) }));
    expect(open).not.toContain(word("attack.needed", { on: "", bonus: "", cleaves: "" }).split(" ", 1)[0] ?? "");

    await play.sidebarTab(judge, "chat");
    await wilds.takesBack(card).click();
    await expect.poll(async () => wilds.upIn(await wilds.groundOf(judge, uuid), 1).length).toBe(30);
    expect((await wilds.groundOf(judge, uuid)).filter(({ platoon }) => platoon === "1").map(({ hp }) => hp)).toEqual(before.filter(({ platoon }) => platoon === "1").map(({ hp }) => hp));
    await expect.poll(async () => (await wilds.held(judge, uuid)).bands.find(({ id }) => id === band)?.states).toEqual([]);
    await expect(wilds.takesBack(card)).toBeDisabled();
  });
});

test("two attacks on one platoon are taken back in any order, and each gives back only its own @corpus", { annotation: { type: "replaces", description: "skirmish: undoing an older attack after a newer one" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const { man: { felled: disorder } } = await article(judge);
  const ground = await drawn({ judge, ledger }, { ours: [{ body: { attack: { throw: -20 } } }, { body: { attack: { throw: -20 } } }], met: 60 });
  const { fight: { uuid }, ours } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, ground);
    /** @type {number[]} how many still stand after each attack */
    const left = [wilds.upIn(await wilds.groundOf(judge, uuid), 2).length];
    for (const platoon of ours) {
      await wilds.order(judge, uuid, "ours", { platoon, move: "charge" });
      left.push(wilds.upIn(await wilds.groundOf(judge, uuid), 2).length);
    }
    const [all = 0, once = 0, twice = 0] = left;
    expect(once).toBeLessThan(all);
    expect(twice).toBeLessThan(once);
    const name = (await wilds.held(judge, uuid)).units.map((unit) => unit.name);
    const cardOf = (/** @type {number} */ at) => play.chat(judge, word("attack.title")).filter({ hasText: name[at] ?? "" }).filter({ has: wilds.takesBack(judge.locator("*")) }).first();
    const states = async () => (await wilds.held(judge, uuid)).bands[0]?.states.includes("disordered");
    await play.sidebarTab(judge, "chat");
    await wilds.takesBack(cardOf(0)).click();
    await expect.poll(async () => wilds.upIn(await wilds.groundOf(judge, uuid), 2).length).toBe(all - (once - twice));
    await expect.poll(states).toBe(once - twice >= disorder);
    await wilds.takesBack(cardOf(1)).click();
    await expect.poll(async () => wilds.upIn(await wilds.groundOf(judge, uuid), 2).length).toBe(all);
    await expect.poll(states).toBe(false);
  });
});

test("what the rules bar is greyed with its reason, and a right click of the Judge's picks it once", { annotation: { type: "replaces", description: "skirmish: orders an engaged, charging or retreating platoon may not be given" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const ground = await drawn({ judge, ledger });
  const { fight: { uuid }, ours: [guard = ""] } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    const board = await begun(judge, ground);
    const press = (/** @type {string} */ action, /** @type {string} */ id) => board.locator(`[data-action="${action}"][data-id="${id}"]`);
    const barred = async (/** @type {string} */ action, /** @type {Record<string, string>} */ why, /** @type {string[]} */ free) => {
      for (const [id, reason] of Object.entries(why)) {
        await expect(press(action, id), id).toHaveAttribute("aria-disabled", "true");
        await expect(press(action, id), id).toHaveAttribute("data-tooltip-text", word(`bar.${reason}`));
      }
      for (const id of free) await expect(press(action, id), id).toHaveAttribute("aria-disabled", "false");
    };
    await barred("pickAct", { cast: "still" }, ["attack", "defend", "ready"]);
    await press("pickMove", "retreat").click();
    await barred("pickAct", { attack: "retreat", defend: "retreat", ready: "retreat", cast: "retreat" }, []);
    await press("pickMove", "charge").click();
    await barred("pickAct", { defend: "charge", ready: "charge", cast: "charge" }, ["attack"]);
    await wilds.order(judge, uuid, "ours", { platoon: guard, move: "charge" });

    await wilds.atTurn(judge, uuid, "ours", 2);
    await barred("pickMove", { march: "engaged", charge: "engaged" }, ["hold", "withdraw", "retreat"]);
    await expect(press("pickMove", "hold")).toHaveAttribute("aria-pressed", "true");
    await pressIt(press("pickMove", "march"));
    await expect(press("pickMove", "march")).toHaveAttribute("aria-pressed", "false");
    await pressIt(press("pickMove", "march"), "right");
    await expect(press("pickMove", "march")).toHaveAttribute("aria-pressed", "true");
  });
});

test("a commander who falls gives no more orders, and the one named in their place takes a turn", { annotation: { type: "replaces", description: "skirmish: a commander down and their successor" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const ground = await drawn({ judge, ledger });
  const { fight, captain, chief, ours: [guard = ""] } = ground;
  const { uuid } = fight;
  // The chief is one of those met, once: in the figures, for their worth, and in the count.
  const { foes } = await wilds.held(judge, uuid);
  expect(foes.filter((foe) => foe.uuid === chief.uuid).map(({ count }) => count)).toEqual([1]);
  await wilds.tracksActors(judge, ledger, async () => {
    const board = await begun(judge, ground);
    await play.put(judge, captain.uuid, { "system.hp.value": 0 });
    await wilds.atTurn(judge, uuid, "theirs");
    await wilds.atTurn(judge, uuid, "ours");
    const give = board.locator('[data-action="giveOrder"]');
    await expect(give).toHaveAttribute("aria-disabled", "true");
    await expect(give).toHaveAttribute("data-tooltip-text", word("lock.down"));
    const next = await play.person(ledger, `Orla ${play.tagOf()}`, { details: { level: 5 } });
    await play.openSheet(judge, uuid);
    await wilds.choose(judge, fight, "forces", "fight-commander-ours", next.uuid);
    await wilds.types(judge, fight, POINTS, { on: "forces", field: "skirmish.ours.points" });
    await play.shut(fight.sheet);
    expect((await wilds.groundOf(judge, uuid)).filter(({ actor }) => actor === next.id)).toHaveLength(1);
    await wilds.atTurn(judge, uuid, "ours");
    await wilds.opensOrders(judge, uuid, "ours");
    await wilds.order(judge, uuid, "ours", { platoon: guard, move: "hold", act: "defend" });
  });
});

test("a player orders the platoons of the commander they play, and no others", { annotation: { type: "replaces", description: "skirmish: a player's commander" } }, async ({ judge, player, ledger }) => {
  test.setTimeout(400_000);
  const { player: own } = await play.playerIds(judge);
  const ground = await drawn({ judge, ledger }, { own });
  const { fight, scene, ours: [guard = ""] } = ground;
  const { uuid } = fight;
  await play.put(judge, uuid, { ownership: { default: play.OBSERVER } });
  await wilds.tracksActors(judge, ledger, async () => {
    await play.viewScene(judge, scene.id);
    await play.visit(player, scene.id);
    await wilds.lookAt(judge, MIDDLE);
    await play.openSheet(judge, uuid);
    await wilds.begins(judge, fight);
    // Those met are strangers until the Judge shows them, and their figures stay the Judge's.
    const theirs = await play.openSheet(player, uuid);
    const { foes: [met] } = await wilds.held(judge, uuid);
    await expect(theirs.locator('section[data-tab="figures"]')).toHaveCount(0);
    await expect(theirs).not.toContainText(met?.name ?? "");
    await play.tab(fight.sheet, "figures");
    await wilds.pageOf(fight.sheet, "figures").locator(`[data-action="fightShow"][data-row="foes.${met?.id}"]`).click();
    await expect(theirs).toContainText(met?.name ?? "");
    await play.shut(theirs);
    await play.shut(fight.sheet);

    await wilds.atTurn(judge, uuid, "ours");
    const before = await wilds.groundOf(judge, uuid);
    // The window opens on the seat that plays the commander.
    await expect(wilds.orders(player, uuid, "ours")).toBeVisible();
    await expect(wilds.orders(judge, uuid, "ours")).toHaveCount(0);
    await wilds.order(player, uuid, "ours", { platoon: guard, move: "march", act: "defend" });
    await expect.poll(async () => went(before, await wilds.groundOf(judge, uuid))).toBe(WALK);
    // Their orders close with their turn, and the other side's are never theirs.
    await wilds.atTurn(judge, uuid, "theirs");
    await expect(wilds.orders(player, uuid, "ours")).toHaveCount(0);
    await expect(wilds.orders(player, uuid, "theirs")).toHaveCount(0);
  });
});

test("a skirmish ends with who fell on the map, and Apply writes it to the troops", { annotation: { type: "replaces", description: "skirmish: finishing, taking off the map and applying" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  // More platoons than one hero leads in the one roll: each still bears its own losses.
  const ground = await drawn({ judge, ledger }, { ours: Array.from({ length: 4 }, () => ({ men: 12 })) });
  const { fight, scene, captain, guards, ours } = ground;
  const { uuid, sheet } = fight;
  const stood = await ledger.create("Token", { name: captain.name, actorId: captain.id, actorLink: true, x: 100, y: 100 }, { parent: scene.uuid });
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, ground);
    const laid = await wilds.groundOf(judge, uuid);
    // The captain's own token is taken up, not a second one made.
    expect(laid.filter(({ actor }) => actor === captain.id)).toHaveLength(1);
    for (const at of [0, 3]) await wilds.fells(judge, uuid, at, 2);
    await expect.poll(async () => wilds.upIn(await wilds.groundOf(judge, uuid), 3).length).toBe(10);
    await play.openSheet(judge, uuid);
    await wilds.finishes(judge, fight, async (board) => {
      await expect(board.locator(`input[name="felled-${ours[0]}"]`)).toHaveValue("2");
      await expect(board.locator(`input[name="felled-${ours[1]}"]`)).toHaveValue("0");
      await expect(board.locator(`input[name="felled-${ours[3]}"]`)).toHaveValue("2");
    });
    // The skirmish's own tokens and its combat are gone, and the captain's stays where it stood.
    expect(await wilds.groundOf(judge, uuid)).toEqual([]);
    await play.stored(judge, uuid, "system.skirmish.combatId").toBe("");
    await play.stored(judge, stood.uuid, "name").toBe(captain.name);
    const { result: { units } } = await wilds.held(judge, uuid);
    expect(units.map(({ id, fell }) => [id, fell])).toEqual(ours.map((id, at) => [id, at === 0 || at === 3 ? 2 : 0]));
    await wilds.foot(sheet, "fightApply").click();
    await play.stored(judge, uuid, "system.state").toBe("applied");
    for (const [at, { uuid: group }] of guards.entries()) await play.stored(judge, group, "system.stacks.0.size.current").toBe(at === 0 || at === 3 ? 10 : 12);
  });
});

test("taken off the map, a skirmish leaves nothing and settles nothing", { annotation: { type: "replaces", description: "skirmish: clearing" } }, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const ground = await drawn({ judge, ledger });
  const { fight, scene } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, ground);
    await play.openSheet(judge, fight.uuid);
    await play.tab(fight.sheet, "forces");
    await wilds.foot(fight.sheet, "fightClear").click();
    await play.stored(judge, fight.uuid, "system.skirmish.combatId").toBe("");
    await play.stored(judge, scene.uuid, "tokens.length").toBe(0);
    await play.stored(judge, fight.uuid, "system.state").toBe("open");
    await expect(wilds.foot(fight.sheet, "fightSkirmish")).toBeVisible();
    await expect(wilds.orders(judge, fight.uuid, "ours")).toHaveCount(0);
  });
});

test("a map deleted while a skirmish is fought on it takes the skirmish with it, and the fight can still be fought", { annotation: { type: "replaces", description: "skirmish: its map deleted under it" } }, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const ground = await drawn({ judge, ledger });
  const { fight, scene } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    await begun(judge, ground);
    await ledger.sweepTracked({ only: [scene.uuid] });
    await play.openSheet(judge, fight.uuid);
    await play.tab(fight.sheet, "forces");
    await play.stored(judge, fight.uuid, "system.skirmish.combatId").toBe("");
    await play.stored(judge, fight.uuid, "system.state").toBe("open");
    await expect(wilds.foot(fight.sheet, "fightSkirmish")).toBeVisible();
    await expect(wilds.orders(judge, fight.uuid, "ours")).toHaveCount(0);
  });
});

test("with its switches off a skirmish moves nobody and throws nothing", { annotation: { type: "replaces", description: "skirmish: the switches of its orders and attacks" } }, async ({ judge, ledger }) => {
  test.setTimeout(400_000);
  const ground = await drawn({ judge, ledger });
  const { fight: { uuid }, ours: [guard = ""] } = ground;
  await wilds.tracksActors(judge, ledger, async () => {
    await play.withSettings(judge, { automateSkirmishOrders: false, automateSkirmishAttacks: false }, async () => {
      await begun(judge, ground);
      const before = await wilds.groundOf(judge, uuid);
      const from = (await wilds.cards(judge)).length;
      await wilds.order(judge, uuid, "ours", { platoon: guard, move: "charge" });
      expect(await wilds.groundOf(judge, uuid)).toEqual(before);
      expect((await wilds.cards(judge, from)).filter((text) => text.includes(word("attack.title")))).toEqual([]);
    });
    await wilds.atTurn(judge, uuid, "ours", 2);
    const before = await wilds.groundOf(judge, uuid);
    await wilds.order(judge, uuid, "ours", { platoon: guard, move: "charge" });
    expect(went(before, await wilds.groundOf(judge, uuid))).toBeGreaterThan(0);
  });
});
