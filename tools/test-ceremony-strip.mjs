/**
 * Offline tests for the ceremony section of the casting strip
 * (`scripts/magic/ceremony-chip.mjs`), Purify and its card
 * (`scripts/magic/purify-card.mjs`), and the implement set on the item sheet
 * (`scripts/equipment/item-sheet/implement-set.mjs` and the Durability model).
 * Foundry-free: documents are flag-keeping stubs, the language answers each key
 * with the key and its data, and every figure and name is invented.
 *
 * Usage: node tools/test-ceremony-strip.mjs
 */
import assert from "node:assert/strict";

globalThis.foundry = { utils: { escapeHTML: (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]) } };
const loc = (key, data = {}) => `${key.replace("ACKS-MAGIC.gnosis.", "")}${Object.keys(data).length ? `|${Object.values(data).join(",")}` : ""}`;
globalThis.game = { i18n: { format: loc, localize: (k) => k }, time: { worldTime: 77 }, user: { isGM: false } };

const C = await import("../scripts/magic/ceremony-chip.mjs");
const P = await import("../scripts/magic/purify-card.mjs");
const S = await import("../scripts/magic/ceremony-state.mjs");
const T = await import("../scripts/magic/ceremony-tables.mjs");
const I = await import("../scripts/equipment/item-sheet/implement-set.mjs");
const { buildItemSheetModel } = await import("../scripts/equipment/item-sheet/view-model.mjs");

let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`ok - ${name}`);
};
const ta = async (name, fn) => {
  await fn();
  n++;
  console.log(`ok - ${name}`);
};

/** A document that keeps its ceremony flag. */
const doc = (flag, extra = {}) => {
  const d = {
    isOwner: true,
    uuid: "Actor.a1",
    name: "Invented Invoker",
    system: { details: { level: 5 }, scores: { wis: { value: 12 } } },
    items: [],
    writes: 0,
    flags: flag === undefined ? {} : { "acks-extras": { ceremony: flag } },
    getFlag: (m, k) => d.flags[m]?.[k],
    setFlag: async (m, k, v) => {
      d.writes++;
      (d.flags[m] ??= {})[k] = v;
    },
    ...extra,
  };
  return d;
};
/** An implement set item, for an actor that purifies. */
const setItem = () => doc({ implementLevel: 1, damage: 0, log: [] }, { name: "Invented Set", uuid: "Item.set" });
const classItem = (casting = [{ key: "gnosis", kind: "gnosis", levelCap: "inv" }]) => ({ system: { casting, ladders: [{ key: "inv", label: "Invented ladder", values: [] }] } });
const capAt = (_c, _row, level) => (level >= 5 ? 3 : 2);
const stigmaOf = (...entries) => ({ stigma: entries.map((e, i) => ({ castId: `c${i}`, at: i, cause: e })), corruption: { points: 0, wounds: 0, log: [] } });

/** A strip stub that keeps its click listener, and a press on a selector. */
const strip = () => {
  const s = { handlers: [], addEventListener: (type, fn) => s.handlers.push([type, fn]) };
  s.press = async (selector, dataset = {}) => {
    const hit = { dataset, closest: () => hit };
    const event = { target: { closest: (sel) => (sel === selector ? hit : null) }, preventDefault() {} };
    for (const [, fn] of s.handlers) fn(event);
    await new Promise((r) => setTimeout(r, 0));
  };
  return s;
};

/* ------------------------------ the model ------------------------------ */

t("the section is drawn for a gnostic class or a record that holds something, and for nobody else", () => {
  assert.equal(C.ceremonyModel(doc(), { classItem: null, loc }), null);
  assert.equal(C.ceremonyModel(doc(), { classItem: classItem([{ key: "x", kind: "vancian" }]), loc }), null);
  assert.notEqual(C.ceremonyModel(doc(), { classItem: classItem(), capAt, loc }), null);
  assert.notEqual(C.ceremonyModel(doc(stigmaOf("fail")), { loc }), null, "stigma held after the class is gone");
  assert.notEqual(C.ceremonyModel(doc({ corruption: { points: 2, wounds: 0, log: [] } }), { loc }), null);
});

