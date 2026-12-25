/**
 * bindEquipment ↔ the EQUIPMENT ROOT.
 *
 * The equipment feature owns that root (`equipmentClass(name)`, imported
 * statically by the importer); this test checks that bindEquipment consumes
 * it — a torch imports as a carried light STACK (a bundle; it becomes a
 * weapon only when readied), a flask of holy water as a thrown splash weapon,
 * a lantern as a light-bearing item. The root is the real classifier, so no
 * RAW value is baked here; the root supplies them.
 */
import { bindEquipment, pricedDoc, withCapacity, withDays, withVessel } from "../../scripts/importer/importing.mjs";
import { useWeaponFixture, FIXTURE_ROWS } from "../weapon-fixture.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

// The equipment root reads the weapon rows through the seam; these are invented.
useWeaponFixture();

const MODULE_ID = "acks-extras";
const mk = (name, group) => ({ name, cite: "p.1", meta: group ? { group } : {} });

// --- The root is the real classifier (scripts/equipment/profiles.mjs) --------

const torch = bindEquipment(mk("Torch"), { fields: {} }, "def.equip.torch");
check("torch imports as a carried STACK (item), not a wielded weapon", torch.type === "item");
check("torch keeps a quantity (a bundle you carry)", torch.system.quantity === 1);
check("torch is a light source (flagged)", torch.flags["acks-extras"].light === true);
// The 1d4 lives on the readied weapon-torch (the equipment feature's prepareTorch), never
// on the bundle — a stack is not a weapon and carries no damage die.
check("torch stack carries no damage die", torch.system.damage === undefined);

const hw = bindEquipment(mk("Holy Water"), { fields: {} }, "def.equip.holywater");
check("holy water upgrades to a weapon of the row's die", hw.type === "weapon" && hw.system.damage.base.formula === FIXTURE_ROWS.holywater.damage);

const lantern = bindEquipment(mk("Lantern"), { fields: {} }, "def.equip.lantern");
check("a lantern stays an item", lantern.type === "item");
check("a lantern is flagged a light source", lantern.flags["acks-extras"].light === true);

// A page-extracted value still wins over the root's fallback (weapon-class gear).
const hwPaged = bindEquipment(mk("Holy Water"), { fields: { damage: "2d4" } }, "def.equip.holywater");
check("an extracted damage overrides the root fallback", hwPaged.system.damage.base.formula === "2d4");

// A real weapon-group entry is unaffected by the root (already a weapon).
const sword = bindEquipment(mk("Sword", "weapon"), { fields: { damage: "1d6", melee: true } }, "def.equip.sword");
check("a register weapon still binds as a weapon", sword.type === "weapon" && sword.system.damage.base.formula === "1d6");

// --- The JJ shield FORMS: base items, not differences applied to one ----------
// Each is a shield you buy, so it carries the ordinary AC and encumbrance its
// own passage states; which carry states that AC applies in is the overlay's,
// and the form it reads is named in the extras scope.
const shield = (name, variant) => ({ name, cite: "JJ p.407", meta: { category: "equipment", group: "shield", shieldVariant: variant } });

const kite = bindEquipment(shield("Kite Shield", "kite"), { fields: { values: [{ field: "aac", amount: 1 }, { field: "weight6.stone", amount: 2 }] } }, "def.equip.shieldKite");
check("a shield form binds as armour of type shield", kite.type === "armor" && kite.system.type === "shield");
check("its AC is the number the page stated", kite.system.ac.value === 1);
check("an encumbrance printed in stone converts to sixths", kite.system.weight6 === 12);
check("the form is named where acks-extras reads it", kite.flags["acks-extras"].shieldVariant === "kite");
check("no price is invented for a form the book does not price", kite.system.cost === undefined);

const buckler = bindEquipment(shield("Buckler", "buckler"), { fields: { values: [{ field: "weight6.item", amount: 1 }] } }, "def.equip.shieldBuckler");
check("an encumbrance printed in ITEMS is already sixths", buckler.system.weight6 === 1);
check("a locator that did not match leaves the field absent", buckler.system.ac === undefined);

