// @ts-check
/**
 * What the mark "In their lair" has to stand up to, from the cases of someone who read
 * the pages and never the code: whose lair it is, by who speaks; both at home and
 * neither; the tone with no such row; a hand's change; two stacks of one creature and a
 * group inside another; one token of many; two places and a place left; the switch; the
 * players' seat; and the throw for a lair on a journey. Every document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {import("../play.mjs").Seats} Seats */
/**
 * @typedef {object} Helpers
 * @property {(page: Page) => Promise<string[]>} actorIds
 * @property {(page: Page, uuid: string) => Promise<{ uuid: string, actor: string }[]>} tokensOn
 * @property {(uuid: string) => object} mapOfPlace
 */
const { expect, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { actorIds, mapOfPlace, tokensOn } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));
const { label, openSheet, shut, stored, tab, tagOf, tokenPoint, viewScene } = play;

fixtures.live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [GROUP, PLACE] = ["acks-extras.group", "acks-extras.location"];
/** The lair row's two answers, and that neither is at home. */
const [SPEAKER, TARGET, NEITHER] = [label("ACKS-INFLUENCE.opt.lairChar"), label("ACKS-INFLUENCE.opt.lairTarget"), ""];
const DIPLOMACY = label("ACKS-INFLUENCE.tone.diplomacy");
const row = (/** @type {Locator} */ win) => win.locator('select[name="mod.lair"]');
const at = (/** @type {Made} */ { uuid, name }, lair = false) => ({ uuid, name, lair });

/** See the lair row of an open Influence window read as `want`. */
async function reads(/** @type {Locator} */ win, /** @type {string} */ want, why = "") {
  const chosen = row(win).locator("option:checked");
  if (want) await expect(chosen, why).toContainText(want);
  else await expect(chosen, why).not.toContainText(new RegExp([SPEAKER, TARGET].map((one) => RegExp.escape(one)).join("|"), "u"));
}

/** What one actor's Influence on another says of the lair; its window is shut again. */
async function says(/** @type {Page} */ page, /** @type {Made} */ from, /** @type {Made} */ to, /** @type {string} */ want, why = "") {
  const win = await play.influence(page, from, to);
  await win.locator('select[name="tone"]').selectOption({ label: DIPLOMACY });
  if (await row(win).locator("option").count() < 3) play.blocked("needs import: the Judges Journal's reaction modifiers (JJ 85, JJ 86)");
  await reads(win, want, why);
  await shut(win);
}

/** A creature with a life of its own, so that a place's list names it and no other. */
const single = (/** @type {Ledger} */ ledger, /** @type {string} */ name) => ledger.create("Actor", { name, type: "monster", prototypeToken: { actorLink: true } });
const home = (/** @type {Ledger} */ ledger, /** @type {string} */ name, /** @type {object[]} */ roster) => ledger.create("Actor", { name, type: PLACE, system: { roster } });

/** The lair press on a token's controls, the token taken and right clicked as at the table. */
async function hudMark(/** @type {Page} */ page, /** @type {string} */ tokenUuid) {
  const spot = await tokenPoint(page, tokenUuid.split(".").at(-1) ?? "");
  await page.keyboard.press("Escape");
  await page.mouse.click(spot.x, spot.y);
  await page.mouse.click(spot.x, spot.y, { button: "right" });
  return page.locator("#token-hud").getByRole("button", { name: label("ACKS-LIB.inLair.label") });
}

test("the row is the side's that is at home, whoever speaks: both or neither fill none, and Seduction has none @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ada, hag] = [await play.person(ledger, `Ada ${tag}`), await single(ledger, `Fen hag ${tag}`)];
  await says(judge, ada, hag, NEITHER, "neither at home");
  const hut = await home(ledger, `Fen hut ${tag}`, [at(hag, true)]);
  await says(judge, ada, hag, TARGET, "the target at home");
  await says(judge, hag, ada, SPEAKER, "the same two, the other speaking");
  await home(ledger, `Reed tower ${tag}`, [at(ada, true)]);
  await says(judge, ada, hag, NEITHER, "both at home");
  await play.put(judge, hut.uuid, { "system.roster": [at(hag)] });
  await says(judge, ada, hag, SPEAKER, "the speaker at home");

  const win = await play.influence(judge, ada, hag);
  await win.locator('select[name="tone"]').selectOption({ label: label("ACKS-INFLUENCE.tone.intimidation") });
  await reads(win, SPEAKER, "Intimidation");
  await win.locator('select[name="tone"]').selectOption({ label: label("ACKS-INFLUENCE.tone.seduction") });
  await expect(row(win)).toHaveCount(0);
});

