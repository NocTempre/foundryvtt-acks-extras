// @ts-check
/**
 * What a magic type of one's own comes to (JJ pp. 365-385): its cost from its
 * source factors, what each class category value casts at, and the research it
 * opens. Pure: the procedure only. Every figure is the Judge's own copy's,
 * passed in as `TypeCharts`, and one that was not read leaves its answer blank.
 */

/** The spell types a source factor is set for, in the order the chart prints them. */
export const FACTOR_TYPES = /** @type {const} */ (["blast", "death", "detection", "enchantment", "healing", "illusion", "movement", "protection", "summoning", "transmogrification", "wall"]);
/** The kinds of research a type may open, in the order the chart prints them. */
export const RESEARCH_KINDS = /** @type {const} */ (["divinePower", "spells", "scrolls", "potions", "items", "rituals", "constructs", "crossbreeds", "unlife"]);
/** How many class category values a type is spent at, above none. */
const VALUES = 4;
/** Those values, from the least. */
export const TYPE_VALUES = Array.from({ length: VALUES }, (_, index) => index + 1);

/** @typedef {typeof FACTOR_TYPES[number]} FactorType */
/** @typedef {typeof RESEARCH_KINDS[number]} ResearchKind */
/** @typedef {number | null | undefined} Figure */
/** @typedef {{atLevel: number, casterLevel: number | null} & Record<`s${1 | 2 | 3 | 4 | 5 | 6}`, number | null>} SlotRow */
/** @typedef {{low?: Figure, high?: Figure}} Edges the figure a low band ends on, and the one a high band begins on */

/**
 * @typedef {object} TypeRules the figures the steps state in sentences
 * @property {{min?: Figure, max?: Figure, totalMin?: Figure, totalMax?: Figure}} [factor]
 * @property {{constant?: Figure, step?: Figure, floor?: Figure}} [baseXp]
 * @property {{total?: Figure, cost?: Figure, low?: Figure, low1?: Figure, low2?: Figure, low3?: Figure}} [closed]
 * @property {{percent?: Figure, step?: Figure}} [improved]
 * @property {{spells?: Figure}} [prayer]
 * @property {{cost?: Figure}} [power]
 * @property {{high?: Figure, middle?: Figure}} [bands]
 * @property {{brew?: Figure, items?: Figure, constructs?: Figure, crossbreeds?: Figure, unlife?: Figure}} [research]
 * @property {Edges} [saves]
 * @property {Edges} [items]
 * @property {Edges} [keys]
 * @property {{high?: Figure, middle?: Figure, highXp?: Figure, middleXp?: Figure, lowXp?: Figure}} [after]
 */

/**
 * @typedef {object} TypeCharts
 * @property {{base?: Figure, cost?: Figure}[]} factors one row for each of `FACTOR_TYPES`
 * @property {TypeRules} rules
 * @property {{value: number, highPower?: Figure, highCost?: Figure, middlePower?: Figure, middleCost?: Figure, lowPower?: Figure, lowCost?: Figure}[]} category
 * @property {{power?: Figure, part?: Figure, of?: Figure, more?: Figure}[]} strengths what each strength does to the spells prayed for
 * @property {(progression: string, power: number, late: "" | "A" | "B") => SlotRow[]} grid the spells by level at a strength, `late` for a start after the first level
 */

/**
 * @typedef {object} TypeSystem the document's own fields
 * @property {string} key
 * @property {string} kind
 * @property {string} progression
 * @property {string} repertoire
 * @property {string} savesAs
 * @property {string} [look]
 * @property {boolean} code whether it carries a code of behaviour
 * @property {Record<FactorType, {factor: number | null, closed: boolean}>} factors
 * @property {number | null} baseXp typed over the worked one
 * @property {{value: number, power: number | null, cost: number | null, powers: number}[]} values typed over the worked ones
 * @property {Record<ResearchKind, string>} research "open", "closed" or blank for what the factors say
 * @property {{ref: string, level: number | null}[]} spells
 */

