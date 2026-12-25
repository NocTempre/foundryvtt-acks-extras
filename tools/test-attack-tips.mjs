/**
 * The parts of a wielded weapon's front attack, as the Inventory tab's weapon row
 * words them (scripts/character-sheet/attack-tip-text.mjs, attack-tips.mjs) and
 * as the attack seam reads them with no throw made (`previewAttack`,
 * scripts/lib/patches/attack-throw.mjs; `rollGateHeldBack`,
 * scripts/lib/roll-gates.mjs).
 *
 * Stand-in libWrapper, Hooks and notices drive the real wrappers the way core's
 * builder asks them. The strings are the shipped ones, read from lang/en.json.
 * Every figure, name and page below is invented.
 * Run: node tools/test-attack-tips.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { passed, testAsync as ok } from "./suite.mjs";

const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
const fill = (text, data = {}) => String(text).replaceAll(/\{(\w+)\}/g, (mark, name) => (name in data ? String(data[name]) : mark));

const registered = {};
const noop = function () {};
const noticed = [];
let hooked = 0;
globalThis.game = {
  system: { id: "acks" },
  user: { targets: new Set() },
  i18n: { has: (k) => k in lang, localize: (k) => lang[k] ?? k, format: (k, d) => fill(lang[k] ?? k, d) },
};
globalThis.libWrapper = { register: (_id, path, fn) => { registered[path] = fn; } };
globalThis.CONFIG = {
  Actor: { documentClass: { prototype: { makeAttackThrow: noop } }, dataModels: { character: { prototype: { getAttackThrowModifiers: noop, getDamageModifiers: noop } } } },
  Item: { dataModels: { weapon: { prototype: { getAttackTypes: noop, getDamageModes: noop, getDamageFormula: noop } } } },
};
globalThis.Roll = { validate: () => true };
globalThis.Hooks = { callAll: () => { hooked++; }, on: noop };
globalThis.ui = { notifications: { warn: (m) => noticed.push(m), info: (m) => noticed.push(m) } };
globalThis.acksExtras = {};

const { installAttackThrowPatch, addAttackContributor, attackInFlight, previewAttack } = await import("../scripts/lib/patches/attack-throw.mjs");
const { installRollGates, rollGateHeldBack } = await import("../scripts/lib/roll-gates.mjs");
const { signedFigure, partText, attackTipText, damagePartsText, splitRow, partsOrLine } = await import("../scripts/character-sheet/attack-tip-text.mjs");
installAttackThrowPatch();
installRollGates();

const makeAttackThrow = registered["CONFIG.Actor.documentClass.prototype.makeAttackThrow"];
const throwMods = registered["CONFIG.Actor.dataModels.character.prototype.getAttackThrowModifiers"];
const damageMods = registered["CONFIG.Actor.dataModels.character.prototype.getDamageModifiers"];

/* ---------------------------------------------------------------------- */
/*  The words                                                              */
/* ---------------------------------------------------------------------- */

await ok("a part is its source's name and a signed figure, whatever form the figure comes in", () => {
  assert.equal(signedFigure(2), "+2");
  assert.equal(signedFigure(-1), "-1");
  assert.equal(signedFigure("+1d4"), "+1d4");
  assert.equal(signedFigure("-2"), "-2");
  assert.equal(signedFigure("1d4"), "+1d4");
  assert.equal(partText({ label: "Alpha", value: 2 }), "Alpha +2");
});

await ok("the attack tooltip says Attack, then each part joined, then nothing else with no part held back", () => {
  assert.equal(attackTipText([{ label: "Alpha", value: "+1" }, { label: "Beta", value: "-2" }]), "Attack · Alpha +1 · Beta -2");
  assert.equal(attackTipText([]), "Attack · no modifiers");
});

await ok("the parts that apply only in some case follow apart, named with their case, and the figure never counts them", () => {
  const text = attackTipText([{ label: "Alpha", value: "+1" }], [{ label: "Gamma · against a target that is webbed", value: 2 }]);
  assert.equal(text, "Attack · Alpha +1. Not counted, in some cases only: Gamma · against a target that is webbed +2.");
  assert.equal(attackTipText([], [{ label: "Gamma", value: 1 }]), "Attack · no modifiers. Not counted, in some cases only: Gamma +1.");
});

