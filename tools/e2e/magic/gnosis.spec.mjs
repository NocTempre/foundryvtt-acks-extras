// @ts-check
/**
 * Gnostic casting and trinkets: the class powers a level grants, the invocation
 * window's band and what it throws, storing an invocation in an object, using
 * and losing the trinket, Purify, and a carried item's bonus to the throw. The
 * classes, invocations and tables are the imported ones, and every figure
 * asserted is read back from them or is the test's own.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, stored, rig, sidebarTab, viewScene, card, cardsHolding, pickFrom, indexRows, wholeOf, coreLabel, blocked, tagOf, casts, play, rulesTable } from "../fixtures.mjs";

live(import.meta.url);

const { PART, recorded, valuesOf, heldBy, stateOf, throwParts, bulletsOf, dropItem } = casts;
const { put, worked, picture } = play;

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../guide.mjs").Seats["ledger"]} Ledger */
/** @typedef {{id: string, uuid: string, name: string}} Made */
/** @typedef {import("../casts.mjs").Held} Held */

const ID = "flags.acks-extras.cookbook.id";
const EARTHFORGER = "def.class.dwarvenEarthforger";
const FURNACEWIFE = "def.class.dwarvenFurnacewife";
const BONES = "def.spell.invocationOfTheMountainsBones";
const FORGE = "def.spell.invocationOfTheEternalForge";
const FIFTH = "def.spell.invocation5";
const RICH = 1_000_000;
const DASH = "—";

const openBy = /** @type {(control: Locator, button?: "left"|"right") => Promise<Locator>} */ (opens);
const close = /** @type {(win: Locator) => Promise<void>} */ (shut);
const turnTo = /** @type {(win: Locator, id: string) => Promise<void>} */ (tab);
const sidebar = /** @type {(page: Page, id: string) => Promise<Locator>} */ (sidebarTab);
const newestCard = /** @type {(page: Page, text: string) => Promise<Locator>} */ (card);
const entries = /** @type {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} */ (indexRows);
const coreWord = /** @type {(page: Page, key: string) => Promise<string>} */ (coreLabel);
const pick = /** @type {(field: Locator, want: string) => Promise<unknown>} */ (pickFrom);

/** Create through the ledger, keeping the name the data states. */
const make = async (/** @type {Ledger} */ ledger, /** @type {string} */ kind, /** @type {object} */ data, /** @type {object} */ options = {}) =>
  ({ ...(await ledger.create(kind, data, options)), name: /** @type {{name?: string}} */ (data).name ?? "" });

/** The imported entry of this id, or the run is blocked. */
async function imported(/** @type {Page} */ page, /** @type {string} */ type, /** @type {string} */ id) {
  const row = (await entries(page, type, [ID])).find((entry) => entry.at[ID] === id);
  if (!row) blocked(`needs import: ${id}`);
  return /** @type {NonNullable<typeof row>} */ (row);
}

/** @type {(text: string) => object} */
const parseData = JSON.parse;
/** The stored data of an imported or held document. */
const dataOf = async (/** @type {Page} */ page, /** @type {string} */ uuid) => parseData(await wholeOf(page, uuid));

/** Bind a character to a class at a level through its Choose class window. */
async function bind(/** @type {Page} */ page, /** @type {Made} */ hero, /** @type {string} */ classUuid, /** @type {number} */ level, /** @type {string} */ choice = "") {
  const sheet = await openSheet(page, hero.uuid);
  await turnTo(sheet, "class");
  const picker = await openBy(sheet.locator('[data-action="classPick"]:visible'));
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pick(picker.locator('select[name="acks-class"]'), classUuid);
  await picker.locator('input[name="acks-level"]').fill(String(level));
  await picker.locator('input[name="acks-level"]').press("Tab");
  if (choice) await pick(picker.locator(`select[name^="rung-"]:has(option[value="${choice}"])`).first(), choice);
  await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
  await expect(picker).toHaveCount(0);
  await close(sheet);
}

