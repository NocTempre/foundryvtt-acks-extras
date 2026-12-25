// @ts-check
/**
 * A realm's senate (RR 355-359): how large it may be, what sways a senator, how
 * the votes are taken in turn and when they are settled. Pure module: every
 * printed figure is read from the `senate` tables handed in.
 */

/** What a voting roll comes to, from the worst for the ruler to the best, as the page orders its bands. */
export const BALLOTS = Object.freeze(["condemns", "against", "trend", "for", "endorses"]);

/** What sways a voting roll, in the page's order. */
export const VOTE_PARTS = Object.freeze([
  "morale", "undiplomatic", "mysticAura", "lawful", "henchman", "sameParty", "opposedParty", "endorsed", "condemned", "helps", "hinders",
  "bribed", "rivalBribed", "pressed", "escaped", "rivalPressed", "rivalEscaped", "favor", "troopsSome", "troopsAll",
]);

/** What a ruler puts to the senate, the consent an enacted act wants last. */
export const PETITION_KINDS = Object.freeze(["war", "duty", "appointment", "taxes", "religion", "levy", "other", "amends"]);

/** How a senate stands to its realm: sitting, in dispute with the ruler, or given up. */
export const SENATE_STATES = Object.freeze(["sitting", "dispute", "ended"]);

/** How long an income a bribe is worth, none first. */
export const BRIBE_TERMS = Object.freeze(["", "day", "week", "month", "year"]);

/** @typedef {{key: string, value: number}} Part */
/** @typedef {"for" | "against" | "abstain"} Vote */
/** @typedef {"" | "ruler" | "rivals"} Side */
/**
 * @typedef {{id: string, uuid: string, name: string, level: number | null, votes: number | null, party: string, aims: string[], bribe: string, rivalBribe: number,
 *   pressed: Side, escaped: Side, favors: number, directed: "" | "for" | "against", henchman: "" | "yes" | "no", modifier: number, revealed: boolean}} Senator
 */
/** @typedef {{id: string, name: string, votes: number, vote: Vote}} Ballot */
/**
 * @typedef {{id: string, kind: string, title: string, byParty: boolean, helps: string[], hinders: string[], minorFor: number, minorAgainst: number, modifier: number,
 *   outcome: "" | "passed" | "failed" | "undecided", at: number | null, ballots: Ballot[]}} Petition
 */
/** @typedef {{party: string, troops: "" | "some" | "all", untainted: boolean, modifier: number}} Standing  What the senate knows of its ruler. */
/** @typedef {{morale: number | null, diplomacy: boolean, mysticAura: boolean, lawful: boolean, briber: boolean}} Ruler */
/** @typedef {{id: string, value: number | null, second: number | null, third: number | null}} Modifier */
/** @typedef {{min: number | null, max: number | null}} Band */
/** @typedef {Record<string, number | string | null | undefined>} Figures */
/** @typedef {{for: number, against: number, spoken: Map<string, {endorsed: number, condemned: number}>}} Tally */
/** @typedef {{key: string, name: string, party: string, votes: number, members: Senator[]}} Voter  One roll's worth of senators: one alone, or a whole faction. */

/**
 * The last row that opens at or below a figure; the first where every row opens above it.
 * @template {Band} Row
 * @param {Row[]} rows
 * @param {number} n
 * @returns {Row | null}
 */
export const rowFor = (rows, n) => rows.findLast((row) => row.min === null || row.min <= n) ?? rows[0] ?? null;

const numberOf = (/** @type {unknown} */ value) => (typeof value === "number" ? value : null);

/**
 * What a bribe is worth from this ruler, null where it buys nothing.
 * @param {string} term
 * @param {boolean} skilled whether the ruler has the skill of it
 * @param {Figures} figures
 * @returns {number | null}
 */
export function bribeWorth(term, skilled, figures) {
  if (!term) return null;
  const name = `${term[0]?.toUpperCase()}${term.slice(1)}`;
  const own = numberOf(figures[`unskilled${name}`]);
  if (!skilled) return own;
  // The page gives the skilled nothing more for the longest term, which is worth what it is to anybody.
  return numberOf(figures[`skilled${name}`]) ?? own;
}

