// @ts-check
/**
 * Offline tests of how each spell is known: the book, the deity or the gift its mark names, the books a caster's spells
 * are written in, and the throw of a spell whose formula is out of reach. Every name is invented.
 *
 * Usage: node tools/test-spell-known.mjs
 */
import assert from "node:assert/strict";
import { clone, Coll, partyFoundry, setProperty } from "./foundry-mock.mjs";
import { langText } from "./lang-mock.mjs";

/** @typedef {Record<string, unknown>} Bag */
/** @typedef {{name: string, lvl: number, uuid?: string}} Row */

const ID = "acks-extras";
/** @type {Map<string, Doc>} */
const docs = new Map();
/** @type {Map<string, ((...args: unknown[]) => unknown)[]>} */
const hooks = new Map();
/** Call a hook's listeners. */
function fire(/** @type {string} */ name, /** @type {unknown[]} */ ...args) {
  for (const listener of hooks.get(name) ?? []) listener(...args);
}

/** A document that keeps what is written to it, and fires core's item hooks. */
class Doc {
  /**
   * @param {Bag & {id: string}} data
   * @param {Doc | null} [parent]
   */
  constructor(data, parent = null) {
    this.id = data.id;
    this.name = "";
    this.type = "item";
    this.documentName = "Item";
    /** @type {Bag} */
    this.system = {};
    /** @type {Record<string, Bag>} */
    this.flags = {};
    this.items = new Coll();
    this.isOwner = true;
    Object.assign(this, data);
    this.parent = parent;
    this.uuid = parent ? `${parent.uuid}.Item.${this.id}` : `${this.documentName}.${this.id}`;
    docs.set(this.uuid, this);
  }

  getFlag(/** @type {string} */ scope, /** @type {string} */ key) { return this.flags[scope]?.[key]; }
  setFlag(/** @type {string} */ scope, /** @type {string} */ key, /** @type {unknown} */ value) { return this.update({ [`flags.${scope}.${key}`]: value }); }
  testUserPermission() { return true; }

  update(/** @type {Bag} */ changes) {
    /** @type {Bag} */
    const wide = {};
    for (const [path, value] of Object.entries(changes)) if (path !== "_id") setProperty(wide, path, value);
    const options = {};
    if (this.documentName === "Item") fire("preUpdateItem", this, wide, options, "me");
    for (const [path, value] of Object.entries(changes)) if (path !== "_id") setProperty(/** @type {Bag} */ (/** @type {unknown} */ (this)), path, value);
    if (this.documentName === "Item") fire("updateItem", this, wide, options, "me");
    return Promise.resolve(this);
  }

  async updateEmbeddedDocuments(/** @type {string} */ _type, /** @type {Bag[]} */ rows) {
    for (const row of rows) {
      const held = /** @type {Doc[]} */ (this.items.contents).find((item) => item.id === row["_id"]);
      await held?.update(row);
    }
  }

  add(/** @type {Bag & {id: string}} */ data) {
    const item = new Doc(data, this);
    this.items.set(item.id, item);
    return item;
  }

  drop(/** @type {Doc} */ item) {
    this.items.delete(item.id);
    docs.delete(item.uuid);
    fire("deleteItem", item, {}, "me");
  }
}

const actors = new Coll();
const worldItems = new Coll();
const silent = () => undefined;
const words = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ data = {}) => (langText(key) ?? key).replaceAll(/\{\w+\}/gu, (slot) => String(data[slot.slice(1, -1)]));
const core = partyFoundry({});
Object.assign(globalThis, {
  foundry: { ...core, utils: { .../** @type {Bag} */ (core.utils), getProperty: (/** @type {Bag} */ from, /** @type {string} */ path) => path.split(".").reduce((/** @type {unknown} */ at, key) => /** @type {Bag | undefined} */ (at)?.[key], from) } },
  Hooks: { on: (/** @type {string} */ name, /** @type {(...args: unknown[]) => unknown} */ fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]), once: () => 0, callAll: () => true, call: () => true },
  CONFIG: {}, CONST: { DOCUMENT_OWNERSHIP_LEVELS: {} }, ui: { notifications: { warn: silent, info: silent, error: silent } },
  fromUuidSync: (/** @type {string} */ uuid) => docs.get(uuid) ?? null,
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(docs.get(uuid) ?? null),
  game: {
    user: { id: "me", isGM: true }, users: new Coll(), actors, items: worldItems, packs: new Coll(), modules: new Map(), i18n: { localize: (/** @type {string} */ key) => words(key), format: words, lang: "en" },
    settings: { get: silent, register: silent, registerMenu: silent },
  },
});

