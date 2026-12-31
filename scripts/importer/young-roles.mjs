// @ts-check
/**
 * The young, mates and dependants a creature's prose gives a stat block of their
 * own, as cells of its template's Role axis. A figure the page prints stands as
 * printed; what it leaves out is worked out from the grown creature by the age
 * rules (MM p. 353, `lib/creature-growth.mjs`), and with no tables imported it
 * stays the grown creature's.
 */
import { MODULE_ID } from "./constants.mjs";
import { fightsAsCell, roleAxis } from "./leader-roles.mjs";
import { damageTotal, leaderThrow } from "../monsters/leader-cell.mjs";
import { hdOf } from "../monsters/hit-dice.mjs";
import { importedThrowLadder, ladderThrowAt, throwStep } from "../monsters/attack-ladder.mjs";
import { YOUNG_ROLES } from "../monsters/roles.mjs";
import { weaponPayload } from "./weapon-payload.mjs";
import { attributeModifier, hdFormula } from "../lib/actor-read.mjs";
import { grow } from "../lib/creature-growth.mjs";
import { growthTables } from "../lib/creature-tables.mjs";
import { isNaturalAttack } from "../lib/item-model.mjs";
import { carriesAsHumanoid } from "../lib/load-rule.mjs";
import { combatOfRun } from "../lib/movement-scales.mjs";
import { sizeSquares } from "../monsters/sizes.mjs";

/** @typedef {import("../lib/creature-growth.mjs").Figures} Figures */
/** @typedef {import("../lib/creature-growth.mjs").Speed} Speed */
/** @typedef {{count?: number, name: string, dice: string, types: string, extraordinary?: string}} Strike */
/** @typedef {{[naturalWeapon: string]: Strike[]}} Mode the strikes of one routine, by the natural weapon each is */
/** @typedef {{ac: number, hd?: string, hp?: number, hpDice?: string, morale?: number, size?: string, throw?: number, speeds?: {[mode: string]: number}, modes?: Mode[], as?: string}} Printed */
/** @typedef {{ac?: {value?: number}, hp?: {max?: number}, attack?: {throw?: number}, details?: {morale?: number}}} Sheet */
/** @typedef {{type?: string, name?: string, system?: {damage?: {base?: {formula?: string}}}}} Held */
/** @typedef {{key: string, merge?: Sheet, items?: Held[], flags?: {[scope: string]: {extras?: Entry}}, token?: object}} Option */
/** @typedef {{hd?: {count?: number, bonus?: number|null}, size?: string, types?: string[], load?: {normal?: number|null, capacity?: number|null}, saveAs?: {level?: number|null}, speeds?: (Omit<Speed, "expedition"> & {expedition?: number|null, hover?: boolean})[], secondary?: {expeditionSpeed?: number|null, intelligence?: string}}} Entry */
/** @typedef {{option: Option, printed: Printed, role: string}} Asked */

/** The key a strike is stated under where it is no natural weapon of the module's list. */
const NO_NATURAL = "other";
/** The dependants whose body is another than the grown creature's, so that they move only as printed. */
const OTHER_BODIES = Object.freeze(["larva", "tadpole"]);
/** The age each role stands at; one that is not here is grown. */
const AGES = Object.freeze(new Map([["juvenile", "juvenile"], ["foal", "juvenile"], ["baby", "baby"], ["hatchling", "baby"], ["larva", "baby"], ["tadpole", "baby"]]));
/** What a Hit Die rolls on average. */
const HIT_DIE_AVERAGE = 4.5;

/** @type {(name: string) => string} */
const titled = (name) => name.charAt(0).toUpperCase() + name.slice(1);

/** The token's footprint at a size, empty where the frontage table is not imported. */
const footprint = (/** @type {string} */ size) => {
  const squares = sizeSquares(size);
  return squares ? { width: squares.w, height: squares.h } : {};
};

