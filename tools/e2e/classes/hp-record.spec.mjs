/**
 * The level-up wizard's hit point roll, on the Player seat that owns the
 * character. The roll is made once for the level being gained and kept on the
 * character: a closed and reopened wizard, a real page reload of the seat and a
 * temporary effect on Constitution all show it again and roll nothing, and
 * Apply writes it into the per-level record the Stats tab reads and clears the
 * kept roll. A class that prints no hit dice rolls no dice and says so.
 *
 * The dice are rigged to one end for the wizard's first roll and to the other
 * end before every later open, so a roll made again could not be mistaken for
 * the kept one. Classes and characters are the test's, with invented level
 * rows; a class is bound by the picker's Apply, and every document is swept at
 * the test's end.
 */
import { test, expect, live, label, opens, openSheet, systemSheet, tab, shut, sidebarTab, stored, playerIds, tagOf, rig, rejoin, card, OWNER, tipWords, pickFrom, editing, blocked, rulesTable, play } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ id: string, uuid: string, name: string }} Doc a document as the ledger answers it */
/** @typedef {{ create: (kind: string, data: object, options?: { parent?: string }) => Promise<Doc>, track: (uuid: string, kind: string) => void }} Ledger */
const replaces = { annotation: { type: "replaces", description: "classes-hp-record" } };
const CLASS = "acks-extras.class";
const FLAG = "flags.acks-extras.classes";
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const WIZARD = (key, data) => label(`ACKS-CLASSES.levelup.${key}`, data);
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const AUDIT = (key, data) => label(`ACKS-CLASSES.hpAudit.${key}`, data);
/** @type {(text: string) => string} What a template says before its first filled part, so a line is found whatever figures it holds. */
const lead = (text) => text.split("\u{1}", 1)[0].trim();

/** Invented progression rows: a figure of experience a level and the dice given, none of them a book's. */
const levels = (dice) => dice.map((hd, i) => ({ level: i + 1, xp: i * 1000, title: "", hd }));
const field = (win, name) => win.locator(`[name="${name}"]`);

/** A class of the test's own, in the Items directory's world. */
const classOf = (tag, dice, extra = {}) => ({ name: `Hp record class ${tag}`, type: CLASS, system: { key: `hprec${tag}`, levels: levels(dice), ...extra } });

/**
 * A character's Class tab, opened from the Actors directory by name.
 * @param {import("@playwright/test").Page} page
 * @param {Doc} actor
 */
async function classTab(page, actor) {
  const directory = await sidebarTab(page, "actors");
  const search = directory.getByRole("searchbox");
  await search.fill(actor.name);
  const entry = directory.locator(`[data-entry-id="${actor.id}"]`);
  await expect(entry).toBeVisible();
  const sheet = await opens(entry.locator('[data-action="activateEntry"]'));
  await search.fill("");
  await tab(sheet, "class");
  return sheet;
}

/**
 * Bind `actor` to `cls` at `level` through the class picker, then type the experience that earns the next level,
 * whose notice comes at once and is read before the sheet is shut: it lies over the title bar and is soon gone.
 * @param {import("@playwright/test").Page} judge
 * @param {Doc} actor
 * @param {Doc} cls
 * @param {number} level
 */
async function standAt(judge, actor, cls, level) {
  const sheet = await classTab(judge, actor);
  const picker = await opens(sheet.locator('[data-action="classPick"]:visible'));
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pickFrom(picker.locator('select[name="acks-class"]'), cls.uuid);
  await field(picker, "acks-level").fill(String(level));
  await field(picker, "acks-level").press("Tab");
  await expect(field(picker, "acks-level")).toHaveValue(String(level));
  await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
  await expect(picker).toHaveCount(0);
  await stored(judge, actor.uuid, `${FLAG}.uuid`).toBe(cls.uuid);
  await stored(judge, actor.uuid, "system.details.level").toBe(level);
  await field(sheet, "system.details.xp.value").fill(String(level * 1000));
  await field(sheet, "system.details.xp.value").press("Tab");
  await expect(play.told(judge, WIZARD("ready", { name: actor.name, level: level + 1 }))).toBeVisible();
  await stored(judge, actor.uuid, "system.details.xp.value").toBe(level * 1000);
  await shut(sheet);
}

/** @type {(wizard: import("@playwright/test").Locator) => Promise<string>} The wizard the Class tab's Level up opens, and the line it states the hit points on. */
const hpLine = (wizard) => wizard.locator("p").filter({ hasText: WIZARD("hp") }).innerText();

