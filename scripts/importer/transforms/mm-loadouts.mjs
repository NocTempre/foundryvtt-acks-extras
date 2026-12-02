/**
 * Stage 2 transform: the stored Monstrous Manual loadouts (MM pp. 48-53, 207,
 * 217-231, 244) to kit specs, one for each stored row. It reads the stored rows
 * of `monsters/kits.mjs` `importedKits().loadouts` only: it opens no book,
 * parses no prose and names no variant by its words.
 *
 * A row is `{key, label, items, page, book, scope, member, rank}`, the sentence
 * before the loadout's items as printed and the items as printed. `ROWS` holds,
 * for each loadout key, positions and no words: `member`, the cookbook id of the
 * variant it dresses; `hash`, the `hash36` of the label, a newline and the items
 * as stored, which a row must still match (a row that differs, or that `ROWS`
 * lacks, mints no kit and its key is warned once); `name`, the word ranges
 * `[from, to)` of the label (joined by a space) that name the loadout, `own`
 * where those words alone name the creature (else the bundle is named by the
 * variant and the words); `items`, one position for each item in order, `[from,
 * to, countAt?]` as `readClause` reads it (`gear-terms.mjs` holds the shared
 * vocabulary) or `{ text: [from, to] }` for words kept whole as printed, with
 * no item id: a clause offering a choice, or a token no library item covers;
 * `notUnits`, the range of the word naming the unit whose gear the others take;
 * `with`, the key of the row whose items this row's sentence adds to. A word of
 * either text no range covers is no item and is not read.
 *
 * Page references: MM pp. 48-53, 207, 217-231, 244.
 */
import { MODULE_ID } from "../constants.mjs";
import { BOOKS } from "../books.mjs";
import { kitRef } from "../kit-ref.mjs";
import { hash36 } from "../printed-name.mjs";
import { KIT_RANKS } from "../../monsters/kits.mjs";
import { readClause } from "./gear-terms.mjs";

const BOOK = "mm"; // silo-ok: the transform is one book's recipe; the book id guards it