/** @type {(option: Option) => Entry} */
const entryOf = (option) => option.flags?.[MODULE_ID]?.extras ?? {};

/** The grown creature's speeds, a pace its entry leaves out as null. */
const heldSpeeds = (/** @type {Option} */ option) => (entryOf(option).speeds ?? []).map((speed) => ({ ...speed, expedition: speed.expedition ?? null }));

/** What the grown creature's sheet holds of its figures. */
function sheetOf(/** @type {Option} */ { merge }) {
  return { hp: merge?.hp?.max ?? 0, throw: merge?.attack?.throw ?? null, ac: merge?.ac?.value ?? null, morale: merge?.details?.morale ?? null };
}

/** What the grown creature's stat block entry holds of its figures. */
function blockOf(/** @type {Option} */ option) {
  const { hd, load, saveAs, size = "" } = entryOf(option);
  return {
    rating: { count: hd?.count ?? 0, bonus: hd?.bonus ?? 0 },
    normal: load?.normal ?? null,
    capacity: load?.capacity ?? null,
    saveLevel: saveAs?.level ?? null,
    size,
    speeds: heldSpeeds(option).map(({ type, combat, run, expedition }) => ({ type, combat, run, expedition })),
  };
}

/** The grown creature an option holds, as `lib/creature-growth.mjs` takes one. */
function grownOf(/** @type {Option} */ option) {
  /** @type {Figures} */
  const base = {
    ...sheetOf(option),
    ...blockOf(option),
    noncombatant: false,
    scores: {},
    attacks: (option.items ?? []).filter((item) => isNaturalAttack(item)).map(({ name = "", system }) => ({ id: "", name, formula: system?.damage?.base?.formula ?? "" })),
  };
  const { secondary, types = [] } = entryOf(option);
  const intelligence = secondary?.intelligence;
  /** @type {import("../lib/creature-growth.mjs").Kind} */
  const kind = { types, mindless: intelligence === "mindless", sapient: intelligence === "sapient", humanoid: carriesAsHumanoid(option.flags ? { flags: option.flags } : null) };
  return { base, kind };
}

/**
 * The grown creature's figures, and what the age rules make of them, null for a grown role or with no tables.
 * @param {Asked} asked
 */
function reckoned({ option, role }) {
  const { base, kind } = grownOf(option);
  const age = AGES.get(role) ?? "";
  const tables = age ? growthTables() : null;
  if (!tables) return { base, age, young: null };
  const ladder = importedThrowLadder().rows;
  const young = grow(base, kind, { age, byScores: false, gained: [], scores: base.scores }, tables, {
    modifierOf: (score) => attributeModifier(score),
    throwAt: (rating) => ladderThrowAt(ladder, throwStep(rating)),
  });
  return { base, age, young };
}

/** The weapons of the printed routines, a strike made more than once an item for each time. */
const weaponsOf = (/** @type {Mode[]} */ modes) => modes.flatMap((mode, attackMode) => Object.entries(mode).flatMap(([natural, strikes]) => {
  const total = strikes.reduce((sum, { count = 1 }) => sum + count, 0);
  const each = strikes.flatMap((strike) => Array.from({ length: strike.count ?? 1 }, () => strike));
  return each.map(({ name, dice, types, extraordinary }, i) => weaponPayload(total > 1 && i > 0 ? `${titled(name)} ${i + 1}` : titled(name), dice, {
    naturalWeapon: natural === NO_NATURAL ? null : natural, damageType: types, attackMode, extraordinary: extraordinary !== undefined,
  }));
}));

