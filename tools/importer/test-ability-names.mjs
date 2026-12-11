/**
 * How a printed name on a class spread resolves to a definition.
 *
 * Foundry-free and book-free: every entry below is invented, because what is
 * under test is the ARBITRATION — which candidate wins a collision, how an
 * authored alias behaves, and that the list path and the cell path cannot
 * disagree. The shipped cookbook's own surfaces are checked by
 * test-cookbook-coherence.
 */
import assert from "node:assert";
import { abilitySurfaceIndex, loadCookbook, preferredId, rebracket, refForPrintedName, tokenizeProfs } from "../../scripts/importer/importing.mjs";
import { abilityDocument, languageGrantPatch } from "../../scripts/importer/transforms/ability-effects.mjs";
import { unreadAbility } from "../../scripts/importer/ability-press.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};

const entry = (name, kind, extra = {}) => ({ name, kind, ...extra });
const ENTRIES = [
  ["def.prof.artCraft", entry("Art/Craft", "kind.proficiency", { aliases: ["Art", "Craft"] })],
  ["def.power.artificialYouth", entry("Artificial Youth", "kind.power")],
  ["def.prof.crafting", entry("Crafting", "kind.proficiency")],
  ["def.prof.climbing", entry("Climbing", "kind.proficiency")],
  ["def.skill.climbing", entry("Climbing", "kind.skill")],
  ["def.prof.acrobatics", entry("Acrobatics", "kind.proficiency")],
  ["def.power.acrobatics", entry("Acrobatics", "kind.power")],
  ["def.prof.fightingStyleSpecialization", entry("Fighting Style Specialization", "kind.proficiency", { aliases: ["Fighting Style Spec"] })],
  ["def.prof.siegeEngineering", entry("Siege Engineering", "kind.proficiency")],
  ["def.language.orc", entry("Orc", "kind.language")],
  ["def.equip.lock", entry("Lock", "kind.equipment")],
];

const { byKey, menu } = abilitySurfaceIndex(ENTRIES);
const ref = (printed) => byKey.get(String(printed).toLowerCase().replace(/[^a-z0-9]/g, ""))?.ref ?? null;

/* --- what a printed name resolves to --- */

check("an authored alias resolves to the entry that owns it", ref("Art") === "def.prof.artCraft" && ref("Craft") === "def.prof.artCraft");
check("the entry's own name still resolves", ref("Art/Craft") === "def.prof.artCraft");
check("a same-named proficiency beats a skill", ref("Climbing") === "def.prof.climbing");
check("a same-named proficiency beats a power", ref("Acrobatics") === "def.prof.acrobatics");
check("a collision is reported as one", byKey.get("climbing").ambiguous === true && byKey.get("acrobatics").ambiguous === true);
check("an uncollided name is not reported ambiguous", byKey.get("craft").ambiguous === false);
check("languages stay out of the name index", ref("Orc") === null);
check("equipment stays out of the name index", ref("Lock") === null);

/* --- one decision, two paths --- */

// The list path and the cell path read one index, so a cell and a list cannot
// disagree about whether a name is the power or the proficiency.
for (const [key, hit] of byKey) {
  const fromMenu = menu.find((m) => String(m.surface).toLowerCase().replace(/[^a-z0-9]/g, "") === key);
  assert.equal(fromMenu?.ref, hit.ref, `the two paths disagree about "${key}"`);
}
pass++;

/* --- tokenizing a cell --- */

const tok = (cell) => tokenizeProfs(cell, menu);

check("a longer name outranks a short alias inside it", tok("Artificial Youth")[0]?.ref === "def.power.artificialYouth");
check("a longer name is not eaten by a short alias at its head", tok("Crafting")[0]?.ref === "def.prof.crafting");
check("a bare alias still resolves on its own", tok("Craft")[0]?.ref === "def.prof.artCraft");

// The alias carries a truncation the books print with a period, so it must
// consume the period AND refuse the longer word it abbreviates.
const style = tok("Fighting Style Spec. (weapon & shield)Siege Engineering");
check("an abbreviated name resolves through its alias", style[0]?.ref === "def.prof.fightingStyleSpecialization");
check("the selection after the abbreviation survives", style[0]?.selection === "weapon & shield");
check("the next entry in the same cell is still found", style[1]?.ref === "def.prof.siegeEngineering");
const spelled = tok("Fighting Style Specialization (two-handed)");
check("the unabbreviated form resolves and keeps its selection", spelled[0]?.ref === "def.prof.fightingStyleSpecialization" && spelled[0]?.selection === "two-handed");

