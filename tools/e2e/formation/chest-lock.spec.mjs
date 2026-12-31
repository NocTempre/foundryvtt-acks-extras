// @ts-check
/**
 * A place's locked chest and a thing that acts, from the party's turn plan and
 * the place's own rail. The chest gives way to its key, a pick or a bash and is
 * searched only then; a lever is used by a player, who reads one card, while
 * what followed goes to the Judge alone, and one that works once works once.
 */
import { test, expect, live, play, stage } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, HOSTILE, OBSERVER, OWNER, blocked, chat, faces, field, fromLibrary, label, offered, openSheet, opens, party, person, picture, placeWith, playerIds, posts,
  postsNothing, put, shut, stored, tab, tagOf, told, visit, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: chests and fixtures" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ group: Made & { sheet: Locator }, place: Made, hero: Made, scene: Made }} Ground */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const U = (key, data) => label(`ACKS-LOCATION.sceneSearch.use.${key}`, data);
const DOORS = label("ACKS-FORMATION.plan.door.card.title");
const THINGS = "flags.acks-extras.things";

/** @type {(judge: Page, ledger: Ledger, tag: string, things: object[]) => Promise<Ground>} A party on a map with a place that holds these things, the player owning its one member. */
async function ground(judge, ledger, tag, things) {
  const { player } = await playerIds(judge);
  const hero = await person(ledger, `Reed opener ${tag}`, { adventuring: { dungeonbashing: 11 } }, { ownership: { default: OBSERVER, [player]: OWNER } });
  await ledger.create("Item", { name: "Thieves' Tools", type: "item", system: { quantity: 1 } }, { parent: hero.uuid });
  const group = await party(judge, ledger, `Reed openers ${tag}`, [hero]);
  const place = await ledger.create("Actor", placeWith(`Reed vault ${tag}`, things));
  const { scene } = await field(judge, ledger, `Reed map ${tag}`, [{ actor: group, column: 6, row: 6, side: FRIENDLY }, { actor: place, column: 6, row: 6, side: HOSTILE }]);
  return { group, place, hero, scene };
}

/** @type {(judge: Page, at: Ground, choice: string) => Promise<Locator>} Lock a choice of the turn plan for the member. */
async function plan(judge, { group, hero }, choice) {
  const sheet = await openSheet(judge, group.uuid);
  await tab(sheet, "plan");
  const row = sheet.locator(`[data-plan-actor="${hero.id}"]`);
  await row.getByRole("combobox").selectOption(choice);
  await row.locator('[data-action="planLock"]').click();
  await expect(row.locator('[data-action="planUnlock"]')).toBeVisible();
  return sheet;
}

/** @type {(use: Locator) => Promise<void>} Press Use it and name the member who does it. */
async function pressFor(use) {
  const who = await opens(use);
  await who.locator('button[type="submit"], [data-action="ok"]').first().click();
  await expect(who).toHaveCount(0);
}

/** @type {(home: Locator, id: string) => Promise<void>} Open one thing's column on the Things tab, which a window opened again may still hold open. */
async function openThing(home, id) {
  await tab(home, "things");
  const row = home.locator(`[data-action="keyingOpen"][data-key="thing:${id}"]`);
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
}

/** @type {(judge: Page, ledger: Ledger, hero: Made) => Promise<void>} Give the member the thief's skill of the Judge's own books, without which no lock is picked. */
async function picksLocks(judge, ledger, hero) {
  const skill = await fromLibrary(judge, "ability", "def.skill.lockpicking");
  if (!skill) blocked("needs import: the Revised Rulebook's thief skills (RR 31)");
  else await ledger.create("Item", skill, { parent: hero.uuid });
}

