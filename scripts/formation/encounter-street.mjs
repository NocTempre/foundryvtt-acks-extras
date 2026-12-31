// @ts-check
/* global game, Hooks */
/**
 * A city's street throw made on the Judge's press, and its encounter board:
 * a right click on the party's encounter check opens it, and so does the
 * button on a street's card.
 */
import { FLAG_BATTLEMAP } from "../battlemap/constants.mjs";
import { MODULE_ID } from "./constants.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { isNightNow } from "../lib/world-time.mjs";
import { askEncounter } from "./encounter-board.mjs";
import { encounterFacts, holderHere, postNoRoll } from "./encounter-use.mjs";
import { delveZones } from "./encounter-zone.mjs";
import { getFormation } from "./formation-model.mjs";
import { withHunt } from "./hunt.mjs";
import { formationSets } from "./rules.mjs";
import { drawnOver, findCityIncidentTable, incidentTableAt, throwForStreet } from "./settlement-turn.mjs";
import { pickIncidentSource, resolveCityCadence, streetCadence } from "./settlement.mjs";
import { travelOf } from "./travel-state.mjs";
import { partyPoint, streetUnder } from "./zones.mjs";

const LANG_PREFIX = "ACKS-FORMATION";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("./encounter-use.mjs").Holder} Holder */
/** @typedef {import("./encounter-use.mjs").Layer} Layer */
/** @typedef {import("./encounter-board.mjs").EncounterOverride} EncounterOverride */
/** @typedef {import("../lib/table-walk.mjs").Facts} Facts */
/** @typedef {{id: string, name: string}} Party */
/** @typedef {{tableUuid: string | null, placeUuid?: string, source: string, rows?: string, facts?: Facts}} Candidate */
/** @typedef {"zone" | "scene" | "party" | "book" | "district"} From */
/** @typedef {{hour: number, intent: string, wanted: boolean}} Board */
/** @typedef {{layer: Layer, noRoll: boolean}} Answer */
/** @typedef {{zone: {dungeonLevel?: number}, answer: Answer | null, district: object | null, districtName: string | null, city: object | null, quiet: string}} Drawn */
/** @typedef {{board: Board, night: boolean, layers: Layer[], drawn: Drawn, target: number | null, pick: {candidates: Candidate[]}, scene: Holder | null}} Street */
/** @typedef {{uuid: string, noRoll: boolean, rows: string}} Choice */
/** @typedef {{choice: Choice, from: From, name: string}} Use */

/** What each list of a street stands for on the board. */
const FROM = Object.freeze(/** @type {Record<string, From>} */ ({ zone: "zone", place: "zone", district: "district", wanted: "district", city: "book", map: "scene" }));

/**
 * What a street throw made now goes by: the figures, and the lists in the order they are read.
 * @param {Party} formation
 * @returns {Street}
 */
function streetOf(formation) {
  /** @type {(board: unknown, party: Party) => Board} */
  const hunted = withHunt;
  const board = hunted(/** @type {{settlement: unknown}} */ (/** @type {unknown} */ (travelOf(formation))).settlement, formation);
  const night = isNightNow(board.hour);
  const zones = /** @type {{layers: Layer[]}} */ (/** @type {unknown} */ (delveZones(formation, { night })));
  const drawn = /** @type {Drawn} */ (/** @type {unknown} */ (drawnOver(formation, /** @type {object} */ ({ night, zones }))));
  const { zone, answer, district, city } = drawn;
  const { here } = /** @type {{here: {where: string}}} */ (/** @type {unknown} */ (streetUnder(formation, /** @type {never} */ (board))));
  const cadence = /** @type {{target: number} | null} */ (/** @type {unknown} */ (resolveCityCadence(
    streetCadence(/** @type {object} */ ({ where: here.where, night, intent: board.intent })),
    /** @type {object} */ ({ zone, district, night, intent: board.intent, entryOnly: true }),
  )));
  const pick = /** @type {{candidates: Candidate[]}} */ (/** @type {unknown} */ (pickIncidentSource(/** @type {object} */ ({ district, zone: answer, wanted: board.wanted, city }))));
  const at = /** @type {{scene: Holder} | null} */ (/** @type {unknown} */ (partyPoint(formation)));
  return { board, night, layers: zones.layers, drawn, target: cadence?.target ?? null, pick, scene: at?.scene ?? null };
}

/**
 * The first list of the order that exists, as the board's socket holds it.
 * @param {Street} street
 * @returns {Promise<Use>}
 */
