/**
 * A turn plan on both seats. The party sheet's Dungeon tab lists a Turn plan
 * row for each member: the Player seat locks a search for the member it owns
 * and is offered no control for another's, the Judge locks for any member and
 * clears an entry with Keep watch, a move of the party token cancels the open
 * entries, the Judge's Turn press spends one turn and rolls the searcher on one
 * card to the Judges whose target is the member's Rolls-tab figure, and a fight
 * begun at the party token's HUD cancels the entries on one public card and is
 * left by the same press again. The rail's Search is also where the window before
 * a throw is walked: what a hand changes there is what the card rolls and says,
 * from the Judge's seat and from a player's. Every write is read back as the stored party on
 * the Judge's seat. The searcher's ability, its throw and every actor, scene,
 * combat and card are the test's own and are swept at its end.
 */
import { test, expect, live, label, travelMode, openSheet, opens, shut, tab, sidebarTab, viewScene, stored, storedSetting, actorRows, tokenPoint, playerIds, card, rig, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Made A document the test made. */
/** @typedef {{create: (type: string, data: object, options?: object) => Promise<Made>, track: (uuid: string, type: string) => void, sweepTracked: (opts?: object) => Promise<{failed: unknown[]}>}} Ledger */
/** @typedef {{tag: string, ids: Record<string, string>, party: Made, thief: Made, fighter: Made, cleric: Made, fid: string, scene: Made|null, token: Made|null}} Ground */

const OBSERVER = 2;
const replaces = { annotation: { type: "replaces", description: "formation-turn-plan" } };
const SEARCH = "searchMethodical";
const LISTEN = "listen";
/** What reads as a natural 10: short of the figure as worked out, and past it as the test changes it. */
const TEN = 0.525;
/** The throw the test gives its searcher: a figure of its own. */
const FIGURE = 14;
/** The Adventuring figure every member is made with: a party check rolls each member who can try. */
const PLAIN = 17;
/** Where the party token stands on its scene, in pixels. */
const START = 300;
/** @type {(key: string, data?: object) => string} */
const P = (key, data) => label(`ACKS-FORMATION.plan.${key}`, data);
/** @type {(key: string) => string} */
const R = (key) => label(`ACKS-FORMATION.rolls.${key}`);

/** The stored plan of a party, asked until it holds. */
const planOf = (judge, party) => stored(judge, party.uuid, "flags.acks-extras.turnPlan");
/** The stored clock of a party's record, asked until it holds. */
const clockOf = (judge, fid, clock) => storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { clock } });

/** The record id the world made for a party actor, once its create hook has made one. */
async function formationOf(/** @type {Page} */ judge, party) {
  let fid = null;
  await expect(async () => {
    const rows = await actorRows(judge, "acks-extras.party", ["flags.acks-extras.formationId"]);
    fid = rows.find((row) => row.uuid === party.uuid)?.at["flags.acks-extras.formationId"] ?? null;
    expect(fid).toBeTruthy();
  }).toPass();
  return fid;
}

/** The Judge drops each actor from the Actors directory onto the party's Order tab, then closes the sheet. */
async function enrol(/** @type {Page} */ judge, /** @type {Made} */ party, actors) {
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  for (const actor of actors) {
    await directory.locator(`[data-entry-id="${actor.id}"]`).dragTo(sheet);
    await expect(sheet.locator(`li[data-actor-id="${actor.id}"]`)).toBeVisible();
  }
  await shut(sheet);
}

/**
 * A party of three, built as a Judge builds one: the Player seat's thief, a
 * fighter and a cleric the Player seat may see and does not own. With `onScene`
 * the party's token stands on a scene of the test's own.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @returns {Promise<Ground>}
 */
