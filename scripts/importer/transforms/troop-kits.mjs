/**
 * Stage 2 transform: the stored troop gear notes (RR ch. 9, the rows
 * of `monsters/kits.mjs` `importedKits().troops`) to the words of a kit spec,
 * one list for each troop row. It reads the stored note only: it opens no
 * book, parses no prose and searches no library by name.
 *
 * A row's `note` is the troop's gear as printed, a list of clauses between
 * commas. `ROWS` holds positions and no words: for each member the kit dresses
 * (the cookbook id of the variant, which names the book the creature is printed
 * in) and each of its troop types, one position for each clause in order,
 * `[from, to, countAt?]` as `readClause` reads it (`gear-terms.mjs` holds the
 * shared vocabulary, which resolves a token to the register ids of the item it
 * names, so the items are the equipment book's) or `{ text: [from, to] }` for
 * words kept whole as printed, with no item id: a clause offering a choice, or
 * a token no library item is known by. A word's text is the words at its range
 * only, never its count. A clause no position covers, or whose positions read
 * nothing, is kept whole as printed too and counted in a warning, so the bundle
 * lists it unresolved; the row's other clauses still stand.
 *
 * A word carrying `ids` is found by the imported item id and, where the world
 * holds none of them, by its name in the library (`byName`); one with no `ids`
 * is found by its name alone (`importing/kit-bundles.mjs`). A clause the
 * vocabulary leaves to the Judge carries no `ids`, so a library item of its
 * name still answers for it.
 *
 * Page reference: RR 441 (the rows).
 */
import { MODULE_ID } from "../constants.mjs";
import { readClause } from "./gear-terms.mjs";
import { span } from "./mm-loadouts.mjs";

/** The stored notes' positions, by the cookbook id of the member a row dresses and then its troop type. */
const ROWS = {
  "mm.beastmanKobold": {
    lightInfantry: [[1, 2, 0], { text: [0, 5] }, [0, 2]],
    bowmen: [[0, 2], { text: [0, 5] }, [0, 2]],
  },
  "mm.beastmanGoblin": {
    lightInfantry: [[0, 1], [0, 2], [0, 1], [0, 2]],
    slingers: [[0, 1], [0, 2], [0, 1], [0, 2]],
    bowmen: [[0, 2], [0, 2], [0, 2]],
  },
  "mm.beastmanOrc": {
    lightInfantry: [[0, 1], [0, 1], [0, 1], [0, 2]],
    heavyInfantry: [[0, 1], [0, 2]],
    bowmen: [[0, 2], [0, 1], [0, 2]],
    crossbowmen: [[0, 1], [0, 1], [0, 2]],
  },
  "mm.beastmanHobgoblin": {
    lightInfantry: [[0, 1], [0, 1], [0, 1], [0, 2]],
    heavyInfantry: [[0, 1], [0, 2], [0, 2]],
    compositeBowmen: [[0, 2], [0, 2], [0, 2]],
  },
  "mm.beastmanGnoll": {
    lightInfantry: [[0, 1], [0, 2], [0, 1], [0, 2]],
    heavyInfantry: [[0, 1], [0, 2], [0, 2]],
    longbowmen: [[0, 2], [0, 2], [0, 2]],
  },
  "mm.lizardman": {
    lightInfantry: [[1, 2, 0], { text: [0, 2] }, [0, 1]],
    heavyInfantry: [[1, 2, 0], { text: [0, 2] }, [0, 1], [0, 2]],
  },
  "mm.beastmanBugbear": {
    lightInfantry: [[0, 1], [0, 2], [0, 1]],
    heavyInfantry: [[0, 1], [0, 2], [0, 2]],
    bowmen: [[0, 2], [0, 2], [0, 2]],
  },
  "mm.ogre": {
    lightInfantry: [{ text: [0, 2] }, [0, 2]],
    heavyInfantry: [[0, 2], [0, 2]],
  },
};

/** The kits already warned about, so a row read under every family is warned once. */
const warned = new Set();

/** The clauses of a stored note: the text between its commas. */
const clausesOf = (text) => String(text ?? "").split(",").map((c) => c.trim()).filter(Boolean);

/**
 * The words of one stored troop row's note, as `{word, count, ids?, byName?}` in order: `ids` the register ids of the
 * item the clause names, with `byName` set; none for a clause the Judge settles and for words kept as printed, which
 * the bundle finds by name. A member or troop type `ROWS` lacks keeps every clause whole as printed, and its key is warned once.
 * @param {{member: string, troop: string, note: string, replacedBy?: ((id: string) => string|null)|null}} row
 *   `member` is the cookbook id of the option the row dresses, `replacedBy` answering the id that replaces a member's (null for none)
 * @returns {{word: string, count: number, ids?: string[]}[]}
 */
export function troopKitWords({ member, troop, note, replacedBy = null }) {
  if (!member) return [];
  const key = Object.keys(ROWS).find((id) => id === member || replacedBy?.(id) === member);
  const at = key ? ROWS[key][troop] : null;
  const clauses = clausesOf(note);
  if (!at) {
    if (!warned.has(`${member}.${troop}`)) {
      warned.add(`${member}.${troop}`);
      console.warn(`${MODULE_ID} | troop kit ${member} ${troop} has no positions in the kit transform: its clauses are kept as printed.`);
    }
    return clauses.map((word) => ({ word, count: 1 }));
  }
  const words = [];
  let unmatched = 0;
  clauses.forEach((clause, i) => {
    const pos = at[i];
    if (pos?.text) {
      const word = span(clause, pos.text);
      if (word) words.push({ word, count: 1 });
      else {
        unmatched++;
        words.push({ word: clause, count: 1 });
      }
      return;
    }
    const read = readClause(clause, pos);
    if (!read) {
      unmatched++;
      words.push({ word: clause, count: 1 });
      return;
    }
    if (read.dest.within) return;
    const word = span(clause, [pos[0], pos[1]]);
    words.push(read.dest.ids ? { word, count: read.count, ids: read.dest.ids, byName: true } : { word, count: read.count });
  });
  if (unmatched && !warned.has(`${member}.${troop}:read`)) {
    warned.add(`${member}.${troop}:read`);
    console.warn(`${MODULE_ID} | troop kit ${member} ${troop}: ${unmatched} clause(s) read nothing.`);
  }
  return words;
}
