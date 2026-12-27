/**
 * The class constructor sheet and the character sheet's Class tab. A class is
 * opened as a Judge opens one, from the Items directory or from a world pack
 * the import wrote, and a character's Class tab from the Actors directory.
 * The constructor sheet says what its rows hold: an unread experience column or
 * a stub class says so, a typed figure or title ends the notice, a class priced
 * from its build names the build on every experience cell, and the chassis
 * selects name the class that publishes each chassis. The Class tab reads a
 * character as bound only once the class picker's Apply has written the class
 * (by its uuid, or by its key where the document was replaced), and a class
 * found only by the typed name stays unbound while the tab still resolves it.
 * The Choose class control and the fields are live for the character's owner
 * alone. Classes and characters are the test's and are swept at its end; the
 * priced class is read from the world's import and never written.
 */
import { test, expect, live, label, indexRows, opens, play, tab, shut, sidebarTab, stored, playerIds, tagOf, blocked, OWNER, pickFrom, editing } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */

const sheetSuite = { annotation: { type: "replaces", description: "test-class-sheet" } };
const tabSuite = { annotation: { type: "replaces", description: "test-class-tab" } };
const CLASS = "acks-extras.class";
const OBSERVER = 2;
const FLAG = "flags.acks-extras.classes";
/** @type {(key: string, data?: Record<string, string | number>) => string} */
const S = (key, data) => label(`ACKS-CLASSES.sheet.${key}`, data);
/** @type {(key: string, data?: Record<string, string | number>) => string} */
const C = (key, data) => label(`ACKS-CHARACTER.class.${key}`, data);
/** What a notice's text says before the page it names, so a notice is found whatever page it cites. */
const noticeStart = (/** @type {string} */ key) => S(key, { cite: "\u{1}" }).split("\u{1}", 1)[0].replace(/\(\s*$/u, "").trim();

/** One progression row stated in full and in schema order: no experience, no title, a die of the test's own. */
const row = (level, extra = {}) => ({ level, xp: null, title: "", hd: `${level}d4`, ...extra });

/** A class the test builds: `levels` rows, an optional ladder, and a cite of its own. */
function classOf(tag, { levels = [row(1), row(2), row(3)], ladders = [], key = `cls${tag}` } = {}) {
  return { name: `Sheet class ${tag}`, type: CLASS, system: { key, source: { book: "", cite: `Cite ${tag}` }, levels, ladders } };
}

/**
 * The sheet of a document, opened from its sidebar directory by name; the directory's search is cleared once it is open.
 * @returns {Promise<Locator>}
 */
async function openFrom(page, directoryId, doc) {
  const directory = await sidebarTab(page, String(directoryId));
  const search = directory.getByRole("searchbox");
  await search.fill(doc.name);
  const entry = directory.locator(`[data-entry-id="${doc.id}"]`);
  await expect(entry).toBeVisible();
  const win = await opens(entry.locator('[data-action="activateEntry"]'));
  await search.fill("");
  return win;
}

/**
 * The sheet of a class in a world pack the import wrote, reached through the Compendium Packs tab's folders and the pack's own window.
 * @returns {Promise<Locator>}
 */
async function openFromPack(judge, found) {
  const directory = await sidebarTab(judge, "compendium");
  const pack = directory.locator(`[data-pack="${found.pack}"]`);
  const chain = await directory.locator("[data-folder-id]").filter({ has: judge.locator(`[data-pack="${found.pack}"]`) }).all();
  const header = (folder) => folder.locator('> [data-action="toggleFolder"]');
  for (const [i, folder] of chain.entries()) {
    if (!(await (i + 1 < chain.length ? header(chain[i + 1]) : pack).isVisible())) await header(folder).click();
  }
  const packWin = await opens(pack.locator('[data-action="activateEntry"]'));
  await packWin.getByRole("searchbox").fill(String(found.name));
  const entry = packWin.locator(`[data-entry-id="${found.uuid.split(".").pop()}"]`);
  await expect(entry).toBeVisible();
  return opens(entry.locator('[data-action="activateEntry"]'));
}

const xpCells = (sheet) => sheet.locator('input[name^="system.levels."][name$=".xp"]');
/** The head line of the Class tab: the class's name or "No class", and the level. */
const head = (name) => `${name} · ${C("level", { n: 1 })}`;
/** The same of a class in the world that names no race, which is a human's (RR ch. 2). */
const humanHead = (name) => head(`${name} · ${label("ACKS-CHARACTER.aging.raceName.human")}`);
const field = (sheet, name) => sheet.locator(`[name="${name}"]`);

/** Type `value` into a field of a sheet that submits on change. */
async function type(sheet, name, value) {
  await field(sheet, name).fill(String(value));
  await field(sheet, name).press("Tab");
}

/** A character's Class tab, opened from the Actors directory. */
async function classTab(page, actor) {
  const sheet = await openFrom(page, "actors", actor);
  await tab(sheet, "class");
  return sheet;
}

test("a class with rows opens with its levels, ladder and unread notice, and typing the figures and a title ends each notice", sheetSuite, async ({ judge, ledger }) => {
  const tag = tagOf();
  const ladder = { key: `ladder${tag}`, label: `Ladder ${tag}`, values: [[2, 2], [4, 4], [5, 6], [8, 8]].map(([atLevel, value]) => ({ atLevel, value, text: `+${value}`, outcome: "" })) };
  const cls = await ledger.create("Item", classOf(tag, { ladders: [ladder] }));
  const sheet = await openFrom(judge, "items", cls);
  await tab(sheet, "progression");

  // Three rows with their dice, the ladder's rungs, and no stub notice.
  await expect(xpCells(sheet)).toHaveCount(3);
  await expect(field(sheet, "system.levels.2.hd")).toHaveValue("3d4");
  for (const [j, rung] of ladder.values.entries()) await expect(field(sheet, `system.ladders.0.values.${j}.value`)).toHaveValue(String(rung.value));
  await expect(sheet.getByText(S("stubNotice"))).toHaveCount(0);

  // Experience is unread: the notice names the page typed, titles wait behind it, and no cell names a build.
  await expect(sheet.getByText(S("xpUnread", { cite: `Cite ${tag}` }))).toBeVisible();
  await expect(sheet.getByText(noticeStart("titlesUnread"))).toHaveCount(0);
  await expect(sheet.locator('input[name$=".xp"][data-tooltip-text]')).toHaveCount(0);

  // A figure typed on every level past the first ends it, and the unread titles take its place.
  await type(sheet, "system.levels.1.xp", 100);
  await stored(judge, cls.uuid, "system.levels.1.xp").toBe(100);
  await expect(sheet.getByText(noticeStart("xpUnread"))).toBeVisible();
  await type(sheet, "system.levels.2.xp", 200);
  await stored(judge, cls.uuid, "system.levels.2.xp").toBe(200);
  await expect(sheet.getByText(noticeStart("xpUnread"))).toHaveCount(0);
  await expect(sheet.getByText(S("titlesUnread", { cite: `Cite ${tag}` }))).toBeVisible();

  // One title typed ends that one, and a class with every figure and a title shows no notice and no tooltip.
  await type(sheet, "system.levels.0.title", `Title ${tag}`);
  await stored(judge, cls.uuid, "system.levels.0.title").toBe(`Title ${tag}`);
  await expect(sheet.getByText(noticeStart("titlesUnread"))).toHaveCount(0);
  await expect(sheet.getByText(noticeStart("xpUnread"))).toHaveCount(0);
  await expect(sheet.locator('input[name$=".xp"][data-tooltip-text]')).toHaveCount(0);
});

test("a class with no rows says it is a stub, draws no experience cell and none of the unread notices", sheetSuite, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", classOf(tag, { levels: [] }));
  const sheet = await openFrom(judge, "items", cls);
  await tab(sheet, "progression");
  await expect(sheet.getByText(S("stubNotice"))).toBeVisible();
  await expect(sheet.getByText(noticeStart("xpUnread"))).toHaveCount(0);
  await expect(sheet.getByText(noticeStart("titlesUnread"))).toHaveCount(0);
  await expect(xpCells(sheet)).toHaveCount(0);
  await expect(sheet.locator('input[name^="system.ladders."]')).toHaveCount(0);
});

