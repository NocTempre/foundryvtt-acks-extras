/**
 * What a player may be told of an item's magic: the `detected` mark, the one
 * reader `magicKnowledge`, the curse marks and their reader `curseKnowledge`,
 * the item sheet and slot label gated on it while the
 * slot rule still counts the truth, the disguise field rules shared by
 * `disguiseItem` and `disguiseData`, and the identification listener that
 * lifts a name and reveals. All data is invented; no Foundry.
 *
 * Run: npm test
 */
import assert from "node:assert";
import { passed, testAsync as test } from "./suite.mjs";

globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.game = {
  user: { isGM: false },
  settings: { get: () => null },
  i18n: { localize: (x) => x, format: (k) => k, has: () => false },
  modules: { get: () => ({ active: false }) },
};
globalThis.foundry = {
  utils: {},
  data: { fields: {} },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (B) => class extends B {}, DialogV2: class {} }, handlebars: {} },
};

const { magicKnowledge, curseKnowledge, markIdentified, toggleDetected, toggleCursed, toggleCurseKnown, slotUse, isMagical } = await import("../scripts/lib/item-model.mjs");
const T = await import("../scripts/lib/tables.mjs");
const vocab = await import("../scripts/lib/vocab.mjs");
const { buildItemSheetModel } = await import("../scripts/equipment/item-sheet/view-model.mjs");
const { magicSnapshotOf } = await import("../scripts/equipment/item-sheet/snapshot.mjs");
const { disguiseData, disguisePatch, revealPatch } = await import("../scripts/equipment/disguise-logic.mjs");
const { disguiseItem, revealItem, isDisguised } = await import("../scripts/equipment/actions.mjs");
const { stripSecrets, secretInner } = await import("../scripts/lib/secrets.mjs");
const { revealOnIdentify } = await import("../scripts/markets/engine/identify-reveal.mjs");
const { availableMethods, METHODS } = await import("../scripts/markets/engine/identify.mjs");

/** An item document double: markets flag, disguise flag, source fields, update. */
function mockItem({ type = "weapon", name = "Test Blade", markets = {}, system = {} } = {}) {
  const item = {
    type,
    name,
    img: "icons/svg/sword.svg",
    isOwner: true,
    system: { cost: 100, description: "<p>Plain.</p>", damage: { base: { formula: "1d6" } }, ac: { value: 0 }, ...system },
    flags: { "acks-extras": { markets } },
    getFlag(_m, key) { return this.flags["acks-extras"][key]; },
    async setFlag(_m, key, value) { this.flags["acks-extras"][key] = value; },
    async unsetFlag(_m, key) { delete this.flags["acks-extras"][key]; },
    async update(patch) {
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.split(".");
        let at = this;
        for (const k of keys.slice(0, -1)) at = at[k];
        at[keys.at(-1)] = value;
      }
    },
  };
  return item;
}

const magicFlag = (over = {}) => ({ magic: true, identified: "none", ...over });

/** A minimal item-sheet snapshot, the shape `buildItemSheetModel` reads. */
const snap = (magic) => ({
  id: "i1", name: "Test Blade", img: "x.svg", type: "weapon", baseType: "sword", description: "", tags: [],
  qty: 1, stackable: false, weight6: 1, cost: 5, valueMode: "priced", wearable: false, worn: false, wornSlot: null, slotGuess: null,
  favorite: null, split: false, magic, disguise: { enabled: false, active: false }, named: null, container: null, spellbook: null,
  chart: null, condition: null, rolls: [], effects: { own: [{ id: "e1", label: "Glow", detail: "", when: "" }], inherited: [] },
  price: { lines: [], final: 5, apparent: 5 }, variations: [], acceptKinds: [], pins: [],
});

console.log("magicKnowledge");

await test("an absent detected key counts as known, for a player and for a Judge", () => {
  const item = mockItem({ markets: magicFlag() });
  assert.equal(magicKnowledge(item, { isGM: false }).known, true);
  assert.equal(magicKnowledge(item, { isGM: true }).known, true);
  assert.equal(magicKnowledge(item, { isGM: false }).detected, true);
});

await test("detected:false hides the magic from a player and not from a Judge", () => {
  const item = mockItem({ markets: magicFlag({ detected: false }) });
  assert.deepEqual(magicKnowledge(item, { isGM: false }), { magical: true, detected: false, identified: "none", known: false });
  assert.equal(magicKnowledge(item, { isGM: true }).known, true);
});

