// @ts-check
/**
 * A market's ledger (Location sheet, GM View tab, Market ledger) labels every
 * kind of row it holds, and a trader's history on the Trade tab counts a stay
 * settled at a month's end beside the venture's other rows. The rows are the
 * market's own `system.market.marketLog`, one for every kind of row the module
 * words (read off the lang file), so a kind written without a label shows as a
 * raw key. The sheet lists a ledger's newest rows alone, so the kinds are dealt
 * over as many markets as it takes to show them all. Every document here is the test's own and is swept at its end.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ kind: string, key: string, note: string, time: number, actorUuid: string, gp: number }} Row one row of the market's log, with its label key */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string) => string} label
 * @property {() => Record<string, unknown>} langFile
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, langFile, openSheet, tab, shut, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @type {(prefix: string) => [string, string][]} The kinds a trader's history words, then the hiring kinds the ledger words beside them: `[kind, label key]`. */
const kindsOf = (prefix) => Object.keys(langFile()).filter((key) => key.startsWith(prefix)).map((key) => [key.slice(prefix.length), key]);
const TRADE_KINDS = kindsOf("ACKS-MARKETS.history.type.");
const HIRING_KINDS = kindsOf("ACKS-HENCHMEN.marketLog.");
/** The trader's own rows: a day withdrawn, a venture left (paying the stay), and the stay a month's end settled. */
const TRADERS_OWN = new Set(["ventureCancelled", "ventureLeft", "ventureStay"]);
/** How many of its newest rows the sheet lists. */
const LISTED = 30;

/**
 * Opens a market's GM View and reads its ledger: each row carries its own kind's label.
 * @param {Page} judge
 * @param {string} uuid
 * @param {Row[]} rows
 */
async function readLedger(judge, uuid, rows) {
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "gmView");
  const ledgerBox = sheet.locator('[data-tab="gmView"] details').filter({ hasText: label("ACKS-HENCHMEN.location.marketLog") });
  await ledgerBox.locator("summary").click();
  for (const { kind, key, note } of rows) {
    const shown = ledgerBox.locator("tr").filter({ hasText: note });
    await expect(shown, `the ledger row of kind ${kind}`).toContainText(label(key));
  }
  return { sheet, ledgerBox };
}

test("a market's ledger labels every row and the trader's history holds the settled stay", { annotation: { type: "replaces", description: "T-1111" } }, async ({ judge, ledger }) => {
  // Arbitrary figures of the test's own.
  const left = 3 + Math.floor(Math.random() * 20);
  const stay = 30 + Math.floor(Math.random() * 40);
  const day = 40 + Math.floor(Math.random() * 40);
  const net = -(left + stay);

  const trader = await ledger.create("Actor", { name: "Ledger trader", type: "character" });
  const kinds = [...TRADE_KINDS, ...HIRING_KINDS];
  // The trader's rows stand first, so one market holds all three.
  const rows = [...kinds.filter(([kind]) => TRADERS_OWN.has(kind)), ...kinds.filter(([kind]) => !TRADERS_OWN.has(kind))].map(([kind, key], index) => ({
    kind,
    key,
    note: `[${String(index).padStart(2, "0")}]`,
    time: (day + index) * 86_400,
    actorUuid: TRADERS_OWN.has(kind) ? trader.uuid : "",
    gp: /** @type {Record<string, number>} */ ({ ventureLeft: -left, ventureStay: -stay })[kind] ?? 0,
  }));
  /** @type {(held: Row[]) => Promise<Made>} */
  const marketOf = (held) => ledger.create("Actor", {
    name: "Ledger market",
    type: "acks-extras.location",
    system: { market: { marketLog: held.map(({ kind, note, time, actorUuid, gp }) => ({ time, type: kind, note, actorUuid, gp, ref: "" })) } },
  });

  // GM View, Market ledger: every kind of row carries its own label, and the day it was written.
  for (let from = LISTED; from < rows.length; from += LISTED) {
    const held = rows.slice(from, from + LISTED);
    const { sheet: other } = await readLedger(judge, (await marketOf(held)).uuid, held);
    await shut(other);
  }
  const first = rows.slice(0, LISTED);
  const market = await marketOf(first);
  const { sheet, ledgerBox } = await readLedger(judge, market.uuid, first);
  const settled = /** @type {Row} */ (rows.find((row) => row.kind === "ventureStay"));
  // The day reads as every other past date does (lib `dateLabel`: a month and day), never the old lower-case day count.
  const settledRow = ledgerBox.locator("tr").filter({ hasText: settled.note });
  await expect(settledRow).toContainText(/\d/u);
  await expect(settledRow).not.toContainText(/\bday \d+/u);

  // Trade tab: the trader's history holds the withdrawn day, the leaving and the settled stay, and its net sums what they paid.
  await tab(sheet, "trade");
  const history = sheet.locator('[data-tab="trade"] details').filter({ hasText: label("ACKS-MARKETS.history.header") });
  await expect(history.locator("summary")).toHaveText(`${label("ACKS-MARKETS.history.header")} (3) · ${label("ACKS-MARKETS.history.net")} ${net} gp`);
  await history.locator("summary").click();
  for (const kind of TRADERS_OWN) {
    const row = /** @type {Row} */ (rows.find((r) => r.kind === kind));
    await expect(history.locator("tr").filter({ hasText: row.note }), `the trader's history row of kind ${kind}`).toContainText(label(row.key));
  }
  await expect(history.locator("tr").filter({ hasText: settled.note })).toContainText(`-${stay}`);

  // Reading the sheet changed nothing: the stay's row is stored as it was made.
  await stored(judge, market.uuid, `system.market.marketLog.${rows.indexOf(settled)}.gp`).toBe(-stay);
  await shut(sheet);
});
