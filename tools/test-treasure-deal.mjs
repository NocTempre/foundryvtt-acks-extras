/**
 * Dealing letters into a pot: the "Met in their lair" state, the lair warning,
 * selected tokens grouped by kind, and the Foundry-side deal over a fake world.
 * Every letter, creature and table here is this file's own invention.
 */
import { stateRow } from "./importer/draft-hoard-spans.mjs";
import { holdsThat as ok, passed as checks, sameAs as eq } from "./suite.mjs";

const flags = {};
const pile = {
  id: "pile1",
  type: "pile",
  documentName: "Cards",
  flags,
  cards: new Map(),
  get isOwner() {
    return globalThis.game.user.isGM;
  },
  async createEmbeddedDocuments(_kind, data) {
    return data.map((_d, i) => ({ id: `card${this.cards.size + i}` })).map((c) => (this.cards.set(c.id, c), c));
  },
  async update(changes) {
    for (const [path, value] of Object.entries(changes)) {
      const keys = path.split(".");
      let at = this;
      for (const k of keys.slice(0, -1)) at = at[k] ??= {};
      at[keys.at(-1)] = value;
    }
  },
};
let controlled = [];
globalThis.game = {
  user: {
    isGM: true,
    can() {
      return this.isGM;
    },
  },
  i18n: { lang: "en", localize: (key) => key, format: (key) => key },
  actors: { get: (id) => ({ a1: { name: "Mossback" } })[id] },
  items: { find: () => undefined },
  users: Object.assign([{ id: "judge", isGM: true }], { get: () => null }),
  cards: { get: (id) => (id === pile.id ? pile : undefined) },
  packs: [],
};
globalThis.ChatMessage = { create: () => Promise.resolve({ id: "m1" }), getWhisperRecipients: () => [] };
globalThis.canvas = { tokens: { get controlled() { return controlled; } } };
globalThis.CONFIG = { Dice: { randomUniform: () => 0.5 } };
globalThis.Hooks = { once() {}, on() {}, callAll() {} };
globalThis.foundry = {};

const { PHASE, MODULE_ID, POT_FLAG } = await import("../scripts/treasure/constants.mjs");
const { addHand, addMonster, normalizePot, removeRow, setDealChoice, setMetInLair, setMonsters, setToggle, stepRow, DEAL_LIST, DEAL_STYLE, DEAL_TOGGLE } = await import("../scripts/treasure/pot-logic.mjs");
const { DEAL_ERROR_CODES, DEAL_REFUSAL, canBrowseTables, dealLines, dealMessages, dealOptionsView, groupMonsters, lairWarning, monsterRows, runLetterDeal } = await import("../scripts/treasure/deal-logic.mjs");
const dealLogic = await import("../scripts/treasure/deal-logic.mjs");
const { STYLE_TABLE } = await import("../scripts/treasure/hoard-map.mjs");
const { readFileSync } = await import("node:fs");
const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));

/* --- the staging state --- */
{
  eq(normalizePot({}).deal.metInLair, false, "met in their lair defaults off");
  eq(normalizePot({ deal: { metInLair: true } }).deal.metInLair, true, "a true is kept");
  eq(normalizePot({ deal: { metInLair: "yes" } }).deal.metInLair, false, "only a real true counts");
  eq(normalizePot({ deal: { metInLair: 1 } }).deal.metInLair, false, "a truthy non-boolean is off");
  const staged = normalizePot({ phase: PHASE.staging });
  const set = setMetInLair(staged, true);
  eq(set.deal.metInLair, true, "the Judge sets it during staging");
  eq(set.deal.toggles, staged.deal.toggles, "setting it leaves the deal toggles alone");
  eq(setMetInLair(set, false).deal.metInLair, false, "and clears it");
  eq(staged.deal.metInLair, false, "the input pot is not changed");
  ok(setMetInLair(normalizePot({ phase: PHASE.open }), true) === null, "no change once the pot is open");
  eq(setToggle(set, DEAL_TOGGLE.noMagic, true).deal.metInLair, true, "a toggle set later keeps it");
}

/* --- the warning --- */
{
  eq(lairWarning({ letters: ["Q"], metInLair: false }), { letters: ["Q"] }, "a letter not met in its lair warns");
  ok(lairWarning({ letters: ["Q"], metInLair: true }) === null, "met in their lair: no warning");
  ok(lairWarning({ letters: [], metInLair: false }) === null, "no letters: no warning");
  ok(lairWarning({ letters: [null, "", "none", "None"], metInLair: false }) === null, "blank and none are no letter");
  ok(lairWarning({ letters: ["Q"] }) !== null, "an unset toggle is not met");
  ok(lairWarning({ letters: ["Q"], metInLair: "true" }) !== null, "only a real true silences it");
  eq(lairWarning({ letters: ["Q", "R", "Q", null], metInLair: false }), { letters: ["Q", "R"] }, "distinct letters in order");
  eq(lairWarning({ letters: [{ letter: "R" }, { letter: null }], metInLair: false }), { letters: ["R"] }, "rows carrying letters are read");
  ok(lairWarning() === null, "no arguments is no warning");
}

/* --- grouping --- */
{
  eq(groupMonsters([]), [], "no tokens, no rows");
  eq(groupMonsters(null), [], "no list, no rows");
  const rows = groupMonsters([
    { actorId: "a1", name: "Mossback", letter: "Q" },
    { actorId: "b2", name: "Gloomling", letter: null },
    { actorId: "a1", name: "Mossback", letter: "Q" },
    { actorId: "a1", name: "Mossback", letter: "Q" },
    { actorId: "c3", name: "Hollow", letter: "none" },
  ]);
  eq(rows, [
    { actorId: "a1", name: "Mossback", count: 3, letter: "Q" },
    { actorId: "b2", name: "Gloomling", count: 1, letter: null },
    { actorId: "c3", name: "Hollow", count: 1, letter: null },
  ], "one row per kind, in first-seen order, a no-letter kind kept with null");
  eq(groupMonsters([{ actorId: "a1", name: "Mossback", letter: null }, { actorId: "a1", name: "Mossback", letter: "R" }])[0].letter, "R", "a group takes the first letter any token carries");
  eq(groupMonsters([{ actorId: "a1", name: "Mossback", letter: "Q" }, { actorId: "a1", name: "Mossback", letter: null }, { actorId: "a1", name: "Mossback", letter: "R" }])[0].letter, "Q", "a later token never replaces a letter already found");
  eq(groupMonsters([{ name: "Wisp" }, { name: "Wisp" }, { name: "Gust" }]).map((r) => [r.name, r.count]), [["Wisp", 2], ["Gust", 1]], "tokens with no actor id group by name");
  eq(groupMonsters([{ actorId: "a1", name: "x" }, null, undefined]).map((r) => r.count), [1], "a hole in the list is skipped");
}

