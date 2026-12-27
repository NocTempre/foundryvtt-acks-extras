/**
 * The caster-ability matcher's wiring into the cast (`scripts/magic/cast-ability-use.mjs`
 * and the sites that read it): the caster level every level-scaled figure reads,
 * the parts on a target's saving throw at each place a cast's save is made (the
 * casting client, the card's presses, the GM's relay), and the damage a spell's
 * attack contributor adds. Foundry-free with stand-in globals; every spell,
 * ability, figure and creature below is invented, so this file carries no book
 * content.
 *
 * Usage: node tools/test-cast-ability-wire.mjs
 */
import assert from "node:assert/strict";
import { holding, passed, test as t, testAsync as ta } from "./suite.mjs";
import { castDeps } from "./foundry-mock.mjs";

/** A stand-in Roll: the formula's extremes by arithmetic, the throw landing on the high end. */
const extreme = (formula, high) => {
  const text = String(formula).replaceAll(/(\d+)d(\d+)/g, (_m, n, die) => String(high ? Number(n) * Number(die) : Number(n)));
  return new Function(`return (${text});`)();
};
globalThis.foundry = { utils: { escapeHTML: (s) => String(s) } };
globalThis.game = {
  i18n: { format: (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key), localize: (key) => key },
  user: { id: "p1", isGM: false, targets: new Set(), hasPermission: () => true },
  users: { get: (id) => ({ id, isGM: true }), activeGM: { id: "gm", active: true, query: async (name, data) => void emitted.push({ action: name, payload: data.payload }) } },
};
const emitted = [];
const rolled = [];
globalThis.Roll = class {
  constructor(formula) {
    this.formula = formula;
    rolled.push(formula);
  }

  async evaluate() {
    this.total = extreme(this.formula, true);
    this.result = String(this.total);
    return this;
  }

  evaluateSync({ minimize = false } = {}) {
    this.total = extreme(this.formula, !minimize);
    return this;
  }
};
const hooked = {};
globalThis.Hooks = { once() {}, on: (name, fn) => void (hooked[name] = fn), off() {}, callAll() {} };
globalThis.ui = { notifications: { warn() {}, info() {} } };
class FakeItem {
  constructor(data, { parent } = {}) {
    this.name = data.name;
    this.type = data.type;
    this.parent = parent;
    this.system = { ...data.system, getDamageFormula() { return this.damage.base.formula; }, getDamageModifiers() { return []; } };
  }
}
globalThis.CONFIG = { Item: { documentClass: FakeItem } };
const docs = {};
globalThis.fromUuidSync = (uuid) => docs[uuid] ?? null;
globalThis.fromUuid = async (uuid) => docs[uuid] ?? null;

const { spellSaveParts, modifierFigure } = await import("../scripts/magic/cast-mods.mjs");
const { castAbilitiesOf, castSaveParts, castDamageRows, abilityDamageContributor, NO_ABILITIES } = await import("../scripts/magic/cast-ability-use.mjs");
const { levelTip, abilityTips } = await import("../scripts/magic/cast-ability-tips.mjs");
const { castFromProject, castSpellRun, rollResist, rowSpecOf, registerCastSpell } = await import("../scripts/magic/cast-spell.mjs");
const { worldFor, checkApplyRequest } = await import("../scripts/magic/cast-apply.mjs");
const { pressRecurSave } = await import("../scripts/magic/cast-recur.mjs");
const { castCardView } = await import("../scripts/magic/cast-card.mjs");
const { dialogContext } = await import("../scripts/magic/apps/cast-dialog-model.mjs");
const { damageModifiersFor, carrierOf } = await import("../scripts/lib/patches/attack-throw.mjs");
const { castDuration } = await import("../scripts/magic/cast-duration.mjs");

// The cast installs its claimant, its card hooks and the damage contributor, as the module does at `init`.
registerCastSpell();

/** The cast's lang root, as the stand-in localizer prints a key. */
const ROOT = "ACKS-MAGIC.cast.";
const flat = (v) => ({ kind: "flat", flat: v });
const perLevel = (base, per) => ({ kind: "perLevel", base, per });

/* ------------------------------------------------------------------ */
/*  Fixtures                                                          */
/* ------------------------------------------------------------------ */

/** An ability item as the importer leaves it: a cookbook id and its effect rows. */
const ability = (name, id, effects, extras = {}) => ({
  id: name.replaceAll(/\W/g, ""),
  name,
  type: "ability",
  flags: { "acks-extras": { cookbook: { id }, extras: { effects, ...extras } } },
  effects: [],
});
const row = (target, value, narrow, over = {}) => ({ type: "spellcastingMod", target, value, ...narrow, ...over });
/** The one ability most tests carry: +2 to the level, -2 to the save and 1 per die of damage, for a school and an element. */
const tideweaver = () =>
  ability("Tideweaver", "def.prof.tideweaver", [
    row("casterLevel", 2, { schools: ["tideweaving"] }),
    row("save", -2, { elements: ["brine"] }),
    row("damage", 1, { schools: ["tideweaving"] }, { perDie: true }),
  ]);
/** A second ability, adding a flat figure to the same spell's damage. */
const brinelore = () => ability("Brinelore", "def.prof.brinelore", [row("damage", 3, { elements: ["brine"] })]);

const casterOf = (items, level = 5) => ({
  uuid: "Actor.c1",
  name: "Caster",
  type: "character",
  items,
  system: { details: { level } },
  getRollData: () => ({}),
});
const burn = (over = {}) => ({ key: "burn", type: "damage", roll: "1d4", damage: ["fire"], value: flat(2), ...over });
/** An invented spell on the caster, flagged for the school and element the abilities narrow on. */
const spellOn = (caster, rows, extra = {}) => {
  const item = {
    type: "spell",
    name: "Testbrine",
    uuid: "Actor.c1.Item.s1",
    img: "i.png",
    flags: { "acks-extras": { spell: { type: "tideweaving", schools: ["tideweaving"], elements: ["brine"], save: { category: "spell", effect: "negates" }, effects: rows, ...extra } } },
    parent: caster,
  };
  caster.parent = null;
  docs[item.uuid] = item;
  docs[caster.uuid] = caster;
  return item;
};
const NO_TWIN = { byCookbookId: () => null, fromUuidSync: () => null };
/** An invented target creature: a saving throw of fourteen, hit dice as its sheet writes them. */
const creature = (hd = "3") => ({
  name: "Folk",
  type: "monster",
  system: { hp: { hd }, saves: { spell: { value: 14 } } },
  effects: [],
  getFlag: () => undefined,
});
let tokenAt = 0;
const tokenOf = (actor = creature()) => {
  const id = `k${++tokenAt}`;
  const token = { uuid: `Scene.s.Token.${id}`, name: `Target ${id}`, documentName: "Token", actor };
  docs[token.uuid] = token;
  return token;
};

