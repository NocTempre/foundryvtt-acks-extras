// @ts-check
/**
 * The Foundry-FREE half of the `acks-extras.template` generator: choice rolling
 * and patch resolution, split out so they import under Node and are unit-tested
 * offline (the same split as group-logic.mjs vs group.mjs).
 *
 * A template is the book's own shape for creatures it refuses to stat once
 * (characteristics by rank, age or tier) and for modifier creatures that
 * rewrite a dropped base actor. The actor's system data holds AXES, each option
 * carrying engine-ready PATCHES that were materialized from the reader's own
 * book at import time. This module never interprets book content — it only
 * selects options and merges what the importer already built:
 *
 *   choices  = chooseAxes(system, { pinned, baseValues, rng })
 *   resolved = resolveActor(system, choices.choices, { baseName })
 *
 * Per-axis precedence: PINNED (the Judge picked it) > DERIVED (read off a
 * dropped base actor) > DEFAULT (the option the axis names for an unpinned
 * generation) > ROLLED (the axis die over the printed bands, else uniform).
 * Only options available beside the choices already made are derived, defaulted
 * or rolled (`optionStands`); a pin stands whether or not the option is. A pin
 * of `ROLL_PIN` asks the axis to roll, passing over derive and default.
 *
 * An axis may take its bands per variant from a registry table (`bandsFrom`,
 * see `axisIsBanded`). The Foundry-free logic never reads the registry: it is
 * handed `bandOf(axis, option, choices) → {min, max} | null`, which
 * template-bands.mjs builds from the world's tables.
 */

import { bandDie, bracketRow } from "./tables.mjs";
import { setPath } from "./dotted-path.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {Record<string, unknown>} Patch  an importer-built patch or the object it merges into */

/**
 * One selectable option of an axis, as the template's `system` stores it.
 * @typedef {object} TemplateOption
 * @property {string} key
 * @property {string} [label]
 * @property {string | null} [nameLabel]
 * @property {number | null} [rollMin]
 * @property {number | null} [rollMax]
 * @property {number | null} [menuBudget]
 * @property {string} [art]
 * @property {string} [tint]
 * @property {Patch} [merge]
 * @property {Patch[]} [items]
 * @property {string} [html]
 * @property {Patch} [flags]
 * @property {Patch} [token]
 * @property {Patch[]} [gives] located figures a listener fits to the creature
 * @property {string[]} [innate] menu rows the option has without spending the budget, by label
 */

/**
 * One axis of a template, as the template's `system` stores it.
 * @typedef {object} TemplateAxis
 * @property {string} key
 * @property {string} [label]
 * @property {string} [roll]
 * @property {boolean} [multi]
 * @property {{from?: string, max?: number | null}} [derive]
 * @property {string} [default]
 * @property {{doc?: string, table?: string, by?: string}} [bandsFrom]
 * @property {TemplateOption[]} [options]
 */

/**
 * One cell of a template: the patch for one combination of chosen options.
 * @typedef {object} TemplateCell
 * @property {string[]} [by]
 * @property {string} [key]
 * @property {Patch} [merge]
 * @property {Patch[]} [items]
 * @property {Patch} [flags]
 * @property {boolean} [rollHp]
 * @property {string[]} [dropItemTypes]
 * @property {Patch} [token]
 */

/**
 * One row of a template's special-ability menu.
 * @typedef {object} MenuRow
 * @property {number | null} [min]
 * @property {number | null} [max]
 * @property {string} [label]
 * @property {string} [html]
 * @property {number | null} [cost]
 * @property {SubRoll} [sub]
 * @property {Patch[]} [gives] as an option's
 */

/**
 * The GENERATION sub-roll a menu row's own prose enumerates.
 * @typedef {object} SubRoll
 * @property {string} [die]
 * @property {boolean} [twice]
 * @property {{min?: number | null, max?: number | null, text?: string}[]} [outcomes]
 */

/**
 * A template's or family's `system` as these functions read it.
 * @typedef {object} TemplateSystem
 * @property {TemplateAxis[]} [axes]
 * @property {TemplateCell[]} [cells]
 * @property {{merge?: Patch, flags?: Patch}} [base]
 * @property {{nameFormat?: string}} [output]
 * @property {{die?: string, rows?: MenuRow[]}} [menu]
 */

/** @typedef {Record<string, string | string[]>} Choices  the option key chosen on each axis, the keys on a multi axis */
/** @typedef {{min: number, max: number}} Band */
/**
 * One line of `chooseAxes`' log: `option` is absent where the axis stayed unchosen.
 * @typedef {object} LogEntry
 * @property {string} axis
 * @property {string} [option]
 * @property {string} source
 * @property {boolean | string[]} [unavailable]
 * @property {number} [roll]
 * @property {string} [die]
 */
/** @typedef {() => number} Rng */
/** @typedef {{bandOf?: BandOf | null | undefined, carryOf?: CarryOf | null | undefined}} Resolvers  the registry's band and carry resolvers */
/** @typedef {(axis: TemplateAxis, option: TemplateOption, choices: Choices) => Band | null} BandOf */
/** @typedef {(axis: TemplateAxis, option: TemplateOption, choices: Choices) => boolean | null} CarryOf */

/**
 * Mulberry32 — a tiny seedable PRNG so tests are deterministic.
 * @param {number} seed
 * @returns {Rng}
 */

export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D_2B_79_F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * `text`, or `fallback` where `text` is missing or empty (`??` would keep the empty string).
 * @param {string | null | undefined} text
 * @param {string} fallback
 * @returns {string}
 */
const orText = (text, fallback) => (text == null || text === "" ? fallback : text);

