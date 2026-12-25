// @ts-check
/**
 * Living expenses (RR 173, an optional rule): what a month's spending comes to,
 * the everyday living that fills it up, and the level it makes a character seem.
 * Pure module: every printed figure is passed in, and one that is null limits nothing.
 */

/** @typedef {"settle" | "now" | "none"} Purse  When a line's coin leaves the purse: as the month is settled, as the line is added, or never. */

/** @typedef {{name: string, kind: string, count: number, each: number | null, value: number | null, monthly: boolean, purse: Purse}} ExpenseLine */

/** @typedef {{share: number | null, rentDivisor: number | null, horses: number | null, dogs: number | null}} PrintedFigures  The imported figures: the most one expense may be of the whole, a home's value to its monthly rent, and the animals each level may count. */

/** @typedef {{level?: number, expected?: number, most?: number, paid?: number, due?: number, everyday?: number, take?: number, seen?: number}} LivingEdits  The figures a hand set; an absent one is worked out. */

/** @typedef {{amount: number, coin: number, standing: boolean}} LineFigures  What a line counts for, what it takes from the purse at settling, and whether it counts already. */

/** The kinds of expense, in the order the form lists them. */
export const EXPENSE_KINDS = Object.freeze(["rent", "home", "staff", "trainer", "stable", "kennel", "gift", "revel", "other"]);

/** The figures of the board, each worked out from the ones before it. */
export const BOARD_FIGURES = Object.freeze(/** @type {const} */ (["level", "expected", "most", "paid", "due", "everyday", "take", "seen"]));

/**
 * To the copper.
 * @param {number} gp
 * @returns {number}
 */
const cents = (gp) => Math.round(gp * 100) / 100;

/**
 * One line's figures. A home with no amount of its own is the imported fraction
 * of its value, null where neither is known.
 * @param {ExpenseLine} line
 * @param {number} level  the character's own level, which the animals that count follow
 * @param {PrintedFigures} printed
 * @returns {LineFigures & {each: number | null, counted: number}}
 */
export function lineFigures(line, level, printed) {
  const count = Math.max(0, line.count);
  const implied = line.kind === "home" && line.value !== null && printed.rentDivisor ? cents(line.value / printed.rentDivisor) : null;
  const each = line.each ?? implied;
  const perLevel = { stable: printed.horses, kennel: printed.dogs }[line.kind] ?? null;
  const counted = perLevel === null ? count : Math.min(count, perLevel * Math.max(0, level));
  const standing = line.purse !== "settle";
  return { each, counted, amount: cents((each ?? 0) * counted), coin: standing ? 0 : cents((each ?? 0) * count), standing };
}

/**
 * What a month's spending counts for once no single expense counts beyond `most`.
 * @param {number[]} amounts
 * @param {number | null} most
 * @returns {number}
 */
const held = (amounts, most) => amounts.reduce((sum, x) => sum + (most === null ? x : Math.min(x, most)), 0);

/**
 * The everyday living that brings the month up to `expected`: the plain
 * remainder, or more where one expense is over its share of the whole and so
 * counts for less than it cost. A whole gold piece, rounded up.
 * @param {number[]} amounts
 * @param {number} expected
 * @param {number | null} share
 * @returns {number}
 */
export function everydayLiving(amounts, expected, share) {
  const sum = held(amounts, null);
  const largest = Math.max(0, ...amounts);
  const plain = expected - sum;
  const short = share !== null && largest > share * Math.max(expected, sum) ? (plain + largest - share * sum) / (1 + share) : plain;
  return Math.max(0, Math.ceil(cents(short)));
}

/**
 * The level a month's spending answers to: the highest whose wage it covers, the
 * ladder's lowest where it covers none, null with no ladder.
 * @param {number} spent
 * @param {[level: number, wage: number][]} ladder
 * @returns {number | null}
 */
export function levelOfSpending(spent, ladder) {
  if (ladder.length === 0) return null;
  const covered = ladder.filter(([, wage]) => wage <= spent).map(([level]) => level);
  return covered.length > 0 ? Math.max(...covered) : Math.min(...ladder.map(([level]) => level));
}

/**
 * The month as the board shows it, each figure a hand set standing in for the
 * one worked out and moving those after it. `expected` null is a ladder not
 * imported and no figure typed: nothing after it can be worked out.
 * @param {{lines: LineFigures[], level: number, ladder: [level: number, wage: number][], share: number | null, edits?: LivingEdits}} month
 */
export function monthFigures({ lines, level: own, ladder, share, edits = {} }) {
  const level = edits.level ?? own;
  const rung = levelOnLadder(level, ladder);
  const expected = edits.expected ?? rung;
  const amounts = lines.map((l) => l.amount);
  const standing = lines.filter((l) => l.standing).map((l) => l.amount);
  const paid = edits.paid ?? cents(held(standing, null));
  const coin = cents(lines.reduce((sum, l) => sum + l.coin, 0));
  const due = edits.due ?? coin;
  const typed = [paid - held(standing, null), due - coin].map(cents).reduce((a, b) => a + b, 0);
  const everyday = edits.everyday ?? (expected === null ? 0 : everydayLiving(amounts, expected - typed, share));
  const whole = held(amounts, null) + typed + everyday;
  const most = edits.most ?? (share === null ? null : cents(whole * share));
  const take = edits.take ?? cents(due + everyday);
  const counted = cents(Math.max(0, held(amounts, most) + typed + everyday + take - due - everyday));
  const seen = edits.seen ?? seenLevel(counted, expected, level, ladder);
  const sofar = cents(held(standing, share === null ? null : held(standing, null) * share));
  return {
    level, expected, most, paid, due, everyday, take, counted, seen,
    asItStands: { counted: sofar, seen: seenLevel(sofar, expected, level, ladder) },
  };
}

/**
 * The wage of a level, held between the ladder's ends.
 * @param {number} level
 * @param {[level: number, wage: number][]} ladder
 * @returns {number | null}
 */
function levelOnLadder(level, ladder) {
  if (ladder.length === 0) return null;
  const levels = ladder.map(([l]) => l);
  const at = Math.max(Math.min(...levels), Math.min(Math.max(...levels), Math.round(level)));
  return ladder.find(([l]) => l === at)?.[1] ?? null;
}

/**
 * The level a character seems: never under the level they live as once what is
 * expected is met, and never at it while short, whatever a hand set as expected.
 * @param {number} counted
 * @param {number | null} expected
 * @param {number} level
 * @param {[level: number, wage: number][]} ladder
 * @returns {number | null}
 */
function seenLevel(counted, expected, level, ladder) {
  const answered = levelOfSpending(counted, ladder);
  if (expected === null) return answered;
  if (counted >= expected) return Math.max(level, answered ?? level);
  return answered === null ? null : Math.max(0, Math.min(answered, level - 1));
}

/**
 * The lines the next month opens with: the monthly ones, any paid early this month due again.
 * @param {Record<string, ExpenseLine>} lines
 * @returns {Record<string, ExpenseLine>}
 */
export const carriedLines = (lines) =>
  Object.fromEntries(Object.entries(lines).filter(([, line]) => line.monthly).map(([id, line]) => [id, { ...line, purse: /** @type {Purse} */ (line.purse === "none" ? "none" : "settle") }]));
