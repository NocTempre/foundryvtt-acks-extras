// @ts-check
/**
 * A page number printed in imported text opens what the text names on that page once it is imported, and the PDF's
 * page where it names nothing. The sentences are the test's own; the entries are the shipped cookbook's.
 */
import { test, expect, live, actorRows, blocked, look, openSheet, opens, shut } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */

const COOKBOOK = "flags.acks-extras.cookbook.id";
/** The entry the sentences name, and a sentence that names nothing on its page. */
const ENTRY = "mm.mummy";
/** What the world holds the entry as: a creature of its own, else its family's one document. */
const HELD_AS = [ENTRY, "mm.familyMummy"];
const NAMED = "The guard is one of the mummies (see ACKS II Monstrous Manual, p. 239).";
const UNNAMED = "The guard is described elsewhere (see ACKS II Monstrous Manual, p. 239).";
/** A book no import answers for, and a figure that is no page. */
const PLAIN = "See ACKS, p. 118. It costs 5gp per page 3 000.";

/** @type {(page: Page, text: string) => Promise<string>} the text as an import writes it now */
const written = async (page, text) => String(await look(page, "written", text));

test("a printed page opens the creature its sentence names, also from a link written before the import @corpus", { annotation: { type: "replaces", description: "a hand check of page numbers in imported text" } }, async ({ judge, ledger }) => {
  const late = await written(judge, NAMED);
  const rows = await actorRows(judge, "monster", [COOKBOOK]);
  const creature = HELD_AS.map((id) => rows.find((row) => row.pack && row.at[COOKBOOK] === id)).find(Boolean);
  if (!creature) blocked("needs import: the creature the sentence names");
  expect(late, "the sentence links the imported creature").toContain(`data-uuid="${creature.uuid}"`);
  const early = (await written(judge, UNNAMED)).replace("data-book=", `data-entry="${ENTRY}" data-book=`);
  for (const [name, content, link] of /** @type {[string, string, string][]} */ ([["Early", early, "a[data-entry]"], ["Late", late, "a[data-uuid]"]])) {
    const journal = await ledger.create("JournalEntry", { name: `Printed page ${name}`, pages: [{ name, type: "text", text: { content, format: 1 } }] });
    const sheet = await openSheet(judge, journal.uuid);
    const opened = await opens(sheet.locator(link).first());
    await expect(opened, `${name}: the creature's own sheet`).toHaveAttribute("id", new RegExp(`${creature.uuid.split(".").at(-1)}$`, "u"));
    await shut(opened);
    await shut(sheet);
  }
});

test("a printed page that names nothing links its page, and another line's book links nothing", { annotation: { type: "replaces", description: "a hand check of page numbers in imported text" } }, async ({ judge }) => {
  expect(await written(judge, NAMED), "the entry is on the link, imported or not").toMatch(/data-entry=.mm\.mummy|data-uuid=/u);
  const page = await written(judge, UNNAMED);
  expect(page).toContain(`data-book="mm" data-page="241"`);
  expect(page).not.toContain("data-entry");
  expect(await written(judge, PLAIN)).not.toContain("<a ");
});
