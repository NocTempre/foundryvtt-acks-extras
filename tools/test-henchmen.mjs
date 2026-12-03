/**
 * Pure-data regression tests for the henchmen macro pack: prefixed
 * deterministic ids, so dropping or adding a macro never renumbers the
 * others and no world's imported copy is orphaned.
 *
 * Run: npm test
 */
import assert from "node:assert";

const { buildMacros, packs } = await import(new URL("./pack-data/henchmen.mjs", import.meta.url));

const macros = buildMacros();
assert.ok(macros.length > 0, "builder yields macros");
const ids = new Set();
for (const macro of macros) {
  assert.ok(!ids.has(macro._id), `${macro.name}: id is unique within the pack`);
  ids.add(macro._id);
}

assert.ok(packs && typeof packs === "object", "packs manifest exported");

// ---- an offer to a bulk row, answered head by head ----
// The outcome table is invented (its edges are nobody's book), so a pass
// proves the rule reads the table it is handed.
{
  const { outcomeFromTable, headsOffered, headAnswers, tallyOutcomes, splitBulkRow, takeFromRow } = await import(
    new URL("../scripts/henchmen/rules/bulk-offer.mjs", import.meta.url)
  );
  const TABLE = {
    outcomes: [
      { max: 4, effect: "refuseSlander" },
      { min: 5, max: 6, effect: "refuse" },
      { min: 7, max: 7, effect: "tryAgain" },
      { min: 8, max: 13, effect: "accept" },
      { min: 14, effect: "acceptElan" },
    ],
  };
  assert.strictEqual(outcomeFromTable(TABLE, 3, 3), "refuseSlander", "the bottom row takes a low total");
  assert.strictEqual(outcomeFromTable(TABLE, 7, 7), "tryAgain", "a total inside a row takes that row");
  assert.strictEqual(outcomeFromTable(TABLE, 12, 20), "acceptElan", "a total past the top takes the top row");
  assert.strictEqual(outcomeFromTable({ outcomes: [{ min: 5, effect: "x" }] }, 2, 1), "x", "a total under the first row's min takes the first row");
  const clamped = { ...TABLE, naturalClamps: { natural2: { noBetterThan: "refuse" }, natural12: { noWorseThan: "accept" } } };
  assert.strictEqual(outcomeFromTable(clamped, 2, 9), "refuse", "a natural 2 is held at its clamp");
  assert.strictEqual(outcomeFromTable(clamped, 12, 1), "accept", "a natural 12 is raised to its clamp");
  assert.strictEqual(outcomeFromTable({ outcomes: [] }, 7, 7), null, "an empty table answers nothing");

  assert.strictEqual(headsOffered(6, 40), 6, "an offer reaches the heads named");
  assert.strictEqual(headsOffered(99, 40), 40, "never more than the row holds");
  assert.strictEqual(headsOffered(0, 40), 1, "never fewer than one");
  assert.strictEqual(headsOffered("x", 40), 40, "an unreadable count is the whole row");

  const answers = headAnswers({ natural: 6, total: 9, outcome: "accept" }, [2, 11, 4], TABLE);
  assert.deepStrictEqual(
    answers.map((a) => [a.natural, a.total, a.outcome]),
    [[6, 9, "accept"], [2, 5, "refuse"], [11, 14, "acceptElan"], [4, 7, "tryAgain"]],
    "each further head keeps the first head's modifier and answers on its own natural"
  );
  assert.deepStrictEqual(tallyOutcomes(answers), { accept: 1, refuse: 1, acceptElan: 1, tryAgain: 1 }, "answers tally by outcome");
  assert.deepStrictEqual(tallyOutcomes(["accept", "nonsense", "accept"]), { accept: 2 }, "an unknown outcome is not counted");

  let n = 0;
  const newId = () => `new${++n}`;
  const row = { id: "row1", name: "Laborer", quantity: 40, status: "available", segment: "specialist:x", availableFromTime: 77, refusals: [{ employerUuid: "E0", time: 1, result: "refuse" }] };
  const split = splitBulkRow(row, { accept: 3, acceptElan: 1, refuse: 1, refuseSlander: 1 }, { employerUuid: "E1", time: 99, newId });
  assert.strictEqual(split.offered, 6, "six heads answered");
  assert.strictEqual(split.rows[0].id, "row1", "the heads not offered keep the row's id");
  assert.strictEqual(split.rows[0].quantity, 34, "and the row's count drops by the heads offered");
  assert.strictEqual(split.rows.reduce((s, r) => s + r.quantity, 0), 40, "no head is lost or invented");
  for (const r of split.rows) {
    assert.strictEqual(r.segment, "specialist:x", `${r.id}: keeps the segment`);
    assert.strictEqual(r.availableFromTime, 77, `${r.id}: keeps the arrival time the churn reads`);
  }
  const slanderRow = split.rows.find((r) => r.status === "slandered");
  assert.ok(slanderRow && slanderRow.quantity === 1, "the slanderer is a row of its own, marked slandered");
  assert.strictEqual(split.slandered, 1, "one head refused and slandered");
  const refused = split.rows.find((r) => r.refusals.some((x) => x.result === "refuse" && x.employerUuid === "E1"));
  assert.ok(refused && refused.refusals.length === 2, "a refusing group carries the row's earlier refusals and its own");
  assert.strictEqual(split.rows[0].refusals.length, 1, "the heads not offered record no new refusal");
  assert.deepStrictEqual(
    split.hires.map((h) => [h.quantity, h.elan]),
    [[3, false], [1, true]],
    "the accepting heads are hired as one group and the élan heads as another"
  );
  assert.ok(split.hires.every((h) => split.rows.find((r) => r.id === h.id)?.status === "available"), "the rows to hire are still available to the hire");
  const whole = splitBulkRow({ ...row, quantity: 2 }, { accept: 2 }, { employerUuid: "E1", time: 99, newId });
  assert.ok(!whole.rows.some((r) => r.id === "row1"), "an offer to every head leaves no remainder under the old id");
  assert.throws(() => splitBulkRow({ ...row, quantity: 2 }, { accept: 3 }, { employerUuid: "E1", time: 99, newId }), RangeError, "more answers than heads is refused");

  const part = takeFromRow({ id: "m1", quantity: 30, status: "available" }, 12, newId);
  assert.deepStrictEqual(
    part.rows.map((r) => [r.id === "m1", r.quantity, r.status]),
    [[true, 18, "available"], [false, 12, "hired"]],
    "a unit taken from a row leaves the rest on the market"
  );
  assert.deepStrictEqual(takeFromRow({ id: "m1", quantity: 30, status: "available" }, 30, newId).rows.map((r) => [r.id, r.status]), [["m1", "hired"]], "taking every head hires the row itself");
  assert.strictEqual(takeFromRow({ id: "m1", quantity: 30, status: "available" }, 0, newId).takenId, null, "taking none changes nothing");
}

// ---- the network's class step: the page's value or a Judge's effect, never a name's ----
{
  const { collectEffectModifiers, hasEffectFlag, unvaluedPowers } = await import(new URL("../scripts/henchmen/effects.mjs", import.meta.url));
  const power = (id, effects) => ({ id, type: "ability", name: "Mercantile Network", effects: [], flags: effects ? { "acks-extras": { extras: { effects } } } : {} });
  const named = { items: [power("n")], effects: [], appliedEffects: [] };
  assert.deepStrictEqual(collectEffectModifiers(named, "marketClass"), [], "a power held by name alone carries no value");
  assert.strictEqual(hasEffectFlag(named, "marketClass"), true, "but it is present");
  assert.deepStrictEqual(unvaluedPowers(named, "marketClass"), ["Mercantile Network"], "and is named as missing its value");
  const imported = { items: [power("i", [{ type: "modifier", target: "marketClass", value: { kind: "flat", flat: 7 }, condition: "in a known market" }])], effects: [], appliedEffects: [] };
  assert.deepStrictEqual(
    collectEffectModifiers(imported, "marketClass").map(({ value, situational, source }) => [value, situational, source]),
    [[7, true, "ability"]],
    "the located value is read, situational"
  );
  assert.deepStrictEqual(unvaluedPowers(imported, "marketClass"), [], "an imported power is not missing anything");
}

// ---- the other henchmen powers: the page's value or a Judge's effect, never a name's ----
// The figures below are authored for the test; none is a page's.
{
  const { collectEffectModifiers, sumEffectModifiers, hasEffectFlag, unvaluedPowers, unvaluedDialogModifiers } = await import(
    new URL("../scripts/henchmen/effects.mjs", import.meta.url)
  );
  const ability = (id, name, effects) => ({ id, type: "ability", name, effects: [], flags: effects ? { "acks-extras": { extras: { effects } } } : {} });
  const actor = (items, appliedEffects = []) => ({ items, effects: [], appliedEffects, system: { details: { level: 3 } } });
  const flat = (n) => ({ kind: "flat", flat: n });

  const named = actor([ability("l", "Leadership"), ability("b", "Blood of Kings"), ability("c", "Command")]);
  assert.strictEqual(sumEffectModifiers(named, "retainBonus"), 0, "a limit power held by name adds nothing");
  assert.deepStrictEqual(unvaluedPowers(named, "retainBonus"), ["Leadership", "Blood of Kings"], "and each is named as missing its value");
  assert.deepStrictEqual(unvaluedPowers(named, "baseLoyalty"), ["Blood of Kings"], "per domain");
  assert.deepStrictEqual(
    unvaluedDialogModifiers(named, "henchmanMorale").map(({ label, value, dynamicInitial, dynamicLocked }) => [label, value, dynamicInitial, dynamicLocked]),
    [["Command", 0, false, true]],
    "a roll shows the unvalued power as a locked, unticked row at no value"
  );

  const imported = actor([
    ability("l", "Leadership", [{ type: "modifier", target: "retainBonus", value: flat(5) }]),
    ability("f", "Familial Loyalty", [{ type: "modifier", target: "retainBonus", value: flat(3), condition: "a related henchman" }]),
  ]);
  assert.strictEqual(sumEffectModifiers(imported, "retainBonus"), 5, "a located value counts; a conditioned one is offered, not summed");
  assert.deepStrictEqual(unvaluedPowers(imported, "retainBonus"), [], "an imported power is not missing anything");

  const own = ability("o", "Leadership", [{ type: "modifier", target: "retainBonus", value: flat(5) }]);
  const judged = actor([own], [{ id: "ae", disabled: false, parent: { documentName: "Item", id: "o" }, flags: {}, changes: [{ key: "flags.acks-extras.retainBonus", type: "add", value: "9" }] }]);
  assert.strictEqual(sumEffectModifiers(judged, "retainBonus"), 9, "an item's own Active Effect stands in for its page value");

  const talker = actor([
    ability("d", "Diplomacy", [{ type: "modifier", target: "reaction", value: flat(4), tones: ["diplomacy"] }]),
    ability("m", "Mystic Aura", [{ type: "modifier", target: "reaction", value: flat(6), kickerAt: 11 }]),
    ability("b", "Beast Friendship", [{ type: "modifier", target: "reaction", value: flat(8), vsKinds: ["animal"] }]),
  ]);
  const hiring = collectEffectModifiers(talker, "hiring");
  assert.deepStrictEqual(
    hiring.map(({ label, value, situational, condition }) => [label, value, situational, condition]),
    [["Diplomacy", 4, true, "ACKS-INFLUENCE.tone.diplomacy"], ["Mystic Aura", 6, false, null], ["Beast Friendship", 8, true, "animal"]],
    "a hiring offer reads reaction modifiers; one limited to a tone or a kind of target is offered, never applied, and says what it waits on"
  );
  talker.items.pop();
  const draftAbility = (id, name, effects) => ({ ...ability(id, name), flags: { "acks-extras": { extras: { unaudited: true, effects } } } });
  const drafted = actor([
    draftAbility("v", "Command of Voice", [{ type: "modifier", target: "reaction", value: flat(5) }]),
    draftAbility("k", "Blood of Kings", [{ type: "modifier", target: "retainBonus", value: flat(2) }]),
  ]);
  assert.deepStrictEqual(
    collectEffectModifiers(drafted, "hiring").map(({ value, situational }) => [value, situational]),
    [[5, true]],
    "on a roll, a draft entry's value is offered unticked"
  );
  assert.strictEqual(sumEffectModifiers(drafted, "retainBonus"), 2, "a sum has no row to offer, and takes the located value");
  const reacted = actor(talker.items, [
    { id: "rx", disabled: false, parent: { documentName: "Item", id: "d" }, flags: {}, changes: [{ key: "flags.acks-extras.reaction", type: "add", value: "2" }] },
  ]);
  assert.deepStrictEqual(
    collectEffectModifiers(reacted, "hiring").map(({ label, value, source }) => [label, value, source]),
    [["acks-extras", 2, "influence-effect"], ["Mystic Aura", 6, "ability"]],
    "an item whose reaction effect speaks is not counted a second time from its page"
  );

  const dominating = actor([ability("u", "Utter Domination")]);
  assert.strictEqual(hasEffectFlag(dominating, "skipCalamityLoyalty"), true, "a power with no value is present by its name");
  assert.deepStrictEqual(unvaluedPowers(dominating, "skipCalamityLoyalty"), [], "and has no value to miss");

  const unread = actor([ability("g", "Military Genius"), ability("k", "Familiar Folkways")]);
  for (const domain of ["hiring", "henchmanMorale"]) {
    assert.deepStrictEqual(unvaluedPowers(unread, domain), [], `a name no page backs as a ${domain} power is not read`);
  }
}

// ---- in service: enabled AND a manager; a dismissed character is free ----
// Core's delHenchman clears `managerid` and leaves `retainer.enabled` on, so the
// roster reads the manager to tell a free character from one in service.
{
  const adapterModule = await import(new URL("../scripts/henchmen/acks-adapter.mjs", import.meta.url));
  const { isInService } = adapterModule;
  const actor = (retainer) => ({ system: { retainer } });
  assert.strictEqual(isInService(actor({ enabled: true, managerid: "boss" })), true, "enabled with a manager is in service");
  assert.strictEqual(isInService(actor({ enabled: true, managerid: "" })), false, "a dismissed character (enabled, no manager) is free");
  assert.strictEqual(isInService(actor({ enabled: true })), false, "enabled with no manager field is free");
  assert.strictEqual(isInService(actor({ enabled: false, managerid: "boss" })), false, "a manager with the block off is not in service");
  assert.strictEqual(isInService(actor({})), false, "a plain character is free");
  assert.strictEqual(isInService(null), false, "no actor is not in service");
  assert.strictEqual(adapterModule.isRetainer, undefined, "the mark alone is no reader: a dismissed character is no hireling for any read");
}

// ---- the henchman limit: the imported base plus Charisma, or none ----
// The bases below are authored for the test; none is a page's. A `retain`
// on a fixture is a field core no longer derives, and is never read.
{
  const { getRetainBase, getRetainMax, retainGap } = await import(new URL("../scripts/henchmen/acks-adapter.mjs", import.meta.url));
  const leads = { id: "l", type: "ability", name: "Leadership", effects: [], flags: { "acks-extras": { extras: { effects: [{ type: "modifier", target: "retainBonus", value: { kind: "flat", flat: 2 } }] } } } };
  const employer = (cha, { bonus, items = [] } = {}) => ({
    items,
    effects: [],
    appliedEffects: [],
    system: { scores: cha ? { cha } : {} },
    getFlag: (scope, key) => (scope === "acks-extras" && key === "retainBonus" ? bonus : undefined),
  });
  const withBase = (limit, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === "wages" && limit !== undefined, getTable: (doc, id) => (id === "henchmanLimit" ? limit : null) } } };
      fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  withBase({ base: 9 }, () => {
    assert.strictEqual(getRetainBase(employer({ mod: 1 })), 10, "the imported base plus the Charisma modifier");
    assert.strictEqual(getRetainBase(employer({ mod: -2 })), 7, "a negative modifier subtracts");
    assert.strictEqual(getRetainBase(employer({ mod: 1, retain: 40 })), 10, "a retain field is not read");
    assert.strictEqual(getRetainMax(employer({ mod: 1 }, { bonus: 1, items: [leads] })), 13, "a power and the manual flag add to it");
    assert.strictEqual(getRetainMax(employer(null)), null, "an actor with no Charisma score has no limit");
    assert.strictEqual(getRetainMax({ system: {} }), null, "nor one with no scores at all");
    assert.strictEqual(getRetainBase(employer({ mod: "1" })), null, "a modifier that is not a number is no score");
    assert.strictEqual(retainGap(employer(null)), "charisma", "the gap is the actor's");
    assert.strictEqual(retainGap(employer({ mod: 0 })), null, "a figure leaves no gap");
  });
  withBase({ base: 0 }, () => {
    assert.strictEqual(getRetainBase(employer({ mod: 2 })), 2, "a zero base is a figure, not a gap");
  });
  for (const [limit, label] of [[undefined, "nothing imported"], [{}, "a table with no base"], [{ base: null }, "a blank base"], [{ base: 4.5 }, "a fractional base"], [{ base: -1 }, "a negative base"], [{ base: "9" }, "a base read as text"]]) {
    withBase(limit, () => {
      assert.strictEqual(getRetainBase(employer({ mod: 1 })), null, `${label} yields no figure`);
      assert.strictEqual(getRetainMax(employer({ mod: 1 }, { bonus: 3, items: [leads] })), null, `${label}: no limit, whatever the powers add`);
      assert.strictEqual(retainGap(employer({ mod: 1 })), "import", `${label}: the gap is the import`);
      assert.strictEqual(retainGap(employer(null)), "charisma", `${label}: an actor with no Charisma score names its own gap first`);
    });
  }

  // The extraction's key is the reader's, and the figure it reads is the one after
  // its anchor. Every word but the anchor is invented.
  const { extractTable } = await import(new URL("../scripts/importer/table-extract.mjs", import.meta.url));
  const { TABLE_EXTRACTIONS } = await import(new URL("../scripts/importer/table-extractions.mjs", import.meta.url));
  const extraction = TABLE_EXTRACTIONS.wages.tables.henchmanLimit;
  const page = (lines) => lines.map((str, i) => ({ x: 320, y: 100 + i * 12, str }));
  const read = extractTable(page(["A badger with 3 setts and 2 cousins", `${extraction.locate} 11 henchmen, give or take a badger.`]), extraction);
  withBase(read, () => {
    assert.strictEqual(getRetainBase(employer({ mod: 0 })), 11, "the reader takes what the extraction extracts");
  });
}

