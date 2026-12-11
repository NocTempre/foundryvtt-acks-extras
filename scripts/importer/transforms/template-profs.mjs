/**
 * Stage 2 transform: a class whose starting templates state their Proficiencies
 * cells by position, to the abilities each template row takes (`bindClass`'s
 * `templates[i].abilities`: `{ref, name, rank, selection}`). It reads the
 * executed class node, the entry's `templateProfs` and the ability surface index
 * only (`text-spans.mjs`): it opens no book, matches no word and guesses no name.
 *
 * `templateProfs` is `{rows}`, one entry list per template row in the order the
 * grid reads them. A cell whose spans do not hold its shape (`profCellProblems`),
 * or that the map has no row for, gives that template no abilities and a console
 * warning naming the class; no other reader fills it. A name the register states
 * the library holds no entry for (`unresolved`) is left out without a warning.
 * A name answers through the index by its own print (its surface, else the key of a
 * withheld name: the rule the class's proficiency list reads by), or the entry
 * names the library row it stands for (`ref`).
 */
import { MODULE_ID } from "../constants.mjs";
import { profCellText, profCellProblems, readProfCell, profNameResolver } from "../text-spans.mjs";

/** The books whose classes this transform serves: their cells' spans are those books'. */
export const BOOKS = Object.freeze({ rr: true, dtc: true, bta: true }); // silo-ok: the transform is these books' recipe; the book ids guard it

/**
 * The abilities of each template row of one class from its spans.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`templateProfs`)
 * @param {object} c.node the executed class entry
 * @param {{byKey: Map<string, {ref: string, name: string}>, byPrintKey: Map<string, {ref: string, name: string}>, menu: Array<{ref: string, name: string, alias: boolean, hash?: string}>}} c.surfaces `abilitySurfaceIndex`
 * @param {string} [c.id] the class's cookbook id, for a warning
 * @returns {Array<Array<{ref: string, name: string, rank: number, selection: string}>>|null} one list per executed
 *   template row; null where this entry states no cell by position
 */
export function templateAbilities({ entry, node, surfaces, id = "" }) {
  const map = entry?.templateProfs;
  if (BOOKS[entry?.book] !== true || !map?.rows) return null;
  const rows = node?.fields?.templates?.rows ?? [];
  const resolve = profNameResolver(surfaces);
  const nameOf = (ref) => surfaces.menu.find((m) => m.ref === ref && !m.alias && !m.hash)?.name;
  return rows.map((row, i) => {
    const band = row?.cells?.band;
    const where = `template ${band?.min ?? i + 1}-${band?.max ?? band?.min ?? i + 1}`;
    const text = profCellText(row?.cells?.proficiencies);
    if (!map.rows[i] || profCellProblems(map.rows[i], text).length) {
      console.warn(`${MODULE_ID} | ${id}: the proficiencies of ${where} did not read at the stated positions, left blank`);
      return [];
    }
    const { abilities, skipped } = readProfCell(map.rows[i], text, { resolve, nameOf });
    const lost = skipped - map.rows[i].filter((e) => e.unresolved === true).length;
    if (lost > 0) console.warn(`${MODULE_ID} | ${id}: ${lost} proficienc(ies) of ${where} name no library entry now and are left out`);
    return abilities;
  });
}

/**
 * The node with every template row's Proficiencies cell blanked, for the binder
 * to take instead of the node it was given. A shallow copy: the cached node is
 * never changed.
 * @param {object} node the executed class entry
 * @returns {object}
 */
export function withoutProfCells(node) {
  const rows = node?.fields?.templates?.rows;
  if (!Array.isArray(rows)) return node;
  return {
    ...node,
    fields: {
      ...node.fields,
      templates: { ...node.fields.templates, rows: rows.map((row) => ({ ...row, cells: { ...row.cells, proficiencies: "" } })) },
    },
  };
}

/**
 * Writes each template's abilities from `templateAbilities` onto the built class.
 * What the binder left on a template (a creature its equipment cell names, lifted
 * onto a companion slot) joins the list: an ability of the same reference with no
 * selection takes the creature as its selection, any other is appended.
 * @param {{system: {templates: object[]}}} built `bindClass`'s result
 * @param {Array<Array<object>>} rows from `templateAbilities`
 */
export function setTemplateAbilities(built, rows) {
  (built?.system?.templates ?? []).forEach((template, i) => {
    const list = (rows[i] ?? []).map((a) => ({ ...a }));
    for (const lifted of template.abilities ?? []) {
      const owner = list.find((a) => a.ref === lifted.ref);
      if (!owner) list.push(lifted);
      else if (!owner.selection) owner.selection = lifted.selection;
    }
    template.abilities = list;
  });
}