/** A "NdM" die string: the count (optional) and the faces. */
const DIE_PATTERN = /^(?<count>\d*)d(?<faces>\d+)$/iu;

/**
 * Roll a "NdM" die string. Unparseable → null (caller falls back to uniform).
 * @param {string | null | undefined} die
 * @param {Rng} [rng]
 * @returns {number | null}
 */
export function rollDie(die, rng = Math.random) {
  const m = DIE_PATTERN.exec((die ?? "").trim());
  if (!m) return null;
  const [, countText, facesText] = m;
  const count = Math.max(1, countText ? parseInt(countText, 10) : 1);
  const faces = parseInt(facesText ?? "", 10);
  if (!faces) return null;
  let sum = 0;
  for (let i = 0; i < count; i++) sum += 1 + Math.floor(rng() * faces);
  return sum;
}

/**
 * Roll a die with an optional flat modifier ("1d4+1", "2d4", "3"). A bare
 * whole number is itself. Unparseable → null.
 * @param {string | number | null | undefined} expr
 * @param {Rng} [rng]
 * @returns {number | null}
 */
export function rollDice(expr, rng = Math.random) {
  const s = String(expr ?? "").replaceAll(/\s+/gu, "");
  if (/^\d+$/u.test(s)) return parseInt(s, 10);
  const m = /^(?<die>\d*d\d+)(?<modifier>[+-]\d+)?$/iu.exec(s);
  if (!m) return null;
  const v = rollDie(m[1], rng);
  return v == null ? null : v + (m[2] ? parseInt(m[2], 10) : 0);
}

/**
 * The faces of a "NdM" string ("1d100" → 100); null when unparseable.
 * @param {string | null | undefined} die
 * @returns {number | null}
 */
const facesOf = (die) => {
  const faces = DIE_PATTERN.exec((die ?? "").trim())?.[2];
  return faces === undefined ? null : parseInt(faces, 10);
};

/**
 * Does a printed band {rollMin, rollMax} contain v? Open ends are open.
 * @param {TemplateOption} opt
 * @param {number} v
 * @param {number | null} faces
 * @returns {boolean}
 */
const inBand = (opt, v, faces) => {
  const min = opt.rollMin ?? 1;
  const max = opt.rollMax ?? faces ?? Infinity;
  return v >= min && v <= max;
};

/**
 * Pick one option of one axis: the axis die over the options' bands when both
 * exist, else uniform. Returns
 * `{option, roll}` (roll null for uniform picks). Empty axes return null.
 * @param {TemplateAxis | null | undefined} axis
 * @param {Rng} [rng]
 * @returns {{option: TemplateOption | undefined, roll: number | null} | null}
 */
export function rollOption(axis, rng = Math.random) {
  const options = axis?.options ?? [];
  if (!axis || !options.length) return null;
  const banded = options.some((o) => o.rollMin != null || o.rollMax != null);
  if (axis.roll && banded) {
    const v = rollDie(axis.roll, rng);
    if (v != null) {
      const hit = options.find((o) => inBand(o, v, facesOf(axis.roll)));
      if (hit) return { option: hit, roll: v };
      // A rolled value outside every band (misauthored gap): fall through.
    }
  }
  return { option: options[Math.floor(rng() * options.length)], roll: null };
}

/**
 * The pin value that asks an axis to ROLL even though it names a default
 * (`pinned[axis.key] === ROLL_PIN`). A string no option key can be, so a pin
 * survives a select value and a stored record. It outranks derive as any pin
 * does: the axis rolls by its own rules (bands when it carries them, else
 * uniform; `rollBandedOption` under `bandsFrom`).
 */
export const ROLL_PIN = "$roll";

/**
 * Does this axis take its roll bands per variant from a registry table
 * (`axis.bandsFrom = {doc, table, by}`)? Any of the three strings filled in
 * says yes, so a half-written spec fails closed, to the default alone, and never
 * to an invented uniform roll. The schema fills every axis with blank strings,
 * and all-blank is "not banded". Written once so no caller tests the object's
 * truthiness.
 * @param {TemplateAxis | null | undefined} axis
 * @returns {boolean}
 */
export function axisIsBanded(axis) {
  const from = axis?.bandsFrom;
  return Boolean(from && ((from.doc ?? "").trim() || (from.table ?? "").trim() || (from.by ?? "").trim()));
}

/** The key the importer gives the Role axis (`roleAxis` in importer/leader-roles.mjs). */
const ROLE_AXIS_KEY = "role";

/**
 * Does the template sheet offer a Roll beside this axis's default? A single-pick
 * axis that names a default offers it where a table banded the options, or where
 * it is the Role axis, which has no table and rolls an even pick among the roles
 * that stand for the chosen variant, the default included.
 * @param {TemplateAxis | null | undefined} axis
 * @returns {boolean}
 */
export function axisOffersRoll(axis) {
  return !axis?.multi && Boolean(axis?.default) && (axisIsBanded(axis) || axis?.key === ROLE_AXIS_KEY);
}

/**
 * A band as a resolver may hand it back: whole numbers, `min <= max`.
 * @param {{min?: unknown, max?: unknown} | null | undefined} band
 * @returns {band is Band}
 */
const validBand = (band) =>
  band != null && typeof band.min === "number" && Number.isInteger(band.min) && typeof band.max === "number" && Number.isInteger(band.max) && band.min <= band.max;

