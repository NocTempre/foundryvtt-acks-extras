/**
 * What the shared tokens of a class-variant post mean to the class builder: the
 * letters an allocation token opens with, the trade-off phrases, the count
 * words of a list pick. Every entry is a key the builder's own tables or the
 * family's vocabularies already use, or a generic word; nothing is a figure or a
 * name a page prints. A figure a token stands for (a cost, a fraction, a
 * hit die) is the world's table row, never held here.
 *
 * Foundry-free: the transform (`post-classes.mjs`) and the scratch checks run it
 * under Node.
 */
import { foldLabel } from "../printed-name.mjs";

/** The builder categories an allocation token's letters name: letters -> the builder field. */
export const CATEGORY_LETTERS = Object.freeze({ hd: "hd", f: "fighting", t: "thievery" });

/** The magic types an allocation token's letter names: letter -> the key of the builder's `magicTypes` table. */
export const MAGIC_LETTERS = Object.freeze({ a: "arcane", d: "divine" });

/**
 * The letters that name one of several magic types, the section deciding which:
 * letter -> the keys of the builder's `magicTypes` it may stand for.
 */
export const EITHER_LETTERS = Object.freeze({ e: ["eldritch", "ceremonial"] });

/** The count a list pick's word states, by its folded phrase. */
export const COUNT_WORDS = Object.freeze({ anyone: 1, anytwo: 2, anythree: 3, anyfour: 4 });

/**
 * What a trade-off phrase does to the builder's trade-off ladder, by folded
 * phrase: `weapons` the width it ends on (walked down from the fighting row's
 * own width, one table step at a time), `armor` the rungs given up (one table
 * step each), `key` one table row.
 */
export const TRADE_PHRASES = Object.freeze({
  "tradeweaponstobroad": { weapons: "broad" },
  "tradeweaponstonarrow": { weapons: "narrow" },
  "loseheavyandmediumarmor": { armor: ["heavy", "medium"] },
  "loseheavyarmor": { armor: ["heavy"] },
  "loseallarmor": { armor: ["heavy", "medium", "light", "verylight"] },
  "loseshields": { key: "style.eliminateOne" },
  "loseonefightingstyle": { key: "style.eliminateOne" },
  "loseonedamagebonus": { key: "damage.eliminateOne" },
  "tradeweaponsfrombroadtonarrow": { weapons: "narrow" },
  "1drawback": { unpriced: true },
  "loserangeddamagebonus": { key: "damage.eliminateOne" },
  "losetwohandedweaponuse": { key: "style.eliminateOne" },
  "losedualwielding": { key: "style.eliminateOne" },
  "tradesweaponsdowntobroad": { weapons: "broad" },
  "weaponsaretradedfromnarrowtorestricted": { weapons: "restricted" },
  "armoristradedfrombroadtorestricted": { armor: ["heavy", "medium", "light", "verylight"] },
  "armordowntonarrow": { armor: ["heavy", "medium"] },
  "armordowntobroad": { armor: ["heavy"] },
  "bothfightingstyleproficienciesaretradedaway": { key: "style.eliminateOne" },
  "tradesawaythedualweaponfightingstyle": { key: "style.eliminateOne" },
  "losesmissiledamagebonus": { key: "damage.eliminateOne" },
  "losesonedamagebonus": { key: "damage.eliminateOne" },
  "rangeddamagebonus": { key: "damage.eliminateOne" },
  "dualwielding": { key: "style.eliminateOne" },
  "dropsshielduse": { key: "style.eliminateOne" },
});

/**
 * An allocation token read: `F1a` is letters `f`, value 1, sub `a`.
 *
 * @param {string} token
 * @returns {{letters: string, value: number, sub: string}|null} null where the token is not letters then a figure
 */
export function readToken(token) {
  const text = String(token ?? "").trim().toLowerCase();
  let cut = 0;
  while (cut < text.length && (text[cut] < "0" || text[cut] > "9")) cut++;
  const rest = text.slice(cut);
  const sub = rest.length > 1 && (rest.endsWith("a") || rest.endsWith("b")) ? rest.slice(-1) : "";
  const figure = sub ? rest.slice(0, -1) : rest;
  if (!cut || !figure || [...figure].some((c) => c < "0" || c > "9")) return null;
  return { letters: text.slice(0, cut), value: Number(figure), sub };
}

/** The level a printed ordinal names (`3rd` is 3), or null. */
export function levelOf(text) {
  const s = String(text ?? "").trim();
  let n = 0;
  while (n < s.length && s[n] >= "0" && s[n] <= "9") n++;
  return n ? Number(s.slice(0, n)) : null;
}

/** The whole number a printed figure names (`2,500` is 2500), or null. */
export function figureOf(text) {
  const digits = [...String(text ?? "")].filter((c) => c >= "0" && c <= "9").join("");
  return digits ? Number(digits) : null;
}