// ---- the employer-level cap: the imported ladder, the ruler's bound, an unread rung ----
// The ladder and every word but the extraction's anchor are invented.
{
  const { maxHenchmanLevel } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  const { extractTable } = await import(new URL("../scripts/importer/table-extract.mjs", import.meta.url));
  const { TABLE_EXTRACTIONS } = await import(new URL("../scripts/importer/table-extractions.mjs", import.meta.url));
  const withCap = (table, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === "wages" && table !== undefined, getTable: (doc, id) => (id === "employerLevelCap" ? table : null) } } };
      fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  const extraction = TABLE_EXTRACTIONS.wages.tables.employerLevelCap;
  const anchor = extraction.values[0].find;
  const page = (lines) => lines.map((str, i) => ({ x: 320, y: 100 + i * 12, str }));
  // Superscript suffixes sort as words of their own, a rung-shaped sentence
  // before the ladder breaks its run, and a parenthesis after it holds a figure.
  const read = extractTable(page([
    "A 9 level badger can hire 3 level cousins.",
    "nd th st A 2 level badger can only hire 1 level cousins.",
    "A 3 or 4 level badger rd th can hire 1 or 2 level cousins.",
    "A 5 level badger th can hire cousins of up to 3 level.",
    "A 6 level or higher badger can hire cousins of up to 5 level, plus two cousin levels per badger level above 6.",
    "(Cousins above 5 level are rarely for hire, but 2 setts hold them.)",
    `${anchor[0].toUpperCase()}${anchor.slice(1)}, a warden badger can hire any cousin below.`,
  ]), extraction);
  assert.deepStrictEqual(read, { rungs: [
    { min: 2, max: 2, cap: 1 },
    { min: 3, max: 4, cap: 2 },
    { min: 5, max: 5, cap: 3 },
    { min: 6, max: null, cap: 5, perLevel: 2 },
  ] }, "the extraction reads the last unbroken ladder up to its open rung");
  const inline = extractTable(page([
    "A 2nd level badger can only hire 1st level cousins. A 3rd level or higher badger can hire cousins of up to 2nd level, plus one cousin level per badger level above 3rd.",
    `${anchor}.`,
  ]), extraction);
  assert.deepStrictEqual(inline.rungs, [{ min: 2, max: 2, cap: 1 }, { min: 3, max: null, cap: 2, perLevel: 1 }], "an ordinal printed inline is read the same");

  withCap(read, () => {
    assert.strictEqual(maxHenchmanLevel(2), 1, "a one-level rung");
    assert.strictEqual(maxHenchmanLevel(4), 2, "the top of a spanned rung");
    assert.strictEqual(maxHenchmanLevel(6), 5, "the open rung's floor");
    assert.strictEqual(maxHenchmanLevel(8), 9, "the open rung rises by its perLevel");
    assert.strictEqual(maxHenchmanLevel(1), null, "a level below the ladder has no rung");
    assert.strictEqual(maxHenchmanLevel(8, true), 7, "a domain ruler reads any level below their own");
    assert.strictEqual(maxHenchmanLevel(0, true), 0, "and never below zero");
  });
  withCap({ rungs: [{ min: 6, max: null, cap: 5 }] }, () => {
    assert.strictEqual(maxHenchmanLevel(6), 5, "an open rung with no rise answers at its floor");
    assert.strictEqual(maxHenchmanLevel(7), null, "and nowhere above it");
  });
  for (const [table, label] of [[undefined, "nothing imported"], [{}, "a table with no rungs"], [{ rungs: [{ min: "2", max: 2, cap: 1 }] }, "a rung read as text"]]) {
    withCap(table, () => {
      assert.strictEqual(maxHenchmanLevel(4), null, `${label}: no cap`);
      assert.strictEqual(maxHenchmanLevel(4, true), 3, `${label}: the ruler's bound still holds`);
    });
  }
}

// ---- the level-gain morale bonuses and the apparent-level figure: imported, never shipped ----
// Every figure and every word but the extractions' anchors are invented.
{
  const { levelMoraleRungs, levelMoraleBumps } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  const { apparentLevelPenalty } = await import(new URL("../scripts/henchmen/rules/loyalty.mjs", import.meta.url));
  const { extractTable } = await import(new URL("../scripts/importer/table-extract.mjs", import.meta.url));
  const { TABLE_EXTRACTIONS } = await import(new URL("../scripts/importer/table-extractions.mjs", import.meta.url));
  const withTables = (docs, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => docs[doc] !== undefined, getTable: (doc, id) => docs[doc]?.[id] ?? null } } };
      fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  const page = (lines) => lines.map((str, i) => ({ x: 320, y: 100 + i * 12, str }));

  // The first item names the level left, the second the level reached, and a
  // superscript suffix sorts in as a word of its own.
  const levelMorale = TABLE_EXTRACTIONS.wages.tables.levelMorale;
  const [leaves, , reaches] = levelMorale.values.map((v) => v.find);
  const read = extractTable(page([
    "Badger census: setts +3, cousins 2, and the burrow notes follow.",
    `th Burrow note one: +2 for any 6${leaves} seventh tunnel.`,
    `Burrow note two: +3 once rd the 9 ${reaches} is dug.`,
    "Burrow note three: -1 after 4 floods.",
  ]), levelMorale);
  assert.deepStrictEqual(read, { fromLevel: 6, fromBonus: 2, reachLevel: 9, reachBonus: 3 }, "the extraction reads each item's level and bonus");
  withTables({ wages: { levelMorale: read } }, () => {
    assert.deepStrictEqual(levelMoraleRungs(), [{ level: 7, bonus: 2 }, { level: 9, bonus: 3 }], "the level left keys the rung one above it");
    assert.deepStrictEqual(levelMoraleBumps(6, 7), [{ level: 7, bonus: 2 }], "a gain onto a rung earns it");
    assert.deepStrictEqual(levelMoraleBumps(5, 10), [{ level: 7, bonus: 2 }, { level: 9, bonus: 3 }], "a gain past both earns both");
    assert.deepStrictEqual(levelMoraleBumps(7, 8), [], "a gain that crosses no rung earns none, and is not unread");
    assert.deepStrictEqual(levelMoraleBumps(9, 12), [], "nor does one starting on the top rung");
  });
  withTables({ wages: { levelMorale: { reachLevel: 3, reachBonus: -2 } } }, () => {
    assert.deepStrictEqual(levelMoraleBumps(0, 3), [{ level: 3, bonus: -2 }], "one rung read is kept alone, and a negative figure is a figure");
  });
  for (const [docs, label] of [
    [{}, "nothing imported"],
    [{ wages: { levelMorale: {} } }, "an empty table"],
    [{ wages: { levelMorale: { fromLevel: "6", fromBonus: 2, reachLevel: 9, reachBonus: 1.5 } } }, "a level read as text and a fractional bonus"],
    [{ wages: { levelMorale: { fromLevel: -1, fromBonus: 2, reachLevel: 9, reachBonus: null } } }, "a negative level and a blank bonus"],
  ]) {
    withTables(docs, () => {
      assert.deepStrictEqual(levelMoraleRungs(), [], `${label}: no rung`);
      assert.strictEqual(levelMoraleBumps(0, 20), null, `${label}: unread, not a gain that earns nothing`);
    });
  }

  // The command ladder: three units, each a minimum level and an infantry and a
  // cavalry count. Each figure is found by a fragment of the extraction's own
  // anchors set in invented filler, so the extraction's anchors are what is under
  // test and no sentence of the page is reproduced; the figures are invented.
  // An ordinal suffix sorts in as a word of its own.
  const { commandRungs } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  const { commandStatus } = await import(new URL("../scripts/lib/group-logic.mjs", import.meta.url));
  const commandCapacity = TABLE_EXTRACTIONS.wages.tables.commandCapacity;
  const ladder = extractTable(page([
    "Mole note one: squad (11 or 6) by a 4 owls.",
    "Mole note two: half-platoon (19 or 13) can be lead by a 6 owls.",
    "Mole note three: each platoon (44 foxes or 21 stoats) has an adventurer.",
    "Mole note four: henchman of at rd 8 owls.",
  ]), commandCapacity);
  assert.deepStrictEqual(ladder, {
    platoonInfantry: 44, platoonCavalry: 21, platoonLevel: 8,
    halfInfantry: 19, halfCavalry: 13, halfLevel: 6,
    squadInfantry: 11, squadCavalry: 6, squadLevel: 4,
  }, "the extraction reads nine figures, each from its own clause");
  const rungs = [{ level: 4, infantry: 11, cavalry: 6 }, { level: 6, infantry: 19, cavalry: 13 }, { level: 8, infantry: 44, cavalry: 21 }];
  withTables({ wages: { commandCapacity: ladder } }, () => {
    assert.deepStrictEqual(commandRungs(), rungs, "the reader answers the rungs in ascending order of level");
    assert.deepStrictEqual(commandStatus({ infantry: 19, cavalry: 0 }, 6, commandRungs()), { over: false, rung: rungs[1] }, "a rung in force compares");
    assert.strictEqual(commandStatus({ infantry: 1, cavalry: 0 }, 3, commandRungs()).rung, null, "below the lowest read rung");
  });
  for (const [docs, label] of [
    [{}, "nothing imported"],
    [{ wages: { commandCapacity: {} } }, "an empty table"],
    [{ wages: { commandCapacity: { ...ladder, halfCavalry: undefined } } }, "one figure blank"],
    [{ wages: { commandCapacity: { ...ladder, squadLevel: "2" } } }, "a level read as text"],
    [{ wages: { commandCapacity: { ...ladder, platoonInfantry: 0 } } }, "a count of zero"],
  ]) {
    withTables(docs, () => {
      assert.deepStrictEqual(commandRungs(), [], `${label}: no ladder, and so no warning`);
      assert.strictEqual(commandStatus({ infantry: 40, cavalry: 40 }, 9, commandRungs()), null, `${label}: no status`);
    });
  }

  const apparentLevel = TABLE_EXTRACTIONS.influence.tables.apparentLevel;
  const figure = extractTable(page([`A badger with 4 setts rolls at -3 ${apparentLevel.values[0].find}, and 2 cousins watch.`]), apparentLevel);
  assert.deepStrictEqual(figure, { perLevel: -3 }, "the extraction reads the signed figure before its clause");
  withTables({ influence: { apparentLevel: figure } }, () => {
    assert.strictEqual(apparentLevelPenalty(), -3, "the reader takes what the extraction extracts");
  });
  withTables({ influence: { apparentLevel: { perLevel: 0 } } }, () => {
    assert.strictEqual(apparentLevelPenalty(), 0, "zero is a figure");
  });
  for (const [docs, label] of [[{}, "nothing imported"], [{ influence: { apparentLevel: {} } }, "an empty table"], [{ influence: { apparentLevel: { perLevel: "-3" } } }, "a figure read as text"], [{ influence: { apparentLevel: { perLevel: -0.5 } } }, "a fractional figure"]]) {
    withTables(docs, () => assert.strictEqual(apparentLevelPenalty(), null, `${label}: no figure`));
  }

  // The insistence penalty: the count after the extraction's clause, in the
  // obedience table. The sentence and the figure are invented.
  const { insistPenalty } = await import(new URL("../scripts/henchmen/rules/loyalty.mjs", import.meta.url));
  const insist = TABLE_EXTRACTIONS.morale.tables.hirelingObedience.values.find((v) => v.key === "insistPenalty");
  const insisted = extractTable(page([`An employer who badgers the burrow ${insist.find} loyalty by 4 and rolls again.`]), { ...TABLE_EXTRACTIONS.morale.tables.hirelingObedience, values: [insist] });
  assert.deepStrictEqual(insisted, { insistPenalty: 4 }, "the extraction reads the count after its clause");
  withTables({ morale: { hirelingObedience: insisted } }, () => assert.strictEqual(insistPenalty(), 4, "the reader takes what the extraction extracts"));
  withTables({ morale: { hirelingObedience: { insistPenalty: 0 } } }, () => assert.strictEqual(insistPenalty(), 0, "zero is a figure"));
  for (const [docs, label] of [[{}, "nothing imported"], [{ morale: { hirelingObedience: { bands: [] } } }, "a table with no figure"], [{ morale: { hirelingObedience: { insistPenalty: "1" } } }, "a figure read as text"], [{ morale: { hirelingObedience: { insistPenalty: -1 } } }, "a negative count"]]) {
    withTables(docs, () => assert.strictEqual(insistPenalty(), null, `${label}: no figure`));
  }

  const { insistPenaltyIsJudges } = await import(new URL("../scripts/henchmen/rules/loyalty.mjs", import.meta.url));
  const judged = (layer) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = { lib: { tables: { PRIORITY: { WORLD: 20, OVERRIDE: 30 }, getLayer: (doc, p) => (doc === "morale" && p === 30 ? layer : null) } } };
      return insistPenaltyIsJudges();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  assert.strictEqual(judged(null), false, "an imported figure is not the Judge's");
  assert.strictEqual(judged({ tables: { hirelingObedience: { bands: [] } } }), false, "an override of another key is not the penalty's");
  assert.strictEqual(judged({ tables: { hirelingObedience: { insistPenalty: 0 } } }), true, "a Judge's zero is the Judge's figure");
  assert.strictEqual(insistPenaltyIsJudges(), false, "no registry attached: not the Judge's");

  // The two henchman shares: a fraction written in words after each extraction's
  // clause. The fractions and the sentences around them are invented; the
  // extractions hold only the anchors.
  for (const [id, word, fraction] of [["treasureShare", "quarter", 0.25], ["xpShare", "fifth", 0.2]]) {
    const extraction = TABLE_EXTRACTIONS.wages.tables[id];
    const got = extractTable(page([`The badgers divide the hoard, and the cousins ${extraction.values[0].find} ${word}-share each. Another clause names a third.`]), extraction);
    assert.deepStrictEqual(got, { share: fraction }, `${id}: the extraction reads the fraction its clause is followed by`);
    assert.deepStrictEqual(extractTable(page(["The badgers divide the hoard among themselves."]), extraction), {}, `${id}: a page without the clause reads nothing`);
  }
  const { importedShare } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  withTables({ wages: { treasureShare: { share: 0.25 }, xpShare: { share: 0.2 } } }, () => {
    assert.strictEqual(importedShare("treasure"), 0.25, "the reader takes what the extraction extracts");
    assert.strictEqual(importedShare("xp"), 0.2, "each share its own table");
  });
  for (const [docs, label] of [[{}, "nothing imported"], [{ wages: { xpShare: {} } }, "an empty table"], [{ wages: { xpShare: { share: "0.2" } } }, "a figure read as text"], [{ wages: { xpShare: { share: Number.NaN } } }, "a non-number"]]) {
    withTables(docs, () => assert.strictEqual(importedShare("xp"), null, `${label}: no figure`));
  }

  // The officer-role morale figure: one signed figure after the extraction's
  // clause, which the specialist's own morale reads. The figure and the
  // sentence around it are invented.
  const officerExtraction = TABLE_EXTRACTIONS.wages.tables.officerMorale;
  const officerRead = extractTable(page([`The badger moot: the elders, the scouts and the ${officerExtraction.values[0].find} +3 beside 5 sett-keepers.`]), officerExtraction);
  assert.deepStrictEqual(officerRead, { modifier: 3 }, "the extraction reads the signed figure after its clause");
  assert.deepStrictEqual(extractTable(page(["The badger moot: the elders gather by the sett."]), officerExtraction), {}, "a page without the clause reads nothing");

  // A troop type's base morale is its imported row's figure, and null where
  // nothing is imported for it: unknown, never zero. The rows are invented.
  const { mercenaryMorale } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  withTables({ wages: { mercenaryWages: { rows: [{ type: "troopA", morale: -1, wages: {} }, { type: "troopB", morale: 0, wages: {} }, { type: "troopC", wages: {} }, { type: "troopD", morale: "2", wages: {} }] } } }, () => {
    assert.strictEqual(mercenaryMorale("troopA"), -1, "a type takes its row's figure");
    assert.strictEqual(mercenaryMorale("troopB"), 0, "zero is a figure");
    assert.strictEqual(mercenaryMorale("troopC"), null, "a row with no figure is unread, not zero");
    assert.strictEqual(mercenaryMorale("troopD"), null, "a figure read as text is unread");
    assert.strictEqual(mercenaryMorale("troopE"), null, "a type with no row is unread");
  });
  for (const [docs, label] of [[{}, "nothing imported"], [{ wages: { mercenaryWages: {} } }, "an empty table"]]) {
    withTables(docs, () => assert.strictEqual(mercenaryMorale("troopA"), null, `${label}: no base morale`));
  }

  // A market hire's record base: a mercenary troop's imported figure, read by
  // the type its wage row is keyed by (the combined composite/longbow entry
  // resolves to the settlement's variant), and null for any other kind or an
  // unread figure, never a stand-in zero. The rows are invented.
  const { hiredMorale, wageTroopType, COMPOSITE_TROOP } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  const rows = [{ type: "troopA", morale: -1, wages: {} }, { type: "troopB", morale: 0, wages: {} }, { type: "troopC", wages: {} }, { type: "longbowman", morale: 2, wages: {} }, { type: "compositeBowman", wages: {} }];
  withTables({ wages: { mercenaryWages: { rows } } }, () => {
    assert.strictEqual(hiredMorale("mercenary", "troopA"), -1, "a troop takes its row's figure");
    assert.strictEqual(hiredMorale("mercenary", "troopB"), 0, "zero is a figure");
    assert.strictEqual(hiredMorale("mercenary", "troopC"), null, "a row with no figure is unread");
    assert.strictEqual(hiredMorale("mercenary", "troopE"), null, "a type with no row is unread");
    assert.strictEqual(hiredMorale("henchman", "troopA"), null, "a henchman's base is not a troop's");
    assert.strictEqual(hiredMorale("specialist", "troopA"), null, "nor a specialist's");
    assert.strictEqual(hiredMorale("mercenary", COMPOSITE_TROOP, "longbow"), 2, "the combined entry reads the settlement's variant");
    assert.strictEqual(hiredMorale("mercenary", COMPOSITE_TROOP, "composite"), null, "and that variant's row has no figure");
    assert.strictEqual(wageTroopType("troopA", "longbow"), "troopA", "any other type is its own");
  });
  withTables({}, () => assert.strictEqual(hiredMorale("mercenary", "troopA"), null, "nothing imported: no base"));

  // A wage read per a unit is stated monthly for payroll, which bills a month
  // at a time; a unit that cannot be converted is left blank, never billed as
  // monthly. The figures are invented.
  const { monthlyWage } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  // The calendar is a stub with uneven months (31, 30, 31, 30: an average of 30.5 days) and a week of its own length.
  const stubCalendar = (weekdays, months = [31, 30, 31, 30]) => ({
    days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: months.reduce((a, b) => a + b, 0), values: Array.from({ length: weekdays }, () => ({})) },
    months: { values: months.map((days) => ({ days })) },
  });
  const fiveDay = stubCalendar(5);
  const sevenDay = stubCalendar(7);
  const noMonths = stubCalendar(5, []);
  assert.strictEqual(monthlyWage(6, "month", fiveDay), 6, "a month's figure is itself");
  assert.strictEqual(monthlyWage(6, "month"), 6, "with or without a calendar");
  assert.strictEqual(monthlyWage(6, undefined, fiveDay), 6, "and so is one with no unit");
  assert.strictEqual(monthlyWage("6", "", fiveDay), 6, "a text figure reads as a number");
  assert.strictEqual(monthlyWage(2, "day", fiveDay), 61, "a day's figure scales by the calendar's average month");
  assert.strictEqual(monthlyWage(5, "Week", fiveDay), 30.5, "a week's figure scales by the weeks the calendar's month holds, the unit's case aside");
  assert.strictEqual(monthlyWage(1, "week", sevenDay), 4.36, "a part week rounds to the coin's hundredth");
  assert.strictEqual(monthlyWage(2, "day", noMonths), null, "a calendar with no month, no conversion");
  assert.strictEqual(monthlyWage(2, "day", null), null, "no calendar, no conversion");
  assert.strictEqual(monthlyWage(2, "year", fiveDay), null, "a unit it cannot convert is blank");
  assert.strictEqual(monthlyWage(null, "day", fiveDay), null, "no figure stays none");
  assert.strictEqual(monthlyWage("", "month", fiveDay), null, "an empty figure is none, not zero");
  const { payPeriodCost } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  assert.deepStrictEqual(payPeriodCost("day", 61, fiveDay), { gp: 2, wages: "day" }, "a day's pay is the average month's day, rounded up to the gp");
  assert.deepStrictEqual(payPeriodCost("week", 61, fiveDay), { gp: 10, wages: "week" }, "a week's pay is the calendar's week of it");
  assert.deepStrictEqual(payPeriodCost("year", 10, fiveDay), { gp: 40, wages: "year" }, "a year's pay is the calendar's months of it");
  assert.deepStrictEqual(payPeriodCost("month", 10, noMonths), { gp: 10, wages: "month" }, "a month's pay stands where the calendar has none");
  assert.strictEqual(payPeriodCost("day", 61, noMonths), null, "a day's pay does not");
  assert.strictEqual(payPeriodCost("fortnight", 61, fiveDay), null, "a period it does not know is none");

  // The specialists' base morale: three figures, each after the clause that
  // names its group, read by the extraction from invented filler; the officer-role
  // group takes the officer figure already read. Each clause is the extraction's
  // own anchor with its seams made spaces, so no sentence of the page is
  // reproduced here. The figures are invented.
  const { specialistMorale } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  const specialistExtraction = TABLE_EXTRACTIONS.wages.tables.specialistMorale;
  const clause = (key) => specialistExtraction.values.find((v) => v.key === key).findRe.replace(/\\s\*/g, " ");
  const specialistRead = extractTable(page([
    `Badger note: the diggers ${clause("standard")} -6, the burrowers aside. The sett crew ${clause("crew")} +7; the wardens ${clause("navigators")} 5; and the rest.`,
  ]), specialistExtraction);
  assert.deepStrictEqual(specialistRead, { standard: -6, crew: 7, navigators: 5 }, "the extraction reads each group's figure from its own clause, signed or bare");
  assert.deepStrictEqual(extractTable(page(["Badger note: the diggers gather by the sett."]), specialistExtraction), {}, "a page without the clauses reads nothing");
  assert.deepStrictEqual(extractTable(page([`The wardens ${clause("navigators")} 5 and nothing else.`]), specialistExtraction), { navigators: 5 }, "a clause that does not read costs only its own figure");
  withTables({ wages: { specialistMorale: specialistRead, officerMorale: { modifier: 8 } } }, () => {
    assert.strictEqual(specialistMorale("alchemist"), -6, "a specialist with no group of its own takes the standard figure");
    assert.strictEqual(specialistMorale("laborerSkilled"), -6, "so does any other that is not named");
    assert.strictEqual(specialistMorale("marinerRower"), 7, "a rower takes the crew figure");
    assert.strictEqual(specialistMorale("marinerSailor"), 7, "and a sailor");
    assert.strictEqual(specialistMorale("marinerNavigator"), 5, "a navigator takes its own");
    assert.strictEqual(specialistMorale("marinerCaptain"), 5, "a ship captain too");
    assert.strictEqual(specialistMorale("scout"), 5, "and a scout");
    for (const officer of ["marshalCataphract", "marinerMaster", "mercOfficerCaptain", "mercOfficerGeneral"]) {
      assert.strictEqual(specialistMorale(officer), 8, `${officer}: an officer role takes the officer figure`);
    }
    assert.strictEqual(specialistMorale(""), null, "no type, no figure");
    assert.strictEqual(hiredMorale("specialist", undefined, undefined, "marinerRower"), 7, "a specialist hire records its group's figure");
    assert.strictEqual(hiredMorale("specialist", "troopA", "longbow", "mercOfficerColonel"), 8, "and a mercenary officer the officer figure");
    assert.strictEqual(hiredMorale("henchman", undefined, undefined, "marinerRower"), null, "a henchman's stays with the sheet");
  });
  withTables({ wages: { specialistMorale: { standard: 0 } } }, () => {
    assert.strictEqual(specialistMorale("alchemist"), 0, "zero is a figure");
    assert.strictEqual(specialistMorale("scout"), null, "a group whose figure was not read has none");
    assert.strictEqual(specialistMorale("marshalCataphract"), null, "nor an officer role whose figure was not read");
  });
  for (const [docs, label] of [[{}, "nothing imported"], [{ wages: { specialistMorale: {} } }, "an empty table"], [{ wages: { specialistMorale: { standard: "-3", crew: 1.5, navigators: Number.NaN } } }, "a figure read as text, a fractional one and a non-number"]]) {
    withTables(docs, () => {
      for (const type of ["alchemist", "marinerRower", "scout"]) assert.strictEqual(specialistMorale(type), null, `${label}: ${type} has no figure`);
      assert.strictEqual(hiredMorale("specialist", undefined, undefined, "alchemist"), null, `${label}: a specialist hire records none`);
    });
  }

  // The fallback throw carries no figure of its own for the count.
  const { THROWS_DATA } = await import(new URL("../scripts/henchmen/data/throws-data.mjs", import.meta.url));
  const row = THROWS_DATA.throws.hirelingLoyalty.modifiers.find((m) => m.id === "apparentLevelDiff");
  assert.strictEqual(row.valuePerStep, undefined, "the opener hands in what each level is worth");
}

