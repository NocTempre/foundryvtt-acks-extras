/**
 * Item loss from damage: the budget a plan spends and what each write lands on
 * the item. Every figure, item and material below is INVENTED; none is read
 * off a page. The threshold is -9 with a step of 4, light ends at 2 stone and
 * heavy begins at 5, and a full stone costs 3 AC.
 *
 * Run: npm test
 */
import assert from "node:assert";

globalThis.acksExtras ??= {};
const SETTINGS_STATE = { overlayItemLoss: true };
// An interpolating mock: a format result carries its data, so a tooltip's
// parts can be asserted by name.
globalThis.game = {
  settings: { get: (_m, k) => SETTINGS_STATE[k] },
  i18n: {
    has: () => false,
    localize: (x) => x,
    format: (k, d = {}) => (Object.keys(d).length ? `${k} ${JSON.stringify(d)}` : k),
  },
  modules: { get: () => ({ active: false }) },
  users: { activeGM: null },
};
class StubApplicationV2 {
  constructor(options = {}) { this.options = options; }
  render() { return this; }
  close() { return this; }
}
// A confirm the way core resolves one: a pressed button answers its callback
// and, where that is nullish, its own action string; closing answers null.
let pressed = "yes";
const asked = [];
class DialogV2 {
  static async prompt() { return null; }
  static async confirm({ yes = {}, no = {}, ...config } = {}) {
    yes.callback ??= () => true;
    no.callback ??= () => false;
    asked.push(config);
    if (pressed === "close") return null;
    return (await { yes, no }[pressed].callback()) ?? pressed;
  }
}
globalThis.foundry = {
  utils: { deepClone: (x) => JSON.parse(JSON.stringify(x)), randomID: () => "rand0000", mergeObject: (a, b) => ({ ...a, ...b }) },
  data: { operators: { ForcedDeletion: class ForcedDeletion {} } },
  applications: {
    api: { ApplicationV2: StubApplicationV2, HandlebarsApplicationMixin: (Base) => class extends Base {}, DialogV2 },
    handlebars: { loadTemplates: () => {} },
    instances: new Map(),
  },
};

const { planItemLoss, materialOf } = await import("../scripts/equipment/overlays/item-loss.mjs");
const { applyItemLoss, planMarkup } = await import("../scripts/equipment/item-loss-flow.mjs");
const { loseArmourClass, setItemLossAc, clearScavenged, setScavenged, scavengeItem } = await import("../scripts/equipment/actions.mjs");
const { itemLossAcOf } = await import("../scripts/equipment/properties.mjs");
const { conditionOf } = await import("../scripts/equipment/item-sheet/snapshot.mjs");
const { restoreItemLoss } = await import("../scripts/equipment/item-loss-flow.mjs");
const { registerTable, unregisterTable, PRIORITY } = await import("../scripts/lib/tables.mjs");

let pass = 0;
const check = (label, cond) => { assert.ok(cond, label); pass++; };

const FIGURES = { threshold: -9, step: 4, clothingStones: 1, lightMax: 2, heavyMin: 5, acPerStone: 3 };
registerTable({
  id: "equipment",
  tables: {
    itemLoss: FIGURES,
    itemLossMaterials: { fire: { materials: ["wood", "cloth", "leather"] } },
    // Invented scavenged rows: a roll of 1 changes nothing, a 10 costs armour class.
    scavengedArmorEquipment: {
      4: { category: "Alpha", effect: "-", value: "100%", min: 1, max: 4 },
      20: { category: "Gamma", effect: "-2 AC", value: "-40%", min: 5, max: 20 },
    },
  },
}, { priority: PRIORITY.WORLD, source: "test" });

/** An item document that records its writes, the way the sheet's own writers see one. */
let writes = 0;
const doc = (name, w6, { type = "item", cat, material = "wood", ac = 0 } = {}) => {
  const flags = { material };
  if (cat) flags.lossCategory = cat;
  const system = { cost: 0, weight6: w6, quantity: 1 };
  if (type === "armor") Object.assign(system, { ac: { value: ac }, type: "heavy", equipped: false });
  return {
    id: name.replaceAll(/\W/g, ""), name, type, system, _flags: flags, effects: [],
    getFlag(_m, k) { return this._flags[k]; },
    async setFlag(_m, k, v) { writes++; this._flags[k] = v; },
    async unsetFlag(_m, k) { writes++; delete this._flags[k]; },
    async update(u) {
      writes++;
      for (const [path, v] of Object.entries(u)) {
        if (path.startsWith("flags.acks-extras.")) this._flags[path.slice("flags.acks-extras.".length)] = v;
        else if (path === "system.ac.value") this.system.ac.value = v;
        else if (path === "system.weight6") this.system.weight6 = v;
        else if (path === "system.cost") this.system.cost = v;
      }
    },
  };
};
const actorOf = (items) => ({
  items: Object.assign(items.slice(), { filter: (f) => items.filter(f), find: (f) => items.find(f), get: (id) => items.find((i) => i.id === id), size: items.length }),
});
const NO_LOADOUT = { handShields: [], armor: null };
const ids = (list) => list.map((e) => e.item.id).join();