const { CLASS_TYPE } = await import("../scripts/classes/constants.mjs");
const { formsKnown, formsRepeated } = await import("../scripts/magic/spell-forms-live.mjs");
const { knownMarks, formulaGone, registerSpellKnown, writeRepertoire, writeStartingBook, unwrittenCount } = await import("../scripts/magic/spell-known-live.mjs");
const { FLAG_STUDY } = await import("../scripts/magic/daily-study.mjs");
const { formMarks, formPath, placesTaken } = await import("../scripts/magic/spell-forms.mjs");
const { knownOf, setFrom } = await import("../scripts/magic/spell-known.mjs");
const { spellFailThrow } = await import("../scripts/magic/cast-fail.mjs");
const { CONDITIONS } = await import("../scripts/lib/conditions.mjs");
const { spellbookSpells } = await import("../scripts/equipment/spellbook.mjs");
registerSpellKnown();

const LISTS = { study: { key: "ink", label: "Ink", repertoire: "studious" }, prayer: { key: "reed", label: "Reed", repertoire: "order" }, blood: { key: "blood", label: "Blood", repertoire: "inherited" }, loose: { key: "plain", label: "Plain", repertoire: "" } };
let made = 0;
/** A caster of the given lists, holding a level 2 spell on each. */
function caster(/** @type {(keyof typeof LISTS)[]} */ ...ways) {
  made++;
  const cls = new Doc({ id: `class${made}`, name: "Marsh Adept", type: CLASS_TYPE, system: { casting: ways.map((way) => LISTS[way]), awards: [{ ref: "gift", list: "ink" }] } });
  const actor = new Doc({ id: `actor${made}`, name: "Ilven", type: "character", documentName: "Actor", flags: { [ID]: { classes: { uuid: cls.uuid } } } });
  actors.set(actor.id, actor);
  return actor;
}
const spell = (/** @type {Doc} */ actor, /** @type {string} */ name, level = 2, list = LISTS.study, flags = {}) => actor.add({ id: name.replaceAll(" ", ""), name, type: "spell", system: { lvl: level, class: list.label }, flags: { [ID]: { spell: { lists: [{ source: list.key, level }] }, ...flags } } });
const book = (/** @type {Doc} */ actor, /** @type {string} */ name, /** @type {Row[]} */ spells = []) => actor.add({ id: name.replaceAll(" ", ""), name, flags: { [ID]: { spellbook: { spells, key: `${actor.id}.${name}` } } } });
/** Core's way of handing an item over: a copy made for the new bearer, then the old one deleted. */
const give = (/** @type {Doc} */ item, /** @type {Doc} */ to) => {
  const copy = to.add({ id: item.id, name: item.name, flags: /** @type {Bag} */ (clone(item.flags)) });
  item.parent?.drop(item);
  return copy;
};
const said = (/** @type {Doc} */ actor, /** @type {Doc} */ item, list = LISTS.study, editing = false) => {
  const mark = knownMarks(actor, { editing })(item, list.key);
  return mark && [mark.tone, mark.word, mark.tail, mark.opens].join("|");
};
const settled = () => new Promise((done) => {
  setTimeout(done, 0);
});

let n = 0;
async function t(/** @type {string} */ name, /** @type {() => unknown} */ fn) {
  await fn();
  n++;
  console.log(`ok - ${name}`);
}

await t("a studied spell names the book it is in, its pages and the way to it", () => {
  const actor = caster("study");
  const held = book(actor, "Fen Folio", [{ name: "pale LANTERN", lvl: 2 }]);
  assert.equal(said(actor, spell(actor, "Pale Lantern")), `|Fen Folio|2 p.|${held.uuid}`);
});

