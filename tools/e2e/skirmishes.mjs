// @ts-check
/**
 * What the walks of a skirmish share beside `wilds.mjs`: two sides made up in
 * the fight's own window and put on a map, an order given with the figures of
 * its board typed over, the attack card it leaves, and an officer's voice and
 * a commander's initiative read where the table reads them. Every name and
 * figure is a walk's own; the article's are read from the world.
 */
import { expect } from "@playwright/test";
import { fillSocket, opens, pressTitle, shut, sidebarTab, tab, viewScene } from "./helpers.mjs";
import * as play from "./play.mjs";
import * as wilds from "./wilds.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("./play.mjs").Made} Made */
/** @typedef {import("./play.mjs").Ledger} Ledger */
/** @typedef {import("./wilds.mjs").Fight} Fight */
/** @typedef {import("./wilds.mjs").Side} Side */
/** @typedef {import("./wilds.mjs").Stood} Stood */
/** @typedef {{ judge: Page, ledger: Ledger }} Table */
/** @typedef {{ id: string, felled: number, most: number, counts: number }} Size */
/** @typedef {{ men?: number, formation?: string, body?: object, weapon?: object, mounted?: boolean, service?: object, gen?: object }} Troop `gen` is what its group records of how it was made, its mount with it */
/** @typedef {{ count: number, body?: object, size?: string, weapon?: object }} Band */
/** @typedef {{ fight: Fight, scene: Made, captain: Made, chief: Made, guards: Made[], ours: string[], theirs: string[] }} Field */
/** @typedef {Record<string, number>} Figures */

/** A map of 5 ft to a square of 100 pixels, and how many of them make a foot. */
export const PIXELS = 20;
const SIDE = 6000;
export const MIDDLE = { x: SIDE / 2, y: SIDE / 2 };
/** How far apart the lines are drawn up, the module's own opening. */
export const APART = 60;
export const [WALK, RUN] = [40, 120];
const BODY = { hp: { value: 4, max: 4, hd: "1d8" }, ac: { value: 0 }, attack: { throw: 10 }, movement: { base: RUN } };
export const POINTS = 12;
/** Dice that all fall on their lowest: every throw of them misses. */
export const LOW = /** @type {[number, number][]} */ (Array.from({ length: 400 }, () => [1, 20]));

/** @type {(judge: Page) => Promise<{ figures: Figures, man: Size, large: Size, huge: Size }>} The article's figures and what a body of each size counts for, or the test waits for the import. */
export async function article(judge) {
  const figures = await play.printed(judge, "skirmish", "figures");
  const sizes = /** @type {{ rows: Size[] } | null} */ (/** @type {unknown} */ (await play.printed(judge, "skirmish", "sizes")));
  if (!figures || !sizes) play.blocked("needs import: the skirmish article");
  const of = (/** @type {string} */ id) => sizes?.rows.find((row) => row.id === id) ?? { id, felled: 0, most: 0, counts: 0 };
  return { figures: /** @type {Figures} */ (figures), man: of("man"), large: of("large"), huge: of("huge") };
}

/** @type {(judge: Page, doc: string, table: string, what: string) => Promise<Figures>} The figures of a table a book fills, or the test waits for the import of `what`. */
export async function figuresOf(judge, doc, table, what) {
  const read = await play.printed(judge, doc, table);
  if (!read) play.blocked(`needs import: ${what}`);
  return /** @type {Figures} */ (read);
}

/** A hit fells: the system throws each body up to 8 hit points of its own, whatever its creature shows. */
const armed = (/** @type {string} */ name, /** @type {object} */ over = {}) => ({ name, type: "weapon", system: { equipped: true, melee: true, missile: false, damage: { base: { formula: "1d6+7" } }, ...over } });

/**
 * Two sides ready to fight, everything put in through the fight's window: troops of ours each with its formation, and those met.
 * @param {Table} seats
 * @param {{ ours?: Troop[], met?: number, foes?: Band[], points?: number, own?: string, leader?: object }} [how] `met` so many raiders, `foes` several kinds of them, `own` a player's id where the captain is theirs, `leader` the captain's figures
 * @returns {Promise<Field>}
 */