/** The stored loadouts' positions, by the key `importedKits()` gives each row. */
const ROWS = {
  "row1": { member: "mm.beastmanBugbear", hash: "jq4szs", name: [[0, 2]], own: true, items: [[0, 1], [1, 3], [4, 5]] },
  "row2": { member: "mm.beastmanBugbear", hash: "1wnp351", name: [[0, 5]], own: true, items: [[0, 2], [3, 5]] },
  "row3": { member: "mm.beastmanBugbear", hash: "q1xrx8", name: [[0, 3]], own: true, items: [[0, 2], [2, 4], [4, 6], [7, 9]] },
  "row4": { member: "mm.beastmanGnoll", hash: "n0fkri", name: [[0, 3]], own: true, items: [[0, 2], [2, 3], [3, 5], [6, 7]] },
  "row5": { member: "mm.beastmanGnoll", hash: "4akw46", name: [[0, 5]], own: true, items: [[0, 2], { text: [3, 10] }] },
  "row6": { member: "mm.beastmanGnoll", hash: "v2zzjr", name: [[0, 3]], own: true, items: [[0, 1], [1, 3], [3, 5], [6, 8]] },
  "row7": { member: "mm.beastmanGoblin", hash: "dg381x", name: [[0, 2]], own: true, items: [[0, 2], [2, 3], [3, 5], [6, 7]] },
  "row8": { member: "mm.beastmanGoblin", hash: "68kt5u", name: [[0, 2]], own: true, items: [[0, 2], [2, 4], [4, 6], [7, 9]] },
  "row9": { member: "mm.beastmanGoblin", hash: "1x49i3m", name: [[0, 9]], own: true, items: [[0, 2], [2, 3], [3, 5], [6, 7]] },
  "row10": { member: "mm.beastmanHobgoblin", hash: "161wymm", name: [[0, 2]], own: true, items: [[0, 2], [2, 3], [3, 4], [5, 6]] },
  "row11": { member: "mm.beastmanHobgoblin", hash: "ktcey0", name: [[0, 5]], own: true, items: [[0, 2], [2, 4], [5, 7]] },
  "row12": { member: "mm.beastmanHobgoblin", hash: "1auvf01", name: [[0, 2]], own: true, items: [[0, 2], [2, 4], [4, 6], [7, 9]] },
  "row13": { member: "mm.beastmanKobold", hash: "1i9hna1", name: [[0, 3]], own: true, items: [[0, 2], [2, 3], [4, 5, 3], { text: [6, 13] }] },
  "row14": { member: "mm.beastmanKobold", hash: "254bfa", name: [[0, 2]], own: true, items: [[0, 2], [2, 4], [4, 6], { text: [7, 14] }] },
  "row15": { member: "mm.beastmanOrc", hash: "1s2bbt3", name: [[0, 3]], own: true, items: [[0, 2], [2, 3], [3, 5], [6, 7]] },
  "row16": { member: "mm.beastmanOrc", hash: "l51ogf", name: [[0, 5]], own: true, items: [[0, 2], [3, 5]] },
  "row17": { member: "mm.beastmanOrc", hash: "114bl0k", name: [[0, 3]], own: true, items: [[0, 2], [2, 4], [4, 6], [7, 9]] },
  "row18": { member: "mm.beastmanOrc", hash: "fn30d8", name: [[0, 9]], own: true, items: [[0, 2], [2, 3], [3, 5], [6, 8]] },
  "loadoutsPage207.row1": { member: "mm.lizardman", hash: "14jeuyo", name: [[0, 2]], own: true, items: [[0, 1], [1, 4], { text: [5, 11] }] },
  "loadoutsPages217To231.row1": { member: "mm.manBandit", hash: "1pdvjob", name: [[0, 1]], own: true, items: [[0, 2], [2, 4], [5, 6, 4], [7, 9]] },
  "loadoutsPages217To231.row2": { member: "mm.manBrigand", hash: "h66uwu", name: [[0, 1], [7, 8]], own: false, items: [[0, 2], [2, 4], [4, 5], [6, 8]] },
  "loadoutsPages217To231.row3": { member: "mm.manBrigand", hash: "1483dfw", name: [[0, 1], [3, 5]], own: false, items: [[0, 1], [1, 2], [2, 3], [3, 5], { text: [6, 9] }] },
  "loadoutsPages217To231.row4": { member: "mm.manMerchant", hash: "10gf5k7", name: [[4, 5]], own: true, items: [[0, 1], [1, 3], [3, 4], [5, 7]] },
  "loadoutsPages217To231.row5": { member: "mm.manNomad", hash: "qul75f", name: [[0, 1], [6, 7]], own: false, items: [[0, 2], [2, 3], { text: [3, 4] }, [4, 6], { text: [7, 12] }] },
  "loadoutsPages217To231.row6": { member: "mm.manNomad", hash: "gfrblr", name: [[0, 1], [6, 7]], own: false, items: [[0, 2], [2, 3], [3, 5], { text: [6, 12] }] },
  "loadoutsPages217To231.row7": { member: "mm.manPatroller", hash: "1ir137", name: [[0, 9]], own: true, items: [[0, 1], [1, 2], [2, 3], [3, 5], { text: [6, 12] }] },
  "loadoutsPages217To231.row8": { member: "mm.manPatroller", hash: "eaycnn", name: [[0, 6]], own: true, items: [[0, 2], [2, 4], [5, 7]] },
  "loadoutsPages217To231.row9": { member: "mm.manPirate", hash: "bgd0hy", name: [[0, 6]], own: true, items: [[0, 2], [2, 3], [4, 6]] },
  "loadoutsPages217To231.row10": { member: "mm.manPirate", hash: "1tqbwex", name: [[0, 4]], own: true, items: [[0, 1], [1, 3], [4, 6]], with: "loadoutsPages217To231.row9" },
  "loadoutsPages217To231.row11": { member: "mm.manRaider", hash: "17y172h", name: [[0, 1], [5, 6]], own: false, items: [[0, 1], [1, 2], [2, 3], [4, 6]] },
  "loadoutsPages217To231.row12": { member: "mm.manRaider", hash: "1v2aaef", name: [[0, 1], [5, 6]], own: false, items: [[0, 1], [1, 3], [3, 4], [5, 7]] },
  "loadoutsPages217To231.row13": { member: "mm.manRaider", hash: "y0bv9v", name: [[2, 3], [5, 6]], own: false, items: [[0, 2], [2, 4], [5, 7]] },
  "loadoutsPages217To231.row14": { member: "mm.manTribalWarrior", hash: "juowz8", name: [[0, 1], [6, 7]], own: false, items: [[0, 1], [1, 2], [3, 4, 2], [4, 6], [7, 9]] },
  "loadoutsPages217To231.row15": { member: "mm.manTribalWarrior", hash: "1brr5bb", name: [[2, 3], [5, 6]], own: false, items: [[0, 1], [2, 4, 1], [4, 6], [7, 9]] },
  "loadoutsPage244.row1": { member: "mm.neanderthal", hash: "3jr3el", name: [[0, 1], [3, 4]], own: false, items: [[0, 2], [2, 3], [4, 6]] },
  "loadoutsPage244.row2": { member: "mm.neanderthal", hash: "1wawde4", name: [[2, 3]], own: false, items: [[0, 2], [2, 3], [4, 5]] },
  "loadoutsLeader219.row1": { member: "mm.manBrigand", hash: "s9ks29", name: [[13, 19]], own: false, items: [[0, 1], [1, 2], [2, 3], [3, 5], { text: [6, 11] }], notUnits: [11, 12] },
  "loadoutsLeader221.row1": { member: "mm.manMerchant", hash: "1dc5l81", name: [[0, 2]], own: true, items: [[0, 1], [1, 3], [3, 4], [5, 7]] },
  "loadoutsGuard221.row1": { member: "mm.manPatroller", hash: "quhu56", name: [[0, 1], [2, 4]], own: false, items: [[0, 1], [1, 2], [2, 3], [4, 6]] },
  "loadoutsGuard221.row2": { member: "mm.manPatroller", hash: "1mnmmye", name: [[2, 3]], own: false, items: [[0, 1], [1, 2], [2, 3], [3, 5], { text: [6, 12] }] },
  "loadoutsLeader225.row1": { member: "mm.manNomad", hash: "1sx2d79", name: [[0, 3]], own: true, items: [[0, 2], [2, 3], [3, 4], [4, 5], [5, 7], { text: [8, 13] }] },
  "loadoutsLeader231.row1": { member: "mm.manTribalWarrior", hash: "1wmsbpz", name: [[0, 3]], own: true, items: [[0, 1], [1, 3], [3, 4], [5, 7]] },
};

