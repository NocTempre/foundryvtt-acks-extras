// @ts-check
/** Where a faction's people stand, what their record adds up to, and what its staff costs, over plain data. */

/** @typedef {{uuid: string, name: string, level?: number, lowDays?: number | null}} Hand */
/** @typedef {{id: string, kind: string, phase: string, crew: Hand[], since: number | null, days: number | null}} Job */
/** @typedef {{id: string, uuid: string, name: string, since: number | null, days: number | null, sentence: string}} Held */
/** @typedef {{id: string, uuid: string, name: string, at: number, what: string, mark: string, gp: number | null, hidden: boolean}} Deed */
/** @typedef {{id: string, name: string, need: number | null, wage: number | null}} Post */
/** @typedef {{uuid: string, post?: string, quantity: number, hidden?: boolean}} Staffed */
/** @typedef {{zone: "held", arrest: Held} | {zone: "job" | "low", job: Job, hand: Hand} | {zone: "home"}} Standing */

/** The phases of a hijink that keep its crew away. */
const UNDER_WAY = new Set(["planning", "performing"]);

/**
 * Where one of a syndicate's people stands: held before trial, on a job, lying low, or at home.
 * @param {{hijinks: Job[], arrests: Held[]}} syndicate
 * @param {string} uuid
 * @returns {Standing}
 */
export function standingOf({ hijinks, arrests }, uuid) {
  const arrest = arrests.find((row) => row.uuid === uuid && !row.sentence);
  if (arrest) return { zone: "held", arrest };
  for (const [zone, inPhase] of /** @type {["job" | "low", (job: Job) => boolean][]} */ ([["job", ({ phase }) => UNDER_WAY.has(phase)], ["low", ({ phase }) => phase === "lyingLow"]])) {
    for (const job of hijinks) {
      const hand = inPhase(job) ? job.crew.find((row) => row.uuid === uuid) : null;
      // One of a crew that lies low may have been caught, and has no days of their own.
      if (hand && (zone === "job" || typeof hand.lowDays === "number")) return { zone, job, hand };
    }
  }
  return { zone: "home" };
}

/**
 * What a list of deeds adds up to.
 * @param {Deed[]} deeds
 */
export const tallyOf = (deeds) => ({
  deeds: deeds.length,
  won: deeds.filter(({ mark }) => mark === "won").length,
  caught: deeds.filter(({ mark }) => mark === "caught").length,
  gp: deeds.reduce((sum, { gp }) => sum + (gp ?? 0), 0),
});

/**
 * A record by person, each with their deeds oldest first: whoever a page lists, then whoever only the record still names.
 * @param {Deed[]} record
 * @param {{uuid: string, name: string}[]} people
 * @returns {{uuid: string, name: string, here: boolean, deeds: Deed[]}[]}
 */
export function byPerson(record, people) {
  const rows = new Map(people.map(({ uuid, name }) => [uuid, { uuid, name, here: true, deeds: /** @type {Deed[]} */ ([]) }]));
  for (const deed of record.toSorted((a, b) => a.at - b.at)) {
    const key = deed.uuid || deed.name;
    const row = rows.get(key) ?? { uuid: deed.uuid, name: deed.name, here: false, deeds: [] };
    row.deeds.push(deed);
    rows.set(key, row);
  }
  return [...rows.values()];
}

/**
 * What one month of a staff costs, post by post; a post with no wage or nobody to pay is no line.
 * @param {Post[]} posts
 * @param {Staffed[]} members
 * @param {(member: Staffed) => boolean} paidElsewhere whether somebody's wage is on another payroll
 * @returns {{id: string, name: string, heads: number, wage: number, gp: number}[]}
 */
export function wageLines(posts, members, paidElsewhere) {
  return posts.flatMap(({ id, name, wage }) => {
    const heads = members.filter((member) => member.post === id && !paidElsewhere(member)).reduce((n, { quantity }) => n + quantity, 0);
    return wage && heads > 0 ? [{ id, name, heads, wage, gp: wage * heads }] : [];
  });
}

/** What lines of cost add up to. */
export const sumOf = (/** @type {{gp: number}[]} */ lines) => lines.reduce((sum, { gp }) => sum + gp, 0);

/**
 * The time a staff is paid up to once so many more months are paid.
 * @param {number} from
 * @param {number} months
 * @param {(time: number) => number | null} nextMonth null in a world with no months
 */
export function paidUpTo(from, months, nextMonth) {
  let at = from;
  for (let i = 0; i < months; i += 1) at = nextMonth(at) ?? at;
  return at;
}