export async function drawn({ judge, ledger }, { ours = [{}], met = 30, foes = met > 0 ? [{ count: met }] : [], points = POINTS, own, leader = {} } = {}) {
  const tag = play.tagOf();
  const captain = await play.person(ledger, `Mira ${tag}`, { details: { level: 6 }, ...leader }, { ownership: { default: 0, ...(own ? { [own]: play.OWNER } : {}) } });
  const chief = await play.beast(ledger, `Reed chief ${tag}`, BODY);
  const fight = await wilds.blankFight(judge, ledger, `The reeds ${tag}`);
  /** @type {Made[]} */
  const guards = [];
  for (const [at, { men = 30, body = {}, weapon = {}, mounted = false, service = {}, gen }] of ours.entries()) {
    const made = await ledger.create("Actor", troopOf(`Ford guard ${at + 1} ${tag}`, men, { system: { ...BODY, ...body }, items: [armed("Ford sword", weapon)] }, { mounted, service, gen }));
    await wilds.choose(judge, fight, "forces", "fight-units", made.uuid);
    guards.push(made);
  }
  for (const [at, { count, body = {}, size = "", weapon = {} }] of foes.entries()) {
    const raider = await play.beast(ledger, `Reed raider ${at + 1} ${tag}`, { ...BODY, ...body }, size ? { size } : {});
    await ledger.create("Item", armed("Reed spear", weapon), { parent: raider.uuid });
    await wilds.choose(judge, fight, "forces", "fight-foes", raider.uuid);
    const { foes: rows } = await wilds.held(judge, fight.uuid);
    if (count > 1) await wilds.types(judge, fight, count, { on: "figures", field: "count", row: `foes.${rows.at(-1)?.id}` });
  }
  await wilds.choose(judge, fight, "forces", "fight-commander-ours", captain.uuid);
  await wilds.choose(judge, fight, "forces", "fight-commander-theirs", chief.uuid);
  for (const side of ["ours", "theirs"]) {
    await wilds.types(judge, fight, points, { on: "forces", field: `skirmish.${side}.points` });
    await wilds.types(judge, fight, 500, { on: "forces", field: `skirmish.${side}.reach` });
  }
  const { units, bands } = await wilds.held(judge, fight.uuid);
  for (const [at, { formation = "formedFoot" }] of ours.entries()) await wilds.stands(judge, fight, units[at]?.id ?? "", { formation });
  const scene = await ledger.create("Scene", { name: `Reed ford ${tag}`, width: SIDE, height: SIDE, grid: { type: 1, size: 100, distance: 5, units: "ft" }, tokenVision: false, ownership: { default: play.OBSERVER } });
  return { fight, scene, captain, chief, guards, ours: units.map(({ id }) => id), theirs: bands.map(({ id }) => id) };
}

/** The data of a group of like bodies, mounted ones with what bears them. */
function troopOf(/** @type {string} */ name, /** @type {number} */ men, /** @type {object} */ body, /** @type {{ mounted: boolean, service: object, gen: object | undefined }} */ { mounted, service, gen }) {
  const made = /** @type {{ system: { stacks: object[] } }} */ (/** @type {unknown} */ (wilds.troop(name, men, body, service)));
  return { ...made, system: { stacks: made.system.stacks.map((stack) => ({ ...stack, mounted, ...(gen ? { gen } : {}) })) } };
}

/** @type {(judge: Page, field: Field) => Promise<void>} Put both sides on the map, with the fight's window put away. */
export async function fielded(judge, { fight, scene }) {
  await viewScene(judge, scene.id);
  await wilds.lookAt(judge, MIDDLE);
  await play.openSheet(judge, fight.uuid);
  await wilds.begins(judge, fight);
  await shut(fight.sheet);
}

/** @type {(judge: Page, field: Field, side?: Side) => Promise<Locator>} Put them on the map, and give a side the turn with its orders open. */
export async function begun(judge, field, side = "ours") {
  await fielded(judge, field);
  await wilds.atTurn(judge, field.fight.uuid, side);
  return wilds.opensOrders(judge, field.fight.uuid, side);
}

