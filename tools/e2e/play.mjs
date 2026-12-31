// @ts-check
/**
 * What the walks of play at the table share: the module's own test helpers with
 * their types, a scene with bodies on it, a fight set to a round, dice that show
 * the faces a rule asks about, and the board a right click opens. Every figure a
 * walk states is its own.
 */
import { expect } from "@playwright/test";
import * as clients from "./clients.mjs";
import { blocked as blocks } from "./env.mjs";
import * as helpers from "./helpers.mjs";
import { shot } from "./shot.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ parent: string }} Under */
/** @typedef {{ create: (kind: string, data: object, options?: Under) => Promise<Made>, track: (uuid: string, kind: string) => unknown, sweepTracked: (options: { only: string[] }) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toBeNull: () => Promise<void>, toBeGreaterThan: (than: number) => Promise<void>, toBeLessThan: (than: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toContain: (want: unknown) => Promise<void> }} Polled */
/** @typedef {Polled & { not: Polled }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(reason: string) => never} blocked
 * @property {() => string} tagOf
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(app: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(text: string) => string | RegExp} pagedText
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, scope: string, key: string) => Asked} storedSetting
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{ uuid: string, name: string, pack: string | null, at: Record<string, unknown> }[]>} indexRows
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{ uuid: string, name: string, pack: string | null, at: Record<string, unknown> }[]>} actorRows
 * @property {(page: Page, tokenId: string) => Promise<{ x: number, y: number }>} tokenPoint
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(field: Locator, want: string | { label: string } | { index: number }) => Promise<unknown>} pickFrom
 * @property {(page: Page) => Promise<Locator>} settingsMenus
 * @property {(sheet: Locator) => Promise<void>} editing
 * @property {(page: Page, days?: number) => Promise<void>} advanceDay
 * @property {(page: Page, layer: "walls" | "tokens", id: string) => Promise<void>} select
 * @property {(page: Page) => Promise<void>} rejoin
 * @property {(page: Page, uuid: string, data: object) => Promise<string>} refusedWrite
 * @property {(page: Page, tokenId: string, name: string) => Promise<number>} glyphParts
 * @property {(win: Locator) => Promise<void>} drawnOut
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(win: Locator, across: number) => Promise<void>} dragTitle
 */

export const {
  blocked, tagOf, playerIds, label, openSheet, tab, opens, shut, card, dialog, pagedText, sidebarTab, viewScene, stored, storedSetting, putSetting, coreLabel, indexRows, actorRows,
  tokenPoint, fillSocket, pickFrom, settingsMenus, editing, advanceDay, rejoin, select, refusedWrite, glyphParts, drawnOut, wholeOf, dragTitle,
} = /** @type {Helpers} */ (/** @type {unknown} */ ({ ...clients, ...helpers, blocked: blocks }));

/** Foundry's ownership levels, token dispositions and the two ways a token faces here. */
export const [NONE, OBSERVER, OWNER] = [0, 2, 3];
export const [HOSTILE, FRIENDLY] = [-1, 1];
export const [LEFT, RIGHT] = [90, 270];
/** @typedef {{ update: (data: object, options?: object) => Promise<unknown>, delete: () => Promise<unknown>, move: (to: object, options: object) => Promise<unknown>, toggleStatusEffect: (id: string, how: { active: boolean }) => Promise<unknown>, statuses: Set<string>, setTarget: (on: boolean, how: { releaseOthers: boolean }) => void }} Doc */
/** @typedef {{ fromUuidSync: (uuid: string) => Doc, canvas: { ready: boolean, loading: boolean, scene?: { id: string }, tokens: { get: (id: string) => Doc | undefined } }, game: { scenes: { get: (id: string) => { view: () => Promise<unknown> } | undefined }, time: { advance: (by: number) => Promise<number> }, user: { targets: { size: number } } }, CONFIG: { Dice: { randomUniform: () => number } }, __acksUniform?: () => number, foundry: { utils: { getProperty: (of: object, at: string) => unknown } } }} World */

/** @type {(page: Page, list: [number, number][]) => Promise<void>} The next dice this seat rolls show these faces, `[face, sides]` in the order they are thrown; every die after them shows its highest. The test's end puts the dice back. */
export const faces = (page, list) => page.evaluate((next) => {
  const on = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  on.__acksUniform ??= on.CONFIG.Dice.randomUniform;
  const left = next.map(([face, sides]) => 1 - (face - 0.5) / sides);
  on.CONFIG.Dice.randomUniform = () => left.shift() ?? 0;
}, list);

/** @type {(page: Page, uuid: string, change: object) => Promise<void>} Write a document from this seat, a state a walk starts from. */
export const put = (page, uuid, change) => page.evaluate(async ([ref, data]) => {
  await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref).update(data);
}, /** @type {[string, object]} */ ([uuid, change]));

/** @type {(page: Page, uuid: string) => Promise<void>} Delete a document of the walk's own from this seat. */
export const erase = (page, uuid) => page.evaluate(async (ref) => {
  await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref).delete();
}, uuid);

/** @type {(page: Page, uuid: string, at: string) => Promise<unknown>} A figure of a document as this seat works it out, beside what is stored (`stored`). */
export const worked = (page, uuid, at) => page.evaluate(([ref, key]) => {
  const { fromUuidSync, foundry: api } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  return /** @type {unknown} */ (JSON.parse(JSON.stringify(api.utils.getProperty(fromUuidSync(ref ?? ""), key ?? "") ?? null)));
}, [uuid, at]);

