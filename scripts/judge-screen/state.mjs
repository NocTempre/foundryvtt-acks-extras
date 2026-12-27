// @ts-check
/* global game */
/**
 * What the Judge's screen remembers. The world holds whether it is up, the art
 * its players' side shows, and the Judge's changes to a page; each Judge's own
 * browser holds the pages in the drawer, where its bar stands and how high, and the
 * roll mode the screen took the place of.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { PAGES } from "./blocks.mjs";

/** The prefix of the feature's words. */
export const LANG = "ACKS-JUDGESCREEN";

const KEYS = Object.freeze({ up: "judgeScreenUp", art: "judgeScreenArt", edits: "judgeScreenEdits", panels: "judgeScreenPanels", mode: "judgeScreenPriorMode", place: "judgeScreenPlace" });

/** How far up a player's window the art stands. */
export const HEIGHTS = Object.freeze(["low", "third", "half"]);

/** The pages a drawer opens on: the two of combat and the first of the dungeon. */
const OPENING = Object.freeze(Object.values({ combat: 3, combatThrows: 4, dungeon: 7 }));

/** @typedef {{chosen: string, shown: string, height: string}} ArtState `chosen` is the Judge's own picture, "" for the adventure's cover; `shown` is the one the players' windows draw */
/** @typedef {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>, register: (scope: string, key: string, data: object) => void}} SettingStore */

/** @returns {SettingStore} the game's settings, whose module keys are not in Foundry's setting types */
export const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/**
 * @param {string} key
 * @returns {unknown}
 */
const read = (key) => settingStore().get(MODULE_ID, key);

/**
 * @param {string} key
 * @param {unknown} value
 */
const write = (key, value) => settingStore().set(MODULE_ID, key, value);

/** @returns {boolean} whether the screen is up */
export const screenUp = () => read(KEYS.up) === true;

/** @param {boolean} up */
export const setScreenUp = (up) => write(KEYS.up, up);

/**
 * @param {unknown} value
 * @returns {string}
 */
const text = (value) => (typeof value === "string" ? value : "");

/** @returns {ArtState} */
export function artState() {
  const stored = read(KEYS.art);
  const { chosen, shown, height } = isRecord(stored) ? stored : {};
  return { chosen: text(chosen), shown: text(shown), height: HEIGHTS.includes(text(height)) ? text(height) : "third" };
}

/** @param {Partial<ArtState>} change */
export async function setArtState(change) {
  const before = artState();
  const after = { ...before, ...change };
  if (after.chosen !== before.chosen || after.shown !== before.shown || after.height !== before.height) await write(KEYS.art, after);
}

/** @returns {number[]} the page of each open panel, one at the least */
export function panelPages() {
  const stored = read(KEYS.panels);
  const pages = (Array.isArray(stored) ? /** @type {unknown[]} */ (stored) : []).map(Number).filter((page) => PAGES.includes(page));
  return pages.length > 0 ? pages : [...OPENING];
}

/** @param {number[]} pages */
export const setPanelPages = (pages) => write(KEYS.panels, pages);

/** @typedef {{left?: number, tall?: number}} SeatPlace where a hand put the drawer's bar, in pixels from the left, and how high its pages, as a share of the window; none where no hand did */

/** @returns {SeatPlace} */
export function seatPlace() {
  const stored = read(KEYS.place);
  const { left, tall } = isRecord(stored) ? stored : {};
  return { ...(Number.isFinite(left) ? { left: Number(left) } : {}), ...(Number.isFinite(tall) ? { tall: Number(tall) } : {}) };
}

/** @param {SeatPlace} change */
export const setSeatPlace = (change) => write(KEYS.place, { ...seatPlace(), ...change });

/** @returns {string} the roll mode this Judge had before the screen went up, "" with none kept */
export const priorMode = () => text(read(KEYS.mode));

/** @param {string} mode */
export const setPriorMode = (mode) => write(KEYS.mode, mode);

/** @returns {Record<string, unknown>} the saved throws, by id */
function edits() {
  const stored = read(KEYS.edits);
  return isRecord(stored) ? stored : {};
}

/** What an update names a saved throw by, its id last. */
const THROW_PATH = /^flags\.[^.]+\.[^.]+\.(?<id>.+)$/u;

/**
 * The holder of the changes saved from the screen's own boards, in the shape a
 * document keeps them (`lib/throw-dialog.mjs`): the world's setting stands in
 * for a document, since a page belongs to no actor.
 */
export const screenHolder = Object.freeze({
  /** @returns {boolean} */
  get isOwner() {
    return game.user.isGM;
  },
  /** @returns {Record<string, unknown>} */
  getFlag: () => edits(),
  /** @param {Record<string, unknown>} changes */
  update: async (changes) => {
    const throws = { ...edits() };
    for (const [path, value] of Object.entries(changes)) {
      const id = THROW_PATH.exec(path)?.groups?.["id"];
      if (!id) continue;
      const kept = isRecord(value) && "modifier" in value ? value : null;
      if (kept) throws[id] = kept;
      else Reflect.deleteProperty(throws, id);
    }
    await write(KEYS.edits, throws);
  },
});

/** @returns {string[]} the ids of the throws a Judge saved a change to */
export const changedIds = () => Object.keys(edits());

/**
 * Register the settings; call once at `init`.
 * @param {{onUp: () => void, onArt: () => void, onPages: () => void}} listeners
 */
export function registerState({ onUp, onArt, onPages }) {
  const store = settingStore();
  store.register(MODULE_ID, KEYS.up, { scope: "world", config: false, type: Boolean, default: false, onChange: onUp });
  store.register(MODULE_ID, KEYS.art, { scope: "world", config: false, type: Object, default: {}, onChange: onArt });
  store.register(MODULE_ID, KEYS.edits, { scope: "world", config: false, type: Object, default: {}, onChange: onPages });
  store.register(MODULE_ID, KEYS.panels, { scope: "client", config: false, type: Array, default: [...OPENING], onChange: onPages });
  store.register(MODULE_ID, KEYS.mode, { scope: "client", config: false, type: String, default: "" });
  store.register(MODULE_ID, KEYS.place, { scope: "client", config: false, type: Object, default: {} });
}