await test("a mundane item is never known magic", () => {
  assert.equal(magicKnowledge(mockItem({ markets: {} }), { isGM: true }).known, false);
  assert.equal(magicKnowledge(mockItem({ markets: { detected: false } }), { isGM: false }).known, false);
});

await test("the viewer defaults to the current user's seat", () => {
  const item = mockItem({ markets: magicFlag({ detected: false }) });
  game.user.isGM = true;
  assert.equal(magicKnowledge(item).known, true);
  game.user.isGM = false;
  assert.equal(magicKnowledge(item).known, false);
});

console.log("item sheet gating");

/** What the sheet shows for an item whose markets flag is `markets`, read the way the snapshot reads it. */
const sheetFor = (markets, viewer) => buildItemSheetModel(snap(magicSnapshotOf(mockItem({ markets }), markets)), { editable: true, ...viewer });
const AURA = { aura: "arcane" };

await test("a player sees no identify button, effects note or aura on an undetected magic item", () => {
  const m = sheetFor(magicFlag({ ...AURA, detected: false }), { isGM: false });
  assert.equal(m.details.identifyOffered, false);
  assert.equal(m.effects.hiddenByIdentification, false);
  assert.deepEqual(m.effects.own, []);
  // The aura shows from the second step: the gate, not the step, hides it here.
  const partial = sheetFor(magicFlag({ ...AURA, detected: false, identified: "partial" }), { isGM: false });
  assert.equal(partial.art.aura, null);
});

await test("with detected absent the player's sheet is what it is today", () => {
  const m = sheetFor(magicFlag(AURA), { isGM: false });
  assert.equal(m.details.identifyOffered, true);
  assert.equal(m.effects.hiddenByIdentification, true);
  assert.equal(sheetFor(magicFlag({ ...AURA, identified: "partial" }), { isGM: false }).art.aura, "arcane");
});

await test("a Judge sees the identify state and aura unchanged", () => {
  const gm = sheetFor(magicFlag({ ...AURA, detected: false, identified: "partial" }), { isGM: true });
  assert.equal(gm.art.aura, "arcane");
  assert.equal(gm.appearance.magic, true);
});

await test("a detected item at step one still offers identification and the effects note", () => {
  const m = sheetFor(magicFlag({ ...AURA, detected: true }), { isGM: false });
  assert.equal(m.details.identifyOffered, true);
  assert.equal(m.effects.hiddenByIdentification, true);
});

console.log("the Judge's detected mark");

await test("toggleDetected turns an absent or true mark off, a false one on, and keeps every other key", () => {
  assert.deepEqual(toggleDetected({ magic: true, identified: "partial", aura: "arcane" }), { magic: true, identified: "partial", aura: "arcane", detected: false });
  assert.deepEqual(toggleDetected({ magic: true, detected: true }), { magic: true, detected: false });
  assert.deepEqual(toggleDetected({ magic: true, detected: false }), { magic: true, detected: true });
  const flag = { magic: true };
  toggleDetected(flag);
  assert.equal("detected" in flag, false, "the input is not mutated, so an absent key stays absent until a Judge turns it off");
});

await test("the mark turns a player's view off and on", () => {
  const flag = magicFlag();
  const off = toggleDetected(flag);
  assert.equal(magicKnowledge(mockItem({ markets: off }), { isGM: false }).known, false);
  assert.equal(magicKnowledge(mockItem({ markets: toggleDetected(off) }), { isGM: false }).known, true);
  assert.equal(magicKnowledge(mockItem({ markets: off }), { isGM: true }).known, true, "a Judge still knows");
});

await test("a Judge sees the Detected control on a magical item, reading the flag", () => {
  const unmarked = sheetFor(magicFlag(AURA), { isGM: true });
  assert.equal(unmarked.appearance.magic, true);
  assert.equal(unmarked.appearance.detected, true, "absent reads as detected");
  assert.equal(sheetFor(magicFlag({ ...AURA, detected: false }), { isGM: true }).appearance.detected, false);
  assert.equal(sheetFor(magicFlag({ ...AURA, detected: true }), { isGM: true }).appearance.detected, true);
});

