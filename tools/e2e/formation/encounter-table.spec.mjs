// @ts-check
/**
 * The encounter table of a scene and of a zone, on the Judge's seat and a
 * player's. A Judge sockets a table that leads to two others on a scene, picks
 * its rows by dungeon level, and a met encounter names the creature of the
 * table those rows lead to; the tables' stored data is the same afterwards. A
 * sanctum marked No roll inside that scene rolls nothing and says who set it,
 * and once its socket is cleared the scene's table answers there again. One
 * table read on two scenes keeps each scene's own rows. A row that was deleted, a
 * table that leads back to itself, a link to a table that is gone, a table with
 * no rows, a level no row is set for and a number no row holds each stop the
 * reading, name no creature, say so on a card, and leave the scene's assignments
 * and the window usable. A
 * player's party sheet has no encounter control and a player's write to the
 * scene is refused. In a city the check is the street's own throw: its board
 * keeps the list on the city's map, a hit offers the creature it names, and the street's
 * card opens the board again. Every document is the test's own and is swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toContain: (want: string) => Promise<void>, not: { toBe: (want: unknown) => Promise<void> } }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, uuid: string, data: object) => Promise<string>} refusedWrite
 * @property {(page: Page, name: string) => Promise<Locator>} sidebarTab
 * @property {(judge: Page) => Promise<{player: string}>} playerIds
 */
const { expect, OWNER } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, shut, card, stored, viewScene, wholeOf, removeDoc, refusedWrite, sidebarTab, playerIds } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OBSERVER = 2;
const FLAG = "flags.acks-extras.battlemap";
const HELD = `${FLAG}.encounters`;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const R = (key, data) => label(`ACKS-LIB.tableRows.${key}`, data);
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const U = (key, data) => label(`ACKS-FORMATION.encounterUse.${key}`, data);

const socket = (/** @type {Locator} */ win) => win.locator('[data-bucket="tableChoice"]');
const rowsButton = (/** @type {Locator} */ win) => win.locator("[data-table-rows]").first();
const encounter = (/** @type {Locator} */ sheet) => sheet.locator('[data-action="encounterNow"]').first();
const saveForm = (/** @type {Locator} */ win) => win.locator('button[type="submit"]').click();
/** @typedef {{text: string, link?: string}} Row */
/** A table of one row to a number. */
const makeTable = (/** @type {Ledger} */ ledger, /** @type {string} */ name, /** @type {Row[]} */ rows) => ledger.create("RollTable", {
  name, formula: `1d${rows.length || 1}`, replacement: true,
  results: rows.map(({ text, link }, i) => ({ type: link ? "document" : "text", ...(link ? { name: text, documentUuid: link } : { description: text }), range: [i + 1, i + 1], weight: 1 })),
});

/**
 * A table of two rows, each leading to a table of one creature.
 * @param {Ledger} ledger
 * @param {string} tag
 */
async function tree(ledger, tag) {
  const names = { shallow: `Pale newt ${tag}`, deep: `Blind eel ${tag}` };
  const shallow = await makeTable(ledger, `Shallows ${tag}`, [{ text: names.shallow }]);
  const deep = await makeTable(ledger, `Deeps ${tag}`, [{ text: names.deep }]);
  const root = await makeTable(ledger, `Cistern ${tag}`, [{ text: shallow.name, link: shallow.uuid }, { text: deep.name, link: deep.uuid }]);
  return { names, shallow, deep, root };
}