/** The strength that casts as the full progression prints it. */
export const WHOLE = 100;
/** The decimals a sum is held to, past a float's own error. */
const PRECISION = 1e6;

/**
 * @param {unknown} value
 * @returns {value is number}
 */
const isNum = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * A cell as a figure; a printed dash is none.
 * @param {unknown} cell
 * @returns {number | null}
 */
export const figureOf = (cell) => (isNum(cell) ? cell : null);

/**
 * @param {number} value
 * @returns {number}
 */
const held = (value) => Math.round(value * PRECISION) / PRECISION;

/**
 * Which of three bands a figure falls in; blank where an edge was not read.
 * @param {number} figure
 * @param {Edges | undefined} edges
 * @returns {"low" | "middle" | "high" | ""}
 */
export function bandOf(figure, edges) {
  if (!isNum(edges?.low) || !isNum(edges.high)) return "";
  if (figure <= edges.low) return "low";
  return figure >= edges.high ? "high" : "middle";
}

/**
 * @typedef {object} FactorRow one spell type's line of the cost
 * @property {FactorType} type
 * @property {number | null} base
 * @property {number | null} factor the one set, else the chart's own
 * @property {boolean} closed whether the type casts no spell of it
 * @property {number | null} cost
 */

/**
 * The factor each spell type is cast at and what it adds to the cost.
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {FactorRow[]}
 */
function factorRows(system, charts) {
  return FACTOR_TYPES.map((type, index) => {
    const { base = null, cost: rate } = charts.factors[index] ?? {};
    const { factor: set, closed } = system.factors[type];
    const factor = set ?? base;
    const cost = !closed && isNum(base) && isNum(factor) && isNum(rate) ? held((base - factor) * rate) : null;
    return { type, base, factor, closed, cost };
  });
}

/**
 * What the factors sum to and what the type costs before a class category value multiplies it (JJ pp. 366, 368-369).
 * The faster progression's share is taken of the unrounded sum, as the page's own example takes it.
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {{rows: FactorRow[], total: number | null, shut: number, worked: number | null, baseXp: number | null}}
 */
export function priceType(system, charts) {
  const rows = factorRows(system, charts);
  const open = rows.filter(({ closed }) => !closed);
  const shut = rows.length - open.length;
  const total = open.every(({ factor }) => isNum(factor)) ? held(open.reduce((sum, { factor }) => sum + (factor ?? 0), 0)) : null;
  const { baseXp: { constant, step } = {}, closed, improved } = charts.rules;
  const known = open.every(({ cost }) => cost !== null) && isNum(constant) && isNum(step) && (shut === 0 || isNum(closed?.cost));
  /** @type {number | null} */
  let worked = null;
  if (known) {
    const sum = held(open.reduce((all, { cost }) => all + (cost ?? 0), constant) - shut * (closed?.cost ?? 0));
    if (system.progression !== "improved") worked = Math.round(sum / step) * step;
    else if (isNum(improved?.percent) && isNum(improved.step)) worked = Math.ceil(held((sum * (WHOLE + improved.percent)) / WHOLE / improved.step)) * improved.step;
  }
  return { rows, total, shut, worked, baseXp: system.baseXp ?? worked };
}

/** @typedef {{key: string, type?: FactorType, limit: number}} TypeWarning a printed bound gone past, which is said and never enforced */

/**
 * @param {string} key
 * @param {number | null} figure
 * @param {Figure} limit
 * @param {FactorType} [type]
 * @returns {TypeWarning[]}
 */
const over = (key, figure, limit, type) => (isNum(figure) && isNum(limit) && figure > limit ? [{ key, limit, ...(type ? { type } : {}) }] : []);
/**
 * @param {string} key
 * @param {number | null} figure
 * @param {Figure} limit
 * @param {FactorType} [type]
 * @returns {TypeWarning[]}
 */
const under = (key, figure, limit, type) => (isNum(figure) && isNum(limit) && figure < limit ? [{ key, limit, ...(type ? { type } : {}) }] : []);

