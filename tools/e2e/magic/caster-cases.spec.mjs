// @ts-check
/**
 * What the books ask of a caster of two kinds of magic, case by case, on the character sheet, a place's Research tab
 * and a scroll: when both lists come back, what stops a cast, what a repertoire has room for, which list may be
 * researched, and what stays when a class is applied again. Every class, spell and place is the test's own.
 */
import { test, expect, live, advanceToHour, cardsHolding, casts, chooseClass, classes, editing, finishedWork, label, magicFlags, openSheet, opens, pickFrom, play, shut, stored, tab, tagOf } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (type: string, data: object, opts?: object) => Promise<Doc> }} Ledger */

const { caster, castingClass, cellOf, list, rowOn } = classes;
const FLAGS = "flags.acks-extras";
const USED = `${FLAGS}.classes.pools`;
const PROJECTS = `${FLAGS}.magic.projects`;
const TWO = [list("ink", "studious"), list("dew", "order")];
const replaces = { annotation: { type: "replaces", description: "the antagonist's cases for a caster of two kinds of magic" } };

/** @type {(row: Locator) => Locator} The button that casts a spell's row. */
const castOf = (row) => row.locator('[data-action="spellCast"]');
/** @type {(sheet: Locator, key: string) => Locator} The spells a list's page shows as known, those in the spell book alone apart. */
const known = (sheet, key) => sheet.locator(`[data-list="${key}"] [data-bucket="spells"] [data-item-id]`);
/** @type {(sheet: Locator, key: string) => Locator} A list's figure of repertoire places. */
const places = (sheet, key) => sheet.locator(`[data-list="${key}"] [data-bucket="spells"]`).locator(casts.PART.bucketTotal);
/** @type {(sheet: Locator, level: number) => Promise<void>} Show one level of the studied list, or every one for 0. */
const showLevel = (sheet, level) => sheet.locator(`[data-action="spellLevel"][data-list-of="ink"][data-index="${level}"]`).click();
/** @type {(used: number, max: number) => string} A repertoire's figure, the spells past its places said. */
const room = (used, max) => label(`ACKS-CHARACTER.magic.${used > max ? "repertoireOver" : "repertoire"}`, { used, max, over: used - max });

test("sleep gives both lists back, pressed again too early it says when sleep counts, and a Judge's right click goes through @corpus", replaces, async ({ judge, player, ledger }) => {
  test.setTimeout(180_000);
  const { hero } = await caster(ledger, TWO, { ownership: { default: play.OWNER } });
  const spend = () => casts.setRecord(judge, hero.uuid, "classes.pools", { ink: { s1: 1 }, dew: { s1: 1 } });
  const left = async (/** @type {number | null} */ used, timeout = 5000) => {
    for (const key of ["ink", "dew"]) await expect.poll(() => play.worked(judge, hero.uuid, `${USED}.${key}.s1`).then((n) => n ?? null), { timeout }).toBe(used);
  };
  await advanceToHour(judge, 22);
  await spend();
  await left(1);
  const sheet = await openSheet(player, hero.uuid);
  await tab(sheet, "casting");
  await sheet.locator('[data-action="rest"]').click();
  const asked = judge.locator("#acks-extras-table-count");
  if (!(await asked.locator('[name="hours"]').inputValue())) play.blocked("needs import: the Revised Rulebook's hours of sleep (RR, fatigue)");
  await asked.locator('[data-action="start"]').click();
  await left(null, 60_000);
  await expect(asked).toHaveCount(0);
  await spend();

  // The same day again: no refusal, and the way to the next hour that counts.
  await sheet.locator('[data-action="rest"]').click();
  const again = player.locator("dialog[open]").filter({ hasText: label("ACKS-FORMATION.restCount.again.title") });
  await expect(again.locator('input[value="camp"]')).toBeChecked();
  await again.locator('[data-action="cancel"]').click();
  await left(1);
  const judged = await openSheet(judge, hero.uuid);
  await tab(judged, "casting");
  await judged.locator('[data-action="rest"]').click({ button: "right" });
  await left(null);
});

