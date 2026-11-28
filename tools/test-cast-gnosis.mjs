/**
 * Offline tests for the gnosis procedure's pure core
 * (`scripts/magic/cast-gnosis.mjs`): the throw's input and dice, the writes and
 * their undo, the lost path, the casting time and the findings. Foundry-free.
 * Every table, count, score and name below is invented, in the shapes the
 * importer stores them, so this file carries no book content. The writers are
 * the real ones (`ceremony-state.mjs`) over flag-keeping document stubs, so a
 * replay and a revert are checked against the real ledgers.
 *
 * Usage: node tools/test-cast-gnosis.mjs
 */
import assert from "node:assert/strict";

const G = await import("../scripts/magic/cast-gnosis.mjs");
const S = await import("../scripts/magic/ceremony-state.mjs");
const { readCeremonyTables } = await import("../scripts/magic/ceremony-tables.mjs");
const { resolveCeremony } = await import("../scripts/magic/ceremony.mjs");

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

/* ----------------------------- invented tables ----------------------------- */

const RAW = {
  performanceGrid: {
    columns: { c1: "1-5", c2: "6+" },
    r1: { c1: "9+", c2: "7+" },
    r2: { c1: "12+", c2: "10+" },
    r3: { c1: "15+", c2: "13+" },
  },
  paceTable: {
    r1: { pace: "Hasty", time: "7 weeks*", throwModifier: "−2", automaticFailure: "1-3", mishapDegree: "By tier, less one" },
    r2: { pace: "Regular", time: "13 days", throwModifier: "0", automaticFailure: "1", mishapDegree: "By tier" },
    r3: { pace: "Methodical", time: "—", throwModifier: "+2", automaticFailure: "1-2", mishapDegree: "By tier, plus 1" },
  },
  ceremonyDegree: { r1: { min: 1, max: 2, degree: "Alpha" }, r2: { min: 3, max: 4, degree: "Beta" }, r3: { min: 5, max: 6, degree: "Gamma" } },
  mishapTable: {
    r1: { label: 1, c1: "R1 D1", c2: "R1 D2", c3: "R1 D3" },
    r2: { label: 2, c1: "R2 D1", c2: "R2 D2", c3: "R2 D3" },
    r3: { label: 3, c1: "R3 D1", c2: "R3 D2", c3: "R3 D3" },
    r4: { label: 4, c1: "R4 D1", c2: "R4 D2", c3: "R4 D3" },
  },
  botchProse: { damageOnBotch: 2 },
  corruptionProse: { creates: 3 },
  purificationProse: { stigmaOnFailure: 2, souls: 4, rest: "rest words", rite: "rite words" },
};

/** The tables a world holds: `RAW` with some tables dropped or replaced, read the way the registry reads them. */
const tablesOf = (without = [], replace = {}, byHand = []) => {
  const raw = { ...RAW, ...replace };
  for (const id of without) delete raw[id];
  return readCeremonyTables("gnosis", {
    table: (_doc, id) => raw[id] ?? null,
    citeOf: (_doc, id) => `Cite ${id}`,
    isOverridden: (_doc, id) => byHand.includes(id),
  });
};

/* -------------------------------- the world -------------------------------- */

/** A document that keeps its ceremony flag and counts its writes. */
const makeDoc = (extra, flag) => {
  const d = {
    writes: 0,
    flags: flag === undefined ? {} : { "acks-extras": { ceremony: flag } },
    getFlag: (m, k) => d.flags[m]?.[k],
    setFlag: async (m, k, v) => {
      d.writes++;
      (d.flags[m] ??= {})[k] = v;
    },
    ...extra,
  };
  return d;
};

const loc = (key, data = {}) => `${key}${JSON.stringify(data)}`;

/**
 * One cast's world: an invoker with a Wisdom score of `score` and character
 * level 4, a set at implement level 5, the real writers, and a die that answers
 * the scripted `queue` and throws on any die nobody scripted.
 */
