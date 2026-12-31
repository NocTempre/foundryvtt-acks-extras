/**
 * Stage 2 transform: the classification, load and movement figures a creature's
 * staged stat-block cells stand for. It reads staged records only (a block's
 * `type`, `size`, `normalLoad`, `maxLoad` and `speed<Mode>` cells) and the
 * module's own vocabularies (`SIZES`, `MOVEMENT_TYPES`): it opens no book,
 * matches no word and names no book. A figure the cells do not hold as a number
 * is left out, so no word reaches a numeric field.
 */
import { cellText } from "../cell-text.mjs";
import { unitNamed } from "../../lib/placed-values.mjs";
import { firstToken } from "../printed-name.mjs";
import { withExpedition } from "./expedition-speeds.mjs";
import { MOVEMENT_TYPES } from "../../monsters/config.mjs";
import { SIZES } from "../../lib/sizes.mjs";
import { SENSE_TYPES } from "../../lib/vocab.mjs";

/** A word's letters alone, in lower case, so a break or a capital in the cell does not matter. */
export const letters = (text) => String(text).toLowerCase().replaceAll(/[^a-z]/gu, "");

/** The figure a mass text states: a whole, a decimal, a fraction, a whole and a fraction, or a range. */
const STONE_FIGURE = /(\d[\d,]*(?:\.\d+)?)(?:\s*\/\s*(\d+)|\s+(\d+)\s*\/\s*(\d+))?(?:\s*[-–]\s*[\d,]+)?/;

/**
 * The stone a mass text states, exactly: a whole and a fraction add, a bare fraction is that share of
 * a stone, and a range reads its first figure. Null where the text names no stone figure.
 */
export function stoneOf(text) {
  const t = String(text ?? "");
  const m = STONE_FIGURE.exec(t);
  if (!m || unitNamed(firstToken(t.slice(m.index + m[0].length))) !== "stone") return null;
  const whole = Number(m[1].replaceAll(",", ""));
  const v = m[2] ? whole / Number(m[2]) : m[3] ? whole + Number(m[3]) / Number(m[4]) : whole;
  return Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null;
}

/**
 * The size key a staged `size` cell names. A cell the size table read to one of
 * `SIZES` gives that key; a compound cell (several sizes, a range, a form beside
 * another) gives the one printed first, which the sheet's size control then lets
 * the Judge change. Null where the cell names no size.
 */
export function sizeKeyOf(size) {
  if (!size) return null;
  if (size.key in SIZES) return size.key;
  const text = String(size.text ?? "").toLowerCase();
  let best = null;
  for (const [key, { label }] of Object.entries(SIZES)) {
    const at = text.indexOf(label.toLowerCase());
    if (at !== -1 && (best === null || at < best.at)) best = { key, at };
  }
  return best?.key ?? null;
}

/**
 * The movement mode a speed cell's suffix names: the mode itself, or the one
 * mode whose key it begins; null for a word that is no mode.
 */
export function moveModeOf(word) {
  const w = String(word ?? "").toLowerCase();
  if (!w) return null;
  if (w in MOVEMENT_TYPES) return w;
  const modes = Object.keys(MOVEMENT_TYPES).filter((k) => k.startsWith(w));
  return modes.length === 1 ? modes[0] : null;
}

/** The figures of one speed cell: its first pair read as the combat and the running speed. */
const speedOf = (cell) => {
  const nums = [...String(cell ?? "").matchAll(/(\d+)/g)].map((n) => parseInt(n[1], 10));
  return nums.length ? { combat: nums[0], run: nums[1] ?? nums[0] } : null;
};

/**
 * The movement a block's `speed<Mode>` cells state: `speeds`, one row for each
 * mode printed, and `base`, the running speed of a creature that prints no land
 * speed of its own. A cell whose suffix is no mode (the form it moves in, any
 * surface) is the creature's land movement when it prints none, and is dropped
 * otherwise, so a speed is never filed under a word the sheet has no mode for.
 * `base` is null where a land speed is printed: the scalar binder reads that one.
 * A row carries the `expedition` miles the block names for its mode, and the
 * land row the figure a block prints for no mode.
 *
 * @param {object|undefined} stats the staged cells
 * @returns {{speeds: Array<{type: string, combat: number, run: number, hover: boolean, expedition?: number}>, base: number|null}}
 */
