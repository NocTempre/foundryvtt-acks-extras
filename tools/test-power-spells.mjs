// @ts-check
/**
 * A power that casts a spell, and the gear that shuts a caster out: what an
 * ability's rows make of a spell, the level and the form it is cast at, what a
 * press spends, and what a caster is told of what they have on. Every ability,
 * spell and figure is invented.
 *
 * Usage: node tools/test-power-spells.mjs
 */
import assert from "node:assert/strict";
import { passed, test as t, testAsync as ta } from "./suite.mjs";

/** @type {Record<string, unknown>} */
const world = /** @type {never} */ (globalThis);
world["foundry"] = { utils: { escapeHTML: (/** @type {unknown} */ s) => String(s) } };
/** @type {string[]} */
const told = [];
world["ui"] = { notifications: { warn: (/** @type {string} */ m) => told.push(m), info: (/** @type {string} */ m) => told.push(m) } };
world["Hooks"] = { once: () => null, on: () => null, off: () => null, callAll: () => null };
world["CONFIG"] = { Item: {} };
const say = (/** @type {string} */ key, /** @type {object | undefined} */ data) => (data ? `${key}|${JSON.stringify(data)}` : key);
world["game"] = { settings: { get: () => undefined }, i18n: { format: say, localize: (/** @type {string} */ key) => key }, time: { worldTime: 1000 }, user: { id: "p1", isGM: false, targets: new Set(), hasPermission: () => true }, users: [], items: [], packs: [] };
/** @type {Record<string, object>} */
const docs = {};
world["fromUuidSync"] = (/** @type {string} */ uuid) => docs[uuid] ?? null;
world["fromUuid"] = (/** @type {string} */ uuid) => Promise.resolve(docs[uuid] ?? null);

const { abilityPowers, powerOf } = await import("../scripts/magic/item-power.mjs");
const { carrierOf, itemSpell } = await import("../scripts/magic/item-spell.mjs");
const { castSpellRun } = await import("../scripts/magic/cast-spell.mjs");
const { castGateRun } = await import("../scripts/magic/cast-gate.mjs");
const { castGear } = await import("../scripts/magic/cast-gear.mjs");
const { formFacts, matchAbilities, spellFacts } = await import("../scripts/magic/cast-abilities.mjs");
const { casterLevel } = await import("../scripts/magic/cast-level.mjs");
const { useChips } = await import("../scripts/abilities/uses.mjs");

/** @typedef {Record<string, unknown>} Row */

const SPELL = "Item.brine";
docs[SPELL] = { name: "Testbrine", type: "spell", img: "", system: { lvl: 2 }, flags: { "acks-extras": { spell: { type: "tide", castingTime: { shape: "round" }, effects: [{ key: "calm", type: "detect", lasts: "instant" }, { key: "rage", type: "curse", lasts: "instant", reversed: true }] } } } };

/** @type {(effects: Row[], over?: Row) => ReturnType<typeof carrierOf>} An ability of a caster of the fifth level, with whatever else they hold. */
function ability(effects, { category = "classPower", others = [], ...over } = {}) {
  /** @type {Record<string, Record<string, unknown>>} */
  const flags = { "acks-extras": { extras: { category, effects } } };
  const item = { id: "a1", uuid: "Actor.c1.Item.a1", name: "Tidecall", type: "ability", img: "", isOwner: true, flags, getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => flags[scope]?.[key], update: () => Promise.resolve(null), parent: {} };
  const parent = { uuid: "Actor.c1", name: "Caster", type: "character", isOwner: true, items: [item, .../** @type {object[]} */ (others)], effects: [], system: { details: { level: 5 } }, getRollData: () => ({}), ...over };
  docs[parent.uuid] = parent;
  docs[item.uuid] = item;
  return carrierOf(Object.assign(item, { parent }));
}

const casts = (/** @type {Row} */ over = {}) => ({ type: "spellLike", spell: "Testbrine", spellRef: { uuid: SPELL }, frequency: "perDay", ...over });

/**
 * Cast an ability's one power.
 * @param {ReturnType<typeof ability>} item
 * @param {Row} [read] what the world says over the plain reading
 */