/** @type {(page: Page, uuid: string) => Promise<string[]>} The statuses an actor is under. */
export const statuses = (page, uuid) => page.evaluate((ref) => [.../** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref).statuses], uuid);

/** @type {(page: Page, uuid: string, status: string, active?: boolean) => Promise<void>} Put a status on an actor, or take it off, as the token's menu does. */
export const marked = (page, uuid, status, active = true) => page.evaluate(async ([ref, id, on]) => {
  await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(String(ref)).toggleStatusEffect(String(id), { active: Boolean(on) });
}, [uuid, status, active]);

/** @type {(page: Page, tokenId: string) => Promise<void>} Mark a token as this seat's one target. */
export const target = (page, tokenId) => page.evaluate((id) => {
  const { canvas } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  canvas.tokens.get(id)?.setTarget(true, { releaseOthers: true });
}, tokenId);

/** @type {(page: Page, tokenIds: string[]) => Promise<void>} Mark these tokens, and no others, as this seat's targets. */
export const targets = (page, tokenIds) => page.evaluate((ids) => {
  const { canvas } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  for (const [i, id] of ids.entries()) canvas.tokens.get(id)?.setTarget(true, { releaseOthers: i === 0 });
}, tokenIds);

/** @type {(page: Page, uuid: string, to: { x: number, y: number }, action?: string) => Promise<void>} Drag a token to a point of its scene by a kind of movement. */
export const drag = (page, uuid, to, action = "walk") => page.evaluate(async ([ref, at, how]) => {
  await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref).move({ ...at, action: how }, { method: "dragging", autoRotate: false });
}, /** @type {[string, { x: number, y: number }, string]} */ ([uuid, to, action]));

/** @type {(page: Page, uuid: string, name: string) => Promise<number>} How many of the thing named `name` an actor carries, its stacks summed. */
export async function countOf(page, uuid, name) {
  const held = await itemsOf(page, uuid);
  return held.filter((item) => item.name === name).reduce((sum, { system }) => sum + (system.quantity ?? 1), 0);
}

/** @type {(page: Page, days: number) => Promise<void>} Move the world's clock on by whole days. */
export async function days(page, n) {
  for (let day = 0; day < n; day++) await advanceDay(page);
}

/** @type {(page: Page, sceneId: string) => Promise<void>} A player goes to a scene, as a press on its name in the navigation bar does. */
export async function visit(page, sceneId) {
  await page.waitForFunction(() => !(/** @type {World} */ (/** @type {unknown} */ (globalThis)).canvas.loading));
  await page.evaluate(async (id) => {
    await /** @type {World} */ (/** @type {unknown} */ (globalThis)).game.scenes.get(id)?.view();
  }, sceneId);
  await expect.poll(() => page.evaluate((id) => {
    const { canvas } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
    return canvas.ready && !canvas.loading && canvas.scene?.id === id;
  }, sceneId), { timeout: 30_000 }).toBe(true);
}

const SAVES = { death: { value: 15 }, implements: { value: 15 }, paralysis: { value: 15 }, blast: { value: 15 }, spell: { value: 15 } };

/** @type {(ledger: Ledger, name: string, system?: object, more?: object) => Promise<Made>} A character every seat owns, its figures the walk's own. */
export const person = (ledger, name, system = {}, more = {}) => ledger.create("Actor", {
  name, type: "character", ownership: { default: OWNER },
  system: { hp: { value: 20, max: 20, bhr: "1d6" }, fight: { healingrate: "1d6" }, attack: { throw: 10 }, details: { level: 1 }, saves: SAVES, ...system }, ...more,
});

/** @type {(ledger: Ledger, name: string, system?: object, extras?: object) => Promise<Made>} A creature only the Judge owns. */
export const beast = (ledger, name, system = {}, extras = {}) => ledger.create("Actor", {
  name, type: "monster", flags: { "acks-extras": { extras } }, system: { hp: { value: 30, max: 30 }, ac: { value: 0 }, saves: SAVES, ...system },
});

/** @typedef {{ actor: Made, column: number, row?: number, side?: number, faces?: number, width?: number, height?: number }} Body */

/** @type {(judge: Page, ledger: Ledger, name: string, bodies: Body[]) => Promise<{ scene: Made, tokens: Made[] }>} A square grid of 5 ft with these bodies on it, the Judge looking at it with the chat open. */
export async function field(judge, ledger, name, bodies) {
  const scene = await ledger.create("Scene", { name, width: 2400, height: 1600, grid: { type: 1, size: 100, distance: 5, units: "ft" }, tokenVision: false, ownership: { default: OBSERVER } });
  /** @type {Made[]} */
  const tokens = [];
  for (const { actor, column, row = 5, side = HOSTILE, faces: rotation = RIGHT, width = 1, height = 1 } of bodies) {
    tokens.push(await ledger.create("Token", { name: actor.name, actorId: actor.id, actorLink: true, displayName: 50, x: column * 100, y: row * 100, disposition: side, rotation, width, height }, { parent: scene.uuid }));
  }
  await viewScene(judge, scene.id);
  await sidebarTab(judge, "chat");
  return { scene, tokens };
}

/** @type {(judge: Page, ledger: Ledger, ground: { scene: Made, tokens: Made[] }, actors: Made[]) => Promise<Made>} A fight of these actors in their tokens' order, in its first round with the first one up. */
export async function fight(judge, ledger, { scene, tokens }, actors) {
  const combat = await ledger.create("Combat", { scene: scene.id, active: true });
  for (const [at, actor] of actors.entries()) {
    const token = tokens.find(({ name }) => name === actor.name);
    await ledger.create("Combatant", { tokenId: token?.id, sceneId: scene.id, actorId: actor.id, initiative: 9 - at }, { parent: combat.uuid });
  }
  await turn(judge, combat, 1, 0);
  return combat;
}

/** @type {(judge: Page, combat: Made, round: number, at: number) => Promise<void>} Take a fight to a round and to who is up in it. */
export const turn = (judge, combat, round, at) => put(judge, combat.uuid, { round, turn: at });

/** @type {(page: Page, text?: string | RegExp) => Locator} The chat cards of a seat, those that show `text` where it is named, its pages linked or not. */
export const chat = (page, text) => {
  const all = page.locator("#chat [data-message-id]");
  return text === undefined ? all : all.filter({ hasText: typeof text === "string" ? pagedText(text) : text });
};

/** @type {(page: Page, text: string | RegExp, act: () => Promise<unknown>, cards?: number) => Promise<Locator>} Do `act` and answer the one card it adds that shows `text`, or the last where it adds `cards` of them. */
export async function posts(page, text, act, cards = 1) {
  const before = await chat(page, text).count();
  await act();
  await expect(chat(page, text)).toHaveCount(before + cards);
  return chat(page, text).last();
}

/** @type {(page: Page, act: () => Promise<unknown>, text?: string | RegExp) => Promise<void>} Do `act` and see that no card (that shows `text`) comes of it. */
export async function postsNothing(page, act, text) {
  const before = await chat(page, text).count();
  await act();
  // An absence has no event to wait for: a card of the same press comes well within this.
  const until = Date.now() + 1500;
  /** @type {number[]} */
  const seen = [];
  await expect.poll(async () => {
    seen.push(await chat(page, text).count());
    return Date.now() > until;
  }).toBe(true);
  expect(Math.max(...seen)).toBe(before);
}

/** @type {(page: Page, text: string) => Locator} What the seat was told in a notice that holds `text`. */
export const told = (page, text) => page.locator("#notifications li").filter({ hasText: text });

/** The buttons of a card that owes a throw or a verdict, and the ones that apply an attack's damage and take it back. */
export const PRESS = Object.freeze({
  roll: '[data-action="itemRun.roll"]', failed: '[data-action="itemRun.declare"][data-declared="false"]', passed: '[data-action="itemRun.declare"][data-declared="true"]', undo: '[data-action="itemRun.undo"]',
  apply: '[data-action="libAttackApply"]', takeBack: '[data-action="libAttackUndo"]',
});

/** @type {(ledger: Ledger, actor: Made, name: string, damage: string, system?: object) => Promise<Made>} A weapon in hand. */
export const weapon = (ledger, actor, name, damage, system = {}) => ledger.create("Item", { name, type: "weapon", system: { equipped: true, melee: true, missile: false, damage: { base: { formula: damage } }, ...system } }, { parent: actor.uuid });

/** @type {(page: Page, uuid: string) => Promise<Locator>} A creature's full sheet, by the press on the small card its actor opens on. */
export async function fullSheet(page, uuid) {
  const small = await openSheet(page, uuid);
  await small.locator('[data-action="fcOpenFull"]').last().click();
  const full = page.locator(`[id*="${uuid.split(".").at(-1)}"]`).filter({ has: page.locator('[data-action="tab"][data-tab="statblock"]') });
  await expect(full).toBeVisible();
  return full;
}

/** @type {(page: Page, uuid: string, id: string, on?: string) => Promise<Locator>} The row `id` of a sheet's rolls: a character's Rolls tab, a creature's Statblock on its full sheet, or an item's own. */
export async function rollRow(page, uuid, id, on = "rolls") {
  const sheet = await (on === "statblock" ? fullSheet : openSheet)(page, uuid);
  await tab(sheet, on);
  return sheet.locator(`[data-action="roll"][data-roll="${id}"]`).first();
}

/** @type {(open: Locator) => Promise<number>} What the attack window adds to the die, every row counted. */
export async function added(open) {
  const said = await open.locator(".attack-throw-preview__formula").first().innerText();
  // Each row is a sign and a figure after the die: "1d20 - 4 - 2".
  const [, ...rows] = said.slice(said.indexOf("1d20")).replaceAll(/\s/gu, "").replaceAll("\u{2212}", "-").split(/(?=[+-])/u);
  return rows.reduce((sum, row) => sum + Number(row), 0);
}

/** @type {(page: Page, open: Locator, list?: [number, number][]) => Promise<void>} Throw what the attack window holds, on these faces. */
export async function throwIt(page, open, list = []) {
  const before = await chat(page).count();
  await faces(page, list);
  await open.locator('button[type="submit"]').click();
  await expect.poll(() => chat(page).count()).toBeGreaterThan(before);
}

const ONCE = label("ACKS-LIB.throwDialog.once");
const SAVE = label("ACKS-LIB.throwDialog.save");

/** @type {(control: Locator) => Promise<Locator>} Right click a control that throws: the board of its figures opens. */
export async function board(control) {
  const open = await opens(control, "right");
  await expect(open.getByRole("button", { name: ONCE })).toBeVisible();
  return open;
}
/** @type {(open: Locator) => Promise<void>} Throw once with what the board holds. */
export async function rollOnce(open) {
  await open.getByRole("button", { name: ONCE }).click();
  await expect(open).toHaveCount(0);
}
/** @type {(open: Locator) => Promise<void>} Keep what the board holds, and throw nothing. */
export async function saveChanges(open) {
  await open.getByRole("button", { name: SAVE }).click();
  await expect(open).toHaveCount(0);
}
/** @type {(open: Locator, change: number, row?: number) => Promise<{ from: number, to: number }>} Move the modifier of one of a board's rows; the figures before and after. */
export async function moveModifier(open, change, row = 0) {
  const box = open.locator(`input[name="modifier.${row}"]`);
  const from = Number(await box.inputValue());
  await box.fill(String(from + change));
  return { from, to: from + change };
}
/** @type {(from: number, to: number) => string} The line a card carries where a board's modifier was changed. */
export const changedLine = (from, to) => label("ACKS-LIB.throwDialog.changedModifier", { from: signed(from), to: signed(to) });
/** @type {(n: number) => string} A figure with its sign, as the module's cards print it. */
export const signed = (/** @type {number} */ n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

/** @type {(judge: Page, ledger: Ledger, name: string, people: Made[], more?: object) => Promise<Made & { sheet: Locator }>} A party filled by dragging its people on, its sheet open on the Order tab. */
export async function party(judge, ledger, name, people, more = {}) {
  const made = await ledger.create("Actor", { name, type: "acks-extras.party", ownership: { default: OBSERVER }, ...more });
  // The Judge's client gives a new party its record a moment after the party is made.
  await stored(judge, made.uuid, "flags.acks-extras.formationId").not.toBe(null);
  const sheet = await openSheet(judge, made.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  for (const actor of people) {
    await directory.locator(`[data-entry-id="${actor.id}"]`).dragTo(sheet);
    await expect(sheet.locator(`li[data-actor-id="${actor.id}"]`)).toBeVisible();
  }
  return { ...made, sheet };
}

/** @type {(page: Page) => Promise<number>} The world's clock, in seconds. */
export const worldTime = (page) => page.evaluate(() => /** @type {{ game: { time: { worldTime: number } } }} */ (/** @type {unknown} */ (globalThis)).game.time.worldTime);

/** @type {(judge: Page, changes: Record<string, unknown>, run: () => Promise<unknown>) => Promise<void>} Run with some of the module's settings at these values, and put them back after. */
export async function withSettings(judge, changes, run) {
  /** @type {[string, unknown][]} */
  const was = [];
  try {
    for (const [key, value] of Object.entries(changes)) was.push([key, await putSetting(judge, "acks-extras", key, value)]);
    await run();
  } finally {
    for (const [key, value] of was) await putSetting(judge, "acks-extras", key, value);
  }
}

/** @type {(info: import("@playwright/test").TestInfo, name: string, at: Locator) => Promise<void>} Keep a picture of a window with the test, for the rows an eye has to judge. */
export async function picture(info, name, at) {
  const file = await shot(at, info.outputPath(`${name}.png`));
  await info.attach(name, { path: file, contentType: "image/png" });
}

/** @type {(judge: Page, key: string, run: (on: boolean) => Promise<unknown>) => Promise<void>} Run the same deed with an automation's switch off, then with it on: the second says the first one's silence is the switch's. */
export async function switched(judge, key, run) {
  await withSettings(judge, { [key]: false }, () => run(false));
  await withSettings(judge, { [key]: true }, () => run(true));
}

/** @type {(open: Locator, figure: number) => Promise<void>} Type a modifier into the attack window's own field and see the throw take it: what every switched-off row says to do. */
export async function typesModifier(open, figure) {
  const before = await added(open);
  const box = open.locator('[name="situational"]');
  await box.fill(String(figure));
  await box.press("Tab");
  await expect.poll(() => added(open)).toBe(before + figure);
}

/** @type {(page: Page, post: Locator, text: string) => Promise<Locator>} Right click a chat card: the entry of the chat's own menu that reads `text`. */
export async function menuEntry(page, post, text) {
  await post.click({ button: "right" });
  await expect(page.locator("#context-menu")).toBeVisible();
  return page.locator("#context-menu li").filter({ hasText: text });
}

/**
 * Walk one throw that has a board: a click throws at once; a right click opens the board, Roll once
 * names its change, Save changes posts nothing, and the next click carries the saved figure.
 * @param {Page} page
 * @param {() => Locator} control
 * @param {{ text: string, again?: () => Promise<unknown>, names?: boolean, cards?: number }} how  what its card shows, what puts the throw due again, false for `names` where a card keeps its figures to itself, and how many cards a throw posts, the throw's own last
 * @returns {Promise<number>} the modifier as worked out, which every card measures a change from, a saved one counted
 */
export async function throughBoard(page, control, { text, again = () => Promise.resolve(), names = true, cards = 1 }) {
  await posts(page, text, () => control().click(), cards);
  await again();
  const first = await board(control());
  const { from, to } = await moveModifier(first, 2);
  const once = await posts(page, text, () => rollOnce(first), cards);
  if (names) await expect(once).toContainText(changedLine(from, to));
  await again();
  const second = await board(control());
  await expect(second.locator('input[name="modifier.0"]')).toHaveValue(String(from));
  const saved = await moveModifier(second, 3);
  await postsNothing(page, () => saveChanges(second), text);
  const later = await posts(page, text, () => control().click(), cards);
  if (names) await expect(later).toContainText(changedLine(saved.from, saved.to));
  await again();
  const third = await board(control());
  await expect(third.locator('input[name="modifier.0"]')).toHaveValue(String(saved.to));
  await shut(third);
  return from;
}

/** @type {(page: Page, made: Made & { sheet: Locator }, kind: string, setup?: Record<string, number>) => Promise<(actor: Made) => Locator>} Begin a crossing on the party's Crossing tab, its figures typed; answers each member's row. */
export async function crossing(page, { uuid, sheet }, kind, setup = {}) {
  await tab(sheet, "crossing");
  const end = sheet.locator('[data-action="crossingEnd"]');
  if (await end.count()) await end.click();
  await sheet.locator('select[data-pick="crossing-kind"]').selectOption(kind);
  await sheet.locator('[data-action="crossingBegin"]').click();
  await expect(end).toBeVisible();
  for (const [name, value] of Object.entries(setup)) {
    const box = sheet.locator(`input[name="crossing.${name}"]`);
    await box.fill(String(value));
    await box.press("Tab");
    await expect.poll(async () => Number(await worked(page, uuid, `flags.acks-extras.crossing.${name}`))).toBe(value);
  }
  return (actor) => sheet.locator(`.acks-extras-crossing-row[data-press-home="${actor.id}"]`);
}

/** @type {(page: Page, group: Made, actor: Made) => Promise<void>} Take a member's place in a crossing back to where nobody has thrown yet. */
export const backToStart = (page, group, actor) => page.evaluate(async ([ref, id]) => {
  const { fromUuidSync, foundry } = /** @type {World & { foundry: { data: { operators: { ForcedDeletion: new () => object } } } }} */ (/** @type {unknown} */ (globalThis));
  await fromUuidSync(ref).update({ [`flags.acks-extras.crossing.members.${id}`]: new foundry.data.operators.ForcedDeletion() });
}, /** @type {const} */ ([group.uuid, actor.id]));

/** @type {(page: Page, control: Locator) => Promise<void>} A control whose throw has no figures to change: a right click opens nothing and posts nothing. */
export async function noBoard(page, control) {
  const windows = page.locator("dialog.application, .application.dialog");
  const before = await windows.count();
  await postsNothing(page, () => control.click({ button: "right" }));
  await expect(windows).toHaveCount(before);
}

/** @type {(page: Page, doc: string, table: string) => Promise<Record<string, unknown> | null>} A table the world holds from an import, or null where it holds none. */
export const printed = (page, doc, table) => page.evaluate(async ([from, id]) => {
  /** @type {unknown} */
  const held = await import("/modules/acks-extras/scripts/lib/tables.mjs");
  const { ensure, optTable } = /** @type {{ ensure: (doc: string) => Promise<unknown>, optTable: (doc: string, table: string) => Record<string, unknown> | null }} */ (held);
  await ensure(from);
  return optTable(from, id);
}, /** @type {const} */ ([doc, table]));

/** @type {(page: Page, doc: string, table: string, data: unknown) => Promise<unknown>} Write a table of the rules compendium as the Judge does by hand, blank where `data` is null, and answer what it held. */
export const setRulesTable = (page, doc, table, data) => page.evaluate(async ([to, id, now]) => {
  /** @type {unknown} */
  const tables = await import("/modules/acks-extras/scripts/location/table-import.mjs");
  const { readTable, setTable } = /** @type {{ readTable: (doc: string, table: string) => Promise<unknown>, setTable: (doc: string, table: string, data: unknown) => Promise<boolean> }} */ (tables);
  const was = await readTable(to, id);
  await setTable(to, id, now);
  return was;
}, /** @type {const} */ ([doc, table, data]));

/** @type {(page: Page, member: Made, travel: Record<string, unknown>) => Promise<void>} Set where and how the party of `member` travels, each group of settings over the one it has. */
export const travels = (page, member, travel) => page.evaluate(async ([ref, change]) => {
  /** @type {unknown} */
  const held = await import("/modules/acks-extras/scripts/formation/formation-model.mjs");
  /** @typedef {{ travel?: Record<string, unknown> }} Way */
  const { getFormationForActor, patchFormation } = /** @type {{ getFormationForActor: (actorId: string) => { id: string }, patchFormation: (id: string, run: (way: Way) => void) => Promise<unknown> }} */ (held);
  const { id } = getFormationForActor(/** @type {{ fromUuidSync: (uuid: string) => { id: string } }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref).id);
  await patchFormation(id, (way) => {
    const now = way.travel ?? {};
    way.travel = { ...now, ...Object.fromEntries(Object.entries(change).map(([key, value]) => [key, typeof value === "object" ? { .../** @type {object | undefined} */ (now[key]), ...value } : value])) };
  });
}, /** @type {const} */ ([member.uuid, travel]));