/** The marks a printed phrase is read without at its end. */
const TRAILING = ",;:. ";

/** The loadout keys already warned about, so a row read under every family is warned once. */
const warned = new Set();

/** The stored row's hash, over the label, a newline and the items as stored. */
const hashOf = (row) => hash36(`${row.label}\n${row.items}`);

/** The words of `text` at `[from, to)` joined by a space and cleared of trailing marks, "" where the range falls outside. */
function span(text, [from, to]) {
  const w = String(text ?? "").split(/\s+/);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > w.length) return "";
  let out = w.slice(from, to).join(" ");
  while (out && TRAILING.includes(out.at(-1))) out = out.slice(0, -1);
  return out;
}

/**
 * The words of one stored items text, as `{word, count, ids}` in order (`ids` empty for words left as printed, which a
 * kit's bundle lists unresolved), with how many positions did not read: a token outside the vocabulary or a range
 * outside the text.
 */
function wordsOf(text, positions) {
  const words = [];
  let unmatched = 0;
  for (const at of positions) {
    if (at?.text) {
      const word = span(text, at.text);
      if (word) words.push({ word, count: 1, ids: [] });
      else unmatched++;
      continue;
    }
    const read = readClause(text, at);
    if (!read) {
      unmatched++;
      continue;
    }
    if (read.dest.within) continue;
    const [from, to, countAt = null] = at;
    const word = span(text, countAt === null ? [from, to] : [Math.min(from, countAt), Math.max(to, countAt + 1)]);
    words.push(read.dest.ids ? { word, count: read.count, ids: read.dest.ids } : { word, count: 1, ids: [] });
  }
  return { words, unmatched };
}

