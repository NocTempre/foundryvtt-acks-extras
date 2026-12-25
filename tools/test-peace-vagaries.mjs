// @ts-check
/**
 * The vagaries of peace (VOP 1-9): the choices read out of an entry's own
 * sentences, what counts in a domain's open month and until when
 * (`scripts/domains/peace-logic.mjs`), and how the article's two halves and its
 * paragraphs become the table (`transforms/peace-vagaries.mjs`). Every name and
 * figure below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { choiceAt, choicesIn, countsIn, diceOf, entryNamed, foretells, foretold, leadsOn, monthSum, movesMonth, settledBy, shareOf } from "../scripts/domains/peace-logic.mjs";
import { assemblePeace } from "../scripts/importer/transforms/peace-vagaries.mjs";
import { passed, test as t } from "./suite.mjs";

const force = (/** @type {object} */ fields) => /** @type {import("../scripts/domains/vagary-logic.mjs").Force} */ ({ id: "f", kind: "peace", does: "", name: "Rain of Frogs", from: 0, until: null, note: "", effects: {}, then: null, ...fields });

t("a list of choices is read off its sentence, whatever stands between a face and its words", () => {
  const [one] = choicesIn("Frogs fall. The frogs are (roll 1d4): 1 – green, 2-3 – blue, with spots, 4 –red. They croak.");
  assert.deepEqual(one, { die: "1d4", less: "1d4", choices: [{ min: 1, max: 1, text: "green" }, { min: 2, max: 3, text: "blue, with spots" }, { min: 4, max: 4, text: "red" }] });
  assert.equal(choiceAt(/** @type {NonNullable<typeof one>} */ (one), 3)?.text, "blue, with spots");
  const two = choicesIn("Roll 1d2: 1 – a heron, 2 – an eel. Then roll 1d2 again: 1 – by day, 2 – by night.");
  assert.deepEqual(two.map(({ choices }) => choices[1]?.text), ["an eel", "by night"]);
});

t("where two dice open one list the last runs to its end, and the other is kept as the lesser", () => {
  const [list] = choicesIn("roll 1d2 (or 1d3 if there is a pond): 1 – a heron; 2 – an eel; 3 – a frog.");
  assert.deepEqual([list?.die, list?.less, list?.choices.length], ["1d3", "1d2", 3]);
});

t("faces that do not run on, and dice that open no list, are no choices", () => {
  assert.deepEqual([choicesIn("The frogs number 3d6. One is large."), choicesIn("Roll 1d4: 1 – green, 3 – blue.")], [[], []]);
});

t("a list whose every choice is an entry leads on to it, by its longest name", () => {
  const entries = [{ name: "Eel" }, { name: "Eel Feast" }, { name: "Heron" }];
  const [list] = choicesIn("another comes (roll 1d2): 1 – Eel Feast (at night), 2 – Heron.");
  assert.ok(list && leadsOn(list, entries));
  assert.equal(entryNamed("Eel Feast (at night)", entries)?.name, "Eel Feast");
  assert.equal(leadsOn({ die: "1d1", less: "1d1", choices: [{ min: 1, max: 1, text: "a frog" }] }, entries), false);
});

t("a share is of the families there are, whole and never past them, and blank where nothing was read", () => {
  assert.deepEqual([shareOf(250, 7, 100), shareOf(50, 300, 100), shareOf(50, null, 100), shareOf(50, 4, null), diceOf("1d3!")], [18, 50, null, null, "1d3x"]);
});

t("a vagary counts in each month it touched, and not in one it ended before", () => {
  const month = { since: 100, now: 140 };
  assert.deepEqual([force({}), force({ until: 100 }), force({ until: 101 }), force({ from: 120 }), force({ from: 200 })].map((row) => countsIn(row, month)), [true, false, true, true, false]);
  const rows = [force({ effects: { baseMorale: -2 } }), force({ effects: { baseMorale: 1, moraleRoll: -1 } }), force({ effects: { baseMorale: -9 }, until: 90 })];
  assert.deepEqual([monthSum(rows, month, "baseMorale"), monthSum(rows, month, "moraleRoll"), rows.map(movesMonth)], [-1, -1, [true, true, true]]);
  assert.equal(countsIn(force({}), { since: 100, now: 50 }), true, "a month run ahead of the clock still has it");
});

t("prophecies wait for the next throw, and two that disagree cancel", () => {
  const [good, bad] = [force({ effects: { nextPeace: 1 } }), force({ effects: { nextPeace: -1 } })];
  assert.deepEqual([foretold([good]), foretold([bad]), foretold([good, bad]), foretold([]), foretells(good), foretells(force({}))], ["better", "worse", null, null, true, false]);
});

t("a threat hushed up comes back later and heavier, one dealt with is gone, and the rest stand", () => {
  const rows = [force({ does: "frogs", effects: { moraleRoll: -2 } }), force({ does: "eels" })];
  assert.deepEqual(settledBy(rows, "frogs", { back: null, worse: 0 }).map(({ does }) => does), ["eels"]);
  assert.deepEqual(settledBy(rows, "frogs", { back: 300, worse: 1 }).map(({ from, effects }) => [from, effects]), [[300, { moraleRoll: -3 }], [0, {}]]);
});

t("the article's rows and paragraphs become entries, and one that prints other numbers keeps its words alone", () => {
  const raw = {
    peaceLeftGrid: { entry2: { label: "4-9", words: "Frogs Leave: The frogs go." } },
    peaceRightGrid: { entry64: { label: "10", words: "Eel Harvest: Eels abound." }, entry65: { label: "11-12", words: "Late Frogs: Frogs come." } },
    peaceSaid: { a: "Frogs Leave: Some 3d4 per 50 frogs go.", b: "They take 6 eels.", c: "Eel Harvest: It is 7 better, then 8, 9 and 10.", d: "Late Frogs: Nobody counts them." },
  };
  const { peace, peaceFigures } = /** @type {{peace: {rows: {id: string, does: string, min: number, max: number, detail: string}[]}, peaceFigures: Record<string, unknown>}} */ (/** @type {unknown} */ (assemblePeace(raw)));
  assert.deepEqual(peace.rows.map(({ does, min, max }) => [does, min, max]), [["emigration", 4, 9], ["harvest", 10, 10], ["settlers", 11, 12]]);
  assert.equal(peace.rows[0]?.detail, "Some 3d4 per 50 frogs go.\nThey take 6 eels.");
  assert.deepEqual(peaceFigures, { emigrationDice: "3d4", emigrationPer: 50, emigrationBase: 6, harvestLand: 7, harvestNext: 8 });
  assert.deepEqual(assemblePeace({}), {});
});

console.log(`peace vagaries: ${passed} assertions passed`);
