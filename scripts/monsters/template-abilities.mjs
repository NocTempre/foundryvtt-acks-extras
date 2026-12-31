// @ts-check
/**
 * What the abilities rolled for a generated creature do (MM pp. 71-74, 109-111, 119-120): the figures
 * each one's text prints, fitted to the creature's Hit Dice, size, age and attacks, and written where
 * the Judge edits them by hand. A figure the import did not read writes nothing.
 */
import { MODULE_ID } from "./constants.mjs";
import { componentItem } from "./component-item.mjs";
import { bindImpacts, bindStrikes, strikeFlag } from "./monster-strikes.mjs";
import { magicResistance } from "./monster-figures.mjs";
import { weaponBaseDamage } from "../lib/damage-type.mjs";
import { DAMAGE_TYPES } from "../lib/vocab.mjs";
import { getPath, setPath } from "../lib/dotted-path.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** @typedef {import("./monster-strikes.mjs").StrikeRow} StrikeRow */
/** @typedef {import("./monster-strikes.mjs").ItemData} ItemData */
/** @typedef {{attack: string, form?: string}} DiceOf an attack of the creature, or the one another body form of its age has */
/**
 * @typedef {StrikeRow & {of?: string, perHd?: string, reach?: string, diceOf?: DiceOf, typed?: string, steps?: string, bound?: string, option?: string, size?: string,
 *   name?: string, effects?: string[], cost?: number, weight6?: number, amount?: number, choose?: number, speed?: string, band?: string, marks?: string[], apart?: boolean, waived?: boolean, less?: boolean, unread?: string[]}} Give
 *   One located row. `perHd` is what a figure is counted by the creature's Hit Dice in: its `dice`, its Hit Dice alone (`count`) or a `share` of them;
 *   `reach` that its reach is feet for each, rounded up to `amount` (`nearest`) or at least that (`least`); `typed` where its damage type is read;
 *   `steps` the figure another row's `amount` replaces from an `option`, a `size` or a bound on, or a length its roll may name.
 * @typedef {{label: string, gives: Give[], texts: string[]}} Source an ability, or an axis option, and the outcomes its own roll came to
 * @typedef {{system: Record<string, unknown>, items: Record<string, unknown>[], flags: Record<string, unknown>}} Creature
 * @typedef {{axes?: {key: string, label?: string, options?: {key: string, label?: string, gives?: unknown[]}[]}[], cells?: {by?: string[], key?: string, items?: Record<string, unknown>[]}[]}} Template
 * @typedef {{hd: number, size: string, creature: Creature, template: Template, choices: Record<string, unknown>, source: Source, cite: string, types: string[]}} Context
 */

/** The sheet figures an `amount` is added to, by the row's field. */
const ADDED = Object.freeze({ armorClass: "ac.value", initiative: "initiative.mod", surpriseOthers: "surprise.surpriseothers", avoidSurprise: "surprise.avoidsurprise" });

/** @type {(obj: unknown, path: string) => string} The text at a path, blank where there is none. */
const textAt = (obj, path) => {
  const value = getPath(obj, path);
  return typeof value === "string" ? value : "";
};

/** @type {(name: unknown) => string} */
const folded = (name) => (typeof name === "string" ? name.trim().toLowerCase() : "");

/**
 * A die formula rolled once for each Hit Die.
 * @param {string} dice
 * @param {number} hd
 */
const perHitDie = (dice, hd) => dice.replaceAll(/\d+(?=d\d)|(?<=[+-]\s*)\d+/gu, (figure) => String(Number(figure) * hd));

/**
 * The damage types a text names, in its order.
 * @param {unknown} text
 * @returns {string[]}
 */
const typesIn = (text) => (typeof text === "string" ? text.toLowerCase().split(/[^a-z]+/u).filter((word) => Object.hasOwn(DAMAGE_TYPES, word) && word !== "varies") : []);