/** The dependencies of a run, recorded: the shape `castSpellRun` takes, with the caster's own items read live. */
function runDeps({ answer, caster, tokens = [], gaps = {}, level = { matched: true, classLevel: 5, ladder: null }, isGM = false } = {}) {
  const calls = { notices: [], posts: [], spends: 0, pools: [], asked: null };
  const capacity = { verdict: "ok", max: 3, used: 1, source: "tradition" };
  return {
    calls,
    capacity,
    deps: castDeps(calls, {
      lookups: NO_TWIN,
      read: async () => ({ actor: caster, tokens, casterToken: null, gaps, statuses: [], capacity, level }),
      ask: async (ctx) => {
        calls.asked = ctx;
        return answer;
      },
      notify: (lvl, key) => calls.notices.push([lvl, key]),
      adjustPool: async (...args) => calls.pools.push(args.slice(1)),
      isGM: () => isGM,
    }),
  };
}

/* ------------------------------------------------------------------ */
/*  The gathering helpers                                             */
/* ------------------------------------------------------------------ */

t("castAbilitiesOf matches a caster's rows to the spell, and answers nothing for a caster with no abilities, no spell or no matching row", () => {
  const caster = casterOf([tideweaver(), brinelore()]);
  const spell = spellOn(caster, [burn()]);
  const out = castAbilitiesOf(caster, spell, NO_TWIN);
  assert.deepEqual([out.casterLevel.length, out.save.length, out.damage.length], [1, 1, 2]);
  assert.equal(castAbilitiesOf(casterOf([]), spell, NO_TWIN), NO_ABILITIES);
  assert.equal(castAbilitiesOf({ type: "monster" }, spell, NO_TWIN), NO_ABILITIES);
  assert.equal(castAbilitiesOf(caster, null, NO_TWIN), NO_ABILITIES);
  const other = spellOn(casterOf([tideweaver()]), [burn()], { type: "evocation", schools: ["evocation"], elements: ["ember"] });
  assert.deepEqual(Object.values(castAbilitiesOf(other.parent, other, NO_TWIN)).map((l) => l.length), [0, 0, 0, 0], "a spell of another school and element meets none");
});

t("an ifHas names an ability the caster holds with no spellcasting row of its own, and fails where it is not held", () => {
  const gated = ability("Gated", "def.prof.gated", [row("casterLevel", 1, { schools: ["tideweaving"], ifHas: ["def.prof.plain"] })]);
  const plain = ability("Plain", "def.prof.plain", [{ type: "modifier", target: "ac", value: 1 }]);
  const withPlain = casterOf([gated, plain]);
  assert.equal(castAbilitiesOf(withPlain, spellOn(withPlain, [burn()]), NO_TWIN).casterLevel.length, 1, "held, though it carries no row");
  const without = casterOf([gated]);
  assert.equal(castAbilitiesOf(without, spellOn(without, [burn()]), NO_TWIN).casterLevel.length, 0, "not held");
});

t("castSaveParts lists only a part that applies, with its figure as written; castDamageRows multiplies a perDie part by the dice and leaves a zero out", () => {
  const caster = casterOf([tideweaver(), brinelore()]);
  const matched = castAbilitiesOf(caster, spellOn(caster, [burn()]), NO_TWIN);
  const [save] = castSaveParts(matched);
  assert.deepEqual([save.label, save.value, save.key.startsWith("ability:")], ["Tideweaver", -2, true]);
  assert.deepEqual(castDamageRows(matched, "3d4 + 1"), [{ label: "Tideweaver", value: 3 }, { label: "Brinelore", value: 3 }]);
  assert.deepEqual(castDamageRows(matched, "flat"), [{ label: "Brinelore", value: 3 }], "no dice, so a perDie part is zero and is no row");
  assert.deepEqual(castSaveParts(NO_ABILITIES), []);
  const blank = casterOf([ability("Blank", "def.prof.blank", [row("save", null, { elements: ["brine"] })])]);
  assert.deepEqual(castSaveParts(castAbilitiesOf(blank, spellOn(blank, [burn()]), NO_TWIN)), [], "a blank figure applies nothing");
});

t("a save part that yields to another of one capability is not put on the roll, though the card keeps it with who it yielded to", () => {
  const one = ability("Tidecaller", "def.prof.tidecaller", [row("save", -2, { elements: ["brine"] })], { provides: ["kw:tidal"] });
  const two = ability("Wavecaller", "def.prof.wavecaller", [row("save", -1, { elements: ["brine"] })], { provides: ["kw:tidal"] });
  const caster = casterOf([one, two]);
  const matched = castAbilitiesOf(caster, spellOn(caster, [burn()]), NO_TWIN);
  assert.equal(matched.save.length, 2);
  assert.equal(matched.save.filter((p) => p.applies).length, 1, "one wins");
  assert.equal(matched.save.find((p) => !p.applies).yieldsTo !== null, true);
  assert.equal(castSaveParts(matched).length, 1, "only the winner is a part of the roll");
});

/* ------------------------------------------------------------------ */
/*  Caster level                                                      */
/* ------------------------------------------------------------------ */

const FAR = { range: { shape: "distancePerLevel", value: 10, unit: "feet" }, target: { model: "creature", count: flat(1) } };
const mend = { key: "mend", type: "heal", roll: "1d6" };

