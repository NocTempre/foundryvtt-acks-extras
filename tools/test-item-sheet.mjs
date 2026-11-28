/**
 * Pure-logic regression tests for the item sheet's view-model and its helpers.
 * No Foundry: the snapshot is built by hand, so these assert the decisions the
 * sheet makes — tab order, the simple-mode collapse, the pin FIFO, the value
 * badge, identification gating, accept-kind refusal, the price ledger — rather
 * than what a running world happens to render.
 *
 * Run: npm test
 */
import assert from "node:assert";
import { buildItemSheetModel, togglePin, effectivePins, resolveTab, valueBadge, TAB_ORDER } from "../scripts/equipment/item-sheet/view-model.mjs";
import { kindsOf, acceptsKinds, cleanAccepts, ACCEPT_KINDS } from "../scripts/equipment/item-sheet/accept-kinds.mjs";
import { priceLedger } from "../scripts/equipment/item-sheet/price-ledger.mjs";
import { EFFECT_STARTS, effectStartData } from "../scripts/equipment/item-sheet/effect-starts.mjs";
import { MAGIC_LIGHT_CHANGE_KEYS } from "../scripts/lib/light.mjs";
import { CHANGE } from "../scripts/lib/effect-scan.mjs";
import { stoneLabel, gpLabel, countLabel, signed, initialOf } from "../scripts/equipment/item-sheet/format.mjs";
import {
  CHIP, HAND_SLOTS, stripChips, toggledSet, placeChips, nextPlaces, gripChips, nextGrips,
  qualityChips, nextQuality, otherTags, withTag, withoutTag,
} from "../scripts/equipment/item-sheet/construction-model.mjs";

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

/** A minimal snapshot: a plain item with nothing on it. */
const base = (over = {}) => ({
  id: "i1",
  name: "Crowbar",
  img: "icons/svg/item-bag.svg",
  type: "item",
  baseType: "gear",
  description: "<p>Iron.</p>",
  tags: [],
  qty: 1,
  stackable: true,
  weight6: 1,
  cost: 5,
  valueMode: "priced",
  wearable: false,
  worn: false,
  wornSlot: null,
  slotGuess: null,
  favorite: null,
  split: false,
  magic: { is: false, aura: null, identified: "none" },
  disguise: { enabled: false, active: false },
  named: null,
  container: null,
  spellbook: null,
  chart: null,
  condition: null,
  rolls: [],
  effects: { own: [], inherited: [] },
  price: { lines: [{ key: "listed", label: "Listed", op: null, amount: 5, running: 5 }], final: 5, apparent: null },
  variations: [],
  acceptKinds: [...ACCEPT_KINDS],
  pins: [],
  ...over,
});

const weaponRolls = [
  { key: "attackModes", name: "Attack Modes", note: "", src: null, rows: [
    { id: "atk:melee", m: "1H", glyph: "slashing", v: "1d6", label: "Melee", line: "+0 throw", mods: [], rollable: true },
    { id: "atk:missile", m: "HRL", glyph: "slashing", v: "1d6", label: "Hurled", line: "+0 throw", mods: [], rollable: true },
  ] },
  { key: "maneuvers", name: "Special Manoeuvres", note: "", src: null, rows: [
    { id: "man:disarm", m: "DIS", glyph: null, v: "−4", label: "Disarm", line: "", mods: [], rollable: true },
  ] },
];

console.log("item sheet: format");
test("stone labels use the books' fractions", () => {
  assert.equal(stoneLabel(0), "—");
  assert.equal(stoneLabel(1), "¹⁄₆");
  assert.equal(stoneLabel(3), "¹⁄₂");
  assert.equal(stoneLabel(6), "1");
  assert.equal(stoneLabel(15), "2¹⁄₂");
  assert.equal(stoneLabel(1.5), "0.25");
});
test("a weight too small to print still says it weighs something", () => {
  assert.equal(stoneLabel(0.3), "0.05");
  assert.equal(stoneLabel(0.02), "<0.01");
  assert.equal(stoneLabel(-1), "—");
});
test("a count is thousands-separated, and nothing counted is a dash", () => {
  assert.equal(countLabel(1000), "1,000");
  assert.equal(countLabel(12.5), "12.5");
  assert.equal(countLabel(1234567), "1,234,567");
  for (const none of [0, null, undefined, "", "many"]) assert.equal(countLabel(none), "—");
});
test("gold is thousands-separated and a missing price is a dash", () => {
  assert.equal(gpLabel(32000), "32,000 gp");
  assert.equal(gpLabel(10.5), "10.5 gp");
  assert.equal(gpLabel(null), "—");
  assert.equal(signed(-2), "−2");
  assert.equal(signed(0), "+0");
  assert.equal(initialOf("  tooth-breaker"), "T");
});

console.log("item sheet: tabs and simple mode");
test("a plain item collapses to simple mode with no tabs", () => {
  const m = buildItemSheetModel(base(), { isGM: true, editable: true });
  assert.equal(m.simple, true);
  assert.deepEqual(m.tabs.map((t) => t.key), ["rolls", "effects", "details"], "the always-on tabs still exist in the definition");
  assert.equal(m.rails.right.length, 0, "no right rail in simple mode");
});
test("tabs appear in the one fixed order and only when they have data", () => {
  const m = buildItemSheetModel(base({
    rolls: weaponRolls,
    chart: { sceneName: "Vale", explored: null, pct: 0.62 },
    condition: { labels: [], damaged: false, destroyed: false, material: "iron", acNow: null, acFull: null, notes: [] },
    container: { holds: true, capacityStone: 4, cap6: 24, load6: 6, locked: false, lockMod: 0, keys: [], accepts: [], refusal: "", contents: [], canSee: true },
    magic: { is: true, aura: "arcane", identified: "partial" },
  }), { isGM: true, editable: true });
  const keys = m.tabs.map((t) => t.key);
  assert.deepEqual(keys, ["rolls", "chart", "durability", "effects", "contents", "appearance", "details"]);
  assert.deepEqual(keys, TAB_ORDER.filter((k) => keys.includes(k)));
  assert.equal(m.simple, false);
});
test("the restore control is offered to an armed Judge, and only while item loss has taken armour class", () => {
  const armour = (lost) => base({ type: "armor", condition: { labels: [], damaged: lost > 0, destroyed: false, material: "iron", acNow: 3, acFull: 6, notes: [], itemLossAc: lost } });
  const offered = (snap, viewer) => buildItemSheetModel(snap, viewer).durability.restoreLoss;
  assert.deepEqual(offered(armour(3), { isGM: true, editable: true, editing: true }), { n: 3 });
  assert.equal(offered(armour(0), { isGM: true, editable: true, editing: true }), null, "nothing lost, nothing to restore");
  assert.equal(offered(armour(3), { isGM: true, editable: true, editing: false }), null, "an unarmed sheet writes nothing");
  assert.equal(offered(armour(3), { isGM: true, editable: false, editing: true }), null, "no permission to edit");
  assert.equal(offered(armour(3), { isGM: false, editable: true, editing: true }), null, "a player's own sheet");
  assert.equal(offered(armour(3), { isGM: true, previewAsPlayer: true, editable: true, editing: true }), null, "a Judge looking as a player");
});
test("the Holds toggle shows the gear declaration, and a container the record alone declares keeps its Contents", () => {
  const box = (declared) => ({ holds: true, declared, capacityStone: null, cap6: 0, load6: 0, locked: true, lockMod: 0, keys: [], accepts: [], refusal: "", contents: [], canSee: true });
  const locked = buildItemSheetModel(base({ container: box(false) }), { isGM: true, editable: true });
  assert.equal(locked.details.holdsDeclared, false, "a lock record alone leaves the toggle unticked");
  assert.equal(locked.details.holds, true, "and the item is still a container");
  assert.ok(locked.tabs.some((t) => t.key === "contents"), "with its Contents tab");
  const declared = buildItemSheetModel(base({ container: box(true) }), { isGM: true, editable: true });
  assert.equal(declared.details.holdsDeclared, true, "a declared container ticks it");
  assert.equal(buildItemSheetModel(base(), { isGM: true }).details.holdsDeclared, false, "nothing declared, nothing ticked");
});
test("a spell book with no capacity imported has no verdict and no bar", () => {
  const sb = (pagesCap) => buildItemSheetModel(base({ spellbook: { count: 2, pagesUsed: 9, pagesCap, capTip: "t", usedTip: "u", spells: [] } }), { isGM: true, editable: true }).spellbook;
  const none = sb(null);
  assert.equal(none.hasCap, false);
  assert.equal(none.over, false, "unstated never overflows");
  assert.equal(none.pagesUsed, 9, "the pages used still show");
  const read = sb(8);
  assert.equal(read.hasCap, true);
  assert.equal(read.over, true, "9 pages in 8 is over");
});
test("the Appearance tab is Judge-only", () => {
  const snap = base({ magic: { is: true, aura: "arcane", identified: "full" } });
  assert.ok(buildItemSheetModel(snap, { isGM: true }).tabs.some((t) => t.key === "appearance"));
  assert.ok(!buildItemSheetModel(snap, { isGM: false }).tabs.some((t) => t.key === "appearance"));
  assert.ok(!buildItemSheetModel(snap, { isGM: true, previewAsPlayer: true }).tabs.some((t) => t.key === "appearance"));
});
test("the first available tab stands in when the current one disappears", () => {
  assert.equal(resolveTab("chart", ["rolls", "details"]), "rolls");
  assert.equal(resolveTab("details", ["rolls", "details"]), "details");
  assert.equal(resolveTab(null, []), null);
});