await test("a mundane item offers a Judge no Detected control, and a player never gets one", () => {
  assert.equal(sheetFor({}, { isGM: true }).appearance.magic, false, "the template shows the control only inside appearance.magic");
  assert.equal(sheetFor(magicFlag(AURA), { isGM: false }).appearance, null);
  assert.equal(sheetFor(magicFlag({ ...AURA, detected: false }), { isGM: false }).appearance, null);
  assert.equal(sheetFor(magicFlag(AURA), { isGM: true, previewAsPlayer: true }).appearance, null, "a Judge previewing as a player has none");
});

console.log("the value badge on an undetected item");

/** The value badge for a snapshot with `magic`, price and disguise as given. */
const badgeFor = (markets, viewer, { disguised = false } = {}) => {
  const s = snap(magicSnapshotOf(mockItem({ markets }), markets));
  s.price = { lines: [], final: 10_000, apparent: 15 };
  if (disguised) s.disguise = { enabled: true, active: true, trueName: "Test Blade", apparentName: "Old Sword" };
  return buildItemSheetModel(s, { editable: true, ...viewer }).band;
};

await test("a player's undetected item reads an ordinary value with the ordinary tooltip", () => {
  const b = badgeFor(magicFlag({ detected: false }), { isGM: false });
  assert.equal(b.value, "15 gp", "the figure is still the apparent one");
  assert.equal(b.valueTip, "value");
  assert.equal(b.valueEditable, false);
});

await test("an undetected disguised item does not say its value is the disguise's", () => {
  const b = badgeFor(magicFlag({ detected: false, identified: "full" }), { isGM: false }, { disguised: true });
  assert.equal(b.valueReason, "maskValue");
  assert.equal(b.valueTip, "value");
});

await test("a detected disguised item keeps its apparent and mask tooltips for a player", () => {
  assert.equal(badgeFor(magicFlag(), { isGM: false }).valueTip, "apparent");
  assert.equal(badgeFor(magicFlag({ detected: true }), { isGM: false }).valueTip, "apparent");
  assert.equal(badgeFor(magicFlag({ detected: true, identified: "full" }), { isGM: false }, { disguised: true }).valueTip, "maskValue");
});

await test("a Judge's tooltip is unchanged by the mark", () => {
  assert.equal(badgeFor(magicFlag({ detected: false }), { isGM: true }).valueTip, "value");
  assert.equal(badgeFor(magicFlag({ detected: false }), { isGM: true }, { disguised: true }).valueTip, "trueValue");
  assert.equal(badgeFor(magicFlag(), { isGM: true }, { disguised: true }).valueTip, "trueValue");
});

/** The Details tab's price ledger for a snapshot with a two-line build-up to 10000 and an apparent 15. */
const ledgerFor = (markets, viewer, { disguised = false } = {}) => {
  const s = snap(magicSnapshotOf(mockItem({ markets }), markets));
  s.price = {
    base: 400,
    lines: [
      { key: "listed", label: "Listed", op: null, amount: 400, running: 400 },
      { key: "masterwork", label: "Masterwork", op: "add", amount: 9600, running: 10_000 },
    ],
    final: 10_000,
    apparent: 15,
  };
  if (disguised) s.disguise = { enabled: true, active: true, trueName: "Test Blade", apparentName: "Old Sword" };
  const model = buildItemSheetModel(s, { editable: true, ...viewer });
  return { price: model.details.price, badge: model.band.value };
};

await test("a player's price ledger is the one line the value badge reads, whether or not the magic is detected", () => {
  for (const markets of [magicFlag({ detected: false }), magicFlag(), magicFlag({ detected: true })]) {
    const { price, badge } = ledgerFor(markets, { isGM: false });
    assert.deepEqual(price.lines.map((l) => l.key), ["apparent"], "no build-up line reaches a player");
    assert.equal(price.lines[0].runningLabel, badge);
    assert.equal(price.finalLabel, badge);
  }
  const masked = ledgerFor(magicFlag({ detected: false, identified: "full" }), { isGM: false }, { disguised: true });
  assert.deepEqual(masked.price.lines.map((l) => l.key), ["apparent"], "a disguise's ledger is one line too");
  assert.equal(masked.price.finalLabel, masked.badge);
});

