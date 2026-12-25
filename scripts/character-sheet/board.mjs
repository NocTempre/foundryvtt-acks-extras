// @ts-check
/* global game */
/**
 * The resource board of an art row: what a character or a creature uses up, in rows of cells. A row for each
 * list cast from, what is left at each spell level; the supplies, with the things counted; and the powers counted.
 * Which things and powers are counted is the owner's (`board` on the sheet's flag); one that never chose is shown
 * its torches, oil and ammunition, its limited abilities and Fate.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc, toNum as num } from "../lib/util.mjs";
import { clampPct, sheetFlag } from "../lib/frame-model.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { isAmmoItem, stackCountOf } from "../lib/item-model.mjs";
import { blindTo, fillOf, poolInto, spendFrom } from "../lib/stack-fill.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { lightTypeOf } from "../lib/light.mjs";
import { sourceOf } from "../lib/magic-sources.mjs";
import { casterSlots } from "../lib/follower-card-model.mjs";
import { NOURISHMENT, HYDRATION } from "../lib/survival.mjs";
import { shown } from "../lib/stack-count.mjs";
import { heroicFateOn } from "./tabs/effects.mjs";
import { keepCount, useCounts } from "../abilities/uses.mjs";
import { adjustPool, poolState } from "../classes/casting.mjs";
import { foodDaysOf, waterDaysOf, survivalStateOf } from "../formation/provision-day.mjs";
import { provisionOf } from "../formation/provisions.mjs";
import { LANG } from "./constants.mjs";

/** @typedef {{icon?: string, n: string, of?: string, unit?: string}} Figure */
/** @typedef {{key: string, kind: string, id: string, pin: string, word: string, figure: Figure | null, left: number | null, most: number | null, level?: number, use?: string, cls?: string, fill?: number | null, corner?: string, tip: string, icon: string, action?: string, attrs?: string, off?: boolean}} BoardCell */
/** @typedef {{key: string, label: string, source?: string, icon: string, slots?: boolean, cells: BoardCell[]}} BoardRow */
/** @typedef {{id: string, name: string, type: string, system: Record<string, unknown>, flags: Record<string, unknown>, isOwner: boolean, getFlag: (scope: string, key: string) => unknown, update: (change: object) => Promise<unknown>}} Thing */
/** @typedef {{used: number, max: number}} Spent */
/** @typedef {{key: string, label: string, slots?: (Spent & {n: number})[], pool?: Spent, ladder?: string, capacity?: string, costs?: Record<string, number>}} Pool */
/** @typedef {import("../abilities/uses.mjs").UseCount} Count */
/** @typedef {{on: string[], off: string[]}} Choice */
/** @typedef {{turns?: number | null, sub: string, icon: string, tone?: string | null, pct: number | null, title: string}} Light */
/** @typedef {{light?: Light | null, editing?: boolean}} From */
/**
 * @typedef {object} Holder  a character or a creature
 * @property {string} type
 * @property {Iterable<Thing> & {get: (id: string) => Thing | undefined}} items
 * @property {{details?: {fatepoints?: unknown}, spells?: Record<string, {max?: unknown} | undefined> & {enabled?: unknown}}} system
 * @property {{system?: {spells?: Record<string, {max?: unknown} | undefined>}}} [_source]
 * @property {(change: object) => Promise<unknown>} update
 * @property {(scope: string, key: string) => unknown} getFlag
 * @property {(scope: string, key: string, value: unknown) => Promise<unknown>} setFlag
 */

const poolsOf = (/** @type {Holder} */ actor) => /** @type {Pool[]} */ (poolState(actor)).filter((pool) => pool.slots ?? pool.pool ?? pool.capacity);
const countsOf = (/** @type {Holder} */ actor, /** @type {Thing} */ item) => /** @type {Count[]} */ (useCounts(actor, item));
const flagOf = (/** @type {Holder} */ actor) => /** @type {{pins?: string[], board?: Partial<Choice>}} */ (sheetFlag(actor));

const BOARD_PREFIX = `${LANG}.board`;
const loc = makeLoc(BOARD_PREFIX);

/** The board's columns, one for each spell level a class casts at. */
const COLUMNS = 6;

const ICONS = Object.freeze({
  food: "fa-solid fa-bread-slice",
  water: "fa-solid fa-droplet acks-extras-gi--waterskin",
  torch: "fa-solid fa-fire-flame-curved",
  oil: "fa-solid fa-flask",
  ammo: "fa-solid fa-bullseye acks-extras-gi--quiver",
  thing: "fa-solid fa-suitcase acks-extras-gi--knapsack",
  power: "fa-solid fa-hand-fist",
  fate: "fa-solid fa-star",
});