// --- A container's capacity: the grid row's label states it, the import writes it --
// A price row no entry claims becomes an item; the capacity its label states
// (INVENTED figures here) rides the item's gear flag, and the import's stamp
// records the figure the page gave so a surface can tell it from a typed one.
const crate = pricedDoc({ name: "Crate (holds 9 stone)", cost: 1, weight6: 6, section: "", capacity: 9 }, "def.priced.crate", "RR p. 1");
check("a priced row that states a capacity writes it to the gear flag", crate.flags[MODULE_ID].gear.capacity === 9);
check("and records the figure the page gave in the import's stamp", crate.flags[MODULE_ID].cookbook.read.capacity === 9);
const rope = pricedDoc({ name: "Rope", cost: 1, weight6: 6, section: "", capacity: null }, "def.priced.rope", "RR p. 1");
check("a row that states none writes no gear flag and no read stamp", rope.flags[MODULE_ID].gear === undefined && rope.flags[MODULE_ID].cookbook.read === undefined);
const nothing = pricedDoc({ name: "Crate (holds 0 stone)", cost: 1, weight6: 6, section: "", capacity: 0 }, "def.priced.crate0", "RR p. 1");
check("a row that states a capacity of nothing writes it: nothing is a figure, not an absence", nothing.flags[MODULE_ID].gear.capacity === 0 && nothing.flags[MODULE_ID].cookbook.read.capacity === 0);
// A rebuild writes the page's capacity back onto an item the importer made, under the id it holds.
const { REPAIR } = await import("../../scripts/importer/refresh.mjs");
check("a rebuild repairs the gear flag of an imported equipment entry and of a price row's item", REPAIR.equipment.flags.includes("gear") && REPAIR.priced.flags.includes("gear"));
const sized = { flags: { [MODULE_ID]: { cookbook: { id: "x" }, gear: { slots: ["back"] } } } };
withCapacity(sized, 4);
const sizedFlags = sized.flags[MODULE_ID];
check("a capacity joins the gear flag's other keys and the stamp's identity",
  sizedFlags.gear.capacity === 4 && sizedFlags.gear.slots[0] === "back" && sizedFlags.cookbook.id === "x" && sizedFlags.cookbook.read.capacity === 4);
// The plan a rebuild writes: the page's figure over a stored one, the stored declaration's other keys untouched.
const { refreshPlan } = await import("../../scripts/importer/refresh.mjs");
const stored = { type: "item", name: "Crate", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "x", read: { capacity: 9 } }, gear: { slots: ["back"], holds: true, capacity: 99 } } } };
const rebuilt = { type: "item", name: "Crate", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "x", read: { capacity: 4 } }, gear: { holds: true, capacity: 4 } } } };
const written = refreshPlan(stored, rebuilt, REPAIR.priced).update.flags?.[MODULE_ID];
check("a rebuild writes the page's capacity over a stored one and leaves the declaration's other keys out of the write", written?.gear?.capacity === 4 && written.cookbook.read.capacity === 4 && !("slots" in written.gear));
const nothingStated = { type: "item", name: "Crate", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "x" } } } };
check("a build that states none writes none over what a hand typed", Object.keys(refreshPlan(stored, nothingStated, REPAIR.priced).update).length === 0);

// --- A provision's size: the days a row's label states, and a vessel's own paragraph ---
// Every figure and every sentence here is INVENTED; the real ones arrive from the Judge's copy.
const loaf = pricedDoc({ name: "Loaf, Dry (two weeks)", cost: 1, weight6: 6, section: "", capacity: null }, "def.priced.loaf", "RR p. 1");
check("a priced row whose label states a duration stamps the days", loaf.flags[MODULE_ID].cookbook.read.days === 14 && loaf.flags[MODULE_ID].cookbook.id === "def.priced.loaf");
check("and a row that states none stamps none", rope.flags[MODULE_ID].cookbook.read === undefined);
const both = pricedDoc({ name: "Crate (holds 9 stone)", cost: 1, weight6: 6, section: "", capacity: 9, days: 3 }, "def.priced.crate", "RR p. 1");
check("a stamp holds the days beside the capacity", both.flags[MODULE_ID].cookbook.read.days === 3 && both.flags[MODULE_ID].cookbook.read.capacity === 9);
const stamp = { flags: { [MODULE_ID]: { cookbook: { id: "x", read: { capacity: 4 } } } } };
withDays(stamp, 7);
check("withDays joins the stamp's other figures", stamp.flags[MODULE_ID].cookbook.read.days === 7 && stamp.flags[MODULE_ID].cookbook.read.capacity === 4 && stamp.flags[MODULE_ID].cookbook.id === "x");

// The entry's `statedFigures` give the positions; each figure is read from its span and left out where the span does not hold.
const { readStatedFigures, statedFiguresProblems } = await import("../../scripts/importer/text-spans.mjs");
const span = (text, word, from = 0) => { const i = text.indexOf(word, from); return [i, i + word.length]; };
const vesselAt = (text, { holds, daily, perDay }) => {
  const head = text.indexOf(holds[0]);
  const tail = text.indexOf(daily[0], head + holds[0].length);
  const stated = {
    holds: { at: span(text, holds[0], head), unit: span(text, holds[1], head) },
    daily: { at: span(text, daily[0], tail), unit: span(text, daily[1], tail) },
  };
  if (perDay) stated.perDay = span(text, perDay, tail);
  return readStatedFigures(stated, text).vessel;
};
const plain = "Carries about 40 ounces. A traveller drinks 160 ounces in a day.";
const counted2 = "It carries 12.5 ounces when full. A walker needs 3 quarts a day (50 ounces), so 4 flasks' worth.";
check("a vessel's spans state what it holds and what a person drinks a day, in one unit",
  JSON.stringify(vesselAt(plain, { holds: ["40", "ounces"], daily: ["160", "ounces"] })) === JSON.stringify({ holds: { amount: 40, unit: "ounce" }, daily: 160 }));