await t("a spell in two books names the first, and the other once that one goes", async () => {
  const actor = caster("study");
  const lamp = spell(actor, "Pale Lantern");
  const first = book(actor, "Fen Folio", [{ name: "Pale Lantern", lvl: 2 }]);
  const second = book(actor, "Reed Folio", [{ name: "Pale Lantern", lvl: 2 }]);
  assert.match(String(said(actor, lamp)), /Fen Folio/u);
  actor.drop(first);
  await settled();
  assert.equal(said(actor, lamp), `|Reed Folio|2 p.|${second.uuid}`);
});

await t("a studied spell with no book recorded says so quietly, and nothing fails for it", () => {
  const actor = caster("study");
  const lamp = spell(actor, "Pale Lantern");
  assert.deepEqual([knownMarks(actor)(lamp, LISTS.study.key)?.quiet, knownMarks(actor)(lamp, LISTS.study.key)?.tone, formulaGone(lamp, LISTS.study)], [true, "", null]);
});

await t("a book given away is left behind, a book destroyed is lost, a page torn out is lost, and each comes back with its book", async () => {
  const actor = caster("study");
  const keeper = caster("study");
  const lamp = spell(actor, "Pale Lantern");
  const folio = book(actor, "Fen Folio", [{ name: "Pale Lantern", lvl: 2 }, { name: "Iron Word", lvl: 1 }]);
  await folio.update({ [`flags.${ID}.spellbook.spells`]: [{ name: "Iron Word", lvl: 1 }] });
  await settled();
  assert.deepEqual([said(actor, lamp), formulaGone(lamp, LISTS.study)], ["warn|Fen Folio|lost|", { name: "Fen Folio", at: "lost" }]);
  await folio.update({ [`flags.${ID}.spellbook.spells`]: [{ name: "Pale Lantern", lvl: 2 }] });
  assert.equal(said(actor, lamp), `|Fen Folio|2 p.|${folio.uuid}`);
  book(caster("study"), "Fen Folio", [{ name: "Pale Lantern", lvl: 2 }]);
  const moved = give(folio, keeper);
  await settled();
  assert.deepEqual([said(actor, lamp), formulaGone(lamp, LISTS.study)?.at], [`warn|Fen Folio|left behind|${moved.uuid}`, "left"]);
  keeper.drop(moved);
  await settled();
  assert.equal(formulaGone(lamp, LISTS.study)?.at, "lost");
});

await t("a list that asks no study lets a spell be cast with its book gone, with no warning", async () => {
  const actor = caster("study");
  const lamp = spell(actor, "Pale Lantern", 2, LISTS.study, { known: { last: { uuid: "Item.gone", name: "Gone Folio" } } });
  assert.equal(formulaGone(lamp, LISTS.study)?.at, "lost");
  await actor.setFlag(ID, FLAG_STUDY, { ink: { waived: true } });
  assert.deepEqual([formulaGone(lamp, LISTS.study), knownMarks(actor)(lamp, LISTS.study.key)?.tone], [null, ""]);
});

await t("a prayed spell wears the deity's mark and goes by the name its faction has now", async () => {
  const actor = caster("prayer");
  const deity = new Doc({ id: "tide", name: "The Tide", documentName: "Actor", type: `${ID}.faction` });
  const lamp = spell(actor, "Pale Lantern", 2, LISTS.prayer);
  assert.deepEqual([knownMarks(actor)(lamp, LISTS.prayer.key)?.icon, said(actor, lamp, LISTS.prayer), formulaGone(lamp, LISTS.prayer)], ["fa-ankh", "|||", null]);
  await actor.setFlag(ID, "prays", { reed: { uuid: deity.uuid, name: "Old name" } });
  assert.match(String(knownMarks(actor)(lamp, LISTS.prayer.key)?.label), /Tide/u);
  assert.equal(knownMarks(actor)(lamp, LISTS.prayer.key)?.opens, deity.uuid);
});

