/**
 * Offline tests for the ceremony record (`scripts/magic/ceremony-state.mjs`):
 * the stigma ledger, corruption and the wounds it makes due, an implement's
 * effective level, the best set for a throw, and the flag helpers. Foundry-free;
 * every count, score and name below is invented, so this file carries no book
 * content.
 *
 * Usage: node tools/test-ceremony-state.mjs
 */
import assert from "node:assert/strict";

const {
  FLAG_CEREMONY,
  addCorruption,
  addStigma,
  usableSets,
  effectiveLevel,
  markDamage,
  markItemDamage,
  mayWriteCeremony,
  purify,
  purifyActor,
  setImplementLevel,
  setItemImplementLevel,
  stepActorCorruption,
  stepActorStigma,
  stepCorruption,
  stepStigma,
  unpurify,
  unpurifyActor,
  readActorState,
  readItemState,
  recordCorruption,
  recordStigma,
  resetDamage,
  resetItemDamage,
  stigmaCount,
  unmarkCast,
  unmarkDamage,
  unmarkItemDamage,
  unrecordCast,
} = await import("../scripts/magic/ceremony-state.mjs");

let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`ok - ${name}`);
};
const ta = async (name, fn) => {
  await fn();
  n++;
  console.log(`ok - ${name}`);
};

/** A document that keeps its flag and counts its writes. */
const doc = (flag) => {
  const d = {
    writes: 0,
    flags: flag === undefined ? {} : { "acks-extras": { ceremony: flag } },
    getFlag: (m, k) => d.flags[m]?.[k],
    setFlag: async (m, k, v) => {
      d.writes++;
      (d.flags[m] ??= {})[k] = v;
    },
  };
  return d;
};
const implement = (implementLevel, damage, name = "set") => ({ name, flags: { "acks-extras": { ceremony: { implementLevel, damage } } } });

t("the flag key is ceremony", () => assert.equal(FLAG_CEREMONY, "ceremony"));

t("a first stigma writes `marks` entries and counts them", () => {
  const r = addStigma(undefined, { castId: "c1", at: 10, cause: "failure", marks: 3 });
  assert.equal(r.written, true);
  assert.equal(stigmaCount(r.state), 3);
  assert.deepEqual(r.state.stigma[0], { castId: "c1", at: 10, cause: "failure" });
});

t("a replayed castId writes nothing and returns the same state", () => {
  const first = addStigma(undefined, { castId: "c1", at: 10, cause: "failure", marks: 2 });
  const again = addStigma(first.state, { castId: "c1", at: 99, cause: "botch", marks: 2 });
  assert.deepEqual([again.written, again.reason], [false, "replay"]);
  assert.deepEqual(again.state, first.state);
  assert.equal(stigmaCount(again.state), 2);
});

t("a mutator never alters the state it is given", () => {
  const before = addStigma(undefined, { castId: "c1", marks: 1 }).state;
  const frozen = JSON.stringify(before);
  addStigma(before, { castId: "c2", marks: 1 });
  purify(before);
  addCorruption(before, { castId: "c3", points: 4, wisdomScore: 2 });
  assert.equal(JSON.stringify(before), frozen);
});

t("a null, absent or unusable marks count writes nothing", () => {
  for (const marks of [null, undefined, 0, -1, 1.5, "2", NaN]) {
    const r = addStigma(undefined, { castId: "c1", marks });
    assert.deepEqual([r.written, r.reason], [false, "noFigure"], `marks ${String(marks)}`);
    assert.equal(stigmaCount(r.state), 0);
    const d = markDamage({ implementLevel: 3, damage: 0 }, { marks });
    assert.deepEqual([d.written, d.reason], [false, "noFigure"], `damage marks ${String(marks)}`);
    assert.equal(d.state.damage, 0);
  }
  assert.deepEqual(addStigma(undefined, { marks: 1 }).reason, "noFigure", "no castId");
  assert.deepEqual(addStigma(undefined).reason, "noFigure", "no arguments");
});

