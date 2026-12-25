// @ts-check
/* global game */
/**
 * The Buildings tab of a place with a market, which only the Judge is shown: a
 * card for each building met, the press that meets another and the presses of
 * one building (`buildings.mjs`). A click throws; a right click opens what the
 * building is to be first. A field writes by its own listener and stops the
 * event there, so the sheet's own form never sees it.
 */
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { errataMark, errataOn } from "../lib/errata.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { BUILDING_DISTRICTS, BUILDING_SIZES, BUILDING_TYPES, BUILDING_USES, holdings, trades } from "./building-logic.mjs";
import { BUILDING_PREFIX, buildingSet, buildingTables, canMeet, freshBuilding, kindText, meetBuilding, meetPerson, meetShow, offers, remakeBuilding, writeBuilding, writeBuildings } from "./buildings.mjs";

/** @typedef {import("./building-logic.mjs").Building} Building */
/** @typedef {import("./buildings.mjs").Place} Place */
/** @typedef {import("./buildings.mjs").Quarter} Quarter */
/** @typedef {{actor: Place, element: HTMLElement}} Sheet */

const loc = makeLoc(BUILDING_PREFIX);

/** The choices of each field of a building that is picked from a list. */
const CHOICES = Object.freeze({ size: BUILDING_SIZES, type: BUILDING_TYPES, district: BUILDING_DISTRICTS, use: BUILDING_USES });

/* ------------------------- what the tab draws ------------------------- */

/**
 * @param {keyof typeof CHOICES} key
 * @param {string} chosen
 * @param {string} [blank] what the empty choice says, where there is one
 */
const options = (key, chosen, blank) => [
  ...(blank === undefined ? [] : [{ value: "", label: blank, selected: chosen === "" }]),
  ...CHOICES[key].map((value) => ({ value, label: loc(`${key}.${value}`), selected: value === chosen })),
];

/** What a building holds, and the mark of goods an erratum gave: none where a hand typed them. */
function goodsOf(/** @type {Building} */ building, /** @type {Parameters<typeof holdings>[1]} */ figures, /** @type {boolean} */ byCoin) {
  const worked = holdings(building, figures, byCoin);
  const marked = worked.written !== null && building.worth === null;
  return { worked, worthMark: marked ? errataMark({ id: "jj-p232-shop-goods", says: loc("byRule", { worth: String(worked.written) }) }) : "" };
}

/**
 * Fill the sheet's context for the tab, once its tables have been asked for.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export async function prepareBuildings(sheet, context) {
  if (!game.user.isGM) return;
  await buildingSet.load();
  const { buildings, quarter } = sheet.actor.system;
  const { figures } = buildingTables();
  const byCoin = errataOn();
  context["buildings"] = {
    districts: options("district", quarter.district),
    blank: canMeet() ? "" : loc("blank"),
    byCoin,
    rows: buildings.map((building) => ({
      ...building,
      kind: kindText(building),
      sizes: options("size", building.size),
      types: options("type", building.type),
      districts: options("district", building.district),
      uses: options("use", building.use, "—"),
      trades: trades(building.type),
      tavern: building.type === "tavern",
      lines: Math.max(1, building.people.split("\n").length),
      ...goodsOf(building, figures, byCoin),
    })),
  };
}

/**
 * How many buildings are listed, for the tab's own label.
 * @param {Record<string, unknown>} context
 */
export const buildingCount = (context) => /** @type {{rows: unknown[]} | undefined} */ (context["buildings"])?.rows.length;

/* ------------------------- its fields ------------------------- */

const idOf = (/** @type {HTMLElement} */ control) => /** @type {HTMLElement | null} */ (control.closest("[data-building-id]"))?.dataset["buildingId"] ?? "";

/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} Box */

/**
 * Write what a field of a building, or of the next one, holds.
 * @param {Place} actor
 * @param {Box} box
 */
async function keep(actor, box) {
  const quarter = box.dataset["quarter"];
  if (quarter) {
    await inTurn(actor, async () => {
      await actor.update(/** @type {never} */ ({ [`system.quarter.${quarter}`]: box.value }));
    });
    return;
  }
  await writeBuilding(actor, idOf(box), { [box.dataset["buildingField"] ?? ""]: box.type === "number" ? numOrNull(box.value) : box.value.trim() });
}

/**
 * Wire the tab's fields.
 * @param {Sheet} sheet
 */
export function bindBuildings({ actor, element }) {
  for (const box of /** @type {NodeListOf<Box>} */ (element.querySelectorAll("[data-building-field], [data-quarter]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      keep(actor, box).catch(console.error);
    });
  }
}

/* ------------------------- the board ------------------------- */

/**
 * The board of a building: what it is to be, the dice for what is left to them.
 * @param {string} title
 * @param {Quarter} quarter
 * @param {((said: Quarter) => Promise<void>) | null} save
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Quarter | null>} null when nothing is to be thrown
 */