async function ground(judge, ledger, { onScene = false } = {}) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const person = (name, ownership) => ledger.create("Actor", { name: `${name} ${tag}`, type: "character", system: { adventuring: { searching: PLAIN } }, ownership });
  const party = await ledger.create("Actor", { name: `Plan party ${tag}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
  const thief = await person("Plan thief", { default: OBSERVER, [ids.player]: OWNER });
  const fighter = await person("Plan fighter", { default: OBSERVER });
  const cleric = await person("Plan cleric", { default: OBSERVER });
  const fid = await formationOf(judge, party);
  let scene = null;
  let token = null;
  if (onScene) {
    // Lit and locked: a scene that states no darkness reads the world clock's hour, and in the dark a party with no light walks at the blinded share, so one cell's drag could cost a whole turn.
    scene = await ledger.create("Scene", { name: `Plan scene ${tag}`, width: 2000, height: 1000, grid: { size: 100, distance: 50, units: "ft" }, environment: { darknessLevel: 0, darknessLock: true }, tokenVision: false, ownership: { default: OBSERVER } });
    token = await ledger.create("Token", { name: party.name, actorId: party.id, x: START, y: 300 }, { parent: scene.uuid });
    await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { tokenId: token.id, sceneId: scene.id, travel: { mode: "together" } } });
  }
  await enrol(judge, party, [thief, fighter, cleric]);
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { members: [thief, fighter, cleric].map((actor) => ({ actorId: actor.id })) } });
  // A map that declares nothing only keeps the party together: the Judge picks Delve, where a walk spends the turn.
  if (onScene) {
    await travelMode(await openSheet(judge, party.uuid), "delve");
    await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { travel: { mode: "delve" } } });
  }
  return { tag, ids, party, thief, fighter, cleric, fid, scene, token };
}

/**
 * A seat's own party sheet, on the Dungeon tab.
 * @param {Page} page
 * @param {Made} party
 * @returns {Promise<Locator>}
 */
async function dungeonOf(page, party) {
  const sheet = await openSheet(page, party.uuid);
  await tab(sheet, "plan");
  return sheet;
}

const rowOf = (sheet, actor) => sheet.locator(`[data-plan-actor="${actor.id}"]`);
const pickOf = (sheet, actor) => rowOf(sheet, actor).getByRole("combobox", { name: P("choose", { name: actor.name }) });
const lockOf = (sheet, actor) => rowOf(sheet, actor).locator('[data-action="planLock"]');
const keepWatchOf = (sheet, actor) => rowOf(sheet, actor).locator('[data-action="planUnlock"]');

/** The choice of a member's row picked and locked, as a hand does. */
async function lock(sheet, actor, key) {
  await pickOf(sheet, actor).selectOption(`${key}|`);
  await lockOf(sheet, actor).click();
}

/**
 * The cards of a seat's chat that show `text`, in the chat tab this opens.
 * @param {Page} page
 * @param {string} text
 */
async function lines(page, text) {
  await card(page, text);
  return page.locator("#chat li[data-message-id]").filter({ hasText: text });
}

/**
 * The roll cards of a seat's chat headed `title` for the party `name`: the cards that hold a table.
 * @param {Page} page
 * @param {string} title
 * @param {string} name
 */
async function tables(page, title, name) {
  return (await lines(page, title)).filter({ hasText: name }).filter({ has: page.getByRole("table") });
}

/**
 * An ability of the member's own with a throw of the test's, bound to Search
 * through the audit window's Used-for select. The sheet is left on the Turn plan tab.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {Locator} base
 * @param {Made} actor
 * @returns {Promise<Made>}
 */
async function bindSearch(judge, ledger, base, actor) {
  const knack = await ledger.create("Item", { name: `Knack of ${actor.name}`, type: "ability", system: { rollTarget: FIGURE, rollType: "above" } }, { parent: actor.uuid });
  await tab(base, "skills");
  /** @type {Locator} */
  const audit = await opens(base.locator('[data-action="openSkillAudit"]'));
  await audit.getByRole("combobox", { name: label("ACKS-FORMATION.audit.usedForLabel", { name: knack.name }), exact: true }).selectOption("search");
  await stored(judge, knack.uuid, "flags.acks-extras.checkKey").toBe("search");
  await shut(audit);
  await tab(base, "plan");
  return knack;
}

/**
 * Every card the test's names are in goes at the test's end, whichever way the test ended.
 * @param {Page} page
 * @param {Ledger} ledger
 * @param {string} tag
 */
async function tidy(page, ledger, tag) {
  const shown = await lines(page, tag);
  for (const one of await shown.all()) ledger.track(`ChatMessage.${await one.getAttribute("data-message-id")}`, "ChatMessage");
}

/** How far the pointer carries the party token, in client pixels: a cell or so on the scene as the Judge's canvas fits it, snapped to the grid on release. */
const REACH = 60;

/**
 * The test's own chat cards are tracked for the sweep, and the player-owned
 * member goes first: its going changes the owners the party actor mirrors, and
 * the sweep goes on once that write has landed, so no write of the party's
 * rights reaches the party actor after the actor is deleted.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {Ground} world
 */
async function finish(judge, ledger, { tag, party, thief }) {
  await tidy(judge, ledger, tag);
  expect((await ledger.sweepTracked({ only: [thief.uuid] })).failed).toEqual([]);
  await stored(judge, party.uuid, "ownership").toEqual({ default: expect.any(Number) });
}

/** The party token is dragged to the right with the pointer from the Judge's canvas, as a hand does, and the move is read back once the stored token has left its spot. */
async function drag(/** @type {Page} */ judge, /** @type {Made} */ scene, token) {
  await viewScene(judge, scene.id);
  const from = await tokenPoint(judge, token.id);
  await judge.mouse.move(from.x, from.y);
  await judge.mouse.down();
  await judge.mouse.move(from.x + REACH, from.y, { steps: 15 });
  await judge.mouse.up();
  await stored(judge, token.uuid, "x").toBeGreaterThan(START);
}

/** The combat tab of the Judge's sidebar, opened unless it is: a press on the open tab collapses the sidebar. */
async function combatTab(judge) {
  const panel = judge.locator("#combat");
  if (!(await panel.isVisible())) await sidebarTab(judge, "combat");
  await expect(panel).toBeVisible();
  return panel;
}

test("a player locks a search for the member it owns and is offered nothing for another's; the Judge locks for another and clears it", replaces, async ({ judge, player, ledger }) => {
  const world = await ground(judge, ledger);
  const { ids, party, thief, fighter, cleric } = world;
  try {
    const mine = await dungeonOf(player, party);
    // The Player seat lists every member and offers its own thief's row choices and Lock; the other rows offer neither.
    await expect(mine.locator("[data-plan-actor]")).toHaveCount(3);
    await expect(pickOf(mine, thief)).toBeEnabled();
    await expect(pickOf(mine, thief).locator(`option[value="${SEARCH}|"]`)).toBeEnabled();
    await expect(lockOf(mine, thief)).toBeVisible();
    for (const other of [fighter, cleric]) {
      await expect(rowOf(mine, other)).toBeVisible();
      await expect(rowOf(mine, other).getByRole("combobox")).toHaveCount(0);
      await expect(lockOf(mine, other)).toHaveCount(0);
      await expect(keepWatchOf(mine, other)).toHaveCount(0);
    }

    await lock(mine, thief, SEARCH);
    // The press is carried to the Judge's client and written there, by the Player's user.
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH, by: ids.player }) });
    const told = P("request.lock", { name: thief.name, activity: R("searchMethodical") });
    await expect(await lines(judge, told)).toHaveCount(1);
    await expect(await lines(player, told)).toHaveCount(1);

    // The Judge's seat offers choices for every member, and locks and clears the cleric's.
    const theirs = await dungeonOf(judge, party);
    for (const actor of [thief, fighter, cleric]) {
      await expect(pickOf(theirs, actor)).toBeEnabled();
      await expect(lockOf(theirs, actor)).toBeVisible();
    }
    await lock(theirs, cleric, LISTEN);
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH }), [cleric.id]: expect.objectContaining({ key: LISTEN }) });
    await keepWatchOf(theirs, cleric).click();
    // Only the thief's entry stands, after the clear had its turn: the fighter's was never written, and the table was told once.
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH, by: ids.player }) });
    await expect(await lines(judge, told)).toHaveCount(1);
  } finally {
    await finish(judge, ledger, world);
  }
});

test("a move of the party token cancels the open entries and the Player seat's row shows why", replaces, async ({ judge, player, ledger }) => {
  const world = await ground(judge, ledger, { onScene: true });
  const { party, thief, cleric, fid, scene, token } = world;
  try {
    const mine = await dungeonOf(player, party);
    const theirs = await dungeonOf(judge, party);
    await lock(theirs, thief, SEARCH);
    await lock(theirs, cleric, LISTEN);
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH }), [cleric.id]: expect.objectContaining({ key: LISTEN }) });
    await expect(pickOf(mine, thief)).toBeEnabled();

    // The Judge's sheet is closed first: it stands over the canvas, and the pointer must reach the token.
    await shut(theirs);
    await drag(judge, scene, token);
    // The billing moved the clock's baseline off where the party stood.
    await storedSetting(judge, "acks-extras", "formations").not.toMatchObject({ [fid]: { clock: { lastPosition: { x: START } } } });
    // The move's rounds are billed after the plan is cancelled: the test ends once they are, so no write of the move lands on what the sweep deletes.
    await storedSetting(judge, "acks-extras", "formations").not.toMatchObject({ [fid]: { clock: { roundsPartial: 0 } } });
    await planOf(judge, party).toBe(null);

    // One public line names both, and the Player's row shows the reason in place of the choices.
    const names = (first, second) => P("moved", { names: `${first.name}, ${second.name}` });
    /** @type {(page: Page) => Promise<Locator>} */
    const said = (page) => lines(page, names(thief, cleric)).then((own) => own.or(page.locator("#chat li[data-message-id]").filter({ hasText: names(cleric, thief) })));
    await expect(await said(judge)).toHaveCount(1);
    await expect(await said(player)).toHaveCount(1);
    await expect(rowOf(mine, thief).getByText(P("reason.moved"))).toBeVisible();
    await expect(rowOf(mine, thief).getByRole("combobox")).toHaveCount(0);
    await expect(lockOf(mine, thief)).toHaveCount(0);
    await planOf(judge, party).toBe(null);
  } finally {
    await finish(judge, ledger, world);
  }
});

test("Turn spends one turn and rolls the searcher on one card to the Judges, at the member's Rolls-tab figure", replaces, async ({ judge, player, ledger }) => {
  const world = await ground(judge, ledger);
  const { ids, party, thief, fid } = world;
  try {
    // The searcher's own ability, with a throw of the test's own.
    const base = await dungeonOf(judge, party);
    const knack = await bindSearch(judge, ledger, base, thief);

    const mine = await dungeonOf(player, party);
    await lock(mine, thief, SEARCH);
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH, by: ids.player }) });
    await clockOf(judge, fid, { turnsTotal: 0 });

    await rig(judge, 0.025);
    await base.locator('[data-tab="plan"] [data-action="advanceTurn"]').click();
    await clockOf(judge, fid, { turnsTotal: 1 });
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH, resolvedTurn: 1 }) });

    // One card, to the Judges: one row, the thief's, whose target is the figure the thief's Rolls tab shows.
    const title = R("searchMethodical");
    const cards = await tables(judge, title, party.name);
    await expect(cards).toHaveCount(1);
    await expect(cards.locator("tbody tr")).toHaveCount(1);
    await expect(cards.locator("tbody tr").getByText(thief.name)).toBeVisible();
    await expect(cards.locator("tbody td:is([data-tooltip-text], [data-pages])")).toHaveText(`${FIGURE}+`);
    await expect(cards.getByText(R("success"), { exact: true })).toBeVisible();
    const sheet = await openSheet(judge, thief.uuid);
    /** @type {Locator} */
    const shown = sheet.locator(`[data-roll^="abl:${knack.id}:"]`).getByText(/^\d+\+$/u);
    await expect(shown).toHaveText(`${FIGURE}+`);
    await expect(cards.locator("tbody td:is([data-tooltip-text], [data-pages])")).toHaveText((await shown.textContent()).trim());

    // The Player's seat never saw the card, and no second one followed the first.
    await expect(await tables(player, title, party.name)).toHaveCount(0);
    await expect(await tables(judge, title, party.name)).toHaveCount(1);
    await clockOf(judge, fid, { turnsTotal: 1 });
  } finally {
    await finish(judge, ledger, world);
  }
});

test("a fight begun at the party token cancels the open entries on one public card naming both members, and pressing the toggle again reforms the party", replaces, async ({ judge, player, ledger }) => {
  const world = await ground(judge, ledger, { onScene: true });
  const { party, thief, cleric, fid, scene, token } = world;
  try {
    const theirs = await dungeonOf(judge, party);
    await lock(theirs, thief, SEARCH);
    await lock(theirs, cleric, LISTEN);
    await planOf(judge, party).toEqual({ [thief.id]: expect.objectContaining({ key: SEARCH }), [cleric.id]: expect.objectContaining({ key: LISTEN }) });
    await shut(theirs);

    // The Judge presses the combat toggle of the party token's HUD: the party deploys and the plan ends.
    await viewScene(judge, scene.id);
    /** @type {{x: number, y: number}} */
    const at = await tokenPoint(judge, token.id);
    await judge.mouse.click(at.x, at.y, { button: "right" });
    await judge.locator('#token-hud [data-action="combat"]').click();
    const panel = await combatTab(judge);
    const tabs = panel.locator('[data-action="cycleCombat"][data-combat-id]');
    await expect(tabs).toHaveCount(1);
    const combatId = await tabs.getAttribute("data-combat-id");
    // Swept at the test's end whichever way it ends, should the second press not come.
    ledger.track(`Combat.${combatId}`, "Combat");
    await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { combat: { combatId, active: true } } });
    await stored(judge, token.uuid, "hidden").toBe(true);
    await planOf(judge, party).toBe(null);

    const title = P("combat.title");
    const cards = await tables(judge, title, party.name);
    await expect(cards).toHaveCount(1);
    await expect(cards.locator("tbody tr")).toHaveCount(2);
    for (const actor of [thief, cleric]) {
      await expect(cards.locator("tbody tr").filter({ hasText: actor.name })).toHaveCount(1);
      await expect(cards.locator("tbody tr").filter({ hasText: actor.name }).getByText(P("combat.cancelled"), { exact: true })).toBeVisible();
    }
    // Public: the Player's seat reads it too.
    await expect(await tables(player, title, party.name)).toHaveCount(1);
    await expect(await tables(judge, title, party.name)).toHaveCount(1);

    // The Judge presses the party token's combat toggle again, which gathers the party out of the fight.
    // The HUD the first press used stays open on its token, and a second right-click on that token closes it.
    const toggle = judge.locator('#token-hud [data-action="combat"]');
    if (!(await toggle.isVisible())) {
      /** @type {{x: number, y: number}} */
      const again = await tokenPoint(judge, token.id);
      await judge.mouse.click(again.x, again.y, { button: "right" });
    }
    await toggle.click();

    // The fight is over for the party, and the party token is back on the map after one line.
    await stored(judge, token.uuid, "hidden").toBe(false);
    const reformed = await lines(judge, label("ACKS-FORMATION.chat.combatReformed", { rounds: 0 }));
    await expect(reformed.filter({ hasText: party.name })).toHaveCount(1);
    await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { combat: null } });
  } finally {
    await finish(judge, ledger, world);
  }
});

/** @type {(sheet: Locator) => Locator} */
const searchOf = (sheet) => sheet.locator('[data-action="partyCheck"][data-check="searchMethodical"]');

/** @type {(cards: Locator, actor: Made) => Locator} A member's row of a roll card. */
const throwOf = (cards, actor) => cards.locator("tbody tr").filter({ hasText: actor.name });

/** @type {(win: Locator, actor: Made, head: string) => Locator} */
const figureOf = (win, actor, head) => win.getByRole("spinbutton", { name: `${actor.name}: ${label(`ACKS-LIB.throwDialog.${head}`)}`, exact: true });

/** @type {(...changes: string[]) => string} */
const changedLine = (...changes) => label("ACKS-LIB.throwDialog.changed", { changes: changes.join(", ") });

test("a click rolls at once and the card shows its working; the right-click board rolls once or saves, and closed it does neither", { annotation: { type: "replaces", description: "a hand walk of the throw board" } }, async ({ judge, ledger }) => {
  const world = await ground(judge, ledger);
  const { party, thief, fighter, cleric } = world;
  try {
    const sheet = await dungeonOf(judge, party);
    await bindSearch(judge, ledger, sheet, thief);
    const title = R("searchMethodical");
    await tab(sheet, "mode");
    await rig(judge, TEN);

    await searchOf(sheet).click();
    const cards = await tables(judge, title, party.name);
    await expect(cards).toHaveCount(1);
    // The whole party searches: the thief on the bound figure, the others on their Adventuring one.
    await expect(cards.locator("tbody tr")).toHaveCount(3);
    for (const [actor, target] of /** @type {[Made, number][]} */ ([[thief, FIGURE], [fighter, PLAIN], [cleric, PLAIN]])) {
      const rolled = throwOf(cards, actor);
      await expect(rolled.locator("td:is([data-tooltip-text], [data-pages])")).toHaveText(`${target}+`);
      await expect(rolled.getByText(R("failure"), { exact: true })).toBeVisible();
      await expect(rolled.getByText(label("ACKS-LIB.rollDialog.bare", { natural: 10, total: 10 }))).toBeVisible();
    }

    await shut(await opens(searchOf(sheet), "right"));

    /** @type {Locator} */
    const win = await opens(searchOf(sheet), "right");
    await expect(figureOf(win, thief, "modifier")).toHaveValue("0");
    await expect(figureOf(win, thief, "target")).toHaveValue(String(FIGURE));
    await figureOf(win, thief, "modifier").fill("3");
    await figureOf(win, thief, "target").fill("12");
    await win.getByRole("button", { name: label("ACKS-LIB.throwDialog.once"), exact: true }).click();
    await expect(cards).toHaveCount(2);
    await expect(cards.last().getByText(changedLine(label("ACKS-LIB.throwDialog.changedModifier", { from: "+0", to: "+3" }), label("ACKS-LIB.throwDialog.changedTarget", { from: FIGURE, to: 12 })), { exact: true })).toBeVisible();
    await expect(throwOf(cards.last(), thief).locator("td:is([data-tooltip-text], [data-pages])")).toHaveText("12+");
    await expect(throwOf(cards.last(), thief).getByText(R("success"), { exact: true })).toBeVisible();
    for (const actor of [fighter, cleric]) await expect(throwOf(cards.last(), actor).locator("td:is([data-tooltip-text], [data-pages])")).toHaveText(`${PLAIN}+`);

    // Roll once stored nothing, so the board opens on the worked-out figures; Save changes rolls nothing.
    /** @type {Locator} */
    const again = await opens(searchOf(sheet), "right");
    await expect(figureOf(again, thief, "modifier")).toHaveValue("0");
    await figureOf(again, thief, "modifier").fill("2");
    await again.getByRole("button", { name: label("ACKS-LIB.throwDialog.save"), exact: true }).click();
    await stored(judge, thief.uuid, "flags.acks-extras.throwEdits.check-searchMethodical").toEqual({ modifier: 2, target: 0 });
    await expect(cards).toHaveCount(2);
    await searchOf(sheet).click();
    await expect(cards).toHaveCount(3);
    await expect(cards.last().getByText(label("ACKS-LIB.throwDialog.savedLine", { changes: label("ACKS-LIB.throwDialog.changedModifier", { from: "+0", to: "+2" }) }))).toBeVisible();
  } finally {
    await finish(judge, ledger, world);
  }
});

test("a player's change to its own member's throw is rolled on the Judge's card, and no other member is on its board", { annotation: { type: "replaces", description: "a hand walk of the throw board" } }, async ({ judge, player, ledger }) => {
  const world = await ground(judge, ledger);
  const { party, thief, fighter } = world;
  try {
    const base = await dungeonOf(judge, party);
    await bindSearch(judge, ledger, base, thief);
    await bindSearch(judge, ledger, base, fighter);
    await rig(judge, TEN);
    const seat = await dungeonOf(player, party);
    await tab(seat, "mode");
    /** @type {Locator} */
    const win = await opens(searchOf(seat), "right");
    await expect(win.getByRole("spinbutton")).toHaveCount(2);
    await figureOf(win, thief, "modifier").fill("4");
    await win.getByRole("button", { name: label("ACKS-LIB.throwDialog.once"), exact: true }).click();
    const cards = await tables(judge, R("searchMethodical"), party.name);
    await expect(cards).toHaveCount(1);
    // The cleric, whom the Player seat does not own, rolls on its Adventuring figure too.
    await expect(cards.locator("tbody tr")).toHaveCount(3);
    const changed = changedLine(label("ACKS-LIB.throwDialog.changedModifier", { from: "+0", to: "+4" }));
    await expect(cards.locator("tbody tr").filter({ hasText: thief.name }).getByText(changed, { exact: true })).toBeVisible();
    await expect(cards.getByText(changed, { exact: true })).toHaveCount(1);
  } finally {
    await finish(judge, ledger, world);
  }
});
