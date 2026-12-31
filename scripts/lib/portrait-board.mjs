// @ts-check
/**
 * People as portraits on a board. A zone is a status and holds whoever stands
 * in it; the reason is written under each name. One portrait is picked, and the
 * page draws that person beside the board. The same pick serves every page of a
 * window that lists the same people. `templates/lib/portrait-board.hbs` draws it.
 */
import { MODULE_ID } from "./constants.mjs";

/** The picture of somebody who has none: Foundry's own outline of a person. */
const OUTLINE = "icons/svg/mystery-man.svg";

/** A picture to draw: the one given, or the outline. */
export const pictureOf = (/** @type {string | null | undefined} */ img) => [img, OUTLINE].find(Boolean) ?? OUTLINE;

/** With more people than this in one zone they stand one to a line, each reason goes to the hover, and a filter opens over the board. */
const CROWD = 12;

/**
 * @typedef {object} Tile one portrait
 * @property {string} key who it is; the pick is kept by it
 * @property {string} zone the zone it stands in
 * @property {string} name
 * @property {string} [uuid] the actor the portrait drags, none for somebody nobody wrote down
 * @property {string} [img]
 * @property {string} [what] what they are, under the name of one who has no reason
 * @property {number} [heads] how many a portrait stands for, one unless it says
 * @property {string} [reason] why they stand there, under the name
 * @property {string} [careful] what is wrong, in words: marked with the careful sign
 * @property {boolean} [hidden] known to the Judge alone
 * @property {boolean} [missing] the actor is gone
 * @typedef {{id: string, icon: string, title: string, add?: object | null, empty?: string}} Zone `empty` is the word where nobody stands; `add` is a socket that takes newcomers (`document-socket.mjs`)
 */

/**
 * Whom each window has picked.
 * @type {WeakMap<object, string>}
 */
const picks = new WeakMap();

/**
 * The key a window has picked, or the first offered where that one is gone.
 * @param {object} app
 * @param {string[]} keys
 */
export function pickedOn(app, keys) {
  const now = picks.get(app) ?? "";
  return keys.includes(now) ? now : keys[0] ?? "";
}

/**
 * Pick somebody in a window.
 * @param {object} app
 * @param {string} key
 */
export const pickOn = (app, key) => picks.set(app, key);

/**
 * A board as its template reads it.
 * @param {{zones: Zone[], tiles: Tile[], picked: string}} board
 */
export function boardView({ zones, tiles, picked }) {
  const crowded = zones.some(({ id }) => tiles.filter(({ zone }) => zone === id).length > CROWD);
  return {
    crowded,
    zones: zones.map((zone) => {
      const own = tiles.filter((tile) => tile.zone === zone.id).map((tile) => ({
        ...tile, img: pictureOf(tile.img), on: tile.key === picked, line: [tile.reason, tile.what].find(Boolean), count: (tile.heads ?? 1) === 1 ? "" : `×${tile.heads}`, says: [tile.name, (tile.heads ?? 1) === 1 ? "" : `×${tile.heads}`, tile.what, tile.reason, tile.careful].filter(Boolean).join(", "),
      }));
      return { ...zone, tiles: own, crowded: own.length > CROWD, count: own.reduce((n, { heads = 1 }) => n + heads, 0) };
    }),
  };
}

/**
 * The words each window's filter holds, kept over its draws.
 * @type {WeakMap<object, string>}
 */
const filters = new WeakMap();

/** What a seat that may only read a board still presses: the pick, a link and the filter. */
const READER_CONTROLS = '[data-action="pickTile"], [data-action="openDoc"], [data-board-filter]';

/**
 * Give a reader back the board's own controls, which core disables with the rest of a form that is not theirs to edit.
 * @param {HTMLElement} root
 */
export function freeBoard(root) {
  for (const control of /** @type {NodeListOf<HTMLButtonElement | HTMLInputElement>} */ (root.querySelectorAll(READER_CONTROLS))) control.disabled = false;
}

/**
 * Wire a drawn board: a portrait drags its actor, and the filter hides whoever does not match.
 * @param {object} app the window
 * @param {HTMLElement} root
 */
export function bindBoard(app, root) {
  for (const tile of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(`.${MODULE_ID}-person[draggable="true"]`))) {
    tile.addEventListener("dragstart", (event) => {
      event.stopPropagation();
      event.dataTransfer?.setData("text/plain", JSON.stringify({ type: "Actor", uuid: tile.dataset["uuid"] }));
    });
  }
  const filter = /** @type {HTMLInputElement | null} */ (root.querySelector("[data-board-filter]"));
  if (!filter) return;
  const sift = () => {
    filters.set(app, filter.value);
    const wanted = filter.value.trim().toLocaleLowerCase();
    for (const tile of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(`.${MODULE_ID}-person`))) tile.hidden = !(tile.dataset["says"] ?? "").toLocaleLowerCase().includes(wanted);
  };
  // The sheet stores nothing of a search, so its form is not sent.
  filter.addEventListener("change", (event) => {
    event.stopPropagation();
  });
  filter.addEventListener("input", sift);
  filter.value = filters.get(app) ?? "";
  sift();
}

/**
 * The press on a portrait, or on a name that stands for one.
 * @this {{render: () => unknown}}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
export async function onPickTile(_event, target) {
  const key = /** @type {HTMLElement | null} */ (target.closest("[data-key]"))?.dataset["key"];
  if (!key) return;
  pickOn(this, key);
  await this.render();
}
