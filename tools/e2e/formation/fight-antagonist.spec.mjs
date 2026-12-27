// @ts-check
/**
 * What a wilderness fight has to stand up to, from the cases of someone who read the
 * pages and never the code: a fight at a place takes who lairs there, with their number;
 * a fast second press pays nothing twice; a hero deleted after the roll changes nobody
 * else's share; two fights keep apart; nonsense in a field leaves the figure that stood;
 * and a player learns no more than the Judge shows. Every figure is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {import("../play.mjs").Seats} Seats */
const { expect, play, wilds } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { label, opens, openSheet, shut, stored, tab, tagOf } = play;

fixtures.live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [FIGHT, GROUP, PLACE] = ["acks-extras.fight", "acks-extras.group", "acks-extras.location"];
const XP = "system.details.xp.value";
const F = (/** @type {string} */ key, /** @type {Record<string, string>} */ data = {}) => label(`ACKS-FORMATION.fight.${key}`, data);
const press = (/** @type {Locator} */ win, /** @type {string} */ action) => win.locator(`[data-action="${action}"]:visible`).first();
const hero = (/** @type {Ledger} */ ledger, /** @type {string} */ name) => play.person(ledger, name, { details: { level: 5, xp: { value: 1000 } } });
const foe = (/** @type {string} */ id, /** @type {string} */ name, /** @type {number} */ count, /** @type {number} */ xp, shown = false) => ({ id, name, count, xp, shown });

/** A fight already set out, its window open. */
async function setOut(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string} */ name, /** @type {object} */ system) {
  const made = await ledger.create("Item", { name, type: FIGHT, ownership: { default: play.OBSERVER }, system });
  return { ...made, win: await openSheet(judge, made.uuid) };
}

/** Say on the Aftermath page that the fight was won with nobody hurt, whether or not the book's results are imported. */
async function won(/** @type {Locator} */ win) {
  await tab(win, "after");
  const board = await opens(press(win, "fightByHand"));
  const named = board.locator('select[name="outcome"]');
  if (await named.count()) await named.selectOption({ index: await named.locator("option").count() - 1 });
  else await board.locator('[name="name"]').fill("Won");
  await board.locator('[name="wounds"]').fill("0");
  await board.locator('button[data-action="once"]').click();
  await expect(press(win, "fightApply")).toBeVisible();
}

/** Open a new fight from a place's Forays page. */
async function fightAt(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {Made} */ place) {
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "forays");
  const win = await opens(press(sheet, "forayAddWilds"));
  const uuid = `Item.${/Item-(?<id>\w+)$/u.exec(await win.getAttribute("id") ?? "")?.groups?.["id"] ?? ""}`;
  await ledger.track(uuid, "Item");
  await shut(win);
  await shut(sheet);
  return uuid;
}

test("a fight at a place takes those who lair there, with their number; where none do, all who are there, a group's inner groups too", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [newt, eel] = [await play.beast(ledger, `Newt ${tag}`), await play.beast(ledger, `Eel ${tag}`)];
  const den = await ledger.create("Actor", { name: `Reed den ${tag}`, type: PLACE, system: { roster: [{ uuid: newt.uuid, name: newt.name, quantity: 7, lair: true }, { uuid: eel.uuid, name: eel.name, quantity: 3 }] } });
  const lairs = await fightAt(judge, ledger, den);
  await stored(judge, lairs, "system.foes").toMatchObject([{ uuid: newt.uuid, count: 7 }]);
  await stored(judge, lairs, "system.lair").toBe(true);

  const stack = (/** @type {string} */ key, /** @type {Made} */ { uuid, name }, /** @type {number} */ n) => ({ key, template: { uuid, type: "monster", label: name, snapshot: { name, type: "monster" } }, size: { current: n, initial: n } });
  const band = await ledger.create("Actor", { name: `Reed band ${tag}`, type: GROUP, system: { stacks: [stack("newts00000000001", newt, 9)] } });
  await ledger.create("Actor", { name: `Reed pack ${tag}`, type: GROUP, system: { unit: { parentGroupUuid: band.uuid }, stacks: [stack("eels000000000001", eel, 4)] } });
  const ford = await ledger.create("Actor", { name: `Reed ford ${tag}`, type: PLACE, system: { roster: [{ uuid: band.uuid, name: band.name }, { uuid: eel.uuid, name: eel.name, quantity: 2 }] } });
  const all = await fightAt(judge, ledger, ford);
  await stored(judge, all, "system.foes").toMatchObject([{ name: newt.name, count: 9 }, { name: eel.name, count: 4 }, { name: eel.name, count: 2 }]);
  await stored(judge, all, "system.lair").toBe(false);
});

test("Apply pressed twice pays once, a typed share stands, and one hero in two fights has both", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ada, bo] = [await hero(ledger, `Ada ${tag}`), await hero(ledger, `Bo ${tag}`)];
  const first = await setOut(judge, ledger, `First fight ${tag}`, { heroes: [ada.uuid, bo.uuid], foes: [foe("newts", "Newt", 10, 8)] });
  await won(first.win);
  await shut(first.win);
  const second = await setOut(judge, ledger, `Second fight ${tag}`, { heroes: [ada.uuid], foes: [foe("eels", "Eel", 3, 10)] });
  await won(second.win);
  await stored(judge, ada.uuid, XP).toBe(1000);

  const typed = wilds.figure(second.win, "after", "gains");
  await expect(typed).toHaveValue("30");
  await typed.fill("35");
  await press(second.win, "fightApply").dblclick();
  await stored(judge, second.uuid, "system.state").toBe("applied");
  await stored(judge, ada.uuid, XP).toBe(1035);
  await expect(second.win.getByText(F("applied"), { exact: true })).toBeVisible();
  await expect(press(second.win, "fightApply")).toHaveCount(0);
  await shut(second.win);

  const again = await openSheet(judge, first.uuid);
  await tab(again, "after");
  await press(again, "fightApply").dblclick();
  await stored(judge, ada.uuid, XP).toBe(1075);
  await stored(judge, bo.uuid, XP).toBe(1040);
  await expect(play.chat(judge, first.name).filter({ hasText: F("card.appliedTitle") })).toHaveCount(1);
});