/**
 * The rows of a trade-off table under one prefix, each as `{key, from, to}`: its
 * key is `<prefix>.<from><To>`, and a name of the ladder may itself be two
 * words, so the key splits at the capital after which the table's own other
 * rows continue: a name that is the `to` of one row and the `from` of the
 * next.
 */
function edgesOf(tables, prefix) {
  const names = (tables?.tradeoffs ?? []).filter((r) => r.key.startsWith(`${prefix}.`)).map((r) => r.key.slice(prefix.length + 1));
  const caps = (name) => [...name].map((c, i) => (c >= "A" && c <= "Z" ? i : -1)).filter((i) => i > 0);
  const splits = (name) => caps(name).map((i) => [name.slice(0, i).toLowerCase(), name.slice(i).toLowerCase()]);
  const heads = new Set(names.flatMap((n) => splits(n).map(([a]) => a)));
  const tails = new Set(names.flatMap((n) => splits(n).map(([, b]) => b)));
  return names
    .map((name) => {
      const options = splits(name);
      const best = options.find(([a, b]) => (tails.has(a) || a === options[0][0]) && heads.has(b)) ?? options.find(([a, b]) => tails.has(a) && b) ?? options[0];
      return best ? { key: `${prefix}.${name}`, from: best[0], to: best[1] } : null;
    })
    .filter(Boolean);
}

/**
 * The trade-off table rows a phrase stands for, found in the world's own table.
 *
 * @param {string} phrase a trade-off phrase, folded
 * @param {object|null} tables the builder tables
 * @param {{weapons?: string}|null} fightingRow the fighting row the class stands on
 * @returns {{keys: string[], problem: string}} `problem` names why no rows could be found ("" when they were)
 */
export function tradeoffKeys(phrase, tables, fightingRow) {
  const rule = TRADE_PHRASES[phrase];
  if (!rule) return { keys: [], problem: "unknownPhrase" };
  if (rule.unpriced) return { keys: [], problem: "unpriced" };
  if (rule.key) return (tables?.tradeoffs ?? []).some((r) => r.key === rule.key) ? { keys: [rule.key], problem: "" } : { keys: [], problem: "noTableRow" };
  if (rule.armor) {
    const edges = edgesOf(tables, "armor");
    const keys = rule.armor.map((rung) => edges.find((e) => e.from === rung)?.key);
    return keys.every(Boolean) ? { keys, problem: "" } : { keys: [], problem: "noTableRow" };
  }
  const edges = edgesOf(tables, "weapons");
  const keys = [];
  let at = foldLabel(fightingRow?.weapons ?? "");
  for (let step = 0; at !== rule.weapons && step < 8; step++) {
    const edge = edges.find((e) => e.from === at);
    if (!edge) return { keys: [], problem: "noTableRow" };
    keys.push(edge.key);
    at = edge.to;
  }
  return at === rule.weapons ? { keys, problem: "" } : { keys: [], problem: "noTableRow" };
}

/** Whether `letters` are an in-order subsequence of `word` that starts with the word's first letter. */
function abbreviates(letters, word) {
  if (!letters || !word || letters[0] !== word[0]) return false;
  let at = 0;
  for (const ch of letters) {
    at = word.indexOf(ch, at);
    if (at < 0) return false;
    at++;
  }
  return true;
}

/**
 * The one race an allocation token's letters name, among the world's race
 * documents: the letters are the race's key, or abbreviate its name or the
 * label of its first rung (the same first letter, the rest in order). Not
 * exactly one such race is no answer.
 *
 * @param {string} letters
 * @param {{key?: string, name?: string, system?: {values?: {label?: string}[]}}[]} races
 * @returns {{race: object|null, problem: "none"|"ambiguous"|""}}
 */
export function raceForLetters(letters, races) {
  const hits = (races ?? []).filter((r) => {
    const names = [r.system?.key ?? r.key, r.name, r.system?.values?.[0]?.label].map((w) => foldLabel(w ?? ""));
    return names[0] === letters || names.slice(1).some((w) => abbreviates(letters, w));
  });
  if (hits.length === 1) return { race: hits[0], problem: "" };
  return { race: null, problem: hits.length ? "ambiguous" : "none" };
}

/**
 * Trade-offs in the order the class builder lists them, which is the one its page stores: a tick there writes every ticked box from the top. One the tables do not name goes last.
 * @param {string[]} keys
 * @param {{key: string}[]} [rows] the builder's `tradeoffs` table
 * @returns {string[]}
 */
export function inListOrder(keys, rows = []) {
  const place = new Map(rows.map(({ key }, i) => [key, i]));
  return keys.toSorted((a, b) => (place.get(a) ?? rows.length) - (place.get(b) ?? rows.length));
}