check("a rank digit is read", tok("Craft (armor-making) 3")[0]?.rank === 3);
check("a cell reports the printed name, not the alias it matched", tok("Craft")[0]?.name === "Art/Craft");

/* --- an NPC's printed name against the world's holdings -------------------- */
const none = new Set();
const pick = (ids, present = none) => preferredId(ids, present);
check("one candidate is no choice", (() => { const g = pick(["def.prof.climbing"]); return !g.ambiguous && !g.ranked; })());
check("the one the world holds answers outright",
  (() => { const g = pick(["def.prof.acrobatics", "def.power.acrobatics"], new Set(["def.power.acrobatics"])); return g.id === "def.power.acrobatics" && !g.ambiguous && !g.ranked; })());
check("a pick across categories is ranked, not a guess",
  (() => { const g = pick(["def.power.acrobatics", "def.prof.acrobatics"]); return g.id === "def.prof.acrobatics" && g.ranked && !g.ambiguous; })());
check("a tie inside the best category is a guess",
  (() => { const g = pick(["def.power.renownA", "def.power.renownB", "def.drawback.renown"]); return g.id === "def.power.renownA" && g.ambiguous && !g.ranked; })());
check("the ranking reads only what the world holds when it holds several",
  (() => { const g = pick(["def.prof.climbing", "def.skill.climbing", "def.power.climbing"], new Set(["def.skill.climbing", "def.power.climbing"])); return g.id === "def.skill.climbing" && g.ranked; })());

/* --- a specialty whose opening bracket the printing lost ------------------ */
const knows = (name) => ["Siege Engineering", "Art/Craft", "Crafting"].some((n) => n.toLowerCase() === name.toLowerCase());
check("the lost bracket goes back after the longest known name",
  rebracket("Siege Engineering moats) 2", knows) === "Siege Engineering (moats) 2");
check("a one-word name takes the rest as its specialty", rebracket("Crafting tin and brass)", knows) === "Crafting (tin and brass)");
check("a balanced token is left alone", rebracket("Crafting (tin) 2", knows) === "Crafting (tin) 2");
check("a token with no bracket is left alone", rebracket("Crafting 2", knows) === "Crafting 2");
check("words that name nothing are left alone", rebracket("Unheard Of thing)", knows) === "Unheard Of thing)");
check("a bracket with no specialty before it is left alone", rebracket("Crafting)", knows) === "Crafting)");

/* --- a printed name read off the page names the ability ------------------- */

const power = { name: "Ability 3", kind: "kind.power", book: "rr", cite: "RR p.1", meta: {}, fields: {} };
// One ability built from the records a press would put for it, `field -> value`; none is the unread path.
const build = (id, fields = null) =>
  abilityDocument(
    power,
    fields
      ? Object.entries(fields).map(([field, value]) => ({ source: "rr", entry: id, field, value, in: { book: null, page: null } }))
      : unreadAbility(id),
    id,
  );
const read = (title, caps) => ({ name: { ok: true, title, ...(caps ? { caps: true } : {}) } });
check("a heading's read name wins over the entry's neutral label", build("def.power.ability3", read("Quillfen Warden:")).name === "Quillfen Warden");
check("a name the page sets in capitals is set as a title", build("def.power.ability3", read("QUILLFEN WARDEN", true)).name === "Quillfen Warden");
check("no name read, the entry's own label stands", build("def.power.ability3").name === "Ability 3");
check("a heading that failed its check names nothing", build("def.power.ability3", { name: { ok: false, title: null } }).name === "Ability 3");

/* --- a row that withholds its printed name is found by its key ------------- */

