/**
 * The combat-training binding: a class entry's `reads` into the training the
 * class item carries, a variant grid's path group, and what a class repair
 * names.
 *
 * Fixture text is INVENTED: made-up classes and the plainest weapon names. A
 * test file is a repo file and ships no book text.
 */
import assert from "node:assert/strict";
import { bindClass } from "../../scripts/importer/importing.mjs";
import { trainingOf } from "../../scripts/classes/training-logic.mjs";
import { refreshPlan, REPAIR } from "../../scripts/importer/refresh.mjs";
import { trainingFingerprint } from "../../scripts/importer/training-terms.mjs";

let n = 0;
const check = (label, got, want) => {
  assert.deepEqual(got, want, `${label}: got ${JSON.stringify(got)}`);
  n++;
};

/* --- an entry's reads are read from its bounded box ---------------------- */
const text = "Yaks have weapon proficiency with clubs and daggers. They have no armor proficiency. They have fighting style proficiency with all fighting styles.";
const reads = [
  { group: "weapons", at: 5 },
  { group: "weapons", at: 7, as: "item" },
  { group: "armour", at: 11 },
  { group: "styles", at: 19, n: 3 },
];
globalThis.game ??= {};
const entry = { kind: "kind.class", name: "Invented Yak", book: "cat", cite: "CAT p.1", meta: { key: "inventedYak" }, training: { reads, fingerprint: trainingFingerprint(text) } };
const changesOf = (fields, training = entry.training) => bindClass({ ...entry, training }, { fields }, "def.class.inventedYak").effects?.[0]?.changes ?? null;
check("reads: the positions are read", trainingOf(changesOf({ trainingProse: text })), { weapons: ["club", "dagger"], armour: "unarmored", styles: ["dual", "twohanded", "weaponshield"] });
check("another printing reads nothing", changesOf({ trainingProse: `${text} Yaks.` }), null);
check("no box text reads nothing", changesOf({}), null);
check("an entry with no reads states no training", changesOf({ trainingProse: text }, {}), null);

/* --- a variant grid's path group is named by the entry's declared heading -- */
const gridRows = [
  { label: "Lodge", key: "lodge", cells: { armour: "Armor", weapons: "Weapon Proficiencies", styles: "Styles" } },
  { label: "Fenwick", key: "fenwick", cells: { armour: "Light", weapons: "sling, dagger", styles: "dual weapon" } },
];
const groupOf = (declared) =>
  bindClass({ ...entry, training: declared }, { fields: { training: { rows: gridRows } } }, "def.class.inventedYak").system.paths[0];
const named = groupOf({ labelHeader: "Lodge" });
check("a declared heading names the group", [named.key, named.label], ["lodge", "Lodge"]);
check("and the header line is no option of it", named.options.map((o) => o.key), ["fenwick"]);
check("no heading declared: the generic group", [groupOf({}).key, groupOf({}).label], ["variant", "Variant"]);

/* --- a class repair names no builder and no race link --------------------- */
// The update merges, so a key the build leaves out stays on the document: the
// class's builds and race link survive a repair only while neither side names them.
const built = bindClass(entry, { fields: {} }, "def.class.inventedYak");
const held = {
  name: "Invented Yak",
  type: "acks-extras.class",
  system: {
    race: "def.race.inventedYak",
    builder: { enabled: true, hdValue: 2, race: { value: 2 }, notes: "a Judge's note" },
  },
  flags: { "acks-extras": { cookbook: { id: "def.class.inventedYak" } } },
};
const repaired = refreshPlan(held, built, REPAIR.class).update.system ?? {};
check("a repair's system update names no builder", "builder" in repaired, false);
check("a repair's system update names no race link", "race" in repaired, false);
check("the control: it does name what the build names", "levels" in repaired, true);

console.log(`test-class-training: all ${n} checks passed`);