/** @typedef {{ name: string, type: string, system: { quantity?: number, weight6?: number }, flags: Record<string, { provision?: Provision, uses?: number, strike?: object } | undefined> }} Item */
/** @typedef {{ kind?: string, perUnit?: number, left?: number }} Provision */
/** @type {(page: Page, type: string, id: string) => Promise<object | null>} The data of an imported item, to be made again on an actor; null where the book is not imported. */
export async function fromLibrary(page, type, id) {
  const at = "flags.acks-extras.cookbook.id";
  const row = (await indexRows(page, type, [at])).find((entry) => entry.at[at] === id);
  return row ? /** @type {object} */ (JSON.parse(await wholeOf(page, row.uuid))) : null;
}
/** @type {(left: Locator, right: Locator) => Promise<void>} Drag two windows apart by their title bars, one to each side of the screen, so that a thing can be dragged from either onto the other. The left one ends ahead. */
export async function dragApart(left, right) {
  const across = left.page().viewportSize()?.width ?? 0;
  await dragTitle(right, across);
  await dragTitle(left, -across);
}
/** @type {(page: Page, uuid: string) => Promise<Item[]>} What an actor holds, its flags with it. */
export const itemsOf = async (page, uuid) => /** @type {Item[]} */ (await worked(page, uuid, "items"));
/** @type {(select: Locator) => Promise<string[]>} The values a list offers now. */
export const offered = (list) => list.locator("option:enabled").evaluateAll((all) => all.map((one) => one.getAttribute("value") ?? ""));
/** @type {(list: Locator) => Promise<number>} How far down a list is scrolled. */
export const scrolled = (list) => list.evaluate((el) => el.scrollTop);
/** @type {(post: Locator) => Locator} The total a chat card shows. */
export const totalOf = (post) => post.locator(PART.total).first();
/** @type {(win: Locator, gives: number, takes: string) => Promise<void>} Trade points between two scores on the generator's page, giving from the choice at `gives` to `takes`. */
export async function trade(win, gives, takes) {
  await win.locator('[name="acks-adjust-from"]').selectOption({ index: gives });
  await win.locator('[name="acks-adjust-to"]').selectOption(takes);
  await win.locator('[data-adjust="trade"]').click();
}
/** @type {(page: Page, holds: string) => Locator} The open window that holds a control. */
export const windowWith = (page, holds) => page.locator(".application").filter({ has: page.locator(holds) });

