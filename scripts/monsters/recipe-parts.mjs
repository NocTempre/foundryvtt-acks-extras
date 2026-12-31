// @ts-check
/**
 * The parts of a creature's encounter recipe as its entry states them: what
 * each kind of part is, the key it is filed under, its values read from the
 * places it states, and the sentences it was read from. Pure.
 */
import { valueOf } from "../lib/placed-values.mjs";

/** @typedef {import("../lib/placed-values.mjs").Place} Place */
/** @typedef {{number?: Place, percent?: Place, round?: Place, perUnit?: Place, forEvery?: Place}} CountPlaces */
/**
 * One part as an entry states it: the section its places stand in, its kind (`KINDS`), the Role cell it is
 * (`role`) or is equal to (`as`), what a share or a block count is of, and the group its alternatives share.
 * @typedef {{in: string, kind: string, role?: string, as?: string, of?: string, or?: string, label: Place, units: Place[], count?: CountPlaces, chance?: Place, place?: Place, morale?: Place}} PartCells
 */
/** @typedef {{number?: string, percent?: number, round?: string, perUnit?: string, forEvery?: number}} CountRead */
/** @typedef {{kind: string, role: string, as: string, of: string, or: string, label: string, units: string[], count: CountRead, chance: number|null, place: string, morale: number|null}} PartRead a part's own values, its places read */

/** Each kind of part: the role it plays, the start of its key, and what the local check counts it as. */
const KINDS = Object.freeze({
  split: { role: "body", key: "", counts: "split" },
  leader: { role: "leader", key: "leader-", counts: "leader" },
  dependant: { role: "dependant", key: "dependant-", counts: "dependant" },
  caster: { role: "caster", key: "caster-", counts: "caster" },
  defender: { role: "guard", key: "chieftain-guard", counts: "chieftainGuard" },
  escort: { role: "guard", key: "escort-", counts: "chieftainGuard" },
  guard: { role: "guard", key: "guard-", counts: "guard" },
  captive: { role: "captive", key: "captives", counts: "captive" },
});

/** @type {(kind: string) => {role: string, key: string, counts: string}|undefined} */
export const kindOf = (kind) => /** @type {Record<string, {role: string, key: string, counts: string}>} */ (KINDS)[kind];

/**
 * A creature word as a key segment: lowercase letters and digits, runs of anything else one hyphen.
 * @type {(word: string) => string}
 */
const wordKey = (word) =>
  word
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");

/**
 * The part's key before a repeat is numbered: its role or, where it names a creature, the creature's word.
 * @type {(cells: {kind: string, role: string, label: string}) => string}
 */
function keyOf({ kind, role, label }) {
  const start = kindOf(kind)?.key ?? "";
  const whole = start && !start.endsWith("-");
  return whole ? start : `${start}${role || wordKey(label)}`;
}

/**
 * The parts an entry states over its sections' texts, their places read; a part with a place that does not
 * read is left out and named in `problems`.
 * @param {PartCells[]} cells the entry's `recipeCells`
 * @param {(section: string) => string} textOf a section's paragraphs joined by one space
 * @returns {{parts: PartRead[], problems: string[]}}
 */
export function readParts(cells, textOf) {
  /** @type {string[]} */
  const problems = [];
  const parts = cells.flatMap(({ in: section, kind, role = "", as = "", of = "", or = "", ...places }, i) => {
    const read = valueOf(/** @type {import("../lib/placed-values.mjs").Tree} */ (places), textOf(section), String);
    if (!read || !kindOf(kind)) {
      problems.push(`part ${i + 1} (${kind} ${role}) does not read`);
      return [];
    }
    return [/** @type {PartRead} */ ({ count: {}, chance: null, place: "", morale: null, ...read, kind, role, as, of, or })];
  });
  return { parts, problems };
}

/** The four sides of an encounter, each with the key of the part its size makes. */
export const SIDES = ["dungeon", "wilderness"].flatMap((place) => ["wandering", "lair"].map((state) => ({ place, state, key: `size-${place}-${state}` })));

/** @type {ReadonlySet<string>} */
const SIZE_KEYS = new Set(SIDES.map(({ key }) => key));

/**
 * Each part's key, a creature word that comes again numbered.
 * @type {(parts: PartRead[]) => string[]}
 */
export function keysOf(parts) {
  /** @type {string[]} */
  const keys = [];
  for (const read of parts) {
    const base = keyOf(read);
    let n = 1;
    let key = base;
    while (keys.includes(key)) {
      n += 1;
      key = `${base}-${n}`;
    }
    keys.push(key);
  }
  return keys;
}

/**
 * Every place of a part but its units', which stand where the paragraph says the group is met.
 * @type {(cells: PartCells) => Place[]}
 */
const ownPlaces = ({ label, count = {}, chance, place, morale }) =>
  [label, ...Object.values(count), chance, place, morale].filter((at) => at !== undefined);

/**
 * Where each part of a recipe was read from: `sentences` over a section's text as `{at, to}`, in, the
 * indexes of those that hold a place of the part. Empty where the text no longer reads as the entry states.
 * @param {PartCells[]|undefined} cells the entry's `recipeCells`
 * @param {{[section: string]: {at: number, to: number}[]}} sentences
 * @param {(section: string) => string} textOf
 * @returns {{[key: string]: {field: string, index: number}[]}}
 */
export function partSentences(cells, sentences, textOf) {
  const { parts, problems } = readParts(cells ?? [], textOf);
  if (problems.length) return {};
  const keys = keysOf(parts);
  return Object.fromEntries((cells ?? []).map((stated, i) => {
    const places = ownPlaces(stated);
    const held = (sentences[stated.in] ?? []).flatMap(({ at, to }, index) => (places.some((p) => p.at >= at && p.to <= to) ? [{ field: stated.in, index }] : []));
    return [keys[i] ?? "", held];
  }));
}

/**
 * The part kinds the local check counts, by the key a reader gives each.
 * @type {(p: {key?: string}|null|undefined) => string}
 */
export function partKind(p) {
  const key = p?.key ?? "";
  if (SIZE_KEYS.has(key)) return "size";
  if (key === "archers" || key === "warriors") return "split";
  return Object.values(KINDS).find((kind) => kind.key && key.startsWith(kind.key))?.counts ?? "other";
}