/**
 * The kit specs of the stored loadouts (`importedKits().loadouts`), one for each row `ROWS` holds the positions of
 * and whose hash it still matches, for the option that carries the row's `member` cookbook id (or the id that
 * replaces it, `replacedBy` answering null for none); a family that holds no such option mints none. A row with a
 * `scope` (the cookbook id of the family or entry it was read under) is read only for that `scope`. A spec has the
 * shape of a troop row's (`importing/kit-bundles.mjs` mints it the same way), with the row's own items as `note`, the
 * items read at `ROWS`' positions as `words`, the book as `book`, the variant as what it suits, and no stat side.
 * A row with a `rank` (one of `KIT_RANKS`) suits that rank and has no `name` of its own, so the bundle is named by the
 * variant and the label words; a row naming a `notUnits` word lists that unit in `suits.notUnits`. A row with no rank
 * names no rank or troop type, and a `name` where its words alone name the creature.
 * @returns {object[]}
 */
export function loadoutSpecs({ options, loadouts, scope = "", replacedBy = null }) {
  const held = new Map((loadouts ?? []).map((row) => [row.key, row]));
  const specs = [];
  for (const row of loadouts ?? []) {
    if (row.book !== BOOK || (row.scope && row.scope !== scope)) continue;
    const at = ROWS[row.key];
    if (!at || at.hash !== hashOf(row)) {
      if (!warned.has(row.key)) {
        warned.add(row.key);
        console.warn(`${MODULE_ID} | loadout ${row.key} is not the stored row the kit transform reads: no kit.`);
      }
      continue;
    }
    const ids = new Set([at.member, replacedBy?.(at.member)].filter(Boolean));
    const option = (options ?? []).find((o) => ids.has(o.flags?.[MODULE_ID]?.cookbook?.id));
    if (!option) continue;
    const prior = at.with ? held.get(at.with) : null;
    const before = prior && ROWS[at.with]?.hash === hashOf(prior) ? wordsOf(prior.items, ROWS[at.with].items) : { words: [], unmatched: 0 };
    const own = wordsOf(row.items, at.items);
    if (before.unmatched + own.unmatched && !warned.has(`${row.key}:items`)) {
      warned.add(`${row.key}:items`);
      console.warn(`${MODULE_ID} | loadout ${row.key}: ${before.unmatched + own.unmatched} item position(s) read nothing.`);
    }
    const label = at.name.map((range) => span(row.label, range)).filter(Boolean).join(" ");
    const unit = at.notUnits ? span(row.label, at.notUnits).toLowerCase() : "";
    const short = BOOKS[BOOK]?.short ?? BOOK.toUpperCase();
    const rank = KIT_RANKS.includes(row.rank) ? row.rank : "";
    specs.push({
      id: kitRef(option.key, row.key),
      variantKey: option.key,
      variant: option.label,
      troop: null,
      name: !rank && at.own ? label : "",
      label,
      note: row.items,
      words: [...before.words, ...own.words],
      stat: null,
      suits: { variants: [option.key], roles: rank ? [rank] : [], troops: [], tags: [], ...(unit ? { notUnits: [unit] } : {}) },
      cite: row.page && short ? `${short} p.${row.page}` : "",
      book: BOOK,
    });
  }
  return specs;
}
