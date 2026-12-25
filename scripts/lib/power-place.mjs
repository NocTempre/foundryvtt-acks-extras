// @ts-check
/**
 * Places of power (JJ pp. 88-91): a Region behavior that says what a place is a
 * place of and how strong, and holds what it does as figures of its own. The
 * figures are filled from the `powerPlaces` table when the source or the rank is
 * set, and any of them may be typed over in the Region's own form. A cast, a
 * throw, a day's rest and a research throw read them off the ground a token
 * stands on, so no reader waits on a table.
 *
 * Of two places of one source the stronger counts, and places of different
 * sources all do.
 */
import { MODULE_ID } from "./constants.mjs";
import { actorAlignment, creatureKinds } from "./actor-read.mjs";
import { behaviorsUnder } from "./regions.mjs";
import { actorTokens, makeLoc } from "./util.mjs";

/** The Region behavior sub-type of a place of power. */
export const POWER_BEHAVIOR_TYPE = `${MODULE_ID}.powerPlace`;

/** The document and table the figures are filled from. */
export const POWER_DOC = "power";
export const POWER_TABLE = "powerPlaces";

const LANG_PREFIX = "ACKS-LIB.powerPlace";
const loc = makeLoc(LANG_PREFIX);

/** What a place may be a place of, and the table's word for it: the four elements share their rows. */
export const POWER_SOURCES = Object.freeze({ chaos: "evil", law: "good", air: "element", earth: "element", fire: "element", water: "element" });

/** How strong a place may be, weakest first. */
export const POWER_RANKS = Object.freeze(["minor", "major", "supreme"]);

/** The figures a place holds, and those it holds as words. */
export const POWER_FIGURES = Object.freeze(["deathLevels", "healingLevels", "ownLevels", "otherLevels", "research", "creatures", "raisedHp", "raisedTimes", "restHp", "enervation", "chance"]);
export const POWER_WORDS = Object.freeze(["every", "stays", "turning", "corruption"]);

const ELEMENTS = Object.freeze(["air", "earth", "fire", "water"]);
const DEATH = Object.freeze(["death", "necromancy"]);
const HEALING = Object.freeze(["healing", "protection"]);

/** @typedef {{source: keyof typeof POWER_SOURCES, rank: string} & Record<string, string | number | null>} Power what one behavior holds */
/** @typedef {Parameters<typeof actorTokens>[0]} Holder */
/** @typedef {NonNullable<Parameters<typeof behaviorsUnder>[0]>} Standing */

/**
 * A place in a few words: what it is of and how strong.
 * @param {Power} power
 * @returns {string}
 */
export const powerName = ({ source, rank }) => loc("name", { source: loc(`source.${source}`), rank: loc(`rank.${rank}`) });

/**
 * One figure of a place, or 0 where it holds none.
 * @param {Power} power
 * @param {string} key
 * @returns {number}
 */
const figure = (power, key) => (typeof power[key] === "number" ? power[key] : 0);

/**
 * The places of power a token stands in, one for each source.
 * @param {unknown} token a token document
 * @returns {Power[]}
 */
function powersUnder(token) {
  /** @type {Map<string, Power>} */
  const held = new Map();
  for (const { behavior } of behaviorsUnder(/** @type {Standing} */ (token), POWER_BEHAVIOR_TYPE)) {
    const power = /** @type {Power} */ (/** @type {{system: unknown}} */ (/** @type {unknown} */ (behavior)).system);
    const other = held.get(power.source);
    if (!other || POWER_RANKS.indexOf(power.rank) > POWER_RANKS.indexOf(other.rank)) held.set(power.source, power);
  }
  return [...held.values()];
}

/**
 * The places of power an actor stands in, by its own token or the one on the scene in view.
 * @param {unknown} actor
 * @returns {Power[]}
 */
export function powersOf(actor) {
  const body = /** @type {{token?: unknown} | null | undefined} */ (actor);
  const token = body?.token ?? actorTokens(/** @type {Holder} */ (actor)).find((one) => one.parent.isView);
  return token ? powersUnder(token) : [];
}

