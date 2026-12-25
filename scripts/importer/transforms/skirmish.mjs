// @ts-check
/**
 * The tables a skirmish is fought by (SKS 2-8), from the staging records of the
 * `skirmish` document. Which formations, sizes and figures there are is the
 * procedure; every measure, count, cost and share is the page's. A figure not
 * read is blank.
 */

/** The document the tables join. */
export const SKIRMISH_DOC_ID = "skirmish";

const FORMATIONS = Object.freeze(["footProse", "mountedProse"]);
const SIZES = Object.freeze(["whenProse", "unitProse", "meleeProse"]);
const SENTENCES = Object.freeze(["whenProse", "heroProse", "ordersProse", "actsProse", "meleeProse"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [SKIRMISH_DOC_ID]: { formations: FORMATIONS, sizes: SIZES, figures: SENTENCES } });

/** @typedef {Record<string, unknown>} Said */

/** Each formation, and the one whose paragraph gives its figures: two kinds share one, and the article gives a flyer none. */
const SHAPES = Object.freeze({ irregularFoot: "formedFoot", looseFoot: "looseFoot", formedFoot: "formedFoot", phalanxFoot: "phalanxFoot", irregularMounted: "looseMounted", looseMounted: "looseMounted", formedMounted: "formedMounted", flyer: "" });

const BODIES = Object.freeze(["man", "large", "huge"]);

const FIGURES = Object.freeze([
  "combatants", "heroLevel", "heroDice", "heroicBonus", "heroicPer", "reachPer", "orderCost", "extraCost", "lieutenantLess", "leastCost",
  "driftFeet", "driftPer", "readyRanks", "cleaveOver", "cleaveLess", "cleaveGain", "advanceFeet", "dressShare", "dressFeet", "moraleFelled", "moraleShare",
]);

/**
 * One formation's row. Where its paragraph gives one figure for a square, as deep as it is wide, that figure stands for both.
 * @param {Said} said
 * @param {[id: string, from: string]} formation
 */
function formationOf(said, [id, from]) {
  const of = (/** @type {string} */ key) => {
    const value = from === "" ? undefined : said[`${from}${key}`];
    return typeof value === "number" ? value : null;
  };
  const [abreast, abreastPer] = [of("Abreast"), of("AbreastPer")];
  return { id, sideFeet: of("Side"), behindFeet: of("Behind"), frontFeet: of("Front"), depthFeet: of("Depth"), abreast, abreastPer, ranks: of("Ranks") ?? abreast, ranksPer: of("RanksPer") ?? abreastPer };
}

/**
 * The engine tables from the raw ones, none for a table with nothing read.
 * @param {Said} [raw]
 * @returns {Record<string, object>}
 */
export function assembleSkirmish(raw = {}) {
  const read = (/** @type {readonly string[]} */ ids) => /** @type {Said} */ (Object.fromEntries(ids.flatMap((id) => Object.entries(raw[id] ?? {}))));
  const figure = (/** @type {Said} */ said, /** @type {string} */ key) => (typeof said[key] === "number" ? said[key] : null);
  const [shapes, bodies, said] = [read(FORMATIONS), read(SIZES), read(SENTENCES)];
  const sizes = BODIES.map((id) => ({ id, counts: id === "man" ? 1 : figure(bodies, `${id}Counts`), most: figure(bodies, `${id}Most`), felled: figure(bodies, `${id}Felled`) }));
  return {
    ...(Object.keys(shapes).length > 0 ? { formations: { rows: Object.entries(SHAPES).map((entry) => formationOf(shapes, entry)) } } : {}),
    ...(Object.keys(bodies).length > 0 ? { sizes: { rows: sizes } } : {}),
    ...(Object.keys(said).length > 0 ? { figures: { ...Object.fromEntries(FIGURES.map((key) => [key, figure(said, key)])), proneDice: typeof said["proneDice"] === "string" ? said["proneDice"] : "" } } : {}),
  };
}