await test("a Judge's price ledger keeps the build-up, and a Judge previewing as a player gets the player's", () => {
  const judge = ledgerFor(magicFlag({ detected: false }), { isGM: true });
  assert.deepEqual(judge.price.lines.map((l) => l.key), ["listed", "masterwork"]);
  assert.equal(judge.price.finalLabel, "10000 gp");
  assert.equal(ledgerFor(magicFlag({ detected: false }), { isGM: true }, { disguised: true }).price.lines.length, 2);
  assert.deepEqual(ledgerFor(magicFlag({ detected: false }), { isGM: true, previewAsPlayer: true }).price.lines.map((l) => l.key), ["apparent"]);
});

console.log("slot label vs enforcement");

const ring = (markets) => mockItem({ type: "item", markets });

/** Give the ring place an invented capacity as an import would, run `fn`, withdraw it. */
const withRingCapacity = (capacity, fn) => {
  T.registerTable({ id: vocab.WEAR_SLOTS_DOC, tables: { [vocab.RING_CAPACITY_TABLE]: { capacity } } }, { priority: T.PRIORITY.WORLD, source: "import" });
  try { return fn(); } finally { T.unregisterTable(vocab.WEAR_SLOTS_DOC, { priority: T.PRIORITY.WORLD }); }
};

await test("a player's count and full mark both leave an undetected item out; a Judge's keep the truth", () => {
  withRingCapacity(1, () => {
    const items = [ring(magicFlag({ detected: false })), ring(magicFlag())];
    const player = slotUse("ring", items, { viewer: { isGM: false } });
    const gm = slotUse("ring", items, { viewer: { isGM: true } });
    assert.equal(slotUse("ring", items).magic, 2);
    assert.equal(slotUse("ring", items).full, true, "no viewer: the truth, two against a cap of one");
    assert.equal(player.magic, 1, "the label counts only known magic");
    assert.equal(gm.magic, 2, "a Judge's label counts the truth");
    assert.equal(player.full, false, "one known against a cap of one: the badge reads full only at the same count it shows");
    assert.equal(gm.full, true, "a Judge's place is full on the truth");
  });
});

await test("a player's place is full only once the magic they know of passes the cap", () => {
  withRingCapacity(2, () => {
    const items = [0, 1, 2].map((n) => ring(magicFlag(n ? { detected: false } : {})));
    const player = slotUse("ring", items, { viewer: { isGM: false } });
    assert.equal(player.magic, 1);
    assert.equal(player.used, 1);
    assert.equal(player.full, false, "one known against a cap of two, however many are hidden");
    assert.equal(slotUse("ring", items, { viewer: { isGM: true } }).full, true, "three against a cap of two for a Judge");
    assert.equal(items.every(isMagical), true);
    const known = [0, 1, 2].map(() => ring(magicFlag()));
    assert.equal(slotUse("ring", known, { viewer: { isGM: false } }).full, true, "three known against a cap of two is full for a player too");
  });
});

console.log("markIdentified");

await test("raising identification marks an undetected item detected, in the same write", () => {
  assert.deepEqual(markIdentified({ magic: true, detected: false }, "partial"), { magic: true, detected: true, identified: "partial" });
  assert.deepEqual(markIdentified({ magic: true, detected: false }, "full").detected, true);
});

await test("it leaves the flag alone where nothing was hidden, and never writes detected where it is absent", () => {
  assert.deepEqual(markIdentified({ magic: true }, "partial"), { magic: true, identified: "partial" });
  assert.deepEqual(markIdentified({ magic: true, detected: false }, "none"), { magic: true, detected: false, identified: "none" });
  const flag = { magic: true, detected: false };
  markIdentified(flag, "full");
  assert.equal(flag.detected, false, "the input is not mutated");
});

await test("a player's view follows the write: undetected, then known once identified", () => {
  const flag = magicFlag({ detected: false });
  assert.equal(magicKnowledge(mockItem({ markets: flag }), { isGM: false }).known, false);
  assert.equal(magicKnowledge(mockItem({ markets: markIdentified(flag, "partial") }), { isGM: false }).known, true);
});

console.log("the curse mark");

const curseOf = (markets, isGM) => curseKnowledge(mockItem({ markets }), { isGM });