/**
 * The factors under the least allowed; a specialised type may take its first few down to a lower one.
 * @param {FactorRow[]} open
 * @param {Figure} least
 * @param {Figure} low
 * @param {number} lows how many may go that low
 * @returns {TypeWarning[]}
 */
function lowFactors(open, least, low, lows) {
  const beneath = open.filter(({ type, factor }) => under("factorLow", factor, least, type).length > 0);
  return beneath.flatMap(({ type, factor }, index) => under("factorLow", factor, index < lows ? (low ?? least) : least, type));
}

/**
 * The printed bounds a type goes past (JJ pp. 365-366, 368).
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {TypeWarning[]}
 */
export function typeWarnings(system, charts) {
  const { rows, total, shut, baseXp } = priceType(system, charts);
  const { factor: bounds = {}, closed = {}, baseXp: { floor } = {} } = charts.rules;
  const lows = [closed.low1, closed.low2, closed.low3].filter((from) => isNum(from) && shut >= from).length;
  const open = rows.filter((row) => !row.closed);
  const out = [...open.flatMap(({ type, factor, base }) => over("factorHigh", factor, shut > 0 ? base : bounds.max, type)), ...lowFactors(open, bounds.min, closed.low, lows)];
  const least = isNum(bounds.totalMin) ? held(bounds.totalMin - shut * (closed.total ?? 0)) : null;
  return [...out, ...under("totalLow", total, least), ...over("totalHigh", total, bounds.totalMax), ...under("costLow", baseXp, floor)];
}

/**
 * The spells of each level a prayerful caster of this strength holds (JJ pp. 377, 379), rounded up.
 * @param {number | null} baseXp
 * @param {number | null} power
 * @param {TypeCharts} charts
 * @returns {number | null}
 */
function prayedFor(baseXp, power, { rules, strengths }) {
  const spells = rules.prayer?.spells;
  if (!isNum(spells) || !baseXp || power === null) return null;
  const full = Math.ceil(held(spells / baseXp));
  if (power === WHOLE) return full;
  const { part, of, more } = strengths.find((row) => row.power === power) ?? {};
  if (isNum(part) && isNum(of)) return Math.ceil(held((full * part) / of));
  return isNum(more) ? Math.ceil(held((full * (WHOLE + more)) / WHOLE)) : null;
}

/**
 * @typedef {object} TypeRung what one class category value buys
 * @property {number} value
 * @property {number | null} workedPower the strength the chart gives, in hundredths of the full progression
 * @property {number | null} power
 * @property {number | null} workedCost
 * @property {number | null} cost
 * @property {number | null} spells the spells of each level prayed for; null for a type that is not prayerful
 * @property {SlotRow[]} slots
 * @property {SlotRow[]} delayedSlots
 */

/**
 * What each class category value casts at and costs (JJ pp. 369, 379-380).
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {TypeRung[]}
 */
export function typeLadder(system, charts) {
  const { baseXp } = priceType(system, charts);
  const { bands, power: extra } = charts.rules;
  const band = baseXp === null ? "" : bandOf(baseXp, { low: isNum(bands?.middle) ? bands.middle - 1 : null, high: bands?.high });
  const progression = system.progression || "standard";
  return TYPE_VALUES.map((value) => {
    const typed = system.values.find((row) => row.value === value);
    const row = charts.category.find((entry) => entry.value === value);
    const workedPower = (band ? row?.[`${band}Power`] : null) ?? null;
    const times = band ? row?.[`${band}Cost`] : null;
    const powers = typed?.powers ?? 0;
    const each = powers > 0 ? extra?.cost : 0;
    const added = isNum(each) ? powers * each : null;
    const workedCost = baseXp !== null && isNum(times) && added !== null ? Math.round(held(baseXp * times)) + added : null;
    const power = typed?.power ?? workedPower;
    const at = /** @type {(late: "" | "A" | "B") => SlotRow[]} */ ((late) => (power === null ? [] : charts.grid(progression, power, late)));
    return {
      value,
      workedPower,
      power,
      workedCost,
      cost: typed?.cost ?? workedCost,
      spells: system.repertoire === "order" ? prayedFor(baseXp, power, charts) : null,
      slots: at(""),
      delayedSlots: at(band === "high" ? "B" : "A"),
    };
  });
}

