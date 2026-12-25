// @ts-check
/* global foundry */
/**
 * What a place stores of its games: the bill, the lists a day's contests are
 * rolled from, what each result of a list stands for, the contests themselves
 * and the bets on them. Every figure is blank until a Judge or an import fills it.
 */
import { bool, int, num, str } from "../../lib/fields.mjs";
import { CROWD_FIGURES, KINDS, SPONSOR_FIGURES } from "./logic.mjs";

/** @typedef {{count: number, name: string, tableUuid: string}} Member some of one side: so many of a named kind, or so many drawn from a table */
/** @typedef {{id: string, name: string, share: number, prize: number | null, tableUuid: string, fighters: boolean, fresh: boolean, ends: string}} GameList one way a contest ends, how often it comes up, what its winner is paid, and the table it is rolled on: of contests, or of `fighters` thrown for twice; `fresh` draws nobody twice in a day, and `ends` is what becomes of a loser (`ENDS`) */
/** @typedef {{id: string, list: string, at: number, a: Member[], b: Member[], oddsA: number | null, oddsB: number | null, value: number | null, house: boolean, once: boolean, again: number, on: string, times: number}} GameRow what a list's result stands for */
/** @typedef {{hp: number | null, ac: number | null, hit: number | null, damage: number | null, init: number | null}} Figures a fighter's hit points, armor class, attack throw, average damage and initiative bonus */
/** @typedef {{name: string, img: string, uuid: string, worth?: number | null, members?: string[]} & Partial<Figures>} Side `members` are the actors of a side of several, whose own `uuid` is blank */
/** @typedef {{maneuvers: number, broke: boolean, cheated: boolean, other: number}} Showing how a beaten fighter did, as the crowd saw it; `other` is a Judge's own change to the throw */
/** @typedef {{id: string, uuid: string, name: string, won: number, lost: number, verdict: string} & Showing} Loser one beaten fighter, its record before the contest, and what the crowd made of it ("" until asked) */
/** @typedef {{id: string, kind: string, a: Side, b: Side, oddsA: number, oddsB: number, value: number | null, prize: number | null, fix: number, winner: string, ends: string, sponsor: string, cost: number, paid: number, losers: Loser[]}} Bout `cost` is what the contest cost its sponsor, `paid` the part that left a purse */
/** @typedef {{id: string, bout: string, who: string, name: string, side: string, stake: number, win: number, coin: boolean, done: boolean, back: number}} Bet */
/** @typedef {{tableUuid: string, map: {at: number, verdict: string}[]} & Record<(typeof CROWD_FIGURES)[number], number | null>} Crowd */
/** @typedef {{id: string, kind: string, count: number, name: string, uuid: string, school: string, worth: number | null, rent: number | null, own: boolean}} Entrant one of a planned contest's people: a school's fighter, an actor, or so many of a name; `rent` is a Judge's own price */
/** @typedef {{id: string, ends: string, a: Entrant[], b: Entrant[]}} Match a contest a sponsor plans */
/** @typedef {{who: string, budget: number | null, ends: string, shares: Record<(typeof KINDS)[number], number | null>, matches: Match[]}} Plan */
/** @typedef {{open: boolean, plan: Plan} & Record<(typeof SPONSOR_FIGURES)[number], number | null>} Sponsoring */
/** @typedef {{id: string, list: string, left: string, right: string, leftAt: number, rightAt: number}} Pair two more pictures for the bill's sides, for the contests of one `list` or, blank, of any */
/** @typedef {{heading: string, line: string, paper: string, mark: string, marks: string[], left: string, right: string, leftAt: number, rightAt: number, pairs: Pair[], levelUuid: string, levelAt: number | null, lists: GameList[], rows: GameRow[], count: string, budget: number | null, fix: number | null, fee: number | null, initStep: number | null, shiftUuid: string, visitRoll: string, visitAt: number | null, volunteers: boolean, card: Bout[], bets: Bet[], streaks: {who: string, count: number}[], xpBy: string, crowd: Crowd, sponsoring: Sponsoring, held: {time: number, gp: number}[]}} Games */
/** @typedef {Actor.Stored & {system: {games: Games}}} GamesPlace */

/**
 * @template {foundry.data.fields.DataSchema} S
 * @param {S} schema
 */
