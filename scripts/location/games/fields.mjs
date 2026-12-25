// @ts-check
/* global foundry */
/**
 * What a place stores of its games: the bill, the lists a day's contests are
 * rolled from, what each result of a list stands for, the contests themselves
 * and the bets on them. Every figure is blank until a Judge or an import fills it.
 */
import { bool, int, num, str } from "../../lib/fields.mjs";

/** @typedef {{count: number, name: string, tableUuid: string}} Member some of one side: so many of a named kind, or so many drawn from a table */
/** @typedef {{id: string, name: string, share: number, prize: number | null, tableUuid: string, fighters: boolean, fresh: boolean}} GameList one way a contest ends, how often it comes up, what its winner is paid, and the table it is rolled on: of contests, or of `fighters` thrown for twice; `fresh` draws nobody twice in a day */
/** @typedef {{id: string, list: string, at: number, a: Member[], b: Member[], oddsA: number | null, oddsB: number | null, value: number | null, house: boolean, once: boolean, again: number, on: string, times: number}} GameRow what a list's result stands for */
/** @typedef {{hp: number | null, ac: number | null, hit: number | null, damage: number | null, init: number | null}} Figures a fighter's hit points, armor class, attack throw, average damage and initiative bonus */
/** @typedef {{name: string, img: string, uuid: string} & Partial<Figures>} Side */
/** @typedef {{id: string, kind: string, a: Side, b: Side, oddsA: number, oddsB: number, value: number | null, prize: number | null, fix: number, winner: string}} Bout */
/** @typedef {{id: string, bout: string, who: string, name: string, side: string, stake: number, win: number, coin: boolean, done: boolean, back: number}} Bet */
/** @typedef {{heading: string, line: string, paper: string, mark: string, left: string, right: string, leftAt: number, rightAt: number, lists: GameList[], rows: GameRow[], count: string, budget: number | null, fix: number | null, fee: number | null, initStep: number | null, shiftUuid: string, visitRoll: string, visitAt: number | null, volunteers: boolean, card: Bout[], bets: Bet[], streaks: {who: string, count: number}[]}} Games */
/** @typedef {Actor.Stored & {system: {games: Games}}} GamesPlace */

/**
 * @template {foundry.data.fields.DataSchema} S
 * @param {S} schema
 */
const rows = (schema) => new foundry.data.fields.ArrayField(new foundry.data.fields.SchemaField(schema));
const members = () => rows({ count: int(1, { min: 1 }), name: str(), tableUuid: str() });
const side = () => new foundry.data.fields.SchemaField({ name: str(), img: str(), uuid: str(), hp: num({ min: 0 }), ac: num(), hit: num(), damage: num({ min: 0 }), init: num() });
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
  lists: rows({ id: str(), name: str(), share: int(1, { min: 0 }), prize: num({ min: 0 }), tableUuid: str(), fighters: bool(), fresh: bool() }),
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
  card: rows({ id: str(), kind: str(), a: side(), b: side(), oddsA: odds(), oddsB: odds(), value: num({ min: 0 }), prize: num({ min: 0 }), fix: int(0, { min: 0, max: WHOLE }), winner: str() }),
  bets: rows({ id: str(), bout: str(), who: str(), name: str(), side: str(), stake: num({ min: 0 }), win: num({ min: 0 }), coin: bool(), done: bool(), back: num({ min: 0 }) }),
  streaks: rows({ who: str(), count: int(0, { min: 0 }) }),
});
