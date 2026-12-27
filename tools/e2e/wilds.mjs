// @ts-check
/**
 * What the walks of a fight in the wilds and of its skirmish share: a fight
 * opened from an encounter's card, one made from nothing in its own window, the
 * window's sockets and figures, a commander's turn and orders, and a fight read
 * back without the marks that only say which document it is. Only `cardFight`,
 * `atTurn` and `lookAt` write anything a hand does not. Every figure is a walk's own.
 */
import { expect } from "@playwright/test";
import { bring, contentsOf, makeBlank, typeIn } from "./by-hand.mjs";
import { label, openSheet, shut, sidebarTab, stored, tab } from "./play.mjs";
import { fillSocket, pressTitle } from "./helpers.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("./play.mjs").Made} Made */
/** @typedef {import("./play.mjs").Ledger} Ledger */
/** @typedef {"ours" | "theirs"} Side */
/** @typedef {{ id: string, name: string, men: number, whole: number, states: string[], ordered: boolean, size: string, formation: string, speed: number | null, foeId: string, lieutenant: string, heroes: string[] }} Platoon */
/** @typedef {{ commander: string, spent: number, against: string }} Command */
/** @typedef {{ state: string, units: Platoon[], bands: Platoon[], foes: { id: string, uuid: string, name: string, count: number, shown: boolean }[], skirmish: { sceneId: string, combatId: string, scale: string, ours: Command, theirs: Command }, result: { units: { id: string, fell: number | null }[], hurt: string[], outcome: string } }} System */
/** @typedef {{ uuid: string, sheet: Locator }} Fight */
/** @typedef {{ name: string, role: string, platoon: string, x: number, y: number, w: number, rotation: number, side: number, hp: number, actor: string }} Stood */
/** @typedef {{ id: string, actor?: { uuid: string }, actorId?: string }} Fighter */
/** @typedef {{ name: string, x: number, y: number, width: number, rotation: number, disposition: number, actorId: string }} Placed */
/** @typedef {{ _source: Placed, actor?: { update: (to: object) => Promise<unknown>, system: { hp?: { value: number } } }, flags: Record<string, { skirmish?: { fight: string, platoon: string, role: string } } | undefined> }} TokenDoc */
/**
 * @typedef {object} World
 * @property {{ items: { find: (test: (item: { uuid: string, system: { messageId?: string } }) => boolean) => { uuid: string } | undefined, get: (id: string) => { system: System } | undefined }, actors: { uuid: string }[], scenes: { get: (id: string) => { tokens: TokenDoc[] } | undefined }, combats: Iterable<{ uuid: string }> & { get: (id: string) => { turns: Fighter[], setInitiative: (id: string, to: number) => Promise<unknown>, update: (to: object) => Promise<unknown> } | undefined }, messages: { contents: { id: string, content: string, whisper: string[] }[] } }} game
 * @property {(uuid: string) => Promise<{ toObject: () => Record<string, unknown> }>} fromUuid
 * @property {{ animatePan: (to: object) => Promise<unknown> }} canvas
 * @property {() => number} [__acksUniform]
 * @property {{ Dice: { randomUniform: () => number } }} CONFIG
 */

const FIGHT = "acks-extras.fight";

/* ------------------------- making one ------------------------- */

/** @type {(name: string, count: number, body: object, service?: object) => object} the data of a group of like bodies, a hired troop's where `service` says so */
export const troop = (name, count, body, service = {}) => ({
  name, type: "acks-extras.group", ownership: { default: 0 },
  system: { stacks: [{ key: "reedstack0000001", template: { type: "monster", label: name, snapshot: { name, type: "monster", items: [], ...body } }, size: { current: count, initial: count }, service }] },
});

/** @type {(page: Page, actorId: string) => Promise<string>} the id a party's fights know it by */
const partyIdOf = (page, actorId) => page.evaluate(async (id) => {
  /** @type {unknown} */
  const held = await import("/modules/acks-extras/scripts/formation/foray.mjs");
  const { partiesNow } = /** @type {{ partiesNow: () => { id: string, actorId?: string }[] }} */ (held);
  return partiesNow().find((party) => party.actorId === id)?.id ?? "";
}, actorId);

/**
 * Open a fight from an encounter's card, as the press on the card does.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {{ party?: Made, met: { uuid: string, name: string, count: number, lair?: boolean }[], place?: Made }} told
 * @returns {Promise<Fight>}
 */