// --- a light item is destroyed only when the budget covers it ------------------
// -13 hp risks 2 stone = 12 sixths.
const sack = doc("Sack", 6, { cat: "handsOrTorso" });
const crate = doc("Crate", 12, { cat: "inBackpack" });
const flask = doc("Flask", 1, { cat: "hangingFromPack" });
const front = planItemLoss(actorOf([sack, crate, flask]), NO_LOADOUT, { hp: -13, damageType: "fire" });
check("a risk of 2 stone from -13 hp", front.ready && front.stones === 2);
check("front: the first light item is destroyed whole", ids(front.destroyed) === "Sack");
check("front: the next light item, reached with less than its weight, is marred and survives", front.destroyed.length === 1 && ids(front.marred) === "Crate" && front.marred[0].damage6 === 6);
check("front: the budget ends at the marred item, so nothing after it is touched", front.damaged.length === 0 && !ids(front.destroyed).includes("Flask") && !ids(front.marred).includes("Flask"));

const rear = planItemLoss(actorOf([sack, crate, flask]), NO_LOADOUT, { hp: -13, damageType: "fire", fromRear: true });
check("rear: the smallest item goes first, then the next is reached with 11 of its 12 sixths", ids(rear.destroyed) === "Flask" && ids(rear.marred) === "Crate" && rear.marred[0].damage6 === 11);
check("rear: the budget ends there, so the last in the order is untouched", !ids(rear.destroyed).includes("Sack") && rear.damaged.length === 0);