/**
 * Two seats' worth of setup: a class of `dice`, and a character the Player owns, bound at `level` with the experience for the next.
 * @param {import("@playwright/test").Page} judge
 * @param {Ledger} ledger
 * @param {string} tag
 * @param {string[]} dice
 * @param {number} level
 * @param {object} [extra]
 */
async function character(judge, ledger, tag, dice, level, extra) {
  const ids = await playerIds(judge);
  const cls = await ledger.create("Item", classOf(tag, dice, extra));
  const actor = await ledger.create("Actor", { name: `Hp record ${tag}`, type: "character", system: { details: { level: 1 }, scores: { con: { value: 10 } } }, ownership: { default: 0, [ids.player]: OWNER } });
  await standAt(judge, actor, cls, level);
  return { cls, actor };
}

test("the level-up wizard's roll is made once, survives a closed wizard, a page reload and a Constitution effect, and Apply records it and clears it", replaces, async ({ judge, player, ledger }) => {
  test.setTimeout(600_000);
  const tag = tagOf();
  const { cls, actor } = await character(judge, ledger, tag, ["1d6", "2d6", "3d6", "4d6"], 3, { hitDie: "1d6" });
  const kept = { level: 4, mode: "full", hd: "4d6", faces: [6, 6, 6, 6] };
  /** @type {(sheet: import("@playwright/test").Locator) => import("@playwright/test").Locator} */
  const levelUp = (sheet) => sheet.locator('[data-action="levelUp"]');

  // The first open rolls, every die at its top face, and keeps the roll on the character.
  await rig(player, 0.025);
  let sheet = await classTab(player, actor);
  let wizard = await opens(levelUp(sheet));
  const first = await hpLine(wizard);
  expect(first).toContain("4d6: 24");
  await stored(judge, actor.uuid, `${FLAG}.levelUpRoll`).toMatchObject(kept);

  // Closed and opened again with every die at its bottom face: a roll made again would read 4, and this reads what was kept.
  await shut(wizard);
  await rig(player, 0.975);
  wizard = await opens(levelUp(sheet));
  expect(await hpLine(wizard)).toBe(first);
  await shut(wizard);
  await shut(sheet);

  // A real page reload of the Player's seat: the page's memory is gone, the roll is on the character.
  await rejoin(player);
  await rig(player, 0.975);
  sheet = await classTab(player, actor);
  wizard = await opens(levelUp(sheet));
  expect(await hpLine(wizard)).toBe(first);
  await stored(judge, actor.uuid, `${FLAG}.levelUpRoll`).toMatchObject(kept);
  await shut(wizard);

  // An effect raising Constitution moves the modifier the wizard shows and leaves the dice rolled.
  await ledger.create("ActiveEffect", { name: `Hearty ${tag}`, changes: [{ key: "system.scores.con.value", type: "add", value: "8" }] }, { parent: actor.uuid });
  const lines = [];
  await expect.poll(async () => {
    const open = await opens(levelUp(sheet));
    lines.push(await hpLine(open));
    await shut(open);
    return lines.at(-1);
  }, { timeout: 30_000 }).not.toBe(first);
  expect(lines.at(-1)).toContain("4d6: 24");
  await stored(judge, actor.uuid, `${FLAG}.levelUpRoll`).toMatchObject(kept);

  // Apply writes the kept roll's level into the record, the sheet's Stats tab reads it, and the kept roll is cleared.
  wizard = await opens(levelUp(sheet));
  const applied = Number(/(\d+)\s*→\s*(\d+)/u.exec(await hpLine(wizard))[2]);
  await wizard.getByRole("button", { name: WIZARD("apply"), exact: true }).click();
  await expect(wizard).toHaveCount(0);
  await stored(judge, actor.uuid, `${FLAG}.hpRolls`).toEqual(expect.arrayContaining([expect.objectContaining({ level: 4, faces: kept.faces, max: applied })]));
  await stored(judge, actor.uuid, "system.hp.max").toBe(applied);
  await stored(judge, actor.uuid, `${FLAG}.levelUpRoll`).toBe(null);
  const posted = await card(player, lead(WIZARD("chat", { name: actor.name, class: cls.name, level: 4, hp: "\u{1}" })));
  await expect(posted).toBeVisible();
  await ledger.track(`ChatMessage.${await posted.getAttribute("data-message-id")}`, "ChatMessage");

  await tab(sheet, "stats");
  await editing(sheet);
  const max = field(sheet, "system.hp.max");
  await expect(max).toHaveValue(String(applied));
  const tip = await max.getAttribute("data-tooltip-text");
  expect(tip).toContain(tipWords(AUDIT("head", { max: applied })));
  expect(tip).toContain(lead(AUDIT("stepRoll", { level: 4, formula: "4d6", faces: "6, 6, 6, 6", parts: "\u{1}", total: "\u{1}", max: "\u{1}" })));
  await expect(sheet.getByText(AUDIT("short", { level: 4, faces: "6, 6, 6, 6", max: applied }))).toBeVisible();
});