await ta("an ability's level reaches a per-level range and the cast: out of reach at the class level, in reach with the ability, and the card keeps the level and its parts", async () => {
  const far = tokenOf();
  const gaps = { [far.uuid]: 60 };
  const bare = casterOf([]);
  let r = runDeps({ answer: { mode: "normal", picks: {} }, caster: bare, tokens: [far], gaps });
  assert.equal((await castSpellRun(spellOn(bare, [mend], FAR), () => r.calls.spends++, r.deps)).reason, "outOfRange", "level 5 reaches fifty feet, not sixty");
  const caster = casterOf([tideweaver()]);
  r = runDeps({ answer: { mode: "normal", picks: {} }, caster, tokens: [far], gaps });
  assert.equal(r.capacity.max, 3);
  const out = await castSpellRun(spellOn(caster, [mend], FAR), () => r.calls.spends++, r.deps);
  assert.equal(out.ok, true, "level 7 reaches seventy feet");
  assert.equal(r.calls.asked.level.value, 7, "the dialog is shown the level with the ability on it");
  const { casterLevel: level } = r.calls.posts[0];
  assert.deepEqual([level.value, level.source, level.base], [7, "class", 5]);
  assert.deepEqual(level.parts.map((p) => [p.label, p.value, p.applies]), [["Tideweaver", 2, true]]);
  assert.deepEqual(level.listed, []);
  assert.deepEqual(JSON.parse(JSON.stringify(level)), level, "the level and its parts survive a flag's round trip");
});

await ta("a level typed by hand takes no ability: it reaches only its own range, and the parts are listed on the card, not added", async () => {
  const far = tokenOf();
  const caster = casterOf([tideweaver()]);
  const gaps = { [far.uuid]: 60 };
  let r = runDeps({ answer: { mode: "normal", picks: {}, casterLevel: "5" }, caster, tokens: [far], gaps });
  assert.equal((await castSpellRun(spellOn(caster, [mend], FAR), () => {}, r.deps)).reason, "outOfRange", "a typed 5 is 5, whatever the ability");
  r = runDeps({ answer: { mode: "normal", picks: {}, casterLevel: "6" }, caster, tokens: [far], gaps });
  assert.equal((await castSpellRun(spellOn(caster, [mend], FAR), () => {}, r.deps)).ok, true, "a typed 6 reaches sixty");
  const { casterLevel: level } = r.calls.posts[0];
  assert.deepEqual([level.value, level.source, level.base, level.parts], [6, "hand", 6, []]);
  assert.deepEqual(level.listed.map((p) => p.label), ["Tideweaver"]);
  const loc = (key, data) => game.i18n.format(`${ROOT}${key}`, data);
  const tip = levelTip(level, loc);
  assert.ok(tip.includes("ability.listed"), "the card's tip marks it as listed, not added");
  assert.equal((tip.match(/ability\.partBare\|/g) ?? []).length, 1, "and the part is told once, inside the listed line");
});

await ta("an ability's level reaches a per-level duration and the instances a no-throw row rolls", async () => {
  const caster = casterOf([tideweaver()]);
  const dread = { key: "dread", type: "conditionGrant", conditions: ["afraid"], lasts: "duration" };
  const duration = { shape: "perLevel", value: 1, unit: "minutes" };
  const r = runDeps({ answer: { mode: "normal", picks: {} }, caster });
  await castSpellRun(spellOn(caster, [dread], { duration }), () => {}, r.deps);
  assert.deepEqual(r.calls.posts[0].duration, castDuration(duration, { casterLevel: 7 }));
  assert.notDeepEqual(r.calls.posts[0].duration, castDuration(duration, { casterLevel: 5 }), "not the class level's");
  rolled.length = 0;
  const volley = { key: "mend", type: "heal", roll: "1d6", value: perLevel(1, 1), max: flat(20) };
  const again = runDeps({ answer: { mode: "normal", picks: {} }, caster });
  await castSpellRun(spellOn(caster, [volley]), () => {}, again.deps);
  assert.deepEqual(rolled, ["7d6"], "the count of dice is the level with the ability");
  assert.equal(again.calls.posts[0].rows.mend.count.value, 7);
});

await ta("the Hit Dice cap a target gate reads is the level with the ability on it", async () => {
  const caster = casterOf([tideweaver()]);
  const big = tokenOf(creature("6"));
  const capped = { target: { model: "creature", hdCap: perLevel(1, 1) } };
  let r = runDeps({ answer: { mode: "normal", picks: {} }, caster, tokens: [big] });
  await castSpellRun(spellOn(caster, [mend], capped), () => {}, r.deps);
  assert.deepEqual(Object.values(r.calls.posts[0].entries).map((e) => e.state), ["pending"], "six Hit Dice meet a cap of seven");
  const bare = casterOf([]);
  r = runDeps({ answer: { mode: "normal", picks: {} }, caster: bare, tokens: [big] });
  await castSpellRun(spellOn(bare, [mend], capped), () => {}, r.deps);
  assert.deepEqual(Object.values(r.calls.posts[0].entries).map((e) => e.state), ["exempt"], "and are over a cap of five");
});

await ta("an ability changes no slot or use: a caster with abilities spends once, and the capacity the dialog is shown is the one it was read with", async () => {
  const caster = casterOf([tideweaver(), brinelore()]);
  const r = runDeps({ answer: { mode: "normal", picks: {} }, caster });
  let spends = 0;
  await castSpellRun(spellOn(caster, [mend]), () => spends++, r.deps);
  assert.equal(spends, 1);
  assert.deepEqual(r.calls.pools, [], "no pool is drawn from for a spell the tradition does not spend from one for");
  assert.deepEqual(r.calls.asked.capacity, r.capacity);
});

await ta("a finished ritual's effect opens the whole window on a right click and only what is missing on a plain one, says which it is, and keeps no answer", async () => {
  const caster = casterOf([]);
  for (const [event, board] of [[{ type: "auxclick", button: 2 }, true], [{ type: "click", button: 0 }, false]]) {
    const { deps, calls } = runDeps({ answer: { mode: "normal", picks: {} }, caster, isGM: true });
    await castFromProject(/** @type {Item} */ (/** @type {unknown} */ (spellOn(caster, [mend], { ritual: true }))), deps, event);
    assert.deepEqual([calls.asked.board, calls.asked.project, calls.asked.keep], [board, true, undefined]);
  }
});

