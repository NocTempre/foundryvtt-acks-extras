// @ts-check
/**
 * Caltrops from both seats: a player strews a bag, crosses it, throws and takes
 * the throw back, and has no button on a creature of the Judge's; a body two
 * squares wide owes one throw a square, and one in the air owes none; a hidden
 * pile is the Judge's until it is shown, and picking up brings the bags back.
 * The figures a card shows are the world's import; blank without it.
 */
import { test, expect, live, play } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, LEFT, beast, blocked, chat, countOf, drag, faces, field, fight, holder, label, marked, openSheet, opens, packed, person, piles, posts, postsNothing, put,
  rollRow, setDown, shut, sidebarTab, statuses, stored, switched, tab, tagOf, turn, visit,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: caltrops" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-EQUIPMENT.caltrops.${key}`, data);
const THROW = '[data-action="caltropsThrow"]';
const UNDO = '[data-action="caltropsUndo"]';
const SCATTER = '[data-action="caltropsScatter"]';
const TITLE = L("title");
const BAG = "Caltrops, 20 ounce bag";

/** @type {(ledger: Ledger, actor: Made, count: number) => Promise<Made>} */
const bags = (ledger, actor, count) => ledger.create("Item", { name: BAG, type: "item", system: { quantity: count } }, { parent: actor.uuid });

/** @type {(page: Page, actor: Made) => Promise<Locator>} The Equipment tab of a character. */
async function gear(page, actor) {
  const sheet = await openSheet(page, actor.uuid);
  await tab(sheet, "equipment");
  return sheet;
}

/** @type {(card: Locator) => Promise<void>} A throw needs its figure: the import's, or the test stops here. */
async function needsFigure(card) {
  if ((await card.textContent())?.includes("—")) blocked("needs import: the Revised Rulebook's equipment tables (caltrops)");
}

test("a player strews a bag, steps on it, throws and takes it back, and has no button on the Judge's creature @corpus", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [scout, brute] = [await person(ledger, `Reed scout ${tag}`), await beast(ledger, `Moss brute ${tag}`)];
  await bags(ledger, scout, 2);
  const ground = await field(judge, ledger, `Reed yard ${tag}`, [{ actor: scout, column: 5, side: FRIENDLY, faces: LEFT }, { actor: brute, column: 1 }]);
  await visit(player, ground.scene.id);
  const sheet = await gear(player, scout);
  await sheet.locator(SCATTER).first().click();
  await expect.poll(async () => (await piles(judge)).map((pile) => pile.bags)).toEqual([1]);
  await stored(judge, scout.uuid, "system.hp.value").toBe(20);
  await shut(sheet);
  await sidebarTab(player, "chat");

  const [mine, theirs] = ground.tokens;
  if (!mine || !theirs) throw new Error("the scene holds no tokens");
  await posts(judge, TITLE, () => drag(player, mine.uuid, { x: 200, y: 500 }));
  const crossed = chat(player, TITLE).last();
  await expect(crossed).toContainText(scout.name);
  await needsFigure(crossed);
  // Outside a fight nobody knows the speed, so the press asks it on the board.
  const asked = await opens(crossed.locator(THROW));
  await asked.locator('[name="speed"]').selectOption("combat");
  // A target no die reaches: the throw fails whatever the page's figure is.
  await asked.locator('[name="target.0"]').fill("90");
  await asked.locator('[name="damage"]').fill("2");
  await faces(judge, [[2, 20]]);
  await asked.locator('[data-action="once"]').click();
  await expect(crossed).toContainText(L("stepped"));
  await stored(judge, scout.uuid, "system.hp.value").toBe(18);
  await crossed.locator(UNDO).click();
  await stored(judge, scout.uuid, "system.hp.value").toBe(20);
  await expect(crossed).toContainText(L("undone"));
  // Undone, it is the Judge's alone to throw again.
  await expect(crossed.locator(THROW)).toHaveCount(0);
  await expect(chat(judge, TITLE).last().locator(THROW)).toBeVisible();

  await posts(judge, TITLE, () => drag(judge, theirs.uuid, { x: 800, y: 500 }));
  await expect(chat(judge, TITLE).last().locator(THROW)).toBeVisible();
  await expect(chat(player, TITLE).last()).toContainText(brute.name);
  await expect(chat(player, TITLE).last().locator(THROW)).toHaveCount(0);
});

test("a body two squares wide is asked once for a square, and one that flies or jumps over it is asked nothing", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [guard, ogre, wasp, frog] = [await person(ledger, `Reed guard ${tag}`), await beast(ledger, `Moss ogre ${tag}`), await beast(ledger, `Moss wasp ${tag}`), await beast(ledger, `Moss frog ${tag}`)];
  await bags(ledger, guard, 1);
  const { tokens } = await field(judge, ledger, `Reed road ${tag}`, [
    { actor: guard, column: 9, side: FRIENDLY, faces: LEFT }, { actor: ogre, column: 1, row: 4, width: 2, height: 2 }, { actor: wasp, column: 4 }, { actor: frog, column: 5 },
  ]);
  const sheet = await gear(judge, guard);
  await sheet.locator(SCATTER).first().click();
  await expect.poll(async () => (await piles(judge)).length).toBe(1);
  await shut(sheet);
  await sidebarTab(judge, "chat");
  const [, wide, flier, jumper] = tokens;
  if (!wide || !flier || !jumper) throw new Error("the scene holds no tokens");
  const asked = await posts(judge, TITLE, () => drag(judge, wide.uuid, { x: 1200, y: 400 }));
  await expect(asked.locator("tbody tr")).toHaveCount(1);
  await expect(asked.locator(THROW)).toHaveText(L("rollOne"));
  await postsNothing(judge, () => drag(judge, flier.uuid, { x: 1300, y: 500 }, "fly"), TITLE);
  await postsNothing(judge, () => drag(judge, jumper.uuid, { x: 1400, y: 500 }, "jump"), TITLE);
});