test("the Level up of a character no player owns levels it up on a click", replaces, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", classOf(tag, ["1d6", "2d6", "3d6"], {}));
  const actor = await ledger.create("Actor", { name: `Hp record ${tag}`, type: "character", system: { details: { level: 1 } }, ownership: { default: 0 } });
  await standAt(judge, actor, cls, 1);
  const sheet = await classTab(judge, actor);
  const button = sheet.locator('[data-action="levelUp"]');
  const wizard = await opens(button);
  await wizard.getByRole("button", { name: WIZARD("apply"), exact: true }).click();
  await expect(wizard).toHaveCount(0);
  await stored(judge, actor.uuid, "system.details.level").toBe(2);
  const posted = await card(judge, lead(WIZARD("chat", { name: actor.name, class: cls.name, level: 2, hp: "\u{1}" })));
  await ledger.track(`ChatMessage.${await posted.getAttribute("data-message-id")}`, "ChatMessage");
  // A level is typed in edit mode, and says what it leaves undone.
  await editing(sheet);
  await field(sheet, "system.details.level").fill("3");
  await field(sheet, "system.details.level").press("Tab");
  await expect(judge.getByText(WIZARD("typed", { name: actor.name, level: 3 }), { exact: true })).toBeVisible();
  await stored(judge, actor.uuid, "system.details.level").toBe(3);
});

test("the level-up arrow on the system's own sheet opens the level-up of a character no player owns on a click", replaces, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", classOf(tag, ["1d6", "2d6"], {}));
  const actor = await ledger.create("Actor", { name: `Hp record ${tag}`, type: "character", system: { details: { level: 1 } }, ownership: { default: 0 } });
  await standAt(judge, actor, cls, 1);
  await systemSheet(judge, actor.uuid);
  const arrow = (await openSheet(judge, actor.uuid)).getByRole("button", { name: WIZARD("tooltip"), exact: true });
  const wizard = await opens(arrow);
  await expect(wizard).toContainText(WIZARD("hp"));
  await shut(wizard);
  await stored(judge, actor.uuid, "system.details.level").toBe(1);
});

test("Choose class of a 0th-level character no player owns opens the picker on a click @corpus", replaces, async ({ judge, ledger }) => {
  if (!(await rulesTable(judge, "experience.zeroLevelXp"))) blocked("needs import: the experience to leave 0th level (RR ch. 6)");
  const tag = tagOf();
  const cls = await ledger.create("Item", classOf(tag, ["1d6"], {}));
  const actor = await ledger.create("Actor", { name: `Hp record ${tag}`, type: "character", system: { details: { level: 0 } }, ownership: { default: 0 } });
  const sheet = await classTab(judge, actor);
  await field(sheet, "system.details.xp.value").fill("99999");
  await field(sheet, "system.details.xp.value").press("Tab");
  await expect(play.told(judge, label("ACKS-CLASSES.zero.ready", { name: actor.name }))).toBeVisible();
  const button = sheet.locator('[data-action="levelUp"]');
  await expect(button).toHaveText(label("ACKS-CHARACTER.class.chooseClass"));
  const picker = await opens(button);
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pickFrom(picker.locator('select[name="acks-class"]'), cls.uuid);
  await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
  await stored(judge, actor.uuid, "system.details.level").toBe(1);
  const posted = await card(judge, label("ACKS-CLASSES.apply.grantedChat", { name: actor.name, class: cls.name, level: 1 }));
  await ledger.track(`ChatMessage.${await posted.getAttribute("data-message-id")}`, "ChatMessage");
});

test("a class printing no hit dice rolls no dice in the wizard, says so, and keeps no roll", replaces, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { actor } = await character(judge, ledger, tag, ["", ""], 1);
  const sheet = await classTab(player, actor);
  const wizard = await opens(sheet.locator('[data-action="levelUp"]'));
  await expect(wizard.getByText(WIZARD("noHd"))).toBeVisible();
  expect(await hpLine(wizard)).not.toContain("(");
  await stored(judge, actor.uuid, `${FLAG}.levelUpRoll`).toBe(null);
  await shut(wizard);
});