/**
 * Whether a step stands for this creature: from an option of an axis on, at a size, or on one side of a bound on its Hit Dice or its attacks.
 * @param {Give} row
 * @param {Context} context
 */
function stands({ option, size, bound, choose }, { template, choices, hd, size: own, creature }) {
  if (size) return size === own;
  if (option) {
    return (template.axes ?? []).some(({ key, options = [] }) => {
      const from = options.findIndex((each) => folded(each.label).startsWith(folded(option)));
      return from !== -1 && options.findIndex((each) => each.key === choices[key]) >= from;
    });
  }
  if (!bound) return true;
  if (choose === undefined) return false;
  if (bound === "attacks") return attacksOf(creature).length === choose;
  return bound === "atMost" ? hd <= choose : hd >= choose;
}

/**
 * The last figure of a row's steps that stands, else the row's own.
 * @param {string} figure
 * @param {number|undefined} own
 * @param {Context} context
 * @returns {number|undefined}
 */
const steppedTo = (figure, own, context) => context.source.gives.findLast((row) => row.field === "step" && row.steps === figure && row.amount !== undefined && stands(row, context))?.amount ?? own;

/** @type {(creature: Creature) => ItemData[]} The attacks of a creature's first routine. */
const attacksOf = ({ items }) => /** @type {ItemData[]} */ (items).filter((item) => item.type === "weapon" && !item.flags?.[MODULE_ID]?.["attackMode"]);

/**
 * The attack a row takes its dice from: the creature's own, or the one of its age in another body form.
 * @param {DiceOf} wanted
 * @param {Context} context
 * @returns {Record<string, unknown>|undefined}
 */
function attackLike({ attack, form }, { creature, template, choices }) {
  const isIt = (/** @type {Record<string, unknown>} */ item) => getPath(item, `flags.${MODULE_ID}.naturalWeapon`) === attack;
  if (!form) return creature.items.find((item) => isIt(item));
  const cell = (template.cells ?? []).find(({ by = [], key }) => key === [choices[by[0] ?? ""], form].join("|"));
  return cell?.items?.find((item) => isIt(item));
}

/**
 * How long the effect lasts, by the step whose length the outcome of the ability's own roll names.
 * @param {Source} source
 */
function lastingIn({ gives, texts }) {
  const spoken = texts.map((text) => folded(text).replaceAll(" ", ""));
  const { rounds, unit } = gives.find((row) => row.steps === "lasting" && spoken.some((text) => text.includes(`${row.rounds}${row.unit}`))) ?? {};
  return rounds && unit ? { rounds, unit } : {};
}

/**
 * What a row's figure comes to: counted by the creature's Hit Dice, another attack's dice, or as printed.
 * @param {Give} row
 * @param {number} hd
 * @param {Record<string, unknown>|undefined} like
 */
function rollOf({ perHd, roll, choose }, hd, like) {
  if (perHd === "count") return String(hd);
  if (perHd === "share") return choose ? String(Math.max(1, Math.floor(hd / choose))) : undefined;
  if (perHd === "dice") return roll && perHitDie(roll, hd);
  return like ? textAt(like, "system.damage.base.formula") : roll;
}

/**
 * The reach of a row whose page counts it in feet for each Hit Die.
 * @param {Give} row
 * @param {number} hd
 */
function reachOf({ range = 0, reach, amount }, hd) {
  if (!range || !amount || !reach) return range;
  return reach === "nearest" ? Math.ceil((range * hd) / amount) * amount : Math.max(range * hd, amount);
}

/**
 * The damage types of a row whose page names them elsewhere: in the chosen option, in the outcome its ability rolled, or on the attack it is like.
 * @param {Give} row
 * @param {Context} context
 * @param {Record<string, unknown>|undefined} like
 * @returns {string[]}
 */
