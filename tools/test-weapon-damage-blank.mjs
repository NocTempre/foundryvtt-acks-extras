/**
 * A weapon with no damage formula stays blank (scripts/equipment/damage-blank.mjs,
 * the property layers).
 *
 * What this pins: no layer writes the damage formula, so none invents a die over
 * a blank one; a blank weapon is told apart from one that has a formula; and an
 * answer is kept only when the roller's own check accepts it. The prompt itself
 * and the save through Foundry are the live recipe's.
 */
import assert from "node:assert/strict";
import { LooseItem, dieDialog } from "./foundry-mock.mjs";
import { passed, tally, test as ok } from "./suite.mjs";

const { needsDamageFormula, damageAnswer, DAMAGE_FIELD } = await import("../scripts/equipment/damage-blank.mjs");
const { recomputeItemFields } = await import("../scripts/equipment/properties.mjs");

/** A weapon stand-in: `flags` are read through `getFlag` as Foundry's are. */
const weapon = (formula, flags = {}) => ({
  type: "weapon",
  system: { damage: { base: { formula } }, bonus: { attack: 0 }, weight6: 6 },
  getFlag: (_m, k) => flags[k],
});

ok("a blank or absent formula needs one; a stated one does not", () => {
  assert.equal(needsDamageFormula(weapon("")), true);
  assert.equal(needsDamageFormula(weapon("  ")), true);
  assert.equal(needsDamageFormula({ type: "weapon", system: {} }), true);
  assert.equal(needsDamageFormula(weapon("1d8")), false);
  assert.equal(needsDamageFormula({ type: "armor", system: {} }), false);
  assert.equal(needsDamageFormula(null), false);
});

ok("an answer is kept only when the roller accepts it", () => {
  const validate = (f) => /^\d*d\d+([+-]\d+)?$/.test(f.replaceAll(/\s/g, ""));
  assert.equal(damageAnswer(" 1d8+1 ", validate), "1d8+1");
  assert.equal(damageAnswer("", validate), null);
  assert.equal(damageAnswer("sword", validate), null);
  assert.equal(damageAnswer("1d8", () => { throw new Error("parse"); }), null);
});

