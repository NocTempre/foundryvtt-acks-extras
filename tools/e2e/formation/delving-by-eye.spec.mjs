// @ts-check
/**
 * Four things that were looked at by hand: an herb used without taking one from
 * its stack, the words of a Place of Power's form, and what the journey's speed
 * names for a wide marching order and for sure-footed beasts in mountains.
 */
import { test, expect, live, play, stage, tipPages, tipWords, travelMode } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, PART, beast, blocked, board, countOf, field, label, openSheet, party, person, picture, posts, printed, rollOnce, tab, tagOf, target, travels,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: delving by eye" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** A marching order as wide as the party is long. */
const ABREAST = 10;

test("an herb used with Take one unticked heals and leaves its stack as it was @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const rows = /** @type {{ herb: string, heals?: string }[]} */ ((await printed(judge, "equipment", "herbs"))?.["rows"] ?? []);
  const herb = rows.find(({ heals }) => heals)?.herb;
  if (!herb) {
    blocked("needs import: the Revised Rulebook's healing herbs (RR 143)");
    return;
  }
  const [hero, patient] = [await person(ledger, `Reed herbalist ${tag}`), await person(ledger, `Reed patient ${tag}`, { hp: { value: 3, max: 20, bhr: "1d6" } })];
  // Only a hand trained in healing can use one (RR 143).
  await ledger.create("Item", { name: "Healing", type: "ability" }, { parent: hero.uuid });
  const name = `Herb, ${herb}`;
  const stack = await ledger.create("Item", { name, type: "item", system: { quantity: 4 } }, { parent: hero.uuid });
  const { tokens } = await field(judge, ledger, `Reed sickroom ${tag}`, [{ actor: hero, column: 5, side: FRIENDLY }, { actor: patient, column: 6, side: FRIENDLY }]);
  await target(judge, tokens[1]?.id ?? "");
  const sheet = await openSheet(judge, stack.uuid);
  await tab(sheet, "rolls");
  const use = sheet.locator('[data-roll="herb:use"]').first();
  const open = await board(use);
  await open.locator('input[name="spend"]').uncheck();
  await posts(judge, patient.name, () => rollOnce(open));
  expect(await countOf(judge, hero.uuid, name)).toBe(4);
  await posts(judge, patient.name, () => use.click());
  await expect.poll(() => countOf(judge, hero.uuid, name)).toBe(3);
});

test("every field of a Place of Power has a label and a hint in words", NEW, async ({ judge, ledger }, info) => {
  const tag = tagOf();
  const scene = await ledger.create("Scene", { name: `Reed shrine ${tag}`, width: 1000, height: 1000 });
  const region = await ledger.create("Region", { name: `Reed shrine ground ${tag}`, shapes: [{ type: "rectangle", x: 100, y: 100, width: 300, height: 300, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const place = await ledger.create("RegionBehavior", { name: `Reed power ${tag}`, type: "acks-extras.powerPlace" }, { parent: region.uuid });
  const sheet = await openSheet(judge, place.uuid);
  const groups = sheet.locator(PART.formField);
  expect(await groups.count()).toBeGreaterThan(2);
  for (const group of await groups.all()) {
    for (const words of [group.locator("label").first(), group.locator(PART.hint).first()]) {
      const said = (await words.innerText()).trim();
      expect.soft(said).not.toBe("");
      expect.soft(said).not.toMatch(/^[A-Z-]+\.\w/u);
    }
  }
  await picture(info, "place-of-power", sheet);
});

test("the journey's speed names a wide order in close country, and mountains crossed on sure-footed beasts @corpus", NEW, async ({ judge, ledger }, info) => {
  const tag = tagOf();
  if (!(await printed(judge, "travel", "wideMarch")) || !(await printed(judge, "travel", "sureFoot"))) blocked("needs import: the Revised Rulebook's marching order and beasts of burden (RR 147, 273)");
  const crowd = [];
  for (let at = 0; at < ABREAST; at += 1) crowd.push(await person(ledger, `Reed marcher ${at} ${tag}`));
  /** @type {[string, Made[], string, string, boolean][]} */
  const cases = [["wide", crowd, "forest", "pace.wide", true], ["beasts", [await beast(ledger, `Mule ${tag}`)], "mountains", "terrain.sureFooted", false]];
  for (const [name, people, ground, reason, abreast] of cases) {
    await stage(name, async () => {
      const [first] = people;
      if (!first) return;
      const made = await party(judge, ledger, `Reed ${name} ${tag}`, people);
      await travelMode(made.sheet, "journey");
      await travels(judge, first, { ground, override: { ground: true } });
      if (abreast) {
        await tab(made.sheet, "order");
        const frontage = made.sheet.locator('input[name="frontage"]');
        await frontage.fill(String(ABREAST));
        await frontage.press("Tab");
      }
      await tab(made.sheet, "mode");
      const tile = made.sheet.locator(PART.stat).filter({ hasText: label("ACKS-FORMATION.strip.milesPerHour") }).first();
      const said = label(`ACKS-VEHICLES.reason.${reason}`);
      await expect.poll(() => tile.getAttribute("data-tooltip-text")).toContain(tipWords(said));
      // The page a tooltip names stands as a link under the figures instead.
      await expect(made.sheet.locator("[data-page-links] a").filter({ hasText: tipPages(said), visible: true }).first(), "the page it was read off").toBeVisible();
      await tile.hover();
      await picture(info, `journey-speed-${name}`, judge.locator("body"));
    });
  }
});
