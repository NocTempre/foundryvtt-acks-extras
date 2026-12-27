// @ts-check
/**
 * A way between two maps as the importer draws it. One that asks first lets a party be dragged past it, and the party
 * stays on its map; one that does not ask takes whoever is dragged onto it. The maps are the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ judge: Page, ledger: import("../play.mjs").Ledger }} Seats */
/** @typedef {{ live: (url: string) => void, tagOf: () => string, viewScene: (page: Page, id: string) => Promise<void>, tokenPoint: (page: Page, id: string) => Promise<{ x: number, y: number }>, sceneScale: (page: Page) => Promise<number>, shut: (win: import("@playwright/test").Locator) => Promise<void>, quiet: (page: Page) => Promise<unknown>, removeDoc: (page: Page, uuid: string) => Promise<void>, wayBetween: (page: Page, way: { from: string, to: string, asks: boolean }) => Promise<void>, standsOn: (page: Page, party: string) => Promise<{ scene: string, x: number }[]> }} Helpers */
const { expect, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, viewScene, tokenPoint, sceneScale, shut, quiet, removeDoc, wayBetween, standsOn } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: the playthroughs set the party down beside a way and never drag it past one" } };
const START = 700;

test("a party dragged past a way that asks stays on its map, and a way that does not ask takes it", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const wren = await play.person(ledger, `Wren ${tag}`);
  const { sheet, ...party } = await play.party(judge, ledger, `Reed walkers ${tag}`, [wren]);
  await shut(sheet);
  for (const asks of [true, false]) {
    const map = (/** @type {string} */ name) => ledger.create("Scene", { name: `${name} ${tag}`, width: 2400, height: 1600, padding: 0, grid: { type: 1, size: 100, distance: 5, units: "ft" }, tokenVision: false });
    const [here, there] = [await map("Reed cellar"), await map("Reed loft")];
    await wayBetween(judge, { from: here.id, to: there.id, asks });
    await viewScene(judge, here.id);
    const token = await ledger.create("Token", { name: party.name, actorId: party.id, actorLink: true, x: START, y: 850 }, { parent: here.uuid });
    const at = await tokenPoint(judge, token.id);
    await judge.mouse.down();
    // The same drag past both: only the asking differs.
    await judge.mouse.move(at.x + 800 * await sceneScale(judge), at.y, { steps: 20 });
    await judge.mouse.up();
    if (asks) {
      await expect.poll(async () => (await standsOn(judge, party.id)).map(({ x }) => x > START), { message: "the party is under way" }).toEqual([true]);
      await quiet(judge);
      // Asked, they say no.
      const no = judge.locator('dialog[open] button[data-action="no"]');
      if (await no.count()) await no.click();
      await quiet(judge);
      expect((await standsOn(judge, party.id)).map(({ scene }) => scene), "still on its own map").toEqual([here.id]);
      await removeDoc(judge, token.uuid);
    } else {
      await expect.poll(async () => (await standsOn(judge, party.id)).map(({ scene }) => scene), { message: "taken to the other map" }).toEqual([there.id]);
    }
  }
});
