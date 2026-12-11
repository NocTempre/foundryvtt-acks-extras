/**
 * A search session on both seats. A Judge keys a place's things from its Things
 * here tab (a clue on one trap, a second trap hidden behind it), then opens the
 * session from the party sheet's Search here, assigns a searcher on the scene
 * screen and presses Round and Spend a turn; what is found is recorded on the
 * place. A player's seat is sent the screen when the Judge shows the scene,
 * reads it with the hidden thing absent, declares its own character's check
 * and is offered nobody else's, asks for a press and has none of the Judge's
 * controls; a player's own Search here opens the session on
 * the Judge's seat. Every name is the test's own and every document is swept at
 * its end.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, sidebarTab, stored, rig, card, actorRows, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const NONE = 0;
const OBSERVER = 2;
const THINGS = "flags.acks-extras.things";
const S = (key, data) => label(`ACKS-LOCATION.sceneSearch.screen.${key}`, data);
const SCREEN = '[id^="acks-extras-scene-search-"]:not([id*="-body"])';
const entry = (win, key) => win.locator(`[role="group"][data-drop-entry="${key}"]`);
const pick = (win, key, layer = "hasty") => win.locator(`[data-action="pick"][data-entry="${key}"][data-layer="${layer}"]`);
const layerOf = (id, state, layer = "hasty") => expect.objectContaining({ id, state: expect.objectContaining({ layers: expect.objectContaining({ [layer]: expect.objectContaining(state) }) }) });

/**
 * A party of two (one the player owns, one nobody does) standing at a place, the
 * party's token and the place's token on one spot of a scene. The place's two
 * things are made as a Judge makes them: two trap Items dragged onto its Things
 * here tab, the first given a clue, the second hidden behind it with a clue of
 * its own. Answers the documents, the invented clues and the things' keys.
 */
async function ground(judge, ledger) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const scene = await ledger.create("Scene", { name: `Search scene ${tag}`, width: 2000, height: 2000, ownership: { default: OBSERVER } });
  const fighter = await ledger.create("Actor", { name: `Search fighter ${tag}`, type: "character", ownership: { default: NONE, [ids.player]: OWNER } });
  const hand = await ledger.create("Actor", { name: `Search hand ${tag}`, type: "character", system: { adventuring: { searching: 14 } }, ownership: { default: NONE } });
  const party = await ledger.create("Actor", { name: `Search party ${tag}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
  const place = await ledger.create("Actor", { name: `Search place ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER } });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });
  await ledger.create("Token", { name: place.name, actorId: place.id, x: 600, y: 600 }, { parent: scene.uuid });
  const front = await ledger.create("Item", { name: `Search front ${tag}`, type: "acks-extras.trap" });
  const back = await ledger.create("Item", { name: `Search back ${tag}`, type: "acks-extras.trap" });
  const clues = { front: `clue-front-${tag}`, back: `clue-back-${tag}`, turn: `clue-turn-${tag}` };

  const sheet = await openSheet(judge, party.uuid);
  const actors = await sidebarTab(judge, "actors");
  for (const member of [fighter, hand]) {
    await actors.locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
    await expect(sheet.getByText(member.name).first()).toBeVisible();
  }
  await tab(sheet, "mode");

  const home = await openSheet(judge, place.uuid);
  await tab(home, "things");
  const items = await sidebarTab(judge, "items");
  const rows = home.locator('[data-action="keyingOpen"]');
  for (const [n, item] of [front, back].entries()) {
    await items.locator(`[data-entry-id="${item.id}"]`).dragTo(home);
    await expect(rows).toHaveCount(n + 1);
  }
  const held = async () => (await actorRows(judge, "acks-extras.location", [THINGS])).find((row) => row.uuid === place.uuid).at[THINGS] ?? [];
  const keyOf = async (item) => `thing:${(await held()).find((t) => t.ref === item.uuid).id}`;
  const idOf = async (item) => (await keyOf(item)).slice("thing:".length);

  // The front trap's rail: a clue its hasty check yields.
  // A dropped trap starts hidden; the front one is shown to the table by unticking Hidden.
  await rows.filter({ hasText: front.name }).click();
  await home.locator('[data-key-field="hidden"]').uncheck();
  await stored(judge, place.uuid, THINGS).toContainEqual(expect.objectContaining({ ref: front.uuid, hidden: false }));
  const clueField = home.locator('[data-key-field="clue"][data-layer="hasty"]');
  await clueField.fill(clues.front);
  await clueField.blur();
  await stored(judge, place.uuid, THINGS).toContainEqual(expect.objectContaining({ ref: front.uuid, layers: expect.objectContaining({ hasty: expect.objectContaining({ yields: expect.objectContaining({ clue: clues.front }) }) }) }));
  // Its methodical check, the party's search, yields a clue of its own.
  const turnClue = home.locator('[data-key-field="clue"][data-layer="methodical"]');
  await turnClue.fill(clues.turn);
  await turnClue.blur();
  await stored(judge, place.uuid, THINGS).toContainEqual(expect.objectContaining({ ref: front.uuid, layers: expect.objectContaining({ methodical: expect.objectContaining({ yields: expect.objectContaining({ clue: clues.turn }) }) }) }));
  // The back trap's rail: hidden, behind the front trap's hasty check, with a clue of its own.
  await rows.filter({ hasText: back.name }).click();
  await home.locator('[data-key-field="hidden"]').check();
  await stored(judge, place.uuid, THINGS).toContainEqual(expect.objectContaining({ ref: back.uuid, hidden: true }));
  await home.locator('[data-key-field="behind"]').selectOption(`${await idOf(front)}:hasty`);
  await stored(judge, place.uuid, THINGS).toContainEqual(expect.objectContaining({ ref: front.uuid, layers: expect.objectContaining({ hasty: expect.objectContaining({ yields: expect.objectContaining({ reveal: [await keyOf(back)] }) }) }) }));
  const backClue = home.locator('[data-key-field="clue"][data-layer="hasty"]');
  await backClue.fill(clues.back);
  await backClue.blur();
  await stored(judge, place.uuid, THINGS).toContainEqual(expect.objectContaining({ ref: back.uuid, layers: expect.objectContaining({ hasty: expect.objectContaining({ yields: expect.objectContaining({ clue: clues.back }) }) }) }));
  await shut(home);

  return { tag, ids, party, fighter, hand, place, front, back, clues, sheet, held, frontKey: await keyOf(front), backKey: await keyOf(back), frontId: await idOf(front), backId: await idOf(back) };
}