const OIL = /\boil\b/iu;
const WAR_OIL = /military/iu;

/**
 * The kinds of item that come in stacks.
 * @type {Set<string>}
 */
const STACKED = new Set([ITEM_TYPE.item, ITEM_TYPE.weapon]);

/** What a stack is counted as without being chosen: a torch, common oil, ammunition; null for anything else. */
const stackKind = (/** @type {Thing} */ item) => {
  if (item.type !== ITEM_TYPE.item) return null;
  if (lightTypeOf(item) === "torch") return "torch";
  if (OIL.test(item.name) && !WAR_OIL.test(item.name)) return "oil";
  return isAmmoItem(item) ? "ammo" : null;
};

/** The star each kind of stack is kept on the folded bar under; any other thing has one of its own. */
const PIN_OF = { torch: "res:torches", oil: "res:oil" };

/**
 * What is left of a thing: its bundles' own count where a source keeps one this seat may read, else its quantity.
 * @param {Thing} item
 * @returns {{left: number | null, most: number | null, unit: string}}
 */
function thingCount(item) {
  const fill = fillOf(item);
  if (fill && !blindTo(fill)) return { left: fill.left, most: fill.of, unit: fill.unit };
  return { left: stackCountOf(item), most: null, unit: "count" };
}

/**
 * @param {Thing} item
 * @returns {BoardCell}
 */
function thingCell(item) {
  const kind = stackKind(item);
  const { left, most, unit } = thingCount(item);
  const n = left === null ? "—" : shown(left);
  const icon = ICONS[kind ?? "thing"];
  return { key: `item-${item.id}`, kind: "item", id: item.id, pin: kind === "torch" || kind === "oil" ? PIN_OF[kind] : `res:${item.id}`, word: item.name, icon, figure: { icon, n, ...(unit === "days" ? { unit: loc("days") } : {}) }, left, most, tip: loc("thingTip", { name: item.name, n }) };
}

/**
 * @param {Holder} actor
 * @param {Thing} item
 * @returns {BoardCell[]}
 */
function powerCells(actor, item) {
  return countsOf(actor, item).map((count) => {
    const most = count.allowed;
    const left = most === null ? null : Math.max(0, most - count.spent.length);
    const name = count.spell === "" ? item.name : count.spell;
    const n = left === null ? "—" : String(left);
    return { key: `power-${item.id}-${count.key}`, kind: "power", id: item.id, use: count.key, pin: `res:${item.id}:${count.key}`, word: name, icon: ICONS.power, figure: { n, ...(most === null ? {} : { of: String(most) }) }, left, most, fill: most ? clampPct((num(left) / most) * 100) : null, tip: loc("powerTip", { name, n, of: most ?? "—" }) };
  });
}

/**
 * @param {Holder} actor
 * @returns {BoardCell[]}
 */
function fateCells(actor) {
  if (!heroicFateOn() || actor.type !== ACTOR_TYPE.character) return [];
  const left = num(actor.system.details?.fatepoints);
  const word = game.i18n.localize("ACKS.details.fate");
  return [{ key: "fate", kind: "fate", id: "fate", pin: "res:fate", word, icon: ICONS.fate, figure: { icon: ICONS.fate, n: String(left) }, left, most: null, tip: loc("thingTip", { name: word, n: left }) }];
}

/**
 * Whether a thing or a power has anything to count.
 * @param {Holder} actor
 * @param {Thing} item
 */
export const countable = (actor, item) => countsOf(actor, item).length > 0 || (STACKED.has(item.type) && thingCount(item).left !== null);

/** The choice kept for a sheet: what its owner added, and what of the board's own picks they took off. */
const choiceOf = (/** @type {Holder} */ actor) => {
  const kept = flagOf(actor).board;
  return { on: Array.from(kept?.on ?? []), off: Array.from(kept?.off ?? []) };
};

/**
 * Every cell counted for an actor, the chosen first.
 * @param {Holder} actor
 */
