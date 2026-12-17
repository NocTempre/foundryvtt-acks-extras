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

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log(`ok   ${name}`); };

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
  passed++;
  console.log("ok   a layer's damage over a blank or a stated formula goes to the damage bonus and writes no die");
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

  /** A DialogV2 stand-in: the config it was built with, the nodes the code queries, and its listeners. */
  class FakeDialog {
    static async prompt() { prompts.push(1); return null; }
    constructor(config) {
      this.config = config;
      this.closed = false;
      this.listeners = {};
      this.face = { textContent: "" };
      this.button = { nodeType: 1, attrs: {}, querySelector: () => this.face, setAttribute: (k, v) => { this.button.attrs[k] = v; } };
      this.error = { nodeType: 1, hidden: true, textContent: "" };
      this.field = { nodeType: 1, attrs: {}, setAttribute: (k, v) => { this.field.attrs[k] = v; }, focus() {} };
      this.keep = config.content.includes('name="keep"') ? { nodeType: 1, matches: () => true, checked: false, addEventListener: (_t, fn) => { this.keep.onChange = fn; } } : null;
      const nodes = { 'button[data-action="attack"]': this.button, "[data-strike-error]": this.error, 'input[name="formula"]': this.field, 'input[name="keep"]': this.keep };
      this.element = { querySelector: (sel) => nodes[sel] ?? null };
      shown.push(this);
    }

    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    render() { for (const fn of this.listeners.render ?? []) fn(); return this; }
    async close() {
      if (this.closed) return;
      this.closed = true;
      for (const fn of this.listeners.close ?? []) fn();
    }

    /** What a press of Attack does: the button's callback reads the form, then the dialog's own submit runs. */
    async press(formula, { keep } = {}) {
      if (this.keep && keep !== undefined) { this.keep.checked = keep; this.keep.onChange(); }
      const elements = { formula: { value: formula }, keep: this.keep ? { checked: this.keep.checked } : undefined };
      const answer = await this.config.buttons[0].callback(null, { form: { elements } });
      await this.config.submit(answer, this);
    }
  }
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
        get: (name) => (name === "ruledata-import" ? { setOverride: async (...args) => { if (keepFails) throw new Error("refused"); kept.push(args); } } : null),
      },
    },
  };
  globalThis.CONFIG = {
    Item: {
      documentClass: class {
        constructor(data, options = {}) { Object.assign(this, data); this.parent = options.parent ?? null; }
        updateSource(patch) {
          for (const [path, value] of Object.entries(patch)) {
            const parts = path.split(".");
            let node = this;
            for (const part of parts.slice(0, -1)) node = node[part];
            node[parts.at(-1)] = value;
          }
        }
      },
    },
  };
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
    w.keep.onChange();
    assert.equal(w.face.textContent, "ACKS-EQUIPMENT.damagePrompt.save", "ticked, the button says it will save");
    assert.ok(w.button.attrs["data-tooltip-text"].startsWith("ACKS-EQUIPMENT.damagePrompt.saveTip"));
    w.keep.checked = false;
    w.keep.onChange();
    assert.equal(w.face.textContent, "ACKS-EQUIPMENT.damagePrompt.attack", "unticked, it reads Attack again");

    await w.press("1d3", { keep: false });
    assert.equal(await run, true, "attack once: the throw goes ahead");
    assert.equal(strike.system.damage.base.formula, "1d3", "with the typed die on this throw's weapon");
    assert.deepEqual(kept, [], "and nothing kept for the world");
    assert.equal(w.closed, true);
    passed++;
    console.log("ok   a seat that may modify world settings: the strike asks, refuses a non-die on the window, attacks once without keeping");
  }
  {
    const second = newStrike();
    const run = prepareDamageFormula({ weapon: second });
    await tick();
    const w = shown.at(-1);
    await w.press("2d4", { keep: true });
    assert.equal(await run, true);
    assert.deepEqual(kept, [["equipment", "unarmedStrike", { damage: "2d4" }, { sourceName: "unarmed strike prompt" }]], "ticked: the die is written as the world's override of the unarmed strike's damage");
    assert.equal(second.system.damage.base.formula, "2d4");
    passed++;
    console.log("ok   ticked: the die is kept as the world's override and carried on the throw");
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
    passed++;
    console.log("ok   a refused write is said on the screen and the attack goes ahead");
  }
  {
    const fourth = newStrike();
    const run = prepareDamageFormula({ weapon: fourth });
    await tick();
    await shown.at(-1).close();
    assert.equal(await run, false, "closing the window cancels the attack");
    assert.equal(fourth.system.damage.base.formula, "", "and writes nothing");
    passed++;
    console.log("ok   closing the window cancels the attack");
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
    passed++;
    console.log("ok   a seat without the permission: field and Attack only, nothing kept");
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
    w.keep.onChange();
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
    passed++;
    console.log("ok   an owner keeps the die on the character and the Judge is whispered the offer");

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
    passed++;
    console.log("ok   an owner who does not tick keeps nothing and sends nothing");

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
    passed++;
    console.log("ok   a refused character write is said and sends no offer");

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
    passed++;
    console.log("ok   with no Judge to tell, the character's die is still kept");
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
    passed++;
    console.log("ok   the strike rolls the character's own die first, and a garbage flag is none");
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

    // A Judge's seat, the world holding no die: the press is offered, and pressing writes the override.
    mayModify = true;
    const before = kept.length;
    let d = drawCard({ die: "2d4" });
    assert.equal(d.parts["[data-unarmed-offer-save]"].hidden, false, "the press is shown");
    assert.equal(d.parts["[data-unarmed-offer-result]"].hidden, true);
    await d.parts["[data-unarmed-offer-save]"].listeners.click({ preventDefault() {} });
    assert.deepEqual(kept.slice(before), [["equipment", "unarmedStrike", { damage: "2d4" }, { sourceName: "unarmed strike prompt" }]], "the press writes the world's override");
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
    passed++;
    console.log("ok   the offer card shows its press to a seat that can save, a line to one that cannot, and writes the override once");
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
    passed++;
    console.log("ok   a spell carrier is never asked for a formula");

    const plain = new CONFIG.Item.documentClass({ type: "weapon", name: "blank", system: { damage: { base: { formula: "" } } } });
    assert.equal(isUnarmedStrike(plain), false);
    assert.equal(await prepareDamageFormula({ weapon: plain }), false, "an ordinary blank weapon still asks, and a closed prompt cancels the attack");
    assert.equal(prompts.length, 1, "the stored-weapon prompt opened once");
    assert.equal(shown.length, windows, "not the strike's window");
    const copy = new CONFIG.Item.documentClass({ ...strike });
    assert.equal(isUnarmedStrike(copy), false, "a copy of the strike is an ordinary unsaved weapon and asks as one");
    assert.equal(isUnarmedStrike(null), false);
    passed++;
    console.log("ok   an ordinary blank weapon, a saved or an unsaved one, still asks as before");
  }
}

console.log(`\n${passed} passed`);
