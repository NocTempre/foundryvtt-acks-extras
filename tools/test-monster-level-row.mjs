// @ts-check
/**
 * The RollTable sheet's "Monster level" row follows the sheet's own editability
 * (`app.isEditable`, which is Foundry's OWNER test for a table), never a role:
 * an editable sheet gets the row once, whoever the user is, and a read-only
 * sheet gets none. A level left blank is not stored, and one cleared goes.
 */
import assert from "node:assert/strict";

/** @typedef {{monsterLevel?: unknown}} Marks */
/** @typedef {{flags: {"acks-extras": Marks}}} Marked */
/** @typedef {{innerHTML: string}} Row */

/** @type {Record<string, (...args: unknown[]) => void>} */
const hooks = {};
const user = { isGM: false };
/** The operator that takes a key away. */
const Gone = Object;
const own = "acks-extras";
Object.assign(globalThis, {
  Hooks: { on: (/** @type {string} */ name, /** @type {() => void} */ fn) => Object.assign(hooks, { [name]: fn }) },
  game: { user, i18n: { localize: (/** @type {string} */ key) => key } },
  document: { createElement: () => ({}) },
  foundry: {
    data: { operators: { ForcedDeletion: Gone } },
    utils: {
      escapeHTML: (/** @type {string} */ text) => text,
      getProperty: (/** @type {Marked} */ data) => data.flags[own].monsterLevel,
      setProperty: (/** @type {Marked} */ data, /** @type {string} */ _path, /** @type {unknown} */ value) => Object.assign(data.flags[own], { monsterLevel: value }),
      deleteProperty: (/** @type {Marked} */ data) => delete data.flags[own].monsterLevel,
    },
  },
});

const { installMonsterLevelRow } = await import("../scripts/formation/monster-level-row.mjs");
installMonsterLevelRow();
assert.equal(typeof hooks["renderRollTableSheet"], "function", "the row installs on the RollTable sheet's render");

/** A sheet's root with a Summary tab that records what is appended to it. */
const sheetRoot = () => {
  /** @type {Row[]} */
  const appended = [];
  const summary = {
    appended,
    querySelector: (/** @type {string} */ selector) => (selector === ".acks-extras-monster-level" ? appended[0] ?? null : null),
    append: (/** @type {Row} */ node) => appended.push(node),
  };
  return { nodeType: 1, summary, querySelector: (/** @type {string} */ selector) => (selector === '.tab[data-tab="summary"]' ? summary : null) };
};
const sheet = (/** @type {boolean} */ isEditable, /** @type {number | null} */ level = null) => ({
  isEditable,
  document: { getFlag: () => level, flags: {} },
});

const owned = sheetRoot();
hooks["renderRollTableSheet"]?.(sheet(true, 4), owned);
assert.equal(owned.summary.appended.length, 1, "a non-GM seat that owns the table is given the row");
assert.match(owned.summary.appended[0]?.innerHTML ?? "", /value="4"/, "carrying the table's level");
hooks["renderRollTableSheet"]?.(sheet(true, 4), owned);
assert.equal(owned.summary.appended.length, 1, "and a second render adds no second row");

const readOnly = sheetRoot();
hooks["renderRollTableSheet"]?.(sheet(false), readOnly);
assert.equal(readOnly.summary.appended.length, 0, "a sheet that is not editable for the seat has no row");

user.isGM = true;
const judged = sheetRoot();
hooks["renderRollTableSheet"]?.(sheet(false), judged);
assert.equal(judged.summary.appended.length, 0, "the sheet's editability decides, a Judge's role does not");
hooks["renderRollTableSheet"]?.(sheet(true), judged);
assert.equal(judged.summary.appended.length, 1, "and the Judge's editable sheet has it");

/** What a save sends of the module's marks, once the hook has read it. */
const sent = (/** @type {Marks} */ stored, /** @type {number | null} */ typed) => {
  const changes = { flags: { [own]: { monsterLevel: typed } } };
  hooks["preUpdateRollTable"]?.({ flags: { [own]: stored } }, changes);
  return changes.flags[own];
};
assert.deepEqual(sent({}, null), {}, "a blank level is not stored");
assert.deepEqual(sent({ monsterLevel: 3 }, null), { monsterLevel: new Gone() }, "a cleared level goes, its key too");
assert.deepEqual(sent({}, 2), { monsterLevel: 2 }, "a typed level is stored");

console.log("test-monster-level-row: OK (the row follows the sheet's editability, once per sheet)");
