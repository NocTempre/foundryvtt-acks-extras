// @ts-check
/* global Roll, fromUuid */
/**
 * Contests drawn from a place's lists. A list's throw gives a result; what the
 * Judge or an import wrote for that result says who meets whom, and a result
 * nobody wrote up names the first side in the table's own words. Nothing is
 * written here, the tables' drawn marks included.
 */
import { htmlText, stripSecrets } from "../../lib/secrets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LANG_PREFIX } from "../constants.mjs";
import { figuresOf } from "./figures.mjs";
import { listAt, meanOdds, unfought, workedOdds } from "./logic.mjs";

/** @typedef {import("./fields.mjs").Games} Games */
/** @typedef {import("./fields.mjs").GameList} GameList */
/** @typedef {import("./fields.mjs").GameRow} GameRow */
/** @typedef {import("./fields.mjs").Member} Member */
/** @typedef {import("./fields.mjs").Bout} Bout */
/** @typedef {import("./fields.mjs").Side} Side */
/** @typedef {{name: string, description: string, documentUuid?: string | null, range: [number, number]}} Result what a table's row is read for */
/** @typedef {Omit<Bout, "id" | "winner">} Drawn */
/** @typedef {{games: Games, used: Set<string>, join: (names: string[]) => string, dice: Roll[]}} Drawing `used` holds who already fights that day */

const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);
/** How often a draw that repeats someone is thrown again before it stands aside. */
const TRIES = 60;
/** How deep one result may send to another list. */
const DEPTH = 3;

/**
 * @param {string} uuid
 * @returns {Promise<RollTable.Stored | null>}
 */
export const tableOf = async (uuid) => /** @type {RollTable.Stored | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`RollTable.${string}`} */ (uuid)) : null));

/**
 * One throw on a table, nested tables followed where asked.
 * @param {RollTable.Stored} table
 * @param {boolean} [recursive]
 */
export async function throwOn(table, recursive = true) {
  const { roll, results } = await table.roll({ recursive });
  return { roll, result: /** @type {Result | null} */ (/** @type {unknown} */ (results[0] ?? null)) };
}

/**
 * @param {Result} result
 * @returns {Promise<Side>}
 */