test("a list whose slots come at a later level shows in edit mode alone until then, keeps a spell dropped on it, and casts it from that level on", replaces, async ({ judge, ledger }) => {
  const late = list("dew", "order", { slots: [{ atLevel: 2, s1: 1 }] });
  const { hero, tag } = await caster(ledger, [list("ink", "studious"), late]);
  const rain = await ledger.create("Item", { name: `Late rain ${tag}`, type: "spell", system: { lvl: 1, class: "dew" } });
  const sheet = await openSheet(judge, hero.uuid);
  const page = sheet.locator('[data-action="tab"][data-tab="magic2"]');
  await expect(page).toHaveCount(0);
  await editing(sheet);
  await tab(sheet, "magic2");
  await classes.dropOnList(sheet, "dew", rain.uuid);
  await expect(rowOn(sheet, "dew", rain.name)).toBeVisible();
  await expect(cellOf(sheet, "slot-dew-1")).toHaveCount(0);
  // Edit mode off hides the page again; on, it still holds the spell.
  await sheet.locator('[data-action="editMode"]').click();
  await expect(page).toHaveCount(0);
  await editing(sheet);
  await tab(sheet, "magic2");
  await expect(rowOn(sheet, "dew", rain.name)).toBeVisible();
  await sheet.locator('[data-action="editMode"]').click();
  await play.put(judge, hero.uuid, { "system.details.level": 2 });
  await expect(cellOf(sheet, "slot-dew-1")).toBeVisible();
  await tab(sheet, "magic2");
  await castOf(rowOn(sheet, "dew", rain.name)).click();
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(1);
});

test("a class with no slots yet has its Magic pages in edit mode alone, and a spell dropped there waits for the first slot", replaces, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { name } = await classes.castingClass(ledger, `Waiting class ${tag}`, [list("ink", "studious", { slots: [{ atLevel: 2, s1: 1 }] })]);
  const hero = await ledger.create("Actor", { name: `Waiting caster ${tag}`, type: "character", system: { details: { level: 1, class: name } } });
  const rain = await ledger.create("Item", { name: `Waiting rain ${tag}`, type: "spell", system: { lvl: 1, class: "ink" } });
  const sheet = await openSheet(judge, hero.uuid);
  // A page's button may stand twice, on the strip and in the side bar.
  const page = (/** @type {string} */ id) => sheet.locator(`[data-action="tab"][data-tab="${id}"]`);
  const shown = async () => {
    for (const id of ["magic", "casting", "spellbook"]) await expect(page(id)).not.toHaveCount(0);
  };
  const hidden = async () => {
    for (const id of ["magic", "casting", "spellbook"]) await expect(page(id)).toHaveCount(0);
  };
  await expect(page("stats")).not.toHaveCount(0);
  await hidden();
  await editing(sheet);
  await shown();
  await tab(sheet, "magic");
  await classes.dropOnList(sheet, "ink", rain.uuid);
  await expect(rowOn(sheet, "ink", rain.name)).toBeVisible();
  await sheet.locator('[data-action="editMode"]').click();
  await hidden();
  await play.put(judge, hero.uuid, { "system.details.level": 2 });
  await shown();
  await tab(sheet, "magic");
  await expect(rowOn(sheet, "ink", rain.name)).toBeVisible();
});

test("a gagged or a bound caster casts from neither list, and spends nothing", replaces, async ({ judge, player, ledger }) => {
  const { hero, spell } = await caster(ledger, TWO, { ownership: { default: play.OWNER } });
  const [ink, dew] = [await spell("Ink blot", "ink"), await spell("Dew fall", "dew")];
  const sheet = await openSheet(player, hero.uuid);
  for (const status of ["mute", "captured"]) {
    await play.marked(judge, hero.uuid, status);
    for (const [page, key, one] of /** @type {[string, string, Doc][]} */ ([["magic", "ink", ink], ["magic2", "dew", dew]])) {
      await tab(sheet, page);
      await play.postsNothing(player, () => castOf(rowOn(sheet, key, one.name)).click(), one.name);
      await expect(play.told(player, label("ACKS-MAGIC.cast.notice.blocked.forbidden")).first(), `${status}, ${key}`).toBeVisible();
      await stored(judge, hero.uuid, `${USED}.${key}.s1`).toBe(null);
    }
    await play.marked(judge, hero.uuid, status, false);
  }
  await castOf(rowOn(sheet, "dew", dew.name)).click();
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(1);
});