/** @type {(judge: Page, fight: Fight, run: () => Promise<unknown>) => Promise<void>} Change something in the fight's own window while it is fought: opened for it and put away again. */
export async function inWindow(judge, { uuid, sheet }, run) {
  await play.openSheet(judge, uuid);
  await run();
  await shut(sheet);
}

export const bearer = (/** @type {Stood[]} */ ground, /** @type {number} */ platoon) => /** @type {Stood} */ (ground.find((one) => one.role === "standard" && one.platoon === String(platoon)));
/** How far a platoon's standard-bearer went between two readings, in feet: up the map is forward for the expedition. */
export const went = (/** @type {Stood[]} */ before, /** @type {Stood[]} */ after, platoon = 0) => Math.round((bearer(before, platoon).y - bearer(after, platoon).y) / PIXELS);
export const costOn = (/** @type {Locator} */ board, /** @type {string | undefined} */ id) => board.locator(`[data-action="pickPlatoon"][data-id="${id}"]`);

/* ------------------------- an order by its board ------------------------- */

/** @typedef {{ uuid: string, side: Side }} Orders whose orders, in which fight */
/** @typedef {import("./wilds.mjs").Said} Said */

/** @type {(judge: Page, uuid: string, side: Side, round?: number) => Promise<Locator>} Give a side's commander the turn, the other side's orders put away, and open theirs. */
export async function turnsTo(judge, uuid, side, round) {
  await wilds.atTurn(judge, uuid, side, round);
  const other = wilds.orders(judge, uuid, side === "ours" ? "theirs" : "ours");
  if (await other.count()) {
    await pressTitle(other);
    await shut(other);
  }
  return wilds.opensOrders(judge, uuid, side);
}

/** @type {(judge: Page, at: Orders, said: Said) => Promise<Locator>} The Judge's board over an order, opened by a right click. */
async function boardOf(judge, { uuid, side }, said) {
  const open = wilds.orders(judge, uuid, side);
  await expect(open).toBeVisible();
  if (said.against) await fillSocket(wilds.socket(open, "skirmish-against"), said.against);
  await wilds.says(open, said);
  return opens(open.locator('[data-action="giveOrder"]'), "right");
}

const boxIn = (/** @type {Locator} */ board, /** @type {string} */ name) => board.locator(`input[name="${name}"]`);

/** @type {(judge: Page, at: Orders, said: Said, names: string[]) => Promise<Record<string, number>>} What the board of an order works out for itself, by these names of its fields; nothing is ordered. */
export async function worksOut(judge, at, said, names) {
  const board = await boardOf(judge, at, said);
  /** @type {[string, number][]} */
  const read = [];
  for (const name of names) read.push([name, Number(await boxIn(board, name).inputValue())]);
  await shut(board);
  return Object.fromEntries(read);
}

/** @type {(judge: Page, at: Orders, said: Said, figures: Record<string, number>, keep?: boolean) => Promise<void>} Give an order with these figures typed over its own, or only keep them on the platoon. */
export async function orderBy(judge, at, said, figures, keep = false) {
  const board = await boardOf(judge, at, said);
  for (const [name, value] of Object.entries(figures)) await boxIn(board, name).fill(String(value));
  const before = (await wilds.cards(judge)).length;
  if (keep) {
    await play.saveChanges(board);
    return;
  }
  await play.rollOnce(board);
  await expect.poll(async () => (await wilds.cards(judge)).length, { timeout: 60_000 }).toBeGreaterThan(before);
  await wilds.settles(judge, at.uuid);
}

/** @type {(judge: Page, at: Orders, who: { platoon: string, against: string }, count: number) => Promise<Locator>} One attack of a platoon that fells just so many, whoever has been ordered it is: that many throw, hit and strike once, and none at all falls to a throw that misses. The attack's card. */
export async function fellsBy(judge, at, who, count) {
  await play.faces(judge, count > 0 ? [] : LOW);
  await orderBy(judge, at, { ...who, move: "hold" }, { cost: 0, front: Math.max(1, count), second: 0, cleaves: 0 });
  return attackCard(judge);
}

