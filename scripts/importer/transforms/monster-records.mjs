/**
 * Stage 2 transform: an actor entry's node, from the staging records the entry
 * press puts for it (`entry-press.mjs` `pressEntry`). It reads records and the
 * cookbook entry's own facts: it opens no book and matches no word. It carries
 * the read of `importOne` and `importAdventureActor` (`importing/actor-import.mjs`),
 * `refillMonster`, `importFamily` and `wholeXpCell` (`importing/monster.mjs`), which
 * hand this module to the shared helpers (`importing/entry-import.mjs`): a creature,
 * a legacy block, a person or a pregenerated character, a family's members, and the
 * whole XP cell a leader's roles take their figures from.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { formFields } from "../creature-forms.mjs";
import { effectsOriginOf } from "../effects-origin.mjs";
import { withStatedExpedition } from "./expedition-speeds.mjs";
import { withGroupDefenses } from "./defense-bands.mjs";
import { nodeOfPress } from "./records.mjs";

/**
 * The books whose actor entries this transform stands for, by book id: the core
 * monster book (families, members and XP cells), the adventure books and the
 * Judges Journal, whose legacy blocks, people and pregenerated characters are
 * imported and re-read by Apply Stats, and the catalogue, whose creature's XP
 * cell a leader template reads.
 */
export const BOOKS = Object.freeze({ mm: true, ax1: true, ax2: true, ax3: true, ax4: true, ax5: true, ax6: true, cat: true, jj: true, le: true, oys: true }); // The transform serves these books' actors; the book ids guard it

/**
 * One actor entry's node, as `importFamily` reads an executed one (a stat-block
 * creature, a legacy block or a person); null where
 * the press read nothing. Beside the page's fields it carries the cookbook facts
 * the binders read: the entry's `id` (the stat-cell read looks the entry up by it),
 * its `kind`, `name` and `cite`, and `effectsFrom`, which of the entry's two
 * effect readers produced `fields.effects`. A creature printed in two forms
 * carries its cells as printed too (`whole`), and an expedition cell whose entry
 * states its figures is read there (`stats.expedition`). `whole` holds its own
 * page alone; `fields` also what its group's page gives (`withGroupDefenses`).
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => {
  const node = press && nodeOfPress(press, id);
  if (!node) return null;
  /** @type {{kind?: string, name?: string, cite?: string, form?: import("../creature-forms.mjs").FormStatement, otherForm?: object, expeditionCells?: import("./expedition-speeds.mjs").Figure[], groupDefenses?: import("./defense-bands.mjs").Statement}} */
  const entry = cookbookEntry(id)?.entry ?? {};
  const fields = withStatedExpedition(node.fields, entry.expeditionCells);
  return { ...node, fields: formFields(withGroupDefenses(fields, entry.groupDefenses), entry.form), ...(entry.otherForm ? { whole: fields } : {}), id, kind: entry.kind, name: entry.name, cite: entry.cite, effectsFrom: effectsOriginOf(entry) };
};

/**
 * The whole XP cell a press of an entry's `stats.xp` read at the `raw` pattern
 * (`wholeXpCell`), or "" where the press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}|null} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const xpCellOf = (press, id) => String((press && nodeOfPress(press, id))?.fields?.stats?.["_raw.xp"] ?? "");

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
