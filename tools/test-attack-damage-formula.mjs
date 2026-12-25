/**
 * A weapon damage that is not dice (scripts/lib/patches/attack-throw.mjs,
 * the `getDamageFormula` wrapper).
 *
 * Stand-in libWrapper, Roll and notices: what this pins is that a formula
 * that does not parse is answered as none, so the system's builder makes no
 * damage roll, and that the Judge is told once per weapon and text. That a hit
 * then posts its card without damage is the live recipe's to prove.
 * The same stand-ins pin the seam's wait for a
 * contributor's `ready()` before an attack is built.
 */
import assert from "node:assert/strict";

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log(`ok   ${name}`); };

const registered = {};
const warnings = [];
const noop = function () {};
globalThis.game = { system: { id: "acks" }, i18n: { format: (k, d = {}) => `${k}|${Object.values(d).join(",")}` } };
const wrapperTypes = {};
globalThis.libWrapper = { register: (_id, path, fn, type) => { registered[path] = fn; wrapperTypes[path] = type; } };
globalThis.CONFIG = {
  Actor: { documentClass: { prototype: { makeAttackThrow: noop } }, dataModels: {} },
  Item: { dataModels: { weapon: { prototype: { getAttackTypes: noop, getDamageModes: noop, getDamageFormula: noop } } } },
};
// Core's `Roll.validate` parses the formula; here, the one text it refuses.
globalThis.Roll = { validate: (f) => f !== "x y" };
globalThis.ui = { notifications: { warn: (m) => warnings.push(m) } };

const { installAttackThrowPatch } = await import("../scripts/lib/patches/attack-throw.mjs");
installAttackThrowPatch();
const damageFormula = registered["CONFIG.Item.dataModels.weapon.prototype.getDamageFormula"];
const weapon = (name, formula) => ({ model: { parent: { name, uuid: `Item.${name}` } }, core: () => formula });
const ask = ({ model, core }, mode = "base") => damageFormula.call(model, core, mode);

ok("a dice formula is answered as it stands", () => {
  assert.equal(ask(weapon("sword", "1d8+@str")), "1d8+@str");
  assert.deepEqual(warnings, []);
});

ok("an empty formula is left empty, with nothing said", () => {
  assert.equal(ask(weapon("fist", "")), "");
  assert.deepEqual(warnings, []);
});

ok("a formula that does not parse is answered as none, and the Judge is told once", () => {
  const club = weapon("club", "x y");
  assert.equal(ask(club), "");
  assert.equal(ask(club), "");
  assert.deepEqual(warnings, ["ACKS-LIB.attack.badDamage|club,x y"]);
});

ok("another weapon with the same text is told about on its own", () => {
  assert.equal(ask(weapon("spear", "x y")), "");
  assert.equal(warnings.length, 2);
});

// A contributor that declares `ready()` holds the attack until it settles, so the
// throw is built once, from what the contributor has loaded.
{
  const { addAttackContributor, attackInFlight } = await import("../scripts/lib/patches/attack-throw.mjs");
  globalThis.Hooks = { callAll: () => {} };
  let release;
  const loading = new Promise((resolve) => (release = resolve));
  addAttackContributor({ ready: () => loading });
  addAttackContributor({ ready: () => Promise.reject(new Error("never loads")) });
  const quiet = console.error;
  console.error = () => {};
  const makeAttackThrow = registered["CONFIG.Actor.documentClass.prototype.makeAttackThrow"];
  const actor = { name: "attacker", system: { attack: { throw: 10 } } };
  const built = [];
  const attack = makeAttackThrow.call(actor, async () => {
    built.push(attackInFlight(actor) !== null);
    return null;
  }, {});
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(built, [], "the throw is not built while a contributor is still loading");
  release();
  await attack;
  console.error = quiet;
  assert.deepEqual(built, [true], "it is built once the contributor is ready, with the attack in flight");
  assert.equal(attackInFlight(actor), null, "and the attack is released afterwards");
  passed++;
  console.log("ok   an attack waits for a contributor that is still loading, and a failed wait does not hold it");
}