function typesOf({ typed, damage = [] }, { types, source }, like) {
  if (typed === "option") return types;
  if (typed === "roll") return source.texts.flatMap((text) => typesIn(text));
  const held = like && getPath(like, "system.damage.base.types");
  return Array.isArray(held) ? typesIn(held.join(" ")) : damage;
}

/**
 * A strike's row with its figures fitted to the creature.
 * @param {Give} row
 * @param {Context} context
 * @returns {StrikeRow & {unread?: string[]}}
 */
function fitted(row, context) {
  const like = row.diceOf && attackLike(row.diceOf, context);
  const roll = rollOf(row, context.hd, like);
  const damage = typesOf(row, context, like);
  const saveMod = steppedTo("save", row.save?.modifier?.flat, context);
  const kickerAt = row.kickerAt && steppedTo("from", row.kickerAt, context);
  return {
    ...row,
    ...(roll ? { roll } : {}),
    ...(damage.length ? { damage } : {}),
    ...(row.save && saveMod !== undefined ? { save: { ...row.save, modifier: { flat: saveMod } } } : {}),
    ...(row.range ? { range: reachOf(row, context.hd) } : {}),
    ...(kickerAt ? { kickerAt } : {}),
    ...(row.typed === "roll" ? lastingIn(context.source) : {}),
  };
}

/**
 * The attack a row names, its creature's first where it names that.
 * @param {Give} row
 * @param {Creature} creature
 * @returns {string|number|undefined}
 */
function namedBy({ on }, creature) {
  if (on !== "first") return on;
  return textAt(attacksOf(creature)[0], `flags.${MODULE_ID}.naturalWeapon`) || undefined;
}

/**
 * The attacks a strike comes on with: those its row names, or as many of the first routine as it states, and none that already forces something.
 * @param {Give} row
 * @param {Creature} creature
 */
function bearersOf(row, creature) {
  const isFree = (/** @type {ItemData} */ item) => !item.flags?.[MODULE_ID]?.["strike"];
  const own = attacksOf(creature);
  if (row.on === "any") return own.slice(0, row.choose ?? own.length).filter((item) => isFree(item));
  const name = namedBy(row, creature);
  return /** @type {ItemData[]} */ (creature.items).filter((item) => name !== undefined && item.type === "weapon" && item.flags?.[MODULE_ID]?.["naturalWeapon"] === name && isFree(item));
}

/**
 * A strike on the attacks it comes on with, and on the ability itself or on one of its own.
 * @param {Give} row
 * @param {Context} context
 */
function giveStrike(row, context) {
  const { creature, source, cite } = context;
  const strike = fitted(row, context);
  if (row.ability) {
    creature.items.push(...bindStrikes([strike], [], cite));
    return;
  }
  if (row.saveless ? strike.unread : !strike.save?.category) return;
  const flag = strikeFlag(strike, cite);
  const ability = creature.items.filter((item) => item["type"] === "ability" && folded(item["name"]) === folded(source.label));
  for (const item of [...bearersOf(row, creature), ...ability]) setPath(item, `flags.${MODULE_ID}.strike`, structuredClone(flag));
}

/**
 * The attacks an ability adds, with the dice another body form's has; one kept `apart` is a routine of its own.
 * @param {Give} row
 * @param {Context} context
 */
function giveAttack(row, context) {
  const like = row.diceOf && attackLike(row.diceOf, context);
  if (!like) return;
  const { items } = context.creature;
  const name = row.apart ? context.source.label : String(like["name"]).replace(/\s*\d+$/u, "");
  const modes = items.map((item) => Number(getPath(item, `flags.${MODULE_ID}.attackMode`) ?? 0));
  for (let left = row.apart ? 1 : row.amount ?? 0; left > 0; left--) {
    const held = items.filter((item) => item["type"] === "weapon" && folded(item["name"]).replace(/\s*\d+$/u, "") === folded(name)).length;
    const item = structuredClone(like);
    item["name"] = held ? `${name} ${held + 1}` : name;
    if (row.apart) {
      setPath(item, `flags.${MODULE_ID}.attackMode`, Math.max(0, ...modes) + 1);
      setPath(item, `flags.${MODULE_ID}.naturalWeapon`, folded(row.on));
      setPath(item, "system.equipped", false);
    }
    items.push(item);
  }
}

