// @ts-check
/* global game, indexedDB, localStorage, performance */
/**
 * What this browser keeps of the reader's own books between page loads: where
 * each one is, and its bytes across a reload. The importer reads and fills
 * both; the sweep and the stamp run on every page load, with no importer.
 */
import { MODULE_ID } from "./constants.mjs";

/** The client setting of the refresh bridge's window, in seconds. */
export const SETTING_REFRESH_CACHE = "refreshCacheSeconds";

/** The client setting that hides the first-run question on this seat. */
export const SETTING_DISMISSED = "gettingStartedDismissed";

/** The key the remembered parent folder stands under, which is no book. */
export const DIR_KEY = "__folder__";

/**
 * Where each book lives ON THIS SEAT, so the next session can offer to reopen
 * it. The location persists on the seat, never the file. A shelved book's
 * parsed text is the world's, on the server (`parsed-book.mjs`), not the seat's.
 *
 * Three kinds, one per way a seat can reach its own PDF:
 *
 *   handle  a FileSystemFileHandle (Chromium on a secure origin). Reopens after
 *           the one permission click browsers require per page load.
 *   url     a path this seat can fetch (a copy staged on the host). The only
 *           kind that reconnects with no gesture.
 *   file    the identity of a file picked through <input type="file"> (name,
 *           size, mtime). No browser reopens it from storage, so it is a
 *           reminder: on join the exact file is named and a picker offered. It
 *           is the only kind available where the File System Access API is
 *           absent (an insecure origin, Firefox).
 */
export const IDB_STORE = "bookHandles"; // every remembered book lives here; renaming it strands them
export const IDB_BYTES = "bookBytes"; // refresh bridge only — swept on every join, see below
const IDB_VERSION = 2; // never lowered: opening below a seat's stored version throws

/**
 * This seat's store, both of its shelves made.
 * @returns {Promise<IDBDatabase>}
 */
export function idb() {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open(MODULE_ID, IDB_VERSION);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      // Additive and guarded per store: an existing bookHandles store survives untouched.
      for (const name of [IDB_STORE, IDB_BYTES]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    rq.onsuccess = () => {
      resolve(rq.result);
    };
    rq.onerror = () => {
      reject(rq.error ?? new Error(MODULE_ID));
    };
  });
}

/**
 * Runs one request on a store of this seat.
 * @template T
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest<T>} fn
 * @param {string} [store]
 * @returns {Promise<T>}
 */
export async function idbOp(mode, fn, store = IDB_STORE) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const rq = fn(tx.objectStore(store));
    tx.oncomplete = () => {
      resolve(rq.result);
    };
    tx.onerror = () => {
      reject(tx.error ?? new Error(MODULE_ID));
    };
  });
}

/**
 * The refresh bridge: the bytes of an open book are cached across a page
 * reload, and only across the reload. Where no browser hands a picked file back
 * from storage (an insecure origin, Firefox), a reload would otherwise cost a
 * trip through the file picker per book.
 *
 *   • while a page with books open is alive it stamps the clock every 20s, and
 *     once more as it goes away;
 *   • the next page load compares that stamp against the moment IT started.
 *     Inside the window (`SETTING_REFRESH_CACHE`) the cached bytes are reopened
 *     with no gesture;
 *   • outside it, the bytes are deleted before anything else happens and the
 *     seat goes through the normal reconnect gesture.
 *
 * The stamp lives in localStorage, because it is written from `pagehide`, where
 * an async IndexedDB transaction never commits. The comparison is against
 * `performance.timeOrigin` (when this document started), not the time this code
 * runs, so the window measures how long the seat was away and not Foundry's boot.
 * Forget Books empties the cache.
 * See docs/importer/DECISIONS.md, "The refresh bridge: bytes may cross a reload, and nothing longer (2026-07-29)".
 */
const CACHE_HEARTBEAT_MS = 20_000;
const STAMP_KEY = "acks-extras.bridgeTouched";
/** How far ahead of this document a stamp may sit before it means clock drift. */
const CLOCK_TOLERANCE_MS = 5000;

/** This module's settings, whose names Foundry's types do not hold. */
const ownSettings = () => /** @type {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>, register: (scope: string, key: string, data: object) => void}} */ (/** @type {unknown} */ (game.settings));

/** Configured bridge window in ms; 0 (or an unregistered setting) disables it. */
export function cacheWindowMs() {
  try {
    return Math.max(0, Number(ownSettings().get(MODULE_ID, SETTING_REFRESH_CACHE)) || 0) * 1000;
  } catch {
    return 0; // called before init registered it — treat as off rather than throw
  }
}

/** @type {(bookId: unknown, blob: unknown) => Promise<unknown>} */
export const bytesPut = (bookId, blob) => idbOp("readwrite", (s) => s.put(blob, String(bookId)), IDB_BYTES);
/** @type {(bookId: unknown) => Promise<Blob | undefined>} */
export const bytesGet = (bookId) => idbOp("readonly", (s) => s.get(String(bookId)), IDB_BYTES);
export const bytesClear = () => idbOp("readwrite", (s) => s.clear(), IDB_BYTES);
/**
 * The stamp, read synchronously (see the refresh bridge note). A profile with
 * storage blocked throws on access, and a bridge that cannot stamp never hits.
 */
