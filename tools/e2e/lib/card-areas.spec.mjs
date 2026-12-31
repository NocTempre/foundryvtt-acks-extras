// @ts-check
/**
 * The area of a throw that acts once, on its scene as a Region while its card is
 * open: the bodies Foundry counts in it are the ones the card asks, every seat
 * sees it, and it goes once nothing is owed. Two at once stay apart, a hidden
 * thrower's is the Judge's alone, and a deleted card or a switch leaves none.
 */
import { test, expect, cardAreas, label, live, play } from "../fixtures.mjs";

live(import.meta.url);

const { FRIENDLY, LEFT, OWNER, PRESS, aboard, beast, blocked, chat, faces, field, openSheet, opens, person, printed, put, rollRow, sidebarTab, switched, tab, tagOf, target, throwIt, visit, weapon } = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: the area of a burst, a splash or an engine's shot" } };
const CLEAR = '[data-action="itemRun.clearArea"]';
/** An area stays some seconds after its last row. */
const GONE = { timeout: 20_000 };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */

/** @type {(ledger: Ledger, actor: Made) => Promise<Made>} */
const flask = (ledger, actor) => weapon(ledger, actor, "Military oil", "1d8", { melee: false, missile: true, quantity: 9, range: { short: 10, medium: 20, long: 30 } });
/** @type {(judge: Page, thrower: Made, oil: Made, at: string) => Promise<import("../play.mjs").Locator>} Hit a token with the flask: its splash's card. */
const hits = async (judge, thrower, oil, at) => {
  const cards = chat(judge, label("ACKS-EQUIPMENT.splash.title", { source: oil.name }));
  const had = await cards.count();
  await target(judge, at);
  await throwIt(judge, await opens(await rollRow(judge, thrower.uuid, `wpn:${oil.id}:atk:missile`)), [[19, 20], [1, 8]]);
  await expect(cards).toHaveCount(had + 1);
  return cards.last();
};
/** @type {(judge: Page) => Promise<void>} */
const needsSplash = async (judge) => {
  if (await printed(judge, "equipment", "splashThrow") === null) blocked("needs import: the Revised Rulebook's splashThrow");
};

test("a player's engine shot is drawn as it falls, holds whom its card asks, and goes once they saved", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ballista = await ledger.create("Actor", {
    name: `Reed ballista ${tag}`, type: "acks-extras.vehicle", ownership: { default: OWNER },
    system: { kind: "engine", ac: 1, shp: { value: 5, max: 5 }, engine: { type: "heavyBallista", weightStone: 40, damage: "3d1", damageType: "piercing", areaFt: 30, areaWideFt: 5, areaShape: "line", rangeMinFt: 5, rangeMaxFt: 90, wood: 1, stone: 0.5, hands: 1, artillerist: true, steps: [{ crew: 1, shots: 1, rounds: 3 }] } },
  });
  const gunner = await person(ledger, `Reed gunner ${tag}`);
  const [mark, behind, aside] = [await beast(ledger, `Moss mark ${tag}`), await beast(ledger, `Moss behind ${tag}`), await beast(ledger, `Moss aside ${tag}`)];
  await aboard(judge, gunner, ballista, "crew");
  const ground = await field(judge, ledger, `Reed range ${tag}`, [
    { actor: ballista, column: 2, side: FRIENDLY }, { actor: mark, column: 5, faces: LEFT }, { actor: behind, column: 7, faces: LEFT }, { actor: aside, column: 7, row: 7, faces: LEFT },
  ]);
  await visit(player, ground.scene.id);
  await sidebarTab(player, "chat");
  const seat = await openSheet(player, ballista.uuid);
  await tab(seat, "engine");
  await target(player, ground.tokens[1]?.id ?? "");
  await faces(player, [[19, 20]]);
  await seat.locator('[data-action="shootEngine"]').click();

  const title = label("ACKS-EQUIPMENT.engineShot.areaTitle", { engine: ballista.name });
  const card = chat(judge, title).last();
  await expect(card).toContainText(behind.name);
  await expect(card).not.toContainText(aside.name);
  const drawn = [{ seen: true, holds: [behind.name, mark.name] }];
  await expect.poll(() => cardAreas(judge)).toEqual(drawn);
  await expect.poll(() => cardAreas(player)).toEqual(drawn);
  await expect(card.locator(CLEAR)).toBeVisible();
  await expect(chat(player, title).last().locator(CLEAR)).toHaveCount(0);

  await faces(judge, [[2, 20]]);
  await card.locator(PRESS.roll).first().click();
  await expect.poll(() => cardAreas(judge), GONE).toEqual([]);
  await expect(card.locator(CLEAR)).toHaveCount(0);
});

