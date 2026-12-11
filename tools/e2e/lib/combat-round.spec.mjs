/**
 * A combat round as both seats see it. A Player's End Turn on the last
 * combatant is relayed to the Judge's seat: both seats then hold the same round,
 * order, combatant up and initiatives, the initiatives the new round clears
 * are cleared on the server and on the player's own copy, and the round is
 * announced once. While another combatant is up the player's tracker offers no
 * End Turn and nothing changes. Beginning a combat is the Judge's: a declaration
 * cancelled at the prompt leaves the combat unstarted with its surprise lifted,
 * and a combat holding a combatant with no token begins on Foundry's own start,
 * every row rolled, with no second window. The combats, scenes, tokens and
 * actors are the test's own and are swept at its end; the initiatives typed are
 * invented. A tracker's row that is up is marked by a class alone, so the combatant
 * up is read from the stored turn and the order from the rows' own ids.
 */
import { test, expect, live, blocked, label, coreLabel, sidebarTab, viewScene, stored, storedSetting, playerIds, rig, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;
const FRIENDLY = 1;
const HOSTILE = -1;
/** A modifier far enough below the die's range that every roll lands surprised. */
const SURE = "-20";
/** A modifier far enough above the die's range that nobody is surprised, and an initiative typed below any roll. */
const UNSURPRISED = "20";
const LOWEST = "-50";

/** The combat tab of a seat, opened unless it is: a press on the open tab collapses the sidebar. */
async function combatTab(page) {
  const panel = page.locator("#combat");
  if (!(await panel.isVisible())) await sidebarTab(page, "combat");
  await expect(panel).toBeVisible();
  return panel;
}

/** The ids of the rows a tracker lists, in its order. */
async function order(panel) {
  return Promise.all((await panel.locator("[data-combatant-id]").all()).map((row) => row.getAttribute("data-combatant-id")));
}

/** A scene no seat views, with a token of `actor` on it at `disposition`. */
async function placed(ledger, scene, actor, disposition, at) {
  return ledger.create("Token", { name: actor.name, actorId: actor.id, actorLink: true, x: 100 + 200 * at, y: 300, disposition }, { parent: scene.uuid });
}

/** The Judge presses the combat's own tab in the tracker, which makes it the active combat and so the one every seat shows. */
async function show(judge, combat) {
  const panel = await combatTab(judge);
  await panel.locator(`[data-action="cycleCombat"][data-combat-id="${combat.id}"]`).click();
  return panel;
}

/** The Judge ends the combat from the tracker, so its turn markers go before the scene's tokens are swept. */
async function endCombat(judge, panel, combat) {
  await panel.getByRole("button", { name: await coreLabel(judge, "COMBAT.End"), exact: true }).click();
  await judge.locator('button[data-action="yes"]').click();
  await stored(judge, combat.uuid, "round").toBe(null);
  await expect(judge.getByRole("dialog")).toHaveCount(0);
}

/** The world's initiative persistence resets or rerolls, so a new round clears the initiatives; blocked where it keeps them. */
async function clearsInitiative(judge) {
  try {
    await storedSetting(judge, "acks", "initiativePersistence").not.toBe("keep");
  } catch {
    blocked("the world keeps initiatives from round to round");
  }
}

test("a Player's End Turn on the last combatant starts the next round, and both seats hold the same round, order, combatant up and cleared initiatives", { annotation: { type: "replaces", description: "combat-round" } }, async ({ judge, player, ledger }) => {
  await clearsInitiative(judge);
  const tag = tagOf();
  const ids = await playerIds(judge);
  const scene = await ledger.create("Scene", { name: `Round scene ${tag}`, width: 1200, height: 800, grid: { size: 100 }, ownership: { default: OBSERVER } });
  const ally = await ledger.create("Actor", { name: `Round ally ${tag}`, type: "monster" });
  const foe = await ledger.create("Actor", { name: `Round foe ${tag}`, type: "monster" });
  const hero = await ledger.create("Actor", { name: `Round hero ${tag}`, type: "character", ownership: { default: 0, [ids.player]: OWNER } });
  const tokens = [await placed(ledger, scene, ally, FRIENDLY, 0), await placed(ledger, scene, foe, HOSTILE, 1), await placed(ledger, scene, hero, FRIENDLY, 2)];
  const listed = [ally, foe, hero].map(() => tagOf().padEnd(8, "x") + tagOf().padEnd(8, "y"));
  const combat = await ledger.create("Combat", {
    active: false,
    combatants: [ally, foe, hero].map((actor, at) => ({ _id: listed[at], tokenId: tokens[at].id, sceneId: scene.id, actorId: actor.id })),
  });
  await stored(judge, combat.uuid, "scene").toBe(null);
  const rows = listed.map((id) => ({ id, uuid: `${combat.uuid}.Combatant.${id}` }));
  const heroRow = rows[2];

  // The Judge begins the combat as a Judge does: the matrix with nobody surprised, then the declaration confirmed.
  await viewScene(judge, scene.id);
  const judgePanel = await show(judge, combat);
  const playerPanel = await combatTab(player);
  await judgePanel.getByRole("button", { name: await coreLabel(judge, "COMBAT.Begin"), exact: true }).click();
  for (const name of ["friendlyGlobalMod", "hostileGlobalMod"]) await judge.locator(`input[name="${name}"]`).fill(UNSURPRISED);
  await judge.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
  await judge.locator('button[data-action="yes"]').click();
  await stored(judge, combat.uuid, "round").toBe(1);
  for (const row of rows) await stored(judge, row.uuid, "initiative").toEqual(expect.any(Number));

  // The Judge types the hero's initiative below every roll, so the hero is the last of the order on both trackers.
  const heroInitiative = judgePanel.locator(`[data-combatant-id="${heroRow.id}"]`).getByRole("textbox", { name: await coreLabel(judge, "COMBATANT.FIELDS.initiative.label") });
  await heroInitiative.fill(`=${LOWEST}`);
  await heroInitiative.press("Enter");
  await stored(judge, heroRow.uuid, "initiative").toBe(Number(LOWEST));
  await expect.poll(async () => (await order(judgePanel)).at(-1)).toBe(heroRow.id);
  await expect.poll(async () => (await order(playerPanel)).at(-1)).toBe(heroRow.id);
  await stored(player, heroRow.uuid, "initiative").toBe(Number(LOWEST));

  // While another's combatant is up the player's tracker offers no End Turn; the Judge steps the turn to the hero.
  const [endLabel, nextLabel] = [await coreLabel(player, "COMBAT.TurnEnd"), await coreLabel(judge, "COMBAT.TurnNext")];
  const endButton = (page) => page.locator("#combat").getByRole("button", { name: endLabel, exact: true });
  const heroUp = judgePanel.locator(`[data-combatant-id="${heroRow.id}"]`);
  const next = judgePanel.getByRole("button", { name: nextLabel, exact: true });
  await expect(endButton(judge)).toHaveCount(0);
  for (let steps = 0; steps < 3 && !/\bactive\b/u.test((await heroUp.getAttribute("class")) ?? ""); steps++) {
    await expect(endButton(player)).toHaveCount(0);
    await stored(player, combat.uuid, "round").toBe(1);
    await next.click();
    await expect(next).toBeEnabled();
  }
  await expect(heroUp).toHaveClass(/\bactive\b/u);
  await expect(endButton(player)).toBeVisible();
  await expect(endButton(judge)).toHaveCount(0);

  // The press: the round starts once, on both seats, with the initiatives cleared where the server holds them too.
  const cards = (page) => page.locator("#chat [data-message-id]");
  const seen = [await cards(judge).count(), await cards(player).count()];
  await endButton(player).click();
  for (const page of [judge, player]) {
    await stored(page, combat.uuid, "round").toBe(2);
    await stored(page, combat.uuid, "turn").toBe(0);
    for (const row of rows) await stored(page, row.uuid, "initiative").toBe(null);
  }
  await expect(cards(judge)).toHaveCount(seen[0] + 1);
  await expect(cards(player)).toHaveCount(seen[1] + 1);
  const roundText = (await coreLabel(judge, "COMBAT.Round")).replace("{round}", "2");
  await expect(judgePanel.getByText(roundText, { exact: true })).toBeVisible();
  await expect(playerPanel.getByText(roundText, { exact: true })).toBeVisible();
  const [judgeOrder, playerOrder] = [await order(judgePanel), await order(playerPanel)];
  expect(playerOrder, "both trackers hold the same order").toEqual(judgeOrder);
  expect([...judgeOrder].sort()).toEqual([...listed].sort());
  await endCombat(judge, judgePanel, combat);
});

/** A character and a monster with tokens on a scene the Judge views, in a combat on that scene, each of them a combatant. */
async function arranged(judge, ledger, { tokenless }) {
  const tag = tagOf();
  const scene = await ledger.create("Scene", { name: `Start scene ${tag}`, width: 1200, height: 800, grid: { size: 100 } });
  const first = await ledger.create("Actor", { name: `Start first ${tag}`, type: tokenless ? "monster" : "character" });
  const second = await ledger.create("Actor", { name: `Start second ${tag}`, type: "monster" });
  const firstToken = await placed(ledger, scene, first, FRIENDLY, 0);
  const secondToken = tokenless ? null : await placed(ledger, scene, second, HOSTILE, 1);
  await viewScene(judge, scene.id);
  const combat = await ledger.create("Combat", { scene: scene.id, active: false });
  await ledger.create("Combatant", { tokenId: firstToken.id, sceneId: scene.id, actorId: first.id }, { parent: combat.uuid });
  await ledger.create("Combatant", secondToken ? { tokenId: secondToken.id, sceneId: scene.id, actorId: second.id } : { actorId: second.id }, { parent: combat.uuid });
  return { combat, first, second, panel: await show(judge, combat) };
}

test("Begin Combat on a combat holding a combatant with no token rolls every row, shows its one notice, and opens no matrix or prompt", { annotation: { type: "replaces", description: "lib-initiative-tokenless" } }, async ({ judge, ledger }) => {
  const { combat, second, panel } = await arranged(judge, ledger, { tokenless: true });
  await panel.getByRole("button", { name: await coreLabel(judge, "COMBAT.Begin"), exact: true }).click();

  await stored(judge, combat.uuid, "round").toBe(1);
  await stored(judge, combat.uuid, "combatants").toMatchObject([{ initiative: expect.any(Number) }, { initiative: expect.any(Number) }]);
  await expect(panel.getByText((await coreLabel(judge, "COMBAT.Round")).replace("{round}", "1"), { exact: true })).toBeVisible();
  await expect(judge.getByText(label("ACKS-LIB.initiative.tokenless", { names: second.name }))).toHaveCount(1);
  await expect(judge.locator('[data-action="rollSurprise"]')).toHaveCount(0);
  await expect(judge.locator('button[data-action="no"]')).toHaveCount(0);
  await endCombat(judge, panel, combat);
});

test("a declaration cancelled at Begin Combat leaves the combat unstarted and its surprise lifted", { annotation: { type: "replaces", description: "lib-combat-start" } }, async ({ judge, ledger }) => {
  await rig(judge, 0.99);
  const { combat, first, second, panel } = await arranged(judge, ledger, { tokenless: false });
  const begin = panel.getByRole("button", { name: await coreLabel(judge, "COMBAT.Begin"), exact: true });
  await begin.click();

  // The matrix's cell is pressed with both global modifiers far below the die, so both sides are surprised.
  for (const name of ["friendlyGlobalMod", "hostileGlobalMod"]) await judge.locator(`input[name="${name}"]`).fill(SURE);
  await judge.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
  await expect(judge.locator('button[data-action="no"]')).toBeVisible();
  for (const actor of [first, second]) await stored(judge, actor.uuid, "effects").toMatchObject([{ statuses: expect.arrayContaining(["surprised"]) }]);

  await judge.locator('button[data-action="no"]').click();
  await expect(judge.locator('button[data-action="no"]')).toHaveCount(0);
  await stored(judge, combat.uuid, "round").toBe(0);
  await stored(judge, combat.uuid, "flags.acks.initDone").toBe(null);
  for (const actor of [first, second]) await stored(judge, actor.uuid, "effects").toEqual([]);
  await expect(panel.getByText(await coreLabel(judge, "COMBAT.NotStarted"), { exact: true })).toBeVisible();
  await expect(begin).toBeVisible();
});