// ---- what a network posting reaches, and what its holder's roll adds ----
{
  const { postingSegments, networkSupplement, henchmanLevels } = await import(new URL("../scripts/henchmen/rules/availability.mjs", import.meta.url));
  // The levels are the imported rows', and these rows are invented.
  const withRows = (rows, fn) => {
    const saved = globalThis.acksExtras;
    try {
      const table = rows === undefined ? null : { rows };
      globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === "availability" && !!table, getTable: (doc, id) => (id === "henchmanAvailability" ? table : null) } } };
      fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  withRows([{ level: 6 }, { level: 1 }, { level: 3, __missing: true }, { level: "2" }, { level: 1 }, { level: -1 }], () => {
    assert.deepStrictEqual(henchmanLevels(), [1, 6], "the imported rows' whole levels, lowest first, once each, an unread row left out");
    assert.deepStrictEqual(postingSegments("henchman:*"), ["henchman:1", "henchman:6"], "the general henchman post reaches every listed level");
  });
  withRows(undefined, () => {
    assert.deepStrictEqual(henchmanLevels(), [], "nothing imported lists no level");
    assert.deepStrictEqual(postingSegments("henchman:*"), [], "and the general post reaches no segment");
  });
  assert.deepStrictEqual(postingSegments("specialist:x"), ["specialist:x"], "any other post reaches its own segment");
  assert.deepStrictEqual(postingSegments(""), [], "a directed search reaches no shared segment");
  assert.strictEqual(networkSupplement(9, 4), 5, "the holder gets what their roll finds beyond the town's");
  assert.strictEqual(networkSupplement(3, 4), 0, "a smaller roll leaves the holder the town's pool");
  assert.strictEqual(networkSupplement(undefined, 4), 0, "no roll adds nobody");
}

// ---- a market's classes never offered: every class draw rolls again on one, and a search for one is refused ----
// The class keys, ranges and tiers are invented; what is pinned is the procedure.
{
  const { classBlocked, offerableClasses, rollMonthlyPool } = await import(new URL("../scripts/henchmen/rules/availability.mjs", import.meta.url));
  const { rollClassFromDistribution, BLOCKED_CLASS_DRAWS } = await import(new URL("../scripts/henchmen/rules/candidates.mjs", import.meta.url));
  const RARITY = {
    classDistribution: {
      buckets: [
        { id: "low", min: 1, max: 50, rows: [{ min: 1, max: 60, class: "Alpha" }, { min: 61, max: 100, class: "Beta" }] },
        { id: "high", min: 51, max: 100, rows: [{ min: 1, max: 90, class: "Gamma" }, { min: 91, max: 100, class: "special" }] },
      ],
    },
    classRarityTables: { variants: { default: { tiers: { common: ["Alpha", "Delta"], rare: ["Beta"] } } } },
  };
  const withRarity = async (tables, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = {
        lib: {
          tables: {
            hasDoc: (doc) => doc === "rarity" && !!tables,
            getTable: (doc, id) => tables?.[id] ?? null,
            bracketRow: (rows, value) => rows.find((r) => value >= r.min && value <= r.max) ?? null,
          },
        },
      };
      await fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  /** A die that answers from a list, the last answer standing once the list runs out. */
  const dice = (answers) => {
    const calls = [];
    const roll = async (formula) => {
      calls.push(formula);
      return answers[Math.min(calls.length - 1, answers.length - 1)];
    };
    return { roll, calls };
  };

  assert.strictEqual(classBlocked([" alpha "], "Alpha"), true, "a blocked class matches as overrideRarity does, case and edge spaces aside");
  assert.strictEqual(classBlocked(["Alpha"], "Beta"), false, "another class is offered");
  assert.strictEqual(classBlocked(["Alpha"], ""), false, "an empty key is never blocked");
  assert.strictEqual(classBlocked(undefined, "Alpha"), false, "a market with no list blocks nothing");

  await withRarity(RARITY, async () => {
    assert.deepStrictEqual(offerableClasses(), ["Alpha", "Beta", "Delta", "Gamma"], "the tiers' classes and the distribution's rows, once each, sorted, without the special row");

    let d = dice([10, 10]);
    let drawn = await rollClassFromDistribution(d.roll, "default", 1);
    assert.deepStrictEqual([drawn.classKey, d.calls.length, drawn.blocked], ["Alpha", 2, undefined], "nothing blocked: one draw, both dice, as before");

    d = dice([10, 10, 10, 70]);
    drawn = await rollClassFromDistribution(d.roll, "default", 1, { blocked: ["Alpha"] });
    assert.deepStrictEqual([drawn.classKey, drawn.rolls, d.calls.length], ["Beta", [10, 70], 4], "a blocked class is drawn again, both dice, and the second draw stands");

    d = dice([10]);
    drawn = await rollClassFromDistribution(d.roll, "default", 1, { blocked: ["Alpha"] });
    assert.deepStrictEqual([drawn.classKey, drawn.blocked, d.calls.length], ["special", true, 2 * BLOCKED_CLASS_DRAWS], "draws that all land on a blocked class end on the special row, marked");

    d = dice([80, 95]);
    drawn = await rollClassFromDistribution(d.roll, "default", 1, { blocked: ["Alpha", "Gamma"] });
    assert.strictEqual(drawn.classKey, "special", "the special row drawn is the Judge's pick, never blocked as a class");

    for (const kind of ["henchmanByClass", "henchmanByClassProficiency"]) {
      d = dice([50]);
      const refused = await rollMonthlyPool({ kind, classKey: "beta" }, 3, d.roll, Math.random, "default", [], ["Beta"]);
      assert.deepStrictEqual([refused, d.calls.length], [{ error: "class-blocked" }, 0], `${kind}: a search for a blocked class is refused before any roll`);
      const asked = await rollMonthlyPool({ kind, classKey: "Delta" }, 3, d.roll, Math.random, "default", [], ["Beta"]);
      assert.notStrictEqual(asked.error, "class-blocked", `${kind}: a search for another class is not refused for it`);
    }
  });

  await withRarity(null, async () => {
    assert.deepStrictEqual(offerableClasses(), [], "nothing imported offers no class to choose");
  });
}

// ---- a directed search's rarity steps come from the import, and a step not imported refuses the search ----
// Every step is an invented 2, so a step of 1 left in source fails; each tier's
// availability is an invented fixed count, so the count names the tier rolled.
{
  const { rollMonthlyPool } = await import(new URL("../scripts/henchmen/rules/availability.mjs", import.meta.url));
  const { rollProficiencyLevel, rollRandomLevel } = await import(new URL("../scripts/henchmen/rules/candidates.mjs", import.meta.url));
  const { bandDie } = await import(new URL("../scripts/lib/tables.mjs", import.meta.url));
  const TIERS =["ubiquitous", "common", "uncommon", "rare", "veryRare", "extremelyRare", "legendary"];
  const STEPS = { levelPerAbove1: 2, cpPerRank: 2, commissionedShift: 2, gpRank1: "uncommon", gpRank2: "rare", gpRank3: "veryRare", gpLevelDie: "1d6", gpZeroBand: [1, 2] };
  const tablesWith = (sqm) => ({
    classRarityTables: { variants: { default: { tiers: { common: ["Delta"], rare: ["Beta"] } } } },
    rarityAvailability: { rows: TIERS.map((rarity, i) => ({ rarity, byMarketClass: Array(6).fill(String(10 * (i + 1))) })) },
    randomHenchmanLevel: { rows: [{ max: 5, level: 1 }, { min: 6, max: 9, level: 2 }] },
    ...(sqm ? { specificQualificationMods: sqm } : {}),
  });
  const withTables = async (tables, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = {
        lib: {
          tables: {
            hasDoc: (doc) => doc === "rarity",
            getTable: (doc, id) => tables[id] ?? null,
            bracketRow: (rows, value) => rows.find((r) => value >= (r.min ?? -Infinity) && value <= (r.max ?? Infinity)) ?? null,
            bandDie,
          },
        },
      };
      await fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  const dice = (answers) => {
    const calls = [];
    const roll = async (formula) => {
      calls.push(formula);
      return answers[Math.min(calls.length - 1, answers.length - 1)];
    };
    return { roll, calls };
  };
  const pool = (spec) => rollMonthlyPool(spec, 3, dice([1]).roll, () => 0);
  const without = (key) => Object.fromEntries(Object.entries(STEPS).filter(([k]) => k !== key));

  await withTables(tablesWith(STEPS), async () => {
    assert.strictEqual((await pool({ kind: "henchmanByClass", classKey: "Delta" })).rarity, "common", "a class search with no level takes the class's own tier");
    assert.strictEqual((await pool({ kind: "henchmanByClass", classKey: "Delta", level: 1 })).rarity, "common", "a 1st-level search shifts nothing");
    assert.strictEqual((await pool({ kind: "henchmanByClass", classKey: "Delta", level: 2 })).rarity, "rare", "one level above 1st shifts by the imported step");
    assert.strictEqual((await pool({ kind: "henchmanByClass", classKey: "Delta", level: 3 })).rarity, "extremelyRare", "two levels shift twice the step");
    assert.strictEqual((await pool({ kind: "henchmanByClass", classKey: "Delta", level: 3, levelShift: 1 })).rarity, "extremelyRare", "a stored level shift is not read");
    const eased = await pool({ kind: "henchmanByClass", classKey: "Beta", commissioned: true });
    assert.deepStrictEqual([eased.rarity, eased.quantity], ["common", 20], "a commissioned search eases by the imported step, and rolls that tier's count");
    const stored = { kind: "henchmanByClass", classKey: "Beta", rarityOverride: "", level: null, proficiencyName: "", proficiencyRanks: null };
    assert.strictEqual((await pool(stored)).rarity, "rare", "a stored spec's blank rarity override names no tier: the class's own is rolled");
    assert.strictEqual((await pool({ ...stored, commissioned: true })).rarity, "common", "and a stored spec renewed as a commission eases it");
    assert.strictEqual((await pool({ kind: "henchmanByClassProficiency", classKey: "Delta", proficiencyRanks: 1 })).rarity, "rare", "a class proficiency's first rank shifts by the imported step");
    assert.strictEqual((await pool({ kind: "henchmanByClassProficiency", classKey: "Delta", proficiencyRanks: 2 })).rarity, "extremelyRare", "and each rank by it again");
    assert.strictEqual((await pool({ kind: "henchmanByClassProficiency", classKey: "Delta", proficiencyRanks: 1, commissioned: true })).rarity, "common", "commissioned, it eases back");
    assert.strictEqual((await pool({ kind: "henchmanByProficiency", proficiencyRanks: 1, commissioned: true })).rarity, "ubiquitous", "a commissioned general-proficiency search eases its ladder tier");

    let d = dice([2]);
    assert.deepStrictEqual([await rollProficiencyLevel(d.roll, 3), d.calls], [{ level: 0, die: 2, penalty: 0 }, ["1d6"]], "the imported level die, in its zero band, is 0th level");
    d = dice([3, 7]);
    const above = await rollProficiencyLevel(d.roll, 3);
    assert.deepStrictEqual([above.level, d.calls], [2, ["1d6", "1d9"]], "past the band it rolls the level table, on the die its own bands reach");
  });
  await withTables({ ...tablesWith(STEPS), randomHenchmanLevel: { rows: [{ level: 1 }] } }, async () => {
    await assert.rejects(rollRandomLevel(dice([1]).roll, 3), /no band to roll/, "a level table whose bands reach no die refuses to roll");
  });

  for (const [key, spec] of [
    ["levelPerAbove1", { kind: "henchmanByClass", classKey: "Delta", level: 2 }],
    ["commissionedShift", { kind: "henchmanByClass", classKey: "Delta", commissioned: true }],
    ["cpPerRank", { kind: "henchmanByClassProficiency", classKey: "Delta", proficiencyRanks: 1 }],
    ["commissionedShift", { kind: "henchmanByClassProficiency", classKey: "Beta", proficiencyRanks: 1, commissioned: true }],
    ["commissionedShift", { kind: "henchmanByProficiency", proficiencyRanks: 1, commissioned: true }],
  ]) {
    await withTables(tablesWith(without(key)), async () => {
      const d = dice([1]);
      const refused = await rollMonthlyPool(spec, 3, d.roll, () => 0);
      assert.deepStrictEqual([refused, d.calls.length], [{ error: "tables-missing" }, 0], `${spec.kind} without ${key} imported is refused before any roll`);
    });
  }
  await withTables(tablesWith(without("levelPerAbove1")), async () => {
    assert.strictEqual((await pool({ kind: "henchmanByClass", classKey: "Delta", level: 1 })).rarity, "common", "a 1st-level search needs no per-level step");
  });
  for (const key of ["gpLevelDie", "gpZeroBand"]) {
    await withTables(tablesWith(without(key)), async () => {
      const d = dice([7]);
      const lvl = await rollProficiencyLevel(d.roll, 3);
      assert.deepStrictEqual([lvl.level, d.calls.length], [2, 1], `without ${key} imported, a general-proficiency henchman rolls the level table alone`);
    });
  }
  await withTables(tablesWith(null), async () => {
    const d = dice([7]);
    assert.deepStrictEqual([(await rollProficiencyLevel(d.roll, 3)).level, d.calls.length], [2, 1], "with no search modifiers at all, likewise");
  });
}

// ---- a hire's attributes: the imported formula, once per attribute, and nothing without it ----
// The formula is invented, so one left in source fails.
{
  const { rollAttributes } = await import(new URL("../scripts/henchmen/rules/candidates.mjs", import.meta.url));
  const withPeople = async (table, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = {
        lib: { tables: { hasDoc: (doc) => doc === "people" && table !== undefined, getTable: (doc, id) => (id === "hirelingAttributes" ? table : null) } },
      };
      await fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  const counted = () => {
    const calls = [];
    return { calls, roll: async (formula) => (calls.push(formula), calls.length) };
  };
  await withPeople({ dice: "2d5" }, async () => {
    const d = counted();
    assert.deepStrictEqual(await rollAttributes(d.roll), { str: 1, int: 2, wil: 3, dex: 4, con: 5, cha: 6 }, "six throws, one per attribute, in the sheet's order");
    assert.deepStrictEqual(d.calls, Array(6).fill("2d5"), "each is the imported formula");
  });
  for (const [label, table] of [["no people document", undefined], ["no such table", null], ["a table with no formula", {}], ["a formula that is not a die", { dice: "twice" }], ["a blank formula", { dice: "" }]]) {
    await withPeople(table, async () => {
      const d = counted();
      assert.strictEqual(await rollAttributes(d.roll), null, `${label}: no attributes`);
      assert.deepStrictEqual(d.calls, [], `${label}: nothing is thrown`);
    });
  }
}

// ---- the weekly arrival split: the shares are the import's, and none imported schedules nothing ----
// Every share and floor is invented (a tenth-scale split no book prints), so a
// split left in source fails; what is pinned is the reading and the rounding.
{
  const { arrivalSplit } = await import(new URL("../scripts/henchmen/rules/dice.mjs", import.meta.url));
  const { arrivalShares, ARRIVALS_DOC, ARRIVALS_TABLE } = await import(new URL("../scripts/henchmen/rules/availability.mjs", import.meta.url));
  const SHARES = { first: 0.6, second: 0.3, secondMin: 2 };
  assert.strictEqual(arrivalSplit(10, null), null, "no shares, nothing scheduled");
  assert.strictEqual(arrivalSplit(10, undefined), null, "shares never read are no shares");
  assert.deepStrictEqual(arrivalSplit(10, SHARES), [6, 3, 1], "the first share is taken, the second share, then the remainder");
  assert.deepStrictEqual(arrivalSplit(11, SHARES), [7, 3, 1], "the first share rounds up");
  assert.deepStrictEqual(arrivalSplit(8, SHARES), [5, 2, 1], "the second share rounds down");
  assert.deepStrictEqual(arrivalSplit(4, SHARES), [3, 1, 0], "the second week gives way to what the first left");
  assert.deepStrictEqual(arrivalSplit(5, SHARES), [3, 2, 0], "a second share rounded below its floor takes the floor");
  assert.deepStrictEqual(arrivalSplit(1, SHARES), [1, 0, 0], "a lone candidate arrives in the first week");
  assert.deepStrictEqual(arrivalSplit(0, SHARES), [0, 0, 0], "an empty pool arrives as nothing");
  assert.deepStrictEqual(arrivalSplit(7, { first: 0.5, second: 0.25, secondMin: 0 }), [4, 1, 2], "a floor of none lets the second week hold none");
  assert.deepStrictEqual(arrivalSplit(3, { first: 1 / 3, second: 1 / 3, secondMin: 0 }), [1, 1, 1], "a third of a count of three is one, not a float's near miss");
  for (const total of [1, 2, 3, 7, 12, 40, 101]) {
    const split = arrivalSplit(total, SHARES);
    assert.strictEqual(split.reduce((s, n) => s + n, 0), total, `${total}: every candidate arrives in some week`);
    assert.ok(split.every((n) => n >= 0), `${total}: no week is negative`);
  }

  const withTable = (table, fn) => {
    const saved = globalThis.acksExtras;
    try {
      globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === ARRIVALS_DOC && table !== undefined, getTable: (doc, id) => (doc === ARRIVALS_DOC && id === ARRIVALS_TABLE ? table : null) } } };
      return fn();
    } finally {
      globalThis.acksExtras = saved;
    }
  };
  assert.deepStrictEqual(withTable({ firstShare: 0.6, secondShare: 0.3, secondMin: 2 }, arrivalShares), SHARES, "the import's three figures are read as printed");
  assert.strictEqual(withTable(undefined, arrivalShares), null, "no availability document, no shares");
  assert.strictEqual(withTable({}, arrivalShares), null, "an empty placeholder table reads nothing");
  for (const gap of ["firstShare", "secondShare", "secondMin"]) {
    const table = { firstShare: 0.6, secondShare: 0.3, secondMin: 2 };
    delete table[gap];
    assert.strictEqual(withTable(table, arrivalShares), null, `without ${gap} imported, no figure stands in`);
  }
  assert.strictEqual(withTable({ firstShare: 0.6, secondShare: 0.3, secondMin: "" }, arrivalShares), null, "a blank figure is unread, never zero");
  assert.strictEqual(withTable({ firstShare: 0.8, secondShare: 0.4, secondMin: 1 }, arrivalShares), null, "two shares past the whole are not a split");
  assert.strictEqual(withTable({ firstShare: 0, secondShare: 0.3, secondMin: 1 }, arrivalShares), null, "a share of nothing is not a share");
  assert.strictEqual(withTable({ firstShare: 0.6, secondShare: 0.3, secondMin: 1.5 }, arrivalShares), null, "a fractional floor is not a count");
  assert.deepStrictEqual(withTable({ firstShare: 0.5, secondShare: 0.5, secondMin: 0 }, arrivalShares), { first: 0.5, second: 0.5, secondMin: 0 }, "shares that fill the whole are a split");
}

