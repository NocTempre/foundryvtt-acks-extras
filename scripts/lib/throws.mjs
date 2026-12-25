// @ts-check
/* global game */
/**
 * The general rule for the natural die of a throw: which natural results fail
 * and which succeed whatever the modifiers and the target (RR p. 10, "Throwing
 * the Dice", "Automatic Success and Failure"). The procedure ships; the two
 * figures it needs are read.
 *
 * The page prints one natural result that fails and one that succeeds, the
 * second only for a thrower proficient in the task. They are the `throws`
 * document's `throwProse` table: `autoFailMax`, the highest natural result that
 * fails, and `autoSucceedMin`, the lowest that succeeds. Nothing else is
 * assumed of the die, so the lowest result that can succeed is one past the
 * failing edge (`dieFloor`).
 *
 * The natural die is read before the target: a throw whose natural result is
 * automatic never consults the modifiers or the target number. This is the
 * general rule only; a throw that prints a band of its own (a botch band, a
 * wider failure range) reads its own band first, and these two edges still
 * decide whatever its band leaves.
 *
 * Every answer is null while nothing is imported, a figure the Judge has not
 * read or set is never replaced by a default, and a pair of figures that
 * contradict each other (a success edge no higher than the failing one) is read
 * as neither. The caller then lets the target alone decide.
 *
 * The file also holds the one roller of a d20 throw (`rollThrow`) and the
 * reading of its natural die (`naturalOf`, and `d20Natural` for a roll that must
 * be a single d20); both are importable without Foundry. `autoVerdict` joins the
 * two edges into the one answer a throw's caller writes as
 * `autoVerdict(...) ?? total >= target`. A card says so where the natural die
 * and not the total gave the verdict (`naturalDecided`, `naturalDecidedLine`).
 *
 * A saving throw that a rule calls size-adjusted (RR p. 303) takes a signed
 * figure for each size category its saver is smaller or larger than the
 * creature that triggered it. The `throws` document's `sizeStep` table holds
 * the two printings of it; `sizeStep` reads the one magnitude they state.
 *
 * The optional Exploding 20s rule (JJ ch. 16, Exploding 20s) is the system's
 * `exploding20s` world setting (`explodesTwenties`). While it is on it reaches
 * every d20 throw rolled high against a target: the throw rolls the exploding
 * die (`attackDie`, `explodedD20` for a formula that is not the bare die),
 * the succeeding edge does not apply (`throwFigures` reports none, so
 * `isAutoSucceed` and `autoVerdict` answer only the failing edge) and the
 * exploded total decides. The failing edge is untouched. An attack-shaped
 * throw mirrors the system's own attack resolution instead of the imported
 * edges (`attackHits`).
 */
import { labelledTerm } from "./roll-dialog.mjs";
import { citeOf, expectTables, inHand, optTable } from "./tables.mjs";
import { RuleSet } from "./rules/rule-set.mjs";
import { numOrNull } from "./util.mjs";

/** The registered document the natural-die figures arrive in. */
export const THROWS_DOC = "throws";
/** Its table holding the two figures: `{autoFailMax, autoSucceedMin}`. */
export const THROW_TABLE = "throwProse";
/** Its table holding the size adjustment of a saving throw (RR p. 303): `{smaller, larger}`, the signed figure per category the saver is smaller and larger. */
export const SIZE_STEP_TABLE = "sizeStep";

/** The `throws` document as a set: `rollThrow` loads it, and a relay or a window that reads the edges without a roll names it. */
export const throwsSet = RuleSet.of([THROWS_DOC], "throws");

/** @typedef {{autoFailMax: number | null, autoSucceedMin: number | null, smaller: number | null, larger: number | null, cites?: {throwProse?: string | null, sizeStep?: string | null}}} ThrowEdges the figures as the tables print them, each null where not imported */

/** Declare the throws table, so an import names it as missing until it lands. */
export function declareThrowTables() {
  expectTables(THROWS_DOC, [THROW_TABLE, SIZE_STEP_TABLE]);
}

/** The face of the d20 an attack throw rolls; the system's own die, not an imported figure. */
export const D20_FACES = 20;

/**
 * The figures read from the throws tables themselves: the natural-die edges,
 * the size step and each table's page. Reads the tables, so it is for a caller
 * with them in hand; `edges` is the reader that answers where they are not.
 * @returns {ThrowEdges}
 */
