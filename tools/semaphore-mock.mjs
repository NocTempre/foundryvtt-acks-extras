/**
 * `foundry.utils.Semaphore` for suites that run code queued on `lib/lanes.mjs`:
 * the same queue Foundry's `common/utils/semaphore.mjs` keeps. A task starts
 * at once when a slot is free, else waits its turn, and a task that throws
 * rejects its own promise and frees the slot for the next.
 */
export class Semaphore {
  constructor(max = 1) {
    this.max = max;
  }

  #queue = [];

  #active = 0;

  get remaining() {
    return this.#queue.length;
  }

  get active() {
    return this.#active;
  }

  add(fn, ...args) {
    return new Promise((resolve, reject) => {
      this.#queue.push([fn, args, resolve, reject]);
      this.#try();
    });
  }

  clear() {
    this.#queue = [];
  }

  async #try() {
    if (this.#active === this.max || !this.remaining) return false;
    const [fn, args, resolve, reject] = this.#queue.shift();
    this.#active += 1;
    try {
      resolve(await fn(...args));
    } catch (error) {
      reject(error);
    }
    this.#active -= 1;
    return this.#try();
  }
}
