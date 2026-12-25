// @ts-check
/**
 * What the ratchet's `parse` rule refuses: for each way a module can read a
 * text by its words, one line added that is refused and its like that is not,
 * and which modules and which lines of a change are judged. Then what lists old
 * code for its words, and what frees it. The modules are invented.
 */
import { passed, same } from "../suite.mjs";
import { diffProblems, stateProblems } from "./check-ratchet.mjs";

/** An importer module that is no adapter and holds no row. */
const BINDER = "scripts/importer/invented.mjs";

/** @type {(now: string, change?: {rel?: string, old?: string|null, status?: string}) => number} How many reads a change of one module is refused for. */
function refused(now, { rel = BINDER, old = "", status = "M" } = {}) {
  /** @type {(text: string|null) => {rows: object[], read: (p: string) => string|null, has: (p: string) => boolean}} */
  const side = (text) => ({ rows: [], read: (p) => (p === rel ? text : null), has: (p) => p === rel && text !== null });
  const problems = diffProblems({ changes: [{ path: rel, status, old: null }], from: side(old), to: side(now), entries: () => new Map() });
  return problems.filter((line) => line.startsWith("parse: ")).length;
}

/** @type {[string, string, string][]} Each way, a line that reads a word by it, and one that reads none. */
const WAYS = [
  ["a pattern", "/with/u.exec(t)", String.raw`/^\d+-/u.exec(t)`],
  ["RegExp()", 'RegExp("with").exec(t)', String.raw`RegExp("^\\d+").exec(t)`],
  ["RegExp() of a template", `RegExp(\`\${t} with\`)`, `RegExp(\`\${t}-\`)`],
  ["RegExp() of a raw template", "RegExp(String.raw`\\d+ with`)", "RegExp(String.raw`\\d+`)"],
  ["RegExp() of a sum", 'RegExp("wi" + "th" + t)', 'RegExp("-" + t)'],
  ["RegExp() of a joined list", 'RegExp(["and", "or"].join("|"))', 'RegExp(["-", "+"].join("|"))'],
  ["RegExp() of a constant", 'const W = "with"; RegExp(W)', 'const W = "with"; ((W) => RegExp(W))(t)'],
  ["a constant given to a method", 'const W = "with"; t.includes(W)', 'const W = "with"; ((W) => t.includes(W))(t)'],
  ["an optional call", 't?.includes("with")', 't?.includes("-")'],
  ...["split", "indexOf", "lastIndexOf", "includes", "startsWith", "endsWith", "search", "match", "matchAll", "replace", "replaceAll"].map((method) => /** @type {[string, string, string]} */ ([`${method}()`, `t.${method}("with")`, `t.${method}("-")`])),
  ["a name of the module's own", 't.startsWith("size-")', 't.startsWith("def.power.")'],
  ["a file's ending", 't.endsWith("json")', 't.endsWith(".json")'],
];
for (const [way, reads, passes] of WAYS) {
  same(`${way} given a word is refused`, refused(`${reads}\n`), 1);
  same(`${way} given none passes`, refused(`${passes}\n`), 0);
}

const READ = 't.includes("with");\n';
same("an excuse with its reason passes", refused('t.includes("path"); // ratchet-ok: a field name\n'), 0);
same("one with none is refused, and the read with it", refused('t.includes("path"); // ratchet-ok:\n'), 2);
same("a new module is judged whole", refused(READ, { old: null, status: "A" }), 1);
same("a read that stood before the change passes", refused(`${READ}f(t);\n`, { old: READ }), 0);
same("a second one beside it is refused", refused(READ + READ, { old: READ }), 1);
same("a standing adapter passes", refused(READ, { rel: "scripts/importer/executor.mjs" }), 0);
same("a module outside the importer passes", refused(READ, { rel: "scripts/lib/invented.mjs" }), 0);

/** @typedef {Parameters<typeof stateProblems>[0][number]} Listing */
/** @type {(change?: Partial<Listing>) => Listing} A word row for `f`. */
const row = (change = {}) => ({ id: "W900", path: BINDER, symbol: "f", what: "function", reads: "records", sourceReads: {}, kinds: [], sources: null, adapter: null, transform: null, note: "invented", ...change });
/** @type {(old: string, now: string, was: Listing[], next: Listing[]) => number} How many problems a change of the module and its rows has. */
function judged(old, now, was, next) {
  /** @type {(text: string, rows: Listing[]) => {rows: Listing[], read: () => string, has: (p: string) => boolean}} */
  const side = (text, rows) => ({ rows, read: () => text, has: (p) => p === BINDER });
  return diffProblems({ changes: old === now ? [] : [{ path: BINDER, status: "M", old: null }], from: side(old, was), to: side(now, next), entries: () => new Map(), note: String }).length;
}
const WORDED = 'export function f(t) { return t.includes("with"); }\nexport const g = 1;\n';
const REPAIRED = WORDED.replace('includes("with")', "slice(1)");
const EDITED = WORDED.replace("return", "if (!t) return 0; return");
const EXCUSED = WORDED.replace("}", "} // ratchet-ok: invented");
same("old code that reads a word joins", judged(WORDED, WORDED, [], [row()]), 0);
same("it does not join where the change touches its file", judged(WORDED, WORDED.replace("g = 1", "g = 2"), [], [row()]), 1);
same("code that reads no word does not join", judged(REPAIRED, REPAIRED, [], [row()]), 1);
same("nor an excused read", judged(EXCUSED, EXCUSED, [], [row()]), 1);
same("nor a row that names a book", judged(WORDED, WORDED, [], [row({ sources: { mm: "*" } })]), 1);
same("a listed symbol edited with its word standing is refused", judged(WORDED, EDITED, [row()], [row()]), 1);
same("its row does not leave while the word stands", judged(WORDED, EDITED, [row()], []), 1);
same("nor behind an excuse", judged(WORDED, EXCUSED, [row()], []), 1);
same("repaired, it leaves", judged(WORDED, REPAIRED, [row()], []), 0);
same("its file's other code is free", judged(WORDED, WORDED.replace("g = 1", "g = 2"), [row()], [row()]), 0);
same("a word row whose code reads no word is stale", stateProblems([row()], { files: [BINDER], read: () => REPAIRED }).length, 1);

console.log(`test-check-ratchet: ${passed} checks passed.`);