export function throwTableFigures() {
  const prose = /** @type {Record<string, unknown> | null} */ (optTable(THROWS_DOC, THROW_TABLE));
  const step = /** @type {Record<string, unknown> | null} */ (optTable(THROWS_DOC, SIZE_STEP_TABLE));
  return {
    autoFailMax: numOrNull(prose?.["autoFailMax"]),
    autoSucceedMin: numOrNull(prose?.["autoSucceedMin"]),
    smaller: numOrNull(step?.["smaller"]),
    larger: numOrNull(step?.["larger"]),
    cites: { throwProse: citeOf(THROWS_DOC, THROW_TABLE), sizeStep: citeOf(THROWS_DOC, SIZE_STEP_TABLE) },
  };
}

/**
 * The throws' figures as a reader reads them: the tables where they are in hand (`inHand`, which starts no load), else nothing imported. A throw loads `throws` at its roll (`rollThrow`), and a window or a relay that reads without one loads it at its entry.
 * @returns {ThrowEdges}
 */
function edges() {
  if (inHand(THROWS_DOC, [THROW_TABLE, SIZE_STEP_TABLE])) return throwTableFigures();
  return { autoFailMax: null, autoSucceedMin: null, smaller: null, larger: null, cites: { throwProse: null, sizeStep: null } };
}

/**
 * A whole number at or above `min`, else null.
 * @param {unknown} v
 * @param {number} min
 * @returns {number | null}
 */
function whole(v, min) {
  const n = numOrNull(v);
  return n != null && Number.isInteger(n) && n >= min ? n : null;
}

/**
 * The page the figures were read from, or null when they are the Judge's own or
 * nothing is imported (`citeOf`).
 */
export function throwsCite() {
  return edges().cites?.throwProse ?? null;
}

/**
 * The two edges, each null until read: `failMax`, the highest natural result
 * that fails (zero where a Judge sets none), and `succeedMin`, the lowest that
 * succeeds for a proficient thrower. Both are null when they contradict each
 * other, and `succeedMin` is null while the twenties explode
 * (`explodesTwenties`: the succeeding edge does not apply then). The Judge's
 * override layer answers first, as everywhere in the registry.
 *
 * @returns {{failMax: number|null, succeedMin: number|null, cite: string|null}}
 */
export function throwFigures() {
  const { autoFailMax, autoSucceedMin } = edges();
  const failMax = whole(autoFailMax, 0);
  const succeedMin = whole(autoSucceedMin, 1);
  const contradict = failMax != null && succeedMin != null && succeedMin <= failMax;
  return {
    failMax: contradict ? null : failMax,
    succeedMin: contradict || explodesTwenties() ? null : succeedMin,
    cite: throwsCite(),
  };
}

/**
 * What a size-adjusted saving throw takes for each size category its saver is
 * smaller or larger than the creature that triggered it (RR p. 303), as one
 * magnitude: `step`, a positive whole number, null until it is imported. The
 * page prints it twice, a penalty per category smaller and a bonus per category
 * larger (`smaller` is read negative, `larger` positive). One printing alone
 * stands; two that disagree in sign or in size are read as neither. The Judge's
 * override layer answers first.
 *
 * @returns {{step: number|null, cite: string|null}}
 */
export function sizeStep() {
  const { smaller, larger, cites } = edges();
  const penalty = numOrNull(smaller);
  const bonus = numOrNull(larger);
  const fromPenalty = penalty != null && penalty < 0 ? whole(-penalty, 1) : null;
  const fromBonus = bonus != null && bonus > 0 ? whole(bonus, 1) : null;
  const contradict = (penalty != null && fromPenalty == null) || (bonus != null && fromBonus == null)
    || (fromPenalty != null && fromBonus != null && fromPenalty !== fromBonus);
  return { step: contradict ? null : fromPenalty ?? fromBonus, cite: cites?.sizeStep ?? null };
}

/**
 * The natural result as a whole number, or null for anything else.
 * @param {unknown} natural
 * @returns {number | null}
 */
const wholeNatural = (natural) => whole(natural, Number.MIN_SAFE_INTEGER);

