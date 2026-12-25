// @ts-check
/**
 * The arithmetic of a syndicate's hijinks (RR 360-369): what a throw is made
 * under, who is caught, what a success brings the boss, what a trial comes to,
 * and what the members pay. Every figure is the imported table's and is passed
 * in; a figure that is not there counts for nothing. Foundry-free.
 */

/** @typedef {{marketClass: number, members: number | null, valueGp: number | null, level: number | null}} Hideout */
/**
 * @typedef {{id: string, name: string, skill: string, outcome: string, planned: boolean, per: string, payDice: string, payGp: number | null, payZeroGp: number | null,
 *   payShare: number, hasty: boolean, hastyDice: string, hastyGp: number | null, hastyChance: number | null, againstAc: number | null, victimPenalty: number | null,
 *   aids: string, aidBonus: number | null, particular: number | null, extraPenalty: number | null, charge1: string, charge2: string, charge3: string}} Kind
 */
/** @typedef {{level: number, plan: string, perform: string, layLow: string, hasty: string}} Times */
/**
 * @typedef {{id: string, name: string, waitDice: string, waitUnit: string, severity: number | null, punitive?: string, punitiveGp: number | null,
 *   standard?: string, standardGp: number | null, lesser?: string, lesserGp: number | null}} Crime
 */
/** @typedef {{name: string, min: number | null, max: number | null}} Band */
/** @typedef {Band & {punishment: string}} Verdict */
/** @typedef {Record<string, number | null | undefined>} Figures */
/** @typedef {{uuid: string, name: string, level: number, target: number | null, lowDays: number | null, earnedGp?: number | null, earnedAt?: number | null}} Hand  One of a hijink's crew; `target` is typed over the worked-out one, `earnedGp` this hand's part of the takings. */
/**
 * @typedef {{id: string, kind: string, phase: string, crew: Hand[], victimLevel: number | null, extra: number, particular: boolean, hasty: boolean,
 *   hot: string, modifier: number, since: number | null, days: number | null, takingsGp: number | null}} Hijink
 */
/**
 * @typedef {{id: string, uuid: string, name: string, level: number, crime: string, since: number | null, days: number | null, priors: number, lawyer: number,
 *   bribe: number, briber: boolean, branded: boolean, maimed: boolean, proscribed: boolean, modifier: number, sentence: string}} Arrest
 */
/** @typedef {{key: string, value: number}} Part  One named term of a throw. */
/** @typedef {{level: number | null, label: string, counts: number[]}} StrengthRow */

/** A hijink from the order to the end of its lying low. */
export const PHASES = Object.freeze(["ordered", "planning", "performing", "lyingLow", "done"]);

/** What the courts may be paid for, from nothing to a year's wages. */
export const BRIBES = Object.freeze(["none", "day", "week", "month", "year"]);

/**
 * The hijinks in the order the page prints them (RR 361): the skill each is thrown on, and
 * whose level its takings are counted by.
 * @type {readonly {id: string, skill: string, per: "perpetrator" | "victim" | "none"}[]}
 */
export const KINDS = Object.freeze([
  { id: "arson", skill: "sneaking", per: "none" },
  { id: "assassinating", skill: "hiding", per: "victim" },
  { id: "carousing", skill: "listening", per: "perpetrator" },
  { id: "escaping", skill: "lockpicking", per: "none" },
  { id: "infiltrating", skill: "hiding", per: "none" },
  { id: "kidnapping", skill: "hiding", per: "victim" },
  { id: "racketeering", skill: "attack", per: "perpetrator" },
  { id: "sabotaging", skill: "sneaking", per: "none" },
  { id: "slandering", skill: "listening", per: "none" },
  { id: "smuggling", skill: "sneaking", per: "perpetrator" },
  { id: "soliciting", skill: "listening", per: "perpetrator" },
  { id: "spying", skill: "hiding", per: "perpetrator" },
  { id: "stealing", skill: "pickpocketing", per: "perpetrator" },
  { id: "subverting", skill: "lockpicking", per: "none" },
  { id: "treasureHunting", skill: "searching", per: "none" },
]);

/**
 * The hijinks with no page read for them: each can still be ordered and thrown on what a person types.
 * @param {(id: string) => string} nameOf
 * @returns {Kind[]}
 */