/* --- the staged deal state: monster rows, the by-hand rows, style and special --- */
{
  const fresh = normalizePot({});
  eq([fresh.deal.monsters, fresh.deal.hand, fresh.deal.style, fresh.deal.special], [[], [], "classic", false], "a new pot stages no rows, no by-hand rows, classic, no special");
  eq(DEAL_STYLE, Object.keys(STYLE_TABLE), "the styles listed are the keys the hoard maps");

  const rows = normalizePot({
    deal: {
      monsters: [
        { actorId: "a1", name: "Mossback", count: 3.7, letter: " Q ", hoards: 2.9 },
        { actorId: "", name: 5, count: 0, letter: "none", hoards: 0 },
        { actorId: 7, name: "Drifter", count: "x", letter: null, hoards: "x" },
        { name: "Hoarder", letter: "Q", hoards: 5000 },
        null,
        "junk",
      ],
    },
  }).deal.monsters;
  eq(rows, [
    { actorId: "a1", name: "Mossback", count: 3, letter: "Q", hoards: 2 },
    { actorId: null, name: "5", count: 1, letter: null, hoards: 1 },
    { actorId: null, name: "Drifter", count: 1, letter: null, hoards: 1 },
    { actorId: null, name: "Hoarder", count: 1, letter: "Q", hoards: 99 },
  ], "rows are cleaned: counts and hoards floor to one or more, hoards stop at 99, a letter is trimmed, a letterless row is kept");
  eq(normalizePot({ deal: { monsters: "x" } }).deal.monsters, [], "rows that are not a list are none");

  eq(normalizePot({ deal: { hand: [{ letter: " K ", hoards: 2 }, { letter: "none" }, { letter: "L" }, { hoards: 3 }, null, "junk"] } }).deal.hand, [{ letter: "K", hoards: 2 }, { letter: "L", hoards: 1 }], "by-hand rows keep a trimmed type and a hoard count of one or more; a row naming no type is dropped");
  eq(normalizePot({ deal: { hand: "x" } }).deal.hand, [], "by-hand rows that are not a list are none");
  const kept = normalizePot({ deal: { style: "gritty", special: true } });
  eq([kept.deal.style, kept.deal.special], ["gritty", true], "a listed style and special are kept");
  eq(normalizePot({ deal: { style: "epic", special: "yes" } }).deal, fresh.deal, "an unlisted style is classic, special needs a real true");
  eq("letter" in fresh.deal, false, "a pot staged before the list keeps no by-hand letter");

  const staged = normalizePot({ phase: PHASE.staging });
  const set = setMonsters(staged, [{ actorId: "a1", name: "Mossback", count: 2, letter: "Q" }, { actorId: "a2", name: "Wisp", count: 1, letter: null }]);
  eq(set.deal.monsters.map((r) => [r.name, r.hoards]), [["Mossback", 1], ["Wisp", 1]], "setMonsters stores the rows at one hoard each, a letterless one kept");
  eq(setMonsters(normalizePot({ phase: PHASE.open }), []), null, "rows are staged in staging only");
  eq(staged.deal.monsters, [], "the input pot is not changed");
  eq(setMetInLair(set, true).deal.monsters, set.deal.monsters, "the lair toggle keeps the rows");

  // The list's own edits: steps, removal and the two ways a row is added.
  const up = stepRow(set, DEAL_LIST.monsters, "id:a1", 1);
  eq(up.deal.monsters[0].hoards, 2, "a step up raises a row's hoards");
  eq(stepRow(up, DEAL_LIST.monsters, "id:a1", -1).deal.monsters[0].hoards, 1, "and a step down lowers them");
  eq(stepRow(set, DEAL_LIST.monsters, "id:a1", -1).deal.monsters.map((r) => r.name), ["Wisp"], "a step down from one removes the row");
  eq(stepRow(set, DEAL_LIST.monsters, "id:a2", 1), null, "a row with no letter takes no step up");
  eq(stepRow(set, DEAL_LIST.monsters, "id:a2", -1).deal.monsters.map((r) => r.name), ["Mossback"], "but a step down removes it");
  eq(stepRow(set, DEAL_LIST.monsters, "id:a9", 1), null, "a key that names no row is refused");
  eq(stepRow(set, DEAL_LIST.monsters, "", 1), null, "a blank key is refused");
  eq(stepRow(set, DEAL_LIST.monsters, 0, 1), null, "a place in the list is no key");
  eq(stepRow(set, DEAL_LIST.monsters, "id:a1", 0.5), null, "a step that is not a whole number is refused");
  eq(stepRow(set, "letter", "id:a1", 1), null, "a section that is not listed is refused");
  eq(stepRow(normalizePot({ phase: PHASE.open, deal: { monsters: [{ name: "x", letter: "Q" }] } }), DEAL_LIST.monsters, "name:x", 1), null, "stepping is staging only");
  const capped = normalizePot({ phase: PHASE.staging, deal: { monsters: [{ name: "x", letter: "Q", hoards: 99 }] } });
  eq(stepRow(capped, DEAL_LIST.monsters, "name:x", 1).deal.monsters[0].hoards, 99, "a step up stops at 99");
  eq(removeRow(set, DEAL_LIST.monsters, "id:a1").deal.monsters.map((r) => r.name), ["Wisp"], "a row is removed at any count");
  eq(removeRow(up, DEAL_LIST.monsters, "id:a1").deal.monsters.map((r) => r.name), ["Wisp"], "including one raised above one");
  eq([removeRow(set, DEAL_LIST.monsters, "id:a9"), removeRow(set, "nope", "id:a1"), removeRow(normalizePot({ phase: PHASE.open }), DEAL_LIST.hand, "K")], [null, null, null], "a missing row, an unlisted section and an open pot are refused");

  const dropped = addMonster(set, { actorId: "a1", name: "Mossback", count: 1, letter: "Q" });
  eq(dropped.deal.monsters.map((r) => [r.name, r.hoards]), [["Mossback", 2], ["Wisp", 1]], "a monster already in the list has its hoards raised, not a second row");
  eq(addMonster(set, { actorId: "a3", name: "Gust", count: 1, letter: "R" }).deal.monsters.map((r) => [r.name, r.hoards]), [["Mossback", 1], ["Wisp", 1], ["Gust", 1]], "a new monster is appended at one hoard");
  eq(addMonster(set, { actorId: "a2", name: "Wisp", count: 1, letter: null }).deal.monsters[1].hoards, 1, "a letterless monster dropped again stays at one hoard");
  eq(addMonster(set, { name: "Wisp", letter: null }).deal.monsters.length, 3, "a kind known by name alone is not matched to an actor's row");
  eq(addMonster(addMonster(staged, { name: "Drifter", letter: "Q" }), { name: "Drifter", letter: "Q" }).deal.monsters.map((r) => r.hoards), [2], "two rows known by name alone are one kind");
  eq([addMonster(normalizePot({ phase: PHASE.open }), { name: "x", letter: "Q" }), addMonster(staged, null)], [null, null], "a monster is added in staging only, and a hole adds nothing");

  const hand = addHand(staged, " K ");
  eq(hand.deal.hand, [{ letter: "K", hoards: 1 }], "a by-hand type is added at one hoard, trimmed");
  eq(addHand(hand, "K").deal.hand, [{ letter: "K", hoards: 2 }], "the same type again raises its hoards");
  eq(addHand(hand, "L").deal.hand, [{ letter: "K", hoards: 1 }, { letter: "L", hoards: 1 }], "another type is a row of its own");
  eq(stepRow(addHand(hand, "K"), DEAL_LIST.hand, "K", -1).deal.hand, [{ letter: "K", hoards: 1 }], "a by-hand row steps down");
  eq(stepRow(hand, DEAL_LIST.hand, "K", -1).deal.hand, [], "and a step down from one removes it");
  eq([addHand(staged, ""), addHand(staged, "none"), addHand(normalizePot({ phase: PHASE.open }), "K")], [null, null, null], "a blank type, 'none' and an open pot add nothing");

  eq(setDealChoice(staged, "style", "heroic").deal.style, "heroic", "a listed style is set");
  eq(setDealChoice(staged, "style", "epic"), null, "an unlisted style is refused");
  eq(setDealChoice(staged, "special", true).deal.special, true, "special is set");
  eq(setDealChoice(setDealChoice(staged, "special", true), "special", false).deal.special, false, "and cleared");
  eq(setDealChoice(staged, "special", "yes").deal.special, false, "only a real true sets it");
  eq(setDealChoice(staged, "letter", "K"), null, "the by-hand letter is no longer a choice");
  eq(setDealChoice(staged, "metInLair", true), null, "a key that is not a choice is refused");
  eq(setDealChoice(normalizePot({ phase: PHASE.open }), "style", "heroic"), null, "choices are staging only");
  eq(setDealChoice(set, "style", "gritty").deal.monsters, set.deal.monsters, "a choice keeps the rows");
}