test("each chassis select names the class that publishes the chassis, and takes a choice into the class", sheetSuite, async ({ judge, ledger }) => {
  const tag = tagOf();
  const rows = await indexRows(judge, CLASS, ["system.key"]);
  const cls = await ledger.create("Item", classOf(tag));
  const sheet = await openFrom(judge, "items", cls);
  await tab(sheet, "combat");

  for (const name of ["system.saveChassis", "system.attackChassis"]) {
    const options = await field(sheet, name).locator("option").all();
    expect(await options[0].getAttribute("value"), "the first option leaves the class its own tables").toBe("");
    await expect(options[0]).toHaveText(S("ownTables"));
    let last = "";
    for (const option of options.slice(1)) {
      last = await option.getAttribute("value");
      const publishers = rows.filter((r) => String(r.at["system.key"] ?? "").toLowerCase() === last.toLowerCase()).map((r) => r.name);
      // A held class names its chassis; where none is held the key stands in, and a key no class carries as written reads as an older edition's.
      const named = `the label of the ${last} chassis`;
      await expect(async () => {
        const text = ((await option.textContent()) ?? "").trim();
        if (publishers.length) expect(publishers, named).toContain(text);
        else expect(text).toMatch(/\S/u);
      }).toPass({ timeout: 15_000 });
    }
    expect(last, "the select offers a chassis").not.toBe("");
    await field(sheet, name).selectOption(last);
    await stored(judge, cls.uuid, name).toBe(last);
  }
});