function countedOf(actor) {
  const { on, off } = choiceOf(actor);
  const items = [...actor.items];
  const cellsOf = (/** @type {Thing} */ item) => {
    const powers = powerCells(actor, item);
    return powers.length ? powers : [thingCell(item)];
  };
  const chosen = on.flatMap((id) => {
    const item = items.find((i) => i.id === id);
    return item ? cellsOf(item) : [];
  });
  const own = items.filter((i) => !on.includes(i.id) && !off.includes(i.id)).flatMap((i) => (stackKind(i) && num(stackCountOf(i)) > 0 ? [thingCell(i)] : powerCells(actor, i)));
  const isThing = (/** @type {BoardCell} */ c) => c.kind === "item";
  const all = [...chosen, ...own.filter(isThing), ...own.filter((c) => !isThing(c)), ...(off.includes("fate") ? [] : fateCells(actor))];
  return { all, things: all.filter(isThing), powers: all.filter((c) => !isThing(c)) };
}

/** What a spell of each level costs a caster who spends points, in words. */
const costsOf = (/** @type {Pool} */ pool) => Object.entries(pool.costs ?? {}).map(([level, n]) => loc("costTip", { level, n }));

/**
 * A pool's cells: one for each spell level it has slots at, one for its points, or the rung of its ladder.
 * @param {Pool} pool
 * @returns {BoardCell[]}
 */
function poolCells(pool) {
  const pin = `res:pool-${pool.key}`;
  const shared = { id: pool.key, pin, icon: "fa-solid fa-wand-magic-sparkles" };
  const ofMost = (/** @type {Spent} */ { max, used }) => ({ figure: { n: String(max - used), of: String(max) }, left: max - used, most: max, fill: clampPct(((max - used) / max) * 100) });
  if (pool.slots) return pool.slots.map((s) => ({ ...shared, kind: "slot", key: `slot-${pool.key}-${s.n}`, level: s.n, word: "", ...ofMost(s), tip: loc("slotTip", { list: pool.label, level: s.n, left: s.max - s.used, max: s.max }) }));
  if (pool.pool) return [{ ...shared, key: `points-${pool.key}`, kind: "points", word: loc("pointsLeft"), cls: "is-wide", ...ofMost(pool.pool), tip: [loc("pointsTip", { list: pool.label, left: pool.pool.max - pool.pool.used, max: pool.pool.max }), ...costsOf(pool)].join(" · ") }];
  return [{ ...shared, key: `rung-${pool.key}`, kind: "rung", word: pool.ladder ?? "", cls: "is-wide", figure: { n: pool.capacity ?? "—" }, left: null, most: null, tip: [pool.label, pool.ladder, pool.capacity].filter(Boolean).join(" · ") }];
}

/**
 * The slots the system stores for a caster whose class gives none; in edit mode every level, to be typed.
 * @param {Holder} actor
 * @param {boolean} editing
 * @returns {BoardRow[]}
 */
function storedRow(actor, editing) {
  const { spells: stored } = actor.system;
  if (!stored?.enabled) return [];
  const spells = [...actor.items].filter((i) => i.type === ITEM_TYPE.spell);
  const slots = /** @type {(Spent & {lvl: string | number})[]} */ (casterSlots(actor._source?.system?.spells ?? stored, spells));
  const held = new Map(slots.map((s) => [Number(s.lvl), s]));
  const levels = editing ? Array.from({ length: COLUMNS }, (_, i) => i + 1) : [...held.keys()].filter((n) => n >= 1 && n <= COLUMNS);
  const cells = levels.map((n) => {
    const { used, max } = held.get(n) ?? { used: 0, max: 0 };
    const left = Math.max(0, max - used);
    return { key: `stored-${n}`, kind: "stored", id: "", level: n, pin: "", icon: "", word: "", figure: { n: String(left), of: String(max) }, left, most: max, fill: max ? clampPct((left / max) * 100) : 0, tip: loc("slotTip", { list: game.i18n.localize("ACKS.category.spells"), level: n, left, max }) };
  });
  return cells.length ? [{ key: "stored", label: game.i18n.localize("ACKS.category.spells"), source: "", icon: sourceOf(null).icon, slots: true, cells }] : [];
}

/**
 * @param {Holder} actor
 * @param {boolean} editing
 * @returns {BoardRow[]}
 */
function magicRows(actor, editing) {
  const pools = poolsOf(actor);
  if (!pools.length) return storedRow(actor, editing);
  return pools.map((pool) => {
    const source = sourceOf(pool);
    return { key: pool.key, label: pool.label, source: source.key, icon: source.icon, slots: Boolean(pool.slots), cells: poolCells(pool) };
  });
}

/**
 * What a body goes without: the word of its rung, tinted by whether the rung costs it anything.
 * @param {import("../lib/survival.mjs").Rung | undefined} rung
 */