console.log("item sheet: pins");
test("nothing pinned defaults to the first two rolls in document order", () => {
  assert.deepEqual(effectivePins([], ["a", "b", "c"]), ["a", "b"]);
  assert.deepEqual(effectivePins(["zzz"], ["a", "b"]), ["a", "b"], "a stale pin falls back");
});
test("pinning a third unpins the oldest, and pinning a pinned roll unpins it", () => {
  assert.deepEqual(togglePin(["a", "b"], ["a", "b", "c"], "c"), ["b", "c"]);
  assert.deepEqual(togglePin(["b", "c"], ["a", "b", "c"], "c"), ["b"]);
});
test("the art shows the pinned rolls and counts the overflow", () => {
  const m = buildItemSheetModel(base({ rolls: weaponRolls, pins: ["man:disarm"] }), { isGM: true });
  assert.deepEqual(m.rails.rolls.map((r) => r.id), ["man:disarm"]);
  assert.equal(m.rails.leftPads.length, 1);
  assert.equal(m.art.more, "+2");
});

console.log("item sheet: value and identification");
test("value modes drive the badge", () => {
  assert.equal(valueBadge({ mode: "na", fullCost: 5 }).text, "—");
  assert.equal(valueBadge({ mode: "unknown", fullCost: 5 }).text, null);
  assert.equal(valueBadge({ mode: "priced", fullCost: 10000, apparentCost: 15, hideMagic: true }).text, "15 gp");
  assert.equal(valueBadge({ mode: "priced", fullCost: 10000, apparentCost: 15, hideMagic: false }).text, "10,000 gp");
  assert.equal(valueBadge({ mode: "priced", fullCost: 10000, apparentCost: 15, hideMagic: true }).tip, "apparent");
  assert.equal(valueBadge({ mode: "priced", fullCost: 10000, apparentCost: 15, hideMagic: true, undetected: true }).tip, "value", "an undetected item's tooltip does not say apparent");
  assert.equal(valueBadge({ mode: "priced", fullCost: 10000, apparentCost: 15, hideMagic: true, undetected: true }).text, "15 gp");
  assert.equal(valueBadge({ mode: "priced", fullCost: 10, masked: true }).tip, "maskValue");
  assert.equal(valueBadge({ mode: "priced", fullCost: 10, masked: true, undetected: true }).tip, "value");
  assert.equal(valueBadge({ mode: "unknown", fullCost: 5, undetected: true }).tip, "unknown", "other reasons keep their tooltip");
});
test("the band types the listed price only where the badge reads the plain value", () => {
  const plain = buildItemSheetModel(base(), { isGM: true, editable: true });
  assert.equal(plain.band.valueEditable, true);
  assert.equal(plain.band.listed, 5);
  assert.equal(plain.band.valueDiffers, false, "no layers: the field is the value");
  const layered = buildItemSheetModel(base({ price: { base: 5, lines: [{ key: "listed", amount: 5, running: 5 }, { key: "silver", op: "mul", amount: 2, running: 10 }], final: 10, apparent: null } }), { isGM: true, editable: true });
  assert.equal(layered.band.listed, 5, "the field holds the listed price, not the worth");
  assert.equal(layered.band.valueDiffers, true, "and the worth reads beside it");
  assert.equal(buildItemSheetModel(base({ valueMode: "unknown" }), { isGM: true, editable: true }).band.valueEditable, false);
  assert.equal(buildItemSheetModel(base({ valueMode: "na" }), { isGM: true, editable: true }).band.valueEditable, false);
  const apparent = buildItemSheetModel(base({ magic: { is: true, aura: "arcane", identified: "none" }, price: { lines: [], final: 10000, apparent: 15 } }), { isGM: false, editable: true });
  assert.equal(apparent.band.valueEditable, false, "an apparent worth is not typed over");
});
test("a player sees no own effects and the apparent value until identified", () => {
  const snap = base({
    magic: { is: true, aura: "arcane", identified: "partial" },
    effects: { own: [{ id: "e", label: "Protection", detail: "", when: "Worn" }], inherited: [{ label: "Dex", detail: "", src: "Attribute" }] },
    price: { lines: [], final: 10000, apparent: 15 },
  });
  const player = buildItemSheetModel(snap, { isGM: false });
  assert.equal(player.effects.own.length, 0);
  assert.equal(player.effects.inherited.length, 1, "grants from the bearer stay visible");
  assert.equal(player.effects.hiddenByIdentification, true);
  assert.equal(player.band.value, "15 gp");
  assert.equal(player.art.aura, "arcane", "the aura shows from step 2");
  const found = buildItemSheetModel({ ...snap, magic: { ...snap.magic, identified: "none" } }, { isGM: false });
  assert.equal(found.art.aura, null, "no aura at step 1");
  const judge = buildItemSheetModel(snap, { isGM: true });
  assert.equal(judge.effects.own.length, 1);
  assert.equal(judge.band.value, "10,000 gp");
});
test("a player's price ledger is the apparent cost alone; a Judge's keeps the build-up", () => {
  const price = {
    base: 400,
    lines: [
      { key: "listed", label: "Listed", op: null, amount: 400, running: 400 },
      { key: "masterwork", label: "Masterwork", op: "add", amount: 9600, running: 10000 },
    ],
    final: 10000,
    apparent: 15,
  };
  const magic = { is: true, aura: "arcane", identified: "none" };
  const player = buildItemSheetModel(base({ magic, price }), { isGM: false });
  assert.deepEqual(player.details.price.lines.map((l) => [l.key, l.label, l.running]), [["apparent", "Listed", 15]], "one line, at the apparent cost");
  assert.equal(player.details.price.finalLabel, "15 gp");
  assert.equal(player.details.price.final, 15);
  const undetected = buildItemSheetModel(base({ magic: { ...magic, known: false, detected: false }, price }), { isGM: false });
  assert.equal(undetected.details.price.lines.length, 1);
  assert.equal(undetected.details.price.finalLabel, "15 gp");
  const judge = buildItemSheetModel(base({ magic, price }), { isGM: true });
  assert.deepEqual(judge.details.price.lines.map((l) => l.key), ["listed", "masterwork"], "the Judge reads the truth");
  assert.equal(judge.details.price.finalLabel, "10,000 gp");
  const preview = buildItemSheetModel(base({ magic, price }), { isGM: true, previewAsPlayer: true });
  assert.equal(preview.details.price.lines.length, 1, "a Judge previewing as a player reads the player's ledger");
  const disguised = buildItemSheetModel(base({ disguise: { enabled: true, active: true }, price: { ...price, final: 15 } }), { isGM: false });
  assert.equal(disguised.details.price.lines.length, 1, "a disguise's cost is the document's own");
  assert.equal(disguised.details.price.finalLabel, "15 gp");
  const plain = buildItemSheetModel(base({ price }), { isGM: false });
  assert.equal(plain.details.price.lines.length, 2, "an item whose cost is not masked shows its build-up");
});

