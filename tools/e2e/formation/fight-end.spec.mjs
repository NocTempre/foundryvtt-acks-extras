// @ts-check
/**
 * Where a party stands once its fight is over: beside the member who fought,
 * with a wall between that member and where the party stood.
 */
import * as fixtures from "../fixtures.mjs";

const { dragToken, expect, fighterOn, joinFight, play, shut } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Pick<import("../play.mjs").Seats, "judge" | "ledger">, object> }} */ (/** @type {unknown} */ (fixtures));
const { live } = /** @type {{ live: (url: string) => void }} */ (/** @type {unknown} */ (fixtures));
const { party, person, stored, tagOf, viewScene } = play;

live(import.meta.url);

const START = { x: 300, y: 300 };
/** Round the foot of the wall, corner by corner, to a spot straight across from the start. */
const WAY = [{ x: 600, y: 800 }, { x: 1200, y: 800 }, { x: 1200, y: 300 }];

test("a party whose member ends the fight behind a wall gathers beside that member, not at the wall", { annotation: { type: "replaces", description: "hand check: a fight that ends far from the party" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed walker ${tag}`);
  const group = await party(judge, ledger, `Reed walkers ${tag}`, [hero]);
  const scene = await ledger.create("Scene", { name: `Reed hall ${tag}`, width: 2000, height: 1000, grid: { size: 100, distance: 5, units: "ft" }, environment: { darknessLevel: 0, darknessLock: true }, tokenVision: false });
  await ledger.create("Wall", { c: [800, 0, 800, 600] }, { parent: scene.uuid });
  const token = await ledger.create("Token", { name: group.name, actorId: group.id, ...START }, { parent: scene.uuid });
  // The party's sheet, open since its member joined, lies over the token.
  await shut(group.sheet);
  await viewScene(judge, scene.id);

  expect(await joinFight(judge, token.id)).toBe(true);
  await stored(judge, token.uuid, "hidden").toBe(true);
  const { fight, body } = await fighterOn(judge, scene.id, hero.id);
  ledger.track(fight, "Combat");

  for (const to of WAY) {
    await dragToken(judge, body, to);
    await stored(judge, `${scene.uuid}.Token.${body}`, "x").toBe(to.x);
    await stored(judge, `${scene.uuid}.Token.${body}`, "y").toBe(to.y);
  }

  // The party token's own button again takes the party out of the fight.
  expect(await joinFight(judge, token.id)).toBe(true);
  await stored(judge, token.uuid, "hidden").toBe(false);
  await stored(judge, token.uuid, "x").toBe(1200);
  await stored(judge, token.uuid, "y").toBe(300);
});
