/**
 * Stage 2 transform: the words a creature's stat-block cells hold, read by
 * position. The entry's `statCells` states, for each cell, which characters of
 * it are the marker, the figure, the kind, the role or the age, and the
 * spellcasting sentence of its description; `readStatCells`
 * (`text-spans.mjs`) proves each slot against the staged cell and reads the
 * value from the span. This file matches no word and opens no book: a slot that
 * does not prove reads blank and is noted (`noteBlank`), never filled
 * in from the printed word. A creature bound twice is noted once per run. The
 * class a creature casts as resolves through `classNamed`, the world's class the
 * printed word names.
 */
import { noteBlank } from "../blank-reads.mjs";
import { readStatCells, descriptionText } from "../text-spans.mjs";
import { classNamed } from "../../magic/repertoire.mjs";

/** The books whose stat-block cells this transform serves: their entries' `statCells` are those books'. */
const BOOKS = { mm: true, cat: true }; // silo-ok: the transform is these books' recipe; the book id guards it

/**
 * What a creature's `statCells` read, as the monster actor's treasure type
 * (`system`) and the monster extras (`extras`). Both are empty where the node's
 * book is not served or its entry states no cell.
 * @param {object} c
 * @param {object} [c.entry] the creature's cookbook entry (`statCells`)
 * @param {object} c.node the executed entry (`book`, `id`, `fields.stats`, `fields.description`)
 * @returns {{system: object, extras: object}}
 */
export function statBlockCells({ entry, node }) {
  if (!Object.hasOwn(BOOKS, node?.book) || !entry?.statCells) return { system: {}, extras: {} };
  const { system, extras, blank } = readStatCells(entry.statCells, node.fields?.stats ?? {}, descriptionText(node.fields?.description), { classNamed });
  if (blank.length) noteBlank(node.id, `the ${blank.join(", ")} cell(s) did not read at the stated positions, left blank`);
  return { system, extras };
}