async function useOf({ drawn: { answer, quiet, districtName }, pick, scene }) {
  const nameOf = (/** @type {From} */ from) => ({ zone: answer?.layer.region.name, district: districtName, scene: scene?.name, party: "", book: "" })[from] ?? "";
  if (quiet) {
    const from = answer?.noRoll ? "zone" : "scene";
    return { choice: { uuid: "", noRoll: true, rows: "" }, from, name: nameOf(from) };
  }
  for (const { tableUuid, placeUuid, source, rows = "" } of pick.candidates) {
    const named = tableUuid ?? placeUuid;
    if (!named || !(await incidentTableAt(named))) continue;
    const from = FROM[source] ?? "book";
    return { choice: { uuid: tableUuid ?? "", noRoll: false, rows }, from, name: nameOf(from) };
  }
  const world = /** @type {{uuid: string} | null} */ (/** @type {unknown} */ (await findCityIncidentTable()));
  return { choice: { uuid: world?.uuid ?? "", noRoll: false, rows: "" }, from: "book", name: "" };
}

/**
 * Where a changed table is kept: the zone that answers, else the city map's own list, whose rows are read by range and never assigned.
 * @param {Use} use
 * @param {Street} street
 * @returns {{holder: ReturnType<typeof holderHere>, keeps?: string}}
 */
function keeper({ from }, { layers, scene }) {
  if (from === "zone") return { holder: holderHere(layers, null) };
  if (from === "district") return { holder: null, keeps: loc("encounterUse.districtKeeps") };
  if (!scene) return { holder: null };
  const name = loc("encounterUse.holder.scene", { name: scene.name });
  return {
    holder: { name, write: ({ uuid, noRoll }) => scene.update({ [`flags.${MODULE_ID}.${FLAG_BATTLEMAP}.incidents`]: { tableUuid: uuid, noRoll } }) },
    keeps: loc("encounterUse.cityKeeps", { holder: name }),
  };
}

/**
 * Ask the Judge what one street throw reads; null when the board was closed or saved.
 * @param {Party} formation
 * @param {boolean} meets false leaves out the choice to throw for it, where something was met already
 */
async function askStreet(formation, meets) {
  const street = streetOf(formation);
  const use = await useOf(street);
  return askEncounter({ use, facts: encounterFacts(street.drawn.zone), layers: street.layers, scene: street.scene, meets, ...keeper(use, street) });
}

/** What a changed choice reads in place of every list; an emptied socket leaves the world's own table. */
const chosen = (/** @type {EncounterOverride} */ { choice: { uuid, rows }, facts }) =>
  ({ candidates: [uuid ? { tableUuid: uuid, source: "judge", rows, facts } : { tableUuid: null, source: "city" }] });

/** A street throw made now. `over` is the board's answer: a table or rows other than the ones in use are read in place of every list. */
const throwStreet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["party"]).command(async (/** @type {Party} */ formation, /** @type {EncounterOverride | null} */ over) => {
  const street = streetOf(formation);
  const use = await useOf(street);
  if ((over?.choice ?? use.choice).noRoll) {
    if (use.choice.noRoll) await postNoRoll(formation, use);
    return;
  }
  const changed = over && (over.choice.uuid !== use.choice.uuid || over.choice.rows !== use.choice.rows);
  const { target, night, board, pick } = street;
  await throwForStreet(formation, { title: loc("settlement.card.checkTitle"), target, night, board, given: over?.met === true, pick: changed ? chosen(over) : pick });
});

/**
 * The party's encounter check in a city; a right click opens its board first.
 * @param {unknown} party
 * @param {Event} event
 * @returns {Promise<boolean>} false where the party is in no city, and nothing was done
 */
export async function pressStreet(party, event) {
  const formation = /** @type {Party} */ (party);
  if (/** @type {{mode: string}} */ (travelOf(formation)).mode !== "settlement") return false;
  const over = asksBoard(event) ? await askStreet(formation, true) : null;
  if (over || !asksBoard(event)) await throwStreet(formation, over);
  return true;
}

/** Bind a street card's button: what its board answers is met with no throw for it. Called once. */
export function installStreetActions() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    bindCardButtons(root, {
      ".acks-extras-street-choose": async (/** @type {HTMLElement} */ button) => {
        /** @type {(id: string) => Party | null | undefined} */
        const held = getFormation;
        const formation = held(button.dataset["formationId"] ?? "");
        const over = formation ? await askStreet(formation, false) : null;
        if (formation && over) await throwStreet(formation, { ...over, met: true });
      },
    });
  });
}
