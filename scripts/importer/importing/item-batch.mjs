// @ts-check
/**
 * The items an import loop makes, held back and saved several at a time. Entries are worked one by one, in order,
 * both up to their create and after it, so each meets what it would meet were every item saved alone.
 */

/** @typedef {{keys: Set<string>, idle: () => void}} BatchEntry an entry begun and not ended; `idle` says it ended, or waits for its item */
/** @typedef {{data: unknown, unfinished: boolean | string}} ItemRow */
/** @typedef {ItemRow & {entry: BatchEntry, resolve: (doc: unknown) => void, reject: (error: unknown) => void}} WaitingItem */
/** @typedef {{add: (data: unknown, unfinished: boolean | string) => Promise<unknown>, write: () => Promise<void>}} StandingBatch */
/** @typedef {{clear: (keys: Iterable<string>) => Promise<void>, step: (keys: Iterable<string>, run: () => Promise<unknown>) => Promise<void>, drain: () => Promise<void>}} ItemBatch */

/** @type {StandingBatch | null} */
let standing = null;

/** The batch whose entry is being worked, which an item made now waits in, or null. */
export const standingBatch = () => standing;

/**
 * A batch for one loop. `step` works one entry, `clear` first saves what waits where an entry of the same keys is
 * among it, and `drain` saves everything: awaited before the loop pauses (`pausePoint`) and after its last entry.
 * An entry's failure is thrown once the others are saved.
 * @param {number} size how many items are saved at once
 * @param {(rows: ItemRow[]) => Promise<unknown[]>} save makes the items, a slot for each row, null where none was made
 * @returns {ItemBatch}
 */
export function newItemBatch(size, save) {
  /** @type {WaitingItem[]} */
  let waiting = [];
  /** @type {Map<BatchEntry, Promise<void>>} */
  const open = new Map();
  /** @type {unknown[]} */
  const failed = [];
  /** @type {BatchEntry | null} */
  let turn = null;

  /**
   * Lets one entry go on, until it ends or waits for its item.
   * @param {BatchEntry} entry
   * @param {() => void} go
   * @returns {Promise<void>}
   */
  const work = async (entry, go) => {
    const before = { standing, turn };
    standing = batch;
    turn = entry;
    /** @type {Promise<void>} */
    const idle = new Promise((resolve) => {
      entry.idle = resolve;
    });
    go();
    await idle;
    ({ standing, turn } = before);
  };

  /** @type {StandingBatch} */
  const batch = {
    add: (data, unfinished) =>
      new Promise((resolve, reject) => {
        const entry = /** @type {BatchEntry} */ (turn);
        waiting.push({ data, unfinished, entry, resolve, reject });
        entry.idle();
      }),
    async write() {
      const rows = waiting;
      waiting = [];
      if (rows.length === 0) return;
      /** @type {(row: WaitingItem, at: number) => void} */
      let settle;
      try {
        const docs = await save(rows);
        settle = ({ resolve }, at) => {
          resolve(docs[at] ?? null);
        };
      } catch (error) {
        settle = ({ reject }) => {
          reject(error);
        };
      }
      for (const [at, row] of rows.entries()) {
        await work(row.entry, () => {
          settle(row, at);
        });
      }
    },
  };

  /** @type {ItemBatch["drain"]} */
  const drain = async () => {
    while (waiting.length > 0 || open.size > 0) await (waiting.length > 0 ? batch.write() : Promise.all(open.values()));
    if (failed.length > 0) throw failed.splice(0)[0];
  };

  /** @type {ItemBatch["clear"]} */
  const clear = async (keys) => {
    const asked = [...keys];
    if ([...open.keys()].some((entry) => asked.some((key) => entry.keys.has(key)))) await drain();
  };

  /** @type {ItemBatch["step"]} */
  const step = async (keys, run) => {
    /** @type {BatchEntry} */
    const entry = { keys: new Set(keys), idle: () => undefined };
    const worked = async () => {
      // The entry is among the open ones before it can end.
      await Promise.resolve();
      try {
        await run();
      } catch (error) {
        failed.push(error);
      }
      open.delete(entry);
      entry.idle();
    };
    await work(entry, () => {
      open.set(entry, worked());
    });
    if (failed.length > 0 || waiting.length >= size) await drain();
  };

  return { clear, step, drain };
}
