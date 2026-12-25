// @ts-check
/**
 * The design of a magic item: its effects, bonus and drawbacks, and what they
 * come to, its base cost, level of effect, rarity and formula (RR 391-392; TT 18,
 * 287-297). Pure: the page's figures are the imported `itemDesign` rows, and a
 * result whose figure is not read answers null, for a hand to type.
 */
import { numOrNull as num } from "../lib/util.mjs";

/** The shapes of a charged item: an implement's, or none for any other item. */
export const FORMS = Object.freeze(/** @type {const} */ (["", "wand", "rod", "staff"]));

/** How hard a charged item is to recharge, blank where it cannot be. */
export const RECHARGES = Object.freeze(/** @type {const} */ (["", "easy", "moderate", "challenging"]));

/** The ammunition enchanted by the lot. */
export const AMMUNITION = Object.freeze(/** @type {const} */ (["", "darts", "arrows"]));

/** When a drawback bears: all the time, or only as the effect it names is used. */
const ALWAYS = "";

/** The whole of something counted in hundredths. */
const PERCENT = 100;

/** What a sum of shares may stand over a whole number by, from the float alone, before it is rounded up. */
export const DUST = 1e-9;

/**
 * @typedef {{id: string, name: string, type: string, level: number | null, power: string, uses: number | null, share: number | null, consumes: boolean}} DesignEffect `type` is an `effects` row's id; effects of one `power` are alternatives of each other; `uses` is the charges one use takes; `share` is the part of the time it can be used, in hundredths; `consumes` marks what the item spends itself on
 * @typedef {{id: string, name: string, type: string, level: number | null, on: string}} DesignDrawback `on` is the id of the effect it comes with, blank for one that always bears
 * @typedef {{form: string, effects: DesignEffect[], drawbacks: DesignDrawback[], charges: number | null, breaksIn: number | null, breaksFirst: boolean, recharge: string, bonus: number | null, foe: number | null, ammunition: string, pieces: number | null, cursed: boolean, limits: string, cost: number | null, effectLevel: number | null}} ItemDesign `breaksIn` is N of a 1-in-N chance to break; `foe` is the further bonus against one kind of foe; `pieces` is how many items share a set's powers; `cost` and `effectLevel` are a hand's, over what is worked out
 * @typedef {{id: string, kind: string, name: string, gp: number | null, times: number | null, level: number | null}} EffectRow
 * @typedef {{id: string, least: number | null, most: number | null, casterLevel: number | null}} ImplementRow
 * @typedef {{id: string, most: number | null, pages: number | null, worth: number | null}} RarityRow
 * @typedef {Record<string, number | null | undefined>} DesignRules
 * @typedef {{effects: EffectRow[], implements: ImplementRow[], rarities: RarityRow[], rules: DesignRules}} DesignTables
 * @typedef {{key: string, gp: number | null, name: string, power?: string}} DesignPart one line of the reckoning
 * @typedef {{key: string, data: Record<string, number | string>}} DesignWarning
 * @typedef {{cost: number | null, level: number | null, full: number | null, off: number | null, charges: number | null, rarity: string, pages: number | null, worth: number | null, casterLevel: number | null, parts: DesignPart[], each: Record<string, number | null>, warnings: DesignWarning[]}} DesignResult
 */

/** @param {unknown} raw */
const text = (raw) => (typeof raw === "string" ? raw.trim() : "");

/** @param {unknown} raw */
const above = (raw) => {
  const n = num(raw);
  return n !== null && n > 0 ? n : null;
};

/** @param {unknown} raw */
const count = (raw) => {
  const n = above(raw);
  return n === null ? null : Math.max(1, Math.trunc(n));
};

/**
 * @template {string} T
 * @param {readonly T[]} from
 * @param {unknown} raw
 * @returns {string}
 */
const oneOf = (from, raw) => from.find((value) => value === raw) ?? "";

/** @param {unknown} raw */
const rowsIn = (raw) => (/** @type {unknown[]} */ (Array.isArray(raw) ? raw : [])).filter((row) => row !== null && typeof row === "object").map((row) => /** @type {Record<string, unknown>} */ (row));

/**
 * A stored design cleaned to its shape, null where none is stored.
 * @param {unknown} stored
 * @returns {ItemDesign | null}
 */