test("a spell on both lists is still prayed for with the studied slots gone and its studied copy in the book alone", replaces, async ({ judge, player, ledger }) => {
  const { hero, spell } = await caster(ledger, TWO, { ownership: { default: play.OWNER } });
  const both = await spell("Twice told", "ink");
  await classes.standOn(judge, both.uuid, ["ink", "dew"]);
  await casts.setRecord(judge, hero.uuid, "classes.pools", { ink: { s1: 2 } });
  const sheet = await openSheet(player, hero.uuid);
  await tab(sheet, "magic");
  await expect(castOf(rowOn(sheet, "ink", both.name))).toBeDisabled();
  await tab(sheet, "magic2");
  await castOf(rowOn(sheet, "dew", both.name)).click();
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(1);
  await stored(judge, hero.uuid, `${USED}.ink.s1`).toBe(2);

  await casts.setRecord(judge, both.uuid, "bookOnly", ["ink"]);
  await expect(known(sheet, "dew")).toHaveCount(1);
  await expect(castOf(rowOn(sheet, "dew", both.name))).toBeEnabled();
  await tab(sheet, "magic");
  await expect(known(sheet, "ink")).toHaveCount(0);
});

test("a repertoire has places by spell level, Intellect moves the studied list alone, and too many spells are said and kept", replaces, async ({ judge, ledger }) => {
  const { hero, spell } = await caster(ledger, TWO, { scores: { int: { value: 16 }, wis: { value: 10 } } });
  for (const name of ["Ant", "Bee", "Cat", "Dog", "Elk", "Fox"]) await spell(name, "ink");
  await spell("Low tide", "dew");
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  // Two slots and one, with the bonus of a 16 at each: six spells of the first level are two too many, the free places of the second notwithstanding.
  await showLevel(sheet, 1);
  await expect(places(sheet, "ink")).toHaveText(room(6, 4));
  await showLevel(sheet, 2);
  await expect(places(sheet, "ink")).toHaveText(room(0, 3));
  await showLevel(sheet, 1);
  await play.put(judge, hero.uuid, { "system.scores.int.value": 9 });
  await expect(places(sheet, "ink")).toHaveText(room(6, 2));
  await play.put(judge, hero.uuid, { "system.scores.wis.value": 18 });
  await play.put(judge, hero.uuid, { "system.scores.int.value": 13 });
  await expect(places(sheet, "ink")).toHaveText(room(6, 3));
  await stored(judge, hero.uuid, "items.length").toBe(7);
  await tab(sheet, "magic2");
  await expect(places(sheet, "dew")).toHaveCount(0);
  const board = await opens(cellOf(sheet, "slot-dew-1"), "right");
  await expect(board.locator('input[name="left"]')).toHaveValue("2");
  await board.getByRole("button", { name: label("ACKS-CHARACTER.board.set"), exact: true }).click();
  await expect(board).toHaveCount(0);
});

test("a Judge's own disfavor stands through a day's prayer marked done", replaces, async ({ judge, ledger }) => {
  const { hero } = await caster(ledger, TWO);
  await play.marked(judge, hero.uuid, "disfavored");
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic2");
  const done = sheet.locator('[data-study="dew"] [data-mark="done"]');
  await done.click();
  await expect(done).toHaveAttribute("aria-pressed", "true");
  await stored(judge, hero.uuid, `${FLAGS}.dailyStudy.dew.done`).not.toBe(null);
  expect(await play.statuses(judge, hero.uuid)).toContain("disfavored");
});