/**
 * The natural die of an evaluated throw: its first die's first face, the
 * reading the system's attack resolution uses (an exploded die reads its first
 * face, never the sum of the chain). Null when the Roll holds no die; the total
 * is never a stand-in.
 *
 * @param {{dice?: Array<{results?: Array<{result?: number}>}>}|null} roll
 * @returns {number|null}
 */
export function naturalOf(roll) {
  const face = roll?.dice?.[0]?.results?.[0]?.result;
  return typeof face === "number" && Number.isFinite(face) ? face : null;
}

/**
 * The one roller of a d20 throw. Rolls Foundry's `Roll` and reports what came
 * up; it holds no target and no edge, decides nothing and posts nothing, so the
 * caller reads `natural` and `total` and settles the throw itself (the general
 * rule through `isAutoFail` / `isAutoSucceed`, or a band of its own) and posts
 * the `roll` as its audience requires. `Roll` is read when the function runs, so
 * the file loads without Foundry.
 *
 * `parts` are the terms written after `formula`, ` + 2` or ` - 3`: each a bare
 * value or `{value, label}`, the `[label]` written only where one is given.
 * `throws` is loaded before the roll evaluates, so the edges are in hand for what follows.
 * `null`, `undefined` and `""` write no term; any other value is coerced with
 * `Number()`, zero writes no term, and a non-finite result throws a TypeError (a
 * caller rolling a figure it does not hold is the bug, never a silent zero). A
 * figure is written as given, unrounded.
 *
 * @param {object} [opts]
 * @param {string} [opts.formula]  the die and any term the caller already wrote; the d20 throw's die (`attackDie`) by default, so a caller rolling anything else names it
 * @param {Array<number|string|null|undefined|{value: number|string|null|undefined, label?: string}>} [opts.parts]
 * @param {number|string|null|{value: number|string|null|undefined, label?: string}} [opts.asked]  the modifier the person throwing typed, written after `parts`; the lint refuses a new caller that passes none
 * @param {Record<string, unknown>} [opts.data]  roll data for `@` references
 * @returns {Promise<{roll: Roll.Evaluated<Roll<Record<string, unknown>>>,natural: number|null, total: number}>} `roll` is what `evaluate()` resolved to
 */
export async function rollThrow({ formula = attackDie(), parts = [], asked = null, data = {} } = {}) {
  let written = formula;
  for (const part of [...parts, asked]) {
    const { value, label } = part !== null && typeof part === "object" ? part : { value: part, label: undefined };
    if (value === null || value === undefined || value === "") continue;
    const n = Number(value);
    if (!Number.isFinite(n)) throw new TypeError(`rollThrow: a part that is no finite number (${String(value)})`);
    written += labelledTerm(n, label);
  }
  await throwsSet.load();
  const roll = await new globalThis.Roll(written, data).evaluate();
  return { roll, natural: naturalOf(roll), total: roll.total };
}

/**
 * Whether a natural result fails the throw whatever the modifiers and the
 * target: true or false, or null where the failing edge is not imported or
 * `natural` is no whole number.
 * @param {unknown} natural
 * @returns {boolean | null}
 */
export function isAutoFail(natural) {
  const n = wholeNatural(natural);
  const { failMax } = throwFigures();
  return n == null || failMax == null ? null : n <= failMax;
}

/**
 * Whether a natural result succeeds the throw whatever the modifiers and the
 * target. The page grants it to a thrower proficient in the task only, so the
 * answer takes `proficient`: false is never an automatic success, and a thrower
 * whose proficiency is not stated (anything but a boolean) is null, never
 * assumed. Null as well where the succeeding edge is not imported (or does not
 * apply, the twenties exploding: `throwFigures`) or `natural` is no whole number.
 *
 * @param {unknown} natural
 * @param {{proficient?: boolean | undefined}} [who]
 * @returns {boolean | null}
 */
export function isAutoSucceed(natural, { proficient } = {}) {
  const n = wholeNatural(natural);
  const { succeedMin } = throwFigures();
  if (n == null || succeedMin == null || typeof proficient !== "boolean") return null;
  return proficient && n >= succeedMin;
}

/**
 * The general rule's verdict on a natural result: true where the succeeding edge
 * passes it, false where the failing edge fails it, null where the total decides
 * (nothing imported, an unstated proficiency, or a natural between the edges).
 * A caller writes `autoVerdict(natural, {proficient}) ?? total >= target`.
 *
 * @param {unknown} natural
 * @param {{proficient?: boolean | undefined}} [who]
 * @returns {boolean|null}
 */
