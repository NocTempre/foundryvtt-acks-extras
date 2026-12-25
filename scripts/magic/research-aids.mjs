// @ts-check
/**
 * What a proficiency or a power adds to a research project (RR p. 390): a
 * bonus on the throw and a share more of the day's rate. Which one helps which
 * project is the procedure; every size is read from the imported passages, and
 * one not read adds nothing and is named as unread. Pure: the caller says what
 * the character holds and what the project's subject is.
 */

/**
 * @typedef {{id: string, throw: number | null, rate: number | null, level?: number | null}} Aid what one ability adds; `rate` is a percentage, `level` the caster levels it adds to who may do the work
 * @typedef {{types?: Iterable<string>, potion?: boolean}} Subject the spell types of a project's subject, and whether it is a potion
 * @typedef {Record<string, number | null | undefined>} Figures
 */

/** The spell types each school's ability helps with, and the kind of creature project two of them help too. */
const SCHOOLS = Object.freeze({
  death: { types: ["death"], kind: "necromancy" },
  protection: { types: ["protection"], kind: "" },
  summoning: { types: ["summoning"], kind: "" },
  enchantment: { types: ["enchantment", "illusion"], kind: "" },
  transmogrification: { types: ["transmogrification"], kind: "crossbreed" },
});

/** The proficiencies taken in ranks, by the name a sheet holds them under. */
export const RANKED_AIDS = Object.freeze(/** @type {Record<string, string>} */ ({ engineering: "Magical Engineering", alchemy: "Alchemy" }));

/** The abilities held or not held, each by how its name on a sheet opens: a proficiency, or the class power that is the same (JJ pp. 311-324). */
export const HELD_AIDS = Object.freeze(/** @type {Record<string, RegExp>} */ ({
  lore: /^loremastery\b/iu,
  death: /^(?:black lore|secrets of the dark arts)\b/iu,
  protection: /^bright lore\b/iu,
  summoning: /^(?:mastery of conjuration|conjure dark powers)\b/iu,
  enchantment: /^mastery of (?:enchantments?|domination and deception)\b/iu,
  transmogrification: /^(?:transmogrification|grotesque arts of transformation)\b/iu,
}));

/** @type {(tables: unknown) => Figures} */
const figuresOf = (tables) => /** @type {{aids?: Figures} | null} */ (tables)?.aids ?? {};

/**
 * The rank of alchemy a potion is worked at: the character's own, held to the highest the imported passage gives figures for.
 * @param {Subject} subject
 * @param {(id: string) => number} rankOf
 * @param {unknown} tables
 * @returns {number}
 */
function alchemyRank(subject, rankOf, tables) {
  if (subject.potion !== true) return 0;
  const own = rankOf("alchemy");
  const read = Object.entries(figuresOf(tables)).filter(([key, value]) => key.startsWith("alchemyLevel") && value !== null).map(([key]) => Number(key.slice("alchemyLevel".length)));
  return read.length === 0 ? own : Math.min(own, Math.max(...read));
}

/**
 * The aids of the school abilities a project's subject answers to.
 * @param {string} kind
 * @param {Subject} subject
 * @returns {string[]}
 */
function schoolsOf(kind, subject) {
  const types = new Set(subject.types);
  return Object.entries(SCHOOLS).filter(([, school]) => school.kind === kind || school.types.some((type) => types.has(type))).map(([id]) => id);
}

/**
 * What a character's abilities add to a project.
 * @param {string} kind the project's, or any word for a research throw made outside one
 * @param {Subject} subject
 * @param {(id: string) => number} rankOf how many ranks of an ability the character holds
 * @param {unknown} tables
 * @param {number | null} [level] the character's own caster level, null while it is not read
 * @returns {Aid[]}
 */
export function researchAids(kind, subject, rankOf, tables, level = null) {
  const read = (/** @type {string} */ key) => figuresOf(tables)[key] ?? null;
  // An ability that stands for a caster level adds its bonus only to a caster already past it.
  const beyond = (/** @type {string} */ key, spare = 0) => level === null || level + spare > (read(key) ?? 0);
  const times = (/** @type {number | null} */ each, /** @type {number} */ ranks) => (each === null ? null : each * ranks);
  /** @type {Aid[]} */
  const aids = [];
  const engineering = rankOf("engineering");
  if (engineering > 0) aids.push({ id: "engineering", throw: times(read("engineeringThrow"), engineering), rate: times(read("engineeringRate"), engineering) });
  const alchemy = alchemyRank(subject, rankOf, tables);
  if (alchemy > 0 && beyond(`alchemyLevel${alchemy}`)) aids.push({ id: "alchemy", throw: read(`alchemyThrow${alchemy}`), rate: read(`alchemyRate${alchemy}`) });
  if (kind === "identify" && rankOf("lore") > 0 && beyond("loreLevel", 1)) aids.push({ id: "lore", throw: read("loreThrow"), rate: read("loreRate") });
  for (const id of schoolsOf(kind, subject)) if (rankOf(id) > 0) aids.push({ id, throw: read(`${id}Throw`), rate: read(`${id}Rate`), level: read(`${id}Level`) });
  return aids;
}

/**
 * The caster level an ability lets its holder do a project as: an alchemist's brewing, a loremaster's identifying.
 * @param {string} kind
 * @param {Subject} subject
 * @param {(id: string) => number} rankOf
 * @param {unknown} tables
 * @returns {number | null} null where no ability stands for a level
 */
export function levelStoodFor(kind, subject, rankOf, tables) {
  const alchemy = alchemyRank(subject, rankOf, tables);
  const key = alchemy > 0 ? `alchemyLevel${alchemy}` : "loreLevel";
  if (alchemy === 0 && (kind !== "identify" || rankOf("lore") === 0)) return null;
  return figuresOf(tables)[key] ?? null;
}

/**
 * What the aids add to the throw together.
 * @param {unknown} aids `researchAids`
 */
export const aidThrow = (aids) => /** @type {Aid[]} */ (aids).reduce((sum, aid) => sum + (aid.throw ?? 0), 0);

/**
 * What the aids multiply a day's rate by.
 * @param {unknown} aids `researchAids`
 */
export const aidRate = (aids) => 1 + /** @type {Aid[]} */ (aids).reduce((sum, aid) => sum + (aid.rate ?? 0), 0) / 100;