export async function cardFight(judge, ledger, { party, met, place }) {
  const formationId = party ? await partyIdOf(judge, party.id) : "";
  const card = await ledger.create("ChatMessage", {
    content: `<p>${met.map(({ name }) => name).join(", ")}</p><button type="button" data-action="acks-extras-fight-open">⚔</button>`,
    flags: { "acks-extras": { encounter: { formationId }, met: { lines: met, placeUuid: place?.uuid ?? "", placeName: place?.name ?? "" } } },
  });
  await sidebarTab(judge, "chat");
  await judge.locator(`#chat [data-message-id="${card.id}"] [data-action="acks-extras-fight-open"]`).click();
  const made = () => judge.evaluate((id) => /** @type {World} */ (/** @type {unknown} */ (globalThis)).game.items.find(({ system }) => system.messageId === id)?.uuid ?? "", card.id);
  await expect.poll(made).not.toBe("");
  const uuid = await made();
  ledger.track(uuid, "Item");
  return { uuid, sheet: await openSheet(judge, uuid) };
}

/** @type {(judge: Page, ledger: Ledger, name: string) => Promise<Fight>} Make a fight with nothing in it from the Items tab, and open its window. */
export async function blankFight(judge, ledger, name) {
  const uuid = await makeBlank(judge, "Item", FIGHT, name);
  ledger.track(uuid, "Item");
  return { uuid, sheet: await openSheet(judge, uuid) };
}

/* ------------------------- its window ------------------------- */

/** @type {(page: Page, uuid: string) => Promise<System>} what a fight holds */
export const held = (page, uuid) => page.evaluate(async (ref) => /** @type {{ system: System }} */ (/** @type {unknown} */ ((await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(ref)).toObject())).system, uuid);

/** @type {(sheet: Locator, id: string) => Locator} a page of a fight's window, its tab apart */
export const pageOf = (sheet, id) => sheet.locator(`section[data-tab="${id}"]`);

/** @type {(at: Locator, key: string) => Locator} a socket of a fight's window */
export const socket = (at, key) => at.locator(`[data-bucket="${key}"]`);

/** @type {(sheet: Locator, on: string, field: string, row?: string) => Locator} a figure's field on a page of a fight's window */
export const figure = (sheet, on, field, row) => pageOf(sheet, on).locator(`[data-fight-field="${field}"]${row === undefined ? "" : `[data-row="${row}"]`}`);

/** @type {(sheet: Locator, on: string) => Promise<void>} Turn a fight's window to a page, in front of any other that lies over it. */
async function turnTo(sheet, on) {
  await pressTitle(sheet);
  await tab(sheet, on);
}

/** @type {(page: Page, fight: Fight, value: number | string, at: { on: string, field: string, row?: string }) => Promise<void>} Type a figure on a page of a fight's window, and see it kept. */
export async function types(page, { uuid, sheet }, value, { on, field, row }) {
  await turnTo(sheet, on);
  const box = figure(sheet, on, field, row);
  await typeIn(box, value);
  const [list, id] = row?.split(".") ?? [];
  await expect.poll(async () => {
    const system = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (await held(page, uuid)));
    const from = list === undefined ? system : /** @type {{ id: string }[]} */ (system[list]).find((one) => one.id === id);
    const kept = field.split(".").reduce((/** @type {unknown} */ at, key) => /** @type {Record<string, unknown> | undefined} */ (at)?.[key], from);
    // A figure the window already works out itself is not kept as a hand's: the field shows it.
    return kept === null && await box.getAttribute("data-worked") === String(value) && await box.inputValue() === String(value) ? value : kept;
  }).toBe(value);
}

/** @type {(page: Page, fight: Fight, on: string, key: string, uuid: string) => Promise<void>} Choose what a socket of a fight's window takes, from the socket's own list. */
export async function choose(page, { uuid: fight, sheet }, on, key, uuid) {
  const before = JSON.stringify(await held(page, fight));
  await turnTo(sheet, on);
  await fillSocket(socket(pageOf(sheet, on), key), uuid);
  await expect.poll(async () => JSON.stringify(await held(page, fight)) === before).toBe(false);
}

/** @type {(page: Page, fight: Fight, key: string, uuid: string) => Promise<void>} Drag somebody from the sidebar onto a socket of the Forces page. */
export async function drags(page, { uuid: fight, sheet }, key, uuid) {
  const before = JSON.stringify(await held(page, fight));
  await turnTo(sheet, "forces");
  await bring(page, uuid, sheet.locator(`section[data-tab="forces"] [data-bucket-drop="${key}"]`));
  await expect.poll(async () => JSON.stringify(await held(page, fight)) === before).toBe(false);
}

