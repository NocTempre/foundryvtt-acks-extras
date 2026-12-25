/**
 * The recipe editor, opened where a Judge opens it: the Organisation control on
 * a monster's Ecology tab. A part is added and typed into the way a Judge does
 * it, so every figure here is the test's own and every document is swept at its
 * end: each control writes its own field at once, a value the check refuses
 * stays in its field beside its problem and nothing is written, a Mount part
 * links a creature of the library, and a seat that does not own the monster
 * reads the same tables with no control that writes. What an import read (its
 * copy, its page, the prose it was read from) is taken from a monster the
 * world holds through the import, and its Reset puts a changed part back; that
 * runs on a world copy of the imported entry, made by dragging it from its pack
 * window onto the Actors directory, and the pack is only read.
 */
import { test, expect, live, label, coreLabel, openSheet, opens, tab, shut, stored, tagOf, blocked, actorRows, sidebarTab, tipPages, drawnWords } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ id: string, uuid: string, name: string }} Doc a document as the ledger answers it */
/** @typedef {{ create: (kind: string, data: object, options?: { parent?: string }) => Promise<Doc>, track: (uuid: string, kind: string) => void }} Ledger */
const OBSERVER = 2;
const RECIPE = "flags.acks-extras.extras.encounter.recipe";
const COPY = "flags.acks-extras.cookbook.read.recipe";
const PROSE = "flags.acks-extras.extras.description.combat";
/** @type {(key: string, data?: Record<string, unknown>) => string} A string of the recipe editor's own lang section. */
const R = (key, data) => label(`ACKS-MONSTERS.recipe.${key}`, data);
/** @type {(name: string) => string} */
const act = (name) => `[data-action="${name}"]`;
/** What no seat that cannot write is ever offered. */
const WRITES = ["addPart", "editPart", "donePart", "resetPart", "resetAll", "sentence", "changeLink", "linkEntry"];
const ROLES = ["body", "unit", "leader", "young", "dependant", "guard", "captive", "caster", "mount", "beast"];
/** The edit box's fields: the `name` each carries and the role of the control. */
const FIELDS = [["label", "textbox"], ["role", "combobox"], ["count", "textbox"], ["chance", "spinbutton"], ["state", "combobox"], ["morale", "spinbutton"], ["cite", "textbox"], ["fixedHp", "spinbutton"]];

/**
 * The monster's full sheet on its Ecology tab, the recipe editor opened from its Organisation control, and both windows.
 * @param {import("@playwright/test").Page} page
 * @param {{ id: string, uuid: string }} monster
 */
async function openEditor(page, monster) {
  const card = await openSheet(page, monster.uuid);
  await card.locator(act("fcOpenFull")).last().click();
  const full = page.locator(`[id*="${monster.id}"]`).filter({ has: page.locator('[data-action="tab"][data-tab="ecology"]') });
  await tab(full, "ecology");
  return { full, editor: await opens(full.locator(act("organisation"))) };
}

/** The rows of the editor's tables: one, or the one a name or key picks. */
const rows = (editor) => editor.locator("li[data-key]");

/** Type `value` into the field `name` and leave it, which is what makes a control write. */
async function type(scope, name, value) {
  const field = scope.locator(`[name="${name}"]`);
  await field.fill(String(value));
  await field.blur();
}

/** A monster of the library, as the editor's link search lists it. */
const creature = (ledger, name) => ledger.create("Actor", { name, type: "monster" });

/** @typedef {{ key?: string, origin?: string, cite?: string, chance?: number, when?: { state?: string } }} Part */
/** @typedef {{ id: string, uuid: string, name: string, pack: string | null, recipe: (Part | null)[], copy: (Part | null)[], at: Record<string, unknown> }} Monster */

