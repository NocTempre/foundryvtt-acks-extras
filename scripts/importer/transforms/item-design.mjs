// @ts-check
/**
 * What pricing a magic item by its effects takes (RR 391-392; TT 18, 288-296),
 * from the staging record of the `itemDesign` document: keyed rows, editable and
 * open to rows a Judge adds. The figures and labels are the page's; which kind
 * of effect a row is for follows the order the page prints them in. Where the
 * Treasure Tome is imported its figures stand over the Revised Rulebook's.
 */

/** The document the tables join. */
export const ITEM_DESIGN_DOC_ID = "itemDesign";

/** @typedef {string | number | null | undefined} Cell */
/** @typedef {Record<string, Cell>} Cells */
/** @typedef {Record<string, Record<string, Cells> | Cells | undefined>} Raw */

/** How many rows the Tome prints of each kind that comes in several. */
const COUNTS = Object.freeze({ activated: 9, permanent: 5, bonus: 7 });

/**
 * The rows of the Tome's cost table in print order. A frequency only the Tome prints is one of `TOME_ONLY`.
 */
const EFFECT_IDS = Object.freeze(["oneUse", "charged", ...ids("activated"), "atWill", ...ids("permanent"), ...ids("bonus")]);
const TOME_ONLY = Object.freeze(["activated2", "activated5"]);
/** The Rulebook's rows in print order: its bonuses stop sooner. */
const RULEBOOK_IDS = Object.freeze(EFFECT_IDS.filter((id) => !TOME_ONLY.includes(id)));

const IMPLEMENTS = Object.freeze(["wand", "rod", "staff"]);

/** The rarities in rising order; the last has no ceiling. */
const RARITIES = Object.freeze(["common", "uncommon", "rare", "veryRare", "legendary"]);

/** The single figures of a design. */
const RULES = Object.freeze(["second", "third", "rest", "foe", "darts", "arrows", "drawbackPower", "drawbackItem", "consumed", "challenging", "cursedBonus", "potionChoice"]);

/** The parts a moderate recharge is counted in: the page names how many quarters. */
const QUARTERS = 4;

/** The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`). */
export const PRODUCES = Object.freeze({
  [ITEM_DESIGN_DOC_ID]: {
    effects: ["costGrid", "tomeCostGrid", "effectProse"],
    implements: ["effectProse", "tomeEffectProse"],
    rarities: ["tomeRarityProse", "tomeFormulaProse"],
    rules: ["effectProse", "tomeEffectProse", "tomeConsumedProse", "tomeCursedProse", "tomeFormulaProse", "tomeRechargeProse"],
  },
});

/**
 * @param {keyof typeof COUNTS} kind
 * @returns {string[]}
 */
function ids(kind) {
  return Array.from({ length: COUNTS[kind] }, (_, i) => `${kind}${i + 1}`);
}

const prose = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});

/** @param {string} id */
const kindOf = (id) => Object.keys(COUNTS).find((kind) => id.startsWith(kind)) ?? id;

/**
 * The costs by effect type.
 * @param {Raw} raw
 */
function effectsOf(raw) {
  const tome = Object.values(/** @type {Record<string, Cells>} */ (raw["tomeCostGrid"] ?? {}));
  const rows = tome.length > 0 ? tome : Object.values(/** @type {Record<string, Cells>} */ (raw["costGrid"] ?? {}));
  const names = tome.length > 0 ? EFFECT_IDS : RULEBOOK_IDS;
  const levels = prose(raw, "effectProse");
  return rows.flatMap((row, i) => {
    const id = names[i];
    if (!id) return [];
    const kind = kindOf(id);
    return [{ id, kind, name: String(row["label"] ?? "").trim(), gp: row["gp"] ?? null, times: row["times"] ?? null, level: kind === "bonus" ? levels[`bonusLevel${id.slice(kind.length)}`] ?? null : null }];
  });
}

/**
 * What pricing an item by its effects takes.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleItemDesign(raw = {}) {
  const held = { ...prose(raw, "effectProse"), ...prose(raw, "tomeEffectProse"), ...prose(raw, "tomeConsumedProse"), ...prose(raw, "tomeCursedProse"), ...prose(raw, "tomeFormulaProse"), ...prose(raw, "tomeRechargeProse") };
  const caps = prose(raw, "tomeRarityProse");
  const quarters = held["moderateQuarters"];
  const has = Object.keys(held).length > 0;
  const tables = {
    effects: effectsOf(raw),
    implements: has ? IMPLEMENTS.map((id) => ({ id, least: held[`${id}Min`] ?? null, most: held[`${id}Max`] ?? null, casterLevel: held[`${id}Level`] ?? null })) : [],
    rarities: Object.keys(caps).length > 0 ? RARITIES.map((id) => ({ id, most: caps[`${id}Gp`] ?? null, pages: held[`${id}Pages`] ?? null, worth: held[`${id}Worth`] ?? null })) : [],
    rules: has ? [{ id: "rules", ...Object.fromEntries(RULES.map((key) => [key, held[key] ?? null])), moderate: typeof quarters === "number" ? quarters / QUARTERS : null }] : [],
  };
  return Object.fromEntries(Object.entries(tables).flatMap(([id, rows]) => (rows.length > 0 ? [[id, { rows }]] : [])));
}