/* --- rows from groups, and what a Deal sends --- */
{
  const groups = groupMonsters([{ actorId: "a1", name: "Mossback", letter: "Q" }, { actorId: "a1", name: "Mossback", letter: "Q" }, { actorId: "a2", name: "Wisp", letter: null }]);
  eq(monsterRows(groups), [
    { actorId: "a1", name: "Mossback", count: 2, letter: "Q", hoards: 1 },
    { actorId: "a2", name: "Wisp", count: 1, letter: null, hoards: 1 },
  ], "every kind is a row at one hoard, one without a letter kept");
  eq(monsterRows([{ actorId: "a1", name: "m", count: 0, letter: "none" }, null]), [{ actorId: "a1", name: "m", count: 1, letter: null, hoards: 1 }], "'none' is no letter; a hole is skipped");
  eq(monsterRows(undefined), [], "no kinds, no rows");

  const dealOf = (monsters, hand) => normalizePot({ deal: { monsters, hand } }).deal;
  eq(dealLines(dealOf([
    { name: "Mossback", count: 4, letter: "Q" },
    { name: "Wisp", count: 1, letter: "Q", hoards: 2 },
    { name: "Bare", count: 1, letter: null, hoards: 3 },
  ], [{ letter: "Z" }, { letter: "Y", hoards: 2 }])), [
    { letter: "Q", name: "Mossback", count: 4 },
    { letter: "Q", name: "Wisp", count: 1 },
    { letter: "Q", name: "Wisp", count: 1 },
    { letter: "Z", name: null, count: 0 },
    { letter: "Y", name: null, count: 0 },
    { letter: "Y", name: null, count: 0 },
  ], "a line per hoard of each row with a letter, a kind's token count never multiplies its hoards, the by-hand rows last");
  eq(dealLines(dealOf([], [])), [], "an empty list: no line");
  eq(dealLines({ monsters: [{ letter: "Q", hoards: "x" }], hand: [{ letter: "none" }] }), [{ letter: "Q", name: undefined, count: undefined }], "a row read before it was cleaned still deals one hoard of its letter; 'none' deals none");
  eq(dealLines(undefined), [], "no state, no line");
}

/* --- what the Judge is told --- */
{
  const dealt = (letter, cards, errors = []) => ({ letter, cards, errors });
  eq(dealMessages(undefined), [], "no outcome, no message");
  eq(dealMessages({ ok: false, reason: "lairUnconfirmed" }), [], "the warning answers a lair refusal, so nothing is said");
  eq(dealMessages({ ok: false, reason: "lairDeclined" }), [], "a declined lair says nothing");
  eq(dealMessages({ ok: false, reason: "empty" }), [{ level: "warn", key: "deal.refuse.empty", args: {} }], "an empty deal is said");
  eq(dealMessages({ ok: false, reason: "phase" })[0].key, "deal.refuse.phase", "an open pot is said");
  eq(dealMessages({ ok: false, reason: "notAllowed" })[0].key, "deal.refuse.notAllowed", "a seat that may not is said");
  eq(dealMessages({ ok: false, reason: "somethingNew" })[0].key, "deal.refuse.failed", "any other reason is a generic failure");
  eq(dealMessages({ ok: true, dealt: [dealt("Q", 2), dealt("R", 0)], staged: ["a", "b"] }), [{ level: "info", key: "deal.done", args: { n: 2, letters: "Q" } }], "cards staged: the count and the letters that made them");
  eq(
    dealMessages({ ok: true, dealt: [dealt("Q", 0, [{ code: "not-imported", table: "t" }])], staged: [] }),
    [{ level: "warn", key: "deal.error.not-imported", args: { letter: "Q", column: "", style: "", code: "not-imported" } }],
    "nothing imported: the error, and no 'nothing' beside it",
  );
  const many = dealMessages({
    ok: true,
    dealt: [
      dealt("Q", 1, [{ code: "column-skipped", column: "gems" }, { code: "column-skipped", column: "gems" }, { code: "column-skipped", column: "jewelry" }, { code: "weird" }, { code: "weird" }, { code: "odd" }]),
      dealt("R", 1, [{ code: "column-skipped", column: "gems" }]),
    ],
    staged: ["x"],
  });
  eq(many.slice(0, -1).map((m) => `${m.key}:${m.args.letter}:${m.args.column || m.args.code}`), [
    "deal.error.column-skipped:Q:gems",
    "deal.error.column-skipped:Q:jewelry",
    "deal.error.other:Q:weird",
    "deal.error.other:Q:odd",
    "deal.error.column-skipped:R:gems",
  ], "each distinct error of each letter once");
  eq(many.at(-1), { level: "info", key: "deal.done", args: { n: 1, letters: "Q, R" } }, "and the count last");
  eq(dealMessages({ ok: true, dealt: [dealt("Q", 0)], staged: [] }), [{ level: "warn", key: "deal.nothing", args: {} }], "a deal of nothing, with no error, says so");
  for (const code of DEAL_ERROR_CODES) ok(typeof lang[`ACKS-TREASURE.deal.error.${code}`] === "string", `error code ${code} has its lang string`);
  for (const key of ["deal.error.other", "deal.done", "deal.nothing", "deal.refuse.empty", "deal.refuse.phase", "deal.refuse.notAllowed", "deal.refuse.failed"]) ok(typeof lang[`ACKS-TREASURE.${key}`] === "string", `${key} has its lang string`);
}

/* --- the deal, on injected seams --- */
const plain = () => {
  const log = { dealt: [], staged: [], confirms: [] };
  return {
    log,
    base: {
      isGM: true,
      pot: normalizePot({ phase: PHASE.staging }),
      letters: ["Q", "R"],
      deal: async ({ letter, toggles }) => {
        log.dealt.push([letter, toggles]);
        return { truths: [{ label: `${letter}1` }, { label: `${letter}2` }], errors: [], cite: "INV p. 1" };
      },
      stage: async (truths) => {
        log.staged.push(truths.map((t) => t.label));
        return truths.map((_t, i) => `id${i}`);
      },
    },
  };
};
{
  let w = plain();
  let r = await runLetterDeal({ ...w.base, isGM: false });
  eq(r, { ok: false, reason: "notAllowed" }, "a seat that is not the Judge's is refused");
  r = await runLetterDeal({ ...w.base, pot: normalizePot({ phase: PHASE.open }) });
  eq(r, { ok: false, reason: "phase" }, "an open pot is refused");
  r = await runLetterDeal({ ...w.base, letters: [null, "none"] });
  eq(r, { ok: false, reason: "empty" }, "no letter is refused");
  eq(w.log.dealt, [], "none of those dealt");

  r = await runLetterDeal(w.base);
  eq(r, { ok: false, reason: DEAL_REFUSAL.lairUnconfirmed }, "a warning with no confirm refuses");
  eq([w.log.dealt, w.log.staged], [[], []], "and stages nothing");

  const asked = [];
  r = await runLetterDeal({ ...w.base, confirmLair: async (warning) => (asked.push(warning), false) });
  eq(r, { ok: false, reason: DEAL_REFUSAL.lairDeclined }, "a declined confirm refuses");
  eq(asked, [{ letters: ["Q", "R"] }], "the confirm is shown the letters");
  r = await runLetterDeal({ ...w.base, confirmLair: () => undefined });
  eq(r.reason, DEAL_REFUSAL.lairDeclined, "only a true confirms");
  eq([w.log.dealt, w.log.staged], [[], []], "a decline stages nothing");

  r = await runLetterDeal({ ...w.base, confirmLair: async () => true });
  eq(r.ok, true, "a confirm deals");
  eq(w.log.dealt.map((d) => d[0]), ["Q", "R"], "each letter dealt once, in order");
  eq(w.log.staged, [["Q1", "Q2", "R1", "R2"]], "every truth staged in one go");
  eq(r.dealt, [
    { letter: "Q", cards: 2, errors: [], cite: "INV p. 1" },
    { letter: "R", cards: 2, errors: [], cite: "INV p. 1" },
  ], "the result names each letter's cards");
  eq(r.staged, ["id0", "id1", "id2", "id3"], "and the staged ids");

  w = plain();
  let asks = 0;
  r = await runLetterDeal({ ...w.base, pot: normalizePot({ phase: PHASE.staging, deal: { metInLair: true } }), confirmLair: async () => (asks++, false) });
  eq(r.ok, true, "met in their lair deals");
  eq(asks, 0, "and asks no one");

  w = plain();
  const pot = normalizePot({ phase: PHASE.staging, deal: { metInLair: true, toggles: { noMagic: true } } });
  await runLetterDeal({ ...w.base, pot, letters: ["Q"] });
  eq(w.log.dealt[0][1], { noCoin: false, noValuables: false, noMagic: true, forceCursed: false }, "the pot's deal toggles reach the deal");

  w = plain();
  r = await runLetterDeal({
    ...w.base,
    pot,
    deal: async () => ({ truths: [], errors: [{ code: "not-imported" }], cite: null }),
  });
  eq(r.staged, [], "a deal of nothing stages nothing");
  eq(w.log.staged, [], "and never calls stage");
  eq(r.dealt[0].errors, [{ code: "not-imported" }], "its errors are carried");
}

