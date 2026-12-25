// @ts-check
/* global document, foundry */
/**
 * The override board of the encounter check: the table in use and where it
 * comes from, the facts its rows go by, each open to another value or to a
 * throw, and the tables it can lead to. "Roll once" reads all of it for one
 * check; "Save changes" keeps the table, its rows and "No roll" on the zone or
 * the scene, never on the table.
 */
import { MODULE_ID } from "./constants.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { drawLeads, drawTableChoice, loadLinked } from "../lib/table-rows.mjs";
import { readSaved, tablesReached } from "../lib/table-walk.mjs";
import { askBoard } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { holderHere, keepChoice, sourceText } from "./encounter-use.mjs";

/** @typedef {import("../lib/table-walk.mjs").Facts} Facts */
/** @typedef {import("../lib/table-walk.mjs").WalkTable} WalkTable */
/** @typedef {import("./encounter-use.mjs").TableChoice} TableChoice */
/** @typedef {{choice: TableChoice, facts: Facts, met: boolean}} EncounterOverride `met` skips the check's own throw: the encounter happens */

const LANG_PREFIX = "ACKS-FORMATION.encounterUse";
const loc = makeLoc(LANG_PREFIX);

/** A fact's value that stands for a throw in its place. */
const THROWN = "throw";

const optionHtml = (/** @type {string} */ value, /** @type {string} */ label, /** @type {boolean} */ on) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(label)}</option>`;

/**
 * One fact's field, open on the place's value.
 * @param {string} key
 * @param {import("../lib/table-walk.mjs").Fact} fact
 */
function factField(key, { label, value, thrown = false, values }) {
  const options = [
    ...(value ? [] : [optionHtml("", loc("unknown"), !thrown)]),
    ...values.map((each) => optionHtml(each.key, each.label, !thrown && each.key === value)),
    optionHtml(THROWN, loc("thrown"), thrown),
  ];
  return `<div class="form-group"><label>${esc(label)}</label><div class="form-fields"><select data-fact="${esc(key)}">${options.join("")}</select></div></div>`;
}

/**
 * The part of the board under the socket: the facts the table's rows go by, and where it can lead.
 * @param {HTMLElement} place
 * @param {{choice: TableChoice, facts: Facts}} state
 * @returns {Promise<void>}
 */
async function drawFacts(place, state) {
  const table = /** @type {WalkTable | null} */ (state.choice.uuid ? await loadLinked(state.choice.uuid) : null);
  const saved = readSaved(state.choice.rows);
  if (!table) {
    place.replaceChildren();
    return;
  }
  const reached = await tablesReached(table, { saved, facts: state.facts, load: loadLinked });
  const used = Object.entries(state.facts).filter(([key]) => reached.some(({ by }) => by === key));
  const leads = document.createElement("div");
  await drawLeads(leads, { table, saved: saved.rows, facts: state.facts });
  const fields = foundry.utils.parseHTML(`<div>${used.map(([key, fact]) => factField(key, fact)).join("")}</div>`);
  place.replaceChildren(.../** @type {HTMLElement} */ (fields).childNodes, leads);
  for (const select of place.querySelectorAll("[data-fact]")) {
    select.addEventListener("change", (event) => {
      const { dataset, value } = /** @type {HTMLSelectElement} */ (event.currentTarget);
      const key = dataset["fact"] ?? "";
      const fact = state.facts[key];
      if (fact) state.facts = { ...state.facts, [key]: { ...fact, thrown: value === THROWN, value: value === THROWN ? fact.value : value } };
      drawFacts(place, state).catch(told);
    });
  }
}

/** Log a part of the board that could not be drawn, and say so; the rest of it stands. */
function told(/** @type {unknown} */ error) {
  console.error(`${MODULE_ID} | the encounter board could not be drawn`, error);
  notifyFault("error", loc("broken"));
}

/**
 * Ask the Judge what one encounter check reads.
 * @param {object} here
 * @param {import("./encounter-use.mjs").EncounterUse} here.use
 * @param {Facts} here.facts
 * @param {import("./encounter-use.mjs").Layer[]} here.layers
 * @param {import("./encounter-use.mjs").Holder | null | undefined} here.scene
 * @param {boolean} [here.meets] offers an encounter with no throw for it
 * @param {ReturnType<typeof holderHere>} [here.holder] where a change is kept
 * @param {string} [here.keeps] what is kept there, in words
 * @returns {Promise<EncounterOverride | null>} null when the board was closed or saved: nothing is rolled
 */
export async function askEncounter({ use, facts, layers, scene, meets = false, holder = holderHere(layers, scene), keeps = loc(holder ? "keeps" : "nowhere", { holder: holder?.name ?? "" }) }) {
  const state = { choice: { ...use.choice }, facts };
  const met = meets
    ? `<div class="form-group"><label>${esc(loc("check"))}</label><div class="form-fields"><select name="met">${optionHtml("", loc("throwForIt"), true)}${optionHtml("1", loc("happens"), false)}</select></div></div>`
    : "";
  return askBoard({
    title: loc("title"),
    content: `<p class="hint">${esc(sourceText(use))} ${esc(keeps)}</p><div data-encounter-table></div><div class="standard-form" data-encounter-facts></div>${met}`,
    read: (valueOf) => ({ choice: state.choice, facts: state.facts, met: valueOf("met") === "1" }),
    save: holder ? async ({ choice }) => {
      await keepChoice(holder, choice);
    } : null,
    render: (_event, { element }) => {
      const place = /** @type {HTMLElement | null} */ (element.querySelector("[data-encounter-table]"));
      const under = /** @type {HTMLElement | null} */ (element.querySelector("[data-encounter-facts]"));
      if (!place || !under) return;
      const changed = () => drawFacts(under, state);
      Promise.all([drawTableChoice(place, state.choice, { legend: loc("table"), empty: loc("emptyHere"), facts: state.facts, changed }), changed()]).catch(told);
    },
  });
}