test("a class priced from its build names the build on every experience cell, and its notices follow what the import read @corpus", sheetSuite, async ({ judge }) => {
  const rows = await indexRows(judge, CLASS, ["system.levels", "system.awards", "system.race", "system.builder.race.value"]);
  const races = await indexRows(judge, "acks-extras.race", ["system.key", "system.values"]);
  const race = races.find((r) => r.pack && r.at["system.key"] === "catgirl");
  const found = rows.find((r) => r.pack && r.at["system.race"] === "def.race.catgirl");
  if (!race || !found) blocked("needs import: a class priced from its build, and its race");
  const rungs = /** @type {{value: number, xpCost: number}[]} */ (race.at["system.values"]);
  const cost = rungs.find((rung) => rung.value === found.at["system.builder.race.value"])?.xpCost;
  const levels = found.at["system.levels"] ?? [];
  const sheet = await openFromPack(judge, found);
  await tab(sheet, "progression");

  // Every cell carries the one tooltip, and it names the figures the build used: the price at 2nd level and the race's cost.
  await expect(xpCells(sheet)).toHaveCount(levels.length);
  const cells = await xpCells(sheet).all();
  await expect(cells[0], "the words land with the builder's tables").toHaveAttribute("data-tooltip-text", /\S/u);
  const tip = await cells[0].getAttribute("data-tooltip-text");
  for (const cell of cells) expect(await cell.getAttribute("data-tooltip-text")).toBe(tip);
  const base = levels.find((r) => r.level === 2)?.xp;
  expect(tip).toContain(`2nd level: ${base} XP`);
  expect(tip).toContain(`at ${cost} XP`);
  await cells[0].hover();
  await expect(judge.getByRole("tooltip")).toContainText(String(base));

  // The experience notice shows exactly where a level past the first has no figure.
  const unread = levels.some((r) => r.level > 1 && r.xp == null);
  await expect(sheet.getByText(noticeStart("xpUnread"))).toHaveCount(unread ? 1 : 0);

  // The abilities the import granted stand in the award ladder, and each choice stands under Offers.
  const awards = /** @type {{kind: string}[]} */ (found.at["system.awards"] ?? []);
  const offers = awards.filter((award) => award.kind === "choice").length;
  await tab(sheet, "awards");
  await expect(sheet.locator('[data-bucket="awards"] li[data-uuid]')).toHaveCount(awards.length - offers);
  await tab(sheet, "offers");
  await expect(sheet.locator('[data-tab="offers"] [data-action="rowDelete"]')).toHaveCount(offers);
});