async function cast(item, read = {}) {
  const power = abilityPowers(item)[0];
  assert.ok(power);
  const spell = itemSpell(item, power);
  /** @type {{spends: number, asked: {modes?: string[], moment?: string} | null, cards: {mode: string, casterLevel: {value: number}, lines: string[]}[], notices: string[]}} */
  const calls = { spends: 0, asked: null, cards: [], notices: [] };
  const deps = {
    lookups: { byCookbookId: () => null, fromUuidSync: () => null },
    read: () => Promise.resolve({ actor: item.parent, tokens: [], casterToken: null, gaps: {}, statuses: [], capacity: null, level: { item: spell.level([]) }, ...read }),
    ask: (/** @type {never} */ ctx) => {
      calls.asked = ctx;
      return Promise.resolve({ picks: {} });
    },
    notify: () => null,
    notifyText: (/** @type {string} */ _level, /** @type {string} */ words) => calls.notices.push(words),
    adjustPool: () => Promise.resolve(null),
    castId: () => "castX",
    roll: () => 1,
    post: (/** @type {never} */ card) => {
      calls.cards.push(card);
      return Promise.resolve({ id: "m1", flags: { "acks-extras": { castCard: card } } });
    },
    apply: () => Promise.resolve({ ok: true }),
    record: () => Promise.resolve(null),
    throwRow: () => Promise.resolve(null),
    declare: { declare: () => Promise.resolve({ castId: "d1" }) },
    now: () => 10,
    isGM: () => false,
  };
  const spend = () => {
    calls.spends++;
    return Promise.resolve(true);
  };
  const result = await castSpellRun(/** @type {never} */ (spell), spend, /** @type {never} */ (deps), { event: /** @type {never} */ ({ type: "contextmenu", button: 2 }) });
  return { result, calls };
}

t("a row that names a spell's document is a power to cast it, under the key its uses are counted by", () => {
  const item = ability([casts(), casts({ frequency: "atWill", castingTime: "turn", reversed: true, spell: "Other brine" }), { type: "spellLike", spell: "name alone", frequency: "perDay" }, { type: "capability", frequency: "perDay" }]);
  assert.deepEqual(abilityPowers(item).map(({ key, activation, mode, spell }) => [key, activation, mode, spell]), [["perDaytestbrine", "spell", "normal", SPELL], ["atWillotherbrine", "turn", "reversed", SPELL]]);
  assert.equal(powerOf(item, "perDaytestbrine")?.ability, true, "a card finds it again by its address");
  assert.equal(abilityPowers(ability([casts({ spellRef: { uuid: SPELL, cookbookId: "def.spell.testbrine" } })]))[0]?.spell, "def.spell.testbrine", "an imported spell is named by the id a new import keeps");
});

t("a spell cast at will has its press beside the counted ones", () => {
  const item = ability([casts(), casts({ frequency: "atWill" })]);
  const chips = useChips(item.parent, item);
  assert.deepEqual(chips.map(({ key, out }) => [key, out]), [["perDaytestbrine", false], ["atWilltestbrine", false]]);
  assert.ok(chips.every(({ press }) => press.startsWith("ACKS-ABILITIES.uses.cast")));
});

t("a row whose count was never typed allows one use, and one the page alone states counts what is used", () => {
  const blank = { kind: "flat", flat: null, base: null, per: null, breakpoints: [] };
  const item = ability([casts({ value: blank }), casts({ frequency: "perWeek", value: { ...blank, flat: 3 } }), casts({ frequency: "printedFreq3", value: blank })]);
  assert.deepEqual(useChips(item.parent, item).map(({ text }) => text.split("|", 1)[0]), ["ACKS-ABILITIES.uses.left", "ACKS-ABILITIES.uses.left", "ACKS-ABILITIES.uses.used"]);
});

t("it is cast at the higher of its holder's level and the lowest that casts the spell", () => {
  const item = ability([casts()]);
  const power = abilityPowers(item)[0];
  assert.ok(power);
  const classes = [{ system: { casting: [{ spellLevels: [{ ref: SPELL, level: 2 }], slots: [{ atLevel: 9, s2: 1 }] }] } }];
  assert.deepEqual([casterLevel({ item: itemSpell(item, power).level([]) }).value, casterLevel({ item: itemSpell(item, power).level(classes) }).value], [5, 9]);
});