// ---- the hiring offer: one imported table for the hosted page, the throw and every further head ----
// The edges and figures are invented; what is pinned is the reading.
{
  const { hiringOutcomeTable, hiringOfferFrom, hiringOffer, hiringOfferComplete, HIRING_OFFER_DOC, HIRING_OFFER_TABLE } = await import(
    new URL("../scripts/henchmen/rules/hiring-offer.mjs", import.meta.url)
  );
  const { outcomeFromTable, headAnswers } = await import(new URL("../scripts/henchmen/rules/bulk-offer.mjs", import.meta.url));
  const BANDS = [{ min: null, max: 3 }, { min: 4, max: 4 }, { min: 5, max: 10 }, { min: 11, max: 15 }, { min: 16, max: null }];
  const table = hiringOutcomeTable(BANDS);
  assert.deepStrictEqual(
    table.outcomes,
    [
      { max: 3, effect: "refuseSlander" },
      { min: 4, max: 4, effect: "refuse" },
      { min: 5, max: 10, effect: "tryAgain" },
      { min: 11, max: 15, effect: "accept" },
      { min: 16, effect: "acceptElan" },
    ],
    "the imported column becomes the outcome table, worst first, open at both ends"
  );
  assert.strictEqual(outcomeFromTable(table, 6, 4), "refuse", "a total on a one-wide band takes it");
  assert.deepStrictEqual(headAnswers({ natural: 6, total: 9, outcome: "tryAgain" }, [10], table).map((a) => a.outcome), ["tryAgain", "accept"], "a further head answers from the same column");
  assert.strictEqual(hiringOutcomeTable(BANDS.slice(1)), null, "four bands where five outcomes are named is not this table");
  assert.strictEqual(hiringOutcomeTable([...BANDS.slice(0, 4), { min: null, max: null }]), null, "a band with no edge is not read");
  assert.strictEqual(hiringOutcomeTable(undefined), null, "no column, no table");

  const read = hiringOfferFrom({ bands: BANDS, refusalPenalty: -7, slanderPenalty: -3 });
  assert.deepStrictEqual([read.refusalPenalty, read.slanderPenalty], [-7, -3], "both per-count figures are read as printed");
  assert.strictEqual(hiringOfferComplete(read), true, "a full import can be rolled and priced");
  const partial = hiringOfferFrom({ bands: BANDS, refusalPenalty: "", slanderPenalty: -3 });
  assert.strictEqual(partial.refusalPenalty, null, "a blank figure is unread, never zero");
  assert.strictEqual(hiringOfferComplete(partial), false, "and the throw cannot be priced");
  assert.strictEqual(hiringOfferComplete(hiringOfferFrom(null)), false, "nothing imported is nothing to roll");

  const { EXTERNAL_MODES } = await import(new URL("../scripts/influence/constants.mjs", import.meta.url));
  assert.deepStrictEqual(
    [HIRING_OFFER_DOC, HIRING_OFFER_TABLE],
    [EXTERNAL_MODES.hiring.printedDoc, EXTERNAL_MODES.hiring.printed],
    "the throw reads the table the hosted page reads"
  );
  const saved = globalThis.acksExtras;
  try {
    globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === HIRING_OFFER_DOC, getTable: (doc, id) => (id === HIRING_OFFER_TABLE ? { bands: BANDS, refusalPenalty: -7, slanderPenalty: -3 } : null) } } };
    assert.strictEqual(hiringOffer().slanderPenalty, -3, "the world's import is read from the influence document");
    globalThis.acksExtras = { lib: { tables: { hasDoc: () => false } } };
    assert.deepStrictEqual(hiringOffer(), { outcomes: null, refusalPenalty: null, slanderPenalty: null }, "a world without it reads nothing");
  } finally {
    globalThis.acksExtras = saved;
  }

  const { THROWS_DATA } = await import(new URL("../scripts/henchmen/data/throws-data.mjs", import.meta.url));
  assert.strictEqual(THROWS_DATA.tables.reactionToHiringOutcomes, undefined, "the shipped config carries no hiring column");
  const def = THROWS_DATA.throws.reactionToHiring;
  assert.strictEqual(def.outcomeTable, undefined, "and the throw names none");
  for (const id of ["previousRefusals", "slander"]) {
    assert.strictEqual(def.modifiers.find((m) => m.id === id).valuePerStep, undefined, `${id}: no per-count figure ships`);
  }
}

// ---- Hireling Loyalty and the Irrefusable Offer: every figure is the import's ----
// The figures below are authored for the test; none is a page's.
{
  const { loyaltyDeltaForOutcome, loyaltyChange, hirelingLoyaltyOutcomes, LOYALTY_CHANGES, hireStart, OFFICER_START, blankLoyaltyCite } = await import(new URL("../scripts/henchmen/rules/loyalty.mjs", import.meta.url));
  const { irrefusableOutcomes, irrefusableStart, oppositeAlignmentFigure, IRREFUSABLE, IRREFUSABLE_OUTCOMES } = await import(new URL("../scripts/henchmen/rules/irrefusable.mjs", import.meta.url));
  const { outcomeFromTable } = await import(new URL("../scripts/henchmen/rules/bulk-offer.mjs", import.meta.url));
  const { EXTERNAL_MODES } = await import(new URL("../scripts/influence/constants.mjs", import.meta.url));
  const { THROWS_DATA } = await import(new URL("../scripts/henchmen/data/throws-data.mjs", import.meta.url));
  const BANDS = [{ min: null, max: 4 }, { min: 5, max: 6 }, { min: 7, max: 9 }, { min: 10, max: 13 }, { min: 14, max: null }];
  const docs = {
    [LOYALTY_CHANGES.tableId]: { fanatic: 3, grudging: -5, elan: 7, forcedServitude: -6, start: 8, levelGain: 9, calamity: -10 },
    hirelingLoyalty: { bands: BANDS },
    [IRREFUSABLE.tableId]: { bands: BANDS, oppositeAlignment: -9, hesitateLoyalty: -3, acceptLoyalty: 2, elanLoyalty: 4 },
    [OFFICER_START.tableId]: { mercenaryOfficers: -7 },
  };
  const saved = globalThis.acksExtras;
  try {
    globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === "influence" || doc === OFFICER_START.docId, getTable: (doc, id) => docs[id] ?? null } } };
    assert.deepStrictEqual([loyaltyChange("start"), loyaltyChange("levelGain"), loyaltyChange("calamity")], [8, 9, -10], "the start, the level-gain and the calamity figures are read");
    assert.deepStrictEqual(hireStart(), { figure: 8, ...LOYALTY_CHANGES }, "a hire begins at the start figure and names where it is read");
    assert.deepStrictEqual(hireStart({ officer: true }), { figure: -7, ...OFFICER_START }, "an officer begins at the officers' own figure");
    assert.strictEqual(OFFICER_START.tableId, "baseLoyalty", "which is the table the wages extraction fills");
    assert.strictEqual(loyaltyDeltaForOutcome("fanatic"), 3, "a Fanatic result applies the imported figure");
    assert.strictEqual(loyaltyDeltaForOutcome("grudging"), -5, "and so does a Grudging one");
    assert.strictEqual(loyaltyDeltaForOutcome("loyal"), 0, "a result that changes no loyalty applies none");
    assert.strictEqual(loyaltyChange("elan"), 7, "the élan figure is read");
    const loyalty = hirelingLoyaltyOutcomes();
    assert.deepStrictEqual(loyalty.outcomes.map((o) => o.effect), ["hostility", "resignation", "grudging", "loyal", "fanatic"], "the column names the loyalty results worst first");
    assert.strictEqual(outcomeFromTable(loyalty, 5, 11), "loyal", "a total reads its band");
    assert.strictEqual(outcomeFromTable(loyalty, 2, 15), "resignation", "a natural 2 is held at the clamp's rung");
    assert.strictEqual(outcomeFromTable(loyalty, 12, 1), "loyal", "a natural 12 is lifted to the clamp's rung");
    assert.strictEqual(outcomeFromTable(irrefusableOutcomes(), 6, 14), "acceptElan", "the captured offer reads its own column");
    assert.strictEqual(oppositeAlignmentFigure(), -9);
    assert.strictEqual(irrefusableStart("hesitate").figure, -3, "an entering result starts at its own figure");
    assert.strictEqual(irrefusableStart("accept").figure, 2);
    assert.strictEqual(irrefusableStart("acceptElan").figure, 4);
    assert.strictEqual(irrefusableStart("acceptElan").cite, IRREFUSABLE.cite, "and names the page it is read from");
    assert.deepStrictEqual([irrefusableStart("betrayal").figure, irrefusableStart("escape").tableId], [-6, LOYALTY_CHANGES.tableId], "a feigned acceptance starts at the forced-servitude figure");
    assert.strictEqual(irrefusableStart("nonsense"), null, "an outcome of no such roll has no start");

    const { optOrigin } = await import(new URL("../scripts/henchmen/rules/tables.mjs", import.meta.url));
    const layers = { 20: { tables: { [LOYALTY_CHANGES.tableId]: {} } } };
    Object.assign(globalThis.acksExtras.lib.tables, {
      PRIORITY: { WORLD: 20, OVERRIDE: 30 },
      getLayer: (doc, p) => (doc === "influence" ? layers[p] ?? null : null),
      citeOf: (doc, id) => (layers[30]?.tables?.[id] ? null : `page of ${id}`),
    });
    assert.deepStrictEqual(optOrigin("influence", LOYALTY_CHANGES.tableId), { state: "imported", cite: `page of ${LOYALTY_CHANGES.tableId}` }, "an imported table names its page");
    layers[30] = { tables: { [LOYALTY_CHANGES.tableId]: {} } };
    assert.deepStrictEqual(optOrigin("influence", LOYALTY_CHANGES.tableId), { state: "override", cite: null }, "a Judge's layer reads as the override, never as imported");
    assert.strictEqual(optOrigin("influence", "absentTable").state, "missing", "a table nobody holds is not imported");

    docs[LOYALTY_CHANGES.tableId] = { fanatic: "", grudging: 1.5, start: "", levelGain: 1.5, calamity: null };
    assert.strictEqual(loyaltyDeltaForOutcome("fanatic"), null, "a blank figure is unread, never zero");
    assert.strictEqual(loyaltyDeltaForOutcome("grudging"), null, "and so is a fractional one");
    assert.deepStrictEqual([hireStart().figure, loyaltyChange("levelGain"), loyaltyChange("calamity")], [null, null, null], "a blank, fractional or null start, level-gain or calamity figure is unread, never zero");
    docs[LOYALTY_CHANGES.tableId] = { start: 0 };
    assert.strictEqual(hireStart().figure, 0, "a start of zero is a figure");
    docs[OFFICER_START.tableId] = {};
    assert.strictEqual(hireStart({ officer: true }).figure, null, "an officers' table with no figure is unread");

    globalThis.acksExtras = { lib: { tables: { hasDoc: () => false } } };
    assert.deepStrictEqual([hireStart().figure, hireStart({ officer: true }).figure, loyaltyChange("calamity")], [null, null, null], "nothing imported: a hire has no start");
    assert.strictEqual(blankLoyaltyCite(), LOYALTY_CHANGES.cite, "a blank loyalty points at the page that prints the figures where the import recorded none");
    assert.strictEqual(loyaltyDeltaForOutcome("fanatic"), null, "nothing imported: the change is unknown");
    assert.strictEqual(loyaltyDeltaForOutcome("hostility"), 0, "a result that changes none still changes none");
    assert.strictEqual(hirelingLoyaltyOutcomes(), null, "no column, no loyalty table");
    assert.strictEqual(irrefusableOutcomes(), null, "no column, no captured-offer table");
    assert.strictEqual(oppositeAlignmentFigure(), null);
    assert.strictEqual(irrefusableStart("accept").figure, null, "no start without the import");
    assert.strictEqual(irrefusableStart("escape").figure, null);
  } finally {
    globalThis.acksExtras = saved;
  }

  assert.deepStrictEqual([EXTERNAL_MODES.loyalty.printedDoc, EXTERNAL_MODES.loyalty.printed], ["influence", "hirelingLoyalty"], "the throw reads the column the hosted loyalty page reads");
  assert.deepStrictEqual([EXTERNAL_MODES.irrefusableOffer.printedDoc, EXTERNAL_MODES.irrefusableOffer.printed], [IRREFUSABLE.docId, IRREFUSABLE.tableId], "and the captured offer's");
  assert.deepStrictEqual(Object.keys(THROWS_DATA.tables), [], "the shipped config carries no outcome table");
  for (const id of ["hirelingLoyalty", "irrefusableOffer"]) {
    assert.strictEqual(THROWS_DATA.throws[id].outcomeTable, undefined, `${id}: names no shipped column`);
  }
  assert.strictEqual(THROWS_DATA.throws.irrefusableOffer.modifiers.find((m) => m.id === "oppositeAlignment").value, undefined, "no opposite-alignment figure ships");
  assert.deepStrictEqual(EXTERNAL_MODES.irrefusableOffer.bandKeys, [...IRREFUSABLE_OUTCOMES], "the hosted page names its results in this feature's vocabulary, the top rung included");
  assert.deepStrictEqual(Object.keys(EXTERNAL_MODES.irrefusableOffer.bandLabels), [...IRREFUSABLE_OUTCOMES], "and labels each one");
}

