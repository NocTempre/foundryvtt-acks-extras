// @ts-check
/**
 * What a seat's pages say went wrong while the books are imported, and which of it fails a walk: a validation failure
 * Foundry logs at any level, an error the module logs, an uncaught error, and a file of the module's own the server
 * refuses. `watchFaults` listens to a seat's browser context, and `verdict` judges what it heard. A walk fails on it
 * where an import ran (a job of the importer's progress bar began, or the file is one of `IMPORT_WALKS`); any other
 * walk carries it in its details. A fault is told by its kind, the file and line that logged it, field paths and ids,
 * never by its words, which can hold a book's: the seat's console, attached beside it, has those.
 *
 * This file imports nothing, so a script that opens a seat of its own reads the same faults (`seat.faults`).
 */

/** @typedef {"validation" | "error" | "uncaught" | "request"} Kind */
/** @typedef {{ kind: Kind, at: string, text: string, step: string, paths: string[], ids: string[] }} Fault `at` is where it was logged or the file refused, `step` the importer's job begun last, `text` the words, told by nobody. */
/** @typedef {{ kind: Kind, walk: string, match: RegExp, reason: string }} Expected A fault one walk brings about on purpose: `match` is held against `text`, or for a request against `at`. */

/** The walks that run a step of the import with no progress bar of its own, by file. */
export const IMPORT_WALKS = Object.freeze(["formation/door-window", "importer/book-connect"]);

/** @type {readonly Expected[]} The faults a walk brings about on purpose, each with its reason. */
export const EXPECTED = Object.freeze([]);

/** How many different faults a message lists, and how many fields of one. */
const [LISTED, FIELDS] = [40, 12];
/** How many validation failures a seat has read from their logged objects, and how long the reading may take once asked for. */
const [READ, READ_MS] = [300, 10_000];

/** @type {(url: string) => string} A logged address as the module's own path or the path on the server, with no origin. */
const placeOf = (url) => {
  try {
    const { pathname } = new URL(url);
    return decodeURIComponent(pathname).split("/modules/acks-extras/").at(-1) ?? "";
  } catch {
    return "";
  }
};

/** @type {(text: string) => string | null} The job a console line says the importer's progress bar began, or null. */
export const jobOf = (text) => /^acks-extras \| (?<job>.+): started(?: \(\d+\))?$/u.exec(text)?.groups?.["job"] ?? null;

/** @type {(type: string, text: string) => Kind | null} The kind of fault a console message is, or null. */
export function kindOf(type, text) {
  if (/\bDataModelValidation(?:Failure|Error)\b/u.test(text)) return "validation";
  return type === "error" && text.startsWith("acks-extras |") ? "error" : null;
}

/** @type {(status: number, url: string) => string | null} The module's own file a refused response was for, or null. */
export function refusedFile(status, url) {
  if (status < 400 || !/\/(?:modules\/acks-extras|acks-extras-books)\//u.test(url)) return null;
  return `${status} ${placeOf(url)}`;
}

/** @type {(text: string) => string[]} The ids of documents a text names in brackets or within a uuid. */
const idsOf = (text) => [...new Set([...text.matchAll(/(?<=[[.])[A-Za-z0-9]{16}(?=[\].\s]|$)/gu)].map(([id]) => id))];

/** @type {(text: string) => string[]} The field paths the lines of a validation error's own message begin with. */
const pathsOf = (text) => [...new Set([...text.matchAll(/(?<=^\s+)[\w.$-]+(?=:(?:\s|$))/gmu)].map(([field]) => field))];

/**
 * The paths of the fields a logged validation failure, or the error made of one, refused; none for anything else.
 * It runs in the page, so it reaches nothing outside itself.
 * @param {unknown} logged
 * @returns {string[]}
 */
export function failurePaths(logged) {
  /** @typedef {{ fields?: Record<string, unknown> | Map<string, unknown>, elements?: { id?: string | number, failure?: unknown }[] }} Failure */
  const held = /** @type {({ getFailure?: () => unknown, failure?: unknown } & Failure) | null | undefined} */ (logged);
  const root = /** @type {Failure | null | undefined} */ (typeof held?.getFailure === "function" ? held.getFailure() : held?.failure ?? held);
  if (!root?.fields && !root?.elements) return [];
  /** @type {string[]} */
  const paths = [];
  /** @type {(failure: Failure | null | undefined, at: string, depth: number) => void} */
  const walk = (failure, at, depth) => {
    const fields = failure?.fields instanceof Map ? [...failure.fields] : Object.entries(failure?.fields ?? {});
    const elements = Array.isArray(failure?.elements) ? failure.elements : [];
    if (depth > 12 || fields.length + elements.length === 0) paths.push(at || "the whole document");
    else {
      for (const [key, inner] of fields) walk(/** @type {Failure} */ (inner), at ? `${at}.${key}` : key, depth + 1);
      for (const { id, failure: inner } of elements) walk(/** @type {Failure} */ (inner), `${at}[${id ?? "?"}]`, depth + 1);
    }
  };
  walk(root, "", 0);
  return paths;
}

/** @type {(fault: Fault) => string} A fault in one line. */
function told({ kind, at, text, step, paths, ids }) {
  const what = { validation: "validation failure", error: "module error", uncaught: "uncaught error", request: "refused file" }[kind];
  const key = /\bstep[A-Z]\w*/u.exec(text)?.[0] ?? "";
  const more = paths.length > FIELDS ? ` and ${paths.length - FIELDS} more` : "";
  return [
    what, at && ` ${kind === "request" ? "" : "at "}${at}`, ids.length && `, document ${ids.join(", ")}`,
    paths.length && `, fields ${paths.slice(0, FIELDS).join(", ")}${more}`, (key || step) && ` (import step: ${[key, step].filter(Boolean).join(", ")})`,
  ].filter(Boolean).join("");
}

/**
 * Which of a test's faults fail it. The same line said again is counted, and past `LISTED` lines the rest are.
 * @param {{ faults: Fault[], imported: boolean }} heard what a seat heard during the test, and whether a job of the importer began in it
 * @param {string} walk the spec's file under `tools/e2e`, with no ending
 * @param {readonly Expected[]} [expected]
 * @returns {{ fails: boolean, lines: string[] }} `lines` tells every fault that is not expected; `fails` whether the walk ran an import
 */
export function verdict({ faults, imported }, walk, expected = EXPECTED) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const fault of faults) {
    if (expected.some((one) => one.walk === walk && one.kind === fault.kind && one.match.test(fault.kind === "request" ? fault.at : fault.text))) continue;
    const line = told(fault);
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  const lines = [...counts].map(([line, times]) => (times > 1 ? `${line}, ${times} times` : line));
  if (lines.length > LISTED) lines.splice(LISTED, Infinity, `${lines.length - LISTED} more faults`);
  return { fails: imported || IMPORT_WALKS.includes(walk), lines };
}