/** What a window draws with nothing but its class to be found by. */
export const PART = Object.freeze({
  total: ".dice-total, .message-content:not(:has(.dice-total)) td.acks-nums", cleave: ".acks-extras-cleave", charge: ".acks-extras-charge", shotNearMelee: ".acks-extras-melee-shot", longWeapon: ".acks-extras-long-weapon", clamber: ".acks-extras-clamber",
  crossingRow: ".acks-extras-crossing-row", vessels: ".acks-extras-formation-camp-vessel-list", hourBox: ".acks-extras-day-box", stat: ".stat[data-tooltip-text]", heading: ".acks-extras-party-sheet__head-title:visible",
  formField: ".form-group:has([name^='system.'])", hint: ".hint", regard: ".acks-extras-regard", repaid: ".acks-extras-regard__repaid", scale: ".acks-extras-scale:visible",
  step: ".acks-extras-scale__step:is(.is-on, [aria-pressed='true'], :has(input:checked))",
});

/** @type {(name: string, kind: string, quantity: number, perUnit?: number, more?: { left?: number, uses?: number }) => object} Food or water of so many days a unit, `left` in the vessels or `uses` eaten off the top unit. */
export const provision = (name, kind, quantity, perUnit = 1, { left, uses } = {}) => ({
  name, type: "item", system: { quantity, weight6: 1 }, flags: { "acks-extras": { provision: { kind, perUnit, ...(left === undefined ? {} : { left }) }, ...(uses === undefined ? {} : { uses }) } },
});
/** @type {(name: string, capacity?: number) => object} A thing that holds others. */
export const holder = (name, capacity) => ({ name, type: "item", system: { subtype: "item", quantity: 1 }, flags: { "acks-extras": { container: capacity === undefined ? {} : { capacity } } } });
/** @type {(data: object, id: string) => object} The same thing, packed in the container `id`. */
export const packed = (data, id) => ({ ...data, flags: { "acks-extras": { containedIn: id } } });
/** @type {(name: string, looks?: string) => object} A magic item, passed off as something plainer where `looks` says so. */
export const enchanted = (name, looks) => ({ name, type: "item", system: { subtype: "item" }, flags: { "acks-extras": { markets: { magic: true }, ...(looks ? { disguise: { name: looks, cost: 1 } } : {}) } } });
/** @type {(name: string) => object} Grog a beastman's own kind drinks. */
export const grogOf = (name) => ({ name, type: "item", flags: { "acks-extras": { drink: { ownKind: "beastman" } } }, system: { quantity: 1 } });
/** @type {(name: string, damage: string, strike?: object) => object} A creature's own attack, and what it forces. */
export const striking = (name, damage, strike) => ({
  name, type: "weapon", flags: { "acks-extras": strike ? { strike: { type: "", pass: "", ...strike } } : { naturalWeapon: "weapon" } }, system: { equipped: true, melee: true, missile: false, damage: { base: { formula: damage } } },
});
/** @type {(name: string, effects: object[]) => object} An ability with these effects. */
export const knack = (name, effects) => ({ name, type: "ability", flags: { "acks-extras": { extras: { effects } } } });
/** @type {(name: string, things: object[]) => object} A place that holds these things, which every seat may look at. */
export const placeWith = (name, things) => ({ name, type: "acks-extras.location", ownership: { default: OBSERVER }, flags: { "acks-extras": { things } } });
/** @type {(kind: string) => object} What an older world wrote on a door's wall. */
export const olderDoor = (kind) => ({ flags: { "acks-extras": { door: { kind } } } });
/** @type {(page: Page) => Promise<object>} What a hireling's record holds once it has agreed to a journey begrudgingly, just now. */
export async function begrudging(page) {
  const time = await worldTime(page);
  return { flags: { "acks-extras": { record: { events: [{ type: "obedienceRoll", outcome: "begrudging", time }] } } } };
}
/** @type {(page: Page, actor: Made, vehicle: Made, role?: "passenger" | "crew") => Promise<void>} Put somebody aboard a vehicle, or among its crew. */
export const aboard = (page, actor, vehicle, role = "passenger") => put(page, actor.uuid, { "flags.acks-extras.attachedTo": { uuid: vehicle.uuid, role, station: role === "crew" ? "crew" : null, kind: null } });
/** @type {(page: Page, actor: Made, mount: Made) => Promise<void>} Set somebody on a mount's back. */
export const astride = (page, actor, mount) => put(page, actor.uuid, { "flags.acks-extras.attachedTo": { uuid: mount.uuid, role: "rider", station: null, kind: null } });
/** @type {(page: Page, actor: Made) => Promise<void>} Take somebody off whatever carries them. */
export const ashore = (page, actor) => put(page, actor.uuid, { "flags.acks-extras.attachedTo": null });
/** @type {(page: Page, uuid: string) => Promise<void>} Break a weapon's shaft. */
export const snapped = (page, uuid) => put(page, uuid, { "flags.acks-extras.brokenShaft": true });
/** @type {(page: Page, uuid: string, left: number) => Promise<void>} Leave so many days of water in a stack of vessels. */
export const drunkTo = (page, uuid, left) => put(page, uuid, { "flags.acks-extras.provision.left": left });