// ---- the influence-hosted Irrefusable Offer hires the captive ----
// The hiring call is a recorder: what is under test is that a finished page
// reaches it with the monster, the employer and the result the roll named,
// and that a roll naming none hires nothing and warns of nothing.
{
  const keys = ["game", "ui", "fromUuid", "foundry"];
  const saved = Object.fromEntries(keys.map((k) => [k, globalThis[k]]));
  const warned = [];
  const docs = { "Actor.mon": { name: "Captive" }, "Actor.emp": { name: "Employer" }, "Scene.s.Token.t": { actor: { name: "Token captive" } } };
  globalThis.foundry ??= { abstract: { DataModel: class {} }, data: { fields: {} } };
  const { applyIrrefusableResult } = await import(new URL("../scripts/henchmen/integrations/influence.mjs", import.meta.url));
  const { IRREFUSABLE_OUTCOMES } = await import(new URL("../scripts/henchmen/rules/irrefusable.mjs", import.meta.url));
  globalThis.game = { i18n: { localize: (k) => k, format: (k) => k } };
  globalThis.ui = { notifications: { warn: (t) => warned.push(t) } };
  globalThis.fromUuid = async (uuid) => docs[uuid] ?? null;
  try {
    const calls = [];
    const hire = async (...args) => { calls.push(args); return { actor: args[0] }; };
    const context = { actorUuid: "Actor.mon", employerUuid: "Actor.emp" };
    for (const outcome of IRREFUSABLE_OUTCOMES) {
      calls.length = 0;
      await applyIrrefusableResult({ outcome }, context, { hire });
      assert.deepStrictEqual(calls, [[docs["Actor.mon"], docs["Actor.emp"], outcome]], `${outcome}: the captive is hired on the result the page named`);
    }
    calls.length = 0;
    await applyIrrefusableResult({ outcome: "acceptElan" }, { actorUuid: "Scene.s.Token.t", employerUuid: "Actor.emp" }, { hire });
    assert.strictEqual(calls[0][0], docs["Scene.s.Token.t"].actor, "a token's actor is the one hired");
    calls.length = 0;
    assert.strictEqual(await applyIrrefusableResult({ outcome: null }, context, { hire }), null);
    assert.deepStrictEqual(calls, [], "a roll that named no result hires nothing");
    assert.deepStrictEqual(warned, [], "and shows nothing about the missing column");
    await applyIrrefusableResult({ outcome: "accept" }, { actorUuid: "Actor.gone", employerUuid: "Actor.emp" }, { hire });
    assert.deepStrictEqual(calls, [], "a captive that no longer exists is not hired");
  } finally {
    for (const k of keys) globalThis[k] = saved[k];
  }
}

// ---- the hosted pages: an employer's powers offered, and the unvalued ones named by item ----
// The figures below are authored for the test; none is a page's.
{
  const { collectEffectModifiers, unvaluedPowerItems, unvaluedPowers, offeredRows, unvaluedNoteRows } = await import(
    new URL("../scripts/henchmen/effects.mjs", import.meta.url)
  );
  const ability = (id, name, effects) => ({ id, type: "ability", name, effects: [], flags: effects ? { "acks-extras": { extras: { effects } } } : {} });
  const onItem = (id, item, key, value) => ({ id, disabled: false, parent: { documentName: "Item", id: item.id }, flags: {}, changes: [{ key, type: "add", value: String(value) }] });
  const voice = ability("v", "Command of Voice");
  const aura = ability("g", "Glamorous Aura");
  const charm = ability("c", "Charming Ways");
  const reactionAe = onItem("rx", aura, "flags.acks-extras.reaction", 2);
  aura.effects = [reactionAe];
  const hiringAe = onItem("hx", charm, "flags.acks-extras.hiring", 3);
  const employer = {
    items: [voice, aura, charm, ability("d", "Diplomacy", [{ type: "modifier", target: "reaction", value: { kind: "flat", flat: 4 } }])],
    effects: [],
    appliedEffects: [reactionAe, hiringAe],
    system: { details: { level: 3 } },
  };
  assert.deepStrictEqual(unvaluedPowerItems(employer, "hiring"), [{ id: "v", name: "Command of Voice" }], "a power held by name alone is named with its item");
  assert.deepStrictEqual(unvaluedPowers(employer, "hiring"), ["Command of Voice"], "the names are the same walk");
  assert.deepStrictEqual(
    collectEffectModifiers(employer, "hiring").map(({ source, itemId }) => [source, itemId]),
    [["effect", "c"], ["influence-effect", "g"], ["ability", "d"]],
    "every found modifier names the item it rides"
  );
  assert.deepStrictEqual(
    offeredRows(employer, "hiring", { sources: ["effect"] }).map(({ id, value, situational, itemId }) => ({ id, value, situational, itemId })),
    [{ id: "fx-hx-hiring", value: 3, situational: false, itemId: "c" }],
    "a page that reads the reaction key and the page values itself is offered only the rest"
  );
  assert.strictEqual(offeredRows(employer, "hiring").length, 3, "with no filter every source is offered");
  assert.deepStrictEqual(offeredRows(null, "hiring"), [], "no employer, nothing offered");
  assert.deepStrictEqual(unvaluedNoteRows(employer, "hiring"), [{ label: "Command of Voice", note: true, itemId: "v" }], "a note per unvalued power, carrying its item");
  const commander = { items: [ability("k", "Command")], effects: [], appliedEffects: [], system: { details: { level: 3 } } };
  assert.deepStrictEqual(unvaluedNoteRows(commander, "henchmanMorale").map((n) => n.itemId), ["k"], "the obedience page names the morale power it cannot price");

  // What each opener hands the influence page, read off a stand-in api.open.
  const savedFoundry = globalThis.foundry;
  const savedExtras = globalThis.acksExtras;
  globalThis.foundry ??= { abstract: { DataModel: class {} }, data: { fields: {} } };
  try {
    const { openObedienceViaInfluence, openHiringViaInfluence } = await import(new URL("../scripts/henchmen/integrations/influence.mjs", import.meta.url));
    globalThis.acksExtras = { influence: { apiVersion: 11, open: (_actor, opts) => opts } };
    const steady = ability("o", "Fixture obedience power");
    const rally = ability("m", "Fixture morale power");
    const obeyAe = onItem("ox", steady, "flags.acks-extras.obedienceRoll", 1);
    const moraleAe = onItem("mx", rally, "flags.acks-extras.henchmanMorale", 2);
    const leader = { items: [steady, rally, ability("k", "Command")], effects: [], appliedEffects: [obeyAe, moraleAe], system: { details: { level: 3 } } };
    const obedience = openObedienceViaInfluence({ employer: leader, hireling: { name: "H", img: "" } });
    assert.deepStrictEqual(
      obedience.ctx.offeredModifiers.map(({ id, value, itemId }) => [id, value, itemId]),
      [["fx-ox-obedienceRoll", 1, "o"], ["fx-mx-henchmanMorale", 2, "m"]],
      "obedience is offered the employer's obedience and henchman-morale powers"
    );
    assert.deepStrictEqual(obedience.modifiers.map((n) => [n.note, n.itemId]), [[true, "k"]], "obedience names the morale power it cannot price");
    const hiring = openHiringViaInfluence({ employer, targetActor: null });
    assert.deepStrictEqual(hiring.ctx.offeredModifiers.map((r) => r.id), ["fx-hx-hiring"], "hiring is offered only what the page does not read itself");
    assert.deepStrictEqual(hiring.modifiers.map((n) => [n.note, n.itemId]), [[true, "v"]], "hiring names the power it cannot price");
  } finally {
    globalThis.foundry = savedFoundry;
    globalThis.acksExtras = savedExtras;
  }
}

// ---- spendGold's receipt and short-purse warning show the sum paid ----
// A copper-scale fee (a market stay) pays through spendGold; the figure it
// tells the Judge must not round a sub-gp sum to 0 or 1. The money stand-in
// answers only whether the purse covered the sum.
{
  const { spendGold } = await import(new URL("../scripts/henchmen/acks-adapter.mjs", import.meta.url));
  const { acksExtras: ns } = await import(new URL("../scripts/namespace.mjs", import.meta.url));
  const saved = { lib: ns.lib, game: globalThis.game, ui: globalThis.ui, ChatMessage: globalThis.ChatMessage };
  const posted = [];
  const warned = [];
  let covered = true;
  ns.lib = { money: { sinkCoin: async () => ({ ok: covered }) } };
  globalThis.game = {
    users: [{ id: "gm", isGM: true }, { id: "p", isGM: false }],
    i18n: { format: (key, data) => `${key}|` + Object.entries(data).map(([k, v]) => `${k}=${v}`).join("|") },
  };
  globalThis.ui = { notifications: { warn: (text) => warned.push(text) } };
  globalThis.ChatMessage = { create: (msg) => posted.push(msg), getSpeaker: () => ({}) };
  try {
    const actor = { name: "Trader" };
    assert.strictEqual(await spendGold(actor, 0.03, "stay"), true, "a covered sum is paid");
    assert.match(posted[0].content, /^ACKS-HENCHMEN\.gold\.spent\|.*\|gp=0\.03\|/, "the receipt shows 3 cp as 0.03 gp, not 0");
    assert.deepStrictEqual(posted[0].whisper, ["gm"], "and is whispered to the Judge");
    await spendGold(actor, 0.52, "stay");
    assert.match(posted[1].content, /\|gp=0\.52\|/, "52 cp reads 0.52 gp, not 1");
    covered = false;
    assert.strictEqual(await spendGold(actor, 0.52, "stay"), false, "a short purse pays nothing");
    assert.match(warned[0], /^ACKS-HENCHMEN\.gold\.insufficient\|.*\|gp=0\.52\|/, "the warning names the sum that was short");
    assert.strictEqual(posted.length, 2, "and posts no receipt");
  } finally {
    ns.lib = saved.lib;
    globalThis.game = saved.game;
    globalThis.ui = saved.ui;
    globalThis.ChatMessage = saved.ChatMessage;
  }
}