/** @type {(judge: import("@playwright/test").Page, options?: { inPack?: boolean }) => Promise<Monster>} A monster in the world that holds an imported recipe, its copy and its prose, and no part a hand changed; `inPack` takes only an entry of a world pack. */
async function imported(judge, { inPack = false } = {}) {
  const found = (await actorRows(judge, "monster", [RECIPE, COPY, PROSE])).find(({ at, pack }) => {
    const [recipe, copy, prose] = [at[RECIPE], at[COPY], at[PROSE]];
    return (!inPack || pack) && Array.isArray(recipe) && recipe.length > 0 && Array.isArray(copy) && copy.length > 0 && recipe.every((p) => p?.origin) && typeof prose === "string" && prose.trim();
  });
  if (!found) blocked(inPack ? "needs import: a monster with a recipe read from its entry, in a world pack" : "needs import: a monster with a recipe read from its entry");
  return { ...found, id: found.uuid.split(".").pop(), recipe: found.at[RECIPE], copy: found.at[COPY] };
}

/**
 * The pack entry `row` opened as a Judge opens it: the Compendium Packs tab, the pack's folders unfolded outermost
 * first, its window opened and searched by the entry's name. Answers the window, left open, and the entry.
 * @param {import("@playwright/test").Page} judge
 * @param {{ uuid: string, name: string, pack: string | null }} row
 */
async function inPack(judge, row) {
  const directory = await sidebarTab(judge, "compendium");
  const pack = directory.locator(`[data-pack="${row.pack}"]`);
  const chain = await directory.locator("[data-folder-id]").filter({ has: judge.locator(`[data-pack="${row.pack}"]`) }).all();
  const header = (folder) => folder.locator('> [data-action="toggleFolder"]');
  for (const [i, folder] of chain.entries()) {
    if (!(await (i + 1 < chain.length ? header(chain[i + 1]) : pack).isVisible())) await header(folder).click();
  }
  const packWin = await opens(pack.locator('[data-action="activateEntry"]'));
  await packWin.getByRole("searchbox").fill(row.name);
  const entry = packWin.locator(`[data-entry-id="${row.uuid.split(".").pop()}"]`);
  await expect(entry).toBeVisible();
  return { packWin, entry };
}

/**
 * A world copy of the pack entry `row`, made as a Judge makes one: the entry dragged from its pack window onto the
 * Actors directory, which writes a world Actor of its own that records the entry as its source. The copy is tracked
 * for the sweep the moment it is found, and must hold what the entry holds (the import's recipe, its copy and its
 * prose), so a change to it never touches the pack. Answers the copy as `imported` does.
 * @param {import("@playwright/test").Page} judge
 * @param {Ledger} ledger
 * @param {Monster} row
 * @returns {Promise<Monster>}
 */
async function copyOf(judge, ledger, row) {
  const SOURCE = "_stats.compendiumSource";
  const worldRows = async () => (await actorRows(judge, "monster", [SOURCE, RECIPE, COPY, PROSE])).filter((r) => r.pack === null);
  const before = new Set((await worldRows()).map((r) => r.uuid));
  const { packWin, entry } = await inPack(judge, row);
  const directory = await sidebarTab(judge, "actors");
  await entry.dragTo(directory);
  // A world Actor already holding the entry's id is offered a replace or a new copy: the Judge takes the new one.
  if (before.has(`Actor.${row.uuid.split(".").pop()}`)) await judge.locator('dialog [data-action="copy"]').click();
  let made;
  await expect.poll(async () => (made = (await worldRows()).find((r) => r.at[SOURCE] === row.uuid && !before.has(r.uuid))), { message: "the dropped entry becomes a world Actor" }).toBeTruthy();
  ledger.track(made.uuid, "Actor");
  await shut(packWin);
  await expect(directory.locator(`[data-entry-id="${made.uuid.split(".").pop()}"]`)).toHaveCount(1);
  for (const path of [RECIPE, COPY, PROSE]) expect(made.at[path], `the copy keeps ${path}`).toEqual(row.at[path]);
  return { ...made, id: made.uuid.split(".").pop(), recipe: made.at[RECIPE], copy: made.at[COPY] };
}

/** The world Actor `doc` made readable to every player, as a Judge does it: the Actors directory's context menu, Configure Ownership, the default level for all players. */
async function observable(judge, doc) {
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${doc.id}"]`).click({ button: "right" });
  await judge.locator("#context-menu").getByText(await coreLabel(judge, "OWNERSHIP.Configure"), { exact: true }).click();
  const config = judge.locator(`[id="DocumentOwnershipConfig-Actor-${doc.id}"]`);
  await expect(config).toBeVisible();
  await config.locator('select[name="default"]').selectOption(String(OBSERVER));
  await config.locator('button[type="submit"]').click();
  await stored(judge, doc.uuid, "ownership.default").toBe(OBSERVER);
}