function world({ queue = [], score = 10, tables = tablesOf(), kind = "creates", capAt = () => 2, setOwner = true, over = {} } = {}) {
  const set = makeDoc({ uuid: "Item.set1", name: "Set One", isOwner: setOwner }, { implementLevel: 5, damage: 0 });
  const actor = makeDoc({ uuid: "Actor.a1", name: "Invoker", type: "character", system: { scores: { wis: { value: score, mod: 1 } }, details: { level: 4 } }, items: [set] });
  const spell = { uuid: "Item.sp1", name: "Rite", flags: { "acks-extras": { spell: { corruption: kind } } } };
  const items = new Map([[set.uuid, set]]);
  const formulas = [];
  const posts = [];
  const dice = [...queue];
  const deps = {
    rollDie: async (formula) => {
      formulas.push(formula);
      assert.ok(dice.length, `a die nobody scripted: ${formula}`);
      const total = dice.shift();
      return { total, roll: { formula, total } };
    },
    readTables: () => tables,
    readActorState: S.readActorState,
    recordStigma: S.recordStigma,
    markItemDamage: S.markItemDamage,
    recordCorruption: S.recordCorruption,
    unrecordCast: S.unrecordCast,
    unmarkItemDamage: S.unmarkItemDamage,
    capAt,
    resolve: (uuid) => items.get(uuid) ?? null,
    classFor: () => ({ name: "class" }),
    loc,
    bucketLoc: (key) => key,
    postCastCard: async (card, options) => posts.push({ card, options }),
    now: () => 77,
    ...over,
  };
  const proc = G.makeGnosisProcedure(deps);
  const ctx = (extra = {}) => ({ actor, spell, tradition: { key: "tr" }, classItem: { name: "class" }, invocationLevel: 2, casterLevel: 3, moment: "resolve", castId: "cast1", resolve: deps.resolve, ...extra });
  const pick = { picked: { implements: set.uuid } };
  return { set, actor, spell, formulas, posts, dice, deps, proc, ctx, pick };
}

/** The lang root the procedure words itself under, read from its own label so no whole key is written here. */
const ROOT = world().proc.label.replace(/\.label$/, "");

const rowOf = (sections, sectionKey, rowKey) => sections.find((s) => s.key === sectionKey)?.rows.find((r) => r.key === rowKey);
const state = (actor) => S.readActorState(actor);

/* ------------------------------- small readers ------------------------------- */

t("paceOf takes a named pace, else hasty in a fight and regular outside one", () => {
  assert.equal(G.paceOf({ moment: "free" }, { pace: "methodical" }), "methodical");
  assert.equal(G.paceOf({ moment: "free" }, {}), "regular");
  assert.equal(G.paceOf({ moment: "declare" }, {}), "hasty");
  assert.equal(G.paceOf({ moment: "resolve" }, { pace: "brisk" }), "hasty", "an unknown pace is not a pace");
  assert.equal(G.paceOf({ moment: "long" }, { pace: "regular" }), "regular", "a named pace stands in a fight");
});

t("situationalOf reads a trimmed finite number and nothing else", () => {
  assert.equal(G.situationalOf({ situational: " 3 " }), 3);
  assert.equal(G.situationalOf({ situational: "-2" }), -2);
  assert.equal(G.situationalOf({ situational: 4 }), 4);
  for (const v of ["", "  ", "x", "2x", null, undefined, NaN, true, {}]) assert.equal(G.situationalOf({ situational: v }), null, String(v));
  assert.equal(G.situationalOf(undefined), null);
});

t("gnosisInput reads the character's own level and Wisdom, the set, the prose marks and the stigma held", () => {
  const w = world();
  w.actor.flags["acks-extras"] = { ceremony: { stigma: [{ castId: "x", at: null, cause: "failure" }], corruption: { points: 0, wounds: 0, log: [] } } };
  const seen = [];
  const input = G.gnosisInput(w.ctx(), { ...w.pick, pace: "methodical", situational: "2" }, { prose: tablesOf().prose, capAt: (...a) => (seen.push(a), 9), readActorState: S.readActorState });
  assert.equal(seen[0][2], 4, "the cap reads the character's level, not the caster level");
  assert.deepEqual(input, {
    invocationLevel: 2,
    invokerLevel: 3,
    pace: "methodical",
    wisdomMod: 1,
    wisdomScore: 10,
    situational: 2,
    set: { effectiveLevel: 5 },
    marks: { stigmaOnFailure: 2, damageOnBotch: 2 },
    stigma: 1,
    threshold: 9,
    inCombat: true,
    extraParts: [],
  });
  const bare = G.gnosisInput(w.ctx({ moment: "free" }), {}, { readActorState: S.readActorState });
  assert.deepEqual([bare.set, bare.threshold, bare.marks, bare.inCombat], [null, null, { stigmaOnFailure: null, damageOnBotch: null }, false]);
});

/* ---------------------------------- the dice ---------------------------------- */

