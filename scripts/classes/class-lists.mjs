// @ts-check
/**
 * What a class holds by reference, as inventories (`ref-sockets.mjs`): its
 * proficiencies, powers, skills, awards, spell lists and languages, and the
 * powers and thief skills its builder pays for.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { BUYABLE, extrasOf, powerRow } from "./power-pick.mjs";
import { skillLevel } from "./builder-powers.mjs";
import { abilityChoices, awardChoices, languageList, spellChoices } from "./ref-sockets.mjs";
import { foldKey, listedLevel } from "../magic/spell-logic.mjs";
import { levelUnder } from "../magic/spell-names.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {import("./ref-sockets.mjs").RefList} RefList */
/** @typedef {{value: string, label: unknown, selected: boolean}[]} Options */
/** @typedef {{atLevel: number, kind: string, ref: string, needs: string, adds?: boolean, list?: string, spellLevel?: number | null, name: string, note: string, derived?: boolean, choice?: {from?: string, refs?: string[]} | null}} Award */
/** @typedef {{key: string, label: string, spellList?: string[], spellLevels?: {ref: string, level: number}[]}} Tradition */
/** @typedef {{ref: string, name: string, cost: number | null, atLevel: number, note: string}} BuilderPower */
/**
 * What the lists read of a class.
 * @typedef {object} ClassSystem
 * @property {{classProfs?: string[], powers?: string[], skills?: {ref: string, ladderKey: string}[]}} [inventory]
 * @property {string[]} [unresolvedProfs]
 * @property {{name: string, ref: string}[]} [racialTraits]
 * @property {Award[]} [awards]
 * @property {Tradition[]} [casting]
 * @property {{granted?: string[]}} [languages]
 * @property {{powers?: BuilderPower[], thievery?: {skills?: string[]}}} [builder]
 */

/** @typedef {{ladders: (current: string) => Options, needs: (award: Award) => Options, lists: (current: string) => Options, rowOf: (ref: string) => unknown}} ListSources  What a skill's ladder, an award's condition and an awarded spell's list are picked from, and a reference's index row. */

/** The fields a row draws beside its name, a section of the one partial. */
export const ROW_FIELDS = `modules/${MODULE_ID}/templates/classes/class-row-fields.hbs`;

const loc = /** @type {(key: string, data?: Record<string, string>) => string} */ (makeLoc(LANG_PREFIX));

/**
 * The fields of one row, as `ROW_FIELDS` draws them.
 * @param {string} kind the section of the partial
 * @param {object} data
 */
export const rowFields = (kind, data) => ({ partial: ROW_FIELDS, [kind]: true, ...data });

/**
 * The level a spell holds of its own on the lists `keys` name, off its index row; null where the row states none.
 * @param {unknown} row
 * @param {string[]} keys
 * @returns {number | null}
 */
export function ownLevel(row, keys) {
  const { flags = {}, system = {} } = /** @type {{flags?: Record<string, {spell?: object} | undefined>, system?: {lvl?: string | number}}} */ (row ?? {});
  return levelUnder(flags[MODULE_ID]?.spell, system.lvl, new Set(keys.map(foldKey).filter(Boolean)));
}

/**
 * A spell's row by its level on the list, else its own, which stands in the blank box.
 * @param {string} kind the section of `ROW_FIELDS`
 * @param {{ref: string, at: number, level: number | null, own: number | null}} spell
 * @param {object} [data]
 */
export const spellRow = (kind, { ref, at, level, own }, data = {}) =>
  ({ ref, at, rank: level ?? own ?? Infinity, extra: rowFields(kind, { index: at, ref, level, own: own ?? "", ...data }) });

/**
 * A list of bare references.
 * @param {string[] | undefined} refs
 */
const bare = (refs) => (refs ?? []).map((ref, at) => ({ ref, at }));

/**
 * The name a row keeps beside its reference: none beside a library id, which answers with the document's own.
 * @param {string} ref
 * @param {string} name
 */