/** @type {(page: Page, fight: Fight, id: string, to: { formation?: string, size?: string, disordered?: boolean }) => Promise<void>} Set how a platoon stands, how large its bodies are and, on a map, whether it is in disorder, on the board its formation opens. */
export async function stands(page, { uuid, sheet }, id, { formation, size, disordered }) {
  await turnTo(sheet, "figures");
  await pageOf(sheet, "figures").locator(`[data-action="fightFormation"][data-row="${id}"]`).click();
  const board = page.locator(".application.dialog").last();
  if (formation) await board.locator('select[name="formation"]').selectOption(formation);
  if (size) await board.locator('select[name="size"]').selectOption(size);
  if (disordered !== undefined) await board.locator('input[name="disordered"]').setChecked(disordered);
  await board.locator('button[data-action="once"]').click();
  await expect(board).toHaveCount(0);
  await expect.poll(async () => {
    const { units, bands } = await held(page, uuid);
    const unit = [...units, ...bands].find((one) => one.id === id);
    return [unit?.formation === (formation ?? unit?.formation), unit?.size === (size ?? unit?.size), disordered === undefined || unit?.states.includes("disordered") === disordered];
  }).toEqual([true, true, true]);
}

/** @type {(sheet: Locator, action: string) => Locator} a button of a fight's foot */
export const foot = (sheet, action) => sheet.locator(`footer [data-action="${action}"]`);

/* ------------------------- reading one back ------------------------- */

/**
 * A fight as it is stored, whole, without its metadata, the time it was opened and the card it came from. The random ids of the map and the combat it is fought on, and of its standards, read as their place.
 * @type {(page: Page, uuid: string) => Promise<Record<string, unknown>>}
 */
export async function recordOf(page, uuid) {
  const rest = await contentsOf(page, uuid);
  const system = /** @type {Record<string, unknown> & System} */ (rest["system"]);
  delete system["messageId"];
  delete system["at"];
  /** @type {[string, string][]} */
  const named = [
    ...["foes", "units", "bands"].flatMap((list) => /** @type {{ standard?: string }[]} */ (system[list]).map(({ standard }, at) => /** @type {[string, string]} */ ([standard ?? "", `standard of ${list} ${at}`]))),
    [system.skirmish.sceneId, "the map"], [system.skirmish.combatId, "the combat"],
  ];
  const text = named.filter(([id]) => id !== "").reduce((said, [id, place]) => said.replaceAll(`"${id}"`, JSON.stringify(place)), JSON.stringify(rest));
  /** @type {unknown} */
  const read = JSON.parse(text);
  return /** @type {Record<string, unknown>} */ (read);
}

/** @type {(page: Page, uuid: string) => Promise<Stood[]>} Everybody a skirmish has on its map, where they stand and in what state, each platoon by its place in the fight. */
export const groundOf = (page, uuid) => page.evaluate(async (ref) => {
  const on = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const { _id: fight, system } = /** @type {{ _id: string, system: System }} */ (/** @type {unknown} */ ((await on.fromUuid(ref)).toObject()));
  const place = new Map([...system.units, ...system.bands].map(({ id }, at) => [id, String(at)]));
  return [...(on.game.scenes.get(system.skirmish.sceneId)?.tokens ?? [])].flatMap((token) => {
    const mark = token.flags["acks-extras"]?.skirmish;
    if (mark?.fight !== fight) return [];
    // Where it stands, not where its walk there is drawn just now.
    const { name, x, y, width: w, rotation, disposition: side, actorId: actor } = token._source;
    return [{ name, role: mark.role, platoon: place.get(mark.platoon) ?? "", x: Math.round(x), y: Math.round(y), w, rotation, side, hp: token.actor?.system.hp?.value ?? 0, actor }];
  }).toSorted((a, b) => {
    // A map keeps its tokens in no order: two alike are read alike.
    const [one, other] = [a, b].map(({ platoon, role, name: called }) => `${platoon} ${role} ${called}`);
    return (one ?? "").localeCompare(other ?? "", "en", { numeric: true }) || a.y - b.y || a.x - b.x;
  });
}, uuid);

/** @type {(ground: Stood[], platoon: number) => Stood[]} those of a platoon still on their feet */
export const upIn = (ground, platoon) => ground.filter((one) => one.role === "body" && one.platoon === String(platoon) && one.hp > 0);