export const bareKinds = (nameOf) => KINDS.map(({ id, skill, per }) => ({
  id, name: nameOf(id), skill, outcome: "", planned: false, per, payDice: "", payGp: null, payZeroGp: null, payShare: 100, hasty: false, hastyDice: "", hastyGp: null, hastyChance: null,
  againstAc: null, victimPenalty: null, aids: "", aidBonus: null, particular: null, extraPenalty: null, charge1: "", charge2: "", charge3: "",
}));

const sum = (/** @type {Part[]} */ parts) => parts.reduce((n, part) => n + part.value, 0);
const told = (/** @type {Part[]} */ parts) => parts.filter(({ value }) => value !== 0);

/** @param {Part[]} parts */
export const totalOf = (parts) => sum(parts);

/**
 * The last row whose level the given one reaches.
 * @template {{level: number | null}} Row
 * @param {Row[]} rows in the page's order, lowest first
 * @param {number} level
 * @returns {Row | null}
 */
export const rungAt = (rows, level) => rows.findLast((row) => row.level !== null && row.level <= level) ?? null;

/**
 * The band a total falls in.
 * @template {Band} Row
 * @param {Row[]} bands
 * @param {number} total
 * @returns {Row | null}
 */
export const bandAt = (bands, total) => bands.find(({ min, max }) => total >= (min ?? -Infinity) && total <= (max ?? Infinity)) ?? null;

/**
 * How large a syndicate may grow: what its settlement holds, and what its hideout holds where that is less.
 * @param {Hideout[]} hideouts
 * @param {{marketClass: number | null, hideoutGp: number | null}} base
 * @returns {{members: number | null, level: number | null}}
 */
export function syndicateLimits(hideouts, { marketClass, hideoutGp }) {
  const here = hideouts.find((row) => row.marketClass === marketClass);
  if (!here) return { members: null, level: null };
  const afforded = hideouts.filter((row) => (row.valueGp ?? Infinity) <= (hideoutGp ?? 0)).reduce((n, row) => Math.max(n, row.members ?? 0), 0);
  return { members: here.members === null ? null : Math.min(here.members, afforded), level: here.level };
}

/**
 * The level a perpetrator's earnings are counted at: no more than the market allows, and never none.
 * @param {number} level
 * @param {number | null} most
 */
export const earningLevel = (level, most) => Math.max(1, Math.min(level, most ?? level));

/**
 * The one who leads a crew: the highest level, then the most charismatic.
 * @template {{level: number, cha: number}} Row
 * @param {Row[]} crew
 * @returns {Row | null}
 */
export const honchoOf = (crew) => crew.reduce((/** @type {Row | null} */ best, hand) => (!best || hand.level > best.level || (hand.level === best.level && hand.cha > best.cha) ? hand : best), null);

/**
 * The bonus of an unnamed ruffian, whose proficiencies nobody wrote down.
 * @param {number} level
 * @param {Figures} figures
 */
export function ruffianAid(level, figures) {
  const { ruffianLevel1, ruffianBonus1, ruffianLevel2, ruffianBonus2 } = figures;
  if (typeof ruffianLevel2 === "number" && level >= ruffianLevel2) return ruffianBonus2 ?? 0;
  return typeof ruffianLevel1 === "number" && level >= ruffianLevel1 ? ruffianBonus1 ?? 0 : 0;
}

/**
 * The names of the proficiencies that help a hijink, without what the page adds in brackets.
 * @param {Kind} kind
 */
export const aidsOf = (kind) => kind.aids.split(",").map((name) => name.replace(/\(.*\)/u, "").trim()).filter(Boolean);

/**
 * What changes a hijink's throw for the whole crew: work left undone, the victim, a named prize, a bigger haul and too many hands.
 * @param {Kind} kind
 * @param {Hijink} hijink
 * @param {{left: number, slots: number | null, figures: Figures}} now `left` is the days of planning or performing not done, `slots` the honcho's henchmen
 * @returns {Part[]}
 */
export function crewParts(kind, hijink, { left, slots, figures }) {
  const over = slots === null ? 0 : Math.max(0, hijink.crew.length - slots);
  return told([
    { key: "left", value: 0 - left * (figures["dayPenalty"] ?? 0) },
    { key: "victim", value: 0 - (hijink.victimLevel ?? 0) * (kind.victimPenalty ?? 0) },
    { key: "particular", value: hijink.particular ? 0 - (kind.particular ?? 0) : 0 },
    { key: "extra", value: 0 - hijink.extra * (kind.extraPenalty ?? 0) },
    { key: "crowd", value: 0 - over * (figures["crewPenalty"] ?? 0) },
    { key: "modifier", value: hijink.modifier },
  ]);
}