export function stampGet() {
  try {
    return Number(localStorage.getItem(STAMP_KEY)) || 0;
  } catch {
    return 0;
  }
}
/** @param {number} at */
export function stampPut(at) {
  try {
    localStorage.setItem(STAMP_KEY, String(at));
  } catch {
    /* storage blocked or full: the bridge just misses */
  }
}
/**
 *
 */
export function stampClear() {
  try {
    localStorage.removeItem(STAMP_KEY);
  } catch {
    /* nothing to do */
  }
}

/**
 * Drop the bridge unless the last page died inside the window. Runs before
 * anything else on join, so a real session gap can never read stale bytes.
 */
async function sweepCache() {
  const windowMs = cacheWindowMs();
  const stamp = stampGet();
  // How long the seat was away: the old page's last stamp to this document's start.
  const away = performance.timeOrigin - stamp;
  // An ordinary reload yields a gap a few milliseconds negative; only a stamp
  // far ahead of this document means the clock moved.
  const skewed = away < -CLOCK_TOLERANCE_MS;
  if (windowMs && stamp && !skewed && away <= windowMs) {
    console.info(
      `${MODULE_ID} | page was away ${Math.max(0, away / 1000).toFixed(1)}s (window ${windowMs / 1000}s) — books open at the time are restored without a gesture.`,
    );
    return true;
  }
  if (stamp) {
    console.info(
      `${MODULE_ID} | refresh bridge expired — page was away ${(away / 1000).toFixed(1)}s, window is ${windowMs / 1000}s${skewed ? " (stamp is in the future — clock changed?)" : ""}. Books come back through the reconnect dialog.`,
    );
  }
  await bytesClear().catch((/** @type {unknown} */ error) => {
    console.debug(`${MODULE_ID} | expired refresh-bridge bytes could not be cleared`, error);
  },
  );
  stampClear();
  return false;
}

/** @type {ReturnType<typeof setInterval> | null} */
let heartbeat = null;

/** Whether this page has books to bring across a reload. */
let holding = () => false;

/**
 * Keeps the stamp current while this page is alive and books are open, so the
 * window is measured from the last heartbeat and not from the connect. A later
 * call replaces the question the one timer asks.
 * @param {() => boolean} holdsBooks whether this page has books to bring across a reload
 */
export function startCacheHeartbeat(holdsBooks) {
  holding = holdsBooks;
  if (heartbeat) return;
  const touch = () => {
    if (!holding() || !cacheWindowMs()) return;
    stampPut(Date.now());
  };
  heartbeat = setInterval(touch, CACHE_HEARTBEAT_MS);
  // pagehide covers reload, navigation, tab close and the back/forward cache;
  // its write must be synchronous.
  window.addEventListener("pagehide", touch);
  // pagehide is not guaranteed on mobile; hidden is the last moment such a page
  // is certain to get.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") touch();
  });
  touch();
}

/** @type {Promise<void> | null} */
let started = null;

/**
 * Sweeps the bridge and keeps it stamped, once a page load: whoever asks first,
 * the join or the importer, and before either reads a byte. Bytes that crossed
 * the reload stay bridged while the page lives, opened again or not.
 * @returns {Promise<void>}
 */
export function startSeatBooks() {
  started ??= sweepCache().then((kept) => {
    startCacheHeartbeat(() => kept);
  });
  return started;
}

/**
 * The books this seat remembers a place for.
 * @returns {Promise<string[]>} book ids; none where the browser keeps nothing
 */
export async function rememberedBooks() {
  const keys = await idbOp("readonly", (s) => s.getAllKeys()).catch(() => /** @type {IDBValidKey[]} */ ([]));
  return keys.map(String).filter((key) => key !== DIR_KEY);
}

/** Whether this seat asked not to be shown the first-run question. */
export const gettingStartedDismissed = () => Boolean(ownSettings().get(MODULE_ID, SETTING_DISMISSED));

/** Hides the first-run question on this seat. */
export const dismissGettingStarted = () => ownSettings().set(MODULE_ID, SETTING_DISMISSED, true);

/** Registers this seat's two book settings. Called once, at `init`. */
export function registerSeatBookSettings() {
  const settings = ownSettings();
  // The importer's settings keep their names, so what a seat chose still holds.
  settings.register(MODULE_ID, SETTING_REFRESH_CACHE, {
    name: "ACKS-IMPORTER.cache.settingName",
    hint: "ACKS-IMPORTER.cache.settingHint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0, max: 300, step: 10 },
    default: 60,
    onChange: (/** @type {number} */ value) => {
      // Turning it off clears the cached bytes now, not at the next join.
      if (value) return;
      bytesClear().catch((/** @type {unknown} */ error) => {
        console.warn(`${MODULE_ID} | bridged book bytes could not be cleared after disabling the refresh bridge`, error);
      });
      stampClear();
    },
  });
  settings.register(MODULE_ID, SETTING_DISMISSED, {
    name: "ACKS-IMPORTER.gs.settingName",
    hint: "ACKS-IMPORTER.gs.settingHint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
  });
}
