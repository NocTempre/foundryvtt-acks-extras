// @ts-check
/**
 * The arithmetic of a vagary (JJ 111-117): which entry a roll comes to, what an
 * entry leaves in force and for how long, whose turn it is to throw, and what
 * is in force now. Every figure is handed in off the imported tables; a result
 * whose figure is not imported is left blank for the Judge. Foundry-free.
 */

/** @typedef {{id: string, name: string, min: number, max: number, text: string, does?: string, classSteps?: number, classMonths?: string, detail?: string}} Vagary `detail` is an entry's own paragraphs, where its page has them. */
/** @typedef {Record<string, string | number | null | undefined>} Figures The imported figures of the results. */
/** @typedef {Record<string, number | null>} Effects What a vagary in force does, by `EFFECT_KEYS`; null is a figure not imported. */
/** @typedef {{act: string, group: string, stack: string, count: number, name: string, every?: string}} Then What the end of it brings: a unit that leaves or dies, or a vagary that follows from the entry `stack` names. */
/** @typedef {{id: string, kind: string, does: string, name: string, from: number, until: number | null, note: string, effects: Effects, then?: Then | null}} Force A vagary in force. */
/** @typedef {"County" | "Duchy" | "Kingdom"} Tier The three sizes the pages scale a unit and a commander by. */
/** @typedef {{min: number, max: number}} Band */

/** What a vagary in force may change, in the order a window lists it. */
export const EFFECT_KEYS = Object.freeze(/** @type {const} */ ([
  "morale", "loyalty", "wagePct", "supplyPct", "supplied", "hpPerDay", "attackPerDay", "speedPct", "recon", "foeRecon", "foeSpies", "initiative", "weather", "nextRoll", "classSteps", "pricePct", "hiringPct", "mercenaryCrop", "levyTraining",
  "baseMorale", "moraleRoll", "hijinks", "nextPeace",
]));

/** The effects that multiply; any other adds. */
const FACTORS = Object.freeze(["mercenaryCrop", "levyTraining"]);

/** @typedef {"day" | "week" | "month" | "season" | "period" | "openMonth"} SpanUnit */
/** @typedef {string | number | {dice: string, times: string} | {minus: string}} Source A figure's name, a number the rule itself says, dice times a figure, or a figure taken away. */
/** @typedef {{effects: Record<string, Source>, span: [Source, SpanUnit] | null, also?: Lasting}} Lasting `also` is what lasts another length of time. */

/** @type {Lasting["span"]} */
const ONE_WEEK = [1, "week"];

/** @type {Readonly<Record<string, Lasting>>} What each lasting result does and how long; a null span runs until the Judge ends it. */
const LASTING = Object.freeze({
  biddingWar: { effects: { hiringPct: { dice: "biddingDice", times: "biddingStep" } }, span: ["biddingMonths", "month"] },
  weakRecruits: { effects: { levyTraining: 0 }, span: [1, "openMonth"] },
  stoutRecruits: { effects: { levyTraining: "stoutTimes" }, span: [1, "openMonth"] },
  surplus: { effects: { mercenaryCrop: "cropTimes" }, span: ["cropPeriods", "period"] },
  alliance: { effects: {}, span: null },
  warDeclared: { effects: {}, span: null },
  campFollowers: { effects: { speedPct: { minus: "campSpeed" }, foeSpies: "campSpies" }, span: null },
  falseGuides: { effects: { speedPct: "falseSpeedPct", foeRecon: "falseRecon" }, span: ONE_WEEK },
  supplyShort: { effects: { supplied: 0, hpPerDay: "shortHp", attackPerDay: "shortAttack" }, span: ONE_WEEK },
  badWeather: { effects: { weather: -1 }, span: ["stormWeeks", "week"] },
  goodWeather: { effects: { weather: 1 }, span: ONE_WEEK },
  illOmen: { effects: { morale: "illOmenMorale", nextRoll: { minus: "illOmenRoll" } }, span: ONE_WEEK },
  goodOmen: { effects: { morale: "goodOmenMorale", nextRoll: "goodOmenRoll" }, span: ONE_WEEK },
  legend: { effects: { morale: "legendMorale" }, span: null },
  supplyBoon: { effects: { supplied: 1 }, span: ONE_WEEK, also: { effects: { classSteps: "boonClass" }, span: [1, "openMonth"] } },
  peasants: { effects: { recon: "peasantRecon" }, span: ONE_WEEK },
  guides: { effects: { speedPct: "guideSpeedPct" }, span: ONE_WEEK },
  ministers: { effects: { morale: "ministerMorale" }, span: null },
  plans: { effects: { initiative: 1 }, span: null },
});

