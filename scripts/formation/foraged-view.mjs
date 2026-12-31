// @ts-check
/**
 * The party's last day of foraging and hunting as the Journey tab prints it:
 * what it brought and every throw behind it, read from the newest forage entry
 * of the Sightings feed, so clearing that entry clears the table.
 */
import { kindLabel } from "./forage-run.mjs";
import { sightingLines } from "./sightings.mjs";
import { sightingsOf } from "./sighting-store.mjs";
import { signed } from "../lib/frame-model.mjs";

/** @typedef {import("./forage-run.mjs").ForageThrow} ForageThrow */

/** @typedef {{at?: number, day?: number, kind?: string, secret?: boolean, summary: string, data?: {throws?: ForageThrow[]}}} ForageEntry */

/** @typedef {{work: string, name: string, thrown: string, tip: string, needed: string, beat: boolean, result: string, changed: string}} ThrowRow */

/**
 * @param {string} key
 * @param {Record<string, string>} [data]
 * @returns {string}
 */
const loc = (key, data = {}) => game.i18n.format(`ACKS-FORMATION.camp.foraged.${key}`, data);

/**
 * One throw as a row: the die and each modifier added up, named one by one in the tip.
 * @param {ForageThrow} t
 * @returns {ThrowRow}
 */
function throwRow(t) {
  const modifiers = t.parts.filter((p) => p.value !== 0);
  const die = t.natural ?? t.total - modifiers.reduce((n, p) => n + p.value, 0);
  const sum = [String(die), ...modifiers.map((p) => signed(p.value))].join(" ");
  const parts = [loc("tipDie", { die: String(die) }), ...modifiers.map((p) => `${p.label || loc("tipWorked")} ${signed(p.value)}`)].join(" · ");
  return {
    work: game.i18n.localize(kindLabel(t.kind)),
    name: t.name,
    thrown: `${sum} = ${t.total}`,
    tip: `${parts} (${loc("cite")})`,
    needed: `${t.target}+`,
    beat: t.beat,
    result: loc(t.beat ? "success" : "failure"),
    changed: t.changed,
  };
}

/**
 * The last day's foraging, or null where the feed holds none this seat is drawn.
 * @param {unknown} formation
 * @returns {{title: string, lines: string[], rows: ThrowRow[]} | null}
 */
export function foragedView(formation) {
  const entries = /** @type {ForageEntry[]} */ (sightingsOf(/** @type {object} */ (formation))).filter((e) => e.kind === "forage" && (game.user.isGM || !e.secret));
  const last = entries.toSorted((a, b) => Number(b.at) - Number(a.at))[0];
  if (!last) return null;
  return { title: loc("title", { day: String(last.day) }), lines: sightingLines(last).filter(Boolean), rows: (last.data?.throws ?? []).map((t) => throwRow(t)) };
}