t("purify empties the stigma ledger and leaves corruption", () => {
  const s0 = addStigma(undefined, { castId: "c1", marks: 2 }).state;
  const s1 = addCorruption(s0, { castId: "c2", points: 5, wisdomScore: 3 }).state;
  const r = purify(s1);
  assert.equal(r.written, true);
  assert.equal(stigmaCount(r.state), 0);
  assert.deepEqual(r.state.corruption, s1.corruption);
  assert.deepEqual([purify(r.state).written, purify(r.state).reason], [false, "empty"]);
});

t("a purified cast id may mark again", () => {
  const s0 = addStigma(undefined, { castId: "c1", marks: 1 }).state;
  const s1 = addStigma(purify(s0).state, { castId: "c1", marks: 1 });
  assert.equal(s1.written, true);
});

t("corruption adds points and one wound per Wisdom-score multiple crossed", () => {
  const a = addCorruption(undefined, { castId: "k1", points: 4, wisdomScore: 5 });
  assert.deepEqual([a.written, a.woundsDue, a.state.corruption.points, a.state.corruption.wounds], [true, 0, 4, 0]);
  const b = addCorruption(a.state, { castId: "k2", points: 3, wisdomScore: 5 });
  assert.deepEqual([b.woundsDue, b.state.corruption.wounds], [1, 1], "7 points cross one multiple of 5");
  const c = addCorruption(b.state, { castId: "k3", points: 14, wisdomScore: 5 });
  assert.deepEqual([c.woundsDue, c.state.corruption.wounds, c.state.corruption.points], [3, 4, 21], "21 points are four multiples; one was already due");
  assert.deepEqual(c.state.corruption.log.map((e) => e.castId), ["k1", "k2", "k3"]);
});

t("a score met exactly counts as crossed", () => {
  const r = addCorruption(undefined, { castId: "k1", points: 5, wisdomScore: 5 });
  assert.equal(r.state.corruption.wounds, 1);
});

t("wounds stop at the cap, and a null cap has no ceiling", () => {
  const capped = addCorruption(undefined, { castId: "k1", points: 40, wisdomScore: 5, cap: 3 });
  assert.deepEqual([capped.state.corruption.wounds, capped.woundsDue, capped.state.corruption.points], [3, 3, 40]);
  const more = addCorruption(capped.state, { castId: "k2", points: 40, wisdomScore: 5, cap: 3 });
  assert.deepEqual([more.state.corruption.wounds, more.woundsDue], [3, 0], "points keep counting, wounds do not pass the cap");
  const open = addCorruption(undefined, { castId: "k1", points: 40, wisdomScore: 5, cap: null });
  assert.equal(open.state.corruption.wounds, 8);
  assert.equal(addCorruption(undefined, { castId: "k1", points: 40, wisdomScore: 5 }).state.corruption.wounds, 8, "an absent cap is no ceiling");
  assert.equal(addCorruption(undefined, { castId: "k1", points: 40, wisdomScore: 5, cap: 0 }).state.corruption.wounds, 0);
});

t("a lower cap later does not take a wound back", () => {
  const a = addCorruption(undefined, { castId: "k1", points: 20, wisdomScore: 5, cap: 9 });
  const b = addCorruption(a.state, { castId: "k2", points: 1, wisdomScore: 5, cap: 2 });
  assert.equal(b.state.corruption.wounds, 4);
  assert.equal(b.woundsDue, 0);
});

t("a replayed corruption castId writes nothing", () => {
  const a = addCorruption(undefined, { castId: "k1", points: 6, wisdomScore: 5 });
  const b = addCorruption(a.state, { castId: "k1", points: 6, wisdomScore: 5 });
  assert.deepEqual([b.written, b.reason, b.woundsDue], [false, "replay", 0]);
  assert.deepEqual(b.state, a.state);
});