export function autoVerdict(natural, { proficient } = {}) {
  if (isAutoSucceed(natural, { proficient }) === true) return true;
  if (isAutoFail(natural) === true) return false;
  return null;
}

/**
 * Whether the natural die, and not the total against the target, gave a throw
 * its verdict: true only where the throw's verdict (`success`, a boolean) is the
 * opposite of what `total >= target` alone would give, that is a success under
 * the target (the succeeding edge) or a failure at or over it (the failing
 * edge). False where the two agree, and false where any figure is missing or not
 * a finite number (nothing imported means the total decided anyway).
 *
 * @param {{natural?: number|null, total?: number, target?: number, success?: boolean}} [throwRead]
 * @returns {boolean}
 */
export function naturalDecided({ natural, total, target, success } = {}) {
  if (typeof success !== "boolean" || natural == null || !Number.isFinite(natural)) return false;
  if (typeof total !== "number" || typeof target !== "number" || !Number.isFinite(total) || !Number.isFinite(target)) return false;
  return success !== (total >= target);
}

/**
 * The one muted card line that names the natural die where it, and not the
 * total, decided the throw (`naturalDecided`), worded identically on every
 * card; null where it did not or no localizer is up.
 *
 * @param {{natural?: number|null, total?: number, target?: number, success?: boolean}} [throwRead]
 * @returns {string|null}
 */
export function naturalDecidedLine(throwRead = {}) {
  const i18n = typeof game === "undefined" ? undefined : game.i18n;
  if (!i18n || !naturalDecided(throwRead)) return null;
  return i18n.format("ACKS-LIB.throw.naturalDecided", { natural: String(throwRead.natural) });
}

/**
 * The natural die of a roll whose first die is a single d20, else null: a throw
 * whose formula is its own (2d6, 1d6) is not read by the d20 general rule.
 *
 * @param {{dice?: Array<{number?: number | undefined, faces?: number | undefined, results?: Array<{result?: number}>}>}|null} roll
 * @returns {number|null}
 */
export function d20Natural(roll) {
  const die = roll?.dice?.[0];
  return die?.number === 1 && die.faces === D20_FACES ? naturalOf(roll) : null;
}

/**
 * Whether the system rolls its attack die with the twenties exploding (its
 * `exploding20s` world setting); false where the setting cannot be read.
 * @returns {boolean}
 */
export function explodesTwenties() {
  try {
    const settings = /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings);
    return Boolean(settings.get("acks", "exploding20s"));
  } catch {
    return false;
  }
}

/**
 * The die of a d20 throw rolled high against a target: exploding while the
 * system's switch is on, else a plain d20. It is the die the system rolls an
 * attack on, and the module rolls every such throw on it.
 */
export function attackDie() {
  return explodesTwenties() ? "1d20x" : "1d20";
}

/**
 * A throw's formula with its leading single d20 made the exploding die while
 * the twenties explode; any other formula (a different die, a count of dice, a
 * die that already carries modifiers) and every formula while the switch is off
 * come back as given.
 * @template T
 * @param {T} formula
 * @returns {T | string}
 */
export function explodedD20(formula) {
  if (typeof formula !== "string" || !explodesTwenties()) return formula;
  return formula.replace(/^(?<die>\s*1d20)\b/iu, "$<die>x");
}

/**
 * Whether an attack-shaped throw hits, mirroring the system's attack resolution:
 * the die's lowest face misses, its highest face hits unless the twenties
 * explode, and any other natural lets the total decide. These are the system's
 * own faces, not the imported general rule's edges. A natural that is no whole
 * face lets the total decide.
 *
 * @param {{natural: number|null, total: number, target: number, exploding?: boolean}} read
 *   `exploding` defaults to the system's setting (`explodesTwenties`)
 * @returns {boolean}
 */
export function attackHits({ natural, total, target, exploding = explodesTwenties() }) {
  if (natural === 1) return false;
  if (natural === D20_FACES && !exploding) return true;
  return total >= target;
}

/**
 * The lowest natural result that can succeed, one past the failing edge, or
 * null where the edge is not imported.
 */
export function dieFloor() {
  const { failMax } = throwFigures();
  return failMax == null ? null : failMax + 1;
}