/**
 * Roll one axis whose options take per-variant bands (`bandsFrom`): a die over
 * the resolved bands of `options` (the available ones). The die is the axis's
 * own `roll` when it names one, else the one the variant's column of bands
 * implies (`bandDie`: as many faces as the highest band edge across every option
 * of the axis). Returns `{option, roll, die}` for a hit; `{option: null, roll,
 * die}` for a gap, which is a roll outside every band, or no die to throw
 * (`roll` and `die` null when no band and no die give one). Never the uniform
 * fallback, which would invent a distribution the page does not print. The
 * caller applies the axis's default to a gap.
 * @param {TemplateAxis} axis
 * @param {TemplateOption[] | null | undefined} options
 * @param {Choices} choices
 * @param {BandOf | null | undefined} bandOf
 * @param {Rng} [rng]
 * @returns {{option: TemplateOption | null, roll: number | null, die: string | null}}
 */
export function rollBandedOption(axis, options, choices, bandOf, rng = Math.random) {
  const named = (axis.roll ?? "").trim();
  const bands = (axis.options ?? []).map((o) => bandOf?.(axis, o, choices)).filter(validBand);
  const die = named === "" ? bandDie(bands) : named;
  const roll = rollDie(die, rng);
  if (roll == null) return { option: null, roll: null, die: die === "" ? null : die };
  const option = (options ?? []).find((o) => {
    const band = bandOf?.(axis, o, choices);
    return validBand(band) && roll >= band.min && roll <= band.max;
  });
  return { option: option ?? null, roll, die };
}

/**
 * Derive an axis choice from a dropped base actor's values. The axis says
 * which base value it reads (`derive.from`, e.g. "hd") and its cap; options
 * with numeric keys are matched to the clamped value, taking the closest
 * option that does not exceed it.
 * @param {TemplateAxis | null | undefined} axis
 * @param {Record<string, unknown> | null | undefined} baseValues
 * @returns {TemplateOption | null}
 */
export function deriveOption(axis, baseValues) {
  const from = axis?.derive?.from;
  if (!axis || !from) return null;
  const raw = baseValues?.[from];
  if (raw == null || Number.isNaN(Number(raw))) return null;
  const max = axis.derive?.max ?? Infinity;
  const value = Math.min(Number(raw), max);
  const numeric = (axis.options ?? [])
    .map((o) => ({ o, n: Number(o.key) }))
    .filter((x) => !Number.isNaN(x.n))
    .sort((a, b) => a.n - b.n);
  const [first] = numeric;
  if (!first) return null;
  let best = first.o;
  for (const { o, n } of numeric) if (n <= value) best = o;
  return best;
}

/**
 * Does an option carry a patch of its own (merge, items or flags)?
 * @param {TemplateOption} o
 * @returns {boolean}
 */
const hasOwnPatch = (o) => Object.keys(o.merge ?? {}).length > 0 || (o.items ?? []).length > 0 || Object.keys(o.flags ?? {}).length > 0;

/**
 * Can this option be chosen beside the choices already made? An option that
 * carries no patch of its own, on an axis some cell refines, is only the key
 * of its cells, so it stands only where a cell matches it. An axis left
 * unchosen in `choices` matches any of its options. The axis's `default` is
 * always available, and so is every option of an axis no cell names.
 *
 * On a banded axis (`axisIsBanded`) an option stands only where `bandOf` (see
 * the header) holds a band for it beside `choices`, the default aside; with no
 * resolver, no table or no choice on the `by` axis yet, only the default stands.
 * The band gate comes first, so an option's own patch never defeats a blank
 * band; an option with a band then meets the cell rule above as any other.
 * @param {TemplateSystem | null | undefined} system
 * @param {TemplateAxis} axis
 * @param {TemplateOption | null | undefined} option
 * @param {Choices} [choices]
 * @param {BandOf | null} [bandOf]
 * @returns {boolean}
 */
export function optionAvailable(system, axis, option, choices = {}, bandOf = null) {
  if (!option) return false;
  if (axis.default && option.key === axis.default) return true;
  if (axisIsBanded(axis) && !validBand(bandOf?.(axis, option, choices))) return false;
  if (hasOwnPatch(option)) return true;
  const cells = (system?.cells ?? []).filter((c) => (c.by ?? []).includes(axis.key));
  if (!cells.length) return true;
  return cells.some((cell) => {
    const parts = (cell.key ?? "").split("|");
    return (cell.by ?? []).every((axisKey, i) => {
      if (axisKey === axis.key) return parts[i] === option.key;
      const chosen = choices[axisKey];
      return chosen == null || chosen === "" || parts[i] === chosen;
    });
  });
}

/**
 * Does an axis offer a choice beside the choices already made? Not when at
 * most one of its options is available there (`optionAvailable`), so the sheet
 * leaves the axis out. A multi axis and an axis that derives from a base
 * always offer one.
 * @param {TemplateSystem | null | undefined} system
 * @param {TemplateAxis | null | undefined} axis
 * @param {Choices} [choices]
 * @param {BandOf | null} [bandOf]
 * @returns {boolean}
 */
export function axisOffersChoice(system, axis, choices = {}, bandOf = null) {
  if (!axis || axis.multi || axis.derive?.from) return true;
  return (axis.options ?? []).filter((o) => optionAvailable(system, axis, o, choices, bandOf)).length > 1;
}

/**
 * Does an option stand beside the choices already made, for the sheet, the
 * variant prompt and `chooseAxes` alike? A single axis stands by
 * `optionAvailable`; a multi axis skips the cell rule and is gated by its bands
 * alone (its default aside). Either way a `carryOf` that answers `false` for
 * the option (see `carryOf` in `chooseAxes`) takes it out. An option that does
 * not stand is MARKED to a Judge and never rolled; it is not refused.
 * @param {TemplateSystem | null | undefined} system
 * @param {TemplateAxis} axis
 * @param {TemplateOption | null | undefined} option
 * @param {Choices} [choices]
 * @param {Resolvers} [resolvers]
 * @returns {boolean}
 */