const keptName = (ref, name) => (ref && !ref.startsWith("uuid:") ? "" : name);

/**
 * A racial trait as the class stores it.
 * @param {string} ref
 * @param {{name?: string}} doc
 */
const traitRow = (ref, { name = "" }) => ({ name: keptName(ref, name), ref, html: "" });

/**
 * The class's own proficiencies, powers and skills. A printed name the import matched to nothing stands in the
 * proficiency list as a row to drop the right ability on.
 * @param {ClassSystem} sys
 * @param {(current: string) => Options} ladders
 * @returns {RefList[]}
 */
function inventoryLists({ inventory = {}, unresolvedProfs = [], racialTraits = [] }, ladders) {
  const ability = ITEM_TYPE.ability;
  return [
    {
      key: "classProfs", path: "inventory.classProfs", legend: loc("sheet.inventory.classProfs"), icon: "fa-list-check", type: ability, what: "abilityDoc", sorted: true,
      rows: [...bare(inventory.classProfs), ...unresolvedProfs.map((name, at) => ({ ref: "", name, at, path: "unresolvedProfs" }))],
      choices: abilityChoices(["proficiency"]),
      named: (row) => ({ path: "unresolvedProfs", row }),
    },
    { key: "powers", path: "inventory.powers", legend: loc("sheet.inventory.powers"), icon: "fa-bolt", type: ability, what: "abilityDoc", sorted: true, rows: bare(inventory.powers), choices: abilityChoices(["classPower", "drawback"]) },
    {
      key: "racialTraits", path: "racialTraits", legend: loc("race.traits"), icon: "fa-dna", type: ability, what: "abilityDoc",
      rows: racialTraits.map(({ name, ref }, at) => ({ name, ref, at })),
      fresh: traitRow, filled: (ref, { name = "" }) => ({ ref, name: keptName(ref, name) }), choices: abilityChoices(["classPower", "drawback"]),
      named: (name) => ({ path: "racialTraits", row: traitRow("", { name }) }),
    },
    {
      key: "skills", path: "inventory.skills", legend: loc("sheet.inventory.skills"), icon: "fa-user-ninja", type: ability, what: "abilityDoc",
      rows: (inventory.skills ?? []).map(({ ref, ladderKey }, at) => ({ ref, at, extra: rowFields("skill", { index: at, ladders: ladders(ladderKey) }) })),
      fresh: (ref) => ({ ref, ladderKey: "" }),
      choices: abilityChoices(),
    },
  ];
}

/**
 * The award ladder: what every character of the class gets, and beside it the abilities each offer lists by hand.
 * A spell on the ladder says which of the class's lists it is held under, and its level there.
 * @param {ClassSystem} sys
 * @param {ListSources} sources
 * @returns {RefList[]}
 */
function awardLists({ awards = [] }, { needs, lists, rowOf }) {
  const rows = awards.map((award, at) => ({ award, at }));
  const last = awards.at(-1)?.atLevel ?? 1;
  /** @type {(award: Award) => object} */
  const spellOf = ({ ref, list = "", spellLevel }) => {
    const row = rowOf(ref);
    if (/** @type {{type?: string}|null} */ (row)?.type !== ITEM_TYPE.spell) return {};
    return { spell: { lists: lists(list), level: spellLevel, own: ownLevel(row, [list]) } };
  };
  const awardRow = (/** @type {string} */ ref, /** @type {string} */ name) => ({ kind: "fixed", ref, name: keptName(ref, name), atLevel: last });
  const derived = { text: loc("sheet.awardRow.derived"), tip: loc("sheet.awardRow.derivedTip"), tone: "gold" };
  return [
    {
      key: "awards", path: "awards", legend: loc("sheet.awards"), icon: "fa-award", type: [ITEM_TYPE.ability, ITEM_TYPE.spell], what: "awardDoc", confirm: "award", repeats: true,
      rows: rows.filter(({ award }) => award.kind !== "choice").map(({ award, at }) => ({
        ref: award.ref, name: award.name, at,
        extra: rowFields("award", { index: at, atLevel: award.atLevel, note: award.note, adds: award.adds, needs: needs(award), ...spellOf(award) }),
        chips: award.derived ? [derived] : [],
      })),
      fresh: (ref, { name = "" }) => awardRow(ref, name),
      filled: (ref, { name = "" }) => ({ ref, name: keptName(ref, name) }),
      choices: awardChoices,
      named: (name) => ({ path: "awards", row: awardRow("", name) }),
    },
    ...rows.filter(({ award }) => award.kind === "choice" && award.choice?.from === "custom").map(({ award, at }) => ({
      key: `offer-${at}`, path: `awards.${at}.choice.refs`, legend: loc("sheet.awardRow.listed"), icon: "fa-list-ul", type: ITEM_TYPE.ability, what: "abilityDoc",
      rows: bare(award.choice?.refs), choices: abilityChoices(),
    })),
  ];
}

