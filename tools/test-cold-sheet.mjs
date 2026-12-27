// @ts-check
/**
 * The first press and the first look at a character's sheet, before anything
 * has loaded what they read: the surprise roll waits for its die and rolls it,
 * a cleave offered on a card drawn before a unit's figures are in hand is counted
 * again once they are, and the sheet waits for every tab that is built asynchronously. A tab handed
 * to its template as a promise draws an empty page, and a page drawn without
 * its fields is saved without them.
 *
 * Stand-in tables and actors; the die is invented. The sheet is read as source,
 * since its frame needs Foundry; the drawn Notes tab is the live walk's.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { debounce } from "./debounce-mock.mjs";
import { fileWords } from "./lang-mock.mjs";
import { holding, passed, test, testAsync } from "./suite.mjs";
import { stage } from "./foundry-mock.mjs";

/** @type {string[]} */ const said = [];
/** @type {string[]} */ const rolled = [];
stage({
  game: { i18n: fileWords, settings: { get: () => ({}) }, user: { id: "gm", isGM: true }, users: [] },
  ui: { notifications: { info: (/** @type {string} */ m) => said.push(m), warn: (/** @type {string} */ m) => said.push(m) } },
  foundry: { utils: { debounce } },
});
Object.assign(globalThis, { CONFIG: { Combat: {} } });
globalThis.ChatMessage = /** @type {never} */ ({ getSpeaker: () => ({}) });
globalThis.Roll = /** @type {never} */ (class {
  static replaceFormulaData(/** @type {string} */ formula) { return formula; }
  static validate() { return true; }
  constructor(/** @type {string} */ formula) { this.formula = formula; }
  evaluate() {
    this.total = 3;
    return Promise.resolve(this);
  }

  toMessage() {
    rolled.push(this.formula);
    return Promise.resolve();
  }
});

const { registerTable, setTableSource } = await import("../scripts/lib/tables.mjs");
const { pressSurprise } = await import("../scripts/lib/sheet-throws.mjs");
const held = { id: "a", name: "A", system: { surprise: { avoidsurprise: 1 } }, getFlag: () => undefined, statuses: new Set(), items: [] };
const actor = /** @type {never} */ (held);

await testAsync("the first surprise roll of a session waits for its die and rolls it", async () => {
  let decoded = false;
  setTableSource({
    present: (docId) => docId === "fightTables",
    decoded: () => decoded,
    ensure: () => {
      registerTable({ id: "fightTables", tables: { surpriseRoll: { die: "1d8" } } });
      decoded = true;
      return Promise.resolve();
    },
  });
  assert.equal(await pressSurprise(actor, "avoid", {}), true);
  assert.equal(rolled.length, 1);
  assert.match(rolled[0] ?? "", /1d8/u);
  assert.deepEqual(said, [], "nothing asks for an import");
});

/** @typedef {{nodeType: 1, dataset: object, classList: {add: () => null}, textContent: string, kids: Piece[], parent: Piece | null, append: (...kids: Piece[]) => void, replaceWith: (other: Piece) => void, setAttribute: () => null, addEventListener: () => null, querySelector: (sought: string) => Piece | null, querySelectorAll: () => Piece[]}} Piece */
/** @type {() => Piece} A stand-in element: its children, its words and what a card asks of it. */
const piece = () => {
  /** @type {Piece} */
  const own = {
    nodeType: 1, dataset: {}, classList: { add: () => null }, textContent: "", kids: [], parent: null,
    append: (...kids) => {
      for (const kid of kids) kid.parent = own;
      own.kids.push(...kids);
    },
    replaceWith: (other) => {
      own.parent?.kids.splice(own.parent.kids.indexOf(own), 1, other);
    },
    setAttribute: () => null,
    addEventListener: () => null,
    querySelector: (sought) => (sought === ".message-content" ? own : null),
    querySelectorAll: () => [],
  };
  return own;
};
/** @type {(of: Piece) => string} The words of an element and of all it holds. */
const wordsOf = ({ textContent, kids }) => [textContent, ...kids.map(wordsOf)].join(" ");

await testAsync("a cleave offered before a unit's figures are in hand is counted again once they are", async () => {
  /** @type {Map<string, (...args: unknown[]) => unknown>} */
  const hooks = new Map();
  const foe = { state: "applied", before: 3, after: 0 };
  const fighter = { ...held, documentName: "Actor", isOwner: true, system: { fight: { cleaves: 5 } }, items: new Map() };
  const flags = { "acks-extras": { cleave: { attacker: "Actor.a", itemId: null, targetName: "Foe", fields: { attackType: "melee" }, charge: { kind: "none" }, n: 0 }, attackApply: { result: foe } } };
  const { promise: table, resolve: open } = Promise.withResolvers();
  let decoded = false;
  setTableSource({
    present: (docId) => docId === "fightTables",
    decoded: () => decoded,
    ensure: async () => {
      await table;
      registerTable({ id: "fightTables", tables: { unitCleaves: { fewer: 3, least: 1 } } });
      decoded = true;
    },
  });
  await holding(globalThis, {
    document: { createElement: piece },
    fromUuidSync: () => fighter,
    Hooks: { on: (/** @type {string} */ name, /** @type {() => unknown} */ run) => hooks.set(name, run), once: (/** @type {string} */ _name, /** @type {() => unknown} */ run) => run() },
    game: { ...game, settings: { get: (/** @type {string} */ _scope, /** @type {string} */ key) => key === "unitCleaves" }, messages: { contents: [] } },
  }, async () => {
    const { installCleave } = await import("../scripts/equipment/cleave.mjs");
    installCleave();
    const card = piece();
    hooks.get("renderChatMessageHTML")?.({ id: "m", flags }, card);
    assert.match(wordsOf(card), /5 of 5/u, "the figures are not in hand yet");
    open(null);
    await pause(5);
    assert.match(wordsOf(card), /2 of 2/u);
    assert.equal(card.kids.length, 1, "one offer stands");
  });
});

test("the character sheet waits for every tab built asynchronously", () => {
  const sheet = fs.readFileSync("scripts/character-sheet/sheet.mjs", "utf8");
  const tabs = fs.readdirSync("scripts/character-sheet/tabs").map((f) => fs.readFileSync(`scripts/character-sheet/tabs/${f}`, "utf8"));
  const built = tabs.flatMap((source) => [...source.matchAll(/^export async function (?<name>\w+)/gmu)].map((m) => m.groups?.["name"] ?? ""));
  assert.ok(built.includes("buildNotesTab"));
  for (const name of built) {
    for (const call of sheet.matchAll(new RegExp(`(?<before>\\w*) ?\\b${name}\\(`, "gu"))) {
      assert.ok(["await", "return"].includes(call.groups?.["before"] ?? ""), `${name} is called without waiting for it: "${call[0]}"`);
    }
  }
});

console.log(`\n${passed} passed`);