await test("absent keys show no curse to anyone", () => {
  assert.deepEqual(curseOf(magicFlag(), false), { cursed: false, curseKnown: false, showCurse: false });
  assert.deepEqual(curseOf(magicFlag(), true), { cursed: false, curseKnown: false, showCurse: false });
  assert.equal(curseOf({}, true).showCurse, false, "a mundane item too");
  assert.equal(curseOf(magicFlag({ curseKnown: true }), false).showCurse, false, "a known curse with nothing cursed shows nothing");
  assert.equal(curseOf(magicFlag({ cursed: "yes" }), true).cursed, false, "only a boolean true is a curse");
});

await test("a cursed item is hidden from a player until the curse is known, and a Judge always sees it", () => {
  const hidden = magicFlag({ cursed: true });
  assert.deepEqual(curseOf(hidden, false), { cursed: true, curseKnown: false, showCurse: false });
  assert.equal(curseOf(hidden, true).showCurse, true);
  assert.equal(curseOf({ ...hidden, curseKnown: true }, false).showCurse, true);
  assert.equal(curseOf({ ...hidden, curseKnown: false }, false).showCurse, false);
});

await test("the viewer defaults to the current user's seat", () => {
  const item = mockItem({ markets: magicFlag({ cursed: true }) });
  game.user.isGM = true;
  assert.equal(curseKnowledge(item).showCurse, true);
  game.user.isGM = false;
  assert.equal(curseKnowledge(item).showCurse, false);
});

await test("the reader takes plain item data, as a card's snapshot is", () => {
  const plain = (markets) => ({ flags: { "acks-extras": { markets } } });
  assert.deepEqual(curseKnowledge(plain({ magic: true, cursed: true, curseKnown: true }), { isGM: false }), { cursed: true, curseKnown: true, showCurse: true });
  assert.equal(curseKnowledge(plain({ magic: true, cursed: true }), { isGM: false }).showCurse, false);
  assert.deepEqual(curseKnowledge(plain({ cursed: true, curseKnown: true }), { isGM: true }), { cursed: false, curseKnown: true, showCurse: false }, "a curse mark on an item that is not magic counts for no one");
  assert.equal(curseKnowledge(plain({}), { isGM: true }).showCurse, false);
  assert.equal(curseKnowledge(null, { isGM: true }).showCurse, false);
});

await test("a full identification sets curseKnown on a cursed item, and a partial one does not", () => {
  assert.deepEqual(markIdentified({ magic: true, cursed: true }, "full"), { magic: true, cursed: true, identified: "full", curseKnown: true });
  assert.equal("curseKnown" in markIdentified({ magic: true, cursed: true }, "partial"), false);
  assert.equal("curseKnown" in markIdentified({ magic: true, cursed: true }, "none"), false);
  const flag = { magic: true, cursed: true };
  markIdentified(flag, "full");
  assert.equal("curseKnown" in flag, false, "the input is not mutated");
});

await test("a full identification writes no curseKnown where nothing is cursed", () => {
  assert.equal("curseKnown" in markIdentified({ magic: true }, "full"), false);
  assert.equal("curseKnown" in markIdentified({ magic: true, cursed: false }, "full"), false);
  assert.deepEqual(markIdentified({ magic: true, cursed: true, curseKnown: false }, "full").curseKnown, true);
});

await test("a player's view follows the write: nothing, then the curse once identified in full", () => {
  const flag = magicFlag({ cursed: true });
  assert.equal(curseOf(markIdentified(flag, "partial"), false).showCurse, false);
  assert.equal(curseOf(markIdentified(flag, "full"), false).showCurse, true);
});

await test("toggleCursed sets an absent or false mark, clears a true one, and keeps every other key", () => {
  assert.deepEqual(toggleCursed({ magic: true, identified: "partial" }), { magic: true, identified: "partial", cursed: true });
  assert.deepEqual(toggleCursed({ magic: true, cursed: false }), { magic: true, cursed: true });
  assert.deepEqual(toggleCursed({ magic: true, cursed: true, curseKnown: true }), { magic: true, cursed: false, curseKnown: false }, "un-cursing untells the players");
  assert.deepEqual(toggleCursed(toggleCursed({ magic: true, cursed: true, curseKnown: true })), { magic: true, cursed: true, curseKnown: false }, "a curse ticked again is not shown at once");
  const flag = { magic: true };
  toggleCursed(flag);
  assert.equal("cursed" in flag, false, "the input is not mutated");
});