const rows = (schema) => new foundry.data.fields.ArrayField(new foundry.data.fields.SchemaField(schema));
const members = () => rows({ count: int(1, { min: 1 }), name: str(), tableUuid: str() });
const side = () => new foundry.data.fields.SchemaField({ name: str(), img: str(), uuid: str(), hp: num({ min: 0 }), ac: num(), hit: num(), damage: num({ min: 0 }), init: num(), worth: num({ min: 0 }), members: new foundry.data.fields.ArrayField(str()) });
const figures = (/** @type {readonly string[]} */ keys, /** @type {object} */ options = {}) => Object.fromEntries(keys.map((key) => [key, num(options)]));
const entrants = () => rows({ id: str(), kind: str(), count: int(1, { min: 1 }), name: str(), uuid: str(), school: str(), worth: num({ min: 0 }), rent: num({ min: 0 }), own: bool() });
const HALF = 50;
const WHOLE = 100;
const odds = () => new foundry.data.fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });

/** The games of a place. */
export const gamesField = () => new foundry.data.fields.SchemaField({
  heading: str(),
  line: str(),
  paper: str(),
  mark: str(),
  left: str(),
  right: str(),
  // Which part of a side's picture shows, from its left edge to its right, in percent.
  leftAt: int(HALF, { min: 0, max: WHOLE }),
  rightAt: int(HALF, { min: 0, max: WHOLE }),
  // More marks and pairs of pictures, which the bill takes in turn.
  marks: new foundry.data.fields.ArrayField(str()),
  pairs: rows({ id: str(), list: str(), left: str(), right: str(), leftAt: int(HALF, { min: 0, max: WHOLE }), rightAt: int(HALF, { min: 0, max: WHOLE }) }),
  // The table a drawn fighter's level is thrown on, and the first throw on the fighters' table that gives one a level.
  levelUuid: str(),
  levelAt: num({ integer: true }),
  lists: rows({ id: str(), name: str(), share: int(1, { min: 0 }), prize: num({ min: 0 }), tableUuid: str(), fighters: bool(), fresh: bool(), ends: str() }),
  rows: rows({
    id: str(), list: str(), at: int(1), a: members(), b: members(), oddsA: num({ min: 0 }), oddsB: num({ min: 0 }), value: num({ min: 0 }),
    // Whether the house has a fighter in it, and whether its people fight once in a day.
    house: bool(), once: bool(),
    // A result that rolls `again` times on the list `on`, its value `times` theirs.
    again: int(0, { min: 0 }), on: str(), times: int(1, { min: 0 }),
  }),
  count: str(),
  budget: num({ min: 0 }),
  fix: num({ min: 0, max: WHOLE }),
  // What the bookies keep of a win, in percent.
  fee: num({ min: 0, max: WHOLE }),
  // What the first initiative of two is worth in rounds, and the table that shifts each side's rounds to win.
  initStep: num({ min: 0 }),
  shiftUuid: str(),
  visitRoll: str(),
  visitAt: num({ integer: true }),
  volunteers: bool(),
  card: rows({ id: str(), kind: str(), a: side(), b: side(), oddsA: odds(), oddsB: odds(), value: num({ min: 0 }), prize: num({ min: 0 }), fix: int(0, { min: 0, max: WHOLE }), winner: str(), ends: str(),
    sponsor: str(), cost: num({ min: 0, nullable: false, initial: 0 }), paid: num({ min: 0, nullable: false, initial: 0 }),
    losers: rows({ id: str(), uuid: str(), name: str(), won: int(0), lost: int(0), verdict: str(), maneuvers: int(0, { min: 0 }), broke: bool(), cheated: bool(), other: int(0) }) }),
  bets: rows({ id: str(), bout: str(), who: str(), name: str(), side: str(), stake: num({ min: 0 }), win: num({ min: 0 }), coin: bool(), done: bool(), back: num({ min: 0 }) }),
  streaks: rows({ who: str(), count: int(0, { min: 0 }) }),
  // What a winner's experience is worked out from: blank for the beaten one's Hit Dice, "worth" for its price.
  xpBy: str(),
  // The table a beaten fighter's fate is thrown on, what each of its results means, and what moves the throw.
  crowd: new foundry.data.fields.SchemaField({ tableUuid: str(), map: rows({ at: int(0), verdict: str() }), ...figures(CROWD_FIGURES) }),
  // What putting games on costs, and the games a sponsor is planning.
  sponsoring: new foundry.data.fields.SchemaField({
    open: bool(),
    ...figures(SPONSOR_FIGURES, { min: 0 }),
    plan: new foundry.data.fields.SchemaField({ who: str(), budget: num({ min: 0 }), ends: str({ initial: "crowd" }), shares: new foundry.data.fields.SchemaField(figures(KINDS, { min: 0 })), matches: rows({ id: str(), ends: str(), a: entrants(), b: entrants() }) }),
  }),
  // What sponsored games cost and when, which the domain counts as its festivals.
  held: rows({ time: num({ nullable: false, initial: 0 }), gp: num({ nullable: false, initial: 0 }) }),
});