export function blockSpeeds(stats) {
  /** @type {{type: string, combat: number, run: number, hover: boolean}[]} */
  const rows = [];
  let loose = null;
  for (const [key, cell] of Object.entries(stats ?? {})) {
    if (!key.startsWith("speed") || key.length === 5) continue;
    const figures = speedOf(cell);
    if (!figures) continue;
    const mode = moveModeOf(key.slice(5));
    if (mode) rows.push({ type: mode, ...figures, hover: false });
    else loose ??= figures;
  }
  const printsLand = rows.some((r) => r.type === "land");
  if (loose && !printsLand) rows.unshift({ type: "land", ...loose, hover: false });
  return { speeds: withExpedition(rows, stats), base: loose && !printsLand ? loose.run : null };
}

/**
 * The senses the "other senses" cell names, one row for each with the range printed after it. A word that is no sense
 * the sheet has is dropped, and a cell that names none gives nothing.
 * @param {unknown} stats the staged cells
 * @returns {{otherSenses?: {type: string, range: number | null, note: string}[]}}
 */
function blockSenses(stats) {
  const { otherSenses: cell } = /** @type {{otherSenses?: string | {text?: string}}} */ (stats);
  const text = (typeof cell === "string" ? cell : cell?.text) ?? "";
  const rows = [...text.matchAll(/[^,]+/gu)].flatMap(([part]) => {
    const words = letters(part.replace(/\(.*/u, ""));
    const type = words && Object.entries(SENSE_TYPES).find(([, { label }]) => letters(label) === words)?.[0];
    return type ? [{ type, range: Number(/\d+/u.exec(part)?.[0] ?? 0) || null, note: "" }] : [];
  });
  return rows.length ? { otherSenses: rows } : {};
}

/** The bracketed note of a load cell, whose own load is the most the creature carries. */
const BRACKETED = /(?<=\()[^)]*/u;

/**
 * The creature's load: the normal and the maximum, each only where the cell
 * holds a figure in stone, which may be a share of one (a printed "not
 * applicable" leaves it blank). A normal load that prints the maximum beside it
 * gives both.
 * @param {{normalLoad?: unknown, maxLoad?: unknown}|undefined} stats the staged cells
 */
export function blockLoad(stats) {
  const num = (v) => {
    if (typeof v === "string") return stoneOf(v);
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const normal = num(stats?.normalLoad);
  const beside = stoneOf(BRACKETED.exec(cellText(stats?.normalLoad))?.[0]);
  const capacity = num(stats?.maxLoad) ?? beside;
  return normal === null && capacity === null ? null : { ...(normal !== null ? { normal } : {}), ...(capacity !== null ? { capacity } : {}) };
}

/**
 * The classification, load and movement of a stat block's staged cells, as the
 * Full Monster Sheet's extras keys (`size`, `subtype`, `mass`, `load`,
 * `speeds`; a key is absent where the cells give nothing) and `base`, the land
 * movement for the scalar `system.movement` where only a non-mode speed is
 * printed. The qualifiers a type prints in its parenthesis are the subtype,
 * each in its printed words; one that states a mass is the mass instead, as the
 * size's parenthesis is.
 *
 * @param {object} stats the staged cells
 */
export function blockFigures(stats) {
  const extras = {};
  const s = stats ?? {};

  const size = sizeKeyOf(s.size);
  if (size) extras.size = size;

  let mass = null;
  for (const p of s.size?.paren ?? []) mass ??= stoneOf(p?.text);
  // A compound size cell the size table did not split keeps its masses in its own text; the first is the first size's.
  if (!s.size?.paren?.length && !s.size?.key) mass = stoneOf(s.size?.text);
  const qualifiers = [];
  for (const p of s.type?.paren ?? []) {
    const stone = stoneOf(p?.text);
    if (stone !== null) mass ??= stone;
    else if (p?.text) qualifiers.push(p.text);
  }
  if (s.type?.paren?.length) extras.subtype = qualifiers.join(", ");
  if (mass !== null) extras.mass = { stone: mass, lbs: Math.round(mass * 1e3) / 1e2 };

  const load = blockLoad(s);
  if (load) extras.load = load;

  const { speeds, base } = blockSpeeds(s);
  if (speeds.length) extras.speeds = speeds;

  Object.assign(extras, blockSenses(s));

  return { extras, base };
}
