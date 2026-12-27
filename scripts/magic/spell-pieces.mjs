// @ts-check
/**
 * What each chosen row of a spell's build does when the spell is cast (JJ pp. 339-363): a build made into
 * the spell's own effect rows and its target, range, duration and save. A row names a piece and carries the
 * numbers its words print, so no figure stands here. Foundry-free.
 */
import { BUILD_PARTS, countedRows } from "./spell-cost.mjs";
import { splitList } from "./spell-logic.mjs";
import { BUILD_ORIGIN, PRINTED_ORIGIN } from "../lib/magic-vocab.mjs";
import { spellLevelCap, spellTypeCap } from "../lib/vocab.mjs";

/** @typedef {import("./spell-cost.mjs").BuildPart} BuildPart */
/** @typedef {import("./spell-cost.mjs").BuildRow} BuildRow */
/** @typedef {Record<string, unknown>} EffectRow one row of the spell's effects (`effectField`) */
/** @typedef {string | number | null} PieceNumber dice as they are written, or a figure */
/** @typedef {{model?: string, count?: object | null, area?: Record<string, unknown> | null, filters?: string[], beholding?: boolean, delivery?: boolean, rare?: boolean, hdPool?: object, hdBelow?: object, near?: PieceNumber, unwilling?: boolean, size?: string, weapon?: boolean, ground?: boolean}} Aim */
/** @typedef {{field: Record<string, unknown>, own?: {value: PieceNumber, unit: string, perLevel: boolean}, repeats?: boolean, untilSave?: boolean}} Lasting */

/** @typedef {{id: string, key?: string | string[]}} Like an imported spell, and the row its numbers are read from, or one row for each number; with no key its kinds are those of every row */

/**
 * @typedef {object} Piece
 * @property {BuildPart} part
 * @property {string[]} numbers what each of its numbers is, in the order the chart's words print them
 * @property {"damage" | "condition" | "element" | "creature" | "filter" | "creatureType" | "save" | "spell" | "spellType" | "ability"} [kind] what its kind names
 * @property {Like} [like] the imported spell its numbers and kind are prefilled from, where the chart's words print none
 * @property {"dice" | "figure"} [reads] which of the numbers printed are its own, where the row offers it beside another piece
 * @property {() => EffectRow} [instead] a second row, which the caster may choose at the cast in place of the first
 * @property {boolean} [living] whether it is for the living alone
 * @property {boolean} [willing] whether it is for a willing creature, which only a target the build lets be unwilling saves against
 * @property {(numbers: PieceNumber[], kind: string[]) => EffectRow[]} [beside] what it writes beside its own row on one that is willing
 * @property {boolean} [guards] whether it protects whom it is laid on, who throws no save against it
 * @property {boolean} [contested] whether a guard may be thrown against, since it takes something away
 * @property {boolean} [picks] whether the caster takes one of its rows at the cast
 * @property {(rows: EffectRow[], numbers: PieceNumber[], kind: string[]) => EffectRow[]} [narrows] what it leaves of the rows of a guard, or of a bonus, it works on
 * @property {(numbers: PieceNumber[], kind: string[]) => EffectRow} [caught] what a wall does at the cast to those it is raised over
 * @property {boolean} [admits] whether a save, or the want of one, lets in a creature that is unwilling
 * @property {boolean} [unliving] whether it lets a spell for the living reach what does not live
 * @property {boolean} [touch] whether a near reach is a touch whatever the spell does
 * @property {boolean} [stands] whether the caster may not move while concentrating
 * @property {boolean} [sustains] whether the time it works on lasts only while the caster concentrates
 * @property {boolean} [boon] whether it is laid on a creature by touch, with no throw
 * @property {string[]} [spreads] the conditions it lays beside its own on those in an area
 * @property {string[]} [ends] what ends early a condition it works on (`ENDS_ON_CAUSES`)
 * @property {string[]} [filters] the only kinds of creature its effect may land on
 * @property {(numbers: PieceNumber[], kind: string[]) => EffectRow} [row] an effect row of its own
 * @property {(row: EffectRow, numbers: PieceNumber[]) => void} [change] what it changes on each damage row it works on
 * @property {(aim: Aim, numbers: PieceNumber[], kind: string[]) => void} [aim]
 * @property {boolean} [pools] whether its Hit Dice count creatures that a summoning can hold to
 * @property {(numbers: PieceNumber[]) => Lasting} [lasting]
 * @property {boolean} [either] whether dice its words print one after another are each a choice
 * @property {string} [save] the save effect it gives
 * @property {boolean} [exempts] whether its number is the Hit Dice under which no save is thrown
 * @property {boolean} [worsens] whether its number is a penalty to the save, which the caster turns on at the cast
 * @property {"self" | "near" | "far" | "sight"} [reach]
 * @property {"feet" | "miles"} [unit] what a far reach is counted in, feet unless it says
 * @property {boolean} [eachLevel] whether a far reach is as many again for each caster level
 * @property {(numbers: PieceNumber[]) => Record<string, unknown>} [casting] the time the spell takes to cast
 * @property {boolean} [calls] whether it is a summoning, whose creatures come to the caster
 * @property {(numbers: PieceNumber[], kind: string[]) => EffectRow} [summons] what it says of the creatures a summoning calls
 * @property {boolean} [line] whether the cast cannot carry it out, so its words go on the card
 * @property {boolean} [harms] whether it is one of the effects the chart holds to a saving throw
 * @property {boolean} [asked] whether its words go on the card as what the caster must meet or choose
 */

const flat = (/** @type {PieceNumber} */ n) => ({ kind: "flat", flat: typeof n === "number" ? n : null });
/** As many for each caster level. */
const PER_LEVEL = Object.freeze({ kind: "perLevel", base: 1, per: 1 });
const eachLevel = () => ({ ...PER_LEVEL });
const perLevel = (/** @type {PieceNumber} */ n) => (typeof n === "number" ? { kind: "perLevel", base: n, per: n } : flat(null));
/** The last caster level a stepped count is written out to; a figure past a class's levels, not a rule's. */
const LAST_LEVEL = 36;

/**
 * So many at the first caster level and `more` for every `every` levels past it, as a ladder.
 * @param {PieceNumber[]} numbers
 * @returns {object}
 */
function stepped([first = null, more = null, every = null]) {
  if (typeof first !== "number" || typeof more !== "number" || typeof every !== "number" || every < 1) return flat(null);
  const rungs = Math.floor((LAST_LEVEL - 1) / every) + 1;
  return { kind: "breakpoints", breakpoints: Array.from({ length: rungs }, (_, i) => ({ atLevel: 1 + i * every, value: first + i * more })) };
}

/**
 * An area read off its numbers.
 * @param {string} shape
 * @param {"diameter" | "length" | "radius"} measure
 * @param {("size" | "width" | "height")[]} fields
 * @returns {NonNullable<Piece["aim"]>}
 */
const area = (shape, measure, fields) => (aim, numbers) => {
  aim.model = "area";
  aim.area = { shape, measure, ...Object.fromEntries(fields.map((field, i) => [field, field === "height" ? (numbers[i] ?? null) : flat(numbers[i] ?? null)])) };
};
const creatures = (/** @type {(numbers: PieceNumber[]) => object} */ count) => (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ numbers) => {
  aim.model ??= "creature";
  aim.count = count(numbers);
};
const condition = (/** @type {string} */ lasts) => (/** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ kind) => ({ type: "conditionGrant", conditions: kind, lasts });
const thrown = (/** @type {Aim} */ aim) => {
  aim.delivery = true;
};
const objects = (/** @type {Aim} */ aim) => {
  aim.filters = ["object"];
};
/** Holds a damage row to so many dice; a blank most deals nothing rather than every die. */
const capped = (/** @type {EffectRow} */ row, /** @type {PieceNumber[]} */ [most = null]) => {
  row["max"] = flat(most);
  if (most === null) row["unread"] = ["max"];
};
/**
 * A lasting of so many of a unit, or of as many for each caster level.
 * @param {string} unit
 * @param {{perLevel?: boolean, repeats?: boolean}} [how]
 * @returns {NonNullable<Piece["lasting"]>}
 */