await ok("the attack tooltip closes on the page reference it is handed", () => {
  assert.equal(attackTipText([{ label: "Alpha", value: "+1" }], [], "(Ref 1)"), "Attack · Alpha +1 (Ref 1)");
  assert.equal(attackTipText([], [{ label: "Gamma", value: 1 }], "(Ref 1)"), "Attack · no modifiers. Not counted, in some cases only: Gamma +1. (Ref 1)");
});

await ok("a loadout line gives way to its ledger's parts only when they add up to it", () => {
  const line = { label: "the loadout", value: 3 };
  const parts = [{ label: "Alpha", value: 1 }, { label: "Beta", value: 2 }];
  assert.deepEqual(partsOrLine(line, parts), parts);
  assert.deepEqual(partsOrLine(line, [{ label: "Alpha", value: 1 }]), [line], "parts that fall short leave the line");
  assert.deepEqual(partsOrLine(line, null), [line], "a change with no ledger entry leaves the line");
  assert.deepEqual(partsOrLine(line, []), [line]);
});

await ok("the damage line adds its parts after the die's own sentence, and nothing when there are none", () => {
  assert.equal(damagePartsText([]), "");
  assert.equal(damagePartsText([{ label: "Alpha", value: "+1" }, { label: "Beta", value: "+1d4" }]), "Damage modifiers: Alpha +1 · Beta +1d4.");
  assert.equal(damagePartsText([], [{ label: "Gamma", value: 1 }]), "Not counted, in some cases only: Gamma +1.");
  assert.equal(
    damagePartsText([{ label: "Alpha", value: "+1" }], [{ label: "Gamma", value: -1 }]),
    "Damage modifiers: Alpha +1. Not counted, in some cases only: Gamma -1.",
  );
});

await ok("a system row an effect writes is replaced by the effects, and what they do not make stays on the row", () => {
  const row = { label: "Bonus", value: "+3" };
  assert.deepEqual(splitRow(row, [{ label: "Effect one", value: 2 }]), [{ label: "Bonus", value: "+1" }, { label: "Effect one", value: "+2" }]);
  assert.deepEqual(splitRow(row, [{ label: "Effect one", value: 2 }, { label: "Effect two", value: 1 }]), [
    { label: "Effect one", value: "+2" },
    { label: "Effect two", value: "+1" },
  ]);
  assert.deepEqual(splitRow({ label: "Bonus", value: "+1" }, [{ label: "Effect one", value: 3 }]), [{ label: "Bonus", value: "-2" }, { label: "Effect one", value: "+3" }]);
});

await ok("a row with no effect lines, or no plain number, is kept as the seam gave it", () => {
  const row = { label: "Bonus", value: "+3" };
  assert.deepEqual(splitRow(row, []), [row]);
  assert.deepEqual(splitRow({ label: "Dice", value: "+1d4" }, [{ label: "Effect one", value: 1 }]), [{ label: "Dice", value: "+1d4" }]);
});

/* ---------------------------------------------------------------------- */
/*  The seam read with no throw                                            */
/* ---------------------------------------------------------------------- */

const gated = { kind: "targetCondition", condition: "webbed" };
const specs = [{ type: "modifier", target: "attackThrow", value: 1, gate: gated }, { type: "modifier", target: "damage", value: 2, gate: gated }];
const makeActor = (rows = {}) => {
  const actor = {
    type: "character",
    name: "Reader",
    uuid: "Actor.reader",
    items: [{ id: "i1", name: "Twice", type: "ability", flags: { "acks-extras": { cookbook: { cite: "XX p. 1" }, extras: { effects: specs } } } }],
    system: { attack: { throw: 10 }, details: { level: 1 }, parent: null },
    getRollData: () => ({}),
  };
  actor.system.parent = actor;
  actor.system.getAttackThrowModifiers = (type) => throwMods.call(actor.system, () => rows.attack ?? [{ label: "Score", value: 1 }, { label: "Zero", value: 0 }], type);
  actor.system.getDamageModifiers = (type) => damageMods.call(actor.system, () => rows.damage ?? [{ label: "Score", value: 1 }], type);
  return actor;
};
const makeWeapon = (actor) => {
  const item = { id: "w1", name: "Blade", type: "weapon", uuid: "Item.w1", parent: actor };
  item.system = {
    parent: item,
    getAttackThrowModifiers: () => [{ label: "Weapon", value: 2 }],
    getDamageModifiers: () => [{ label: "Weapon", value: "1d4" }],
  };
  return item;
};

