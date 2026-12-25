// @ts-check
/* global foundry, game */
/**
 * The dialog that sets what a player picks from, for one pick inside a starting template.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { refOf, spellListOptions } from "./grants.mjs";
import { refRow } from "./registry.mjs";
import { CHOICE_FILTERS, CHOICE_SOURCES } from "../lib/choice-spec.mjs";
import { drawSocket, socketListView } from "../lib/document-socket.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {{from?: string, filter?: string, count?: number, label?: string, list?: string, refs?: string[], key?: string}} Offer */

const TEMPLATE_PREFIX = `${LANG_PREFIX}.template`;
const loc = makeLoc(TEMPLATE_PREFIX);
/** The key the dialog's list of offered documents is wired by. */
const LIST_KEY = "offerRefs";

/** @param {Record<string, {label: string}>} words */
const labelsOf = (words) => Object.fromEntries(Object.entries(words).map(([key, { label }]) => [key, game.i18n.localize(label)]));

/**
 * Draw the documents an offer lists by hand, where its source is that list.
 * @param {HTMLElement} root
 * @param {string[]} refs written in place
 */
function drawList(root, refs) {
  const place = /** @type {HTMLElement | null} */ (root.querySelector("[data-offer-list]"));
  if (!place) return;
  const rows = refs.map((ref) => {
    const doc = /** @type {{uuid: string, name: string, img?: string | null} | null} */ (refRow(ref));
    return { uuid: doc?.uuid ?? "", name: doc?.name ?? ref, img: doc?.img ?? "" };
  });
  const redraw = () => {
    drawList(root, refs);
  };
  drawSocket(place, socketListView({ key: LIST_KEY, legend: loc("offerList"), icon: "fa-list-check", hint: loc("offerDrop"), editable: true, rows }), {
    takes: (doc) => /** @type {string[]} */ ([ITEM_TYPE.ability, ITEM_TYPE.spell]).includes(/** @type {{type?: string}} */ (/** @type {unknown} */ (doc)).type ?? ""),
    refusal: loc("offerTakes"),
    write: (uuid, doc) => {
      const ref = refOf(doc ?? { uuid });
      if (!refs.includes(ref)) refs.push(ref);
      redraw();
    },
    remove: (at) => {
      refs.splice(at, 1);
      redraw();
    },
  }).catch(console.error);
}

/**
 * Ask what a pick offers.
 * @param {Offer} offer as it stands
 * @param {{key: string, label?: string}[]} [casting] the class's spell lists, one of which a spell pick may be from
 * @returns {Promise<Offer | null>} the offer as set, or null where the dialog was closed
 */
export async function askOffer(offer, casting = []) {
  const { from = "classInventory", filter = "any", list = "", label = "" } = offer;
  const lists = spellListOptions(casting, { from: "spellList" });
  const refs = [...(offer.refs ?? [])];
  const content = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/classes/template-offer.hbs`, {
    label, from, filter, list, lists, sources: labelsOf(CHOICE_SOURCES), filters: labelsOf(CHOICE_FILTERS),
  });
  const set = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("offerTitle"), icon: "fa-solid fa-circle-question" },
    content,
    rejectClose: false,
    ok: { callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => Object.fromEntries(new FormData(button.form ?? undefined)) },
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ { element }) => {
      const source = /** @type {HTMLSelectElement | null} */ (element.querySelector('select[name="from"]'));
      const show = () => {
        /** @type {HTMLElement | null} */ (element.querySelector("[data-offer-filter]"))?.toggleAttribute("hidden", source?.value !== "classInventory");
        /** @type {HTMLElement | null} */ (element.querySelector("[data-offer-spells]"))?.toggleAttribute("hidden", source?.value !== "spellList");
        /** @type {HTMLElement | null} */ (element.querySelector("[data-offer-list]"))?.toggleAttribute("hidden", source?.value !== "custom" && source?.value !== "anyClass");
      };
      source?.addEventListener("change", show);
      show();
      drawList(element, refs);
    },
  });
  if (!set || typeof set !== "object") return null;
  // A key names the page an imported offer was read from; one set by hand is known by what it offers.
  return { count: 1, ...offer, .../** @type {Offer} */ (set), refs };
}
