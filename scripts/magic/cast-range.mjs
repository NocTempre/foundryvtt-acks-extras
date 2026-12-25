/**
 * How far a spell reaches and which targeted tokens are beyond it. A spell's
 * range is a shape and a figure (`RANGE_SHAPES`, `range {shape, value, unit}`);
 * `rangeFeet` turns the ones that name a distance into feet at the caster
 * level, and `rangeVerdicts` sets each target's measured gap against it. A
 * shape that names no distance (self, touch, unlimited, special) or a figure
 * the import left blank says nothing, so nothing is judged.
 *
 * The figure is the page's, passed in by the cast from the world; this file
 * holds the procedure only. Pure and Foundry-free: the gaps are measured by
 * the caller (`lib/distance-units.mjs` `tokenGapFeet`).
 */
import { feetPerUnit } from "../lib/distance-units.mjs";
import { resolveLevelValue } from "../lib/vocab.mjs";

/** The range shapes that read the figure as one distance. */
const FLAT = Object.freeze(["distance", "touchOrDistance"]);

/** The target models a range is measured to directly, creature to creature. An `area` is measured with its reach; every other model is left unjudged. */
const DIRECT = Object.freeze(["creature", "recipient", "hdPool", "object"]);

/** A finite figure above zero, else null (a blank reads as zero to `Number`, so it is told first). */
const positive = (value) => {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * A spell's range in feet at a caster level, with the parts it is made of.
 * `distance` and `touchOrDistance` read the figure; `distancePerLevel` reads it
 * times the caster level, and says nothing until a level is known. Every other
 * shape, a blank figure, and a figure that is not above zero give null.
 *
 * @param {{shape?: string, value?: number|null, unit?: string}|null} range  the spell's `range`
 * @param {number|null} level  the resolved caster level
 * @returns {{value: number, parts: Array<{key: "figure"|"perLevel"|"level", value: number}>}|null}  every figure in feet
 */
export function rangeFeet(range, level) {
  const figure = positive(range?.value);
  if (figure === null) return null;
  const feet = figure * feetPerUnit(range?.unit || "feet");
  if (FLAT.includes(range?.shape)) return { value: feet, parts: [{ key: "figure", value: feet }] };
  if (range?.shape === "distancePerLevel") {
    const at = positive(level);
    return at === null ? null : { value: feet * at, parts: [{ key: "perLevel", value: feet }, { key: "level", value: at }] };
  }
  return null;
}

/** Does a figure carry anything? A number, or a LevelValue other than a flat one with nothing in it (the schema's blank). */
const authored = (value) => {
  if (value == null) return false;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object") return false;
  const kind = value.kind ?? (value.flat != null ? "flat" : "");
  return kind === "flat" || kind === "" ? value.flat != null : true;
};

/** A figure at a caster level, as `modifierFigure` reads one: a number as it is, a flat LevelValue by its figure, any other shape only where a level is known. */
function figureAt(value, level) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!authored(value)) return null;
  if ((value.kind ?? "flat") === "flat") return Number.isFinite(Number(value.flat)) ? Number(value.flat) : null;
  const at = Number(level);
  if (!Number.isFinite(at) || at < 1) return null;
  const resolved = resolveLevelValue(value, at);
  return Number.isFinite(resolved) ? resolved : null;
}

/**
 * The pool of Hit Dice a spell affects at a caster level, against the Hit Dice its
 * targets hold. A creature whose Hit Dice are not read counts for none.
 * @param {{hdPool?: unknown}|null} target  the spell's `target` figures
 * @param {number|null} level
 * @param {Array<number|null>} held  each target's Hit Dice
 * @returns {{max: number|null, total: number}|null}  null where the spell states no pool
 */
export function poolOf(target, level, held) {
  if (target?.hdPool == null) return null;
  return { max: positive(figureAt(target.hdPool, level)), total: held.reduce((/** @type {number} */ sum, hd) => sum + (hd ?? 0), 0) };
}

/**
 * The number of targets a spell takes at a caster level, with the parts it is
 * made of: its number plus the step's figure once for each completed step of
 * caster levels (`countStep`: `per` for each `every` levels, rounded down). A
 * blank number gives null. A step with no positive `every` or no positive `per`
 * (blank, zero, or below the first rung of a ladder on the invocation level), or no completed step,
 * adds nothing and names no part, so the number stands alone. A step that applies but whose caster
 * level is unknown gives null, and so does a figure keyed on the invocation
 * level (`reads`) while none is set. The target is read after `flattenAt`: the
 * invocation scale is already a number, or null.
 *
 * @param {{count?: *, countStep?: {per?: *, every?: number|null}}|null} target  the spell's `target` figures
 * @param {number|null} level  the resolved caster level
 * @param {{reads?: boolean, invocation?: number|null}} [scale]  `reads`: the count or the step is keyed on the invocation level, `invocation`: the level it is read at
 * @returns {{value: number|null, parts: Array<{key: "figure"|"per"|"every"|"level"|"invocation", value: number}>}}
 */