await t("a class's gift names the class, an inherited spell needs no book, and a caster of no stated way shows a mark in edit mode alone", () => {
  const actor = caster("study", "blood", "loose");
  assert.match(String(said(actor, spell(actor, "Marsh Gift", 1, LISTS.study, { grantedFrom: "gift" }))), /^gold\|Marsh Adept\|\|Item\.class/u);
  assert.equal(knownMarks(actor)(spell(actor, "Old Blood", 1, LISTS.blood), LISTS.blood.key)?.icon, "fa-dna");
  const plain = spell(actor, "Plain Word", 1, LISTS.loose);
  assert.deepEqual([said(actor, plain, LISTS.loose), said(actor, plain, LISTS.loose, true)?.split("|", 2)[1]], [null, words("ACKS-MAGIC.known.unset")]);
});

await t("what a hand says stands over what is worked out, and says nothing where the two agree", () => {
  const carried = { uuid: "Item.a", name: "Fen Folio", pages: 2 };
  const base = knownOf({ way: "book", level: 2, carried });
  assert.equal(setFrom({ way: "book", uuid: "Item.a", name: "Fen Folio", pages: 2, at: "hand" }, base), null);
  const pagesOnly = setFrom({ way: "book", uuid: "Item.a", name: "Fen Folio", pages: 5, at: "hand" }, base);
  assert.deepEqual(pagesOnly, { way: "book", uuid: "", name: "", pages: 5, at: "" });
  const shown = knownOf({ way: "book", level: 2, set: pagesOnly, carried: { uuid: "Item.b", name: "Reed Folio", pages: 2 } });
  assert.deepEqual([shown.name, shown.pages, shown.at], ["Reed Folio", 5, "hand"], "a page count of one's own follows the spell to its next book");
  assert.equal(knownOf({ way: "book", level: 2, carried, set: { way: "given", uuid: "Actor.x", name: "Mentor" } }).way, "given");
});

await t("a book set by hand is found again on a copy of its caster, and one that is gone opens nothing", () => {
  const actor = caster("study");
  const folio = book(actor, "Hand Folio");
  const set = { way: "book", uuid: "Actor.original.Item.HandFolio", name: "Hand Folio", pages: 3, at: "" };
  assert.equal(said(actor, spell(actor, "Pale Lantern", 2, LISTS.study, { known: { set } })), `gold|Hand Folio|3 p.|${folio.uuid}`);
  assert.equal(said(actor, spell(actor, "Iron Word", 1, LISTS.study, { known: { set: { ...set, uuid: "Item.none", at: "hand" } } })), "gold|Hand Folio|3 p.|");
});

await t("two forms of one spell under two lists: only the studied one goes with its book", () => {
  const actor = caster("study", "prayer");
  const both = spell(actor, "Pale Lantern", 2, LISTS.study, { known: { last: { uuid: "Item.gone", name: "Gone Folio" } } });
  assert.deepEqual([formulaGone(both, LISTS.study)?.at, formulaGone(both, LISTS.prayer)], ["lost", null]);
});

await t("a new caster's studied spells are written in the book they carry, once, and a lost book's are not", async () => {
  const actor = caster("study", "prayer");
  spell(actor, "Pale Lantern", 2);
  spell(actor, "Iron Word", 1);
  spell(actor, "Reed Song", 1, LISTS.prayer);
  spell(actor, "Lost Word", 1, LISTS.study, { known: { last: { uuid: "Item.gone", name: "Old Folio" } } });
  const folio = book(actor, "Spell Book");
  await writeStartingBook(actor);
  await writeStartingBook(actor);
  assert.deepEqual(spellbookSpells(folio).map((/** @type {Row} */ row) => `${row.name} ${row.lvl}`).toSorted((/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b)), ["Iron Word 1", "Pale Lantern 2"]);
  assert.equal(unwrittenCount(folio), 1);
  await writeRepertoire(actor, folio);
  assert.deepEqual([unwrittenCount(folio), spellbookSpells(folio).length], [0, 3]);
});

await t("a caster with no book to write in keeps their spells as they are", async () => {
  const actor = caster("study");
  spell(actor, "Pale Lantern");
  assert.equal(await writeRepertoire(actor), 0);
});

