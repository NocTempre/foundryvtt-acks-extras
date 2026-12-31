// @ts-check
/* global game, Hooks */
/**
 * What a day's meals aboard came to, on the End day card: the stores left, the
 * days without fresh food, and each calamity of RR p. 321 with the button that
 * records it. Lost Strength and Constitution are told and applied by hand.
 */
import { getFormation, patchFormation } from "./formation-model.mjs";
import { seaIn, seaSubmitted } from "./sea-record.mjs";
import { storedTravelOf } from "./travel-state.mjs";
import { isInService } from "../henchmen/acks-adapter.mjs";
import { recordCalamity } from "../henchmen/engine/events.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { isJudge } from "../lib/throw-dialog.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";

const LANG_PREFIX = "ACKS-FORMATION.sea";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{name: string, kinds: string[], scurvy: number, crew: boolean, actors: string[]}} Calamity One row's worsening: what befell it, and the world actors it is. */
/** @typedef {{mouths: number, foodDays: number | null, waterDays: number | null, staleDays: number, calamities: Calamity[]}} Stores */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} CardRow */

const ACTION = "acks-extras-sea-calamity";
const DASH = "—";

/**
 * A calamity's words.
 * @param {string[]} kinds
 * @returns {string}
 */
const kindWords = (kinds) => kinds.map((kind) => loc(`calamity.${kind}`)).join(", ");

/**
 * The card's Stores rows.
 * @param {Stores} stores
 * @returns {CardRow[]}
 */
export function storesRows({ mouths, foodDays, waterDays, staleDays, calamities }) {
  /** @type {(name: string, days: number | null, detail?: string) => CardRow} */
  const left = (name, days, detail = "") => ({ name, total: days ?? DASH, detail, outcome: loc("stores.daysLeft"), emphasis: "neutral" });
  return [
    left(game.i18n.localize("ACKS-FORMATION.camp.food"), foodDays, loc("stores.mouths", { n: mouths })),
    left(game.i18n.localize("ACKS-FORMATION.camp.water"), waterDays),
    { name: loc("stores.stale"), total: staleDays, outcome: loc("stores.days"), emphasis: "neutral" },
    ...calamities.map(({ name, kinds, scurvy }) => /** @type {CardRow} */ ({
      name, total: scurvy > 0 ? `-${scurvy}` : DASH, outcome: kindWords(kinds), emphasis: "failure", ...(scurvy > 0 ? { note: loc("calamity.scurvyNote", { n: scurvy }) } : {}),
    })),
  ];
}

/**
 * Whether a world actor is in someone's service.
 * @param {string} id
 * @returns {boolean}
 */
function inService(id) {
  const actor = game.actors.get(id);
  return Boolean(actor && isInService(actor));
}

/**
 * The button that records the day's calamity, none where it befell no crew and no hireling.
 * @param {{id: string}} formation
 * @param {Stores | null} stores
 * @returns {import("../lib/roll-card.mjs").RollCardAction[]}
 */
export function calamityButtons(formation, stores) {
  const calamities = (stores?.calamities ?? []).filter(({ crew, actors }) => crew || actors.some(inService));
  return calamities.length === 0 ? [] : [{
    action: ACTION, icon: "fa-solid fa-people-group", label: loc("calamity.record"), tooltip: loc("calamity.recordTip"),
    data: { formationId: formation.id, actors: calamities.flatMap(({ actors }) => actors).join(","), kinds: [...new Set(calamities.flatMap(({ kinds }) => kinds))].join(",") },
  }];
}

/**
 * Count one more calamity on the voyage, and record it against each hireling it befell.
 * @param {DOMStringMap} data  the button's
 * @returns {Promise<boolean>}
 */
async function recordForCrew({ formationId = "", actors = "", kinds = "" }) {
  if (!getFormation(formationId)) return false;
  await patchFormation(formationId, (/** @type {{travel: object}} */ record) => {
    const t = storedTravelOf(record);
    record.travel = { ...t, ...seaSubmitted(t, { sea: { calamities: seaIn(t).calamities + 1 } }) };
  });
  const note = kindWords(kinds.split(",").filter(Boolean));
  for (const id of actors.split(",").filter(Boolean)) {
    const actor = game.actors.get(id);
    if (actor && inService(id)) await recordCalamity(actor, note);
  }
  return true;
}

/** Bind the card's Record button on render, for a Judge. */
export function installSeaStoresCard() {
  Hooks.on("renderChatMessageHTML", (/** @type {unknown} */ _message, /** @type {unknown} */ html) => {
    const root = elementOf(/** @type {Element} */ (html));
    if (!root || !isJudge(game.user)) return;
    bindCardButtons(root, { [`[data-action='${ACTION}']`]: (button) => recordForCrew(button.dataset) }, { spent: Boolean, failed: "recording the voyage's calamity failed" });
  });
}