test("what a class, a race and a magic type hold by reference are inventories of the documents, filled by a drop or from the list", sheetSuite, async ({ judge, ledger }) => {
  const tag = tagOf();
  const ability = /** @type {Doc} */ (await ledger.create("Item", { name: `Reed sense ${tag}`, type: "ability" }));
  const spell = /** @type {Doc} */ (await ledger.create("Item", { name: `Reed light ${tag}`, type: "spell" }));
  const box = (/** @type {Locator} */ sheet, /** @type {string} */ key) => sheet.locator(`[data-bucket="${key}"]`);
  const ref = (/** @type {Doc} */ doc) => `uuid:${doc.uuid}`;
  const names = (/** @type {Locator} */ sheet, /** @type {string} */ key) => box(sheet, key).locator('[data-action="socketOpen"]');
  const bring = async (/** @type {Doc} */ doc, /** @type {Locator} */ onto) => {
    const directory = await sidebarTab(judge, "items");
    await directory.getByRole("searchbox").fill(doc.name);
    // The list filters after a pause, and a row dragged before that is the wrong one.
    await expect(directory.locator("[data-entry-id]:visible")).toHaveCount(1);
    await directory.locator(`[data-entry-id="${doc.id}"]`).dragTo(onto);
  };

  // A printed name nothing answers waits as a row, and the ability dropped on it takes its place.
  const base = classOf(tag);
  const cls = /** @type {Doc} */ (await ledger.create("Item", { ...base, system: { ...base.system, unresolvedProfs: ["Reed Sense"], casting: [{ key: "reed", label: "Reed" }] } }));
  const sheet = await openFrom(judge, "items", cls);
  await tab(sheet, "inventory");
  await expect(box(sheet, "classProfs").getByText(S("notHeld"))).toBeVisible();
  await bring(ability, box(sheet, "classProfs").locator('li[data-uuid=""]'));
  await stored(judge, cls.uuid, "system.inventory.classProfs").toEqual([ref(ability)]);
  await stored(judge, cls.uuid, "system.unresolvedProfs").toEqual([]);
  await expect(names(sheet, "classProfs")).toHaveText(ability.name);

  // A spell is refused by a list of abilities, and taken by the tradition's own list.
  await bring(spell, box(sheet, "classProfs"));
  await stored(judge, cls.uuid, "system.inventory.classProfs").toEqual([ref(ability)]);
  await tab(sheet, "spells");
  await bring(spell, box(sheet, "spells-0"));
  await stored(judge, cls.uuid, "system.casting.0.spellList").toEqual([ref(spell)]);

  // The name opens the document, and the cross takes it off the list and leaves the document.
  await shut(await opens(names(sheet, "spells-0")));
  await box(sheet, "spells-0").locator('[data-action="socketClear"]').click();
  await stored(judge, cls.uuid, "system.casting.0.spellList").toEqual([]);

  // A list's own button offers the library.
  await tab(sheet, "awards");
  const list = await opens(box(sheet, "awards").locator('[data-action="socketList"]'));
  if (await list.getByRole("searchbox").count()) await list.getByRole("searchbox").fill(ability.name);
  await list.getByText(ability.name).click();
  await list.locator('[data-action="ok"]').click();
  await stored(judge, cls.uuid, "system.awards.0.ref").toBe(ref(ability));
  await shut(sheet);

  const race = /** @type {Doc} */ (await ledger.create("Item", { name: `Reed folk ${tag}`, type: "acks-extras.race", system: { values: [{ value: 1 }] } }));
  const folk = await openFrom(judge, "items", race);
  await tab(folk, "values");
  await bring(ability, box(folk, "rung-0"));
  await stored(judge, race.uuid, "system.values.0.powers").toEqual([ref(ability)]);
  await tab(folk, "traits");
  await bring(ability, box(folk, "traits"));
  await stored(judge, race.uuid, "system.traits.0.ref").toBe(ref(ability));
  await shut(folk);

  const magic = /** @type {Doc} */ (await ledger.create("Item", { name: `Reed magic ${tag}`, type: "acks-extras.magicType" }));
  const type_ = await openFrom(judge, "items", magic);
  await tab(type_, "spells");
  await bring(spell, box(type_, "spells"));
  await stored(judge, magic.uuid, "system.spells.0.ref").toBe(ref(spell));
  await stored(judge, magic.uuid, "system.spells.0.level").toBe(null);
});

