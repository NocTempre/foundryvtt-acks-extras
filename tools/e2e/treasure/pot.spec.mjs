/**
 * A treasure pot moves each coin once. The Judge stocks a pot from the Items
 * directory and opens it to the table; the player's seat opens it from the
 * doorway card, turns a card and takes it onto one of its characters, and what
 * left the pot arrives on that character once, on the seat that took and as the
 * Judge's seat stores it. Closing the pot files what nobody took at a place the
 * same way, and a hoard the Judge dealt before opening is not dealt again by
 * the opening. Every name and figure is the test's own; the coin's worth per
 * piece is invented, so nothing here is a printed figure.
 */
import { test, expect, live, label, opens, openSheet, tab, shut, sidebarTab, viewScene, card, dialog, stored, rig, cp, held, units, playerIds, person, tagOf, OWNER, pickFrom } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */

/** A coin's worth per piece and the stack sizes the tests use, all invented. */
const PIECE = 7;
const STACK = 40;
const SECOND_STACK = 25;
const HELD = 3;
const PROVIDER = "flags.acks-extras.storage.provider";
const CARD = "flags.acks-extras.card";
/** @type {(key: string, data?: Record<string, string | number>) => string} */
const T = (key, data) => label(`ACKS-TREASURE.${key}`, data);

/** A money item the Judge's directory lists, of `quantity` pieces worth `PIECE` copper each. */
const coinItem = (ledger, name, quantity) => ledger.create("Item", { name, type: "money", system: { coppervalue: PIECE, quantity } });

/**
 * A new pot from the scene control's tool, on the Judge's seat, tracked so a red run leaves nothing, and the Items
 * directory `stock` drags from, pressed before the pot opens: its window covers the sidebar's tabs. Core answers no
 * tool press while no scene is drawn, and a spec before may leave the seat on a scene it deleted, so the Judge views
 * the test's own scene first.
 * @param {Page} judge
 * @param {import("../play.mjs").Ledger} ledger
 */
async function newPot(judge, ledger) {
  const scene = await ledger.fixture("treasure/pot-scene", "Scene", { name: "Pot scene", width: 1000, height: 1000, tokenVision: false });
  await viewScene(judge, scene.id);
  const directory = await sidebarTab(judge, "items");
  const tool = judge.locator('button[data-tool="acksTreasure"]');
  if (!(await tool.isVisible())) await judge.locator('button[data-action="control"][data-control="tokens"]').click();
  const win = await opens(tool);
  const id = (await win.getAttribute("id")).match(/^PotSheet-Cards-(\w+)$/u)?.[1];
  expect(id, "the pot window's id names its pile").toBeTruthy();
  await ledger.track(`Cards.${id}`, "Cards");
  return { win, uuid: `Cards.${id}`, directory };
}

/** Drag the entry of `item` in the Items `directory` onto the pot's grid and answer the card it made. */
async function stock(directory, win, item) {
  await directory.locator(`[data-entry-id="${item.id}"]`).dragTo(win.locator('[data-accept-drop="pot"]'));
  const made = win.locator("li[data-card-id]").filter({ hasText: item.name });
  await expect(made).toHaveCount(1);
  return made.getAttribute("data-card-id");
}

/** Open the pot to the table and answer the doorway card's message id, tracked. */
async function open(judge, ledger, win, uuid) {
  await win.locator('[data-action="openTable"]').click();
  await card(judge, T("door.title"));
  const door = judge.locator(`#chat [data-message-id]:has([data-pot-uuid="${uuid}"])`).first();
  await expect(door).toBeVisible();
  const id = await door.getAttribute("data-message-id");
  await ledger.track(id, "ChatMessage");
  return id;
}

/** The player's pot window, opened by the doorway card's button. */
async function sit(player, uuid) {
  await card(player, T("door.title"));
  return opens(player.locator(`#chat [data-message-id]:has([data-pot-uuid="${uuid}"]) [data-action="openTable"]`).first());
}

/** Turn the card `id` on the player's window and take it onto `taker`, answering the pick the Take asks. */
async function turnAndTake(player, pwin, id, { taker, bystander }) {
  const slot = pwin.locator(`li[data-card-id="${id}"]`);
  await expect(slot.locator('[data-action="take"]'), "a card face down has no Take").toHaveCount(0);
  await slot.locator('[data-action="flip"]').click();
  await expect(slot.locator('[data-action="take"]')).toBeVisible();
  await slot.locator('[data-action="take"]').click();
  const pick = dialog(player, T("take.title"));
  await expect(pick).toBeVisible();
  await expect(pick.locator(`select[name="actor"] option[value="${bystander.uuid}"]`), "a character the seat does not own is not offered").toHaveCount(0);
  await expect(pick.locator(`select[name="actor"] option[value="${taker.uuid}"]`)).toHaveCount(1);
  await pickFrom(pick.locator('select[name="actor"]'), String(taker.uuid));
  await pick.locator('[data-action="ok"]').click();
  await expect(pick).toHaveCount(0);
  await expect(slot.getByText(T("card.to", { name: taker.actor.name }))).toBeVisible();
}