test("a hand's change of the row outlives a redraw, Reset reads the mark again, and with the switch off nothing is filled @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ada, hag] = [await play.person(ledger, `Ada ${tag}`), await single(ledger, `Fen hag ${tag}`)];
  const hut = await home(ledger, `Fen hut ${tag}`, [at(hag, true)]);
  await says(judge, ada, hag, TARGET);
  const win = await play.influence(judge, ada, hag);
  await win.locator('select[name="tone"]').selectOption({ label: DIPLOMACY });
  await row(win).selectOption({ index: 0 });
  await play.put(judge, hag.uuid, { "system.hp.value": 1 });
  const other = win.locator('input[type="checkbox"][name^="mod."]').first();
  await other.click();
  await expect(other).toBeChecked();
  await reads(win, NEITHER, "after a redraw");
  await win.locator('[data-action="resetDefaults"]').click();
  await reads(win, TARGET, "after Reset");
  await shut(win);
  await play.switched(judge, "automateLairReaction", (on) => says(judge, ada, hag, on ? TARGET : NEITHER, `the switch ${on ? "on" : "off"}`));
  await stored(judge, hut.uuid, "system.roster.0.lair").toBe(true);
});

test("each stack of one creature keeps its own mark on the map and back, and a group is at home where one inside it is @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ada, folk] = [await play.person(ledger, `Ada ${tag}`), await play.beast(ledger, `Reed folk ${tag}`)];
  const stack = (/** @type {string} */ key, /** @type {boolean} */ lair) => ({ key, lair, template: { uuid: folk.uuid, type: "monster", label: folk.name, snapshot: { name: folk.name, type: "monster" } }, size: { current: 2, initial: 2 } });
  const band = await ledger.create("Actor", { name: `Reed band ${tag}`, type: GROUP, system: { stacks: [stack("athome0000000001", true), stack("abroad0000000001", false)] } });
  const scene = await ledger.create("Scene", { name: `Reed bank ${tag}`, width: 1200, height: 800, grid: { size: 100 }, tokenVision: false });
  await viewScene(judge, scene.id);
  const before = await actorIds(judge);
  const sheet = await openSheet(judge, band.uuid);
  /** @type {Made[][]} */
  const out = [];
  for (const key of ["athome0000000001", "abroad0000000001"]) {
    const there = (await tokensOn(judge, scene.uuid)).map(({ uuid }) => uuid);
    await sheet.locator(`[data-stack-key="${key}"] [data-action="deploy"]`).click();
    await expect.poll(async () => (await tokensOn(judge, scene.uuid)).length).toBe(there.length + 1);
    out.push((await tokensOn(judge, scene.uuid)).filter(({ uuid }) => !there.includes(uuid)).map(({ uuid, actor }) => ({ id: uuid, uuid: actor, name: folk.name })));
  }
  for (const [which, bodies] of out.entries()) for (const body of bodies) await says(judge, ada, body, which === 0 ? TARGET : NEITHER, `a body of stack ${which + 1}`);
  await sheet.locator('[data-action="recall"]').first().click();
  await stored(judge, band.uuid, "system.stacks").toMatchObject([{ lair: true }, { lair: false }]);

  const host = await ledger.create("Actor", { name: `Reed host ${tag}`, type: GROUP });
  await says(judge, ada, host, NEITHER, "a group nothing is in");
  await play.put(judge, band.uuid, { "system.unit.parentGroupUuid": host.uuid });
  await says(judge, ada, host, TARGET, "a group with one at home inside it");
  for (const uuid of await actorIds(judge)) if (!before.includes(uuid)) await ledger.track(uuid, "Actor");
});