test("a part added in the recipe editor is written one control at a time, and a refused value is never written", { annotation: { type: "replaces", description: "test-recipe-editor-view" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const beast = await ledger.create("Actor", { name: `Recipe beast ${tag}`, type: "monster" });
  const { editor } = await openEditor(judge, beast);

  // Nothing is read yet: no part, no copy to reset to, and a Judge is offered the add.
  await expect(editor.getByText(R("title", { name: beast.name }))).toBeVisible();
  await expect(editor.getByText(R("head.lineNoCite", { hand: 0, all: 0 }))).toBeVisible();
  await expect(editor.getByText(R("foot.saved"))).toBeVisible();
  await expect(editor.getByRole("tab", { name: R("state.wandering") })).toHaveAttribute("aria-selected", "true");
  await expect(editor.getByRole("tab", { name: R("state.lair") })).toHaveAttribute("aria-selected", "false");
  await expect(rows(editor)).toHaveCount(0);
  await expect(editor.locator(act("resetAll"))).toHaveCount(0);

  // A part starts blank, a hand's own, in the tab's state and open for typing.
  await editor.locator(act("addPart")).click();
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ label: "", role: "", origin: "", when: { state: "wandering" } }]);
  const row = rows(editor);
  await expect(row).toHaveCount(1);
  await expect(row).toHaveClass(/is-hand/);
  await expect(editor.getByText(R("head.lineNoCite", { hand: 1, all: 1 }))).toBeVisible();
  const key = await row.getAttribute("data-key");
  await expect(row.locator("[data-tooltip-text]").first()).toHaveAttribute("data-tooltip-text", R("tip.handOnly", { label: key }));
  const name = row.locator("[data-tooltip-text]").first();
  await expect(name).toHaveText(R("role.none"));

  // The edit box holds a named field for each figure, the roles in the shipped order, and nothing to reset to.
  for (const [name, role] of FIELDS) await expect(editor.getByRole(role, { name: R(`field.${name}`) })).toBeVisible();
  expect(await editor.locator('select[name="role"] option').allTextContents()).toEqual([R("role.none"), ...ROLES.map((r) => R(`role.${r}`))]);
  expect(await editor.locator('select[name="state"] option').allTextContents()).toEqual([R("state.either"), R("state.wandering"), R("state.lair")]);
  await expect(editor.locator(act("resetPart"))).toHaveCount(0);

  // A role names a part with no label, and a Leader's grade is the template's, not a field here.
  await editor.locator('select[name="role"]').selectOption("leader");
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ role: "leader" }]);
  await expect(name).toHaveText(R("role.leader"));
  await expect(editor.getByText(R("leaderFigures"), { exact: true })).toBeVisible();
  await expect(editor.getByText(R("leaderNote"))).toBeVisible();
  await expect(editor.locator('[name="level"], [name="grade"]')).toHaveCount(0);

  await type(editor, "label", `Troop ${tag}`);
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ label: `Troop ${tag}`, role: "leader" }]);
  await expect(name).toHaveText(`Troop ${tag}`);

  // A count that is no die or figure stays in its field with its problem, the foot says to fix it, and the stored part is as it was.
  await type(editor, "count", "2d4");
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ count: { dice: "2d4" } }]);
  await expect(row.getByText("2d4", { exact: true })).toBeVisible();
  await type(editor, "count", "lots");
  await expect(editor.getByText(R("problem.count"))).toBeVisible();
  await expect(editor.getByText(R("foot.fix", { n: 1 }))).toHaveClass(/is-error/);
  await expect(editor.locator('[name="count"]')).toHaveValue("lots");
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ count: { dice: "2d4" } }]);
  await type(editor, "count", "3");
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ count: { dice: "", literal: 3 } }]);
  await expect(editor.getByText(R("problem.count"))).toHaveCount(0);
  await expect(editor.getByText(R("foot.saved"))).toBeVisible();

  // A chance over a hundred and a fixed hit-point figure of nothing are refused the same way.
  await type(editor, "chance", 150);
  await expect(editor.getByText(R("problem.chance"))).toBeVisible();
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ chance: null }]);
  await type(editor, "chance", 40);
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ chance: 40 }]);
  await expect(row.getByText("40%")).toBeVisible();
  await type(editor, "fixedHp", 0);
  await expect(editor.getByText(R("problem.fixedHp"))).toBeVisible();
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ fixedHp: null }]);
  await type(editor, "fixedHp", "");
  await expect(editor.getByText(R("problem.fixedHp"))).toHaveCount(0);

  // The remaining figures: morale, the page the part was read from (which the header then names), and the encounter, whose tab the window follows.
  await type(editor, "morale", 2);
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ moraleWhileAlive: 2 }]);
  await type(editor, "cite", `Pg ${tag}`);
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ cite: `Pg ${tag}` }]);
  await expect(editor.getByText(R("head.line", { cite: `Pg ${tag}`, hand: 1, all: 1 }))).toBeVisible();
  await editor.locator('select[name="state"]').selectOption("lair");
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ when: { state: "lair" } }]);
  await expect(editor.getByRole("tab", { name: R("state.lair") })).toHaveAttribute("aria-selected", "true");
  await expect(row).toHaveCount(1);

  // Done closes the edit box and the row's own button opens it again; a Judge's own part has no copy to reset.
  await editor.locator(act("donePart")).click();
  await expect(editor.locator('[name="label"]')).toHaveCount(0);
  await row.getByRole("button", { name: R("row.edit", { name: `Troop ${tag}` }) }).click();
  await expect(editor.locator('[name="label"]')).toHaveValue(`Troop ${tag}`);
  await expect(editor.locator(act("resetPart"))).toHaveCount(0);
  await expect(editor.locator(act("resetAll"))).toHaveCount(0);
  await shut(editor);
});