/** @type {(page: Page, from?: number) => Promise<string[]>} The words of every chat card after the first `from`, whispered ones marked. */
export const cards = (page, from = 0) => page.evaluate((start) => /** @type {World} */ (/** @type {unknown} */ (globalThis)).game.messages.contents.slice(start).map(({ content, whisper }) => {
  const text = new DOMParser().parseFromString(content, "text/html").body.textContent.replaceAll(/\s+/gu, " ").trim();
  return whisper.length > 0 ? `(whispered) ${text}` : text;
}), from);

/** @type {(card: import("@playwright/test").Locator) => import("@playwright/test").Locator} The press of an attack's card that takes it back. */
export const takesBack = (card) => card.locator('[data-action="acksExtrasSkirmishUndo"]');
/** @type {(card: import("@playwright/test").Locator) => import("@playwright/test").Locator} The press of an attack's card that throws the morale it owes. */
export const moraleOwed = (card) => card.locator('[data-action="acksExtrasMoraleDue"]');

/** @type {(page: Page, uuid: string, platoon: number, count: number) => Promise<void>} Put this many of a platoon's bodies down, as their hit points typed to nothing do. */
export const fells = (page, uuid, platoon, count) => page.evaluate(async ([ref, at, n]) => {
  const on = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const { system } = /** @type {{ system: System }} */ (/** @type {unknown} */ ((await on.fromUuid(String(ref))).toObject()));
  const unit = [...system.units, ...system.bands][Number(at)];
  const bodies = [...(on.game.scenes.get(system.skirmish.sceneId)?.tokens ?? [])].filter(({ flags }) => flags["acks-extras"]?.skirmish?.platoon === unit?.id && flags["acks-extras"]?.skirmish?.role === "body");
  for (const { actor } of bodies.slice(0, Number(n))) await actor?.update({ "system.hp.value": 0 });
}, [uuid, platoon, count]);

/** @type {(page: Page, ledger: Ledger, run: () => Promise<unknown>) => Promise<void>} Run, and track what the module makes meanwhile: the actor a group's bodies are made of, and a fight still under way, so that it goes before its map. */
export async function tracksActors(page, ledger, run) {
  const all = () => page.evaluate(() => {
    const { game } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
    return [...game.actors, ...game.combats].map(({ uuid }) => uuid);
  });
  const before = new Set(await all());
  try {
    await run();
  } finally {
    for (const uuid of await all()) if (!before.has(uuid)) ledger.track(uuid, uuid.split(".", 1)[0] ?? "");
  }
}

/* ------------------------- playing one ------------------------- */

/** @type {(page: Page, seed: number) => Promise<void>} Dice that fall alike for the same seed. The test's end puts the true ones back. */
export const seeded = (page, seed) => page.evaluate((from) => {
  const on = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  on.__acksUniform ??= on.CONFIG.Dice.randomUniform;
  let at = from;
  on.CONFIG.Dice.randomUniform = () => {
    at = (at * 48_271) % 2_147_483_647;
    return at / 2_147_483_647;
  };
}, seed);

/** @type {(page: Page, to: { x: number, y: number }) => Promise<unknown>} Bring a point of the map to the middle of the view: a skirmish is drawn up about it. */
export const lookAt = (page, to) => page.evaluate(({ x, y }) => /** @type {World} */ (/** @type {unknown} */ (globalThis)).canvas.animatePan({ x, y, scale: 0.4, duration: 0 }).then(() => null), to);

/** @type {(judge: Page, fight: Fight) => Promise<void>} Begin a fight as a skirmish on the map in view. */
export async function begins(judge, { uuid, sheet }) {
  await tab(sheet, "forces");
  await foot(sheet, "fightSkirmish").click();
  await expect.poll(async () => (await held(judge, uuid)).skirmish.combatId, { timeout: 60_000 }).not.toBe("");
  await expect(foot(sheet, "fightFinish")).toBeVisible();
}

/** @type {(judge: Page, uuid: string, side: Side, round?: number) => Promise<void>} Give the turn to a side's commander, in a round: the expedition's stands first in the order and the other's second. */
export const atTurn = (judge, uuid, side, round = 1) => judge.evaluate(async ([ref, turn, at]) => {
  const on = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const { system: { skirmish } } = /** @type {{ system: System }} */ (/** @type {unknown} */ ((await on.fromUuid(ref)).toObject()));
  const combat = on.game.combats.get(skirmish.combatId);
  if (!combat) throw new Error("the skirmish has no combat");
  const isOf = (/** @type {Side} */ key) => (/** @type {Fighter} */ one) => one.actor?.uuid === skirmish[key].commander || `Actor.${one.actorId}` === skirmish[key].commander;
  const placed = (/** @type {Fighter} */ one) => [isOf("theirs"), isOf("ours")].reduce((place, is, n) => (is(one) ? 29 + n : place), 1);
  for (const one of [...combat.turns]) await combat.setInitiative(one.id, placed(one));
  await combat.update({ round: at, turn: combat.turns.findIndex(isOf(turn)) });
}, /** @type {[string, Side, number]} */ ([uuid, side, round]));