/**
 * The days of a phase still to do.
 * @param {{since: number | null, days: number | null}} span
 * @param {number} now
 * @param {number} secondsPerDay
 */
export function daysLeft({ since, days }, now, secondsPerDay) {
  if (days === null || since === null || secondsPerDay <= 0) return 0;
  return Math.max(0, days - Math.floor((now - since) / secondsPerDay));
}

/**
 * Whether one throw has its perpetrator caught.
 * @param {{natural: number | null, total: number, target: number | null, success: boolean}} thrown
 * @param {boolean} hot whether the perpetrator is still being looked for
 * @param {Figures} figures
 */
export function isCaught({ natural, total, target, success }, hot, figures) {
  const by = figures[hot ? "hotBy" : "caughtBy"] ?? Infinity;
  const low = figures[hot ? "hotLow" : "caughtLow"] ?? 0;
  if (natural !== null && natural <= low) return true;
  return !success && target !== null && target - total >= by;
}

/**
 * A crew's outcome: one caught takes every one who failed along.
 * @template {{success: boolean, caught: boolean}} Row
 * @param {Row[]} thrown
 * @returns {{success: boolean, rows: Row[]}}
 */
export function crewOutcome(thrown) {
  const any = thrown.some((row) => row.caught);
  return { success: thrown.some((row) => row.success), rows: thrown.map((row) => (any && !row.success ? { ...row, caught: true } : row)) };
}

/** How many months of income a syndicate's record keeps. */
const MONTHS_KEPT = 24;

/**
 * A syndicate's income by month with one more sum in it.
 * @param {readonly {at: number, gp: number}[]} income
 * @param {number | null} month the first second of the month it falls in, null in a world whose calendar has none
 * @param {number} gp
 * @returns {{at: number, gp: number}[]}
 */
export function incomeWith(income, month, gp) {
  const rows = income.map((row) => ({ at: row.at, gp: row.gp }));
  if (month === null) return rows;
  const held = rows.find((row) => row.at === month);
  if (held) held.gp += gp;
  else rows.push({ at: month, gp });
  return rows.slice(-MONTHS_KEPT);
}

/**
 * What a success is worth to the boss: the dice to roll, and what their total is multiplied by. Null where it brings no coin.
 * @param {Kind} kind
 * @param {{hasty: boolean, extra: number, victimLevel: number | null, levels: number}} done `levels` is those of the crew who succeeded, together
 * @returns {{dice: string, times: number, plus: number} | null}
 */
export function takingsOf(kind, { hasty, extra, victimLevel, levels }) {
  if (kind.per === "victim") {
    const level = victimLevel ?? 0;
    return kind.payGp === null ? null : { dice: "", times: level > 0 ? kind.payGp * level : kind.payZeroGp ?? 0, plus: 0 };
  }
  if (kind.per !== "perpetrator") return null;
  const share = kind.payShare / 100;
  if (hasty && kind.hastyDice) return { dice: kind.hastyDice, times: levels, plus: 0 };
  if (hasty && kind.hastyGp !== null) return { dice: "", times: kind.hastyGp * levels, plus: 0 };
  return kind.payGp === null ? null : { dice: kind.payDice, times: kind.payGp * levels * share, plus: extra * kind.payGp * share };
}

/**
 * Whether two printed names are one crime: a list may shorten a name another gives whole.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function sameCrime(a, b) {
  const [short = [], long = []] = [a, b].map((name) => name.toLowerCase().split(" ")).sort((one, two) => one.length - two.length);
  return short.every((word) => long.includes(word));
}

/**
 * The crime the charge die names.
 * @param {{charge1?: string, charge2?: string, charge3?: string}} kind a crime the page gives none for is absent
 * @param {number} die
 * @param {Figures} figures
 */
export function chargeAt({ charge1 = "", charge2 = "", charge3 = "" }, die, figures) {
  if (die <= (figures["chargeLow"] ?? 0)) return charge1;
  return die <= (figures["chargeMid"] ?? 0) ? charge2 : charge3;
}

/**
 * What an arrest costs its boss before the trial: the lawyer and the bribe.
 * @param {Arrest} arrest
 * @param {Figures} figures
 */