/** @typedef {{ tokens: { hidden: boolean, id: string, name: string, actorId: string, actor: Lying | null }[] }} OnMap */
/** @typedef {{ id: string, flags: Record<string, { ground?: { ownerUuid?: string, building?: boolean, scattered?: boolean } } | undefined>, items: { contents: { system: { quantity: number } }[] } }} Lying */
/** @type {(page: Page) => Promise<{ actorId: string, tokenId: string, hidden: boolean, bags: number }[]>} The strewn piles of the scene in view. */
export const piles = (page) => page.evaluate(() => {
  const { canvas } = /** @type {{ canvas: { scene: OnMap } }} */ (/** @type {unknown} */ (globalThis));
  return canvas.scene.tokens.filter(({ actor }) => actor?.flags["acks-extras"]?.ground?.scattered).map(({ id, hidden, actor }) => ({ actorId: actor?.id ?? "", tokenId: id, hidden, bags: (actor?.items.contents ?? []).reduce((sum, item) => sum + item.system.quantity, 0) }));
});
/** @type {(page: Page, uuid: string) => Promise<boolean>} Whether goods an actor set down lie on the ground, whole and not strewn. */
export const setDown = (page, uuid) => page.evaluate((ref) => /** @type {{ game: { actors: { contents: Lying[] } } }} */ (/** @type {unknown} */ (globalThis)).game.actors.contents.some((one) => {
  const mark = one.flags["acks-extras"]?.ground;
  return mark?.ownerUuid === ref && mark.building === false && !mark.scattered;
}), uuid);
/** @type {(page: Page, uuid: string) => Promise<{ name: string, actorId: string }[]>} The tokens on a map. */
export const tokensOn = (page, uuid) => page.evaluate((ref) => {
  const world = /** @type {{ fromUuidSync: (at: string) => { tokens: { contents: { name: string, actorId: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return world.fromUuidSync(ref).tokens.contents.map(({ name, actorId }) => ({ name, actorId }));
}, uuid);
/** @type {(page: Page, uuid: string) => Promise<{ _id: string, actorId: string }[]>} Who is in a fight. */
export const combatants = async (page, uuid) => /** @type {{ _id: string, actorId: string }[]} */ (await worked(page, uuid, "combatants"));
/** @type {(page: Page, uuid: string) => Promise<number>} How many harms an actor still has coming to it. */
export async function harmsDue(page, uuid) {
  const under = /** @type {{ flags: Record<string, { delayedDamage?: object } | undefined> }[]} */ (await worked(page, uuid, "effects"));
  return under.filter(({ flags }) => flags["acks-extras"]?.delayedDamage !== undefined).length;
}
/** @type {(page: Page, uuid: string) => Promise<Item | null>} A creature's first attack that forces something, in the world or a compendium. */
export const forcingAttack = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ toObject: () => { items: Item[] } }> }} */ (/** @type {unknown} */ (globalThis));
  const item = (await fromUuid(ref)).toObject().items.find(({ flags }) => flags["acks-extras"]?.strike);
  return item ? { name: item.name, type: item.type, flags: item.flags, system: item.system } : null;
}, uuid);
/** @type {(page: Page, wanted: RegExp) => Promise<string>} The key of one of the ACKS system's own settings, by what it is called. */
export const systemKey = (page, wanted) => page.evaluate((source) => {
  const { game } = /** @type {{ game: { settings: { settings: Map<string, { namespace: string, key: string }> } } }} */ (/** @type {unknown} */ (globalThis));
  return [...game.settings.settings.values()].find(({ namespace, key }) => namespace === "acks" && new RegExp(source, "iu").test(key))?.key ?? "";
}, wanted.source);

