// @ts-check
/** What is read of a place's research outside its tab: the projects a character is on, and a run of days as text. */

/**
 * @typedef {{id: string, status: string, researcher: string, assistants: string[], subject: {name: string}}} Project
 * @typedef {{locationUuid: string, locationName: string, id: string, name: string, role: "researcher" | "assistant"}} Link
 */

/**
 * The open projects an actor is on, across locations, as its sheet links to them. The answer is derived, so nothing is
 * written on the character.
 * @param {{location: {uuid: string, name: string}, projects: Project[]}[]} entries
 * @param {string | undefined} uuid
 * @returns {Link[]}
 */
export function linksFor(entries, uuid) {
  /** @type {Link[]} */
  const out = [];
  for (const { location, projects } of entries) {
    for (const { id, status, researcher, assistants, subject } of projects) {
      const leads = researcher === uuid;
      if (status !== "open" || (!leads && !assistants.includes(uuid ?? ""))) continue;
      out.push({ locationUuid: location.uuid, locationName: location.name, id, name: subject.name, role: leads ? "researcher" : "assistant" });
    }
  }
  return out;
}

/**
 * A list of days as text, runs joined: `[3, 4, 5, 9]` reads "3–5, 9". Each day counts once, in order.
 * @param {unknown} days
 * @returns {string}
 */
export function daysText(days) {
  /** @type {[number, number][]} */
  const runs = [];
  for (const day of [...new Set(/** @type {number[]} */ (days))].toSorted((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last?.[1] === day - 1) last[1] = day;
    else runs.push([day, day]);
  }
  return runs.map(([from, to]) => (to > from ? `${from}–${to}` : String(from))).join(", ");
}