test("a Mount part links a creature of the library, by the word it names or by a search", { annotation: { type: "replaces", description: "test-recipe-editor-view" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [big, small, steed] = [`Pony ${tag}, giant`, `Pony ${tag}, small`, `Steed ${tag}`];
  const [bigDoc, smallDoc] = [await creature(ledger, big), await creature(ledger, small)];
  await creature(ledger, steed);
  const rider = await ledger.create("Actor", { name: `Recipe rider ${tag}`, type: "monster" });
  const { editor } = await openEditor(judge, rider);

  // Choosing Mount shows the creature block at once, unlinked while the part names no word.
  await editor.locator(act("addPart")).click();
  await stored(judge, rider.uuid, RECIPE).toMatchObject([{ role: "" }]);
  await editor.locator('select[name="role"]').selectOption("mount");
  await stored(judge, rider.uuid, RECIPE).toMatchObject([{ role: "mount" }]);
  await expect(editor.getByText(R("link.none"), { exact: true })).toBeVisible();
  await expect(editor.getByText(R("link.unlinkedNote"))).toBeVisible();
  await expect(editor.locator(act("openCreature"))).toHaveCount(0);

  // Two entries carry the part's word and more: both are offered, neither is picked for it.
  await type(editor, "label", `Pony ${tag}`);
  await stored(judge, rider.uuid, RECIPE).toMatchObject([{ label: `Pony ${tag}` }]);
  await expect(editor.locator(act("linkEntry"))).toHaveCount(2);
  await expect(editor.getByRole("button", { name: R("link.aria", { name: big }) })).toBeVisible();
  await expect(editor.getByRole("button", { name: R("link.aria", { name: small }) })).toBeVisible();

  // A press on one writes its link, and the part then opens that creature's own sheet.
  await editor.getByRole("button", { name: R("link.aria", { name: small }) }).click();
  await stored(judge, rider.uuid, RECIPE).toMatchObject([{ source: { uuid: smallDoc.uuid, name: small } }]);
  await expect(editor.locator(act("linkEntry"))).toHaveCount(0);
  await expect(editor.getByText(R("link.linkedNote"))).toBeVisible();
  await expect(editor.getByText(R("link.none"), { exact: true })).toHaveCount(0);
  const sheet = await opens(editor.getByRole("button", { name: R("link.open", { name: small }) }));
  await shut(sheet);

  // Change offers the library again, narrowed by what is typed, and a second link replaces the first.
  await editor.locator(act("changeLink")).click();
  await type(editor, "linkQuery", `pony ${tag}`);
  await expect(editor.locator(act("linkEntry"))).toHaveCount(2);
  await editor.getByRole("button", { name: R("link.aria", { name: big }) }).click();
  await stored(judge, rider.uuid, RECIPE).toMatchObject([{ source: { uuid: bigDoc.uuid, name: big } }]);
  await expect(editor.getByRole("button", { name: R("link.open", { name: big }) })).toBeVisible();

  // The one entry that is exactly the word is the link with no press, and nothing is stored until one is made.
  await editor.locator(act("addPart")).click();
  await expect(rows(editor)).toHaveCount(2);
  await editor.locator('select[name="role"]').selectOption("beast");
  await type(editor, "label", steed);
  await expect(editor.getByRole("button", { name: R("link.open", { name: steed }) })).toBeVisible();
  await stored(judge, rider.uuid, `${RECIPE}.1.source.uuid`).toBe("");
  await stored(judge, rider.uuid, `${RECIPE}.1.label`).toBe(steed);
  await shut(editor);
});

test("a seat that does not own the monster reads the recipe and is offered nothing that writes", { annotation: { type: "replaces", description: "test-recipe-editor-view" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const beast = await ledger.create("Actor", { name: `Recipe seen ${tag}`, type: "monster", ownership: { default: OBSERVER } });
  const { editor: asJudge } = await openEditor(judge, beast);
  await asJudge.locator(act("addPart")).click();
  await type(asJudge, "label", `Troop ${tag}`);
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ label: `Troop ${tag}` }]);

  // The Judge holds the add, the row's edit and, with the box open, Done.
  await expect(asJudge.locator(act("addPart"))).toBeVisible();
  await expect(asJudge.locator(act("editPart"))).toHaveCount(1);
  await expect(asJudge.locator(act("donePart"))).toBeVisible();
  await expect(asJudge.getByText(R("foot.saved"))).toBeVisible();

  // The player reads the same row and tabs, and the foot says the document is not theirs.
  const { editor: asPlayer } = await openEditor(player, beast);
  await expect(rows(asPlayer)).toHaveCount(1);
  await expect(rows(asPlayer).locator("[data-tooltip-text]").first()).toHaveText(`Troop ${tag}`);
  await expect(asPlayer.getByText(R("head.lineNoCite", { hand: 1, all: 1 }))).toBeVisible();
  await expect(asPlayer.getByRole("tab", { name: R("state.wandering") })).toBeVisible();
  await expect(asPlayer.getByRole("tab", { name: R("state.lair") })).toBeVisible();
  await expect(asPlayer.locator(act("close")).first()).toBeVisible();
  await expect(asPlayer.getByText(R("foot.readOnly"))).toBeVisible();
  await expect(asPlayer.getByText(R("foot.saved"))).toHaveCount(0);
  for (const action of WRITES) await expect(asPlayer.locator(act(action))).toHaveCount(0);
  await expect(asPlayer.locator("input, select")).toHaveCount(0);

  // Nothing the player's seat could press changed the recipe.
  await stored(judge, beast.uuid, RECIPE).toMatchObject([{ label: `Troop ${tag}`, origin: "" }]);
  await shut(asPlayer);
  await shut(asJudge);
});