await ta("throwCeremony throws only the dice the resolver asks for", async () => {
  const run = async (queue, input) => {
    const w = world({ queue });
    const base = G.gnosisInput(w.ctx(), { ...w.pick, pace: "hasty" }, { prose: tablesOf().prose, capAt: null, readActorState: S.readActorState });
    const out = await G.throwCeremony({ ...base, ...input }, tablesOf(), w.deps.rollDie);
    return { out, formulas: w.formulas };
  };
  const success = await run([18], {});
  assert.deepEqual([success.formulas, success.out.result.outcome, success.out.rolls.length], [["1d20"], "success", 1]);
  const failure = await run([8], {});
  assert.deepEqual([failure.formulas, failure.out.result.outcome], [["1d20"], "failure"]);
  const passed = await run([2, 20], {});
  assert.deepEqual([passed.formulas, passed.out.result.mishap.passed], [["1d20", "1d20"], true], "a mishap throw that passes asks for no face");
  const full = await run([2, 3, 3], {});
  assert.deepEqual(full.formulas, ["1d20", "1d20", "1d4"], "the face is the table's own die");
  assert.deepEqual([full.out.result.mishap.degreeWord, full.out.result.mishap.cell], ["Alpha", "R3 D1"]);
  const hurt = await run([3, 3], { hurt: true });
  assert.deepEqual([hurt.formulas, hurt.out.result.outcome, hurt.out.input.natural], [["1d20", "1d4"], "botch", undefined], "a hurt invoker throws no natural");
  const lost = await run([1, 1], { invocationLevel: 1, hurt: true });
  assert.deepEqual([lost.formulas, lost.out.result.mishap.setLost], [["1d20"], true], "a lost set rolls no face");
});

await ta("a mishap table with no rows leaves its face pending and throws no die for it", async () => {
  const w = world({ queue: [2, 3], tables: tablesOf(["mishapTable"]) });
  const base = G.gnosisInput(w.ctx(), { pace: "hasty" }, { prose: null, capAt: null, readActorState: S.readActorState });
  const out = await G.throwCeremony(base, tablesOf(["mishapTable"]), w.deps.rollDie);
  assert.deepEqual(w.formulas, ["1d20", "1d20"]);
  assert.equal(out.result.mishap.pending, "mishapFace");
});

/* ------------------------------- perform: success ------------------------------- */

await ta("a success writes corruption (multiplier times level) and no stigma, and proceeds", async () => {
  const w = world({ queue: [18] });
  const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  assert.equal(out.proceed, true);
  assert.deepEqual(w.formulas, ["1d20"]);
  assert.equal(out.rolls.length, 1);
  assert.deepEqual(state(w.actor).stigma, []);
  assert.deepEqual([state(w.actor).corruption.points, state(w.actor).corruption.wounds], [6, 0]);
  assert.deepEqual(out.undo, { castId: "cast1", itemUuid: null, stigma: 0, damage: 0, corruption: { points: 6, wounds: 0 } });
  const row = rowOf(out.sections, "marks", "corruption");
  assert.deepEqual([row.total, row.detail.data, row.reason], [6, { from: 0, to: 6 }, null]);
  assert.equal(row.tips.total[0].data.cite, "Cite corruptionProse");
  assert.equal(rowOf(out.sections, "marks", "stigma"), undefined);
  assert.equal(w.set.writes, 0, "a success touches no set");
  assert.equal(out.sections.find((s) => s.key === "mishap"), undefined);
});

await ta("corruption makes wounds due at the Wisdom score, capped, and the wounds row opens the press", async () => {
  const w = world({ queue: [18], score: 5 });
  const out = await w.proc.perform(w.ctx(), { pace: "hasty" });
  assert.deepEqual([state(w.actor).corruption.points, state(w.actor).corruption.wounds], [6, 1]);
  assert.deepEqual(out.undo.corruption, { points: 6, wounds: 1 });
  const wounds = rowOf(out.sections, "marks", "wounds");
  assert.deepEqual([wounds.total, wounds.detail.data, wounds.press], [1, { wounds: 1, cap: 2 }, "mortalWounds"]);
  const capped = world({ queue: [18], score: 1, capAt: () => 2 });
  await capped.proc.perform(capped.ctx(), { pace: "hasty" });
  assert.equal(state(capped.actor).corruption.wounds, 2, "the tradition's cap stops the wounds");
});

await ta("a spell of no corruption kind writes nothing on a success", async () => {
  for (const kind of ["none", "", null, "bogus"]) {
    const w = world({ queue: [18], kind });
    const out = await w.proc.perform(w.ctx(), { pace: "hasty" });
    assert.equal(w.actor.writes, 0);
    assert.equal(out.undo, null);
    assert.equal(out.sections.find((s) => s.key === "marks"), undefined);
  }
  const souls = world({ queue: [18], kind: "souls", tables: tablesOf([], { purificationProse: { stigmaOnFailure: 2, souls: 5 } }) });
  await souls.proc.perform(souls.ctx(), { pace: "hasty" });
  assert.equal(state(souls.actor).corruption.points, 10, "the souls multiplier by the level");
});

