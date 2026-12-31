// @ts-check
/**
 * A class of two spell lists, stored as an import stores one, and the same class built in the class window by hand: every
 * stored value is the same, and a character of each shows the same tabs, colors, spells, levels and slots, casts from
 * each list alike, and rests alike. The class, its abilities, its spells and its table are the test's own.
 */
import { test, expect, live, chooseClass, classes, label, openSheet, removeDoc, shut, stored, tab, tagOf } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (type: string, data: object, opts?: object) => Promise<Doc>, track: (uuid: string, kind: string) => unknown }} Ledger */

const USED = "flags.acks-extras.classes.pools";
/** @type {(doc: Doc) => string} */
const ref = (doc) => `uuid:${doc.uuid}`;

/** @type {(ledger: Ledger, tag: string) => Promise<{ data: { name: string }, spells: Doc[], people: string }>} The class as an import would store it, with one of everything its window holds. */
async function classData(ledger, tag) {
  const ability = (/** @type {string} */ name) => ledger.create("Item", { name: `${name} ${tag}`, type: "ability" });
  const spell = (/** @type {string} */ name, /** @type {string} */ on) => ledger.create("Item", { name: `${name} ${tag}`, type: "spell", system: { lvl: 1, class: on } });
  const [reed, tide, oath, trait] = [await ability("Reed Sense"), await ability("Tide Step"), await ability("Oath Word"), await ability("Long Ears")];
  const spells = [await spell("Pale Lantern", "arcane"), await spell("Moon Thorn", "arcane"), await spell("Kind Rain", "divine")];
  const [pale, moon, kind] = /** @type {[Doc, Doc, Doc]} */ (spells);
  const table = await ledger.create("RollTable", { name: `Beginnings ${tag}`, formula: "1d6" });
  const people = `reed${tag.toLowerCase()}`;
  const race = await ledger.create("Item", { name: `Reed folk ${tag}`, type: "acks-extras.race", system: { key: people, values: [{ value: 1 }] } });
  const slots = [{ atLevel: 1, s1: 1 }, { atLevel: 2, s1: 2, s2: 1 }];
  const name = `Tidal Scholar ${tag}`;
  const data = {
    name, type: "acks-extras.class", img: "icons/svg/book.svg",
    effects: [{ name: label("ACKS-CLASSES.training.classEffect", { class: name }), img: "icons/skills/melee/weapons-crossed-swords-black.webp", transfer: false, disabled: false, changes: [["weaponProf", "club,staff"], ["armourProficiency", "unarmored"], ["styleProficient", "twohanded"]].map(([key, value]) => ({ key: `flags.acks-extras.${key}`, type: "add", value, priority: 20 })) }],
    system: {
      key: `tidal${tag.toLowerCase()}`, source: { book: "own", cite: "p. 1" }, sortOrder: 7, factored: true, maximumLevel: 2, hitDie: "1d4", templatesAssumeIntBonus: 1, templateTable: table.uuid,
      description: "<h2>Tidal scholars</h2><p>They read the <strong>water</strong>.</p>", codeOfBehavior: "<p>Bow to the tide.</p>",
      requirements: [{ attr: "int", min: 9 }, { attr: "wis", min: 9 }], keyAttributes: ["int", "wis"],
      stronghold: { name: "Tide house", minimum: 100, followers: "Ferrymen" },
      levels: [{ level: 1, xp: 0, title: "Wader", hd: "1d4" }, { level: 2, xp: null, title: "Diver", hd: "2d4" }],
      saves: [{ minLevel: 1, maxLevel: 2, paralysis: 12, death: 12, blast: 14, implements: 10, spells: null }], attack: [{ minLevel: 1, maxLevel: null, throw: 10 }],
      ladders: [{ key: "current", label: "Current", values: [{ atLevel: 1, value: null, text: "+1d" }, { atLevel: 2, value: 3, text: "" }] }],
      casting: [
        { key: "arcane", label: "Water lore", kind: "vancian", repertoire: "arcaneInt", spellList: [pale, moon].map(ref), spellLevels: [{ ref: ref(moon), level: 2 }], slots },
        { key: "divine", label: "Tide prayers", kind: "vancian", repertoire: "order", look: "fae", spellList: [ref(kind)], slots },
      ],
      inventory: { classProfs: [ref(reed), ref(oath)], powers: [ref(tide)], skills: [{ ref: ref(reed), ladderKey: "current" }] }, unresolvedProfs: ["Lost Craft"],
      racialTraits: [{ name: trait.name, ref: ref(trait), html: "" }, { name: "Webbed Hands", ref: "", html: "" }],
      awards: [
        { kind: "fixed", ref: ref(tide), name: tide.name, atLevel: 1, note: "At dawn." }, { kind: "choice", atLevel: 1, choice: { from: "custom", refs: [reed, oath].map(ref), count: 1, label: "A first craft" } },
        { kind: "fixed", ref: "", name: "Unread Rite", atLevel: 2 }, { kind: "fixed", ref: ref(moon), name: moon.name, atLevel: 2, list: "arcane", spellLevel: 2 },
      ],
      paths: [{ key: "shore", label: "Shore", options: [{ key: "north", label: "North shore", note: "Cold.", training: { weapons: ["club"], armour: "", styles: [] } }] }],
      languages: { granted: [], count: 1 }, race: ref(race),
      builder: {
        enabled: true, hdValue: 1, fighting: { value: 1, sub: "a" }, thievery: { value: 1, skills: [ref(reed)], unlocks: [{ ref: ref(reed), atLevel: 3 }] },
        magic: [{ type: "arcane", value: 2 }, { type: "divine", label: "Tide", value: 1, delayed: true }], race: { value: 1 },
        powers: [{ ref: ref(tide), name: tide.name, cost: 1, atLevel: 2, note: "Late." }], xpAdjustment: 50, notes: "Built of water.\nPriced by the tide.",
      },
    },
  };
  return { data, spells, people };
}

