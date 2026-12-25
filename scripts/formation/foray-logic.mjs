// @ts-check
/**
 * Dungeons settled by one roll (JJ 275-280): how strong a company is, how hard
 * what it faces is, whom the wounds fall on and what is carried home. A fight in
 * the wilds stands on the same tables (`fight-logic.mjs`). Pure: every band, die,
 * step and share is a row of the imported `forays` tables, handed in; a figure not
 * read moves nothing.
 */

/** The columns of the difficulty table, hardest first. */
const STEP_IDS = Object.freeze(/** @type {const} */ (["s1", "s2", "s3", "s4", "s5", "s6", "s7"]));

/** The outcome on which everyone dies and nothing is won. */
export const LOST = "catastrophic";

/** @typedef {{id: string, name: string, modifier: number}} Step */
/** @typedef {{level: number} & Partial<Record<typeof STEP_IDS[number], string>>} Strength  A rung the page leaves out is absent. */
/** @typedef {{id: string, name: string, encounters: string, restock: string, rollMin: number | null, rollMax: number | null, travel: string, unit: string}} Size */
/** @typedef {{id: string, min: number, max: number, step: number}} Attempt */
/** @typedef {{id: string, name: string, min: number | null, max: number | null, wounds?: string, share: number | null}} Outcome */
/** @typedef {{level: number, xp: number | null, gp: number | null, magicGp: number | null, letter: string, rollMin: number | null, rollMax: number | null, monsterMin: number | null, divisor: number | null}} Level */
/** @typedef {{id: string, max: number, step: number}} Quotient */
/** @typedef {Record<string, number | string | null | undefined>} Figures */
/** @typedef {{steps: Step[], strengths: Strength[], sizes: Size[], attempts: Attempt[], outcomes: Outcome[], levels: Level[], quotients: Quotient[], figures: Figures}} Tables */
/** @typedef {{key: string, value: number}} Part */
/** @typedef {{uuid: string, name: string, level: number}} Member */
/**
 * @typedef {object} Foray
 * @property {string} id
 * @property {string} name
 * @property {string} partyId
 * @property {string[]} out members who stay behind
 * @property {number | null} level
 * @property {string} size
 * @property {number | null} total the encounters it opened with
 * @property {number | null} left
 * @property {number} bare how many of those left came later and hold no treasure
 * @property {number | null} attempt
 * @property {boolean} unknown the company knows neither size nor level
 * @property {boolean} hired the company is on another's errand
 * @property {number} situational
 * @property {string} from
 * @property {number | null} travel
 * @property {number | null} lastAt
 * @property {number} todayTried
 * @property {number} todayForays
 * @property {number} cleared
 * @property {number} xp
 * @property {number} gp
 * @property {boolean} done
 * @property {{strength: number | null, steps: number | null, modifier: number | null}} edits
 */
/** @typedef {{tried: number, forays: number}} Today What the company has already faced today. */

/**
 * @param {Figures} figures
 * @param {string} key
 * @returns {number} the figure, 0 where it was not read
 */
export const figure = (figures, key) => (typeof figures[key] === "number" ? figures[key] : 0);

/** @param {Part[]} parts */
export const totalOf = (parts) => parts.reduce((n, part) => n + part.value, 0);

/**
 * @param {{min: number | null, max: number | null}} band
 * @param {number} n
 */
const within = ({ min, max }, n) => n >= (min ?? -Infinity) && n <= (max ?? Infinity);

/**
 * How strong the company is, null where the page's divisor was not read.
 * @param {readonly Member[]} members
 * @param {Figures} figures
 * @returns {number | null}
 */
function strengthOf(members, figures) {
  const least = figure(figures, "partyMin");
  return least > 0 ? Math.round(members.reduce((sum, { level }) => sum + level, 0) / Math.max(members.length, least)) : null;
}

/** @param {string} cell a printed band of strengths */
function bandOf(cell = "") {
  const [min = null, max = min] = (cell.match(/\d+/gu) ?? []).map(Number);
  return min === null ? null : { min, max };
}

/**
 * The column a strength stands in against a level, counted from 0. A strength
 * the level's row does not hold is sought row by row toward it, a column for
 * each row, so the answer may stand off either end of the table.
 * @param {readonly Strength[]} strengths
 * @param {number} level
 * @param {number} strength
 * @returns {number | null}
 */