await test("toggleCurseKnown tells and untells the players, and keeps every other key", () => {
  assert.deepEqual(toggleCurseKnown({ magic: true, cursed: true }), { magic: true, cursed: true, curseKnown: true });
  assert.deepEqual(toggleCurseKnown({ magic: true, cursed: true, curseKnown: true }), { magic: true, cursed: true, curseKnown: false });
  const flag = { magic: true, cursed: true };
  toggleCurseKnown(flag);
  assert.equal("curseKnown" in flag, false, "the input is not mutated");
  assert.equal(curseOf(toggleCurseKnown(flag), false).showCurse, true, "the Judge's word reveals it without an identification");
});

console.log("the curse on the item sheet");

await test("a player's sheet shows no curse mark until the curse is known", () => {
  assert.equal(sheetFor(magicFlag({ cursed: true }), { isGM: false }).band.curse, null);
  assert.equal(sheetFor(magicFlag(), { isGM: false }).band.curse, null);
  assert.deepEqual(sheetFor(magicFlag({ cursed: true, curseKnown: true }), { isGM: false }).band.curse, { known: true, tip: "told" });
  assert.equal(sheetFor(magicFlag({ cursed: true }), { isGM: false }).appearance, null, "and no control");
});

await test("a Judge's band shows the curse from the moment it is set, and says whether it is told", () => {
  assert.equal(sheetFor(magicFlag(), { isGM: true }).band.curse, null);
  assert.deepEqual(sheetFor(magicFlag({ cursed: true }), { isGM: true }).band.curse, { known: false, tip: "secret" });
  assert.deepEqual(sheetFor(magicFlag({ cursed: true, curseKnown: true }), { isGM: true }).band.curse, { known: true, tip: "told" });
});

await test("a Judge previewing as a player sees what a player sees", () => {
  assert.equal(sheetFor(magicFlag({ cursed: true }), { isGM: true, previewAsPlayer: true }).band.curse, null);
  assert.deepEqual(sheetFor(magicFlag({ cursed: true, curseKnown: true }), { isGM: true, previewAsPlayer: true }).band.curse, { known: true, tip: "told" });
});

await test("a Judge's controls read the two marks, absent as off", () => {
  const unmarked = sheetFor(magicFlag(AURA), { isGM: true }).appearance;
  assert.equal(unmarked.cursed, false);
  assert.equal(unmarked.curseKnown, false);
  const marked = sheetFor(magicFlag({ ...AURA, cursed: true, curseKnown: true }), { isGM: true }).appearance;
  assert.equal(marked.cursed, true);
  assert.equal(marked.curseKnown, true);
  assert.equal(sheetFor({}, { isGM: true }).appearance.magic, false, "a mundane item gets the group without its magic block, which holds the controls");
});

await test("the controls sit inside the Appearance tab's magic block, Curse known only for a cursed item", async () => {
  const { readFile } = await import("node:fs/promises");
  const hbs = await readFile(new URL("../templates/equipment/item-sheet/appearance.hbs", import.meta.url), "utf8");
  const open = hbs.indexOf("{{#if appearance.magic}}");
  const close = hbs.indexOf('data-mount="magic"');
  for (const action of ["toggleCursed", "toggleCurseKnown"]) {
    const at = hbs.indexOf(`data-action="${action}"`);
    assert.ok(open !== -1 && at > open && at < close, `${action} is inside the magic block`);
  }
  const cursedBlock = hbs.indexOf("{{#if appearance.cursed}}");
  assert.ok(cursedBlock > hbs.indexOf('data-action="toggleCursed"') && cursedBlock < hbs.indexOf('data-action="toggleCurseKnown"'));
});

console.log("disguiseData");

const weaponSource = () => ({
  name: "Test Blade", img: "icons/svg/sword.svg", type: "weapon", flags: {},
  system: { cost: 500, description: "<p>True.</p>", damage: { base: { formula: "1d8+1" } }, ac: { value: 0 } },
});
const apparent = { name: "Old Sword", cost: 7, damage: "1d6", description: "<p>Plain.</p>", img: "icons/svg/dagger.svg" };

await test("disguiseData never mutates its input", () => {
  const data = weaponSource();
  const before = JSON.stringify(data);
  const out = disguiseData(data, apparent);
  assert.equal(JSON.stringify(data), before);
  assert.notEqual(out, data);
});