/** @type {Readonly<Record<string, Readonly<Record<string, Lasting>>>>} What a result does where the ruler's month and the army's campaign differ. */
const BY_KIND = Object.freeze({
  recruitment: { profiteers: { effects: { pricePct: "profitPct" }, span: ["profitSeasons", "season"] } },
  war: {
    profiteers: { effects: { pricePct: "profitPct" }, span: null },
    brigands: { effects: { supplyPct: "raidSupplyPct", recon: "raidRecon" }, span: null },
  },
});

/** @type {(kind: string, does: string) => Lasting | null} What a result leaves in force, null for one that is over as it comes. */
export const lastingOf = (kind, does) => BY_KIND[kind]?.[does] ?? LASTING[does] ?? null;

/**
 * A figure's number, thrown for where it is dice; null where it is not imported.
 * @param {Source} source
 * @param {Figures} figures
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<number | null>}
 */
export async function figureOf(source, figures, throwOne) {
  if (typeof source === "number") return source;
  if (typeof source === "object") {
    const base = await figureOf("minus" in source ? source.minus : source.dice, figures, throwOne);
    const times = "minus" in source ? -1 : await figureOf(source.times, figures, throwOne);
    return base === null || times === null ? null : base * times;
  }
  const held = figures[source];
  if (typeof held === "number") return held;
  return held ? throwOne(held) : null;
}

/** @type {<B extends Band>(rows: B[], total: number) => B | null} the row a total comes to; one off either end takes the end it passed */
export const bandAt = (rows, total) => rows.findLast((row) => row.min <= total) ?? rows[0] ?? null;

/** @type {(rows: Band[], total: number | null) => "best" | "worst" | null} Which end of the table a total passed, where the Judge picks for this ruler (JJ 111). */
export function beyond(rows, total) {
  if (total === null || rows.length === 0) return null;
  if (total > Math.max(...rows.map(({ max }) => max))) return "best";
  return total < Math.min(...rows.map(({ min }) => min)) ? "worst" : null;
}

/**
 * Which of two throws stands: `better` keeps the higher, `worse` the lower.
 * @param {number[]} thrown
 * @param {"better" | "worse" | null} keep
 */
export const kept = (thrown, keep) => (keep === null ? thrown[0] ?? 0 : Math[keep === "better" ? "max" : "min"](...thrown));

/** @type {Readonly<Record<string, Tier>>} */
const TIERS = Object.freeze({ empire: "Kingdom", kingdom: "Kingdom", principality: "Duchy", duchy: "Duchy" });

/** @type {(kind: string) => Tier} The size a realm's units and brigands come in (JJ 111, 113). */
export const tierOf = (kind) => TIERS[kind] ?? "County";

/** @type {(figures: Figures, tier: Tier, mounted: boolean) => number | null} The bodies of a unit won or lost at that size. */
export const unitSize = (figures, tier, mounted) => {
  const size = figures[`${mounted ? "horse" : "foot"}${tier}`];
  return typeof size === "number" ? size : null;
};

/** @type {(rows: Force[], now: number) => Force[]} The vagaries not over yet. */
export const inForce = (rows, now) => rows.filter(({ until }) => until === null || until > now);

/** @type {(row: Force) => boolean} Whether a vagary still waits to move the next roll, which it does however long that takes (JJ 114-115). */
export const awaitsRoll = ({ effects }) => typeof effects["nextRoll"] === "number";