t("corruption with no usable points writes nothing; a blank score records points and owes no wound", () => {
  for (const points of [null, undefined, 0, -2, "3", NaN]) {
    const r = addCorruption(undefined, { castId: "k1", points, wisdomScore: 5 });
    assert.deepEqual([r.written, r.reason], [false, "noFigure"], `points ${String(points)}`);
    assert.equal(r.state.corruption.points, 0);
  }
  const blank = addCorruption(undefined, { castId: "k1", points: 9, wisdomScore: null, cap: 4 });
  assert.deepEqual([blank.written, blank.state.corruption.points, blank.state.corruption.wounds], [true, 9, 0]);
  const caught = addCorruption(blank.state, { castId: "k2", points: 1, wisdomScore: 5, cap: 4 });
  assert.equal(caught.state.corruption.wounds, 2, "the next call with a score counts the whole total");
});

t("damage lowers the effective level, never below 0", () => {
  assert.equal(effectiveLevel(implement(5, 0)), 5);
  assert.equal(effectiveLevel(implement(5, 2)), 3);
  assert.equal(effectiveLevel(implement(2, 7)), 0);
  assert.equal(effectiveLevel({ name: "plain" }), 0, "an item with no ceremony flag");
  const getter = { getFlag: (m, k) => (m === "acks-extras" && k === "ceremony" ? { implementLevel: 4, damage: 1 } : undefined) };
  assert.equal(effectiveLevel(getter), 3, "a document reads through getFlag");
});

t("markDamage adds marks and resetDamage clears them", () => {
  const a = markDamage({ implementLevel: 6, damage: 1 }, { marks: 2 });
  assert.deepEqual([a.written, a.state.damage, a.state.implementLevel], [true, 3, 6]);
  const b = resetDamage(a.state);
  assert.deepEqual([b.written, b.state.damage], [true, 0]);
  assert.deepEqual([resetDamage(b.state).written, resetDamage(b.state).reason], [false, "empty"]);
});

t("usableSets lists every set high enough, lowest effective level first", () => {
  const low = implement(3, 0, "low");
  const mid = implement(6, 1, "mid");
  const high = implement(8, 5, "high");
  const top = implement(9, 0, "top");
  const names = (sets) => sets.map((s) => s.name);
  assert.deepEqual(names(usableSets([mid, low, high], 3)), ["low", "high", "mid"], "damage ranks high with low; a tie keeps the given order");
  assert.deepEqual(names(usableSets([top, low, mid, high], 3)), ["low", "high", "mid", "top"]);
  assert.deepEqual(names(usableSets([low, mid, high], 5)), ["mid"]);
  assert.deepEqual(usableSets([low, mid, high], 6), [], "damage left none high enough");
  assert.deepEqual(usableSets([low, high], 4), []);
  assert.deepEqual(usableSets([], 1), []);
  assert.deepEqual(usableSets(undefined, 1), []);
  assert.deepEqual(usableSets([low], null), [], "no needed level, no answer");
  assert.deepEqual(usableSets([{ name: "plain" }], 0), [], "an item with no implement level is no set");
});

await ta("recordStigma writes once and a replay writes nothing", async () => {
  const actor = doc();
  const first = await recordStigma(actor, { castId: "c1", at: 1, cause: "failure", marks: 2 });
  assert.equal(first.written, true);
  assert.equal(actor.writes, 1);
  assert.equal(readActorState(actor).stigma.length, 2);
  const replay = await recordStigma(actor, { castId: "c1", at: 2, cause: "failure", marks: 2 });
  assert.deepEqual([replay.written, replay.reason], [false, "replay"]);
  assert.equal(actor.writes, 1, "no second write");
  const none = await recordStigma(actor, { castId: "c2", marks: null });
  assert.deepEqual([none.written, none.reason], [false, "noFigure"]);
  assert.equal(actor.writes, 1, "no figure, no write");
});

