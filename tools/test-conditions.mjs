// @ts-check
/**
 * What a condition does to a throw, an Armor Class, a speed and an action
 * (`scripts/lib/conditions.mjs`, RR 265, 294-303 and 507-515). Every figure
 * below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { acMath, attackBars, attackMath, conditionSet, endingAt, endingAtTurn, forbiddenBy, lostTo, rollMath, speedMath, spentBy } from "../scripts/lib/conditions.mjs";
import { passed, test as t } from "./suite.mjs";

const VALUES = {
  "berserk": { attack: 7 },
  "blessed": { all: 4 },
  "blinded": { surprise: -3, proficiency: -5, speedFactor: 0.2 },
  "clambering": { attack: 6, against: -8 },
  "countercharging": { attack: 3 },
  "cover-waist-high": { against: -3, blast: 3 },
  "cover-chest-high": { against: -9, blast: 9 },
  "defending": { melee: 5, thrown: 6, missile: 7, blast: 8 },
  "faltering": { all: -6 },
  "hidden": { against: -11 },
  "incapacitated": { speedFactor: 0.7 },
  "queasy": { all: -7 },
  "restrained": { perCause: -2 },
  "shaken": { all: -4 },
  "vulnerable": { against: 5 },
};
const on = (/** @type {string[]} */ ...statuses) => ({ statuses });
const has = (/** @type {string[]} */ ...statuses) => [...conditionSet(statuses)].toSorted((a, b) => a.localeCompare(b));
const termsOf = (/** @type {Parameters<typeof attackMath>[0]} */ attack) => Object.fromEntries(attackMath({ values: VALUES, ...attack }).terms.map((term) => [term.condition, term.value]));
const stops = (/** @type {string} */ id) => ["attack", "cast", "move", "speak"].filter((act) => forbiddenBy(conditionSet([id]), /** @type {never} */ (act)).length);

t("a condition brings what it implies, and those bring theirs", () => {
  assert.deepEqual(has("charging"), ["charging", "disordered"]);
  assert.deepEqual(has("paralyzed"), ["helpless", "mute", "paralyzed", "vulnerable"]);
  assert.deepEqual(has("unconscious"), ["blinded", "deafened", "helpless", "mute", "unconscious", "vulnerable"]);
  assert.deepEqual(has("mesmerized"), ["mesmerized", "mute"], "a mesmerized creature can still defend itself");
  assert.deepEqual(has("underfed"), ["hungry", "underfed"]);
  for (const id of ["cowering", "drowning", "grabbed", "helpless", "prone", "restrained", "stuck", "surprised", "webbed", "wrestled"]) assert.ok(has(id).includes("vulnerable"), id);
  for (const id of ["choking", "frightened", "disordered"]) assert.ok(!has(id).includes("vulnerable"), id);
});

t("berserk and infuriated shut fear out, with all that came with it, and never check morale", () => {
  assert.deepEqual(has("berserk", "cowering", "faltering", "frightened"), ["berserk"]);
  assert.deepEqual(has("infuriated", "cowering", "frightened"), ["infuriated"]);
  assert.deepEqual(has("blinded", "beholding"), ["blinded"]);
  assert.deepEqual([rollMath("morale", on("berserk"), VALUES).exempt, rollMath("morale", on("infuriated"), VALUES).exempt, rollMath("morale", on("shaken"), VALUES).exempt], [["berserk"], ["infuriated"], []]);
});

t("each condition stops its own actions", () => {
  const every = ["attack", "cast", "move", "speak"];
  assert.deepEqual(["choking", "cowering", "drowning", "helpless", "mesmerized", "paralyzed", "surprised", "unconscious"].map(stops), Array.from({ length: 8 }, () => every));
  assert.deepEqual(["grabbed", "stuck", "wrestled"].map(stops), Array.from({ length: 3 }, () => ["attack", "cast", "move"]));
  assert.deepEqual([stops("frightened"), stops("restrained"), stops("infuriated"), stops("charging")], [["attack", "cast", "speak"], ["move"], ["speak"], []]);
  assert.deepEqual(["forceMarch", "naturalHealing"].map((act) => forbiddenBy(conditionSet(["underfed"]), /** @type {never} */ (act))), [["underfed"], ["underfed"]]);
});