const seen = [];
const counts = { ready: 0, prepare: 0, formula: 0 };
addAttackContributor({
  ready: async () => { counts.ready++; },
  prepare: async () => { counts.prepare++; return true; },
  attack: (ctx, type, rows) => { seen.push({ question: "attack", type, ctx }); return [...rows, { label: "Contributor", value: 1 }]; },
  damage: (ctx, type, rows) => { seen.push({ question: "damage", type, ctx }); return [...rows, { label: "Contributor", value: -1 }]; },
  damageFormula: (_item, _mode, formula) => { counts.formula++; return formula; },
});

await ok("the parts read are the rows core's builder asks: the attacker's, then the weapon's, signed and with zeros dropped", () => {
  const actor = makeActor();
  const read = previewAttack(actor, makeWeapon(actor), { attackType: "melee", damageMode: "base" });
  assert.deepEqual(read.attack, [
    { label: "Score", value: "+1" },
    { label: "Contributor", value: "+1" },
    { label: "Weapon", value: "+2" },
  ]);
  assert.deepEqual(read.damage, [
    { label: "Score", value: "+1" },
    { label: "Contributor", value: "-1" },
    { label: "Weapon", value: "+1d4" },
  ]);
});

await ok("a contributor answers in a context with no target, though the user has one aimed", () => {
  const actor = makeActor();
  const weapon = makeWeapon(actor);
  globalThis.game.user.targets = new Set([{ document: { name: "Foe", actor: { statuses: new Set(["webbed"]) } } }]);
  seen.length = 0;
  previewAttack(actor, weapon, { attackType: "missile" });
  globalThis.game.user.targets = new Set();
  assert.ok(seen.length >= 2);
  for (const { ctx, type } of seen) {
    assert.equal(type, "missile");
    assert.equal(ctx.target, null);
    assert.equal(ctx.targetActor, null);
    assert.equal(ctx.targetName, null);
    assert.equal(ctx.item, weapon);
    assert.equal(ctx.weapon, weapon);
    assert.equal(ctx.actor, actor);
  }
});

await ok("the read is quiet: notices told already, no wait, no prompt, no dice formula asked, no hook fired, nothing left in flight", () => {
  const actor = makeActor();
  noticed.length = 0;
  Object.assign(counts, { ready: 0, prepare: 0, formula: 0 });
  hooked = 0;
  seen.length = 0;
  const read = previewAttack(actor, makeWeapon(actor), { attackType: "melee" });
  assert.equal(read.ctx.conditionsTold, true);
  assert.equal(read.ctx.rollModsTold.has("any notice"), true);
  assert.deepEqual(counts, { ready: 0, prepare: 0, formula: 0 });
  assert.equal(hooked, 0);
  assert.deepEqual(noticed, []);
  assert.equal(attackInFlight(actor), null);
});

await ok("an attack already in flight is held again once the read is done", async () => {
  const actor = makeActor();
  const weapon = makeWeapon(actor);
  let during = null;
  let after = null;
  await makeAttackThrow.call(
    actor,
    async () => {
      during = attackInFlight(actor);
      previewAttack(actor, weapon, { attackType: "melee" });
      after = attackInFlight(actor);
      return { hit: true };
    },
    { item: weapon, attackType: "melee" },
  );
  assert.ok(during);
  assert.equal(after, during, "the outer attack's context is back");
  assert.equal(attackInFlight(actor), null);
});

await ok("a read that cannot be put answers null: no weapon, no kind, no model, and a model that throws leaves nothing in flight", () => {
  const actor = makeActor();
  assert.equal(previewAttack(actor, { type: "armor" }, { attackType: "melee" }), null);
  assert.equal(previewAttack(actor, makeWeapon(actor), {}), null);
  assert.equal(previewAttack({ system: {} }, makeWeapon(actor), { attackType: "melee" }), null);
  assert.equal(previewAttack(null, makeWeapon(actor), { attackType: "melee" }), null);
  const failing = makeActor();
  failing.system.getDamageModifiers = () => { throw new Error("broken model"); };
  const log = console.error;
  console.error = noop;
  try {
    assert.equal(previewAttack(failing, makeWeapon(failing), { attackType: "melee" }), null);
  } finally {
    console.error = log;
  }
  assert.equal(attackInFlight(failing), null);
});