/**
 * Listen to every page of a seat's context from before its first script. `mark()` is the place now, and `since(n)`
 * what was heard from there, once the logged objects are read.
 * @param {import("@playwright/test").BrowserContext} context
 */
export function watchFaults(context) {
  /** @type {(Fault | null)[]} Every fault in order; a null is a job begun. */
  const heard = [];
  /** @type {Set<Promise<void>>} */
  const reading = new Set();
  let step = "";
  let read = 0;
  /** @type {(kind: Kind, at: string, text: string) => Fault} */
  const add = (kind, at, text) => {
    const fault = { kind, at, text, step, paths: kind === "validation" ? pathsOf(text) : [], ids: kind === "request" ? [] : idsOf(text) };
    heard.push(fault);
    return fault;
  };
  context.on("console", (message) => {
    const text = message.text();
    const job = jobOf(text);
    if (job) {
      step = job;
      heard.push(null);
    }
    const kind = kindOf(message.type(), text);
    if (!kind) return;
    const { url, lineNumber } = message.location();
    const fault = add(kind, url ? `${placeOf(url)}:${lineNumber}` : "", text);
    if (kind !== "validation" || ++read > READ) return;
    // A page that has gone answers for none of its objects: what the message's own words name stands.
    const asked = Promise.all(message.args().map((arg) => arg.evaluate(failurePaths).catch(() => []))).then((found) => {
      const paths = [...new Set(found.flat())];
      if (paths.length) fault.paths = paths;
      reading.delete(asked);
    });
    reading.add(asked);
  });
  context.on("weberror", (thrown) => {
    // A page may throw what is no error.
    const error = /** @type {Error | undefined} */ (thrown.error());
    const own = /(?<=\/modules\/acks-extras\/)[^\s?)]+:\d+(?=:\d)/u.exec(error?.stack ?? "")?.[0];
    add("uncaught", own ?? error?.name ?? "", error?.stack ?? "");
  });
  context.on("response", (response) => {
    const file = refusedFile(response.status(), response.url());
    if (file) add("request", file, "");
  });
  return {
    mark: () => heard.length,
    /** @type {(from: number) => Promise<{ faults: Fault[], imported: boolean }>} */
    since: async (from) => {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let late;
      await Promise.race([Promise.all(reading), new Promise((resolve) => {
        late = setTimeout(resolve, READ_MS);
      })]);
      clearTimeout(late);
      const part = heard.slice(from);
      return { faults: part.filter((one) => one !== null), imported: part.includes(null) };
    },
  };
}

/**
 * Hear a test out: called as it begins, it answers the call its end makes, which gives the lines that fail it. What a
 * test that ran no import heard goes into its details, where the reporter tells it and nothing fails.
 * The fixture that calls it is not typed, so what it takes is typed here.
 * @param {unknown} worker the worker's seats, by name in `open`; one the test opens is heard from its first page
 * @param {unknown} test the test's `TestInfo`
 * @returns {() => Promise<string[]>}
 */
export function hearing(worker, test) {
  const seats = /** @type {{ open: Map<string, { faults: ReturnType<typeof watchFaults> }> }} */ (worker);
  const info = /** @type {Pick<import("@playwright/test").TestInfo, "file" | "attach">} */ (test);
  const began = new Map([...seats.open].map(([name, { faults }]) => [name, faults.mark()]));
  const walk = /(?<=\/e2e\/).+(?=\.spec\.mjs$)/u.exec(info.file.replaceAll("\\", "/"))?.[0] ?? "";
  return async () => {
    /** @type {string[]} */
    const wrong = [];
    for (const [name, { faults }] of seats.open) {
      const { fails, lines } = verdict(await faults.since(began.get(name) ?? 0), walk);
      if (fails) wrong.push(...lines.map((line) => `${name}: ${line}`));
      else if (lines.length) await info.attach(`console-faults-${name}`, { body: lines.join("\n"), contentType: "text/plain" });
    }
    return wrong;
  };
}