await ta("purifyActor empties the stored ledger and an empty one writes nothing", async () => {
  const actor = doc({ stigma: [{ castId: "c1", at: 1, cause: "x" }], corruption: { points: 2, wounds: 0, log: [] } });
  assert.equal((await purifyActor(actor)).written, true);
  assert.deepEqual(readActorState(actor).stigma, []);
  assert.equal(readActorState(actor).corruption.points, 2);
  assert.equal((await purifyActor(actor)).written, false);
  assert.equal(actor.writes, 1);
});

await ta("recordCorruption stores points and wounds, and a replay writes nothing", async () => {
  const actor = doc();
  const r = await recordCorruption(actor, { castId: "k1", points: 12, wisdomScore: 5, cap: 1 });
  assert.deepEqual([r.written, r.woundsDue], [true, 1]);
  assert.deepEqual([readActorState(actor).corruption.points, readActorState(actor).corruption.wounds], [12, 1]);
  await recordCorruption(actor, { castId: "k1", points: 12, wisdomScore: 5, cap: 1 });
  assert.equal(actor.writes, 1);
});

await ta("markItemDamage and resetItemDamage write the item's flag only when something changed", async () => {
  const item = doc({ implementLevel: 5, damage: 0 });
  assert.equal((await markItemDamage(item, { marks: null })).written, false);
  assert.equal(item.writes, 0, "no figure, no write");
  await markItemDamage(item, { marks: 2 });
  assert.deepEqual(readItemState(item), { implementLevel: 5, damage: 2, log: [] });
  assert.equal(effectiveLevel(item), 3);
  await resetItemDamage(item);
  assert.equal(readItemState(item).damage, 0);
  assert.equal((await resetItemDamage(item)).written, false);
  assert.equal(item.writes, 2);
});

t("a flag holding junk reads as an empty record", () => {
  const s = readActorState(doc({ stigma: "no", corruption: { points: "x", log: 3 } }));
  assert.deepEqual(s, { stigma: [], corruption: { points: 0, wounds: 0, log: [] } });
  assert.deepEqual(readItemState(doc({ implementLevel: "x", damage: -4 })), { implementLevel: null, damage: 0, log: [] });
  assert.deepEqual(readItemState(doc({ implementLevel: 2, damage: 1, log: "x" })).log, []);
});

/* ------------------------- per-cast keys and reverts ------------------------- */

t("markDamage with a castId logs its marks, and the same castId is a replay", () => {
  const a = markDamage({ implementLevel: 6, damage: 0 }, { marks: 2, castId: "c1" });
  assert.deepEqual([a.written, a.state.damage, a.state.log], [true, 2, [{ castId: "c1", marks: 2 }]]);
  const again = markDamage(a.state, { marks: 2, castId: "c1" });
  assert.deepEqual([again.written, again.reason, again.state.damage], [false, "replay", 2]);
  const other = markDamage(a.state, { marks: 1, castId: "c2" });
  assert.deepEqual([other.state.damage, other.state.log.length], [3, 2]);
});

t("markDamage with no castId adds the damage and logs nothing, so no revert can take it back", () => {
  const a = markDamage({ implementLevel: 6, damage: 0 }, { marks: 2 });
  assert.deepEqual([a.written, a.state.damage, a.state.log], [true, 2, []]);
  assert.equal(unmarkDamage(a.state, { castId: "c1" }).reason, "nothing");
});

t("resetDamage clears the log with the damage", () => {
  const a = markDamage({ implementLevel: 6, damage: 0 }, { marks: 2, castId: "c1" });
  const r = resetDamage(a.state);
  assert.deepEqual([r.state.damage, r.state.log], [0, []]);
  assert.equal(markDamage(r.state, { marks: 2, castId: "c1" }).written, true, "a reset cast id may mark again");
});