/* ------------------------------- perform: failure ------------------------------- */

await ta("a failure writes stigma and no corruption and no set damage", async () => {
  const w = world({ queue: [8] });
  const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  assert.equal(out.proceed, false);
  assert.deepEqual(state(w.actor).stigma.map((e) => [e.castId, e.at, e.cause]), [["cast1", 77, "failure"], ["cast1", 77, "failure"]]);
  assert.deepEqual(state(w.actor).corruption, { points: 0, wounds: 0, log: [] });
  assert.equal(w.set.writes, 0);
  assert.deepEqual(out.undo, { castId: "cast1", itemUuid: null, stigma: 2, damage: 0, corruption: null });
  const row = rowOf(out.sections, "marks", "stigma");
  assert.deepEqual([row.total, row.detail.data], [2, { from: 0, to: 2, threshold: 2 }]);
  const prior = world({ queue: [8] });
  prior.actor.flags["acks-extras"] = { ceremony: { stigma: [{ castId: "old", at: null, cause: "failure" }], corruption: { points: 0, wounds: 0, log: [] } } };
  const more = await prior.proc.perform(prior.ctx(), { pace: "hasty" });
  const after = rowOf(more.sections, "marks", "stigma");
  assert.deepEqual([after.total, after.detail.data], [3, { from: 1, to: 3, threshold: 2 }], "the row names the count after, from a ledger that was not empty");
  assert.equal(rowOf(out.sections, "marks", "damage"), undefined);
  const first = rowOf(out.sections, "throw", "throw");
  assert.deepEqual([first.natural, first.total, first.target, first.outcome], [8, 7, 12, "failure"]);
  assert.deepEqual(first.tips.total.map((f) => f.key), [`${ROOT}.tip.part.pace`, `${ROOT}.tip.part.wisdom`]);
  assert.equal(first.tips.total[1].data.score, 10, "the Wisdom part names the score");
});

/* -------------------------------- perform: botch -------------------------------- */

await ta("a botch writes stigma and set damage and rolls the mishap dice only as the resolver asks", async () => {
  const w = world({ queue: [2, 3, 3] });
  const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  assert.deepEqual(w.formulas, ["1d20", "1d20", "1d4"]);
  assert.equal(out.proceed, false);
  assert.equal(state(w.actor).stigma.length, 2);
  assert.equal(state(w.actor).stigma[0].cause, "botch");
  assert.deepEqual(S.readItemState(w.set), { implementLevel: 5, damage: 2, log: [{ castId: "cast1", marks: 2 }] });
  assert.deepEqual(out.undo, { castId: "cast1", itemUuid: "Item.set1", stigma: 2, damage: 2, corruption: null });
  assert.deepEqual(state(w.actor).corruption.points, 0);
  const damage = rowOf(out.sections, "marks", "damage");
  assert.deepEqual([damage.total, damage.detail.data], [2, { set: "Set One", from: 5, to: 3 }]);
  assert.deepEqual(rowOf(out.sections, "throw", "throw").tips.outcome.map((f) => f.key), [`${ROOT}.tip.botchBand`, `${ROOT}.tip.cite`]);
  const mishap = out.sections.find((s) => s.key === "mishap");
  assert.deepEqual(mishap.rows.map((r) => r.key), ["mishapThrow", "degree", "mishap"]);
  assert.deepEqual([mishap.rows[0].passed, mishap.rows[1].detail.data, mishap.rows[2].cell, mishap.rows[2].detail.data], [false, { word: "Alpha", level: 1 }, "R3 D1", { die: "1d4", face: 3 }]);
});

await ta("a mishap throw that passes shows no degree and no face", async () => {
  const w = world({ queue: [2, 20] });
  const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  assert.deepEqual(w.formulas, ["1d20", "1d20"]);
  assert.deepEqual(out.sections.find((s) => s.key === "mishap").rows.map((r) => [r.key, r.passed]), [["mishapThrow", true]]);
  assert.equal(S.readItemState(w.set).damage, 2, "the botch still marks the set");
});

