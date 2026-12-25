// @ts-check
/* global game, ChatMessage, foundry */
/**
 * A character's living expenses (RR 173): the list kept on the character, the
 * month's settling, and the level the last month settled makes it seem to those
 * it hires. The arithmetic is `rules/living-expenses.mjs`; every figure it is
 * given comes from the imported tables or a hand.
 */
import { MODULE_ID, FLAG_LIVING, SETTING_LIVING } from "../constants.mjs";
import { getSetting } from "../settings.mjs";
import { henchmenSets, refuseQuiet, refuseSay } from "../rules.mjs";
import { optCite } from "../rules/tables.mjs";
import { henchmanWageCite } from "../rules/wages.mjs";
import { BOARD_FIGURES, carriedLines, lineFigures, monthFigures } from "../rules/living-expenses.mjs";
import { now } from "../time.mjs";
import { postInChatMode, postToJudges } from "../../lib/roll-audience.mjs";
import { registerCardAction } from "../chat/cards.mjs";
import { classLevel, hirelingsOf, inService } from "../../lib/actor-read.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { serialLane } from "../../lib/lanes.mjs";
import { sinkCoin, spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { optTable } from "../../lib/tables.mjs";
import { isPrimaryGM, makeLoc, replaced } from "../../lib/util.mjs";
import { isJudge } from "../../lib/throw-dialog.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { monthStart, monthsBetween, nextMonthStart } from "../../lib/world-time.mjs";

/** @typedef {import("../rules/living-expenses.mjs").ExpenseLine} ExpenseLine */
/** @typedef {import("../rules/living-expenses.mjs").LivingEdits} LivingEdits */
/** @typedef {import("../rules/living-expenses.mjs").PrintedFigures} PrintedFigures */

/**
 * What a character's flag holds. `month` is the start of the month the lines are
 * for, null before the first is stamped; `seen` is the last month closed;
 * `reminded` the month whose end the Judges were last told of.
 * @typedef {{lines: Record<string, ExpenseLine>, edits: LivingEdits, month: number | null, seen: {level: number, counted: number} | null, reminded: number | null}} Ledger
 */

const LANG_PREFIX = "ACKS-HENCHMEN.living";
const loc = makeLoc(LANG_PREFIX);

const T = `modules/${MODULE_ID}/templates/henchmen/chat`;

/** Whether the world keeps living expenses. */
export const livingOn = () => getSetting(SETTING_LIVING) === true;

/**
 * Whether this actor pays its own way: a character in nobody's service.
 * @param {Actor.Stored} actor
 * @returns {boolean}
 */
export const livesOnOwn = (actor) => actor.type === ACTOR_TYPE.character && !inService(actor);

/**
 * A character's ledger, whole whatever is stored.
 * @param {Actor.Stored} actor
 * @returns {Ledger}
 */
export function ledgerOf(actor) {
  const kept = /** @type {Partial<Ledger> | undefined} */ (/** @type {{getFlag: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (actor)).getFlag(MODULE_ID, FLAG_LIVING));
  return { lines: {}, edits: {}, month: null, seen: null, reminded: null, ...kept };
}

/**
 * Store part of a ledger. The flag is replaced whole, so a line taken off is gone.
 * @param {Actor.Stored} actor
 * @param {Partial<Ledger>} changes
 */
export async function writeLedger(actor, changes) {
  const ledger = ledgerOf(actor);
  const next = { ...ledger, month: ledger.month ?? monthStart(now()), ...changes };
  await actor.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${FLAG_LIVING}`]: replaced(next) }));
}

/**
 * The printed figures the rule reads, null for each not imported.
 * @returns {PrintedFigures}
 */
export function printedFigures() {
  const table = /** @type {Record<string, unknown> | null} */ (optTable("wages", "livingExpenses"));
  const figure = (/** @type {string} */ key) => {
    const n = table?.[key];
    return typeof n === "number" && n > 0 ? n : null;
  };
  return { share: figure("maxShare"), rentDivisor: figure("rentDivisor"), horses: figure("warhorsesPerLevel"), dogs: figure("dogsPerLevel") };
}

/**
 * A page as read at import, else the one the module cites.
 * @param {unknown} read
 * @param {string} printed
 * @returns {string}
 */
const pageOf = (read, printed) => (typeof read === "string" && read !== "" ? read : printed);

/** The page the rule's own figures were read from, else the page they are printed on. */
export const livingCite = () => pageOf(optCite("wages", "livingExpenses"), "RR 173");

/** The page of the wage ladder, else the page it is printed on. */
export const ladderCite = () => pageOf(henchmanWageCite(), "RR 168");

/**
 * The standard of living a month's spending answers to (RR 123), by the table's own words; "" where none is imported or nothing is spent.
 * @param {number} gp
 * @returns {string}
 */
export function standardOf(gp) {
  const rows = /** @type {{rows?: {standard: string, from: number}[]} | null} */ (optTable("wages", "livingStandards"))?.rows ?? [];
  return rows.filter(({ from }) => from <= gp).toSorted((a, b) => b.from - a.from)[0]?.standard ?? "";
}

/**
 * The henchman's wage by level, lowest first: the ladder, else the grid `henchmanWage` falls back to.
 * @returns {[level: number, wage: number][]}
 */
function wageLadder() {
  const byLevel = /** @type {{byLevel?: Record<string, number>} | null} */ (optTable("wages", "henchmanWageByLevel"))?.byLevel;
  const rows = byLevel ? [] : /** @type {{rows?: {level: number, wage: number}[]} | null} */ (optTable("availability", "henchmanAvailability"))?.rows ?? [];
  const rungs = byLevel ? Object.entries(byLevel) : rows.map((r) => [r.level, r.wage]);
  return rungs.map((rung) => /** @type {[number, number]} */ (rung.map(Number))).filter(([l, w]) => Number.isFinite(l) && Number.isFinite(w)).toSorted((a, b) => a[0] - b[0]);
}

/**
 * Where a character's open month stands: `behind` counts the month ends passed
 * since it began, `settled` is a month closed before its end, `endsAt` when the
 * open one ends (null with no calendar month).
 * @param {Actor.Stored} actor
 * @param {number} [time]
 */
export function openMonth(actor, time = now()) {
  const current = monthStart(time);
  const month = ledgerOf(actor).month ?? current;
  const settled = month !== null && current !== null && month > current;
  return { month, settled, behind: month === null || settled ? 0 : monthsBetween(month, time), endsAt: nextMonthStart(time) };
}

/**
 * A character's open month: each line with its figures, and the figures of the whole.
 * @param {Actor.Stored} actor
 * @param {LivingEdits} [edits] what a hand set, the saved ones by default
 */
export function livingMonth(actor, edits = ledgerOf(actor).edits) {
  const own = classLevel(actor);
  const printed = printedFigures();
  const lines = Object.entries(ledgerOf(actor).lines).map(([id, line]) => ({ id, ...line, figures: lineFigures(line, own, printed) }));
  return { own, printed, lines, edits, figures: monthFigures({ lines: lines.map((l) => l.figures), level: own, ladder: wageLadder(), share: printed.share, edits }) };
}

/** @typedef {ReturnType<typeof livingMonth>} LivingMonth */

/**
 * The level a character seems by the last month closed; null where the rule is
 * off, the character does not pay its own way, or no month has been closed.
 * @param {unknown} character  an actor, or nothing
 * @returns {number | null}
 */
function seenAsLevel(character) {
  const actor = /** @type {Actor.Stored | null | undefined} */ (character);
  if (!actor || !livingOn() || !livesOnOwn(actor)) return null;
  return ledgerOf(actor).seen?.level ?? null;
}

/**
 * How many levels a henchman seems above its employer, by how the employer lived.
 * @param {number} level  the henchman's own
 * @param {unknown} employer
 * @returns {number}
 */
export function levelsAbove(level, employer) {
  const seen = seenAsLevel(employer);
  return seen === null ? 0 : Math.max(0, level - seen);
}

/**
 * The level the last month closed makes a character seem, where that is not its own.
 * @param {unknown} employer
 * @returns {number | null}
 */
export function livedAs(employer) {
  const seen = seenAsLevel(employer);
  return seen === classLevel(employer) ? null : seen;
}

/**
 * The henchmen of `employer` who would seem to outrank it at `seen`.
 * @param {Actor.Stored} employer
 * @param {number | null} seen
 * @returns {string[]}
 */
const outranking = (employer, seen) =>
  seen === null ? [] : hirelingsOf(/** @type {never} */ (employer)).henchmen.filter((h) => classLevel(h) > seen).map((h) => `${h.name} (${classLevel(h)})`);

/**
 * Characters whose settling is under way on this seat, so a second press moves no coin.
 * @type {Set<string>}
 */
const settling = new Set();

/** Every command here reads the wage ladder and the rule's own figures, which the `pay` set loads. */
const pay = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["pay"]);

/**
 * Settle the open month: the coin due leaves the purse, the level the spending
 * answers to is kept, and the monthly lines carry over. A purse too short moves
 * nothing. The card names every figure that fed the result.
 */
export const settleMonth = pay.command(
  /**
   * @param {Actor.Stored} actor
   * @param {{edits?: LivingEdits, month?: number | null}} [opts] the figures a hand set for this once; the month the press was made for
   * @returns {Promise<boolean>}
   */
  async (actor, { edits, month: asked } = {}) => {
    const open = openMonth(actor);
    if (settling.has(actor.id)) return false;
    if (open.settled || (asked !== undefined && asked !== open.month)) {
      notifyGuidance("info", loc("already", { name: actor.name }));
      return false;
    }
    const ledger = ledgerOf(actor);
    const month = livingMonth(actor, edits ?? ledger.edits);
    const { figures } = month;
    if (figures.expected === null) {
      notifyGuidance("warn", loc("noLadder", { cite: "RR 168" }));
      return false;
    }
    settling.add(actor.id);
    try {
      const spent = await sinkCoin(/** @type {never} */ (actor), figures.take);
      if (!spent.ok) {
        notifyGuidance("warn", loc("short", { name: actor.name, gp: gpText(figures.take), has: gpText(spendableGp(/** @type {never} */ (actor))) }));
        return false;
      }
      await closeMonth(actor, figures, open.month === null ? null : nextMonthStart(open.month));
    } finally {
      settling.delete(actor.id);
    }
    await postSettled(actor, month);
    return true;
  },
  { refuse: refuseSay },
);

/**
 * Close the open month at the level its spending answers to. Only the level a
 * hand chose to live as outlasts it.
 * @param {Actor.Stored} actor
 * @param {{seen: number | null, counted: number}} result
 * @param {number | null} next  the start of the month the ledger opens next
 */
async function closeMonth(actor, { seen, counted }, next) {
  const { lines, edits, seen: before } = ledgerOf(actor);
  await writeLedger(actor, {
    lines: carriedLines(lines),
    edits: edits.level === undefined ? {} : { level: edits.level },
    seen: seen === null ? before : { level: seen, counted },
    month: next,
  });
}

/** The Judge leaves every month that has ended as it stands: no coin moves, and the level is what was already paid for. */
const leaveShort = pay.command(
  /**
   * @param {Actor.Stored} actor
   * @param {number | null} asked
   */
  async (actor, asked) => {
    const open = openMonth(actor);
    if (asked !== open.month || open.behind < 1) {
      notifyGuidance("info", loc("already", { name: actor.name }));
      return;
    }
    const { asItStands } = livingMonth(actor).figures;
    await closeMonth(actor, asItStands, monthStart(now()));
    notifyGuidance("info", loc("left", { name: actor.name, level: String(asItStands.seen ?? "") }));
  },
  { refuse: refuseSay },
);

/**
 * The result card of a settled month.
 * @param {Actor.Stored} actor
 * @param {LivingMonth} month
 */
async function postSettled(actor, { lines, figures, printed, edits }) {
  const changed = BOARD_FIGURES.filter((key) => edits[key] !== undefined).map((key) => `${loc(`board.${key}`)} ${gpText(edits[key])}`);
  const over = figures.most !== null && lines.some((l) => l.figures.amount > (figures.most ?? 0));
  const content = await foundry.applications.handlebars.renderTemplate(`${T}/living-card.hbs`, {
    title: loc("card.title", { name: actor.name }),
    rows: lines.map((l) => ({ name: l.name || loc(`kind.${l.kind}`), amount: gpText(l.figures.amount), tip: lineTip(l, printed) })),
    everyday: gpText(figures.everyday),
    counted: gpText(figures.counted),
    expected: loc("card.expected", { gp: gpText(figures.expected), level: String(figures.level) }),
    capped: over ? loc("card.capped", { gp: gpText(figures.most) }) : "",
    take: gpText(figures.take),
    seen: String(figures.seen ?? ""),
    standard: standardOf(figures.counted) ? loc("standard", { standard: standardOf(figures.counted) }) : "",
    changed: changed.length > 0 ? loc("card.changed", { changes: changed.join(", ") }) : "",
    cite: [ladderCite(), livingCite()].join(" · "),
  });
  await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor }), flags: { [MODULE_ID]: { eventCard: true } } });
}

/**
 * Where a line's amount comes from.
 * @param {LivingMonth["lines"][number]} line
 * @param {PrintedFigures} printed
 * @returns {string}
 */
export function lineTip(line, printed) {
  const { each, counted } = line.figures;
  if (each === null) return loc("tip.homeBlank", { cite: livingCite() });
  if (line.kind === "home" && line.each === null) return loc("tip.home", { value: gpText(line.value), divisor: gpText(printed.rentDivisor), cite: livingCite() });
  if (counted < line.count) return loc("tip.limited", { counted: String(counted), count: String(line.count), each: gpText(each), cite: livingCite() });
  return loc("tip.line", { count: String(line.count), each: gpText(each) });
}

/* ------------------------- the month's end ------------------------- */

/**
 * The characters a player runs who pay their own way.
 * @returns {Actor.Stored[]}
 */
const adventurers = () => /** @type {Actor.Stored[]} */ (/** @type {unknown} */ (game.actors.contents)).filter((a) => a.hasPlayerOwner && livesOnOwn(a));

/** One card to the Judges for every character whose month has ended unsettled, once a month end. The pay tables load at the entry; a pass that cannot load them tries again on the next. */
const remindUnsettled = pay.command(
  /**
   * @param {Actor.Stored[]} owing
   * @param {number} time
   */
  async (owing, time) => {
    const rows = owing.map((actor) => {
      const { figures } = livingMonth(actor);
      const { behind, month } = openMonth(actor, time);
      const above = outranking(actor, figures.asItStands.seen);
      return {
        name: actor.name,
        paid: loc("due.paid", { paid: gpText(figures.asItStands.counted), expected: figures.expected === null ? "" : gpText(figures.expected) }),
        behind: behind > 1 ? loc("behind", { n: String(behind) }) : "",
        left: figures.asItStands.seen === null ? "" : loc(above.length > 0 ? "due.leftBelow" : "due.left", { level: String(figures.asItStands.seen), who: above.join(", ") }),
        settle: loc("due.settle", { name: actor.name, gp: gpText(figures.take) }),
        payload: JSON.stringify({ actorUuid: actor.uuid, month }),
      };
    });
    const done = adventurers().filter((a) => !owing.includes(a) && ledgerOf(a).seen !== null).map((a) => a.name);
    const content = await foundry.applications.handlebars.renderTemplate(`${T}/living-due.hbs`, { rows, done: done.length > 0 ? loc("due.done", { who: done.join(", ") }) : "", cite: [ladderCite(), livingCite()].join(" · ") });
    await postToJudges({ content, flags: { [MODULE_ID]: { eventCard: true } } });
    for (const actor of owing) await writeLedger(actor, { reminded: monthStart(time) });
  },
  { refuse: refuseQuiet },
);

/**
 * Start the ledger of a character never seen before at the current month, so
 * nothing is owed for the time before, and remind the Judges of the months that ended.
 * @param {number} time
 */
async function checkLivingDue(time) {
  const current = monthStart(time);
  if (!isPrimaryGM() || !livingOn() || current === null) return;
  const owing = [];
  for (const actor of adventurers()) {
    const { month, reminded } = ledgerOf(actor);
    if (month === null) await writeLedger(actor, { month: current });
    else if (month < current && (reminded ?? -Infinity) < current) owing.push(actor);
  }
  if (owing.length > 0) await remindUnsettled(owing, time);
}

const lane = serialLane();

/**
 * Run the month's-end check once every check queued before it has finished.
 * @param {number} time
 * @returns {Promise<unknown>}
 */
export const queueLivingDue = (time) => lane(() => checkLivingDue(time)).catch((/** @type {unknown} */ error) => {
  console.error(`${MODULE_ID} | living expenses reminder failed`, error);
});

/** Register the month-end card's buttons, both the Judge's. */
export function registerLivingCards() {
  /** @param {(actor: Actor.Stored, month: number | null) => Promise<unknown>} act */
  const judged = (act) => async (/** @type {{actorUuid: string, month: number | null}} */ { actorUuid, month }) => {
    if (!isJudge(game.user)) return;
    const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (actorUuid))));
    if (actor !== null) await act(actor, month);
  };
  registerCardAction("settleLiving", judged((actor, month) => settleMonth(actor, { month })));
  registerCardAction("leaveLiving", judged((actor, month) => leaveShort(actor, month)));
}
