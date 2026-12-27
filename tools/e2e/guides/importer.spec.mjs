// @ts-check
/** The importer guide walked as written: its window and pickers opened, choices made, and one table saved as it stands. Nothing is imported, repaired or deleted; the walks of what the Judge's books brought in are marked for a world that holds them. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, blocked, coreImporter, indexRows, label, live, openSheet, regionList, stored, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Connect from the macro", { annotation: { type: "replaces", description: "guide:importer#connect, #online-sources-arbrethils-class-variants" } }, async ({ judge }) => {
  await openSheet(judge, "Compendium.acks-extras.macros.Macro.ackscMacStatus00");
  await walkGuide(judge, "importer", "connect");
  await walkGuide(judge, "importer", "online-sources-arbrethils-class-variants");
  await expect(judge.locator("[data-posts-band]")).toBeVisible();
});

test("Manage imports", { annotation: { type: "replaces", description: "guide:importer#managing-imports, #world-calendar, #rules-tables, #taking-a-map-out, #import-an-entry" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "managing-imports");
  await expect(judge.locator(`[data-action="clearUnused"]`)).toBeEnabled();
  await walkGuide(judge, "importer", "world-calendar");
  await expect(judge.locator("[data-calendar-band]")).toBeVisible();
  await walkGuide(judge, "importer", "rules-tables");
  await expect(judge.locator(`select[name="pick"]`)).toHaveValue("tables:");
  await walkGuide(judge, "importer", "taking-a-map-out");
  await expect(judge.locator(`section[data-tab="adventures"]`)).toBeVisible();
  await walkGuide(judge, "importer", "import-an-entry");
  await expect(judge.locator(`[data-action="entries"]`)).toBeEnabled();
});

test("Open a secret way", { annotation: { type: "replaces", description: "guide:importer#open-a-secret-way" } }, async ({ judge, ledger }) => {
  const scene = await ledger.create("Scene", { name: "Old cellar", width: 1000, height: 1000 });
  const shapes = [{ type: "rectangle", x: 300, y: 300, width: 200, height: 200, rotation: 0, hole: false }];
  await ledger.create("Region", { name: "Cellar stairs", locked: true, shapes }, { parent: scene.uuid });
  const region = await ledger.create("Region", { name: "Old well", locked: true, shapes }, { parent: scene.uuid });
  const way = await ledger.create("RegionBehavior", { name: "Old well", type: "teleportToken", disabled: true }, { parent: region.uuid });
  await viewScene(judge, scene.id);
  await regionList(judge);
  await walkGuide(judge, "importer", "open-a-secret-way");
  await stored(judge, way.uuid, "disabled").toBe(false);
});

test("Pick proficiencies, powers and skills", { annotation: { type: "replaces", description: "guide:importer#pick-proficiencies-powers-and-skills" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "pick-proficiencies-powers-and-skills");
  await expect(judge.locator("dialog[open]")).toHaveCount(0);
});

test("Edit a table", { annotation: { type: "replaces", description: "guide:importer#open-the-imported-tables, #edit-a-table" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "open-the-imported-tables");
  await walkGuide(judge, "importer", "edit-a-table");
  // A table this world never read has no source to name.
  await expect(judge.getByText(label("ACKS-LOCATION.ruleTable.source"), { exact: true })).toBeVisible();
});

test("Go back to the book's values", { annotation: { type: "replaces", description: "guide:importer#go-back-to-the-books-values" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "open-the-imported-tables");
  await walkGuide(judge, "importer", "go-back-to-the-books-values");
  await expect(judge.getByText(label("ACKS-LOCATION.packMenu.replace"))).toBeVisible();
});

test("A staged book's journal", { annotation: { type: "replaces", description: "guide:importer#books-on-the-server" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "books-on-the-server");
  await expect(judge.locator(`#sidebar-tabs [data-tab="journal"]`)).toHaveAttribute("aria-pressed", "true");
});

test("The clean-up of empty places", { annotation: { type: "replaces", description: "guide:importer#an-adventures-rooms-as-places" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "an-adventures-rooms-as-places");
  await expect(judge.locator(`[data-automation="pruneEmptyLocations"]`)).toBeAttached();
});

test("Open the repair window", { annotation: { type: "replaces", description: "guide:importer#repair-this-world" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "repair-this-world");
  await expect(judge.locator(`[data-action="scanAll"]`)).toBeVisible();
});

test("Look through the library's shelves @corpus", { annotation: { type: "replaces", description: "guide:importer#the-librarys-shelves" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "the-librarys-shelves");
  await expect(judge.locator("#compendium")).toBeVisible();
});

test("Look through a book's journals @corpus", { annotation: { type: "replaces", description: "guide:importer#a-books-passages-as-journal-pages" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "a-books-passages-as-journal-pages");
  await expect(judge.locator("#compendium")).toBeVisible();
});

test("Open an adventure book's Adventure @corpus", { annotation: { type: "replaces", description: "guide:importer#an-adventure-book-as-one-adventure" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "an-adventure-book-as-one-adventure");
  // Foundry's own importer: its button, over a list of what the book holds.
  const { button, contents } = coreImporter(judge);
  await expect(button).toBeVisible();
  await expect(contents.first()).toHaveText(/\d/u);
});

test("Count what an Adventure holds @corpus", { annotation: { type: "replaces", description: "guide:importer#count-what-an-adventure-holds" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "managing-imports");
  await walkGuide(judge, "importer", "count-what-an-adventure-holds");
  await expect(judge.locator('section[data-tab="books"]')).toBeVisible();
});

test("See a community book's shelf from a player's seat @corpus", { annotation: { type: "replaces", description: "guide:importer#a-community-books-open-shelf" } }, async ({ judge, player }) => {
  /** @type {unknown} */
  const rows = await indexRows(judge, "acks-extras.class", ["flags.acks-extras.cookbook.book"]);
  const held = /** @type {{ at: Record<string, unknown> }[]} */ (rows).some((r) => r.at["flags.acks-extras.cookbook.book"] === "cat");
  if (!held) blocked("needs import: the community book's classes");
  await walkGuide(player, "importer", "a-community-books-open-shelf");
  await expect(player.locator("#compendium")).toBeVisible();
});