const lastingFor = (unit, { perLevel: each = false, repeats = true } = {}) => ([value = null]) => ({ field: { shape: each ? "perLevel" : "fixed", value, unit }, own: { value, unit, perLevel: each }, ...(repeats ? { repeats } : {}) });
const pool = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ [each = null, across]) => {
  aim.model = "hdPool";
  aim.hdPool = perLevel(each);
  if (across !== undefined) aim.near = across;
};
/** One creature for each caster level, all within so many feet. */
const gathered = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ [, across = null]) => {
  creatures(eachLevel)(aim, []);
  aim.near = across;
};
/** What the caster learns is told by the table; the cast says what was asked and keeps its time. */
const learns = () => ({ type: "detect", appliesTo: "area", lasts: "duration" });
/** A false sense the table describes and lets a creature doubt; the cast keeps its time and its ground. */
const feigned = () => ({ type: "illusion", lasts: "duration" });
/** Creatures of the caster's choosing within so many feet of a point. */
const within = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ [most = null, radius = null]) => {
  creatures(() => flat(most))(aim, []);
  aim.near = typeof radius === "number" ? radius * 2 : null;
};
/** Creatures a spell calls: the caster's while it lasts, and gone after. */
const called = (/** @type {EffectRow} */ how) => ({ type: "summon", ...how });
/** So many Hit Dice of creatures for each caster level, whatever their number. */
const calledHd = (/** @type {PieceNumber} */ each) => called({ max: perLevel(each), maxHd: true });
/** What lies within range is found by the table, so nothing is targeted. */
const found = (/** @type {Aim} */ aim) => {
  aim.model ??= "special";
};
/** Any number of creatures; a count thrown for is the table's to throw. */
const some = (/** @type {Aim} */ aim) => {
  aim.model ??= "creature";
};
/** A creature the caster may move, or that moves as it could not: the record names the spell and keeps its clock. */
const carried = (/** @type {string} */ movementMode, /** @type {PieceNumber} */ feet = null) => ({ type: "movement", ...(movementMode ? { movementMode } : {}), value: flat(feet), lasts: "duration" });
const enabled = () => ({ type: "capability", lasts: "duration" });
/** Climbing for one that has none, and for one that has it a climb that needs no throw (RR p. 251). */
const climbing = () => [
  { type: "grants", ref: "def.prof.climbing", lasts: "duration" },
  { type: "modifies", target: "proficiencyThrow", mode: "auto", refs: ["kw:climbing"], ifHas: ["kw:climbing"], lasts: "duration" },
];
/** Where it goes is the table's to say. */
const sent = (/** @type {PieceNumber} */ feet = null) => ({ type: "teleport", value: flat(feet), lasts: "instant" });
/** Willing creatures, whom no save is asked of. */
const willing = (/** @type {(numbers: PieceNumber[]) => object} */ count) => (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ numbers) => {
  aim.model = "recipient";
  creatures(count)(aim, numbers);
};
/** What a chart calls a cure: it lands on whom the caster touches, with no throw and no save. */
const mended = (/** @type {EffectRow} */ row) => ({ lasts: "instant", appliesTo: "recipient", ...row });
/** Hit points a cure gives back, so many more for each caster level where it says so. */
const healed = (/** @type {PieceNumber[]} */ [roll = "", more = null]) => mended({ type: "heal", healKind: "hitPoints", roll: String(roll ?? ""), ...added(more) });
/** Damage a reversed cure deals, one roll of it to a hit. */
const harmed = (/** @type {PieceNumber[]} */ [roll = "", more = null]) => ({ type: "damage", roll: String(roll ?? ""), ...added(more), lasts: "instant" });
const added = (/** @type {PieceNumber} */ more) => (more === null ? {} : { rollBonus: { ...perLevel(more), round: "down" } });
/** A cure of damage may end paralysis in its place (RR pp. 213, 227, 252). */
const unparalyzes = () => mended({ type: "conditionRemove", conditions: ["paralyzed"] });
/** The imported spell whose reverse says what type its damage is. */
const REVERSED = Object.freeze({ id: "def.spell.cureLightInjury", key: "wound" });
/** What throws a shot; a blow by hand is the other half of what an armour class may be set against. */
const SHOT = Object.freeze(["missile", "thrown"]);
const HAND = Object.freeze(["melee"]);
const armored = (/** @type {PieceNumber | undefined} */ ac = null, /** @type {readonly string[]} */ against = []) => ({ type: "modifier", target: "ac", mode: "set", value: flat(ac), ...(against.length > 0 ? { attackKinds: [...against] } : {}), lasts: "duration" });
const bettered = (/** @type {string} */ target) => (/** @type {PieceNumber[]} */ [by = null]) => ({ type: "modifier", target, mode: "add", value: flat(by), lasts: "duration" });
const immune = (/** @type {object} */ to) => ({ type: "immunity", ...to, lasts: "duration" });
/** An imported spell is known by its id at every cast; any other's name is the table's to know. */
const isImported = (/** @type {string} */ ref) => ref.startsWith("def.");
/** One row for each type of damage, of which the caster takes one. */
const withstanding = (/** @type {"resistance" | "immunity"} */ type) => {
  const one = (/** @type {string} */ damage) => ({ type, damage: [damage], pickOption: damage, lasts: "duration" });
  return { row: (/** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ [first = ""]) => one(first), beside: (/** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ [, ...rest]) => rest.map(one) };
};
/** Whom a protection against "evil" holds against, as the library's own circle has it (RR p. 227). */
const EVIL = Object.freeze([
  { vsEnemy: true, vsAlignmentOf: "source", vsAlignmentMode: "except" },
  { vsKinds: ["incarnation", "undead"], vsAlignment: "chaotic" },
]);
/** A bonus to saving throws held to those chosen; with none chosen it has no figure, rather than helping them all. */
const onSaves = (/** @type {EffectRow[]} */ rows, /** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ saves) =>
  rows.flatMap((row) => {
    if (row["target"] !== "save") return [row];
    return saves.length === 0 ? [{ ...row, value: flat(null) }] : saves.map((save, i) => ({ ...row, forWhat: save, key: i ? `${String(row["key"])}Save${i + 1}` : row["key"] }));
  });
/** A change of form: a record that names the spell and keeps its clock, whose words say what is changed. */
const changed = () => ({ type: "transform", lasts: "duration" });
/** A bonus to a throw a creature makes already, or a throw of its own to one that has none (RR pp. 205, 246). */
const adept = (/** @type {string} */ skill, /** @type {PieceNumber | undefined} */ by = null, /** @type {PieceNumber | undefined} */ own = null) => [
  { type: "modifies", target: "proficiencyThrow", mode: "add", refs: [`kw:${skill}`], ifHas: [`kw:${skill}`], value: flat(by), lasts: "duration" },
  { type: "grants", mode: "set", ref: `def.skill.${skill}`, value: flat(own), lasts: "duration" },
];
const bashing = (/** @type {PieceNumber | undefined} */ by = null) => ({ type: "modifies", target: "proficiencyThrow", mode: "add", refs: ["def.prof.adventuring"], appliesToRoll: "dungeonbashing", value: flat(by), lasts: "duration" });
/** A bonus to blows alone. */
const stronger = (/** @type {string} */ target, /** @type {PieceNumber | undefined} */ by = null) => ({ type: "modifier", target, mode: "add", value: flat(by), attackKinds: [...HAND], lasts: "duration" });
const resized = (/** @type {string} */ to) => ({ type: "conditionGrant", conditions: [to], lasts: "duration" });
/** An ability from the library is granted; one that is not known is the table's to give. */
const taught = (/** @type {string} */ ref) => (isImported(ref) ? { type: "grants", ref, lasts: "duration" } : enabled());
/** Weapons, which their bearer is picked for. */
const weapons = (/** @type {(numbers: PieceNumber[]) => object} */ count) => (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ numbers) => {
  Object.assign(aim, { model: "object", weapon: true, count: count(numbers) });
};
/** Holds a bonus to the one weapon the cast names on its bearer, magical or not (RR p. 198). */
const onWeapon = (/** @type {EffectRow[]} */ rows) => rows.flatMap((row) => [{ ...row, gate: { kind: "weaponMundane" } }, { ...row, key: `${String(row["key"])}Magic`, gate: { kind: "weaponMagical" } }]);
/** Holds a spell to the size its targets may have at most, a word of the monsters' own list. */
const sized = (/** @type {string} */ size) => (/** @type {Aim} */ aim) => {
  aim.size = size;
};
/** Holds a bonus to the kinds of foe named, one of which the caster picks; with none named it has no figure, rather than holding against them all. */
const onFoes = (/** @type {EffectRow[]} */ rows, /** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ kinds) =>
  rows.map((row) => (kinds.length > 0 ? { ...row, vsKinds: kinds, pickKind: kinds.length > 1 } : { ...row, value: flat(null) }));
/** Ground, on which no creature is picked. */
const onGround = (/** @type {Aim} */ aim) => {
  Object.assign(aim, { model: "special", ground: true });
};
/** A wall, whose shape and place are the table's to draw. */
const walled = () => ({ type: "wall", lasts: "duration" });
/** The ground a wall stands on; its square feet say no length. */
const wallGround = (/** @type {Aim} */ aim) => {
  Object.assign(aim, { model: "area", area: { shape: "wall" } });
};
const slain = () => ({ type: "slay", lasts: "instant" });
const onlyKind = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ kind) => {
  aim.filters = [...new Set([...(aim.filters ?? []), ...kind])];
};

/**
 * The ground around one target; around each of several it stays a line on the card, since a cast places one area.
 * @type {NonNullable<Piece["aim"]>}
 */
function ringed(aim, numbers) {
  if (!aim.count || Reflect.get(aim.count, "flat") === 1) area("sphere", "radius", ["size"])(aim, numbers, []);
}

/**
 * Every piece by its name: a chart's row names one, and the sheet offers those of the row's own part.
 * @type {Readonly<Record<string, Piece>>}
 */
export const PIECES = Object.freeze({
  damageLevel: { part: "effect", numbers: ["dice"], kind: "damage", row: ([dice = ""]) => ({ type: "damage", roll: String(dice ?? ""), value: eachLevel(), lasts: "instant" }) },
  conditionHeld: { part: "effect", numbers: [], kind: "condition", harms: true, row: condition("duration") },
  conditionNow: { part: "effect", numbers: [], kind: "condition", harms: true, row: condition("instant") },
  ignites: { part: "effect", numbers: [], row: () => ({ type: "ignite", lasts: "instant" }) },
  breaksItem: { part: "effect", numbers: [], row: () => ({ type: "destroyItem" }) },
  slows: { part: "effect", numbers: [], line: true, row: () => ({ type: "movement", lasts: "duration" }) },
  conditionEnds: { part: "effect", numbers: [], kind: "condition", row: (_numbers, kind) => ({ type: "conditionRemove", conditions: kind, lasts: "instant", appliesTo: "recipient" }) },
  // The condition is written; what the words say beside it is told.
  conditionHeldAnd: { part: "effect", numbers: [], kind: "condition", harms: true, line: true, row: condition("duration") },
  conditionNowAnd: { part: "effect", numbers: [], kind: "condition", harms: true, line: true, row: condition("instant") },
  slays: { part: "effect", numbers: [], harms: true, row: slain },
  // Every undead is slain, so which of them it is for is told.
  slaysUndead: { part: "effect", numbers: [], line: true, filters: ["undead"], row: slain },
  // A record on each target that fails its save, whose words the table carries out.
  afflicts: { part: "effect", numbers: [], harms: true, line: true, row: () => ({ type: "curse", lasts: "duration" }) },
  // A record on each target that fails its save. No curse, since a dispelling must end it.
  altersMind: { part: "effect", numbers: [], harms: true, line: true, row: () => ({ type: "transform", lasts: "duration" }) },
  animates: { part: "effect", numbers: [], kind: "creature", row: (_numbers, [ref = ""]) => ({ type: "summon", ref, control: "obedient", controlEnd: "gone" }) },
  temporaryHp: { part: "effect", numbers: ["dice", "bonusLevel"], like: { id: "def.spell.necromanticPotence", key: "potence" }, row: ([dice = "", more = null]) => ({ type: "heal", healKind: "temporary", roll: String(dice ?? ""), rollBonus: perLevel(more), lasts: "duration", appliesTo: "recipient" }) },
  heals: { part: "effect", numbers: ["dice"], reads: "dice", living: true, row: healed, instead: unparalyzes },
  healsFlat: { part: "effect", numbers: ["hitPoints"], reads: "figure", living: true, row: healed, instead: unparalyzes },
  healsLevel: { part: "effect", numbers: ["dice", "bonusLevel"], living: true, row: healed, instead: unparalyzes },
  healsEach: { part: "effect", numbers: ["dice"], living: true, row: ([roll = ""]) => healed([roll, 1]), instead: unparalyzes },
  harms: { part: "effect", numbers: ["dice"], reads: "dice", kind: "damage", living: true, like: REVERSED, row: harmed },
  harmsFlat: { part: "effect", numbers: ["hitPoints"], reads: "figure", kind: "damage", living: true, like: REVERSED, row: harmed },
  harmsLevel: { part: "effect", numbers: ["dice", "bonusLevel"], kind: "damage", living: true, like: REVERSED, row: harmed },
  harmsEach: { part: "effect", numbers: ["dice"], kind: "damage", living: true, like: REVERSED, row: ([roll = ""]) => harmed([roll, 1]) },
  curesCondition: { part: "effect", numbers: [], kind: "condition", living: true, row: (_numbers, kind) => mended({ type: "conditionRemove", conditions: kind }) },
  endsCurse: { part: "effect", numbers: [], row: () => mended({ type: "dispel", target: "curse", appliesTo: "target" }) },
  curesPoison: { part: "effect", numbers: [], row: () => mended({ type: "purify" }) },
  // What a wound took away is the table's to give back.
  repairs: { part: "effect", numbers: [], line: true, row: () => mended({ type: "heal", healKind: "trauma" }) },
  restoresLife: { part: "effect", numbers: [], row: () => mended({ type: "heal", healKind: "life" }) },
  structure: { part: "effect", numbers: [], line: true, row: () => ({ type: "structural", lasts: "instant" }) },
  damageMost: { part: "effect", numbers: ["dice"], change: capped },
  damageOpen: { part: "effect", numbers: [] },
  timesUndead: { part: "effect", numbers: ["times"], change: (row, [times = null]) => { row["timesVs"] = { times, kinds: ["undead"] }; } },
  elemental: { part: "effect", numbers: [], kind: "element" },
  discerns: { part: "effect", numbers: [], line: true, row: learns },
  locates: { part: "effect", numbers: [], line: true, row: learns },
  sensesAfar: { part: "effect", numbers: [], line: true, row: learns },
  castTurns: { part: "effect", numbers: ["turns"], casting: ([value = null]) => ({ shape: "timed", value, unit: "turns" }) },
  effectAsked: { part: "effect", numbers: [], asked: true },
  effectByHand: { part: "effect", numbers: [], line: true },
  feigns: { part: "effect", numbers: [], line: true, row: feigned },
  haunts: { part: "effect", numbers: [], line: true, row: feigned },
  // How many there are is the table's to throw.
  duplicates: { part: "effect", numbers: [], line: true, boon: true, row: () => ({ ...feigned(), appliesTo: "recipient" }) },
  conceals: { part: "effect", numbers: [], kind: "condition", boon: true, row: condition("duration") },
  silences: { part: "effect", numbers: [], kind: "condition", boon: true, spreads: ["deafened"], row: condition("duration") },
  // One effect for each way a creature is helped to move, or is moved by the caster.
  rests: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: enabled },
  hastens: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: enabled },
  climbs: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: () => carried("climb"), beside: climbing },
  treadsWater: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: enabled },
  strikesAgain: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: enabled },
  flies: { part: "effect", numbers: ["speed"], like: { id: "def.spell.flight", key: "fly" }, line: true, boon: true, willing: true, row: ([feet = null]) => carried("fly", feet) },
  fliesLaden: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: () => carried("fly") },
  lifts: { part: "effect", numbers: ["feet"], line: true, boon: true, willing: true, row: ([feet = null]) => carried("", feet) },
  moves: { part: "effect", numbers: ["feet"], line: true, boon: true, willing: true, row: ([feet = null]) => carried("fly", feet) },
  teleports: { part: "effect", numbers: ["feet"], line: true, boon: true, willing: true, row: ([feet = null]) => sent(feet) },
  teleportsFar: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: () => sent() },
  teleportErrs: { part: "effect", numbers: [], line: true },
  teleportBound: { part: "effect", numbers: [], asked: true },
  hampersUnwilling: { part: "effect", numbers: [], asked: true },
  armor: { part: "effect", numbers: ["ac"], boon: true, guards: true, row: ([ac]) => armored(ac) },
  armorMissile: { part: "effect", numbers: ["acMissile", "acMelee"], boon: true, guards: true, row: ([ac]) => armored(ac, SHOT), beside: ([, ac]) => [armored(ac, HAND)] },
  armorMelee: { part: "effect", numbers: ["acMelee", "acMissile"], boon: true, guards: true, row: ([ac]) => armored(ac, HAND), beside: ([, ac]) => [armored(ac, SHOT)] },
  bonusAc: { part: "effect", numbers: ["bonus"], boon: true, guards: true, row: bettered("ac") },
  bonusSave: { part: "effect", numbers: ["bonus"], boon: true, guards: true, row: bettered("save") },
  immuneSpell: { part: "effect", numbers: ["pointsLevel"], kind: "spell", boon: true, guards: true, row: (_numbers, [ref = ""]) => (isImported(ref) ? immune({ refs: [ref] }) : enabled()) },
  immuneEffect: { part: "effect", numbers: [], kind: "condition", boon: true, guards: true, row: (_numbers, kind) => immune({ conditions: kind }) },
  immuneType: { part: "effect", numbers: [], kind: "spellType", boon: true, guards: true, row: (_numbers, kind) => immune({ refs: kind.map(spellTypeCap) }) },
  // The page prints a span of levels from the first, so the last number is the highest.
  immuneLevels: { part: "effect", numbers: ["spellLevel"], boon: true, guards: true, row: (numbers) => immune({ refs: Array.from({ length: Number(numbers.at(-1)) || 0 }, (_, i) => spellLevelCap(i + 1)) }) },
  deflectsMissiles: { part: "effect", numbers: [], line: true, boon: true, guards: true, row: () => ({ ...enabled(), attackKinds: ["missile", "thrown"] }) },
  deflectsMelee: { part: "effect", numbers: [], line: true, boon: true, guards: true, row: () => ({ ...enabled(), attackKinds: ["melee"] }) },
  deflectsAll: { part: "effect", numbers: [], line: true, boon: true, guards: true, row: enabled },
  withstands: { part: "effect", numbers: [], line: true, boon: true, guards: true, row: enabled },
  resistsEnergy: { part: "effect", numbers: [], kind: "damage", like: { id: "def.spell.energyProtection" }, boon: true, guards: true, picks: true, ...withstanding("resistance") },
  resistsPhysical: { part: "effect", numbers: [], kind: "damage", like: { id: "def.spell.physicalProtection" }, boon: true, guards: true, picks: true, ...withstanding("resistance") },
  immuneEnergy: { part: "effect", numbers: [], kind: "damage", like: { id: "def.spell.energyInvulnerability" }, boon: true, guards: true, picks: true, ...withstanding("immunity") },
  immunePhysical: { part: "effect", numbers: [], kind: "damage", like: { id: "def.spell.physicalInvulnerability" }, boon: true, guards: true, picks: true, ...withstanding("immunity") },
  negatesItem: { part: "effect", numbers: [], line: true, boon: true, guards: true, contested: true, row: enabled },
  wardsSome: { part: "effect", numbers: [], line: true, boon: true, guards: true, contested: true, row: enabled },
  wardsKind: { part: "effect", numbers: [], kind: "creatureType", boon: true, guards: true, contested: true, row: (_numbers, kind) => ({ type: "ward", vsKinds: kind, lasts: "duration" }) },
  dispels: { part: "effect", numbers: [], boon: true, guards: true, contested: true, row: () => ({ type: "dispel", lasts: "instant" }) },
  spellward: { part: "effect", numbers: [], line: true, boon: true, guards: true, row: enabled },
  savesOnly: { part: "effect", numbers: ["saves"], kind: "save", narrows: onSaves },
  onlyEvil: { part: "effect", numbers: [], narrows: (rows) => rows.map((row) => (row["type"] === "modifier" ? { ...row, anyOf: EVIL.map((branch) => ({ ...branch })) } : row)) },

  turnsToThing: { part: "effect", numbers: [], line: true, willing: true, row: changed },
  takesForm: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: changed },
  // What comes with a new form is the table's to read from the creature's own sheet.
  formGains: { part: "effect", numbers: [], line: true, boon: true },
  formAsked: { part: "effect", numbers: [], asked: true },
  changesBody: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: changed },
  gainsPower: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: enabled },
  gainsAbility: { part: "effect", numbers: [], kind: "ability", line: true, boon: true, willing: true, row: (_numbers, [ref = ""]) => taught(ref) },
  seesUnlit: { part: "effect", numbers: ["feet"], like: { id: "def.spell.lightlessVision", key: "sight" }, boon: true, willing: true, row: ([feet = null]) => ({ type: "sense", vision: "lightless", range: feet, lasts: "duration" }) },
  blendsIn: { part: "effect", numbers: ["bonus", "throw"], like: { id: "def.spell.chameleon", key: ["bonus", "grant"] }, boon: true, willing: true, row: ([by]) => adept("hiding", by)[0] ?? {}, beside: ([, own]) => adept("hiding", null, own).slice(1) },
  goesQuiet: { part: "effect", numbers: ["bonus", "throw"], like: { id: "def.spell.silentStep", key: ["bonus", "grant"] }, boon: true, willing: true, row: ([by]) => adept("sneaking", by)[0] ?? {}, beside: ([, own]) => adept("sneaking", null, own).slice(1) },
  leaps: { part: "effect", numbers: ["bonus"], like: { id: "def.spell.leaping", key: "bonus" }, line: true, boon: true, willing: true, row: ([by = null]) => ({ type: "modifies", target: "proficiencyThrow", mode: "add", refs: ["kw:acrobatics"], value: flat(by), lasts: "duration" }) },
  grows: { part: "effect", numbers: ["bashing"], like: { id: "def.spell.growth", key: "bashing" }, line: true, boon: true, willing: true, row: () => resized("enlarged"), beside: ([by]) => [bashing(by)] },
  shrinks: { part: "effect", numbers: ["bashing", "bonus", "throw"], like: { id: "def.spell.growth", key: ["bashingReversed", "hiding", "hidingGrant"] }, line: true, boon: true, willing: true, row: () => resized("shrunk"), beside: ([by, stealth, own]) => [bashing(by), ...adept("hiding", stealth, own), ...adept("sneaking", stealth, own)] },
  strengthens: { part: "effect", numbers: ["bonus"], like: { id: "def.spell.ogreStrength", key: "attack" }, line: true, boon: true, willing: true, row: ([by]) => stronger("attackThrow", by), beside: ([by]) => [stronger("damage", by), bashing(by)] },
  strengthensMore: { part: "effect", numbers: ["bonus", "bashing"], like: { id: "def.spell.giantStrength", key: ["attack", "bashing"] }, line: true, boon: true, willing: true, row: ([by]) => stronger("attackThrow", by), beside: ([, by]) => [bashing(by)] },
  strikesHarder: { part: "effect", numbers: ["dice"], line: true, boon: true, willing: true, row: enabled },
  temporaryHpRolled: { part: "effect", numbers: ["dice"], boon: true, willing: true, row: ([dice = ""]) => ({ type: "heal", healKind: "temporary", roll: String(dice ?? ""), lasts: "duration" }) },
  betters: { part: "effect", numbers: ["bonus"], boon: true, willing: true, row: ([by = null]) => ({ type: "modifier", target: "attackThrow", mode: "add", value: flat(by), lasts: "duration" }), beside: ([by = null]) => [{ type: "modifier", target: "damage", mode: "add", value: flat(by), lasts: "duration" }] },
  returnsThrown: { part: "effect", numbers: [], line: true, boon: true, willing: true, row: enabled },
  fliesWinged: { part: "effect", numbers: ["speed", "explores"], line: true, boon: true, willing: true, row: ([feet = null]) => carried("fly", feet) },
  regenerates: { part: "effect", numbers: ["hitPoints"], like: { id: "def.spell.trollblood", key: "regenerate" }, line: true, boon: true, willing: true, row: ([each = ""]) => ({ type: "heal", healKind: "hitPoints", roll: String(each ?? ""), lasts: "duration", recur: "laterRounds", recurAt: "bearerStart" }) },

  // What a wall does to those near it or passing through is thrown when they do.
  wallHarms: { part: "effect", numbers: [], line: true, row: walled },
  wallKills: { part: "effect", numbers: [], line: true, row: walled },
  wallDamages: { part: "effect", numbers: ["dice"], kind: "damage", line: true, row: walled, caught: ([dice = ""], kind) => ({ type: "damage", roll: String(dice ?? ""), damage: kind, lasts: "instant" }) },
  wallRepels: { part: "effect", numbers: [], line: true, row: walled },
  wallTrips: { part: "effect", numbers: [], kind: "condition", line: true, row: walled, caught: condition("instant") },
  wallAppals: { part: "effect", numbers: [], kind: "condition", line: true, row: condition("duration") },
  wallStops: { part: "effect", numbers: [], line: true, row: walled },
  wallMatter: { part: "effect", numbers: [], asked: true },
  wallShaped: { part: "effect", numbers: [], asked: true },
  wallBonded: { part: "effect", numbers: [], asked: true },
  wallForm: { part: "effect", numbers: [], asked: true },
  wallMoves: { part: "effect", numbers: [], asked: true },

  calls: { part: "effect", numbers: [], calls: true, row: () => called({ amount: 1 }) },
  callsSome: { part: "effect", numbers: ["count"], calls: true, row: ([n = null]) => called({ amount: n }) },
  callsRolled: { part: "effect", numbers: ["dice"], calls: true, row: ([dice = ""]) => called({ roll: String(dice ?? "") }) },
  callsHd: { part: "effect", numbers: [], calls: true, row: () => calledHd(1) },
  callsHdTimes: { part: "effect", numbers: ["hdLevel"], calls: true, row: ([each = null]) => calledHd(each) },
  hdMost: { part: "effect", numbers: ["hd"], summons: ([most = null]) => ({ hdCap: flat(most) }) },
  abilitiesMost: { part: "effect", numbers: [], asked: true },
  anyKind: { part: "effect", numbers: [] },
  onlyType: { part: "effect", numbers: [], kind: "creatureType", summons: (_numbers, kind) => ({ vsKinds: kind }) },
  onlyMonster: { part: "effect", numbers: [], kind: "creature" },
  // Three tempers, as the library's own spells have them: a hostile creature obeys while it is held and turns on its caster after (RR p. 206).
  cooperates: { part: "effect", numbers: [], summons: () => ({ control: "cooperative" }) },
  resents: { part: "effect", numbers: [], asked: true, summons: () => ({ control: "obedient" }) },
  attacks: { part: "effect", numbers: [], asked: true, summons: () => ({ control: "obedient", controlEnd: "hostile" }) },
  commandsMind: { part: "effect", numbers: [], asked: true },
  commandsSpeech: { part: "effect", numbers: [], asked: true },
  controlsHeld: { part: "effect", numbers: [] },
  limitDay: { part: "effect", numbers: [], asked: true },
  limitElement: { part: "effect", numbers: [], asked: true },
  limitLonger: { part: "effect", numbers: [], asked: true },

  appears: { part: "target", numbers: [] },
  arrives: { part: "target", numbers: [], asked: true },
  creatures: { part: "target", numbers: ["count"], aim: creatures(([n = null]) => flat(n)) },
  creaturesLevel: { part: "target", numbers: [], aim: creatures(eachLevel) },
  creaturesWithin: { part: "target", numbers: ["count", "radius"], aim: within, asked: true },
  // Its first number is the fewest, so it caps nothing.
  anyWithin: { part: "target", numbers: ["fewest", "radius"], aim: (aim, [, radius = null]) => { within(aim, [null, radius]); }, asked: true },
  creaturesNear: { part: "target", numbers: ["each", "diameter"], aim: gathered, asked: true },
  hdLevel: { part: "target", numbers: ["hdLevel"], pools: true, aim: pool },
  hdLevelNear: { part: "target", numbers: ["hdLevel", "diameter"], aim: pool, asked: true },
  // A pool thrown for is the table's to throw, so its figure stays blank.
  hdTotal: { part: "target", numbers: ["hd"], pools: true, aim: (aim, [n = null]) => { Object.assign(aim, { model: "hdPool", hdPool: flat(n) }); } },
  creaturesRolled: { part: "target", numbers: ["dice"], either: true, aim: some, asked: true },
  hdRolled: { part: "target", numbers: ["dice"], either: true, aim: (aim) => { aim.model = "hdPool"; }, asked: true },
  creaturesStep: { part: "target", numbers: ["count", "more", "every"], aim: creatures(stepped) },
  sphere: { part: "target", numbers: ["diameter"], aim: area("sphere", "diameter", ["size"]) },
  cube: { part: "target", numbers: ["length", "width", "height"], aim: area("cube", "length", ["size", "width", "height"]) },
  cylinder: { part: "target", numbers: ["diameter", "height"], aim: area("cylinder", "diameter", ["size", "height"]) },
  line: { part: "target", numbers: ["length", "width"], aim: area("line", "length", ["size", "width"]) },
  cone: { part: "target", numbers: ["length", "width"], aim: area("cone", "length", ["size", "width"]) },
  cloud: { part: "target", numbers: ["length", "width", "height"], aim: area("cloud", "length", ["size", "width", "height"]) },
  around: { part: "target", numbers: ["radius"], aim: ringed, asked: true },
  beheld: { part: "target", numbers: [], aim: (aim) => { aim.beholding = true; } },
  hdUnder: { part: "target", numbers: ["hd"], aim: (aim, [n = null]) => { aim.hdBelow = flat(n); } },
  onlyKind: { part: "target", numbers: [], kind: "filter", aim: onlyKind },
  onlyKindAsked: { part: "target", numbers: [], kind: "filter", aim: onlyKind, asked: true },
  onlyTypeAsked: { part: "target", numbers: [], asked: true },
  onlyMoral: { part: "target", numbers: [], asked: true },
  alsoUndead: { part: "target", numbers: [], unliving: true, asked: true },
  fewestFirst: { part: "target", numbers: [], asked: true },
  objects: { part: "target", numbers: [], aim: objects },
  objectsAsked: { part: "target", numbers: [], aim: objects, asked: true },
  attack: { part: "target", numbers: [], aim: thrown },
  attackByHand: { part: "target", numbers: [], aim: thrown, line: true },
  attackNone: { part: "target", numbers: [] },
  attackRare: { part: "target", numbers: [], aim: (aim) => { aim.rare = true; }, line: true },
  inRange: { part: "target", numbers: [], aim: found },
  inRangeAsked: { part: "target", numbers: [], aim: found, asked: true },
  targetAsked: { part: "target", numbers: [], asked: true },
  targetByHand: { part: "target", numbers: [], line: true },
  willing: { part: "target", numbers: ["count"], aim: willing(([n = null]) => flat(n)) },
  willingStep: { part: "target", numbers: ["count", "more", "every"], aim: willing(stepped) },
  willingLevel: { part: "target", numbers: [], aim: willing(eachLevel) },
  willingNear: { part: "target", numbers: ["each", "diameter"], aim: willing(eachLevel), asked: true },
  object: { part: "target", numbers: ["count"], aim: (aim, [n = null]) => { Object.assign(aim, { model: "object", count: flat(n), filters: ["object"] }); } },
  unwilling: { part: "target", numbers: [], aim: (aim) => { aim.unwilling = true; } },
  creaturesAlone: { part: "target", numbers: [], asked: true },
  weightMost: { part: "target", numbers: [], asked: true },
  weapons: { part: "target", numbers: ["count"], aim: weapons(([n = null]) => flat(n)), narrows: onWeapon },
  weaponsStep: { part: "target", numbers: ["count", "more", "every"], aim: weapons(stepped) },
  onlyAgainst: { part: "target", numbers: [], kind: "creatureType", narrows: onFoes },
  weaponAsked: { part: "target", numbers: [], asked: true },
  groundAsked: { part: "target", numbers: [], aim: onGround, asked: true },
  undeadToo: { part: "target", numbers: [], unliving: true, asked: true },
  deadToo: { part: "target", numbers: [], unliving: true, asked: true },
  sizeLarge: { part: "target", numbers: [], aim: sized("large") },
  sizeHuge: { part: "target", numbers: [], aim: sized("huge") },
  sizeGigantic: { part: "target", numbers: [], aim: sized("gigantic") },
  sizeAny: { part: "target", numbers: [], aim: sized("") },
  wallArea: { part: "target", numbers: ["squareFeet"], aim: wallGround, asked: true },
  wallThick: { part: "target", numbers: [], asked: true },
  wallClear: { part: "target", numbers: [], asked: true },
  wallOver: { part: "target", numbers: [], asked: true },
  // A willing target is not thrown for, so the table makes the throw where one is not.
  attackUnwilling: { part: "target", numbers: [], line: true },

  instant: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "instantaneous" } }) },
  rounds: { part: "duration", numbers: ["rounds"], lasting: lastingFor("rounds", { repeats: false }) },
  roundsLevel: { part: "duration", numbers: ["rounds"], lasting: lastingFor("rounds", { perLevel: true }) },
  turns: { part: "duration", numbers: ["turns"], lasting: lastingFor("turns") },
  turnsRolled: { part: "duration", numbers: ["dice"], either: true, lasting: ([dice = null]) => ({ field: { shape: "dice", dice: String(dice ?? ""), unit: "turns" }, repeats: true }) },
  turnsLevel: { part: "duration", numbers: ["turns"], lasting: lastingFor("turns", { perLevel: true }) },
  turnsPlusLevel: { part: "duration", numbers: ["turns", "more"], lasting: ([value = null, more = null]) => ({ field: { shape: "basePlusPerLevel", value, unit: "turns", plus: { value: more, unit: "turns" } }, repeats: true }) },
  sustained: { part: "duration", numbers: [], sustains: true },
  hours: { part: "duration", numbers: ["hours"], lasting: lastingFor("hours") },
  hoursLevel: { part: "duration", numbers: ["hours"], lasting: lastingFor("hours", { perLevel: true }) },
  days: { part: "duration", numbers: ["days"], lasting: lastingFor("days") },
  daysRolled: { part: "duration", numbers: ["dice"], lasting: ([dice = null]) => ({ field: { shape: "dice", dice: String(dice ?? ""), unit: "days" }, repeats: true }) },
  weeks: { part: "duration", numbers: ["weeks"], lasting: lastingFor("weeks") },
  months: { part: "duration", numbers: ["months"], lasting: lastingFor("months") },
  untilTask: { part: "duration", numbers: ["months"], lasting: lastingFor("months"), asked: true },
  dismissed: { part: "duration", numbers: [], asked: true },
  freed: { part: "duration", numbers: [], asked: true },
  concentration: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "concentration", concentration: "mobile" }, repeats: true }) },
  concentrationStill: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "concentration", concentration: "stationary" }, repeats: true }) },
  concentrationMost: { part: "duration", numbers: ["rounds"], lasting: ([n = null]) => ({ field: { shape: "concentrationMax", concentration: "mobile", value: n, unit: "rounds", maxPerLevel: true }, own: { value: n, unit: "rounds", perLevel: true }, repeats: true }) },
  concentrationRounds: { part: "duration", numbers: ["rounds"], lasting: ([n = null]) => ({ field: { shape: "concentrationPlus", concentration: "mobile", plus: { value: n, unit: "rounds" } }, repeats: true }) },
  concentrationSave: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "concentration", concentration: "mobile" }, repeats: true, untilSave: true }) },
  untilSave: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "indefinite" }, repeats: true, untilSave: true }) },
  // How often the save comes again turns on the creature, so the table keeps it.
  untilSaveAsked: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "indefinite" }, repeats: true }), asked: true },
  perpetual: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "perpetual" }, repeats: true }) },
  // A blow that lands ends it, and so does a spell that lands, whose mark is a failed save (RR p. 231).
  endsStruck: { part: "duration", numbers: [], ends: ["damage", "save"] },
  endsAttacking: { part: "duration", numbers: [], ends: ["attack"] },
  endsCasting: { part: "duration", numbers: [], ends: ["cast"] },
  untilDischarged: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "indefinite" }, repeats: true }), asked: true },
  still: { part: "duration", numbers: [], stands: true },
  endsDropped: { part: "duration", numbers: [], asked: true },
  untilTriggered: { part: "duration", numbers: [], asked: true },
  durationByHand: { part: "duration", numbers: [], line: true },

  self: { part: "range", numbers: [], reach: "self" },
  near: { part: "range", numbers: ["feet"], reach: "near" },
  touch: { part: "range", numbers: [], reach: "near", touch: true },
  feet: { part: "range", numbers: ["feet"], reach: "far" },
  feetLevel: { part: "range", numbers: ["feet"], reach: "far", eachLevel: true },
  miles: { part: "range", numbers: ["miles"], reach: "far", unit: "miles" },
  milesLevel: { part: "range", numbers: ["miles"], reach: "far", unit: "miles", eachLevel: true },
  sight: { part: "range", numbers: [], reach: "sight", asked: true },
  rangeByHand: { part: "range", numbers: [], line: true },

  saveNone: { part: "save", numbers: [], save: "none" },
  saveBoon: { part: "save", numbers: [], save: "none" },
  saveUnwilling: { part: "save", numbers: [], save: "negates" },
  saveNoneUnwilling: { part: "save", numbers: [], save: "none", asked: true },
  saveNoneAny: { part: "save", numbers: [], save: "none", admits: true },
  saveResists: { part: "save", numbers: [], save: "negates", admits: true },
  saveHalf: { part: "save", numbers: [], save: "half" },
  saveNegates: { part: "save", numbers: [], save: "negates" },
  saveNegatesAsked: { part: "save", numbers: [], save: "negates", asked: true },
  saveNegatesFrom: { part: "save", numbers: ["hd"], save: "negates", exempts: true },
  saveWorse: { part: "save", numbers: ["penalty"], worsens: true, asked: true },
  saveWorseAlone: { part: "save", numbers: ["penalty"], worsens: true, asked: true },
  saveByHand: { part: "save", numbers: [], line: true },

  source: { part: "source", numbers: [] },
  sourceSome: { part: "source", numbers: [] },
  sourceFlies: { part: "source", numbers: [] },
  sourceTreads: { part: "source", numbers: [] },
  sourceMoves: { part: "source", numbers: [] },
  sourceTeleports: { part: "source", numbers: [] },
  sourceArcane: { part: "source", numbers: [] },
  sourceDivine: { part: "source", numbers: [] },
  sourceEldritch: { part: "source", numbers: [] },
  sourceSees: { part: "source", numbers: [] },
  sourceFlyers: { part: "source", numbers: [] },
  unformedArcane: { part: "source", numbers: [] },
  unformedDivine: { part: "source", numbers: [] },
  unformedEldritch: { part: "source", numbers: [] },
  divineCall: { part: "source", numbers: [] },
  divineSummons: { part: "source", numbers: [] },
});