/**
 * How many of a voter's aims a policy touches: those every one of them shares.
 * @param {Senator[]} members
 * @param {string[]} touched
 * @returns {number}
 */
const sharedAims = (members, touched) => touched.filter((aim) => members.every((senator) => senator.aims.includes(aim))).length;

/**
 * What only a senator voting alone is swayed by: service, bribes, threats and favors.
 * @param {Senator} senator
 * @param {{serves: boolean, briber: boolean, value: (key: string, step?: "value" | "second" | "third") => number | null, figures: Figures}} how
 * @returns {[string, number | null][]}
 */
function dealings(senator, { serves, briber, value, figures }) {
  const steps = /** @type {const} */ (["value", "second", "third"]);
  const rival = steps[senator.rivalBribe - 1];
  const favor = value("favor");
  return [
    ["henchman", serves ? value("henchman") : null],
    ["bribed", bribeWorth(senator.bribe, briber, figures)],
    ["rivalBribed", rival ? value("rivalBribed", rival) : null],
    ["pressed", senator.pressed === "ruler" ? value("pressed") : null],
    ["escaped", senator.escaped === "ruler" ? value("escaped") : null],
    ["rivalPressed", senator.pressed === "rivals" ? value("rivalPressed") : null],
    ["rivalEscaped", senator.escaped === "rivals" ? value("rivalEscaped") : null],
    ["favor", favor === null ? null : favor * senator.favors],
    ["senator", senator.modifier],
  ];
}

/**
 * What a voter's roll is made with before anyone has spoken. A faction rolled as one is swayed only by what holds of all of it.
 * @param {Voter} voter
 * @param {{ruler: Ruler | null, standing: Standing, petition: Petition, modifiers: Modifier[], figures: Figures, serves: (senator: Senator) => boolean}} vote
 * @returns {Part[]}
 */
export function voteParts({ party, members }, { ruler, standing, petition, modifiers, figures, serves }) {
  const value = (/** @type {string} */ key, /** @type {"value" | "second" | "third"} */ step = "value") => modifiers.find((row) => row.id === key)?.[step] ?? null;
  const helped = value("helps");
  const hindered = value("hinders");
  const [alone] = members;
  /** @type {[string, number | null][]} */
  const parts = [];
  if (ruler) {
    parts.push(
      ["morale", ruler.morale],
      ["undiplomatic", ruler.diplomacy ? null : value("undiplomatic")],
      ["mysticAura", ruler.mysticAura ? value("mysticAura") : null],
      ["lawful", ruler.lawful && standing.untainted ? value("lawful") : null],
    );
  }
  if (standing.party && party) parts.push(standing.party === party ? ["sameParty", value("sameParty")] : ["opposedParty", value("opposedParty")]);
  parts.push(
    ["helps", helped === null ? null : helped * sharedAims(members, petition.helps)],
    ["hinders", hindered === null ? null : hindered * sharedAims(members, petition.hinders)],
  );
  if (!petition.byParty && alone) parts.push(...dealings(alone, { serves: serves(alone), briber: ruler?.briber ?? false, value, figures }));
  if (standing.troops) parts.push(standing.troops === "all" ? ["troopsAll", value("troopsAll")] : ["troopsSome", value("troopsSome")]);
  parts.push(["ruler", standing.modifier], ["petition", petition.modifier]);
  return parts.flatMap(([key, n]) => (n === null || n === 0 ? [] : [{ key, value: n }]));
}

/**
 * Who votes, the most influential first: each senator, or each faction as one with those of none voting alone.
 * @param {Senator[]} senators
 * @param {boolean} byParty
 * @returns {Voter[]}
 */