/** A scene, and a party standing on it. */
async function ground(/** @type {Ledger} */ ledger, /** @type {string} */ tag) {
  const scene = await ledger.create("Scene", { name: `Cistern map ${tag}`, width: 1000, height: 1000, ownership: { default: OBSERVER } });
  const party = await ledger.create("Actor", { name: `Cistern party ${tag}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 500, y: 500 }, { parent: scene.uuid });
  return { scene, party };
}

/** Take the choice named `name` from the list a socket offers. */
async function choose(/** @type {Locator} */ win, /** @type {string} */ name) {
  const list = await opens(socket(win).locator('[data-action="socketList"]'));
  await list.locator("li").filter({ hasText: name }).locator('input[type="radio"]').check();
  await list.locator('button[data-action="ok"]').click();
  await expect(socket(win)).toContainText(name);
}

/** @typedef {(rows: Locator) => Promise<unknown>} Assigning what a hand does in the window that assigns a table's rows */
const byFixed = (/** @type {number} */ number) => async (/** @type {Locator} */ rows) => {
  await rows.locator('select[name="by"]').selectOption("fixed");
  await rows.locator('input[name="fixed"]').fill(String(number));
  await rows.locator('input[name="fixed"]').press("Tab");
};
/** By dungeon level, with a row for each level named: the number the row is rolled on. Each level is taken off the row it starts on. */
const byLevel = (/** @type {Record<string, number>} */ taken) => async (/** @type {Locator} */ rows) => {
  await rows.locator('select[name="by"]').selectOption("dungeonLevel");
  for (const [level, roll] of Object.entries(taken)) {
    const tag = rows.locator(`[data-value="${level}"]`);
    if (await tag.count()) await tag.locator("[data-take-off]").click();
    await expect(tag).toHaveCount(0);
    const line = rows.locator("[data-row]").filter({ has: rows.page().getByRole("cell", { name: String(roll), exact: true }) });
    await line.locator("[data-add]").click();
    await line.locator("[data-add-value]").selectOption(level);
    await expect(line.locator(`[data-value="${level}"]`)).toBeVisible();
  }
};

/**
 * Give a scene its table on its own settings, as a Judge does, and answer the rows kept for it.
 * @param {Page} judge
 * @param {Made} scene
 * @param {Made} table
 * @param {{assigning?: Assigning, level?: number}} [how]
 */
async function setTable(judge, scene, table, { assigning, level } = {}) {
  const config = await openSheet(judge, scene.uuid);
  await choose(config, table.name);
  if (assigning) {
    const rows = await opens(rowsButton(config));
    await assigning(rows);
    await rows.locator('button[data-action="ok"]').click();
    await expect(socket(config)).toContainText(R("assigned"));
  }
  if (level) await config.locator(`input[name="${HELD}.dungeonLevel"]`).fill(String(level));
  await saveForm(config);
  await stored(judge, scene.uuid, `${HELD}.tableUuid`).toBe(table.uuid);
}

/** Meet an encounter with no throw for it, from the board a right click opens. */
async function meet(/** @type {Locator} */ sheet) {
  const board = await opens(encounter(sheet), "right");
  await board.locator('select[name="met"]').selectOption("1");
  await board.locator('button[data-action="once"]').click();
  await expect(board).toHaveCount(0);
}

test("a scene's table is read by the rows assigned on the scene, a sanctum in it rolls nothing, and no table is written to", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { names, shallow, deep, root } = await tree(ledger, tag);
  const tables = [root, shallow, deep];
  const before = await Promise.all(tables.map(({ uuid }) => wholeOf(judge, uuid)));
  const { scene, party } = await ground(ledger, tag);

  // Socket the table on the scene's settings and give level 2 its second row.
  const config = await openSheet(judge, scene.uuid);
  await expect(socket(config)).toContainText(label("ACKS-BATTLEMAP.sceneConfig.encountersEmpty"));
  await shut(config);
  await setTable(judge, scene, root, { assigning: byLevel({ 1: 1, 2: 2 }), level: 2 });
  await stored(judge, scene.uuid, `${HELD}.tableRows`).toContain("dungeonLevel");

  // A met encounter goes through the assigned row to that table's creature.
  const sheet = await openSheet(judge, party.uuid);
  await meet(sheet);
  await expect(await card(judge, names.deep)).toBeVisible();
  await expect(await card(judge, names.shallow)).toHaveCount(0);

  // The sanctum: No roll from the same socket, on a zone around the party.
  const region = await ledger.create("Region", { name: `Shrine ${tag}`, shapes: [{ type: "rectangle", x: 400, y: 400, width: 300, height: 300, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const zone = await ledger.create("RegionBehavior", { name: `Shrine ${tag}`, type: "acks-extras.encounterZone" }, { parent: region.uuid });
  const zoneSheet = await openSheet(judge, zone.uuid);
  await choose(zoneSheet, R("noRoll"));
  await saveForm(zoneSheet);
  await stored(judge, zone.uuid, "system.noRoll").toBe(true);
  await encounter(sheet).click();
  const quiet = await card(judge, U("setBy.zone", { name: region.name }));
  await expect(quiet).toContainText(U("noRoll"));

  // Emptied, the zone says nothing and the scene's table answers there.
  const again = await openSheet(judge, zone.uuid);
  await socket(again).locator('[data-action="socketClear"]').click();
  await expect(socket(again)).toContainText(U("zoneEmpty"));
  await saveForm(again);
  await stored(judge, zone.uuid, "system.noRoll").toBe(false);
  const board = await opens(encounter(sheet), "right");
  await expect(board).toContainText(U("from.scene", { name: scene.name }));
  await expect(socket(board)).toContainText(root.name);
  await shut(board);

  expect(await Promise.all(tables.map(({ uuid }) => wholeOf(judge, uuid)))).toEqual(before);
});

test("one table on two scenes keeps each scene's own rows, and a roll once is kept on neither", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { names, root } = await tree(ledger, tag);
  const first = await ground(ledger, `${tag} one`);
  const second = await ground(ledger, `${tag} two`);
  await setTable(judge, first.scene, root, { assigning: byFixed(1) });
  await setTable(judge, second.scene, root, { assigning: byFixed(2) });
  const kept = (/** @type {number} */ number) => JSON.stringify([{ table: root.uuid, by: "fixed", fixed: number }]);
  const one = await openSheet(judge, first.party.uuid);
  await meet(one);
  await expect(await card(judge, names.shallow)).toBeVisible();
  await expect(await card(judge, names.deep)).toHaveCount(0);

  // Changed for one roll on the first scene: the second row, and nothing kept.
  const board = await opens(encounter(one), "right");
  const rows = await opens(rowsButton(board));
  await byFixed(2)(rows);
  await rows.locator('button[data-action="ok"]').click();
  await expect(rows).toHaveCount(0);
  await board.locator('select[name="met"]').selectOption("1");
  await board.locator('button[data-action="once"]').click();
  await expect(await card(judge, names.deep)).toBeVisible();
  await stored(judge, first.scene.uuid, `${HELD}.tableRows`).toBe(kept(1));
  await stored(judge, second.scene.uuid, `${HELD}.tableRows`).toBe(kept(2));
});

/**
 * What stops a reading: the line the card shows, the figures in it, how the
 * scene uses the table, and what goes missing after it was set.
 * @type {{name: string, key: string, data?: Record<string, unknown>, rows?: number, how?: {assigning?: Assigning, level?: number}, lost?: "row" | "link"}[]}
 */
const STOPS = [
  { name: "an assigned row that was deleted", key: "rowGone", data: { value: "1" }, rows: 2, how: { assigning: byLevel({ 1: 3 }), level: 1 }, lost: "row" },
  { name: "a link to a table that is gone", key: "linkGone", rows: 1, lost: "link" },
  { name: "a table with no rows", key: "empty", rows: 0 },
  { name: "a level no row is set for", key: "noRow", data: { fact: U("fact.dungeonLevel"), value: "3" }, rows: 2, how: { assigning: byLevel({ 1: 1, 2: 2 }), level: 3 } },
  { name: "a number no row holds", key: "fixedOutside", data: { number: 9 }, rows: 1, how: { assigning: byFixed(9) } },
];
for (const { name, key, data = {}, rows = 0, how = {}, lost } of STOPS) {
  test(`${name} stops the reading, names nothing met, and changes nothing`, { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const told = `Mud crab ${tag}`;
    const end = await makeTable(ledger, `Drain ${tag}`, [{ text: told }]);
    const root = await makeTable(ledger, `Culvert ${tag}`, Array.from({ length: rows }, () => (lost === "link" ? { text: told, link: end.uuid } : { text: told })));
    const last = lost === "row" ? await ledger.create("TableResult", { type: "text", description: told, range: [3, 3], weight: 1 }, { parent: root.uuid }) : end;
    const { scene, party } = await ground(ledger, tag);
    await setTable(judge, scene, root, how);
    if (lost) await removeDoc(judge, last.uuid);
    const before = [await wholeOf(judge, root.uuid), await wholeOf(judge, scene.uuid)];
    const sheet = await openSheet(judge, party.uuid);
    await meet(sheet);
    const said = await card(judge, R(`fault.${key}`, { table: root.name, row: told, ...data }));
    await expect(said).toContainText(R("fault.byHand"));
    expect([await wholeOf(judge, root.uuid), await wholeOf(judge, scene.uuid)]).toEqual(before);
    // The board still opens, on the same table.
    const board = await opens(encounter(sheet), "right");
    await expect(socket(board)).toContainText(root.name);
    await shut(board);
  });
}

test("a city's check opens the board on the city's own list, and its creature is offered for the map", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const thief = await ledger.create("Actor", { name: `Quay lurker ${tag}`, type: "monster" });
  const crab = await ledger.create("Actor", { name: `Quay crab ${tag}`, type: "monster" });
  const list = await makeTable(ledger, `Quayside ${tag}`, [{ text: thief.name, link: thief.uuid }]);
  const other = await makeTable(ledger, `Low tide ${tag}`, [{ text: crab.name, link: crab.uuid }]);
  const scene = await ledger.create("Scene", { name: `Quay map ${tag}`, width: 1000, height: 1000 });
  await viewScene(judge, scene.id);
  await judge.locator(`#scene-navigation [data-scene-id="${scene.id}"] button[data-system]`).click();
  await judge.locator("#context-menu li").filter({ hasText: label("ACKS-BATTLEMAP.system.settlement") }).click();
  await stored(judge, scene.uuid, `${FLAG}.mapSystem`).toBe("settlement");
  const party = await ledger.create("Actor", { name: `Quay party ${tag}`, type: "acks-extras.party" });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 500, y: 500 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, party.uuid);
  const first = await opens(encounter(sheet), "right");
  await choose(first, list.name);
  await first.locator('select[name="met"]').selectOption("1");
  await first.locator('button[data-action="save"]').click();
  await stored(judge, scene.uuid, `${FLAG}.incidents.tableUuid`).toBe(list.uuid);
  // Save changes keeps the table and throws nothing.
  await meet(sheet);
  await expect((await card(judge, thief.name)).locator('[data-action="acks-extras-met-place"]')).toBeVisible();

  // The street's card opens the board again; another table answers once and is not kept.
  const said = await card(judge, label("ACKS-FORMATION.settlement.card.checkTitle"));
  const again = await opens(said.getByRole("button", { name: label("ACKS-FORMATION.settlement.card.choose") }));
  await expect(socket(again)).toContainText(list.name);
  await expect(again).toContainText(U("from.scene", { name: scene.name }));
  await choose(again, other.name);
  await again.locator('button[data-action="once"]').click();
  await expect((await card(judge, crab.name)).locator('[data-action="acks-extras-met-place"]')).toBeVisible();
  await stored(judge, scene.uuid, `${FLAG}.incidents.tableUuid`).toBe(list.uuid);
});