function goingWithout(rung) {
  if (!rung || rung.rung <= 0) return {};
  const word = game.i18n.localize(rung.label);
  return rung.drains ? { word, cls: "is-bad", corner: "fa-solid fa-burst" } : { word, cls: "is-warn", corner: "fa-solid fa-triangle-exclamation" };
}

/**
 * Food or water in days, with the rung of its ladder in the word's place once a body goes without.
 * @param {Holder} actor
 * @param {"food" | "water"} kind
 * @returns {BoardCell}
 */
function needCell(actor, kind) {
  const water = kind === "water";
  const days = water ? waterDaysOf(actor) : foodDaysOf(actor);
  const kinds = water ? ["water"] : ["food", "hunt"];
  const unsized = [...actor.items].filter((i) => {
    const read = /** @type {{kind: string, units: number, sized: boolean} | null} */ (provisionOf(i));
    return read && kinds.includes(read.kind) && read.units > 0 && !read.sized;
  });
  const state = survivalStateOf(actor);
  const word = loc(kind);
  const without = goingWithout(water ? HYDRATION[state.hydration] : NOURISHMENT[state.nourishment]);
  const unknown = days === 0 && unsized.length > 0;
  const n = unknown ? "—" : shown(days);
  const tip = [unknown ? loc("unsizedTip", { kind: word, names: unsized.map((i) => i.name).join(", ") }) : loc("daysTip", { kind: word, n }), without.word ?? ""].filter(Boolean).join(" · ");
  return { key: kind, kind, id: kind, pin: water ? "res:water" : "res:rations", word, icon: ICONS[kind], figure: { icon: ICONS[kind], n, unit: loc("days") }, left: unknown ? null : days, most: null, tip, ...without };
}

/**
 * The rail's reading of the light as a cell: the turns a flame has left, else how far this character sees.
 * @param {Light} light
 * @returns {BoardCell}
 */
function lightBoardCell(light) {
  const turns = light.turns ?? null;
  const { icon, tone } = light;
  const figure = turns === null ? { icon, n: light.sub === "" ? "—" : light.sub } : { icon, n: shown(turns), unit: loc("turns") };
  const lit = tone === "tm" ? "is-lit" : `is-${tone}`;
  return { key: "light", kind: "light", id: "light", pin: "", word: loc("light"), icon, figure, left: turns, most: null, action: "lightMenu", cls: tone ? lit : "", fill: light.pct, tip: light.title };
}

/** The empty socket a thing or a power is put on the board by. */
const socketCell = () => ({ key: "socket", kind: "socket", id: "", pin: "", word: "", icon: "", figure: null, left: null, most: null, cls: "is-pad", tip: loc("socketTip") });

/** The level words over the slot rows, as many as the longest reaches; null where no row has slots. */
function headsOf(/** @type {BoardRow[]} */ rows) {
  const top = Math.max(0, ...rows.filter((row) => row.slots).flatMap((row) => row.cells.map((c) => c.level ?? 0)));
  return top ? Array.from({ length: top }, (_, i) => loc("level", { n: i + 1 })) : null;
}

/**
 * The board of an actor: its lists, its supplies and its powers. From two lists on the powers share the
 * supplies' row, so the board stays as low as it can.
 * @param {Holder} actor
 * @param {From} [from]  the rail's light, and whether the sheet is in edit mode
 * @returns {{heads: string[] | null, rows: BoardRow[]}} `heads` names the spell levels
 */
export function boardOf(actor, { light = null, editing = false } = {}) {
  const lists = magicRows(actor, editing);
  const { all, things, powers } = countedOf(actor);
  const crowded = lists.length > 1;
  const needs = [needCell(actor, "food"), needCell(actor, "water")];
  const base = light ? [...needs, lightBoardCell(light)] : needs;
  const counted = (crowded ? all : things).slice(0, COLUMNS - base.length);
  const asked = (/** @type {BoardCell} */ cell) => ({ ...cell, off: editing });
  const eats = actor.type === ACTOR_TYPE.character || counted.length > 0 || needs.some((c) => num(c.left) > 0 || c.cls);
  const cells = [...base, ...counted.map(asked)];
  // A chosen thing stands before the board's own picks, so the socket is there while one of those can make way.
  const { on } = choiceOf(actor);
  if (editing && (cells.length < COLUMNS || counted.some((c) => !on.includes(c.id)))) cells.push(socketCell());
  const supplies = { key: "supplies", label: loc("supplies"), icon: "fa-suitcase acks-extras-gi--knapsack", cells };
  const own = { key: "powers", label: loc("powers"), icon: "fa-hand-fist", cells: powers.slice(0, COLUMNS).map(asked) };
  return { heads: headsOf(lists), rows: [...lists, ...(eats ? [supplies] : []), ...(!crowded && powers.length ? [own] : [])] };
}

