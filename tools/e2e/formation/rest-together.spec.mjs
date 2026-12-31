// @ts-check
/**
 * End day asks the table: a player who holds back holds the clock, the hours run once everybody agrees, a player's
 * Stop leaves the clock at the last whole hour, and going on to dawn closes the day. A Judge's reload while the hours run
 * neither ends them nor passes any. Walked from both seats.
 */
import { test, expect, advanceToHour, live, play, storedSetting, tab, tagOf, travelMode } from "../fixtures.mjs";

live(import.meta.url);

const { party, person, rejoin, worked, worldTime } = play;
const NEW = { annotation: { type: "replaces", description: "none: resting together is new" } };

test("the table agrees, the hours run on both seats, a player stops them, and the rest goes on to dawn", NEW, async ({ judge, player, ledger }) => {
  test.setTimeout(180_000);
  const tag = tagOf();
  const sleeper = await person(ledger, `Reed sleeper ${tag}`);
  const made = await party(judge, ledger, `Reed camp ${tag}`, [sleeper]);
  await travelMode(made.sheet, "together");
  await advanceToHour(judge, 22);
  const now = () => worldTime(judge);
  const began = await now();
  const id = String(await worked(judge, made.uuid, "flags.acks-extras.formationId"));
  const days = (/** @type {number} */ dayCount) => storedSetting(judge, "acks-extras", "formations").toMatchObject({ [id]: { travel: { dayCount } } });
  const [asked, mine] = [judge, player].map((page) => page.locator("#acks-extras-table-count"));
  if (!asked || !mine) throw new Error("two seats");

  await tab(made.sheet, "mode");
  await made.sheet.locator('[data-action="travelEndDay"]:visible').first().click();
  for (const locked of ['[name="hours"]', '[data-action="start"]']) await expect(mine.locator(locked)).toBeDisabled();
  await mine.locator('[data-action="no"]').click();
  await expect(asked.locator('[data-zone="no"] [data-says]')).toHaveCount(1);
  await expect(mine.locator('[aria-pressed="true"]'), "the answer given is the one filled").toHaveAttribute("data-action", "no");
  expect(await now()).toBe(began);
  await mine.locator('[data-action="yes"]').click();
  await expect(asked.locator('[data-action="stop"]')).toBeVisible();
  await expect(mine.locator('[data-hour="passed"]')).toHaveCount(2, { timeout: 15_000 });
  expect(await now(), "no hour is written while they run").toBe(began);
  await mine.locator('[data-action="stop"]').click();
  await expect.poll(now).toBe(began + 2 * 3600);
  await expect(mine.locator('[data-action="end"]')).toBeDisabled();
  await days(0);

  await mine.locator('[data-action="more"]').click();
  // The Judge has not answered the player's question, so it starts at the Judge's press alone.
  await asked.locator('[data-action="start"]').click();
  await expect(asked).toHaveCount(0, { timeout: 60_000 });
  await expect(mine).toHaveCount(0);
  await days(1);
});

test("the Judge reloads while the hours run, and they go on from where they were", { annotation: { type: "replaces", description: "none: the reload was tried by hand" } }, async ({ judge, player, ledger }) => {
  test.setTimeout(180_000);
  const tag = tagOf();
  const sleeper = await person(ledger, `Reed sleeper ${tag}`);
  const made = await party(judge, ledger, `Reed camp ${tag}`, [sleeper]);
  await travelMode(made.sheet, "together");
  await advanceToHour(judge, 22);
  const began = await worldTime(judge);
  const [asked, mine] = [judge, player].map((page) => page.locator("#acks-extras-table-count"));
  if (!asked || !mine) throw new Error("two seats");
  await tab(made.sheet, "mode");
  await made.sheet.locator('[data-action="travelEndDay"]:visible').first().click();
  await asked.locator('[data-action="start"]').click();
  await expect(mine.locator('[data-hour="passed"]')).toHaveCount(2, { timeout: 15_000 });
  await rejoin(judge);
  await expect(asked.locator('[data-hour="left"]').first()).toBeVisible();
  const id = String(await worked(judge, made.uuid, "flags.acks-extras.formationId"));
  await expect(asked).toHaveCount(0, { timeout: 60_000 });
  await expect(mine).toHaveCount(0);
  await expect.poll(() => worldTime(judge)).toBe(began + 8 * 3600);
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [id]: { travel: { dayCount: 1 } } });
});