test("a table that leads back to itself stops, and says so", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const ring = await makeTable(ledger, `Ring ${tag}`, [{ text: "Round" }]);
  await ledger.create("TableResult", { type: "document", name: ring.name, documentUuid: ring.uuid, range: [1, 1], weight: 1 }, { parent: ring.uuid });
  const { scene, party } = await ground(ledger, tag);
  await setTable(judge, scene, ring);
  const sheet = await openSheet(judge, party.uuid);
  await meet(sheet);
  await expect(await card(judge, R("fault.loop", { table: ring.name }))).toBeVisible();
});

test("a player has no encounter control, and a player's write to the scene's table is refused", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { root } = await tree(ledger, tag);
  const { scene, party } = await ground(ledger, tag);
  await setTable(judge, scene, root);
  // A party is seen by the players of its members, so theirs joins it, dropped on its sheet.
  const { player: seat } = await playerIds(judge);
  const member = await ledger.create("Actor", { name: `Cistern scout ${tag}`, type: "character", ownership: { default: 0, [seat]: OWNER } });
  const board = await openSheet(judge, party.uuid);
  await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${member.id}"]`).dragTo(board);
  await stored(judge, party.uuid, `ownership.${seat}`).toBe(OWNER);
  await shut(board);
  const sheet = await openSheet(player, party.uuid);
  await expect(sheet).toContainText(party.name);
  await expect(encounter(sheet)).toHaveCount(0);
  expect(await refusedWrite(player, scene.uuid, { [HELD]: { noRoll: true } })).toBe("permission");
  await stored(judge, scene.uuid, `${HELD}.tableUuid`).toBe(root.uuid);
  await stored(judge, scene.uuid, `${HELD}.noRoll`).not.toBe(true);
});
