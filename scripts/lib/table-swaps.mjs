// @ts-check
/* global fromUuid, fromUuidSync, game */
/**
 * The rules tables a Judge has put another table in place of: a world setting of
 * `{key, uuid}` rows, `key` a codec key (`<docId>.<tableId>`), or one part's of a
 * table kept as several documents (`<docId>.<tableId>.<part>`). The registry's
 * source (`location/table-source.mjs`) decodes the other table where one is
 * named, so every reader of the table follows and none knows of the swap. A
 * swapped table that is gone, or no longer holds the columns its readers need,
 * reads as the imported one. The imported table is never written. A board's
 * "Roll once" puts a table in for one press on this client alone (`withSwap`).
 */
import { MODULE_ID } from "./constants.mjs";
import { codecFor, columnsOf, columnsOfCodec, MISSING_KEY, parseTableId, sameColumn } from "./table-codecs.mjs";

/** @typedef {{key: string, uuid: string}} SwapRow */
/** @typedef {{uuid: string, name?: string, flags?: unknown, toObject: () => {name: string, results: import("./table-codecs.mjs").ResultData[], flags?: Record<string, {cookbook?: {cite?: string}}>}}} SwapTable */

const SETTING = "tableSwaps";
/** The world's settings, which the system's types know only core's keys of. */
const worldSettings = () => /** @type {{register: (space: string, key: string, data: object) => void, get: (space: string, key: string) => unknown, set: (space: string, key: string, value: unknown) => Promise<unknown>}} */ (/** @type {unknown} */ (game.settings));

/** @type {Map<string, string>} */
let swaps = new Map();
/** @type {Map<string, {swap: Swap, uuid: string}>} What a press in hand reads instead, on this client alone. */
const trials = new Map();
/** @type {(keys: string[], written: boolean) => Promise<unknown>} */
let reread = (keys, written) => Promise.resolve([keys, written]);
/** @type {Promise<unknown>} The re-read the last change of the setting began. */
let rereading = Promise.resolve();

const mapOf = (/** @type {unknown} */ rows) => new Map((Array.isArray(rows) ? /** @type {SwapRow[]} */ (rows) : []).map(({ key, uuid }) => [key, uuid]));

/**
 * Register the setting; call once at `init`, before a table is read.
 * @param {(keys: string[], written: boolean) => Promise<unknown>} read reads again the tables whose swap changed, on every client where the change was `written`
 */
export function startTableSwaps(read) {
  reread = read;
  const settings = worldSettings();
  settings.register(MODULE_ID, SETTING, {
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: (/** @type {unknown} */ rows) => {
      const next = mapOf(rows);
      const moved = [...new Set([...swaps.keys(), ...next.keys()])].filter((key) => swaps.get(key) !== next.get(key));
      swaps = next;
      rereading = reread(moved, true).catch(console.error);
    },
  });
  swaps = mapOf(settings.get(MODULE_ID, SETTING));
}

/** The uuid of the table the world reads in place of a codec key's, "" where the imported one stands or the other is gone. */
function kept(/** @type {string} */ key) {
  const uuid = swaps.get(key) ?? "";
  return uuid && fromUuidSync(/** @type {never} */ (uuid)) ? uuid : "";
}

/** The uuid the world reads a codec key's table from, "" for the imported one. */
export const worldTableOf = kept;

/** The codec keys a table is put in place of. */
export const keysSwappedTo = (/** @type {string} */ uuid) => [...swaps].filter(([, held]) => held === uuid).map(([key]) => key);

/**
 * Whether a table has every column the readers of a codec key need, as a copy of the imported table has.
 * @param {string} key
 * @param {{documentName?: string, flags?: unknown}} table
 */
export function fitsKey(key, table) {
  const codec = codecFor(parseTableId(key)?.key ?? "");
  if (!codec || (table.documentName ?? "RollTable") !== "RollTable") return false;
  const own = columnsOf(table);
  const later = new Set([MISSING_KEY, ...(codec.later ?? [])]);
  return columnsOfCodec(codec, table).every((column) => later.has(column.key) || own.some((held) => sameColumn(held, column)));
}

/**
 * The data of the table put in place of a codec key's, null where the imported one is to be read.
 * @param {string} key
 */
export async function swappedTable(key) {
  const uuid = trials.get(key)?.uuid ?? kept(key);
  if (!uuid) return null;
  const table = /** @type {SwapTable | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid)).catch(() => null)));
  return table && fitsKey(key, table) ? table.toObject() : null;
}

/**
 * What one press puts in place of the tables it rolls on: held by the press
 * alone until `begin`, which makes this client read by it, and `end`; `keep`
 * writes it for the world.
 */
class Swap {
  /** @type {Map<string, string>} */
  #picked = new Map();
  /** How many readers hold this press's tables: its board while it draws, and the press itself. */
  #held = 0;

  /** The uuid a codec key's table is read from by this press, "" for the imported one. */
  picked(/** @type {string} */ key) {
    return this.#picked.get(key) ?? kept(key);
  }

  /** Whether this press reads a codec key's table otherwise than the world does. */
  pending(/** @type {string} */ key) {
    return this.picked(key) !== kept(key);
  }

  /**
   * @param {string} key
   * @param {string} uuid "" for the imported table
   */
  pick(key, uuid) {
    this.#picked.set(key, uuid);
  }

  /** Read by this press's tables on this client from now. */
  async begin() {
    this.#held += 1;
    const moved = [...this.#picked.keys()].filter((key) => this.pending(key));
    for (const key of moved) trials.set(key, { swap: this, uuid: this.picked(key) });
    await reread(moved, false);
  }

  /** Read again as the world does, once nothing else of this press reads by it: a board still drawing leaves the press its tables. */
  async end() {
    this.#held = Math.max(0, this.#held - 1);
    if (this.#held > 0) return;
    const mine = [...trials].filter(([, { swap }]) => swap === this).map(([key]) => key);
    for (const key of mine) trials.delete(key);
    await reread(mine, false);
  }

  /** Write what was picked, for every later roll in the world. */
  async keep() {
    if ([...this.#picked.keys()].every((key) => !this.pending(key))) return;
    const next = new Map([...swaps, ...this.#picked]);
    await worldSettings().set(MODULE_ID, SETTING, [...next].filter(([, uuid]) => uuid).map(([key, uuid]) => ({ key, uuid })));
    await rereading;
  }
}

/**
 * Put a table in place of a codec key's for the whole world, or the imported one back.
 * @param {string} key
 * @param {string} uuid "" for the imported table
 */
export async function swapForWorld(key, uuid) {
  const swap = new Swap();
  swap.pick(key, uuid);
  await swap.keep();
}

/** @typedef {Swap} TableSwap */
/** @typedef {{keys: string[], swap: Swap, fits?: (key: string, table: SwapTable) => boolean}} BoardTables The codec keys a press rolls on, what the press puts in their place, and what else a table must hold, where its words are ones the module reads. */

/**
 * Run a press that may roll on tables put in for it alone: what its board picked is read until the press is done.
 * @template T
 * @param {(swap: Swap) => Promise<T>} press
 * @returns {Promise<T>}
 */
export async function withSwap(press) {
  const swap = new Swap();
  try {
    return await press(swap);
  } finally {
    await swap.end();
  }
}
