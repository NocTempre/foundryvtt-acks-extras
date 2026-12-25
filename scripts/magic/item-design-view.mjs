// @ts-check
/**
 * What the item design window draws of a design: its rows with what each comes
 * to, its boxes, and the reckoning. Pure: the tables, the words and the figures'
 * writing are passed in.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { AMMUNITION, DUST, FORMS, RECHARGES, workDesign } from "./item-design.mjs";

/** The marks a page sets on a label to point at its footnotes, which stay in the table. */
const FOOTNOTE_MARKS = /[*†‡]+$/u;

/**
 * An effect type's label without its footnote marks, blank for a type the table does not hold.
 * @param {{id: string, name: string} | undefined} row
 */
export const plainLabel = (row) => row?.name.replace(FOOTNOTE_MARKS, "") ?? "";

/** The powers an effect may be an alternative of. */
const POWERS = Object.freeze(["", "A", "B", "C", "D"]);

/** The kinds of effect an effect row offers: a bonus has its own boxes. */
const BONUS_KIND = "bonus";

/** The item's own number boxes and ticks, in the order they stand. */
const NUMBERS = Object.freeze(/** @type {const} */ (["charges", "breaksIn", "bonus", "foe", "pieces"]));
const CHECKS = Object.freeze(/** @type {const} */ (["breaksFirst", "cursed"]));

/** The lang group of an item design. */
export const DESIGN_PREFIX = `${LANG_PREFIX}.itemDesign`;

/** A blank box. */
const BLANK = "";

/**
 * @typedef {import("./item-design.mjs").ItemDesign} ItemDesign
 * @typedef {import("./item-design.mjs").DesignTables} DesignTables
 * @typedef {(key: string, data?: Record<string, unknown>) => string} Localize
 * @typedef {{tables: DesignTables, loc: Localize, gold: (gp: number | null) => string, number: (n: number) => string, editable: boolean}} ViewAt `gold` writes a sum with its unit
 */

/**
 * A pick list's options.
 * @param {readonly string[]} values
 * @param {string} picked
 * @param {(value: string) => string} label
 */
const options = (values, picked, label) => values.map((value) => ({ value, label: label(value), selected: value === picked }));

/**
 * The types of effect a row picks from, as the imported table names them.
 * @param {DesignTables} tables
 * @param {string} picked
 */
const typesOf = ({ effects }, picked) => [
  { value: BLANK, label: "", selected: !picked },
  ...effects.filter((row) => row.kind !== BONUS_KIND).map((row) => ({ value: row.id, label: plainLabel(row), selected: row.id === picked })),
];

/**
 * The reckoning, line by line.
 * @param {import("./item-design.mjs").DesignResult} result
 * @param {ItemDesign} design
 * @param {ViewAt} at
 */
function reckoning(result, design, { loc, gold, number }) {
  const lines = result.parts.map((part) => ({ label: part.name ? loc("part.named", { part: loc(`part.${part.key}`), name: part.name }) : loc(`part.${part.key}`), value: gold(part.gp), tip: loc(`partTip.${part.key}`, { charges: result.charges === null ? BLANK : number(result.charges) }) }));
  if (design.drawbacks.length > 0) lines.push({ label: loc("part.drawbacks"), value: result.off === null ? BLANK : gold(-result.off), tip: loc("partTip.drawbacks") });
  if (design.pieces !== null) lines.push({ label: loc("part.pieces"), value: loc("part.each", { n: number(design.pieces) }), tip: loc("partTip.pieces") });
  return lines;
}

/**
 * The reckoning on one line, for beside the total: each part that is worked out, with its sign. Blank where there is nothing to add up.
 * @param {import("./item-design.mjs").DesignResult} result
 * @param {ItemDesign} design
 * @param {ViewAt} at
 * @returns {string}
 */
function sumLine(result, design, { loc, number }) {
  const figures = [...result.parts.map((part) => part.gp), ...(design.drawbacks.length > 0 ? [result.off === null ? null : -result.off] : [])];
  if (figures.some((gp) => gp === null) || (figures.length < 2 && design.pieces === null)) return BLANK;
  const signOf = (/** @type {number} */ gp, /** @type {number} */ i) => {
    if (gp < 0) return "− ";
    return i > 0 ? "+ " : "";
  };
  const sum = figures.map((gp, i) => `${signOf(Number(gp), i)}${number(Math.abs(Number(gp)))}`).join(" ");
  return design.pieces === null ? sum : `(${sum}) ${loc("part.each", { n: number(design.pieces) })}`;
}

/**
 * The item design window's model.
 * @param {ItemDesign} design
 * @param {ViewAt} at
 */