export function optionStands(system, axis, option, choices = {}, { bandOf = null, carryOf = null } = {}) {
  if (!option) return false;
  const gated = axis.multi
    ? !axisIsBanded(axis) || (Boolean(axis.default) && option.key === axis.default) || validBand(bandOf?.(axis, option, choices))
    : optionAvailable(system, axis, option, choices, bandOf);
  return gated && carryOf?.(axis, option, choices) !== false;
}

/**
 * The options of one axis as a pin control lists them, each `{key, label,
 * unavailable}`: an option that does not stand beside `choices` (`optionStands`)
 * keeps its place, takes the label `mark(label)` gives and is flagged. The
 * sheet and the variant prompt build their options here, so the words cannot
 * drift apart. `mark` takes the option's own label and returns the listed one.
 * Each row also carries `tip`: `cite` (the template's page reference, see
 * `templateCite`) on an unavailable row and "" on any other, so a pin control
 * that can host a tooltip says where the missing figures print.
 * @param {TemplateSystem | null | undefined} system
 * @param {TemplateAxis | null | undefined} axis
 * @param {Choices} [choices]
 * @param {Resolvers & {mark?: (label: string) => string, cite?: string}} [listing]
 * @returns {{key: string, label: string, unavailable: boolean, tip: string}[]}
 */
export function pinOptionRows(system, axis, choices = {}, { bandOf = null, carryOf = null, mark = (label) => label, cite = "" } = {}) {
  if (!axis) return [];
  return (axis.options ?? []).map((o) => {
    const unavailable = !optionStands(system, axis, o, choices, { bandOf, carryOf });
    const label = orText(o.label, o.key);
    return { key: o.key, label: unavailable ? mark(label) : label, unavailable, tip: unavailable ? cite : "" };
  });
}

/**
 * The page reference a template actor's import recorded, from its
 * `flags["acks-extras"].cookbook` value: the trimmed `cite`, or "" when the
 * template was built by hand or the value is not text. Shown as a tooltip and
 * never composed into a sentence.
 * @param {unknown} cookbook
 * @returns {string}
 */
export function templateCite(cookbook) {
  const cite = isRecord(cookbook) ? cookbook["cite"] : null;
  return typeof cite === "string" ? cite.trim() : "";
}

/**
 * Choose every axis: pinned > derived > default > rolled, among the options
 * available beside the choices already made (`optionStands`). Returns
 * `{choices: {axisKey: optionKey}, log: [{axis, option, source, roll?, unavailable?}]}`.
 * A pin is the Judge's call and stands whether or not the variant's tables give
 * the option: it is logged `source: "pinned"` with `unavailable` set (true for a
 * single axis, the keys for a multi axis) where the option does not stand, and
 * resolves to what the option's own patch and the matching cells write, which
 * may be nothing beyond its name. An unknown pinned key falls through to
 * derive/roll. Only a pin ever lands on an option that does not stand; derive,
 * default and roll choose among those that do. An axis's `default` stands in
 * for a roll, so an axis that names one never rolls, unless its pin is
 * `ROLL_PIN`. An axis key in `noRoll` never reaches the roll: where no pin,
 * derive or default settles it, it stays unchosen and logs `source: "none"`
 * (no `option` key). `ROLL_PIN` still rolls it.
 *
 * `bandOf` resolves per-variant bands for banded axes (header, `axisIsBanded`);
 * the axes an axis's `bandsFrom.by` names must come before it in axis order. A
 * banded axis rolls its die over those bands only: a roll outside every band
 * takes the default and logs `source: "gap"`, and with no default leaves the
 * axis unchosen and logs the gap (no `option` key). A multi axis never rolls
 * and takes only its availability from the bands. Without `bandOf` a banded axis
 * offers its default alone. `carryOf(axis, option, choices)` answers `false` for
 * an option the variant's tables say the choices cannot carry, and `true` or
 * null otherwise; it marks and never removes a pin.
 * @param {TemplateSystem | null | undefined} system
 * @param {{pinned?: Record<string, string | string[] | null | undefined>, baseValues?: Record<string, unknown>, rng?: Rng, bandOf?: BandOf | null, carryOf?: CarryOf | null, noRoll?: string[]}} [options]
 * @returns {{choices: Choices, log: LogEntry[]}}
 */
export function chooseAxes(system, { pinned = {}, baseValues = {}, rng = Math.random, bandOf = null, carryOf = null, noRoll = [] } = {}) {
  /** @type {Choices} */
  const choices = {};
  /** @type {LogEntry[]} */
  const log = [];
  for (const axis of system?.axes ?? []) {
    const options = (axis.options ?? []).filter((o) => optionStands(system, axis, o, choices, { bandOf, carryOf }));
    // Multi-select axes are OPT-IN add-ons: apply exactly what was pinned
    // (a known key, standing or not), never roll a default.
    if (axis.multi) {
      const keys = keysOf(pinned[axis.key]).filter((k) => (axis.options ?? []).some((o) => o.key === k));
      if (keys.length) {
        choices[axis.key] = keys;
        const marked = keys.filter((k) => options.every((o) => !(o.key === k)));
        log.push({ axis: axis.key, option: keys.join("+"), source: "pinned", ...(marked.length ? { unavailable: marked } : {}) });
      }
      continue;
    }
    const entry = chooseSingleAxis(axis, options, pinned[axis.key], choices, { baseValues, rng, bandOf, noRoll });
    if (!entry) continue;
    log.push(entry);
    if (entry.option !== undefined) choices[axis.key] = entry.option;
  }
  return { choices, log };
}