/** A character of an imported gnostic class holding the invocations asked for. */
async function invoker(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string} */ tag, /** @type {{classId?: string, level?: number, spells?: string[], owned?: boolean}} */ { classId = EARTHFORGER, level = 3, spells = [BONES], owned = false } = {}) {
  const cls = await imported(judge, "acks-extras.class", classId);
  const invocations = [];
  for (const id of spells) invocations.push({ id, entry: await imported(judge, "spell", id) });
  const hero = await make(ledger, "Actor", { name: `Invoker ${tag}`, type: "character", system: { hp: { value: 30, max: 30 }, spells: { enabled: true } }, ownership: owned ? { default: 3 } : {} });
  await bind(judge, hero, cls.uuid, level);
  for (const { id, entry } of invocations) {
    if ((await heldBy(judge, hero)).every((item) => item.ref !== id)) await make(ledger, "Item", await dataOf(judge, entry.uuid), { parent: hero.uuid });
  }
  return hero;
}

/** The invocation's whole window, by a right click on its row. */
async function invoke(/** @type {Page} */ page, /** @type {Made} */ hero, /** @type {string} */ spellId) {
  const spell = (await heldBy(page, hero)).find((item) => item.ref === spellId);
  if (!spell) throw new Error(`the invoker holds no ${spellId}`);
  const sheet = await openSheet(page, hero.uuid);
  await turnTo(sheet, "magic");
  const dialog = await openBy(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  const needs = dialog.locator(PART.throwPart).filter({ has: page.getByText(label("ACKS-MAGIC.gnosis.part.target"), { exact: true }) });
  await expect(needs).toHaveCount(1);
  // With the tables in the world, the window shows the figure from its first opening on.
  if (!(await rulesTable(page, "gnosis.performanceGrid"))) blocked("needs import: the By This Axe invocation throw and trinket tables");
  await expect(needs.locator("span").last()).not.toHaveText(DASH);
  return { sheet, dialog, spell };
}

/** The throw's parts as the window lists them, the target and what the die needs left off. */
async function partsOf(/** @type {Locator} */ dialog) {
  const left = new Set([label("ACKS-MAGIC.gnosis.part.target"), label("ACKS-MAGIC.gnosis.part.needs")]);
  const rows = await throwParts(dialog);
  return rows.filter(([name, value]) => !left.has(String(name)) && value !== DASH).map(([name, value]) => `${name} ${value}`);
}

/** Carried item of the invoker's own, worth `cost`. */
const goods = (/** @type {Ledger} */ ledger, /** @type {Made} */ hero, /** @type {string} */ name, /** @type {number} */ cost) =>
  make(ledger, "Item", { name, type: "item", system: { quantity: 1, weight6: 1, cost } }, { parent: hero.uuid });

/** Choose what the invocation is stored in, drop an object and its components, and mark the object. */
async function storeIn(/** @type {Locator} */ dialog, /** @type {string} */ kind, /** @type {Made} */ object, /** @type {Made} */ parts) {
  await dialog.locator('select[name="procedure.store"]').selectOption(kind);
  const zone = dialog.locator('[data-bucket-drop="trinket"]');
  await expect(zone).toBeVisible();
  for (const item of [object, parts]) {
    await dropItem(zone, item.uuid);
    await expect(dialog.locator(`${PART.bucketRow}[data-uuid="${item.uuid}"]`)).toHaveCount(1);
  }
  const fit = dialog.locator(`${PART.bucketRow}[data-uuid="${object.uuid}"] button[data-fit]`);
  for (let press = 0; press < 3 && (await fit.getAttribute("data-fit")) !== "object"; press += 1) {
    const was = String(await fit.getAttribute("data-fit"));
    await fit.click();
    await expect(fit).not.toHaveAttribute("data-fit", was);
  }
  await expect(fit).toHaveAttribute("data-fit", "object");
}

/** Press Cast with the Judge's die held at a face, and wait for the window to go. */
async function cast(/** @type {Page} */ page, /** @type {Locator} */ dialog, /** @type {number} */ die) {
  await rig(page, die);
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
}

/** A lang string's words before the figure it carries. */
const before = (/** @type {string} */ key) => label(key, { cost: "|" }).split("|", 1)[0] ?? "";

/** A power-bearing trinket made by hand: what using, striking and purifying one start from. */
const trinket = (/** @type {Ledger} */ ledger, /** @type {Made} */ hero, /** @type {string} */ name, /** @type {string} */ spell, /** @type {"item"|"charges"} */ spend) =>
  make(ledger, "Item", recorded(
    { name, type: "item", system: { quantity: 1, weight6: 1, ...(spend === "charges" ? { charges: { value: 1, max: 1 } } : {}) } },
    { magicItem: { powers: [{ key: "trinket", spell, invocationLevel: 1, maker: hero.uuid, spend, cost: 1, activation: "round" }] } },
  ), { parent: hero.uuid });

/** Press the trinket's Use on its own sheet. */
async function useTrinket(/** @type {Page} */ page, /** @type {{uuid: string}} */ item) {
  const sheet = await openSheet(page, item.uuid);
  await sheet.getByRole("group", { name: label("ACKS-MAGIC.itemPower.title") }).locator('[data-item-power="use"]').click();
  return sheet;
}

test("each invocation casts at a low and a high level, the card naming the level, and Revert puts all back @corpus", { annotation: { type: "replaces", description: "hand check: invocations at two levels with Undo" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const spells = [BONES, FORGE];
  const hero = await invoker(judge, ledger, tag, { level: 7, spells });
  const foe = await make(ledger, "Actor", { name: `Invocation foe ${tag}`, type: "character", system: { hp: { value: 30, max: 30 } } });
  const scene = await make(ledger, "Scene", { name: `Invocation scene ${tag}`, width: 2000, height: 2000 });
  for (const [i, actor] of [hero, foe].entries()) await make(ledger, "Token", { name: actor.name, actorId: actor.id, x: 300 + 300 * i, y: 300, actorLink: true }, { parent: scene.uuid });
  await viewScene(judge, scene.id);

  const stigmaOf = async () => /** @type {{stigma?: unknown[]} | null} */ (await worked(judge, hero.uuid, "flags.acks-extras.ceremony"))?.stigma?.length ?? 0;

  for (const id of spells) {
    const first = await invoke(judge, hero, id);
    const offered = await valuesOf(first.dialog.locator('select[name="invocationLevel"] option:not([disabled])'));
    await close(first.dialog);
    await close(first.sheet);
    expect(offered.length).toBeGreaterThan(1);
    for (const level of [offered[0], offered.at(-1)]) {
      const { sheet, dialog, spell } = await invoke(judge, hero, id);
      await dialog.locator('select[name="invocationLevel"]').selectOption(String(level));
      const actors = await sidebar(judge, "actors");
      await actors.locator(`[data-entry-id="${foe.id}"]`).dragTo(dialog.getByText(label("ACKS-MAGIC.cast.dialog.drop")));
      const was = await stateOf(judge, [hero, foe]);
      // A die in the middle makes the invocation throw and fails the foe's save, so what the cast does lands.
      await cast(judge, dialog, 0.5);
      const named = label("ACKS-MAGIC.cast.note.invocation", { value: level });
      const posted = await newestCard(judge, spell.name);
      await expect(posted).toContainText(named);
      const undo = posted.locator('[data-action="magicCastUndo"]');
      if (id === BONES) {
        await expect.poll(() => stateOf(judge, [hero, foe])).not.toEqual(was);
        await expect(undo.first()).toBeVisible();
        // The wall's strike harms whoever it is aimed at (BTA p. 129).
        expect((await stateOf(judge, [foe]))[0]?.hp ?? 0).toBeLessThan(30);
      } else {
        // The forge makes an object, which no creature bears: the card says what, with its figure, and nobody is changed.
        await expect(posted).toContainText(new RegExp(String.raw`${RegExp.escape(label("ACKS-LIB.enum.effectType.createObject"))}: \D*\d`, "u"));
        expect(await stateOf(judge, [hero, foe])).toEqual(was);
      }
      for (let left = await undo.count(); left > 0; left -= 1) {
        await undo.first().click();
        await expect(undo).toHaveCount(left - 1);
      }
      await expect.poll(() => stateOf(judge, [hero, foe])).toEqual(was);
      await close(sheet);

      // A failed throw leaves stigma, which Revert takes back.
      const again = await invoke(judge, hero, id);
      await again.dialog.locator('select[name="invocationLevel"]').selectOption(String(level));
      await again.dialog.locator('input[name="procedure.situational"]').fill("-30");
      await again.dialog.locator('input[name="procedure.situational"]').blur();
      const marks = await stigmaOf();
      await cast(judge, again.dialog, 0.5);
      await expect.poll(stigmaOf).toBeGreaterThan(marks);
      const failed = await newestCard(judge, spell.name);
      await expect(failed).toContainText(named);
      await failed.locator('[data-action="magicCastRevert"]').click();
      await expect.poll(stigmaOf).toBe(marks);
      expect(await stateOf(judge, [hero, foe])).toEqual(was);
      await close(again.sheet);
    }
  }
});

test("a class grants its powers at their levels, and one that needs another only with it @corpus", { annotation: { type: "replaces", description: "hand check: powers granted at their levels, one that needs another only with it" } }, async ({ judge, ledger }) => {
  const cls = await imported(judge, "acks-extras.class", EARTHFORGER);
  const awards = /** @type {{system: {awards: {atLevel: number, kind: string, ref: string, needs?: string}[]}}} */ (/** @type {unknown} */ (await dataOf(judge, cls.uuid))).system.awards;
  const fixed = awards.filter((row) => row.kind === "fixed" && row.atLevel > 0 && row.ref);
  const top = Math.max(...fixed.map((row) => row.atLevel));
  const tag = tagOf();
  // What another power needs is left unpicked at the first level and picked at the last.
  const needed = fixed.find((row) => row.needs)?.needs ?? "";
  expect(needed, "an award that needs another").not.toBe("");
  for (const [level, choice] of /** @type {const} */ ([[1, ""], [top, needed]])) {
    const hero = await make(ledger, "Actor", { name: `Granted ${level} ${tag}`, type: "character" });
    await bind(judge, hero, cls.uuid, level, choice);
    const held = async () => (await heldBy(judge, hero)).map((item) => item.ref);
    const open = fixed.filter((row) => !row.needs);
    await expect.poll(async () => {
      const refs = await held();
      return open.filter((row) => row.atLevel <= level && !refs.includes(row.ref)).map((row) => row.ref);
    }).toEqual([]);
    const refs = await held();
    const early = fixed.filter((row) => row.atLevel > level && fixed.every((other) => other.ref !== row.ref || other.atLevel > level));
    expect(early.filter((row) => refs.includes(row.ref)).map((row) => row.ref)).toEqual([]);
    const gated = fixed.filter((row) => row.needs && row.atLevel <= level);
    expect(gated.filter((row) => refs.includes(row.ref) !== refs.includes(String(row.needs))).map((row) => row.ref)).toEqual([]);
    if (choice) expect(refs).toContain(choice);
  }
});

test("the window offers the extemporaneous tick only to a caster with the power, lists the parts its card names, and a talisman's kind adds to its own invocations @corpus", { annotation: { type: "replaces", description: "hand check: Extemporaneous tick, parts list matches card, talisman kind, bullets clear of figures" } }, async ({ judge, ledger }, testInfo) => {
  const tag = tagOf();
  const talismanEntry = await imported(judge, "ability", "def.power.personalTalisman");
  const wife = await invoker(judge, ledger, `${tag}w`, { classId: FURNACEWIFE, spells: [FIFTH] });
  const without = await invoke(judge, wife, FIFTH);
  await expect(without.dialog.locator('input[name="procedure.extemporaneous"]')).toHaveCount(0);
  await close(without.dialog);
  await close(without.sheet);

  const hero = await invoker(judge, ledger, tag, { spells: [BONES, FORGE] });
  const talisman = await make(ledger, "Item", await dataOf(judge, talismanEntry.uuid), { parent: hero.uuid });
  const power = await openSheet(judge, talisman.uuid);
  await turnTo(power, "classification");
  await power.locator('input[name$=".selections"]').first().fill("earth");
  await power.locator('input[name$=".selections"]').first().blur();
  await close(power);

  const other = await invoke(judge, hero, FORGE);
  await expect(other.dialog.locator(PART.throwPart).first()).toBeVisible();
  expect((await partsOf(other.dialog)).filter((part) => part.startsWith(talisman.name))).toHaveLength(0);
  await close(other.dialog);
  await close(other.sheet);

  const { dialog, spell } = await invoke(judge, hero, BONES);
  const tick = dialog.locator('input[name="procedure.extemporaneous"]');
  await expect(tick).toHaveCount(1);
  await tick.check();
  await expect.poll(async () => (await partsOf(dialog)).join("; ")).toContain(label("ACKS-MAGIC.gnosis.part.extemporaneous"));
  const parts = await partsOf(dialog);
  expect(parts.filter((part) => part.startsWith(talisman.name)), "the talisman's part (blank until its figure is imported)").toHaveLength(1);

  // By eye: no bullet sits over a figure.
  expect(new Set(await bulletsOf(dialog.locator(PART.throwPart)))).toEqual(new Set(["none"]));
  await picture(testInfo, "invocation-window", dialog);

  await cast(judge, dialog, 0);
  const posted = await newestCard(judge, spell.name);
  for (const part of parts) await expect(posted).toContainText(part);
});

test("storing an invocation: too little worth, success and its Revert, a failure and a botch @corpus", { annotation: { type: "replaces", description: "hand check: trinket stored, too little worth, failed, botched, reverted" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await invoker(judge, ledger, tag, { owned: true });
  const holds = async () => (await heldBy(judge, hero)).filter((item) => item.name.includes(tag) && item.quantity !== 0).map((item) => item.name).toSorted((a, b) => a.localeCompare(b));

  const poor = await goods(ledger, hero, `Poor object ${tag}`, 0);
  const scraps = await goods(ledger, hero, `Poor parts ${tag}`, 0);
  const theirs = await invoke(player, hero, BONES);
  await storeIn(theirs.dialog, "disposable", poor, scraps);
  await expect(theirs.dialog.locator(PART.blocks).filter({ hasText: before("ACKS-MAGIC.gnosis.trinket.objectShort") })).toBeVisible();
  await expect(theirs.dialog.locator('[data-action="cast"]')).toBeDisabled();
  await close(theirs.dialog);
  const judged = await invoke(judge, hero, BONES);
  await storeIn(judged.dialog, "disposable", poor, scraps);
  await expect(judged.dialog.locator(PART.warns).filter({ hasText: before("ACKS-MAGIC.gnosis.trinket.objectShortWarn") })).toBeVisible();
  await expect(judged.dialog.locator('[data-action="cast"]')).toBeEnabled();
  await close(judged.dialog);
  await close(judged.sheet);

  const outcomes = /** @type {const} */ ([["kept", 0.525, "-30"], ["botched", 0.999, ""], ["made", 0, ""]]);
  for (const [outcome, die, situational] of outcomes) {
    const object = await goods(ledger, hero, `${outcome} object ${tag}`, RICH);
    const parts = await goods(ledger, hero, `${outcome} parts ${tag}`, RICH);
    const was = await holds();
    const { sheet, dialog, spell } = await invoke(judge, hero, BONES);
    await storeIn(dialog, "disposable", object, parts);
    if (situational) {
      await dialog.locator('input[name="procedure.situational"]').fill(situational);
      await dialog.locator('input[name="procedure.situational"]').blur();
    }
    await expect(dialog.locator('[data-action="cast"]')).toBeEnabled();
    await cast(judge, dialog, die);
    const posted = await newestCard(judge, spell.name);
    await expect(posted).toContainText(label("ACKS-MAGIC.gnosis.section.trinket"));
    if (outcome === "kept") await expect.poll(holds).toEqual(was);
    else if (outcome === "botched") await expect.poll(holds).not.toContain(object.name);
    else {
      await expect.poll(async () => (await holds()).filter((name) => name.startsWith(`${object.name} (`))).toHaveLength(1);
      expect(await holds()).not.toContain(object.name);
      expect(await holds()).not.toContain(parts.name);
      await posted.locator('[data-action="magicCastRevert"]').click();
      await expect.poll(holds).toEqual(was);
    }
    await close(sheet);
  }
});

test("a trinket is used at its stored level with no throw and no stigma, is refused to another, and a rechargeable one empties to be refilled @corpus", { annotation: { type: "replaces", description: "hand check: trinket used, refused to another, rechargeable empties and is listed under Store in" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const level = 3;
  const hero = await invoker(judge, ledger, tag, { level });
  const other = await make(ledger, "Actor", { name: `Not the maker ${tag}`, type: "character", ownership: { default: 3 } });
  const made = [];
  for (const kind of ["disposable", "rechargeable"]) {
    const object = await goods(ledger, hero, `${kind} object ${tag}`, RICH);
    const parts = await goods(ledger, hero, `${kind} parts ${tag}`, RICH);
    const { sheet, dialog } = await invoke(judge, hero, BONES);
    await storeIn(dialog, kind, object, parts);
    await cast(judge, dialog, 0);
    await close(sheet);
    await expect.poll(async () => (await heldBy(judge, hero)).some((item) => item.name.startsWith(`${object.name} (`))).toBe(true);
    const item = /** @type {Held} */ ((await heldBy(judge, hero)).find((entry) => entry.name.startsWith(`${object.name} (`)));
    made.push({ ...item, uuid: `${hero.uuid}.Item.${item.id}` });
  }
  const [once, again] = made;
  if (!once || !again) throw new Error("two trinkets were not made");

  const copy = await make(ledger, "Item", await dataOf(judge, once.uuid), { parent: other.uuid });
  const cards = await cardsHolding(judge, once.name);
  await useTrinket(player, copy);
  await expect(player.locator("#notifications li").filter({ hasText: label("ACKS-MAGIC.itemPower.refused.maker", { name: copy.name }) })).toBeVisible();
  expect(await cardsHolding(judge, once.name)).toBe(cards);

  const stigma = async () => JSON.stringify(await worked(judge, hero.uuid, "flags.acks-extras.ceremony"));
  const was = await stigma();
  await close(await useTrinket(judge, once));
  const posted = await newestCard(judge, once.name);
  await expect(posted).toContainText(label("ACKS-MAGIC.cast.note.level", { value: level }));
  await expect(posted).toContainText(label("ACKS-MAGIC.cast.note.invocation", { value: String(once.level) }));
  await expect(posted).not.toContainText(label("ACKS-MAGIC.gnosis.section.throw"));
  await expect.poll(async () => (await heldBy(judge, hero)).find((item) => item.id === once.id)?.quantity ?? 0).toBe(0);
  expect(await stigma()).toBe(was);

  await close(await useTrinket(judge, again));
  await stored(judge, again.uuid, "system.charges.value").toBe(0);
  const { dialog } = await invoke(judge, hero, BONES);
  await expect(dialog.locator(`select[name="procedure.store"] option[value="refill:${again.id}"]`)).toHaveText(label("ACKS-MAGIC.gnosis.band.store.refill", { name: again.name }));
});

test("a declared trinket use is lost with the trinket when its user is struck", { annotation: { type: "replaces", description: "hand check: declared trinket destroyed on a hit, once, with a card, on a player seat too" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const spell = await make(ledger, "Item", recorded({ name: `Struck spell ${tag}`, type: "spell", system: { lvl: 1 } }, { spell: { duration: { shape: "fixed", value: 7, unit: "minutes" }, save: { category: "none" }, effects: [{ key: "r1", type: "conditionGrant", appliesTo: "self", conditions: ["hidden"], lasts: "duration", saveEffect: "none" }] } }));
  const users = [];
  for (const [i, page] of [judge, player].entries()) {
    const hero = await make(ledger, "Actor", { name: `Struck user ${i} ${tag}`, type: "character", system: { hp: { value: 30, max: 30 } }, ownership: { default: 3 } });
    users.push({ page, hero, item: await trinket(ledger, hero, `Struck trinket ${i} ${tag}`, spell.uuid, "item") });
  }
  const scene = await make(ledger, "Scene", { name: `Struck scene ${tag}`, width: 2000, height: 2000 });
  const combat = await make(ledger, "Combat", { scene: scene.id, active: true });
  // The system throws surprise for both sides, so each has somebody on it. The foe is up first, so each use still waits on its user's turn when they are struck.
  const foe = await make(ledger, "Actor", { name: `Struck foe ${tag}`, type: "monster", system: { hp: { value: 30, max: 30 }, initiative: { mod: 20 } } });
  /** @type {string[]} */
  const rows = [];
  for (const [i, actor] of [...users.map(({ hero }) => hero), foe].entries()) {
    const token = await make(ledger, "Token", { name: actor.name, actorId: actor.id, x: 300 + 300 * i, y: 300, actorLink: true, disposition: actor === foe ? play.HOSTILE : play.FRIENDLY }, { parent: scene.uuid });
    rows.push((await make(ledger, "Combatant", { tokenId: token.id, sceneId: scene.id, actorId: actor.id }, { parent: combat.uuid })).uuid);
  }
  await viewScene(judge, scene.id);
  const tracker = await sidebar(judge, "combat");
  const press = async (/** @type {string} */ key) => tracker.getByRole("button", { name: await coreWord(judge, key), exact: true }).click();
  await press("COMBAT.Begin");
  // The Judge answers how the sides meet, with nobody surprised.
  for (const side of ["friendlyGlobalMod", "hostileGlobalMod"]) await judge.locator(`input[name="${side}"]`).fill("20");
  await judge.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
  // The system asks whether everybody has declared: the uses are announced then, before initiative (BTA p. 125).
  const declared = judge.locator('button[data-action="yes"]');
  await expect(declared).toBeVisible();
  for (const [i, { page, item }] of users.entries()) {
    await close(await useTrinket(page, item));
    await stored(judge, rows[i] ?? "", "flags.acks.prepareSpell").toBe(true);
  }
  await declared.click();
  await stored(judge, combat.uuid, "round").toBe(1);
  await expect.poll(() => worked(judge, combat.uuid, "combatant.actorId")).toBe(foe.id);

  const struck = label("ACKS-MAGIC.gnosis.trinket.struck", { name: "|" }).split("|", 2)[1]?.split("(", 1)[0]?.trim() ?? "";
  for (const { hero, item } of users) {
    expect((await heldBy(judge, hero)).filter((held) => held.id === item.id)).toHaveLength(1);
    await put(judge, hero.uuid, { "system.hp.value": 29 });
    await expect.poll(async () => (await heldBy(judge, hero)).filter((held) => held.id === item.id)).toHaveLength(0);
    await expect.poll(() => cardsHolding(judge, `${hero.name} ${struck}`)).toBe(1);
  }
  await sidebar(judge, "combat");
  await press("COMBAT.End");
  await judge.locator('button[data-action="yes"]').click();
  await expect(judge.getByRole("dialog")).toHaveCount(0);
});

test("Purify destroys a disposable trinket and empties a rechargeable one, and its Undo restores both @corpus", { annotation: { type: "replaces", description: "hand check: Purify destroys disposable and empties rechargeable, Undo restores" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await invoker(judge, ledger, tag);
  const once = await trinket(ledger, hero, `Purified once ${tag}`, BONES, "item");
  const again = await trinket(ledger, hero, `Purified again ${tag}`, BONES, "charges");
  const sheet = await openSheet(judge, hero.uuid);
  await turnTo(sheet, "casting");
  await expect(sheet.locator("[data-ceremony-purify]")).toHaveCount(1);
  await expect(sheet.locator("[data-ceremony-step]").first()).toBeHidden();
  await turnTo(sheet, "magic");
  await sheet.locator('[data-ceremony-step="stigma"][data-by="1"]').click();
  await sheet.locator("[data-ceremony-purify]").click();
  const posted = await newestCard(judge, label("ACKS-MAGIC.gnosis.purify.title"));
  await expect.poll(async () => (await heldBy(judge, hero)).some((item) => item.id === once.id)).toBe(false);
  await stored(judge, again.uuid, "system.charges.value").toBe(0);
  await posted.locator('[data-action="magicPurifyUndo"]').click();
  await expect.poll(async () => (await heldBy(judge, hero)).some((item) => item.id === once.id)).toBe(true);
  await stored(judge, again.uuid, "system.charges.value").toBe(1);
});

test("a carried item's bonus to the invocation throw counts, only the best of two, and asks for no implement set @corpus", { annotation: { type: "replaces", description: "hand check: best of two items; with one, no implement set is asked for" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await invoker(judge, ledger, tag);
  const bearing = (/** @type {string} */ name, /** @type {number} */ value) =>
    make(ledger, "Item", recorded({ name, type: "item", system: { quantity: 1 } }, { itemRun: { rows: [{ type: "spellcastingMod", target: "ceremony", value, elements: ["earth"] }] } }), { parent: hero.uuid });
  const best = await bearing(`Better charm ${tag}`, 2);

  const first = await invoke(judge, hero, BONES);
  await expect.poll(() => partsOf(first.dialog)).toContain(`${best.name} +2`);
  await expect(first.dialog.locator(PART.blocks)).toHaveCount(0);
  await expect(first.dialog.locator('[data-bucket="implements"] [data-bucket-drop]')).toHaveCount(0);
  await close(first.dialog);
  await close(first.sheet);

  const lesser = await bearing(`Lesser charm ${tag}`, 1);
  const { dialog } = await invoke(judge, hero, BONES);
  await expect.poll(() => partsOf(dialog)).toContain(`${best.name} +2`);
  expect((await partsOf(dialog)).filter((part) => part.startsWith(lesser.name))).toHaveLength(0);
});