t("a blinded creature fights hand to hand and shoots nothing", () => {
  assert.deepEqual(attackBars(["blinded"]).left, ["melee"]);
  assert.equal(attackBars(["blinded"], { requested: "missile" }).refused, true);
  assert.equal(attackBars(["blinded"], { requested: "melee" }).refused, false);
  assert.deepEqual(attackBars(["grabbed"]).left, []);
});

t("a blinded creature is slowed, and its sight throws wait on the Judge", () => {
  assert.equal(speedMath(on("blinded"), VALUES).factor, 0.2);
  assert.equal(speedMath(on("blinded", "incapacitated"), VALUES).factor, 0.2, "the slowest share counts, once");
  assert.equal(rollMath("surprise", on("blinded"), VALUES).total, -3);
  const sight = rollMath("throw", on("blinded"), VALUES);
  assert.deepEqual([sight.total, sight.pending], [0, [{ condition: "blinded", value: -5, when: "sight" }]]);
});

t("the attacker's own conditions reach the attacks they name", () => {
  assert.deepEqual(termsOf({ attacker: on("berserk"), kind: "thrown" }), { berserk: 7 });
  assert.deepEqual(termsOf({ attacker: on("berserk") }), {}, "the system's own effect carries the melee figure");
  assert.deepEqual(termsOf({ attacker: on("countercharging") }), { countercharging: 3 });
  assert.equal(rollMath("throw", on("queasy"), VALUES).total, -7);
});

t("each further cause of restraint costs an attack, and the first costs none", () => {
  assert.deepEqual(termsOf({ attacker: on("restrained") }), {});
  assert.deepEqual(termsOf({ attacker: { ...on("restrained"), counts: { restrained: 4 } } }), { restrained: -6 });
});

t("blessed and shaken weigh on morale, and on a save only against fear", () => {
  for (const [id, value] of /** @type {const} */ ([["blessed", 4], ["shaken", -4]])) {
    assert.equal(rollMath("morale", on(id), VALUES).total, value);
    assert.deepEqual(rollMath("save", on(id), VALUES).pending, [{ condition: id, value, when: "fear" }]);
  }
});

t("faltering weighs only against its source", () => {
  const scared = { ...on("faltering"), sources: { faltering: ["Actor.ogre"] } };
  assert.deepEqual(termsOf({ attacker: scared, target: { id: "Actor.ogre", ...on() } }), { faltering: -6 });
  assert.deepEqual(termsOf({ attacker: scared, target: { id: "Actor.rat", ...on() } }), {});
  assert.deepEqual(rollMath("save", scared, VALUES).pending, [{ condition: "faltering", value: -6, when: "source" }]);
});

t("a climber on a creature's back finds it vulnerable, and is hard for it to strike", () => {
  const climber = { id: "Actor.elf", ...on("clambering"), sources: { clambering: ["Actor.ogre"] } };
  const ogre = { id: "Actor.ogre", ...on() };
  const rat = { id: "Actor.rat", ...on() };
  assert.deepEqual(termsOf({ attacker: climber, target: ogre }), { clambering: 6, vulnerable: 5 });
  assert.deepEqual(termsOf({ attacker: ogre, target: climber }), { clambering: -8 });
  assert.deepEqual([termsOf({ attacker: climber, target: rat }), termsOf({ attacker: rat, target: climber })], [{}, {}]);
});

t("a melee attack on a helpless creature hits by itself from the same size or larger", () => {
  const hit = (/** @type {number | null} */ attackerSize, /** @type {"melee" | "missile"} */ kind = "melee") => attackMath({ attacker: on(), target: on("paralyzed"), kind, attackerSize, targetSize: 3, values: VALUES }).autoHit;
  assert.deepEqual([hit(3), hit(4), hit(2), hit(null), hit(3, "missile")], ["helpless", "helpless", null, null, null]);
});

