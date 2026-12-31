// @ts-check
/**
 * A token the module sets on a spot stands there, whatever walls lie between;
 * and a creature summoned onto the square of a party that fights is on top of
 * the party's hidden token, where a hand can take it.
 */
import * as fixtures from "../fixtures.mjs";

const { advanceToHour, dragToken, expect, fighterOn, joinFight, play, shut, tokensOn } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Pick<import("../play.mjs").Seats, "judge" | "ledger">, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, travelMode } = /** @type {{ live: (url: string) => void, travelMode: (sheet: import("@playwright/test").Locator, mode: string) => Promise<void> }} */ (/** @type {unknown} */ (fixtures));
const { indexRows, openSheet, opens, party, person, pickFrom, setRulesTable, stored, tab, tagOf, tokenPoint, viewScene, withSettings, worked } = play;
const { recorded } = fixtures.casts;

live(import.meta.url);

const LIT = { environment: { darknessLevel: 0, darknessLock: true }, tokenVision: false };

test("a party that goes to a place behind a wall stands at the place", { annotation: { type: "replaces", description: "hand check: Go to a point of interest with a wall between" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const group = await party(judge, ledger, `Reed callers ${tag}`, [await person(ledger, `Reed caller ${tag}`)]);
  const scene = await ledger.create("Scene", { name: `Reed town ${tag}`, width: 2000, height: 1000, padding: 0, grid: { size: 100, distance: 5, units: "ft" }, ...LIT });
  const quarter = await ledger.create("Region", { name: `Reed quarter ${tag}`, shapes: [{ type: "rectangle", x: 0, y: 0, width: 2000, height: 1000, rotation: 0, hole: false }] }, { parent: scene.uuid });
  await ledger.create("RegionBehavior", { name: `Reed district ${tag}`, type: "acks-extras.district" }, { parent: quarter.uuid });
  await ledger.create("Wall", { c: [800, 0, 800, 1000] }, { parent: scene.uuid });
  const inn = await ledger.create("Actor", { name: `Reed inn ${tag}`, type: "acks-extras.location" });
  const pin = await ledger.create("Token", { name: inn.name, actorId: inn.id, x: 1200, y: 300 }, { parent: scene.uuid });
  const token = await ledger.create("Token", { name: group.name, actorId: group.id, x: 300, y: 300 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  // A walk that costs nothing, whatever the world has imported.
  const was = await setRulesTable(judge, "cityTravel", "districtTravel", { same: { meandering: 0 } });
  try {
    const sheet = await openSheet(judge, group.uuid);
    await travelMode(sheet, "settlement");
    const asked = await opens(sheet.locator('[data-action="settlementTravelTo"]:visible').first());
    await pickFrom(asked.locator('select[name="tokenId"]'), pin.id);
    await asked.locator('button[data-action="ok"]').click();
    await stored(judge, token.uuid, "x").toBe(1200);
    await stored(judge, token.uuid, "y").toBe(300);
  } finally {
    await setRulesTable(judge, "cityTravel", "districtTravel", was);
  }
});

test("a lost party that finds its landmark stands where it really was, with walls all round it", { annotation: { type: "replaces", description: "hand check: They find the landmark, with walls between" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const group = await party(judge, ledger, `Reed strays ${tag}`, [await person(ledger, `Reed stray ${tag}`)]);
  await shut(group.sheet);
  const scene = await ledger.create("Scene", { name: `Reed fields ${tag}`, width: 3000, height: 3000, grid: { type: 2, size: 100, distance: 6, units: "mi" }, ...LIT });
  await viewScene(judge, scene.id);
  const token = await ledger.create("Token", { name: group.name, actorId: group.id, x: 1400, y: 1400 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, group.uuid);
  await travelMode(sheet, "journey");
  await shut(sheet);
  // A march after dark asks whether the day is done, whatever hour the tests before left.
  await advanceToHour(judge, 9);
  // A party strays from a hex it has walked to; the table is asked nothing about the walk, and nobody meets it.
  await withSettings(judge, { automateTableTime: false, travelEncounters: false }, async () => {
    const at = await tokenPoint(judge, token.id);
    await judge.mouse.down();
    await judge.mouse.move(at.x + 60, at.y, { steps: 15 });
    await judge.mouse.up();
    await stored(judge, token.uuid, "x").toBeGreaterThan(1400);
  });
  const astray = await openSheet(judge, group.uuid);
  await tab(astray, "astray");
  const asked = await opens(astray.locator('[data-action="lostBegin"]'));
  await asked.locator('button[data-action="chosen"]').click();
  const marker = async () => (await tokensOn(judge, scene.uuid)).find(({ uuid }) => uuid !== token.uuid);
  await expect.poll(marker, { message: "the hidden marker of where they really are" }).toBeTruthy();
  const { x = 0, y = 0 } = await marker() ?? {};
  const [left, top] = [Number(await worked(judge, token.uuid, "_source.x")), Number(await worked(judge, token.uuid, "_source.y"))];
  expect(Math.hypot(left - x, top - y), "they stray a hex away").toBeGreaterThan(50);
  const [west, east, north, south] = [left - 5, left + 105, top - 5, top + 120];
  for (const c of [[west, north, east, north], [east, north, east, south], [east, south, west, south], [west, south, west, north]]) await ledger.create("Wall", { c }, { parent: scene.uuid });

  const found = await opens(astray.locator('[data-action="lostReanchor"]'));
  await expect(found.locator('input[name="moveToTruth"]')).toBeChecked();
  await found.locator('button[data-action="yes"]').click();
  await expect.poll(marker, { message: "the marker is gone" }).toBeUndefined();
  // Both are a hex in size, and stand on the same middle within a pixel's rounding.
  await expect.poll(async () => Math.hypot(Number(await worked(judge, token.uuid, "_source.x")) - x, Number(await worked(judge, token.uuid, "_source.y")) - y), { message: "how far from its true place the party stands" }).toBeLessThanOrEqual(2);
});

test("a creature summoned onto the square of a party that fights can be taken up by hand", { annotation: { type: "replaces", description: "hand check: Summon onto the party's own square in a fight" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const caller = await person(ledger, `Reed summoner ${tag}`, { spells: { enabled: true } });
  const heron = await ledger.create("Actor", { name: `Reed heron ${tag}`, type: "monster" });
  const spell = await ledger.create("Item", recorded({ name: `Call the heron ${tag}`, type: "spell", system: { lvl: 1 } }, { spell: { lists: [], effects: [{ type: "summon", ref: heron.uuid, amount: 1 }] } }), { parent: caller.uuid });
  const group = await party(judge, ledger, `Reed company ${tag}`, [caller]);
  await shut(group.sheet);
  const scene = await ledger.create("Scene", { name: `Reed bank ${tag}`, width: 2000, height: 1000, padding: 0, grid: { size: 100, distance: 5, units: "ft" }, ...LIT });
  // Put on the map after others, as a dropped token is.
  const token = await ledger.create("Token", { name: group.name, actorId: group.id, x: 600, y: 400, sort: 5 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  expect(await joinFight(judge, token.id)).toBe(true);
  await stored(judge, token.uuid, "hidden").toBe(true);
  const { fight, body } = await fighterOn(judge, scene.id, caller.id);
  ledger.track(fight, "Combat");
  await dragToken(judge, body, { x: 900, y: 400 });
  await stored(judge, `${scene.uuid}.Token.${body}`, "x").toBe(900);

  const known = new Set((await indexRows(judge, "monster")).map(({ uuid }) => uuid));
  const sheet = await openSheet(judge, caller.uuid);
  await tab(sheet, "magic");
  const cast = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`).first(), "right");
  const level = cast.locator('input[name="casterLevel"]');
  if (await level.count() > 0) await level.fill("3");
  await cast.locator('input[name="summonCount"]').fill("1");
  await cast.locator('[data-action="cast"]').click();
  await expect(cast).toHaveCount(0);
  await shut(sheet);
  const summoned = async () => (await tokensOn(judge, scene.uuid)).find(({ uuid }) => ![token.id, body].includes(uuid.split(".").at(-1) ?? ""));
  // The spell asks for its place with a click on the map, and hears none before it has asked.
  await expect(async () => {
    if (!await summoned()) {
      const at = await tokenPoint(judge, token.id);
      await judge.mouse.click(at.x, at.y);
    }
    await expect.poll(summoned, { timeout: 4000 }).toBeTruthy();
  }).toPass({ timeout: 40_000 });
  for (const { uuid } of await indexRows(judge, "monster")) if (!known.has(uuid)) ledger.track(uuid, "Actor");
  const made = await summoned();
  expect(made).toMatchObject({ x: 600, y: 400 });

  await dragToken(judge, made?.uuid.split(".").at(-1) ?? "", { x: 600, y: 700 });
  await stored(judge, made?.uuid ?? "", "y").toBe(700);
  // The party gathers before its map is taken away.
  expect(await joinFight(judge, token.id)).toBe(true);
  await stored(judge, token.uuid, "hidden").toBe(false);
});