/** The save a type of spell asks of its targets, where the book names one for the type (JJ p. 339) or its spells all ask the same (RR pp. 197-250). */
const SAVE_OF = Object.freeze({ blast: "blast", death: "death", illusion: "spell", movement: "spell", protection: "spell", summoning: "spell" });
/** The conditions of an enchantment that its targets throw Paralysis against, where any other is thrown against as a spell (RR pp. 199-248). */
const PARALYZING = Object.freeze(["frightened", "mesmerized", "paralyzed", "slumbering"]);

export const pieceOf = (/** @type {BuildRow} */ row) => (Object.hasOwn(PIECES, row.piece) ? /** @type {Piece} */ (PIECES[row.piece]) : null);

/** Whether a piece deals damage, which alone a cap or a multiplier of damage can change. */
export const dealsDamage = (/** @type {BuildRow} */ row) => pieceOf(row)?.kind === "damage" && !pieceOf(row)?.caught;

/** What a row settles by itself, so that a second one like it on the same effect is priced for nothing; blank for one that only modifies. */
export function settles(/** @type {BuildRow} */ row) {
  const piece = pieceOf(row);
  if (!piece) return "";
  // An aura stands about the creature another row aims at, so only two of one kind of aim meet.
  if (row.part === "target") return aimOf([row]).model ?? "";
  return piece.reach || piece.lasting || (piece.save && !piece.exempts) ? row.part : "";
}