export function cleanDesign(stored) {
  if (!stored || typeof stored !== "object") return null;
  const raw = /** @type {Record<string, unknown>} */ (stored);
  const effects = rowsIn(raw["effects"]).map((row, i) => ({
    id: text(row["id"]) || `e${i}`,
    name: text(row["name"]),
    type: text(row["type"]),
    level: above(row["level"]),
    power: text(row["power"]),
    uses: count(row["uses"]),
    share: above(row["share"]),
    consumes: row["consumes"] === true,
  }));
  const held = new Set(effects.map((effect) => effect.id));
  const cost = num(raw["cost"]);
  return {
    form: oneOf(FORMS, raw["form"]),
    effects,
    drawbacks: rowsIn(raw["drawbacks"]).map((row, i) => ({ id: text(row["id"]) || `d${i}`, name: text(row["name"]), type: text(row["type"]), level: above(row["level"]), on: held.has(text(row["on"])) ? text(row["on"]) : ALWAYS })),
    charges: count(raw["charges"]),
    breaksIn: count(raw["breaksIn"]),
    breaksFirst: raw["breaksFirst"] === true,
    recharge: oneOf(RECHARGES, raw["recharge"]),
    bonus: count(raw["bonus"]),
    foe: count(raw["foe"]),
    ammunition: oneOf(AMMUNITION, raw["ammunition"]),
    pieces: count(raw["pieces"]),
    cursed: raw["cursed"] === true,
    limits: text(raw["limits"]),
    cost: cost !== null && cost >= 0 ? cost : null,
    effectLevel: above(raw["effectLevel"]),
  };
}

/**
 * A sum, null once any part of it is not read.
 * @param {(number | null)[]} parts
 * @returns {number | null}
 */
const sum = (parts) => parts.reduce((/** @type {number | null} */ all, part) => (all === null || part === null ? null : all + part), 0);

/**
 * Figures added up, dearest first, each further one at the share the page gives it.
 * @param {(number | null)[]} figures
 * @param {DesignRules} rules
 * @returns {number | null}
 */
function dearestFirst(figures, rules) {
  if (figures.length < 2) return figures[0] ?? null;
  const shares = [1, rules["second"] ?? null, rules["third"] ?? null];
  const sorted = [...figures].sort((a, b) => (b ?? 0) - (a ?? 0));
  return sum(sorted.map((figure, i) => {
    const share = i < shares.length ? shares[i] ?? null : rules["rest"] ?? null;
    return figure === null || share === null ? null : figure * share;
  }));
}

/**
 * How many charges a design is priced for: those it holds, or the uses expected of one that may break at each.
 * @param {ItemDesign} design
 * @returns {number | null}
 */
function chargesOf({ charges, breaksIn, breaksFirst }) {
  if (breaksIn === null) return charges;
  return breaksFirst ? breaksIn - 1 : breaksIn;
}

/**
 * What one effect costs by its level and type.
 * @param {number | null} level
 * @param {EffectRow | undefined} row
 * @returns {number | null}
 */
function effectCost(level, row) {
  if (!row || level === null || row.gp === null) return null;
  if (row.kind === "oneUse" || row.kind === "charged") return row.gp * level;
  return row.times === null ? null : row.gp * level * row.times;
}

/**
 * The effects that share one set of charges: one part, whatever powers they are of.
 * @param {DesignEffect[]} effects
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @returns {{gp: number | null, level: number | null}}
 */
function chargedPart(effects, design, { effects: rows, rules }) {
  const highest = Math.max(0, ...effects.map((effect) => effect.level ?? 0));
  const shares = /** @type {Record<string, number | null | undefined>} */ ({ easy: 1, moderate: rules["moderate"], challenging: rules["challenging"] });
  const part = shares[design.recharge] ?? null;
  const levels = effects.map((effect) => (effect.level === null ? null : effect.level / (effect.uses ?? 1)));
  if (design.recharge) levels.push(part === null ? null : highest * part);
  const priced = dearestFirst(levels, rules);
  const each = rows.find((row) => row.kind === "charged")?.gp ?? null;
  const charges = chargesOf(design);
  return { gp: priced === null || each === null || charges === null ? null : priced * each * charges, level: priced === null ? null : Math.max(priced, highest) };
}

/**
 * The effects that are not charged, by power: those of one named power are alternatives, any other stands alone.
 * @param {DesignEffect[]} effects
 * @returns {DesignEffect[][]}
 */
function powersOf(effects) {
  /** @type {Map<string, DesignEffect[]>} */
  const powers = new Map();
  for (const effect of effects) {
    const key = effect.power ? `power:${effect.power}` : `effect:${effect.id}`;
    powers.set(key, [...(powers.get(key) ?? []), effect]);
  }
  return [...powers.values()];
}

/**
 * What a permanent bonus costs, one step on the last (the first steps free on a cursed item of a single charge), the further bonus against one kind of foe at its share; ammunition is enchanted by the lot and priced by the piece.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @returns {{gp: number | null, level: number | null}}
 */
