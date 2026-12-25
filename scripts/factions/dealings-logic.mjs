// @ts-check
/**
 * What an organisation's dealings work out to, with no document read: whom it
 * turns away, what counts toward an applicant's throw, and what a total means.
 * Every figure is the organisation's own, typed by a Judge or read by an import.
 */

/** What a line of its services does: nothing by itself, buys goods, carries them, or turns people away. */
export const SERVICES = Object.freeze(["", "buy", "carry", "refuse"]);
export const WAIT_UNITS = Object.freeze(["day", "week", "month"]);
/** What may count toward the throw: always, on the Judge's word, or read off the applicant, the party or the gift. */
export const PART_KINDS = Object.freeze(["always", "asked", "ability", "spell", "skill", "class", "party", "gift"]);
/** What a row of the table of outcomes leads to: nothing by itself, in, in after a wait, or turned down. */
export const OUTCOMES = Object.freeze(["", "admit", "wait", "refuse"]);

/** @typedef {{does: string, text: string, note: string, page: string, percent: number | null, friendPercent: number | null, alignment: string, classes: string, hidden: boolean}} Service */
/** @typedef {{kind: string, label: string, key: string, alignment: string, rank: number, each: boolean, value: number | null}} Part */
/** @typedef {{at: number, does: string, wait: string, waitUnit: string}} Outcome */
/** @typedef {{who: string, fee: number | null, wait: string, waitUnit: string, call: string, title: string, page: string, hidden: boolean, dice: string, target: number | null, tableUuid: string, parts: Part[], outcomes: Outcome[]}} Joining */
/** @typedef {{text: string, figure: string, page: string, hidden: boolean}} Duty */
/** @typedef {{uuid: string, name: string, paid: number | null, gift: number | null, counted: number[], readyAt: number | null, passed: boolean}} Applicant */
/** @typedef {{services: Service[], joining: Joining, duties: Duty[], applicants: Applicant[]}} Dealings */
/** @typedef {{alignment: string, classes: string[], party: {name: string, alignment: string}[], ability: (key: string) => number, spell: number, rank: (name: string) => number}} Facts what is read off one person */

/** @param {string} text a list with commas */
export const listed = (text) => text.split(",").map((one) => one.trim()).filter(Boolean);

const plainName = (/** @type {string} */ name) => name.trim().toLowerCase();
const anyOf = (/** @type {string} */ wanted, /** @type {string[]} */ held) => {
  const names = new Set(held.map(plainName));
  return listed(wanted).some((name) => names.has(plainName(name)));
};

/**
 * Whether a line that turns people away turns this one away: every condition it states has to hold.
 * @param {Service} service
 * @param {Facts} person
 */
export function turnsAway({ does, alignment, classes }, person) {
  if (does !== "refuse" || !(alignment || listed(classes).length)) return false;
  return (!alignment || alignment === person.alignment) && (!listed(classes).length || anyOf(classes, person.classes));
}

/** @type {Record<string, (part: Part, person: Facts, gift: number) => number>} What each kind of part reads. */
const READ = {
  ability: ({ key }, person) => person.ability(key),
  spell: (_part, person) => person.spell,
  skill: ({ key, rank, each, value }, person) => {
    const past = Math.max(0, ...listed(key).map((name) => person.rank(name) - rank + 1));
    return (each ? past : Math.min(past, 1)) * (value ?? 0);
  },
  class: ({ key, value }, person) => (anyOf(key, person.classes) ? value ?? 0 : 0),
  party: ({ key, alignment, value }, { party }) => (anyOf(key, party.filter((one) => !alignment || one.alignment === alignment).map(({ name }) => name)) ? value ?? 0 : 0),
  gift: ({ value }, _person, gift) => (value ? Math.floor(gift / value) : 0),
};

/**
 * What each part comes to for one applicant, in the order they stand.
 * @param {Part[]} parts
 * @param {Facts} person
 * @param {Pick<Applicant, "gift" | "counted">} applicant
 */
export const countedParts = (parts, person, { gift, counted }) => parts.map((part, index) => {
  const on = part.kind !== "asked" || counted.includes(index);
  return { index, label: part.label, asked: part.kind === "asked", on, value: on ? READ[part.kind]?.(part, person, gift ?? 0) ?? part.value ?? 0 : 0 };
});

/** @param {Joining} joining whether anything is thrown for */
export const isThrownFor = ({ target, tableUuid }) => target !== null || Boolean(tableUuid);

/** @param {Joining} joining whether a way in is set at all */
export const hasWayIn = (joining) => isThrownFor(joining) || joining.fee !== null || Boolean(joining.who || joining.wait);

/**
 * The place, from 1, of the row a total falls on; a total past either end falls on the end.
 * @param {[number, number][]} ranges in the table's order, lowest first
 * @param {number} total
 */
export function rowAt(ranges, total) {
  const at = ranges.findIndex(([, to]) => total <= to);
  return at === -1 ? ranges.length : at + 1;
}

/**
 * A share of a worth in gold, to the copper.
 * @param {number} worth
 * @param {number | null} percent
 */
export const shareOf = (worth, percent) => Math.round(worth * (percent ?? 0)) / 100;