/**
 * The numbers a row carries, as they are typed: one between each two commas, a figure as a number and dice as they stand.
 * @param {string} text
 * @returns {PieceNumber[]}
 */
export const numbersOf = (text) => splitList(text).map((/** @type {string} */ part) => (Number.isFinite(Number(part)) ? Number(part) : part));

/**
 * The choices a chart's row stands for: one for each piece, dice, condition or creature its words offer, else itself.
 * @param {{piece?: string, numbers?: string, kind?: string}} row
 * @returns {{piece: string, numbers: string, kind: string, of: string}[]} `of` is the one it is, blank where the row is a single choice
 */
export function variantsOf({ piece = "", numbers = "", kind = "" }) {
  const pieces = splitList(piece);
  if (pieces.length > 1) {
    const printed = splitList(numbers);
    // Where each piece reads one of the numbers printed, each takes its own.
    const apart = printed.length === pieces.length && pieces.every((/** @type {string} */ of) => PIECES[of]?.numbers.length === 1);
    const own = (/** @type {string} */ of) => (PIECES[of]?.reads ? printed.filter((/** @type {string} */ part) => Number.isNaN(Number(part)) === (PIECES[of]?.reads === "dice")).join(", ") : numbers);
    return pieces.map((/** @type {string} */ of, /** @type {number} */ i) => ({ piece: of, numbers: apart && !PIECES[of]?.reads ? (printed[i] ?? "") : own(of), kind, of }));
  }
  const listed = Object.hasOwn(PIECES, piece) ? PIECES[piece] : undefined;
  /** @type {Record<string, string>} */
  const many = { damage: numbers, condition: kind, creature: kind, filter: kind };
  const dice = listed?.either === true;
  const offered = splitList(many[listed?.kind ?? ""] ?? "");
  const by = dice ? splitList(numbers).filter((/** @type {string} */ part) => Number.isNaN(Number(part))) : offered;
  if (by.length < 2) return [{ piece, numbers, kind, of: "" }];
  return by.map((/** @type {string} */ of) => (dice || listed?.kind === "damage" ? { piece, numbers: of, kind, of } : { piece, numbers, kind: of, of }));
}

/**
 * The rows that work on an effect: those that name it, and those that name none. One that names it wins over one for all: of two times, ranges or saves the first holds, of two targets or changes the last.
 * @param {BuildRow[]} rows
 * @param {ReadonlySet<string>} effects
 * @param {string} key
 */
export const workingOn = (rows, effects, key) => {
  const [own, shared] = [rows.filter(({ to }) => to === key), rows.filter(({ to }) => to !== key && !effects.has(to))];
  const last = (/** @type {BuildRow} */ { part }) => part === "target" || part === "effect";
  return [...own.filter((row) => !last(row)), ...shared, ...own.filter(last)];
};

/** Stands in for a part the build has no row of. */
export const NO_ROW = Object.freeze({ key: "", part: "", label: "", figure: null, times: false, to: "", piece: "", numbers: "", kind: "" });

export const reachOf = (/** @type {BuildRow[]} */ rows) => rows.find((row) => pieceOf(row)?.reach);