/* --- the Foundry side, over a fake world --- */
{
  const { PRIORITY, registerTable, resetTables } = await import("../scripts/lib/tables.mjs");
  const { dealLettersIntoPot, selectedMonsterGroups } = await import("../scripts/treasure/deal.mjs");
  globalThis.game.items = { find: (fits) => { const c = { name: "game.i18n coin", type: "money", system: { coppervalue: 1, quantity: 1, unitweight: 1 } }; return fits(c) ? { toObject: () => structuredClone(c) } : undefined; } };
  globalThis.game.i18n.localize = (key) => (key.startsWith("ACKS-TREASURE.hoard.coin.") ? "game.i18n coin" : key);
  resetTables();
  registerTable({
    id: "treasure",
    cites: { typeClassic: "INV p. 1" },
    tables: {
      typeClassic: { Z: stateRow({ category: "Odds", avgValue: null, cp: "2", sp: null, ep: null, gp: null, pp: null, gems: null, jewelry: null, magic: null }) },
      typeUnits: { classic: { cp: "37s" } },
    },
  }, { priority: PRIORITY.WORLD });

  const reset = (potFlag) => {
    pile.cards.clear();
    for (const k of Object.keys(flags)) delete flags[k];
    flags[MODULE_ID] = { [POT_FLAG]: potFlag };
  };
  const cardsIn = () => pile.cards.size;
  const orderOf = () => flags[MODULE_ID][POT_FLAG].order ?? [];

  reset({ phase: PHASE.staging });
  let r = await dealLettersIntoPot(pile, { letters: ["Z"] });
  eq(r, { ok: false, reason: "lairUnconfirmed" }, "no confirm: refused");
  eq([cardsIn(), orderOf()], [0, []], "and nothing staged");

  r = await dealLettersIntoPot(pile, { letters: ["Z"], confirmLair: async () => false });
  eq(r.reason, "lairDeclined", "confirm false: refused");
  eq(cardsIn(), 0, "and nothing staged");

  let asked = 0;
  r = await dealLettersIntoPot(pile, { letters: ["Z"], confirmLair: async () => (asked++, true) });
  eq([r.ok, asked], [true, 1], "confirm true: dealt after one ask");
  eq([cardsIn(), orderOf().length], [1, 1], "the card is staged in the pot");
  eq(r.dealt[0].cite, "INV p. 1", "the deal's cite is carried");

  reset({ phase: PHASE.staging, deal: { metInLair: true } });
  asked = 0;
  r = await dealLettersIntoPot(pile, { letters: [{ letter: "Z" }], confirmLair: async () => (asked++, false) });
  eq([r.ok, asked, cardsIn()], [true, 0, 1], "met in their lair: dealt without asking");

  // A hoard with no magic placeholder reads no library at all: the shelves stay unasked and unloaded.
  {
    globalThis.CONFIG.Item = { compendiumIndexFields: [] };
    const { declareLibraryIndexFields } = await import("../scripts/lib/library.mjs");
    declareLibraryIndexFields();
    const { shelfMock, sourceDoc } = await import("./lib-shelf-mock.mjs");
    const watched = shelfMock({ docs: [sourceDoc("w1", "Invented Blade", "weapon", "def.weapon.invented"), sourceDoc("f1", "Filler", "equipment")] });
    const keptPacks = globalThis.game.packs;
    globalThis.game.packs = [watched];
    reset({ phase: PHASE.staging, deal: { metInLair: true } });
    const dealt = await dealLettersIntoPot(pile, { letters: ["Z"] });
    eq([dealt.ok, cardsIn()], [true, 1], "a hoard with no magic is still dealt and staged");
    eq([watched.calls.getIndex.length, watched.calls.getDocuments.length], [0, 0], "and no shelf was asked for an index or a document");
    globalThis.game.packs = keptPacks;
  }

  globalThis.game.user.isGM = false;
  r = await dealLettersIntoPot(pile, { letters: ["Z"], confirmLair: async () => true });
  eq(r, { ok: false, reason: "notAllowed" }, "a player is refused");
  globalThis.game.user.isGM = true;

  controlled = [
    { name: "Mossback", document: { actorId: "a1" }, actor: { id: "synth1", type: "monster", system: { details: { treasure: { type: "Z", table: "" } } } } },
    { name: "Mossback", document: { actorId: "a1" }, actor: { id: "synth2", type: "monster", system: { details: { treasure: { type: "Z" } } } } },
    { name: "Drifter", document: { actorId: "zz" }, actor: { id: "zz", type: "monster", system: { details: { treasure: { type: "none" } } } } },
    { name: "Hero", document: { actorId: "pc" }, actor: { id: "pc", type: "character", system: {} } },
    { name: "Bare", document: {}, actor: null },
  ];
  eq(selectedMonsterGroups(), [
    { actorId: "a1", name: "Mossback", count: 2, letter: "Z" },
    { actorId: "zz", name: "Drifter", count: 1, letter: null },
  ], "selected monster tokens are grouped by base actor, read off canvas; a character or an actorless token is skipped");
  controlled = [];
  eq(selectedMonsterGroups(), [], "nothing selected, no rows");

  // The staged-state writes, and the pot the entries open.
  const { addDealHand, addDealMonster, removeDealRow, setDealMonsters, setDealOption, setDealMetInLair, stepDealRow } = await import("../scripts/treasure/pot.mjs");
  const { newDealPot } = await import("../scripts/treasure/deal.mjs");
  const stored = () => flags[MODULE_ID][POT_FLAG].deal;
  reset({ phase: PHASE.staging });
  await setDealMonsters(pile, [{ actorId: "a1", name: "Mossback", count: 2, letter: "Z" }, { actorId: "a2", name: "Wisp", count: 1, letter: null }]);
  eq(stored().monsters.map((r) => [r.name, r.hoards]), [["Mossback", 1], ["Wisp", 1]], "rows are written to the pot's flag, a letterless one kept");
  await stepDealRow(pile, DEAL_LIST.monsters, "id:a1", 1);
  eq(stored().monsters[0].hoards, 2, "a step is written");
  eq(await stepDealRow(pile, DEAL_LIST.monsters, "id:a2", 1), null, "a row with no letter writes nothing");
  await addDealMonster(pile, { actorId: "a1", name: "Mossback", count: 1, letter: "Z" });
  eq(stored().monsters.map((r) => [r.name, r.hoards]), [["Mossback", 3], ["Wisp", 1]], "a dropped monster already listed raises its hoards");
  await addDealHand(pile, "K");
  await addDealHand(pile, "K");
  eq(stored().hand, [{ letter: "K", hoards: 2 }], "a picked type is written, and picked again raises its hoards");
  await removeDealRow(pile, DEAL_LIST.monsters, "id:a2");
  eq(stored().monsters.map((r) => r.name), ["Mossback"], "a removed row is gone from the flag");
  await stepDealRow(pile, DEAL_LIST.hand, "K", -1);
  await stepDealRow(pile, DEAL_LIST.hand, "K", -1);
  eq(stored().hand, [], "a step down from one removes a by-hand row from the flag");
  await setDealOption(pile, "style", "gritty");
  await setDealOption(pile, "special", true);
  eq([stored().style, stored().special], ["gritty", true], "style and special are written");
  eq(await setDealOption(pile, "style", "epic"), null, "an unlisted style writes nothing");
  eq(await setDealOption(pile, "letter", "K"), null, "the by-hand letter is no longer a choice to write");
  await setDealMetInLair(pile, true);
  eq(stored().monsters.length, 1, "a later write keeps the rows");
  r = await dealLettersIntoPot(pile, { letters: ["Z"], style: "classic" });
  eq(r.ok, true, "a staged pot with the lair set deals unasked");
  eq(stored().monsters.length, 1, "a deal leaves the list alone");
  // A deal that staged cards marks the list it dealt, so a Table-mode Open does not deal it a second time.
  reset({ phase: PHASE.staging, deal: { metInLair: true, hand: [{ letter: "Z", hoards: 2 }] } });
  eq(flags[MODULE_ID][POT_FLAG].dealt ?? "", "", "a pot never dealt carries no marker");
  r = await dealLettersIntoPot(pile, { letters: ["Z", "Z"] });
  eq([r.ok, flags[MODULE_ID][POT_FLAG].dealt], [true, "ZZ"], "a deal that staged cards records the letters it dealt");
  ok(dealLogic.listDealt(normalizePot(flags[MODULE_ID][POT_FLAG])), "the list is dealt while it reads as it did");
  await stepDealRow(pile, DEAL_LIST.hand, "Z", 1);
  ok(!dealLogic.listDealt(normalizePot(flags[MODULE_ID][POT_FLAG])), "an edit to the list makes the marker stale");
  reset({ phase: PHASE.staging, deal: { metInLair: true, hand: [{ letter: "Z", hoards: 1 }] } });
  globalThis.game.user.isGM = false;
  await dealLettersIntoPot(pile, { letters: ["Z"] });
  globalThis.game.user.isGM = true;
  eq(flags[MODULE_ID][POT_FLAG].dealt ?? "", "", "a refused deal marks nothing");

  // Offering: the pot stays in staging, its audience is seated at LIMITED, and one doorway is posted and kept.
  const { markDealt, offerPot, postTableLine, setMode } = await import("../scripts/treasure/pot.mjs");
  const posted = [];
  const stash = { CONST: globalThis.CONST, ChatMessage: globalThis.ChatMessage, users: globalThis.game.users, messages: globalThis.game.messages };
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1 } };
  globalThis.ChatMessage = { create: async (data) => (posted.push(data), { id: `msg${posted.length}` }) };
  globalThis.foundry.utils = { escapeHTML: (s) => String(s).replaceAll("<", "&lt;") };
  globalThis.foundry.applications = { handlebars: { renderTemplate: async () => "<div class=\"door\"></div>" } };
  globalThis.game.users = [{ id: "gm", isGM: true }, { id: "anna", isGM: false }, { id: "ben", isGM: false }];
  globalThis.game.messages = new Map();
  pile.name = "Cache";
  pile.uuid = "Cards.pile1";
  reset({ phase: PHASE.staging, mode: "table", deal: { metInLair: true, hand: [{ letter: "Z", hoards: 2 }] } });
  eq(await offerPot(pile, { lair: true }), { ok: true }, "a Judge offers a staged pot");
  const offered = flags[MODULE_ID][POT_FLAG];
  eq([offered.phase, offered.offered, offered.offeredLair, offered.messageId, offered.order ?? []], [PHASE.staging, true, true, "msg1", []], "it stays in staging, unrolled, offered, with the Judge's lair confirmation recorded and its doorway named");
  eq(pile.ownership, { default: 0, anna: 1, ben: 1 }, "every seat that is not a Judge gets LIMITED");
  eq(posted.length, 1, "one doorway card was posted");
  globalThis.game.messages.set("msg1", { id: "msg1" });
  await offerPot(pile);
  eq([posted.length, flags[MODULE_ID][POT_FLAG].offeredLair, flags[MODULE_ID][POT_FLAG].messageId], [1, false, "msg1"], "a second offer keeps the doorway it has and records the lair answer it was given");
  await markDealt(pile, "ZZ");
  eq(flags[MODULE_ID][POT_FLAG].dealt, "ZZ", "the dealt marker is written");
  await setMode(pile, "judge");
  const back = flags[MODULE_ID][POT_FLAG];
  eq([back.mode, back.offered, back.offeredLair], ["judge", false, false], "a change of mode withdraws the offer");
  reset({ phase: PHASE.open, mode: "table" });
  eq(await offerPot(pile), { ok: false, reason: "phase" }, "a pot past staging is not offered");
  await postTableLine(pile, { id: "anna", name: "Anna", character: { name: "Cleo" } }, 2);
  await postTableLine(pile, { id: "ben", name: "Ben", character: null }, 1);
  eq(posted.slice(-2).map((m) => [m.author, m.speaker.alias, `${m.content}`.split(/<\/?p>/u, 2)[1]]), [
    ["anna", "Cleo", "ACKS-TREASURE.table.dealt"],
    ["ben", "Ben", "ACKS-TREASURE.table.dealtOne"],
  ], "the line is authored by the seat that pressed and spoken as its character, or its own name");
  globalThis.game.user.isGM = false;
  reset({ phase: PHASE.staging, mode: "table" });
  eq([await offerPot(pile), await setMode(pile, "judge"), await markDealt(pile, "Z")], [{ ok: false, reason: "notAllowed" }, null, null], "a seat that does not own the pile offers nothing, changes no mode and marks nothing");
  globalThis.game.user.isGM = true;
  Object.assign(globalThis, { CONST: stash.CONST, ChatMessage: stash.ChatMessage });
  globalThis.game.users = stash.users;
  globalThis.game.messages = stash.messages;
  reset({ phase: PHASE.open });
  eq([await setDealMonsters(pile, []), await stepDealRow(pile, DEAL_LIST.monsters, "id:a1", 1), await addDealHand(pile, "K"), await addDealMonster(pile, { name: "x", letter: "Z" }), await removeDealRow(pile, DEAL_LIST.hand, "K"), await setDealOption(pile, "special", true)], [null, null, null, null, null, null], "an open pot takes none of them");
  globalThis.game.user.isGM = false;
  reset({ phase: PHASE.staging, deal: { monsters: [{ name: "x", letter: "Z" }] } });
  eq([await setDealMonsters(pile, [{ name: "y", letter: "Z" }]), await stepDealRow(pile, DEAL_LIST.monsters, "name:x", 1), await addDealHand(pile, "K"), await addDealMonster(pile, { name: "y", letter: "Z" }), await removeDealRow(pile, DEAL_LIST.monsters, "name:x"), await setDealOption(pile, "special", true)], [null, null, null, null, null, null], "a seat that does not own the pile writes none of them");
  eq(flags[MODULE_ID][POT_FLAG].deal.monsters, [{ name: "x", letter: "Z" }], "and nothing is stored");
  globalThis.game.user.isGM = true;

  const made = [];
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0 } };
  globalThis.ui = { notifications: { warn() {} } };
  globalThis.foundry = { documents: { Cards: { implementation: { create: async (data) => (made.push(data), { id: "newpot", sheet: null }) } } } };
  controlled = [
    { name: "Mossback", document: { actorId: "a1" }, actor: { id: "a1", type: "monster", system: { details: { treasure: { type: "Z" } } } } },
    { name: "Mossback", document: { actorId: "a1" }, actor: { id: "a1", type: "monster", system: { details: { treasure: { type: "Z" } } } } },
    { name: "Drifter", document: { actorId: "zz" }, actor: { id: "zz", type: "monster", system: { details: { treasure: { type: "none" } } } } },
  ];
  await newDealPot();
  const opened = made.at(-1).flags[MODULE_ID][POT_FLAG];
  eq(opened.deal.monsters, [
    { actorId: "a1", name: "Mossback", count: 2, letter: "Z", hoards: 1 },
    { actorId: "zz", name: "Drifter", count: 1, letter: null, hoards: 1 },
  ], "selected tokens open the pot staged with one row per kind at one hoard, a kind with no letter kept");
  eq([opened.phase, opened.order], [PHASE.staging, []], "the pot is staging and nothing is dealt");
  controlled = [];
  await newDealPot();
  eq(made.at(-1).flags[MODULE_ID][POT_FLAG].deal.monsters, [], "nothing selected opens By hand, as before");
  await newDealPot([{ actorId: "a1", name: "Mossback", count: 1, letter: "Z" }]);
  eq(made.at(-1).flags[MODULE_ID][POT_FLAG].deal.monsters.map((x) => [x.name, x.hoards]), [["Mossback", 1]], "a sheet opens the pot with its one monster at one hoard");
  await newDealPot([{ actorId: "a1", name: "Mossback", count: 1, letter: null }]);
  eq(made.at(-1).flags[MODULE_ID][POT_FLAG].deal.monsters.map((x) => [x.name, x.letter]), [["Mossback", null]], "a sheet with no letter opens its row disabled");
  globalThis.game.user.isGM = false;
  const before = made.length;
  eq([await newDealPot([{ actorId: "a1", name: "x", count: 1, letter: "Z" }]), made.length], [null, before], "a seat that may not create Cards opens no pot");
  globalThis.game.user.isGM = true;
  globalThis.canvas = undefined;
  eq(selectedMonsterGroups(), [], "no canvas, no rows");
}