/** @typedef {{levels: string, schools?: ReadonlyArray<string>, elements?: ReadonlyArray<string>}} Reach */

/**
 * Which spells each of a place's level figures reaches.
 * @param {Power} power
 * @returns {Reach[]}
 */
const reachesOf = ({ source }) => [
  { levels: "deathLevels", schools: DEATH },
  { levels: "healingLevels", schools: HEALING },
  { levels: "ownLevels", elements: [source] },
  { levels: "otherLevels", elements: ELEMENTS.filter((one) => one !== source) },
];

/**
 * What the ground does to a caster's level, as the rows an ability would write (`spellcastingRows`).
 * @param {unknown} actor
 * @returns {object[]}
 */
export const powerCastRows = (actor) => powersOf(actor).flatMap((power) => reachesOf(power).flatMap(({ levels, schools = [], elements = [] }, index) => {
  const value = figure(power, levels);
  if (value === 0) return [];
  const id = `power:${power.source}`;
  const item = { id, name: powerName(power), flags: { [MODULE_ID]: { cookbook: { cite: loc("cite") } } } };
  return [{ item, spec: { type: "spellcastingMod", target: "casterLevel", schools, elements }, index, value, selections: [], ref: { id, provides: [] }, unverified: false }];
}));

/** @typedef {{effect: null, id: string, label: string, cite: string, sourceAlignment: null, part: {on: string, key: string, value: number}}} PowerEntry */

/**
 * What the ground adds to a creature of its own kind in a fight, as `rollModsOf` shapes an entry. Only the undead
 * are known by their type; whose sphere an elemental is from is the Judge's to say.
 * @param {unknown} actor
 * @returns {PowerEntry[]}
 */
export function powerRollEntries(actor) {
  const power = powersOf(actor).find((one) => one.source === "chaos" && figure(one, "creatures") !== 0);
  if (!power || !creatureKinds(/** @type {Actor.Implementation} */ (actor)).has("undead")) return [];
  return ["attack", "save", "damage", "ac"].map((on) => ({
    effect: null, id: `power:${power.source}`, label: powerName(power), cite: loc("cite"), sourceAlignment: null, part: { on, key: `power:${on}`, value: figure(power, "creatures") },
  }));
}

/**
 * The hit points a day of rest on this ground gives beyond the healing die, and the places that give them.
 * @param {unknown} token a token document
 * @returns {{points: number, name: string}}
 */
export function powerRest(token) {
  const giving = powersUnder(token).filter((power) => figure(power, "restHp") !== 0);
  return { points: giving.reduce((sum, power) => sum + figure(power, "restHp"), 0), name: giving.map((power) => powerName(power)).join(", ") };
}

/**
 * What the ground adds to a research throw on a subject of these schools and elements. A place of law helps the lawful alone.
 * @param {unknown} researcher an actor
 * @param {{schools: ReadonlyArray<string>, elements: ReadonlyArray<string>}} subject
 * @returns {number}
 */
export function powerResearch(researcher, { schools, elements }) {
  return powersOf(researcher).reduce((sum, power) => {
    if (power.source === "law" && actorAlignment(/** @type {Actor.Implementation} */ (researcher)) !== "lawful") return sum;
    const helps = new Map([["chaos", DEATH], ["law", HEALING]]).get(power.source) ?? [power.source];
    return [...schools, ...elements].some((one) => helps.includes(one.toLowerCase())) ? sum + figure(power, "research") : sum;
  }, 0);
}

/**
 * What a place does, a line for each figure it holds.
 * @param {Power} power
 * @returns {string[]}
 */
export function powerLines(power) {
  const signedText = (/** @type {number} */ n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
  const plain = new Set(["raisedTimes", "chance"]);
  const element = loc(`source.${power.source}`);
  return [
    ...POWER_FIGURES.flatMap((key) => (figure(power, key) === 0 ? [] : [loc(`line.${key}`, { n: plain.has(key) ? String(figure(power, key)) : signedText(figure(power, key)), element })])),
    ...POWER_WORDS.flatMap((key) => (power[key] ? [loc(`line.${key}`, { words: String(power[key]) })] : [])),
  ];
}