test("a locked chest opens to its key, a hasty or a methodical pick, or a bash, and is searched only once it is open @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const key = await ledger.create("Item", { name: `Reed key ${tag}`, type: "item" });
  const chest = { id: "thing-1", kind: "container", hint: `Reed chest ${tag}`, hidden: false, params: { lock: { locked: true, keys: [{ uuid: key.uuid, name: key.name }] } } };
  const at = await ground(judge, ledger, tag, [chest]);
  await picksLocks(judge, ledger, at.hero);
  const ref = `${at.place.uuid}::${chest.id}`;
  const open = async () => {
    const things = /** @type {{ state?: { lock?: { open?: boolean, jammed?: boolean } } }[]} */ (await worked(judge, at.place.uuid, THINGS));
    return things[0]?.state?.lock?.open === true;
  };
  const shutAgain = () => put(judge, at.place.uuid, { [THINGS]: [chest] });
  /** @type {(choice: string, face: number, spends: string) => Promise<Locator>} */
  const tries = async (choice, face, spends) => {
    const sheet = await plan(judge, at, `${choice}|${ref}`);
    await faces(judge, [[face, 20]]);
    return posts(judge, DOORS, () => sheet.locator(`[data-tab="plan"] [data-action="${spends}"], [data-action="${spends}"]:visible`).first().click());
  };
  await stage("a key nobody carries, then the key", async () => {
    await expect(await tries("doorKey", 10, "advanceRound")).toContainText(label("ACKS-FORMATION.plan.door.card.noKey"));
    await expect.poll(open).toBe(false);
    await ledger.create("Item", { name: key.name, type: "item", _stats: { compendiumSource: key.uuid }, flags: { core: { sourceId: key.uuid } } }, { parent: at.hero.uuid });
    await expect(await tries("doorKey", 10, "advanceRound")).toContainText(label("ACKS-FORMATION.plan.door.card.keyFits"));
    await expect.poll(open).toBe(true);
  });
  await shutAgain();
  await stage("bash", async () => {
    await tries("doorBash", 2, "advanceRound");
    await expect.poll(open).toBe(false);
    await tries("doorBash", 20, "advanceRound");
    await expect.poll(open).toBe(true);
  });
  await shutAgain();
  await stage("search", async () => {
    const sheet = await openSheet(judge, at.group.uuid);
    await tab(sheet, "plan");
    const choices = sheet.locator(`[data-plan-actor="${at.hero.id}"]`).getByRole("combobox");
    expect((await offered(choices)).filter((value) => value.startsWith("search") && value.includes(ref)), "a shut chest is not searched").toEqual([]);
  });
  await stage("picks", async () => {
    for (const [choice, spends] of /** @type {[string, string][]} */ ([["pickHasty", "advanceRound"], ["pickMethodical", "advanceTurn"]])) {
      await shutAgain();
      const sheet = await openSheet(judge, at.group.uuid);
      await tab(sheet, "plan");
      const option = sheet.locator(`[data-plan-actor="${at.hero.id}"] option[value="${choice}|${ref}"]`);
      await expect(option).toBeAttached();
      if (await option.isDisabled()) blocked("needs import: the Revised Rulebook's thief skills (a lock's hasty and methodical pick, RR 31)");
      const missed = await tries(choice, 2, spends);
      await expect(missed).toContainText(label("ACKS-FORMATION.plan.door.card.missed").replace(/\.$/u, ""));
      await expect.poll(open).toBe(false);
      await shutAgain();
      await tries(choice, 20, spends);
      await expect.poll(open).toBe(true);
    }
  });
});