const exact = planItemLoss(actorOf([doc("Tin", 6, { cat: "handsOrTorso" })]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("an item whose weight equals the budget left is destroyed, not marred", ids(exact.destroyed) === "Tin" && exact.marred.length === 0);

// --- a heavy item under one full stone has no effect ---------------------------
// -9 hp risks 1 stone = 6 sixths; a 4-sixths item leaves 2 for the armour.
const rag = doc("Rag", 4, { cat: "handsOrTorso" });
const plate = doc("Plate", 30, { type: "armor", cat: "armour", ac: 6, material: "leather" });
const thin = planItemLoss(actorOf([rag, plate]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("a heavy item takes the budget that is left, under one stone", ids(thin.damaged) === "Plate" && thin.damaged[0].damage6 === 2 && thin.damaged[0].stones === 0 && thin.damaged[0].acLost === 0);
writes = 0;
const thinApplied = await applyItemLoss(thin);
check("applying a plan whose only heavy damage is under a stone changes nothing on the armour", plate.system.ac.value === 6 && plate._flags.itemLossAc === undefined && plate._flags.scavenged === undefined);
check("and the result does not count it as damaged", thinApplied.applied && thinApplied.damaged === 0 && thinApplied.acLost === 0);
check("a marred item and an idle heavy item write nothing at all beyond the destroyed mark", writes === 1 && rag._flags.destroyed === true);
const none = await applyItemLoss(front);
check("a marred item is not written", none.destroyed === 1 && crate._flags.destroyed === undefined && crate.system.weight6 === 12);

const full = planItemLoss(actorOf([plate]), NO_LOADOUT, { hp: -13, damageType: "fire" });
check("two full stones of damage cost the figure per stone", full.damaged[0].stones === 2 && full.damaged[0].acLost === 6);

// --- a destroyed item is not planned again; its contents still find their holder ---
// -9 hp risks 1 stone = 6 sixths; from the rear the hanging pack is struck first.
const wrecked = doc("Wrecked", 6, { cat: "handsOrTorso" });
wrecked._flags.destroyed = true;
const again = planItemLoss(actorOf([wrecked, doc("Whole", 6, { cat: "handsOrTorso" })]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("an item already flagged destroyed is left out of the plan", ids(again.destroyed) === "Whole" && again.survivors === 0);
const tin = doc("Tin", 6, { cat: "inBackpack" });
const pack = doc("Pack", 6);
pack._flags.destroyed = true;
pack._flags.strap = "back";
const rope = doc("Rope", 6);
rope._flags.containedIn = "Pack";
const held = planItemLoss(actorOf([tin, pack, rope]), NO_LOADOUT, { hp: -9, damageType: "fire", fromRear: true });
check("the contents of a destroyed container still find their holder", ids(held.destroyed) === "Rope");

// --- a stack and a bundle weigh as stacked ------------------------------------
const bolts = doc("Bolts", 2, { cat: "handsOrTorso" });
bolts.system.quantity = 5;
const stacked = planItemLoss(actorOf([bolts]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("a stack is planned at its whole weight, not the per-unit figure", stacked.destroyed.length === 0 && stacked.marred.length === 1 && stacked.marred[0].weight6 === 10);

// The system's current shape is a plain whole number on every Physical Item, a weapon and armour included.
const flatBolts = doc("Quarrels", 2, { cat: "handsOrTorso" });
flatBolts.system.quantity = 5;
const flatStacked = planItemLoss(actorOf([flatBolts]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("a plain-number stack is planned at its whole weight", flatStacked.destroyed.length === 0 && flatStacked.marred.length === 1 && flatStacked.marred[0].weight6 === 10);
const flatSpears = doc("Spears", 2, { type: "weapon", cat: "handsOrTorso" });
flatSpears.system.quantity = 3;
const spearLoss = planItemLoss(actorOf([flatSpears]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("a weapon with a quantity of 3 is planned at three times its weight", spearLoss.destroyed.length + spearLoss.marred.length === 1 && [...spearLoss.destroyed, ...spearLoss.marred][0].weight6 === 6);
const flatSword = doc("Sword", 2, { type: "weapon", cat: "handsOrTorso" });
flatSword.system.quantity = 1;
const swordLoss = planItemLoss(actorOf([flatSword]), NO_LOADOUT, { hp: -9, damageType: "fire" });
check("a weapon with a quantity of 1 is planned at its own weight", [...swordLoss.destroyed, ...swordLoss.marred].length === 1 && [...swordLoss.destroyed, ...swordLoss.marred][0].weight6 === 2);

// --- the material guess reads whole words --------------------------------------
const mat = (name) => materialOf({ name, type: "item", getFlag: () => undefined });
check("Boiled Leather is leather, not oil", mat("Boiled Leather Armor") === "leather");
check("a potion is not a pot", mat("Potion of Healing") !== "ceramic" && mat("Clay Pot") === "ceramic");
check("oil and compounds the page words allow still read", mat("Flask of Oil") === "combustible" && mat("Torches") === "combustible" && mat("Longbow") === "wood" && mat("Spellbook") === "paper" && mat("Hourglass") === "glass");

// --- the card shows both -------------------------------------------------------
const card = planMarkup(front, { damageType: "fire", fromRear: false, figures: FIGURES });
check("the card lists the marred item under its own heading, marked as having no effect", card.includes('itemLoss.marredHead') && card.includes('Crate') && card.includes('itemLoss.noEffect'));
check("the marred item's tooltip names its weight, the light bound and what was left", card.includes('marredTip') && card.includes('&quot;left&quot;:&quot;1&quot;') && card.includes('&quot;weight&quot;:&quot;2&quot;') && card.includes('&quot;light&quot;:2'));
const idleCard = planMarkup(thin, { damageType: "fire", fromRear: false, figures: FIGURES });
check("a heavy item under a stone is marked as having no effect on the card", idleCard.includes('Plate') && idleCard.includes('itemLoss.noEffect'));

// --- item-loss AC survives a scavenged write -----------------------------------
const mail = doc("Mail", 30, { type: "armor", ac: 6 });
await loseArmourClass(mail, 2);
check("losing AC lowers the armour and is stored under its own flag", mail.system.ac.value === 4 && mail._flags.itemLossAc === 2 && itemLossAcOf(mail) === 2 && mail._flags.scavenged === undefined);
check("the baseline is kept so the loss can be undone", mail._flags.pristine?.ac === 6);

const rolled = await scavengeItem(mail, { roll: () => 1 });
check("rolling a scavenged condition keeps the item-loss AC", mail._flags.itemLossAc === 2 && mail.system.ac.value === Math.max(0, 6 + rolled.cond.ac - 2));
const rerolled = await scavengeItem(mail, { roll: () => 10 });
check("re-rolling it replaces the scavenged part and keeps the loss", mail._flags.itemLossAc === 2 && mail.system.ac.value === Math.max(0, 6 + rerolled.cond.ac - 2));
await setScavenged(mail, { labels: ["Worn"], damage: 0, attack: 0, initiative: 0, encumbrance: 0, ac: -1, breaks: false, cannotSneak: false, notes: [], valueMultiplier: 1 });
check("picking a condition keeps it too", mail._flags.itemLossAc === 2 && mail.system.ac.value === 3);

const view = conditionOf(mail, null);
check("the Durability tab reads the armour as damaged, now of full, with the loss counted", view.damaged === true && view.acNow === 3 && view.acFull === 6);
check("its AC tooltip names the full figure and each part", /acFull \{"n":6\}/.test(view.acTip) && /acScavenged \{"n":-1\}/.test(view.acTip) && /acItemLoss \{"n":2,"cite":"[^"]*itemLoss\.byHand"\}/.test(view.acTip));

await clearScavenged(mail);
check("clearing the scavenged condition leaves the item-loss AC and the baseline", mail._flags.scavenged === undefined && mail._flags.itemLossAc === 2 && mail.system.ac.value === 4 && mail._flags.pristine?.ac === 6);
const lossOnly = conditionOf(mail, null);
check("an armour with item loss alone is damaged, and its tooltip has no scavenged part", lossOnly.damaged === true && !/acScavenged/.test(lossOnly.acTip) && /acItemLoss/.test(lossOnly.acTip));

await loseArmourClass(mail, 9);
check("losses accumulate and the armour never goes below 0", mail._flags.itemLossAc === 11 && mail.system.ac.value === 0);
check("a loss of nothing, or on a non-armour, is refused", (await loseArmourClass(mail, 0)) === false && (await loseArmourClass(doc("Sack2", 6), 2)) === false && mail._flags.itemLossAc === 11);

await setItemLossAc(mail, 0);
check("setting the loss to 0 restores the armour and drops the baseline", mail.system.ac.value === 6 && mail._flags.itemLossAc === undefined && mail._flags.pristine === undefined);
check("a clean armour is not damaged", conditionOf(mail, null).damaged === false);

// --- the Durability tab's restore control ----------------------------------------
await loseArmourClass(mail, 3);
check("the tab's condition carries the lost count for the control", conditionOf(mail, null).itemLossAc === 3 && conditionOf(doc("Whole", 30, { type: "armor", ac: 6 }), null).itemLossAc === 0);
asked.length = 0;
pressed = "no";
check("a Cancel restores nothing", (await restoreItemLoss(mail)) === false && itemLossAcOf(mail) === 3 && mail.system.ac.value === 3);
pressed = "close";
check("a closed confirm restores nothing", (await restoreItemLoss(mail)) === false && itemLossAcOf(mail) === 3);
check("each ask names the item and the count, and the module's classes", asked.length === 2 && asked.every((a) => /restoreBody \{&quot;name&quot;:&quot;Mail&quot;,&quot;n&quot;:3\}/.test(a.content) && a.classes.includes("acks-extras-scroll")));
pressed = "yes";
check("a yes gives the armour class back, drops the flag and the baseline", (await restoreItemLoss(mail)) === true && mail.system.ac.value === 6 && mail._flags.itemLossAc === undefined && mail._flags.pristine === undefined);
asked.length = 0;
check("with nothing lost there is nothing to ask", (await restoreItemLoss(mail)) === false && asked.length === 0);
await setScavenged(mail, { labels: ["Worn"], damage: 0, attack: 0, initiative: 0, encumbrance: 0, ac: -1, breaks: false, cannotSneak: false, notes: [], valueMultiplier: 1 });
await loseArmourClass(mail, 2);
pressed = "yes";
await restoreItemLoss(mail);
check("a restore leaves the scavenged condition standing", mail._flags.itemLossAc === undefined && mail._flags.scavenged?.ac === -1 && mail.system.ac.value === 5);
await clearScavenged(mail);

registerTable({
  id: "equipment",
  cites: { itemLoss: "XX p. 1" },
  tables: { itemLoss: FIGURES, itemLossMaterials: { fire: { materials: ["wood"] } } },
}, { priority: PRIORITY.WORLD, source: "test" });
await loseArmourClass(mail, 1);
check("with the figures imported the item-loss part cites the page they were read from", /"cite":"XX p\. 1"/.test(conditionOf(mail, null).acTip));
await setItemLossAc(mail, 0);

unregisterTable("equipment", { priority: PRIORITY.WORLD });
console.log(`test-item-loss: ${pass} checks passed`);