await ta("a lost set writes no damage and its row says so", async () => {
  const w = world({ queue: [2, 1] });
  const out = await w.proc.perform(w.ctx({ invocationLevel: 1 }), { ...w.pick, pace: "hasty" });
  assert.deepEqual(w.formulas, ["1d20", "1d20"], "no face for a lost set");
  assert.equal(w.set.writes, 0);
  assert.equal(state(w.actor).stigma.length, 2, "the stigma stands");
  const damage = rowOf(out.sections, "marks", "damage");
  assert.deepEqual([damage.reason, damage.total], ["setLost", null]);
  assert.deepEqual(out.sections.find((s) => s.key === "mishap").rows.map((r) => r.key), ["mishapThrow", "setLost"]);
  assert.deepEqual(out.undo, { castId: "cast1", itemUuid: null, stigma: 2, damage: 0, corruption: null });
});

await ta("no set picked writes no damage and its row says so", async () => {
  const w = world({ queue: [2, 20] });
  const out = await w.proc.perform(w.ctx(), { pace: "hasty" });
  assert.equal(w.set.writes, 0);
  assert.equal(rowOf(out.sections, "marks", "damage").reason, "noSet");
  assert.equal(state(w.actor).stigma.length, 2);
});

await ta("a set the seat does not own is not written: Foundry's own permission decides, and the row says so", async () => {
  const w = world({ queue: [2, 20], setOwner: false });
  const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  assert.equal(w.set.writes, 0, "no write to a set whose isOwner is false");
  assert.equal(rowOf(out.sections, "marks", "damage").reason, "notOwner");
  assert.equal(out.undo.itemUuid, null);
  assert.equal(state(w.actor).stigma.length, 2, "the caster's own stigma is still written");
});

/* --------------------------- perform: missing figures --------------------------- */

await ta("a blank target throws and posts the die but writes nothing, with no undo", async () => {
  const w = world({ queue: [10] });
  const out = await w.proc.perform(w.ctx({ invocationLevel: 4 }), { ...w.pick, pace: "hasty" });
  assert.deepEqual(w.formulas, ["1d20"]);
  assert.equal(out.rolls.length, 1);
  assert.equal(out.proceed, false);
  assert.equal(out.undo, null);
  assert.equal(w.actor.writes + w.set.writes, 0);
  const row = rowOf(out.sections, "throw", "throw");
  assert.deepEqual([row.target, row.outcome, row.tips.target.map((f) => f.key)], [null, null, [`${ROOT}.tip.cite`]], "the page alone");
  assert.equal(row.tips.target[0].data.cite, "Cite performanceGrid");
  assert.equal(out.sections.length, 1);
});

await ta("a figure the world did not import writes nothing for its mark and shows the page alone", async () => {
  const bare = tablesOf([], { botchProse: {}, purificationProse: {}, corruptionProse: {} });
  const b = world({ queue: [2, 20], tables: bare });
  const botch = await b.proc.perform(b.ctx(), { ...b.pick, pace: "hasty" });
  assert.equal(b.actor.writes + b.set.writes, 0);
  assert.equal(botch.undo, null);
  const stigma = rowOf(botch.sections, "marks", "stigma");
  assert.deepEqual([stigma.total, stigma.reason, stigma.tips.total[0].key, stigma.tips.total[0].data.cite], [null, "noFigure", `${ROOT}.tip.cite`, "Cite purificationProse"]);
  assert.equal(rowOf(botch.sections, "marks", "damage").reason, "noFigure");
  const s = world({ queue: [18], tables: bare });
  const success = await s.proc.perform(s.ctx(), { pace: "hasty" });
  assert.equal(s.actor.writes, 0);
  const row = rowOf(success.sections, "marks", "corruption");
  assert.deepEqual([row.total, row.reason, row.tips.total[0].key], [null, "noFigure", `${ROOT}.tip.cite`]);
  assert.equal(rowOf(success.sections, "marks", "wounds"), undefined);
  const hand = world({ queue: [18], tables: tablesOf([], { corruptionProse: {} }, ["corruptionProse"]) });
  const byHand = await hand.proc.perform(hand.ctx(), { pace: "hasty" });
  assert.equal(rowOf(byHand.sections, "marks", "corruption").tips.total[0].key, `${ROOT}.tip.byHand`, "an overridden table has no page to point at");
});

await ta("one write that throws does not stop the next, and the undo names only what was written", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const w = world({ queue: [2, 20], over: { recordStigma: async () => { throw new Error("denied"); } } });
    const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
    assert.equal(rowOf(out.sections, "marks", "stigma").reason, "failed");
    assert.equal(S.readItemState(w.set).damage, 2);
    assert.deepEqual(out.undo, { castId: "cast1", itemUuid: "Item.set1", stigma: 0, damage: 2, corruption: null });
  } finally {
    console.error = quiet;
  }
});

