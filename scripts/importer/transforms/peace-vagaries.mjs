// @ts-check
/**
 * The vagaries of peace (the Vagaries of Peace article), from the staging
 * records of the `vagaries` document: a row for each entry of the d100, with
 * the sentence beside it and its own paragraphs, and the figures the results
 * are carried out by. Rolls, names, sentences and figures are the page's;
 * `does` says which of the module's results an entry is, by its place in the
 * table, and a figure is read by its place among the numbers of its entry.
 */
import { slug } from "../../lib/vocab.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { printKey } from "../printed-name.mjs";
import { COUNT_WORDS } from "../text-spans.mjs";

/** The document the tables join; the same id the vagaries of recruitment, war and battle are kept under. */
export const PEACE_DOC_ID = "vagaries";

/** The two halves of the table, as they stand on the page. */
const GRIDS = Object.freeze(["peaceLeftGrid", "peaceRightGrid"]);
/** The entries' own paragraphs, and the page that says whom one may touch. */
const SAID = "peaceSaid";
const TERMS = "peaceTerms";

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [PEACE_DOC_ID]: { peace: [...GRIDS, SAID], peaceFigures: [SAID, TERMS] } });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {{count: number, at: Record<string, number | string>}} Reads How many numbers an entry prints, and which of them a figure is: a place among its numerals, or `w0` for the first count said in a word. */

/** What each entry does, in the order the table lists them. */
const DOES = Object.freeze([
  "plague", "emigration", "pretender", "catastrophe", "assassin", "ruin", "envy", "cropFailure", "raiders", "armyPasses", "hysteria",
  "courtDeath", "vanishing", "thief", "vassalStrife", "courtSpy", "feud", "factions", "tradeSlows", "tributeLate", "stronghold", "censure",
  "enmity", "idleTroops", "scandal", "bribery", "malcontents", "syndicate", "oddWeather", "popular", "doom", "deceptive", "nothing",
  "double", "fortune", "ambition", "census", "pet", "accord", "visitor", "greatVisitor", "letter", "courtLove", "charter", "custom",
  "soldier", "petition", "cult", "hero", "party", "envoy", "sage", "artisan", "innovation", "tradeBooms", "foreignSettlers", "caravan",
  "youth", "marriage", "colony", "architect", "gift", "hoard", "harvest", "settlers", "blessed",
]);

/** @type {Readonly<Record<string, Reads>>} Where each figure stands in its entry. */
const FIGURES = Object.freeze({
  plague: { count: 15, at: { near: 1, open: 3, few: 8, base: 9 } },
  emigration: { count: 3, at: { dice: 0, per: 1, base: 2 } },
  pretender: { count: 2, at: { below: "w0" } },
  catastrophe: { count: 10, at: { dice: 0, per: 1, lossDice: 2, lossGp: 3, months: 4 } },
  assassin: { count: 7, at: { chance: 0, dice: 2, less: 3, least: 4 } },
  ruin: { count: 1, at: { gp: 0 } },
  cropFailure: { count: 7, at: { land: 0, dice: 1, per: 2, next: 3 } },
  armyPasses: { count: 2, at: { gp: 0, br: 1 } },
  hysteria: { count: 22, at: { chance: 7, hd: 8, per: 9, roll: 10, scapegoats: 13, worse: 20, returns: 21, soon: "w0" } },
  vanishing: { count: 12, at: { days: 0, weeks: 5, ransom: 7 } },
  thief: { count: 4, at: { gp: 0 } },
  vassalStrife: { count: 9, at: { favored: 0, spurned: 1 } },
  courtSpy: { count: 2, at: { level: 0, months: 1 } },
  feud: { count: 5, at: { men: 0, per: 1, willDice: 2, willPlus: 3, otherDice: 4 } },
  factions: { count: 1, at: { hijinks: 0 } },
  tradeSlows: { count: 1, at: { months: 0, steps: "w0" } },
  tributeLate: { count: 6, at: { weeks: 5 } },
  stronghold: { count: 4, at: { dice: 0, times: 1, stoneDice: 2, stoneTimes: 3 } },
  censure: { count: 10, at: { chance: 0, dice: 2, next: 9 } },
  idleTroops: { count: 1, at: { morale: 0 } },
  scandal: { count: 9, at: { roll: 0, months: 1 } },
  bribery: { count: 2, at: { share: 0, blind: 1 } },
  malcontents: { count: 4, at: { dice: 0, level: 2, next: 3 } },
  syndicate: { count: 4, at: { chance: 0 } },
  popular: { count: 1, at: { next: 0 } },
  ambition: { count: 1, at: { loyalty: 0 } },
  census: { count: 6, at: { base: 0, dice: 1, less: 2, step: 3, up: 4, down: 5 } },
  pet: { count: 1, at: { loyalty: 0 } },
  visitor: { count: 7, at: { below: "w0" } },
  greatVisitor: { count: 14, at: { above: 0 } },
  letter: { count: 11, at: { dice: 9, gp: 10 } },
  charter: { count: 1, at: { hexes: 0 } },
  soldier: { count: 5, at: { level: 0, dice: 1, drop: 2 } },
  petition: { count: 4, at: { dice: 0, plus: 1, loyalty: 3 } },
  cult: { count: 8, at: { below: 6, least: 7 } },
  hero: { count: 11, at: { age: 0, ageDice: 1, woundDice: 2, woundLess: 3, marksDice: 4, marksLess: 5 } },
  party: { count: 14, at: { barony: 0, viscounty: 1, county: 2, duchy: 3, principality: 4, kingdom: 5, empire: 6 } },
  envoy: { count: 13, at: { below: 5 } },
  sage: { count: 10, at: { gp: 0 } },
  artisan: { count: 6, at: { chance: 0, gp: 1, share: 2, fine: 3, finest: 4, court: 5 } },
  innovation: { count: 6, at: { barony: 0, viscounty: 1, county: 2, duchy: 3, principality: 4, kingdom: 5, empire: 5 } },
  tradeBooms: { count: 1, at: { months: 0, steps: "w0" } },
  foreignSettlers: { count: 16, at: { dice: 0, per: 1, base: 3, months: 4 } },
  caravan: { count: 22, at: { dice: 0, wagons: 1, barges: 3, leader: 4, cargoDice: 14, cargo: 15, gp: 21 } },
  youth: { count: 9, at: { best: 0, dice: 1, age: 2, ageDice: 3 } },
  colony: { count: 2, at: { per: 1 } },
  architect: { count: 14, at: { barony: 0, viscounty: 0, county: 1, duchy: 2, principality: 3, kingdom: 4, empire: 5, pct: 6 } },
  gift: { count: 1, at: { gp: 0 } },
  hoard: { count: 1, at: { next: 0 } },
  harvest: { count: 4, at: { land: 0, next: 1 } },
  settlers: { count: 8, at: { dice: 0, per: 1, months: 2 } },
  blessed: { count: 3, at: { base: 0, lost: 1, next: 2 } },
});