await ok("a roll-gated part the gate does not hold is told apart with its source and its case, and is not among the rows the throw carries", () => {
  const actor = makeActor();
  const read = previewAttack(actor, makeWeapon(actor), { attackType: "melee" });
  assert.equal(read.attack.some((r) => r.label.startsWith("Twice")), false);
  assert.equal(read.damage.some((r) => r.label.startsWith("Twice")), false);
  const held = rollGateHeldBack(read.ctx, "melee");
  assert.equal(held.attack.length, 1);
  assert.match(held.attack[0].label, /^Twice · .*webbed.* \(XX p\. 1\)$/);
  assert.equal(held.attack[0].value, 1);
  assert.equal(held.damage.length, 1);
  assert.equal(held.damage[0].value, 2);
});

await ok("a gate that holds is the roll's own row and is not told as held back", () => {
  const actor = makeActor();
  const target = { name: "Foe", actor: { statuses: new Set(["webbed"]) } };
  const ctx = { actor, token: null, target, targetActor: target.actor, item: makeWeapon(actor) };
  const held = rollGateHeldBack(ctx, "melee");
  assert.deepEqual(held, { attack: [], damage: [] });
});

/* ---------------------------------------------------------------------- */
/*  The tooltips a weapon row wears                                        */
/* ---------------------------------------------------------------------- */

const { actorOf, effectOf, coreConditions } = await import("./core-conditions-fixture.mjs");
globalThis.CONFIG.ACKS = { conditions: coreConditions() };
const { weaponTips } = await import("../scripts/character-sheet/attack-tips.mjs");

/** A character whose attack and damage bonuses are held by effects, as a prepared one holds them: the stored figure plus every enabled effect's. */
const boosted = (effects, { stored = 0 } = {}) => {
  const sum = (key) => effects.flatMap((e) => e.changes).filter((c) => c.key === key).reduce((n, c) => n + Number(c.value), 0);
  const actor = actorOf("character", effects, {
    extra: {
      system: {
        attack: { throw: 10, mod: { melee: stored + sum("system.attack.mod.melee"), missile: 0 } },
        damage: { mod: { melee: stored + sum("system.damage.mod.melee"), missile: 0 } },
        details: { level: 1 },
        parent: null,
      },
      _source: { system: { attack: { mod: { melee: stored, missile: 0 } }, damage: { mod: { melee: stored, missile: 0 } } } },
      items: makeActor().items,
      getRollData: () => ({}),
    },
  });
  actor.system.parent = actor;
  const mod = (root, hand) => actor.system[root].mod[hand];
  actor.system.getAttackThrowModifiers = (type) =>
    throwMods.call(actor.system, () => [{ label: "Score", value: 1 }, { label: "Melee Bonus", value: mod("attack", "melee") }], type);
  actor.system.getDamageModifiers = (type) =>
    damageMods.call(actor.system, () => [{ label: "Score", value: 1 }, { label: "Melee Damage Bonus", value: mod("damage", "melee") }], type);
  return actor;
};
const boon = (name, key, value) => effectOf("boon", { statuses: [], name, changes: [{ key, type: "add", value }] });
// The system's bonus rows read these labels from core's own strings, which this stand-in language holds as given.
lang["ACKS.MeleeBonus"] = "Melee Bonus";
lang["ACKS.MeleeDamageBonus"] = "Melee Damage Bonus";

await ok("an effect that adds to attacks and damage is named in the weapon's tooltips, beside the score, the weapon and the contributor", () => {
  const actor = boosted([boon("Test Boon", "system.attack.mod.melee", 2), boon("Test Edge", "system.damage.mod.melee", 1)], { stored: 1 });
  const tips = weaponTips(actor, makeWeapon(actor), { attackType: "melee", damageMode: "base" });
  assert.equal(tips.attack, "Attack · Score +1 · Melee Bonus +1 · Test Boon +2 · Contributor +1 · Weapon +2. Not counted, in some cases only: Twice · against a target that is webbed (XX p. 1) +1. (RR ch. 6, Conducting an Attack)");
  assert.equal(tips.damage, "Damage modifiers: Score +1 · Melee Damage Bonus +1 · Test Edge +1 · Contributor -1 · Weapon +1d4. Not counted, in some cases only: Twice · against a target that is webbed (XX p. 1) +2.");
});

/** The module's loadout effect, its ledger naming each change's part as the loadout writes it. */
const loadoutOf = (changes, parts) => {
  const flags = { "acks-extras": { loadout: true, loadoutParts: parts } };
  return effectOf("loadout", { statuses: [], name: "Loadout", changes, flags, getFlag: (scope, key) => flags[scope]?.[key] });
};