await test("it masks the fields and stores the truth under the disguise flag", () => {
  const out = disguiseData(weaponSource(), apparent);
  assert.equal(out.name, "Old Sword");
  assert.equal(out.img, "icons/svg/dagger.svg");
  assert.equal(out.system.cost, 7);
  assert.equal(out.system.damage.base.formula, "1d6");
  const flag = out.flags["acks-extras"].disguise;
  assert.equal(stripSecrets(out.system.description), "<p>Plain.</p>");
  assert.equal(secretInner(out.system.description, flag.secret), "<p>True.</p>");
  assert.deepEqual(flag.true, { name: "Test Blade", img: "icons/svg/sword.svg", cost: 500, damage: "1d8+1", ac: 0 });
  const { description: _text, ...stored } = apparent;
  assert.deepEqual(flag.apparent, stored);
});

await test("it writes the same flag shape and fields disguiseItem writes", async () => {
  const doc = mockItem({ name: "Test Blade", system: { cost: 500, description: "<p>True.</p>", damage: { base: { formula: "1d8+1" } } } });
  await disguiseItem(doc, apparent);
  const out = disguiseData({ ...weaponSource(), flags: {} }, apparent, () => "secret-FIXED");
  const written = doc.flags["acks-extras"].disguise;
  assert.deepEqual({ ...written, secret: null }, { ...out.flags["acks-extras"].disguise, secret: null });
  assert.match(written.secret, /^secret-[A-Za-z0-9]{16}$/);
  assert.equal(doc.name, out.name);
  assert.equal(doc.system.cost, out.system.cost);
  assert.equal(doc.system.damage.base.formula, out.system.damage.base.formula);
  assert.equal(doc.system.description.replace(written.secret, "secret-FIXED"), out.system.description);
});

await test("armour masks AC and a weapon's damage is left alone by an armour disguise", () => {
  const armour = { name: "Test Coat", img: "a.svg", type: "armor", flags: {}, system: { cost: 900, ac: { value: 6 }, description: "" } };
  const out = disguiseData(armour, { name: "Tin", ac: 2 });
  assert.equal(out.system.ac.value, 2);
  assert.equal(out.system.damage, undefined);
  assert.equal(out.flags["acks-extras"].disguise.true.ac, 6);
});

await test("a second mask keeps the first's truth", () => {
  const once = disguiseData(weaponSource(), apparent);
  const twice = disguiseData(once, { name: "Rusty Sword" });
  assert.equal(twice.flags["acks-extras"].disguise.true.name, "Test Blade");
  assert.equal(twice.name, "Rusty Sword");
});

await test("revealItem restores what disguiseData masked, field for field", async () => {
  const masked = disguiseData(weaponSource(), apparent);
  const doc = mockItem({ name: masked.name, system: masked.system });
  doc.flags = masked.flags;
  await revealItem(doc);
  assert.equal(doc.name, "Test Blade");
  assert.equal(doc.system.cost, 500);
  assert.equal(doc.system.damage.base.formula, "1d8+1");
  assert.equal(doc.system.description, "<p>True.</p>");
  assert.equal(isDisguised(doc), false);
});

await test("a field the mask never wrote keeps a later edit through the reveal", () => {
  const out = disguiseData(weaponSource(), { name: "Old Sword" });
  const patch = revealPatch("weapon", out.flags["acks-extras"].disguise);
  assert.deepEqual(Object.keys(patch), ["name"]);
  assert.deepEqual(Object.keys(disguisePatch("weapon", { name: "Old Sword" }, { name: "x" })), ["name"]);
});

console.log("identification listener");

const maskedDoc = (markets) => {
  const masked = disguiseData(weaponSource(), apparent);
  const doc = mockItem({ name: masked.name, markets, system: masked.system });
  doc.flags["acks-extras"].disguise = masked.flags["acks-extras"].disguise;
  return doc;
};

await test("every method that recognizes is a partial-depth one in the ladder", () => {
  const recognizing = Object.entries(METHODS).filter(([, m]) => m.recognizes).map(([k]) => k).sort();
  assert.deepEqual(recognizing, ["loremastery", "magicalEngineering"]);
  assert.ok(recognizing.every((k) => METHODS[k].depth === "partial"));
});