/** The Judge's assign: the member's button in the picker the rail's Assign opens. */
async function assign(win, key, member, layer = "hasty") {
  await pick(win, key, layer).click();
  await win.locator(`[data-action="assign"][data-actor-id="${member.id}"]`).click();
}

test("a Judge opens the session from the party sheet, assigns a searcher, and the Round and the Turn record what is found", { annotation: [{ type: "replaces", description: "scene-search-session" }, { type: "replaces", description: "scene-search-screen" }, { type: "replaces", description: "scene-search-keying" }, { type: "replaces", description: "treasure-search" }] }, async ({ judge, ledger }) => {
  const g = await ground(judge, ledger);

  // Search here opens the session at the place the party stands in, and its screen.
  await stored(judge, g.party.uuid, "flags.acks-extras.sceneSearch").toBeNull();
  const win = await opens(g.sheet.locator('[data-action="searchHere"]'));
  await expect(win).toHaveAttribute("id", /^acks-extras-scene-search-/u);
  await stored(judge, g.party.uuid, "flags.acks-extras.sceneSearch").toMatchObject({ placeUuid: g.place.uuid, shown: false });
  // Both things are cards; the Judge sees the hidden one, marked hidden, and the aside that keys them.
  await expect(entry(win, g.frontKey)).toBeVisible();
  await expect(entry(win, g.backKey)).toBeVisible();
  await expect(entry(win, g.backKey).getByText(S("state.hidden"), { exact: true }).first()).toBeVisible();
  await expect(win.locator('[data-action="show"]')).toBeVisible();
  await expect(win.getByText(S("press.none"))).toBeVisible();

  // Assign: the Judge's picker lists both characters, and the plan holds the one chosen.
  await pick(win, g.frontKey).click();
  await expect(win.locator('[data-action="assign"]')).toHaveCount(2);
  await win.locator(`[data-action="assign"][data-actor-id="${g.hand.id}"]`).click();
  await stored(judge, g.party.uuid, "flags.acks-extras.turnPlan").toMatchObject({ [g.hand.id]: { key: "sceneHasty", option: g.frontKey } });
  await expect(win.getByText(S("press.round.one"))).toBeVisible();

  // The Round press resolves it: the front trap's hasty check is recorded found, and shows the hidden trap.
  await win.locator('[data-action="round"]').click();
  await stored(judge, g.place.uuid, THINGS).toContainEqual(layerOf(g.frontId, { done: true, found: true, by: [g.hand.id] }));
  await stored(judge, g.place.uuid, THINGS).toContainEqual(expect.objectContaining({ id: g.backId, state: expect.objectContaining({ shown: true }) }));
  await expect(win.getByText(S("finds.clue", { clue: g.clues.front }), { exact: true })).toBeVisible();
  // Found, the check is no longer offered; the hidden trap's own clue is still unfound.
  await expect(pick(win, g.frontKey)).toHaveCount(0);
  await stored(judge, g.place.uuid, THINGS).not.toContainEqual(layerOf(g.backId, { found: true }));

  // The Turn press spends a turn on the party's clock, and resolves the methodical check assigned: its clue is recorded found.
  await assign(win, g.frontKey, g.hand, "methodical");
  await stored(judge, g.party.uuid, "flags.acks-extras.turnPlan").toMatchObject({ [g.hand.id]: { key: "sceneMethodical", option: g.frontKey } });
  await expect(win.getByText(S("turn.label", { n: 0 }), { exact: true })).toBeVisible();
  await rig(judge, 0);
  await win.locator('[data-action="spend"]').click();
  await stored(judge, g.place.uuid, THINGS).toContainEqual(layerOf(g.frontId, { done: true, found: true, by: [g.hand.id] }, "methodical"));
  await expect(win.getByText(S("finds.clue", { clue: g.clues.turn }), { exact: true })).toBeVisible();
  await expect(win.getByText(S("turn.label", { n: 1 }), { exact: true })).toBeVisible();
  await shut(win);
  await shut(g.sheet);
});

