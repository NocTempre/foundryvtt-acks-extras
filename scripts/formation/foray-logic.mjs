// @ts-check
/**
 * Dungeons and wilderness encounters settled by one roll (JJ 275-286): how
 * strong a company is, how hard what it faces is, whom the wounds fall on and
 * what is carried home. Pure: every band, die, step and share is a row of the
 * imported `forays` tables, handed in; a figure not read moves nothing.
 */

/** The columns of the difficulty table, hardest first. */
const STEP_IDS = Object.freeze(/** @type {const} */ (["s1", "s2", "s3", "s4", "s5", "s6", "s7"]));

/** What a row is: a level of a dungeon, or monsters met in the wilds. */
export const KINDS = Object.freeze(/** @type {const} */ (["dungeon", "wilderness"]));

/** The outcome on which everyone dies and nothing is won. */
export const LOST = "catastrophic";

/** The outcomes too poor for a unit's casualties to come back from. */
const HARD = new Set([LOST, "dreadful", "unsatisfactory"]);

/** @typedef {{id: string, name: string, modifier: number}} Step */
/** @typedef {{level: number} & Partial<Record<typeof STEP_IDS[number], string>>} Strength  A rung the page leaves out is absent. */
/** @typedef {{id: string, name: string, encounters: string, restock: string, rollMin: number | null, rollMax: number | null, travel: string, unit: string}} Size */
/** @typedef {{id: string, min: number, max: number, step: number}} Attempt */
/** @typedef {{id: string, name: string, min: number | null, max: number | null, wounds?: string, share: number | null}} Outcome */
/** @typedef {{level: number, xp: number | null, gp: number | null, magicGp: number | null, letter: string, rollMin: number | null, rollMax: number | null, monsterMin: number | null, divisor: number | null}} Level */
/** @typedef {{id: string, max: number, step: number}} Quotient */
/** @typedef {Record<string, number | string | null | undefined>} Figures */
/** @typedef {{steps: Step[], strengths: Strength[], sizes: Size[], attempts: Attempt[], outcomes: Outcome[], levels: Level[], quotients: Quotient[], figures: Figures}} Tables */
/** @typedef {{id: string, name: string, uuid?: string, br: number | null, level: number | null, strength: number, save: number | null}} Unit `uuid` is the creature or group it stands for; `strength` is the percent of the unit still standing. */
/** @typedef {{key: string, value: number}} Part */
/** @typedef {{uuid: string, name: string, level: number, rear: boolean}} Member */
/**
 * @typedef {object} Foray
 * @property {string} id
 * @property {string} kind
 * @property {string} name
 * @property {string} partyId
 * @property {string[]} out members who stay behind
 * @property {string[]} rear members who lead from the rear
 * @property {number | null} level
 * @property {string} size
 * @property {number | null} total the encounters it opened with
 * @property {number | null} left
 * @property {number} bare how many of those left came later and hold no treasure
 * @property {number | null} attempt
 * @property {boolean} unknown the company knows neither size nor level
 * @property {boolean} hired the company is on another's errand
 * @property {number | null} xpTotal
 * @property {number | null} xpEach
 * @property {number | null} challenge
 * @property {boolean} lair
 * @property {number | null} split
 * @property {number} weary
 * @property {Unit[]} units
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
 * @param {string} kind
 * @param {readonly Member[]} members
 * @param {Figures} figures
 * @returns {number | null}
 */
