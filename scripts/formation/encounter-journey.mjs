// @ts-check
/**
 * A journey's encounter read through the table in use: the book's own chain
 * (`runEncounter`), the table of a zone or a scene in place of its creature
 * step, or a table that carries the whole procedure and stands for the chain.
 */
import { faultText, stepRows, walkChoice } from "../lib/table-rows.mjs";
import { rowText } from "../lib/table-walk.mjs";
import { loadVariantCreatures } from "../lib/template-variants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { linkCreatureNames } from "./creature-link.mjs";
import { carriesOutcomes, chainOf } from "./encounter-tree.mjs";
import { askEncounter } from "./encounter-board.mjs";
import { encounterFacts, encounterUse, postNoRoll } from "./encounter-use.mjs";
import { encounterColumnFor, runEncounter } from "./encounters.mjs";

/** @typedef {import("../lib/table-walk.mjs").Facts} Facts */
/** @typedef {Awaited<ReturnType<typeof walkChoice>>} ChoiceWalk */
/** @typedef {import("./encounter-use.mjs").Layer} Layer */
/** @typedef {{name: string, tableId?: string | null}} Party */

const loc = makeLoc("ACKS-FORMATION");

/**
 * A walked table as the card shows it: `{table, total, rows, results, steps, fault}`, `results` as drawn, each
 * row `{text, link}` (a link where the row is a document or names a creature,
 * `linkCreatureNames`) and each step how one table's row was picked, or
 * `{missing: true, zone}` naming who holds a table that no longer resolves. A
 * walk that stopped has no rows and says why.
 * @param {ChoiceWalk} walk
 * @param {{facts: Facts, name: string}} use
 */
function tableView({ table, steps, leaves, fault }, { facts, name }) {
  if (!table) return { missing: true, zone: name };
  const rows = leaves.map((r) => {
    const text = rowText(r) || loc("travel.enc.zoneRowBlank");
    const plain = linkCreatureNames(text);
    // A row that names a creature the world or library holds links it inside the printed sentence.
    return { text, link: r.documentUuid ? `@UUID[${r.documentUuid}]{${text}}` : plain };
  });
  const shown = fault || steps.length > 1 || steps[0]?.by !== "throw" ? stepRows(steps, facts) : [];
  return { table: table.name, total: shown.length > 0 ? null : steps.at(-1)?.total ?? null, rows, results: leaves, steps: shown, fault: fault ? faultText(fault) : null };
}

/** The facts of a journey's country, which a table's rows may go by. */
function factsOf(/** @type {Layer[]} */ layers, /** @type {{terrain: string, territory: string, road: boolean, night?: boolean}} */ { terrain, territory, road, night = false }) {
  const level = layers.map(({ fields }) => Number(fields["dungeonLevel"])).find((n) => n > 0);
  const column = /** @type {string} */ (encounterColumnFor(/** @type {object} */ ({ territory, road, night })));
  return encounterFacts({ terrain, territory, column, dungeonLevel: level ?? 0 });
}

/** A fact as the board left it: the place's own value where it is thrown for or not known. */
const stated = (/** @type {import("../lib/table-walk.mjs").Fact | undefined} */ fact, /** @type {string} */ own) => (fact && !fact.thrown && fact.value ? fact.value : own);

/**
 * Ask the Judge what one journey throw reads.
 * @param {Party} formation
 * @param {Layer[]} layers
 * @param {{terrain: string, territory: string, road: boolean}} country
 * @param {import("./encounter-use.mjs").Holder | null | undefined} scene
 */
export const askJourney = (formation, layers, country, scene) =>
  askEncounter({ use: encounterUse(formation, layers, { places: false }), facts: factsOf(layers, country), layers, scene });

/**
 * Throw a journey's encounter, or answer null where the zone or the scene is marked "No roll", which a `manual` throw is told.
 * @param {Party} formation
 * @param {{layers: Layer[], manual: boolean, over: import("./encounter-board.mjs").EncounterOverride | null}} use `over` is the board's answer for this one throw
 * @param {{terrain: string, territory: string, road: boolean, night: boolean, restingOrKnownRoute: boolean, target: number, die: string | null, rng: () => number}} here
 *   `target` is the zone's own, 0 for none: it is always thrown for, and only then is a table read
 * @returns {Promise<{chain: Record<string, unknown>, zoneDraw: ReturnType<typeof tableView> | null, terrain: string} | null>}
 */
export async function throwJourney(formation, { layers, manual, over }, { target, die, ...here }) {
  const use = encounterUse(formation, layers, { places: false });
  const choice = over?.choice ?? use.choice;
  if (choice.noRoll) {
    if (manual) await postNoRoll(formation, use);
    return null;
  }
  const facts = over?.facts ?? factsOf(layers, here);
  const terrain = stated(facts["terrain"], here.terrain);
  const place = { ...here, terrain, territory: stated(facts["territory"], here.territory) };
  const whole = choice.uuid ? await carriesOutcomes(choice, facts) : false;
  const thrown = whole && !target ? null : /** @type {Record<string, unknown>} */ (runEncounter(/** @type {object} */ ({ ...place, zone: { target, table: Boolean(choice.uuid), die } })));
  if (thrown && !(choice.uuid && thrown["zoneDraw"])) return { chain: thrown, zoneDraw: null, terrain };
  const walk = await walkChoice(choice, facts);
  await loadVariantCreatures();
  const shown = tableView(walk, { facts, name: use.name || loc("encounterUse.theParty") });
  if (thrown && !whole) return { chain: thrown, zoneDraw: shown, terrain };
  const read = chainOf(walk, place);
  // The zone's own throw is the one that met something: it leads the card, and the table's come after.
  return { chain: thrown ? { ...read, zone: thrown["zone"] } : read, zoneDraw: walk.fault ? shown : null, terrain };
}
