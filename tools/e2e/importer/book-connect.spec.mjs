// @ts-check
/**
 * The Books tab by hand: a seat forgets its books, connects one again from its file, and
 * a file handed to another book's row is refused by name. A player sees the Books tab and
 * nothing that writes to the world. With a book forgotten, the treasure tables read again
 * keep what they hold. The two files are the smallest the world keeps on its server. The
 * tests change what this browser remembers, so they run with the world-wide ones.
 */
// owner-asked: "About 550 older checks by hand that never ran. Why are there any of these left?"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page) => Promise<void>} openBooks
 * @property {(page: Page) => Promise<Record<"own" | "other", { id: string, file: string }>>} shelfBooks
 * @property {(page: Page, id: string) => Promise<void>} offServer
 * @property {(page: Page) => Promise<void>} backOnServer
 * @property {(page: Page, key: string) => Promise<{ uuid: string, name: string } | null>} rulesTable
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(why: string) => never} blocked
 * @property {(page: Page) => Promise<void>} agreeRepair
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, dialog, openBooks, shelfBooks, offServer, backOnServer, rulesTable, wholeOf, blocked, agreeRepair } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const U = (key, data) => label(`ACKS-IMPORTER.ui.${key}`, data);
const panel = (/** @type {Page} */ page) => page.locator("[data-books-panel]");
const rowOf = (/** @type {Page} */ page, /** @type {string} */ id) => panel(page).locator(`[data-row="${id}"]`);
/** Unfold every group of the tab, so that a row's words are drawn. An opened group leaves the closed ones, so the first is always the next. */
async function unfold(/** @type {Page} */ page) {
  const closed = panel(page).locator("details:not([open]) > summary");
  for (let left = await closed.count(); left > 0; left--) {
    await closed.first().click({ force: true });
    await expect(closed).toHaveCount(left - 1);
  }
}
/** Forget this browser's books, and draw the tab again. */
async function forget(/** @type {Page} */ page) {
  await openBooks(page);
  await panel(page).locator("[data-forget]").click();
  await dialog(page, U("forgetConfirm")).locator('button[data-action="yes"]').click();
  await expect(panel(page).locator("[data-forget-status]")).toHaveText(U("forgetDone"));
}

test.afterEach(async ({ judge }) => {
  test.setTimeout(test.info().timeout + 360_000);
  await backOnServer(judge);
});

test("a seat forgets its books and connects one again from its file @world-wide @corpus", NEW, async ({ judge }) => {
  test.slow();
  const { own, other } = await shelfBooks(judge);
  await offServer(judge, own.id);
  await forget(judge);
  // The world's own copy stays: what was forgotten is this browser's.
  await expect(panel(judge).locator(`[data-shelf-row="${other.id}"]`)).toBeAttached();
  await openBooks(judge);
  await unfold(judge);
  const row = rowOf(judge, own.id);
  const input = row.locator(`input[type="file"][data-book="${own.id}"]`);
  await input.setInputFiles(own.file);
  await expect(row, "the book is open").toHaveClass(/\backs-extras-importer-reconnect-done\b/u, { timeout: 120_000 });
});

test("a file handed to another book's row is refused by its own name, and nothing is read from it @world-wide @corpus", NEW, async ({ judge }) => {
  const { other } = await shelfBooks(judge);
  await forget(judge);
  await openBooks(judge);
  await unfold(judge);
  await openBooks(judge);
  await expect(panel(judge).locator('details[data-books-fold="coming"]'), "a group opened stays open when the tab is drawn again").toHaveAttribute("open", "");
  // A book the server keeps is read from there, and its row asks for no file.
  const row = panel(judge).locator("[data-row]").filter({ has: judge.locator('input[type="file"][data-book]') }).first();
  const input = row.locator('input[type="file"][data-book]');
  await expect(input, "the row takes a file").toBeAttached();
  const [mine, theirs] = [await row.locator("strong").first().innerText(), await rowOf(judge, other.id).locator("strong").first().innerText()];
  await input.setInputFiles(other.file);
  await expect(row).toContainText(U("connectWrongBook", { actual: theirs, book: mine }), { timeout: 120_000 });
  await expect(input).toBeEnabled();
});

/** A PDF of two empty pages, each wider than it is tall, as a book's two-page spreads are. */
function widePdf() {
  const page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1224 792] >>";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>", page, page];
  let body = "%PDF-1.4\n";
  const starts = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  const table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.join("")}`;
  return Buffer.from(`${body}${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`, "latin1");
}

test("the Oyster's two-page-spread copy is refused with the copy to use, from its row and among several files @world-wide", NEW, async ({ judge }) => {
  await offServer(judge, "oys");
  await forget(judge);
  await openBooks(judge);
  await unfold(judge);
  const row = rowOf(judge, "oys");
  const book = await row.locator("strong").first().innerText();
  const file = (/** @type {string} */ name) => ({ name, mimeType: "application/pdf", buffer: widePdf() });
  await row.locator('input[type="file"][data-book="oys"]').setInputFiles(file("renamed.pdf"));
  await expect(row).toContainText(U("connectSpreads", { book }), { timeout: 60_000 });
  const spreads = "The Shucked Oyster Spreads.pdf";
  await panel(judge).locator('input[type="file"][data-bulk]').setInputFiles(file(spreads));
  await expect(panel(judge).locator("[data-status-bulk]")).toContainText(U("pickedSpreads", { name: spreads, book }));
});

test("a player's window has the Books tab alone, with nothing that writes to the world @world-wide", NEW, async ({ player }) => {
  await openBooks(player);
  await expect(panel(player)).toBeVisible();
  await expect(player.locator('[data-action="importAll"], [data-action="repairAll"], [data-action="rebuild"], [data-action="runStep"]')).toHaveCount(0);
  await expect(panel(player).locator("[data-shelve], [data-shelve-file], [data-shelve-pick], [data-unshelve], [data-shelf-bulk], [data-shelf-scan]")).toHaveCount(0);
  await expect(panel(player).locator("[data-forget]")).toBeVisible();
});

test("with the Judge's own books forgotten, the treasure tables read again keep every row @world-wide @corpus", NEW, async ({ judge }) => {
  test.slow();
  const keys = ["typeClassic", "typeHeroic", "typeGritty", "typeUnits"].map((key) => `treasure.${key}`);
  const tables = await Promise.all(keys.map((key) => rulesTable(judge, key)));
  if (tables.some((one) => one === null)) blocked("needs import: the treasure types");
  const rowsOf = async (/** @type {{ uuid: string } | null} */ one) => {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, one?.uuid ?? ""));
    return /** @type {{ results: { name?: string, description?: string, range: number[] }[] }} */ (whole).results.map(({ name, description, range }) => [range, name, description]).toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  };
  const before = await Promise.all(tables.map(rowsOf));
  await forget(judge);
  const tabs = judge.locator('[data-action="tab"][data-tab="rebuild"]');
  await tabs.first().click();
  const form = judge.locator("[data-rebuild-form]");
  await form.locator('select[name="pick"]').selectOption("tables:treasure");
  await form.locator('[data-action="rebuild"]').click();
  await agreeRepair(judge);
  await expect(form.locator('[data-action="rebuild"]')).toBeDisabled();
  await expect(form.locator('[data-action="rebuild"]')).toBeEnabled({ timeout: 180_000 });
  expect(await Promise.all(tables.map(rowsOf))).toEqual(before);
});