t("a hidden creature is out of sight of missiles, hard to strike by hand, and found once it strikes or moves", () => {
  assert.deepEqual(attackMath({ attacker: on(), target: on("hidden"), kind: "missile", values: VALUES }).shielded, ["hidden"]);
  assert.deepEqual(termsOf({ attacker: on(), target: on("hidden") }), { hidden: -11 });
  assert.deepEqual([spentBy(["hidden", "sneaking"], "attack"), spentBy(["hidden", "sneaking"], "moved")], [["hidden", "sneaking"], ["hidden"]]);
});

t("cover weighs on missiles and thrown weapons and helps a Blast save, the better grade alone", () => {
  const behind = on("cover-waist-high", "cover-chest-high");
  assert.deepEqual([termsOf({ attacker: on(), target: on("cover-waist-high"), kind: "missile" }), termsOf({ attacker: on(), target: behind, kind: "thrown" }), termsOf({ attacker: on(), target: behind })], [{ "cover-waist-high": -3 }, { "cover-chest-high": -9 }, {}]);
  const save = (/** @type {"blast" | "death"} */ kind, /** @type {string[]} */ ...ids) => rollMath("save", on(...ids), VALUES, { save: kind }).total;
  assert.deepEqual([save("blast", "cover-waist-high"), save("blast", "cover-waist-high", "cover-chest-high"), save("death", "cover-chest-high")], [3, 9, 0]);
});

t("defending helps in melee, and against the rest only behind a shield", () => {
  const guard = (/** @type {boolean} */ shield) => ({ ...on("defending"), shield });
  const ac = (/** @type {boolean} */ shield) => /** @type {const} */ (["melee", "thrown", "missile"]).map((kind) => acMath(guard(shield), VALUES, { kind }).total);
  assert.deepEqual([ac(true), ac(false)], [[5, 6, 7], [5, 0, 0]]);
  assert.deepEqual(rollMath("save", guard(false), VALUES, { save: "blast" }).pending, [], "with no shield there is nothing to ask");
  assert.equal(rollMath("save", guard(true), VALUES, { save: "blast" }).total, 8);
  assert.deepEqual(termsOf({ attacker: on(), target: guard(false) }), { defending: -5 }, "on the attack it is the target's gain");
  assert.equal(acMath({ ...on("defending", "casting"), shield: true }, VALUES, { kind: "melee" }).total, 0, "declaring a spell gives it up");
});

t("a state ends at its own moment: a fight's end, its creature's next turn, or its giver's", () => {
  assert.deepEqual(endingAt(["berserk", "charging", "prone"], "combat"), ["berserk"]);
  const held = ["berserk", "charging", "defending", "disordered"];
  assert.deepEqual(endingAtTurn(held, { self: "me", acting: "me" }), ["charging", "defending", "disordered"]);
  assert.deepEqual(endingAtTurn(held, { self: "me", acting: "ally" }), []);
  assert.deepEqual(endingAtTurn(held, { self: "me", acting: "ally", givers: { defending: "ally" } }), ["defending"]);
});

t("a spell being cast is lost to a wound or a failed save, and sleep to a touch", () => {
  assert.deepEqual([lostTo(["casting", "slumbering"], "damage"), lostTo(["casting", "slumbering"], "save"), lostTo(["casting", "slumbering"], "moved")], [["casting", "slumbering"], ["casting"], ["slumbering"]]);
});

t("a figure not imported is named and adds nothing", () => {
  const blank = attackMath({ attacker: on("countercharging"), target: on("prone"), values: {} });
  assert.deepEqual([blank.terms, blank.unpriced.toSorted((a, b) => a.localeCompare(b))], [[], ["countercharging", "vulnerable"]]);
});

console.log(`conditions: ${passed} assertions passed`);
