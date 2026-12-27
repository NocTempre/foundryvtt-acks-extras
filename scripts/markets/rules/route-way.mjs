// @ts-check
/**
 * What a hand wrote over the way of a trade route, laid on what the map says:
 * the miles of each kind of ground, how deep a river is and which way it runs,
 * which ships that lets through (RR 331), and what a road along it would cost
 * (RR 133). It holds no printed figure.
 */
import { kindsOf, wayMiles } from "./caravan-trip.mjs";

/**
 * @typedef {import("./caravan-trip.mjs").Stretch} Stretch
 * @typedef {{key: string, ground?: string | null, road?: string | null, miles?: number | null, depth?: number | null, current?: string | null, flow?: string | null}} StretchEdit what a hand typed over one kind of ground or water, null for the map's
 * @typedef {Stretch & {base: number, typed: StretchEdit}} WayRow `base` is the kind's miles before any were typed
 * @typedef {"safe" | "shoals" | "blocked"} Passage
 */

/** Which way a current runs against a traveller going from the route's first market to its other. */
export const RUNS = Object.freeze(["on", "back"]);
/** A water said by hand to have no current. */
export const STILL = "still";

/** @type {(flow: string | undefined) => string} a current as it runs for one going the other way */
export const turned = (flow) => ({ on: "back", back: "on" })[flow ?? ""] ?? "";

/** @type {(parts: number[]) => number} */
const sum = (parts) => parts.reduce((all, part) => all + part, 0);

/**
 * Each kind of ground of a way with what a hand wrote over it. The typed miles
 * stand; the kinds nobody typed share the rest of the route's miles as they lay.
 * @param {Stretch[]} read
 * @param {number} miles the route's own
 * @param {StretchEdit[]} edits
 * @returns {WayRow[]}
 */
export function wayRows(read, miles, edits) {
  const rows = kindsOf(read).map((kind) => ({ kind, typed: edits.find(({ key }) => key === kind.key) ?? { key: kind.key } }));
  const held = sum(rows.map(({ typed }) => typed.miles ?? 0));
  const loose = sum(rows.map(({ kind, typed }) => (typed.miles == null ? kind.miles : 0)));
  const shared = loose > 0 && miles > held;
  const milesOf = (/** @type {{kind: Stretch, typed: StretchEdit}} */ { kind, typed }) => {
    if (typed.miles == null) return shared ? kind.miles * ((miles - held) / loose) : 0;
    // The route's own miles win where the typed ones no longer add up to them.
    return shared || !held ? typed.miles : typed.miles * (miles / held);
  };
  return rows.map((row) => {
    const { kind, typed } = row;
    return {
      ...kind, base: kind.miles, typed, miles: milesOf(row), ground: typed.ground ?? kind.ground, road: typed.road ?? kind.road,
      depth: typed.depth ?? kind.depth ?? null, current: typed.current ?? kind.current ?? "", flow: typed.flow ?? kind.flow ?? "",
    };
  });
}

/** @type {(read: Stretch[], rows: WayRow[]) => Stretch[]} the pieces of the way in their order, with what their kinds' rows say */
export function laidWay(read, rows) {
  const held = new Map(rows.map((row) => [row.key, row]));
  return read.flatMap((piece) => {
    const { base, typed: _typed, ...row } = held.get(piece.key) ?? { ...piece, base: 0, typed: null };
    const miles = base ? row.miles * (piece.miles / base) : 0;
    return miles > 0 ? [{ ...row, miles }] : [];
  });
}

/**
 * The route's miles once one kind's are typed, or read off the map again.
 * @param {WayRow[]} rows
 * @param {{key: string, miles: number | null, whole: number, mapped: number}} said `whole` is the route's miles now, `mapped` the map's
 * @returns {number}
 */
export function milesOnce(rows, { key, miles, whole, mapped }) {
  const row = rows.find((one) => one.key === key);
  if (!row) return whole;
  const base = wayMiles(rows.map((one) => ({ miles: one.base })));
  return whole - row.miles + (miles ?? (base ? mapped * (row.base / base) : row.miles));
}

/**
 * Whether water lets a vessel through (RR 331).
 * @param {{depth: number | null, draft: number | null, safeFeet: number | null}} o
 * @returns {Passage | null} null where the depth or the draft is not known
 */
export function passageOf({ depth, draft, safeFeet }) {
  if (depth === null || draft === null) return null;
  if (depth < draft) return "blocked";
  return safeFeet !== null && depth < draft + safeFeet ? "shoals" : "safe";
}

/** @type {(depths: (number | null | undefined)[]) => number | null} the least of the depths known */
export const shallowest = (depths) => {
  const known = depths.filter((depth) => depth != null);
  return known.length ? Math.min(...known) : null;
};

/**
 * The miles a day a vessel makes on running water, after the wind (RR 330).
 * @param {number | null} pace
 * @param {{flow?: string, shift: number | null}} running `shift` is what the current is worth a day, null while it is not known
 * @returns {number | null} null where the current lets it make no way
 */
export function onCurrent(pace, { flow = "", shift }) {
  if (pace === null || !shift || !flow) return pace;
  const made = flow === "on" ? pace + shift : pace - shift;
  return made > 0 ? made : null;
}

/** @type {(rows: {miles: number, ground: string}[], o: {mile: number, factorOf: (ground: string) => number | null}) => number} what a road costs along a way, a mile's price divided by how the ground lets a traveller move */
export const roadPrice = (rows, { mile, factorOf }) => Math.round(sum(rows.map(({ miles, ground }) => (miles * mile) / (factorOf(ground) ?? 1))));

/** @type {(text: string | null | undefined) => number | null} a depth or draft as a page writes it in feet and inches */
export function feetOf(text) {
  const INCHES = 12;
  const feet = /(?<n>[\d.]+)\s*['’′]/u.exec(text ?? "")?.groups?.["n"];
  const inches = /(?<n>[\d.]+)\s*["”″]/u.exec(text ?? "")?.groups?.["n"];
  return feet === undefined && inches === undefined ? null : Number(feet ?? 0) + Number(inches ?? 0) / INCHES;
}
