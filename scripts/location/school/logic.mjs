// @ts-check
/**
 * The sums of a gladiator school, over plain data. A term left blank answers
 * null, and what is worked out from it is left to the hand that presses.
 */

/** @typedef {import("./fields.mjs").Fighter} Fighter */
/** @typedef {import("./fields.mjs").Staff} Staff */
/** @typedef {import("./fields.mjs").Terms} Terms */
/** @typedef {"won" | "lost" | "slain"} Fate */

const WHOLE = 100;

/** The roles whose number the terms set, with the terms that set it. */
export const COUNTED = Object.freeze({ trainer: "perTrainer", master: "perMaster", guard: "perGuard", healer: "perHealer" });
/** The wage term a role is taken on at. */
export const WAGES = Object.freeze({ trainer: "wageTrainer", master: "wageMaster", guard: "wageGuard", healer: "wageHealer" });

/**
 * The fighters a school feeds and guards, those in training with them.
 * @param {Fighter[]} fighters
 */
export const kept = (fighters) => fighters.filter(({ state }) => state === "ready" || state === "training");

/**
 * A fighter's contests with `n` of them in the last year: the newest kept, and any more counted as of now.
 * @param {number[]} fights
 * @param {number[]} inYear those of `fights` in the last year
 * @param {number} n
 * @param {number} now
 */
export function fightsOf(fights, inYear, n, now) {
  if (n === inYear.length) return fights;
  const held = n > 0 ? inYear.slice(-n) : [];
  return [...fights.filter((time) => !inYear.includes(time)), ...held, ...Array.from({ length: n - held.length }, () => now)];
}

/**
 * A school's fighters and staff as roster rows of its faction, each person once. `school` marks them, since whoever does not run the school is shown none.
 * @param {{school?: {fighters: Fighter[], staff: Staff[]}}} faction
 * @param {Set<string>} listed the uuids the roster names already
 * @param {(uuid: string) => {name: string, img?: string | null} | null} resolve one the world no longer holds is left out
 */
export function schoolPeople({ school: { fighters, staff } = { fighters: [], staff: [] } }, listed, resolve) {
  const seen = new Set(["", ...listed]);
  return [...kept(fighters).map(({ uuid }) => ({ uuid, count: 1 })), ...staff].flatMap(({ uuid, count }) => {
    const actor = seen.has(uuid) ? null : resolve(uuid);
    seen.add(uuid);
    return actor ? [{ uuid, name: actor.name, img: actor.img ?? "", kind: "actor", quantity: count, ownerUuid: "", notes: "", hidden: false, derived: true, school: true }] : [];
  });
}

/**
 * A sum to the nearest step, as it stands where there is none.
 * @param {number} gp
 * @param {number | null} step
 */
const stepped = (gp, step) => (step ? Math.ceil(gp / step - 1 / 2) * step : Math.round(gp * WHOLE) / WHOLE);

/**
 * What one contest of a fighter rents for before any bargain, or null where nothing says.
 * @param {Pick<Fighter, "worth" | "rent">} fighter its own fee, else the terms' share of its worth
 * @param {Terms} terms
 * @param {{veteran: boolean, death: boolean}} how
 * @returns {number | null}
 */
export function feeOf({ worth, rent }, terms, { veteran, death }) {
  const share = veteran ? (terms.rentVeteran ?? terms.rent) : terms.rent;
  const value = worth ?? (veteran ? null : terms.worth);
  const plain = rent ?? (share === null || value === null ? null : (value * share) / WHOLE);
  if (plain === null) return null;
  // The death multiplies the fee as it is quoted, so the step is taken before it.
  const step = rent === null ? terms.roundTo : null;
  return stepped(stepped(plain, step) * (death ? (terms.deathTimes ?? 1) : 1), step);
}

/**
 * What a fighter is paid for a win, or null where nothing says. It follows the whole fee, never a bargain.
 * @param {Pick<Fighter, "prize">} fighter
 * @param {Terms} terms
 * @param {number | null} fee
 */