test("two splashes stand at once, each until its own card is done with, taken off or deleted @corpus", NEW, async ({ judge, ledger }) => {
  await needsSplash(judge);
  const tag = tagOf();
  const thrower = await person(ledger, `Reed oiler ${tag}`);
  const [mark, beside] = [await beast(ledger, `Moss mark ${tag}`), await beast(ledger, `Moss beside ${tag}`)];
  const oil = await flask(ledger, thrower);
  const { tokens } = await field(judge, ledger, `Reed lane ${tag}`, [{ actor: thrower, column: 3, side: FRIENDLY }, { actor: mark, column: 6, faces: LEFT }, { actor: beside, column: 7, faces: LEFT }]);
  const [, first = { id: "" }, second = { id: "" }] = tokens;
  const area = { seen: true, holds: [beside.name, mark.name] };

  const one = await hits(judge, thrower, oil, first.id);
  await expect.poll(() => cardAreas(judge)).toEqual([area]);
  const kept = await one.getAttribute("data-message-id");
  await hits(judge, thrower, oil, second.id);
  await expect.poll(() => cardAreas(judge)).toEqual([area, area]);

  const older = judge.locator(`#chat [data-message-id="${kept}"]`);
  await older.locator(CLEAR).click();
  await expect.poll(() => cardAreas(judge)).toEqual([area]);
  await expect(older.locator(CLEAR)).toHaveCount(0);
  await expect(older.locator(PRESS.roll).first()).toBeEnabled();

  const newer = chat(judge, label("ACKS-EQUIPMENT.splash.title", { source: oil.name })).last();
  await newer.hover();
  await newer.locator('[data-action="deleteMessage"]').click();
  await expect.poll(() => cardAreas(judge)).toEqual([]);
});

test("a hidden thrower's splash is drawn for the Judge alone, and with the switch off for nobody @corpus", NEW, async ({ judge, player, ledger }) => {
  await needsSplash(judge);
  const tag = tagOf();
  const thrower = await person(ledger, `Reed lurker ${tag}`);
  const [mark, beside] = [await beast(ledger, `Moss mark ${tag}`), await beast(ledger, `Moss beside ${tag}`)];
  const oil = await flask(ledger, thrower);
  const { scene, tokens } = await field(judge, ledger, `Reed ditch ${tag}`, [{ actor: thrower, column: 3, side: FRIENDLY }, { actor: mark, column: 6, faces: LEFT }, { actor: beside, column: 7, faces: LEFT }]);
  await visit(player, scene.id);
  const [lurker, at] = tokens;
  if (!lurker || !at) throw new Error("the scene holds no thrower or no target");
  await put(judge, lurker.uuid, { hidden: true });
  const holds = [beside.name, mark.name];
  await switched(judge, "automateShownAreas", async (isOn) => {
    const card = await hits(judge, thrower, oil, at.id);
    await expect(card).toContainText(beside.name);
    await expect.poll(() => cardAreas(judge)).toEqual(isOn ? [{ seen: true, holds }] : []);
    await expect.poll(() => cardAreas(player)).toEqual(isOn ? [{ seen: false, holds }] : []);
  });
});