/** The characters of a taking: the player's taker (already holding some of the coin) and a second one of theirs, and one the player does not own. */
async function cast(judge, ledger, tag, coinName) {
  const ids = await playerIds(judge);
  const mine = { [ids.player]: OWNER };
  const taker = await person(ledger, `Pot taker ${tag}`, { owners: mine });
  await ledger.create("Item", { name: coinName, type: "money", system: { coppervalue: PIECE, quantity: HELD } }, { parent: taker.uuid });
  const spare = await person(ledger, `Pot spare ${tag}`, { owners: mine });
  const bystander = await person(ledger, `Pot bystander ${tag}`);
  return { taker, spare, bystander };
}

test("a coin the player takes arrives on the character once, on both seats", { annotation: { type: "replaces", description: "treasure" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const coinName = `Pot coin ${tag}`;
  const { taker, spare, bystander } = await cast(judge, ledger, tag, coinName);
  const coin = await coinItem(ledger, coinName, STACK);
  const rest = await coinItem(ledger, `Pot rest ${tag}`, SECOND_STACK);
  const { win, uuid, directory } = await newPot(judge, ledger);
  const coinCard = await stock(directory, win, coin);
  const restCard = await stock(directory, win, rest);
  await open(judge, ledger, win, uuid);

  await expect.poll(() => cp(judge, taker.uuid), "the taker's coin at the start, as the Judge's seat stores it").toBe(HELD * PIECE);
  const pwin = await sit(player, uuid);
  await turnAndTake(player, pwin, coinCard, { taker, bystander });

  // Once: the coin the character already held plus the stack, on the seat that took and on the Judge's seat, in one row.
  await expect.poll(() => cp(player, taker.uuid), "coin on the taker, read by the seat that took").toBe((HELD + STACK) * PIECE);
  await expect.poll(() => cp(judge, taker.uuid), "coin on the taker, read by the Judge's seat").toBe((HELD + STACK) * PIECE);
  expect((await held(judge, taker.uuid)).rows, "the taker's coin rows").toBe(1);
  await expect.poll(() => units(judge, taker.uuid, coinName), "pieces of the coin the taker holds").toBe(HELD + STACK);

  // Never lost, never elsewhere: the card is marked with its taker, the other card is untouched and still face down, no other character gained coin.
  await stored(judge, `${uuid}.Card.${coinCard}`, `${CARD}.claimedBy.actorUuid`).toBe(taker.uuid);
  await stored(judge, `${uuid}.Card.${restCard}`, `${CARD}.claimedBy`).toBeNull();
  await expect(pwin.locator(`li[data-card-id="${restCard}"] [data-action="flip"]`)).toBeVisible();
  await expect(pwin.locator(`li[data-card-id="${restCard}"] [data-action="take"]`)).toHaveCount(0);
  await expect(pwin.locator(`li[data-card-id="${coinCard}"] [data-action="take"]`), "a taken card offers no second Take").toHaveCount(0);
  expect(await cp(judge, spare.uuid), "the player's other character").toBe(0);
  expect(await cp(judge, bystander.uuid), "a character the player does not own").toBe(0);
});

test("closing the pot files what nobody took at the place once and leaves the taker's coin alone", { annotation: { type: "replaces", description: "treasure" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const coinName = `Pot coin ${tag}`;
  const { taker, bystander } = await cast(judge, ledger, tag, coinName);
  const place = await ledger.create("Actor", { name: `Pot place ${tag}`, type: "acks-extras.location" });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "storage");
  await sheet.locator('[data-action="holdGoods"]').click();
  await stored(judge, place.uuid, PROVIDER).toBe(true);
  await shut(sheet);

  const coin = await coinItem(ledger, coinName, STACK);
  const rest = await coinItem(ledger, `Pot rest ${tag}`, SECOND_STACK);
  const { win, uuid, directory } = await newPot(judge, ledger);
  const coinCard = await stock(directory, win, coin);
  const restCard = await stock(directory, win, rest);
  const messageId = await open(judge, ledger, win, uuid);
  const pwin = await sit(player, uuid);
  await turnAndTake(player, pwin, coinCard, { taker, bystander });
  await expect.poll(() => cp(judge, taker.uuid)).toBe((HELD + STACK) * PIECE);
  expect(await cp(judge, place.uuid), "the place before the close").toBe(0);

  await win.locator('[data-action="closePot"]').click();
  const pick = dialog(judge, T("close.title"));
  await expect(pick).toBeVisible();
  await pickFrom(pick.locator('select[name="place"]'), place.uuid);
  await pick.locator('[data-action="ok"]').click();
  await stored(judge, uuid, "name").toBeNull();

  // The leftover stack is at the place once; the taken stack is not filed again and the taker still holds what it took.
  await expect.poll(() => cp(judge, place.uuid), "coin filed at the place").toBe(SECOND_STACK * PIECE);
  await expect.poll(() => cp(judge, taker.uuid), "the taker after the close").toBe((HELD + STACK) * PIECE);
  expect(await cp(player, taker.uuid), "the taker, read by the seat that took").toBe((HELD + STACK) * PIECE);

  // The card the doorway was is the record, on both seats: one line to the taker, one to the place.
  for (const page of [judge, player]) {
    const record = page.locator(`#chat [data-message-id="${messageId}"]`);
    await expect(record.getByText(T("record.to", { name: taker.actor.name }))).toHaveCount(1);
    await expect(record.getByText(T("record.to", { name: place.name }))).toHaveCount(1);
    await expect(record.locator("[data-pot-uuid]")).toHaveCount(0);
  }
  await expect(pwin).toHaveCount(0);
  await stored(judge, `${uuid}.Card.${restCard}`, "name").toBeNull();
});

/** @type {(box: import("@playwright/test").Locator, name: string, value: string | number) => Promise<void>} Set the field `name` of a dialog. */
const fill = (box, name, value) => box.locator(`[name="${name}"]`).fill(String(value));

test("special treasure arrives as its goods, on the taker and at the place a pot is put away at", { annotation: { type: "replaces", description: "treasure" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { taker, bystander } = await cast(judge, ledger, tag, `Pot coin ${tag}`);
  const place = await ledger.create("Actor", { name: `Pot place ${tag}`, type: "acks-extras.location" });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "storage");
  await sheet.locator('[data-action="holdGoods"]').click();
  await stored(judge, place.uuid, PROVIDER).toBe(true);
  await shut(sheet);
  const { win, uuid } = await newPot(judge, ledger);
  const ids = [];
  for (const name of [`Pot crates ${tag}`, `Pot rolls ${tag}`]) {
    await win.locator('[data-action="addValue"]').click();
    const add = dialog(judge, T("value.title"));
    await add.locator('select[name="pool"]').selectOption("special");
    await fill(add, "label", name);
    await fill(add, "gp", 5);
    await add.locator('[data-action="ok"]').click();
    const made = win.locator("li[data-card-id]").filter({ hasText: name });
    await made.locator('[data-action="editGoods"]').click();
    const board = dialog(judge, T("goods.edit", { name }));
    await fill(board, "count", 3);
    await fill(board, "worth", 15);
    await fill(board, "weight", 1.5);
    await board.locator('[data-action="once"]').click();
    await expect(made).toContainText(T("card.worth", { gp: "15" }));
    ids.push(await made.getAttribute("data-card-id"));
  }
  await open(judge, ledger, win, uuid);
  const pwin = await sit(player, uuid);
  await turnAndTake(player, pwin, ids[0], { taker, bystander });
  await expect.poll(async () => Number(await units(judge, taker.uuid, `Pot crates ${tag}`)), "pieces on the taker").toBe(3);
  await expect.poll(() => cp(judge, taker.uuid), "no coin is paid beside the goods").toBe(HELD * PIECE);

  await win.locator('[data-action="closePot"]').click();
  const pick = dialog(judge, T("close.title"));
  await pickFrom(pick.locator('select[name="place"]'), place.uuid);
  await pick.locator('[data-action="ok"]').click();
  await expect.poll(async () => Number(await units(judge, place.uuid, `Pot rolls ${tag}`)), "pieces put away at the place").toBe(3);
  expect(await cp(judge, place.uuid), "and no coin").toBe(0);
});

test("a hoard dealt before the pot opens is not dealt again by the opening @corpus", { annotation: [{ type: "replaces", description: "close-treasure" }, { type: "replaces", description: "treasure-deal" }] }, async ({ judge, player, ledger }) => {
  const { win, uuid } = await newPot(judge, ledger);
  await tab(win, "deal");
  await win.locator('[data-action="dealPicker"]').first().click();
  const letters = win.locator('[data-action="dealPick"]:not([disabled])');
  await expect(letters.first()).toBeVisible();
  await letters.first().click();
  await win.locator('[data-action="dealLair"]').click();
  await expect(win.locator('[data-action="dealLair"]')).toHaveAttribute("aria-pressed", "true");
  await rig(judge, 0.025);
  await win.locator('[data-action="dealRun"]').click();
  const cards = win.locator("li[data-card-id]");
  await expect(cards.first(), "the deal made cards").toBeVisible({ timeout: 30_000 });
  const dealt = await cards.count();
  expect(dealt, "cards the deal made").toBeGreaterThan(0);

  await open(judge, ledger, win, uuid);
  await expect(win.locator('[data-action="openTable"]')).toHaveCount(0);
  await expect(cards, "cards on the Judge's window after the opening").toHaveCount(dealt);
  const pwin = await sit(player, uuid);
  await expect(pwin.locator("li[data-card-id]"), "cards the player's window holds").toHaveCount(dealt);
  await expect(pwin.locator('li[data-card-id] [data-action="flip"]')).toHaveCount(dealt);
});