t("the dialog and the card tell the abilities' parts in their tooltips, the base figure named as it was", () => {
  const caster = casterOf([tideweaver()]);
  const matched = castAbilitiesOf(caster, spellOn(caster, [burn()]), NO_TWIN);
  const level = { value: 7, source: "class", base: 5, parts: matched.casterLevel, listed: [] };
  const ctx = { level, modes: ["normal"], caster, targets: [], capacity: null };
  const shown = dialogContext(ctx, {}).header.level;
  assert.equal(shown.line, `${ROOT}dialog.levelLine|{"value":7}`);
  assert.ok(shown.tip.includes('tip.level.class|{"value":5}'), "the base reads five, not seven");
  assert.ok(shown.tip.includes(`${ROOT}ability.partBare|`), "and the ability's part follows");
  const view = castCardView({ castId: "x", spellName: "S", casterName: "C", mode: "normal", casterLevel: level, abilities: { save: matched.save, damage: matched.damage }, rows: {}, order: [], targets: {}, entries: {} }, { isGM: false, canPress: false }, (k, d) => game.i18n.format(`${ROOT}${k}`, d));
  assert.equal((view.noteTooltip.match(/ability\.partBare\|/g) ?? []).length, 3, "level, save and damage parts each");
  assert.equal(abilityTips([], (k) => k).length, 0);
});

/* ------------------------------------------------------------------ */
/*  The save, at every place a cast's save is made                     */
/* ------------------------------------------------------------------ */

const SAVE = { category: "spell", effect: "negates" };

await ta("rollResist puts the caster's parts on the target's roll", async () => {
  const bare = await rollResist(creature(), SAVE, null, {});
  assert.equal(bare.resist.formula, "1d20");
  const made = await rollResist(creature(), SAVE, null, { parts: [{ key: "ability:a:0", label: "Tideweaver", value: -2 }] });
  assert.equal(made.resist.formula, "1d20 - 2");
  assert.ok(made.resist.parts.some((p) => p.label === "Tideweaver" && p.value === -2));
});

await ta("a cast rolls each target's save with the caster's abilities on it", async () => {
  const caster = casterOf([tideweaver()]);
  const token = tokenOf();
  const r = runDeps({ answer: { mode: "normal", picks: {} }, caster, tokens: [token] });
  await castSpellRun(spellOn(caster, [burn()]), () => {}, r.deps);
  const [target] = Object.values(r.calls.posts[0].targets);
  assert.equal(target.resist.formula, "1d20 - 2");
  assert.deepEqual(target.resist.parts.map((p) => [p.label, p.value]), [["Tideweaver", -2]]);
  assert.deepEqual([r.calls.posts[0].abilities.save.length, r.calls.posts[0].abilities.damage.length], [1, 1], "the card keeps the parts it was cast with");
  assert.deepEqual(JSON.parse(JSON.stringify(r.calls.posts[0].abilities)), r.calls.posts[0].abilities, "and they survive a flag's round trip");
  const plain = casterOf([]);
  const again = runDeps({ answer: { mode: "normal", picks: {} }, caster: plain });
  await castSpellRun(spellOn(plain, [burn()]), () => {}, again.deps);
  assert.equal("abilities" in again.calls.posts[0], false, "a cast with no ability carries none");
});

await ta("a card's Apply to my targets rolls the new targets' saves with the caster's abilities on them", async () => {
  const caster = casterOf([tideweaver()]);
  const spell = spellOn(caster, [burn()]);
  const cast = runDeps({ answer: { mode: "normal", picks: {} }, caster });
  await castSpellRun(spell, () => {}, cast.deps);
  const updates = [];
  const message = { id: "m4", author: { id: "p1" }, flags: { "acks-extras": { castCard: cast.calls.posts[0] } }, update: async (u) => void updates.push(u) };
  const token = tokenOf();
  game.user.targets = new Set([{ document: token }]);
  let click;
  const button = { dataset: { action: "magicCastApplyTargets" }, addEventListener: (_event, fn) => void (click = fn) };
  const body = { innerHTML: "", querySelectorAll: () => [button] };
  hooked.renderChatMessageHTML(message, { nodeType: 1, querySelector: () => body });
  click({ preventDefault() {} });
  for (const end = Date.now() + 10_000; !updates.length && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 1));
  game.user.targets = new Set();
  const [update] = updates;
  const key = Object.keys(update).find((k) => /\.targets\.t\w+$/.test(k));
  assert.equal(update[key].resist.formula, "1d20 - 2");
});

await ta("an owner of the caster who did not author the card presses Apply to my targets: it asks the GM's client with the presser's tokens, and the GM's client checks the sender's own ownership before it builds the targets", async () => {
  const caster = { ...casterOf([tideweaver()]), isOwner: true, testUserPermission: (user) => user.id === "p1" };
  const spell = spellOn(caster, [burn()]);
  const cast = runDeps({ answer: { mode: "normal", picks: {} }, caster });
  await castSpellRun(spell, () => {}, cast.deps);
  const updates = [];
  const message = { id: "m5", author: { id: "gm" }, flags: { "acks-extras": { castCard: cast.calls.posts[0] } }, update: async (u) => void updates.push(u) };
  const token = tokenOf();
  game.user.targets = new Set([{ document: token }]);
  let click;
  const button = { dataset: { action: "magicCastApplyTargets" }, addEventListener: (_event, fn) => void (click = fn) };
  emitted.length = 0;
  hooked.renderChatMessageHTML(message, { nodeType: 1, querySelector: () => ({ innerHTML: "", querySelectorAll: () => [button] }) });
  click({ preventDefault() {} });
  for (const end = Date.now() + 10_000; !emitted.length && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 1));
  game.user.targets = new Set();
  assert.deepEqual(updates, [], "nothing is written from the presser's own client");
  assert.deepEqual(emitted.map((e) => [e.action, e.payload]), [["acks-extras.magicCastWrite", { op: "targets", messageId: "m5", tokenUuids: [token.uuid] }]]);
  const { magicCastWrite } = await import("../scripts/magic/cast-apply.mjs");
  await holding(game, { users: { get: (id) => ({ id, isGM: id === "gm" }), activeGM: { id: "gm" } }, messages: { get: (id) => (id === "m5" ? message : undefined) } }, async () => {
    const sent = { op: "targets", messageId: "m5", tokenUuids: [token.uuid] };
    assert.deepEqual(await magicCastWrite({ ...sent, requestUserId: "p2" }), { ok: false, reason: "notOwner" }, "a user who owns the caster is the only sender");
    assert.deepEqual(await magicCastWrite({ ...sent, requestUserId: "p1", tokenUuids: [token.uuid, "Scene.s.Token.gone"] }), { ok: false, reason: "badTarget" });
    assert.deepEqual(await magicCastWrite({ op: "nothing", messageId: "m5", requestUserId: "p1" }), { ok: false, reason: "badOp" });
    assert.deepEqual(updates, [], "a refused request writes nothing");
    assert.deepEqual(await magicCastWrite({ ...sent, requestUserId: "p1" }), { ok: true });
    const key = Object.keys(updates[0]).find((k) => /\.targets\.t\w+$/.test(k));
    assert.equal(updates[0][key].uuid, token.uuid, "the GM's client wrote the presser's token as a target");
  });
});