t("the stigma badge is the count against the threshold with three display steps, and its parts are named", () => {
  const m = C.ceremonyModel(doc(stigmaOf("fail", "hand")), { classItem: classItem(), capAt, loc });
  assert.deepEqual([m.stigma.count, m.stigma.threshold], [2, 3]);
  assert.deepEqual(m.stigma.steps, [true, true, false], "two of three lights the first two steps of a three-step split");
  assert.match(m.stigma.countTip, /strip\.stigmaParts\|2,1,1/);
  assert.match(m.stigma.countTip, /tip\.cite\|cite\.threshold/);
  assert.match(m.stigma.limitTip, /strip\.thresholdFrom\|3,Invented ladder,5/);
  const none = C.ceremonyModel(doc(stigmaOf()), { classItem: classItem(), capAt, loc });
  assert.deepEqual(none.stigma.steps, [false, false, false]);
});

t("a threshold the class does not give is blank and its tooltip is the page alone", () => {
  const m = C.ceremonyModel(doc(stigmaOf("fail")), { classItem: classItem(), capAt: () => null, loc });
  assert.equal(m.stigma.threshold, null);
  assert.equal(m.stigma.limitTip, "tip.cite|cite.threshold");
  const html = C.ceremonyHtml(m, loc);
  assert.match(html, /acks-extras-ceremony__limit" data-tooltip-text="tip\.cite\|cite\.threshold"><\/span>/);
  assert.doesNotMatch(html, /acks-extras-ceremony__sep/);
});

t("corruption shows its points, the wounds due as words beside the mark, and the parts in its tooltip", () => {
  const owed = C.ceremonyModel(doc({ stigma: [], corruption: { points: 25, wounds: 2, log: [{ castId: "c", points: 25, wounds: 2 }] } }), { classItem: classItem(), capAt, loc });
  assert.equal(owed.corruption.woundsText, "strip.woundsDue|2");
  assert.match(owed.corruption.pointsTip, /pointsParts\|25 · strip\.woundScore\|12 · strip\.woundCap\|3 · tip\.cite\|cite\.wounds/);
  const html = C.ceremonyHtml(owed, loc);
  assert.match(html, /acks-extras-ceremony__wounds is-owed/);
  assert.match(html, /<\/i>strip\.woundsDue\|2</, "the words are in the text, not only the colour");
  assert.doesNotMatch(C.ceremonyHtml(C.ceremonyModel(doc(), { classItem: classItem(), capAt, loc }), loc), /is-owed/);
});

/* ------------------------------ the markup ------------------------------ */

t("an owning seat gets the steps and Purify, any other seat reads the badges", () => {
  const owner = C.ceremonyHtml(C.ceremonyModel(doc(stigmaOf("fail")), { classItem: classItem(), capAt, loc }), loc);
  for (const mark of ['data-ceremony-step="stigma" data-by="-1"', 'data-ceremony-step="stigma" data-by="1"', "data-ceremony-purify", 'data-ceremony-step="corruption" data-by="1"']) assert.ok(owner.includes(mark), mark);
  const reader = C.ceremonyHtml(C.ceremonyModel(doc(stigmaOf("fail"), { isOwner: false }), { classItem: classItem(), capAt, loc }), loc);
  assert.doesNotMatch(reader, /<button/);
  assert.match(reader, /acks-extras-ceremony__count/);
});

t("a GM who does not own the document is a reader: no role is read", () => {
  globalThis.game.user.isGM = true;
  const html = C.ceremonyHtml(C.ceremonyModel(doc(stigmaOf("fail"), { isOwner: false }), { classItem: classItem(), capAt, loc }), loc);
  globalThis.game.user.isGM = false;
  assert.doesNotMatch(html, /<button/);
});

t("every press names itself, none carries a title, and Purify and the step down are disabled on an empty ledger", () => {
  const html = C.ceremonyHtml(C.ceremonyModel(doc(), { classItem: classItem(), capAt, loc }), loc);
  const buttons = html.match(/<button[^>]*>/g);
  assert.equal(buttons.length, 5);
  for (const b of buttons) {
    assert.match(b, /aria-label="/);
    assert.doesNotMatch(b, /\btitle=/);
  }
  assert.equal(buttons.filter((b) => /disabled/.test(b)).length, 3, "stigma down, purify and corruption down");
});

/* ------------------------------ the presses ------------------------------ */

await ta("a stigma step and a corruption step write for an owner; a non-owner's press writes nothing and says so", async () => {
  const warned = [];
  const reads = { classFor: () => classItem(), capAt, now: () => 9, warn: (m) => warned.push(m), loc };
  const actor = doc();
  const s = strip();
  C.wireCeremonyChip(s, actor, reads);
  await s.press("[data-ceremony-step]", { ceremonyStep: "stigma", by: "1" });
  await s.press("[data-ceremony-step]", { ceremonyStep: "stigma", by: "1" });
  assert.equal(S.stigmaCount(S.readActorState(actor)), 2);
  await s.press("[data-ceremony-step]", { ceremonyStep: "stigma", by: "-1" });
  assert.equal(S.stigmaCount(S.readActorState(actor)), 1);
  await s.press("[data-ceremony-step]", { ceremonyStep: "corruption", by: "1" });
  assert.equal(S.readActorState(actor).corruption.points, 1);
  assert.equal(actor.writes, 4);
  const other = doc(undefined, { isOwner: false });
  const s2 = strip();
  C.wireCeremonyChip(s2, other, reads);
  await s2.press("[data-ceremony-step]", { ceremonyStep: "stigma", by: "1" });
  assert.equal(other.writes, 0);
  assert.deepEqual(warned, ["strip.notOwner"]);
});

await ta("a corruption step up makes wounds due by the wound rule with the class's cap", async () => {
  const actor = doc({ stigma: [], corruption: { points: 11, wounds: 0, log: [{ castId: "x", points: 11, wounds: 0 }] } });
  await C.pressStep(actor, "corruption", 1, { classFor: () => classItem(), capAt, now: () => 1, loc });
  const c = S.readActorState(actor).corruption;
  assert.deepEqual([c.points, c.wounds], [12, 1], "Wisdom 12 reached");
  assert.equal(c.log.at(-1).wounds, 1);
});

/* ------------------------------ Purify and its card ------------------------------ */

await ta("two marks by hand, Purify, one more by hand and Undo leave three marks: a press's id is never reused", async () => {
  const actor = doc(undefined, { items: [setItem()] });
  const reads = { classFor: () => classItem(), capAt, now: () => 4, loc };
  await C.pressStep(actor, "stigma", 1, reads);
  await C.pressStep(actor, "stigma", 1, reads);
  const posted = [];
  await P.purifyAndPost(actor, { loc, now: () => 4, readTables: () => ({ prose: null }), post: async (c) => posted.push(c) });
  await C.pressStep(actor, "stigma", 1, reads);
  await P.pressPurifyUndo({ flags: { "acks-extras": { purifyCard: posted[0] } }, update: async () => {} }, { resolve: () => actor, loc, canWrite: () => false });
  assert.equal(S.stigmaCount(S.readActorState(actor)), 3);
});

const tablesStub = (prose) => () => ({ prose });
const prose = (over = {}) => ({ purification: { rest: "3 invented hours", rite: "1 invented watch" }, cites: { rest: "Invented p. 7", rite: "Invented p. 7" }, byHand: { rest: false, rite: false }, ...over });

await ta("Purify acts at once, posts a card with the set held and the imported times, and keeps the removed marks on it", async () => {
  const sword = doc({ implementLevel: 2, damage: 0, log: [] }, { name: "Invented Set", uuid: "Item.i1" });
  const plain = doc(undefined, { name: "Invented Rope" });
  const actor = doc(stigmaOf("fail", "botch"), { items: [sword, plain] });
  const posted = [];
  const card = await P.purifyAndPost(actor, { now: () => 5, loc, readTables: tablesStub(prose()), post: async (c, content) => posted.push({ c, content }) });
  assert.equal(S.stigmaCount(S.readActorState(actor)), 0);
  assert.equal(posted.length, 1);
  assert.deepEqual([card.set, card.rest, card.rite, card.removed.length, card.undone], [["Invented Set"], "3 invented hours", "1 invented watch", 2, false]);
  assert.doesNotMatch(posted[0].content, /data-action/, "the stored content is seatless");
  assert.match(posted[0].content, /3 invented hours/);
  assert.match(posted[0].content, /tip\.cite\|Invented p\. 7/);
});

await ta("a time not imported is blank and its tooltip is the page alone; a table set by hand says so", async () => {
  const actor = doc(stigmaOf("fail"), { items: [setItem()] });
  const posted = [];
  const post = async (c, content) => posted.push({ c, content });
  await P.purifyAndPost(actor, { loc, readTables: tablesStub(prose({ purification: { rest: null, rite: null }, cites: { rest: null, rite: null } })), post });
  assert.match(posted[0].content, /data-tooltip-text="tip\.cite\|cite\.rest"><\/td>/);
  const again = doc(stigmaOf("fail"), { items: [setItem()] });
  await P.purifyAndPost(again, { loc, readTables: tablesStub(prose({ byHand: { rest: true, rite: false } })), post });
  assert.match(posted[1].content, /data-tooltip-text="tip\.byHand"/);
});

await ta("Purify posts nothing for an empty ledger and nothing for a seat that does not own the actor", async () => {
  const posted = [];
  const warned = [];
  const deps = { loc, warn: (m) => warned.push(m), readTables: tablesStub(prose()), post: async () => posted.push(1) };
  assert.equal(await P.purifyAndPost(doc(), deps), null);
  const other = doc(stigmaOf("fail"), { isOwner: false });
  assert.equal(await P.purifyAndPost(other, deps), null);
  assert.equal(S.stigmaCount(S.readActorState(other)), 1, "nothing was written");
  assert.deepEqual([posted.length, warned], [0, ["purify.nothing", "strip.notOwner"]]);
});

await ta("with no set carried a Player's Purify is refused and writes nothing; a Judge's purifies with a warning and the card says none", async () => {
  const warned = [];
  const posted = [];
  const deps = { loc, warn: (m) => warned.push(m), readTables: tablesStub(prose()), post: async (c, content) => posted.push({ c, content }) };
  const player = doc(stigmaOf("fail"));
  assert.equal(await P.purifyAndPost(player, { ...deps, isGM: () => false }), null);
  assert.deepEqual([S.stigmaCount(S.readActorState(player)), player.writes, posted.length], [1, 0, 0]);
  const judge = doc(stigmaOf("fail"));
  const card = await P.purifyAndPost(judge, { ...deps, isGM: () => true });
  assert.deepEqual([S.stigmaCount(S.readActorState(judge)), card.set], [0, []]);
  assert.match(posted[0].content, /row\.setNone/);
  assert.deepEqual(warned, ["purify.noSet", "purify.noSetAnyway"]);
});

t("the card draws an Undo for an owner of the caster while it is not undone, and no seat's press in what is stored", () => {
  const card = { casterName: "Invented Invoker", set: [], rest: "r", rite: "q", cites: {}, byHand: {}, removed: [{ castId: "c", at: 1, cause: "x" }], undone: false };
  assert.equal(P.purifyCardView(card, { ownsCaster: true }, loc).buttons.length, 1);
  assert.equal(P.purifyCardView(card, { ownsCaster: false }, loc).buttons.length, 0);
  assert.equal(P.purifyCardView({ ...card, undone: true }, { ownsCaster: true }, loc).buttons.length, 0);
  assert.equal(P.purifyCardView({ ...card, removed: [] }, { ownsCaster: true }, loc).buttons.length, 0);
  assert.match(P.purifyCardView({ ...card, undone: true }, { ownsCaster: true }, loc).note, /purify\.undone/);
  assert.doesNotMatch(P.purifyCardContent(card, loc), /<button/);
});

/** A chat message stub that keeps its updates. */
const message = (card) => ({ flags: { "acks-extras": { purifyCard: card } }, updates: [], update: async function (u) { this.updates.push(u); } });

await ta("Undo puts the marks back once, stamps the card where the seat may write it, and a second press writes nothing", async () => {
  const actor = doc(stigmaOf("fail", "botch"), { items: [setItem()] });
  const posted = [];
  await P.purifyAndPost(actor, { loc, readTables: tablesStub(prose()), post: async (c) => posted.push(c) });
  const msg = message(posted[0]);
  const warned = [];
  const deps = { resolve: () => actor, loc, warn: (m) => warned.push(m), canWrite: () => true };
  assert.equal(await P.pressPurifyUndo(msg, deps), true);
  assert.equal(S.stigmaCount(S.readActorState(actor)), 2);
  assert.equal(msg.updates.length, 1);
  assert.equal(msg.updates[0]["flags.acks-extras.purifyCard.undone"], true);
  assert.doesNotMatch(msg.updates[0].content, /<button/);
  const writes = actor.writes;
  assert.equal(await P.pressPurifyUndo(msg, deps), false);
  assert.equal(actor.writes, writes, "the second press wrote nothing");
  assert.deepEqual(warned, ["purify.alreadyUndone"]);
});

await ta("an owner who may not write the card still restores the marks, and the card is left for a seat that can stamp it", async () => {
  const actor = doc(stigmaOf("fail"), { items: [setItem()] });
  const posted = [];
  await P.purifyAndPost(actor, { loc, readTables: tablesStub(prose()), post: async (c) => posted.push(c) });
  const msg = message(posted[0]);
  assert.equal(await P.pressPurifyUndo(msg, { resolve: () => actor, loc, canWrite: () => false }), true);
  assert.equal(S.stigmaCount(S.readActorState(actor)), 1);
  assert.equal(msg.updates.length, 0);
});

await ta("Undo asks ownership of the caster at the press", async () => {
  const actor = doc(stigmaOf("fail"), { items: [setItem()] });
  const posted = [];
  await P.purifyAndPost(actor, { loc, readTables: tablesStub(prose()), post: async (c) => posted.push(c) });
  actor.isOwner = false;
  const warned = [];
  assert.equal(await P.pressPurifyUndo(message(posted[0]), { resolve: () => actor, loc, warn: (m) => warned.push(m), canWrite: () => true }), false);
  assert.equal(S.stigmaCount(S.readActorState(actor)), 0);
  assert.deepEqual(warned, ["purify.notOwner"]);
});

/* ------------------------------ the item sheet ------------------------------ */

const item = (flag, over = {}) => doc(flag, { type: "item", name: "Invented Thing", ...over });
const costTables = (rows = { r1: { label: 1, cost: "11 invented" }, r2: { label: 2, cost: "22 invented" } }, cite = "Invented p. 4", byHand = false) =>
  () => ({ costs: T.readImplementCosts(rows, { cite, byHand }) });

t("an item with a level shows its figures with where each came from; the cost is the imported one for that level", () => {
  const snap = I.implementSnapshot(item({ implementLevel: 2, damage: 1, log: [{ castId: "c", marks: 1 }] }), { loc, readTables: costTables() });
  assert.deepEqual([snap.set, snap.level, snap.damage, snap.effective, snap.cost], [true, 2, 1, 1, "22 invented"]);
  assert.equal(snap.costTip, "tip.cite|Invented p. 4");
  assert.equal(snap.damageTip, "implements.damageTip|1,1");
  assert.equal(snap.effectiveTip, "implements.effectiveTip|2,1");
});

t("a cost not imported is blank with the page alone; one set by hand says so", () => {
  const blank = I.implementSnapshot(item({ implementLevel: 3 }), { loc, readTables: () => ({ costs: T.readImplementCosts(null, {}) }) });
  assert.deepEqual([blank.cost, blank.costTip], ["", "tip.cite|cite.implementCosts"]);
  const hand = I.implementSnapshot(item({ implementLevel: 1 }), { loc, readTables: costTables(undefined, null, true) });
  assert.equal(hand.costTip, "tip.byHand");
  assert.equal(I.implementSnapshot(item({ implementLevel: 1 }), { loc, readTables: () => null }).cost, "");
});

t("an item with no level is offered Make only where a ceremonial class holds it, and coin never", () => {
  assert.deepEqual(I.implementSnapshot(item(), { holderClass: classItem(), loc }), { set: false, offered: true });
  assert.equal(I.implementSnapshot(item(), { holderClass: null, loc }), null);
  assert.equal(I.implementSnapshot(item(), { holderClass: classItem([{ key: "v", kind: "vancian" }]), loc }), null);
  assert.equal(I.implementSnapshot(item(undefined, { type: "money" }), { holderClass: classItem(), loc }), null);
});

const snapBase = (implement) => ({ name: "Invented Thing", img: "", type: "item", description: "", tags: [], rolls: [], effects: { own: [], inherited: [] }, price: { final: 0 }, implement, condition: null, container: null });

t("the Durability tab comes with the set, stands bare of condition facts, and the item is no longer simple", () => {
  const snap = snapBase({ set: true, offered: false, level: 2, damage: 0, casts: 0, effective: 2, cost: "", costTip: "x" });
  const m = buildItemSheetModel(snap, { isGM: false, editable: true, ceremonyWritable: true, activeTab: "durability" });
  assert.ok(m.tabs.some((x) => x.key === "durability"));
  assert.equal(m.simple, false);
  assert.equal(m.durability.bare, true);
  assert.deepEqual([m.durability.lock, m.durability.acLine, m.durability.restoreLoss], [null, null, null]);
  assert.equal(m.durability.implement.writable, true);
});

t("the group is the seat's: a reader sees a set read-only, a non-owner is not offered Make, and a Judge previewing as a player is a reader", () => {
  const set = snapBase({ set: true, offered: false, level: 2, damage: 0, casts: 0, effective: 2, cost: "", costTip: "x" });
  assert.equal(buildItemSheetModel(set, { isGM: false, editable: false, ceremonyWritable: false }).durability.implement.writable, false);
  assert.equal(buildItemSheetModel(set, { isGM: true, editable: true, ceremonyWritable: true, previewAsPlayer: true }).durability.implement.writable, false);
  const offer = snapBase({ set: false, offered: true });
  assert.equal(buildItemSheetModel(offer, { isGM: false, editable: false, ceremonyWritable: false }).durability, null, "no tab for a seat that cannot make one");
  assert.equal(buildItemSheetModel(offer, { isGM: false, editable: true, ceremonyWritable: true }).durability.implement.offered, true);
});

t("a disguised item shows no set", () => {
  const snap = { ...snapBase({ set: true, offered: false, level: 1, damage: 0, casts: 0, effective: 1, cost: "", costTip: "" }), disguise: { enabled: true, active: true } };
  const m = buildItemSheetModel(snap, { isGM: false, editable: false, ceremonyWritable: false });
  assert.equal(m.durability, null);
});

t("a condition item keeps its facts and gains the set beside them", () => {
  const snap = { ...snapBase({ set: true, offered: false, level: 1, damage: 0, casts: 0, effective: 1, cost: "", costTip: "" }), condition: { labels: [], damaged: false, destroyed: false, material: "iron", acNow: null, acFull: null, notes: [] } };
  const m = buildItemSheetModel(snap, { isGM: false, editable: false, ceremonyWritable: false });
  assert.equal(m.durability.bare, undefined);
  assert.equal(m.durability.material, "iron");
  assert.equal(m.durability.implement.level, 1);
});

/* ------------------- the portrait steps and the implements list ------------------- */

/** An actor stub holding implement sets (`[level, damage, name]`) and the ceremony record. */
const withSets = (sets, flag = stigmaOf(), extra = {}) =>
  doc(flag, { items: sets.map(([level, damage, name]) => doc({ implementLevel: level, damage, log: [] }, { name, img: `icons/${name}.webp`, uuid: `Item.${name}` })), ...extra });
const stepsFor = (count, capFn = capAt) => C.stigmaStepOf(doc(stigmaOf(...Array(count).fill("fail"))), { classItem: classItem(), capAt: capFn, loc });

t("the portrait step is the badge's own count of lit steps, and none when clean or the threshold is blank", () => {
  // threshold 3 at level 5: marks 1 lights step 1, 2 lights two, 3 lights all three
  assert.deepEqual([0, 1, 2, 3].map((c) => stepsFor(c)), [0, 1, 2, 3]);
  const m = C.ceremonyModel(doc(stigmaOf("fail", "fail")), { classItem: classItem(), capAt, loc });
  assert.equal(C.stigmaStepOf(doc(stigmaOf("fail", "fail")), { classItem: classItem(), capAt, loc }), m.stigma.steps.filter(Boolean).length, "the same split, not a second one");
  assert.equal(stepsFor(2, () => null), 0, "a blank threshold has no step");
  assert.equal(C.stigmaStepOf(doc(), { classItem: null, loc }), 0, "no section, no step");
});

t("the step classes are set and cleared on a portrait frame", () => {
  const classes = new Set(["keep"]);
  const frame = { nodeType: 1, classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } };
  assert.deepEqual([...C.STIGMA_STEP_CLASSES], ["acks-extras-stigma-step-1", "acks-extras-stigma-step-2", "acks-extras-stigma-step-3"]);
  C.paintStigmaStep(frame, 2);
  assert.deepEqual([...classes].sort(), ["acks-extras-stigma-step-2", "keep"]);
  C.paintStigmaStep(frame, 3);
  assert.deepEqual([...classes].sort(), ["acks-extras-stigma-step-3", "keep"]);
  C.paintStigmaStep(frame, 0);
  assert.deepEqual([...classes], ["keep"]);
  assert.doesNotThrow(() => C.paintStigmaStep(null, 1));
});

t("the implements list has a row for each set with its level, effective level and diamond marks", () => {
  const actor = withSets([
    [3, 0, "Alpha"],
    [4, 3, "Beta"],
  ]);
  const model = C.implementsModel(actor, { classItem: classItem(), loc });
  assert.equal(model.none, false);
  assert.deepEqual(model.rows.map((r) => [r.name, r.level, r.effective, r.filled, r.lost]), [["Alpha", 3, 3, 3, 0], ["Beta", 4, 1, 1, 3]]);
  assert.match(model.rows[1].caption, /cast\.implements\.caption\|4,1/);
  assert.match(model.rows[1].tip, /cast\.implements\.captionTip\|4,3,1, \(cite\.damageOnBotch\)/);
  const html = C.implementsHtml(model, loc);
  assert.match(html, /implements\.legend/);
  assert.equal((html.match(/acks-extras-ceremony__set"/g) ?? []).length, 2);
  assert.match(html, /<img class="acks-extras-ceremony__set-img" src="icons\/Alpha\.webp" alt="" inert>/);
  const beta = html.split('class="acks-extras-ceremony__set"')[2];
  assert.equal((beta.match(/__mark-lz"/g) ?? []).length, 1, "one filled");
  assert.equal((beta.match(/__mark-lz is-lost"/g) ?? []).length, 3, "three hollow");
  assert.match(beta, /set-marks" aria-hidden="true"/);
  assert.match(beta, /set-line" data-tooltip-text="ACKS-MAGIC\.cast\.implements\.captionTip\|4,3,1, \(cite\.damageOnBotch\)"/);
});

t("the list reaches every seat and sits inside the ceremony section under the badges", () => {
  const reader = withSets([[2, 0, "Gamma"]], stigmaOf("fail"), { isOwner: false });
  const html = C.ceremonySectionHtml(reader, { classItem: classItem(), capAt, loc });
  assert.match(html, /ceremony__count/);
  assert.match(html, /Gamma/);
  assert.ok(html.indexOf("ceremony__count") < html.indexOf("ceremony__implements"), "under the badges");
  assert.ok(html.trimEnd().endsWith("</div></div>"), "inside the section's own root");
});

t("a ceremonial caster carrying no set sees the full-strength empty line", () => {
  const html = C.ceremonySectionHtml(doc(), { classItem: classItem(), capAt, loc });
  assert.match(html, /<span class="acks-extras-ceremony__none">implements\.none<\/span>/);
  assert.doesNotMatch(html, /ceremony__sets/);
});

t("an actor with no ceremonial class and no set gets no list, and a set alone gets the list without badges", () => {
  assert.equal(C.implementsModel(doc(), { classItem: null, loc }), null);
  assert.equal(C.implementsModel(doc(), { classItem: classItem([{ key: "x", kind: "vancian" }]), loc }), null);
  assert.equal(C.ceremonySectionHtml(doc(), { classItem: null, loc }), "");
  const alone = C.ceremonySectionHtml(withSets([[1, 0, "Delta"]]), { classItem: null, loc });
  assert.match(alone, /Delta/);
  assert.doesNotMatch(alone, /ceremony__badge/);
  // stigma held with a class gone and no set: the badges, no list
  const held = C.ceremonySectionHtml(doc(stigmaOf("fail")), { classItem: null, loc });
  assert.match(held, /ceremony__count/);
  assert.doesNotMatch(held, /ceremony__implements/);
});

t("a set's name and picture are escaped", () => {
  const html = C.implementsHtml(C.implementsModel(withSets([[1, 0, '<b>"x"']]), { classItem: classItem(), loc }), loc);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;b&gt;&quot;x&quot;/);
});

console.log(`\n${n} ceremony-strip tests passed`);
