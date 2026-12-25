// @ts-check
/**
 * What making a creature by research takes (RR 394-397) and what an experiment
 * gains and risks (RR 408-420), from the staging records of the `creations` and
 * `experiments` documents: keyed rows, editable and open to rows a Judge adds.
 * The figures and the sentences are the page's; which kind of project a row is
 * for follows the order the page prints them in.
 */

/** The documents the tables join. */
export const CREATIONS_DOC_ID = "creations";
export const EXPERIMENTS_DOC_ID = "experiments";

/** @typedef {string | number | null | undefined} Cell */
/** @typedef {Record<string, Cell>} Cells */
/** @typedef {Record<string, Record<string, Cells> | Cells | undefined>} Raw */

/** The passages each kind of creature project is read from, the later over the earlier. */
const PASSAGES = Object.freeze({
  design: ["designProse"],
  construct: ["constructProse"],
  crossbreed: ["progenitorProse", "crossbreedProse"],
  necromancy: ["undeadProse", "necromancyProse"],
});

/** The figures of a creature project, blank where its passage prints none. */
const FIGURES = Object.freeze(["level", "craftLevel", "hdTimes", "hdGp", "minorGp", "majorGp", "raise", "raisePer", "unwillingRaise", "bonusPer", "bonus", "bonusCap", "sample", "majors", "minorsPerMajor"]);

/** The kinds of project the page lists its breakthroughs by, in its order. */
const RESULT_KINDS = Object.freeze(["item", "crossbreed", "design", "construct", "necromancy", "spell", "ritual"]);

/** The mishap table of each kind of project; a ritual cast shares the magic item's. */
const MISHAPS = Object.freeze({ design: "designMishapGrid", construct: "constructMishapGrid", crossbreed: "crossbreedMishapGrid", item: "itemMishapGrid", necromancy: "necromancyMishapGrid", spell: "spellMishapGrid" });

/** The kinds whose mishaps also send their maker to the spell signatures. */
const SIGNED = Object.freeze(["design", "item", "spell"]);

/** The columns of the degrees a breakthrough or a mishap comes in, mildest first. */
const DEGREES = Object.freeze(["first", "second", "third"]);

/** The advantages an experimenter picks from. */
const ADVANTAGES = Object.freeze(["haste", "efficiency", "insight", "lore"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [CREATIONS_DOC_ID]: { projects: ["designProse", "constructProse", "progenitorProse", "crossbreedProse", "undeadProse", "necromancyProse"] },
  [EXPERIMENTS_DOC_ID]: {
    ability: "abilityProse",
    advantages: "advantageProse",
    methods: ["methodGrid", "assistantProse"],
    degrees: "degreeGrid",
    results: ["resultGrid", "resultFigures"],
    mishaps: [...Object.values(MISHAPS), ...Object.keys(MISHAPS).map((kind) => `${kind}MutationDice`), ...SIGNED.map((kind) => `${kind}SignatureDice`)],
    mutations: "mutationGrid",
    signatures: "signatureGrid",
    abilities: "abilityGrid",
  },
});

/**
 * A grid's rows in print order.
 * @param {Raw} raw
 * @param {string} id
 */
const rowsOf = (raw, id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/** @param {Cell} value */
const words = (value) => String(value ?? "").trim();

/**
 * Tables that hold a row.
 * @param {Record<string, object[]>} tables
 * @returns {Record<string, object>}
 */
const filled = (tables) => Object.fromEntries(Object.entries(tables).flatMap(([id, rows]) => (rows.length > 0 ? [[id, { rows }]] : [])));

/**
 * What each kind of creature project takes.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleCreations(raw = {}) {
  const projects = Object.entries(PASSAGES).flatMap(([id, from]) => {
    /** @type {Cells} */
    const read = Object.fromEntries(from.flatMap((table) => Object.entries(/** @type {Cells} */ (raw[table] ?? {}))));
    return Object.keys(read).length > 0 ? [{ id, ...Object.fromEntries(FIGURES.map((key) => [key, read[key] ?? null])) }] : [];
  });
  return filled({ projects });
}

/**
 * The rows of a table thrown on one die: the figure, and the sentence beside it.
 * @param {Raw} raw
 * @param {string} table
 */
const effects = (raw, table) => rowsOf(raw, table).map((row) => ({ id: `n${words(row["label"])}`, roll: Number(row["label"]), text: words(row["words"]) }));

/**
 * What a breakthrough gives each kind of project. A count is kept where it counts abilities thrown for or a design's Hit Dice, and a fraction of a level is left to the words.
 * @param {Raw} raw
 */
function resultsOf(raw) {
  const figures = rowsOf(raw, "resultFigures");
  return rowsOf(raw, "resultGrid").flatMap((row, i) => {
    const id = RESULT_KINDS[i];
    if (!id) return [];
    /** @type {Cells} */
    const cells = {};
    for (const degree of DEGREES) {
      const dice = words(figures[i]?.[`${degree}Dice`]);
      const count = dice || id === "design" ? figures[i]?.[`${degree}Count`] ?? null : null;
      Object.assign(cells, { [degree]: words(row[degree]), [`${degree}Count`]: count, [`${degree}Dice`]: dice });
    }
    return [{ id, name: words(row["label"]), ...cells }];
  });
}

/**
 * The mishaps of every kind: each degree's sentence, and the dice it sends its maker to another table with, "" where it sends to none.
 * @param {Raw} raw
 */
const mishapsOf = (raw) => Object.entries(MISHAPS).flatMap(([kind, table]) => {
  const sent = { Mutation: rowsOf(raw, `${kind}MutationDice`), Signature: rowsOf(raw, `${kind}SignatureDice`) };
  return rowsOf(raw, table).map((row) => {
    /** @type {Cells} */
    const cells = {};
    for (const degree of DEGREES) {
      cells[degree] = words(row[degree]);
      for (const [to, rows] of Object.entries(sent)) cells[`${degree}${to}`] = words(rows.find(({ label }) => label === row["label"])?.[`${degree}Dice`]);
    }
    return { id: `${kind}-${words(row["label"])}`, kind, roll: Number(row["label"]), ...cells };
  });
});

/**
 * What an experiment gains and risks.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleExperiments(raw = {}) {
  const gains = /** @type {Cells | undefined} */ (raw["advantageProse"]);
  const skill = /** @type {Cells | undefined} */ (raw["abilityProse"]);
  const aides = /** @type {Cells | undefined} */ (raw["assistantProse"]);
  return filled({
    ability: skill ? [{ id: "experimenting", levels: skill["levels"] ?? null, failMax: skill["failMax"] ?? null }] : [],
    advantages: gains ? ADVANTAGES.map((id) => ({ id, value: gains[id] ?? null })) : [],
    methods: rowsOf(raw, "methodGrid").map((row, i) => ({ id: `method${i + 1}`, degree: i + 1, name: words(row["label"]), advantages: row["advantages"] ?? null, mishap: words(row["mishap"]), assistant: words(aides?.[`mishap${i}`]), level: row["level"] ?? null })),
    degrees: rowsOf(raw, "degreeGrid").map((row, i) => ({ id: `degree${i + 1}`, degree: i + 1, name: words(row["label"]), over: row["over"] ?? null, level: row["level"] ?? null })),
    results: resultsOf(raw),
    mishaps: mishapsOf(raw),
    mutations: effects(raw, "mutationGrid"),
    signatures: effects(raw, "signatureGrid"),
    abilities: effects(raw, "abilityGrid"),
  });
}