{
  // A layer's damage goes to the system's bonus, over a blank formula or a stated one alike.
  const plan = async (formula) => {
    const writes = [];
    const w = { ...weapon(formula, { scavenged: { attack: 0, damage: -1 }, named: { ladder: ["damage", "damage"], unlocked: 2 } }), update: async (u) => { writes.push(u); } };
    await recomputeItemFields(w);
    return writes[0];
  };
  for (const formula of ["", "1d6"]) {
    const update = await plan(formula);
    assert.equal(DAMAGE_FIELD in update, false, "no layer writes the formula");
    assert.equal(update["system.bonus.damage"], 1, "the scavenged penalty and the two named rungs sum into the bonus");
  }
  tally("a layer's damage over a blank or a stated formula goes to the damage bonus and writes no die");
}
// A damage written as a book lists it: the die of each hand on a weapon, an attack for each on a creature.
{
  const { dividesByDice, listedDamage } = await import("../scripts/lib/dice-parts.mjs");
  const { listedAttacks, settleListedDamage } = await import("../scripts/equipment/listed-damage.mjs");
  ok("a list of damages is told from a division by a number", () => {
    assert.deepEqual(listedDamage("1d5 / 1D9+1"), ["1d5", "1D9+1"]);
    assert.deepEqual(listedDamage("1/1/1d2"), ["1", "1", "1d2"]);
    for (const text of ["1d6", "1d6/2", "", null, "2d6 fire/1d4", "1d6//1d8"]) assert.equal(listedDamage(text), null);
    for (const text of ["1d5/1d9", "2/(1d4)", "(1d6)/(1+1d4)", "1d6/d8"]) assert.equal(dividesByDice(text), true, text);
    for (const text of ["1d6/2", "2d6[a/1d4]", "1d6+1d8", ""]) assert.equal(dividesByDice(text), false, text);
  });
  ok("each damage takes the name the list gives it, else the one name numbered", () => {
    const names = (/** @type {string} */ name, /** @type {string[]} */ damages) => listedAttacks(name, damages).map((one) => one.name);
    assert.deepEqual(names("2 claws/bite", ["1", "2", "3"]), ["Claws", "Claws 2", "Bite"]);
    assert.deepEqual(listedAttacks("2 claws/bite", ["1", "2"]).map((one) => `${one.name} ${one.damage}`), ["Claws 1", "Claws 2 1", "Bite 2"], "each kind has its damage, as often as it counts");
    assert.deepEqual(names("Reed arm", ["1", "2"]), ["Reed arm", "Reed arm 2"]);
  });
  const world = (/** @type {string} */ type, /** @type {Record<string, unknown>} */ over = {}) => {
    const made = /** @type {{name: string, damage: string}[]} */ ([]);
    const parent = { type, documentName: "Actor", createEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {{name: string, system: {damage: {base: {formula: string}}}}[]} */ data) => Promise.resolve(made.push(...data.map((one) => ({ name: one.name, damage: one.system.damage.base.formula })))) };
    const item = {
      id: "a", uuid: `${type}.a`, type: "weapon", name: "Reed arm", isOwner: true, parent, flags: {},
      system: { cost: 0, damage: { base: { formula: "1d3/1d3/1d9" }, alternate: { formula: "" } } }, ...over,
      collection: { get: () => item },
      toObject: () => ({ _id: "a", name: item.name, flags: item.flags, system: structuredClone(item.system) }),
      update: (/** @type {Record<string, unknown>} */ patch) => {
        for (const hand of ["base", "alternate"]) if (`system.damage.${hand}.formula` in patch) item.system.damage[hand].formula = patch[`system.damage.${hand}.formula`];
        if (patch["system"]) Object.assign(item, { name: patch["name"], system: patch["system"] });
        return Promise.resolve(item);
      },
    };
    return { item, made };
  };
  const told = /** @type {string[]} */ ([]);
  const held = { game: globalThis.game, ui: globalThis.ui };
  Object.assign(globalThis, { game: { i18n: { format: (/** @type {string} */ id) => id, localize: (/** @type {string} */ id) => id } }, ui: { notifications: { info: (/** @type {string} */ text) => told.push(text) } } });
  const creature = world("monster");
  await Promise.all([settleListedDamage(/** @type {never} */ (creature.item)), settleListedDamage(/** @type {never} */ (creature.item))]);
  assert.equal(creature.item.system.damage.base.formula, "1d3", "the attack keeps the first damage");
  assert.deepEqual(creature.made, [{ name: "Reed arm 2", damage: "1d3" }, { name: "Reed arm 3", damage: "1d9" }], "the others are made once, pressed twice");
  assert.equal(told.length, 1, "the split is told once");
  const arm = world("character", { system: { cost: 5, damage: { base: { formula: "1d5/1d9" }, alternate: { formula: "" } } } });
  await settleListedDamage(/** @type {never} */ (arm.item));
  assert.deepEqual([arm.item.system.damage.base.formula, arm.item.system.damage.alternate.formula, arm.made.length], ["1d5", "1d9", 0]);
  const boxes = (/** @type {string} */ name, /** @type {string} */ base, /** @type {string} */ both, over = {}) => world("monster", { name, system: { cost: 0, damage: { base: { formula: base }, alternate: { formula: both } } }, ...over });
  const inBoth = boxes("Reed arm", "1d3", "1d5/1d9");
  await settleListedDamage(/** @type {never} */ (inBoth.item));
  assert.deepEqual([inBoth.item.system.damage.base.formula, inBoth.made.length], ["1d3", 0], "a list in the box for both hands makes no attack and takes nothing away");
  const marked = boxes("Spikes", "1d5/1d9", "", { flags: { "acks-extras": { naturalWeapon: "spine" } } });
  await settleListedDamage(/** @type {never} */ (marked.item));
  assert.deepEqual([marked.item.system.damage.base.formula, marked.made.length], ["1d5", 1], "a natural attack is never two grips");
  await assert.doesNotReject(settleListedDamage(null), "an attack that names no weapon settles nothing");
  Object.assign(globalThis, held);
  const theirs = world("monster", { isOwner: false });
  await settleListedDamage(/** @type {never} */ (theirs.item));
  assert.equal(theirs.item.system.damage.base.formula, "1d3/1d3/1d9", "another's creature is left as it stands");
  tally("a listed damage on a creature becomes an attack each, on a weapon the die of each hand");
}
// A creature's strike made with whatever it wields becomes the weapon picked, its fellows' with it.
{
  const { armedPatch, fellowStrikes, isOrdinaryWeapon, isWieldedStrike } = await import("../scripts/equipment/wielded-prompt.mjs");
  const strikeOf = (name = "Arms", formula = "By weapon", isOwner = true) => {
    const system = { damage: { base: { formula } }, bonus: { attack: 1, damage: 2 }, counter: { value: 1, max: 2 }, equipped: true };
    return { name, type: "weapon", isOwner, system, toObject: () => ({ name, system: structuredClone(system) }) };
  };
  ok("a strike by whatever is wielded is told from a die and from a blank", () => {
    assert.deepEqual(["By weapon", "by weapon", "By weapon ×2", "weapon × 2", "1d6", "1d6*2", ""].map((formula) => isWieldedStrike(strikeOf("Arms", formula))), [true, true, true, true, false, false, false]);
    assert.equal(isWieldedStrike(null), false);
  });
  ok("the picked weapon's fields go on the strike, which keeps its uses, hand and adjustments", () => {
    const picked = { _id: "x", folder: "f", name: "Reed pike", img: "p.webp", type: "weapon", system: { damage: { base: { formula: "1d4", types: ["piercing"] }, alternate: { formula: "1d6" } }, bonus: { attack: 0, damage: 0 }, counter: { value: 0, max: 0 }, equipped: false, cost: 3 }, flags: { "acks-extras": { cookbook: { id: "def.weapon.x" }, gear: { per: 1 } } } };
    const patch = armedPatch(picked, strikeOf().toObject(), "1d4+1");
    assert.deepEqual([patch.name, patch.img, "_id" in patch], ["Reed pike", "p.webp", false]);
    assert.deepEqual(patch.system, { damage: { base: { formula: "1d4+1", types: ["piercing"], extraordinary: false }, alternate: { formula: "1d6" } }, bonus: { attack: 1, damage: 2 }, counter: { value: 1, max: 2 }, equipped: true, cost: 3 });
    assert.deepEqual(patch.flags, { "acks-extras": { gear: { per: 1 }, naturalWeapon: "weapon" } }, "not the library's own row, and marked as an arm in hand");
    assert.deepEqual(armedPatch(null, strikeOf().toObject(), "1d8"), { [DAMAGE_FIELD]: "1d8" }, "with none picked the typed damage alone is written");
    const twice = strikeOf("Arms", "By weapon ×2").toObject();
    twice.system.damage.base.extraordinary = true;
    const { damage } = armedPatch(picked, twice, "2d4").system;
    assert.deepEqual([damage.base.extraordinary, damage.alternate.formula], [true, "2d6"], "a creature's damage stays extraordinary, and both hands' dice are multiplied");
    const plain = { ...picked, system: { ...picked.system, damage: { base: { formula: "1d4" }, alternate: { formula: null } } } };
    assert.equal(armedPatch(plain, twice, "2d4").system.damage.alternate.formula, null, "a weapon for one hand gains no die for two");
  });
  ok("the list holds the imported lists' weapons and the world's own ordinary ones", () => {
    const row = (uuid, own = {}, type = "weapon") => ({ uuid, type, flags: { "acks-extras": own } });
    const rows = [row("Compendium.a.b.Item.1", { cookbook: { id: "def.weapon.reed" } }), row("Item.2"), row("Item.3", { markets: { magic: true } }), row("Compendium.a.b.Item.4", { cookbook: { id: "tt.reed" } }), row("Compendium.a.b.Item.5"), row("Item.6", {}, "armor")];
    assert.deepEqual(rows.filter(isOrdinaryWeapon).map(({ uuid }) => uuid), ["Compendium.a.b.Item.1", "Item.2"]);
  });
  ok("the fellows are the other unlinked bodies of one creature, in its fight or on its map", () => {
    const scene = { id: "s", tokens: [] };
    const body = (id, more = {}, items = [strikeOf()]) => ({ id, actorId: "imp", actorLink: false, parent: scene, actor: { items }, ...more });
    const [first, second, other, linked, armed, foreign] = [body("1"), body("2"), body("3", { actorId: "ox" }), body("4", { actorLink: true }), body("5", {}, [strikeOf("Arms", "1d6")]), body("6", {}, [strikeOf("Arms", "By weapon", false)])];
    const third = body("7");
    scene.tokens.push(first, second, other, linked, armed, foreign, third);
    globalThis.game = { combats: [] };
    assert.equal(fellowStrikes(first, { name: "Arms" }).length, 2, "out of a fight, those on the map that still hold the strike and may be written");
    const combatants = [first, second].map((token) => ({ token, tokenId: token.id, sceneId: "s" }));
    globalThis.game = { combats: [{ started: true, combatants }] };
    assert.deepEqual(fellowStrikes(first, { name: "Arms", flags: { "acks-extras": { attackMode: 1 } } }), [], "another routine's strike of the same name is another strike");
    assert.deepEqual(fellowStrikes(first, { name: "Arms" }), [second.actor.items[0]], "in a fight, those in it");
    assert.deepEqual(fellowStrikes(linked, { name: "Arms" }), [], "a body that is the creature itself has none");
    assert.deepEqual(fellowStrikes(null, { name: "Arms" }), []);
  });
  // The attack rolls the strike as its write left it, and the creature its tokens share is never written.
  {
    const { prepareWieldedStrike } = await import("../scripts/equipment/wielded-prompt.mjs");
    const answers = { formula: { value: "1d8" }, all: { checked: true, value: "1" } };
    const wait = (/** @type {{buttons: {callback: (event: null, button: object) => unknown}[]}} */ { buttons }) => buttons[0]?.callback(null, { form: { elements: { ...answers, namedItem: (/** @type {"formula" | "all"} */ name) => answers[name] } } });
    globalThis.foundry = { utils: { escapeHTML: String }, applications: { api: { DialogV2: { wait: (/** @type {Parameters<typeof wait>[0]} */ config) => Promise.resolve(wait(config)) } } } };
    globalThis.game = { combats: [], i18n: { localize: String, format: String }, user: { isGM: true } };
    globalThis.Roll = { validate: () => true };
    const written = [];
    const stored = (owner) => {
      const strike = strikeOf();
      const items = new Map([["w", strike]]);
      return Object.assign(strike, {
        id: "w", collection: items, clone: () => Object.assign(strikeOf(), { copy: true, updateSource: (patch) => written.push(["copy", patch]) }),
        // The write leaves another document in the strike's place, as a token's first one may.
        update: (/** @type {Record<string, string>} */ patch) => { written.push([owner, patch]); items.set("w", { ...strikeOf("Arms", patch[DAMAGE_FIELD]), id: "w" }); return Promise.resolve(); },
      });
    };
    const scene = { id: "s", tokens: [] };
    const token = (id) => { const strike = stored(id); const one = { id, actorId: "imp", actorLink: false, parent: scene, actor: { name: "Imp", isToken: true, items: strike.collection } }; one.actor.items[Symbol.iterator] = () => [strike][Symbol.iterator](); scene.tokens.push(one); return { one, strike }; };
    const [first, second] = [token("first"), token("second")];
    const ctx = { actor: first.one.actor, token: first.one, weapon: first.strike, item: first.strike, type: "melee" };
    assert.equal(await prepareWieldedStrike(ctx), true);
    assert.deepEqual(written, [["first", { [DAMAGE_FIELD]: "1d8" }], ["second", { [DAMAGE_FIELD]: "1d8" }]]);
    assert.equal(ctx.item.system.damage.base.formula, "1d8", "the attack rolls the document the write left");
    assert.equal(ctx.weapon, ctx.item);
    // Another window armed the fellow while this one was open: what it was given stays.
    written.length = 0;
    scene.tokens.length = 0;
    const [late, met] = [token("late"), token("met")];
    foundry.applications.api.DialogV2.wait = (/** @type {Parameters<typeof wait>[0]} */ config) => {
      met.strike.system.damage.base.formula = "1d6";
      return Promise.resolve(wait(config));
    };
    assert.equal(await prepareWieldedStrike({ actor: late.one.actor, token: late.one, weapon: late.strike, item: late.strike, type: "melee" }), true);
    assert.deepEqual(written.map(([who]) => who), ["late"]);
    scene.tokens.splice(0, 2, first.one, second.one);
    written.length = 0;
    const base = stored("base");
    const own = { actor: { name: "Imp", isToken: false, items: base.collection }, token: first.one, weapon: base, item: base, type: "melee" };
    assert.equal(await prepareWieldedStrike(own), true);
    assert.deepEqual(written.map(([who]) => who), ["copy", "first", "second"], "from the shared creature's sheet the attack takes a copy, and the tokens are armed");
    assert.equal(own.item.copy, true);
    tally("the attack rolls the armed strike, and the creature its tokens share is never written");
  }
}
// A spell carrier is built per cast and is never asked. A stored weapon asks as
// it did. The unarmed strike has a window of its own: it keeps what is typed on
// the world, where the seat may modify world settings, and asks again where not.
{
  const prompts = [];
  const shown = [];
  const warned = [];
  const kept = [];
  let keepFails = false;
  let mayModify = true;

  const FakeDialog = Object.assign(dieDialog("[data-strike-error]", shown), { prompt: async () => { prompts.push(1); return null; } });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const pending = Symbol("pending");
  const settled = async (promise) => Promise.race([promise, tick().then(() => pending)]);

  globalThis.foundry = { utils: { escapeHTML: String }, applications: { api: { DialogV2: FakeDialog } } };
  const judge = { id: "judge", name: "Judge", can: (p) => p === "SETTINGS_MODIFY" };
  const owner = { id: "owner", name: "Owner", can: (p) => (p === "SETTINGS_MODIFY" ? mayModify : false) };
  let judgesSeated = true;
  globalThis.game = { i18n: { has: () => false, localize: (k) => k, format: (k, d) => (d && Object.keys(d).length ? `${k} ${JSON.stringify(d)}` : k) }, user: owner, users: { * [Symbol.iterator]() { yield owner; if (judgesSeated) yield judge; } } };
  const cards = [];
  globalThis.ChatMessage = { create: async (data) => { cards.push(data); return data; }, getSpeaker: ({ actor }) => ({ alias: actor.name }) };
  const hooks = {};
  globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); } };
  globalThis.ui = { notifications: { warn: (m) => warned.push(m), info() {} } };
  globalThis.Roll = { validate: () => true };
  globalThis.acksExtras = {
    lib: {
      services: {
        get: (name) => (name === "ruledata-import" ? { mayWriteTables: () => mayModify, setTable: async (...args) => { if (keepFails) throw new Error("refused"); kept.push(args); } } : null),
      },
    },
  };
  globalThis.CONFIG = { Item: { documentClass: LooseItem } };
  const { prepareDamageFormula } = await import("../scripts/equipment/damage-prompt.mjs");
  const { rollUnarmed, isUnarmedStrike } = await import("../scripts/equipment/actions.mjs");
  const { asUnarmedDie } = await import("../scripts/equipment/attack-mods.mjs");
  const { spellCarrier } = await import("../scripts/lib/patches/attack-throw.mjs");

  let canWrite = false;
  let flagFails = false;
  const flags = {};
  const character = {
    name: "Hero",
    canUserModify: () => canWrite,
    getFlag: (_m, k) => flags[k],
    setFlag: async (_m, k, v) => { if (flagFails) throw new Error("refused"); flags[k] = v; },
    unsetFlag: async (_m, k) => { delete flags[k]; },
    makeAttackThrow: (o) => { character.struck.push(o.item); return true; },
    struck: [],
  };
  const newStrike = () => {
    character.struck.length = 0;
    rollUnarmed(character, { skipDialog: true });
    return character.struck[0];
  };
  const strike = newStrike();
  assert.equal(isUnarmedStrike(strike), true);
  assert.equal(strike.system.damage.base.formula, "", "no die imported: the strike's formula is blank");
  assert.equal(needsDamageFormula(strike), true, "a blank weapon is one that needs a formula");

  ok("the one test for a die is NdM, and nothing else", () => {
    for (const good of ["1d6", "d8", " 2d4 ", "10D6"]) assert.notEqual(asUnarmedDie(good), null, good);
    assert.equal(asUnarmedDie(" d8 "), "d8", "trimmed");
    for (const bad of ["2d6+1", "1d6 - 1", "a lot", "", "  ", null, undefined, 6, "d", "1d"]) assert.equal(asUnarmedDie(bad), null, String(bad));
  });

  // A seat that may modify world settings: the strike asks, with the keep choice.
  {
    const run = prepareDamageFormula({ weapon: strike });
    await tick();
    const w = shown.at(-1);
    assert.equal(shown.length, 1, "the strike opens its own window");
    assert.deepEqual(prompts, [], "and not the stored-weapon prompt");
    assert.ok(w.keep, "this seat is offered the keep choice");
    assert.ok(w.config.content.includes("hintStrike<"), "the hint is the strike's own, not the weapon's");
    assert.ok(!w.config.content.includes("damagePrompt.hint<"), "the weapon's hint never shows");
    assert.equal(w.face.textContent, "ACKS-EQUIPMENT.damagePrompt.attack", "the button reads Attack");
    assert.equal(w.button.attrs["data-tooltip-text"], "ACKS-EQUIPMENT.damagePrompt.attackTip");
    assert.equal(w.config.form.closeOnSubmit, false, "a refusal can leave the window open");
    assert.ok(w.config.classes.includes("acks-extras-scroll"), "the window is in the scroll contract");

    await w.press("a lot");
    assert.equal(w.error.hidden, false, "a typed answer that is not a die is refused on the window");
    assert.ok(w.error.textContent.includes("invalidDie"));
    assert.equal(w.field.attrs["aria-invalid"], "true");
    assert.equal(w.closed, false, "the window stays open");
    assert.equal(await settled(run), pending, "and the attack waits");
    await w.press("2d6+1");
    assert.equal(w.closed, false, "a die with a flat figure on it is refused too: the table would read it back as not imported");
    assert.deepEqual(kept, [], "nothing is written");

    w.keep.checked = true;
    w.changed();
    assert.equal(w.face.textContent, "ACKS-EQUIPMENT.damagePrompt.save", "ticked, the button says it will save");
    assert.ok(w.button.attrs["data-tooltip-text"].startsWith("ACKS-EQUIPMENT.damagePrompt.saveTip"));
    w.keep.checked = false;
    w.changed();
    assert.equal(w.face.textContent, "ACKS-EQUIPMENT.damagePrompt.attack", "unticked, it reads Attack again");

    await w.press("1d3", { keep: false });
    assert.equal(await run, true, "attack once: the throw goes ahead");
    assert.equal(strike.system.damage.base.formula, "1d3", "with the typed die on this throw's weapon");
    assert.deepEqual(kept, [], "and nothing kept for the world");
    assert.equal(w.closed, true);
    tally("a seat that may modify world settings: the strike asks, refuses a non-die on the window, attacks once without keeping");
  }
  {
    const second = newStrike();
    const run = prepareDamageFormula({ weapon: second });
    await tick();
    const w = shown.at(-1);
    await w.press("2d4", { keep: true });
    assert.equal(await run, true);
    assert.deepEqual(kept, [["equipment", "unarmedStrike", { damage: "2d4" }]], "ticked: the die is written as the world's own unarmed strike table");
    assert.equal(second.system.damage.base.formula, "2d4");
    tally("ticked: the die is kept as the world's table and carried on the throw");
  }
  {
    keepFails = true;
    const third = newStrike();
    const run = prepareDamageFormula({ weapon: third });
    await tick();
    await shown.at(-1).press("1d4", { keep: true });
    assert.equal(await run, true, "a write that fails does not cost the attack");
    assert.equal(third.system.damage.base.formula, "1d4");
    assert.deepEqual(warned, ["ACKS-EQUIPMENT.damagePrompt.keepFailed"], "and is said on the screen");
    keepFails = false;
    warned.length = 0;
    tally("a refused write is said on the screen and the attack goes ahead");
  }
  {
    const fourth = newStrike();
    const run = prepareDamageFormula({ weapon: fourth });
    await tick();
    await shown.at(-1).close();
    assert.equal(await run, false, "closing the window cancels the attack");
    assert.equal(fourth.system.damage.base.formula, "", "and writes nothing");
    tally("closing the window cancels the attack");
  }

  // A seat without it: the field and Attack alone; nothing can be kept.
  {
    mayModify = false;
    canWrite = false;
    const before = kept.length;
    const fifth = newStrike();
    const run = prepareDamageFormula({ weapon: fifth });
    await tick();
    const w = shown.at(-1);
    assert.equal(w.keep, null, "no keep choice is drawn");
    assert.ok(!w.config.content.includes('type="checkbox"'));
    assert.ok(w.config.content.includes("hintStrikePlayer<"), "the reason is words on the window");
    assert.equal(w.button.attrs["data-tooltip-text"], "ACKS-EQUIPMENT.damagePrompt.attackTipPlayer");
    const answer = { formula: "1d6", keep: true };
    w.config.buttons[0].callback = async () => answer;
    await w.press("1d6");
    assert.equal(await run, true, "the typed die applies to this throw");
    assert.equal(fifth.system.damage.base.formula, "1d6");
    assert.equal(kept.length, before, "and even an answer that claims to keep writes nothing");
    mayModify = true;
    tally("a seat without the permission: field and Attack only, nothing kept");
  }

  // An owner without world-settings permission: the box keeps the die on the character, and the Judge is offered it.
  {
    mayModify = false;
    canWrite = true;
    const sixth = newStrike();
    const run = prepareDamageFormula({ weapon: sixth });
    await tick();
    const w = shown.at(-1);
    const before = kept.length;
    assert.ok(w.keep, "an owner is offered a keep box");
    assert.ok(w.config.content.includes("keepCharacterLabel<"), "that keeps the die on the character");
    assert.ok(!w.config.content.includes("keepLabel<"), "and never says it is the world's");
    assert.ok(w.config.content.includes("keepCharacterHint"), "its hint names the character");
    assert.ok(w.config.content.includes("Hero"), "with the character's name");
    assert.equal(w.button.attrs["data-tooltip-text"], "ACKS-EQUIPMENT.damagePrompt.attackTip");
    w.keep.checked = true;
    w.changed();
    assert.ok(w.button.attrs["data-tooltip-text"].includes("saveCharacterTip"), "ticked, the button's tooltip says it saves on the character");
    await w.press("2d4", { keep: true });
    assert.equal(await run, true);
    assert.equal(flags.unarmedDie, "2d4", "the die is on the character");
    assert.equal(sixth.system.damage.base.formula, "2d4");
    assert.deepEqual(kept.slice(before), [], "and not on the world");
    assert.equal(cards.length, 1, "one card goes out");
    assert.deepEqual(cards[0].whisper, ["judge"], "whispered to the seat that may modify world settings and to no other");
    assert.ok(cards[0].content.includes("Hero") && cards[0].content.includes("2d4"), "naming the character and the die");
    assert.equal(cards[0].flags["acks-extras"].unarmedOffer.die, "2d4");
    assert.ok(cards[0].content.includes("data-unarmed-offer-save"), "with the one press");
    tally("an owner keeps the die on the character and the Judge is whispered the offer");

    // Unticked: nothing is kept and nothing is sent.
    delete flags.unarmedDie;
    cards.length = 0;
    const seventh = newStrike();
    const run2 = prepareDamageFormula({ weapon: seventh });
    await tick();
    await shown.at(-1).press("1d4", { keep: false });
    assert.equal(await run2, true);
    assert.equal(flags.unarmedDie, undefined, "attacked once: nothing on the character");
    assert.equal(cards.length, 0, "and no card");
    tally("an owner who does not tick keeps nothing and sends nothing");

    // A refused write: said on the screen, no offer, the attack goes ahead.
    flagFails = true;
    warned.length = 0;
    const eighth = newStrike();
    const run3 = prepareDamageFormula({ weapon: eighth });
    await tick();
    await shown.at(-1).press("1d4", { keep: true });
    assert.equal(await run3, true);
    assert.equal(cards.length, 0, "no offer for a die that was not kept");
    assert.ok(warned.some((m) => m.includes("keepCharacterFailed")), "the refusal is said on the screen");
    flagFails = false;
    tally("a refused character write is said and sends no offer");

    // With no Judge seated there is no one to whisper to.
    judgesSeated = false;
    cards.length = 0;
    const ninth = newStrike();
    const run4 = prepareDamageFormula({ weapon: ninth });
    await tick();
    await shown.at(-1).press("1d4", { keep: true });
    assert.equal(await run4, true);
    assert.equal(flags.unarmedDie, "1d4", "kept on the character all the same");
    assert.equal(cards.length, 0, "no card with no one to send it to");
    judgesSeated = true;
    delete flags.unarmedDie;
    canWrite = false;
    mayModify = true;
    tally("with no Judge to tell, the character's die is still kept");
  }

  // Which die the strike rolls.
  {
    const { unarmedDieOf, characterUnarmedDie } = await import("../scripts/equipment/attack-mods.mjs");
    assert.equal(characterUnarmedDie(character), null, "no flag: no character die");
    flags.unarmedDie = "1d5";
    assert.equal(characterUnarmedDie(character), "1d5");
    assert.equal(unarmedDieOf(character), "1d5", "the character's die is the one the strike rolls");
    rollUnarmed(character, { skipDialog: true });
    assert.equal(character.struck.at(-1).system.damage.base.formula, "1d5", "and the throw carries it, with no prompt");
    assert.equal(needsDamageFormula(character.struck.at(-1)), false);
    flags.unarmedDie = "a lot";
    assert.equal(characterUnarmedDie(character), null, "a flag that is not one die counts as none");
    delete flags.unarmedDie;
    tally("the strike rolls the character's own die first, and a garbage flag is none");
  }

  // The card as it is drawn.
  {
    const { offerState, offerContent, registerUnarmedOffer, OFFER_FLAG } = await import("../scripts/equipment/unarmed-offer.mjs");
    assert.equal(offerState("1d6", { worldDie: null, mayKeep: true }), "offered");
    assert.equal(offerState("1d6", { worldDie: null, mayKeep: false }), "sent", "a seat that cannot write the world sees that the Judge was told");
    assert.equal(offerState("1d6", { worldDie: "1d6", mayKeep: true }), "saved");
    assert.equal(offerState("1d6", { worldDie: "1d8", mayKeep: true }), "already");
    assert.ok(offerContent({ player: "Owner", character: "Hero", die: "1d6" }).includes("Hero"));
    registerUnarmedOffer();
    const render = hooks.renderChatMessageHTML[0];
    const node = (extra = {}) => ({ nodeType: 1, hidden: false, dataset: {}, textContent: "", disabled: false, listeners: {}, addEventListener(t, f) { this.listeners[t] = f; }, ...extra });
    const dom = () => {
      const parts = { "[data-unarmed-offer-save]": node(), "[data-unarmed-offer-result]": node({ hidden: true }), "[data-unarmed-offer-ignore]": node() };
      return { html: { querySelector: (s) => (s === "[data-unarmed-offer]" ? { nodeType: 1, querySelector: (q) => parts[q] ?? null } : null) }, parts };
    };
    const restamped = [];
    let offerFlag = { die: "2d4" };
    const message = { getFlag: (_m, k) => (k === OFFER_FLAG ? offerFlag : null), setFlag: (_m, _k, v) => Promise.resolve(restamped.push(v)) };

    /**
     * The card drawn for a message flag, as the chat log renders it.
     * @param {{die: string, worldDie?: string} | null} flag
     * @param {object} [card]
     */
    const drawCard = (flag, card = message) => {
      offerFlag = flag;
      const made = dom();
      render(card, made.html);
      return made;
    };

    // A Judge's seat, the world holding no die: the press is offered, and pressing writes the table.
    mayModify = true;
    const before = kept.length;
    let d = drawCard({ die: "2d4" });
    assert.equal(d.parts["[data-unarmed-offer-save]"].hidden, false, "the press is shown");
    assert.equal(d.parts["[data-unarmed-offer-result]"].hidden, true);
    await d.parts["[data-unarmed-offer-save]"].listeners.click({ preventDefault() {} });
    assert.deepEqual(kept.slice(before), [["equipment", "unarmedStrike", { damage: "2d4" }]], "the press writes the world's table");
    assert.deepEqual(restamped, [{ die: "2d4", worldDie: "2d4" }], "and restamps the card with the die the world now holds");
    assert.equal(d.parts["[data-unarmed-offer-result]"].textContent.includes("offer.saved"), true, "so the card then reads saved");

    // A card draws from its message with no table loaded: the die the world held when it was posted leaves no press, to a seat that can write the world and to one that cannot.
    d = drawCard({ die: "2d4", worldDie: "1d8" });
    assert.equal(d.parts["[data-unarmed-offer-save]"].hidden, true, "no press where the world held a die at posting");
    assert.ok(d.parts["[data-unarmed-offer-result]"].textContent.includes("offer.already"));

    // A seat that cannot write the world sees no press.
    mayModify = false;
    d = drawCard({ die: "2d4" });
    assert.equal(d.parts["[data-unarmed-offer-save]"].hidden, true, "no press for a seat that cannot save");
    assert.ok(d.parts["[data-unarmed-offer-result]"].textContent.includes("offer.sent"));
    mayModify = true;

    // A card with no offer flag is left alone.
    d = drawCard(null, { getFlag: () => null });
    assert.equal(d.parts["[data-unarmed-offer-save]"].hidden, false);
    tally("the offer card shows its press to a seat that can save, a line to one that cannot, and writes the table once");
  }

  // The spell carrier is never asked, and a stored weapon asks as before.
  {
    const windows = shown.length;
    const caster = {};
    const carrier = spellCarrier(caster, { key: "row", delivery: "melee" }, { castId: "c1" });
    assert.equal(needsDamageFormula(carrier), true, "a carrier whose row has no roll is blank");
    assert.equal(await prepareDamageFormula({ weapon: carrier }), true, "the attack goes ahead");
    assert.equal(shown.length, windows, "and no window opens");
    assert.deepEqual(prompts, [], "a carrier is not asked");
    tally("a spell carrier is never asked for a formula");

    const plain = new CONFIG.Item.documentClass({ type: "weapon", name: "blank", system: { damage: { base: { formula: "" } } } });
    assert.equal(isUnarmedStrike(plain), false);
    const run = prepareDamageFormula({ weapon: plain });
    await tick();
    assert.equal(shown.length, windows + 1, "an ordinary blank weapon still asks");
    /** @type {{config: {content: string}, keep: unknown, closed: boolean, press: (formula: string) => Promise<void>}} */
    const w = shown.at(-1);
    assert.ok(w.config.content.includes("damagePrompt.hint<") && !w.keep, "in the weapon's own words, with no keep choice");
    await w.press("");
    assert.equal(w.closed, false, "an empty answer is refused on the window, which stays open");
    assert.equal(shown.length, windows + 1, "and no second one opens over it");
    await w.press("0");
    assert.equal(await run, true, "a hit that deals nothing is an answer");
    assert.equal(plain.system.damage.base.formula, "0", "and is kept on the weapon");
    const copy = new CONFIG.Item.documentClass({ ...strike });
    assert.equal(isUnarmedStrike(copy), false, "a copy of the strike is an ordinary unsaved weapon and asks as one");
    assert.equal(isUnarmedStrike(null), false);
    tally("an ordinary blank weapon, a saved or an unsaved one, still asks as before");
  }
}

console.log(`\n${passed} passed`);