/* ---------------------------------- replay and revert ---------------------------------- */

await ta("replaying the same castId writes nothing twice", async () => {
  const w = world({ queue: [2, 20, 2, 20] });
  const first = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  const writes = [w.actor.writes, w.set.writes];
  const again = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  assert.deepEqual([w.actor.writes, w.set.writes], writes, "no second write");
  assert.equal(state(w.actor).stigma.length, 2);
  assert.equal(S.readItemState(w.set).damage, 2);
  assert.ok(first.undo);
  assert.equal(again.undo, null, "nothing written, nothing to undo");
  assert.equal(rowOf(again.sections, "marks", "stigma").reason, "replay");
  const ok = world({ queue: [18, 18] });
  await ok.proc.perform(ok.ctx(), { pace: "hasty" });
  await ok.proc.perform(ok.ctx(), { pace: "hasty" });
  assert.equal(state(ok.actor).corruption.points, 6, "corruption is keyed by the cast too");
});

await ta("revert removes exactly that cast's stigma, damage, corruption and wounds", async () => {
  const w = world({ queue: [8, 2, 20, 2, 20, 18, 18], score: 5, capAt: () => 9 });
  const undos = {};
  for (const id of ["A", "B", "B2", "C", "D"]) {
    const out = await w.proc.perform(w.ctx({ castId: id }), { ...w.pick, pace: "hasty" });
    undos[id] = out.undo;
  }
  assert.deepEqual(state(w.actor).stigma.map((e) => e.castId), ["A", "A", "B", "B", "B2", "B2"]);
  assert.deepEqual([state(w.actor).corruption.points, state(w.actor).corruption.wounds], [12, 2]);
  assert.equal(S.readItemState(w.set).damage, 4);

  await w.proc.revert(w.ctx(), undos.B);
  assert.deepEqual(state(w.actor).stigma.map((e) => e.castId), ["A", "A", "B2", "B2"], "B's stigma is gone, the others stand");
  assert.equal(S.readItemState(w.set).damage, 2, "B's damage is gone, B2's stands");
  assert.deepEqual([state(w.actor).corruption.points, state(w.actor).corruption.wounds], [12, 2], "both successes stand");

  await w.proc.revert(w.ctx(), undos.C);
  assert.deepEqual([state(w.actor).corruption.points, state(w.actor).corruption.wounds, state(w.actor).corruption.log.map((e) => e.castId)], [6, 1, ["D"]], "C's points and wounds are gone, D's stand");
  assert.equal(S.readItemState(w.set).damage, 2);

  await w.proc.revert(w.ctx(), undos.D);
  await w.proc.revert(w.ctx(), undos.B2);
  await w.proc.revert(w.ctx(), undos.A);
  assert.deepEqual(state(w.actor), { stigma: [], corruption: { points: 0, wounds: 0, log: [] } });
  assert.equal(S.readItemState(w.set).damage, 0);
});

await ta("a revert does not undo a later reset, and a set that left is skipped", async () => {
  const w = world({ queue: [2, 20] });
  const out = await w.proc.perform(w.ctx(), { ...w.pick, pace: "hasty" });
  await S.resetItemDamage(w.set);
  const writes = w.set.writes;
  await w.proc.revert(w.ctx(), out.undo);
  assert.equal(w.set.writes, writes, "the reset cleared the log, so the revert has nothing to take off");
  const gone = world({ queue: [2, 20] });
  const done = await gone.proc.perform(gone.ctx(), { ...gone.pick, pace: "hasty" });
  await gone.proc.revert(gone.ctx({ resolve: () => null }), done.undo);
  assert.equal(state(gone.actor).stigma.length, 0, "the stigma is still taken back");
});

/* ---------------------------------- lost ---------------------------------- */