await ok("the loadout effect's line is named part by part from its ledger, and stays whole when the ledger falls short", () => {
  const named = boosted([loadoutOf([{ key: "system.attack.mod.melee", type: "add", value: 1 }, { key: "system.attack.mod.melee", type: "add", value: 2 }], [{ label: "Alpha Training" }, { label: "Beta Grip" }])]);
  assert.match(weaponTips(named, makeWeapon(named), { attackType: "melee", damageMode: "base" }).attack, /^Attack · Score \+1 · Alpha Training \+1 · Beta Grip \+2 · /);
  const short = boosted([loadoutOf([{ key: "system.attack.mod.melee", type: "add", value: 1 }, { key: "system.attack.mod.melee", type: "add", value: 2 }], [{ label: "Alpha Training" }])]);
  const tip = weaponTips(short, makeWeapon(short), { attackType: "melee", damageMode: "base" }).attack;
  assert.doesNotMatch(tip, /Alpha Training/, "a change with no ledger entry leaves the effect's own line");
  assert.match(tip, /\+3/);
});

await ok("with no effect on a field the system's own row stands, and a read that fails leaves the row its plain tooltips", () => {
  const actor = boosted([], { stored: 2 });
  const tips = weaponTips(actor, makeWeapon(actor), { attackType: "melee" });
  assert.match(tips.attack, /^Attack · Score \+1 · Melee Bonus \+2 · /);
  const log = console.error;
  console.error = noop;
  try {
    assert.equal(weaponTips(actor, null, { attackType: "melee" }), null);
  } finally {
    console.error = log;
  }
});

await ok("a sheet drawn before the conditions table has loaded reads its attack parts and logs nothing", async () => {
  const { setReadMode, setTableSource } = await import("../scripts/lib/tables.mjs");
  const { CONDITIONS_DOC, CONDITIONS_TABLE } = await import("../scripts/lib/conditions.mjs");
  const { installCharge } = await import("../scripts/equipment/charge.mjs");
  setReadMode(CONDITIONS_DOC, "refuse");
  setTableSource({ present: (docId, tableId) => docId === CONDITIONS_DOC && tableId === CONDITIONS_TABLE, decoded: () => false, ensure: () => new Promise(noop) });
  installCharge();
  const log = console.error;
  const said = [];
  console.error = (...line) => said.push(line);
  try {
    const actor = boosted([], { stored: 2 });
    assert.match(weaponTips(actor, makeWeapon(actor), { attackType: "melee" }).attack, /Melee Bonus/u);
  } finally {
    console.error = log;
    setTableSource(null);
  }
  assert.deepEqual(said, []);
});

await ok("a part read reads no table a contributor's rule does not touch, and passes on the one it does, so the sheet waits for it", async () => {
  const { setReadMode, setTableSource, isNotInHand } = await import("../scripts/lib/tables.mjs");
  const { installBrawl } = await import("../scripts/equipment/brawl.mjs");
  const { installLongWeapon } = await import("../scripts/equipment/long-weapon.mjs");
  const { installMeleeShot } = await import("../scripts/equipment/melee-shot.mjs");
  setReadMode("equipment", "refuse");
  // Every table of the document is pending: a read of any is refused.
  setTableSource({ present: (docId) => docId === "equipment", decoded: () => false, ensure: () => new Promise(noop) });
  for (const install of [installBrawl, installLongWeapon, installMeleeShot]) install();
  const log = console.error;
  const said = [];
  console.error = (...line) => said.push(line);
  try {
    const actor = boosted([], { stored: 2 });
    const whole = makeWeapon(actor);
    for (const attackType of ["melee", "missile"]) assert.ok(previewAttack(actor, whole, { attackType }));
    const broken = Object.assign(makeWeapon(actor), { flags: { "acks-extras": { brokenShaft: true } } });
    assert.throws(() => previewAttack(actor, broken, { attackType: "melee" }), isNotInHand);
    assert.throws(() => weaponTips(actor, broken, { attackType: "melee" }), isNotInHand);
    assert.equal(attackInFlight(actor), null, "a refused read leaves nothing in flight");
  } finally {
    console.error = log;
    setTableSource(null);
  }
  assert.deepEqual(said, []);
});

console.log(`\n${passed} passed`);