/** @type {(judge: Page, ledger: Ledger, classUuid: string, name: string, spells: Doc[]) => Promise<object>} What a character of the class shows and spends: fresh, after a cast from each list, and rested. */
async function playedWith(judge, ledger, classUuid, name, spells) {
  const hero = await ledger.create("Actor", { name, type: "character", system: { details: { level: 1 }, spells: { enabled: true } } });
  const sheet = await openSheet(judge, hero.uuid);
  await chooseClass(sheet, classUuid);
  await tab(sheet, "magic");
  await sheet.locator('[data-action="editMode"]').click();
  for (const [i, spell] of spells.entries()) {
    const list = i < 2 ? "arcane" : "divine";
    await tab(sheet, i < 2 ? "magic" : "magic2");
    await classes.dropOnList(sheet, list, spell.uuid);
    await expect(classes.rowOn(sheet, list, spell.name)).toBeVisible();
  }
  await sheet.locator('[data-action="editMode"]').click();
  const fresh = await classes.casterFace(sheet);
  for (const [id, list, spell] of /** @type {[string, string, Doc | undefined][]} */ ([["magic", "arcane", spells[0]], ["magic2", "divine", spells[2]]])) {
    await tab(sheet, id);
    await classes.rowOn(sheet, list, spell?.name ?? "").locator('[data-action="spellCast"]').click();
    await stored(judge, hero.uuid, `${USED}.${list}.s1`).toBe(1);
  }
  await expect(classes.cellOf(sheet, "slot-divine-1")).toContainText("0");
  const spent = await classes.casterFace(sheet);
  await tab(sheet, "casting");
  await sheet.locator('[data-action="rest"]').click({ button: "right" });
  await expect(classes.cellOf(sheet, "slot-divine-1")).toContainText("1");
  const rested = await classes.casterFace(sheet);
  await shut(sheet);
  return { fresh, spent, rested };
}

test("a class of two spell lists built by hand holds what the imported one holds, and plays the same", { annotation: { type: "replaces", description: "hand clone of a class of two spell lists" } }, async ({ judge, ledger }) => {
  test.setTimeout(900_000);
  const tag = tagOf();
  const { data, spells, people } = await classData(ledger, tag);
  const original = await ledger.create("Item", data);
  await classes.lendTongues(judge, original.uuid, people);
  const want = await classes.sourceOf(judge, original.uuid);
  const first = await playedWith(judge, ledger, original.uuid, `First scholar ${tag}`, spells);
  // The clone bears the same name, so the first one goes before the second is made.
  await removeDoc(judge, original.uuid);

  const uuid = await classes.buildClass(judge, data.name, want, (made) => {
    ledger.track(made, "Item");
  });
  expect(classes.unlike(want, await classes.sourceOf(judge, uuid))).toEqual([]);
  expect(await playedWith(judge, ledger, uuid, `Second scholar ${tag}`, spells)).toEqual(first);
});