/** @typedef {{ influence: { open: (actor: object, how: object) => unknown }, magic: { sacrifice: { open: (actor: object) => unknown } }, importer: { importBookDoors: (how: object) => Promise<unknown> } }} Api */
/** @typedef {{ fromUuidSync: (at: string) => object, acksExtras: Api }} Module */
/** @type {(page: Page, actor: Made, about: Made) => Promise<Locator>} The Influence window of one actor about another. */
export async function influence(page, actor, about) {
  await page.evaluate(([mine, theirs]) => {
    const world = /** @type {Module} */ (/** @type {unknown} */ (globalThis));
    world.acksExtras.influence.open(world.fromUuidSync(mine), { targetActor: world.fromUuidSync(theirs) });
  }, /** @type {const} */ ([actor.uuid, about.uuid]));
  const win = windowWith(page, '[name="finalTotal"]');
  await expect(win).toBeVisible();
  return win;
}
/**
 * Hire troops as a group from the Mercenaries page of a place's open sheet, up to the press that hires.
 * @param {Page} page
 * @param {Locator} place
 * @param {{ employer: string, heads: Record<string, number | null>, rolls?: boolean, joins?: boolean, meanwhile?: (win: Locator) => Promise<void> }} hire the employer's name, how many of every row of a name (null for all it holds), what to look at before the press, and whether anybody is to join: the company's window then opens, once all is written
 */
