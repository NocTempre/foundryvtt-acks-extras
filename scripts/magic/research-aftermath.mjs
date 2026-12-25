// @ts-check
/**
 * What a creature project, a designed item and an experiment come to in the world (RR pp. 391-397,
 * 408-420): the creature or item made, what the card says of a breakthrough or a mishap,
 * and the tables a mishap sends its researcher on to, thrown from the card.
 */
import { hdFormula, MONSTER_EXTRAS } from "../lib/actor-read.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { markIdentified } from "../lib/item-model.mjs";
import { libraryCopyOf } from "../lib/doc-copy.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { askThrow, editedThrow } from "../lib/throw-dialog.mjs";
import { optTable } from "../lib/tables.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { proficiencyRows } from "../lib/typed-modifiers.mjs";
import { docOf, escape, makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { workDesign } from "./item-design.mjs";
import { DESIGN_PREFIX, plainLabel } from "./item-design-view.mjs";
import { AFTERMATHS, effectsOf, rowOn } from "./research-experiment.mjs";

const RESEARCH_PREFIX = `${LANG_PREFIX}.research`;
const loc = makeLoc(RESEARCH_PREFIX);

/** The `data-action` of a card's button that throws on one of the tables. */
const AFTERMATH_ACTION = "researchAftermath";

/** The tables of each document the kinds of creature project and an experiment read. */
const TABLES = Object.freeze({ creations: ["projects"], experiments: ["ability", "advantages", "methods", "degrees", "results", "mishaps", "mutations", "signatures", "abilities"], itemDesign: ["effects", "implements", "rarities"] });

/**
 * @param {string} doc
 * @param {string} id
 * @returns {unknown[]}
 */
const rowsOf = (doc, id) => /** @type {{rows?: unknown[]} | null} */ (optTable(doc, id))?.rows ?? [];

/** The imported tables of creature projects and experiments, in the shapes `research-creature.mjs` and `research-experiment.mjs` read. */
export const readCreationTables = () => ({
  creations: rowsOf("creations", "projects"),
  experiments: Object.fromEntries(TABLES.experiments.map((id) => [id, rowsOf("experiments", id)])),
});

/**
 * The imported tables an item is designed by, in the shape `item-design.mjs` reads.
 * @returns {import("./item-design.mjs").DesignTables}
 */
export const readDesignTables = () => /** @type {import("./item-design.mjs").DesignTables} */ ({
  ...Object.fromEntries(TABLES.itemDesign.map((id) => [id, rowsOf("itemDesign", id)])),
  rules: rowsOf("itemDesign", "rules")[0] ?? {},
});

/** @typedef {{itemDesign: import("./item-design.mjs").ItemDesign | null, costs: {material: number | null}}} MadeOf An item project, as the item it makes reads it. */

/**
 * What a new item takes from its project: that its maker made it and knows it, its base cost, which the project states or the design works out,
 * and from the design its charges, its curse, and its effects, drawbacks and limits written out.
 * @param {unknown} project a cleaned item project
 */
export function madeItem(project) {
  const { itemDesign: design, costs } = /** @type {MadeOf} */ (project);
  const tables = readDesignTables();
  const cost = costs.material ?? (design ? workDesign(design, tables).cost : null);
  const charges = design?.charges ?? null;
  return {
    system: { ...(cost === null ? {} : { cost }), ...(design ? { description: designText(design, tables) } : {}), ...(charges === null ? {} : { charges: { value: charges, max: charges } }) },
    flags: { [MODULE_ID]: { markets: markIdentified({ magic: true, selfMade: true, ...(design?.cursed ? { cursed: true } : {}) }, "full") } },
  };
}

/**
 * A design's effects, drawbacks and limits as an item's description.
 * @param {import("./item-design.mjs").ItemDesign} design
 * @param {import("./item-design.mjs").DesignTables} tables
 */
function designText(design, tables) {
  const word = makeLoc(DESIGN_PREFIX);
  const typeOf = (/** @type {string} */ id) => plainLabel(tables.effects.find((row) => row.id === id));
  const listOf = (/** @type {{name: string, type: string}[]} */ rows) => rows.map((row) => `<li>${escape([row.name, typeOf(row.type)].filter((part) => part !== "").join(": "))}</li>`).join("");
  const parts = (/** @type {const} */ (["effects", "drawbacks"])).filter((key) => design[key].length > 0).map((key) => `<h4>${escape(word(key))}</h4><ul>${listOf(design[key])}</ul>`);
  if (design.limits) parts.push(`<p><strong>${escape(word("box.limits"))}</strong> ${escape(design.limits)}</p>`);
  return parts.join("");
}

/** The Experimenting ability, by the name its imported entry or a hand-made one answers to (RR p. 110). */
const EXPERIMENTING = Object.freeze({ token: "kw:experimenting", pattern: /^\s*experimenting\b/iu });

/**
 * Whether a researcher holds the Experimenting ability.
 * @param {string} uuid
 * @returns {boolean}
 */
export function giftedOf(uuid) {
  const actor = docOf(uuid);
  return actor !== null && proficiencyRows(actor, EXPERIMENTING) !== null;
}

/**
 * A throw on one of an experiment's tables.
 * @param {string} formula
 * @returns {Promise<{roll: unknown, total: number}>}
 */
export async function throwTable(formula) {
  const { roll, total } = await rollThrow({ formula, asked: null });
  return { roll, total };
}

/**
 * @typedef {{kind: string, subject: {uuid: string, name: string}, creature: import("./research-creature.mjs").Creature}} Making
 * @typedef {{uuid: string, name: string, tame: boolean}} Made `tame` where the page asks for no reaction roll
 */

/**
 * The creature a project made: a copy of the monster that is its subject, else a blank one
 * with the figures the project holds, opened for the Judge to finish.
 * @param {Making} project
 * @returns {Promise<Made>}
 */
export async function createdCreature({ kind, subject, creature }) {
  const source = /** @type {Actor.Stored | null} */ (subject.uuid ? await fromUuid(subject.uuid) : null);
  const name = subject.name || loc(`kind.${kind}`);
  const formula = hdFormula(creature.hd === null ? {} : { count: creature.hd });
  const blank = {
    name,
    type: ACTOR_TYPE.monster,
    ...(formula ? { system: { hp: { hd: formula } } } : {}),
    flags: { [MONSTER_EXTRAS.scope]: { [MONSTER_EXTRAS.key]: { hd: { count: creature.hd, asterisks: Math.max(0, creature.major ?? 0) } } } },
  };
  const data = source?.type === ACTOR_TYPE.monster ? { ...libraryCopyOf(source.toObject()), name } : blank;
  const actor = /** @type {Actor.Stored} */ (await Actor.create(/** @type {Actor.CreateData} */ (data)));
  const { sheet } = /** @type {{sheet?: {render: (options: object) => Promise<unknown>} | null}} */ (/** @type {unknown} */ (actor));
  if (game.user.isGM) await sheet?.render({ force: true });
  return { uuid: actor.uuid, name: actor.name, tame: creature.mindless || (kind === "necromancy" && !creature.unwilling) };
}

/**
 * What a made creature's card says of whose it is.
 * @param {unknown} made
 */
export function creatureLine(made) {
  const { name, tame } = /** @type {Made} */ (made);
  return tame ? loc("card.creature", { name }) : `${loc("card.creature", { name })} ${loc("card.creatureReaction")}`;
}

/**
 * The dice a research card carries: the project's own throw, where it made one, and an experiment's.
 * @param {unknown} rolled
 * @param {unknown} came
 * @returns {Roll[]}
 */
export function aftermathDice(rolled, came) {
  const aftermath = /** @type {import("./research-experiment.mjs").Aftermath | null} */ (came);
  const { roll } = /** @type {{roll?: unknown}} */ (rolled ?? {});
  return /** @type {Roll[]} */ ([...(roll ? [roll] : []), ...(aftermath?.dice ?? [])]);
}

/**
 * What an experiment came to, as the parts of the research card.
 * @param {unknown} came
 */
export function aftermathCard(came) {
  const aftermath = /** @type {import("./research-experiment.mjs").Aftermath | null} */ (came);
  if (!aftermath) return {};
  const names = aftermath.assistants.flatMap((uuid) => /** @type {{name?: string} | null} */ (docOf(uuid))?.name ?? []).join(", ");
  return {
    lines: [loc("card.aftermath", { name: aftermath.name, text: aftermath.text }), ...aftermath.abilities, ...(names ? [loc("card.assistants", { names, text: aftermath.assistant })] : [])],
    buttons: aftermath.followUps.map(followUpButton),
  };
}

/**
 * The button that throws on a table a mishap sends to, on the dice it names.
 * @param {import("./research-experiment.mjs").FollowUp} followUp
 */
const followUpButton = ({ table, dice, shared }) => {
  const name = loc(`aftermath.${table}`);
  return { action: AFTERMATH_ACTION, label: shared ? loc("aftermath.shared", { name }) : name, icon: "fa-solid fa-dice", rolls: true, data: { table, dice } };
};

/**
 * Throw on one of the tables and post what it says.
 * @param {{table?: string, dice?: string}} asked the table, and the dice the mishap names, "" for those that cover the table
 * @param {unknown} event a right click opens the board first
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 */
async function throwAftermath({ table, dice }, event, swap) {
  const id = AFTERMATHS.find((known) => known === table);
  if (!id) return;
  const title = loc(`aftermath.${id}`);
  const read = () => {
    const { rows, die: whole } = effectsOf(id, readCreationTables());
    return { rows, die: whole && dice && Roll.validate(dice) ? dice : whole };
  };
  const opening = read().die;
  const cite = loc(`aftermath.cite.${id}`);
  if (!opening) {
    await postInChatMode({ content: renderRollCard({ title, empty: loc("aftermath.unread", { cite }) }) });
    return;
  }
  const edit = await askThrow({ title, name: title, source: opening, tables: { keys: [`experiments.${id}`], swap }, event });
  if (edit === null) return;
  // Read after the board, which may have put another table in place.
  const { rows, die } = read();
  const { asked, changed } = editedThrow({ target: null }, edit);
  const thrown = await rollThrow({ formula: die, asked });
  const { total } = thrown;
  const content = renderRollCard({ title, sections: [{ rows: [{ name: title, detail: die, total, changed }] }], lines: [rowOn(rows, total)?.text ?? "", cite].filter(Boolean) });
  await postInChatMode({ content, rolls: aftermathDice(thrown, null) });
}

/** Wire the buttons of a mishap's card on every seat. Once, at `init`. */
export function registerAftermath() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    bindCardButtons(html, { [`button[data-action="${AFTERMATH_ACTION}"]`]: (/** @type {HTMLElement} */ node, /** @type {unknown} */ event) => withSwap((swap) => throwAftermath(node.dataset, event, swap)) }, { board: true, failed: "an experiment's table could not be thrown" });
  });
}
