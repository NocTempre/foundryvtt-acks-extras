// @ts-check
/**
 * What the clearing of a place's rooms works out: which room is next, who falls
 * on either side of a try, when losses stop the work and how many newcomers are
 * due. Pure: figures come in, nothing is looked up or thrown.
 */
import { BEATS } from "./fields.mjs";

/** @typedef {import("./fields.mjs").Band} Band */
/** @typedef {import("./fields.mjs").Chamber} Chamber */
/** @typedef {import("./fields.mjs").Clearing} Clearing */
/** @typedef {import("./logic.mjs").Group} Group */
/** @typedef {{name: string, n: number, thinks: boolean}} Bodies some of one kind in a room */

const total = (/** @type {{n: number}[]} */ bodies) => bodies.reduce((sum, { n }) => sum + n, 0);
/** How many of a room are mindless. */
export const mindlessIn = (/** @type {Bodies[]} */ bodies) => total(bodies.filter(({ thinks }) => !thinks));

/**
 * The kinds a text names with how many of each, one where it prints no count.
 * @param {string} text as the encounter table writes a group
 * @returns {{name: string, n: number}[]}
 */
export const kindsIn = (text) => text.split(",").flatMap((one) => {
  const said = one.trim();
  const { name = said, n = "1" } = /^(?<name>[^()]+)\((?<n>\d+)\)$/u.exec(said)?.groups ?? {};
  return name ? [{ name: name.trim(), n: Number(n) }] : [];
});

/** @param {{name: string, n: number}[]} bodies */
export const textOf = (bodies) => bodies.filter(({ n }) => n > 0).map(({ name, n }) => `${name} (${n})`).join(", ");

/**
 * Who is left of a room after a try: half of the mindless it held at first fall, and with the last of them those who can think.
 * @param {Bodies[]} bodies
 * @param {string} beats
 * @param {number | null} was how many mindless it held at first
 * @returns {Bodies[]} the same kinds in the same order, none left of some
 */
export function leftOf(bodies, beats, was) {
  const none = bodies.map((one) => ({ ...one, n: 0 }));
  if (beats === BEATS.all) return none;
  if (beats !== BEATS.half) return bodies;
  let falls = Math.ceil((was ?? mindlessIn(bodies)) / 2);
  const left = bodies.map((one) => {
    const dead = one.thinks ? 0 : Math.min(one.n, falls);
    falls -= dead;
    return { ...one, n: one.n - dead };
  });
  return mindlessIn(left) > 0 ? left : none;
}

/**
 * A band with some of it dead: the work stops at its limit and stays stopped until the loss is made good.
 * @param {Band} band
 * @param {number} dead under zero for newcomers
 * @returns {Band}
 */
export function bandAfter(band, dead) {
  const lost = Math.max(0, band.lost + dead);
  return { ...band, lost, here: band.here === null ? null : Math.max(0, band.here - dead), stopped: lost > 0 && (band.stopped || (band.stops !== null && band.stops > 0 && lost >= band.stops)) };
}

/** Whether losses have stopped the work. */
export const haltedBy = (/** @type {Band[]} */ bands) => bands.some(({ stopped }) => stopped);

/**
 * How many of a band are due that have not come.
 * @param {Band} band
 * @param {number} weeks since the first room was tried
 */
export function dueOf({ come, every, most, came }, weeks) {
  if (!come) return 0;
  return Math.max(0, Math.min(most ?? Infinity, Math.floor(weeks / Math.max(1, every ?? 1)) * come) - came);
}

/**
 * What is cleared next: a group of the risen past their number, else a room tried and still held, else the first that waits.
 * @param {Clearing} clearing
 * @param {Group[]} risen the groups of the risen on the encounter table
 * @returns {{group: Group | null, room: Chamber | null}}
 */
export function nextIn({ rooms, risen: { past } }, risen) {
  const [group = null] = past !== null && risen.length > past ? risen : [];
  const waits = rooms.filter(({ done }) => !done);
  return { group, room: group ? null : waits.find(({ tries }) => tries > 0) ?? waits[0] ?? null };
}

/**
 * Whether the work goes on at a dawn: its day has come, no hand holds it, no loss stops it and a room waits.
 * @param {Clearing} clearing
 * @param {number} day
 */
export const worksOn = ({ first, hold, rooms, bands, triedOn }, day) => !hold && rooms.some(({ done }) => !done) && day >= (first ?? 1) && triedOn < day && !haltedBy(bands);

/**
 * A list with one of its rows moved before another, or to the end.
 * @template {{id: string}} T
 * @param {T[]} rows
 * @param {string} id
 * @param {string} before "" for the end
 * @returns {T[]}
 */
export function movedTo(rows, id, before) {
  const row = rows.find((one) => one.id === id);
  if (!row || id === before) return rows;
  const rest = rows.filter((one) => one.id !== id);
  const at = rest.findIndex((one) => one.id === before);
  return rest.toSpliced(at === -1 ? rest.length : at, 0, row);
}