console.log("item sheet: currency");
/** A coin row's snapshot: eighty coins, at a rate of this file's own. */
const coinSnap = (over = {}) => base({
  name: "Gold",
  type: "money",
  baseType: "coin",
  qty: 80,
  weight6: 0,
  carried6: 12,
  cost: 0,
  currency: { perStone: 40, declared: 40, system: null },
  price: { base: 80, lines: [{ key: "coin", label: "Count at its value", op: null, amount: 80, running: 80 }], final: 80, apparent: null },
  ...over,
});
test("a coin's value is its count at its rate, and nothing types over it", () => {
  const m = buildItemSheetModel(coinSnap(), { isGM: true, editable: true, editing: true });
  assert.equal(m.band.value, "80 gp");
  assert.equal(m.band.valueReason, "coin");
  assert.equal(m.band.valueEditable, false);
  assert.deepEqual(m.details.valueModes, [], "currency is offered no value mode");
  assert.equal(valueBadge({ mode: "unknown", fullCost: 80, coin: true }).text, "80 gp", "a value mode left on the row does not hide what coin is worth");
  assert.equal(buildItemSheetModel(base(), { isGM: true }).details.valueModes.length, 3, "anything else keeps its modes");
});
test("a coin's band states how many make a stone, beside what the stack weighs", () => {
  const m = buildItemSheetModel(coinSnap(), { isGM: true, editable: true });
  assert.deepEqual(m.band.coin, { perStone: "40", declared: 40, system: "", weighs: true });
  assert.equal(m.band.carried, "2");
  const undeclared = buildItemSheetModel(coinSnap({ currency: { perStone: 37, declared: null, system: 37 }, carried6: 0.5 }), { isGM: true });
  assert.deepEqual(undeclared.band.coin, { perStone: "37", declared: "", system: 37, weighs: true }, "a blank declaration shows the system's rate behind it");
  assert.equal(undeclared.band.carried, "0.08", "a part-stone prints as one");
  const unweighed = buildItemSheetModel(coinSnap({ currency: { perStone: null, declared: null, system: null }, carried6: 0 }), { isGM: true });
  assert.deepEqual(unweighed.band.coin, { perStone: "—", declared: "", system: "", weighs: false });
  assert.equal(buildItemSheetModel(base(), { isGM: true }).band.coin, null, "nothing but currency is weighed by the stone");
});
test("a coin row shows its count at any size", () => {
  for (const qty of [0, 1, 250]) {
    const m = buildItemSheetModel(coinSnap({ qty }), { isGM: true });
    assert.equal(m.band.showQty, true);
    assert.equal(m.band.qtyShown, qty);
  }
  assert.equal(buildItemSheetModel(base({ qty: 1 }), { isGM: true }).band.showQty, false, "a single ordinary item shows none");
  assert.equal(buildItemSheetModel(base({ qty: 3 }), { isGM: true }).band.showQty, true);
});

console.log("item sheet: disguise");
test("a Judge sees the true item striped; a player sees the document as it is", () => {
  const snap = base({
    name: "Iron Torc",
    rolls: weaponRolls,
    disguise: { enabled: true, active: true, trueName: "Ring of Protection +1", trueDescription: "<p>gold</p>", apparentName: "Iron Torc" },
  });
  const judge = buildItemSheetModel(snap, { isGM: true });
  assert.equal(judge.band.name, "Ring of Protection +1");
  assert.equal(judge.band.striped, true);
  assert.equal(judge.band.masked, true);
  const player = buildItemSheetModel(snap, { isGM: false });
  assert.equal(player.band.name, "Iron Torc");
  assert.equal(player.band.striped, false);
  assert.equal(player.rolls.groups.length, 0, "the mask hides the true item's rolls");
  const preview = buildItemSheetModel(snap, { isGM: true, previewAsPlayer: true });
  assert.equal(preview.band.name, "Iron Torc");
  assert.equal(preview.previewAsPlayer, true);
});
test("damage is never disguised: the band keeps the condition tag under a mask", () => {
  const snap = base({
    condition: { labels: ["Dented"], damaged: true, destroyed: false, material: "iron", acNow: null, acFull: null, notes: [] },
    disguise: { enabled: true, active: true, trueName: "X", apparentName: "Y" },
  });
  const player = buildItemSheetModel(snap, { isGM: false });
  assert.equal(player.band.condition, "damaged");
  assert.equal(player.durability, null, "the tab itself is masked");
});