/**
 * What a set of target rows aims at.
 * @param {BuildRow[]} rows
 * @returns {Aim}
 */
export function aimOf(rows) {
  /** @type {Aim} */
  const aim = {};
  const aimed = rows.filter((row) => row.part === "target");
  // What stands around a target is read once the targets are counted.
  for (const row of aimed.toSorted((a, b) => Number(a.piece === "around") - Number(b.piece === "around"))) pieceOf(row)?.aim?.(aim, numbersOf(row.numbers), splitList(row.kind));
  if (aim.model === "recipient") aim.model = willingModel(aim, rows);
  if (aim.model === "creature" && aim.filters?.includes("object")) aim.model = "object";
  // What reaches several creatures about the caster, with no throw, is an aura (JJ p. 345).
  if (aim.near !== undefined && aim.model === "creature" && !aim.delivery && pieceOf(reachOf(rows) ?? NO_ROW)?.reach === "near") area("sphere", "diameter", ["size"])(aim, [aim.near], []);
  return aim;
}

/**
 * What a spell for the willing is aimed at: the caster alone, or creatures where some may be unwilling and so save.
 * @param {Aim} aim
 * @param {BuildRow[]} rows
 */
function willingModel({ filters, unwilling }, rows) {
  if (pieceOf(reachOf(rows) ?? NO_ROW)?.reach === "self") return "self";
  if (filters?.includes("object")) return "object";
  return unwilling || admits(rows) ? "creature" : "recipient";
}

/** The kinds a spell is held to that is for the living, as an enchantment is unless its build names what does not live (JJ p. 348). */
function livingOnly(/** @type {string[]} */ filters, /** @type {BuildRow[]} */ rows) {
  const unliving = rows.some((row) => pieceOf(row)?.unliving) || filters.some((kind) => ["dead", "undead", "enchanted", "object", "structure"].includes(kind));
  return unliving ? filters : [...new Set([...filters, "living"])];
}

/** The time the spell takes to cast, where a row says. */
function castingOf(/** @type {BuildRow[]} */ rows) {
  const row = rows.find((one) => pieceOf(one)?.casting);
  return (row && pieceOf(row)?.casting?.(numbersOf(row.numbers))) ?? null;
}

/**
 * The duration row an effect lasts by: of several, the one that is no concentration, which says how long what it made stands.
 * @param {BuildRow[]} rows
 * @returns {BuildRow | undefined}
 */
function lastingRow(rows) {
  const timed = rows.filter((row) => pieceOf(row)?.lasting);
  return timed.find((row) => !String(pieceOf(row)?.lasting?.([]).field["shape"]).startsWith("concentration")) ?? timed[0];
}

/**
 * @param {BuildRow[]} rows
 * @returns {Lasting | null} how long they last
 */
export function lastingOf(rows) {
  const row = lastingRow(rows);
  const lasting = (row && pieceOf(row)?.lasting?.(numbersOf(row.numbers))) ?? null;
  const held = lasting?.own && rows.some((of) => pieceOf(of)?.sustains) ? sustained(lasting.own) : lasting;
  return concentrates(held) && rows.some((of) => pieceOf(of)?.stands) ? { ...held, field: { ...held.field, concentration: "stationary" } } : held;
}

/**
 * @param {Lasting | null} lasting
 * @returns {lasting is Lasting} whether it lasts by the caster's concentration
 */
const concentrates = (lasting) => String(lasting?.field["shape"]).startsWith("concentration");

/** A time that is the most the caster's concentration holds. */
const sustained = (/** @type {NonNullable<Lasting["own"]>} */ { value, unit, perLevel: each }) => ({ field: { shape: "concentrationMax", concentration: "mobile", value, unit, maxPerLevel: each }, repeats: true });

export const UNWILLING_SAVES = Object.freeze(["saveUnwilling", "saveNoneUnwilling"]);
/** The save a build gives; one for the unwilling is none where all must be willing. */
export function saveOf(/** @type {BuildRow[]} */ rows) {
  const letIn = rows.some(({ piece }) => piece === "unwilling");
  return rows.map((row) => (letIn || !UNWILLING_SAVES.includes(row.piece) ? pieceOf(row)?.save : "none")).find(Boolean) ?? "";
}

/**
 * How an effect lasts under a duration: its damage comes again each round of one that runs on, and what ends on a save asks it again.
 * @param {EffectRow} row
 * @param {Lasting | null} lasting the effect's own
 * @param {{own: boolean, area: boolean}} at whether that is another than the spell's, and whether it meets all an area holds
 */
function lastUnder(row, lasting, { own, area: wide }) {
  if (!lasting) return;
  if ((row["type"] === "damage" || row["healKind"] === "hitPoints") && lasting.repeats) {
    // One creature is chosen anew each round; an area's are met on their own turns.
    const met = wide ? { recurAt: "bearerStart" } : { recurAt: "casterTurn", recurTarget: "pick" };
    Object.assign(row, { lasts: "duration", recur: "eachRound", ...(lasting.untilSave ? { recurAt: "casterTurn", recurSave: "row" } : met) });
  }
  if (row["type"] !== "conditionGrant" || row["lasts"] !== "duration") return;
  if (lasting.untilSave) Object.assign(row, { recur: "laterRounds", recurAt: "bearerEnd", recurSave: "row" });
  else if (own && lasting.own) Object.assign(row, { lasts: "own", lastsFor: lasting.own });
}

/**
 * An attack throw rolls each of its hits whole, so the count of dice moves off the count of throws, which is the targets'.
 * @param {EffectRow} row
 * @param {Aim} aim
 */
function throwDamage(row, aim) {
  const { value, max } = row;
  row["throwDice"] = value;
  if (max) row["throwDiceMax"] = max;
  if (!value) delete row["throwDice"];
  delete row["max"];
  row["value"] = aim.count ?? flat(null);
}

/**
 * A damage row's types, and what each modifier that works on it changes.
 * @param {EffectRow} row
 * @param {BuildRow} chosen
 * @param {BuildRow[]} works
 */
function dealt(row, chosen, works) {
  row["damage"] = splitList(chosen.kind);
  for (const work of works) pieceOf(work)?.change?.(row, numbersOf(work.numbers));
}

/**
 * How a hit is thrown for: by touch or from afar.
 * @param {BuildRow[]} works
 */
const throwOf = (works) => (works.some((row) => pieceOf(row)?.reach === "near") ? "melee" : "missile");

/**
 * @typedef {object} ComposedSpell
 * @property {EffectRow[]} effects the effect rows, each keyed by its build row
 * @property {Record<string, unknown> | null} target null where no row of the part says
 * @property {Record<string, unknown> | null} range
 * @property {Record<string, unknown> | null} duration
 * @property {{effect: string, kind: string, perTarget: boolean, category: string, exemptBelowHd: object, modifier?: object} | null} save
 * @property {Record<string, unknown> | null} castingTime
 * @property {string[]} elements
 * @property {string[]} byHand the words of each row the cast leaves to the table
 * @property {string[]} blank the words of each row that lacks a number or a kind
 */

const calls = (/** @type {BuildRow} */ row) => pieceOf(row)?.calls === true;
/** Whether an effect brings creatures, so it lands on nothing. */
const animates = (/** @type {BuildRow} */ row) => pieceOf(row)?.kind === "creature" || calls(row);

/**
 * How the creatures come, by which the cast places them and holds them: by their own feet, by the caster's concentration, or from nowhere (JJ p. 358).
 * @param {BuildRow[]} works
 */
function summonFormatOf(works) {
  if (named(works, "controlsHeld").length > 0) return "conjuration";
  return named(works, "arrives").length > 0 ? "calling" : "summoning";
}

/** The choices of a summoning of which the page allows one. */
const ONE_OF = Object.freeze([["hdMost"], ["abilitiesMost"], ["anyKind", "onlyType", "onlyMonster"], ["cooperates", "resents", "attacks"], ["commandsMind", "commandsSpeech", "controlsHeld"], ["limitDay", "limitElement", "limitLonger"], ["appears", "arrives"]]);
/** The rows past the first of each such choice, which the first one governs; a monster more at no more cost is a list of them. */
export const secondChoices = (/** @type {BuildRow[]} */ works) => ONE_OF.flatMap((pieces) => named(works, ...pieces).slice(1)).filter(({ piece, figure }) => piece !== "onlyMonster" || figure !== 1);

/**
 * The row of a summoning, as what works on it leaves it. A creature held by concentration alone goes its own way when that ends.
 * @param {BuildRow} chosen
 * @param {BuildRow[]} works
 * @returns {EffectRow}
 */
function summoned(chosen, works) {
  const summonFormat = summonFormatOf(works);
  /** @type {EffectRow} */
  const row = { ...pieceOf(chosen)?.row?.(numbersOf(chosen.numbers), []), key: keyOf(chosen), summonFormat, controlEnd: summonFormat === "conjuration" ? "stays" : "gone" };
  const second = secondChoices(works);
  for (const work of works) if (!second.includes(work)) Object.assign(row, pieceOf(work)?.summons?.(numbersOf(work.numbers), splitList(work.kind)));
  return row;
}

/**
 * A summoning's rows: one for each creature it is held to, else one that takes any.
 * @param {MadeEffect & {effect: EffectRow}} made
 * @returns {EffectRow[]}
 */
function rowsCalling({ row, works, effect }) {
  const refs = [...new Set(named(works, "onlyMonster").flatMap(({ kind }) => splitList(kind)))];
  return refs.length === 0 ? [effect] : refs.map((ref, i) => ({ ...effect, ref, key: i ? `${keyOf(row)}And${i + 1}` : keyOf(row) }));
}
/** The kinds an effect may land on: its own, and those its targeting names. */
const kindsOf = (/** @type {BuildRow} */ chosen, /** @type {Aim} */ aim) => [...new Set([...(pieceOf(chosen)?.filters ?? []), ...(aim.filters ?? [])])];

/**
 * How many creatures an animating effect brings: its targets are the dead, so their count is the ceiling. A Hit Dice pool brings at most as many.
 * @param {Aim} aim
 * @returns {EffectRow}
 */
function calledBy({ count, hdPool }) {
  const one = Number(Reflect.get(count ?? {}, "flat") ?? 0);
  return { max: count ?? hdPool ?? null, ...(!count && hdPool ? { maxHd: true } : {}), ...(one > 0 ? { amount: one } : {}) };
}

/**
 * Whether the cast would land an effect on every target where the build does not: one of those an area finds, a kind of creature the spell cannot be held to, or a rare throw alone.
 * @param {BuildRow} chosen
 * @param {Aim} aim
 * @param {{wide: boolean, filters: string[]}} spell
 */
const landsOnAll = (chosen, aim, { wide, filters }) => aim.rare === true || (wide && aim.model !== undefined && aim.model !== "area") || kindsOf(chosen, aim).some((kind) => !filters.includes(kind));

/** The row of an effect that brings creatures: called to the caster, or raised from the dead its aim counts. */
const broughtBy = (/** @type {BuildRow} */ chosen, /** @type {BuildRow[]} */ works, /** @type {Aim} */ aim) => (calls(chosen) ? summoned(chosen, works) : { ...pieceOf(chosen)?.row?.([], splitList(chosen.kind)), key: keyOf(chosen), ...calledBy(aim) });

/**
 * How an effect meets its target: what its damage is, whom it reaches, the save, and a throw to hit.
 * @param {EffectRow} effect
 * @param {BuildRow} chosen
 * @param {{works: BuildRow[], aim: Aim}} by
 */
function landOn(effect, chosen, { works, aim }) {
  const made = pieceOf(chosen);
  const damages = made?.kind === "damage" && !made.caught;
  if (damages) dealt(effect, chosen, works);
  Object.assign(effect, made?.line ? { note: chosen.label } : {}, aim.hdBelow ? { hdBelow: aim.hdBelow } : {}, resistedBy(effect, saveOf(works)));
  if (!aim.delivery || aim.model === "area" || aim.model === "hdPool" || mends(effect)) return;
  effect["delivery"] = throwOf(works);
  if (damages) throwDamage(effect, aim);
}

/**
 * The effect row one effect of the build comes to.
 * @param {BuildRow} chosen
 * @param {BuildRow[]} works the rows that work on it
 * @param {{lasting: Lasting | null, wide: boolean, filters: string[]}} spell the spell's own duration, whether it fills an area, and the kinds it is held to
 * @returns {EffectRow | null}
 */
function effectOf(chosen, works, spell) {
  const made = pieceOf(chosen);
  if (!made?.row) return null;
  const aim = aimOf(works);
  if (animates(chosen)) return broughtBy(chosen, works, aim);
  const wide = aim.model === "area";
  // Its words are told instead.
  if (aim.ground || landsOnAll(chosen, aim, spell)) return { type: "limitation", key: keyOf(chosen), appliesTo: "target", saveEffect: "none", note: chosen.label };
  /** @type {EffectRow} */
  const effect = { appliesTo: "target", ...made.row(numbersOf(chosen.numbers), splitList(chosen.kind)), key: keyOf(chosen), ...(wide ? { appliesTo: "area" } : {}) };
  if (made.guards) return guardedBy(effect, chosen, { aim, save: saveOf(works), lasting: lastingOf(works), works });
  if (made.willing) return carriedBy(effect, chosen, { aim, save: saveOf(works), lasting: lastingOf(works), admitted: admits(works) });
  landOn(effect, chosen, { works, aim });
  if (endsEarly(effect)) holdUnder(effect, { spreads: wide && aim.near === undefined ? made.spreads : [], ends: endingOf(works) });
  const lasting = lastingOf(works);
  lastUnder(effect, lasting, { own: !sameLasting(lasting, spell.lasting), area: wide && !aim.count });
  return effect;
}