// Invented register rows: one named, one carrying only `nameKey`, and two keyed
// rows that mean different definitions under one key.
const REGISTERS = {
  tables: {
    powerSource: {
      alpha: [
        { name: "Plain Quill", ref: "def.power.plainQuill" },
        { nameKey: printKey("Fen Warden"), ref: "def.power.ability3" },
        { nameKey: printKey("Mire Hound"), ref: "def.power.ability4" },
      ],
      beta: [{ nameKey: printKey("Mire Hound"), ref: "def.power.ability5" }],
    },
  },
};
globalThis.foundry = { utils: { fetchJsonWithTimeout: async (url) => { if (url.endsWith("registers.json")) return REGISTERS; throw new Error(`404 ${url}`); } } };
const log = console.log;
console.log = () => {};
await loadCookbook();
console.log = log;
check("a named row still resolves by its fold", refForPrintedName("plain-quill") === "def.power.plainQuill");
check("a keyed row resolves by the key of the name the page prints", refForPrintedName("Fen Warden") === "def.power.ability3");
check("the key reads as the fold does: case and punctuation fall away", refForPrintedName("FEN-WARDEN") === "def.power.ability3");
check("a key two definitions answer to resolves to nothing", refForPrintedName("Mire Hound") === null);
check("a name no row holds resolves to nothing", refForPrintedName("Unheard Of") === null && refForPrintedName("") === null);

/* --- a definition whose name is withheld answers to its locator --- */

const WITHHELD = [
  ...ENTRIES,
  ["def.prof.proficiency9", entry("Proficiency 9", "kind.proficiency", { fields: { name: { op: "heading", hash: printKey("Lore of the Drowned Fen") } } })],
];
const keyed = abilitySurfaceIndex(WITHHELD);
check("a withheld name is held by its locator, never by its neutral label", keyed.byPrintKey.get(printKey("Lore of the Drowned Fen"))?.ref === "def.prof.proficiency9" && !keyed.byKey.has("proficiency9"));
const keyedCell = tokenizeProfs("Climbing, Lore of the Drowned Fen, Siege Engineering", keyed.menu);
const heldRef = keyedCell.find((t) => t.ref === "def.prof.proficiency9");
check("a template cell names the withheld definition with the page's own words", !!heldRef && heldRef.name === "Lore of the Drowned Fen" && keyedCell.some((t) => t.ref === "def.prof.siegeEngineering"), JSON.stringify(keyedCell));

/* --- the tongues an ability buys are the page's figure, or nothing --------- */

// Invented figures throughout: what is under test is the carrying, never the count.
const MODULE = "acks-extras";
const grantNode = (...rows) => ({ values: rows });
const grantOf = (built) => built.flags[MODULE].languageGrant;
check("a located figure rides the new item as its language grant",
  grantOf(build("def.prof.zz", grantNode({ field: "languageGrant", amount: 2 }))) === 2);
check("each ability carries its own figure",
  grantOf(build("def.power.zz", grantNode({ field: "languageGrant", amount: 5 }))) === 5);
check("no figure located, no flag", !("languageGrant" in build("def.prof.zz", grantNode()).flags[MODULE]));
check("a page never read, no flag", !("languageGrant" in build("def.prof.zz").flags[MODULE]));
check("a figure that is not a positive whole number is no figure",
  [0, -1, 1.5, NaN, null].every((amount) => !("languageGrant" in build("def.prof.zz", grantNode({ field: "languageGrant", amount })).flags[MODULE])));
check("another field's located value is not a language grant",
  !("languageGrant" in build("def.prof.zz", grantNode({ field: "aac", amount: 3 })).flags[MODULE]));

const builtGrant = build("def.prof.zz", grantNode({ field: "languageGrant", amount: 2 }));
const builtNone = build("def.prof.zz");
check("an update fills a document that holds none",
  JSON.stringify(languageGrantPatch({ flags: {} }, builtGrant)) === JSON.stringify({ [`flags.${MODULE}.languageGrant`]: 2 }));
check("a cleared field (null) holds none, so it is filled",
  Object.keys(languageGrantPatch({ flags: { [MODULE]: { languageGrant: null } } }, builtGrant)).length === 1);
check("an update keeps a figure the Judge set",
  Object.keys(languageGrantPatch({ flags: { [MODULE]: { languageGrant: 9 } } }, builtGrant)).length === 0);
check("an update with no figure read writes nothing, and never unsets one",
  Object.keys(languageGrantPatch({ flags: {} }, builtNone)).length === 0
    && Object.keys(languageGrantPatch({ flags: { [MODULE]: { languageGrant: 9 } } }, builtNone)).length === 0);

console.log(`test-ability-names: ${pass} checks passed.`);