function bonusPart(design, { effects, rules }) {
  const { bonus, foe, ammunition } = design;
  const free = design.cursed && chargesOf(design) === 1 ? rules["cursedBonus"] ?? 0 : 0;
  const steps = effects.filter((row) => row.kind === "bonus");
  const plain = bonus ?? 0;
  const top = plain + (foe ?? 0);
  const share = rules["foe"] ?? null;
  const costs = Array.from({ length: top }, (_, i) => {
    if (i < free) return 0;
    const gp = steps[i]?.gp ?? null;
    if (gp === null || i < plain) return gp;
    return share === null ? null : gp * share;
  });
  const lot = ammunition ? rules[ammunition] ?? null : 1;
  const gp = sum(costs);
  return { gp: gp === null || lot === null ? null : gp / lot, level: steps[top - 1]?.level ?? null };
}

/**
 * What each effect costs by itself, a part-time one at the part of the time it can be used.
 * @param {DesignEffect} effect
 * @param {DesignTables} tables
 * @returns {number | null}
 */
function aloneCost(effect, { effects }) {
  const gp = effectCost(effect.level, effects.find((row) => row.id === effect.type));
  return gp === null ? null : gp * ((effect.share ?? PERCENT) / PERCENT);
}

/**
 * The parts of a design's cost, and its level of effect.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @returns {{parts: DesignPart[], levels: (number | null)[]}}
 */
function partsOf(design, tables) {
  const isCharged = (/** @type {DesignEffect} */ effect) => tables.effects.find((row) => row.id === effect.type)?.kind === "charged";
  const lasting = design.effects.filter((effect) => !effect.consumes);
  const charged = lasting.filter(isCharged);
  /** @type {DesignPart[]} */
  const parts = [];
  /** @type {(number | null)[]} */
  const levels = [];
  if (design.bonus !== null || design.foe !== null) {
    const { gp, level } = bonusPart(design, tables);
    parts.push({ key: "bonus", gp, name: "" });
    levels.push(level);
  }
  if (charged.length > 0) {
    const { gp, level } = chargedPart(charged, design, tables);
    parts.push({ key: "charged", gp, name: charged.map((effect) => effect.name).filter(Boolean).join(", ") });
    levels.push(level);
  }
  for (const power of powersOf(lasting.filter((effect) => !isCharged(effect)))) {
    parts.push({ key: power.length > 1 ? "power" : "effect", gp: dearestFirst(power.map((effect) => aloneCost(effect, tables)), tables.rules), name: power.map((effect) => effect.name).filter(Boolean).join(", "), power: power[0]?.power ?? "" });
    levels.push(dearestFirst(power.map((effect) => effect.level), tables.rules));
  }
  for (const effect of design.effects.filter((row) => row.consumes)) {
    spend(parts, effect, aloneCost(effect, tables), tables.rules);
    levels.push(effect.level);
  }
  return { parts, levels };
}

/**
 * Add an effect the item spends itself on: of it and what is spent, its own power or the whole item, the cheaper counts at the page's share.
 * @param {DesignPart[]} parts changed in place
 * @param {DesignEffect} effect
 * @param {number | null} gp
 * @param {DesignRules} rules
 */
function spend(parts, effect, gp, rules) {
  const share = rules["consumed"] ?? null;
  const spent = parts.filter((part) => part.key !== "consumed" && part.key !== "spent" && (effect.power === "" || part.power === effect.power));
  const lost = sum(spent.map((part) => part.gp));
  const known = gp !== null && lost !== null && share !== null;
  const cheaper = known && gp <= lost;
  parts.push({ key: "consumed", gp: known && cheaper ? gp * share : gp, name: effect.name });
  if (known && !cheaper) parts.push({ key: "spent", gp: -lost * (1 - share), name: "" });
  if (!known) parts.push({ key: "spent", gp: null, name: "" });
}

/**
 * What the drawbacks take off, held to the page's part of the effect each comes with and of the whole item.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @param {number | null} full
 * @returns {number | null}
 */
function drawbackCut(design, tables, full) {
  const { drawbackPower = null, drawbackItem = null } = tables.rules;
  if (design.drawbacks.length === 0) return 0;
  const cuts = design.drawbacks.map((drawback) => {
    const gp = rowCost(drawback, design, tables);
    if (drawback.on === ALWAYS || gp === null) return gp;
    const effect = design.effects.find((row) => row.id === drawback.on);
    const of = effect ? rowCost(effect, design, tables) : null;
    return of === null || drawbackPower === null ? null : Math.min(gp, of * drawbackPower);
  });
  const all = sum(cuts);
  return all === null || full === null || drawbackItem === null ? null : Math.min(all, full * drawbackItem);
}

/**
 * The limits of an implement's shape a design is past.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @param {number | null} chargedGp
 * @returns {DesignWarning[]}
 */