export function targetCount(target, level, { reads = false, invocation = null } = {}) {
  const none = { value: null, parts: [] };
  if (reads && !Number.isFinite(invocation)) return none;
  const figure = figureAt(target?.count, level);
  if (figure === null) return none;
  const parts = [{ key: "figure", value: figure }];
  const every = positive(target?.countStep?.every);
  let value = figure;
  let stepped = false;
  if (authored(target?.countStep?.per) && every !== null) {
    const at = positive(level);
    if (at === null) return none;
    const per = positive(figureAt(target.countStep.per, at));
    const steps = Math.floor(at / every);
    if (per !== null && steps > 0) {
      value = figure + per * steps;
      stepped = true;
      parts.push({ key: "per", value: per }, { key: "every", value: every }, { key: "level", value: at });
    }
  }
  if (!stepped && authored(target?.count) && (target.count.kind ?? "flat") !== "flat") {
    parts.push({ key: "level", value: Number(level) });
  }
  if (reads) parts.push({ key: "invocation", value: invocation });
  return { value, parts };
}

/**
 * How far the spell reaches in feet where its target figures set a distance of
 * their own (`target.range`, in feet, which may follow the caster level or the
 * invocation level), with the parts it is made of. Where none is authored the
 * spell's own range stands (`rangeFeet`); where one is authored and cannot be
 * read (no level, a blank rung, an unset invocation level) the answer is null,
 * and never the spell's range in its place.
 *
 * @param {{range?: object|null, target?: {range?: *}|null, reads?: boolean}} figures  the spell's figures after `flattenAt`; `reads`: `target.range` is keyed on the invocation level
 * @param {number|null} level  the resolved caster level
 * @param {number|null} [invocation]  the invocation level the figure is read at
 * @returns {{value: number, parts: Array<{key: string, value: number}>}|null}
 */
export function targetRangeFeet({ range = null, target = null, reads = false } = {}, level, invocation = null) {
  if (!reads && !authored(target?.range)) return rangeFeet(range, level);
  if (reads && !Number.isFinite(invocation)) return null;
  const feet = positive(figureAt(target?.range, level));
  if (feet === null) return null;
  return { value: feet, parts: [{ key: "target", value: feet }, ...(reads ? [{ key: "invocation", value: invocation }] : [])] };
}

/** How far past the area's own origin a creature in the area can stand: its radius, else its length; null where the import gave neither. */
const reachOf = (extent) => positive(extent?.radius) ?? positive(extent?.length);

/**
 * The targeted tokens beyond a spell's range. A creature must stand within the
 * range; a token in an area spell may stand as far again as the area's reach,
 * so an area target is judged against the range plus that reach. A target whose
 * gap is unmeasured (no caster token, another scene) is never judged, and an
 * area whose extent is blank judges none; both say so through `unmeasured`.
 *
 * @param {object} from
 * @param {Array<{key: string, name: string}>} from.targets  the targeted tokens
 * @param {Record<string, number|null>} from.gaps  the centre-to-centre gap in feet by target key
 * @param {{value: number, parts: object[]}|null} from.rangeFeet  `rangeFeet`'s answer
 * @param {object|null} [from.extent]  `areaExtent`'s answer, for an area
 * @param {string} [from.model]  the spell's `TARGET_MODELS` key
 * @returns {{limit: number|null, parts: object[], out: Array<{key: string, name: string, gap: number}>, unmeasured: boolean}}
 */
export function rangeVerdicts({ targets = [], gaps = {}, rangeFeet: range = null, extent = null, model = "" } = {}) {
  const none = { limit: null, parts: [], out: [], unmeasured: false };
  if (!range || !Number.isFinite(range.value) || !targets.length) return none;
  const area = model === "area";
  if (!area && !DIRECT.includes(model)) return none;
  const reach = area ? reachOf(extent) : 0;
  if (reach === null) return { ...none, limit: range.value, parts: range.parts, unmeasured: true };
  const limit = range.value + reach;
  const parts = reach ? [...range.parts, { key: "reach", value: reach }] : range.parts;
  const out = [];
  let unmeasured = false;
  for (const { key, name } of targets) {
    const gap = gaps?.[key];
    if (!Number.isFinite(gap)) unmeasured = true;
    else if (gap > limit + 1e-6) out.push({ key, name, gap });
  }
  return { limit, parts, out, unmeasured };
}
