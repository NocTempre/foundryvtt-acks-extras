// @ts-check
/**
 * What a committed suite counts and says of its own run: Node's `assert`, with
 * each check counted and each case named. The counts are live, so a suite reads
 * `passed` and `failed` at its end. A check that fails throws and ends the
 * suite, except `softHolds` and `softSame`, which say so and count into
 * `failed`: a suite that uses them ends on it.
 */
import assert from "node:assert/strict";

/** The checks and cases that held so far. */
export let passed = 0;
/** What `softHolds` and `softSame` found wrong so far. */
export let failed = 0;

/** @type {[string, () => unknown][]} The cases `queue` holds for `runQueued`. */
const queued = [];

/** @type {(detail: unknown) => string} */
const told = (detail) => (typeof detail === "string" ? detail : JSON.stringify(detail));

/**
 * Counts a case that already held, and names it.
 * @param {string} name
 */
export function tally(name) {
  passed++;
  console.log(`ok   ${name}`);
}

/**
 * Runs one case and names it. A case that answers a promise is refused: nothing would wait for its checks.
 * @param {string} name
 * @param {() => unknown} run
 */
export function test(name, run) {
  runCase(name, run);
}

/**
 * @param {string} name
 * @param {() => unknown} run
 */
function runCase(name, run) {
  try {
    if (run() instanceof Promise) throw new TypeError("this case is async: run it with `await testAsync`");
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
  tally(name);
}

/**
 * Runs one case to its end and names it.
 * @param {string} name
 * @param {() => unknown} run
 */
export async function testAsync(name, run) {
  try {
    await run();
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
  tally(name);
}

/**
 * `testAsync` for a suite that sets its world back round every case.
 * @param {() => unknown} before
 * @param {(name: string) => unknown} [after]
 */
export const testRound = (before, after) => (/** @type {string} */ name, /** @type {() => unknown} */ run) => testAsync(name, async () => {
  before();
  await run();
  after?.(name);
});

/**
 * Checks that a value holds, its name first.
 * @param {string} label
 * @param {unknown} value
 * @param {unknown} [detail]  said after the label where the check fails
 */
export function holds(label, value, detail = "") {
  assert.ok(value, detail ? `${label} — ${told(detail)}` : label);
  passed++;
}

/**
 * Checks two values strictly and deeply equal, their name first.
 * @param {string} label
 * @param {unknown} got
 * @param {unknown} want
 */
export function same(label, got, want) {
  assert.deepStrictEqual(got, want, label);
  passed++;
}

/**
 * `holds`, its name last.
 * @param {unknown} value
 * @param {string} [label]
 */
export function holdsThat(value, label) {
  assert.ok(value, label);
  passed++;
}

/**
 * `same`, its name last.
 * @param {unknown} got
 * @param {unknown} want
 * @param {string} [label]
 */
export function sameAs(got, want, label) {
  assert.deepStrictEqual(got, want, label);
  passed++;
}

/**
 * Checks that a promise is refused, for the reason given.
 * @param {() => Promise<unknown>} run
 * @param {RegExp | ((error: Error & {kind?: string, status?: number}) => boolean)} [why]
 */
export async function refuses(run, why) {
  await (why ? assert.rejects(run, why) : assert.rejects(run));
  passed++;
}

/**
 * Checks that a call throws, for the reason given.
 * @param {() => unknown} run
 * @param {RegExp} why
 */
export function throwsAs(run, why) {
  assert.throws(run, why);
  passed++;
}

/**
 * `holds` for a suite that lists every fault before it ends.
 * @param {string} label
 * @param {unknown} value
 * @param {unknown} [detail]
 */
export function softHolds(label, value, detail = "") {
  if (value) {
    passed++;
    return;
  }
  console.error(`FAIL ${label}${detail ? ` — ${told(detail)}` : ""}`);
  failed++;
}

/**
 * Compares two values as JSON, for a suite that lists every fault before it ends.
 * @param {string} label
 * @param {unknown} got
 * @param {unknown} want
 */
export function softSame(label, got, want) {
  const [g, w] = [JSON.stringify(got), JSON.stringify(want)];
  if (g === w) {
    passed++;
    return;
  }
  console.error(`FAIL ${label}\n  got:  ${g}\n  want: ${w}`);
  failed++;
}

/**
 * `test`, its name last.
 * @param {() => unknown} run
 * @param {string} name
 */
export function testThat(run, name) {
  runCase(name, run);
}

/**
 * `test` for a suite that sets its world back round every case.
 * @param {() => unknown} before
 * @param {() => unknown} [after]
 */
export const testAround = (before, after) => (/** @type {string} */ name, /** @type {() => unknown} */ run) => {
  runCase(name, () => {
    before();
    run();
    after?.();
  });
};

/**
 * Holds a case for `runQueued`.
 * @param {string} name
 * @param {() => unknown} run
 */
export function queue(name, run) {
  queued.push([name, run]);
}

/**
 * Runs the queued cases in turn, each to its end whatever the others did, and exits 1 where one failed.
 * @param {string} suite  the suite's name, for the closing line
 */
export async function runQueued(suite) {
  let bad = 0;
  for (const [name, run] of queued) {
    try {
      await run();
      tally(name);
    } catch (error) {
      bad++;
      console.error(`FAIL ${name}\n      ${error instanceof Error ? error.stack : String(error)}`);
    }
  }
  console.log(`\n${suite}: ${queued.length - bad}/${queued.length} passed`);
  if (bad) process.exit(1);
}

/** @typedef {(check: (what: string, ok: unknown, detail?: unknown) => void) => void} CollectedCase */

/**
 * The `check` of a case that goes on past a failure: what did not hold is added to `problems`.
 * @param {string[]} problems
 * @returns {Parameters<CollectedCase>[0]}
 */
export const faultsInto = (problems) => (what, ok, detail = "") => {
  if (!ok) problems.push(`${what}${detail ? `\n      ${told(detail).trim().replaceAll("\n", "\n      ")}` : ""}`);
};

/**
 * A runner whose cases go on past a check that fails and say every one that did; whether each held is added to `results`.
 * @param {boolean[]} results
 * @returns {(name: string, body: CollectedCase) => void}
 */
export const collecting = (results) => (name, body) => {
  /** @type {string[]} */
  const problems = [];
  try {
    body(faultsInto(problems));
  } catch (error) {
    problems.push(`threw: ${error instanceof Error ? error.stack ?? error.message : told(error)}`);
  }
  results.push(problems.length === 0);
  console.log(problems.length ? `FAIL ${name}\n  ${problems.join("\n  ")}` : `ok   ${name}`);
};

/**
 * Runs `run` and then `after`, once a promise it answers has ended, whether or not it threw.
 * @param {() => unknown} after
 * @param {() => unknown} run
 * @returns {unknown} what `run` answers
 */
export function until(after, run) {
  let waits = false;
  try {
    const answer = run();
    waits = answer instanceof Promise;
    return answer instanceof Promise ? answer.finally(after) : answer;
  } finally {
    if (!waits) after();
  }
}

/**
 * Runs `run` while `target` holds `values`, then gives back what stood there: a key that was not there goes again.
 * @param {unknown} target
 * @param {Record<string, unknown>} values
 * @param {() => unknown} run
 * @returns {unknown} what `run` answers
 */
export function holding(target, values, run) {
  const holder = /** @type {object} */ (target);
  const held = Object.keys(values).map((key) => ({ key, was: Object.getOwnPropertyDescriptor(holder, key) }));
  Object.assign(holder, values);
  return until(() => {
    for (const { key, was } of held) {
      if (was) Object.defineProperty(holder, key, was);
      else Reflect.deleteProperty(holder, key);
    }
  }, run);
}

/**
 * Puts the globals of `prior` back, one that was not there gone again.
 * @param {Record<string, unknown>} prior
 */
export function putBack(prior) {
  for (const [key, value] of Object.entries(prior)) {
    if (value === undefined) Reflect.deleteProperty(globalThis, key);
    else Reflect.set(globalThis, key, value);
  }
}

/**
 * Runs `run` and keeps the warnings it writes to the console.
 * @template T
 * @param {() => T | Promise<T>} run
 */
export async function warnedOf(run) {
  /** @type {unknown[][]} */
  const warned = [];
  const value = /** @type {T} */ (await holding(console, { warn: (/** @type {unknown[]} */ ...args) => warned.push(args) }, run));
  return { value, warned };
}