console.log("item sheet: rails");
test("a stack offers a split, a split item offers a restack, a single item equips", () => {
  const stack = buildItemSheetModel(base({ qty: 3, wearable: true, canSplit: true, rolls: weaponRolls }), { isGM: true });
  assert.equal(stack.rails.right[0].key, "split");
  assert.equal(stack.band.qtyShown, 3);
  const split = buildItemSheetModel(base({ qty: 1, wearable: true, split: true, rolls: weaponRolls }), { isGM: true });
  assert.equal(split.rails.right[0].key, "restack");
  assert.equal(split.band.qtyShown, null);
  const single = buildItemSheetModel(base({ qty: 1, wearable: true, worn: true, slotShort: "Main", rolls: weaponRolls }), { isGM: true });
  assert.equal(single.rails.right[0].key, "equip");
  assert.equal(single.rails.right[0].on, true);
});
test("a stack core equips (a weapon of 3) offers equip and no split; the count still shows", () => {
  // `canSplit` is false for a row core equips: the equip write divides one off.
  const weapons = buildItemSheetModel(base({ type: "weapon", qty: 3, wearable: true, canSplit: false, rolls: weaponRolls }), { isGM: true });
  assert.deepEqual(weapons.rails.right.map((c) => c.key), ["equip"]);
  assert.equal(weapons.rails.right[0].title, "equipHint", "the quantity-1 equip's own tooltip");
  assert.equal(weapons.rails.right[0].on, false);
  assert.equal(weapons.band.qtyShown, 3);
  const plain = buildItemSheetModel(base({ qty: 3, wearable: true, canSplit: true, rolls: weaponRolls }), { isGM: true });
  assert.deepEqual(plain.rails.right.map((c) => c.key), ["split"], "a stack a split can act on still splits");
});
test("a garment with nothing else to show is not simple: its slot earns the equip cell", () => {
  const belt = buildItemSheetModel(base({ qty: 1, wearable: true }), { isGM: true });
  assert.equal(belt.simple, false, "the cell needs the state rail");
  assert.equal(belt.rails.right[0].key, "equip");
  assert.equal(buildItemSheetModel(base({ qty: 1, wearable: false }), { isGM: true }).simple, true, "a trinket with no slot stays simple");
});
test("a torch stack is never worn: its equip cell readies one, and it is not simple", () => {
  const bundle = buildItemSheetModel(base({ qty: 6, stackable: true, readiable: true }), { isGM: true });
  assert.equal(bundle.simple, false, "the cell needs the state rail");
  assert.equal(bundle.rails.right[0].key, "equip");
  assert.equal(bundle.rails.right[0].title, "readyHint");
  assert.equal(bundle.rails.right[0].on, false);
});
test("the right rail is always four cells tall", () => {
  const m = buildItemSheetModel(base({
    wearable: true, favorite: false, rolls: weaponRolls,
    container: { holds: true, capacityStone: 4, cap6: 24, load6: 12, locked: true, lockMod: -2, keys: [], accepts: [], refusal: "", contents: [], canSee: false },
  }), { isGM: true });
  assert.deepEqual(m.rails.right.map((c) => c.key), ["equip", "favorite", "capacity", "lock"]);
  assert.equal(m.rails.rightPads.length, 0);
  assert.equal(m.rails.right[2].pct, "50%");
  assert.equal(m.rails.right[3].v, "−2");
});
test("the editor rail leads with the pencil and drops ownership on embedded items", () => {
  const world = buildItemSheetModel(base({ embedded: false }), { isGM: true, editable: true });
  assert.deepEqual(world.rails.editor.map((c) => c.key), ["edit", "changeArt", "ownership", "source"]);
  const embedded = buildItemSheetModel(base({ embedded: true }), { isGM: false, editable: true });
  assert.deepEqual(embedded.rails.editor.map((c) => c.key), ["edit", "changeArt", "source"], "an owner's sheet carries Source, as the character sheet's tools do");
});
test("an item that hides what it is keeps Source off a seat that is not the Judge's", () => {
  const keys = (snap, viewer) => buildItemSheetModel(snap, viewer).rails.editor.map((c) => c.key);
  const owner = { isGM: false, editable: true };
  assert.ok(!keys(base({ embedded: true, disguise: { enabled: true, active: true } }), owner).includes("source"), "a disguised item names its true item");
  assert.ok(!keys(base({ embedded: true, magic: { is: true, aura: null, identified: "none", known: true } }), owner).includes("source"), "an unidentified magic item likewise");
  assert.ok(!keys(base({ embedded: true, magic: { is: true, aura: null, identified: "full", known: false } }), owner).includes("source"), "and an undetected one");
  assert.ok(keys(base({ embedded: true, magic: { is: true, aura: null, identified: "full", known: true } }), owner).includes("source"), "an identified one shows it");
  assert.ok(keys(base({ embedded: true, disguise: { enabled: true, active: true } }), { isGM: true, editable: true }).includes("source"), "the Judge keeps it on a disguised item");
});
test("the sheet opens locked: editing needs the permission and the pencil, and the pencil says which", () => {
  const locked = buildItemSheetModel(base(), { isGM: true, editable: true });
  assert.equal(locked.editable, true);
  assert.equal(locked.editing, false);
  assert.deepEqual(locked.rails.editor[0], { key: "edit", icon: "fa-solid fa-pen", on: false, title: "edit" });
  const armed = buildItemSheetModel(base(), { isGM: true, editable: true, editing: true });
  assert.equal(armed.editing, true);
  assert.equal(armed.rails.editor[0].on, true);
  assert.equal(armed.rails.editor[0].title, "editDone");
  const viewer = buildItemSheetModel(base(), { isGM: false, editable: false, editing: true });
  assert.equal(viewer.editing, false, "no permission, no pencil — whatever the flag says");
  assert.equal(viewer.details.identifyOffered, false);
});

console.log("item sheet: construction strips");
test("a strip shows every option, the inferred set dashed and the declared set solid", () => {
  const inferred = stripChips(["a", "b", "c"], { declared: null, inferred: ["b"] });
  assert.deepEqual(inferred.map((c) => c.state), [CHIP.OFF, CHIP.AUTO, CHIP.OFF]);
  const declared = stripChips(["a", "b", "c"], { declared: ["a"], inferred: ["b"] });
  assert.deepEqual(declared.map((c) => c.state), [CHIP.ON, CHIP.OFF, CHIP.OFF], "a declaration outranks the inference");
  assert.deepEqual(stripChips(["a"], { declared: null, inferred: ["a"], locked: ["a"] })[0], { key: "a", state: CHIP.AUTO, locked: true });
});
test("a click declares the inferred set with one change, and a locked key never flips", () => {
  assert.deepEqual(toggledSet({ declared: null, inferred: ["b"] }, "a"), ["b", "a"], "the first click starts from what the module believes");
  assert.deepEqual(toggledSet({ declared: ["a", "b"], inferred: [] }, "a"), ["b"]);
  assert.deepEqual(toggledSet({ declared: null, inferred: ["b"], locked: ["b"] }, "b"), ["b"]);
});
test("a weapon's hands are lit, locked and kept first; nothing lit is the carried answer", () => {
  const sword = { declared: null, inferred: [...HAND_SLOTS], weapon: true };
  const chips = placeChips(sword);
  assert.equal(chips.length, 14, "every slot the character sheet knows");
  assert.deepEqual(chips.find((c) => c.key === "mainHand"), { key: "mainHand", state: CHIP.AUTO, locked: true });
  assert.equal(chips.find((c) => c.key === "belt").state, CHIP.OFF);
  assert.deepEqual(nextPlaces(sword, "belt"), [...HAND_SLOTS, "belt"]);
  assert.deepEqual(nextPlaces({ declared: ["belt", "mainHand"], inferred: [], weapon: true }, "belt"), [...HAND_SLOTS], "a hand-edited flag gets its hands back");
  assert.deepEqual(nextPlaces({ declared: ["head"], inferred: ["head"], weapon: false }, "head"), [], "carried, worn nowhere — a real answer");
  assert.deepEqual(nextPlaces({ declared: null, inferred: ["head"], weapon: false }, "neck"), ["head", "neck"]);
});
test("grips: versatile is both lit, and both off hands the question back to the size table", () => {
  assert.deepEqual(gripChips({ declared: null, inferred: "versatile" }).map((c) => c.state), [CHIP.AUTO, CHIP.AUTO]);
  assert.deepEqual(gripChips({ declared: "2h", inferred: "versatile" }).map((c) => c.state), [CHIP.OFF, CHIP.ON]);
  assert.equal(nextGrips({ declared: null, inferred: "versatile" }, "1h"), "2h");
  assert.equal(nextGrips({ declared: "1h", inferred: "1h" }, "2h"), "versatile");
  assert.equal(nextGrips({ declared: "2h", inferred: "1h" }, "2h"), null, "a weapon nobody can hold is not an answer");
});
const registry = [
  { key: "melee", label: "Melee" },
  { key: "missile", label: "Missile" },
  { key: "thrown", label: "Thrown" },
];
const fields = { melee: true, missile: false, special: { thrown: true, slow: false }, customTags: ["Iron", " Family heirloom "] };
test("a quality reads the system's own field: a use from its boolean, a property from special", () => {
  const chips = qualityChips(registry, fields);
  assert.deepEqual(chips.map((c) => [c.key, c.on]), [["melee", true], ["missile", false], ["thrown", true]]);
  assert.deepEqual(qualityChips(registry, {}).map((c) => c.on), [false, false, false], "nothing stored is off, not an error");
  assert.deepEqual(otherTags(fields.customTags), ["Iron", "Family heirloom"]);
});
test("a quality click writes the field it reads", () => {
  assert.deepEqual(nextQuality(registry, "melee", false), { melee: false });
  assert.deepEqual(nextQuality(registry, "thrown", true), { special: { thrown: true } });
  assert.equal(nextQuality(registry, "bogus", true), null);
});
test("free-text tags add once and remove by their text", () => {
  assert.equal(withTag(fields.customTags, " Iron "), null, "already there");
  assert.equal(withTag(fields.customTags, "  "), null);
  assert.deepEqual(withTag(fields.customTags, "Dented"), ["Iron", "Family heirloom", "Dented"]);
  assert.deepEqual(withoutTag(fields.customTags, "Iron"), ["Family heirloom"]);
});