export const defenceCost = ({ lawyer, bribe }, figures) => (figures[`lawyer${lawyer}Gp`] ?? 0) + (figures[`${BRIBES[bribe] ?? "none"}Gp`] ?? 0);

/** What each rung of a bribe is added under, for a hand that knows bribery and for one that does not. */
const BRIBE_FIGURES = Object.freeze({ knows: ["", "briberDay", "briberWeek", "briberMonth"], plain: ["", "", "bribeWeek", "bribeMonth", "bribeYear"] });

/**
 * What a bribe adds to the trial. Paid past the last rung the page rates, it is worth that rung.
 * @param {Arrest} arrest
 * @param {Figures} figures
 */
function bribeWorth({ bribe, briber }, figures) {
  const keys = BRIBE_FIGURES[briber ? "knows" : "plain"];
  return figures[keys[Math.min(bribe, keys.length - 1)] ?? ""] ?? 0;
}

/**
 * What changes a trial's roll, before its evidence is thrown for.
 * @param {Arrest} arrest
 * @param {{cha: number, severity: number | null, figures: Figures}} known
 * @returns {Part[]}
 */
export function trialParts(arrest, { cha, severity, figures }) {
  return told([
    { key: "cha", value: cha },
    { key: "lawyer", value: arrest.lawyer },
    { key: "bribe", value: bribeWorth(arrest, figures) },
    { key: "severity", value: 0 - (severity ?? 0) },
    ...["branded", "maimed", "proscribed"].map((mark) => ({ key: mark, value: Reflect.get(arrest, mark) === true ? 0 - (figures[mark] ?? 0) : 0 })),
    { key: "modifier", value: arrest.modifier },
  ]);
}

/**
 * The words and the fine of a crime's punishment. A court that awards damages gives what the fine would have been.
 * @param {Crime | null} crime
 * @param {string} punishment
 * @returns {{text: string, gp: number}} `gp` is what the boss pays, less than nothing where the court pays the boss
 */
export function sentenceOf(crime, punishment) {
  if (!crime || punishment === "none") return { text: "", gp: 0 };
  if (punishment === "punitive") return { text: crime.punitive ?? "", gp: crime.punitiveGp ?? 0 };
  if (punishment === "lesser") return { text: crime.lesser ?? "", gp: crime.lesserGp ?? 0 };
  return punishment === "damages" ? { text: "", gp: 0 - (crime.standardGp ?? 0) } : { text: crime.standard ?? "", gp: crime.standardGp ?? 0 };
}

/** What a guilty plea is punished with: the first time less than the crime calls for. */
export const pleaOf = (/** @type {number} */ priors) => (priors > 0 ? "standard" : "lesser");

/**
 * What the members given no hijink pay their boss in a month, by the level of each.
 * @param {number[]} levels one entry for each member
 * @param {{level: number, gp: number | null}[]} rows
 * @param {number | null} most the highest level the market lets a member earn at
 * @returns {{gp: number, counted: {level: number, count: number, gp: number}[]}}
 */
export function memberTribute(levels, rows, most) {
  /** @type {Map<number, {level: number, count: number, gp: number}>} */
  const counted = new Map();
  for (const own of levels) {
    const row = rungAt(rows, Math.min(own, most ?? own));
    if (!row) continue;
    const line = counted.get(row.level) ?? { level: row.level, count: 0, gp: 0 };
    counted.set(row.level, { level: row.level, count: line.count + 1, gp: line.gp + (row.gp ?? 0) });
  }
  const lines = [...counted.values()].toSorted((a, b) => a.level - b.level);
  return { gp: lines.reduce((n, line) => n + line.gp, 0), counted: lines };
}

/**
 * How a new boss is taken: the Charisma of each, and the levels between them.
 * @param {{cha: number, level: number}} boss
 * @param {{formerCha: number, formerLevel: number | null, modifier: number}} former
 * @param {Figures} figures
 * @returns {Part[]}
 */
export const takeoverParts = (boss, { formerCha, formerLevel, modifier }, figures) => told([
  { key: "cha", value: boss.cha },
  { key: "levels", value: formerLevel === null ? 0 : (boss.level - formerLevel) * (figures["levelEach"] ?? 0) },
  { key: "formerCha", value: 0 - Math.max(0, formerCha) },
  { key: "modifier", value: modifier },
]);