export function votersOf(senators, byParty) {
  /** @type {Map<string, Voter>} */
  const voters = new Map();
  for (const senator of senators) {
    const joined = byParty && senator.party !== "";
    const key = joined ? `party:${senator.party}` : senator.id;
    const voter = voters.get(key) ?? { key, name: joined ? senator.party : senator.name, party: senator.party, votes: 0, members: [] };
    voters.set(key, { ...voter, votes: voter.votes + (senator.votes ?? 0), members: [...voter.members, senator] });
  }
  return [...voters.values()].toSorted((a, b) => b.votes - a.votes);
}

/** @returns {Tally} */
export const freshTally = () => ({ for: 0, against: 0, spoken: new Map() });

/**
 * What the speeches already made in a voter's own faction are worth.
 * @param {Tally} tally
 * @param {string} party
 * @param {Modifier[]} modifiers
 * @returns {Part[]}
 */
export function speechParts(tally, party, modifiers) {
  const said = party ? tally.spoken.get(party) : undefined;
  if (!said) return [];
  return /** @type {const} */ (["endorsed", "condemned"]).flatMap((key) => {
    const each = modifiers.find((row) => row.id === key)?.value ?? 0;
    return said[key] * each === 0 ? [] : [{ key, value: said[key] * each }];
  });
}

/**
 * The vote a band gives, which for one who follows the current is the side ahead so far.
 * @param {string | undefined} band
 * @param {Tally} tally
 * @returns {Vote}
 */
export function voteOf(band, tally) {
  if (band === "for" || band === "endorses") return "for";
  if (band === "against" || band === "condemns") return "against";
  if (band !== "trend" || tally.for === tally.against) return "abstain";
  return tally.for > tally.against ? "for" : "against";
}

/**
 * The tally once a voter has voted, and spoken where the band has them speak.
 * @param {Tally} tally
 * @param {{party: string, votes: number, vote: Vote, band?: string | undefined}} cast
 * @returns {Tally}
 */
export function counted(tally, { party, votes, vote, band = "" }) {
  const spoken = new Map(tally.spoken);
  if (party && (band === "endorses" || band === "condemns")) {
    const before = spoken.get(party) ?? { endorsed: 0, condemned: 0 };
    const key = band === "endorses" ? "endorsed" : "condemned";
    spoken.set(party, { ...before, [key]: before[key] + 1 });
  }
  return { for: tally.for + (vote === "for" ? votes : 0), against: tally.against + (vote === "against" ? votes : 0), spoken };
}

/**
 * Whether one side holds more than half of every seat, after which nobody else need vote.
 * @param {Tally} tally
 * @param {number} seats
 * @returns {boolean}
 */
export const isSettled = (tally, seats) => Math.max(tally.for, tally.against) * 2 > seats;

/**
 * How a vote ended: undecided where neither side has a majority of the seats (RR p. 357 names no other result).
 * @param {Tally} tally
 * @param {number} seats
 * @returns {"passed" | "failed" | "undecided"}
 */
export function outcomeOf(tally, seats) {
  if (!isSettled(tally, seats)) return "undecided";
  return tally.for > tally.against ? "passed" : "failed";
}

/** Every vote there is: the seats, or the leading senators' own where no size is given. */
export const seatsOf = (/** @type {number | null} */ seats, /** @type {Senator[]} */ senators) => seats ?? senators.reduce((n, senator) => n + (senator.votes ?? 0), 0);

/**
 * The factions with the votes each holds, the strongest first.
 * @param {Senator[]} senators
 * @returns {{name: string, votes: number}[]}
 */
export const partiesOf = (senators) => votersOf(senators.filter((senator) => senator.party !== ""), true).map(({ name, votes }) => ({ name, votes }));

/**
 * Rolled senators cut to what the seats allow: while they hold more votes than there are seats, the least of the new ones goes.
 * @param {Senator[]} standing the senators who stay whatever the count
 * @param {Senator[]} fresh
 * @param {number} seats
 * @returns {Senator[]}
 */
export function fitted(standing, fresh, seats) {
  const kept = fresh.toSorted((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
  const total = () => [...standing, ...kept].reduce((n, senator) => n + (senator.votes ?? 0), 0);
  while (kept.length > 0 && total() > seats) kept.pop();
  return [...standing, ...kept];
}