/**
 * Each tradition's spell list, a spell beside the level the class lists it at.
 * @param {ClassSystem} sys
 * @param {(ref: string) => unknown} rowOf
 * @returns {RefList[]}
 */
const spellLists = ({ casting = [] }, rowOf) => casting.map((tradition, index) => {
  const { label, key, spellList = [] } = tradition;
  return {
    key: `spells-${index}`, path: `casting.${index}.spellList`, legend: `${label || key} · ${loc("sheet.casting.spellList", { count: String(spellList.length) })}`,
    icon: "fa-book", type: ITEM_TYPE.spell, what: "templateSpell", sorted: true,
    rows: spellList.map((ref, at) => spellRow("listed", { ref, at, level: listedLevel(tradition, ref), own: ownLevel(rowOf(ref), [key, label]) }, { tradition: index })),
    removed: (system, ref) => {
      const own = /** @type {Tradition[]} */ (system["casting"])[index];
      if (own) own.spellLevels = (own.spellLevels ?? []).filter((row) => row.ref !== ref);
    },
    choices: spellChoices,
  };
});

/**
 * What the builder pays for: custom powers, each with its cost, and thief skills, each with the level it opens at.
 * @param {ClassSystem} sys
 * @returns {RefList[]}
 */
function builderLists({ builder = {} }) {
  return [
    {
      key: "builderPowers", path: "builder.powers", legend: loc("builder.powers"), icon: "fa-bolt", type: ITEM_TYPE.ability, what: "abilityDoc",
      rows: (builder.powers ?? []).map(({ ref, name, ...own }, at) => ({ ref, name, at, extra: rowFields("bought", { index: at, ...own }) })),
      repeats: true,
      fresh: powerRow,
      filled: (ref, { name = "" }) => ({ ref, name }),
      choices: abilityChoices(BUYABLE, (row) => loc("builder.pick.cost", { cost: String(extrasOf(row).powerValue ?? 1) })),
    },
    {
      key: "builderSkills", path: "builder.thievery.skills", legend: loc("builder.thieverySkills"), icon: "fa-user-ninja", type: ITEM_TYPE.ability, what: "abilityDoc",
      rows: (builder.thievery?.skills ?? []).map((ref, at) => ({ ref, at, extra: rowFields("opened", { ref, atLevel: skillLevel(/** @type {import("./builder-powers.mjs").Builder} */ (/** @type {unknown} */ (builder)), ref) }) })),
      choices: abilityChoices(["skill", "classPower"]),
    },
  ];
}

/**
 * Every list of a class.
 * @param {ClassSystem} sys
 * @param {ListSources} sources
 * @returns {Promise<RefList[]>}
 */
export async function classLists(sys, sources) {
  return [...inventoryLists(sys, sources.ladders), ...awardLists(sys, sources), ...spellLists(sys, sources.rowOf), ...builderLists(sys), await languageList(sys.languages?.granted ?? [])];
}