await ta("lost runs as a botch with the invoker hurt, writes no corruption, and posts a card Revert can use", async () => {
  const w = world({ queue: [3, 3] });
  const declaration = { castId: "lost1", pending: { spellUuid: "Item.sp1", invocationLevel: "2", casterLevel: "3", visibility: "gmroll", procedure: { ...w.pick, pace: "hasty" } } };
  const thin = { actor: w.actor, spell: w.spell, tradition: { key: "tr" }, classItem: { name: "class" } };
  await w.proc.lost(thin, declaration);
  assert.deepEqual(w.formulas, ["1d20", "1d4"], "no natural is thrown for a hurt invoker");
  assert.deepEqual(state(w.actor).stigma.map((e) => [e.castId, e.cause]), [["lost1", "botch"], ["lost1", "botch"]]);
  assert.deepEqual(S.readItemState(w.set), { implementLevel: 5, damage: 2, log: [{ castId: "lost1", marks: 2 }] });
  assert.deepEqual(state(w.actor).corruption.points, 0, "no corruption on a lost cast, whatever the spell's kind");
  assert.equal(w.posts.length, 1);
  const { card, options } = w.posts[0];
  assert.equal(options.mode, "gmroll");
  assert.equal(options.rolls.length, 2);
  assert.deepEqual([card.castId, card.spellUuid, card.casterUuid, card.invocationLevel, card.order, card.rows], ["lost1", "Item.sp1", "Actor.a1", 2, [], {}]);
  assert.equal(card.lines[0], loc(`${ROOT}.line.lost`));
  assert.deepEqual([card.procedure.kind, card.procedure.undo], ["gnosis", { castId: "lost1", itemUuid: "Item.set1", stigma: 2, damage: 2, corruption: null }]);
  assert.equal(rowOf(card.procedure.sections, "throw", "throw").natural, null);
  assert.equal(rowOf(card.procedure.sections, "throw", "throw").outcome, "botch");
  await w.proc.revert(w.ctx({ castId: "x" }), card.procedure.undo);
  assert.deepEqual([state(w.actor).stigma, S.readItemState(w.set).damage], [[], 0]);
});

await ta("lost run twice on one castId writes once", async () => {
  const w = world({ queue: [3, 3, 3, 3] });
  const declaration = { castId: "lost2", pending: { invocationLevel: 2, casterLevel: 3, procedure: { ...w.pick, pace: "hasty" } } };
  const thin = { actor: w.actor, spell: w.spell, tradition: {}, classItem: {} };
  await w.proc.lost(thin, declaration);
  await w.proc.lost(thin, declaration);
  assert.equal(state(w.actor).stigma.length, 2);
  assert.equal(S.readItemState(w.set).damage, 2);
});

await ta("lost with a blank casterLevel throws as the character's level, and a blank target writes nothing", async () => {
  const w = world({ queue: [3, 3] });
  await w.proc.lost({ actor: w.actor, spell: w.spell, tradition: {}, classItem: {} }, { castId: "lost3", pending: { invocationLevel: 2, casterLevel: "", procedure: { pace: "hasty" } } });
  const target = rowOf(w.posts[0].card.procedure.sections, "throw", "throw").tips.target.find((f) => f.key.endsWith(".tip.target"));
  assert.equal(target.data.invoker, 4, "the character's level, not a blank read as 0");
  const bare = world({ queue: [] });
  const proc = G.makeGnosisProcedure({ ...bare.deps, readTables: () => tablesOf(["performanceGrid"]) });
  await proc.lost({ actor: bare.actor, spell: bare.spell, tradition: {}, classItem: {} }, { castId: "lost4", pending: { invocationLevel: 2, casterLevel: 3, procedure: {} } });
  assert.equal(bare.actor.writes, 0);
  assert.equal(bare.posts[0].card.procedure.undo, null);
  const nolevel = world({ queue: [] });
  await nolevel.proc.lost({ actor: nolevel.actor, spell: nolevel.spell, tradition: {}, classItem: {} }, { castId: "lost5", pending: { invocationLevel: null, casterLevel: 3, procedure: {} } });
  assert.equal(nolevel.actor.writes, 0, "no invocation level, no target, no write");
});

/* ------------------------------- casting time ------------------------------- */

t("paceTime answers a timed shape for a fixed time in a known unit, else null", () => {
  const tables = tablesOf();
  assert.deepEqual(G.paceTime(tables, "hasty"), { shape: "timed", value: 7, unit: "weeks", note: "" }, "a footnote mark is dropped");
  assert.deepEqual(G.paceTime(tables, "regular"), { shape: "timed", value: 13, unit: "days", note: "" });
  assert.equal(G.paceTime(tables, "methodical"), null, "a dash is no time");
  const odd = tablesOf([], { paceTable: { r1: { pace: "Hasty", time: "2 beats", throwModifier: "0", automaticFailure: "1", mishapDegree: "By tier" }, r2: { pace: "Regular", time: "a while", throwModifier: "0", automaticFailure: "1", mishapDegree: "By tier" } } });
  assert.equal(G.paceTime(odd, "hasty"), null, "an unknown unit");
  assert.equal(G.paceTime(odd, "regular"), null, "words with no time");
  assert.equal(G.paceTime(tablesOf(["paceTable"]), "regular"), null, "no table");
  assert.equal(G.paceTime(null, "regular"), null);
  assert.equal(G.paceTime(tables, "brisk"), null);
});