/** The attack line as a stat block sets it: how many, which, the throw, then the damage of each. */
function attackLine(/** @type {Mode[]} */ modes, /** @type {number|null} */ hit) {
  const routines = modes.map((mode) => Object.values(mode).flat());
  const counts = routines.map((strikes) => strikes.reduce((sum, { count = 1 }) => sum + count, 0));
  const names = routines.map((strikes) => strikes.map(({ count = 1, name }) => (count > 1 ? `${count} ${name}` : name)).join(", "));
  const dealt = routines.map((strikes) => strikes.flatMap(({ count = 1, dice }) => Array.from({ length: count }, () => dice)).join(" / "));
  return `${[...new Set(counts)].join(" or ")} (${names.join(" or ")}${hit === null ? "" : ` ${hit}+`}) — ${dealt.join(" or ")}`;
}

/**
 * The speeds: each mode the page prints as printed, its expedition pace in the
 * grown creature's proportion, and the others as the age leaves them.
 * @param {Asked} asked
 * @param {Speed[]|undefined} aged
 */
function speedsOf({ option, printed, role }, aged) {
  const held = heldSpeeds(option);
  const pace = (/** @type {Speed|undefined} */ grown, /** @type {number} */ run) => (grown?.expedition && grown.run ? Math.round((grown.expedition * run) / grown.run) : null);
  const stated = Object.entries(printed.speeds ?? {}).map(([type, run]) => ({
    type, combat: combatOfRun(run), run, hover: false, expedition: pace(held.find((speed) => speed.type === type), run),
  }));
  if (OTHER_BODIES.includes(role)) return stated;
  const kept = held.map((speed, i) => ({ ...speed, ...aged?.[i] })).filter(({ type, run }) => run && stated.every((speed) => speed.type !== type));
  return [...stated, ...kept].toSorted((a, b) => held.findIndex(({ type }) => type === a.type) - held.findIndex(({ type }) => type === b.type));
}

/** The rating and hit points: the printed dice at their average, the printed points, or points rolled on a die of their own. */
function bodyOf(/** @type {Printed} */ { hd, hp, hpDice }) {
  const rating = /** @type {{count: number, bonus: number|null}|null} */ (hdOf(hd ?? hpDice ?? `${hp} hp`)) ?? { count: 0, bonus: null };
  const formula = hp === undefined ? hpDice ?? hdFormula({ count: rating.count, bonus: rating.bonus ?? 0 }) ?? "" : String(hp);
  const points = hp ?? Math.max(1, Math.floor(rating.count * HIT_DIE_AVERAGE + (rating.bonus ?? 0)));
  return { rating: { count: rating.count, bonus: rating.bonus ?? null }, hp: { hd: formula, value: points, max: points } };
}

/**
 * What the sheet's growth press takes the creature up from: the grown creature,
 * and what the rules alone would make of it, so that a printed figure is kept
 * as one set by hand is (`handKept`, `monsters/growth-facts.mjs`).
 * @param {Figures} base
 * @param {import("../lib/creature-growth.mjs").Grown|null} young
 */
function growthOf(base, young) {
  const { scores: _scores, ...written } = young ?? base;
  const { conHp: _con, beyond: _beyond, causes: _causes, weak: _weak, grounded: _grounded, ...figures } = /** @type {Record<string, unknown>} */ (written);
  return { base, gained: [], byScores: false, grownYears: null, written: Object.fromEntries(Object.entries(figures).filter(([, figure]) => figure !== null)) };
}

/** What a printed role's stat block entry holds, the grown creature's kept wherever neither the page nor the rules say. */
function entryPatch(/** @type {Asked} */ { option }, /** @type {{rating: object, fights: boolean, speeds: Speed[], age: string, size: string|undefined, normal: number|null|undefined}} */ { rating, fights, speeds, age, size, normal }) {
  const expeditionSpeed = speeds.find(({ expedition }) => expedition)?.expedition;
  const held = entryOf(option).secondary?.expeditionSpeed;
  return {
    hd: rating, noncombatant: !fights, speeds,
    ...(age ? { age } : {}),
    ...(size ? { size } : {}),
    ...(typeof normal === "number" ? { load: { normal } } : {}),
    ...(held && expeditionSpeed ? { secondary: { expeditionSpeed } } : {}),
  };
}