await t("a spell whose formula is gone makes the forgetful caster's throw, and one at hand makes none", async () => {
  const { die = "", edge = "" } = /** @type {{die?: string, edge?: string}} */ (CONDITIONS["forgetful"]?.castFail ?? {});
  const formula = { name: "Fen Folio", at: "lost" };
  const row = { forgetful: { [die]: 30, [edge]: 7 } };
  const from = { statuses: /** @type {string[]} */ ([]), kind: "arcane", formula, figures: () => Promise.resolve(row) };
  let rolls = 0;
  const thrown = (/** @type {number} */ total, more = {}) => spellFailThrow({ ...from, rollDie: () => {
    rolls++;
    return Promise.resolve({ total });
  }, ...more });
  const low = await thrown(7);
  assert.deepEqual([low?.failed, (await thrown(8))?.failed, low?.record.formula], [true, false, formula]);
  assert.equal((await thrown(7, { figures: () => Promise.resolve({}) }))?.record.blank, true, "with nothing imported the card says so and nothing fails");
  assert.equal(await thrown(7, { formula: null }), null);
  rolls = 0;
  await thrown(7, { statuses: ["forgetful"], values: row });
  assert.equal(rolls, 1, "a caster forgetful already makes one throw, not two");
});

const REVERSE = { spell: { reversible: true, reversedName: "Pale Gloom", lists: Object.values(LISTS).map(({ key }) => ({ source: key, level: 2 })) } };

await t("a caster who studies or is born with magic knows the forms marked, the normal one where none is; one who prays has both", async () => {
  const actor = caster("study", "blood", "prayer");
  const lamp = spell(actor, "Pale Lantern", 2, LISTS.study, REVERSE);
  const forms = () => [LISTS.study, LISTS.blood, LISTS.prayer].map((list) => formsKnown(lamp, list));
  assert.deepEqual(forms(), [["normal"], ["normal"], null]);
  await lamp.update({ [formPath("ink")]: "reversed", [formPath("blood")]: "both", [formPath("reed")]: "reversed" });
  assert.deepEqual(forms(), [["reversed"], ["normal", "reversed"], null]);
  assert.deepEqual([LISTS.study, LISTS.blood, LISTS.prayer].map((list) => knownMarks(actor)(lamp, list.key)?.form), ["Reversed", "Both forms", ""]);
  assert.equal(formsKnown(spell(actor, "Iron Word"), LISTS.study), null, "a spell with no reverse has nothing to tell apart");
});

await t("the reverse held as a spell of its own is a form known, until it is kept in the book alone", async () => {
  const actor = caster("study");
  const lamp = spell(actor, "Pale Lantern", 2, LISTS.study, REVERSE);
  const gloom = spell(actor, "Pale Gloom");
  assert.deepEqual(formsKnown(lamp, LISTS.study), ["normal", "reversed"]);
  const places = () => [lamp, gloom].map((one) => placesTaken(formMarks(one), "ink", formsRepeated(actor)(one)["ink"]));
  assert.deepEqual(places(), [1, 1]);
  await lamp.update({ [formPath("ink")]: "both" });
  assert.deepEqual(places(), [2, 0], "a form held twice counts once");
  await lamp.update({ [formPath("ink")]: "reversed" });
  assert.deepEqual([formsKnown(lamp, LISTS.study), places()], [["reversed"], [1, 0]]);
  await lamp.update({ [formPath("ink")]: "normal" });
  await gloom.update({ [`flags.${ID}.bookOnly`]: true });
  assert.deepEqual(formsKnown(lamp, LISTS.study), ["normal"]);
});

await t("the bed gives castings back once in a day's length, across midnight too, and a Judge may press it again (RR p. 179)", async () => {
  const { restCastings } = await import("../scripts/classes/casting.mjs");
  const actor = caster("study");
  spell(actor, "Pale Lantern");
  const DAY = 86_400;
  const rest = async (/** @type {number} */ at, by = /** @type {"bed" | "night"} */ ("bed"), isGM = false) => {
    Object.assign(game, { time: { worldTime: at }, user: { id: "me", isGM } });
    const { status, again = false } = await restCastings(/** @type {never} */ (actor), { by });
    return again ? "again" : status;
  };
  assert.deepEqual([await rest(DAY - 60), await rest(DAY + 60), await rest(DAY + 60, "bed", true), await rest(2 * DAY + 60)], ["restored", "already", "again", "restored"]);
  assert.equal(await rest(3 * DAY, "night"), "restored", "a night is held to its calendar day");
});

console.log(`\n${n} spell-known tests passed`);