test("two lists cast at their own caster levels, and one opens a level after the other", replaces, async ({ judge, ledger }) => {
  const late = list("ink", "studious", { slots: [{ atLevel: 2, s1: 1 }], casterLevel: "slow" });
  const { hero, tag } = await caster(ledger, [late, list("dew", "order")], { ladders: [{ key: "slow", label: "Slow", values: [{ atLevel: 1, value: 0, text: "" }, { atLevel: 2, value: 1, text: "" }] }] });
  /** @type {(name: string, on: string) => Promise<Doc>} */
  const glow = (name, on) => ledger.create("Item", casts.recorded({ name: `${name} ${tag}`, type: "spell", system: { lvl: 1, class: on } }, { spell: { duration: { shape: "fixed", value: 1, unit: "turns" }, save: { category: "none" }, effects: [{ key: "r1", type: "conditionGrant", appliesTo: "self", conditions: ["hidden"], lasts: "duration", saveEffect: "none" }] } }), { parent: hero.uuid });
  const spells = { ink: await glow("Ink glow", "ink"), dew: await glow("Dew glow", "dew") };
  const sheet = await openSheet(judge, hero.uuid);
  await expect(cellOf(sheet, "slot-ink-1")).toHaveCount(0);
  await expect(cellOf(sheet, "slot-dew-1")).toHaveCount(1);
  await play.put(judge, hero.uuid, { "system.details.level": 2 });
  await expect(cellOf(sheet, "slot-ink-1")).toHaveCount(1);
  for (const [page, key, level] of /** @type {["magic" | "magic2", "ink" | "dew", number][]} */ ([["magic", "ink", 1], ["magic2", "dew", 2]])) {
    await tab(sheet, page);
    await expect(sheet.locator(`[data-magic-source][data-list="${key}"]`)).toContainText(label("ACKS-CHARACTER.magic.casterLevel", { n: level }));
    await play.posts(judge, spells[key].name, () => castOf(rowOn(sheet, key, spells[key].name)).click());
    await expect(play.chat(judge, spells[key].name).last()).toContainText(label("ACKS-MAGIC.cast.note.level", { value: level }));
  }
});

test("an inborn list has places by Charisma, and Intellect moves only the studied one beside it", replaces, async ({ judge, ledger }) => {
  const { hero, spell } = await caster(ledger, [list("ink", "studious"), list("sap", "inherited")], { scores: { int: { value: 10 }, cha: { value: 16 } } });
  await spell("Ink blot", "ink");
  await spell("Sap rise", "sap");
  const sheet = await openSheet(judge, hero.uuid);
  const shows = async (/** @type {number} */ ink, /** @type {number} */ sap) => {
    await tab(sheet, "magic");
    await expect(places(sheet, "ink")).toHaveText(room(1, ink));
    await tab(sheet, "magic2");
    await expect(places(sheet, "sap")).toHaveText(room(1, sap));
  };
  // Three slots over two levels, and the bonus at each.
  await shows(3, 7);
  await play.put(judge, hero.uuid, { "system.scores.int.value": 16, "system.scores.cha.value": 10 });
  await shows(7, 3);
});

/** @type {(ledger: Ledger, people: Doc[], projects?: object[]) => Promise<Doc>} A place these people work at, with room enough for any of it. */
const tower = (ledger, people, projects = []) => ledger.create("Actor", {
  name: `Reed tower ${tagOf()}`, type: "acks-extras.location", ownership: { default: play.OWNER }, system: { roster: people.map(({ uuid, name }) => ({ uuid, name })) },
  flags: magicFlags({ facilities: { library: 90_000, workshop: 90_000, laboratory: 90_000, mortuary: 90_000 }, projects }),
});

/** @type {(sheet: Locator, kind: string, subject: Doc, researcher: Doc) => Promise<void>} Ask for a project in the place's own window. */
async function start(sheet, kind, subject, researcher) {
  await tab(sheet, "research");
  const asked = await opens(sheet.locator('[data-action="newResearchProject"]'));
  await asked.locator('select[name="kind"]').selectOption(kind);
  await pickFrom(asked.locator('select[name="subject"]'), subject.uuid);
  await pickFrom(asked.locator('select[name="researcher"]'), researcher.uuid);
  await asked.locator('[data-action="ok"]').click();
}