/**
 * Whether each kind of research is open to the type's casters (JJ pp. 383-384); null where a figure it rests on was not read.
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {{kind: ResearchKind, worked: boolean | null, open: boolean | null}[]}
 */
export function researchOpen(system, charts) {
  const rows = new Map(factorRows(system, charts).map((row) => [row.type, row]));
  const limits = charts.rules.research ?? {};
  /**
   * @param {FactorType} type
   * @param {Figure} limit
   * @returns {boolean | null}
   */
  const within = (type, limit) => {
    const row = rows.get(type);
    if (row?.closed) return false;
    return isNum(limit) && isNum(row?.factor) ? row.factor <= limit : null;
  };
  const inherited = system.repertoire === "inherited";
  const prayerful = system.repertoire === "order";
  /** @type {Record<ResearchKind, boolean | null>} */
  const worked = {
    divinePower: system.code,
    spells: system.repertoire ? !inherited && !prayerful : null,
    scrolls: system.repertoire ? !inherited : null,
    potions: within("transmogrification", limits.brew),
    items: within("enchantment", limits.items),
    rituals: true,
    constructs: within("blast", limits.constructs),
    crossbreeds: within("transmogrification", limits.crossbreeds),
    unlife: within("death", limits.unlife),
  };
  return RESEARCH_KINDS.map((kind) => ({ kind, worked: worked[kind], open: system.research[kind] ? system.research[kind] === "open" : worked[kind] }));
}

/**
 * The bands a class of this type reads its saving throws, magic items and key
 * attributes in, and the experience each level past the doubling adds (JJ pp. 384-385).
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {{saves: "low" | "middle" | "high" | "", items: "low" | "middle" | "high" | "", keys: "low" | "middle" | "high" | "", afterXp: number | null}}
 */
export function classBands(system, charts) {
  const { rows, total } = priceType(system, charts);
  const { saves, items, keys, after } = charts.rules;
  const of = (/** @type {FactorType} */ type) => rows.find((row) => row.type === type && !row.closed)?.factor ?? null;
  const [blast, healing] = [of("blast"), of("healing")];
  const ratio = blast !== null && healing ? held(blast / healing) : null;
  /** @type {number | null} */
  let afterXp = null;
  if (total !== null && isNum(after?.high) && isNum(after.middle)) {
    afterXp = (total >= after.middle ? after.middleXp : after.lowXp) ?? null;
    if (total >= after.high) afterXp = after.highXp ?? null;
  }
  return {
    saves: total === null ? "" : bandOf(total, saves),
    items: ratio === null ? "" : bandOf(ratio, items),
    keys: ratio === null ? "" : bandOf(ratio, keys),
    afterXp,
  };
}

/**
 * The type as the class builder reads one of its `magicTypes`.
 * @param {TypeSystem} system
 * @param {string} label
 * @param {TypeCharts} charts
 */
export function builderType(system, label, charts) {
  const spells = system.spells.filter(({ ref }) => ref);
  return {
    label,
    kind: system.kind,
    look: system.look,
    repertoire: system.repertoire,
    savesAs: system.savesAs,
    postEight: classBands(system, charts).afterXp,
    spellList: spells.map(({ ref }) => ref),
    spellLevels: spells.flatMap(({ ref, level }) => (level === null ? [] : [{ ref, level }])),
    values: typeLadder(system, charts).map(({ value, power, cost, slots, delayedSlots }) => ({
      value,
      cost,
      fraction: power === null ? null : power / WHOLE,
      ...(slots.length ? { slots } : {}),
      ...(delayedSlots.length ? { delayedSlots } : {}),
    })),
  };
}
