// @ts-check
/* global game */
/**
 * Which table a party's next encounter is read from, and the facts of the place
 * its rows may be picked by: the smallest zone that names one or is marked "No
 * roll", then the scene, then the party's own; with none of them the book's
 * tables for the place stand. A zone or a scene whose table is empty says
 * nothing. The table is never written to: what is kept is kept on the holder.
 */
import { FLAG_BATTLEMAP } from "../battlemap/constants.mjs";
import { cityIsQuiet } from "../battlemap/scene-encounters.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges, showDrawnToJudges } from "../lib/roll-audience.mjs";
import { rowOf } from "../lib/table-codecs.mjs";
import { faultText, stepRows, walkChoice } from "../lib/table-rows.mjs";
import { isJudge } from "../lib/throw-dialog.mjs";
import { loadVariantCreatures } from "../lib/template-variants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { encounterTableDue } from "../location/fire/store.mjs";
import { TERRAIN } from "../vehicles/vehicle-speed.mjs";
import { MODULE_ID } from "./constants.mjs";
import { TERRITORY_KEYS } from "./country-keys.mjs";
import { linkCreatureNames } from "./creature-link.mjs";
import { announceShift, shiftSources } from "./encounter-scaling.mjs";
import { encounterTableUuid } from "./encounter-table.mjs";
import { ENCOUNTER_TERRAINS } from "./encounter-terrains.mjs";
import { ENCOUNTER_COLUMNS } from "./encounter-keys.mjs";
import { zoneAnswers } from "./zone-layers.mjs";

/** @typedef {import("../lib/table-rows.mjs").TableChoice} TableChoice */
/** @typedef {import("../lib/table-walk.mjs").Facts} Facts */
/** @typedef {{update: (data: object) => Promise<unknown>, name: string}} Holder */
/** @typedef {{area?: number, fields: Record<string, unknown>, region: {name: string}, behavior: Holder | null, scene?: Holder}} Layer */
/** @typedef {{choice: TableChoice, from: "zone" | "scene" | "party" | "book" | "district", name: string}} EncounterUse `name` is the zone's or the scene's */

const LANG_PREFIX = "ACKS-FORMATION.encounterUse";
const loc = makeLoc(LANG_PREFIX);
const say = makeLoc("ACKS-FORMATION");

/** The deepest level a zone or a scene may state. */
const DEEPEST = 20;

/**
 * The facts of a place a table's rows may be picked by; "" stands for one that is not known there.
 * @param {{dungeonLevel?: number, terrain?: string, territory?: string, column?: string}} [here]
 * @returns {Facts}
 */
export function encounterFacts({ dungeonLevel = 0, terrain = "", territory = "", column = "" } = {}) {
  const named = (/** @type {readonly string[]} */ keys, /** @type {string} */ root) => keys.map((key) => ({ key, label: say(`${root}.${key}`) }));
  return {
    dungeonLevel: {
      label: loc("fact.dungeonLevel"),
      when: loc("when.dungeonLevel"),
      value: dungeonLevel > 0 ? String(dungeonLevel) : "",
      values: Array.from({ length: DEEPEST }, (_, i) => ({ key: String(i + 1), label: String(i + 1) })),
    },
    territory: { label: loc("fact.territory"), when: loc("when.territory"), value: territory, values: named(TERRITORY_KEYS, "travel.territory") },
    column: { label: loc("fact.column"), when: loc("when.column"), value: column, values: named(ENCOUNTER_COLUMNS, "travel.enc.column") },
    terrain: {
      label: loc("fact.terrain"),
      when: loc("when.terrain"),
      value: terrain,
      values: Object.entries(ENCOUNTER_TERRAINS).map(([key, { label, ground, monsters, civilized }]) => ({ key, label: game.i18n.localize(label), match: [monsters, civilized], family: game.i18n.localize(ground ? TERRAIN[/** @type {keyof typeof TERRAIN} */ (ground)].label : ENCOUNTER_TERRAINS.riverLand.label) })),
    },
  };
}

/**
 * The table the next encounter is read from.
 * @param {{tableId?: string | null}} formation
 * @param {Layer[]} layers the zones the party stands in, and the scene
 * @param {{places?: boolean}} [o] `places` false leaves out the places zones name, as a journey does
 * @returns {EncounterUse & {place: string}}
 */
export function encounterUse(formation, layers, { places = true } = {}) {
  const answer = /** @type {{layer: Layer, tableUuid: string, placeUuid: string, noRoll: boolean, rows: string} | null} */ (zoneAnswers(layers, { places }));
  if (answer) {
    const { layer, tableUuid, noRoll, rows, placeUuid } = answer;
    return { choice: { uuid: encounterTableDue(tableUuid), noRoll, rows }, from: layer.scene ? "scene" : "zone", name: layer.region.name, place: placeUuid };
  }
  const uuid = encounterTableDue(encounterTableUuid(formation.tableId));
  return { choice: { uuid, noRoll: false, rows: "" }, from: uuid ? "party" : "book", name: "", place: "" };
}

/** Where the table in use comes from, in words. */
export const sourceText = (/** @type {EncounterUse} */ { from, name }) => loc(`from.${from}`, { name });

/** Whether a zone is a lair and states nothing of the encounters rolled in it. */
const onlyLair = (/** @type {Layer} */ { fields, behavior }) => behavior !== null && Boolean(/** @type {{system?: {lair?: string}}} */ (/** @type {unknown} */ (behavior)).system?.lair) && !Object.values(fields).some(Boolean);