/**
 * The cells a folded sheet keeps, for its bar.
 * @param {Holder} actor
 */
export function boardPins(actor) {
  const pins = flagOf(actor).pins ?? [];
  const lists = poolsOf(actor).map((pool) => {
    const kept = pool.slots ?? (pool.pool ? [pool.pool] : null);
    const left = kept ? kept.reduce((n, s) => n + s.max - s.used, 0) : pool.capacity;
    return { id: `res:pool-${pool.key}`, label: pool.label, count: left, icon: "fa-solid fa-wand-magic-sparkles" };
  });
  // Two stacks kept under one star, torches or oil, are one count.
  const cells = [needCell(actor, "food"), needCell(actor, "water"), ...countedOf(actor).all];
  const kept = [...new Set(cells.map((c) => c.pin))].map((id) => {
    const [first, ...more] = cells.filter((c) => c.pin === id);
    return { id, label: first?.word, count: more.length ? shown(more.reduce((n, c) => n + num(c.left), num(first?.left))) : first?.figure?.n, icon: first?.icon };
  });
  return [...lists, ...kept].filter((c) => pins.includes(c.id));
}

/**
 * The board choice with one thing put on or taken off it.
 * @param {Choice} choice
 * @param {string} id  an item's id, or `fate`
 * @param {boolean} on
 */
export const chosen = (choice, id, on) => ({ on: [...choice.on.filter((x) => x !== id), ...(on ? [id] : [])], off: [...choice.off.filter((x) => x !== id), ...(on ? [] : [id])] });

/**
 * Keep that a thing or a power is counted on this actor's board, or is not.
 * @param {Holder} actor
 * @param {string} id
 * @param {boolean} on
 */
export async function setOnBoard(actor, id, on) {
  await actor.setFlag(MODULE_ID, "sheet", { ...flagOf(actor), board: chosen(choiceOf(actor), id, on) });
}

/**
 * The cell a press names, read from the actor as it stands now.
 * @param {Holder} actor
 * @param {string | undefined} key
 * @param {{editing?: boolean}} [from]
 */
export function cellOf(actor, key, { editing = false } = {}) {
  return [...magicRows(actor, editing).flatMap((row) => row.cells), needCell(actor, "food"), needCell(actor, "water"), ...countedOf(actor).all].find((cell) => cell.key === key) ?? null;
}

/**
 * Write what is left of a thing: through the store that counts it, else its own quantity.
 * @param {Thing} item
 * @param {number} left
 */
async function setThing(item, left) {
  const { left: held, most, unit } = thingCount(item);
  const by = left - num(held);
  if (unit === "charges") await item.update({ "system.charges.value": left });
  else if (most !== null && by < 0) await spendFrom(item, -by);
  else if (most !== null && by > 0) await poolInto(item, by);
  else if (most === null) {
    const at = quantityOf(item);
    if (at) await item.update({ [at.path]: left });
  }
}

/**
 * Write how often a power is still to be used.
 * @param {Holder} actor
 * @param {Thing} item
 * @param {string | undefined} use
 * @param {number} left
 */
async function setPower(actor, item, use, left) {
  const count = countsOf(actor, item).find((c) => c.key === use);
  if (count?.allowed != null) await keepCount(item, count, { allowed: count.allowed, used: Math.max(0, count.allowed - left) });
}

/**
 * Write a cell's figure by hand. What a cell reads from the pack in days is changed on the item.
 * @param {Holder} actor
 * @param {BoardCell} cell
 * @param {number} left  what is left, or for the system's own slots the most there are
 */
export async function setLeft(actor, cell, left) {
  const item = actor.items.get(cell.id);
  if (cell.kind === "slot") await adjustPool(actor, cell.id, `s${cell.level}`, num(cell.left) - left);
  else if (cell.kind === "points") await adjustPool(actor, cell.id, "points", num(cell.left) - left);
  else if (cell.kind === "stored") await actor.update({ [`system.spells.${cell.level}.max`]: left });
  else if (cell.kind === "fate") await actor.update({ "system.details.fatepoints": left });
  else if (cell.kind === "item" && item) await setThing(item, left);
  else if (cell.kind === "power" && item) await setPower(actor, item, cell.use, left);
}