test("a hero deleted after the roll: the open window shows at once what each of the rest is then paid", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ada, bo, cy] = [await hero(ledger, `Ada ${tag}`), await hero(ledger, `Bo ${tag}`), await hero(ledger, `Cy ${tag}`)];
  const { win, uuid } = await setOut(judge, ledger, `Fight ${tag}`, { heroes: [ada.uuid, bo.uuid, cy.uuid], foes: [foe("newts", "Newt", 6, 10)] });
  await won(win);
  await expect(wilds.figure(win, "after", "gains")).toHaveValue("20");
  await play.erase(judge, cy.uuid);
  await expect(win).not.toContainText(cy.name);
  const share = Number(await wilds.figure(win, "after", "gains").inputValue());
  await press(win, "fightApply").click();
  await stored(judge, uuid, "system.state").toBe("applied");
  for (const { uuid: one } of [ada, bo]) await stored(judge, one, XP).toBe(1000 + share);
});

test("nonsense in a field leaves the figure that stood, and a fight with nothing in it cannot be rolled", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { win, uuid } = await setOut(judge, ledger, `Fight ${tag}`, { foes: [foe("newts", "Newt", 6, 10)] });
  await tab(win, "figures");
  const count = wilds.figure(win, "figures", "count", "foes.newts");
  for (const bad of ["-5", "abc"]) {
    await count.fill(bad);
    await count.press("Tab");
    await expect(count, bad).toHaveValue("6");
  }
  await count.fill("1000000000");
  await count.press("Tab");
  await stored(judge, uuid, "system.foes.0.count").toBe(1_000_000_000);
  await tab(win, "roll");
  await expect(press(win, "fightRoll")).toBeDisabled();
  const dice = wilds.figure(win, "roll", "dice");
  const stood = await dice.inputValue();
  await dice.fill("abc");
  await dice.press("Tab");
  await expect(dice).toHaveValue(stood);
  await stored(judge, uuid, "system.dice").toBe("");
  await expect(win).not.toContainText(/NaN|Infinity|undefined/u);
  await tab(win, "after");
  await expect(win).toContainText(F("notRolled"));
  await expect(press(win, "fightApply")).toHaveCount(0);
});

test("a player sees no page of figures, a rounded number, and no word of a creature not shown, on the card neither", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [seen, unseen] = [`Reed folk ${tag}`, `Reed queen ${tag}`];
  const ada = await hero(ledger, `Ada ${tag}`);
  const { win, uuid } = await setOut(judge, ledger, F("nameWith", { met: `${seen}, ${unseen}` }), {
    heroes: [ada.uuid], foes: [foe("folk", seen, 106, 10, true), foe("queen", unseen, 1, 80)], shows: "difficulty",
    bands: [{ id: "folkband", foeId: "folk", name: seen, men: 106, whole: 120 }, { id: "queenband", foeId: "queen", name: unseen, men: 1, whole: 1 }],
  });
  const theirs = await openSheet(player, uuid);
  await expect(theirs).toContainText(seen);
  await expect(theirs).toContainText(F("about", { n: "110" }));
  await expect(theirs.locator('a[data-action="tab"][data-tab="figures"], a[data-action="tab"][data-tab="roll"], a[data-action="tab"][data-tab="after"], [data-action="fightRoll"], [data-action="fightApply"], [data-fight-field]')).toHaveCount(0);
  await expect(wilds.pageOf(theirs, "forces")).not.toContainText(unseen);

  await play.sidebarTab(player, "chat");
  await won(win);
  const told = play.chat(player, F("card.title")).last();
  await expect(told).toContainText(F("card.judgeHands"));
  await expect(told).not.toContainText(unseen);
});

test("whoever stays behind is not among those chased", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = [await hero(ledger, `Ada ${tag}`), await hero(ledger, `Bo ${tag}`), await hero(ledger, `Cy ${tag}`)];
  const party = await play.party(judge, ledger, `Reed party ${tag}`, people);
  await shut(party.sheet);
  const { win } = await setOut(judge, ledger, `Fight ${tag}`, { foes: [foe("newts", "Newt", 6, 10)] });
  await tab(win, "heroes");
  const list = await opens(win.locator('[data-bucket="fight-parties"] [data-action="socketList"]'));
  await list.locator("li").filter({ hasText: party.name }).locator('input[name="choice"]').check();
  await list.locator('[data-action="ok"]').click();
  const size = async (/** @type {number} */ n) => {
    const board = await opens(press(win, "fightEvade"), "right");
    await expect(board.locator('[name="size"]')).toHaveValue(String(n));
    await shut(board);
  };
  await size(3);
  await win.locator(`[data-bucket="fight-heroes"] [data-uuid="${people[2]?.uuid ?? ""}"][data-action="socketClear"]`).click();
  await expect(press(win, "fightReturn")).toContainText(people[2]?.name ?? "");
  await size(2);
});