t("unmarkDamage takes back exactly that cast's marks and leaves the others", () => {
  let s = markDamage({ implementLevel: 9, damage: 1 }, { marks: 2, castId: "c1" }).state;
  s = markDamage(s, { marks: 3, castId: "c2" }).state;
  const r = unmarkDamage(s, { castId: "c1" });
  assert.deepEqual([r.written, r.removed, r.state.damage, r.state.log], [true, 2, 4, [{ castId: "c2", marks: 3 }]]);
  assert.deepEqual([unmarkDamage(r.state, { castId: "c1" }).written, unmarkDamage(r.state, { castId: "c1" }).reason], [false, "nothing"]);
  assert.equal(unmarkDamage(r.state).reason, "nothing", "no castId");
  const floor = unmarkDamage({ implementLevel: 9, damage: 1, log: [{ castId: "c9", marks: 5 }] }, { castId: "c9" });
  assert.equal(floor.state.damage, 0, "never below 0");
});

t("addCorruption keeps the wounds it made due on its log entry", () => {
  const a = addCorruption(undefined, { castId: "k1", points: 7, wisdomScore: 5 });
  assert.deepEqual(a.state.corruption.log, [{ castId: "k1", at: null, points: 7, wounds: 1 }]);
  const b = addCorruption(a.state, { castId: "k2", points: 1, wisdomScore: 5 });
  assert.equal(b.state.corruption.log[1].wounds, 0);
});

t("unmarkCast takes back that cast's stigma, corruption points and wounds, and nobody else's", () => {
  let s = addStigma(undefined, { castId: "c1", cause: "failure", marks: 2 }).state;
  s = addStigma(s, { castId: "c2", cause: "botch", marks: 1 }).state;
  s = addCorruption(s, { castId: "c1", points: 6, wisdomScore: 5 }).state;
  s = addCorruption(s, { castId: "c3", points: 5, wisdomScore: 5 }).state;
  assert.deepEqual([s.corruption.points, s.corruption.wounds], [11, 2]);
  const r = unmarkCast(s, { castId: "c1" });
  assert.deepEqual([r.written, r.removed], [true, { stigma: 2, points: 6, wounds: 1 }]);
  assert.deepEqual(r.state.stigma.map((e) => e.castId), ["c2"]);
  assert.deepEqual([r.state.corruption.points, r.state.corruption.wounds, r.state.corruption.log.map((e) => e.castId)], [5, 1, ["c3"]]);
  const stigmaOnly = unmarkCast(r.state, { castId: "c2" });
  assert.deepEqual([stigmaOnly.written, stigmaOnly.removed.stigma, stigmaOnly.state.corruption.points], [true, 1, 5]);
  const none = unmarkCast(r.state, { castId: "c1" });
  assert.deepEqual([none.written, none.reason], [false, "nothing"]);
  assert.equal(unmarkCast(r.state).reason, "nothing", "no castId");
});

t("unmarkCast never takes wounds or points below 0", () => {
  const raw = { stigma: [], corruption: { points: 2, wounds: 0, log: [{ castId: "k1", at: null, points: 9, wounds: 4 }] } };
  const r = unmarkCast(raw, { castId: "k1" });
  assert.deepEqual([r.state.corruption.points, r.state.corruption.wounds], [0, 0]);
  assert.equal(r.removed.wounds, 0, "removed counts what actually came off");
});

await ta("unrecordCast and unmarkItemDamage write once, and a cast they hold nothing for writes nothing", async () => {
  const actor = doc();
  await recordStigma(actor, { castId: "c1", cause: "failure", marks: 2 });
  await recordCorruption(actor, { castId: "c1", points: 5, wisdomScore: 5 });
  assert.equal(actor.writes, 2);
  const r = await unrecordCast(actor, { castId: "c1" });
  assert.equal(r.written, true);
  assert.deepEqual(readActorState(actor), { stigma: [], corruption: { points: 0, wounds: 0, log: [] } });
  assert.equal((await unrecordCast(actor, { castId: "c1" })).written, false);
  assert.equal(actor.writes, 3);
  const item = doc({ implementLevel: 5, damage: 0 });
  await markItemDamage(item, { marks: 2, castId: "c1" });
  assert.equal((await markItemDamage(item, { marks: 2, castId: "c1" })).reason, "replay");
  assert.equal(item.writes, 1, "a replay writes nothing");
  await unmarkItemDamage(item, { castId: "c1" });
  assert.deepEqual(readItemState(item), { implementLevel: 5, damage: 0, log: [] });
  assert.equal((await unmarkItemDamage(item, { castId: "c1" })).written, false);
  assert.equal(item.writes, 2);
});