// ---- a refused signing bonus: owed, a calamity, then paid or forgiven ----
// hire() against stand-in Foundry globals: the purse refuses the bonus, so the
// record owes it and the refusal runs the calamity path; Pay and Forgive then
// clear the debt and leave the calamity. Figures are invented.
{
  const keys = ["foundry", "game", "ui", "ChatMessage", "Hooks", "CONST", "Roll", "Actor", "fromUuidSync"];
  const saved = Object.fromEntries(keys.map((k) => [k, globalThis[k]]));
  const { acksExtras: ns } = await import(new URL("../scripts/namespace.mjs", import.meta.url));
  const savedLib = ns.lib;
  const Field = class { constructor(...a) { this.a = a; } };
  globalThis.foundry = {
    data: { fields: new Proxy({}, { get: () => Field }), operators: { ForcedDeletion: class ForcedDeletion {} } },
    abstract: { DataModel: class { constructor(d = {}) { this._d = structuredClone(d); } toObject() { return structuredClone(this._d); } } },
    utils: { randomID: () => Math.random().toString(36).slice(2), deepClone: (v) => structuredClone(v), mergeObject: (a, b) => Object.assign(a, b), getProperty: () => undefined, setProperty: () => {} },
    applications: { api: { HandlebarsApplicationMixin: (c) => c, ApplicationV2: class {}, DialogV2: class {} }, handlebars: { renderTemplate: async (_t, d) => JSON.stringify(d) } },
  };
  const posted = [];
  const warned = [];
  let covered = false;
  // The world's auto-roll-calamity setting.
  let autoRoll = false;
  // The loyalty figures the stand-in registry holds; invented, and null once none is imported.
  let figures = { start: 4, calamity: -3 };
  // The wage tables the stand-in registry holds; invented, and empty until a check sets some.
  let wagesTables = {};
  const actors = new Map();
  const transfers = [];
  globalThis.ChatMessage = { create: async (m) => { posted.push(m); return m; }, getSpeaker: () => ({}) };
  globalThis.Hooks = { on() {}, once() {}, call() {}, callAll() {} };
  globalThis.ui = { notifications: { warn: (t) => warned.push(t), info() {}, error() {} } };
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } };
  globalThis.game = {
    i18n: { localize: (k) => k, format: (k) => k, has: () => true },
    settings: { get: (_m, k) => (k === "autoRollCalamity" ? autoRoll : "off") },
    time: { worldTime: 1000 },
    user: { name: "gm", isGM: true, can: () => true },
    actors: { get: (id) => actors.get(id) ?? null },
    users: [],
    items: [],
    packs: [],
    modules: { get: () => null },
  };
  globalThis.Roll = class { constructor(f) { this.formula = f; } async evaluate() { this.total = 1; this.dice = [{ results: [{ result: 1, active: true }] }]; return this; } };
  const makeActor = (id, data) => {
    const src = structuredClone(data);
    src.flags ??= {};
    const a = {
      id, uuid: `Actor.${id}`, name: src.name, type: src.type, ownership: {}, isOwner: true,
      get system() { return src.system; },
      _source: src,
      getFlag: (s, k) => src.flags[s]?.[k],
      setFlag: async (s, k, v) => { (src.flags[s] ??= {})[k] = structuredClone(v); },
      update: async (u) => {
        for (const [k, v] of Object.entries(u)) {
          const parts = k.split(".");
          let n = src;
          for (const p of parts.slice(0, -1)) n = n[p] ??= {};
          n[parts.at(-1)] = v;
        }
      },
      createEmbeddedDocuments: async () => [],
    };
    actors.set(id, a);
    return a;
  };
  globalThis.Actor = { create: async (d) => { d.system.hp = { hd: "1d8", max: 4, value: 4 }; return makeActor("hire1", d); }, implementation: class { constructor(d) { Object.assign(this, d); } } };
  ns.lib = {
    money: { transferCoin: async (args) => { transfers.push(args); return { ok: covered }; }, sinkCoin: async () => ({ ok: covered }), spendableGp: () => 0 },
    tables: {
      getDoc: () => null,
      hasDoc: (d) => (d === "influence" && !!figures) || d === "wages",
      getTable: (d, id) => (d === "influence" && id === "loyaltyChanges" ? figures : d === "wages" ? wagesTables[id] ?? null : null),
      expectTables() {},
      optTable: () => null,
    },
    services: { get: () => null },
  };
  globalThis.fromUuidSync = () => null;
  try {
    const hire = await import(new URL("../scripts/henchmen/engine/hire.mjs", import.meta.url));
    {
      // A transfer hands the hireling to the new employer's owners and takes it from the old one's.
      const owned = (...ids) => ({ ownership: { default: 0, ...Object.fromEntries(ids.map((id) => [id, 3])) } });
      // Core's ownership field takes levels only: every value of the map a transfer writes is one.
      const levelsOnly = (map) => Object.values(map).every((v) => Number.isInteger(v) && v >= 0 && v <= 3);
      const held = { default: 0, playerA: 3, gm: 3 };
      let after = hire.transferOwnership(held, owned("playerA", "gm"), owned("playerB", "gm"));
      assert.deepStrictEqual(after, { default: 0, gm: 3, playerB: 3 }, "a transfer answers the whole map: the new owner in, the old employer's player out, the rest as it was");
      assert.ok(levelsOnly(after), "and the map holds levels alone, with no deletion operator on a key");
      assert.deepStrictEqual(held, { default: 0, playerA: 3, gm: 3 }, "the ownership it was given is not changed in place");
      after = hire.transferOwnership({ default: 0, playerA: 3 }, owned("playerA"), owned("playerA"));
      assert.deepStrictEqual(after, { default: 0, playerA: 3 }, "a transfer between one player's two characters changes nothing");
      assert.ok(hire.sameOwnership({ default: 0, playerA: 3 }, after), "which the caller reads as no write owed");
      after = hire.transferOwnership({ default: 0, playerA: 3 }, owned("playerA"), owned("gm"));
      assert.deepStrictEqual(after, { default: 0, gm: 3 }, "an employer only a Judge owns leaves no player grant");
      after = hire.transferOwnership({ default: 0, playerA: 2 }, owned("playerA"), owned("playerB"));
      assert.deepStrictEqual(after, { default: 0, playerA: 2, playerB: 3 }, "a level the old hire did not grant is left as set");
      assert.deepStrictEqual(hire.transferOwnership(undefined, { ownership: {} }, { ownership: {} }), {}, "two employers with no owners answer an empty map");
      assert.ok(!hire.sameOwnership({ default: 0, playerA: 3 }, { default: 0, playerB: 3 }), "two maps with different keys differ");
      assert.ok(!hire.sameOwnership({ default: 0, playerA: 3 }, { default: 0, playerA: 3, gm: 3 }), "and so do two of different size");
    }
    const employer =makeActor("emp", { name: "Employer", type: "character", system: { details: { level: 3 }, scores: { cha: { mod: 0 } }, retainer: {} } });
    employer.addHenchman = async () => {};
    const candidate = { id: "c1", status: "available", name: "Hireling", classKey: "", level: 2, wageGp: 9, attributes: { str: 10, int: 10, wil: 10, dex: 10, con: 10, cha: 10 } };
    const location = { uuid: "Actor.loc", name: "Place", system: { candidates: [candidate], postings: [], marketLog: [] }, update: async () => {} };

    // The data model was loaded by an earlier block under a bare stand-in, so
    // the hire's record enrichment logs its own failure here; it is held and
    // checked to be that one alone.
    const errors = [];
    const consoleError = console.error;
    console.error = (...args) => errors.push(args.map(String).join(" "));
    let res;
    try {
      const created = [];
      const makeActorOnce = globalThis.Actor.create;
      globalThis.Actor.create = async (d) => (created.push(structuredClone(d)), makeActorOnce(d));
      location.system.candidates.push({ id: "c0", status: "available", name: "Blank", classKey: "", level: 0, wageGp: 1 });
      const blank = await hire.hire(location, "c0", employer, {});
      globalThis.Actor.create = makeActorOnce;
      assert.ok(!blank.error, "a hire with no attribute formula imported still hires");
      assert.strictEqual(created[0].system.scores, undefined, "and writes no scores block");
      assert.strictEqual(location.system.candidates.find((c) => c.id === "c0").attributes, undefined, "and records no attributes on the candidate");
      location.system.candidates.splice(location.system.candidates.findIndex((c) => c.id === "c0"), 1);
      res = await hire.hire(location, "c1", employer, { signingBonusGp: 6 });
    } finally {
      console.error = consoleError;
    }
    assert.ok(errors.every((e) => /hire enrichment failed/.test(e)), "no failure but the stand-in's enrichment");
    assert.ok(!res.error, "a refused bonus never stops the hire");
    const hireling = actors.get("hire1");
    hireling._source.system.retainer = { ...(hireling._source.system.retainer ?? {}), managerid: "emp" };
    const rec = () => hireling.getFlag("acks-extras", "record");
    assert.strictEqual(rec().terms.signingBonusOwedGp, 6, "the refused bonus is owed in full");
    // The record's hired entry is the data model's, absent here for the same
    // reason; the two entries the refusal appends are what is asserted.
    assert.deepStrictEqual(rec().events.map((e) => e.type).slice(-2), ["signingBonusOwed", "calamity"], "and the refusal is a calamity");
    assert.strictEqual(rec().events.at(-1).note, "ACKS-HENCHMEN.hire.signingBonusCalamity", "the calamity names the unpaid bonus");
    assert.strictEqual(rec().counters.calamities, 1, "the calamity counter counts it");
    assert.deepStrictEqual(rec().loyalty.permanents.map((p) => [p.delta, p.reason, p.compensated]), [[figures.calamity, "calamity", false]], "and charges the imported calamity figure");
    assert.strictEqual(hireling._source.system.retainer.loyalty, null, "core's own Loyalty field was created empty, and the ledger entry gave it no figure");
    assert.strictEqual(rec().loyalty.start ?? null, null, "a ledger entry never invents a start");
    assert.strictEqual(posted.filter((m) => /calamityTitle/.test(m.content ?? "")).length, 1, "the Judge is prompted with the calamity card");
    assert.ok(!rec().special?.pendingCalamity, "the downed watcher's flag is left alone");

    assert.strictEqual(await hire.payOwedSigningBonus(hireling), false, "Pay against a short purse pays nothing");
    assert.ok(warned.includes("ACKS-HENCHMEN.service.signingPayRefused"), "and says so");
    assert.strictEqual(rec().terms.signingBonusOwedGp, 6, "and changes nothing");
    covered = true;
    assert.strictEqual(await hire.payOwedSigningBonus(hireling), true, "a covering purse pays it");
    assert.strictEqual(rec().terms.signingBonusOwedGp, 0, "the debt is cleared");
    assert.strictEqual(rec().events.at(-1).type, "signingBonusPaid", "and the payment logged");
    assert.strictEqual(rec().counters.calamities, 1, "the calamity stands");

    await hireling.setFlag("acks-extras", "record", { ...rec(), terms: { ...rec().terms, signingBonusOwedGp: 6, arrearsGp: 3 } });
    game.user.isGM = false;
    hireling.isOwner = false;
    const eventsBefore = rec().events.length;
    const warnedBefore = warned.length;
    assert.strictEqual(await hire.forgiveSigningBonus(hireling), false, "a seat that does not own the hireling cannot forgive the debt");
    assert.strictEqual(rec().terms.signingBonusOwedGp, 6, "and nothing changes");
    assert.strictEqual(rec().events.length, eventsBefore, "nothing is logged");
    assert.strictEqual(warned.length, warnedBefore, "and the refusal is silent");
    hireling.isOwner = true;
    assert.strictEqual(await hire.forgiveSigningBonus(hireling), true, "a player who owns the hireling forgives it");
    assert.strictEqual(rec().terms.signingBonusOwedGp, 0, "the debt is cleared");
    assert.strictEqual(rec().terms.arrearsGp, 3, "the arrears are not");
    assert.strictEqual(rec().events.at(-1).type, "signingBonusForgiven", "and the forgiveness logged");
    game.user.isGM = true;
    assert.strictEqual(rec().counters.calamities, 1, "the calamity stands");

    // A calamity whose figure is not imported is counted and logged, and records no change.
    figures = null;
    const { recordCalamity } = await import(new URL("../scripts/henchmen/engine/events.mjs", import.meta.url));
    await recordCalamity(hireling, "again");
    assert.strictEqual(rec().counters.calamities, 2, "the calamity is counted");
    assert.strictEqual(rec().events.at(-1).type, "calamity", "and logged");
    assert.deepStrictEqual(rec().loyalty.permanents.map((p) => p.delta), [-3], "but no unread figure is charged to the ledger");

    // The loyalty throw is a Judge secret: under the auto-roll setting it opens
    // at once on a GM's seat only. The hireling has no score here, so an opened
    // throw shows as the blank-score refusal.
    autoRoll = true;
    const calamityCards = () => posted.filter((m) => /calamityTitle/.test(m.content ?? "")).length;
    const throwsOpened = () => warned.filter((w) => w === "ACKS-LIB.loyaltyRoll.blank").length;
    const cardsBefore = calamityCards();
    const throwsBefore = throwsOpened();
    game.user.isGM = false;
    await recordCalamity(hireling, "from a player's seat");
    assert.strictEqual(calamityCards(), cardsBefore + 1, "a calamity recorded from a player's seat posts the prompt card under auto-roll");
    assert.strictEqual(throwsOpened(), throwsBefore, "and opens no throw on that seat");
    game.user.isGM = true;
    await recordCalamity(hireling, "from the Judge's seat");
    assert.strictEqual(calamityCards(), cardsBefore + 1, "a GM's seat under auto-roll posts no card");
    assert.strictEqual(throwsOpened(), throwsBefore + 1, "and opens the throw");
    autoRoll = false;

    // A specialist hire's sheet takes its group's imported base morale, a
    // henchman's keeps the field as the system leaves it, and a figure not read
    // writes none. The figures are invented.
    // The record class was loaded under a bare data model; it is given this
    // block's working one for these hires, which carry the data they were handed.
    const { default: HenchmanRecord } = await import(new URL("../scripts/henchmen/data/henchman-record.mjs", import.meta.url));
    const working = globalThis.foundry.abstract.DataModel;
    const bareClass = Object.getPrototypeOf(HenchmanRecord);
    const bareProto = Object.getPrototypeOf(HenchmanRecord.prototype);
    Object.setPrototypeOf(HenchmanRecord, working);
    Object.setPrototypeOf(HenchmanRecord.prototype, working.prototype);
    const recordOf = () => actors.get("hire1").getFlag("acks-extras", "record");
    const sheetMorale = () => actors.get("hire1").system.details.morale;
    const quiet = async (fn) => {
      const was = console.error;
      console.error = () => {};
      try { return await fn(); } finally { console.error = was; }
    };
    const crew = { ...candidate, id: "c2", status: "available", kind: "specialist", specialistType: "marinerRower" };
    const marshal = { ...candidate, id: "c3", status: "available", kind: "specialist", specialistType: "marshalLightInfantry" };
    const unread = { ...candidate, id: "c4", status: "available", kind: "specialist", specialistType: "scout" };
    location.system.candidates.push(crew, marshal, unread, { ...candidate, id: "c5", status: "available" });
    wagesTables = { specialistMorale: { standard: -6, crew: 7 }, officerMorale: { modifier: 8 } };
    await quiet(() => hire.hire(location, "c2", employer));
    assert.strictEqual(sheetMorale(), 7, "a rower's sheet takes the crew figure");
    await quiet(() => hire.hire(location, "c3", employer));
    assert.strictEqual(sheetMorale(), 8, "a marshal's takes the officer figure");
    await quiet(() => hire.hire(location, "c4", employer));
    assert.strictEqual(sheetMorale(), undefined, "a group whose figure was not read writes none, never a zero");
    await quiet(() => hire.hire(location, "c5", employer));
    assert.strictEqual(sheetMorale(), undefined, "a henchman's sheet keeps the system's own field");
    wagesTables = {};
    await quiet(() => hire.hire(location, "c2", employer));
    assert.strictEqual(sheetMorale(), undefined, "nothing imported: a specialist's sheet takes none");
    assert.strictEqual(recordOf().morale?.base, undefined, "the record holds no base");

    location.system.candidates.push({ ...candidate, id: "c6", status: "available" }, { ...candidate, id: "c7", status: "available" });
    covered = true;
    transfers.length = 0;
    await quiet(() => hire.hire(location, "c6", employer, { signingBonusGp: 6 }));
    assert.strictEqual(transfers.at(-1)?.judge, false, "a hire made with no declaration pays the bonus as a player's payment");
    await quiet(() => hire.hire(location, "c7", employer, { signingBonusGp: 6, judge: true }));
    assert.strictEqual(transfers.at(-1)?.judge, true, "a Judge's seat's hire pays it as the Judge's");
    Object.setPrototypeOf(HenchmanRecord, bareClass);
    Object.setPrototypeOf(HenchmanRecord.prototype, bareProto);

    // A group hire reads a troop's base by the wage row's type, so the combined
    // composite/longbow entry takes the settlement's variant's figure.
    const { hireAsGroup } = await import(new URL("../scripts/henchmen/engine/hire-group.mjs", import.meta.url));
    const { COMPOSITE_TROOP: combined } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
    const stack = { template: {} };
    const { GROUP_ACTOR_TYPE } = await import(new URL("../scripts/lib/group-logic.mjs", import.meta.url));
    const group = { id: "g1", uuid: "Actor.g1", type: GROUP_ACTOR_TYPE, system: { unit: { employerUuid: employer.uuid, category: "mercenary" }, commandStatus: () => null, troopCounts: {} }, update: async () => {}, setFlag: async () => {} };
    const savedGroups = ns.lib.groups;
    const savedFind = game.actors.find;
    const savedFilter = game.actors.filter;
    const hadFromUuid = globalThis.fromUuid;
    game.actors.filter = () => [];
    globalThis.fromUuid = async (uuid) => (uuid === group.uuid ? group : null);
    ns.lib.groups = { addStack: async () => "stack1", patchStack: async (_g, _k, fn) => fn(stack) };
    game.actors.find = () => group;
    wagesTables = { mercenaryWages: { rows: [{ type: "longbowman", morale: 7, wages: {} }, { type: "compositeBowman", morale: -6, wages: {} }, { type: "troopA", morale: 5, wages: {} }] } };
    try {
      for (const [type, variant, expected] of [[combined, "longbow", 7], [combined, "composite", -6], ["troopA", "longbow", 5]]) {
        location.system.market = { compositeVariant: variant };
        location.system.candidates.push({ id: `g-${type}-${variant}`, status: "available", kind: "mercenary", troopType: type, quantity: 1, attributes: {} });
        stack.baseMorale = undefined;
        await hireAsGroup(location, employer, { troops: [{ candidateId: `g-${type}-${variant}` }] });
        assert.strictEqual(stack.baseMorale, expected, `${type} in a ${variant} settlement: the group stack takes the wage row's figure`);
      }

      // The officer's cached morale modifier keeps its sign and is held to the field's range;
      // an unread one is stored null. A marshal's own morale figure is no modifier to the troops.
      const officerWrites = [];
      const mercWages = wagesTables;
      // The record carries the hire's data, as the capability reads the officer's rank from it.
      Object.setPrototypeOf(HenchmanRecord, working);
      Object.setPrototypeOf(HenchmanRecord.prototype, working.prototype);
      group.update = async (u) => { officerWrites.push(u); };
      try {
        for (const [read, stored] of [[-2, -2], [3, 3], [-9, -4], [9, 4], [undefined, null]]) {
          wagesTables = { ...mercWages, officerMorale: { modifier: 3 }, mercenaryOfficers: { rows: [{ title: "captain", moraleModifier: read }] } };
          location.system.candidates.push({ ...candidate, id: `g-officer-${read}`, status: "available", kind: "specialist", specialistType: "mercOfficerCaptain" });
          officerWrites.length = 0;
          await quiet(() => hireAsGroup(location, employer, { officer: { candidateId: `g-officer-${read}` } }));
          assert.strictEqual(officerWrites.at(-1)?.["system.unit.officerMoraleBonus"], stored, `an officer figure of ${read} is stored as ${stored}`);
        }
        wagesTables = { ...mercWages, officerMorale: { modifier: 3 } };
        location.system.candidates.push({ ...candidate, id: "g-marshal", status: "available", kind: "specialist", specialistType: "marshalLightInfantry" });
        officerWrites.length = 0;
        const refusedMarshal = await quiet(() => hireAsGroup(location, employer, { officer: { candidateId: "g-marshal" } }));
        assert.strictEqual(refusedMarshal.error, "not-an-officer", "a marshal commands no troops of his own and is refused as an officer");
        assert.deepStrictEqual(officerWrites, [], "and nothing is written for him");
      } finally {
        group.update = async () => {};
        wagesTables = mercWages;
        Object.setPrototypeOf(HenchmanRecord, bareClass);
        Object.setPrototypeOf(HenchmanRecord.prototype, bareProto);
      }

      // A mercenary officer reads its own row for the morale modifier and the
      // command level; with no row the modifier is null and the level is the
      // employer's. The figures are invented.
      // The record carries the hire's data, as the capability reads the officer's rank from it.
      Object.setPrototypeOf(HenchmanRecord, working);
      Object.setPrototypeOf(HenchmanRecord.prototype, working.prototype);
      group.update = async (u) => { officerWrites.push(u); };
      try {
        location.system.candidates.push({ ...candidate, id: "g-captain", status: "available", kind: "specialist", specialistType: "mercOfficerCaptain" });
        for (const [rows, label, bonus, level] of [
          [[{ title: "captain", level: 5, moraleModifier: -1 }], "a row for the title", -1, 5],
          [[{ title: "colonel", level: 7, moraleModifier: 2 }], "a row for another title", null, 3],
          [[{ title: "captain", moraleModifier: 2 }], "a row with no level", 2, 3],
          [undefined, "no table", null, 3],
        ]) {
          wagesTables = { ...mercWages, ...(rows ? { mercenaryOfficers: { rows } } : {}) };
          officerWrites.length = 0;
          await quiet(() => hireAsGroup(location, employer, { officer: { candidateId: "g-captain" } }));
          assert.strictEqual(officerWrites.at(-1)?.["system.unit.officerMoraleBonus"], bonus, `${label}: the officer's morale modifier`);
          assert.strictEqual(officerWrites.at(-1)?.["system.unit.officerLevel"], level, `${label}: the officer's command level`);
        }
      } finally {
        group.update = async () => {};
        wagesTables = mercWages;
        Object.setPrototypeOf(HenchmanRecord, bareClass);
        Object.setPrototypeOf(HenchmanRecord.prototype, bareProto);
      }

      // An employer with no company yet: the unit block rides the create, and
      // the system's override (which keeps the caller's `system` and flags the
      // actor new) is the only thing between the call and the database.
      const handedToCore = [];
      const sentOn = [];
      const groupWrites = [];
      const groupFlags = [];
      const baseCreate = globalThis.Actor.create;
      const baseCalls = [];
      globalThis.Actor.create = async (d) => (baseCalls.push(structuredClone(d)), baseCreate(d));
      const baseImplementation = globalThis.Actor.implementation;
      const inMemory = [];
      globalThis.Actor.implementation = class {
        constructor(d) {
          inMemory.push(d);
        }
        static async create(callerData) {
          handedToCore.push(callerData);
          const payload = callerData.items ? callerData : { ...callerData, system: { isNew: true, ...callerData.system } };
          sentOn.push(payload);
          return {
            id: "g2", uuid: "Actor.g2", name: payload.name, type: payload.type,
            system: { ...payload.system, commandStatus: () => null, troopCounts: {} },
            update: async (u) => { groupWrites.push(u); },
            setFlag: async (s, k, v) => { groupFlags.push([s, k, v]); },
          };
        }
      };
      game.actors.find = () => null;
      location.system.market = { compositeVariant: "longbow" };
      location.system.candidates.push({ id: "g-fresh", status: "available", kind: "mercenary", troopType: "troopA", quantity: 1, level: 1, classKey: "fighter", hitDice: "1d8", attributes: {} });
      const made = await hireAsGroup(location, employer, { troops: [{ candidateId: "g-fresh" }] });
      assert.strictEqual(made.group?.id, "g2", "a company is made for an employer with none");
      assert.strictEqual(handedToCore.length, 1, "the company is the one create the system's override sees");
      assert.ok(!("items" in handedToCore[0]), "the create passes no `items`");
      assert.deepStrictEqual(sentOn[0].system.unit, { category: "mercenary", employerUuid: employer.uuid, locationUuid: location.uuid, officerLevel: 3 }, "the unit block is in the create payload");
      assert.strictEqual(sentOn[0].system.isNew, true, "the override flags the new company");
      assert.deepStrictEqual(groupWrites, [], "no follow-up write restores the unit block");
      assert.deepStrictEqual(groupFlags.map(([s, k]) => [s, k]), [["acks-extras", "groupPay"]], "the wage clock starts");
      assert.strictEqual(baseCalls.length, 0, "the troop prototype is never saved");
      assert.deepStrictEqual(inMemory.map((d) => d.type), ["character"], "and it is one character made in memory");
      assert.ok(handedToCore.every((d) => d.type !== "character"), "a prototype never goes through the system's override");
      globalThis.Actor.implementation = baseImplementation;
      globalThis.Actor.create = baseCreate;
    } finally {
      ns.lib.groups = savedGroups;
      game.actors.find = savedFind;
      game.actors.filter = savedFilter;
      if (hadFromUuid) globalThis.fromUuid = hadFromUuid;
      else delete globalThis.fromUuid;
    }
  } finally {
    for (const k of keys) globalThis[k] = saved[k];
    ns.lib = savedLib;
  }
}