async function sideOf(result) {
  if (!result.documentUuid) return { name: htmlText(stripSecrets(result.description || result.name)), img: "", uuid: "" };
  const doc = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Actor.${string}`} */ (result.documentUuid))));
  return doc?.documentName === "Actor" ? fighter(doc) : { name: result.name, img: doc?.img ?? "", uuid: result.documentUuid };
}

/**
 * An actor as one side of a contest.
 * @param {Actor.Stored} actor
 * @returns {Side}
 */
export const fighter = (actor) => ({ name: actor.name, img: actor.img ?? "", uuid: actor.uuid, ...figuresOf(actor) });

/**
 * What two sides stand at where nobody wrote the odds: by their figures, else no odds at all.
 * @param {Side} a
 * @param {Side} b
 * @param {Games} games
 */
export function openingOdds(a, b, games) {
  const odds = workedOdds({ a, b }, games.initStep) ?? { a: 0, b: 0 };
  return { oddsA: odds.a, oddsB: odds.b };
}

/**
 * A fighter with the level its place's table throws for it, where its own throw gives it one.
 * @param {Pick<Drawing, "games" | "dice">} drawing
 * @param {Side} side
 * @param {number | undefined} thrown
 * @returns {Promise<Side>}
 */
async function levelled({ games: { levelUuid, levelAt }, dice }, side, thrown = 0) {
  const table = side.uuid || levelAt === null || thrown < levelAt ? null : await tableOf(levelUuid);
  if (!table) return side;
  const { roll, result } = await throwOn(table);
  if (!result) return side;
  dice.push(roll);
  return { ...side, name: loc("levelled", { name: side.name, level: htmlText(stripSecrets(result.description || result.name)) }) };
}

/**
 * Somebody from a table, who is not fighting yet that day where the list draws nobody twice, or null.
 * @param {Drawing} drawing
 * @param {string} uuid
 * @param {boolean} fresh
 * @returns {Promise<Side | null>}
 */
export async function someone({ games, used, dice }, uuid, fresh) {
  const table = await tableOf(uuid);
  for (let i = 0; table?.results.size && i < TRIES; i++) {
    const { roll, result } = await throwOn(table);
    const side = result && await sideOf(result);
    if (!side || (fresh && used.has(side.name))) continue;
    used.add(side.name);
    dice.push(roll);
    return games.lists.some((list) => list.fighters && list.tableUuid === uuid) ? levelled({ games, dice }, side, roll.total) : side;
  }
  return null;
}

/**
 * One side of a contest, its people drawn; null where a table has nobody left.
 * @param {Drawing} drawing
 * @param {Member[]} members
 * @param {boolean} fresh
 * @returns {Promise<Side | null>}
 */
async function sideFrom(drawing, members, fresh) {
  /** @type {Side[]} */
  const met = [];
  for (const { count, name, tableUuid } of members) {
    if (!tableUuid) met.push({ name: count > 1 ? `${count} ${name}` : name, img: "", uuid: "" });
    for (let i = 0; i < (tableUuid ? count : 0); i++) {
      const one = await someone(drawing, tableUuid, fresh);
      if (!one) return null;
      met.push(one);
    }
  }
  if (met.length === 1 && met[0]) return met[0];
  return { name: drawing.join(met.map((one) => one.name)), img: met.find((one) => one.img)?.img ?? "", uuid: "" };
}

/**
 * Whether a result's own people already fight that day.
 * @param {Set<string>} used
 * @param {GameRow} row
 */
const taken = (used, row) => row.once && [...row.a, ...row.b].some((member) => used.has(member.name));

/**
 * @param {(Drawn | null)[]} parts
 * @returns {parts is Drawn[]}
 */
const allMet = (parts) => parts.length > 0 && parts.every(Boolean);

/**
 * A result that sends to a list, one contest or several made into one.
 * @param {Drawing} drawing
 * @param {GameList} list
 * @param {GameRow} row
 * @param {number} depth
 * @returns {Promise<Drawn | null>}
 */
async function fromElsewhere(drawing, list, row, depth) {
  const source = drawing.games.lists.find((one) => one.id === (row.on || list.id));
  if (!source || depth >= DEPTH) return null;
  /** @type {(Drawn | null)[]} */
  const parts = [];
  for (let i = 0; i < row.again; i++) parts.push(await drawBout(drawing, source, depth + 1));
  if (!allMet(parts)) return null;
  const odds = meanOdds(parts.map((part) => ({ a: part.oddsA, b: part.oddsB })));
  const known = parts.every((part) => part.value !== null);
  /**
   * @param {"a" | "b"} key
   * @returns {Side}
   */
  const together = (key) => (parts.length === 1 && parts[0] ? parts[0][key] : { name: drawing.join(parts.map((part) => part[key].name)), img: parts[0]?.[key].img ?? "", uuid: "" });
  return {
    ...unfought(list.ends), kind: list.name, a: together("a"), b: together("b"), oddsA: row.oddsA ?? odds.a, oddsB: row.oddsB ?? odds.b,
    value: row.value ?? (known ? parts.reduce((sum, part) => sum + (part.value ?? 0), 0) * row.times : null),
    prize: list.prize, fix: Math.max(row.house ? (drawing.games.fix ?? 0) : 0, ...parts.map((part) => part.fix)),
  };
}

/**
 * What one result comes to.
 * @param {Drawing} drawing
 * @param {GameList} list
 * @param {Result} result
 * @param {number} depth
 * @returns {Promise<Drawn | null>}
 */
async function fromResult(drawing, list, result, depth) {
  const row = drawing.games.rows.find((one) => one.list === list.id && one.at === result.range[0]);
  const bare = { ...unfought(list.ends), kind: list.name, oddsA: 1, oddsB: 1, value: null, prize: list.prize, fix: 0 };
  if (!row) return { ...bare, a: await sideOf(result), b: { name: "", img: "", uuid: "" } };
  if (row.again) return fromElsewhere(drawing, list, row, depth);
  if (taken(drawing.used, row)) return null;
  const [a, b] = [await sideFrom(drawing, row.a, list.fresh), await sideFrom(drawing, row.b, list.fresh)];
  if (!a || !b) return null;
  if (row.once) for (const member of [...row.a, ...row.b]) drawing.used.add(member.name);
  return { ...bare, a, b, ...(row.oddsA === null || row.oddsB === null ? openingOdds(a, b, drawing.games) : { oddsA: row.oddsA, oddsB: row.oddsB }), value: row.value, fix: row.house ? (drawing.games.fix ?? 0) : 0 };
}

/**
 * One contest off a list, thrown again while it repeats someone; null where the list gives none.
 * @param {Drawing} drawing
 * @param {GameList} list
 * @param {number} [depth]
 * @returns {Promise<Drawn | null>}
 */
async function drawBout(drawing, list, depth = 0) {
  if (list.fighters) {
    const [a, b] = [await someone(drawing, list.tableUuid, list.fresh), await someone(drawing, list.tableUuid, list.fresh)];
    return a && b ? { ...unfought(list.ends), kind: list.name, a, b, ...openingOdds(a, b, drawing.games), value: null, prize: list.prize, fix: 0 } : null;
  }
  const table = await tableOf(list.tableUuid);
  for (let i = 0; table?.results.size && i < TRIES; i++) {
    // A draw that falls through gives back whoever it had already met.
    const held = [new Set(drawing.used), drawing.dice.length];
    const { roll, result } = await throwOn(table, false);
    drawing.dice.push(roll);
    const drawn = result && await fromResult(drawing, list, result, depth);
    if (drawn) return drawn;
    drawing.used.clear();
    for (const name of /** @type {Set<string>} */ (held[0])) drawing.used.add(name);
    drawing.dice.length = /** @type {number} */ (held[1]);
  }
  return null;
}

/** The most contests one press draws, where a value to reach is set too high for the lists. */
const MOST = 60;

/**
 * A day's contests: as many as the count's throw, and on until their values reach the sum to spend.
 * @param {Drawing} drawing
 * @returns {Promise<{drawn: Drawn[], wanted: Roll | null, short: boolean}>} `short` where the lists ran out first
 */
export async function drawDay(drawing) {
  const { games } = drawing;
  const wanted = games.count ? await new Roll(games.count).evaluate() : null;
  const least = wanted?.total ?? 1;
  const shares = games.lists.filter((list) => list.tableUuid);
  const all = shares.reduce((sum, list) => sum + list.share, 0);
  /** @type {Drawn[]} */
  const drawn = [];
  const spent = () => drawn.reduce((sum, bout) => sum + (bout.value ?? 0), 0);
  const full = () => drawn.length >= MOST || (drawn.length >= least && spent() >= (games.budget ?? 0));
  if (!all) return { drawn, wanted, short: true };
  while (!full()) {
    const which = await new Roll(`1d${all}`).evaluate();
    const list = listAt(shares, which.total);
    const bout = list && await drawBout(drawing, list);
    if (!bout) return { drawn, wanted, short: true };
    drawn.push(bout);
  }
  return { drawn, wanted, short: drawn.length < least || spent() < (games.budget ?? 0) };
}
