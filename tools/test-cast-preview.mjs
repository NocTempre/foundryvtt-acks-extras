// @ts-check
/**
 * The Mechanics tab's live preview (scripts/magic/cast-preview.mjs): what a
 * cast comes to at a caster level, for a target that fails the save and one
 * that makes it. Every spell and figure here is invented.
 */
import assert from "node:assert/strict";
import "./lang-mock.mjs";
import { passed, test as t } from "./suite.mjs";
import { castPreview } from "../scripts/magic/cast-preview.mjs";

/** Dice read at their least or their most, all an average asks of them. */
class PlainRoll {
  /** @param {string} formula */
  constructor(formula) {
    this.formula = formula;
  }

  /** @param {{minimize?: boolean}} options */
  evaluateSync({ minimize = false }) {
    const [count = 0, faces = 0] = this.formula.split("d").map(Number);
    return { total: count * (minimize || !faces ? 1 : faces) };
  }
}
Object.assign(globalThis, { Roll: PlainRoll });

const say = (/** @type {string} */ key, /** @type {object | undefined} */ data) => (data ? `${key}:${Object.values(data).map(String).join("|")}` : key);
const perLevel = { kind: "perLevel", base: 1, per: 1 };
const spell = (/** @type {object[]} */ effects, extra = {}) => ({ effects, target: { model: "creatures", count: { kind: "flat", flat: 1 } }, save: { category: "spell", effect: "negates" }, ...extra });
const preview = (/** @type {object[]} */ effects, /** @type {{level?: number, save?: object, duration?: object, range?: object}} */ { level = 3, ...extra } = {}) => castPreview(/** @type {Parameters<typeof castPreview>[0]} */ (spell(effects, extra)), level, { say });
/** @type {(...given: Parameters<typeof preview>) => {failed?: {main?: string}, saved?: {main?: string, sub?: string, none?: boolean} | null} | undefined} the first line of a preview */
const lineOf = (...given) => preview(...given).lines[0];
const harm = (extra = {}) => ({ type: "damage", roll: "1d4", damage: ["fire"], ...extra });

t("damage that grows is rolled for the level typed, and a save leaves half of it or none", () => {
  const half = lineOf([harm({ value: perLevel, saveEffect: "half" })]);
  assert.equal(half?.failed?.main, "3d4");
  assert.equal(half.saved?.main, "preview.half");
  assert.equal(lineOf([harm({ value: perLevel })], { level: 6 })?.failed?.main, "6d4");
  assert.equal(lineOf([harm()])?.saved?.none, true);
});

t("a spell with no save has one result, and a change to a figure is saved against where it is laid on a target", () => {
  const plain = preview([harm()], { save: { category: "none" } });
  assert.equal(plain.saves, false);
  assert.equal(plain.lines[0]?.saved, null);
  assert.equal(preview([{ type: "modifier", target: "ac", value: { kind: "flat", flat: 2 } }]).lines[0]?.saved, null);
  const penalty = (/** @type {object} */ extra) => lineOf([{ type: "modifier", target: "attackThrow", value: { kind: "flat", flat: -2 }, appliesTo: "target", ...extra }]);
  assert.equal(penalty({})?.saved?.none, true, "the spell's save keeps it off");
  assert.equal(penalty({ saveEffect: "none" })?.saved, null, "a penalty that holds whatever the save");
  assert.equal(penalty({ appliesTo: "recipient" })?.saved, null);
});

t("a row the cast cannot carry out is listed by hand in its own words", () => {
  const { byHand, lines } = preview([harm(), { type: "limitation", note: "Only at dusk" }]);
  assert.deepEqual(byHand, ["Only at dusk"]);
  assert.equal(lines.length, 1);
});

t("a duration is as long as it is at the level", () => {
  const lasts = (/** @type {number} */ level) => preview([harm()], { level, duration: { shape: "perLevel", value: 2, unit: "rounds" } }).facts[2]?.value ?? "";
  assert.match(lasts(3), /^6 /u);
  assert.match(lasts(5), /^10 /u);
});

t("a range that grows is as long as it is at the level, and one left blank is a dash", () => {
  const range = (/** @type {{value: number | null}} */ held) => preview([harm()], { level: 6, range: { shape: "distancePerLevel", unit: "feet", ...held } }).facts[1]?.value;
  assert.equal(range({ value: 20 }), "120'");
  assert.equal(range({ value: null }), "—");
});

t("half of an effect that is no amount is settled by hand, and half an amount rounds to the nearest even number", () => {
  const save = { category: "blast", effect: "half" };
  assert.equal(lineOf([{ type: "conditionGrant", conditions: ["prone"] }], { save })?.saved?.main, "preview.table");
  assert.equal(lineOf([harm({ roll: "3" })], { save })?.saved?.sub, "Preview.average:2");
});

t("a figure nobody filled in is asked at the cast, never made up", () => {
  assert.equal(lineOf([harm({ roll: "", unread: ["roll"] })])?.failed?.main, "preview.asked");
  assert.equal(preview([]).empty, true);
});

console.log(`\n${passed} cast preview tests passed`);
