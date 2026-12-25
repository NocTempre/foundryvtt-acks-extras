// @ts-check
/**
 * Stage 2 transform: a stored magic-item row to what its scroll or map holds,
 * read at the places the extraction map states
 * (`table-extractions-item-contents.mjs`) and nowhere else.
 */
import { hoardTokenRuns } from "./hoard-cells.mjs";
import { parseDice } from "../../treasure/hoard-logic.mjs";

/**
 * @typedef {{n?: number, noun?: {from: number, to: number}, plural?: boolean, levels?: number, ritual?: number | true, types?: {from: number, to: number}, times?: number, count?: number, mask?: string, notArcane?: boolean}} Places
 * @typedef {{kind: "scroll" | "map", name: string, count?: string, levels?: number, ritual?: number | null, types?: string[], times?: number}} Holds
 */

/** A treasure type as a page names one: a single capital. */
const isType = (/** @type {string} */ token) => /^[A-Z]$/u.test(token);
const isWhole = (/** @type {string} */ token) => /^\d+$/u.test(token);

/** @type {(places: Places) => number[]} */
const typePlaces = ({ types }) => (types ? Array.from({ length: types.to - types.from }, (_, i) => types.from + i) : []);

/**
 * What is wrong with the places stated for a row; empty when it reads. Every
 * figure and every single letter of the cell must be stated, so places cut for
 * another printing never read a shifted one.
 * @param {string} text
 * @param {Places} places
 * @returns {string[]}
 */
export function contentProblems(text, places) {
  if (!places.noun) return [];
  const tokens = hoardTokenRuns(text).map((run) => run.token);
  if (tokens.length !== places.n) return [`${tokens.length} tokens, not ${places.n}`];
  const { levels, ritual, times, count } = places;
  const types = typePlaces(places);
  const whole = [levels, ritual, times].filter((i) => typeof i === "number");
  const at = (/** @type {number} */ i) => tokens[i] ?? "";
  const problems = [
    ...whole.filter((i) => !isWhole(at(i))).map((i) => `token ${i} is not a whole figure`),
    ...types.filter((i) => !isType(at(i))).map((i) => `token ${i} is not a treasure type`),
    ...(typeof count !== "number" || parseDice(at(count)) ? [] : [`token ${count} is not a throw`]),
  ];
  const read = new Set([...whole, ...types, count]);
  tokens.forEach((token, i) => {
    if (!read.has(i) && (/^\d/u.test(token) || isType(token))) problems.push(`token ${i} is a fact nothing reads`);
  });
  return problems;
}

/**
 * The fields a row's stated places give its band: `holds` for a scroll or a
 * map, `mask` for a hidden clue, `notArcane` for a language. Empty where none
 * is stated or the places do not read.
 * @param {string} text the row's item as stored
 * @param {Places | undefined} places
 * @returns {{holds?: Holds, mask?: string, notArcane?: boolean}}
 */
export function contentFields(text, places) {
  if (!places || contentProblems(text, places).length > 0) return {};
  const { noun, plural, levels, ritual, types, times, count, mask, notArcane } = places;
  if (!noun) return { ...(mask ? { mask } : {}), ...(notArcane ? { notArcane } : {}) };
  const tokens = hoardTokenRuns(text).map((run) => run.token);
  const at = (/** @type {number} */ i) => tokens[i] ?? "";
  const name = tokens.slice(noun.from, noun.to).join(" ");
  return {
    holds: {
      kind: types ? "map" : "scroll",
      name: plural ? name.slice(0, -1) : name,
      ...(count === undefined ? {} : { count: at(count) }),
      ...(levels === undefined ? {} : { levels: Number(at(levels)) }),
      ...(ritual === undefined ? {} : { ritual: ritual === true ? null : Number(at(ritual)) }),
      ...(types ? { types: typePlaces(places).map(at) } : {}),
      ...(times === undefined ? {} : { times: Number(at(times)) }),
    },
  };
}