export async function hireUnit(page, place, { employer, heads, rolls = false, joins = true, meanwhile = () => Promise.resolve() }) {
  await tab(place, "mercenaries");
  await place.locator('[data-tab="mercenaries"] [data-action="hireGroup"]').click();
  const who = page.locator("dialog").filter({ has: page.locator('select[name="employerId"]') });
  const win = page.locator("dialog").filter({ has: page.locator('select[name="company"]') });
  // A seat with one character to hire for is not asked which.
  await expect(who.or(win)).toBeVisible();
  if (await who.count() > 0) {
    await pickFrom(who.locator('select[name="employerId"]'), { label: employer });
    await who.locator('[data-action="ok"]').click();
  }
  await expect(win).toContainText(label("ACKS-HENCHMEN.group.forEmployer", { name: employer }).replaceAll(/<[^>]+>/gu, ""));
  for (const [name, count] of Object.entries(heads)) {
    const boxes = win.getByLabel(`${label("ACKS-HENCHMEN.group.colCount")}: ${name}`, { exact: true });
    await expect(boxes.first()).toBeVisible();
    for (const box of await boxes.all()) await box.fill(count === null ? await box.getAttribute("max") ?? "" : String(count));
  }
  await meanwhile(win);
  if (!rolls) await win.locator('input[name="noRoll"]').check();
  await win.locator('[data-action="ok"]').click();
  await expect(win).toHaveCount(0);
  if (rolls) {
    const offer = windowWith(page, '[name="finalTotal"]');
    await offer.locator('[data-action="roll"]').click();
    // One offer has one answer, and its window goes with it.
    await expect(offer).toHaveCount(0);
  }
  if (joins) await expect(windowWith(page, '[data-tab="unit"]')).toBeVisible();
}