test("a part changed on an imported recipe is marked, counted and put back by Reset @corpus", { annotation: { type: "replaces", description: "test-recipe-editor-view" } }, async ({ judge, ledger }) => {
  // The import's own entry is never written: a world copy of it is made, as a Judge makes one, and every change is the copy's.
  const world = await copyOf(judge, ledger, await imported(judge, { inPack: true }));
  const at = world.recipe.findIndex((p) => !String(p.key).startsWith("size-"));
  if (at === -1) blocked("needs import: a recipe with a part beside its units");
  const part = world.recipe[at];
  const cite = world.copy.find((p) => p?.cite)?.cite || world.recipe.find((p) => p?.cite)?.cite || "";
  const head = (hand) => (cite ? R("head.line", { cite, hand, all: world.recipe.length }) : R("head.lineNoCite", { hand, all: world.recipe.length }));
  const { editor } = await openEditor(judge, world);

  // Every part is as the import read it: none marked, the page named, nothing to reset to a hand's change.
  await expect(editor.getByText(drawnWords(head(0)))).toBeVisible();
  await expect(editor.locator(act("resetAll"))).toHaveCount(0);
  await editor.getByRole("tab", { name: R(`state.${part.when?.state || "wandering"}`) }).click();
  const row = editor.locator(`li[data-key="${part.key}"]`);
  await expect(row).toBeVisible();
  await expect(row).not.toHaveClass(/is-hand/);
  const tip = row.locator("[data-tooltip-text]").first();
  const read = await tip.getAttribute("data-tooltip-text");
  expect(read).not.toMatch(/\{|undefined/u);
  const named = row.locator("[data-pages]").first();
  if (cite) await expect(named).toHaveAttribute("data-pages", tipPages(cite));

  // The prose the import read is drawn sentence by sentence, and a press on a read one opens the part that read it.
  const sentence = editor.locator(`${act("sentence")}:not([data-keys=""])`).first();
  await expect(sentence).toBeVisible();
  const read1 = (await sentence.getAttribute("data-keys")).split(" ", 1)[0];
  await sentence.click();
  await expect(editor.locator(`li[data-key="${read1}"] ${act("editPart")}`)).toHaveAttribute("aria-pressed", "true");
  await editor.locator(`li[data-key="${read1}"] ${act("donePart")}`).click();

  // A change to one figure writes that figure alone, marks the part a hand's and offers the way back.
  await editor.getByRole("tab", { name: R(`state.${part.when?.state || "wandering"}`) }).click();
  await row.locator(act("editPart")).click();
  const chance = part.chance === 55 ? 45 : 55;
  await type(row, "chance", chance);
  await stored(judge, world.uuid, `${RECIPE}.${at}.origin`).toBe("");
  await stored(judge, world.uuid, `${RECIPE}.${at}.chance`).toBe(chance);
  await expect(row).toHaveClass(/is-hand/);
  await expect(editor.getByText(drawnWords(head(1)))).toBeVisible();
  await expect(editor.locator(act("resetAll"))).toBeVisible();
  await expect(tip).not.toHaveAttribute("data-tooltip-text", read);
  if (cite) await expect(named).toHaveAttribute("data-pages", tipPages(cite));

  // Reset on the part puts it back to what was read, mark and figure.
  await row.locator(act("resetPart")).click();
  await stored(judge, world.uuid, `${RECIPE}.${at}.origin`).toBe(part.origin);
  await stored(judge, world.uuid, `${RECIPE}.${at}.chance`).toBe(part.chance ?? null);
  await expect(row).not.toHaveClass(/is-hand/);
  await expect(editor.getByText(drawnWords(head(0)))).toBeVisible();
  await expect(editor.locator(act("resetAll"))).toHaveCount(0);
  await shut(editor);
});

test("a seat that does not own an imported monster reads its prose as text, with no sentence to press @corpus", { annotation: { type: "replaces", description: "test-recipe-editor-view" } }, async ({ judge, player, ledger }) => {
  const world = await copyOf(judge, ledger, await imported(judge, { inPack: true }));
  await observable(judge, world);
  const { editor } = await openEditor(player, world);
  await expect(editor.locator("[data-keys]").first()).toBeVisible();
  await expect(editor.locator(act("sentence"))).toHaveCount(0);
  await expect(editor.getByText(R("foot.readOnly"))).toBeVisible();
  for (const action of WRITES) await expect(editor.locator(act(action))).toHaveCount(0);
  // The Found in filter only changes what is shown, so a reader keeps it; nothing else is a field.
  await expect(editor.locator('input, select:not([data-field="place"])')).toHaveCount(0);
  await shut(editor);
});