export function prizeOf({ prize }, terms, fee) {
  if (prize !== null) return prize;
  return terms.prize === null || fee === null ? null : stepped((fee * terms.prize) / WHOLE, terms.roundTo);
}

/**
 * How a rented fighter fares on a throw: slain on the lowest results, beaten on
 * the next, the winner on the rest. Null where the terms do not say.
 * @param {number} total
 * @param {Terms} terms
 * @param {boolean} death a contest to the death, where nobody is beaten and lives
 * @returns {Fate | null}
 */
export function fateOf(total, { slain, lost, slainDeath }, death) {
  if (death) {
    if (slainDeath === null) return null;
    return total <= slainDeath ? "slain" : "won";
  }
  if (slain === null || lost === null) return null;
  if (total <= slain) return "slain";
  return total <= lost ? "lost" : "won";
}

/** @type {(dice: string) => boolean} Whether typed dice can be thrown; any others are asked for, as blank ones are. */
const throwable = (dice) => Boolean(dice) && Roll.validate(dice);

/**
 * Whether the terms say how a rented fighter fares.
 * @param {Terms} terms
 * @param {boolean} death
 */
export const throwsFate = (terms, death) => throwable(terms.fateRoll) && fateOf(1, terms, death) !== null;

/**
 * The highest result a trainee fails the training on, or null where the terms do not say.
 * @param {Terms} terms
 * @param {boolean} unfit
 */
export function failsAt({ gradRoll, gradFail, gradFailUnfit }, unfit) {
  if (!throwable(gradRoll)) return null;
  return unfit ? gradFailUnfit : gradFail;
}

/**
 * How many of a role a school of so many fighters needs, or null where the terms do not say.
 * @param {number} heads
 * @param {number | null} per
 */
export const needed = (heads, per) => (per ? Math.ceil(heads / per) : null);

/**
 * How many a school has of a role.
 * @param {Staff[]} staff
 * @param {string} role
 */
export const have = (staff, role) => staff.filter((one) => one.role === role).reduce((sum, { count }) => sum + count, 0);

/**
 * The roles a school is short of.
 * @param {{fighters: Fighter[], staff: Staff[], terms: Terms}} school
 * @returns {{role: string, have: number, needed: number}[]}
 */
export function shortOf({ fighters, staff, terms }) {
  const heads = kept(fighters).length;
  return Object.entries(COUNTED).flatMap(([role, key]) => {
    const wanted = needed(heads, terms[key]);
    const held = have(staff, role);
    // A healer is called in by the month only where none is on the staff.
    if (wanted === null || held >= wanted || (role === "healer" && held === 0 && terms.healEach !== null)) return [];
    return [{ role, have: held, needed: wanted }];
  });
}

/**
 * What one month of a school costs, part by part.
 * @param {{fighters: Fighter[], staff: Staff[], terms: Terms}} school
 * @param {(member: Staff) => boolean} paidElsewhere whether a staff row is on its keeper's own payroll
 */
export function monthCost({ fighters, staff, terms }, paidElsewhere) {
  const heads = kept(fighters).length;
  const wages = staff.filter((one) => !paidElsewhere(one)).reduce((sum, { count, wage }) => sum + count * (wage ?? 0), 0);
  return { upkeep: heads * (terms.upkeep ?? 0), wages, healer: have(staff, "healer") > 0 ? 0 : heads * (terms.healEach ?? 0) };
}

/**
 * What a month's games pay one school: the town's spending, by the school's part
 * of the town's fighters. Null where the terms or the town's families are not known.
 * @param {number} heads
 * @param {Terms} terms
 * @param {number | null} families
 */
export function monthPurse(heads, { fund, rivals }, families) {
  if (fund === null || rivals === null || !families || heads === 0) return null;
  return Math.floor((fund * families * heads) / (heads + rivals));
}

/**
 * Whether a fighter has fought its way out of its contract.
 * @param {{won: number, lost: number}} record
 * @param {Terms} terms
 */
export const hasEarnedOut = ({ won, lost }, { freeWins, freeFights }) => (freeWins !== null && won >= freeWins) || (freeFights !== null && won + lost >= freeFights);