await ta("the GM's client writes a relayed Throw from the throw's figures alone: it keeps the instances already resolved, drops what a throw does not write and leaves the card's row as it was", async () => {
  const caster = { ...casterOf([]), testUserPermission: (user) => user.id === "p1" };
  const spell = spellOn(caster, [burn({ delivery: "melee" })]);
  const token = tokenOf();
  const resolved = { state: "pending", rolled: 3, critical: false, throw: { total: 15, target: 10, hit: true, critical: false } };
  const card = {
    castId: "castY",
    spellUuid: spell.uuid,
    casterUuid: caster.uuid,
    mode: "normal",
    picks: {},
    save: null,
    casterLevel: { value: 7, source: "class" },
    duration: { none: "noDuration" },
    rows: { burn: { type: "damage", key: "burn", delivery: "melee", total: null, count: { value: 2 }, conditions: [] } },
    order: ["burn"],
    targets: { t1: { uuid: token.uuid, name: token.name, resist: null } },
    entries: { t1_burn: { state: "throw", instances: [resolved, { state: "throw" }] } },
  };
  const updates = [];
  const message = { id: "m6", author: { id: "gm" }, flags: { "acks-extras": { castCard: card } }, update: async (u) => void updates.push(u) };
  const { magicCastWrite } = await import("../scripts/magic/cast-apply.mjs");
  await holding(game, { users: { get: (id) => ({ id, isGM: id === "gm" }), activeGM: { id: "gm" } }, messages: { get: (id) => (id === "m6" ? message : undefined) } }, async () => {
    const forged = [{ ...resolved, rolled: 99 }, { state: "pending", rolled: 4, critical: true, throw: { total: 18, target: 10, hit: true, critical: true, extra: "x" }, injected: 1 }];
    assert.deepEqual(await magicCastWrite({ op: "throw", messageId: "m6", requestUserId: "p1", rowKey: "burn", targetKey: "t1", instances: forged, row: {} }), { ok: false, reason: "thrown" }, "a resolved instance that came back changed");
    assert.deepEqual(updates, [], "and nothing is written");
    const sent = [resolved, { state: "pending", rolled: 4, critical: true, throw: { total: 18, target: 10, hit: true, critical: true, extra: "x" }, injected: 1 }];
    assert.deepEqual(await magicCastWrite({ op: "throw", messageId: "m6", requestUserId: "p2", rowKey: "burn", targetKey: "t1", instances: sent, row: {} }), { ok: false, reason: "notOwner" });
    const done = await magicCastWrite({ op: "throw", messageId: "m6", requestUserId: "p1", rowKey: "burn", targetKey: "t1", instances: sent, row: { formula: "1d4", total: 4, detail: "4", type: "heal", count: { value: 9 } } });
    assert.deepEqual(done, { ok: true, targetKey: "t1" });
    const written = updates.find((u) => u["flags.acks-extras.castCard.entries.t1_burn"])["flags.acks-extras.castCard.entries.t1_burn"];
    assert.equal(written.state, "pending", "recomputed from the instances, not taken from the sender");
    assert.deepEqual(written.instances, [resolved, { state: "pending", rolled: 4, critical: true, throw: { total: 18, target: 10, hit: true, critical: true } }], "only a throw's own fields are written");
    const row = updates.find((u) => u["flags.acks-extras.castCard.rows.burn"])["flags.acks-extras.castCard.rows.burn"];
    assert.deepEqual([row.type, row.count.value, row.formula, row.total, row.detail], ["damage", 2, "1d4", 4, "4"], "the damage roll's figures merge and nothing structural does");
  });
});

/** A cast card for one target, as `worldFor` and a press read it. */
const cardFor = (caster, spell, token, over = {}) => ({
  castId: "castX",
  spellUuid: spell.uuid,
  casterUuid: caster.uuid,
  mode: "normal",
  picks: {},
  save: SAVE,
  situational: null,
  casterLevel: { value: 7, source: "class" },
  casterTokenUuid: null,
  duration: { none: "noDuration" },
  rows: {},
  order: [],
  targets: { t1: { uuid: token.uuid, name: token.name, resist: null } },
  entries: { t1_burn: { state: "pending" } },
  ...over,
});

await ta("the relay recomputes the save with the caster's abilities, so a total only that formula can roll stands and one it cannot is refused", async () => {
  const caster = casterOf([tideweaver()]);
  const spell = spellOn(caster, [burn()]);
  const token = tokenOf();
  const card = cardFor(caster, spell, token);
  const world = await worldFor({ requestUserId: "p1", targetKey: "t1" }, { id: "m1", author: { id: "p1" } }, { card });
  assert.deepEqual([world.resist.min, world.resist.max], [-1, 18], "1d20 - 2");
  const bare = casterOf([]);
  const bareSpell = spellOn(bare, [burn()]);
  const bareWorld = await worldFor({ requestUserId: "p1", targetKey: "t1" }, { id: "m1", author: { id: "p1" } }, { card: cardFor(bare, bareSpell, token) });
  assert.deepEqual([bareWorld.resist.min, bareWorld.resist.max], [1, 20], "a caster with no ability throws against a bare die");
  const low = { kind: "save", category: "spell", formula: "1d20 - 2", total: -1, target: 14, baseTarget: 14, success: false, parts: [] };
  const sent = { ...card, targets: { t1: { ...card.targets.t1, resist: low } } };
  const asked = { requestUserId: "p1", messageId: "m1", targetKey: "t1", resist: low, entries: [{ rowKey: "burn", rolled: 3 }] };
  const check = (w) => checkApplyRequest(asked, { ...w, card: sent, message: { authorId: "p1" }, boundsOf: () => ({ min: 1, max: 4 }) });
  assert.deepEqual(check(world), { ok: true }, "a total below the bare die's floor stands with the abilities");
  assert.equal(check(bareWorld).refused, "badResist", "and is refused without them");
});