/** The numerals of an entry: dice, or a whole or broken number with its commas. */
const NUMERAL = /\d+d\d+!?|\d+(?:,\d{3})*(?:\.\d+)?/gu;

/** @type {(numeral: string) => string | number} */
const valued = (numeral) => (numeral.includes("d") ? numeral : Number(numeral.replaceAll(",", "")));

/**
 * The figures of one entry, none where it prints another count of numbers than its places were stated for.
 * @param {string} does
 * @param {string} text
 * @returns {[string, string | number][]}
 */
function figuresOf(does, text) {
  const reads = FIGURES[does];
  if (!reads) return [];
  const numerals = text.match(NUMERAL) ?? [];
  if (numerals.length !== reads.count) {
    noteBlank(`${PEACE_DOC_ID}.peaceFigures ${does}`, "the entry is not the printing its places were stated for; its figures are left blank.");
    return [];
  }
  const words = text.split(/\s+/u).flatMap((word) => /** @type {Map<string, number>} */ (COUNT_WORDS).get(printKey(word)) ?? []);
  return Object.entries(reads.at).flatMap(([key, at]) => {
    const value = typeof at === "number" ? valued(numerals[at] ?? "") : words[Number(at.slice(1))];
    return value === undefined ? [] : [/** @type {[string, string | number]} */ ([`${does}${key.charAt(0).toUpperCase()}${key.slice(1)}`, value])];
  });
}

/**
 * Each entry's own paragraphs, by the key of its name: a paragraph that opens with no entry's name goes on from the one before.
 * @param {Cells} said
 * @param {Set<string>} names
 * @returns {Map<string, string>}
 */
function paragraphsOf(said, names) {
  /** @type {Map<string, string>} */
  const held = new Map();
  let open = "";
  for (const paragraph of Object.values(said)) {
    const text = String(paragraph ?? "");
    const colon = text.indexOf(":");
    const key = colon < 1 ? "" : printKey(text.slice(0, colon));
    if (names.has(key)) {
      open = key;
      held.set(key, text.slice(colon + 1).trim());
    } else if (open) held.set(open, `${held.get(open)}\n${text}`);
  }
  return held;
}

/**
 * The engine tables from the raw ones, none for a table with nothing read.
 * @param {Record<string, unknown>} [raw]
 * @returns {Record<string, object>}
 */
export function assemblePeace(raw = {}) {
  const drawn = GRIDS.flatMap((id) => Object.entries(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {})).flatMap(([key, row]) => {
    const [min, max = min] = String(row["label"] ?? "").match(/\d+/gu) ?? [];
    const words = String(row["words"] ?? "");
    const colon = words.indexOf(":");
    return min === undefined || colon < 1 ? [] : [{ name: words.slice(0, colon).trim(), min: Number(min), max: Number(max), text: words.slice(colon + 1).trim(), does: DOES[Number(key.slice("entry".length)) - 1] ?? "" }];
  });
  if (drawn.length === 0) return {};
  const said = paragraphsOf(/** @type {Cells | undefined} */ (raw[SAID]) ?? {}, new Set(drawn.map(({ name }) => printKey(name))));
  const rows = drawn.map((row) => ({ id: `${slug(row.name)}-${row.min}`, ...row, detail: said.get(printKey(row.name)) ?? "" }));
  // The kinds of courtier are the one list of the terms page: the longest run of numbered choices on it.
  const courtiers = Object.values(/** @type {Cells | undefined} */ (raw[TERMS]) ?? {}).map(String).toSorted((a, b) => (b.match(LISTED)?.length ?? 0) - (a.match(LISTED)?.length ?? 0))[0];
  /** @type {[string, string | number][]} */
  const read = rows.flatMap(({ does, detail }) => figuresOf(does, detail));
  const figures = Object.fromEntries(courtiers ? [...read, ["courtiers", courtiers]] : read);
  return { peace: { rows }, ...(Object.keys(figures).length > 0 ? { peaceFigures: figures } : {}) };
}

/** A numbered choice of a list set in a sentence. */
const LISTED = /\b\d+ [–-] /gu;