test("a caster researches spells of the list they study alone and learns rituals of both, a player is refused the rest and a Judge warned", replaces, async ({ judge, player, ledger }) => {
  const owned = { ownership: { default: play.OWNER } };
  const { hero, spell } = await caster(ledger, TWO, owned);
  const [ink, dew] = [await spell("Ink blot", "ink"), await spell("Dew fall", "dew")];
  const born = await caster(ledger, [list("sap", "inherited")], owned);
  const sap = await born.spell("Sap rise", "sap");
  const scroll = await ledger.create("Item", casts.recorded({ name: `Blank roll ${born.tag}`, type: "item" }, { markets: { magic: true, kind: "scroll" } }), { parent: born.hero.uuid });
  const place = await tower(ledger, [hero, born.hero]);
  const mine = await openSheet(player, place.uuid);
  for (const [kind, subject, who, reason] of /** @type {[string, Doc, Doc, string][]} */ ([["spell", dew, hero, "unstudied"], ["spell", sap, born.hero, "unstudied"], ["item", scroll, born.hero, "unscribed"]])) {
    await start(mine, kind, subject, who);
    await expect(play.told(player, label(`ACKS-MAGIC.research.refused.${reason}`)).first(), subject.name).toBeVisible();
    await stored(judge, place.uuid, `${PROJECTS}.length`).toBe(0);
  }
  await start(mine, "spell", ink, hero);
  await stored(judge, place.uuid, `${PROJECTS}.0.subject.uuid`).toBe(ink.uuid);
  const judged = await openSheet(judge, place.uuid);
  await start(judged, "spell", dew, hero);
  await expect(play.told(judge, label("ACKS-MAGIC.research.warn.unstudied")).first()).toBeVisible();
  await stored(judge, place.uuid, `${PROJECTS}.1.subject.uuid`).toBe(dew.uuid);
  for (const [i, on] of ["ink", "dew"].entries()) {
    const rite = await spell(`Great rite of ${on}`, on, 7);
    await start(mine, "learn", rite, hero);
    await stored(judge, place.uuid, `${PROJECTS}.${i + 2}.subject.uuid`).toBe(rite.uuid);
  }
});

test("a practised spell takes the place of one of its level, whose formula stays in the book, and a prayer copied joins no repertoire", replaces, async ({ judge, ledger }) => {
  const { hero, tag, spell } = await caster(ledger, TWO);
  const [old, kept, high] = [await spell("Old song", "ink"), await spell("Kept song", "ink"), await spell("High song", "ink", 2)];
  const loose = (/** @type {string} */ name, /** @type {string} */ on) => ledger.create("Item", { name: `${name} ${tag}`, type: "spell", system: { lvl: 1, class: on } });
  const [fresh, prayer] = [await loose("New song", "ink"), await loose("Far prayer", "dew")];
  const work = (/** @type {string} */ kind, /** @type {Doc} */ about) => finishedWork({ id: kind, kind, researcher: hero.uuid, name: about.name, gp: 1, more: { level: 1, subject: { uuid: about.uuid, name: about.name } } });
  const place = await tower(ledger, [hero], [work("practice", fresh), work("copy", prayer)]);
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "research");
  await sheet.locator('[data-pick-project="practice"]').click();
  await tab(sheet, "subject");
  const offered = await opens(sheet.locator('[data-project-id="practice"] [data-bucket="replaces-practice"] [data-action="socketList"]'));
  await expect(offered.locator(`input[name="choice"][value="${high.uuid}"]`)).toHaveCount(0);
  await offered.locator(`input[name="choice"][value="${old.uuid}"]`).check();
  await offered.locator('[data-action="ok"]').click();
  await stored(judge, place.uuid, `${PROJECTS}.0.replaces`).toBe(old.uuid);
  await sheet.locator('[data-project-id="practice"] [data-action="finishResearchProject"]').click();
  await stored(judge, place.uuid, `${PROJECTS}.0.status`).not.toBe("open");
  await sheet.locator('[data-pick-project="copy"]').click();
  await sheet.locator('[data-project-id="copy"] [data-action="finishResearchProject"]').click();
  await stored(judge, hero.uuid, "items.length").toBe(5);

  const read = await openSheet(judge, hero.uuid);
  await tab(read, "magic");
  await showLevel(read, 1);
  await expect(known(read, "ink")).toHaveText([kept, fresh].map(({ name }) => new RegExp(name, "u")));
  await expect(read.locator('[data-list="ink"] [data-bucket="booked"]')).toContainText(old.name);
  await expect(rowOn(read, "ink", prayer.name)).toHaveCount(0);
  await tab(read, "magic2");
  await expect(known(read, "dew")).toHaveText([new RegExp(prayer.name, "u")]);
});