test("one token of many is marked alone, its place lists it so, and a player is offered no such press", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ogre = await ledger.create("Actor", { name: `Reed ogre ${tag}`, type: "monster", ownership: { default: play.OBSERVER } });
  const cave = await ledger.create("Actor", { name: `Reed cave ${tag}`, type: PLACE });
  const scene = await ledger.create("Scene", { name: `Reed cave map ${tag}`, width: 1200, height: 800, grid: { size: 100 }, tokenVision: false, ownership: { default: play.OBSERVER }, flags: mapOfPlace(cave.uuid) });
  const tokens = [];
  for (const x of [400, 700]) tokens.push(await ledger.create("Token", { name: ogre.name, actorId: ogre.id, actorLink: false, x, y: 300 }, { parent: scene.uuid }));
  await viewScene(judge, scene.id);
  const [one, two] = tokens.map(({ uuid }) => uuid);
  const mark = await hudMark(judge, one ?? "");
  await expect(mark).toHaveAttribute("aria-pressed", "false");
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await expect(await hudMark(judge, two ?? "")).toHaveAttribute("aria-pressed", "false");

  const sheet = await openSheet(judge, cave.uuid);
  await tab(sheet, "people");
  await expect(sheet.locator("tr[data-occupant-uuid]").getByText(label("ACKS-LOCATION.line.lair"), { exact: true })).toHaveCount(1);

  await play.visit(player, scene.id);
  await expect(await hudMark(player, one ?? "")).toHaveCount(0);
});

test("a person listed at two places is at home while either says so, and no longer once that place is left; a player's window reads the same @corpus", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [ada, monk] = [await play.person(ledger, `Ada ${tag}`), await ledger.create("Actor", { name: `Reed monk ${tag}`, type: "character", ownership: { default: play.OBSERVER } })];
  const abbey = await home(ledger, `Reed abbey ${tag}`, [at(monk, true)]);
  const inn = await home(ledger, `Reed inn ${tag}`, [at(monk)]);
  await says(judge, ada, monk, TARGET, "two places, one his home");
  await says(player, ada, monk, TARGET, "the player's own window");
  const sheet = await openSheet(judge, abbey.uuid);
  await tab(sheet, "people");
  await sheet.locator('[data-action="removeOccupant"]').click();
  await stored(judge, abbey.uuid, "system.roster").toEqual([]);
  await stored(judge, inn.uuid, "system.roster.0.lair").toBe(false);
  await says(judge, ada, monk, NEITHER, "his home left");
});

test("on a journey a chance of 0 is never a lair, 100 always, none is not thrown for, and the fight opened there has its number @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const ada = await play.person(ledger, `Ada ${tag}`);
  const party = await play.party(judge, ledger, `Reed party ${tag}`, [ada]);
  await play.travels(judge, ada, { mode: "journey" });
  const side = { wandering: { number: "3d1" }, lair: { number: "8d1" } };
  const encounter = { dungeon: side, wilderness: side };
  for (const { chance, count, thrown } of [{ chance: 0, count: 3, thrown: "lairOut" }, { chance: 100, count: 8, thrown: "lairIn" }, { chance: null, count: 3, thrown: "" }]) {
    const creature = await play.beast(ledger, `Newt of ${chance ?? "no"} ${tag}`, {}, { encounter: { ...encounter, lairChance: chance } });
    const table = await ledger.create("RollTable", { name: `Reeds ${chance ?? "no"} ${tag}`, formula: "1d1", replacement: true, results: [{ type: "document", documentUuid: creature.uuid, name: creature.name, range: [1, 1], weight: 1 }] });
    const board = await play.board(party.sheet.locator('[data-action="travelEncounterThrow"]').first());
    await play.fillSocket(board.locator('[data-bucket="tableChoice"]'), table.uuid);
    await play.faces(judge, []);
    const met = await play.posts(judge, creature.name, () => play.rollOnce(board));
    await expect(met).toContainText(`${count} × ${creature.name}`);
    const words = (/** @type {string} */ key) => label(`ACKS-FORMATION.met.${key}`, { total: "100", chance: String(chance) });
    if (thrown) await expect(met).toContainText(words(thrown));
    else await expect(met).not.toContainText("1d100, at most");
    const win = await play.opens(met.locator('[data-action="acks-extras-fight-open"]'));
    const uuid = `Item.${/Item-(?<id>\w+)$/u.exec(await win.getAttribute("id") ?? "")?.groups?.["id"] ?? ""}`;
    await ledger.track(uuid, "Item");
    await stored(judge, uuid, "system.foes").toMatchObject([{ uuid: creature.uuid, count }]);
    await stored(judge, uuid, "system.lair").toBe(chance === 100);
    await shut(win);
  }
});