console.log("item sheet: accept kinds");
test("a candidate reads as every kind it is", () => {
  assert.deepEqual([...kindsOf({ type: "weapon", name: "Silver Arrow", ammo: true })].sort(), ["ammunition", "weapons"]);
  assert.deepEqual([...kindsOf({ type: "item", name: "Flask of Oil" })], ["liquids"]);
  assert.deepEqual([...kindsOf({ type: "item", name: "Brass Key" })], ["keys"]);
  assert.deepEqual([...kindsOf({ type: "money", name: "Gold Pieces" })], ["coin"]);
  assert.deepEqual([...kindsOf({ type: "item", name: "Chart of the Vale", chart: true })], ["maps"]);
  assert.deepEqual([...kindsOf({ type: "item", name: "Rope" })], []);
});
test("nothing ticked takes anything; a list refuses what it does not name", () => {
  assert.equal(acceptsKinds([], new Set()), true);
  assert.equal(acceptsKinds(["maps", "scrolls"], new Set(["maps"])), true);
  assert.equal(acceptsKinds(["maps", "scrolls"], new Set(["weapons"])), false);
  assert.deepEqual(cleanAccepts(["maps", "bogus", "scrolls"]), ["scrolls", "maps"], "canonical order, unknown dropped");
});

console.log("item sheet: price ledger");
test("the ledger applies plating, surcharge and resale in the rules' order", () => {
  // Invented figures: the plating's scale, the tier's surcharge and the resale rate are the book's.
  const { lines, final } = priceLedger({ base: 7, silverMul: 3, masterwork: { label: "Invented tier", add: 11 }, condition: { label: "Dented", mul: 0.5 } });
  assert.deepEqual(lines.map((l) => l.key), ["listed", "silver", "masterwork", "condition"]);
  assert.equal(lines[1].running, 21);
  assert.equal(lines[2].running, 32);
  assert.equal(final, 16);
});
test("variations contribute in the same three phases", () => {
  const { final } = priceLedger({ base: 10, variations: [{ name: "Gilded", add: 2 }, { name: "Masterwork", baseMul: 1.5 }] });
  assert.equal(final, 17, "(10 × 1.5) + 2");
});

console.log("item sheet: Add effect starts");
test("a blank start is a transferred effect with no change", () => {
  const data = effectStartData("blank", { name: "Crowbar", img: "i.svg" }, { lightName: "Light" });
  assert.deepEqual(data, { name: "Crowbar", img: "i.svg", transfer: true, disabled: false });
});
test("a light start carries a change per band, daylight first, upgrading, with no figure", () => {
  const data = effectStartData("light", { name: "Crowbar", img: "i.svg" }, { lightName: "Light" });
  assert.equal(data.name, "Light");
  assert.equal(data.transfer, true);
  assert.deepEqual(data.changes.map((c) => c.key), [MAGIC_LIGHT_CHANGE_KEYS.daylight, MAGIC_LIGHT_CHANGE_KEYS.bright, MAGIC_LIGHT_CHANGE_KEYS.dim]);
  assert.ok(data.changes.every((c) => c.type === CHANGE.UPGRADE && c.value === ""), "upgrade, value left for the Judge");
});
test("every offered start builds data, and a closed choice builds none", () => {
  for (const kind of EFFECT_STARTS) assert.ok(effectStartData(kind, { name: "x", img: "y" }, { lightName: "z" }), kind);
  assert.equal(effectStartData(null, { name: "x", img: "y" }, { lightName: "z" }), null);
  assert.equal(effectStartData("cancel", { name: "x", img: "y" }, { lightName: "z" }), null);
});