/**
 * Speeds raised or lowered: by the page's feet, or by those feet for each full step of the running speed. The combat speed keeps its share.
 * @param {Give} row
 * @param {Context} context
 */
function giveSpeed(row, { creature }) {
  const rows = /** @type {{type: string, combat: number|null, run: number|null}[]} */ (getPath(creature.flags, `${MODULE_ID}.extras.speeds`) ?? []);
  const flies = rows.some(({ type }) => type === "fly");
  const moved = (/** @type {number} */ run) => Math.max(0, run + (row.less ? -1 : 1) * (row.amount ?? 0) * (row.choose ? Math.floor(run / row.choose) : 1));
  const isMeant = (/** @type {string} */ type) => row.speed === "all" || type === (row.speed === "best" && flies ? "fly" : "land");
  for (const speed of rows.filter(({ type, run }) => run && isMeant(type))) {
    const run = moved(speed.run ?? 0);
    if (speed.combat && speed.run) speed.combat = Math.round((speed.combat * run) / speed.run);
    speed.run = run;
  }
  const base = Number(getPath(creature.system, "movement.base") ?? 0);
  if (base && isMeant("land")) setPath(creature.system, "movement.base", moved(base));
}

/**
 * The marks an ability sets on the creature's immunities or resistances.
 * @param {Give} row
 * @param {Context} context
 */
function giveDefense(row, context) {
  if (!row.waived || !row.band || !stands(row, context)) return;
  for (const mark of row.marks ?? []) setPath(context.creature.flags, `${MODULE_ID}.extras.defenses.${row.band}.${mark}`, true);
}

/**
 * A figure added to the sheet's own.
 * @param {Give} row
 * @param {string} path
 * @param {Context} context
 */
function giveFigure(row, path, context) {
  const amount = steppedTo(row.field ?? "", row.amount, context);
  if (amount !== undefined) setPath(context.creature.system, path, Number(getPath(context.creature.system, path) ?? 0) + amount);
}

/**
 * @param {Give} row
 * @param {Context} context
 */
function give(row, context) {
  const { creature, hd, cite } = context;
  const added = Object.entries(ADDED).find(([field]) => field === row.field)?.[1];
  if (added) giveFigure(row, added, context);
  else if (row.field === "strike") giveStrike(row, context);
  else if (row.field === "attack") giveAttack(row, context);
  else if (row.field === "speed") giveSpeed(row, context);
  else if (row.field === "defense") giveDefense(row, context);
  else if (row.field === "impact") bindImpacts([{ ...row, on: namedBy(row, creature) }], /** @type {ItemData[]} */ (creature.items));
  else if (row.field === "magicResistance" && row.amount !== undefined) creature.items.push(...magicResistance([{ ...row, amount: row.less ? hd - row.amount : hd + row.amount }], cite, []));
  else if (row.field === "attackType") {
    for (const item of attacksOf(creature)) setPath(item, "system.damage", weaponBaseDamage(textAt(item, "system.damage.base.formula"), row.damage?.[0], true));
  }
}

/**
 * The special components a creature has of its abilities, in the order the abilities came, until its option's
 * number of abilities have given theirs. One that several abilities share is worth, and weighs, that many
 * times as much, serves all their effects (MM 111) and counts for each of them.
 * @param {Creature} creature
 * @param {Give[]} gives
 */
