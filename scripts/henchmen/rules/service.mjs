/**
 * What a hireling's record reads as: the plain decisions behind the Service
 * panel a hireling's sheet carries and behind a row of the employer's roster.
 * Pure: every input is a plain value or a HenchmanRecord-shaped object. The
 * Foundry readers that feed these are in `scripts/henchmen/service-view.mjs`.
 */
import { sumPermanents, isActivePermanent, clampScore, effectiveLoyalty, loyaltyStartOf, startFromSheet } from "./loyalty.mjs";
import { clampPct, signed } from "../../lib/frame-model.mjs";
import { toNum as num } from "../../lib/util.mjs";
import { resolveShare } from "./wages.mjs";
import { JUDGE_PICK_CLASS } from "./candidates.mjs";

/** The roster's filter keys, in strip order; each but `all` is a bucket of `bucketOf`. */
export const ROSTER_FILTERS = Object.freeze(["all", "henchmen", "mercenaries", "specialists"]);

/** The bucket a retainer category sorts into; anything unnamed is a henchman. */
export function bucketOf(category) {
  if (category === "mercenary") return "mercenaries";
  if (category === "specialist") return "specialists";
  return "henchmen";
}

/** Whether a hireling of this category is a henchman, who takes a slot and a wage off the ladder. Loyalty is every hireling's (RR 166). */
export const isHenchman = (category) => bucketOf(category) === "henchmen";

/**
 * The wage clock's reading. `lastPaid` null is a clock never started (an
 * enrolled hireling owes nothing until the engine adopts them); otherwise
 * `behind` is the calendar months owed, `pct` the fill of the calendar month
 * under way (full while behind), `sinceDays` the days since the last payday and
 * `untilDays` the days until the month's end, when the next falls due (0 while
 * behind, 1 at the least). The caller reads the calendar: `behind` is
 * `monthsBetween(lastPaid, now)`, `monthStart` and `nextMonthStart` bound the
 * month `now` is in, and `day` is the calendar's day in seconds. With no month
 * (`monthStart` or `nextMonthStart` null) the fill and the countdown are blank.
 * @param {{lastPaid: number|null, now: number, behind: number, monthStart: number|null, nextMonthStart: number|null, day: number}} clock
 */
export function wageClock({ lastPaid, now, behind, monthStart, nextMonthStart, day }) {
  if (lastPaid == null || !Number.isFinite(Number(lastPaid))) {
    return { unset: true, behind: 0, pct: 0, tone: null, sinceDays: null, untilDays: null };
  }
  const elapsed = Math.max(0, num(now) - Number(lastPaid));
  const owed = Math.max(0, Math.floor(num(behind)));
  const span = nextMonthStart != null && monthStart != null ? Number(nextMonthStart) - Number(monthStart) : 0;
  const into = span > 0 ? num(now) - Number(monthStart) : 0;
  let untilDays = null;
  if (owed > 0) untilDays = 0;
  else if (span > 0 && day > 0) untilDays = Math.max(1, Math.ceil((Number(nextMonthStart) - num(now)) / day));
  return {
    unset: false,
    behind: owed,
    pct: owed > 0 ? 100 : span > 0 ? clampPct((into / span) * 100) : 0,
    tone: owed > 0 ? "neg" : null,
    sinceDays: day > 0 ? Math.floor(elapsed / day) : 0,
    untilDays,
  };
}

/**
 * The pieces an effective loyalty is summed from: the start at hiring, the
 * permanents still counting (and how many entries count), the employer's
 * Charisma and the employer's powers. `total` is the sum held to `bounds`.
 *
 * The start is the record's (`from: "record"`; zero is a figure). A record
 * with none reads the sheet's own Loyalty field when that holds a number
 * (`from: "sheet"`): the score is then the field's, and `start` is what leaves
 * the other parts summing to it. With neither, `from`, `start` and `total` are
 * null.
 * @param {object} record HenchmanRecord-shaped
 * @param {{chaLoyalty?: number, baseLoyaltyBonus?: number}} mods
 * @param {{min?: number, max?: number}} [bounds] the hireling's loyalty field's range
 * @param {number|null} [sheet] the sheet's own Loyalty field
 */
export function loyaltyParts(record, mods = {}, bounds, sheet = null) {
  const permanents = record?.loyalty?.permanents ?? [];
  const sum = sumPermanents(permanents);
  const cha = num(mods.chaLoyalty);
  const powers = num(mods.baseLoyaltyBonus);
  const total = effectiveLoyalty(record, { chaLoyalty: cha, baseLoyaltyBonus: powers }, bounds, sheet);
  const held = loyaltyStartOf(record);
  const from = held !== null ? "record" : total === null ? null : "sheet";
  return {
    start: from === "record" ? held : from === "sheet" ? startFromSheet(record, sheet, { chaLoyalty: cha, baseLoyaltyBonus: powers }) : null,
    from,
    permanents: sum,
    uncompensated: permanents.filter(isActivePermanent).length,
    cha,
    powers,
    total,
  };
}

