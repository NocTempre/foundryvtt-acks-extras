// @ts-check
/* global foundry, game */
/**
 * The Carousing section of a place's Contents tab. A Judge edits the events,
 * the experience each total gives, the two tables and the faction whose hidden standing counts; every other seat
 * reads the events alone. A click carouses for the seat's character; a right
 * click opens the figures first.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { bankedRate, carouse, hiddenToward } from "../carousing.mjs";
import { isFaction } from "../../factions/standing.mjs";
import { pickEmployer } from "../../henchmen/apps/recruit-dialog.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { askBoard, asksBoard, mayEditThrows, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";

/** @typedef {import("../carousing.mjs").Carousing} Carousing */
/** @typedef {import("../carousing.mjs").CarouseEvent} CarouseEvent */
/** @typedef {import("../carousing.mjs").CarouseAward} CarouseAward */
/** @typedef {import("../carousing.mjs").CarouseEdit} CarouseEdit */
/** @typedef {import("../carousing.mjs").CarousePlace} CarousePlace */
/** @typedef {{actor: CarousePlace, element: HTMLElement}} Sheet */
/** @typedef {import("../../lib/document-socket.mjs").Linked} Linked */

const CAROUSING_PREFIX = `${LANG_PREFIX}.carousing`;
const loc = makeLoc(CAROUSING_PREFIX);

/** @param {CarousePlace} place */
const stored = (place) => /** @type {{system: {carousing: Carousing}}} */ (/** @type {unknown} */ (place.toObject())).system.carousing;

/** The section's sockets, by the link each holds: its legend, its words while empty, and what it takes. */
const SOCKETS = /** @type {Record<string, {icon: string, legend: string, hint: string, caption?: string, takes: (doc: Linked) => boolean}>} */ ({
  outcomeUuid: { icon: "fa-table-list", legend: "outcomeTable", hint: "dropTable", takes: isRollTable },
  benefitUuid: { icon: "fa-table-list", legend: "benefitTable", hint: "dropTable", takes: isRollTable },
  factionUuid: { icon: "fa-users", legend: "faction", hint: "dropFaction", caption: "factionCaption", takes: isFaction },
});

/**
 * What the section draws for this seat, or null where it draws none.
 * @param {CarousePlace} place
 */
export function carousingView(place) {
  const { events, awards, turns, ...links } = /** @type {Carousing & Record<string, string>} */ (stored(place));
  const judge = game.user.isGM;
  if (!judge && !events.length) return null;
  return {
    events: events.map((row) => ({ ...row, name: row.name, costText: gpText(row.cost), bonusText: signed(row.bonus) })),
    judge: judge && {
      turns,
      awards,
      sockets: Object.entries(SOCKETS).map(([key, { icon, legend, hint, caption }]) => socketView({ key, icon, legend: loc(legend), hint: loc(hint), caption: caption ? loc(caption) : "", uuid: links[key] ?? "" })),
    },
  };
}

/** @param {HTMLElement} target */
const eventIdIn = (target) => /** @type {HTMLElement | null} */ (target.closest("[data-event-id]"))?.dataset["eventId"] ?? "";

/**
 * @param {CarousePlace} place
 * @param {(events: CarouseEvent[]) => CarouseEvent[]} change
 */
const writeEvents = (place, change) => place.update(/** @type {Actor.UpdateData} */ ({ "system.carousing.events": change(stored(place).events) }));

/** @param {HTMLElement} target */
const awardIdIn = (target) => /** @type {HTMLElement | null} */ (target.closest("[data-award-id]"))?.dataset["awardId"] ?? "";

/**
 * @param {CarousePlace} place
 * @param {(awards: CarouseAward[]) => CarouseAward[]} change
 */
const writeAwards = (place, change) => place.update(/** @type {Actor.UpdateData} */ ({ "system.carousing.awards": change(stored(place).awards) }));

/**
 * Write one box: a field of an event, of an award, or of the section itself.
 * @param {CarousePlace} place
 * @param {HTMLInputElement | HTMLSelectElement} box
 */
function writeBox(place, box) {
  const patch = { [box.dataset["carousingField"] ?? ""]: valueIn(box) };
  const [eventId, awardId] = [eventIdIn(box), awardIdIn(box)];
  if (eventId) return writeEvents(place, (events) => events.map((row) => (row.id === eventId ? { ...row, ...patch } : row)));
  if (awardId) return writeAwards(place, (awards) => awards.map((row) => (row.id === awardId ? { ...row, ...patch } : row)));
  return place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { carousing: patch } })));
}

/**
 * @param {CarousePlace} place
 * @param {string} zone
 * @param {string} uuid
 */
const writeLink = (place, zone, uuid) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { carousing: { [zone]: uuid } } })));