test("a class reaches a character through the picker's Apply alone, by its uuid and by its key once the document is replaced, and a typed name binds nothing", tabSuite, async ({ judge, ledger }) => {
  const tag = tagOf();
  const key = `bound${tag}`;
  const first = await ledger.create("Item", { ...classOf(tag, { key, levels: [row(1), row(2)] }), name: `Bound first ${tag}` });
  const actor = await ledger.create("Actor", { name: `Binder ${tag}`, type: "character", system: { details: { level: 1 } } });

  // No class: the head says so and offers no link to open.
  let sheet = await classTab(judge, actor);
  await expect(sheet.getByText(head(C("none")), { exact: true })).toBeVisible();
  await expect(sheet.getByText(C("unboundNote"))).toBeVisible();
  await expect(sheet.locator('[data-action="classOpen"]')).toHaveCount(0);

  // The picker's Apply writes the class: by its uuid and its key, and the head becomes a link that opens the class.
  const picker = await opens(sheet.locator('[data-action="classPick"]:visible'));
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pickFrom(picker.locator('select[name="acks-class"]'), first.uuid);
  await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
  await expect(picker).toHaveCount(0);
  await stored(judge, actor.uuid, `${FLAG}.uuid`).toBe(first.uuid);
  await stored(judge, actor.uuid, `${FLAG}.key`).toBe(key);
  const link = sheet.locator('[data-action="classOpen"]');
  await expect(link).toContainText(humanHead(first.name));
  await expect(sheet.getByText(C("boundNote"))).toBeVisible();
  await expect(sheet.getByText(C("unboundNote"))).toHaveCount(0);
  const opened = await opens(link);
  await expect(field(opened, "name")).toHaveValue(first.name);
  await shut(opened);
  await shut(sheet);

  // The document replaced by another of the same key: the flag's uuid names nothing, its key names the new one, and the tab still reads the character as bound.
  expect((await ledger.sweepTracked({ only: [first.uuid] })).failed).toEqual([]);
  const second = await ledger.create("Item", { ...classOf(tag, { key, levels: [row(1), row(2)] }), name: `Bound second ${tag}` });
  sheet = await classTab(judge, actor);
  await expect(sheet.locator('[data-action="classOpen"]')).toBeVisible();
  await editing(sheet);
  await expect(field(sheet, "system.details.class")).toHaveAttribute("data-tooltip-text", C("nameTip", { name: second.name }));
  await expect(sheet.getByText(C("unboundNote"))).toHaveCount(0);

  // A class the flag does not name, found only by the name typed in the Class field, does not bind: the tab still resolves it for what the next level changes.
  expect((await ledger.sweepTracked({ only: [second.uuid] })).failed).toEqual([]);
  const other = await ledger.create("Item", { ...classOf(tag, { key: `other${tag}`, levels: [row(1), row(2)] }), name: `Bound other ${tag}` });
  await type(sheet, "system.details.class", other.name);
  await stored(judge, actor.uuid, "system.details.class").toBe(other.name);
  await expect(sheet.getByText(C("unboundNote"))).toBeVisible();
  await expect(sheet.locator('[data-action="classOpen"]')).toHaveCount(0);
  await expect(sheet.getByText(C("changes", { n: 2 }), { exact: true })).toBeVisible();
});