console.log("item sheet: a magic light's tag");
{
  const { default: Handlebars } = await import("handlebars");
  const { readFileSync } = await import("node:fs");
  Handlebars.registerHelper("localize", (key) => String(key));
  Handlebars.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
  const effectsTemplate = Handlebars.compile(readFileSync("templates/equipment/item-sheet/effects.hbs", "utf8"));
  /** A light effect's ledger row as the snapshot builds it: the control `lightControl` hands over, invented figures. */
  const lightRow = (over = {}) => ({
    id: "fx1",
    label: "Test Glow",
    detail: "magicLight.bright 20",
    when: "Equipped",
    light: {
      state: "shining", shining: true, badge: "Shining", stateTip: "Test Lamp is worn, so it shines.", canShutter: true,
      shuttered: false, actionLabel: "Shutter", actionAria: "Shutter the light of Test Lamp", actionTip: "Hide the light of Test Lamp.",
    },
    ...over,
  });
  const render = (own, opts = { isGM: true, editable: true }) => {
    const model = buildItemSheetModel(base({ effects: { own, inherited: [] } }), opts);
    return effectsTemplate({ ...model, editable: opts.editable, editing: false, gm: opts.isGM });
  };

  test("the view-model hands a light row's control through untouched", () => {
    const row = lightRow();
    assert.deepEqual(buildItemSheetModel(base({ effects: { own: [row], inherited: [] } }), { isGM: true }).effects.own[0].light, row.light);
  });
  test("a light's tag shows its state, and the owner's toggle is a real button named for the item", () => {
    const html = render([lightRow()]);
    assert.ok(/<span class="acks-tag" data-state="shining" data-tooltip-text="Test Lamp is worn, so it shines\.">Shining<\/span>/.test(html), "the state is the tag");
    assert.ok(!html.includes(">Equipped<"), "the 'Equipped' tag gives way to the state");
    const button = html.match(/<button[^>]*data-action="shutterEffect"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
    assert.ok(button.includes('type="button"') && button.includes('aria-label="Shutter the light of Test Lamp"'), "named for the item");
    assert.ok(button.includes('data-tooltip-text="Hide the light of Test Lamp."') && button.includes('data-effect="fx1"') && button.includes(">Shutter<"));
  });
  test("a stowed or shuttered light's tag recedes, and a seat that does not own the effect has no toggle", () => {
    const stowed = lightRow({ light: { ...lightRow().light, state: "stowed", shining: false, badge: "Stowed", canShutter: false } });
    const html = render([stowed]);
    assert.ok(html.includes("acks-tag acks-tag--ghost") && html.includes('data-state="stowed"'), "a ghost tag for a light that is not shining");
    assert.ok(!html.includes('data-action="shutterEffect"'), "no button for a seat that does not own the effect");
  });
  test("an effect that is no light keeps its usual tag", () => {
    const html = render([lightRow({ light: null })]);
    assert.ok(html.includes('<span class="acks-tag">Equipped</span>') && !html.includes("shutterEffect"));
  });
}

console.log("item sheet: a spell book's pages");
{
  const { default: Handlebars } = await import("handlebars");
  const { readFileSync } = await import("node:fs");
  Handlebars.registerHelper("localize", (key, opts) => (opts?.hash?.n != null ? `${key}:${opts.hash.n}` : String(key)));
  Handlebars.registerHelper("not", (v) => !v);
  Handlebars.registerHelper("disabled", (v) => (v ? "disabled" : ""));
  const contentsTemplate = Handlebars.compile(readFileSync("templates/equipment/item-sheet/contents.hbs", "utf8"));
  const render = (pagesCap) => {
    const model = buildItemSheetModel(base({ spellbook: { count: 1, pagesUsed: 4, pagesCap, capTip: "cap-tip", usedTip: "used-tip", spells: [] } }), { isGM: true, editable: true });
    return contentsTemplate({ ...model, editable: true, editing: true, gm: true });
  };
  const spanOf = (html, cls) => html.match(new RegExp(`<span class="${cls}"([^>]*)>([^<]*)</span>`)) ?? [];
  test("an imported capacity shows its figure, the bar and its tooltip, on the figure's own span", () => {
    const html = render(7);
    assert.ok(html.includes("itemSheet.of:7") && html.includes('data-tooltip-text="used-tip"'));
    assert.ok(html.includes("acks-bar-fill"));
    const [, attrs, text] = spanOf(html, "acks-extras-item-sheet__of");
    assert.ok(attrs.includes('data-tooltip-text="cap-tip"') && text.endsWith("itemSheet.of:7"), "the figure carries the tooltip");
    assert.ok(!spanOf(html, "acks-extras-item-sheet__rule-title")[1].includes("data-tooltip-text"), "the title carries none");
    assert.equal(html.split('data-tooltip-text="cap-tip"').length - 1, 1, "once");
  });
  test("no capacity imported is blank, with no figure and no bar, and its tooltip lands on the Pages title, not the empty span", () => {
    const html = render(null);
    assert.ok(!html.includes("printed.notImported") && !html.includes("itemSheet.of:") && !html.includes("acks-bar-fill"));
    const [, titleAttrs, titleText] = spanOf(html, "acks-extras-item-sheet__rule-title");
    assert.ok(titleAttrs.includes('data-tooltip-text="cap-tip"') && titleText === "ACKS-EQUIPMENT.itemSheet.spellbook.pages", "the title carries the tooltip");
    const [, ofAttrs, ofText] = spanOf(html, "acks-extras-item-sheet__of");
    assert.ok(ofText === "" && !ofAttrs.includes("data-tooltip-text"), "the empty span carries none");
    assert.equal(html.split('data-tooltip-text="cap-tip"').length - 1, 1, "once");
  });
  test("no tooltip given, none is written, with a capacity or without", () => {
    const bare = (pagesCap) => contentsTemplate({ ...buildItemSheetModel(base({ spellbook: { count: 1, pagesUsed: 4, pagesCap, capTip: "", usedTip: "u", spells: [] } }), { isGM: true, editable: true }), editable: true, editing: true, gm: true });
    for (const cap of [7, null]) assert.ok(!bare(cap).includes("cap-tip") && spanOf(bare(cap), "acks-extras-item-sheet__rule-title")[1] === "");
  });
}

console.log("item sheet: the Provision fields");
{
  const { provisionView, foldProvisionForm } = await import("../scripts/equipment/item-sheet/provision-fields.mjs");
  const { default: Handlebars } = await import("handlebars");
  const { readFileSync } = await import("node:fs");
  // Keys stand for their strings; a formatted key carries its data.
  const t = (key, data) => (data && Object.keys(data).length ? `${key}${JSON.stringify(data)}` : key);
  const M = "acks-extras";
  const doc = (name, flags = {}, over = {}) => ({ name, type: "item", system: { quantity: 2 }, flags: { [M]: flags }, getFlag(s, k) { return this.flags[s]?.[k]; }, ...over });
  const vessel = { cookbook: { id: "def.equip.waterskinWineskin", read: { holds: { amount: 10, unit: "unit" }, daily: 40 } } };
  const ration = { cookbook: { id: "def.equip.rationsIron", read: { days: 3 } } };

  test("an unsized provision shows a blank size, no placeholder, and the page reference alone as its tooltip", () => {
    const v = provisionView(doc("Rations"), t);
    assert.deepEqual([v.perUnit, v.placeholder, v.tip, v.showLeft], ["", "", "itemSheet.provision.cite.food", false]);
    assert.equal(v.readsAs, 'itemSheet.provision.readsUnsized{"kind":"itemSheet.provision.kind.food","cite":"itemSheet.provision.cite.food"}');
  });
  test("a size from the page is the placeholder, and its tooltip names the page", () => {
    const v = provisionView(doc("Rations, Iron", ration), t);
    assert.deepEqual([v.perUnit, v.placeholder], ["", "3"]);
    assert.ok(v.tip.startsWith("printed.fromPage") && v.readsAs.includes("sourcePage"));
  });
  test("a size set by hand fills the field with no placeholder, and the tooltip says so, and where the page read another figure", () => {
    const byHand = provisionView(doc("Rations", { provision: { perUnit: 4 } }), t);
    assert.deepEqual([byHand.perUnit, byHand.placeholder], [4, ""]);
    assert.ok(byHand.tip.startsWith("printed.byHand") && byHand.readsAs.includes("sourceHand"));
    const over = provisionView(doc("Rations, Iron", { ...ration, provision: { perUnit: 4 } }), t);
    assert.ok(over.tip.startsWith("printed.editedByHand"));
  });
  test("a size from the name and a foraged one say so", () => {
    assert.ok(provisionView(doc("Rations (1 week)"), t).tip.startsWith("itemSheet.provision.fromName"));
    assert.equal(provisionView(doc("Foraged Food", { foraged: "food" }), t).tip, "itemSheet.provision.fromForage");
    assert.equal(provisionView(doc("Rations (1 week)"), t).placeholder, "7");
  });
  test("a water item offers Left, its placeholder the full figure, and food does not", () => {
    const v = provisionView(doc("Waterskin/Wineskin", vessel, { system: { quantity: 4 } }), t);
    assert.deepEqual([v.showLeft, v.leftPlaceholder, v.left, v.placeholder], [true, "1", "", "0.25"]);
    assert.equal(provisionView(doc("Waterskin/Wineskin", { ...vessel, provision: { left: 0.4 } }, { system: { quantity: 4 } }), t).left, 0.4);
    assert.equal(provisionView(doc("Rations, Iron", ration), t).showLeft, false);
    const bare = provisionView(doc("Waterskin"), t);
    assert.deepEqual([bare.showLeft, bare.leftPlaceholder], [true, ""], "an unsized vessel still takes a left figure, with no figure shown for it");
  });
  test("found water hides Left and reads as water, a day a unit, foraged; a part-day standing over it keeps Left to clear", () => {
    const found = provisionView(doc("Foraged Water", { foraged: "water" }, { system: { quantity: 5 } }), t);
    assert.deepEqual([found.showLeft, found.leftPlaceholder, found.leftTip], [false, "", ""]);
    assert.equal(found.readsAs, 'itemSheet.provision.readsSized{"kind":"itemSheet.provision.kind.water","size":"itemSheet.provision.sizeOne","source":"itemSheet.provision.sourceForaged"}');
    const part = provisionView(doc("Foraged Water", { foraged: "water", provision: { left: 1.5 } }, { system: { quantity: 2 } }), t);
    assert.deepEqual([part.showLeft, part.left], [true, 1.5]);
    assert.equal(provisionView(doc("Foraged Food", { foraged: "food" }), t).showLeft, false);
  });
  test("Provides marks the declared kind, always offers Game, and an item that is no provision reads so", () => {
    assert.deepEqual(provisionView(doc("Rope"), t).options.map((o) => [o.value, o.on]), [["", true], ["food", false], ["water", false], ["none", false], ["hunt", false]]);
    assert.equal(provisionView(doc("Rope", { provision: { kind: "water" } }), t).options.find((o) => o.on).value, "water");
    assert.ok(provisionView(doc("Fresh Game", { provision: { kind: "hunt" } }), t).options.some((o) => o.value === "hunt" && o.on));
    assert.equal(provisionView(doc("Rope"), t).readsAs, "itemSheet.provision.readsNot");
    assert.equal(provisionView(doc("Rope", { provision: { kind: "none" } }), t).readsAs, "itemSheet.provision.readsNot");
  });
  test("the fieldset is offered on an ordinary item and on a weapon only once declared", () => {
    assert.equal(provisionView(doc("Rope"), t).offered, true);
    assert.equal(provisionView(doc("Sword", {}, { type: "weapon" }), t).offered, false);
    assert.equal(provisionView(doc("Sword", { provision: { kind: "food" } }, { type: "weapon" }), t).offered, true);
    // Reader and control coincide: a weapon is read as a provision only where its sheet offers the fieldset.
    const ration = provisionView(doc("Iron Rations (1 day)", {}, { type: "weapon" }), t);
    assert.deepEqual([ration.offered, ration.readsAs], [false, "itemSheet.provision.readsNot"], "a weapon named like a ration is neither offered nor read");
    const declared = provisionView(doc("Iron Rations (1 day)", { provision: { kind: "water", perUnit: 2 } }, { type: "armor" }), t);
    assert.deepEqual([declared.offered, declared.showLeft, declared.readsAs.startsWith("itemSheet.provision.readsSized")], [true, true, true], "an armour declared water is offered the fieldset and reads as water");
    assert.equal(buildItemSheetModel(base({ provision: provisionView(doc("Rope"), t) }), { isGM: true, editable: true }).details.provision.offered, true);
    assert.equal(buildItemSheetModel(base(), { isGM: true, editable: true }).details.provision, null, "a snapshot with none shows none");
  });

  // A forced deletion reads back as GONE, so the expectations can be written as plain data.
  class ForcedDeletion {}
  globalThis.foundry ??= {};
  globalThis.foundry.data ??= {};
  globalThis.foundry.data.operators ??= { ForcedDeletion };
  const GONE = "<unset>";
  const plain = (v) => (v instanceof globalThis.foundry.data.operators.ForcedDeletion ? GONE : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v);
  const fold = (typed, stored) => {
    const data = { flags: { [M]: { provision: typed } } };
    foldProvisionForm(data, stored);
    return plain(data.flags[M]);
  };
  test("the form writes the keys that hold a figure and clears the blank ones", () => {
    assert.deepEqual(fold({ kind: "food", perUnit: "3" }, null).provision, { kind: "food", perUnit: 3 });
    assert.deepEqual(fold({ kind: "", perUnit: 2 }, null).provision, { perUnit: 2 }, "as it reads is no key");
    assert.deepEqual(fold({ kind: "food", perUnit: "" }, { kind: "food", perUnit: 3 }).provision, { kind: "food", perUnit: GONE }, "blank unsets a stored key");
    assert.deepEqual(fold({ kind: "food", perUnit: null }, { kind: "food" }).provision, { kind: "food" }, "and writes nothing for a key that is not stored");
    assert.deepEqual(fold({ kind: "water", perUnit: "0", left: "0" }, null).provision, { kind: "water", left: 0 }, "nothing is no size, and an empty vessel is a figure");
    assert.deepEqual(fold({ kind: "water", perUnit: -1, left: "-3" }, null).provision, { kind: "water" });
    assert.deepEqual(fold({ kind: "bogus", perUnit: "x" }, null), {}, "junk writes nothing");
  });
  test("a control the form did not draw is not a clear", () => {
    assert.deepEqual(fold({ kind: "food", perUnit: "3" }, { kind: "water", left: 0.3 }).provision, { kind: "food", perUnit: 3, left: 0.3 });
    assert.deepEqual(fold({ kind: "water", perUnit: "3", left: "" }, { left: 0.3 }).provision, { kind: "water", perUnit: 3, left: GONE });
  });
  test("with every control blank the flag is removed whole, and with nothing stored nothing is written", () => {
    assert.deepEqual(fold({ kind: "", perUnit: "", left: "" }, { kind: "food", perUnit: 3, left: 1 }), { provision: GONE });
    assert.deepEqual(fold({ kind: "", perUnit: "", left: "" }, null), {});
    assert.deepEqual(fold({ kind: "", perUnit: "" }, {}), {});
  });
  test("a form without the fields is left alone", () => {
    const data = { name: "Rope", flags: { [M]: { gear: { capacity: 1 } } } };
    assert.deepEqual(foldProvisionForm(data, { kind: "food" }), { name: "Rope", flags: { [M]: { gear: { capacity: 1 } } } });
    assert.deepEqual(foldProvisionForm({ name: "x" }, null), { name: "x" });
  });

  Handlebars.registerHelper("localize", (key, opts) => (opts?.hash?.n != null ? `${key}:${opts.hash.n}` : String(key)));
  Handlebars.registerHelper("not", (v) => !v);
  Handlebars.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
  Handlebars.registerHelper("disabled", (v) => (v ? "disabled" : ""));
  Handlebars.registerHelper("checked", (v) => (v ? "checked" : ""));
  Handlebars.registerHelper("concat", (...args) => args.slice(0, -1).join(""));
  Handlebars.registerHelper("eq", (a, b) => a === b);
  const details = Handlebars.compile(readFileSync("templates/equipment/item-sheet/details.hbs", "utf8"));
  const render = (item, editing) => {
    const model = buildItemSheetModel(base({ provision: provisionView(item, t) }), { isGM: true, editable: true });
    return details({ ...model, editing, provisionPath: `flags.${M}.provision` });
  };
  test("the Details tab draws the Provision controls, each a labelled input on the flag, and Left only for water", () => {
    const html = render(doc("Rations", { provision: { perUnit: 4 } }), true);
    assert.ok(html.includes('name="flags.acks-extras.provision.kind"') && html.includes('name="flags.acks-extras.provision.perUnit"') && html.includes('value="4"'));
    assert.ok(!html.includes("provision.left"), "no Left for food");
    assert.ok(html.includes('data-tooltip-text="printed.byHand'), "the size's tooltip");
    assert.ok(html.includes("itemSheet.provision.readsSized"), "the Reads as line");
    const water = render(doc("Waterskin/Wineskin", vessel), true);
    assert.ok(water.includes('name="flags.acks-extras.provision.left"') && water.includes('step="0.1"'));
    assert.ok(!/\sid="/.test(html), "no literal id");
  });
  test("a sheet that is not armed disables every Provision control, and an item with no fieldset draws none", () => {
    const locked = render(doc("Rations"), false);
    const controls = locked.match(/<(?:select|input)[^>]*provision\.[^>]*>/g) ?? [];
    assert.ok(controls.length === 2 && controls.every((c) => c.includes("disabled")));
    const none = details({ ...buildItemSheetModel(base(), { isGM: true, editable: true }), editing: true, provisionPath: `flags.${M}.provision` });
    assert.ok(!none.includes("itemSheet.provision.title"));
  });
  test("a plain item can be declared Game by hand: offered, marked, written and read as game", () => {
    const hand = doc("Carcass", { provision: { kind: "hunt", perUnit: 2 } });
    const v = provisionView(hand, t);
    assert.deepEqual(v.options.find((o) => o.value === "hunt"), { value: "hunt", label: "itemSheet.provision.provides.hunt", on: true });
    assert.ok(v.readsAs.includes("itemSheet.provision.kind.hunt"));
    assert.deepEqual(fold({ kind: "hunt", perUnit: "" }, null).provision, { kind: "hunt" });
  });
}

console.log("item sheet: the Weather field");
{
  const { weatherView, foldWeatherForm } = await import("../scripts/equipment/item-sheet/weather-fields.mjs");
  const { SHELTER_WORDS } = await import("../scripts/formation/shelter.mjs");
  const { default: Handlebars } = await import("handlebars");
  const { readFileSync } = await import("node:fs");
  const t = (key, data) => (data && Object.keys(data).length ? `${key}${JSON.stringify(data)}` : key);
  const M = "acks-extras";
  const doc = (name, shelter, type = "item") => ({ name, type, flags: { [M]: shelter === undefined ? {} : { shelter } }, getFlag(s, k) { return this.flags[s]?.[k]; } });

  test("the fieldset is offered on an item and on armour, and on a weapon never", () => {
    assert.equal(weatherView(doc("Rope"), t).offered, true);
    assert.equal(weatherView(doc("Hide", undefined, "armor"), t).offered, true);
    assert.equal(weatherView(doc("Fur Cap", undefined, "weapon"), t).offered, false);
    assert.equal(weatherView(doc("Fur Cap", true, "weapon"), t).offered, false, "not even declared");
    assert.equal(buildItemSheetModel(base({ weather: weatherView(doc("Rope"), t) }), { isGM: true, editable: true }).details.weather.offered, true);
    assert.equal(buildItemSheetModel(base({ weather: weatherView(doc("Fur Cap", undefined, "weapon"), t) }), { isGM: true, editable: true }).details.weather, null);
    assert.equal(buildItemSheetModel(base(), { isGM: true, editable: true }).details.weather, null, "a snapshot with none shows none");
  });
  test("the select offers As it reads, Yes and No, marking the stored one", () => {
    const marked = (item) => weatherView(item, t).options.map((o) => [o.value, o.on]);
    assert.deepEqual(marked(doc("Rope")), [["", true], ["true", false], ["false", false]]);
    assert.deepEqual(marked(doc("Rope", true)), [["", false], ["true", true], ["false", false]]);
    assert.deepEqual(marked(doc("Rope", false)), [["", false], ["true", false], ["false", true]]);
  });
  test("the note reads its four ways", () => {
    assert.equal(weatherView(doc("Fur-lined Cloak"), t).readsAs, 'itemSheet.weather.readsName{"word":"Fur"}', "the first listed word the name carries");
    assert.equal(weatherView(doc("Rope", true), t).readsAs, "itemSheet.weather.readsHand");
    assert.equal(weatherView(doc("Warm Cloak", false), t).readsAs, "itemSheet.weather.readsNotHand");
    assert.equal(weatherView(doc("Rope"), t).readsAs, "itemSheet.weather.readsNot");
  });
  test("the tooltip lists the code's own words and ends with the page reference", () => {
    const tip = weatherView(doc("Rope"), t).tip;
    assert.equal(tip, `itemSheet.weather.tip${JSON.stringify({ words: SHELTER_WORDS.join(", ") })}`);
    const lang = JSON.parse(readFileSync("lang/en.json", "utf8"))["ACKS-EQUIPMENT"].itemSheet.weather;
    assert.ok(lang.tip.endsWith("(RR 277–279)") && lang.tip.includes("{words}") && !SHELTER_WORDS.some((w) => lang.tip.includes(w)), "the words come from the code");
  });

  class ForcedDeletion {}
  globalThis.foundry ??= {};
  globalThis.foundry.data ??= {};
  globalThis.foundry.data.operators ??= { ForcedDeletion };
  const gone = (v) => v instanceof globalThis.foundry.data.operators.ForcedDeletion;
  const fold = (typed, stored) => {
    const data = { flags: { [M]: { shelter: typed } } };
    foldWeatherForm(data, stored);
    return data.flags[M];
  };
  test("the form writes a boolean for the strings the select posts, and clears on As it reads", () => {
    assert.equal(fold("true", undefined).shelter, true);
    assert.equal(fold("false", undefined).shelter, false, "the string false is no truthy value");
    assert.equal(fold("false", true).shelter, false);
    assert.ok(gone(fold("", true).shelter) && gone(fold("", false).shelter), "a stored word is unset, false included");
    assert.ok(!("shelter" in fold("", undefined)), "nothing stored, nothing written");
  });
  test("a form without the select is left alone", () => {
    const data = { name: "Rope", flags: { [M]: { gear: { capacity: 1 } } } };
    assert.deepEqual(foldWeatherForm(data, true), { name: "Rope", flags: { [M]: { gear: { capacity: 1 } } } });
    assert.deepEqual(foldWeatherForm({ name: "x" }, null), { name: "x" });
  });

  Handlebars.registerHelper("localize", (key) => String(key));
  Handlebars.registerHelper("not", (v) => !v);
  Handlebars.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
  Handlebars.registerHelper("disabled", (v) => (v ? "disabled" : ""));
  Handlebars.registerHelper("checked", (v) => (v ? "checked" : ""));
  Handlebars.registerHelper("concat", (...args) => args.slice(0, -1).join(""));
  Handlebars.registerHelper("eq", (a, b) => a === b);
  const details = Handlebars.compile(readFileSync("templates/equipment/item-sheet/details.hbs", "utf8"));
  const render = (item, editing) => details({
    ...buildItemSheetModel(base({ weather: weatherView(item, t) }), { isGM: true, editable: true }),
    editing, shelterPath: `flags.${M}.shelter`,
  });
  test("the Details tab draws the select in its label with an aria-label and a text tooltip, and the note", () => {
    const html = render(doc("Rope", false), true);
    assert.ok(html.includes("itemSheet.weather.title"));
    assert.ok(html.includes('name="flags.acks-extras.shelter"') && html.includes('aria-label="ACKS-EQUIPMENT.itemSheet.weather.label"'));
    const label = html.match(/<label[^>]*data-tooltip-text="itemSheet\.weather\.tip[^>]*>/);
    assert.ok(label && !/\stitle=/.test(label[0]), "a core tooltip, never a title");
    assert.ok(html.includes('<option value="false" selected>') && html.includes("itemSheet.weather.readsNotHand"));
    assert.ok(!/\sid="/.test(html), "no literal id");
    assert.ok(/<label[^>]*>\s*<span[^>]*>[^<]*weather\.label[^<]*<\/span>\s*<select/.test(html), "the select sits in its label");
  });
  test("a sheet that is not armed disables the select, and a weapon draws no fieldset", () => {
    assert.match(render(doc("Rope"), false).match(/<select[^>]*shelter[^>]*>/)[0], /disabled/);
    assert.ok(!render(doc("Fur Cap", undefined, "weapon"), true).includes("itemSheet.weather.title"));
  });
}

console.log(`item sheet: ${passed} checks passed`);