export function columnOf(strengths, level, strength) {
  const rows = strengths.map((row) => ({ level: row.level, bands: STEP_IDS.map((id) => bandOf(row[id])) }));
  const home = rows.findIndex((row) => row.level === level);
  const held = rows.flatMap(({ bands }) => bands.flatMap((band) => (band ? [band.min, band.max ?? band.min] : [])));
  if (home === -1 || held.length === 0) return null;
  const sought = Math.min(Math.max(strength, Math.min(...held)), Math.max(...held));
  for (let moved = 0; moved < rows.length; moved += 1) {
    for (const way of moved === 0 ? [0] : [-moved, moved]) {
      const at = rows[home + way]?.bands.findIndex((band) => band !== null && within(band, sought)) ?? -1;
      if (at !== -1) return at + way;
    }
  }
  return null;
}

/**
 * What a column is worth and is called, once every step has moved it.
 * @param {readonly Step[]} steps
 * @param {Figures} figures
 * @param {number} column
 */
export function difficultyAt(steps, figures, column) {
  const at = Math.min(Math.max(column, 0), steps.length - 1);
  const step = steps[at];
  if (!step) return null;
  return { name: step.name, off: Math.max(0, -column), modifier: step.modifier - figure(figures, "offTable") * Math.max(0, -column) };
}

/**
 * The steps a number of encounters moves the difficulty.
 * @param {readonly Attempt[]} attempts
 * @param {Figures} figures
 * @param {number} count
 */
function attemptSteps(attempts, figures, count) {
  const held = attempts.find((row) => within(row, count));
  if (held) return held.step;
  const last = attempts.at(-1);
  const every = figure(figures, "moreEvery");
  if (!last || count <= last.max || every <= 0) return 0;
  return last.step + Math.ceil((count - last.max) / every) * figure(figures, "moreStep");
}

/**
 * The steps that move a dungeon's difficulty.
 * @param {Tables} tables
 * @param {Foray} foray
 * @param {{count: number, today: Today, scouting: boolean}} doing
 * @returns {Part[]}
 */
function dungeonSteps({ attempts, figures }, foray, { count, today, scouting }) {
  const worked = attemptSteps(attempts, figures, count + today.tried);
  const most = scouting ? figure(figures, "scoutMost") : figure(figures, "unknownMost");
  return [
    { key: "attempt", value: scouting || foray.unknown ? Math.min(worked, most) : worked },
    { key: "again", value: 0 - today.forays * figure(figures, "againPenalty") },
  ];
}

/**
 * How many encounters a foray takes on: a share of the whole place to scout it, else what was said of those left.
 * @param {Foray} foray
 * @param {Figures} figures
 * @param {boolean} scouting
 */
function countOf({ left, total, attempt }, figures, scouting) {
  const there = left ?? 0;
  if (scouting) return Math.max(1, Math.round((total ?? there) * figure(figures, "scoutShare")));
  return Math.min(attempt ?? there, there);
}

/**
 * What a dungeon's roll gains for the size of the company.
 * @param {number} size
 * @param {Figures} figures
 */
function crowdOf(size, figures) {
  if (size >= (figure(figures, "manyFrom") || Infinity)) return figure(figures, "manyBonus");
  return size >= (figure(figures, "someFrom") || Infinity) ? figure(figures, "someBonus") : 0;
}

/**
 * What a foray would be rolled on, every part named; `modifier` is null where the level or the strength is not known.
 * @param {Tables} tables
 * @param {Foray} foray
 * @param {{members: Member[], today: Today, scouting?: boolean, edits?: Partial<Foray["edits"]>}} going
 */
export function workForay(tables, foray, { members, today, scouting = false, edits = foray.edits }) {
  const { figures, steps, strengths } = tables;
  const { level } = foray;
  const count = countOf(foray, figures, scouting);
  const strength = edits.strength ?? strengthOf(members, figures);
  const moved = level === null ? [] : dungeonSteps(tables, foray, { count, today, scouting }).filter((part) => part.value !== 0);
  const column = level === null || strength === null ? null : columnOf(strengths, level, strength);
  const shift = edits.steps ?? totalOf(moved);
  const difficulty = column === null ? null : difficultyAt(steps, figures, column + shift);
  const parts = [{ key: "difficulty", value: difficulty?.modifier ?? 0 }, { key: "crowd", value: crowdOf(members.length, figures) }, { key: "situational", value: foray.situational }].filter((part, i) => i === 0 || part.value !== 0);
  return {
    level, count, strength, column, shift, parts, moved,
    base: column === null ? null : difficultyAt(steps, figures, column),
    difficulty,
    modifier: edits.modifier ?? (difficulty ? totalOf(parts) : null),
    participants: members.length,
  };
}

