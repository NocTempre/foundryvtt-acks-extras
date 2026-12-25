// @ts-check
/* global foundry */
/**
 * ChoiceSpec — the family's one "choose N from …" primitive.
 *
 * Every pick a rule offers reduces to the same shape: a source list, a count,
 * and constraints. The class award ladder ("select one class proficiency at
 * 3rd level"), a starting-template bundle's "one spell of the character's
 * choice", and a power that grants pick-N all configure THIS shape rather than
 * growing their own chooser.
 *
 * The spec models the OFFER only. Resolving what is actually offered (walking
 * world documents) and recording what was picked belong to the consumer — the
 * spec is pure data so extractions can materialize it and Node tests can build it.
 */
import { str, int, bool, refList, choice } from "./fields.mjs";
import { worded } from "./words.mjs";

/** @typedef {string | null | undefined} Ref an option's ref; a list row left empty on a sheet is blank */

/** @typedef {{from?: string, filter?: string, list?: string, refs?: Ref[] | null}} ChoiceSpecData a ChoiceSpec's plain data */

/** @typedef {{inventory?: {classProfs?: Ref[], powers?: Ref[]}, generalRefs?: Ref[], classRefs?: Ref[], spellRefs?: Ref[]}} ChoiceContext the consumer's already-gathered lists */

/**
 * Where a chooser draws its options from.
 *
 * `classInventory` — the owning class document's ability inventory (the class
 *   proficiency list plus its powers); `filter` narrows within it.
 * `generalList` — every world ability on the general proficiency list.
 * `anyClass` — every world class proficiency, whichever class lists it, and the
 *   refs carried on the spec beside them.
 * `spellList` — the owning class's spell list (a casting tradition's refs).
 * `custom` — exactly the refs carried on the spec itself.
 */
export const CHOICE_SOURCES = worded("ACKS-LIB.enum.choiceSource.", {
  classInventory: {},
  generalList: {},
  anyClass: {},
  spellList: {},
  custom: {},
});

/** How `filter` narrows a classInventory source. */
export const CHOICE_FILTERS = worded("ACKS-LIB.enum.choiceFilter.", {
  any: {},
  proficiencies: {},
  powers: {},
});

/**
 * The embedded chooser schema. `count` is how many picks the offer grants;
 * `refs` feeds the `custom` and `anyClass` sources; `label` is what the picker dialog
 * calls the offer when the rule names it ("Expert Traveling choice").
 *
 * `list` narrows a `spellList` offer to one of the class's spell lists, by its
 * key; blank offers every list whose caster chooses the repertoire.
 *
 * `repeats` marks an offer whose pick may be taken again: each answer grants one
 * more copy, whatever the character holds.
 *
 * `key` is a stable identity for the offer, written by whatever authored it —
 * the importer stamps one built from the page it read. It is what lets a
 * consumer tell "this same pick again" from "a different pick" where position
 * cannot: materializing a template rewrites its arrays, so an index moves while
 * the printed offer does not. A blank key is normal for a hand-authored offer,
 * and consumers fall back to folding the offer's own contents.
 */
export function choiceSpecField() {
  return new (foundry.data.fields.SchemaField)({
    from: choice(CHOICE_SOURCES, { initial: "classInventory" }),
    filter: choice(CHOICE_FILTERS, { initial: "any" }),
    list: str(),
    count: int(1, { min: 1 }),
    repeats: bool(),
    refs: refList(),
    label: str(),
    note: str(),
    key: str(),
  });
}

/**
 * Pure option resolution: the refs this spec offers, given the consumer's
 * already-gathered context lists. Foundry-free — the consumer supplies
 * `{ inventory: {classProfs, powers}, generalRefs, classRefs, spellRefs }` and gets back
 * a de-duplicated ref list; an unknown source resolves to []. A blank or null
 * ref (a list row left empty on a sheet) is never an offer.
 *
 * @param {ChoiceSpecData | null | undefined} spec - a ChoiceSpec's plain data
 * @param {ChoiceContext} [ctx]
 * @returns {string[]} refs offered
 */
export function choiceOptions(spec, ctx = {}) {
  if (!spec) return [];
  /** @type {Ref[]} */
  let refs;
  switch (spec.from) {
    case "classInventory":
      refs = inventoryRefs(spec.filter, ctx.inventory ?? {});
      break;
    case "generalList":
      refs = ctx.generalRefs ?? [];
      break;
    case "anyClass":
      refs = [...(ctx.classRefs ?? []), ...(spec.refs ?? [])];
      break;
    case "spellList":
      refs = ctx.spellRefs ?? [];
      break;
    case "custom":
      refs = spec.refs ?? [];
      break;
    default:
      refs = [];
  }
  return [...new Set(refs.filter(isRef))];
}

/**
 * The refs of a class inventory a `filter` narrows to: its proficiencies, its powers, or both.
 * @param {string | undefined} filter
 * @param {{classProfs?: Ref[], powers?: Ref[]}} inventory
 * @returns {Ref[]}
 */
function inventoryRefs(filter, inventory) {
  const profs = inventory.classProfs ?? [];
  const powers = inventory.powers ?? [];
  if (filter === "proficiencies") return profs;
  if (filter === "powers") return powers;
  return [...profs, ...powers];
}

/**
 * Whether a list entry names an option; a blank or null one does not.
 * @param {Ref} ref
 * @returns {ref is string}
 */
const isRef = (ref) => Boolean(ref);