/**
 * The option keys a pin names: a multi axis's array, a single key as a one-key
 * list, nothing as an empty one.
 * @param {string | string[] | null | undefined} pin
 * @returns {string[]}
 */
function keysOf(pin) {
  if (Array.isArray(pin)) return pin;
  return pin == null ? [] : [pin];
}

/**
 * One log entry of `chooseAxes`: the axis, the option when one was chosen, how
 * it was chosen, and the roll and die where they were thrown.
 * @param {string} axis
 * @param {TemplateOption | null} option
 * @param {string} source
 * @param {{roll?: number | null, die?: string | null, unavailable?: boolean}} [extra]
 * @returns {LogEntry}
 */
function entryOf(axis, option, source, { roll = null, die = null, unavailable = false } = {}) {
  return {
    axis,
    ...(option ? { option: option.key } : {}),
    source,
    ...(unavailable ? { unavailable } : {}),
    ...(roll != null ? { roll } : {}),
    ...(die ? { die } : {}),
  };
}

/**
 * The option an unrolled axis settles on: derived off the base actor's values,
 * else the axis's default, among the options that stand.
 * @param {TemplateAxis} axis
 * @param {TemplateOption[]} options
 * @param {Record<string, unknown>} baseValues
 * @returns {{option: TemplateOption, source: string} | null}
 */
function settledOption(axis, options, baseValues) {
  const derived = deriveOption({ ...axis, options }, baseValues);
  if (derived) return { option: derived, source: "derived" };
  const named = axis.default ? options.find((o) => o.key === axis.default) : undefined;
  return named ? { option: named, source: "default" } : null;
}

/**
 * Roll an axis over the options that stand: its printed bands where it takes
 * them per variant (a roll outside every band takes the default, else leaves
 * the axis unchosen and logs the gap), else the axis die or uniform.
 * @param {TemplateAxis} axis
 * @param {TemplateOption[]} options
 * @param {Choices} choices
 * @param {{rng: Rng, bandOf: BandOf | null}} dice
 * @returns {LogEntry | null}
 */
function rollAxis(axis, options, choices, { rng, bandOf }) {
  if (axisIsBanded(axis)) {
    const r = rollBandedOption(axis, options, choices, bandOf, rng);
    if (r.option) return entryOf(axis.key, r.option, "rolled", r);
    const fallback = axis.default ? (options.find((o) => o.key === axis.default) ?? null) : null;
    return entryOf(axis.key, fallback, "gap", r);
  }
  const r = rollOption({ ...axis, options }, rng);
  if (!r?.option) return null;
  return entryOf(axis.key, r.option, r.roll != null ? "rolled" : "uniform", r);
}

/**
 * Choose one single-pick axis: pinned > derived > default > rolled. A pin of an
 * unknown key falls through; `ROLL_PIN` skips derive and default; an axis key in
 * `noRoll` that nothing settles is logged `none`. Null where the axis has no
 * option that stands and no pin, or no roll gave an option.
 * @param {TemplateAxis} axis
 * @param {TemplateOption[]} options  the options that stand beside `choices`
 * @param {string | string[] | null | undefined} pin
 * @param {Choices} choices
 * @param {{baseValues: Record<string, unknown>, rng: Rng, bandOf: BandOf | null, noRoll: string[]}} ctx
 * @returns {LogEntry | null}
 */
function chooseSingleAxis(axis, options, pin, choices, { baseValues, rng, bandOf, noRoll }) {
  const mustRoll = pin === ROLL_PIN;
  const pinnedOption = pin != null && !mustRoll ? (axis.options ?? []).find((o) => o.key === pin) : undefined;
  if (pinnedOption) return entryOf(axis.key, pinnedOption, "pinned", { unavailable: !options.includes(pinnedOption) });
  if (!options.length) return null;
  if (!mustRoll) {
    const settled = settledOption(axis, options, baseValues);
    if (settled) return entryOf(axis.key, settled.option, settled.source);
    if (noRoll.includes(axis.key)) return { axis: axis.key, source: "none" };
  }
  return rollAxis(axis, options, choices, { rng, bandOf });
}

/**
 * Resolve a row's GENERATION sub-roll (a die the ability's prose rolls to pick
 * among outcomes it lists): roll the die (twice when flagged), pick the
 * enumerated outcome per roll. Returns `{die, twice, rolls, texts}` or null (no
 * sub, unmatched roll — graceful, the Judge reads the prose). Never recurses:
 * an outcome that itself calls for a further roll stays text.
 * @param {SubRoll | null | undefined} sub
 * @param {Rng} [rng]
 * @returns {{die: string, twice: boolean, rolls: number[], texts: string[]} | null}
 */
export function resolveSubRoll(sub, rng = Math.random) {
  const outcomes = Array.isArray(sub?.outcomes) ? sub.outcomes : [];
  if (!sub?.die || !outcomes.length) return null;
  /** @type {number[]} */
  const rolls = [];
  /** @type {string[]} */
  const texts = [];
  for (let i = 0; i < (sub.twice ? 2 : 1); i++) {
    const v = rollDie(sub.die, rng);
    if (v == null) return null;
    rolls.push(v);
    const hit = outcomes.find((o) => v >= (o.min ?? 1) && v <= (o.max ?? o.min ?? Infinity));
    if (hit?.text) texts.push(hit.text);
  }
  return texts.length ? { die: sub.die, twice: Boolean(sub.twice), rolls, texts } : null;
}