t("stepStigma adds one entry per press under fresh hand ids, and takes the newest off", () => {
  let s = stepStigma(undefined, { by: 1, at: 5 });
  s = stepStigma(s.state, { by: 1, at: 6 });
  assert.equal(stigmaCount(s.state), 2, "two presses are two entries, never a replay");
  assert.equal(new Set(s.state.stigma.map((e) => e.castId)).size, 2);
  assert.equal(s.state.stigma[0].cause, "hand");
  const down = stepStigma(s.state, { by: -1 });
  assert.equal(down.written, true);
  assert.equal(stigmaCount(down.state), 1);
  assert.equal(down.state.stigma[0].at, 5, "the newest went");
  assert.equal(stepStigma(stepStigma(down.state, { by: -1 }).state, { by: -1 }).reason, "empty");
  assert.equal(stepStigma(undefined, { by: 0 }).reason, "noFigure");
});

t("stepStigma skips an id a cast or an earlier hand already holds", () => {
  const s = addStigma(undefined, { castId: "hand:1", marks: 1 }).state;
  const r = stepStigma(s, { by: 1 });
  assert.deepEqual(r.state.stigma.map((e) => e.castId), ["hand:1", "hand:2"]);
});

t("a hand mark made after a purify is not mistaken for one the purify removed, so an undo restores every mark", () => {
  let s = stepStigma(undefined, { by: 1, at: 1, unique: "a" }).state;
  s = stepStigma(s, { by: 1, at: 1, unique: "b" }).state;
  const removed = s.stigma;
  const after = stepStigma(purify(s).state, { by: 1, at: 1, unique: "c" }).state;
  const restored = unpurify(after, { entries: removed });
  assert.equal(restored.written, true);
  assert.equal(stigmaCount(restored.state), 3, "two restored and the new one kept");
});

t("stepCorruption up adds one point and follows the wound rule; down right after takes that step back with its wounds", () => {
  let s = stepCorruption(undefined, { by: 1, wisdomScore: 2, cap: 5 });
  assert.deepEqual([s.written, s.woundsDue, s.state.corruption.points, s.state.corruption.wounds], [true, 0, 1, 0]);
  s = stepCorruption(s.state, { by: 1, wisdomScore: 2, cap: 5 });
  assert.deepEqual([s.woundsDue, s.state.corruption.points, s.state.corruption.wounds], [1, 2, 1], "the second point reaches a multiple");
  const down = stepCorruption(s.state, { by: -1 });
  assert.deepEqual([down.written, down.removed, down.state.corruption.points, down.state.corruption.wounds], [true, { points: 1, wounds: 1 }, 1, 0]);
  assert.equal(down.state.corruption.log.length, 1);
  assert.equal(stepCorruption(stepCorruption(down.state, { by: -1 }).state, { by: -1 }).reason, "empty");
  assert.equal(stepCorruption(undefined, { by: 2 }).reason, "noFigure");
});

t("stepCorruption down after a cast takes one point off, leaves the cast's entry and wounds, and a revert still takes the cast back", () => {
  const stigma = addStigma(undefined, { castId: "c1", marks: 1 }).state;
  const s = addCorruption(stigma, { castId: "c1", points: 4, wisdomScore: 3 }).state;
  const r = stepCorruption(s, { by: -1, unique: "u1" });
  assert.deepEqual([r.written, r.removed, r.state.corruption.points, r.state.corruption.wounds, stigmaCount(r.state)], [true, { points: 1, wounds: 0 }, 3, 1, 1]);
  assert.deepEqual(r.state.corruption.log.map((e) => [e.castId, e.points]), [["c1", 4], ["hand:u1", -1]]);
  const again = stepCorruption(r.state, { by: -1, unique: "u2" });
  assert.equal(again.state.corruption.points, 2, "a second step down after a step down logs another point off");
  const reverted = unmarkCast(again.state, { castId: "c1" });
  assert.deepEqual([reverted.state.corruption.points, reverted.state.corruption.wounds], [0, 0], "the revert takes the cast's points and wounds, never below 0");
});

