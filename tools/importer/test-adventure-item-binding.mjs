/**
 * An item a book introduces, read beside its prose
 * (`adventure-item-binding.mjs`): the place it is worn, its stated price and
 * its magic mark. Every paragraph here is invented: no PDFs, no Foundry.
 */
import assert from "node:assert/strict";
import { throwWorld } from "../foundry-mock.mjs";
import { passed as n, test as t } from "../suite.mjs";

throwWorld();
const { adventureItemEffects, adventureItemShape, wornPlaceIn, priceStatedIn, isCraftedIn } = await import("../../scripts/importer/adventure-item-binding.mjs");
const { materializeEffects } = await import("../../scripts/importer/executor.mjs");
const { electableEffects, scopedRows } = await import("../../scripts/equipment/attack-mods.mjs");

/* ---------------- where it is worn ---------------- */

t("a thing wrapped around the palms is handwear", () => {
  assert.equal(wornPlaceIn("Wrapped around the palms, these cloths steady the wearer's grip. Cost: 40 gp and 1 week to craft"), "hands");
});

t("a thing worn around the wrists is handwear, by the earliest place named", () => {
  assert.equal(wornPlaceIn("Worn around the wrists, these bands warm the wearer's hands and feet alike."), "hands");
});

t("a belt, a sash and a bandolier are belt-worn", () => {
  assert.equal(wornPlaceIn("When worn, this belt tightens on its own."), "belt");
  assert.equal(wornPlaceIn("When worn, this bandolier holds six vials."), "belt");
  assert.equal(wornPlaceIn("A sash the wearer ties at the waist."), "belt");
});

t("a thing tied to a tail is worn, at no capped place, whatever the wearer later does with a hand", () => {
  assert.equal(wornPlaceIn("A ribbon that can only be tied around the tail of a creature. The wearer may hand it on."), "worn");
});

t("a bell the wearer rings is not a ring", () => {
  assert.equal(wornPlaceIn("A bell attached to the tail. Once a day the wearer rings it."), "worn");
  assert.equal(wornPlaceIn("A band worn on a finger."), "ring");
});

t("the other places answer to their own words", () => {
  assert.equal(wornPlaceIn("Boots worn on the feet."), "feet");
  assert.equal(wornPlaceIn("A circlet worn on the brow."), "head");
  assert.equal(wornPlaceIn("An amulet hung at the throat."), "neck");
  assert.equal(wornPlaceIn("A cloak draped over the shoulders."), "shoulders");
});

t("a wearing clause with no place named is worn", () => {
  assert.equal(wornPlaceIn("While worn, the charm hums softly."), "worn");
});

t("a thing nobody wears has no place", () => {
  assert.equal(wornPlaceIn("When ingested by a beast, it must save. Cost: 1 sp per dose"), null);
  assert.equal(wornPlaceIn("A wand of ash. Cost: 900 gp and 1 month to craft"), null);
  assert.equal(wornPlaceIn(""), null);
  assert.equal(wornPlaceIn(null), null);
});

/* ---------------- the price ---------------- */

t("a cost line is read in gp, with thousands separators", () => {
  assert.equal(priceStatedIn("Cost: 5,000 gp and 1 month to craft"), 5000);
  assert.equal(priceStatedIn("Cost 12gp"), 12);
  assert.equal(priceStatedIn("Cost: 2.5 gp"), 2.5);
});

t("silver and copper prices are read as fractions of a gp", () => {
  assert.equal(priceStatedIn("Cost: 5 sp per dose"), 0.5);
  assert.equal(priceStatedIn("Cost: 25 cp"), 0.25);
});

t("no cost line, no price", () => {
  assert.equal(priceStatedIn("A gift; it is never sold."), null);
  assert.equal(priceStatedIn("It costs the wearer a hit point a day."), null);
});

/* ---------------- the magic mark ---------------- */

t("a crafting time marks a made magic item; a dose carries none", () => {
  assert.equal(isCraftedIn("Cost: 5,000 gp and 1 month to craft"), true);
  assert.equal(isCraftedIn("Crafting time: six weeks."), true);
  assert.equal(isCraftedIn("Cost: 1 sp per dose"), false);
});

/* ---------------- the shape, whole ---------------- */

t("the shape carries the three answers together", () => {
  assert.deepEqual(adventureItemShape("Worn around the wrists, these bands warm the hands. Cost: 1,250 gp and 2 months to craft"), { slot: "hands", cost: 1250, magic: true });
  assert.deepEqual(adventureItemShape("When ingested, it soothes. Cost: 5 sp per dose"), { slot: null, cost: 0.5, magic: false });
  assert.deepEqual(adventureItemShape("A plain cup."), { slot: null, cost: null, magic: false });
});

/* ---------------- what the page prints beside the item's own figures ---------------- */

/** @type {(value: unknown) => never} */
const invented = (value) => /** @type {never} */ (value);

t("a bonus against some foes counts what it adds over the weapon's own, on that weapon alone and only when elected", () => {
  const pattern = "blade \\+(\\d+), \\+(\\d+) against ([^.]+)\\.";
  const specs = ["attackThrow", "damage"].map((target) => ({ type: "modifier", target, attackScope: "weapon", from: { pattern, group: 2, lessGroup: 1 }, conditionFrom: { pattern, group: 3 } }));
  const rows = materializeEffects(specs, ["A blade +2, +7 against tin geese. It hums."]);
  const [made, ...more] = adventureItemEffects({ effectsFrom: "recipe", fields: { effects: rows } }, { id: "tst.item1", name: "Blade", img: "" });
  assert.equal(more.length, 0);
  const [blade, club] = ["w1", "w2"].map((id) => invented({ id, name: id, type: "weapon", flags: {}, system: {} }));
  const actor = invented({ type: "monster", items: [], appliedEffects: [{ ...made, id: "e1", active: true, parent: blade }] });
  const elected = new Set(["e1"]);
  assert.deepEqual(electableEffects(actor, blade, "melee").map((e) => [e.id, e.condition]), [["e1", "tin geese"]]);
  assert.deepEqual(electableEffects(actor, club, "melee"), []);
  for (const side of ["attack", "damage"]) {
    assert.deepEqual(scopedRows(actor, blade, "melee", side, elected).map((r) => r.value), [5]);
    assert.deepEqual([scopedRows(actor, blade, "melee", side), scopedRows(actor, club, "melee", side, elected)], [[], []]);
  }
});

t("an item's own power reads its name, its time and every row's figure and words", () => {
  const from = [["duration.dice", "for (\\d+)"], ["duration.unit", "for \\d+ (\\w+)"], ["effects.1.roll", "takes (\\d+d\\d+)"], ["effects.0.note", "(It smells[^.]+)"]].map(([into, pattern]) => ({ into: `extras.${into}`, pattern }));
  const spec = { field: "power", key: "one", nameFrom: { pattern: "(\\w+): a jar" }, extras: { duration: { shape: "dice" }, effects: [{ key: "a" }, { key: "b" }] }, from };
  /** @type {unknown} */
  const read = materializeEffects([spec], ["Puce: a jar. It smells of rain for 4 rounds. All take cover or takes 2d4."]);
  const [power] = /** @type {{name: string, extras: object}[]} */ (read);
  assert.deepEqual([power.name, power.extras], ["puce", { duration: { shape: "dice", dice: "4", unit: "rounds" }, effects: [{ key: "a", note: "it smells of rain for 4 rounds" }, { key: "b", roll: "2d4" }] }]);
});

console.log(`\n${n} adventure-item binding checks passed`);