test("a scroll of either list is read by its class alone: no slot is spent, whatever the spell's level", replaces, async ({ judge, player, ledger }) => {
  const { hero, tag } = await caster(ledger, TWO, { ownership: { default: play.OWNER } });
  // The spell names its list as an imported one does: the class word the system fills on every new spell shuts none out.
  const rolled = async (/** @type {string} */ on) => {
    const effects = [{ key: "r1", type: "conditionGrant", appliesTo: "self", conditions: ["hidden"], lasts: "duration", saveEffect: "none" }];
    const { uuid } = await ledger.create("Item", casts.recorded({ name: `Far ${on} ${tag}`, type: "spell", system: { lvl: 5, class: on } }, { spell: { lists: [{ source: on, level: 5 }], duration: { shape: "fixed", value: 1, unit: "turns" }, save: { category: "none" }, effects } }));
    return ledger.create("Item", casts.recorded({ name: `Roll of ${on} ${tag}`, type: "item", system: { quantity: 1 } }, { magicItem: { powers: [{ key: "s", spell: uuid, spend: "item", activation: "spell", list: true }] } }), { parent: hero.uuid });
  };
  for (const on of ["ink", "dew"]) {
    const roll = await rolled(on);
    const sheet = await openSheet(player, roll.uuid);
    await sheet.locator('[data-item-power="use"]').click();
    await stored(judge, roll.uuid, "system.quantity").toBe(0);
    await shut(sheet);
  }
  await stored(judge, hero.uuid, USED).toBe(null);
  const foreign = await rolled("fog");
  const before = await cardsHolding(judge, foreign.name);
  const sheet = await openSheet(player, foreign.uuid);
  await sheet.locator('[data-item-power="use"]').click();
  await expect(play.told(player, label("ACKS-MAGIC.cast.notice.blocked.offList")).first()).toBeVisible();
  await stored(judge, foreign.uuid, "system.quantity").toBe(1);
  expect(await cardsHolding(judge, foreign.name)).toBe(before);
});

test("a class applied again doubles no spell and keeps what is spent and marked, and another class keeps the spells", replaces, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ink, dew] = [await ledger.create("Item", { name: `Ink blot ${tag}`, type: "spell", system: { lvl: 1, class: "ink" } }), await ledger.create("Item", { name: `Dew fall ${tag}`, type: "spell", system: { lvl: 1, class: "dew" } })];
  const both = await castingClass(ledger, `Both ways ${tag}`, [list("ink", "studious", { spellList: [`uuid:${ink.uuid}`] }), list("dew", "order", { spellList: [`uuid:${dew.uuid}`] })]);
  const one = await castingClass(ledger, `One way ${tag}`, [list("ink", "studious", { spellList: [`uuid:${ink.uuid}`] })]);
  const hero = await ledger.create("Actor", { name: `Turncoat ${tag}`, type: "character", system: { details: { level: 1 }, spells: { enabled: true } } });
  const sheet = await openSheet(judge, hero.uuid);
  await chooseClass(sheet, both.uuid);
  await tab(sheet, "magic");
  await editing(sheet);
  await classes.dropOnList(sheet, "ink", ink.uuid);
  await expect(known(sheet, "ink")).toHaveCount(1);
  await sheet.locator('[data-action="editMode"]').click();
  await tab(sheet, "magic2");
  await expect(known(sheet, "dew")).toHaveCount(1);
  await sheet.locator('[data-study="dew"] [data-mark="missed"]').click();
  await stored(judge, hero.uuid, `${FLAGS}.dailyStudy.dew.missed.length`).toBe(1);
  await castOf(rowOn(sheet, "dew", dew.name)).click();
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(1);
  const count = Number(await play.worked(judge, hero.uuid, "items.size"));

  // A sheet whose class is chosen offers another in edit mode alone.
  await editing(sheet);
  await chooseClass(sheet, both.uuid);
  await stored(judge, hero.uuid, "items.length").toBe(count);
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(1);
  await stored(judge, hero.uuid, `${FLAGS}.dailyStudy.dew.missed.length`).toBe(1);

  await chooseClass(sheet, one.uuid);
  await expect(sheet.locator('[data-action="tab"][data-tab="magic2"]')).toHaveCount(0);
  await tab(sheet, "magic");
  await expect(known(sheet, "ink")).toHaveCount(1);
});