/** Whether a build lets in the unwilling by its save, or by allowing none, rather than by a row of its own. */
export const admits = (/** @type {BuildRow[]} */ rows) => rows.some((row) => pieceOf(row)?.admits);

/**
 * What moves or changes a creature, or helps it: on the caster, on one that is willing, or on one that saves against it. A moving that is over at once leaves no record.
 * @param {EffectRow} effect
 * @param {BuildRow} chosen
 * @param {{aim: Aim, save: string, lasting: Lasting | null, admitted: boolean}} by
 * @returns {EffectRow}
 */
function carriedBy(effect, chosen, { aim, save, lasting, admitted }) {
  const resisted = aim.model === "creature" && save === "negates";
  const others = resisted || (admitted && aim.model === "creature") ? "target" : "recipient";
  const appliesTo = aim.model === "self" ? "self" : others;
  const over = effect["type"] === "movement" && lasting?.field["shape"] === "instantaneous";
  return { ...effect, ...(pieceOf(chosen)?.line ? { note: chosen.label } : {}), appliesTo, saveEffect: resisted ? save : "none", ...(over ? { lasts: "instant" } : {}) };
}

/** Whether a dispelling waits on what enters or is cast, rather than ending what stands at once (JJ p. 357). */
const waits = (/** @type {EffectRow} */ { type }, /** @type {Lasting | null} */ lasting) => type === "dispel" && lasting !== null && lasting.field["shape"] !== "instantaneous";

/**
 * What protects a creature: on the caster, on one that takes it, or on all an area holds. What a guard takes away may be saved against, and a ward's save is thrown by whom it keeps off.
 * @param {EffectRow} effect
 * @param {BuildRow} chosen
 * @param {{aim: Aim, save: string, lasting: Lasting | null, works: BuildRow[]}} by
 * @returns {EffectRow}
 */
function guardedBy(effect, chosen, { aim, save, lasting, works }) {
  // A guard with no figure or kind would guard against everything, so its words stand in its place.
  if (lacks(chosen)) return { type: "limitation", key: keyOf(chosen), appliesTo: "target", saveEffect: "none", note: chosen.label };
  const waiting = waits(effect, lasting);
  const saved = pieceOf(chosen)?.contested === true && save === "negates" && !waiting;
  const keptOff = effect["type"] === "ward";
  const onOne = aim.model === "self" && effect["type"] !== "dispel" ? "self" : "recipient";
  // A dispelling or a negation with no save allowed is laid on the unwilling too.
  const seizes = pieceOf(chosen)?.contested === true && !waiting && !keptOff && named(works, "saveNone").length > 0;
  const appliesTo = (saved && !keptOff) || seizes ? "target" : onOne;
  const told = effect["type"] === "capability" || effect["refs"] !== undefined || waiting;
  return { ...effect, ...(waiting ? { type: "capability", lasts: "duration" } : {}), appliesTo: aim.model === "area" ? "area" : appliesTo, saveEffect: saved ? save : "none", ...(told ? { note: chosen.label } : {}) };
}

/**
 * The rows of a guard: its own and those beside it, of which the caster may take one, as what works on it leaves them.
 * @param {MadeEffect & {effect: EffectRow}} made
 * @returns {EffectRow[]}
 */
function rowsGuarding({ row, works, effect }) {
  const piece = pieceOf(row);
  const { appliesTo, saveEffect } = effect;
  const rows = [effect, ...(piece?.beside?.(numbersOf(row.numbers), splitList(row.kind)) ?? []).map((more, i) => ({ ...more, appliesTo, saveEffect, key: `${keyOf(row)}And${i + 1}` }))];
  const offered = piece?.picks && rows.length > 1 ? rows.map((one) => ({ ...one, pick: keyOf(row) })) : rows;
  return works.reduce((left, work) => pieceOf(work)?.narrows?.(left, numbersOf(work.numbers), splitList(work.kind)) ?? left, offered);
}

/** The save effect a row takes from its build; an illusion or a wall takes none, since it is met later. */
const resistedBy = (/** @type {EffectRow} */ effect, /** @type {string} */ save) => (save && !["illusion", "wall"].includes(String(effect["type"])) ? { saveEffect: save } : {});

/** What ends an effect early, by the rows that work on it. */
const endingOf = (/** @type {BuildRow[]} */ works) => [...new Set(works.flatMap((row) => pieceOf(row)?.ends ?? []))];
/** Whether the cast watches what may end an effect early: it does for a condition alone. */
const endsEarly = (/** @type {EffectRow | null} */ effect) => effect?.["type"] === "conditionGrant" && effect["lasts"] !== "instant";

/**
 * What a condition's row lays beside its own, and what ends it early.
 * @param {EffectRow} row
 * @param {{spreads?: string[] | undefined, ends: string[]}} by
 */
function holdUnder(row, { spreads = [], ends }) {
  if (spreads.length > 0) row["conditions"] = [...new Set([row["conditions"], spreads].flat())];
  if (ends.length > 0) row["endsOn"] = ends;
}

/** The effect rows a cure comes to, which are never thrown for. */
const MENDING = Object.freeze(["heal", "conditionRemove", "dispel", "purify"]);
export const mends = (/** @type {EffectRow | null} */ effect) => MENDING.includes(String(effect?.["type"]));
const curesOnly = (/** @type {EffectRow[]} */ made) => made.length > 0 && made.every(mends);
/** Whether a spell only mends or favours the creature it is laid on, which a touch does with no throw. */
const touches = (/** @type {EffectRow[]} */ made, /** @type {BuildRow[]} */ effects, /** @type {boolean} */ wide) => curesOnly(made) || (!wide && effects.length > 0 && effects.every((row) => pieceOf(row)?.boon));
/** Whether what a spell lays on one creature guards the ground around it too. */
const guardsAround = (/** @type {BuildRow[]} */ effects, /** @type {BuildRow[]} */ rows) => rows.some(({ piece }) => piece === "around") && effects.every((row) => pieceOf(row)?.guards);
/** What a reversed cure does to the living alone (RR pp. 213, 243). */
const REVERSED_ON_LIVING = Object.freeze(["conditionNow", "slays"]);
/** The types whose spells are for the living unless a row says more (JJ pp. 348, 361). */
const LIVING_SCHOOLS = Object.freeze(["enchantment", "transmogrification"]);
/** Whether a spell is for the living: by its type, or since each of its effects is. */
const forLiving = (/** @type {string} */ school, /** @type {BuildRow[]} */ effects) => LIVING_SCHOOLS.includes(school) || (effects.length > 0 && effects.every((row) => pieceOf(row)?.living === true || (school === "healing" && REVERSED_ON_LIVING.includes(row.piece))));

/**
 * An effect's rows: its own, and the one the caster may choose in its place. An effect that comes again each round has no such choice, for what was not chosen never comes.
 * @param {MadeEffect} made
 * @returns {EffectRow[]}
 */
function rowsMade({ row, works, effect }) {
  if (!effect) return [];
  if (calls(row)) return rowsCalling({ row, works, effect });
  if (pieceOf(row)?.guards && effect["type"] !== "limitation") return rowsGuarding({ row, works, effect });
  if (pieceOf(row)?.willing && effect["type"] !== "limitation") return rowsCarried({ row, works, effect });
  const { caught } = pieceOf(row) ?? {};
  if (caught && overCreatures(works)) return [effect, { ...caught(numbersOf(row.numbers), splitList(row.kind)), appliesTo: "area", saveEffect: saveOf(works) || "none", key: `${keyOf(row)}And1` }];
  const other = effect["type"] === "limitation" || effect["recur"] ? undefined : pieceOf(row)?.instead?.();
  return other ? [{ ...effect, pick: keyOf(row) }, { ...other, appliesTo: effect["appliesTo"], saveEffect: "none", key: `${keyOf(row)}Or`, pick: keyOf(row) }] : [effect];
}

/**
 * The rows of an effect for the willing: where a row or the save lets in the unwilling, the caster says at the cast which the targets are, and only the unwilling save.
 * @param {MadeEffect & {effect: EffectRow}} made
 * @returns {EffectRow[]}
 */
function rowsCarried({ row, works, effect }) {
  const { appliesTo, saveEffect } = effect;
  const key = keyOf(row);
  const all = [effect, ...(pieceOf(row)?.beside?.(numbersOf(row.numbers), splitList(row.kind)) ?? []).map((more, i) => ({ ...more, appliesTo, saveEffect, key: `${key}And${i + 1}` }))];
  const helped = works.reduce((left, work) => (row.piece === "betters" ? pieceOf(work)?.narrows?.(left, numbersOf(work.numbers), splitList(work.kind)) : null) ?? left, all);
  const admitted = admits(works);
  // With no save allowed the willing and the unwilling fare alike.
  if (appliesTo !== "target" || (admitted && saveEffect !== "negates")) return helped;
  // A change comes whole to the unwilling; of a moving they take the moving alone.
  const forced = admitted ? helped : [effect];
  const taken = new Set(forced.map((of) => of.key));
  // One choice stands for every effect of the spell.
  return [
    ...forced.map((of) => ({ ...of, pick: "will", pickOption: "unwilling" })),
    ...helped.map((of) => ({ ...of, appliesTo: "recipient", saveEffect: "none", key: taken.has(of.key) ? `${String(of.key)}Or` : of.key, pick: "will", pickOption: "willing" })),
  ];
}

/** The size a transmogrification reaches unless its build says more (JJ p. 360). */
const MAN_SIZED = "man";
/**
 * Holds what changes a creature to those of the size its build allows; one on a weapon or on the ground is held to none.
 * @param {MadeEffect} made
 * @param {string} school
 * @returns {EffectRow[]}
 */
function withinSize(made, school) {
  const rows = rowsMade(made);
  const { weapon, size = MAN_SIZED } = aimOf(made.works);
  if (school !== "transmogrification" || weapon || !size) return rows;
  return rows.map((row) => (row["type"] === "limitation" ? row : { ...row, exemptSizeOver: size }));
}

const sameLasting = (/** @type {Lasting | null} */ one, /** @type {Lasting | null} */ other) => JSON.stringify(one?.field) === JSON.stringify(other?.field);

/** The key of the effect row a build row writes; a register's key never opens so (`REGISTER_KEY`). */
const keyOf = (/** @type {BuildRow} */ row) => `_${row.key}`;

/**
 * @param {BuildRow} row
 * @returns {boolean} whether a row its piece reads a number or a kind from has none
 */
function lacks(row) {
  const piece = pieceOf(row);
  if (!piece) return false;
  return numbersOf(row.numbers).length < piece.numbers.length || (Boolean(piece.kind) && splitList(row.kind).length === 0);
}

/**
 * The spell's target among its effects': an area where one has it, since an area's creatures are found and one target is only picked.
 * @param {Aim[]} aims
 */
const widest = (aims) => aims.find(({ model }) => model === "area") ?? aims.find(({ model }) => model && model !== "self" && (model !== "recipient" || aims.every((one) => one.model !== "creature"))) ?? aims.find(({ model }) => model) ?? {};

/** The save an enchantment asks, by the first of its effects that holds a condition. */
const enchantingSave = (/** @type {EffectRow[]} */ made) => (PARALYZING.includes(String([made.find(({ conditions }) => Array.isArray(conditions))?.["conditions"]].flat()[0])) ? "paralysis" : "spell");

/** The save a reversed cure asks: against a curse or a disease as against a spell, else as a death spell does (RR pp. 213-243, JJ p. 339). */
const reversedSave = (/** @type {EffectRow[]} */ made) => (made.some(({ type, conditions }) => type === "curse" || String(conditions) === "diseased") ? "spell" : "death");
/** The save a change of form asks: against being turned to stone as RR's own spell of it has it, else against a spell. */
const changingSave = (/** @type {EffectRow[]} */ made) => (made.some(({ conditions }) => String(conditions) === "petrified") ? "paralysis" : "spell");
/**
 * The save each harm of a wall asks where it is not against a blast: faltering or being forced back as RR pp. 206 and 259 have it, and poison or death.
 * @type {Readonly<Record<string, string>>}
 */
const WALL_SAVES = Object.freeze({ wallAppals: "paralysis", wallRepels: "paralysis", wallKills: "death" });
/** The save a wall asks, by the first of its harms. */
const wallSave = (/** @type {EffectRow[]} */ _made, /** @type {BuildRow[]} */ rows) => WALL_SAVES[rows.find(({ piece }) => WALL_SAVED.includes(piece))?.piece ?? ""] ?? "blast";
/**
 * The types of spell whose save follows from what they do.
 * @type {Readonly<Record<string, (made: EffectRow[], rows: BuildRow[]) => string>>}
 */
