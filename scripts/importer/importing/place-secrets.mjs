// @ts-check
/* global foundry */
/**
 * What a book prints for a Judge's own pages: who of a place wakes again after
 * a death, its hidden ways out, the pages each is played by, and the deeds a
 * body is watched for. Each answers with what is still blank on the document
 * held, so what a Judge set stands.
 */

/** @typedef {import("../transforms/unrest-records.mjs").Span & {entry: string}} Phrase a run of words of an entry's text */
/** @typedef {{label: Phrase, cite: string}} TrackerRow what a body's hidden standing is called, and the pages it is played by */
/** @typedef {{from: Phrase, to: Phrase, toPlace?: string, how: Phrase}} StatedWay a hidden way out; `toPlace` is the place of the book at its end */
/** @typedef {{wake: string, returns: string[], ways: StatedWay[], cites: Record<string, string>}} SecretsRow where a place's dead wake and who of them do, by id, its hidden ways out and the pages of each */
/** @typedef {{text: string, act?: string, offer?: string}} Deed */
/** @typedef {{uuid: string, name: string}} Found */
/** @typedef {{find: (id: string) => Promise<Found|null>, say: (phrase: Phrase) => Promise<string>}} Reads the document of a cookbook id, and a phrase in words */

/**
 * The fields of a place its printed secrets still fill.
 * @param {{returns?: {wakeUuid?: string, rows?: unknown[]}, ways?: unknown[], cites?: Record<string, string>}} held
 * @param {SecretsRow} stated
 * @param {Reads} reads
 * @returns {Promise<Record<string, object>>}
 */
export async function secretsPatch({ returns = {}, ways = [], cites = {} }, stated, { find, say }) {
  const uuidOf = async (id = "") => (id ? (await find(id))?.uuid : null) ?? "";
  /** @type {Record<string, unknown>} */
  const back = {};
  if (!returns.wakeUuid) back["wakeUuid"] = await uuidOf(stated.wake);
  if (!returns.rows?.length) {
    const found = await Promise.all(stated.returns.map((id) => find(id)));
    back["rows"] = found.flatMap((person) => (person ? [{ uuid: person.uuid, name: person.name, won: false, diedAt: null }] : []));
  }
  /** @type {Record<string, object>} */
  const patch = { returns: back, cites: Object.fromEntries(Object.entries(stated.cites).filter(([page]) => !cites[page])) };
  if (!ways.length) {
    patch["ways"] = await Promise.all(stated.ways.map(async ({ from, to, toPlace, how }) => ({
      id: foundry.utils.randomID(), from: await say(from), fromUuid: "", to: await say(to), toUuid: await uuidOf(toPlace), how: await say(how), foundBy: [],
    })));
  }
  return Object.fromEntries(Object.entries(patch).filter(([, part]) => Object.keys(part).length));
}

/**
 * The deeds a body still takes from the printed list: all of them where it holds none, else the choice each is tied
 * to and when it is offered, where no deed held says so. Null where nothing is left to fill.
 * @param {Deed[]} held
 * @param {Deed[]} printed
 * @returns {Deed[]|null}
 */
export function deedsLeft(held, printed) {
  if (!held.length) return printed.length ? printed : null;
  const blank = /** @type {const} */ (["act", "offer"]).filter((key) => held.every((deed) => !deed[key]) && printed.some((deed) => deed[key]));
  const tied = held.map((deed) => ({ ...deed, ...Object.fromEntries(blank.map((key) => [key, printed.find(({ text }) => text === deed.text)?.[key] ?? ""])) }));
  return tied.some((deed) => blank.some((key) => deed[key])) ? tied : null;
}