/**
 * The slots a menu row costs: one where it names none.
 * @param {MenuRow} r
 * @returns {number}
 */
const costOf = (r) => (r.cost == null || r.cost === 0 ? 1 : r.cost);

/**
 * Whether a row not yet chosen still fits what is left of the budget.
 * @param {MenuRow[]} rows
 * @param {MenuRow[]} chosen
 * @param {number} spent
 * @param {number} budget
 * @returns {boolean}
 */
const anyAffordable = (rows, chosen, spent, budget) => rows.some((r) => !chosen.includes(r) && spent + costOf(r) <= budget);

/** How many rolls `rollMenu` spends looking for rows that fit its budget. */
const MENU_ATTEMPTS = 60;

/**
 * Roll the special-ability MENU: its die over the rows' bands when the menu
 * carries one, else uniform, spending `budget` slots against each row's slot
 * cost (default 1, and a cost may be fractional). Distinct rows only. Returns `{picks, rolls}` — each pick is a COPY of its
 * row, carrying `subResult` when the row's own sub-roll resolved.
 * @param {TemplateSystem["menu"] | null | undefined} menu
 * @param {number} budget
 * @param {Rng} [rng]
 * @param {string[]} [innate] labels of the rows held already, which come first and cost nothing
 * @returns {{picks: (MenuRow & {subResult?: ReturnType<typeof resolveSubRoll>})[], rolls: (number | null)[]}}
 */
export function rollMenu(menu, budget, rng = Math.random, innate = []) {
  const rows = menu?.rows ?? [];
  /** @type {MenuRow[]} */
  const chosen = [];
  /** @type {(MenuRow & {subResult?: ReturnType<typeof resolveSubRoll>})[]} */
  const picks = [];
  /** @type {(number | null)[]} */
  const rolls = [];
  /** @param {MenuRow} row */
  const pick = (row) => {
    chosen.push(row);
    const subResult = resolveSubRoll(row.sub, rng);
    picks.push({ ...row, ...(subResult ? { subResult } : {}) });
  };
  for (const row of rows.filter(({ label }) => innate.includes(label ?? ""))) pick(row);
  if (!menu || !rows.length || !(budget > 0)) return { picks, rolls };
  let spent = 0;
  const banded = menu.die && rows.some((r) => r.min != null || r.max != null);
  for (let attempts = 0; attempts < MENU_ATTEMPTS && spent < budget; attempts++) {
    /** @type {MenuRow | null | undefined} */
    let row;
    if (banded) {
      const v = rollDie(menu.die, rng);
      rolls.push(v);
      row = v == null ? null : /** @type {MenuRow | null | undefined} */ (bracketRow(rows, v));
    } else {
      const unpicked = rows.filter((r) => !chosen.includes(r));
      if (!unpicked.length) break;
      row = unpicked[Math.floor(rng() * unpicked.length)];
    }
    if (!row || chosen.includes(row)) continue; // re-roll duplicates
    if (spent + costOf(row) > budget) continue;
    pick(row);
    spent += costOf(row);
    // Nothing affordable remains → stop instead of burning attempts.
    if (!anyAffordable(rows, chosen, spent, budget)) break;
  }
  return { picks, rolls };
}

/**
 * A RELATIVE leaf: `{"$add": -1}` adjusts the existing numeric value instead
 * of replacing it, for a modifier template applied to a base actor. A
 * non-numeric existing value takes the delta as its value.
 * @param {unknown} v
 * @returns {v is {$add: number}}
 */
const isRelative = (v) => isRecord(v) && Object.keys(v).length === 1 && typeof v["$add"] === "number";

/**
 * @param {unknown} existing
 * @param {{$add: number}} v
 * @returns {number}
 */
const applyRelative = (existing, v) => {
  const base = Number(existing);
  return (Number.isFinite(base) ? base : 0) + v.$add;
};

/**
 * Merge one importer-built patch into an accumulating system object. Dotted
 * keys ("details.morale") expand; plain objects merge recursively; scalars and
 * arrays REPLACE (later axes are more specific); `{"$add": n}` leaves adjust.
 * Pure — no foundry.utils.
 * @param {Patch} target
 * @param {Patch | null | undefined} patch
 * @returns {Patch} `target`
 */
export function mergePatch(target, patch) {
  for (const [k, v] of Object.entries(patch ?? {})) {
    const existing = target[k];
    if (k.includes(".")) {
      if (isRelative(v)) addAtPath(target, k, v);
      else setPath(target, k, structuredClone(v));
    } else if (isRelative(v)) {
      target[k] = applyRelative(existing, v);
    } else if (isRecord(v) && isRecord(existing)) {
      mergePatch(existing, v);
    } else {
      target[k] = structuredClone(v);
    }
  }
  return target;
}

/**
 * Apply a relative leaf at a dotted path, making a plain object of any step that is not one.
 * @param {Patch} target
 * @param {string} path
 * @param {{$add: number}} v
 */
function addAtPath(target, path, v) {
  const parts = path.split(".");
  const last = parts.pop() ?? path;
  let cur = target;
  for (const p of parts) {
    const next = cur[p];
    if (isRecord(next)) {
      cur = next;
    } else {
      /** @type {Patch} */
      const fresh = {};
      cur[p] = fresh;
      cur = fresh;
    }
  }
  cur[last] = applyRelative(cur[last], v);
}