const SAVED_AS = Object.freeze({ enchantment: enchantingSave, healing: reversedSave, transmogrification: changingSave, wall: wallSave });

/**
 * The spell's own save: what its effects ask, or none.
 * @param {string | undefined} asks
 * @param {{school: string, rows: BuildRow[], written: MadeEffect[]}} of
 */
function savedBy(asks, { school, rows, written }) {
  const exempt = asks ? rows.find((row) => pieceOf(row)?.exempts && forAll(row, written)) : undefined;
  const exemptBelowHd = flat(exempt ? (numbersOf(exempt.numbers)[0] ?? null) : null);
  if (!asks) return { effect: "none", kind: "save", perTarget: false, category: "none", exemptBelowHd };
  const worse = rows.filter((row) => pieceOf(row)?.worsens);
  const [penalty = null] = worse.length === 1 ? numbersOf(worse[0]?.numbers ?? "") : [];
  const saving = SAVED_AS[school];
  const category = saving ? saving(written.flatMap(({ effect }) => (effect ? [effect] : [])), rows) : (/** @type {Record<string, string>} */ (SAVE_OF)[school] ?? "");
  // An illusion is doubted when a creature has cause to and a wall met when one passes, not as they are cast, and a creature called throws its own once it is known.
  const asking = written.filter(({ works }) => !["", "none"].includes(saveOf(works)));
  const doubted = asking.length > 0 && asking.every(({ row, works, effect }) => effect?.["type"] === "illusion" || calls(row) || metLater({ row, works, effect }));
  return { effect: doubted ? "special" : asks, kind: "save", perTarget: true, category, exemptBelowHd, ...(typeof penalty === "number" ? { modifier: flat(-Math.abs(penalty)) } : {}) };
}

/** The effects of a wall a save may lessen; what it lets through is never saved against (JJ p. 363). */
export const WALL_SAVED = Object.freeze(["wallHarms", "wallKills", "wallDamages", "wallRepels", "wallTrips", "wallAppals"]);
/** Whether a wall is raised over creatures, which meet it at once. */
const overCreatures = (/** @type {BuildRow[]} */ works) => named(works, "wallOver").length > 0;
/** Whether a wall does its harm only once a creature passes through or nears it. */
const metLater = (/** @type {MadeEffect} */ { row, works, effect }) => effect?.["type"] === "wall" && !(pieceOf(row)?.caught && overCreatures(works));

/** Whether a row works on every effect of the build. */
const forAll = (/** @type {BuildRow} */ row, /** @type {MadeEffect[]} */ written) => written.every(({ works }) => works.includes(row));

/**
 * What the card tells of a row: its words, after the effect it works on where that is one of several.
 * @param {BuildRow} row
 * @param {BuildRow[]} effects
 */
function wordsOf(row, effects) {
  const on = effects.length > 1 ? effects.find(({ key }) => key === row.to) : undefined;
  return on ? `${on.label}: ${row.label}` : row.label;
}

/** Whether a row holds effect rows of its own, which stand where no piece says what it does. */
const holdsOwn = (/** @type {BuildRow} */ row) => !pieceOf(row) && (row.effects?.length ?? 0) > 0;

/**
 * The effect rows a build's row holds of its own, as they were written: an area takes one meant for a target, and one that names no save takes the build's.
 * @param {MadeEffect} made
 * @returns {EffectRow[]}
 */
const rowsHeld = ({ row, works }) => (holdsOwn(row) ? (row.effects ?? []) : []).map((effect, i) => ({
  ...effect, key: i ? `${keyOf(row)}And${i}` : keyOf(row), origin: "",
  ...(aimOf(works).model === "area" && (effect["appliesTo"] ?? "target") === "target" ? { appliesTo: "area" } : {}),
  ...(effect["saveEffect"] ? {} : resistedBy(effect, saveOf(works))),
}));

/**
 * A build as what the spell does. A part the build has no row for is null, and is left as the spell has it.
 * @param {import("./spell-cost.mjs").SpellBuild} build
 * @returns {ComposedSpell}
 */
export function composeSpell({ school, rows: all }) {
  const rows = countedRows(all);
  const effects = rows.filter((row) => row.part === "effect" && !row.times);
  const keys = new Set(effects.map(({ key }) => key));
  const works = effects.map(({ key }) => workingOn(rows.filter((row) => row.part !== "effect" || row.times), keys, key));
  const each = works.length > 0 ? works : [rows];
  // The dead an effect animates are found by the table, so what they must be aims the spell at nothing.
  const landing = effects.flatMap((row, i) => (animates(row) ? [] : [{ row, aim: aimOf(works[i] ?? []) }]));
  const aim = effects.length > 0 ? aimedAt(landing.map((one) => one.aim), effects) : widest(each.map(aimOf));
  const lasting = lastingOf(each[clockOf(effects, each)] ?? []);
  const reach = each.map(reachOf).find(Boolean);
  const saves = each.map(saveOf).filter(Boolean);
  const asks = saves.find((effect) => effect !== "none");
  const wide = aim.model === "area";
  const [first = [], ...others] = landing.length > 0 ? landing.map((one) => kindsOf(one.row, one.aim)) : [aim.filters ?? []];
  const filters = first.filter((kind) => others.every((kinds) => kinds.includes(kind)));
  const written = effects.map((row, i) => ({ row, works: works[i] ?? [], effect: effectOf(row, works[i] ?? [], { lasting, wide, filters }) }));
  oneSave(written);
  const made = written.flatMap((one) => [...withinSize(one, school), ...rowsHeld(one)]);
  // What the cast cannot do stands on its card in the row's own words, and so does a row with no piece.
  const words = new Set(written.filter(onlyTold).map(({ row }) => row));
  const loose = (/** @type {BuildRow} */ row) => words.has(row) || (!pieceOf(row) && !holdsOwn(row)) || pieceOf(row)?.line === true || unmet(row, written, { filters, lasting, aim, reach });
  const said = rows.filter((row) => (loose(row) || pieceOf(row)?.asked) && !pieceOf(row)?.row && row.label);
  // A reminder chosen once for each effect is told once.
  const told = [...new Map(said.toReversed().map((row) => [wordsOf(row, effects), row])).values()].toReversed();
  return {
    effects: [...made, ...told.map((row) => ({ type: "limitation", key: keyOf(row), appliesTo: wide ? "area" : "target", saveEffect: "none", note: wordsOf(row, effects) }))],
    target: aim.model ? { model: throwing(aim.model, made), count: wide && aim.near === undefined ? flat(null) : (aim.count ?? flat(null)), countStep: { per: flat(null), every: null }, hdPool: aim.hdPool ?? flat(null), area: aim.area ?? {}, filters: heldTo(filters, { school, effects, rows, aim }), beholding: beholds(aim, effects) } : null,
    range: reach ? rangeOf(reach, each.filter((of) => of.includes(reach)).map(aimOf), touches(made, effects, wide && !guardsAround(effects, rows))) : null,
    duration: lasting?.field ?? null,
    save: saves.length === 0 ? null : savedBy(asks, { school, rows, written }),
    castingTime: castingOf(rows),
    elements: rows.filter((row) => pieceOf(row)?.kind === "element").flatMap((row) => splitList(row.kind)),
    byHand: [...new Set(rows.filter((row) => loose(row) && row.label).map(({ label }) => label))],
    blank: rows.filter(lacks).map(({ label }) => label),
  };
}

/** Whether a spell reaches those who see it, as a wall that appals does. */
const beholds = (/** @type {Aim} */ aim, /** @type {BuildRow[]} */ effects) => aim.beholding === true || named(effects, "wallAppals").length > 0;

/**
 * The kinds a spell is held to; one for the living leaves out what does not live, but a thing or a place is asked no such question.
 * @param {string[]} filters
 * @param {{school: string, effects: BuildRow[], rows: BuildRow[], aim: Aim}} of
 */
const heldTo = (filters, { school, effects, rows, aim }) => (!["object", "special"].includes(String(aim.model)) && forLiving(school, effects) ? livingOnly(filters, rows) : filters);

/** What a spell aims at, by the aims of the effects that land on something; one that only calls creatures aims at nothing. */
const aimedAt = (/** @type {Aim[]} */ aims, /** @type {BuildRow[]} */ effects) => (aims.length > 0 ? widest(aims) : { model: effects.every(calls) ? "special" : "object" });

/** An effect that is words on the card, or a guard that is no more than a record. */
const onlyTold = (/** @type {MadeEffect} */ { row, effect }) => effect?.["type"] === "limitation" || (pieceOf(row)?.guards === true && effect?.["type"] === "capability");

/** What a spell for the willing is aimed at once one of its effects is saved against. */
const throwing = (/** @type {string} */ model, /** @type {EffectRow[]} */ made) => (model === "recipient" && made.some(({ appliesTo, type }) => appliesTo === "target" && type !== "limitation") ? "creature" : model);

/**
 * One throw each round ends all an effect left on a target: damage that waits on the same save as a condition beside it runs while the condition does.
 * @param {MadeEffect[]} written
 */
function oneSave(written) {
  const asks = written.filter(({ effect }) => effect?.["recurSave"] === "row").map((one) => ({ ...one, on: JSON.stringify(aimOf(one.works)) }));
  const held = new Set(asks.filter(({ effect }) => effect?.["type"] === "conditionGrant").map(({ on }) => on));
  for (const { effect, on } of asks) if (effect?.["type"] === "damage" && held.has(on)) Object.assign(effect, { recurAt: "bearerStart", recurSave: "" });
}

/** The guards that better a figure, so a row may hold them to some saves or some foes. */
const IMPROVING = Object.freeze(["armor", "armorMissile", "armorMelee", "bonusAc", "bonusSave"]);
/** The rows of a build that are one of some pieces. */
export const named = (/** @type {BuildRow[]} */ rows, /** @type {string[]} */ ...pieces) => rows.filter(({ piece }) => pieces.includes(piece));

/** The effects that stand by the spell's own clock; any other lasts by its own or is over at once. */
const CLOCKED = Object.freeze(["modifier", "immunity", "resistance", "ward", "summon", "heal", "curse", "detect", "transform", "illusion", "movement", "capability", "wall", "sense", "grants", "modifies"]);
const needsClock = (/** @type {BuildRow} */ row) => CLOCKED.includes(String(pieceOf(row)?.row?.([], [])["type"]));

/**
 * Which effect's duration is the spell's: the one that stands by its clock, else one whose time neither a row's own nor its save can keep.
 * @param {BuildRow[]} effects
 * @param {BuildRow[][]} works the rows that work on each
 */
function clockOf(effects, works) {
  const clocked = effects.findIndex(needsClock);
  if (clocked !== -1) return clocked;
  return Math.max(0, works.map(lastingOf).findIndex((lasting) => lasting && !lasting.own && !lasting.untilSave && lasting.field["shape"] !== "instantaneous"));
}

/** @typedef {{row: BuildRow, works: BuildRow[], effect: EffectRow | null}} MadeEffect an effect of the build, the rows that work on it, and what it came to */

/** The aims that hold a creature to what it is; none can test the dead an effect animates. */
const HOLDS = new Set([PIECES["hdLevel"], PIECES["hdTotal"], PIECES["hdUnder"], PIECES["onlyKind"], PIECES["objects"]]);

/**
 * Whether a row says what the cast leaves undone for one of the effects it works on.
 * @param {BuildRow} row
 * @param {MadeEffect[]} written
 * @param {{filters: string[], lasting: Lasting | null, aim: Aim, reach: BuildRow | undefined}} spell the kinds the spell is held to, how long it lasts, what it aims at, and the row its range is read from
 */
function unmet(row, written, { filters, lasting, aim, reach }) {
  const piece = pieceOf(row);
  const on = written.filter(({ works }) => works.includes(row));
  if (piece?.lasting) {
    const own = piece.lasting([]);
    return on.some(({ row: chosen, works, effect }) => lastingRow(works) !== row || leftOver(chosen, effect, own) || ((effect?.["lasts"] === "duration" || effect?.["type"] === "limitation") && untimely(effect, own, sameLasting(lastingOf(works), lasting) ? null : lasting)));
  }
  if (!piece || on.length === 0) return false;
  if (piece.reach) return row.piece !== reach?.piece || row.numbers !== reach.numbers;
  if (piece.sustains || piece.stands) return on.some(({ works }) => !holdsOn(piece, lastingOf(works)) || !sameLasting(lastingOf(works), lasting));
  if (HOLDS_CALLED.includes(row.piece)) return unheldCall(row, on);
  if (piece.narrows) return on.some((one) => !narrowed(piece, one));
  if (piece.ends) return on.some(({ effect }) => !endsEarly(effect));
  if (piece.save) return on.some((one) => unthrown(piece, one)) || (piece.exempts === true && !forAll(row, written));
  if (on.some((one) => aimsApart(row, one, aim) || sizedInVain(piece, one))) return true;
  // A throw is made for a damage row's one target; any other is the table's.
  if (piece.aim === thrown) return on.every(({ effect }) => effect?.["type"] !== "damage" || !effect["delivery"]);
  return HOLDS.has(piece) && (on.some(({ row: chosen, effect }) => (animates(chosen) && !piece.pools) || effect?.["type"] === "limitation") || unheld(piece, row, filters));
}