/**
 * The pieces of an effective morale: the base (the sheet's own morale field,
 * handed in as `sheet`), the permanents still counting, and what the employer's
 * `moraleBase` power raises the base by. The power names the base itself (JJ
 * 328), handed in as `set`, and never lowers a higher one; 0 is no power.
 * `total` is held to `bounds`, the hireling's morale field's range.
 */
export function moraleParts(record, sheet = 0, set = 0, bounds) {
  const base = num(sheet);
  const permanents = sumPermanents(record?.morale?.permanents ?? []);
  const powers = num(set) ? Math.max(0, num(set) - base) : 0;
  return { base, permanents, powers, total: clampScore(base + powers + permanents, bounds) };
}

/**
 * Both permanent ledgers as rows, newest first, each carrying the
 * coordinates the compensate toggle writes back through (`track` + `index`
 * into that track's stored array). Words are left to the reader.
 */
export function ledgerEntries(record) {
  return ["loyalty", "morale"].flatMap((track) =>
    (record?.[track]?.permanents ?? [])
      .map((entry, index) => {
        const delta = num(entry.delta);
        return {
          track,
          index,
          compensated: Boolean(entry.compensated),
          delta,
          signed: signed(delta),
          tone: delta < 0 ? "neg" : delta > 0 ? "pos" : null,
          reason: entry.reason ?? "",
          note: entry.note ?? "",
          time: entry.time ?? null,
        };
      })
      .reverse(),
  );
}

/**
 * How a share is said: `half`, `full`, `none`, or a `pct` with its figure.
 * The record stores the fraction; this only decides the word for it.
 */
export function shareKind(fraction) {
  const n = Number(fraction);
  if (!Number.isFinite(n)) return { kind: "none", pct: 0 };
  if (n === 0.5) return { kind: "half", pct: 50 };
  if (n >= 1) return { kind: "full", pct: 100 };
  if (n <= 0) return { kind: "none", pct: 0 };
  return { kind: "pct", pct: Math.round(n * 100) };
}

/**
 * The terms as the panel reads them: the wage in force (the sheet's, else
 * the ladder's handed in as `ladder` for a henchman alone), its basis, the two
 * shares, the signing bonus, what of it is still owed (`signingOwed`) and the
 * arrears. `wageUnset` is a wage that comes to nothing, which bills nothing.
 * `wageFrom` names where the wage in force came from — `sheet`, `ladder` (also a
 * sheet wage equal to the `ladderStamp`, the ladder figure last stored beside it), or
 * null for none. The treasure share is the record's own figure, else the
 * imported one handed in as `shares`, else null; the experience share is the
 * one handed in as `xpShare` (`xpShareOf`: the sheet's field or the import).
 * `shareKind` is never asked about a missing figure; `shareFrom` names which
 * answered, per share.
 * @param {object} record HenchmanRecord-shaped
 * @param {{sheetWage?: unknown, ladder?: number, ladderStamp?: number|null, category?: string, shares?: {treasure?: number|null}, xpShare?: {value: number|null, from: string|null}}} given
 */
export function termsOf(record, { sheetWage = null, ladder = 0, ladderStamp = null, category = "henchman", shares = {}, xpShare = { value: null, from: null } } = {}) {
  const terms = record?.terms ?? {};
  const set = Number(sheetWage);
  const wage = set > 0 ? set : isHenchman(category) ? num(ladder) : 0;
  const wageFrom = set > 0 ? (ladderStamp !== null && set === Number(ladderStamp) ? "ladder" : "sheet") : wage > 0 ? "ladder" : null;
  const treasure = resolveShare(terms.treasureShare, shares.treasure);
  const xp = xpShare;
  return {
    wage,
    wageUnset: !(wage > 0),
    wageFrom,
    shareFrom: { treasure: treasure.from, xp: xp.from },
    basis: terms.wageBasis ?? "level",
    treasureShare: treasure.value == null ? null : shareKind(treasure.value),
    xpShare: xp.value == null ? null : shareKind(xp.value),
    signingBonus: num(terms.signingBonusGp),
    signingOwed: num(terms.signingBonusOwedGp),
    arrears: num(terms.arrearsGp),
    claimedEmployerLevel: terms.claimedEmployerLevel ?? null,
  };
}

/**
 * Which owed-bonus controls the Service panel offers: paying it and forgiving
 * it, both to whoever may edit the hireling, and neither once nothing is owed.
 * @param {{signingOwed?: number}} terms `termsOf`'s answer
 * @param {{isOwner?: boolean}} viewer
 * @returns {{pay: boolean, forgive: boolean}}
 */
