// @ts-check
/**
 * A party's base: who is there, and the walk there and back. Pure, and
 * imported by the model, so nothing here reads the world.
 *
 * Somebody at the base carries `base` beside `left`: `left` keeps them out of
 * the pace, the load and the throws, and `base` keeps them fed and named. They
 * stand last in `members`, after every cell the party marches in, so a cell's
 * index is still its place in the ranks.
 */

/** @typedef {{id: string, n: number, name: string}} Fetched so many of a thing in the stores, by its item */
/** @typedef {{from: number, there: number, back: number, fetch: Fetched[], got?: boolean}} Errand the turns of the party's clock it set out, reaches the base and is back */
/** @typedef {{cell: number, errand?: Errand}} Away `cell` is the place in the ranks to come back to */
/** @typedef {{actorId?: string, blank?: boolean, left?: boolean, base?: Away, roles?: string[], tokenData?: unknown, detached?: boolean, deployedTokenId?: string, deployedStack?: boolean, camped?: string}} Cell a cell of the marching order */
/** @typedef {{name: string, placeUuid: string, tokenUuid: string}} StoredBase */

/**
 * Is this member at the base, or on the way there and back?
 * @param {unknown} member
 * @returns {boolean}
 */
export const atBase = (member) => member !== null && typeof member === "object" && Boolean(Reflect.get(member, "base"));

/**
 * Whoever is at the base or on the way.
 * @param {unknown} formation
 * @returns {Cell[]}
 */
export const awayOf = (formation) => (/** @type {{members?: Cell[]}|null|undefined} */ (formation)?.members ?? []).filter(atBase);

/**
 * How many cells the party marches in.
 * @param {unknown} formation
 * @returns {number}
 */
export const marchLength = (formation) => (/** @type {{members?: unknown[]}|null|undefined} */ (formation)?.members ?? []).filter((member) => !atBase(member)).length;

/** How many stand abreast beside the base. */
const ABREAST = 4;

/**
 * The squares for bodies standing by a token, in rows below it: nobody at the base is in a rank.
 * @param {unknown} members who is stood out
 * @param {unknown} token
 * @returns {((n: unknown) => {x: number, y: number}[])|null} the next `n` free squares, or null where they march
 */
export function squaresBeside(members, token) {
  if (!Array.isArray(members) || !members.some(atBase)) return null;
  const { _source: { x, y, height }, parent } = /** @type {{_source: {x: number, y: number, height: number}, parent: {grid: {size: number}}}} */ (token);
  const side = parent.grid.size;
  let stood = 0;
  return (n) => Array.from({ length: Number(n) }, () => {
    const cell = stood;
    stood += 1;
    return { x: x + ((cell % ABREAST) * side), y: y + ((height + Math.floor(cell / ABREAST)) * side) };
  });
}

/**
 * Stand everybody at the base behind the marching cells, in place.
 * @param {{members?: unknown[]}} record
 */
export function baseLast(record) {
  const members = record.members ?? [];
  if (!members.some(atBase)) return;
  const away = members.filter(atBase);
  const marching = members.filter((member) => !atBase(member));
  members.splice(0, members.length, ...marching, ...away);
}

/**
 * Send one member out of the ranks, which close up behind them.
 * @param {{members: Cell[]}} record
 * @param {string} actorId
 * @param {Errand} [errand]
 * @returns {boolean} whether anybody moved
 */
export function sendToBase(record, actorId, errand) {
  const cell = record.members.findIndex((member) => member.actorId === actorId);
  const member = record.members[cell];
  if (!member) return false;
  member.base = { cell: member.base?.cell ?? cell, ...(errand ? { errand } : {}) };
  member.left = true;
  baseLast(record);
  return true;
}

/**
 * Put members back in the ranks where they marched, the front ones first.
 * @param {{members: Cell[]}} record
 * @param {(member: Cell) => boolean} [which] everybody away, unless told
 * @returns {string[]} who came back
 */
export function backInRanks(record, which = () => true) {
  const back = record.members.filter((member) => atBase(member) && which(member)).sort((a, b) => (a.base?.cell ?? 0) - (b.base?.cell ?? 0));
  for (const member of back) {
    const cell = Math.min(member.base?.cell ?? 0, marchLength(record));
    record.members.splice(record.members.indexOf(member), 1);
    delete member.base;
    member.left = false;
    record.members.splice(cell, 0, member);
  }
  return back.map((member) => member.actorId ?? "");
}

/**
 * The turns one way over a distance, or null where either figure is missing.
 * @param {number|null} feet
 * @param {number|null|undefined} pace feet a turn
 * @returns {number|null}
 */
export const turnsOneWay = (feet, pace) => (feet === null || !pace || pace <= 0 ? null : Math.max(1, Math.ceil(feet / pace)));

/**
 * How an errand stands at a turn of the party's clock.
 * @param {Errand} errand
 * @param {number} turn
 * @returns {{left: number, pct: number, reached: boolean, done: boolean}}
 */
export function errandAt({ from, there, back }, turn) {
  const whole = Math.max(1, back - from);
  return { left: Math.max(0, back - turn), pct: Math.min(100, Math.max(0, Math.round(((turn - from) / whole) * 100))), reached: turn >= there, done: turn >= back };
}