/**
 * What a box holds, typed as its field is.
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @returns {string | number | boolean}
 */
const valueIn = (box) => {
  const text = box.type === "number" ? (numOrNull(box.value) ?? 0) : box.value.trim();
  return box.type === "checkbox" ? /** @type {HTMLInputElement} */ (box).checked : text;
};

/**
 * Wire the section's fields, which write by their own listener.
 * @param {Sheet} sheet
 */
export function bindCarousing({ actor, element }) {
  if (game.user.isGM) {
    bindSockets(element, Object.fromEntries(Object.entries(SOCKETS).map(([key, { hint, takes }]) => [key, { takes, refusal: loc(hint), write: (/** @type {string} */ uuid) => writeLink(actor, key, uuid) }])));
  }
  for (const box of /** @type {NodeListOf<HTMLInputElement | HTMLSelectElement>} */ (element.querySelectorAll("[data-carousing-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      writeBox(actor, box).catch(console.error);
    });
  }
}

/**
 * The figures of one carouse, changed on the board. A Judge alone sees the
 * hidden standing, the share banked and the experience gained, and may save the event's own figures.
 * @param {CarousePlace} place
 * @param {CarouseEvent} row
 * @param {Actor.Stored} actor
 * @returns {Promise<CarouseEdit | null>}
 */
async function askFigures(place, row, actor) {
  const judge = game.user.isGM;
  /** @type {Partial<Record<keyof CarouseEdit, number | null>>} */
  const given = { cost: row.cost, bonus: row.bonus };
  if (judge) Object.assign(given, { hidden: (await hiddenToward(stored(place), actor)).hidden, rate: (await bankedRate()) ?? null, xp: null });
  const fields = /** @type {(keyof CarouseEdit)[]} */ (Object.keys(given));
  return askBoard({
    title: loc("boardTitle", { event: row.name, name: actor.name }),
    content: fields.map((key) => `<div class="form-group"><label>${esc(loc(`board.${key}`))} <input type="number" name="${key}" step="1" value="${esc(given[key] ?? "")}"></label></div>`).join(""),
    read: (valueOf) => /** @type {CarouseEdit} */ (Object.fromEntries(fields.flatMap((key) => {
      const typed = numOrNull(valueOf(key));
      return typed === null ? [] : [[key, typed]];
    }))),
    save: judge ? async ({ cost = row.cost, bonus = row.bonus }) => {
      await writeEvents(place, (events) => events.map((e) => (e.id === row.id ? { ...e, cost, bonus } : e)));
    } : null,
  });
}

/**
 * @param {Sheet} sheet
 * @param {HTMLElement} target
 * @param {Event} event
 */
async function press({ actor: place }, target, event) {
  const row = stored(place).events.find((e) => e.id === eventIdIn(target));
  if (!row) return;
  const picked = /** @type {unknown} */ (await pickEmployer(null, { title: loc("who"), label: loc("whoLabel") }));
  const actor = /** @type {Actor.Stored | null} */ (picked);
  if (!actor) {
    notifyGuidance("warn", loc("noCharacter"));
    return;
  }
  const edit = asksBoard(event) && mayEditThrows(game.user) ? await askFigures(place, row, actor) : {};
  if (edit) await carouse({ placeUuid: place.uuid, eventId: row.id, actorUuid: actor.uuid, edit });
}

/**
 * A press for a Judge's seat.
 * @param {(place: CarousePlace, target: HTMLElement) => unknown} act
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judges = (act) => async function pressed(_event, target) {
  if (game.user.isGM) await act(this.actor, target);
};

/** The section's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const CAROUSING_ACTIONS = {
  carouse: rollAction(/** @type {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */ (async function pressed(event, target) {
    await press(this, target, event);
  })),
  addCarousing: judges((place) => writeEvents(place, (events) => [...events, { id: foundry.utils.randomID(), name: loc("newEvent", { n: events.length + 1 }), cost: 0, bonus: 0 }])),
  removeCarousing: judges(async (place, target) => {
    const row = stored(place).events.find((e) => e.id === eventIdIn(target));
    if (row && (await confirmDelete({ text: loc("remove", { name: row.name }) }))) await writeEvents(place, (events) => events.filter((e) => e.id !== row.id));
  }),
  addCarousingAward: judges((place) => writeAwards(place, (awards) => [...awards, { id: foundry.utils.randomID(), total: Math.max(0, ...awards.map((row) => row.total)) + 1, xp: 0 }])),
  removeCarousingAward: judges(async (place, target) => {
    const row = stored(place).awards.find((award) => award.id === awardIdIn(target));
    if (row && (await confirmDelete({ text: loc("removeAward", { total: row.total }) }))) await writeAwards(place, (awards) => awards.filter((award) => award.id !== row.id));
  }),
};