export function signingControls(terms, { isOwner = false } = {}) {
  const owed = num(terms?.signingOwed) > 0;
  return { pay: owed && Boolean(isOwner), forgive: owed && Boolean(isOwner) };
}

/** The six scores a hire records, in the order `rolledOf` prints them. */
export const ROLLED_SCORES = Object.freeze(["str", "int", "wil", "dex", "con", "cha"]);

/**
 * The recorded rolls as the panel prints them: the six scores in order, or
 * null where none was recorded; the hit points rolled at hire with each
 * level's roll (`hpSteps`), or why none were (`hpUnrolled`). `judgePick` is a
 * class roll that left the class to the Judge; its `noClass` reason reads
 * "judgePick".
 */
export function rolledOf(record) {
  const r = record?.rolled ?? {};
  const a = r.attributes ?? {};
  const keys = ROLLED_SCORES;
  const scores = keys.every((k) => a[k] == null) ? null : keys.map((k) => (a[k] == null ? "—" : String(a[k])));
  const hpRoll = r.hpRoll ?? null;
  const judgePick = r.classKey === JUDGE_PICK_CLASS;
  const reason = hpRoll == null ? r.hpUnrolled || "" : "";
  const hpUnrolled = judgePick && reason === "noClass" ? "judgePick" : reason;
  return {
    scores,
    judgePick,
    classKey: r.classKey ?? "",
    level: r.level ?? null,
    template: r.template ?? "",
    hpRoll,
    hpSteps: hpRoll == null ? [] : (r.hpSteps ?? []),
    hpUnrolled,
    any: Boolean(scores || r.classKey || r.level != null || r.template || hpRoll != null || hpUnrolled),
  };
}

/**
 * The record's `rolled` hit-point slice for a hire: `built` is the classes
 * feature's `rebuildHitPoints` answer (null where the class carries no hit
 * dice), `classFound` whether an imported class matched the hireling at all.
 * Nothing is rolled in place of a missing class or missing dice; the slice
 * then names which was missing.
 * @param {boolean} classFound
 * @param {{max: number, steps: Array<{level: number, formula: string, total: number}>}|null} built
 * @returns {{hpRoll: number|null, hpSteps: Array<{level: number, formula: string, total: number}>, hpUnrolled: ""|"noClass"|"noDice"}}
 *   (a third reason, "judgePick", is `judgePickHitPoints`'s)
 */
export function hireHitPoints(classFound, built) {
  if (!classFound) return { hpRoll: null, hpSteps: [], hpUnrolled: "noClass" };
  if (!built) return { hpRoll: null, hpSteps: [], hpUnrolled: "noDice" };
  return {
    hpRoll: built.max,
    hpSteps: (built.steps ?? []).map((s) => ({ level: s.level, formula: s.formula, total: s.total })),
    hpUnrolled: "",
  };
}

/** The `rolled` hit-point slice for a hire whose class is the Judge's pick: nothing rolled, and why. */
export const judgePickHitPoints = () => ({ hpRoll: null, hpSteps: [], hpUnrolled: "judgePick" });

/**
 * Whether the Service panel offers Pick class: a seat that may edit the
 * hireling, a class roll that left the class to the Judge, and no class bound
 * on the actor yet (the roll's own key there binds nothing).
 */
export function offersClassPick(rolled, boundClass, { isOwner = false } = {}) {
  const bound = String(boundClass ?? "").trim();
  return Boolean(isOwner) && Boolean(rolled?.judgePick) && (!bound || bound === JUDGE_PICK_CLASS);
}

/**
 * Whether this hireling takes a henchman slot: `counted`, `noSlot` (a
 * companion the record exempts) or `none` for a category that never does.
 * Mirrors the count `checkHenchmanLimit` keeps.
 */
export function slotOf(record, category = "henchman") {
  if (!isHenchman(category)) return "none";
  return record?.special?.noSlot ? "noSlot" : "counted";
}

/** The Service tab's badge: one while a calamity's loyalty throw is owed, else nothing. */
export const serviceBadge = (record) => (record?.special?.pendingCalamity ? 1 : 0);

/** The rows of a roster the filter keeps; `all` keeps every row. */
export function filterRows(rows, filter = "all") {
  if (!ROSTER_FILTERS.includes(filter) || filter === "all") return rows;
  return rows.filter((r) => r.bucket === filter);
}

/** How many rows each filter would keep, keyed by filter. */
export function filterCounts(rows) {
  return Object.fromEntries(ROSTER_FILTERS.map((f) => [f, filterRows(rows, f).length]));
}