t("unpurify puts the removed entries back ahead of newer ones, once", () => {
  const before = addStigma(addStigma(undefined, { castId: "c1", at: 1, cause: "x", marks: 2 }).state, { castId: "c2", at: 2, cause: "x", marks: 1 }).state;
  const cleared = purify(before).state;
  const newer = addStigma(cleared, { castId: "c3", at: 9, cause: "x", marks: 1 }).state;
  const r = unpurify(newer, { entries: before.stigma });
  assert.equal(r.written, true);
  assert.deepEqual(r.state.stigma.map((e) => e.castId), ["c1", "c1", "c2", "c3"]);
  const again = unpurify(r.state, { entries: before.stigma });
  assert.deepEqual([again.written, again.reason], [false, "replay"], "a second undo writes nothing");
  assert.equal(unpurify(newer, { entries: [] }).reason, "empty");
});

t("setImplementLevel keeps damage and the log, and refuses a level that is not a whole number from one", () => {
  const s = { implementLevel: 3, damage: 1, log: [{ castId: "c1", marks: 1 }] };
  const r = setImplementLevel(s, { level: 4 });
  assert.deepEqual(r.state, { implementLevel: 4, damage: 1, log: [{ castId: "c1", marks: 1 }] });
  assert.equal(setImplementLevel(s, { level: 3 }).reason, "unchanged");
  for (const level of [0, -1, 2.5, "3", null, undefined]) assert.equal(setImplementLevel(s, { level }).reason, "noFigure", String(level));
  assert.equal(setImplementLevel(undefined, { level: 1 }).state.implementLevel, 1, "a plain item takes its first level");
});

t("mayWriteCeremony reads ownership of the document alone", () => {
  assert.equal(mayWriteCeremony({ isOwner: true }), true);
  assert.equal(mayWriteCeremony({ isOwner: false }), false);
  assert.equal(mayWriteCeremony({ isOwner: true, role: 1, isGM: false }), true, "no role is read");
  assert.equal(mayWriteCeremony({ isOwner: false, isGM: true }), false, "a role does not stand in for ownership");
  assert.equal(mayWriteCeremony(null), false);
});

await ta("the document helpers write once, and purifyActor carries what it removed for the undo", async () => {
  const actor = doc();
  await stepActorStigma(actor, { by: 1, at: 1 });
  await stepActorStigma(actor, { by: 1, at: 2 });
  await stepActorCorruption(actor, { by: 1, wisdomScore: 9 });
  assert.equal(actor.writes, 3);
  assert.equal((await stepActorStigma(doc(), { by: -1 })).written, false);
  const purified = await purifyActor(actor);
  assert.equal(purified.removed.length, 2);
  assert.equal(stigmaCount(readActorState(actor)), 0);
  const writes = actor.writes;
  assert.equal((await unpurifyActor(actor, { entries: purified.removed })).written, true);
  assert.equal(stigmaCount(readActorState(actor)), 2);
  assert.equal((await unpurifyActor(actor, { entries: purified.removed })).written, false);
  assert.equal(actor.writes, writes + 1, "the second undo writes nothing");
  const item = doc({ implementLevel: 2, damage: 1, log: [] });
  assert.equal((await setItemImplementLevel(item, { level: 5 })).written, true);
  assert.deepEqual(readItemState(item), { implementLevel: 5, damage: 1, log: [] });
  assert.equal((await setItemImplementLevel(item, { level: 5 })).written, false);
});

console.log(`\n${n} ceremony-state tests passed`);