/**
 * Where a changed table is kept: the smallest zone the party stands in that is more than a lair, else its scene; null where it stands on neither.
 * @param {Layer[]} layers
 * @param {Holder | null | undefined} scene
 * @returns {{name: string, write: (choice: TableChoice) => Promise<unknown>} | null}
 */
export function holderHere(layers, scene) {
  const [zone] = layers.filter((layer) => layer.behavior && !onlyLair(layer)).toSorted((a, b) => Number(a.area) - Number(b.area));
  const { behavior } = zone ?? {};
  if (zone && behavior) return { name: loc("holder.zone", { name: zone.region.name }), write: ({ uuid, noRoll, rows }) => behavior.update({ system: { tableUuid: uuid || null, noRoll, tableRows: rows } }) };
  if (!scene) return null;
  return { name: loc("holder.scene", { name: scene.name }), write: ({ uuid, noRoll, rows }) => scene.update({ [`flags.${MODULE_ID}.${FLAG_BATTLEMAP}.encounters`]: { tableUuid: uuid, noRoll, tableRows: rows } }) };
}

/**
 * Keep a changed table on its holder in one write, so it is kept whole or not at all.
 * @param {ReturnType<typeof holderHere>} holder
 * @param {TableChoice} choice
 * @returns {Promise<boolean>} false, with the reason told, where nothing was kept
 */
export async function keepChoice(holder, choice) {
  if (!holder || !isJudge(game.user)) {
    notifyFault("warn", loc(holder ? "judgeOnly" : "nowhere"));
    return false;
  }
  try {
    await holder.write(choice);
    return true;
  } catch (error) {
    console.error(`${MODULE_ID} | the encounter table could not be kept`, error);
    notifyFault("error", loc("notKept", { holder: holder.name }));
    return false;
  }
}

/**
 * Who marked a city's ground "No roll", in words, "" where nobody did: the zone
 * that answers, else the map itself where neither a zone nor the district names a list.
 * @param {{answer: {noRoll: boolean, layer: Layer} | null, district?: {tableUuid?: string | null} | null, scene: Holder | null}} here
 */
export function cityQuietBy({ answer, district = null, scene }) {
  if (answer?.noRoll) return `${loc("noRoll")} ${loc("setBy.zone", { name: answer.layer.region.name })}`;
  const map = scene && !answer && !district?.tableUuid && cityIsQuiet(/** @type {import("../battlemap/scene-encounters.mjs").FlagHolder} */ (scene));
  return map ? `${loc("noRoll")} ${loc("setBy.scene", { name: scene.name })}` : "";
}

/** Tell the Judges that nothing is rolled here, and who says so: only a zone or a map ever does. */
export const postNoRoll = (/** @type {{name: string}} */ formation, /** @type {{from: EncounterUse["from"], name: string}} */ use) => postToJudges({
  speaker: { alias: formation.name },
  content: renderRollCard({
    title: loc("title"),
    sections: [{ rows: [{ name: formation.name, detail: loc(use.from === "zone" ? "setBy.zone" : "setBy.scene", { name: use.name }), total: "—", outcome: loc("noRoll"), emphasis: "neutral" }] }],
  }),
});

/** Tell the Judges that something is met and no table is held for the level it is met on. */
export const postNoLevel = (/** @type {{name: string}} */ formation, /** @type {number} */ level) => postToJudges({
  speaker: { alias: formation.name },
  content: renderRollCard({ title: loc("tableTitle"), lines: [loc("noLevel", { level })], bare: true }),
});

/** A text row naming a creature the world or library holds, with the link in its sentence. */
const linked = (/** @type {TableResult[]} */ results) => results.map((r) => {
  const text = r.type === "text" ? linkCreatureNames(r.description) : null;
  return text ? r.clone({ description: text }) : r;
});

/** The monster level a walk threw on its way, 0 where it threw none. */
const levelOf = (/** @type {import("../lib/table-walk.mjs").Step[]} */ steps) =>
  steps.flatMap(({ rows }) => rows.map((row) => Number(rowOf(/** @type {never} */ (row))["level"]))).findLast((level) => level > 0) ?? 0;

/**
 * Read a met encounter off a table and show it to the Judges: the steps where
 * there is more to show than one throw, then the rows it ended on. A walk that
 * stopped shows its steps and why, and names nothing met.
 * @param {{name: string}} formation
 * @param {TableChoice} choice
 * @param {{facts: Facts, dungeonLevel: number, level?: number | null}} here `level` is the monster level the table was picked for, where one was thrown before it
 * @returns {Promise<TableResult[]>} the rows it ended on, none for a walk that stopped
 */
export async function drawEncounter(formation, choice, { facts, dungeonLevel, level = null }) {
  const { table, steps, leaves, fault } = await walkChoice(choice, facts);
  const speaker = { alias: formation.name };
  const [only] = steps;
  if (fault || steps.length > 1 || only?.by !== "throw") {
    await postToJudges({
      speaker,
      content: renderRollCard({ title: loc("tableTitle"), subtitle: table?.name ?? "", sections: [{ rows: stepRows(steps, facts) }], lines: fault ? [faultText(fault)] : [], bare: true }),
    });
  }
  if (fault || !table) return [];
  await loadVariantCreatures();
  const last = steps.at(-1);
  const results = /** @type {TableResult[]} */ (/** @type {unknown} */ (leaves));
  await showDrawnToJudges(/** @type {RollTable} */ (/** @type {unknown} */ (last?.table ?? table)), { roll: /** @type {Roll} */ (last?.roll), results }, linked);
  for (const source of shiftSources(/** @type {never} */ (table), results, /** @type {never} */ (levelOf(steps) || level))) {
    await announceShift(source.table, { dungeonLevel, monsterLevel: source.level });
  }
  return results;
}