t("the procedure's castingTime follows the pace the cast would be thrown at", () => {
  const w = world();
  assert.deepEqual(w.proc.castingTime(w.ctx({ moment: "free" }), {}), { shape: "timed", value: 13, unit: "days", note: "" });
  assert.deepEqual(w.proc.castingTime(w.ctx({ moment: "declare" }), {}), { shape: "timed", value: 7, unit: "weeks", note: "" });
  assert.equal(w.proc.castingTime(w.ctx({ moment: "free" }), { pace: "methodical" }), null);
});

/* ---------------------------------- findings ---------------------------------- */

t("the findings drop noRoll and noSetHighEnough and carry notice, warn and tip", () => {
  assert.deepEqual(G.gnosisFindings([{ key: "noRoll" }, { key: "noSetHighEnough", needed: 2 }], { loc }), []);
  const w = world({ queue: [] });
  w.actor.flags["acks-extras"] = { ceremony: { stigma: [{ castId: "x" }, { castId: "y" }], corruption: { points: 0, wounds: 0, log: [] } } };
  const found = w.proc.verdicts(w.ctx({ moment: "declare" }), { pace: "regular" });
  assert.deepEqual(found.map((f) => f.key).sort(), ["nonHastyInCombat", "stigmaAtThreshold"]);
  const stigma = found.find((f) => f.key === "stigmaAtThreshold");
  assert.equal(stigma.notice, loc(`${ROOT}.blocked.stigmaAtThreshold`, { pace: "", missing: "", stigma: 2, threshold: 2 }));
  assert.equal(stigma.warn, loc(`${ROOT}.verdict.stigmaAtThreshold`, { pace: "", missing: "", stigma: 2, threshold: 2 }));
  assert.equal(stigma.tip, "", "no page to point at for a count the actor holds");
  assert.equal(found.find((f) => f.key === "nonHastyInCombat").tip, "Cite paceTable");
});

t("a blank target and a pace not imported are findings with the table's page", () => {
  const blank = world({ tables: tablesOf(["performanceGrid"]) });
  const f = blank.proc.verdicts(blank.ctx(), { pace: "hasty" });
  assert.deepEqual(f.map((x) => x.key), ["targetBlank"]);
  assert.equal(f[0].tip, "Cite performanceGrid");
  const noPace = world({ tables: tablesOf(["paceTable"]) });
  const g = noPace.proc.verdicts(noPace.ctx(), { pace: "hasty" });
  assert.ok(g.some((x) => x.key === "paceNotImported" && x.tip === "Cite paceTable"), "the missing table still points at its page");
  const overridden = G.gnosisFindings([{ key: "targetBlank", cite: null, byHand: true }], { loc });
  assert.equal(overridden[0].tip, "", "a Judge's override has no page");
});

t("the findings are the resolver's own blocks, so a dry run adds none of its own", () => {
  const w = world();
  const direct = resolveCeremony({ ...G.gnosisInput(w.ctx(), { pace: "hasty" }, { prose: null, capAt: null, readActorState: S.readActorState }), natural: null }, tablesOf());
  const keys = direct.blocks.map((b) => b.key);
  assert.ok(keys.includes("noRoll") && keys.includes("noSetHighEnough"), "both are in the resolver's blocks");
  assert.deepEqual(w.proc.verdicts(w.ctx(), { pace: "hasty" }), [], "and neither reaches the seam");
});

/* ---------------------------------- the band ---------------------------------- */

t("the band names its partial and answers the paces and the parts of the throw", () => {
  const w = world();
  const band = w.proc.band(w.ctx({ moment: "free" }), { situational: "2" });
  assert.equal(band.template, G.GNOSIS_BAND_TEMPLATE);
  assert.equal(band.context.pace, "regular");
  assert.deepEqual(band.context.paces.map((p) => [p.key, p.selected]), [["hasty", false], ["regular", true], ["methodical", false]]);
  assert.deepEqual(band.context.parts.map((p) => p.key), ["target", "wisdom", "pace", "situational", "needs"]);
  const need = band.context.parts.find((p) => p.key === "needs");
  assert.equal(need.value, 12 - (0 + 1 + 2), "what the natural roll must reach");
  assert.equal(w.proc.label, `${ROOT}.label`);
  assert.equal(w.proc.buckets(w.ctx({ moment: "free" }), {}).length, 1);
});

console.log(`\n${n} cast-gnosis tests passed`);