await ta("a recurring Save is rolled with the caster's abilities on it, and sent with the parts it rolled", async () => {
  const caster = casterOf([tideweaver()]);
  const choke = { key: "choke", type: "conditionGrant", conditions: ["afraid"], recur: "eachRound", recurAt: "casterTurn", recurSave: "cast", saveEffect: "negates", lasts: "duration" };
  const spell = spellOn(caster, [choke], { duration: { shape: "fixed", value: 1, unit: "minutes" } });
  const token = tokenOf();
  const card = cardFor(caster, spell, token, { entries: { t1_choke: { state: "pending" } } });
  const message = { id: "m2", flags: { "acks-extras": { castCard: card } } };
  emitted.length = 0;
  await pressRecurSave(message, { target: "t1", row: "choke" });
  assert.equal(emitted.length, 1, "one press goes to the GM's client");
  assert.equal(emitted[0].payload.resist.formula, "1d20 - 2");
  assert.deepEqual(emitted[0].payload.resist.parts.map((p) => [p.label, p.value]), [["Tideweaver", -2]]);
  const bare = casterOf([]);
  const bareSpell = spellOn(bare, [choke], { duration: { shape: "fixed", value: 1, unit: "minutes" } });
  emitted.length = 0;
  await pressRecurSave({ id: "m3", flags: { "acks-extras": { castCard: cardFor(bare, bareSpell, token, { entries: { t1_choke: { state: "pending" } } }) } } }, { target: "t1", row: "choke" });
  assert.equal(emitted[0].payload.resist.formula, "1d20", "a caster with no ability rolls the bare die");
});

/* ------------------------------------------------------------------ */
/*  The spell's own save modifier (the dialog's toggle)                */
/* ------------------------------------------------------------------ */

const OWN = { category: "spell", effect: "negates", modifier: flat(-3) };

t("the spell's own save modifier is one part named by the spell, only where the seat switched it on and the import read a figure at the level", () => {
  assert.deepEqual(spellSaveParts(OWN, { level: 5, applied: true, label: "Testbrine" }), [{ key: "spell:save", label: "Testbrine", value: -3 }], "added as written, so a penalty is negative");
  assert.deepEqual(spellSaveParts(OWN, { level: 5, applied: false, label: "Testbrine" }), [], "off, the toggle's default");
  assert.deepEqual(spellSaveParts({ category: "spell" }, { level: 5, applied: true, label: "Testbrine" }), [], "nothing imported, nothing added");
  const scaled = { modifier: { kind: "perLevel", base: 0, per: 1 } };
  assert.deepEqual(spellSaveParts(scaled, { level: null, applied: true, label: "x" }), [], "a figure per level waits for a level");
  assert.equal(spellSaveParts(scaled, { level: 4, applied: true, label: "x" })[0].value, modifierFigure({ value: scaled.modifier }, 4), "and is read at the level typed");
  assert.notEqual(modifierFigure({ value: scaled.modifier }, 4), modifierFigure({ value: scaled.modifier }, 6));
});

await ta("a cast rolls each target's save with the modifier only when the seat applied it, and the card says which", async () => {
  const caster = casterOf([]);
  const run = async (answer, save = OWN) => {
    const r = runDeps({ answer: { mode: "normal", picks: {}, ...answer }, caster, tokens: [tokenOf()] });
    await castSpellRun(spellOn(caster, [burn()], { save }), () => {}, r.deps);
    return r.calls.posts[0];
  };
  const applied = await run({ saveMod: true });
  assert.equal(applied.saveMod, true);
  assert.equal(Object.values(applied.targets)[0].resist.formula, "1d20 - 3");
  assert.deepEqual(Object.values(applied.targets)[0].resist.parts.map((p) => [p.label, p.value]), [["Testbrine", -3]]);
  const off = await run({ saveMod: false });
  assert.equal("saveMod" in off, false);
  assert.equal(Object.values(off.targets)[0].resist.formula, "1d20");
  const blank = await run({ saveMod: true }, { category: "spell", effect: "negates" });
  assert.equal("saveMod" in blank, false, "a spell with no imported modifier carries no toggle on its card");
  assert.equal(Object.values(blank.targets)[0].resist.formula, "1d20");
});

await ta("the relay recomputes the modifier from the spell where the card says it was applied, so the bounds agree with the roll", async () => {
  const caster = casterOf([]);
  const spell = spellOn(caster, [burn()], { save: OWN });
  const token = tokenOf();
  const on = await worldFor({ requestUserId: "p1", targetKey: "t1" }, { id: "m1", author: { id: "p1" } }, { card: cardFor(caster, spell, token, { saveMod: true }) });
  assert.deepEqual([on.resist.min, on.resist.max], [-2, 17], "1d20 - 3");
  const off = await worldFor({ requestUserId: "p1", targetKey: "t1" }, { id: "m1", author: { id: "p1" } }, { card: cardFor(caster, spell, token) });
  assert.deepEqual([off.resist.min, off.resist.max], [1, 20], "an unapplied modifier is not in the bounds");
});

/* ------------------------------------------------------------------ */
/*  Damage                                                            */
/* ------------------------------------------------------------------ */

/** An actor whose model asks the attack seam for a spell's damage, as core's builder does. */
const askingCaster = (items) => {
  const caster = casterOf(items);
  caster.system.getDamageModifiers = function (type) {
    return damageModifiersFor(this, type, [{ label: "core", value: 100 }]);
  };
  caster.system.parent = caster;
  return caster;
};

await ta("a spell's damage takes the abilities' parts: a perDie part by the dice of the scaled formula, a flat part once, and core's own answer for the kind stays out", async () => {
  const caster = askingCaster([tideweaver(), brinelore()]);
  const spell = spellOn(caster, [burn()]);
  const scaled = burn({ value: perLevel(1, 1) });
  const spec = await rowSpecOf(caster, spell, { castId: "c", casterLevel: { value: 5 } }, { row: scaled, key: "burn" });
  assert.equal(spec.formula, "5d4 + 5 + 3", "five dice, one a die, and the flat three");
  assert.deepEqual(spec.modifiers.map((m) => m.label), ["Tideweaver", "Brinelore"]);
  const small = await rowSpecOf(caster, spell, { castId: "c", casterLevel: { value: 2 } }, { row: scaled, key: "burn" });
  assert.equal(small.formula, "2d4 + 2 + 3", "the relay's card level is the one the dice are counted at");
});