/** @type {(row: Force) => Force} A vagary whose part in the next roll is spent. */
export const spent = (row) => ({ ...row, effects: Object.fromEntries(Object.entries(row.effects).filter(([key]) => key !== "nextRoll")) });

/**
 * The vagaries once more come: bad weather that returns while it lasts runs on longer (JJ 115), any other stands beside the first.
 * @param {Force[]} rows
 * @param {Force[]} more
 * @returns {Force[]}
 */
export const joined = (rows, more) => more.reduce((all, one) => {
  const running = all.find(({ does, until }) => does === "badWeather" && one.does === does && until !== null && until > one.from);
  if (!running || one.until === null) return [...all, one];
  const until = Number(running.until) + one.until - one.from;
  return all.map((row) => (row === running ? { ...row, until } : row));
}, rows);

/** @type {(rows: Force[], now: number) => Force[]} The vagaries that are over. */
export const over = (rows, now) => rows.filter(({ until }) => until !== null && until <= now);

/**
 * What is in force now, a row for each figure of each vagary, for the tools that count it.
 * @param {Force[]} rows
 * @param {number} now
 * @returns {{key: string, value: number, label: string}[]}
 */
export const effectsIn = (rows, now) => inForce(rows, now).flatMap(({ name, effects }) => Object.entries(effects).flatMap(([key, value]) => (value === null ? [] : [{ key, value, label: name }])));

/**
 * What one figure comes to over every vagary in force: a sum, or a product for a factor.
 * @param {{key: string, value: number}[]} effects
 * @param {string} key
 */
export function totalOf(effects, key) {
  const values = effects.filter((one) => one.key === key).map(({ value }) => value);
  return FACTORS.includes(key) ? values.reduce((product, value) => product * value, 1) : values.reduce((sum, value) => sum + value, 0);
}

/** @typedef {"garrison" | "campaign" | "besieging" | "besieged"} Where */

/** Where an army may stand. */
export const WHERE = Object.freeze(/** @type {const} */ (["garrison", "campaign", "besieging", "besieged"]));

/** @type {(where: Where) => boolean} Whether an army is part of a siege, which throws twice and takes the worse (JJ 113). */
export const inSiege = (where) => where === "besieging" || where === "besieged";

/**
 * When an army is next thrown for: each week from the end of its first months out, or from the start of a siege.
 * A clock set back owes no throw already made: the next one is after `thrownTo`.
 * @param {{where: Where, since: number | null, thrownTo?: number | null}} state
 * @param {{now: number, week: number, grace: number}} times `grace` is how long a campaign runs before the first throw
 * @returns {number | null} null for an army in garrison or one whose start is not said
 */
export function nextThrow({ where, since, thrownTo = null }, { now, week, grace }) {
  if (where === "garrison" || since === null) return null;
  const first = since + (inSiege(where) ? 0 : grace) + week;
  const after = Math.max(now, thrownTo ?? now);
  return after < first ? first : first + (Math.floor((after - first) / week) + 1) * week;
}

/**
 * The moments a weekly throw fell due while the clock moved, the first first.
 * @param {{where: Where, since: number | null, thrownTo?: number | null}} state
 * @param {{from: number, to: number, week: number, grace: number}} times
 * @returns {number[]}
 */
export function throwsBetween(state, { from, to, week, grace }) {
  const next = nextThrow(state, { now: from, week, grace });
  return next === null || next > to ? [] : Array.from({ length: Math.floor((to - next) / week) + 1 }, (_, i) => next + i * week);
}

/**
 * Whether a disease a unit failed to throw off kills it (JJ 114).
 * @param {{natural: number | null, total: number, target: number}} save
 * @param {number | null | undefined} diesBy how far short of the save is death
 */
export const deadly = ({ natural, total, target }, diesBy) => natural === 1 || (typeof diesBy === "number" && target - total >= diesBy);

/**
 * The realms nearest a ruler's own in size, the closest first.
 * @template {{families: number}} R
 * @param {R[]} realms
 * @param {number} families
 * @returns {R[]}
 */
export const nearest = (realms, families) => realms.toSorted((a, b) => Math.abs(a.families - families) - Math.abs(b.families - families));