/** @type {(page: Page, actor: Made) => Promise<Locator>} A priest's Sacrifice window. */
export async function sacrifice(page, actor) {
  await page.evaluate((uuid) => {
    const world = /** @type {Module} */ (/** @type {unknown} */ (globalThis));
    world.acksExtras.magic.sacrifice.open(world.fromUuidSync(uuid));
  }, actor.uuid);
  const win = windowWith(page, '[data-action="sacrifice"]');
  await expect(win).toBeVisible();
  return win;
}
/** @type {(page: Page) => Promise<unknown>} Import the books' door types again. */
export const importDoors = (page) => page.evaluate(() => /** @type {Module} */ (/** @type {unknown} */ (globalThis)).acksExtras.importer.importBookDoors({ quiet: true }));

/** @type {(page: Page, sheet: Locator, spot: string, want: string) => Promise<void>} Fill the socket of a list by keyboard with the thing named `want`. */
export async function byKeyboard(page, sheet, spot, want) {
  const place = sheet.locator(spot).first().locator("xpath=following-sibling::*[1][contains(@class, 'acks-extras-pick-socket')]");
  const button = place.locator('[data-action="socketList"]');
  await expect(button).toBeVisible();
  await button.focus();
  await page.keyboard.press("Enter");
  const list = page.locator('dialog[open]:has(input[name="choice"])');
  await expect(list).toBeVisible();
  const choices = list.locator('input[name="choice"]');
  const named = await choices.evaluateAll((all, name) => all.findIndex((one) => one.closest("li, label, .acks-extras-bucket__row")?.textContent.includes(name)), want);
  expect(named, `${want} is offered`).toBeGreaterThanOrEqual(0);
  // The dialog opens the keyboard on its filter or its choices, a moment after it shows; Tab goes on from the filter.
  await expect(list.locator("input:focus"), "the dialog takes the focus").toHaveCount(1);
  const inList = () => choices.evaluateAll((all) => all.indexOf(/** @type {HTMLInputElement} */ (document.activeElement)));
  for (let press = 0; press < 10 && (await inList()) < 0; press += 1) await page.keyboard.press("Tab");
  expect(await inList(), "the choices take the focus").toBeGreaterThanOrEqual(0);
  const total = await choices.count();
  for (let press = 0; press < total && (await inList()) !== named; press += 1) await page.keyboard.press("ArrowDown");
  if (!(await choices.nth(named).isChecked())) await page.keyboard.press("Space");
  await expect(choices.nth(named)).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(place).toContainText(want);
  await expect(button).toBeFocused();
}