await test("a recognizing method lifts the name and keeps the other masks", async () => {
  const doc = maskedDoc(magicFlag({ detected: false }));
  await revealOnIdentify({ item: doc, method: "loremastery", depth: "partial" });
  assert.equal(doc.name, "Test Blade");
  assert.equal(doc.system.cost, 7, "cost stays masked");
  assert.equal(isDisguised(doc), true, "the disguise flag stays until a full identification");
});

await test("a method that does not recognize (trial by use, Arcane Dabbling) leaves the name", async () => {
  const doc = maskedDoc(magicFlag({ detected: false }));
  for (const method of ["trialUse", "arcaneDabbling"]) await revealOnIdentify({ item: doc, method, depth: "partial" });
  assert.equal(doc.name, "Old Sword");
});

await test("a full identification reveals the item", async () => {
  const doc = maskedDoc(magicFlag({ detected: false, identified: "full" }));
  await revealOnIdentify({ item: doc, method: "magicResearch", depth: "full" });
  assert.equal(doc.name, "Test Blade");
  assert.equal(doc.system.cost, 500);
  assert.equal(isDisguised(doc), false);
});

await test("an item with no mask and no detected mark is left as it was", async () => {
  const doc = mockItem({ markets: magicFlag() });
  const before = JSON.stringify(doc.flags);
  await revealOnIdentify({ item: doc, method: "loremastery", depth: "partial" });
  assert.equal(JSON.stringify(doc.flags), before);
});

await test("a client that cannot write the item writes nothing", async () => {
  const doc = maskedDoc(magicFlag({ detected: false }));
  doc.isOwner = false;
  await revealOnIdentify({ item: doc, method: "magicResearch", depth: "full" });
  assert.equal(doc.name, "Old Sword");
  assert.equal(isDisguised(doc), true);
});

console.log("who may try to identify what (JJ 130)");

await test("each method answers to its own kind of item, its own training, and one failure for each level", () => {
  const extras = globalThis.acksExtras;
  T.registerTable({ id: "magicItems", tables: { identifyProse: { researchCasterLevel: 4, engineeringTiers: "common and uncommon", dabblingBackfire: [1, 2] } } }, { priority: T.PRIORITY.WORLD, source: "test" });
  globalThis.acksExtras = { ...extras, abilities: { rollsOf: () => [{ key: "identify", target: 12 }], targetOf: () => 12 } };
  try {
    const who = (/** @type {string[]} */ abilities, level = 1) => /** @type {never} */ ({ id: "sage", system: { details: { level } }, items: abilities.map((name) => ({ name, type: "ability", system: {}, effects: [], getFlag: () => null })) });
    const ways = (/** @type {Record<string, unknown>} */ markets, /** @type {string[]} */ abilities = [], type = "item") => availableMethods(/** @type {never} */ (mockItem({ markets: magicFlag(markets), type })), who(abilities)).filter((key) => key !== "trialUse");
    assert.deepEqual([ways({ kind: "potion" }), ways({ kind: "ring" }), ways({}, [], "weapon")], [["sipPotion"], [], ["weaponBonus"]]);
    assert.deepEqual([ways({ kind: "potion" }, ["Alchemy"]), ways({}, ["Alchemy"])], [["sipPotion", "alchemy"], []]);
    assert.deepEqual([ways({ rarity: "uncommon" }, ["Magical Engineering"]), ways({ rarity: "rare" }, ["Magical Engineering"])], [["magicalEngineering"], []]);
    assert.deepEqual([ways({}, ["Arcane Dabbling"]), ways({ kind: "potion" }, ["Arcane Dabbling"])], [["arcaneDabbling"], ["sipPotion"]]);
    assert.deepEqual(ways({ kind: "potion", triedAt: { "alchemy:sage": 1 } }, ["Alchemy"]), ["sipPotion"], "a failure stands until the next level");
    const later = availableMethods(/** @type {never} */ (mockItem({ markets: magicFlag({ kind: "potion", triedAt: { "alchemy:sage": 1 } }), type: "item" })), who(["Alchemy"], 2));
    assert.ok(later.includes("alchemy"));
  } finally {
    globalThis.acksExtras = extras;
    T.resetTables();
  }
});

console.log(`magic knowledge: ${passed} checks passed`);