/**
 * Resolve chosen options into one engine-ready actor payload:
 * `{name, system, items, htmlParts, art, flags, token, rollHp}`, `rollHp`
 * true where the last matching cell to write hit points asks for them rolled
 * from the resolved `hp.hd` (a cell's `rollHp`). Axis merges apply in
 * axis order, then the N-dimensional `cells` (keyed by their axes' chosen
 * option keys joined with "|"), so a 2-axis cell always outranks the 1-axis
 * rows it refines. `flags`/`token` are the actor-level channels preset options
 * carry (sheet extras and token size). A matching cell's `dropItemTypes` takes
 * every item of those types out of the payload, whichever axis or cell added
 * it, but for the items that cell brings itself.
 * @param {TemplateSystem | null | undefined} system
 * @param {Choices | null | undefined} choices
 * @param {{baseName?: string, templateName?: string}} [names]
 * @returns {{name: string, system: Patch, items: Patch[], htmlParts: string[], art: string, tint: string, flags: Patch, token: Patch, rollHp: boolean}}
 */
export function resolveActor(system, choices, { baseName = "", templateName = "" } = {}) {
  // The template's FIXED foundation first (printed plain rows), then axes.
  /** @type {Draft} */
  const draft = {
    merged: mergePatch({}, system?.base?.merge),
    items: [],
    htmlParts: [],
    flags: mergePatch({}, system?.base?.flags),
    token: {},
    art: "",
    tint: "",
    rollHp: false,
    drop: new Set(),
    own: new Set(),
    chosen: [],
  };
  for (const axis of system?.axes ?? []) applyAxis(draft, axis, choices);
  for (const cell of system?.cells ?? []) applyCell(draft, cell, choices);
  const { items, drop, own, chosen } = draft;
  if (drop.size) items.splice(0, items.length, ...items.filter((item) => own.has(item) || !drop.has(item["type"])));
  const name = nameOf(system?.output?.nameFormat ?? "", chosen, baseName, templateName);
  return { name, system: draft.merged, items, htmlParts: draft.htmlParts, art: draft.art, tint: draft.tint, flags: draft.flags, token: draft.token, rollHp: draft.rollHp };
}

/**
 * What `resolveActor` accumulates as it applies axes and cells.
 * @typedef {object} Draft
 * @property {Patch} merged
 * @property {Patch[]} items
 * @property {string[]} htmlParts
 * @property {Patch} flags
 * @property {Patch} token
 * @property {string} art
 * @property {string} tint
 * @property {boolean} rollHp
 * @property {Set<unknown>} drop  item types a matching cell takes out
 * @property {Set<Patch>} own  the items of the cells that take some out
 * @property {{axis: TemplateAxis, option: TemplateOption}[]} chosen
 */

/**
 * A multi axis contributes EVERY selected option, in option-list order (stacked
 * add-ons); a single axis contributes exactly one.
 * @param {Draft} draft
 * @param {TemplateAxis} axis
 * @param {Choices | null | undefined} choices
 */
function applyAxis(draft, axis, choices) {
  const keys = keysOf(choices?.[axis.key]);
  for (const option of (axis.options ?? []).filter((o) => keys.includes(o.key))) {
    draft.chosen.push({ axis, option });
    mergePatch(draft.merged, option.merge);
    for (const item of option.items ?? []) draft.items.push(structuredClone(item));
    if (option.html) draft.htmlParts.push(option.html);
    if (option.art) draft.art = option.art;
    if (option.tint) draft.tint = option.tint;
    // Actor-level channels (preset options are complete creatures).
    mergePatch(draft.flags, option.flags);
    mergePatch(draft.token, option.token);
  }
}

/**
 * Apply a cell when the choices made on its axes, joined with "|", are its key.
 * @param {Draft} draft
 * @param {TemplateCell} cell
 * @param {Choices | null | undefined} choices
 */
function applyCell(draft, cell, choices) {
  const key = (cell.by ?? []).map((axisKey) => choices?.[axisKey] ?? "").join("|");
  if (!key || key !== cell.key) return;
  mergePatch(draft.merged, cell.merge);
  const brought = (cell.items ?? []).map((item) => structuredClone(item));
  draft.items.push(...brought);
  // A cell's actor-level channel: what the sheet reads beside `system`.
  mergePatch(draft.flags, cell.flags);
  mergePatch(draft.token, cell.token);
  // A cell that gives a rating and no hit points asks for them rolled from
  // the rating; a later cell writing hit points of its own settles them.
  if (cell.rollHp || cell.merge?.["hp"]) draft.rollHp = Boolean(cell.rollHp);
  for (const type of cell.dropItemTypes ?? []) draft.drop.add(type);
  if (cell.dropItemTypes?.length) for (const item of brought) draft.own.add(item);
}

/**
 * The generated creature's name: the template's format with each `{axis}` and
 * `{base}` filled in, else the template's name with the chosen labels.
 * @param {string} format
 * @param {Draft["chosen"]} chosen
 * @param {string} baseName
 * @param {string} templateName
 * @returns {string}
 */
function nameOf(format, chosen, baseName, templateName) {
  let name = format;
  if (name) {
    name = name.replaceAll(
      /\{(?<key>\w+)\}/gu,
      /**
       * @param {string} _
       * @param {string} key
       * @returns {string}
       */
      (_, key) => {
        if (key === "base") return orText(baseName, templateName);
        const c = chosen.find((x) => x.axis.key === key);
        if (!c) return "";
        // A null nameLabel falls back to the label; the empty string is an
        // explicit "no name piece".
        return c.option.nameLabel ?? orText(c.option.label, c.option.key);
      },
    );
    name = name.replaceAll(/\s+/gu, " ").trim();
  }
  if (!name) {
    const bits = chosen.map((c) => c.option.nameLabel ?? orText(c.option.label, c.option.key)).filter(Boolean);
    name = bits.length ? `${templateName} (${bits.join(", ")})` : templateName;
  }
  return name;
}

