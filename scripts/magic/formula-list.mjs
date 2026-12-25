// @ts-check
/**
 * The formulas a character has, as a list on their Magic tab: those their
 * research recorded and those found or bought, which a drop adds (RR 393). A
 * spell kept in the spell book is its own formula and stands among the spells.
 */
import { bindSockets, socketListView } from "../lib/document-socket.mjs";
import { cookbookId } from "../lib/library.mjs";
import { sourceOf, spellMark } from "../lib/magic-sources.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { foldName } from "../lib/spell-sources.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { recordedFormulas, writeFormulas } from "./research-formulas.mjs";
import { withFormula } from "./research-project.mjs";

const FORMULA_PREFIX = `${LANG_PREFIX}.formulas`;
const loc = makeLoc(FORMULA_PREFIX);

/** The key of the list's bucket. */
const KEY = "formulas";

const GLYPHS = Object.freeze(/** @type {Record<string, string>} */ ({ spell: "fa-scroll", item: "fa-gem", design: "fa-compass-drafting" }));

/** @typedef {{uuid: string, name: string, documentName: string, type?: string}} Dropped */

/** @typedef {{system?: {lvl?: number | string, class?: string}, flags?: Record<string, {spell?: {type?: string}} | undefined>}} SpellRead */

/**
 * The spell a formula is of, as far as its document can be read without opening a compendium.
 * @type {(row: import("./research-formulas.mjs").Formula) => SpellRead | null}
 */
const spellOf = (row) => (row.kind === "spell" && row.uuid ? /** @type {SpellRead | null} */ (fromUuidSync(row.uuid)) : null);

/** @type {(row: import("./research-formulas.mjs").Formula) => number} */
const levelOf = (row) => Number(spellOf(row)?.system?.lvl) || 0;

/**
 * The formulas held, spells first by level and all by name.
 * @type {(actor: Actor.Implementation) => import("./research-formulas.mjs").Formula[]}
 */
const heldBy = (actor) =>
  [...recordedFormulas(actor.uuid)].sort((a, b) => Number(b.kind === "spell") - Number(a.kind === "spell") || levelOf(a) - levelOf(b) || (a.name || a.key).localeCompare(b.name || b.key));

/**
 * The type and level a spell's formula wears, or null.
 * @param {import("./research-formulas.mjs").Formula} row
 */
function markOf(row) {
  const spell = spellOf(row);
  if (!spell) return null;
  const level = levelOf(row);
  return { ...spellMark(spell.flags?.[MODULE_ID]?.spell, sourceOf({ label: spell.system?.class ?? "" })), level, levelTip: `${game.i18n.localize("ACKS.spells.Level")} ${level}` };
}

/**
 * The kind of formula a dropped document names: a spell's, an item's, or a construct's design.
 * @param {Dropped} doc
 * @returns {string} "" for a document no formula is of
 */
export function formulaKindOf({ documentName, type = "" }) {
  if (documentName === "Actor") return type === ACTOR_TYPE.monster ? "design" : "";
  if (documentName !== "Item" || type === ITEM_TYPE.ability || type === ITEM_TYPE.language || type === ITEM_TYPE.money) return "";
  return type === ITEM_TYPE.spell ? "spell" : "item";
}

/**
 * The list as `templates/lib/bucket.hbs` draws it.
 * @param {unknown} holder
 */
export function formulaList(holder) {
  const actor = /** @type {Actor.Implementation} */ (holder);
  return socketListView({
    key: KEY, legend: loc("legend"), icon: "fa-scroll", hint: loc("drop"), editable: actor.isOwner,
    rows: heldBy(actor).map((row) => ({ uuid: row.uuid || row.key, name: row.name || row.key, caption: loc(`kind.${row.kind}`), glyph: GLYPHS[row.kind] ?? "", mark: markOf(row) })),
  });
}

/**
 * Wire the list a sheet draws.
 * @param {unknown} sheet
 */
export function bindFormulaList(sheet) {
  const { element, actor } = /** @type {{element: HTMLElement, actor: Actor.Implementation}} */ (sheet);
  bindSockets(element, {
    [KEY]: {
      takes: (doc) => formulaKindOf(doc) !== "",
      refusal: loc("refused"),
      write: (uuid, doc) => {
        const dropped = /** @type {Dropped} */ (doc);
        return writeFormulas(actor, withFormula(heldBy(actor), { kind: formulaKindOf(dropped), uuid, name: dropped.name, key: foldName(dropped.name), cookbookId: cookbookId(/** @type {never} */ (dropped)) }));
      },
      remove: (at) => writeFormulas(actor, heldBy(actor).toSpliced(at, 1)),
    },
  }, { editable: actor.isOwner });
}