function strengthOf(kind, members, figures) {
  const rear = kind === "wilderness" ? figure(figures, "rearLevels") : 0;
  const levels = members.reduce((sum, member) => sum + Math.max(0, member.level - (member.rear ? rear : 0)), 0);
  if (kind === "wilderness") {
    const by = figure(figures, "expeditionBy");
    return by > 0 ? Math.floor(levels / by) : null;
  }
  const least = figure(figures, "partyMin");
  return least > 0 ? Math.round(levels / Math.max(members.length, least)) : null;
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
function columnOf(strengths, level, strength) {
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
function difficultyAt(steps, figures, column) {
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
 * The level of creatures worth this much experience each (JJ 281), null where that or the table is not known.
 * @param {readonly Level[]} levels
 * @param {number | null} xpEach
 */
export const monsterLevel = (levels, xpEach) => (xpEach === null ? null : levels.findLast((line) => line.monsterMin !== null && line.monsterMin <= xpEach)?.level ?? null);

/**
 * How dangerous an encounter in the wilds is for its kind.
 * @param {Tables} tables
 * @param {Foray} foray
 * @returns {{level: number | null, challenge: number | null}}
 */
export function dangerOf({ levels, quotients, figures }, { level: typed, challenge, xpEach, xpTotal }) {
  const level = typed ?? monsterLevel(levels, xpEach);
  if (challenge !== null) return { level, challenge };
  const divisor = levels.find((line) => line.level === level)?.divisor;
  if (xpTotal === null || !divisor) return { level, challenge: null };
  const quotient = xpTotal / divisor;
  const held = quotients.find((line) => quotient <= line.max);
  const by = figure(figures, "quotientBy");
  if (held) return { level, challenge: held.step };
  return { level, challenge: by > 0 ? 0 - Math.floor(quotient / by) * figure(figures, "quotientTimes") : null };
}

/**
 * The units a company's seasoned leaders can bring to bear, strongest first.
 * @param {readonly Unit[]} units
 * @param {readonly Member[]} members
 * @param {Figures} figures
 */
function unitsLed(units, members, figures) {
  const leaders = members.filter((member) => member.level >= figure(figures, "leaderLevel")).length;
  // A unit under strength is worth its share of its rating, rounded up to the imported step (JJ 284).
  const step = figure(figures, "unitRound");
  const worth = (/** @type {Unit} */ { br, strength }) => {
    const share = (br ?? 0) * strength;
    return strength < 100 && step > 0 ? Math.ceil(share / (100 * step)) * step : share / 100;
  };
  return units.filter((unit) => unit.strength > 0 && unit.br).map((unit) => ({ ...unit, worth: worth(unit) })).toSorted((a, b) => b.worth - a.worth).slice(0, leaders);
}

/**
 * What the army takes off the danger: a unit's worth falls for each level the monsters stand above it.
 * @param {ReturnType<typeof unitsLed>} units
 * @param {number} level the monsters'
 * @param {Figures} figures
 */
function armyAgainst(units, level, figures) {
  const by = figure(figures, "armyBy") || 1;
  return Math.round(units.reduce((sum, unit) => sum + unit.worth / by ** Math.max(0, level - (unit.level ?? figure(figures, "humanLevel"))), 0));
}

/**
 * The hardest of the parts an encounter is split into, given as evenly as it goes.
 * @param {number} challenge
 * @param {number} split
 */
const hardestOf = (challenge, split) => (split > 1 && challenge < 0 ? Math.floor(challenge / split) : challenge);

/**
 * The most parts an encounter may be split into, 1 where it may not be.
 * @param {number | null} challenge
 * @param {Figures} figures
 */
export function mostParts(challenge, figures) {
  const [from, least] = [figure(figures, "splitFrom"), figure(figures, "splitLeast")];
  return challenge === null || from <= 0 || least <= 0 || challenge > -from ? 1 : Math.floor(-challenge / least);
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
 * The steps that move the difficulty of an encounter in the wilds.
 * @param {Tables} tables
 * @param {Foray} foray
 * @param {{level: number, challenge: number | null, units: ReturnType<typeof unitsLed>, today: Today}} facing
 * @returns {Part[]}
 */
function wildSteps({ figures }, foray, { level, challenge, units, today }) {
  const split = foray.split ?? 1;
  const danger = hardestOf(challenge ?? 0, split);
  const army = armyAgainst(units, level, figures);
  const most = figure(figures, "armyMost");
  return [
    { key: "challenge", value: danger },
    { key: "army", value: Math.min(army, most - danger) },
    { key: "weary", value: 0 - foray.weary * figure(figures, "wearyPenalty") },
    { key: "later", value: 0 - today.forays * figure(figures, "laterPenalty") },
    { key: "split", value: split > 1 ? 0 - split * figure(figures, "splitPenalty") : 0 },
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
  const wild = foray.kind === "wilderness";
  const { level, challenge } = wild ? dangerOf(tables, foray) : { level: foray.level, challenge: null };
  const count = countOf(foray, figures, scouting);
  const strength = edits.strength ?? strengthOf(foray.kind, members, figures);
  const units = wild ? unitsLed(foray.units, members, figures) : [];
  /** @type {Part[]} */
  let moved = [];
  if (level !== null) moved = wild ? wildSteps(tables, foray, { level, challenge, units, today }) : dungeonSteps(tables, foray, { count, today, scouting });
  moved = moved.filter((part) => part.value !== 0);
  const column = level === null || strength === null ? null : columnOf(strengths, level, strength);
  const shift = edits.steps ?? totalOf(moved);
  const difficulty = column === null ? null : difficultyAt(steps, figures, column + shift);
  const crowd = wild ? 0 : crowdOf(members.length, figures);
  const parts = [{ key: "difficulty", value: difficulty?.modifier ?? 0 }, { key: "crowd", value: crowd }, { key: "situational", value: foray.situational }].filter((part, i) => i === 0 || part.value !== 0);
  return {
    level, challenge, count, strength, units, column, shift, parts, moved,
    base: column === null ? null : difficultyAt(steps, figures, column),
    difficulty,
    modifier: edits.modifier ?? (difficulty ? totalOf(parts) : null),
    participants: members.length + units.length,
  };
}

/**
 * @param {readonly Outcome[]} outcomes
 * @param {number} total
 */
export const outcomeAt = (outcomes, total) => outcomes.find((row) => within(row, total)) ?? null;

/**
 * How many are wounded for what the die said: a large expedition loses more.
 * @param {string} kind
 * @param {number} thrown
 * @param {number} participants
 * @param {Figures} figures
 */
export function woundsFor(kind, thrown, participants, figures) {
  const by = figure(figures, "scalingBy");
  const scale = kind === "wilderness" && by > 0 ? participants / by : 1;
  return Math.min(participants, Math.max(0, Math.round(thrown * scale)));
}

/**
 * Whom the wounds fall on, no one twice. Those who lead from the rear are safe while any unit stands unhurt.
 * @template {{rear?: boolean, unit?: boolean}} T
 * @param {readonly T[]} company
 * @param {number} count
 * @param {() => number} random from 0 up to 1
 * @returns {T[]}
 */
export function fallen(company, count, random) {
  const standing = [...company];
  /** @type {T[]} */
  const hurt = [];
  while (hurt.length < count && standing.length > 0) {
    const guarded = standing.some((one) => one.unit);
    const open = standing.filter((one) => !guarded || !one.rear);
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
export function wonBy({ levels, figures }, foray, { level, count, outcome, share = null }) {
  if (outcome.id === LOST) return { cleared: 0, bare: 0, xp: 0, gp: 0 };
  const part = (share ?? outcome.share ?? 0) / 100;
  if (foray.kind === "wilderness") {
    const xp = foray.xpTotal ?? 0;
    return { cleared: 1, bare: 0, xp, gp: foray.lair ? Math.round(xp * figure(figures, "lairTimes") * part) : 0 };
  }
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
  const level = foray.kind === "wilderness" ? dangerOf(tables, foray).level : foray.level;
  const whole = (foray.left ?? 0) <= 0 && foray.cleared > 0;
  const gp = Math.round(foray.gp * (whole ? 1 : figure(figures, "partialShare")));
  const row = levels.find((line) => line.level === level);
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
 * What a unit has left after a wound, or after the wear of a fight.
 * @param {Unit} unit
 * @param {number} loss percent of those standing
 */
export const thinned = (unit, loss) => ({ ...unit, strength: Math.max(0, Math.round(unit.strength * (1 - loss / 100))) });

/**
 * Whether a unit's casualties come back.
 * @param {string} outcome
 */
export const recovers = (outcome) => !HARD.has(outcome);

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
  return { tried: mine.reduce((n, row) => n + (row.kind === "dungeon" ? row.todayTried : 0), 0), forays: mine.reduce((n, row) => n + row.todayForays, 0) };
}
