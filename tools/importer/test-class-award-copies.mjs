/**
 * A class award that stands for several ranks of an ability binds as several
 * rungs of that ref.
 *
 * The register row carries only where the count is printed (`copies`: a
 * pattern with one capture group, and the read that turns it into a number).
 * The binder reads the count from the reader's own page text and lists one
 * fixed rung per copy; the grant path counts same-ref rungs. A locator that
 * reads nothing leaves one rung with a note, and a count of one or less is
 * one rung.
 *
 * Every body, name and figure in the invented half is made up. The last part
 * reads this machine's own copy of the book and prints booleans only; it
 * skips where the book is absent.
 */
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bindClass, awardCopies } from "../../scripts/importer/importing/classes.mjs";
import { REPAIR, refreshPlan } from "../../scripts/importer/refresh.mjs";
import { FILES } from "./reference-lib.mjs";

globalThis.game ??= {};

let pass = 0;
const ok = (label, cond, detail = "") => {
  assert.ok(cond, `${label}${detail ? ` — ${detail}` : ""}`);
  pass++;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");

/* --- the invented page ------------------------------------------------------------------- */

const LOCATOR = { pattern: "([a-z]+)\\s*ranks?\\s*of\\s*the\\s*Widgetry\\s*proficiency[^)]{0,6}\\)", take: "wordInt" };
// Welded the way extraction welds a run-in: words touch across a line break.
const BODY = "Widgetry (4th):The artificer shapes widgets. (Counts as nineranks of the Widgetry proficiency.) Gadgetry:More text.";
const BODY_SPACED = "Widgetry (4th): text. (Counts as nine ranks of the Widgetry proficiency.)";

const bind = (awards, body) => bindClass(
  { kind: "kind.class", name: "Invented Tinker", book: "cat", cite: "CAT p.1", meta: { key: "inventedTinker" }, awards },
  { fields: { hitDie: "1d6", maximumLevel: 3, body1c0: body ?? "" } },
  "def.class.inventedTinker",
).system.awards;
const rungsOf = (awards, ref) => awards.filter((a) => a.ref === ref);

/* --- the reader -------------------------------------------------------------------------- */

ok("a count word beside the ability's name is read", awardCopies({ copies: LOCATOR }, BODY_SPACED).count === 9);
ok("and says it was read", awardCopies({ copies: LOCATOR }, BODY_SPACED).read === true);
ok("a locator that finds nothing is one copy, unread", JSON.stringify(awardCopies({ copies: LOCATOR }, "Nothing here")) === JSON.stringify({ count: 1, read: false }));
ok("a captured word that is no number is one copy, unread", JSON.stringify(awardCopies({ copies: LOCATOR }, "(counts as ranks of the Widgetry proficiency.)")) === JSON.stringify({ count: 1, read: false }));
ok("no locator asks nothing", JSON.stringify(awardCopies({ ref: "x" }, BODY)) === JSON.stringify({ count: 1, read: false }));
ok("no body, one copy", awardCopies({ copies: LOCATOR }, "").count === 1);
ok("a read of one is one copy, read", JSON.stringify(awardCopies({ copies: LOCATOR }, "counts as one rank of the Widgetry proficiency.)")) === JSON.stringify({ count: 1, read: true }));

/* --- the binder -------------------------------------------------------------------------- */

const fromBody = bind([{ ref: "def.prof.widgetry", from: { pattern: "Widgetry \\((\\d+)" }, copies: LOCATOR, note: "Ranks read from the page." }], BODY);
const read = rungsOf(fromBody, "def.prof.widgetry");
ok("one fixed rung per rank read", read.length === 9 && read.every((a) => a.kind === "fixed"), String(read.length));
ok("every rung sits at the level read", read.every((a) => a.atLevel === 4));
ok("every rung carries the row's note", read.every((a) => a.note === "Ranks read from the page."));

const starting = bind([{ ref: "def.prof.widgetry", starting: true, copies: LOCATOR }], BODY);
ok("a first-level award takes its copies too", rungsOf(starting, "def.prof.widgetry").length === 9 && rungsOf(starting, "def.prof.widgetry").every((a) => a.atLevel === 1));

const unread = bind([{ ref: "def.prof.widgetry", starting: true, copies: LOCATOR, note: "A count." }], "Widgetry: no closing clause here.");
const one = rungsOf(unread, "def.prof.widgetry");
ok("a count the page does not give leaves one rung", one.length === 1 && one[0].kind === "fixed" && one[0].atLevel === 1);
ok("with a note saying so, in place of the row's", /count not read/.test(one[0].note) && one[0].note !== "A count.", one[0].note);

const bookless = bindClass(
  { kind: "kind.class", name: "Invented Tinker", book: "cat", cite: "CAT p.1", meta: { key: "inventedTinker" }, awards: [{ ref: "def.prof.widgetry", starting: true, copies: LOCATOR }] },
  null,
  "def.class.inventedTinker",
).system.awards;
ok("with no page text, one rung", rungsOf(bookless, "def.prof.widgetry").length === 1);

const plain = bind([{ ref: "def.prof.widgetry", starting: true, note: "Plain." }], BODY);
ok("an award with no locator is one rung with its own note", rungsOf(plain, "def.prof.widgetry").length === 1 && plain[0].note === "Plain.");

const unlevelled = bind([{ ref: "def.prof.widgetry", from: { pattern: "Nothing \\((\\d+)" }, copies: LOCATOR }], BODY);
ok("a level the page does not give parks every rung at level 0", rungsOf(unlevelled, "def.prof.widgetry").length === 9 && unlevelled.every((a) => a.atLevel === 0 && a.note === "level unresolved"));

const mixed = bind([
  { ref: "def.power.alpha", starting: true },
  { ref: "def.prof.widgetry", starting: true, copies: LOCATOR },
  { ref: "def.power.beta", starting: true },
], BODY);
ok("its neighbours keep one rung each, in order", mixed.map((a) => a.ref).join() === ["def.power.alpha", ...Array(9).fill("def.prof.widgetry"), "def.power.beta"].join());

const picked = bind([{ choice: { refs: ["def.prof.widgetry"], label: "Pick" }, starting: true, copies: LOCATOR }], BODY);
ok("a choice award stays one pick whatever it carries", picked.length === 1 && picked[0].kind === "choice");

/* --- a reimport over a class imported before --------------------------------------------- */

const boundClass = bindClass(
  { kind: "kind.class", name: "Invented Tinker", book: "cat", cite: "CAT p.1", meta: { key: "inventedTinker" }, awards: [{ ref: "def.prof.widgetry", starting: true, copies: LOCATOR }] },
  { fields: { hitDie: "1d6", maximumLevel: 3, body1c0: BODY } },
  "def.class.inventedTinker",
);
const heldOld = { type: "acks-extras.class", system: { awards: [{ atLevel: 1, kind: "fixed", ref: "def.prof.widgetry", name: "", note: "old" }] }, flags: {} };
const reimport = refreshPlan(heldOld, boundClass, REPAIR.class);
ok("a reimport replaces the one old rung with every rung read", reimport.refused === undefined && reimport.update.system.awards.length === 9, String(reimport.update?.system?.awards?.length));

/* --- the three By This Axe rows, against this machine's own copy ------------------------- */

const IDS = ["def.class.dwarvenExcavator", "def.class.dwarvenMachinist", "def.class.dwarvenSporecaster"];
const REFS = ["def.prof.engineering", "def.prof.siegeEngineering", "def.prof.alchemy"];

if (fs.existsSync(FILES.bta)) {
  const { openBook } = await import("../../scripts/importer/extract.mjs");
  const { executeEntry } = await import("../../scripts/importer/executor.mjs");
  const cookbook = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", "classes.json"), "utf8"));
  const registers = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", "registers.json"), "utf8"));
  const { doc } = await openBook(fs.readFileSync(FILES.bta), { book: "bta" });
  const pageCache = new Map();
  const result = [];
  for (let i = 0; i < IDS.length; i++) {
    const entry = cookbook.entries[IDS[i]];
    const res = await executeEntry(doc, cookbook, registers, IDS[i], { pageCache, skipOps: ["art"] });
    const rungs = rungsOf(bindClass(entry, res, IDS[i]).system.awards, REFS[i]);
    result.push(rungs.length > 1);
    ok(`${IDS[i]}: the award binds as more than one rung of its ref`, rungs.length > 1);
    ok(`${IDS[i]}: and none is the unread note`, rungs.every((a) => !/count not read/.test(a.note)));
    ok(`${IDS[i]}: at one level`, new Set(rungs.map((a) => a.atLevel)).size === 1 && rungs[0].atLevel >= 1);
  }
  console.log(`real book: each award more than one rung: ${JSON.stringify(result)}`);
} else {
  console.log("real book: skipped (the By This Axe PDF is absent)");
}

console.log(`test-class-award-copies: ${pass} checks passed.`);
process.exit(0);
