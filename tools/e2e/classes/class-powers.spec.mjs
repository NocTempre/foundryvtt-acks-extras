// @ts-check
/**
 * An award that rests on one option of a choice: the class sheet's Awards tab
 * sets it, keeps it over a reopen, and a character holding one option is
 * granted that option's awards alone, each at its own level. The class and the
 * abilities are the test's own and are swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toContain: (want: unknown) => Promise<void>, not: { toEqual: (want: unknown) => Promise<void> } }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {() => string} tagOf
 * @property {(sheet: Locator, classUuid: string) => Promise<void>} chooseClass
 * @property {(page: Page, uuid: string, name: string) => Promise<string>} heldItem
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, openSheet, tab, shut, stored, tagOf, chooseClass, heldItem, wholeOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @type {(text: string) => Record<string, unknown>} */
const parseHeld = JSON.parse;
/** @type {(text: string) => {items: {name: string}[]}} */
const parseActor = JSON.parse;

test("an award's option select saves, reads back, and a character is granted only the awards of the option held", { annotation: { type: "replaces", description: "hand check: warlock paths and witch traditions get only their own path's powers; an award's option select saves" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  /** @type {(name: string) => Promise<Doc>} */
  const ability = (name) => ledger.create("Item", { name: `${name} ${tag}`, type: "ability" });
  const [first, second, mine, later, theirs] = [await ability("Path one"), await ability("Path two"), await ability("Own power"), await ability("Later power"), await ability("Other power")];
  /** @type {(doc: Doc) => string} */
  const ref = (doc) => `uuid:${doc.uuid}`;
  /** @type {(doc: Doc, atLevel: number, needs?: string) => object} */
  const award = (doc, atLevel, needs = "") => ({ kind: "fixed", ref: ref(doc), atLevel, needs });
  const cls = await ledger.create("Item", { name: `Path class ${tag}`, type: "acks-extras.class", system: {
    key: `path${tag}`, levels: [1, 2].map((level) => ({ level, hd: `${level}d4` })),
    awards: [award(mine, 1), award(later, 2, ref(first)), award(theirs, 1, ref(second)), { kind: "choice", atLevel: 5, choice: { refs: [ref(first), ref(second)], count: 1 } }],
  } });

  /** @type {(sheet: import("@playwright/test").Locator) => import("@playwright/test").Locator} */
  const needs = (sheet) => sheet.locator('select[name="system.awards.0.needs"]');
  let sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "awards");
  await expect(needs(sheet)).toHaveValue("");
  await needs(sheet).selectOption(ref(first));
  await stored(judge, cls.uuid, "system.awards.0.needs").toBe(ref(first));
  await shut(sheet);
  sheet = await openSheet(judge, cls.uuid);
  await tab(sheet, "awards");
  await expect(needs(sheet)).toHaveValue(ref(first));
  await shut(sheet);

  const actor = await ledger.create("Actor", { name: `Path walker ${tag}`, type: "character", system: { details: { level: 1 } } });
  const held = parseHeld(await wholeOf(judge, first.uuid));
  delete held["_id"];
  await ledger.create("Item", held, { parent: actor.uuid });
  const hero = await openSheet(judge, actor.uuid);
  await chooseClass(hero, cls.uuid);
  await heldItem(judge, actor.uuid, mine.name);
  const names = parseActor(await wholeOf(judge, actor.uuid)).items.map((item) => item.name);
  expect(names, "the other option's power").not.toContain(theirs.name);
  expect(names, "a power of a later level").not.toContain(later.name);
});