{
  const path = "CONFIG.Actor.documentClass.prototype.makeAttackThrow";
  const makeAttackThrow = registered[path];
  assert.equal(wrapperTypes[path], "MIXED", "a wrapper that may skip the system's roll is registered MIXED");
  assert.deepEqual(
    Object.entries(wrapperTypes).filter(([p, t]) => p !== path && t !== "WRAPPER"),
    [],
    "every other attack wrapper stays a WRAPPER",
  );
  for (const [label, value] of [["a blank", null], ["an absent", undefined], ["a non-number", "12"], ["a NaN", NaN]]) {
    warnings.length = 0;
    let rolled = false;
    const refused = await makeAttackThrow.call({ name: "Blank", system: { attack: { throw: value } } }, async () => { rolled = true; return {}; }, { attackType: "melee" });
    assert.equal(refused, null, `${label} throw: nothing is rolled, the answer is the dismissed dialog's null`);
    assert.equal(rolled, false, `${label} throw: core's roll is never reached`);
    assert.deepEqual(warnings, ["ACKS-LIB.attack.noThrow|Blank"], `${label} throw: the Judge is told once`);
  }
  warnings.length = 0;
  let rolled = false;
  const quiet = console.error;
  console.error = () => {}; // the earlier contributor whose wait rejects is still registered
  const outcome = await makeAttackThrow.call({ name: "Zero", system: { attack: { throw: 0 } } }, async () => { rolled = true; return { hit: true }; }, {});
  console.error = quiet;
  assert.deepEqual([rolled, outcome, warnings], [true, { hit: true }, []], "a throw of zero is a figure, and core's roll runs");
  passed++;
  console.log("ok   an attack with no attack throw is refused at the seam, and a figure rolls");
}

// A contributor's `prepare` runs once per attack before the throw is built,
// and one that declines cancels the attack: core's roll is never reached.
{
  const { addAttackContributor } = await import("../scripts/lib/patches/attack-throw.mjs");
  const makeAttackThrow = registered["CONFIG.Actor.documentClass.prototype.makeAttackThrow"];
  let answer = true;
  const asked = [];
  addAttackContributor({ prepare: async (ctx) => { asked.push(ctx.weapon?.name ?? null); return answer; } });
  addAttackContributor({ prepare: async () => { throw new Error("broken"); } });
  // One whose switch is off is never asked, so it neither shows in `asked` nor cancels the attack.
  const { registerAutomations } = await import("../scripts/lib/automations.mjs");
  Object.assign(globalThis.game, { settings: { register: noop, get: () => false } });
  registerAutomations();
  addAttackContributor({ prepare: () => Promise.resolve(asked.push("switched off") === 0) }, "automateCharges");
  const quiet = console.error;
  console.error = () => {};
  const actor = { name: "attacker", system: { attack: { throw: 10 } } };
  const sword = { name: "sword", type: "weapon" };
  let rolled = 0;
  const go = await makeAttackThrow.call(actor, async () => { rolled++; return { hit: true }; }, { item: sword });
  answer = false;
  const stop = await makeAttackThrow.call(actor, async () => { rolled++; return { hit: true }; }, { item: sword });
  console.error = quiet;
  assert.deepEqual(go, { hit: true }, "a prepare that resolves true lets the attack roll, and one that throws does not hold it");
  assert.equal(stop, null, "a prepare that resolves false answers the dismissed dialog's null");
  assert.equal(rolled, 1, "the declined attack never reaches core's roll");
  assert.deepEqual(asked, ["sword", "sword"], "prepare is asked once per attack, with the weapon in the context");
  passed++;
  console.log("ok   a contributor's prepare runs before the throw, and declining it cancels the attack");
}

console.log(`\n${passed} passed`);
