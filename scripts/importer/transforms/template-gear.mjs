/**
 * Stage 2 transform: a class whose starting templates state their Starting
 * Equipment cells by position, to what each template row carries (`bindClass`'s
 * `templates[i]`: `items`, `spells`, `gp`, `sp`, `enc`, and the creature a
 * companion ability takes). It reads the executed class node and the entry's
 * `templateGear` only (`text-spans.mjs`): it opens no book, matches no word and
 * guesses no name.
 *
 * `templateGear` is `{rows}`, one record per template row in the order the grid
 * reads them: each item's descriptor span with its library ref, its count and
 * price spans, the item that carries it, the row's coin and encumbrance spans, the books whose printed
 * contents are spells, and the creatures a companion ability takes (see
 * `gearCellProblems`). A cell whose spans do not hold, or that the map has no
 * row for, gives that template no gear and a console warning naming the class;
 * no other reader fills it. A ref names the library row an item stands for; a
 * blank ref is a bare named item.
 */
import { MODULE_ID } from "../constants.mjs";
import { profCellText, gearCellProblems, readGearCell } from "../text-spans.mjs";
import { slug } from "../../lib/vocab.mjs";

/** The books whose classes this transform serves, each with the class entries whose cells' spans are authored. */
export const BOOKS = Object.freeze({
  bta: [
    "def.class.dwarvenDelver",
    "def.class.dwarvenEarthforger",
    "def.class.dwarvenExcavator",
    "def.class.dwarvenFurnacewife",
    "def.class.dwarvenFury",
    "def.class.dwarvenMachinist",
    "def.class.dwarvenPugilist",
    "def.class.dwarvenRhetor",
    "def.class.dwarvenSporecaster",
    "def.class.dwarvenTombsealer",
  ],
  dtc: ["def.class.dwarvenTrader"],
  rr: [
    "def.class.assassin",
    "def.class.barbarian",
    "def.class.bard",
    "def.class.bladedancer",
    "def.class.class20",
    "def.class.class21",
    "def.class.crusader",
    "def.class.dwarvenCraftpriest",
    "def.class.dwarvenVaultguard",
    "def.class.elvenNightblade",
    "def.class.elvenSpellsword",
    "def.class.explorer",
    "def.class.fighter",
    "def.class.mage",
    "def.class.paladin",
    "def.class.priestess",
    "def.class.shaman",
    "def.class.thief",
    "def.class.venturer",
    "def.class.warlock",
    "def.class.witch",
  ],
});

/** The record of a template row whose gear did not read. */
const blankRow = () => ({ items: [], spells: [], gp: 0, sp: 0, enc: "", companions: [] });

/** A printed spell title with its first letter capitalised, as the binder lists one. */
const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

/**
 * The gear of each template row of one class from its spans.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`templateGear`)
 * @param {object} c.node the executed class entry
 * @param {string} [c.id] the class's cookbook id, which guards it and names it in a warning
 * @returns {Array<{items: object[], spells: object[], gp: number, sp: number, enc: string, companions: Array<{ref: string, creature: string}>}>|null}
 *   one record per executed template row; null where this class is not served or states no cell by position
 */
export function templateGear({ entry, node, id = "" }) {
  const map = entry?.templateGear;
  if (!BOOKS[entry?.book]?.includes(id) || !map?.rows) return null;
  const rows = node?.fields?.templates?.rows ?? [];
  return rows.map((row, i) => {
    const band = row?.cells?.band;
    const where = `template ${band?.min ?? i + 1}-${band?.max ?? band?.min ?? i + 1}`;
    const text = profCellText(row?.cells?.equipment);
    if (!map.rows[i] || gearCellProblems(map.rows[i], text).length) {
      console.warn(`${MODULE_ID} | ${id}: the equipment of ${where} did not read at the stated positions, left blank`);
      return blankRow();
    }
    const read = readGearCell(map.rows[i], text);
    const spells = [];
    const items = read.items.map((it) => {
      let offered = 0;
      for (const s of it.spells) {
        if (!s.offer) {
          spells.push({ uuid: "", name: capFirst(s.name) });
          continue;
        }
        offered += 1;
        spells.push({
          uuid: "",
          name: "",
          offer: true,
          choice: { from: "spellList", filter: "any", count: 1, refs: [], label: "", key: `${slug(it.name)}:spell:${offered}` },
        });
      }
      return {
        ref: it.ref,
        name: it.name,
        qty: it.qty,
        skinName: "",
        note: [it.carriedIn ? `carried in ${it.carriedIn.toLowerCase()}` : "", it.holds ? `holds ${it.holds}` : ""].filter(Boolean).join("; "),
        ...(it.cost > 0 ? { cost: it.cost } : {}),
      };
    });
    return { items, spells, gp: read.coin.gp, sp: read.coin.sp, enc: read.enc, companions: read.companions };
  });
}

/**
 * The node with every template row's Starting Equipment cell blanked, for the
 * binder to take instead of the node it was given. A shallow copy: the cached
 * node is never changed.
 * @param {object} node the executed class entry
 * @returns {object}
 */
export function withoutGearCells(node) {
  const rows = node?.fields?.templates?.rows;
  if (!Array.isArray(rows)) return node;
  return {
    ...node,
    fields: {
      ...node.fields,
      templates: { ...node.fields.templates, rows: rows.map((row) => ({ ...row, cells: { ...row.cells, equipment: "" } })) },
    },
  };
}

/**
 * Writes each template's gear from `templateGear` onto the built class. A
 * companion's creature joins the template's abilities: an ability of the same
 * reference with no selection takes the creature as its selection, any other is
 * appended.
 * @param {{system: {templates: object[]}}} built `bindClass`'s result
 * @param {Array<object>} rows from `templateGear`
 */
export function setTemplateGear(built, rows) {
  (built?.system?.templates ?? []).forEach((template, i) => {
    const { companions, ...gear } = rows[i] ?? blankRow();
    Object.assign(template, gear);
    for (const c of companions) {
      const owner = (template.abilities ?? []).find((a) => a.ref === c.ref);
      const selection = c.creature.toLowerCase();
      if (!owner) template.abilities = [...(template.abilities ?? []), { ref: c.ref, name: "", rank: 1, selection }];
      else if (!owner.selection) owner.selection = selection;
    }
  });
}
