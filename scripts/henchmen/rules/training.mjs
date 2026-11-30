/**
 * Training conscripts into a troop type and inspecting a unit (RR 114, 431),
 * as plain decisions over the stored `wages` tables (`rules/troops.mjs`): what a
 * batch takes in time and gold, how many of a stack's conscripts qualify for a
 * type, what a trainer may hold in training at once, and what an inspection
 * takes and gives. Pure: the engine reads the world and the clock and hands the
 * numbers here. A table not imported or a cell left blank reads as null, never
 * as zero and never as a stand-in; where the page's figures differ between its
 * two places (RR 114 prose and the RR 431 table) the table is the one read.
 */
import { conscriptShare, manualOfArms, troopTraining } from "./troops.mjs";

/** A whole count of at least zero from a number, else 0. */
const count = (v) => Math.max(0, Math.floor(Number(v)) || 0);

/**
 * The seconds one stored time unit lasts, given the world's own day and month
 * lengths, or null for a unit this does not know. The unit is the table's own word
 * ("month", "day", "week", "hour").
 * @param {string|null|undefined} unit
 * @param {{secondsPerDay: number, secondsPerMonth: number}} clock
 * @returns {number|null}
 */
export function unitSeconds(unit, { secondsPerDay, secondsPerMonth }) {
  switch (String(unit ?? "").toLowerCase()) {
    case "hour": return secondsPerDay / 24;
    case "day": return secondsPerDay;
    case "week": return secondsPerDay * 7;
    case "month": return secondsPerMonth;
    default: return null;
  }
}

/**
 * What training `n` conscripts into `type` takes and costs: the table's time as
 * printed (`time`, `{value, unit}`, one for the whole batch) and its gold per
 * troop times `n`. `total` is null where either gold figure is unread. Null
 * where the table is not imported or holds no row for the type. `unread` lists the
 * figures not stored (`time`, `training`, `equipment`).
 * @param {string} type
 * @param {number} n
 * @returns {{time: {value: number, unit: string}|null, training: number|null, equipment: number|null, total: number|null, unread: string[]}|null}
 */
export function trainingFigures(type, n) {
  const row = troopTraining(type);
  if (!row) return null;
  const heads = count(n);
  const times = (v) => (v === null || v === undefined ? null : v * heads);
  const unread = ["time", "training", "equipment"].filter((k) => row[k] === null || row[k] === undefined);
  return {
    time: row.time,
    training: times(row.training),
    equipment: times(row.equipment),
    total: row.training === null || row.equipment === null ? null : (row.training + row.equipment) * heads,
    unread,
  };
}

/**
 * How many more of a conscript pool may be trained into `type`: the table's share
 * of the whole pool (the conscripts on the stack and those it has already sent on
 * to training, `trained` by type), less what has been trained into this type
 * already. Null where the share is not stored.
 * @param {string} type
 * @param {{current: number, trained?: Record<string, number>}} pool the stack's living conscripts and the bodies it has trained, by type
 * @returns {number|null}
 */
export function qualifying(type, { current, trained = {} }) {
  const share = conscriptShare(type);
  if (share === null) return null;
  const sent = Object.values(trained).reduce((n, v) => n + count(v), 0);
  return Math.max(0, Math.floor(Math.round((count(current) + sent) * share * 1e6) / 1e6) - count(trained[type]));
}

/**
 * What stands in the way of a batch, as codes in the order they are checked:
 * `count` (not a whole number of bodies the stack can send), `shares` (more than
 * qualify) and `capacity` (more than the trainer has room for), and for a figure
 * not stored `shares-unread`, `capacity-unread` and `figures-unread`. A Judge's
 * seat is warned of the codes and goes on; a Player's is held by every one.
 * @param {{count: number, movable: number, qualifying: number|null, room: number|null, figures: object|null}} batch `room` is the trainer's `max` less what he already holds in training, null where `max` is unread
 * @returns {string[]}
 */
export function trainingProblems({ count: n, movable, qualifying: share, room, figures }) {
  const problems = [];
  if (!Number.isInteger(n) || n < 1 || n > movable) problems.push("count");
  if (share === null) problems.push("shares-unread");
  else if (n > share) problems.push("shares");
  if (room === null) problems.push("capacity-unread");
  else if (n > room) problems.push("capacity");
  if (!figures || figures.unread.length) problems.push("figures-unread");
  return problems;
}

/**
 * What inspecting `bodies` troops takes and gives (RR 114): the turns it takes
 * (`turns` for each `per` troops, a part group counted whole), the morale it
 * grants and how long it lasts as `{value, unit}`. Null where the Manual of Arms
 * table is not imported or a figure of the inspection is unread.
 * @param {number} bodies
 * @returns {{turns: number, bonus: number, lasts: {value: number, unit: string}}|null}
 */
export function inspectionFigures(bodies) {
  const i = manualOfArms()?.inspection;
  if (!i || i.turns === null || i.per === null || !(i.per > 0) || i.bonus === null || i.lasts === null || !i.unit) return null;
  return { turns: Math.ceil(count(bodies) / i.per) * i.turns, bonus: i.bonus, lasts: { value: i.lasts, unit: i.unit } };
}
