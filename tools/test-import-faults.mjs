// @ts-check
/**
 * What `tools/e2e/import-faults.mjs` makes of what a seat's pages say: which console lines, errors and responses are
 * faults of an import, the field paths read from a logged failure, and which walks fail on them. A context of plain
 * objects stands in for the browser's; what a real page logs only a walk shows.
 */
import { EventEmitter } from "node:events";
import { failurePaths, hearing, jobOf, kindOf, refusedFile, verdict, watchFaults } from "./e2e/import-faults.mjs";
import { holds, passed, same, testAsync, test } from "./suite.mjs";

const HOST = "http://world.test";
const OWN = `${HOST}/modules/acks-extras/scripts/importer/a.mjs`;
const failure = { fields: { name: { fields: {}, elements: [] }, system: { fields: { hp: { fields: { max: {} } } } }, items: { elements: [{ id: "abcdefghijklmnop", name: "a book's words", failure: { fields: { img: {} } } }] } }, elements: [] };
const PATHS = ["name", "system.hp.max", "items[abcdefghijklmnop].img"];

test("a console line is a fault by what it logs, not by its level alone", () => {
  for (const level of ["error", "warning", "log", "debug"]) same(level, kindOf(level, "DataModelValidationFailure"), "validation");
  same("the error made of one", kindOf("warning", "acks-extras | x DataModelValidationError: Item [a]"), "validation");
  same("a module error", kindOf("error", "acks-extras | getting started: stepSpells Error: x"), "error");
  same("a module warning", kindOf("warning", "acks-extras | x"), null);
  same("another's error", kindOf("error", "Failed to load resource"), null);
});

test("a refused file is a fault where it is the module's own", () => {
  same("a saved text", refusedFile(404, `${HOST}/acks-extras-books/parsed/rr-1.json?v=2`), "404 /acks-extras-books/parsed/rr-1.json");
  same("a script, with a route prefix", refusedFile(500, `${HOST}/vtt/modules/acks-extras/scripts/a.mjs`), "500 scripts/a.mjs");
  same("one served", refusedFile(200, OWN), null);
  same("another's file", refusedFile(404, `${HOST}/icons/a.webp`), null);
});

test("a failure names every field it refused, however it is wrapped", () => {
  same("the failure", failurePaths(failure), PATHS);
  same("the error made of it", failurePaths({ getFailure: () => failure }), PATHS);
  same("fields in a map", failurePaths({ fields: new Map([["name", {}]]) }), ["name"]);
  same("the document whole", failurePaths({ fields: {}, elements: [] }), ["the whole document"]);
  for (const other of ["text", null, 3, { a: 1 }, undefined]) same("no failure", failurePaths(other), []);
});

test("a progress bar's first line names the job", () => {
  same("counted", jobOf("acks-extras | Importing spells: started (12)"), "Importing spells");
  same("not counted", jobOf("acks-extras | Repairing: started"), "Repairing");
  same("another line", jobOf("acks-extras | Importing spells: done"), null);
});

/** @type {import("./e2e/import-faults.mjs").Fault} */
const fault = { kind: "error", at: "scripts/a.mjs:4", text: "acks-extras | getting started: stepSpells a book's words", step: "Importing spells", paths: [], ids: [] };

test("a walk fails where it ran an import, and tells no logged words", () => {
  const line = "module error at scripts/a.mjs:4 (import step: stepSpells, Importing spells)";
  same("an import", verdict({ faults: [fault, fault], imported: true }, "a/b"), { fails: true, lines: [`${line}, 2 times`] });
  same("no import", verdict({ faults: [fault], imported: false }, "a/b"), { fails: false, lines: [line] });
  same("a walk that is named", verdict({ faults: [fault], imported: false }, "importer/book-connect").fails, true);
  const many = verdict({ faults: Array.from({ length: 50 }, (_, i) => ({ ...fault, at: `a:${i}` })), imported: true }, "a/b").lines;
  same("the rest are counted", [many.length, many.at(-1)], [41, "10 more faults"]);
});

test("a fault is expected in its own walk alone, by its kind and its words", () => {
  /** @type {import("./e2e/import-faults.mjs").Expected[]} */
  const expected = [{ kind: "error", walk: "a/b", match: /stepSpells/u, reason: "the walk refuses the step" }];
  const left = (/** @type {Partial<typeof fault>} */ change, walk = "a/b") => verdict({ faults: [{ ...fault, ...change }], imported: true }, walk, expected).lines.length;
  same("left", [left({}), left({}, "a/c"), left({ kind: "uncaught" }), left({ text: "acks-extras | x" })], [0, 1, 1, 1]);
});

await testAsync("a seat's context is heard in order, and its logged objects are read", async () => {
  const context = new EventEmitter();
  const heard = watchFaults(/** @type {import("@playwright/test").BrowserContext} */ (/** @type {unknown} */ (context)));
  const say = (/** @type {string} */ type, /** @type {string} */ text, /** @type {unknown[]} */ args = []) => context.emit("console", {
    type: () => type, text: () => text, location: () => ({ url: OWN, lineNumber: 7 }),
    args: () => args.map((arg) => ({ evaluate: (/** @type {(value: unknown) => unknown} */ read) => (arg === "gone" ? Promise.reject(new Error("the page has gone")) : Promise.resolve(read(arg))) })),
  });
  say("error", "acks-extras | before");
  const from = heard.mark();
  same("nothing yet", await heard.since(from), { faults: [], imported: false });
  say("debug", "acks-extras | Importing spells: started (2)");
  say("debug", "Item [abcdefghijklmnop] DataModelValidationFailure", ["Item", failure]);
  say("warning", "DataModelValidationError: Actor [ponmlkjihgfedcba] validation errors:\n  system.ac: a value\n    at b (c)", ["gone"]);
  context.emit("weberror", { error: () => ({ name: "TypeError", stack: `TypeError: words\n    at a (${OWN}:9:2)` }) });
  context.emit("response", { status: () => 404, url: () => `${HOST}/acks-extras-books/parsed/rr-1.json` });
  const { fails, lines } = verdict(await heard.since(from), "a/b");
  holds("it fails", fails);
  const step = " (import step: Importing spells)";
  same("told", lines, [
    `validation failure at scripts/importer/a.mjs:7, document abcdefghijklmnop, fields ${PATHS.join(", ")}${step}`,
    `validation failure at scripts/importer/a.mjs:7, document ponmlkjihgfedcba, fields system.ac${step}`,
    `uncaught error at scripts/importer/a.mjs:9${step}`,
    `refused file 404 /acks-extras-books/parsed/rr-1.json${step}`,
  ]);

  /** @type {string[]} */
  const attached = [];
  const attach = (/** @type {string} */ name) => {
    attached.push(name);
    return Promise.resolve();
  };
  const info = (/** @type {string} */ file) => ({ file, attach });
  const seats = new Map([["judge", { faults: heard }]]);
  const [quiet, named] = [hearing({ open: seats }, info("C:\\x\\e2e\\a\\b.spec.mjs")), hearing({ open: seats }, info("/x/e2e/importer/book-connect.spec.mjs"))];
  say("error", "acks-extras | after");
  same("a walk with no import fails on nothing and keeps it", [await quiet(), attached], [[], ["console-faults-judge"]]);
  same("an import walk fails on what it heard alone", await named(), [`judge: module error at scripts/importer/a.mjs:7${step}`]);
});

console.log(`\n${passed} checks passed`);