/** The attack throw a role makes: the printed one, or the grown creature's moved by the Hit Dice between them. */
function hitOf(/** @type {Printed} */ printed, /** @type {Figures} */ base, /** @type {{count: number, bonus: number|null}} */ rating) {
  const moved = /** @type {{value?: number}|null|undefined} */ (leaderThrow(base.throw, base.rating, rating, /** @type {null|undefined} */ (importedThrowLadder().rows)));
  return printed.throw ?? moved?.value ?? null;
}

/** One role's patch from its own printed stat block. */
function printedCell(/** @type {Asked} */ asked) {
  const { printed } = asked;
  const { base, age, young } = reckoned(asked);
  const { rating, hp } = bodyOf(printed);
  const modes = printed.modes ?? [];
  const hit = hitOf(printed, base, rating);
  const speeds = speedsOf(asked, young?.speeds);
  const size = printed.size ?? young?.size;
  return {
    merge: {
      ac: { value: printed.ac },
      hp,
      ...(speeds[0] ? { movement: { base: speeds[0].run } } : {}),
      ...(hit === null ? {} : { attack: { throw: hit } }),
      damage: damageTotal(0),
      attacks: modes.length > 0 ? attackLine(modes, hit) : "",
      // 0 is the sheet's blank, never the grown creature's award.
      details: { xp: 0, ...(printed.morale === undefined ? {} : { morale: printed.morale }) },
    },
    items: weaponsOf(modes),
    dropItemTypes: ["weapon"],
    ...(size && size !== base.size ? { token: footprint(size) } : {}),
    flags: { [MODULE_ID]: {
      extras: entryPatch(asked, { rating, fights: modes.length > 0, speeds, age, size, normal: young?.normal }),
      ...(age ? { growth: growthOf(base, young) } : {}),
    } },
  };
}

/**
 * A role with another member's characteristics: that member's figures, body and weapons.
 * @param {Option} option the member whose page says so
 * @param {Option} like
 * @param {string} role
 */
function likeCell(option, like, role) {
  const { merge, flags } = /** @type {{merge: object, flags: {[scope: string]: {extras?: object}}}} */ (fightsAsCell(like));
  const { size, load, mass } = /** @type {Record<string, unknown>} */ (like.flags?.[MODULE_ID]?.extras ?? {});
  const age = AGES.get(role);
  return {
    merge, dropItemTypes: ["weapon"], token: like.token ?? {},
    items: structuredClone((like.items ?? []).filter((item) => item.type === "weapon")),
    flags: { [MODULE_ID]: { extras: { ...flags[MODULE_ID]?.extras, ...structuredClone({ size, load, mass }), ...(age ? { age } : {}) }, ...(age ? { growth: growthOf(grownOf(option).base, null) } : {}) } },
  };
}

/**
 * Add the roles the members' pages give a stat block of their own to a
 * template's Role axis, one cell per variant and role. A role stated as
 * `variant|role` is that other member's, printed on this one's page.
 * @param {{options: Option[], memberRoles: Map<string, {[role: string]: Printed}>, axes: unknown[], cells: unknown[], out: object}} args
 */
export function statedYoungRoles({ options, memberRoles, axes, cells, out }) {
  const found = new Set();
  for (const [member, roles] of memberRoles) {
    for (const [stated, printed] of Object.entries(roles)) {
      const [role = "", key = member] = stated.split("|").toReversed();
      const option = options.find((o) => o.key === key);
      const like = printed.as === undefined ? null : options.find((o) => o.key === printed.as);
      if (!option || !YOUNG_ROLES.includes(role) || like === undefined) continue;
      found.add(role);
      cells.push({ by: ["variant", "role"], key: `${key}|${role}`, ...(like ? likeCell(option, like, role) : printedCell({ option, printed, role })) });
    }
  }
  if (found.size > 0) roleAxis(axes, found, out);
}