export function designView(design, at) {
  const { tables, loc, gold, number, editable } = at;
  const result = workDesign(design, tables);
  // What the design comes to with nothing typed over it, which a blank box shows.
  const worked = workDesign({ ...design, cost: null, effectLevel: null }, tables);
  const kindOf = (/** @type {string} */ type) => tables.effects.find((row) => row.id === type)?.kind ?? "";
  const charged = design.effects.some((effect) => kindOf(effect.type) === "charged");
  const nameOf = (/** @type {{name: string}} */ row, /** @type {number} */ i) => row.name || loc("effectN", { n: i + 1 });
  const pick = (/** @type {string} */ key, /** @type {readonly string[]} */ values, /** @type {string} */ picked, /** @type {string} */ blank) => ({ key, label: loc(`box.${key}`), tip: loc(`tip.${key}`), options: options(values, picked, (value) => loc(`${key}.${value || blank}`)) });
  const typedBox = (/** @type {"cost" | "effectLevel"} */ key, /** @type {number | null} */ value) => ({ key, value: design[key] ?? BLANK, worked: value === null ? BLANK : number(value), typed: design[key] !== null, label: loc(`box.${key}`), tip: loc(`tip.${key}`) });
  return {
    editable,
    blank: tables.effects.length === 0,
    effects: design.effects.map((effect, i) => ({
      ...effect,
      level: effect.level ?? BLANK,
      uses: effect.uses ?? BLANK,
      share: effect.share ?? BLANK,
      isCharged: kindOf(effect.type) === "charged",
      types: typesOf(tables, effect.type),
      powers: options(POWERS, effect.power, (value) => (value ? loc("power", { letter: value }) : loc("powerOwn"))),
      cost: gold(result.each[effect.id] ?? null),
      removeLabel: loc("remove", { name: nameOf(effect, i) }),
    })),
    drawbacks: design.drawbacks.map((drawback, i) => ({
      ...drawback,
      level: drawback.level ?? BLANK,
      types: typesOf(tables, drawback.type),
      ons: [{ value: BLANK, label: loc("always"), selected: !drawback.on }, ...design.effects.map((effect, at_) => ({ value: effect.id, label: loc("onlyWith", { name: nameOf(effect, at_) }), selected: effect.id === drawback.on }))],
      cost: gold(result.each[drawback.id] ?? null),
      removeLabel: loc("remove", { name: drawback.name || loc("drawbackN", { n: i + 1 }) }),
    })),
    chargedShown: charged,
    item: {
      selects: [pick("form", FORMS, design.form, "other"), pick("recharge", RECHARGES, design.recharge, "none"), pick("ammunition", AMMUNITION, design.ammunition, "none")],
      numbers: NUMBERS.map((key) => ({ key, value: design[key] ?? BLANK, label: loc(`box.${key}`), tip: loc(`tip.${key}`) })),
      checks: CHECKS.map((key) => ({ key, checked: design[key], label: loc(`box.${key}`), tip: loc(`tip.${key}`) })),
      limits: { value: design.limits, label: loc("box.limits"), tip: loc("tip.limits") },
    },
    result: {
      boxes: [typedBox("cost", worked.cost), typedBox("effectLevel", worked.level)],
      facts: [
        ...(result.rarity ? [{ key: "rarity", label: loc("fact.rarity"), value: loc(`rarity.${result.rarity}`) }] : []),
        ...(result.pages === null ? [] : [{ key: "pages", label: loc("fact.pages"), value: number(result.pages) }]),
        ...(result.worth === null ? [] : [{ key: "worth", label: loc("fact.worth"), value: gold(result.worth) }]),
        ...(result.casterLevel === null ? [] : [{ key: "casterLevel", label: loc("fact.casterLevel"), value: loc("casterLevel", { n: number(result.casterLevel) }) }]),
      ].map((fact) => ({ ...fact, tip: loc(`factTip.${fact.key}`) })),
      lines: reckoning(result, design, at),
      sum: sumLine(result, design, at),
    },
    warnings: result.warnings.map(({ key, data }) => ({ text: loc(`past.${key}`), tip: loc(`pastTip.${key}`, { ...data, ...(typeof data["n"] === "number" ? { n: number(data["n"]) } : {}) }) })),
    usable: editable && result.cost !== null,
  };
}

/**
 * What a design writes onto its project: the level a throw reads, rounded up, and the one cost that stands for all three.
 * @param {ItemDesign} design
 * @param {DesignTables} tables
 * @returns {{itemDesign: ItemDesign, level?: number, costs?: {material: number, component: number, research: number}}}
 */
export function projectPatch(design, tables) {
  const { cost, level } = workDesign(design, tables);
  return {
    itemDesign: design,
    ...(level === null ? {} : { level: Math.ceil(level - DUST) }),
    ...(cost === null ? {} : { costs: { material: cost, component: cost, research: cost } }),
  };
}