// ---- a class's race and age column, read off the class through the classes api ----
// The classes, cultures and ages are invented; what is under test is that the
// race comes from the class's record and not from words in its name.
{
  const { raceForClass, pickCulture, generateAge } = await import(new URL("../scripts/henchmen/rules/identity.mjs", import.meta.url));
  const ns = (globalThis.acksExtras ??= {});
  const saved = { classes: ns.classes, lib: ns.lib };
  const cultures = { culture1: { race: "human" }, culture2: { race: "human", alsoRaces: ["people1"] }, people2: { race: "people2" }, fenfolk: { race: "human" } };
  const ageRows = [{ level: 1, noble: 20, mage: 30 }, { level: 3, noble: 25, mage: 35 }];
  try {
    ns.lib = {
      tables: {
        hasDoc: (doc) => doc === "people",
        getTable: (doc, id) => (id === "cultures" ? { list: cultures } : id === "ageByClass" ? { rows: ageRows } : null),
      },
    };
    const CLASSES = { "marsh warden": { key: "class20", race: "people1" }, "fen reaver": { key: "class21", race: "people2" } };
    ns.classes = {
      raceKeyOfClass: (name) => CLASSES[name]?.race ?? null,
      registry: { classNamed: (name) => (CLASSES[name] ? { system: { key: CLASSES[name].key } } : null) },
    };
    assert.strictEqual(raceForClass("marsh warden"), "people1", "the class record names the race");
    assert.strictEqual(raceForClass("fen reaver"), "people2");
    assert.strictEqual(raceForClass("elven lamplighter"), "elf", "a name no class answers to falls to its common adjective");
    assert.strictEqual(raceForClass("lizardman lamplighter"), "lizardman", "a lizardman class key names its race");
    assert.strictEqual(raceForClass("lamplighter"), "human");
    assert.strictEqual(pickCulture(() => 0, [], "people1"), "culture2", "people1 draws from the culture that lists it in alsoRaces");
    assert.strictEqual(pickCulture(() => 0, [], "people2"), "people2", "people2 takes the culture that declares it");
    const zero = () => 0;
    assert.strictEqual(generateAge(zero, 1, "marsh warden"), 30, "class 20 follows the mage column, by its key");
    assert.strictEqual(generateAge(zero, 1, "fen reaver"), 30, "class 21 follows the mage column, by its key");
    assert.strictEqual(generateAge(zero, 1, "lamplighter"), 20, "an unlisted class follows the noble column");
    assert.strictEqual(generateAge(zero, 2, "marsh warden"), 30, "a level between rows holds the row below it");
    assert.strictEqual(generateAge(zero, 40, "marsh warden"), 35, "a level past the last imported row holds that row, with no ceiling of its own");
    assert.strictEqual(generateAge(zero, 40, "lamplighter"), 25);
    assert.strictEqual(generateAge(() => 0.99, 1, "lamplighter"), 26, "the variance rides on the imported minimum");
    assert.strictEqual(generateAge(zero, 1, "thief"), null, "a class whose column has no imported figure has no age, not a default");
    assert.strictEqual(generateAge(zero, 0, "lamplighter"), null, "a level below the table's first row has no age");
    ns.lib.tables.getTable = (doc, id) => (id === "cultures" ? { list: cultures } : null);
    assert.strictEqual(generateAge(zero, 1, "lamplighter"), null, "no age table imported: no age");
    ns.lib.tables.getTable = (doc, id) => (id === "ageByClass" ? { rows: [] } : null);
    assert.strictEqual(generateAge(zero, 1, "lamplighter"), null, "an empty age table: no age");
  } finally {
    ns.classes = saved.classes;
    ns.lib = saved.lib;
  }
}

// ---- a level far up the ladder: only the imported cap bounds it ----
// The ladder is invented. The posting form refuses a requested level by the
// employer cap read from the world, and carries no ceiling of its own, so a
// high employer level asks for a high candidate level.
{
  const { maxHenchmanLevel } = await import(new URL("../scripts/henchmen/rules/wages.mjs", import.meta.url));
  const saved = globalThis.acksExtras;
  try {
    const table = { rungs: [{ min: 2, max: null, cap: 1, perLevel: 1 }] };
    globalThis.acksExtras = { lib: { tables: { hasDoc: (doc) => doc === "wages", getTable: (doc, id) => (id === "employerLevelCap" ? table : null) } } };
    assert.strictEqual(maxHenchmanLevel(40), 39, "a level far up the ladder is capped by the imported rise alone");
    assert.strictEqual(maxHenchmanLevel(40, true), 39, "and a ruler's bound is their own level less one");
  } finally {
    globalThis.acksExtras = saved;
  }
}

// ---- a name from a culture's imported template: the patronym rides beside the colours ----
// Cultures, names and templates are invented. A culture's template is read from
// `people.cultureAppearance`; with none imported the name is the given name alone.
{
  const { generateName } = await import(new URL("../scripts/henchmen/rules/identity.mjs", import.meta.url));
  const ns = (globalThis.acksExtras ??= {});
  const saved = ns.lib;
  const cultures = {
    fen: { male: ["Aldo", "Brem"], female: ["Cira", "Dena"] },
    moor: { male: ["Aldo", "Brem"], female: ["Cira", "Dena"], surnames: ["Holt"] },
    reed: { male: ["Aldo", "Brem"], female: ["Cira", "Dena"], patronym: { male: "Zul {parent}", female: "Zel {parent}" } },
    bare: { male: ["Aldo", "Brem"], female: ["Cira", "Dena"] },
  };
  const palettes = { fen: { patronym: { male: "{parent}vik", female: "Vel {parent}" } }, moor: { patronym: { male: "{parent}vik", female: "{parent}vika" } }, bare: { hair: ["red"] } };
  /** A rand that returns the given draws in order, then 0. */
  const seq = (...draws) => () => draws.shift() ?? 0;
  const install = (appearance) => {
    ns.lib = {
      tables: {
        hasDoc: () => true,
        getTable: (doc, id) => {
          if (id === "cultures") return { list: cultures };
          if (id === "cultureAppearance" && appearance) return { cultures: palettes };
          throw new Error(`no table ${id}`);
        },
      },
    };
  };
  try {
    install(true);
    assert.deepStrictEqual(generateName(seq(0, 0.99), "fen", "male"), { given: "Aldo", full: "Aldo Bremvik" }, "the male template with a parent drawn from the male names");
    assert.deepStrictEqual(generateName(seq(0.99, 0), "fen", "female"), { given: "Dena", full: "Dena Vel Aldo" }, "the female template, the parent still the father's");
    assert.deepStrictEqual(generateName(seq(0), "moor", "male"), { given: "Aldo", full: "Aldo Holt" }, "a surname list takes precedence over a template");
    assert.deepStrictEqual(generateName(seq(0, 0.99), "reed", "male"), { given: "Aldo", full: "Aldo Zul Brem" }, "a template set on the culture entry itself stands");
    assert.deepStrictEqual(generateName(seq(0), "bare", "male"), { given: "Aldo", full: "Aldo" }, "a culture with no template makes the given name alone");
    install(false);
    assert.deepStrictEqual(generateName(seq(0, 0.99), "fen", "male"), { given: "Aldo", full: "Aldo" }, "with the appearance table not imported there is no patronym");
    assert.deepStrictEqual(generateName(seq(0, 0.99), "reed", "female"), { given: "Cira", full: "Cira Zel Brem" }, "an inline template needs no imported table");
    palettes.fen.patronym = { male: "no placeholder", female: "" };
    install(true);
    assert.deepStrictEqual(generateName(seq(0, 0.99), "fen", "male"), { given: "Aldo", full: "Aldo" }, "a template that holds no {parent} is ignored");
  } finally {
    ns.lib = saved;
  }
}

// ---- an identity drawn from a location's demographics carries the culture's label and a name from its list ----
// Cultures, labels and names are invented; the table is whatever the registry
// holds, so the label is read from the entry and the neutral fallback is the id.
{
  const { generateIdentity, raceOfCulture } = await import(new URL("../scripts/henchmen/rules/identity.mjs", import.meta.url));
  const ns = (globalThis.acksExtras ??= {});
  const saved = ns.lib;
  const cultures = {
    alpha: { label: "Test Culture A", male: ["Aldo", "Brem"], female: ["Cira", "Dena"] },
    beta: { label: "Test Culture B", race: "reptile", male: ["Ezk"], female: ["Fyl"] },
    gamma: { male: ["Gor"], female: ["Hel"] },
  };
  try {
    ns.lib = { tables: { hasDoc: (doc) => doc === "people", getTable: (doc, id) => (id === "cultures" ? { list: cultures } : null) } };
    const only = (culture) => generateIdentity({ rand: () => 0, demographics: [{ culture, weight: 1 }], level: 1 });
    const drawn = only("alpha");
    assert.strictEqual(drawn.culture, "alpha", "the one weighted culture is the one drawn");
    assert.strictEqual(drawn.cultureLabel, "Test Culture A", "the label is the entry's own");
    assert.strictEqual(drawn.age, null, "with no age table imported the identity carries no age, and so no age-banded proficiency count");
    assert.ok(cultures.alpha.male.includes(drawn.name.split(" ")[0]), "the given name comes from the culture's list");
    assert.strictEqual(only("gamma").cultureLabel, "gamma", "an entry with no label falls to its id, never a stand-in word");
    assert.strictEqual(raceOfCulture("beta"), "reptile", "a culture's declared race is read from its entry");
    assert.strictEqual(raceOfCulture("alpha"), "human", "an entry that declares none is human");
  } finally {
    ns.lib = saved;
  }
}

// ---- a dwarven candidate's caste is an imported share and an imported word, under ordinal ids ----
// The table, its words and its shares are invented: the roll reads `order`, then
// `<id>Pct` and `<id>Label`, and names no caste itself.
{
  const { generateOccupation } = await import(new URL("../scripts/henchmen/rules/identity.mjs", import.meta.url));
  const ns = (globalThis.acksExtras ??= {});
  const saved = ns.lib;
  const castes = { order: ["caste1", "caste2", "caste3", "caste4"], caste1Pct: 30, caste2Pct: 20, caste3Pct: 10, caste4Pct: null, caste1Label: "Alder", caste2Label: "Birch", caste3Label: "Cedar", caste4Label: "Dogwood" };
  const raw = { occupationTypes: { rows: [{ type: "farmer", resolve: "farmer", bands: { generalStreet: { min: 1, max: 100 } } }] }, occupationSubTables: { categories: { farmer: { rows: [{ min: 1, max: 100, occupation: "Reaper" }] } } } };
  const install = (tables) => { ns.lib = { tables: { hasDoc: (doc) => doc === "people", getTable: (doc, id) => tables[id] ?? null } }; };
  try {
    install({ ...raw, dwarvenCastes: castes });
    assert.deepStrictEqual(generateOccupation(() => 0.05, "dwarf"), { category: "caste", occupation: "Alder" }, "a low roll is the first caste, its word as imported");
    assert.deepStrictEqual(generateOccupation(() => 0.55, "dwarf"), { category: "caste", occupation: "Cedar" }, "the third caste's span is read after the first two");
    assert.deepStrictEqual(generateOccupation(() => 0.9, "dwarf"), { category: "caste", occupation: "Dogwood" }, "a roll past the printed shares is the remainder caste");
    assert.strictEqual(generateOccupation(() => 0.05, "human").category, "farmer", "only a dwarf rolls a caste");
    const { caste1Label, ...noLabel } = castes;
    install({ ...raw, dwarvenCastes: noLabel });
    assert.deepStrictEqual(generateOccupation(() => 0.05, "dwarf"), { category: "caste", occupation: "" }, "a caste whose word was not read leaves the occupation blank");
    install({ ...raw, dwarvenCastes: { order: castes.order, caste1Label: "Alder" } });
    assert.deepStrictEqual(generateOccupation(() => 0.05, "dwarf"), { category: "farmer", occupation: "Reaper" }, "a table with no share imported falls to the occupation tables");
    install({ ...raw });
    assert.deepStrictEqual(generateOccupation(() => 0.05, "dwarf"), { category: "farmer", occupation: "Reaper" }, "no caste table falls to the occupation tables");
    install({});
    assert.deepStrictEqual(generateOccupation(() => 0.05, "dwarf"), { category: "", occupation: "" }, "no table of any kind leaves the occupation blank");
  } finally {
    ns.lib = saved;
  }
}