test("a player uses a lever and reads one card, the Judge a second with what followed; one that works once works once", NEW, async ({ judge, player, ledger }, info) => {
  const tag = tagOf();
  const table = await ledger.create("RollTable", { name: `Reed omens ${tag}`, formula: "1d1", results: [{ type: "text", name: `Reed omen ${tag}`, description: `Reed omen ${tag}`, range: [1, 1], weight: 1 }] });
  const trap = await ledger.create("Item", { name: `Moss spring ${tag}`, type: "acks-extras.trap" });
  const words = `The reed lever grinds ${tag}.`;
  const nook = { id: "thing-2", kind: "fixture", hint: `Reed nook ${tag}`, hidden: true, params: {} };
  const lever = {
    id: "thing-1", kind: "fixture", hint: `Reed lever ${tag}`, hidden: false,
    params: { use: { on: true, text: words, once: false, sets: [{ id: "a", kind: "trap", uuid: trap.uuid, name: trap.name }, { id: "b", kind: "table", uuid: table.uuid, name: table.name }], reveal: ["thing:thing-2"], doors: [] } },
  };
  const at = await ground(judge, ledger, tag, [lever, nook]);
  const wall = await ledger.create("Wall", { c: [1200, 500, 1200, 700], door: 1, ds: 0 }, { parent: at.scene.uuid });
  const wired = (/** @type {boolean} */ once) => put(judge, at.place.uuid, { [THINGS]: [{ ...lever, params: { use: { ...lever.params.use, once, doors: [wall.id] } } }, nook] });
  await wired(false);
  await visit(player, at.scene.id);
  const followed = U("followed");

  await stage("from the player's seat", async () => {
    const sheet = await openSheet(player, at.group.uuid);
    await tab(sheet, "plan");
    const row = sheet.locator(`[data-plan-actor="${at.hero.id}"]`);
    const nookChoice = `useThing|${at.place.uuid}::${nook.id}`;
    await row.getByRole("combobox").selectOption(`useThing|${at.place.uuid}::${lever.id}`);
    expect(await offered(row.getByRole("combobox")), "a hidden thing is not offered").not.toContain(nookChoice);
    await row.locator('[data-action="planLock"]').click();
    const theirs = await openSheet(judge, at.group.uuid);
    await tab(theirs, "plan");
    await posts(judge, followed, () => theirs.locator('[data-tab="plan"] [data-action="advanceRound"]').click());
    await expect(chat(player, words)).toHaveCount(1);
    await expect(chat(player, followed)).toHaveCount(0);
    await expect(chat(player, words), "its name counts no hidden thing").not.toContainText(`${label("ACKS-LOCATION.sceneSearch.kind.fixture")} 1`);
    const second = chat(judge, followed).last();
    await expect(second).toContainText(U("did.trap", { name: trap.name }));
    await expect(second).toContainText(U("did.table", { name: table.name }));
    await expect(second).toContainText(U("did.doors", { n: 1, of: 1 }));
    await stored(judge, wall.uuid, "ds").toBe(1);
    await expect(second).toContainText(U("did.shown", { names: `${label("ACKS-LOCATION.sceneSearch.kind.fixture")} 2` }));
    const things = /** @type {{ id: string, state?: { shown?: boolean } }[]} */ (await worked(judge, at.place.uuid, THINGS));
    expect(things.find(({ id }) => id === nook.id)?.state?.shown, "what the lever shows is marked shown").toBe(true);
    // What the lever shows stays marked hidden for the Judge, and the player may choose it from now on.
    await expect(async () => {
      await tab(await openSheet(player, at.group.uuid), "plan");
      expect(await offered(row.getByRole("combobox"))).toContain(nookChoice);
    }).toPass({ timeout: 15_000 });
  });

  await stage("a right click uses it once with other effects, then saves them", async () => {
    await wired(false);
    const home = await openSheet(judge, at.place.uuid);
    await openThing(home, lever.id);
    const use = home.locator('[data-action="keyUse"]');
    await picture(info, "lever-rail", home);
    const once = await opens(use, "right");
    await once.locator('input[type="checkbox"]:checked').first().uncheck();
    const partial = await posts(judge, followed, () => once.locator('[data-action="once"]').click());
    await expect(partial).not.toContainText(U("did.trap", { name: trap.name }));
    const kept = await opens(use, "right");
    await kept.locator('input[type="checkbox"]:checked').first().uncheck();
    await postsNothing(judge, () => kept.locator('[data-action="save"]').click());
    const later = await posts(judge, followed, () => pressFor(use));
    await expect(later).not.toContainText(U("did.trap", { name: trap.name }));
    await shut(home);
  });

  await stage("works once", async () => {
    await wired(true);
    const home = await openSheet(judge, at.place.uuid);
    await openThing(home, lever.id);
    const use = home.locator('[data-action="keyUse"]');
    await posts(judge, followed, () => pressFor(use));
    await postsNothing(judge, () => use.click());
    await expect(told(judge, label("ACKS-LOCATION.sceneSearch.keying.refusal.spent")).first()).toBeVisible();
  });
});