function shapeWarnings(design, tables, chargedGp) {
  const shape = tables.implements.find((row) => row.id === design.form);
  const charges = chargesOf(design);
  if (!shape) return [];
  /** @type {DesignWarning[]} */
  const past = [];
  if (charges !== null && shape.least !== null && charges < shape.least) past.push({ key: "fewCharges", data: { n: shape.least } });
  if (charges !== null && shape.most !== null && charges > shape.most) past.push({ key: "manyCharges", data: { n: shape.most } });
  if (chargedGp === null || shape.least === null || design.effects.every((effect) => (effect.uses ?? 1) === 1)) return past;
  const row = tables.effects.find(({ kind }) => kind === "charged");
  const least = Math.max(0, ...design.effects.filter((effect) => effect.type === row?.id).map((effect) => effectCost(effect.level, row) ?? 0)) * shape.least;
  if (chargedGp < least) past.push({ key: "cheapImplement", data: { n: least } });
  return past;
}

/**
 * What a design that comes to no cost still wants: a row its use and level, a charged effect its charges, or a figure no table gives.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @param {number | null} cost what the design works out to
 * @returns {DesignWarning[]}
 */
function wantsOf(design, tables, cost) {
  const rows = [...design.effects, ...design.drawbacks];
  if (cost !== null || design.cost !== null || (rows.length === 0 && design.bonus === null && design.foe === null)) return [];
  const isCharged = rows.some((row) => tables.effects.find((type) => type.id === row.type)?.kind === "charged");
  const keys = [...(rows.some((row) => !row.type || row.level === null) ? ["noRow"] : []), ...(isCharged && chargesOf(design) === null ? ["noCharges"] : [])];
  return (keys.length > 0 ? keys : ["noFigure"]).map((key) => ({ key, data: {} }));
}

/**
 * The page's limits a design is past, and the kinds of effect that take only some spells.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @param {number | null} chargedGp
 * @returns {DesignWarning[]}
 */
function warningsOf(design, tables, chargedGp) {
  const kinds = design.effects.map((effect) => tables.effects.find((row) => row.id === effect.type)?.kind ?? "");
  const oneUse = kinds.filter((kind) => kind === "oneUse").length;
  const choices = tables.rules["potionChoice"] ?? Infinity;
  return [
    ...shapeWarnings(design, tables, chargedGp),
    ...(oneUse > choices ? [{ key: "oneUseChoice", data: { n: choices } }] : []),
    ...["atWill", "permanent"].filter((kind) => kinds.includes(kind)).map((key) => ({ key, data: {} })),
  ];
}

/**
 * What a row of the design costs before it is weighed with the others: a charged effect for all its charges.
 * @param {DesignEffect | DesignDrawback} row
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @returns {number | null}
 */
function rowCost(row, design, tables) {
  const kind = tables.effects.find((type) => type.id === row.type)?.kind;
  const gp = "on" in row ? effectCost(row.level, tables.effects.find((type) => type.id === row.type)) : aloneCost(row, tables);
  if (kind !== "charged") return gp;
  const charges = chargesOf(design);
  return gp === null || charges === null ? null : (gp * charges) / ("uses" in row ? row.uses ?? 1 : 1);
}

/**
 * The rarity of an item by its base cost, the first whose ceiling it does not pass, and what its formula is by that rarity: a page for each level at the least.
 * @param {number | null} cost
 * @param {number | null} level
 * @param {RarityRow[]} rows
 * @returns {{rarity: string, pages: number | null, worth: number | null}}
 */
function formulaOf(cost, level, rows) {
  const row = cost === null ? undefined : rows.find(({ most }) => most === null || cost <= most);
  if (!row || cost === null) return { rarity: "", pages: null, worth: null };
  return { rarity: row.id, pages: row.pages === null ? null : Math.max(row.pages, Math.ceil((level ?? 0) - DUST)), worth: row.worth === null ? null : (cost * row.worth) / PERCENT };
}

/**
 * What a design comes to. A typed cost or level stands over the one worked out, and the rarity and the formula follow it.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @returns {DesignResult}
 */
export function workDesign(design, tables) {
  const { parts, levels } = partsOf(design, tables);
  const full = parts.length > 0 ? sum(parts.map((part) => part.gp)) : null;
  const off = drawbackCut(design, tables, full);
  const priced = full === null || off === null ? null : (full - off) / (design.pieces ?? 1);
  const worked = sum(levels);
  const cost = design.cost ?? priced;
  const level = design.effectLevel ?? (levels.length > 0 ? worked : null);
  return {
    cost,
    level,
    full,
    off,
    charges: chargesOf(design),
    ...formulaOf(cost, level, tables.rarities),
    casterLevel: tables.implements.find((row) => row.id === design.form)?.casterLevel ?? null,
    parts,
    each: Object.fromEntries([...design.effects, ...design.drawbacks].map((row) => [row.id, rowCost(row, design, tables)])),
    warnings: [...wantsOf(design, tables, priced), ...warningsOf(design, tables, parts.find((part) => part.key === "charged")?.gp ?? null)],
  };
}