/** What holds the creatures a summoning calls. */
const HOLDS_CALLED = Object.freeze(["hdMost", "onlyType", "onlyMonster", "cooperates", "resents", "attacks", "controlsHeld"]);

/** Whether a row leaves the creatures of a summoning unheld: it names none, comes second to another, works on no summoning, or holds with no time to end. */
function unheldCall(/** @type {BuildRow} */ row, /** @type {MadeEffect[]} */ on) {
  if (lacks(row) || on.some(({ row: chosen, works }) => !calls(chosen) || (row.piece !== "controlsHeld" && secondChoices(works).includes(row)))) return true;
  return row.piece === "controlsHeld" && on.map(({ works }) => lastingOf(works)).some((held) => !held || UNENDING.includes(String(held.field["shape"])));
}

/** Whether a row holds a creature to a kind the spell as a whole is not held to. */
const unheld = (/** @type {Piece} */ piece, /** @type {BuildRow} */ row, /** @type {string[]} */ filters) =>
  (piece.aim === objects ? ["object"] : splitList(piece.kind ? row.kind : "")).some((/** @type {string} */ kind) => !filters.includes(kind));

/** Whether a duration is the concentration a row works on: one with a tail for a row that sustains, any for one the caster must stand still for. */
const holdsOn = (/** @type {Piece} */ piece, /** @type {Lasting | null} */ lasting) => (piece.sustains ? lasting?.field["shape"] === "concentrationMax" : concentrates(lasting));

/** Whether an effect is one that a row holding a bonus to some saves, or to some foes, can narrow. */
const narrowed = (/** @type {Piece} */ piece, /** @type {MadeEffect} */ { row }) => {
  if (piece.narrows === onWeapon) return true;
  if (piece.narrows === onFoes) return row.piece === "betters";
  return piece.narrows === onSaves ? row.piece === "bonusSave" : IMPROVING.includes(row.piece);
};

/** Whether a save changes nothing of an effect: a creature is brought, a thing found, an illusion cast and a wall raised whatever a target throws, and a guard has no save to throw. */
const unthrown = (/** @type {Piece} */ piece, /** @type {MadeEffect} */ { row, works, effect }) =>
  piece.save !== "none" && (animates(row) || ["detect", "illusion"].includes(String(effect?.["type"])) || (WALL_SAVED.includes(row.piece) && metLater({ row, works, effect })) || (piece.save === "negates" && pieceOf(row)?.guards === true && effect?.["saveEffect"] !== "negates"));

/** The durations no clock ends. */
const UNENDING = Object.freeze(["instantaneous", "indefinite", "perpetual"]);

/**
 * Whether an effect that lasts as the spell does would end at another time than its own.
 * @param {EffectRow} effect
 * @param {Lasting} own
 * @param {Lasting | null} spell the spell's duration where it is another
 */
function untimely(effect, own, spell) {
  if (effect["type"] === "conditionGrant" && own.field["shape"] === "instantaneous") return true;
  return spell !== null && !(own.untilSave && UNENDING.includes(String(spell.field["shape"])));
}

/** Whether a row allows a size to an effect on a weapon, whose size is the table's to read. */
const sizedInVain = (/** @type {Piece} */ piece, /** @type {MadeEffect} */ { works, effect }) => SIZES.has(piece) && (aimOf(works).weapon === true || effect === null || effect["type"] === "limitation");
const SIZES = new Set([PIECES["sizeLarge"], PIECES["sizeHuge"], PIECES["sizeGigantic"], PIECES["sizeAny"]]);

/** Whom an aim reaches, apart from what they must be. */
const reached = (/** @type {Aim} */ { model, count, area: ground, hdPool }) => JSON.stringify([model, count ?? null, ground ?? null, hdPool ?? null]);

/**
 * Whether a row says whom one effect reaches where the cast, which aims once, reaches another number or ground.
 * @param {BuildRow} row
 * @param {MadeEffect} made
 * @param {Aim} aim the spell's
 */
function aimsApart(row, { row: chosen, works, effect }, aim) {
  if (animates(chosen) || !effect || effect["appliesTo"] === "self" || effect["delivery"] || effect["type"] === "limitation") return false;
  return Boolean(aimOf([row]).model) && reached(aimOf(works)) !== reached(aim);
}

/**
 * Whether an effect that is over at once comes again under a duration that runs (JJ p. 344), which the cast does for damage alone.
 * @param {BuildRow} chosen
 * @param {EffectRow | null} effect
 * @param {Lasting | undefined} lasting
 */
const leftOver = (chosen, effect, lasting) => Boolean(lasting?.repeats) && effect?.["lasts"] === "instant" && !["damage", "limitation"].includes(String(effect["type"])) && pieceOf(chosen)?.line !== true;

/**
 * @param {BuildRow} row
 * @param {Aim[]} aims of the effects it works on: a throw to hit makes a near spell one of touch (JJ p. 341), and an area about the caster one of the caster's own
 * @param {boolean} laid whether the spell is laid on by a touch (`touches`)
 */
function rangeOf(row, aims, laid) {
  const [away = null] = numbersOf(row.numbers);
  const near = pieceOf(row)?.reach === "near";
  if (near && aims.some(({ delivery }) => delivery)) return { shape: "touch", value: null, unit: "feet" };
  if (near && aims.some(({ model, near: across }) => model === "area" && across !== undefined)) return { shape: "self", value: null, unit: "feet" };
  if (near && (laid || pieceOf(row)?.touch)) return { shape: "touch", value: null, unit: "feet" };
  const { reach, unit = "feet", eachLevel: grows } = pieceOf(row) ?? {};
  if (reach === "sight") return { shape: "special", value: null, unit };
  if (reach === "self") return { shape: "self", value: null, unit };
  return { shape: grows ? "distancePerLevel" : "distance", value: away, unit };
}

/** The pieces of one part, by name, for the sheet's own choice. */
export const piecesOf = (/** @type {string} */ part) => (Object.hasOwn(BUILD_PARTS, part) ? Object.keys(PIECES).filter((name) => PIECES[name]?.part === part) : []);

/** What a build writes on a spell, each of which the board may leave as it stands. */
export const WRITTEN = Object.freeze(/** @type {const} */ (["effects", "target", "duration", "range", "save", "castingTime"]));

/** @typedef {(typeof WRITTEN)[number]} Written */
/** @typedef {Record<string, unknown> & {type?: string | null, elements?: string[], retired?: string[], effects?: EffectRow[], target?: object, save?: {category?: string}}} SpellFlag */

/** The marks of a row a build wrote, by a press or as the book prints it. */
const BUILT = Object.freeze([BUILD_ORIGIN, PRINTED_ORIGIN]);

/**
 * The spell's rows that no build wrote, or that a hand has edited since.
 * @param {SpellFlag} spell
 * @returns {EffectRow[]}
 */
export const ownRows = (spell) => (spell.effects ?? []).filter((row) => !BUILT.includes(String(row["origin"])));

/**
 * The rows a build writes beside those kept. A row of the book's own build has the key a repair knows it by.
 * @param {SpellFlag} spell
 * @param {ComposedSpell} composed
 * @param {EffectRow[]} kept
 * @param {string} origin
 */
function writtenOver({ effects = [] }, composed, kept, origin) {
  const [held, known] = [kept, effects].map((rows) => new Set(rows.map(({ key }) => key)));
  const keyed = (/** @type {EffectRow} */ { key }) => {
    const bare = String(key).slice(1);
    return origin === PRINTED_ORIGIN || known?.has(bare) ? bare : key;
  };
  return composed.effects.map((row) => ({ ...row, key: keyed(row), origin })).filter(({ key }) => !held?.has(key));
}

/**
 * The spell's retired keys once `rows` stand: what the book's build gave and these no longer hold is not to come back with a repair.
 * @param {SpellFlag} spell
 * @param {EffectRow[]} rows
 * @returns {{retired?: string[]}}
 */
function goneFrom({ effects = [], retired = [] }, rows) {
  const gone = effects.filter(({ key, origin }) => origin === PRINTED_ORIGIN && rows.every((row) => row["key"] !== key)).map(({ key }) => String(key));
  return gone.length > 0 ? { retired: [...new Set([...retired, ...gone])] } : {};
}

/** Rows written while the spell's save is left alone: one that stood already keeps what a save did to it. */
function savedAsBefore(/** @type {SpellFlag} */ { effects = [] }, /** @type {EffectRow[]} */ rows, /** @type {ReadonlyArray<Written>} */ parts) {
  if (parts.includes("save")) return rows;
  const before = new Map(effects.map((row) => [row["key"], row["saveEffect"]]));
  return rows.map((row) => (before.has(row["key"]) ? { ...row, saveEffect: before.get(row["key"]) } : row));
}

/** Rows in the order the spell had them, with new ones last. */
function inPlace(/** @type {SpellFlag} */ { effects = [] }, /** @type {EffectRow[]} */ rows) {
  const place = new Map(effects.map(({ key }, i) => [key, i]));
  return rows.toSorted((a, b) => (place.get(a["key"]) ?? effects.length) - (place.get(b["key"]) ?? effects.length));
}

/** Whether a build's save is the spell's: a reversed effect keeps the save its page prints, which a build that asks for none does not speak of. */
const speaks = (/** @type {{effect?: string}} */ save, /** @type {EffectRow[]} */ kept) => save.effect !== "none" || kept.every(({ reversed }) => reversed !== true);

/** A spell's save with the build's over it, its category kept where the build names none. */
function savedWith(/** @type {SpellFlag} */ { save }, /** @type {NonNullable<ComposedSpell["save"]>} */ built, /** @type {boolean} */ own) {
  return { ...save, ...(own ? { modifier: flat(null) } : {}), ...built, category: built.category === "" ? (save?.category ?? "") : built.category };
}

/**
 * What a composed build changes on a spell. A row edited by hand stands in place of the one the build would write,
 * and the spell's other rows are kept unless `clear` takes them off; a part the build does not say is left alone.
 * @param {SpellFlag} spell
 * @param {ComposedSpell} composed
 * @param {{parts: ReadonlyArray<Written>, clear?: boolean, school?: string, origin?: string, ownSave?: boolean}} said `origin` marks who wrote the rows; `ownSave`: no page printed the spell a penalty to its save, so one stands only while the build has it
 * @returns {{change: SpellFlag, wrote: EffectRow[], kept: EffectRow[]}}
 */
export function applyBuild(spell, composed, { parts, clear = false, school = "", origin = BUILD_ORIGIN, ownSave = false }) {
  const kept = clear ? [] : ownRows(spell);
  const wrote = parts.includes("effects") ? savedAsBefore(spell, writtenOver(spell, composed, kept, origin), parts) : [];
  /** @type {SpellFlag} */
  const change = school ? { type: school } : {};
  if (parts.includes("effects")) {
    change.effects = inPlace(spell, [...kept, ...wrote]);
    Object.assign(change, goneFrom(spell, change.effects));
    change.elements = [...new Set([...(spell.elements ?? []), ...composed.elements])];
  }
  if (parts.includes("target") && composed.target) change.target = { ...spell.target, ...composed.target };
  for (const part of /** @type {const} */ (["duration", "range", "castingTime"])) if (parts.includes(part) && composed[part]) change[part] = composed[part];
  if (parts.includes("save") && composed.save && speaks(composed.save, kept)) change.save = savedWith(spell, composed.save, ownSave);
  return { change, wrote, kept };
}

/** @typedef {{key?: string, roll?: string, rollBonus?: {per?: number | null}, range?: number | null, value?: {flat?: number | null}, damage?: Iterable<string>}} ReadRow a row of an imported spell, as far as a piece reads one */

/** The numbers a row of an imported spell holds: its dice and their bonus a level, else its figure or its reach. */
const figuresOf = (/** @type {ReadRow | undefined} */ row) => (row?.roll ? [row.roll, row.rollBonus?.per ?? ""].join(", ") : String(row?.value?.flat ?? row?.range ?? ""));

/**
 * The numbers and the kinds a piece is prefilled with from an imported spell's rows.
 * @param {Like} like
 * @param {ReadRow[]} effects
 * @returns {{numbers: string, kind: string}}
 */
export function likeNumbers({ key }, effects) {
  const kinds = (/** @type {(ReadRow | undefined)[]} */ rows) => [...new Set(rows.flatMap((row) => [...(row?.damage ?? [])].map(String)))].join(", ");
  if (!key) return { numbers: "", kind: kinds(effects) };
  const rows = [key].flat().map((one) => effects.find((row) => row.key === one));
  // A figure that is missing leaves them all to the hand, since they are told apart by their order.
  const figures = rows.map(figuresOf);
  return { numbers: rows.length > 1 && figures.includes("") ? "" : figures.join(", "), kind: kinds(rows) };
}