test("a player's seat is shown the scene without the hidden thing, declares its own character and is offered none of the Judge's presses", { annotation: [{ type: "replaces", description: "scene-search-session" }, { type: "replaces", description: "scene-search-screen" }, { type: "replaces", description: "scene-search-keying" }, { type: "replaces", description: "treasure-search" }] }, async ({ judge, player, ledger }) => {
  const g = await ground(judge, ledger);

  // The player's Search here is relayed: the session opens on the Judge's seat with its screen, announced to the table, and no screen opens on the player's.
  const seat = await openSheet(player, g.party.uuid);
  await tab(seat, "mode");
  await seat.locator('[data-action="searchHere"]').click();
  await stored(judge, g.party.uuid, "flags.acks-extras.sceneSearch").toMatchObject({ placeUuid: g.place.uuid, shown: false });
  await card(judge, label("ACKS-FORMATION.request.searchHere"));
  await expect(judge.locator("#chat [data-message-id]").filter({ hasText: label("ACKS-FORMATION.request.searchHere") }).filter({ hasText: g.party.name })).toHaveCount(1);
  const jwin = judge.locator(SCREEN);
  await expect(jwin).toBeVisible();
  await expect(player.locator(SCREEN)).toHaveCount(0);

  // The Judge shows the scene: the player's screen opens by itself, with the front trap alone and none of the Judge's keying or press controls.
  await jwin.locator('[data-action="show"]').click();
  await stored(judge, g.party.uuid, "flags.acks-extras.sceneSearch").toMatchObject({ shown: true });
  const pwin = player.locator(SCREEN);
  await expect(pwin).toBeVisible();
  await expect(entry(pwin, g.frontKey)).toBeVisible();
  await expect(entry(pwin, g.backKey)).toHaveCount(0);
  await expect(pwin.getByText(g.back.name)).toHaveCount(0);
  await expect(pwin.locator('[data-action="show"]')).toHaveCount(0);
  await expect(pwin.locator('[data-action="select"]')).toHaveCount(0);
  await expect(jwin.locator('[data-action="select"]').first()).toBeVisible();
  await expect(entry(jwin, g.backKey)).toBeVisible();

  // Declaring: the picker lists the player's own character only, and the Judge's plan holds it, by the player.
  await expect(pwin.locator(`[data-member-drag][data-actor-id="${g.hand.id}"]`)).toHaveCount(0);
  await expect(jwin.locator(`[data-member-drag][data-actor-id="${g.hand.id}"]`)).toHaveCount(1);
  await pick(pwin, g.frontKey).click();
  await expect(pwin.locator('[data-action="assign"]')).toHaveCount(1);
  await expect(pwin.locator(`[data-action="assign"][data-actor-id="${g.hand.id}"]`)).toHaveCount(0);
  await pwin.locator(`[data-action="assign"][data-actor-id="${g.fighter.id}"]`).click();
  await stored(judge, g.party.uuid, "flags.acks-extras.turnPlan").toMatchObject({ [g.fighter.id]: { key: "sceneHasty", option: g.frontKey, by: g.ids.player } });

  // The player's Round asks the Judge: the table is told, and nothing is resolved.
  await pwin.locator('[data-action="round"]').click();
  await card(judge, label("ACKS-FORMATION.request.askRound"));
  await expect(judge.locator("#chat [data-message-id]").filter({ hasText: label("ACKS-FORMATION.request.askRound") }).filter({ hasText: g.party.name })).toHaveCount(1);
  await stored(judge, g.place.uuid, THINGS).not.toContainEqual(layerOf(g.frontId, { done: true }));

  // The Judge's Round resolves it: the find shows on the player's screen, and so does the thing it revealed.
  await jwin.locator('[data-action="round"]').click();
  await stored(judge, g.place.uuid, THINGS).toContainEqual(layerOf(g.frontId, { done: true, found: true, by: [g.fighter.id] }));
  await expect(pwin.getByText(S("finds.clue", { clue: g.clues.front }), { exact: true })).toBeVisible();
  await expect(entry(pwin, g.backKey)).toBeVisible();
  await expect(pick(pwin, g.frontKey)).toHaveCount(0);

  await shut(pwin);
  await shut(jwin);
  await shut(seat);
  await shut(g.sheet);
});