function askQuarter(title, quarter, save, swap) {
  const rolled = loc("board.rolled");
  const field = (/** @type {keyof Quarter} */ key, /** @type {string | undefined} */ blank) => {
    const choices = options(key, quarter[key], blank).map(({ value, label, selected }) => `<option value="${value}"${selected ? " selected" : ""}>${esc(label)}</option>`).join("");
    return `<div class="form-group"><label for="building-${key}">${esc(loc(`field.${key}`))}</label><select id="building-${key}" name="${key}">${choices}</select></div>`;
  };
  return askBoard({
    title,
    tables: { keys: ["buildings.types", "buildings.people", "buildings.callings", "buildings.walls", "buildings.roofs"], swap },
    content: `<p class="hint">${esc(loc("board.hint"))}</p>${field("size", rolled)}${field("type", rolled)}${field("district", undefined)}`,
    read: (said) => /** @type {Quarter} */ ({ size: said("size") ?? "", type: said("type") ?? "", district: said("district") }),
    save,
  });
}

/**
 * The board of one line: which it is to be, or the dice.
 * @param {"person" | "show"} key
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<string | null>} null when nothing is to be thrown
 */
function askLine(key, swap) {
  const names = () => offers()[key].map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("");
  return askBoard({
    title: loc(key),
    tables: { keys: key === "show" ? ["buildings.shows"] : ["buildings.people", "buildings.callings"], swap },
    content: () => `<p class="hint">${esc(loc("board.hint"))}</p><div class="form-group"><label for="building-line">${esc(loc(key))}</label><select id="building-line" name="line"><option value="">${esc(loc("board.rolled"))}</option>${names()}</select></div>`,
    read: (said) => /** @type {string} */ (said("line") ?? ""),
  });
}

/* ------------------------- the presses ------------------------- */

const pressMeet = buildingSet.command((/** @type {Place} */ place, /** @type {Event} */ event) => withSwap(async (swap) => {
  const save = async (/** @type {Quarter} */ said) => {
    await place.update(/** @type {never} */ ({ "system.quarter": said }));
  };
  const said = asksBoard(event) ? await askQuarter(loc("board.title", { name: place.name }), place.system.quarter, save, swap) : place.system.quarter;
  if (said && !(await meetBuilding(place, said))) notifyGuidance("warn", loc("blank"));
}));
const pressAgain = buildingSet.command((/** @type {Place} */ place, /** @type {Building} */ building, /** @type {Event} */ event) => withSwap(async (swap) => {
  const { size, type, district } = building;
  const said = asksBoard(event) ? await askQuarter(loc("board.title", { name: building.name || kindText(building) }), { size, type, district }, null, swap) : undefined;
  if (said !== null && !(await remakeBuilding(place, building, said))) notifyGuidance("warn", loc("blank"));
}));
/**
 * A press that adds one line to who is here; a right click picks which.
 * @param {"person" | "show"} key
 * @param {typeof meetPerson} meet
 */
const pressLine = (key, meet) => buildingSet.command((/** @type {Place} */ place, /** @type {Building} */ building, /** @type {Event} */ event) => withSwap(async (swap) => {
  const said = asksBoard(event) ? await askLine(key, swap) : "";
  if (said !== null && !(await meet(place, building, said))) notifyGuidance("warn", loc("blank"));
}));

/** What is being typed is kept before a press reads the place. */
const settle = (/** @type {Sheet} */ sheet) => landTyped(sheet, "[data-building-field], [data-quarter]", (/** @type {Box} */ box) => keep(sheet.actor, box));

/**
 * A press on one building.
 * @param {(place: Place, building: Building, event: Event) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onBuilding = (press) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  const id = idOf(target);
  await settle(this);
  const building = this.actor.system.buildings.find((held) => held.id === id);
  if (building) await press(this.actor, building, event);
};

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const BUILDING_ACTIONS = {
  buildingMeet: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function meet(event) {
    if (!game.user.isGM) return;
    await settle(this);
    await pressMeet(this.actor, event);
  })),
  /**
   * A blank building for a hand to fill.
   * @this {Sheet}
   */
  async buildingAdd() {
    if (!game.user.isGM) return;
    await settle(this);
    const { district } = this.actor.system.quarter;
    await writeBuildings(this.actor, (all) => [freshBuilding(district), ...all]);
  },
  buildingAgain: rollAction(onBuilding(pressAgain)),
  buildingPerson: rollAction(onBuilding(pressLine("person", meetPerson))),
  buildingShow: rollAction(onBuilding(pressLine("show", meetShow))),
  buildingDelete: onBuilding(async (place, building) => {
    if (await confirmDelete({ text: loc("remove", { name: building.name || kindText(building) }) })) await writeBuildings(place, (all) => all.filter(({ id }) => id !== building.id));
  }),
};