test("a class found only by the typed name is not bound and still shows its name, and no class shows the typed name or none", tabSuite, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", { ...classOf(tag, { levels: [row(1), row(2)] }), name: `Typed class ${tag}` });
  const typed = await ledger.create("Actor", { name: `Typed ${tag}`, type: "character", system: { details: { class: cls.name, level: 1 } } });
  const unknown = await ledger.create("Actor", { name: `Unknown ${tag}`, type: "character", system: { details: { class: `Nameless ${tag}`, level: 1 } } });
  const blank = await ledger.create("Actor", { name: `Blank ${tag}`, type: "character", system: { details: { class: "", level: 1 } } });

  const found = await classTab(judge, typed);
  await expect(found.getByText(humanHead(cls.name), { exact: true })).toBeVisible();
  await editing(found);
  await expect(found.getByText(C("unboundNote"))).toBeVisible();
  await expect(found.locator('[data-action="classOpen"]')).toHaveCount(0);
  await expect(found.getByText(C("changes", { n: 2 }), { exact: true })).toBeVisible();

  const none = await classTab(judge, unknown);
  await expect(none.getByText(head(`Nameless ${tag}`), { exact: true })).toBeVisible();
  await editing(none);
  await expect(none.getByText(C("unboundNote"))).toBeVisible();
  await expect(none.getByText(C("changes", { n: 2 }), { exact: true })).toHaveCount(0);

  const empty = await classTab(judge, blank);
  await expect(empty.getByText(head(C("none")), { exact: true })).toBeVisible();
  await expect(empty.getByText(C("unboundNote"))).toBeVisible();
});

test("the Class tab's Choose class control and its fields are live for the character's owner alone", tabSuite, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const mine = await ledger.create("Actor", { name: `Seat mine ${tag}`, type: "character", system: { details: { level: 1 } }, ownership: { default: OBSERVER, [ids.player]: OWNER } });
  const theirs = await ledger.create("Actor", { name: `Seat theirs ${tag}`, type: "character", system: { details: { level: 1 } }, ownership: { default: OBSERVER } });
  const pick = '[data-action="classPick"]:visible';

  // The player's own character: the control and the fields answer.
  const own = await classTab(player, mine);
  await expect(own.locator(pick)).toBeVisible();
  await expect(field(own, "system.details.class")).toHaveCount(0);
  await editing(own);
  await expect(field(own, "system.details.class")).toBeEnabled();
  await expect(field(own, "system.details.level")).toBeEnabled();
  await shut(own);

  // A character the player only observes: the tab reads, and offers nothing to press or type.
  const seen = await classTab(player, theirs);
  await expect(seen.getByText(head(C("none")), { exact: true })).toBeVisible();
  await expect(seen.locator(pick)).toHaveCount(0);
  await expect(seen.locator('[data-action="editMode"]')).toHaveCount(0);
  await expect(field(seen, "system.details.class")).toHaveCount(0);
  await expect(field(seen, "system.details.level")).toHaveCount(0);

  // The Judge owns every character, and is offered the control on the same one.
  const judged = await classTab(judge, theirs);
  await expect(judged.locator(pick)).toBeVisible();
  await editing(judged);
  await expect(field(judged, "system.details.class")).toBeEnabled();
});

test("a race picked from a list that stood open while the class window was drawn again is kept", { annotation: { type: "replaces", description: "hand clone of a class whose languages come from a race" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const race = await ledger.create("Item", { name: `Open list folk ${tag}`, type: "acks-extras.race", system: { key: `folk${tag.toLowerCase()}` } });
  const cls = await ledger.create("Item", classOf(tag));
  const sheet = await openFrom(judge, "items", cls);
  await tab(sheet, "languages");
  const path = "flags.acks-extras.tongues.race";
  const socket = sheet.locator('[data-tab="languages"] [data-bucket="pick"]');
  const list = await opens(socket.locator('[data-action="socketList"]'));
  const choice = list.locator(`input[name="choice"][value="${race.uuid}"]`);
  await choice.check();
  // Another change to the class draws the window again behind the open list.
  await play.put(judge, cls.uuid, { "system.languages.count": 3 });
  await expect(field(sheet, "system.languages.count")).toHaveValue("3");
  await list.locator('[data-action="ok"]').click();
  await stored(judge, cls.uuid, path).toBe(`folk${tag.toLowerCase()}`);
  await expect(socket).toContainText(race.name);
});