check("a decimal holding is read whole, and a count of vessels to the day is kept as perDay",
  JSON.stringify(vesselAt(counted2, { holds: ["12.5", "ounces"], daily: ["50", "ounces"], perDay: "4" })) === JSON.stringify({ holds: { amount: 12.5, unit: "ounce" }, daily: 50, perDay: 4 }));
check("with no count of vessels there is no perDay", !("perDay" in vesselAt(plain, { holds: ["40", "ounces"], daily: ["160", "ounces"] })));
const counted = { flags: { [MODULE_ID]: { cookbook: { id: "def.equip.waterskinWineskin" } } } };
withVessel(counted, vesselAt(counted2, { holds: ["12.5", "ounces"], daily: ["50", "ounces"], perDay: "4" }));
check("the vessel count rides the stamp", counted.flags[MODULE_ID].cookbook.read.perDay === 4);
check("a daily figure in a unit the holding is not in proves nothing", vesselAt("Holds 40 ounces. A traveller drinks 3 quarts in a day.", { holds: ["40", "ounces"], daily: ["3", "quarts"] }) === undefined);
check("a span over a word that is no figure, or over a figure of nothing, reads no vessel",
  vesselAt("Holds 40 ounces. A day is 0 ounces.", { holds: ["40", "ounces"], daily: ["0", "ounces"] }) === undefined
  && vesselAt("A sack for grain. Holds 40 ounces, a day's drink.", { holds: ["grain", "ounces"], daily: ["40", "ounces"] }) === undefined);
check("an entry that states no figure, or none that holds over the text, reads nothing",
  Object.keys(readStatedFigures(undefined, plain)).length === 0 && Object.keys(readStatedFigures({ weight: { at: [0, 4], unit: [5, 10] } }, plain)).length === 0);
const tub = "A tub. A 9-gallon tub weighs a lot.";
const tubSpans = { holds: { at: span(tub, "9"), unit: span(tub, "gallon") } };
check("a vessel whose page states no day's need reads what it holds alone", JSON.stringify(readStatedFigures(tubSpans, tub).vessel) === JSON.stringify({ holds: { amount: 9, unit: "gallon" } }));
check("a count of the day with no day's need is refused", statedFiguresProblems(tubSpans, tub).length === 0 && statedFiguresProblems({ ...tubSpans, perDay: span(tub, "9") }, tub).length === 1);
const { assembleRation } = await import("../../scripts/importer/transforms/ration.mjs");
check("a day's ration is weighed in sixths of a stone, a figure not read left out",
  JSON.stringify(assembleRation({ rationProse: { foodTop: 1, foodUnder: 4, waterTop: 2, waterGallons: 5 } })) === JSON.stringify({ ration: { foodWeight6: 1.5, waterGallons: 5 } }) && Object.keys(assembleRation({})).length === 0);
const priced = "Price 5gp. It weighs 2 stone and deals 1d6 damage.";
const own = readStatedFigures({ cost: { gp: span(priced, "5") }, weight: { at: span(priced, "2"), unit: span(priced, "stone") }, damage: span(priced, "1d6") }, priced);
check("a price, a weight and a damage die each read from their span, the weight in sixths", own.cost === 5 && own.weight6 === 12 && own.damage === "1d6");
const skin = { flags: { [MODULE_ID]: { cookbook: { id: "def.equip.waterskinWineskin" } } } };
withVessel(skin, vesselAt(plain, { holds: ["40", "ounces"], daily: ["160", "ounces"] }));
const skinRead = skin.flags[MODULE_ID].cookbook.read;
check("a vessel's stamp holds the holding and the daily figure", skinRead.holds.amount === 40 && skinRead.holds.unit === "ounce" && skinRead.daily === 160);
const bare = { flags: { [MODULE_ID]: { cookbook: { id: "def.equip.waterskinWineskin" } } } };
withVessel(bare, readStatedFigures({}, "Carries about 40 ounces.").vessel);
check("a vessel whose entry states no pair is stamped with nothing", bare.flags[MODULE_ID].cookbook.read === undefined);

// --- The count an import writes is the plain integer the system stores -------------
// A stored row holds the count as an integer, and the comparison `unstampedTwins`
// makes (`coversFigure`) is strict about shape, so the build has to carry one too.
const { unstampedTwins } = await import("../../scripts/importer/refresh.mjs");
check("a priced row's item carries its count as a plain integer", Number.isInteger(rope.system.quantity) && rope.system.quantity === 1);
const heldRope = { _id: "rope00000000001", type: rope.type, name: rope.name, system: { ...rope.system, weight: 0 } };
check("a stored row that holds the build's integer covers it", unstampedTwins([heldRope], [rope]).join() === "rope00000000001");

console.log(`test-equipment-binding: all ${pass} checks passed`);