/**
 * @param {readonly Outcome[]} outcomes
 * @param {number} total
 */
export const outcomeAt = (outcomes, total) => outcomes.find((row) => within(row, total)) ?? null;

/**
 * How many are wounded for what the die said.
 * @param {number} thrown
 * @param {number} participants
 */
export const woundsFor = (thrown, participants) => Math.min(participants, Math.max(0, thrown));

/**
 * Whom the wounds fall on, no one twice. Those who lead from the rear are safe while any unit stands unhurt.
 * @template {object} T
 * @param {readonly T[]} company
 * @param {number} count
 * @param {() => number} random from 0 up to 1
 * @returns {T[]}
 */
export function fallen(company, count, random) {
  const is = (/** @type {T} */ one, /** @type {"rear" | "unit"} */ what) => what in one && Boolean(/** @type {Record<string, unknown>} */ (one)[what]);
  const standing = [...company];
  /** @type {T[]} */
  const hurt = [];
  while (hurt.length < count && standing.length > 0) {
    const guarded = standing.some((one) => is(one, "unit"));
    const open = standing.filter((one) => !guarded || !is(one, "rear"));
    const one = /** @type {T} */ (open[Math.floor(random() * open.length)]);
    standing.splice(standing.indexOf(one), 1);
    hurt.push(one);
  }
  return hurt;
}

/**
 * What one foray wins: every encounter's experience, and the treasure of those that hold one, by the outcome's share.
 * @param {Tables} tables
 * @param {Foray} foray
 * @param {{level: number, count: number, outcome: Outcome, share?: number | null}} fought
 * @returns {{cleared: number, bare: number, xp: number, gp: number}} `bare` is how many of the cleared held nothing
 */
export function wonBy({ levels }, foray, { level, count, outcome, share = null }) {
  if (outcome.id === LOST) return { cleared: 0, bare: 0, xp: 0, gp: 0 };
  const part = (share ?? outcome.share ?? 0) / 100;
  const row = levels.find((line) => line.level === level);
  const bare = Math.max(0, count - Math.max(0, (foray.left ?? 0) - foray.bare));
  return { cleared: count, bare, xp: count * (row?.xp ?? 0), gp: Math.round((count - bare) * (row?.gp ?? 0) * part) };
}

/**
 * What is taken home, and whose it is.
 * @param {Tables} tables
 * @param {Foray} foray
 */
export function homeWith(tables, foray) {
  const { figures, levels } = tables;
  const whole = (foray.left ?? 0) <= 0 && foray.cleared > 0;
  const gp = Math.round(foray.gp * (whole ? 1 : figure(figures, "partialShare")));
  const row = levels.find((line) => line.level === foray.level);
  const kept = foray.hired ? Math.round(gp * figure(figures, "hirelingGp")) : gp;
  return {
    whole, gp, kept, sent: gp - kept,
    xp: foray.hired ? Math.round(foray.xp * figure(figures, "hirelingXp")) : foray.xp,
    rolls: whole && row?.magicGp ? Math.floor(gp / row.magicGp) : 0,
    letter: row?.letter ?? "",
    magicGp: row?.magicGp ?? null,
  };
}

/**
 * How many stand in a dungeon once new monsters have come, never more than it opened with.
 * @param {Foray} foray
 * @param {number[]} thrown a die for each day
 */
export function restocked(foray, thrown) {
  const total = foray.total ?? 0;
  const before = foray.left ?? 0;
  const left = Math.max(before, Math.min(total, before + thrown.reduce((sum, n) => sum + Math.max(0, n), 0)));
  return { left, bare: foray.bare + left - before, came: left - before };
}

/**
 * What a company has already faced today, on every row of the place.
 * @param {readonly Foray[]} rows
 * @param {Foray} foray
 * @param {(at: number) => boolean} isToday
 * @returns {Today}
 */
export function facedToday(rows, foray, isToday) {
  const mine = rows.filter((row) => row.partyId === foray.partyId && row.lastAt !== null && isToday(row.lastAt));
  return { tried: mine.reduce((n, row) => n + row.todayTried, 0), forays: mine.reduce((n, row) => n + row.todayForays, 0) };
}
