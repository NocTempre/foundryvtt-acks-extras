// @ts-check
/**
 * Serial queues on Foundry's `foundry.utils.Semaphore`: work that reads a
 * document, awaits, and writes it back runs one task at a time, each task
 * starting only after the one before it has settled. A task that throws
 * rejects to its own caller and the queue carries on. Where a queue is made at
 * module scope the Semaphore is created on first use, so importing a module
 * that owns a lane never needs `foundry` to be present.
 *
 * Two things differ from a bare `Semaphore(1).add`, and both keep what a hand
 * chain (`tail.then(task)`) always gave its callers:
 * - A task never starts inside the call that queued it: it starts a microtask
 *   later, so the code after the call runs first.
 * - The next task starts a microtask after the previous caller's own
 *   continuation (an `await`, a `.finally`) has been queued, so whatever the
 *   caller does the moment its promise settles runs before the next task.
 *
 * A task that queues work on its own lane waits on itself and never settles.
 */

/**
 * Queue `task` on `gate`: the Semaphore is handed a wrapper that yields once
 * before the task and runs `after` once the task has settled either way.
 * @template {unknown[]} A
 * @template R
 * @param {foundry.utils.Semaphore} gate a `Semaphore(1)`
 * @param {(...args: A) => R | PromiseLike<R>} task
 * @param {A} args
 * @param {() => void} [after]
 * @returns {Promise<R>} the task's own result or rejection
 */
function enter(gate, task, args, after) {
  return gate.add(async () => {
    await Promise.resolve();
    try {
      return await task(...args);
    } finally {
      after?.();
    }
  });
}

/**
 * One serial queue. The returned function queues `task(...args)` and answers
 * its result.
 *
 * @returns {<A extends unknown[], R>(task: (...args: A) => R | PromiseLike<R>, ...args: A) => Promise<R>}
 */
export function serialLane() {
  /** @type {foundry.utils.Semaphore | null} */
  let gate = null;
  return (task, ...args) => {
    gate ??= new foundry.utils.Semaphore(1);
    return enter(gate, task, args);
  };
}

/**
 * Serial queues by key: tasks on one key run one at a time, tasks on different
 * keys run side by side. A key is any Map key (a string, or a document held by
 * identity), and its queue is dropped once nothing is queued or running on it.
 * The returned function queues `task(...args)` under a key and answers its
 * result; its `size` is the number of keys holding work.
 *
 * @returns {(<A extends unknown[], R>(key: unknown, task: (...args: A) => R | PromiseLike<R>, ...args: A) => Promise<R>) & {readonly size: number}}
 */
export function keyedLanes() {
  /** @type {Map<unknown, { gate: foundry.utils.Semaphore, count: number }>} */
  const lanes = new Map();
  /**
   * @template {unknown[]} A
   * @template R
   * @param {unknown} key
   * @param {(...args: A) => R | PromiseLike<R>} task
   * @param {A} args
   * @returns {Promise<R>}
   */
  const queue = (key, task, ...args) => {
    let lane = lanes.get(key);
    if (!lane) {
      lane = { gate: new foundry.utils.Semaphore(1), count: 0 };
      lanes.set(key, lane);
    }
    lane.count += 1;
    return enter(lane.gate, task, args, () => {
      lane.count -= 1;
      if (!lane.count && lanes.get(key) === lane) lanes.delete(key);
    });
  };
  return /** @type {typeof queue & { readonly size: number }} */ (Object.defineProperty(queue, "size", { get: () => lanes.size }));
}