await ta("a spell the abilities do not narrow to, a caster with none, and a weapon's own attack take nothing", async () => {
  const caster = askingCaster([tideweaver()]);
  const other = spellOn(caster, [burn()], { type: "evocation", schools: ["evocation"], elements: ["ember"] });
  assert.equal((await rowSpecOf(caster, other, { castId: "c", casterLevel: { value: 5 } }, { row: burn(), key: "burn" })).formula, "2d4");
  const bare = askingCaster([]);
  assert.equal((await rowSpecOf(bare, spellOn(bare, [burn()]), { castId: "c", casterLevel: { value: 5 } }, { row: burn(), key: "burn" })).formula, "2d4");
  const weapon = new FakeItem({ name: "Pole", type: "weapon", system: { damage: { base: { formula: "1d6" } } } }, { parent: caster });
  assert.equal(carrierOf(weapon), null);
  const given = [{ label: "x", value: 1 }];
  assert.equal(abilityDamageContributor.damage({ actor: caster, item: weapon }, "melee", given), given, "a weapon's damage is returned as it came");
  assert.deepEqual(abilityDamageContributor.carriers, ["damage"], "and only a spell carrier's damage is asked");
});

/* ------------------------------------------------------------------ */
/*  The invocation level on a card                                    */
/* ------------------------------------------------------------------ */

const rungs = (...pairs) => ({ kind: "conditional", on: "invocationLevel", breakpoints: pairs.map(([atLevel, value]) => ({ atLevel, value })) });

await ta("the relay reads the card's spell at the card's invocation level: the rows inside the range stand, and a figure keyed on the level reads at it", async () => {
  const caster = casterOf([]);
  const spell = spellOn(caster, [burn({ key: "low", invocationTo: 2 }), burn({ key: "high", invocationFrom: 3 }), burn({ key: "sure" })], { target: { model: "creature", count: rungs([3, 4]) } });
  const token = tokenOf();
  const req = { requestUserId: "p1", targetKey: "t1" };
  const message = { id: "m1", author: { id: "p1" } };
  const at3 = await worldFor(req, message, { card: cardFor(caster, spell, token, { invocationLevel: 3 }) });
  assert.deepEqual(at3.rows.map((r) => r.key), ["high", "sure"]);
  assert.equal(at3.inputs.itemCap, 4, "the target count reads at the card's level");
  const at1 = await worldFor(req, message, { card: cardFor(caster, spell, token, { invocationLevel: 1 }) });
  assert.deepEqual(at1.rows.map((r) => r.key), ["low", "sure"]);
  assert.equal(at1.inputs.itemCap, null, "below the first rung");
  const none = await worldFor(req, message, { card: cardFor(caster, spell, token) });
  assert.deepEqual(none.rows.map((r) => r.key), ["sure"], "a card with no level keeps only the rows no bound governs");
});

await ta("a recurring press reads the card's spell at its invocation level: the row bounded by it is found at the level and is no row without it", async () => {
  const caster = casterOf([]);
  const choke = { key: "choke", type: "conditionGrant", conditions: ["afraid"], recur: "eachRound", recurAt: "casterTurn", recurSave: "cast", saveEffect: "negates", lasts: "duration", invocationFrom: 3 };
  const spell = spellOn(caster, [choke], { duration: { shape: "fixed", value: 1, unit: "minutes" } });
  const token = tokenOf();
  const press = (over) => pressRecurSave({ id: "m4", flags: { "acks-extras": { castCard: cardFor(caster, spell, token, { entries: { t1_choke: { state: "pending" } }, ...over }) } } }, { target: "t1", row: "choke" });
  emitted.length = 0;
  await press({ invocationLevel: 3 });
  assert.equal(emitted.length, 1, "at its level the row is the press's");
  emitted.length = 0;
  await press({});
  assert.equal(emitted.length, 0, "with no level on the card the row stands at none and nothing is sent");
});

/* ------------------------------------------------------------------ */
/*  A target the spell leaves out, let in by a Judge                    */
/* ------------------------------------------------------------------ */

const CAPPED = { target: { model: "creature", hdCap: flat(4) } };
const REFUSED = { key: "hd", parts: [] };

/** @typedef {{targets: Record<string, {allowed?: {key: string}, resist?: {formula: string}|null}>, entries: Record<string, {state: string, instances?: object[]}>, allocation?: Record<string, Record<string, number>>}} ReadCard */

/** @typedef {{detail?: string, given?: string, actions: Array<{action: string, locked?: boolean}>}} ReadLine */

/** The first target's entry for a row, by its id. */
const entryOf = (/** @type {string} */ rowKey, /** @type {object} */ entry) => ({ [`t1_${rowKey}`]: entry });
const states = (/** @type {ReadCard} */ card) => Object.values(card.entries).map((e) => e.state);
const targetIn = (/** @type {ReadCard} */ card) => Object.values(card.targets)[0] ?? {};

/** The first line of a card's first section as a seat reads it. */
const lineFor = (/** @type {ReadCard} */ card, /** @type {boolean} */ judge) => {
  const view = /** @type {{sections: Array<{rows: ReadLine[]}>}} */ (castCardView(card, { isGM: judge, canPress: judge }, (key) => `${ROOT}${key}`));
  return /** @type {ReadLine} */ (view.sections[0]?.rows[0]);
};

/**
 * A chat message that keeps what is written on it, and the press of one of its buttons as a seat makes it.
 * @param {object} card
 * @param {string} id
 * @param {string} author
 */
function posted(card, id, author) {
  const held = { castCard: /** @type {ReadCard} */ (structuredClone(card)) };
  const flags = { "acks-extras": held };
  const write = (/** @type {Record<string, unknown>} */ at, /** @type {string[]} */ [key = "", ...rest], /** @type {unknown} */ value) => {
    if (rest.length) {
      at[key] ??= {};
      write(/** @type {Record<string, unknown>} */ (at[key]), rest, value);
    } else at[key] = value;
  };
  const update = (/** @type {Record<string, unknown>} */ change) => {
    for (const [path, value] of Object.entries(change)) if (path.startsWith("flags.")) write({ flags }, path.split("."), value);
    return Promise.resolve();
  };
  const message = { id, author: { id: author }, flags, update };
  const press = async (/** @type {string} */ type, /** @type {string} */ target) => {
    /** @type {Map<string, (event: object) => Promise<void>>} */
    const heard = new Map();
    const button = { dataset: { action: "magicCastAllow", target, row: "burn" }, addEventListener: heard.set.bind(heard) };
    const body = { innerHTML: "", querySelectorAll: (/** @type {string} */ selector) => (selector.startsWith(":is") ? [button] : []) };
    const render = /** @type {{renderChatMessageHTML?: (message: object, html: object) => void}} */ (hooked).renderChatMessageHTML;
    render?.(message, { nodeType: 1, querySelector: () => body });
    await heard.get(type)?.({ type, preventDefault: () => null, stopPropagation: () => null });
  };
  return { press, card: () => held.castCard };
}