test("a hidden pile is the Judge's until its token is shown, and picking it up brings the bags back", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const trapper = await person(ledger, `Reed trapper ${tag}`);
  await bags(ledger, trapper, 3);
  const { scene } = await field(judge, ledger, `Reed grass ${tag}`, [{ actor: trapper, column: 5, side: FRIENDLY, faces: LEFT }]);
  await visit(player, scene.id);
  const sheet = await gear(judge, trapper);
  const how = await opens(sheet.locator(SCATTER).first(), "right");
  await how.locator('[name="bags"]').fill("2");
  await how.locator('[name="hidden"]').check();
  await how.getByRole("button", { name: L("scatter.ok"), exact: true }).click();
  await expect.poll(async () => (await piles(judge)).map(({ hidden, bags: n }) => [hidden, n])).toEqual([[true, 2]]);
  const [pile] = await piles(judge);
  if (!pile) throw new Error("no pile was strewn");
  const listed = async (/** @type {Page} */ page) => (await sidebarTab(page, "actors")).locator(`[data-entry-id="${pile.actorId}"]`);
  await expect(await listed(judge)).toHaveCount(1);
  await expect(await listed(player)).toHaveCount(0);

  // The Judge shows the token from its own menu on the map.
  await put(judge, `${scene.uuid}.Token.${pile.tokenId}`, { hidden: false });
  await expect(await listed(player)).toHaveCount(1);

  const there = sheet.locator('[data-action="placeRetrieveAll"]');
  await expect(there).toHaveCount(1);
  await there.click();
  await expect.poll(async () => (await piles(judge)).length).toBe(0);
  await expect.poll(() => countOf(judge, trapper.uuid, BAG)).toBe(3);
});

test("goods set down in flight ask the pursuers, and a strewn bag asks nobody", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [runner, hound] = [await person(ledger, `Reed bearer ${tag}`), await beast(ledger, `Moss hound ${tag}`, { details: { xp: 5 } })];
  await bags(ledger, runner, 1);
  const sack = await ledger.create("Item", holder(`Reed sack ${tag}`), { parent: runner.uuid });
  await ledger.create("Item", packed({ name: "Gold", type: "money", system: { quantity: 50, coppervalue: 100 } }, sack.id), { parent: runner.uuid });
  const ground = await field(judge, ledger, `Reed bait ${tag}`, [{ actor: runner, column: 3, side: FRIENDLY }, { actor: hound, column: 9, faces: LEFT }]);
  const combat = await fight(judge, ledger, ground, [runner, hound]);
  await marked(judge, runner.uuid, "retreating");
  const bait = label("ACKS-EQUIPMENT.bait.title");
  const sheet = await gear(judge, runner);
  await sheet.locator(SCATTER).first().click();
  await expect.poll(async () => (await piles(judge)).length).toBe(1);
  await postsNothing(judge, () => turn(judge, combat, 1, 1), bait);
  await turn(judge, combat, 2, 0);
  // The runner's own turn lifts the mark it had, which a new one waits for.
  await expect.poll(async () => (await statuses(judge, runner.uuid)).includes("retreating")).toBe(false);
  await marked(judge, runner.uuid, "retreating");
  await sheet.locator('[data-action="containerSetDown"]').first().click();
  await expect.poll(() => setDown(judge, runner.uuid)).toBe(true);
  await expect(await posts(judge, bait, () => turn(judge, combat, 2, 1))).toContainText(hound.name);
});

test("with the caltrops' switch off a step asks nothing, and the save is thrown from the sheet by hand", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [guard, brute] = [await person(ledger, `Reed sower ${tag}`), await beast(ledger, `Moss stepper ${tag}`)];
  await bags(ledger, guard, 1);
  const ground = await field(judge, ledger, `Reed path ${tag}`, [{ actor: guard, column: 5, side: FRIENDLY, faces: LEFT }, { actor: brute, column: 1 }]);
  await (await gear(judge, guard)).locator(SCATTER).first().click();
  await expect.poll(async () => (await piles(judge)).length).toBe(1);
  await switched(judge, "automateCaltrops", async (isOn) => {
    const steps = () => drag(judge, ground.tokens[1]?.uuid ?? "", { x: isOn ? 100 : 900, y: 500 });
    if (isOn) await posts(judge, TITLE, steps);
    else {
      await postsNothing(judge, steps, TITLE);
      const save = await rollRow(judge, brute.uuid, "save:paralysis", "statblock");
      await posts(judge, brute.name, () => save.click());
    }
  });
});