/* --- the deal options the rail and the card share --- */
{
  const format = (key, data = {}) => (lang[key] ?? key).replaceAll(/\{(\w+)\}/g, (_, k) => data[k] ?? "");
  const loc = (key, data) => format(`ACKS-TREASURE.${key}`, data);
  const { armsField } = await import("../scripts/treasure/magic-deal-logic.mjs");
  const styleKeys = DEAL_STYLE;
  const pages = { classic: "INV p. 1", gritty: "INV p. 3" };
  const styleCite = (key) => pages[key] ?? null;
  const columns = [{ key: "s1", label: "Alpha setting" }, { key: "s2", label: "Beta setting" }];
  const deal = { style: "heroic", special: true, metInLair: false, armsSetting: "s2" };
  const view = (extra = {}) => dealOptionsView({ deal, styleKeys, styleCite, arms: { columns, cite: "INV p. 9" }, loc, ...extra });

  // What the rail's own code computed before the view was shared: the styles, the arms field, the two toggles and the lair tooltip.
  const railBefore = ({ deal: d, arms: { columns: cols, cite: armsCite } }) => ({
    styles: styleKeys.map((key) => {
      const label = loc(`deal.style.${key}`);
      const page = styleCite(key);
      return { key, label, pressed: d.style === key, tip: page ? loc("deal.tip.style", { style: label, cite: page }) : loc("deal.tip.styleBare", { style: label }) };
    }),
    arms: armsField({ columns: cols, chosen: d.armsSetting, cite: armsCite ?? loc("cite.arms"), loc }),
    special: d.special,
    lair: d.metInLair,
    lairTip: loc("cite.deal"),
  });
  const stripped = (v) => ({ styles: v.styles.map(({ off, ...rest }) => rest), arms: v.arms, special: v.special, lair: v.lair, lairTip: v.lairTip });
  for (const [label, args] of [
    ["a heroic pot with an arms column and special treasure", { deal, arms: { columns, cite: "INV p. 9" } }],
    ["a new pot with nothing imported", { deal: { style: "classic", special: false, metInLair: true, armsSetting: "" }, arms: { columns: [], cite: null } }],
  ]) {
    eq(stripped(dealOptionsView({ ...args, styleKeys, styleCite, loc })), railBefore(args), `the options are today's rail: ${label}`);
  }
  eq(Object.keys(view()).indexOf("arms") === Object.keys(view()).indexOf("styles") + 1, true, "the arms field follows the table style, as the rail's context has it");
  eq([view().locked, view().reason, view().styles.map((s) => s.off)], [false, null, [false, false, false]], "an unlocked view locks nothing and says nothing");

  // The Treasure tables button follows Foundry's own permission.
  const asked = [];
  const user = (grant) => ({ can: (permission) => (asked.push(permission), grant) });
  eq([canBrowseTables(user(true)), canBrowseTables(user(false)), asked], [true, false, ["SETTINGS_MODIFY", "SETTINGS_MODIFY"]], "the button's test is the permission to modify world settings");
  eq([canBrowseTables({ isGM: true }), canBrowseTables(null)], [false, false], "a GM flag alone grants nothing, and no user is no button");
  eq(view({ canBrowse: false }).tablesButton, null, "a seat without the permission is drawn no button");
  eq(view().tablesButton, null, "and none is drawn unless asked for");
  eq(view({ canBrowse: true }).tablesButton, { label: "Treasure tables", tip: "Imported treasure tables (JJ ch. 4)" }, "a seat with it is drawn the button, its tooltip the page reference");

  // A card that cannot take a choice locks every control and says why, in a line that is visible.
  const locked = view({ locked: true, reason: { text: "A reason line", tip: "Its tooltip" } });
  eq([locked.locked, locked.styles.every((s) => s.off), locked.arms.off, locked.reason], [true, true, true, { text: "A reason line", tip: "Its tooltip" }], "a locked view disables the styles and the arms select");

  // The partial itself, on the real Handlebars.
  const Handlebars = (await import("handlebars")).default;
  const hb = Handlebars.create();
  hb.registerHelper("localize", (key) => lang[key] ?? key);
  const partial = readFileSync(new URL("../templates/treasure/deal-options.hbs", import.meta.url), "utf8");
  const render = (v, root = {}) => hb.compile(partial)(v, { data: { root: { partId: "seed", ...root } } });
  const html = render(view({ canBrowse: true }));
  eq((html.match(/data-action="dealStyle"/g) ?? []).length, 3, "one button per table style");
  ok(html.includes('data-style="heroic" aria-pressed="true"') && html.includes('data-style="classic" aria-pressed="false"'), "the chosen style is the pressed one");
  ok(/<select class="acks-input" id="seed-arms" data-deal-arms[^>]*>/.test(html) && html.includes('<option value="s2" selected>'), "the arms select carries the per-window id and the chosen column");
  ok(html.includes('data-action="dealSpecial" aria-pressed="true"') && html.includes('data-action="dealLair" aria-pressed="false"'), "the two toggles carry their state");
  ok(html.includes('data-action="dealTables"'), "the Treasure tables button is drawn when the view asks for it");
  ok(!render(view()).includes('data-action="dealTables"'), "and not otherwise");
  ok(!/\btitle=|<summary/.test(html) && [...html.matchAll(/\sid="([^"]*)"/g)].every((m) => m[1].startsWith("seed-")), "no title attribute, no summary, no id that is not the window's own");
  const lockedHtml = render(locked);
  ok(lockedHtml.includes("A reason line") && !html.includes("A reason line"), "a locked view shows its reason line, and an unlocked one none");
  ok(!/<select[^>]*\sdisabled/.test(html) && /<select[^>]*\sdisabled/.test(lockedHtml), "a locked view disables the select");
  eq((lockedHtml.match(/<button[^>]*data-action="dealStyle"[^>]*\sdisabled/g) ?? []).length, 3, "and every style button");
  const rail = readFileSync(new URL("../templates/treasure/pot.hbs", import.meta.url), "utf8");
  ok(rail.includes('{{> "modules/acks-extras/templates/treasure/deal-options.hbs" deal}}') && !/data-action="dealStyle"|data-deal-arms|data-action="dealLair"/.test(rail), "the rail draws the partial and holds none of its controls itself");
  const { DEAL_OPTIONS_TEMPLATE, TREASURE_TABLE_DOCS } = await import("../scripts/treasure/constants.mjs");
  eq(DEAL_OPTIONS_TEMPLATE, "modules/acks-extras/templates/treasure/deal-options.hbs", "the loaded template is the one the rail names");
  const { MAGIC_ITEM_DOC_ID, TREASURE_DOC_ID } = await import("../scripts/lib/rules/table-ids.mjs");
  eq([...TREASURE_TABLE_DOCS], [TREASURE_DOC_ID, MAGIC_ITEM_DOC_ID], "the button opens the browser on the importer's two treasure documents");
  const keys = [...partial.matchAll(/ACKS-TREASURE\.[A-Za-z.]+/g)].map((m) => m[0]);
  ok(keys.length > 5 && keys.every((k) => k in lang), "every string the partial names is in the lang file");

  // The fight-over card's Deal block names the same partial; both branches compile on the real Handlebars.
  const { DEAL_BLOCK_TEMPLATE } = await import("../scripts/treasure/constants.mjs");
  eq(DEAL_BLOCK_TEMPLATE, "modules/acks-extras/templates/treasure/search-deal.hbs", "the card loads the block template it draws");
  const blockSource = readFileSync(new URL("../templates/treasure/search-deal.hbs", import.meta.url), "utf8");
  ok(blockSource.includes('{{> "modules/acks-extras/templates/treasure/deal-options.hbs" options}}'), "the block draws the shared partial");
  hb.registerPartial("modules/acks-extras/templates/treasure/deal-options.hbs", partial);
  const drawBlock = (context) => hb.compile(blockSource)(context, { data: { root: context } });
  const withOptions = drawBlock({ partId: "m1-deal-1", options: view({ canBrowse: true }) });
  ok(withOptions.includes('id="m1-deal-1-deal-title"') && withOptions.includes('aria-labelledby="m1-deal-1-deal-title"'), "the block's caption carries an id built from this draw's seed");
  ok(withOptions.includes('id="m1-deal-1-arms"') && withOptions.includes('for="m1-deal-1-arms"') && withOptions.includes('aria-describedby="m1-deal-1-arms-hint"'), "the partial's ids take the card's seed");
  eq((withOptions.match(/data-action="dealStyle"/g) ?? []).length, 3, "the options branch draws the controls");
  const withReason = drawBlock({ partId: "m1-deal-2", reason: { text: "A reason line", tip: "Its tooltip" } });
  ok(withReason.includes("A reason line") && withReason.includes('data-tooltip-text="Its tooltip"') && !withReason.includes('data-action="dealStyle"'), "the reason branch draws the visible line with its tooltip and no controls");
  ok([withOptions, withReason].every((h) => !/\btitle=|<summary|\sid=""|undefined/.test(h)) && [...withOptions.matchAll(/\sid="([^"]*)"/g)].every((m) => m[1].startsWith("m1-deal-1-")), "no title attribute, no empty id, and every id is this draw's own");
}

/* --- a Judge's edit of an engine table reaches the deal; one of a page read does not --- */
{
  const tables = await import("../scripts/lib/tables.mjs");
  const { mapHoardArgs } = await import("../scripts/treasure/hoard-map.mjs");
  const { judgeEdit, undoJudgeEdit } = await import("./judge-edit-mock.mjs");
  const row = (cp) => stateRow({ category: "Odds", avgValue: null, cp, sp: null, ep: null, gp: null, pp: null, gems: null, jewelry: null, magic: null });
  tables.resetTables();
  tables.registerTable({ id: "treasure", tables: { typeClassicRaw: { Z: { cp: "2d4" } }, typeClassic: { Z: row("2d4") } } }, { priority: tables.PRIORITY.WORLD });
  const dealt = () => mapHoardArgs({ tables: tables.getDoc("treasure").tables, letter: "Z", style: "classic" }).args.tables.type.rows.Z.cp;
  eq(dealt(), "2d4", "the deal reads the import");
  judgeEdit({ id: "treasure", tables: { typeClassic: { Z: row("9d9") } } });
  eq(dealt(), "9d9", "an edit of the table the deal reads is what the deal reads");
  undoJudgeEdit("treasure");
  eq(dealt(), "2d4", "undoing the edit brings the import back");
  judgeEdit({ id: "treasure", tables: { typeClassicRaw: { Z: { cp: "9d9" } } } });
  eq(dealt(), "2d4", "an edit of the page read changes nothing the deal reads");
  tables.resetTables();
}

/* --- Who rolls: Table mode offers the pot instead of dealing it --- */
{
  const table = (over = {}) => normalizePot({ phase: PHASE.staging, mode: "table", deal: { hand: [{ letter: "Q", hoards: 2 }] }, ...over });
  const flag = normalizePot({});
  eq([flag.offered, flag.offeredLair, flag.dealt], [false, false, ""], "a pot built before the offer reads as not offered, lair unconfirmed, nothing dealt");
  eq(normalizePot({ offered: true, offeredLair: true, dealt: "QQ" }).offered, true, "a true offered is kept");
  eq([normalizePot({ offered: "yes" }).offered, normalizePot({ offeredLair: 1 }).offeredLair, normalizePot({ dealt: 5 }).dealt], [false, false, ""], "only a real true or a string counts");

  eq(dealLogic.dealKey(table().deal), "QQ", "a list's key is its letters, once per hoard");
  eq(dealLogic.dealKey(normalizePot({}).deal), "", "an empty list has none");
  ok(!dealLogic.listDealt(table()), "a list nobody dealt is not dealt");
  ok(dealLogic.listDealt(table({ dealt: "QQ" })), "a list whose marker is its key is dealt");
  ok(!dealLogic.listDealt(table({ dealt: "QR" })), "a stale marker is not");

  eq(dealLogic.planTableOpen(table({ mode: "judge" })), { ok: true, action: "open" }, "Judge mode: Open is Open");
  eq(dealLogic.planTableOpen(table({ deal: {} })), { ok: true, action: "open" }, "Table mode with nothing to deal: Open is Open");
  eq(dealLogic.planTableOpen(table({ dealt: "QQ" })), { ok: true, action: "open" }, "Table mode with the list already dealt: Open is Open");
  eq(dealLogic.planTableOpen(table({ phase: PHASE.open })), { ok: true, action: "open" }, "a pot past staging is left to open's own refusal");
  eq(dealLogic.planTableOpen(table()), { ok: true, action: "warn", warning: { letters: ["Q"] } }, "Table mode with a list to deal and a lair warning standing: the Judge settles the warning first");
  eq(dealLogic.planTableOpen(table({ deal: { metInLair: true, hand: [{ letter: "Q", hoards: 1 }] } })), { ok: true, action: "offer", lair: false }, "the warning does not stand: offered, no confirmation to carry");
  eq(dealLogic.planTableOpen(table(), { confirmed: true }), { ok: true, action: "offer", lair: true }, "the Judge confirmed the warning: offered, and the confirmation is carried");
  eq(dealLogic.planTableOpen(table({ offered: true })), { ok: true, action: "offered" }, "an offered pot is not offered twice");

  const view = (pot) => ({ id: "p", pot, cards: [{ id: "c1", face: null, value: 0, truth: { label: "Seed", pool: "item" } }] });
  const seen = dealLogic.tableWaiting(view(table({ offered: true, order: ["c1"], buckets: { add: ["c1"] }, mode: "table" })), { isGM: false, seated: true });
  ok(seen.waiting, "a seat with LIMITED on an offered pot is shown the waiting panel");
  eq(seen.count, 2, "it is told how many hoards, and nothing more");
  eq([seen.view.cards, seen.view.pot.order, seen.view.pot.buckets, seen.view.pot.deal.hand, seen.view.pot.deal.monsters], [[], [], { add: [], replace: [] }, [], []], "no card, no bucket and no letter reach the seat's context");
  ok(!JSON.stringify(seen).includes("Q"), "the letter is nowhere in what the seat is handed");
  ok(seen.stripped, "and the window draws no staging surface");
  const staged = (over) => view(table({ order: ["c1"], buckets: { add: ["c1"] }, ...over }));
  // Staging is the Judge's surface: a seat is never drawn it, whatever state the pot is in (a mode change withdraws an offer and leaves the seat at LIMITED).
  for (const [what, v, ctx] of [
    ["a seat with no level on an offered pot", staged({ offered: true }), { isGM: false, seated: false }],
    ["a pot not offered", staged({}), { isGM: false, seated: true }],
    ["a pot whose mode is Judge", staged({ offered: true, mode: "judge" }), { isGM: false, seated: true }],
  ]) {
    const got = dealLogic.tableWaiting(v, ctx);
    eq([got.waiting, got.stripped, got.view.cards, got.view.pot.order, got.view.pot.buckets, got.view.pot.deal.hand], [false, true, [], [], { add: [], replace: [] }, []], `${what}: no waiting panel and no card, bucket or letter`);
  }
  for (const [what, v, ctx] of [
    ["a Judge", view(table({ offered: true })), { isGM: true, seated: true }],
    ["an open pot", view(table({ offered: true, phase: PHASE.open })), { isGM: false, seated: true }],
  ]) {
    const got = dealLogic.tableWaiting(v, ctx);
    eq([got.waiting, got.stripped, got.view === v], [false, false, true], `${what}: the view is the window's own`);
  }
}

/* --- the Judge's figures for a deal, its record, and the pick among several lists --- */
{
  const { boardRows, listXp, saidEdits } = await import("../scripts/treasure/deal-terms.mjs");
  const { dealRecord } = await import("../scripts/treasure/deal-record.mjs");
  const { pickList } = await import("../scripts/treasure/magic-deal-logic.mjs");
  const { dealOf } = await import("../scripts/treasure/pot-logic.mjs");
  const terms = { cp: [{ chance: 20, count: "1d4", noun: null }], magic: [{ chance: null, count: null, noun: "wonders" }] };
  const rows = boardRows(terms, [{ column: "cp", clause: 0, chance: 35 }]);
  eq(rows.map((r) => [r.column, r.opened]), [["cp", { chance: 35, count: "1d4" }], ["magic", { chance: null, count: "" }]], "the board opens on the saved figures, a count the page omits blank");
  const say = (/** @type {Record<string, string>} */ fields) => saidEdits(rows, (name, i) => fields[`${name}.${i}`]);
  eq(say({ "chance.0": "35", "count.0": "1d4", "chance.1": "", "count.1": "" }), [{ column: "cp", clause: 0, chance: 35 }], "a board left alone keeps the saved change and makes none by hand");
  eq(say({ "chance.0": "101", "count.0": "2d6", "chance.1": "", "count.1": "lots" }), [{ column: "cp", clause: 0, chance: 35, count: "2d6", hand: true }], "a figure that does not read is left as it was");
  eq(listXp([{ actorId: "a", count: 3 }, { actorId: null, count: 9 }], () => 7), 21, "each kind's experience by its number");

  const words = { loc: (/** @type {string} */ key, /** @type {object | undefined} */ data) => (data ? `${key}(${Object.values(data).join("|")})` : key), number: String, changeLines: (/** @type {{kept: string[], hand: string[]}} */ { kept, hand }) => [...kept, ...hand] };
  const record = dealRecord([{ letter: "Q", audit: [
    { where: "Q.cp", total: 12, chance: 20, hit: true, expr: "1d100" }, { where: "Q.cp", total: 3, count: true, expr: "1d4", made: 111 },
    { where: "Q.gems", total: 88, chance: 20, hit: false, expr: "1d100" },
    { where: "Q.magic", total: 1, count: true, expr: "1", noun: "wonders" },
    { where: "Q.magic", magic: true, pick: true, total: 2, expr: "1d9", caption: "Odds" }, { where: "Q.magic", magic: true, start: "odds.a", list: "odds.a", caption: "Odds", total: 5, expr: "1d10", item: "Odd hat" },
  ] }], words);
  eq(record.sections.map((s) => s.rows.map((r) => [r.total, r.outcome ?? null])), [[[12, "111"], [88, "record.nothing"], ["—", "1"]], [[5, null]]], "each chance is one row with what it came to, and each magic item one row with its lists");
  eq(record.sections[1].rows[0].name, "Odd hat", "a magic row is named for its item");

  const lot = (/** @type {number} */ total, /** @type {object} */ goods) => [{ where: "Q.cp", special: true, total, expr: "1d9" }, { where: "Q.cp", special: true, goods }];
  const special = dealRecord([{ letter: "Q", audit: [...lot(4, { result: "odd hats", count: 5, countText: "1d8" }), ...lot(1, { result: "odd coin", count: 77, countText: "77" }), ...lot(4, { result: "odd hats", count: 2, countText: "1d8" }), ...lot(1, { result: "odd coin", count: 77, countText: "77" })] }], words).sections[0];
  eq(special.rows.map((r) => [r.name, r.total, r.detail ?? null]), [["record.lots", 4, "record.count(1d9|4, 1, 4, 1)"], ["odd hats", "7", "record.count(1d8|5, 2)"], ["odd coin", "154", null]], "the lots of a special list that come to one result share its row");
  const heads = dealRecord([{ letter: "Q", audit: [["special.brilliant", "Oddstones"], ["special.regalia", "Oddwear"], ["special.gp", "gp"]].map(([where, name]) => ({ where, name, special: true, total: 1, expr: "1d9" })) }], words).sections.map(({ title }) => title);
  eq(heads, ["record.special(Oddstones)", "record.special(Oddwear)", "record.special(hoard.coin.gp)"], "a gem or jewelry list is headed by its imported name, a coin's by the coin's word");
  const { COIN_KEYS, GEM_LISTS, JEWELRY_LISTS, columnKey } = await import("../scripts/treasure/hoard-map.mjs");
  const { langText } = await import("./lang-mock.mjs");
  eq([...COIN_KEYS, ...GEM_LISTS, ...JEWELRY_LISTS, "gems", "magic", "another"].filter((column) => !langText(`ACKS-TREASURE.${columnKey(column)}`)), [], "every column and every special list has a word, so none shows its key");

  const { rollMagicTruths } = await import("../scripts/treasure/magic-deal-logic.mjs");
  const contents = { parts: [{}, {}] };
  const scrolls = await rollMagicTruths({
    truths: [{ label: "odds", pool: "magic", tableRef: "a", lists: ["a"] }], style: "classic", where: "Q.magic", lists: { classic: [{ key: "a", id: "odds.a", caption: "A" }] },
    roll: () => Promise.resolve({ ok: true, start: "odds.a", steps: [{ list: "odds.a", die: "1d4", total: 2 }], item: { text: "Odd leaves", uuid: "Item.leaf", flag: null }, contents }),
    resolve: () => Promise.resolve([{ label: "Odd leaf", source: { uuid: "Item.leaf", data: { name: "Odd leaf", type: "item", system: { description: "<p>own</p>" }, flags: {} } } }]),
    write: (_, at) => ({ html: `<i>${at}</i>`, spells: [{ uuid: `U.${at}`, name: `s${at}` }] }),
  });
  eq(/** @type {{source: {data: {system: {description: string}, flags: {"acks-extras": {magic: {stored: {uuid: string}[]}}}}}}[]} */ (scrolls.truths).map(({ source: { data } }) => [data.system.description, data.flags["acks-extras"].magic.stored.map((s) => s.uuid)]), [["<p>own</p><i>0</i>", ["U.0"]], ["<p>own</p><i>1</i>", ["U.1"]]], "a row that gives several scrolls deals one card each, with its own words and spells");
  eq(dealRecord([{ letter: "Q", audit: scrolls.audit }], { ...words, contentRows: (c) => c.parts.map((_, i) => ({ name: `part ${i}`, total: "" })) }).sections[0].rows.map((r) => r.name), ["Odd leaves", "part 0", "part 1"], "the record says what each holds under its item");

  const lists = { classic: [{ key: "a", id: "odds.a", caption: "A", share: 3 }, { key: "b", id: "odds.b", caption: "B", share: 1 }] };
  const thrown = (/** @type {number} */ total) => pickList(["a", "b"], lists, () => ({ total, sides: 4 }));
  eq([(await thrown(3)).list?.key, (await thrown(4)).list?.key], ["a", "b"], "a list weighs what the imported type list gives it");
  eq(await pickList(["a", "z"], lists, () => ({ total: 1, sides: 4 })), { reason: "not-imported" }, "a list that was not imported cannot be picked");

  const cards = ["coins", "gems", "jewelry", "special"].map((pool, i) => ({ id: `c${i}`, face: null, value: 0, truth: { label: pool, pool } }));
  const left = (/** @type {object} */ toggles) => dealOf({ pot: normalizePot({ order: cards.map((c) => c.id), deal: { toggles } }), cards }).audit.map((a) => [a.toggle, a.names]);
  eq(left({ noCoin: true, noValuables: true }), [["noCoin", ["coins"]], ["noValuables", ["gems", "jewelry"]]], "each toggle strikes its own pools when the pot opens");
}

console.log(`treasure deal: ${checks} checks passed`);
