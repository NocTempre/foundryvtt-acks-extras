// @ts-check
/**
 * The arithmetic of the vagaries of peace (VOP 1-9): the numbered choices an
 * entry's own sentences offer, a share of a domain's families, who of a court
 * is meant, and which vagaries count in the month a domain has open. The words
 * and figures are handed in off the imported table. Foundry-free.
 */

/** @typedef {import("./vagary-logic.mjs").Force} Force */
/** @typedef {import("./vagary-logic.mjs").Vagary} Vagary */
/** @typedef {{min: number, max: number, text: string}} Choice */
/** @typedef {{die: string, less: string, choices: Choice[]}} ChoiceList A die and what each face of it means; `less` is the die that stops short of its last, the same die where only one opens the list. */

/** The effects a domain's own month counts, rather than its troops or its markets. */
const MONTH_EFFECTS = Object.freeze(/** @type {const} */ (["baseMorale", "moraleRoll"]));

/** @type {(formula: string) => string} A die printed with "!", which is thrown again and added at its top face, as Foundry writes it. */
export const diceOf = (formula) => formula.replaceAll("!", "x");

/** Where a list of choices starts: a die, a colon or a full stop, and its face 1. */
const OPENER = /(?<die>\d*d\d+)(?:[^\d.;:][^.;:]*)?[.:]\s*(?:on )?(?=1[\d\s]*[–,-])/giu;

/**
 * The choices listed from a place in a text, one face after another.
 * @param {string} text
 * @param {number} from
 * @param {number} faces
 * @returns {Choice[]} none where the faces do not run from 1 to the die's last
 */
function listedFrom(text, from, faces) {
  /** @type {Choice[]} */
  const choices = [];
  let rest = text.slice(from);
  for (let next = 1; next <= faces;) {
    const head = new RegExp(`^(?:on )?${next}(?:\\s*-\\s*(?<last>\\d+))?\\s*[–,-]?\\s*`, "iu").exec(rest);
    if (!head) return [];
    const max = Number(head.groups?.["last"] ?? next);
    if (max < next) return [];
    rest = rest.slice(head[0].length);
    const end = max >= faces ? /\.(?=\s|$)|$/u.exec(rest) : new RegExp(`[,;]\\s*(?=(?:on )?${max + 1}(?:\\s*-\\s*\\d|\\s*[–,-]|\\s[a-z]))`, "iu").exec(rest);
    if (!end) return [];
    choices.push({ min: next, max, text: rest.slice(0, end.index).trim() });
    rest = rest.slice(end.index + end[0].length);
    next = max + 1;
  }
  return choices;
}

/**
 * Every numbered list of choices a text states, each with its die. Of two dice that open one list the later stands.
 * @param {string} text
 * @returns {ChoiceList[]}
 */
export function choicesIn(text) {
  /** @type {Map<number, ChoiceList>} */
  const lists = new Map();
  /** @type {Map<number, string>} A die no list ran to the end of, by where its list starts. */
  const less = new Map();
  for (let at = 0; at < text.length;) {
    OPENER.lastIndex = at;
    const found = OPENER.exec(text);
    if (!found) break;
    const from = found.index + found[0].length;
    const die = found.groups?.["die"] ?? "";
    const choices = listedFrom(text, from, Number(/\d+$/u.exec(die)?.[0]));
    if (choices.length > 0) lists.set(from, { die, less: lists.get(from)?.less ?? less.get(from) ?? die, choices });
    else less.set(from, die);
    at = found.index + die.length;
  }
  return [...lists.values()];
}

/** @type {(list: ChoiceList, thrown: number) => Choice | null} */
export const choiceAt = ({ choices }, thrown) => choices.find(({ min, max }) => min <= thrown && thrown <= max) ?? null;

/**
 * The entry a choice's words name first, null for a choice that is no other vagary.
 * @template {{name: string}} V
 * @param {string} words
 * @param {V[]} entries
 * @returns {V | null}
 */
export const entryNamed = (words, entries) => entries.filter(({ name }) => words.toLowerCase().startsWith(name.toLowerCase())).toSorted((a, b) => b.name.length - a.name.length)[0] ?? null;

/** @type {(list: ChoiceList, entries: {name: string}[]) => boolean} Whether a list's choices are vagaries to come. */
export const leadsOn = ({ choices }, entries) => choices.length > 0 && choices.every(({ text }) => entryNamed(text, entries) !== null);

/** @type {(families: number, rolled: number | null, per: number | null) => number | null} So many of each so many families, whole families and never more than there are. */
export const shareOf = (families, rolled, per) => (rolled === null || !per ? null : Math.min(families, Math.round((families * rolled) / per)));

/**
 * Whether a vagary counts in the open month: it began by the month's start or by now, and was not over as the month began.
 * @param {Force} force
 * @param {{since: number, now: number}} month
 */
export const countsIn = ({ from, until }, { since, now }) => from <= Math.max(since, now) && (until === null || until > since);

/** @type {(force: Force) => boolean} Whether a vagary moves its domain's month. */
export const movesMonth = ({ effects }) => MONTH_EFFECTS.some((key) => typeof effects[key] === "number");

/**
 * What one figure comes to over the vagaries that count in the open month.
 * @param {Force[]} rows
 * @param {{since: number, now: number}} month
 * @param {(typeof MONTH_EFFECTS)[number]} key
 */
export const monthSum = (rows, month, key) => rows.filter((row) => countsIn(row, month)).reduce((sum, { effects }) => sum + (effects[key] ?? 0), 0);

/**
 * Which of the next throw's two dice stands: what the prophecies that wait for it come to, null for one die.
 * @param {Force[]} rows
 * @returns {"better" | "worse" | null}
 */
export function foretold(rows) {
  const sum = rows.reduce((n, { effects }) => n + (effects["nextPeace"] ?? 0), 0);
  if (sum === 0) return null;
  return sum > 0 ? "better" : "worse";
}

/** @type {(row: Force) => boolean} Whether a prophecy waits for the next throw. */
export const foretells = ({ effects }) => typeof effects["nextPeace"] === "number";

/**
 * A threat that is hushed up or paid off with somebody else: gone, or back after so many months and heavier by so much.
 * @param {Force[]} rows
 * @param {string} does
 * @param {{back: number | null, worse: number}} how `back` is when it returns, null for never
 * @returns {Force[]}
 */
export const settledBy = (rows, does, { back, worse }) => rows.flatMap((row) => {
  if (row.does !== does) return [row];
  return back === null ? [] : [{ ...row, from: back, effects: { ...row.effects, moraleRoll: (row.effects["moraleRoll"] ?? 0) - worse } }];
});
