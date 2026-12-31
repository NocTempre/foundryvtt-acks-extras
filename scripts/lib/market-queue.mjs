// @ts-check
/**
 * The press whose turn it is at a market.
 */

/** The kind of ledger a market's dealings are kept in. */
export const MARKET_LEDGER = "market";

/**
 * `open` says on the market that the press has begun; `passes` that it is the Judge's right click, which goes past a
 * rule, `judge` that it is the Judge's at all, and `past` holds the rules it went past.
 * @typedef {{key: string, open: (part: string, detail: string) => Promise<void>, judge?: boolean, passes?: boolean, past?: string[]}} Press
 */

/** @typedef {{error: string, [detail: string]: unknown}} Refusal */

/** @type {Map<string, Press>} the press whose turn each market is in, by the location's uuid */
const pressAt = new Map();

/** @type {(uuid: string) => string} the key of the press whose turn a market is in, empty where none is */
export const pressKeyAt = (uuid) => pressAt.get(uuid)?.key ?? "";

/**
 * What stands of a rule against the press whose turn it is: the refusal, or null where there is none or the Judge's
 * right click goes past it, which marks the press as done by hand. To a Judge's plain click it says `passable`. A fact, such as goods that are gone, is not asked here.
 * @template R
 * @param {unknown} place
 * @param {R | null} refusal
 * @returns {R | null}
 */
export function unlessPassed(place, refusal) {
  const press = pressAt.get(/** @type {{uuid?: string} | null} */ (place)?.uuid ?? "");
  if (!refusal || !press?.judge) return refusal;
  if (!press.passes) return { ...refusal, passable: true };
  press.past = [...(press.past ?? []), String(/** @type {{error?: unknown}} */ (refusal).error)];
  return null;
}

/** @type {(uuid: string) => boolean} whether the press whose turn a market is in went past a rule */
export const byHandAt = (uuid) => Boolean(pressAt.get(uuid)?.past?.length);

/**
 * Run a press's turn at a market, which its acts take one at a time (`market-acts.mjs`).
 * @template T
 * @param {string} uuid
 * @param {Press} press
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function pressTurn(uuid, press, run) {
  pressAt.set(uuid, press);
  try {
    return await run();
  } finally {
    pressAt.delete(uuid);
  }
}

/**
 * Say that the press whose turn it is at a place is about to move coin or goods, before the first of them moves.
 * Nothing where no press has a turn there.
 * @param {unknown} place
 * @param {"coin" | "goods"} part
 * @param {string} detail what moves, for the Judge
 */
export async function pressMoves(place, part, detail) {
  await pressAt.get(/** @type {{uuid?: string} | null} */ (place)?.uuid ?? "")?.open(part, detail);
}