/**
 * A template or family document as these reads take it: its `system` as a data model or as plain data.
 * @typedef {{system?: {toObject?: () => {axes?: TemplateAxis[]}, axes?: TemplateAxis[]}} | null | undefined} TemplateDoc
 */

/**
 * The axes of a template or family document's `system`, as plain stored data.
 * @param {TemplateDoc} doc
 * @returns {TemplateAxis[]}
 */
export const axesOf = (doc) => doc?.system?.toObject?.().axes ?? doc?.system?.axes ?? [];

/**
 * The `variant` axis of a template or family document, or null where it has none.
 * @param {TemplateDoc} doc
 * @returns {TemplateAxis | null}
 */
export const variantAxisOf = (doc) => axesOf(doc).find((a) => a.key === "variant") ?? null;

/**
 * The option of a template or family's `variant` axis that `variant` names, or null.
 * @param {TemplateDoc} doc
 * @param {string} variant
 * @returns {TemplateOption | null}
 */
export const variantOptionOf = (doc, variant) => variantAxisOf(doc)?.options?.find((o) => o.key === variant) ?? null;

/**
 * A copy of `axes` with one axis's `default` set to `optionKey`. An empty key,
 * or one that names none of the axis's options, clears the default, so a dead
 * default is never stored. A multi axis is returned unchanged: its options are
 * opt-in add-ons and `chooseAxes` never reads a default for it.
 * @param {TemplateAxis[] | null | undefined} axes
 * @param {string} axisKey
 * @param {string} optionKey
 * @returns {TemplateAxis[]}
 */
export function setAxisDefault(axes, axisKey, optionKey) {
  return (axes ?? []).map((axis) => {
    if (axis.key !== axisKey || axis.multi) return { ...axis };
    const stands = Boolean(optionKey) && (axis.options ?? []).some((o) => o.key === optionKey);
    return { ...axis, default: stands ? optionKey : "" };
  });
}

/**
 * A copy of `axes` with one axis's die set ("" for none), or null for a text no
 * roll reads. A multi axis never rolls and is returned unchanged.
 * @param {TemplateAxis[] | null | undefined} axes
 * @param {string} axisKey
 * @param {string} text
 * @returns {TemplateAxis[] | null}
 */
export function setAxisDie(axes, axisKey, text) {
  const die = text.replaceAll(/\s+/gu, "").toLowerCase();
  if (die !== "" && !facesOf(die)) return null;
  return (axes ?? []).map((axis) => (axis.key === axisKey && !axis.multi ? { ...axis, roll: die } : { ...axis }));
}

/**
 * A copy of `axes` with one axis made add-ons (any number of its options, each
 * picked by hand, none rolled) or put back to one choice.
 * @param {TemplateAxis[] | null | undefined} axes
 * @param {string} axisKey
 * @param {boolean} multi
 * @returns {TemplateAxis[]}
 */
export const setAxisMulti = (axes, axisKey, multi) => (axes ?? []).map((axis) => (axis.key === axisKey ? { ...axis, multi } : { ...axis }));

/**
 * A copy of `axes` with the word one option gives a generated name set. Blank
 * gives none; the option's own label is stored as "follow the label".
 * @param {TemplateAxis[] | null | undefined} axes
 * @param {{axis: string, option: string}} at
 * @param {string} text
 * @returns {TemplateAxis[]}
 */
export const setOptionName = (axes, at, text) =>
  (axes ?? []).map((axis) =>
    axis.key === at.axis
      ? { ...axis, options: (axis.options ?? []).map((o) => (o.key === at.option ? { ...o, nameLabel: text.trim() === o.label ? null : text.trim() } : o)) }
      : { ...axis });

/**
 * A copy of `axes` with one end of one option's range on the axis die set (blank
 * leaves that end open), or null where the text is no whole number from 1 or the
 * range would run backwards.
 * @param {TemplateAxis[] | null | undefined} axes
 * @param {{axis: string, option: string, end: "rollMin" | "rollMax"}} at
 * @param {string} text
 * @returns {TemplateAxis[] | null}
 */
export function setOptionRange(axes, at, text) {
  const typed = text.trim();
  if (typed !== "" && !/^[1-9]\d*$/u.test(typed)) return null;
  const value = typed === "" ? null : parseInt(typed, 10);
  const held = (axes ?? []).find((a) => a.key === at.axis)?.options?.find((o) => o.key === at.option);
  const next = { rollMin: held?.rollMin ?? null, rollMax: held?.rollMax ?? null, [at.end]: value };
  if (next.rollMin !== null && next.rollMax !== null && next.rollMin > next.rollMax) return null;
  return (axes ?? []).map((axis) =>
    axis.key === at.axis ? { ...axis, options: (axis.options ?? []).map((o) => (o.key === at.option ? { ...o, ...next } : o)) } : { ...axis });
}

/**
 * A copy of `axes` with one option removed from one axis. The axis's `default`
 * is cleared when it named the removed option.
 * @param {TemplateAxis[] | null | undefined} axes
 * @param {string} axisKey
 * @param {string} optionKey
 * @returns {TemplateAxis[]}
 */
export function removeAxisOption(axes, axisKey, optionKey) {
  return (axes ?? []).map((axis) => {
    if (axis.key !== axisKey) return { ...axis };
    const next = { ...axis, options: (axis.options ?? []).filter((o) => o.key !== optionKey) };
    if (axis.default === optionKey) next.default = "";
    return next;
  });
}