await ta("the cast spends one use, adds what the caster's other abilities add, and offers the ability's own form alone", async () => {
  const lore = { id: "l", name: "Tidelore", type: "ability", effects: [], flags: { "acks-extras": { cookbook: { id: "def.prof.tidelore" }, extras: { effects: [{ type: "spellcastingMod", target: "casterLevel", value: 2, schools: ["tide"] }] } } } };
  const { result, calls } = await cast(ability([casts({ reversed: true })], { others: [lore] }));
  assert.deepEqual([result.ok, calls.spends, calls.asked?.modes, calls.cards[0]?.mode, calls.cards[0]?.casterLevel.value], [true, 1, ["reversed"], "reversed", 7]);
});

await ta("what adds to its holder's level counts from that level, and never lifts the lowest that casts the spell", async () => {
  const lore = { id: "l", name: "Tidelore", type: "ability", effects: [], flags: { "acks-extras": { cookbook: { id: "def.prof.tidelore" }, extras: { effects: [{ type: "spellcastingMod", target: "casterLevel", value: 2, schools: ["tide"] }] } } } };
  const at = async (/** @type {number} */ level) => (await cast(ability([casts()], { others: [lore], system: { details: { level } } }), { level: { item: { lowest: 5, bonus: 0, own: level } } })).calls.cards[0]?.casterLevel.value;
  assert.deepEqual([await at(1), await at(4), await at(6)], [5, 6, 8]);
});

t("a healing spell cast reversed counts as a death spell too, and as nothing more in its own form", () => {
  const row = { spec: { type: "spellcastingMod", target: "casterLevel", schools: ["death"] }, value: 2, name: "Gravelore" };
  const healing = { type: "spell", name: "Mend", flags: { "acks-extras": { spell: { type: "healing" } } } };
  const matched = (/** @type {string} */ mode) => matchAbilities([row], healing, { has: [], facts: formFacts(spellFacts(healing), mode) }).casterLevel.length;
  assert.deepEqual([matched("normal"), matched("reversed")], [0, 1]);
});

await ta("a power cast as the spell is declared in a fight and an action is not", async () => {
  const fight = { combat: { id: "f1", round: 1, started: true, combatant: null, turns: [] }, combatant: { id: "k1", initiative: null, flags: {} } };
  const spell = await cast(ability([casts()]), fight);
  const act = await cast(ability([casts({ castingTime: "action" })]), fight);
  assert.notEqual(spell.calls.asked?.moment, "free");
  assert.equal(act.calls.asked?.moment, "free");
});

await ta("gear the class can't use is told and written on the card, and the cast goes on for a player", async () => {
  const { result, calls } = await cast(ability([casts()]), { gear: { notice: "too heavy", tip: "XX 1" } });
  assert.deepEqual([result.ok, calls.spends, calls.notices, calls.cards[0]?.lines[0]], [true, 1, ["too heavy"], "too heavy"]);
});

t("a caster is warned of a suit past their training, and never one within it or a creature", () => {
  const suit = { id: "s", name: "Shellmail", type: "armor", system: { equipped: true, type: "heavy" }, flags: {}, effects: [], getFlag: () => null };
  const wearer = (/** @type {string} */ most, type = "character") => ability([], { others: [suit], type, flags: {}, getFlag: (/** @type {string} */ _s, /** @type {string} */ key) => (key === "armorMax" ? most : null) }).parent;
  assert.match(castGear(wearer("light"))?.notice ?? "", /gear\.worn.*Shellmail/u);
  assert.deepEqual([castGear(wearer("heavy")), castGear(wearer("light", "monster"))], [null, null]);
});

await ta("a spell with no rows of its own is warned of the gear too, and cast", async () => {
  /** @type {string[]} */
  const said = [];
  const actor = { items: [], system: { spells: {}, details: { level: 1 } }, isOwner: true };
  const spell = { type: "spell", name: "Plain", flags: { "acks-extras": { spell: { lists: [{ source: "ink", level: 1 }] } } }, system: { lvl: 1, cast: 0 }, parent: actor };
  const klass = { system: { casting: [{ key: "ink", label: "ink", kind: "vancian", slots: [{ atLevel: 1, s1: 2 }] }] } };
  const deps = { classFor: () => klass, pools: () => [], adjustPool: () => null, isGM: () => false, notify: () => null, gear: () => ({ notice: "too heavy", tip: "" }), notifyText: (/** @type {string} */ _l, /** @type {string} */ words) => said.push(words) };
  const result = await castGateRun(/** @type {never} */ (spell), {}, () => Promise.resolve(true), /** @type {never} */ (deps));
  assert.deepEqual([result.ok, said], [true, ["too heavy"]]);
});

console.log(`\n${passed} power spell tests passed`);