/** @type {(judge: Page, uuid: string, side: Side) => Promise<Locator>} Open the orders of the side that has the turn from the fight's own window, and put that window away. */
export async function opensOrders(judge, uuid, side) {
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "forces");
  await foot(sheet, "fightOrders").click();
  await expect(orders(judge, uuid, side)).toBeVisible();
  await shut(sheet);
  return orders(judge, uuid, side);
}

/** @type {(page: Page, uuid: string, side: Side) => Locator} the window of a side's orders */
export const orders = (page, uuid, side) => page.locator(`[id="acks-extras-orders-${uuid.split(".").at(-1)}-${side}"]`);

/** @typedef {{ platoon: string, against?: string, move?: string, act?: string }} Said */

/** @type {(board: Locator, said: Said) => Promise<void>} Pick what the next order says. */
export async function says(board, { platoon, move = "march", act = "attack" }) {
  for (const [action, id] of [["pickPlatoon", platoon], ["pickMove", move], ...(act ? [["pickAct", act]] : [])]) {
    const press = board.locator(`[data-action="${action}"][data-id="${id}"]`);
    await press.click();
    await expect(press).toHaveAttribute("aria-pressed", "true");
  }
}

/** @type {(page: Page, uuid: string, side: Side, said: Said) => Promise<void>} Give a platoon its order from the open window, and see it carried out. */
export async function order(page, uuid, side, said) {
  const board = orders(page, uuid, side);
  await expect(board).toBeVisible();
  if (said.against) await fillSocket(socket(board, "skirmish-against"), said.against);
  await says(board, said);
  await board.locator('[data-action="giveOrder"]').click();
  await expect.poll(async () => {
    const { units, bands } = await held(page, uuid);
    return [...units, ...bands].find(({ id }) => id === said.platoon)?.ordered;
  }, { timeout: 60_000 }).toBe(true);
  await settles(page, uuid);
}

/** @type {(page: Page, uuid: string, side: Side, platoon: string) => Promise<"charge" | "hold">} Send a platoon in: it charges, or attacks where it stands once a foe is in contact with it (RR 292), as its orders say. */
export async function closes(page, uuid, side, platoon) {
  const board = orders(page, uuid, side);
  await board.locator(`[data-action="pickPlatoon"][data-id="${platoon}"]`).click();
  const move = await board.locator('[data-action="pickMove"][data-id="charge"]').getAttribute("aria-disabled") === "true" ? "hold" : "charge";
  await order(page, uuid, side, { platoon, move });
  return move;
}

/** @type {(page: Page, uuid: string) => Promise<void>} Wait until a skirmish has written nothing for a second: its march, its throws and its cards are done. */
export async function settles(page, uuid) {
  const now = async () => JSON.stringify([await held(page, uuid), await groundOf(page, uuid), (await cards(page)).length]);
  /** @type {string[]} */
  const seen = [];
  await expect.poll(async () => {
    seen.push(await now());
    return seen.length > 1 && seen.at(-1) === seen.at(-2);
  }, { intervals: [1000], timeout: 60_000 }).toBe(true);
}

/** @type {(page: Page, fight: Fight, set?: (board: Locator) => Promise<unknown>) => Promise<void>} Finish a skirmish by who is down on the map. */
export async function finishes(page, { uuid, sheet }, set) {
  await tab(sheet, "forces");
  await foot(sheet, "fightFinish").click();
  const board = page.locator(".application.dialog").last();
  await expect(board.locator('button[data-action="once"]')).toBeVisible();
  await set?.(board);
  await board.locator('button[data-action="once"]').click();
  await stored(page, uuid, "system.state").toBe("rolled");
  await expect(foot(sheet, "fightApply")).toBeVisible();
}

/** @type {(key: string, data?: Record<string, unknown>) => string} a line of the skirmish's own words */
export const word = (key, data) => label(`ACKS-FORMATION.skirmish.${key}`, data);
