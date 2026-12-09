/**
 * Scarring's standing (scripts/lib/wounds.mjs): how the scar tiers of recorded
 * wounds add up, what a standing carries, and what is read when nothing is
 * imported. The rule here is invented figures, none of them the book's.
 */
import assert from "node:assert/strict";
import { PRIORITY, registerTable, unregisterTable } from "../scripts/lib/tables.mjs";
import { SCAR_TIERS, SCARRING_TABLE, WOUNDS_DOC, scarringModifiers, scarringRule, scarringStanding } from "../scripts/lib/wounds.mjs";

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok   " + name); };

const RULE = { minorsPerNotable: 4, notablesPerGruesome: 5, notableImpersonation: -7, gruesomeIntimidation: 9, gruesomeOtherReactions: -11 };
const times = (tier, n) => Array(n).fill(tier);

ok("the tiers run none, minor, notable, gruesome", () => {
  assert.deepEqual([...SCAR_TIERS], ["none", "minor", "notable", "gruesome"]);
  assert.ok(Object.isFrozen(SCAR_TIERS));
});

ok("no scars, and wounds that leave none, stand at none", () => {
  assert.equal(scarringStanding([], RULE).tier, "none");
  assert.equal(scarringStanding(times("none", 9), RULE).tier, "none");
  assert.equal(scarringStanding(undefined, RULE).tier, "none");
});

ok("minors below the count stay minor; the full count makes a notable", () => {
  assert.equal(scarringStanding(times("minor", 3), RULE).tier, "minor");
  const full = scarringStanding(times("minor", 4), RULE);
  assert.equal(full.tier, "notable");
  assert.equal(full.effectiveNotables, 1);
});

ok("a recorded notable is notable and a recorded gruesome is gruesome", () => {
  assert.equal(scarringStanding(["notable"], RULE).tier, "notable");
  assert.equal(scarringStanding(["gruesome"], RULE).tier, "gruesome");
  assert.equal(scarringStanding(["minor", "gruesome", "none"], RULE).tier, "gruesome");
});

ok("notables reaching their count make a gruesome, recorded or cascaded from minors", () => {
  assert.equal(scarringStanding(times("notable", 4), RULE).tier, "notable");
  assert.equal(scarringStanding(times("notable", 5), RULE).tier, "gruesome");
  const cascaded = scarringStanding([...times("notable", 3), ...times("minor", 8)], RULE);
  assert.equal(cascaded.effectiveNotables, 5);
  assert.equal(cascaded.tier, "gruesome");
  assert.equal(scarringStanding([...times("notable", 3), ...times("minor", 7)], RULE).tier, "notable");
});

ok("the standing reports the counts it was made from", () => {
  const standing = scarringStanding(["minor", "minor", "notable", "gruesome", "nonsense"], RULE);
  assert.deepEqual([standing.minorCount, standing.notableCount, standing.gruesomeCount], [2, 1, 1]);
  assert.equal(standing.cascades, true);
});

ok("with no rule imported a recorded tier still stands and nothing cascades", () => {
  for (const rule of [null, undefined, {}]) {
    assert.equal(scarringStanding(times("minor", 40), rule).tier, "minor");
    assert.equal(scarringStanding(["notable"], rule).tier, "notable");
    assert.equal(scarringStanding(times("notable", 40), rule).tier, "notable");
    assert.equal(scarringStanding(["gruesome"], rule).tier, "gruesome");
  }
  assert.equal(scarringStanding([], null).cascades, false);
});

ok("a count unread cascades only the step whose count is known", () => {
  const minorsOnly = { minorsPerNotable: 4 };
  assert.equal(scarringStanding(times("minor", 4), minorsOnly).tier, "notable");
  assert.equal(scarringStanding(times("notable", 40), minorsOnly).tier, "notable");
  const gruesomeOnly = { notablesPerGruesome: 5 };
  assert.equal(scarringStanding(times("minor", 40), gruesomeOnly).tier, "minor");
  assert.equal(scarringStanding(times("notable", 5), gruesomeOnly).tier, "gruesome");
  assert.equal(scarringStanding(times("minor", 40), { minorsPerNotable: 1, notablesPerGruesome: 1 }).tier, "minor");
});

ok("a standing carries its own figures and none that are not imported", () => {
  assert.deepEqual(scarringModifiers("none", RULE), { impersonation: null, impersonationBarred: false, intimidation: null, otherReactions: null });
  assert.deepEqual(scarringModifiers("minor", RULE), { impersonation: null, impersonationBarred: false, intimidation: null, otherReactions: null });
  assert.deepEqual(scarringModifiers("notable", RULE), { impersonation: -7, impersonationBarred: false, intimidation: null, otherReactions: null });
  assert.deepEqual(scarringModifiers("gruesome", RULE), { impersonation: null, impersonationBarred: true, intimidation: 9, otherReactions: -11 });
  assert.deepEqual(scarringModifiers("notable", null), { impersonation: null, impersonationBarred: false, intimidation: null, otherReactions: null });
  assert.deepEqual(scarringModifiers("gruesome", null), { impersonation: null, impersonationBarred: true, intimidation: null, otherReactions: null });
});

ok("a standing object reads as its tier", () => {
  assert.equal(scarringModifiers(scarringStanding(["gruesome"], RULE), RULE).impersonationBarred, true);
});

ok("the imported row is read from the registry, a cell of the wrong shape read as unknown", () => {
  assert.equal(scarringRule(), null);
  registerTable({ id: WOUNDS_DOC, source: "invented", tables: { [SCARRING_TABLE]: { ...RULE, minorsPerNotable: 1, gruesomeIntimidation: "9" } } }, { priority: PRIORITY.WORLD, source: "test" });
  try {
    const rule = scarringRule();
    assert.equal(rule.minorsPerNotable, null);
    assert.equal(rule.notablesPerGruesome, 5);
    assert.equal(rule.notableImpersonation, -7);
    assert.equal(rule.gruesomeIntimidation, null);
    assert.equal(rule.gruesomeOtherReactions, -11);
    assert.equal(scarringStanding(times("minor", 40)).tier, "minor");
    assert.equal(scarringModifiers("gruesome").otherReactions, -11);
  } finally {
    unregisterTable(WOUNDS_DOC, "test");
  }
  assert.equal(scarringRule(), null);
});

console.log(`test-wounds: ${passed} passed`);
