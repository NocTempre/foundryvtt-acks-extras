// @ts-check
/* global game */
/**
 * The pages of its seat on a faction's window: the place's menus and its fire,
 * drawn and pressed as on the place's own window.
 */
import { readableLeaderUuid } from "../../factions/standing-logic.mjs";
import { allFactions } from "../../lib/faction-kind.mjs";
import { docOf, wholeDoc } from "../../lib/util.mjs";
import { isLocation } from "../../lib/place-kind.mjs";
import { factionOf } from "../fire/choices.mjs";

/** @typedef {import("../carousing.mjs").CarousePlace} CarousePlace */
/** @typedef {{actor: CarousePlace, element: HTMLElement, editing: boolean, window: object, _prepareTabs: (group: string) => object}} House the seat, as the pages of a place read a sheet */
/** @typedef {{actor: {system: object}, element: HTMLElement, editing: boolean, _prepareTabs: (group: string) => object}} FactionWindow */
/** @typedef {(this: House, event: Event, target: HTMLElement) => unknown} Press */

/** @type {WeakMap<FactionWindow, House>} One to a window, since the menus keep what is picked by it. */
const houses = new WeakMap();

/**
 * The place a faction is seated at, where this seat may see it. Of several seated there, only the one whose house it is has it.
 * @param {{uuid?: string, pack?: string | null, system: object}} faction
 * @returns {CarousePlace | null}
 */
export function seatOf({ uuid, pack, system }) {
  const { seatUuid = "" } = /** @type {{seatUuid?: string}} */ (system);
  const seat = /** @type {(CarousePlace & {pack?: string | null}) | null} */ (/** @type {unknown} */ (wholeDoc(seatUuid)));
  // A faction of the world keeps no house on a shelf: its pages would write there.
  if (seat && (seat.pack ?? null) !== (pack ?? null)) return null;
  const runs = seat && factionOf(seat);
  if (runs && runs.uuid !== uuid && /** @type {{seatUuid?: string}} */ (runs.system).seatUuid === seatUuid) return null;
  return seat && isLocation(seat) && "fire" in seat.system && seat.testUserPermission(/** @type {User.Stored} */ (game.user), "LIMITED") ? seat : null;
}

/**
 * Who leads the faction seated at a place, as this seat may know them, or null.
 * @param {{uuid: string}} place
 */
export function leaderAt({ uuid }) {
  const factions = /** @type {{system: {seatUuid: string, leaderUuid?: string}}[]} */ (/** @type {unknown} */ (allFactions()));
  const runs = factions.find(({ system }) => system.seatUuid === uuid);
  return runs ? docOf(readableLeaderUuid(runs.system, game.user.isGM)) : null;
}

/**
 * A faction's window as the pages of a place read a sheet, or null where it has no seat to show.
 * @param {FactionWindow} sheet
 * @returns {House | null}
 */
export function houseOf(sheet) {
  if (!seatOf(sheet.actor)) return null;
  const known = houses.get(sheet);
  if (known) return known;
  /** @type {House} */
  const house = {
    get actor() {
      return /** @type {CarousePlace} */ (seatOf(sheet.actor));
    },
    get element() {
      return sheet.element;
    },
    get editing() {
      return sheet.editing;
    },
    window: sheet,
    _prepareTabs: (group) => sheet._prepareTabs(group),
  };
  houses.set(sheet, house);
  return house;
}

/**
 * The presses of a place's pages, on the window of the faction seated there.
 * @param {Record<string, Press | {handler: Press, buttons: number[]}>} actions
 */
export const onHouse = (actions) => Object.fromEntries(Object.entries(actions).map(([name, action]) => {
  const { handler, ...how } = typeof action === "function" ? { handler: action } : action;
  /**
   * @this {FactionWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  function press(event, target) {
    const house = houseOf(this);
    return house ? handler.call(house, event, target) : undefined;
  }
  return [name, "buttons" in how ? { ...how, handler: press } : press];
}));