await ta("a target a Judge let in takes the cast as any other and the card keeps why it was refused; a Player's answer lets nobody in", async () => {
  const caster = casterOf([]);
  const token = tokenOf(creature("6"));
  const cast = async (/** @type {boolean} */ isGM) => {
    const r = runDeps({ answer: { mode: "normal", picks: {}, allowed: [token.uuid] }, caster, tokens: [token], isGM });
    await castSpellRun(/** @type {Parameters<typeof castSpellRun>[0]} */ (/** @type {unknown} */ (spellOn(caster, [burn()], CAPPED))), () => null, r.deps);
    const { asked, posts } = /** @type {{asked: {gatesAt: (level: number) => Record<string, {affected: boolean}>}, posts: [ReadCard]}} */ (/** @type {unknown} */ (r.calls));
    return { card: posts[0], told: Object.values(asked.gatesAt(5)).map((g) => g.affected) };
  };
  const judged = await cast(true);
  const { allowed, resist } = targetIn(judged.card);
  assert.deepEqual([states(judged.card), allowed?.key, resist?.formula], [["pending"], "hd", "1d20"], "it rolls its save too");
  assert.deepEqual(judged.told, [false], "the window is still told that the spell leaves it out");
  const played = await cast(false);
  assert.deepEqual([states(played.card), targetIn(played.card).allowed], [["exempt"], undefined]);
});

await ta("on the card a Judge's right click lets a refused target in, and no left click and no Player's press does", async () => {
  const caster = { ...casterOf([]), isOwner: true };
  const card = cardFor(caster, spellOn(caster, [burn()], CAPPED), tokenOf(creature("6")), { rows: { burn: { type: "damage", key: "burn", total: 2, conditions: [] } }, order: ["burn"], entries: entryOf("burn", { state: "exempt", gate: REFUSED }) });
  const seen = posted(card, "m9", "p1");
  await seen.press("contextmenu", "t1");
  assert.deepEqual(states(seen.card()), ["exempt"], "a Player's right click");
  await holding(game.user, { isGM: true }, async () => {
    await seen.press("click", "t1");
    assert.deepEqual(states(seen.card()), ["exempt"], "a Judge's left click");
    const before = lineFor(seen.card(), true);
    assert.deepEqual([before.detail, before.actions.map((a) => [a.action, a.locked])], [`${ROOT}gate.hd`, [["magicCastAllow", true]]]);
    await seen.press("contextmenu", "t1");
    assert.deepEqual(states(seen.card()), ["applied"], "and it lands at once");
    const { allowed, resist } = targetIn(seen.card());
    assert.deepEqual([allowed?.key, resist?.formula], ["hd", "1d20"]);
    assert.equal(lineFor(seen.card(), false).given, `${ROOT}dialog.allowed`, "every seat reads that the Judge allowed it");
  });
});

await ta("a thrown row gives a target let in the throws no other was dealt, and none where all were", async () => {
  const caster = { ...casterOf([]), isOwner: true };
  const spell = spellOn(caster, [burn({ delivery: "melee", value: flat(3) })], CAPPED);
  const rows = { burn: { type: "damage", key: "burn", delivery: "melee", total: null, count: { value: 3 }, conditions: [] } };
  const token = tokenOf(creature("6"));
  await holding(game.user, { isGM: true }, async () => {
    for (const [dealt, state, held] of /** @type {Array<[Record<string, number>, string, number|undefined]>} */ ([[{ t2: 1 }, "throw", 2], [{ t2: 3, t3: 0 }, "exempt", undefined]])) {
      const seen = posted(cardFor(caster, spell, token, { rows, order: ["burn"], allocation: { burn: dealt }, entries: entryOf("burn", { state: "exempt", gate: REFUSED }) }), `m${state}`, "gm");
      await seen.press("contextmenu", "t1");
      const [entry] = Object.values(seen.card().entries);
      assert.deepEqual([entry?.state, entry?.instances?.length, seen.card().allocation?.["burn"]?.["t1"]], [state, held, held]);
    }
  });
});

await ta("a target let in at the cast stays let in for the turns the spell recurs on", async () => {
  const caster = casterOf([]);
  const choke = { key: "choke", type: "conditionGrant", conditions: ["afraid"], recur: "eachRound", recurAt: "casterTurn", recurSave: "cast", saveEffect: "negates", lasts: "duration" };
  const spell = spellOn(caster, [choke], { ...CAPPED, duration: { shape: "fixed", value: 1, unit: "minutes" } });
  const token = tokenOf(creature("6"));
  for (const allowed of [null, REFUSED]) {
    emitted.length = 0;
    const castCard = cardFor(caster, spell, token, { targets: { t1: { uuid: token.uuid, name: "Folk", resist: null, allowed } }, entries: entryOf("choke", { state: "pending" }) });
    await pressRecurSave({ id: "m4", flags: { "acks-extras": { castCard } } }, { target: "t1", row: "choke" });
    assert.equal(emitted.length, allowed ? 1 : 0);
  }
});

await ta("the relay believes a target let in on a Judge's card alone: a Player can edit the card that Player posted", async () => {
  const caster = { ...casterOf([]), testUserPermission: () => true };
  const token = tokenOf(creature("6"));
  const card = cardFor(caster, spellOn(caster, [burn()], CAPPED), token, { targets: { t1: { uuid: token.uuid, name: "Folk", resist: null, allowed: REFUSED } } });
  const reached = (/** @type {{id: string, isGM: boolean}} */ author) => holding(game, { users: { get: (/** @type {string} */ id) => ({ id, isGM: false }) } }, async () => {
    const { gateOf } = /** @type {{gateOf: (row: null) => {affected: boolean}}} */ (/** @type {unknown} */ (await worldFor({ requestUserId: "p1", targetKey: "t1" }, { id: "m5", author }, { card })));
    assert.equal(gateOf(null).affected, author.isGM);
  });
  await reached({ id: "gm", isGM: true });
  await reached({ id: "p1", isGM: false });
});

console.log(`\n${passed} cast ability wiring tests passed`);
