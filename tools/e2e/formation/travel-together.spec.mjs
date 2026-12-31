// @ts-check
/**
 * A party token drawn across a wilderness map asks the table before it moves: it stays where it is until everybody agrees,
 * goes hex by hex with the world's clock written once a hex, and a player's Stop leaves it in the hex it last entered.
 * Walked from both seats, on the imported expedition speeds.
 */
import { test, expect, advanceToHour, dragToken, live, play, stored, travelMode, viewScene } from "../fixtures.mjs";

live(import.meta.url);

const { party, person, tagOf, withSettings, worldTime } = play;
const NEW = { annotation: { type: "replaces", description: "none: traveling together is new" } };

test("a drawn way waits for the table, goes hex by hex, and stops where a player says @corpus", NEW, async ({ judge, player, ledger }) => {
  test.setTimeout(180_000);
  const tag = tagOf();
  const walker = await person(ledger, `Reed walker ${tag}`);
  const made = await party(judge, ledger, `Reed road ${tag}`, [walker]);
  const scene = await ledger.create("Scene", { name: `Reed country ${tag}`, width: 3000, height: 3000, grid: { type: 2, size: 100, distance: 6, units: "mi" }, tokenVision: false, ownership: { default: 2 } });
  await viewScene(judge, scene.id);
  const token = await ledger.create("Token", { name: `Reed road ${tag}`, actorId: made.id, x: 1400, y: 1400 }, { parent: scene.uuid });
  await travelMode(made.sheet, "journey");
  await play.shut(made.sheet);
  await advanceToHour(judge, 8);
  const now = () => worldTime(judge);
  const began = await now();
  const [asked, mine] = [judge, player].map((page) => page.locator("#acks-extras-table-count"));
  if (!asked || !mine) throw new Error("two seats");

  // No encounter may stop the way, since the test counts its hexes.
  await withSettings(judge, { travelEncounters: false }, async () => {
    await dragToken(judge, token.id, { x: 1700, y: 1400 });
    await mine.locator('[data-action="yes"]').waitFor();
    await stored(judge, token.uuid, "x").toBe(1400);
    expect(await now()).toBe(began);
    await mine.locator('[data-action="yes"]').click();
    // The last answer starts the way by itself: nobody presses Start.
    await asked.locator('[data-action="stop"]').waitFor();
    await stored(judge, token.uuid, "x").toBeGreaterThan(1400);
    await mine.locator('[data-action="stop"]').click();
    await expect(mine.locator('[data-action="end"]')).toBeDisabled();
    const stood = await now();
    expect(stood).toBeGreaterThan(began);
    await stored(judge, token.uuid, "x").toBeLessThan(1700);
    await asked.locator('[data-action="more"]').click();
    // The player has not answered this one, so the Judge starts it.
    await asked.locator('[data-action="start"]').click();
    await stored(judge, token.uuid, "x").toBe(1700);
    await expect(mine).toHaveCount(0);
    expect(await now()).toBeGreaterThan(stood);
  });
});