/** @type {(page: Page) => Locator} The Judges' card of the last attack. */
export const attackCard = (page) => play.chat(page).filter({ has: page.locator('[data-action="acksExtrasSkirmishUndo"]') }).last();
/** @type {(card: Locator) => Locator} The press of an attack's card that brings both platoons forward. */
export const pressesOn = (card) => card.locator('[data-action="acksExtrasSkirmishPress"]');

/** @type {(page: Page, from: number, key?: string) => Promise<string[]>} The Judges' cards of attacks after the first `from` cards, by the key of their title. */
export const attacksSince = async (page, from, key = "attack.title") => (await wilds.cards(page, from)).filter((text) => text.startsWith("(whispered)") && text.includes(wilds.word(key)));

/* ------------------------- people on the map ------------------------- */

/** @typedef {{ actorId: string, flags: Record<string, { skirmish?: { fight: string } } | undefined>, update: (to: object) => Promise<unknown> }} Mover */

/** @type {(page: Page, uuid: string, actor: Made, to: { x: number, y: number }) => Promise<void>} Set down somebody who fights in a skirmish at another place of its map. */
export async function setsDown(page, uuid, { id }, to) {
  await page.evaluate(async ([ref, actorId, x, y]) => {
    const on = /** @type {{ fromUuid: (uuid: string) => Promise<{ id: string, system: { skirmish: { sceneId: string } } }>, game: { scenes: { get: (id: string) => { tokens: Mover[] } | undefined } } }} */ (/** @type {unknown} */ (globalThis));
    const { id: fight, system } = await on.fromUuid(ref);
    const token = [...(on.game.scenes.get(system.skirmish.sceneId)?.tokens ?? [])].find((one) => one.actorId === actorId && one.flags["acks-extras"]?.skirmish?.fight === fight);
    await token?.update({ x, y });
  }, /** @type {const} */ ([uuid, id, to.x, to.y]));
  await expect.poll(async () => (await wilds.groundOf(page, uuid)).find(({ actor }) => actor === id)).toMatchObject(to);
}

/** @type {(page: Page, card: Locator) => Promise<Locator>} The morale window an attack's card opens to a right click. */
export async function moraleWindow(page, card) {
  await sidebarTab(page, "chat");
  await wilds.moraleOwed(card).click({ button: "right" });
  const win = play.windowWith(page, '[name="finalTotal"]');
  await expect(win).toBeVisible();
  await expect(win.locator('[name="finalTotal"]')).not.toHaveValue("");
  return win;
}

/** @type {(win: Locator) => Promise<number>} What a morale window adds to its dice. */
export const totalOf = async (win) => Number(await win.locator('[name="finalTotal"]').inputValue());

/** @type {(page: Page, uuid: string, actor: Made, face: number) => Promise<number>} Throw one fighter's initiative from the tracker, on this face of its die. */
export async function throwsInitiative(page, uuid, actor, face) {
  await sidebarTab(page, "combat");
  const { skirmish: { combatId } } = await wilds.held(page, uuid);
  const rows = await play.combatants(page, `Combat.${combatId}`);
  const row = rows.find(({ actorId }) => actorId === actor.id);
  await play.faces(page, [[face, 6]]);
  await page.locator(`#combat [data-combatant-id="${row?._id}"] [data-action="rollInitiative"]`).click();
  const at = `Combat.${combatId}.Combatant.${row?._id}`;
  await play.stored(page, at, "initiative").toEqual(expect.any(Number));
  return Number(await play.worked(page, at, "initiative"));
}

/** @type {(sheet: Locator, on: string, field: string) => Promise<number>} The figure a field of a fight's window shows. */
export async function shows(sheet, on, field) {
  await tab(sheet, on);
  return Number((await wilds.figure(sheet, on, field).inputValue()).replace("−", "-"));
}