function giveParts(creature, gives) {
  const worth = gives.find(({ field }) => field === "partWorth");
  if (!worth) return;
  let left = worth.choose ?? 1;
  for (const [name, rows] of Map.groupBy(gives.filter(({ field }) => field === "part"), (row) => row.name ?? "")) {
    if (left <= 0) return;
    left -= rows.length;
    const effects = [...new Set(rows.flatMap((row) => row.effects ?? []))];
    creature.items.push(componentItem({ name, effects, cost: (worth.cost ?? 0) * rows.length, weight6: (worth.weight6 ?? 0) * rows.length }));
  }
}

/** @type {(value: unknown) => Give[]} */
const givesOf = (value) => (Array.isArray(value) ? value.filter((row) => isRecord(row)) : []);

/** @typedef {{key: string, innate?: Record<string, string[]>, types?: {cell: string, field: string}}} StatedAxis */
/** @typedef {{get: (key: string) => unknown}} Held */

/**
 * Add to a template what its menu rows and its options give a creature: the figures the entry's
 * `values` located for them, the damage type an option's cell names, and the abilities it has for nothing.
 * @param {object} made
 * @param {{key: string, options: {key: string, innate?: string[], gives?: Give[]}[]}[]} made.axes
 * @param {{label?: string, gives?: Give[]}[]} made.rows the menu's rows
 * @param {Held} made.cells each axis's printed cells by option
 * @param {{values?: unknown}} made.located the entry's fields as read: in `values` the located rows, `of` naming the `menu` row's label or the axis and option each belongs to
 * @param {unknown} stated the axes as the entry states them
 */
export function addGives({ axes, rows, cells, located: { values } }, stated) {
  const given = givesOf(values);
  const givesTo = (/** @type {string} */ place, /** @type {string} */ key) => given.filter(({ of }) => of === `${place}|${key}`).map(({ of: _of, ...row }) => row);
  for (const row of rows) row.gives = givesTo("menu", row.label ?? "");
  for (const { key, innate = {}, types } of /** @type {StatedAxis[]} */ (stated ?? [])) {
    const printed = /** @type {Map<string, Record<string, unknown>>|undefined} */ (cells.get(key));
    for (const option of axes.find((axis) => axis.key === key)?.options ?? []) {
      const cell = types && printed?.get(option.key)?.[types.cell];
      const damage = typesIn(Array.isArray(cell) ? cell.map((type) => textAt(type, "key")).join(" ") : cell);
      option.innate = innate[option.key] ?? [];
      option.gives = [...(types && damage.length ? [{ field: types.field, damage }] : []), ...givesTo(key, option.key)];
    }
  }
}

/**
 * Write what a generated creature's chosen options and rolled abilities give it.
 * @param {Creature} creature the resolved payload, changed in place
 * @param {{template: {system: Template}, choices: Record<string, unknown>, picks: {label?: string, gives?: unknown[], subResult?: {texts?: string[]}|null}[]}} made
 */
export function applyAbilities(creature, { template: actor, choices, picks }) {
  const template = actor.system;
  const cite = textAt(actor, `flags.${MODULE_ID}.cookbook.cite`);
  const chosen = (template.axes ?? []).flatMap(({ key, options = [] }) => options.filter((option) => option.key === choices[key]));
  const options = chosen.map(({ label = "", gives }) => ({ label, gives: givesOf(gives), texts: [] }));
  const sources = [...options, ...picks.map(({ label = "", gives, subResult }) => ({ label, gives: givesOf(gives), texts: subResult?.texts ?? [] }))];
  if (sources.every((source) => source.gives.length === 0)) return;
  const hd = Math.max(1, Number.parseInt(String(getPath(creature.system, "hp.hd")), 10) || 1);
  const size = textAt(creature.flags, `${MODULE_ID}.extras.size`);
  const types = options.flatMap(({ gives }) => gives.filter((row) => row.field === "breathType").flatMap((row) => row.damage ?? []));
  for (const source of sources) for (const row of source.gives) give(row, { hd, size, creature, template, choices, source, cite, types });
  giveParts(creature, sources.flatMap(({ gives }) => gives));
}