// ---- the followers roll's arrival level and platoon size: imported, never shipped ----
// Every figure and every word but the extraction's anchor is invented.
{
  const { extractTable } = await import(new URL("../scripts/importer/table-extract.mjs", import.meta.url));
  const { TABLE_EXTRACTIONS } = await import(new URL("../scripts/importer/table-extractions.mjs", import.meta.url));
  const { arrivalLevel, arrivalLevelCite, followerTablesImported, knownLevel, platoonSize, platoonSizeCite, platoonCount, troopTableChoice, troopTableOptions, troopTablesCite, troopTablesOpen } = await import(new URL("../scripts/henchmen/rules/followers.mjs", import.meta.url));
  const { openFollowersDialog } = await import(new URL("../scripts/henchmen/apps/followers-dialog.mjs", import.meta.url));
  const { bracketRow, bandDie } = await import(new URL("../scripts/lib/tables.mjs", import.meta.url));
  const page = (lines) => lines.map((str, i) => ({ x: 320, y: 100 + i * 12, str }));

  const extraction = TABLE_EXTRACTIONS.followers.tables.arrivalLevel;
  const anchor = extraction.values[0].findRe.replace(/\\s\*/g, " ");
  assert.deepStrictEqual(extractTable(page([`Badger text: ${anchor} 4 th level, a heron can begin.`]), extraction), { level: 4 }, "the extraction reads the figure after its clause, past a suffix word");
  assert.deepStrictEqual(extractTable(page(["Badger text: a heron can begin."]), extraction), {}, "a page without the clause reads nothing");
  const platoonExtraction = TABLE_EXTRACTIONS.followers.tables.platoonSize;
  const platoonAnchor = platoonExtraction.values[0].findRe.replace(/\\s\*/g, " ").replace(/\\\(/g, "(");
  assert.deepStrictEqual(extractTable(page([`Badger text: ${platoonAnchor}20 mice) or a part of one, a heron rolls.`]), platoonExtraction), { troops: 20 }, "the platoon extraction reads the figure inside the bracket after its unit's name");
  assert.deepStrictEqual(extractTable(page(["Badger text: a heron rolls once for every flock of mice."]), platoonExtraction), {}, "a page without the clause reads nothing");

  const savedAcks = globalThis.acksExtras;
  const savedGlobals = Object.fromEntries(["game", "ui", "foundry", "Roll", "ChatMessage"].map((k) => [k, globalThis[k]]));
  const lib = (docs, cite = "TEST 1") => ({ tables: { hasDoc: (doc) => docs[doc] !== undefined, getTable: (doc, id) => docs[doc]?.[id] ?? null, bracketRow, bandDie, citeOf: (doc, id) => (docs[doc]?.[id] ? cite : null) } });
  const FOUR = {
    followersByClass: {
      rows: [
        {
          class: "alder", stronghold: "Hut", value: 1, troopTables: ["alderTroops", "alderScouts"],
          grants: [
            { kind: "troops", formula: "F1", level: 1 },
            { kind: "troops", formula: "F1" },
            { kind: "companions", formula: "F2", levelDie: true },
            { kind: "companions", formula: "F3", level: 2 },
            { kind: "companions", formula: "F3" },
            { kind: "apprentices", formula: "F4", level: 0 },
            { kind: "apprentices", formula: "F4" },
          ],
        },
        { class: "birch", stronghold: "Bower", value: null, troopTables: [], grants: [{ kind: "apprentices", formula: "F4", level: 0 }] },
        { class: "cedar", stronghold: null, value: null, troopTables: [], grants: [{ kind: "troops", formula: "F1" }] },
      ],
    },
    troopTypeTables: {
      tables: {
        alderTroops: [{ min: 1, max: 100, type: "scouts" }],
        alderScouts: [{ min: 1, max: 40, type: "pikes" }, { min: 41, max: 100, type: "bows" }],
      },
      labels: { alderTroops: "Alders & <Birches>", alderScouts: "Alder Scouts" },
    },
    companionLevel: { rows: [{ min: 1, max: 3, level: 3 }, { min: 4, max: 6 }] },
    followerLoyalty: { fanatic: { classes: [] } },
  };
  let totals = {};
  // What the class prompt was given, and what the seat answers it: the answer is a function of the options.
  let prompted = null;
  let answer = { classKey: "alder", troopTable: "alderTroops" };
  const seen = { warn: [], info: [], chat: [], prompt: 0, rolled: [] };
  const actorAt = (level, stronghold = null) => ({ name: "Hero", system: { details: { class: "alder", level } }, items: [], getFlag: (_scope, key) => (key === "stronghold" ? stronghold : null) });
  // A Player's run holds a stronghold, so the gate lets it reach the prompt.
  const run = async (docs, level, cite, isGM = true, stronghold = isGM ? null : "Keep") => {
    Object.assign(seen, { warn: [], info: [], chat: [], prompt: 0, rolled: [] });
    globalThis.acksExtras = { lib: lib(docs, cite) };
    globalThis.game = { i18n: { format: (k, d) => `${k}|${JSON.stringify(d)}`, localize: (k) => k }, modules: new Map(), user: { isGM }, users: [{ id: "gm", isGM: true }] };
    globalThis.ui = { notifications: { warn: (m) => seen.warn.push(m), info: (m) => seen.info.push(m) } };
    // The ok callback is run against a form holding the answer, so what it returns is what the seat picked.
    globalThis.foundry = {
      applications: {
        api: {
          DialogV2: {
            prompt: async (options) => {
              seen.prompt++;
              prompted = options;
              const form = { elements: { classKey: { value: answer.classKey }, troopTable: { value: answer.troopTable } } };
              return options.ok.callback(null, { form });
            },
          },
        },
      },
    };
    globalThis.Roll = class { constructor(f) { this.f = f; } async evaluate() { seen.rolled.push(this.f); return { total: totals[this.f] ?? 1 }; } };
    globalThis.ChatMessage = { create: (m) => seen.chat.push(m), getSpeaker: () => ({}) };
    await openFollowersDialog(actorAt(level, stronghold));
  };
  try {
    const arrival = { arrivalLevel: { level: 4 } };
    const platoon = { platoonSize: { troops: 20 } };
    const silent = (label) => assert.deepStrictEqual([seen.warn, seen.info, seen.chat, seen.prompt], [[], [], [], 0], `${label}: no dialog, no notice, no card`);

    await run({}, 12);
    silent("nothing imported");
    await run({ followers: FOUR }, 12);
    silent("the four tables without the arrival level");
    await run({ followers: { ...arrival } }, 12);
    silent("the arrival level without the four tables");
    for (const missing of Object.keys(FOUR)) {
      const { [missing]: _gone, ...rest } = FOUR;
      await run({ followers: { ...arrival, ...rest } }, 12);
      silent(`${missing} missing`);
    }
    for (const bad of [{}, { level: "4" }, { level: 0 }, { level: 2.5 }]) {
      await run({ followers: { ...FOUR, arrivalLevel: bad } }, 12);
      silent(`an arrival level of ${JSON.stringify(bad)}`);
    }

    await run({ followers: { ...FOUR, ...arrival } }, 3, "TEST 1", false);
    assert.strictEqual(seen.warn.length, 1, "below the imported level a Player's roll warns once");
    assert.match(seen.warn[0], /"level":3,"arrival":4,"cite":" \(TEST 1\)"/, "the warning carries the actor's level, the imported level and its page");
    assert.deepStrictEqual([seen.chat, seen.prompt], [[], 0], "and opens nothing");
    await run({ followers: { ...FOUR, ...arrival } }, 3);
    assert.match(seen.warn[0], /levelGate\|\{"name":"Hero","level":3,"arrival":4/, "a Judge below the imported level hears the same warning");
    assert.strictEqual(seen.prompt, 1, "and goes on to the class prompt");
    assert.strictEqual(seen.chat.length, 1, "and the card posts");
    await run({ followers: { ...FOUR, ...arrival } }, 3, null);
    assert.match(seen.warn[0], /"cite":""/, "a Judge's override has no page to name");
    assert.strictEqual(arrivalLevel(), 4, "the reader answers the imported level");
    assert.strictEqual(arrivalLevelCite(), null, "and no page where none is recorded");

    totals = { F1: 45, F2: 2, F3: 1, F4: 3, "1d100": 7, "1d6": 2 };
    await run({ followers: { ...FOUR, ...arrival } }, 4);
    assert.strictEqual(seen.chat.length, 1, "at the imported level the card posts");
    const card = seen.chat[0].content;
    // A figure inside its tooltip: the tooltip's key, then what it names, in order.
    const tip = (figure, ...parts) => `<span data-tooltip-text=[^>]*${parts.join("[^>]*")}[^>]*>${figure}</span>`;
    const holds = (text, pattern, why) => assert.match(text, new RegExp(pattern), why);
    holds(card, `troopsResult\\|\\{"count":"${tip(45, "countTip", "F1", "TEST 1")}","level":"${tip(1, "levelTip", "TEST 1")}",`, "a printed troop level and the count are shown, each carrying the grid's page");
    holds(card, `troopsUnleveled\\|\\{"count":"${tip(45, "countTip", "F1")}",`, "a troop grant with no printed level is shown without one");
    const rolledLevel = tip(3, "companionLevelTip", "total", "2", "1d6", "TEST 1");
    holds(card, `companionsResult\\|\\{"count":"${tip(2, "countTip", "F2", "TEST 1")}","class":"alder","levels":"${rolledLevel}, ${rolledLevel}"\\}`, "a rolled companion level is the table's row, carrying its roll, its die and the bands' page");
    holds(card, `companionsResult\\|\\{"count":"${tip(1, "countTip", "F3")}","class":"alder","levels":"${tip(2, "levelTip", "TEST 1")}"\\}`, "a printed companion level is shown, carrying the grid's page");
    holds(card, `companionsUnleveled\\|\\{"count":"${tip(1, "countTip", "F3")}","class":"alder","levels":""\\}`, "a companion grant with no printed level is shown without one");
    holds(card, `apprenticesResult\\|\\{"count":"${tip(3, "countTip", "F4", "TEST 1")}","level":"${tip(0, "levelTip", "TEST 1")}"\\}`, "an apprentice grant shows the level its row printed, zero included, carrying the grid's page");
    holds(card, `apprenticesUnleveled\\|\\{"count":"${tip(3, "countTip", "F4")}","level":null\\}`, "an apprentice grant with no printed level is shown without one");
    assert.ok(seen.rolled.includes("1d6"), "the companion level is rolled on the die its own bands reach");
    await run({ followers: { ...FOUR, companionLevel: { rows: [] }, ...arrival } }, 4);
    assert.ok(!seen.rolled.includes("1d6"), "bands that reach no die roll none");
    holds(seen.chat[0].content, `companionsUnleveled\\|\\{"count":"${tip(2, "countTip", "F2")}","class":"alder","levels":""\\}`, "and the companions are shown without a level");
    totals["1d6"] = 5;
    await run({ followers: { ...FOUR, ...arrival } }, 4);
    holds(seen.chat[0].content, `companionsUnleveled\\|\\{"count":"${tip(2, "countTip", "F2")}","class":"alder","levels":""\\}`, "a roll that lands on a row printing no level leaves the level off");

    totals = { F1: 45, F2: 2, F3: 1, F4: 3, "1d100": 7, "1d6": 2 };
    await run({ followers: { ...FOUR, ...arrival } }, 4);
    assert.strictEqual(seen.chat.length, 1, "the card posts without the platoon size");
    assert.doesNotMatch(seen.chat[0].content, /troopsTypes/, "no platoon types without the size");
    assert.ok(!seen.rolled.includes("1d100"), "and no type is rolled");
    for (const bad of [{}, { troops: "20" }, { troops: 0 }, { troops: 2.5 }]) {
      await run({ followers: { ...FOUR, ...arrival, platoonSize: bad } }, 4);
      assert.doesNotMatch(seen.chat[0].content, /troopsTypes/, `a platoon size of ${JSON.stringify(bad)} is unread`);
    }
    const typedLines = async (count) => {
      totals.F1 = count;
      await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 4);
      const lines = seen.chat[0].content.match(/<li>.*?<\/li>/g);
      return lines.slice(0, 2).map((l) => (l.match(/scouts \(1d100: 7\)/g) ?? []).length);
    };
    const citeOnCard = () => seen.chat[0].content.match(/troopsTypes\|\{\\"list\\":\\"(.*?)\\",\\"cite\\":\\"(.*?)\\"\}/)?.[2];
    assert.deepStrictEqual(await typedLines(45), [3, 3], "a type roll for each platoon of the imported size and one for the fraction");
    assert.strictEqual(citeOnCard(), " (TEST 1)", "the types name the page the size was read from");
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 4, null);
    assert.strictEqual(citeOnCard(), "", "a Judge's override names no page");
    assert.deepStrictEqual(await typedLines(40), [2, 2], "an exact multiple makes no extra platoon");
    assert.deepStrictEqual(await typedLines(41), [3, 3], "one troop over a multiple makes another");
    assert.deepStrictEqual(await typedLines(1), [1, 1], "a fraction of one platoon is still rolled once");
    assert.deepStrictEqual(await typedLines(0), [0, 0], "no troops, no type roll");
    assert.strictEqual(seen.rolled.filter((f) => f === "1d100").length, 0, "no type is rolled for no troops");

    // The class prompt: one select per choice, each wrapped in its label, the same options on either seat.
    totals = { F1: 45, F2: 2, F3: 1, F4: 3, "1d100": 7, "1d6": 2 };
    for (const isGM of [true, false]) {
      prompted = null;
      await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12, "TEST 1", isGM);
      const content = prompted?.content ?? "";
      assert.deepStrictEqual([...content.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]), ["alder", "birch", "cedar", "", "alderTroops", "alderScouts"], `a ${isGM ? "Judge" : "Player"} sees the classes, then no type, then every troop table in print order`);
    }
    const content = prompted.content;
    assert.match(content, /<label>[^<]*<select name="troopTable">/, "the troop table select is wrapped in its label");
    assert.match(content, /<label>[^<]*<select name="classKey">/, "and so is the class select");
    assert.doesNotMatch(content, /\sid=/, "no literal id");
    assert.match(content, /<option value="alderTroops" selected>Alders &amp; &lt;Birches&gt;<\/option>/, "a table is listed under its imported heading, escaped, and the class's first linked table is preselected");
    assert.match(content, /<option value="" >ACKS-HENCHMEN\.followers\.troopTableNone<\/option>/, "the first troop option is no type rolled");
    assert.match(content, /alder — ACKS-HENCHMEN\.followers\.strongholdReq\|\{"stronghold":"Hut","value":1\}/, "a class with a stronghold value shows both");
    assert.match(content, /birch — ACKS-HENCHMEN\.followers\.strongholdReqName\|\{"stronghold":"Bower"\}/, "a stronghold read with no value shows its name alone");
    assert.match(content, />cedar<\/option>/, "a class with neither shows only itself");
    assert.ok(prompted.classes.includes("acks-extras-scroll"), "the dialog keeps its scroll contract");

    // The render callback keeps the troop select in step with the class select,
    // and on a Player's seat stands the tables the class does not link disabled.
    const troopOptions = ["", "alderTroops", "alderScouts"].map((value) => ({ value, disabled: false }));
    const closed = () => troopOptions.filter((o) => o.disabled).map((o) => o.value);
    const controls = { classKey: { value: "alder" }, troopTable: { value: "", disabled: false, options: troopOptions } };
    const reason = { hidden: true };
    let onChange = null;
    const root = {
      nodeType: 1,
      querySelector: (sel) => (sel.includes("classKey") ? controls.classKey : sel.includes("troopTable") ? controls.troopTable : sel.includes("data-troop-reason") ? reason : null),
      addEventListener: (type, fn) => { if (type === "change") onChange = fn; },
    };
    globalThis.game.user.isGM = false;
    prompted.render(null, { element: root });
    assert.deepStrictEqual([controls.troopTable.value, controls.troopTable.disabled, reason.hidden], ["alderTroops", false, true], "the troop select stands on the class's first linked table");
    assert.deepStrictEqual(closed(), [""], "a Player's seat closes no type where the class links a table");
    const pick = (classKey) => { controls.classKey.value = classKey; onChange({ target: { matches: (sel) => sel.includes("classKey") } }); };
    pick("cedar");
    assert.deepStrictEqual(closed(), ["alderTroops", "alderScouts"], "and every table where the class links none");
    globalThis.game.user.isGM = true;
    pick("cedar");
    assert.deepStrictEqual(closed(), [], "a Judge's seat closes nothing");
    pick("birch");
    assert.deepStrictEqual([controls.troopTable.value, controls.troopTable.disabled, reason.hidden], ["", true, false], "a class with no troops stands on no type, disabled, with its reason shown");
    pick("cedar");
    assert.deepStrictEqual([controls.troopTable.value, controls.troopTable.disabled, reason.hidden], ["", false, true], "a class with troops and no link stands on no type, free to pick");
    pick("alder");
    assert.deepStrictEqual([controls.troopTable.value, controls.troopTable.disabled, reason.hidden], ["alderTroops", false, true], "and back");
    onChange({ target: { matches: () => false } });
    assert.strictEqual(controls.troopTable.value, "alderTroops", "a change on another control leaves the select alone");
    prompted.render(null, { element: { nodeType: 3 } });

    // The roll uses the table the seat picked, and the die its own bands reach.
    answer = { classKey: "alder", troopTable: "alderScouts" };
    totals["1d100"] = 70;
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12);
    assert.match(seen.chat[0].content, /bows \(1d100: 70\)/, "the type is the picked table's row for the roll, with the die named");
    assert.match(seen.chat[0].content, /data-tooltip-text=[^>]*Alder Scouts[^>]*TEST 1/, "the types carry a tooltip naming the table's heading and its page");
    answer = { classKey: "alder", troopTable: "alderTroops" };
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12);
    assert.doesNotMatch(seen.chat[0].content, /<Birches>/, "a heading on the card is escaped");
    answer = { classKey: "alder", troopTable: "" };
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12);
    assert.match(seen.chat[0].content, /troopsGeneric/, "no type rolled leaves the platoon types generic");
    assert.ok(!seen.rolled.includes("1d100"), "and rolls no type");
    answer = { classKey: "alder", troopTable: "gone" };
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12);
    assert.ok(!seen.rolled.includes("1d100"), "a table the import did not read rolls no type");
    answer = { classKey: "cedar", troopTable: "alderTroops" };
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12);
    assert.ok(seen.rolled.includes("1d100"), "a class with no link rolls on the table the seat picked");
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12, "TEST 1", false);
    assert.ok(!seen.rolled.includes("1d100"), "a Player's pick of a table the class does not link rolls no type for a class with no link");
    answer = { classKey: "alder", troopTable: "alderScouts" };
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12, "TEST 1", false);
    assert.ok(seen.rolled.includes("1d100"), "a Player rolls on a table the class links");
    assert.match(seen.chat[0].content, /data-tooltip-text=\\?"ACKS-HENCHMEN\.followers\.levelTip\|\{&quot;cite&quot;:&quot; \(TEST 1\)&quot;\}\\?">1<\/span>/, "a level the grid gives carries its page");
    answer = { classKey: "", troopTable: "" };
    await run({ followers: { ...FOUR, ...arrival, ...platoon } }, 12);
    assert.deepStrictEqual([seen.chat, seen.prompt], [[], 1], "a prompt answered with no class posts nothing");
    answer = { classKey: "alder", troopTable: "alderTroops" };

    globalThis.acksExtras = { lib: lib({ followers: { ...FOUR, ...arrival } }) };
    assert.deepStrictEqual(troopTableOptions(FOUR.troopTypeTables), [{ id: "alderTroops", label: "Alders & <Birches>" }, { id: "alderScouts", label: "Alder Scouts" }], "the options are the tables in print order under their headings");
    assert.deepStrictEqual(troopTableOptions({ tables: { x: [] } }), [{ id: "x", label: "x" }], "a table with no heading is listed by its id");
    assert.deepStrictEqual(troopTableOptions(null), [], "no troop tables, no options");
    const options = troopTableOptions(FOUR.troopTypeTables);
    const [alder, birch, cedar] = FOUR.followersByClass.rows;
    assert.deepStrictEqual(troopTableChoice(alder, options), { selected: "alderTroops", disabled: false }, "a class stands on its first linked table");
    assert.deepStrictEqual(troopTableChoice({ ...alder, troopTables: ["gone", "alderScouts"] }, options), { selected: "alderScouts", disabled: false }, "a link to a table the import did not read is passed over");
    assert.deepStrictEqual(troopTableChoice(cedar, options), { selected: "", disabled: false }, "troops with no link stand on no type");
    assert.deepStrictEqual(troopTableChoice(birch, options), { selected: "", disabled: true }, "no troops, no type, disabled");
    assert.deepStrictEqual(troopTableChoice(null, options), { selected: "", disabled: true }, "no row, disabled");
    assert.deepStrictEqual([...troopTablesOpen(alder, options, true)], ["", "alderTroops", "alderScouts"], "a Judge may take any table, or none");
    assert.deepStrictEqual([...troopTablesOpen(alder, options, false)], ["alderTroops", "alderScouts"], "a Player takes one of the class's own links");
    assert.deepStrictEqual([...troopTablesOpen({ ...alder, troopTables: ["gone", "alderScouts"] }, options, false)], ["alderScouts"], "a link the import did not read is not offered to a Player");
    assert.deepStrictEqual([...troopTablesOpen(cedar, options, false)], [""], "a Player's class with no link rolls no type");
    assert.deepStrictEqual([...troopTablesOpen(birch, options, true)], [""], "no troops, no type, on any seat");
    assert.strictEqual(troopTablesCite(), "TEST 1", "the troop tables' page is the one recorded");

    globalThis.acksExtras = { lib: lib({ followers: { ...FOUR, ...arrival, ...platoon } }) };
    assert.strictEqual(platoonSize(), 20, "the reader answers the imported size");
    assert.strictEqual(platoonSizeCite(), "TEST 1", "and the page it was read from");
    globalThis.acksExtras = { lib: lib({ followers: { ...FOUR, ...arrival, ...platoon } }, null) };
    assert.strictEqual(platoonSizeCite(), null, "a Judge's override has no page to name");
    globalThis.acksExtras = { lib: lib({ followers: { ...FOUR, ...arrival, ...platoon } }) };
    assert.deepStrictEqual([0, 1, 20, 21, 61].map(platoonCount), [0, 1, 1, 2, 4], "a count rounds up and zero troops make no platoon");
    assert.strictEqual(platoonCount(Number.NaN), 0, "an unreadable count makes no platoon");
    globalThis.acksExtras = { lib: lib({ followers: { ...FOUR, ...arrival } }) };
    assert.strictEqual(platoonCount(45), null, "no size, no count of platoons");
    assert.strictEqual(followerTablesImported(), true, "every table present");
    assert.deepStrictEqual([0, 1, 12].map(knownLevel), [0, 1, 12], "a whole number of zero or more is a level");
    assert.deepStrictEqual([undefined, null, "3", -1, 1.5, Number.NaN].map(knownLevel), [null, null, null, null, null, null], "anything else is unknown, never a stand-in");
  } finally {
    globalThis.acksExtras = savedAcks;
    for (const [k, v] of Object.entries(savedGlobals)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
}

console.log(`test-henchmen: OK (${macros.length} macros, bulk offers, network step, power values, henchman limit, network posting, classes never offered, arrival split, hiring offer, hosted pages, spend receipt, refused signing bonus, followers arrival level, platoon size)`);
