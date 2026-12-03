/**
 * A market's ledger (Location sheet, GM View tab, Market ledger) labels every
 * kind of row it holds, and a trader's history on the Trade tab counts a stay
 * settled at a month's end beside the venture's other rows. The rows are the
 * market's own `system.market.marketLog`, one for every kind of row the module
 * words (read off the lang file), so a kind written without a label shows as a
 * raw key. Every document here is the test's own and is swept at its end.
 */
import { test, expect, live, label, langFile, openSheet, tab, shut, stored } from "../fixtures.mjs";

live(import.meta.url);

/** The kinds a trader's history words, then the hiring kinds the ledger words beside them: `[kind, label key]`. */
const kindsOf = (prefix) => Object.keys(langFile()).filter((key) => key.startsWith(prefix)).map((key) => [key.slice(prefix.length), key]);
const TRADE_KINDS = kindsOf("ACKS-MARKETS.history.type.");
const HIRING_KINDS = kindsOf("ACKS-HENCHMEN.marketLog.");

test("a market's ledger labels every row and the trader's history holds the settled stay", { annotation: { type: "replaces", description: "T-1111" } }, async ({ judge, ledger }) => {
  // Arbitrary figures of the test's own.
  const left = 3 + Math.floor(Math.random() * 20);
  const stay = 30 + Math.floor(Math.random() * 40);
  const day = 40 + Math.floor(Math.random() * 40);
  const net = -(left + stay);

  const trader = await ledger.create("Actor", { name: "Ledger trader", type: "character" });
  const rows = [...TRADE_KINDS, ...HIRING_KINDS].map(([kind, key], index) => ({
    kind,
    key,
    note: `[${String(index).padStart(2, "0")}]`,
    time: (day + index) * 86400,
    // Three rows are the trader's own: a venture left (paying the stay), the stay a month's end settled, and a day withdrawn.
    actorUuid: ["ventureLeft", "ventureStay", "ventureCancelled"].includes(kind) ? trader.uuid : "",
    gp: { ventureLeft: -left, ventureStay: -stay }[kind] ?? 0,
  }));
  const market = await ledger.create("Actor", {
    name: "Ledger market",
    type: "acks-extras.location",
    system: { market: { marketLog: rows.map(({ kind, note, time, actorUuid, gp }) => ({ time, type: kind, note, actorUuid, gp, ref: "" })) } },
  });

  const sheet = await openSheet(judge, market.uuid);

  // GM View, Market ledger: every kind of row carries its own label, and the day it was written.
  await tab(sheet, "gmView");
  const ledgerBox = sheet.locator('[data-tab="gmView"] details').filter({ hasText: label("ACKS-HENCHMEN.location.marketLog") });
  await ledgerBox.locator("summary").click();
  // The three kinds that once showed a raw key are read first.
  const named = (kind) => ["ventureCancelled", "ventureLeft", "ventureStay"].includes(kind);
  for (const { kind, key, note } of [...rows.filter((r) => named(r.kind)), ...rows.filter((r) => !named(r.kind))]) {
    const shown = ledgerBox.locator("tr").filter({ hasText: note });
    await expect(shown, `the ledger row of kind ${kind}`).toContainText(label(key));
  }
  const settled = rows.find((row) => row.kind === "ventureStay");
  // The day reads as every other past date does (lib `dateLabel`: a month and day), never the old lower-case day count.
  const settledRow = ledgerBox.locator("tr").filter({ hasText: settled.note });
  await expect(settledRow).toContainText(/\d/);
  await expect(settledRow).not.toContainText(/\bday \d+/);

  // Trade tab: the trader's history holds the withdrawn day, the leaving and the settled stay, and its net sums what they paid.
  await tab(sheet, "trade");
  const history = sheet.locator('[data-tab="trade"] details').filter({ hasText: label("ACKS-MARKETS.history.header") });
  await expect(history.locator("summary")).toHaveText(`${label("ACKS-MARKETS.history.header")} (3) · ${label("ACKS-MARKETS.history.net")} ${net} gp`);
  await history.locator("summary").click();
  for (const kind of ["ventureCancelled", "ventureLeft", "ventureStay"]) {
    const row = rows.find((r) => r.kind === kind);
    await expect(history.locator("tr").filter({ hasText: row.note }), `the trader's history row of kind ${kind}`).toContainText(label(row.key));
  }
  await expect(history.locator("tr").filter({ hasText: settled.note })).toContainText(`-${stay}`);

  // Reading the sheet changed nothing: the stay's row is stored as it was made.
  await stored(judge, market.uuid, `system.market.marketLog.${rows.indexOf(settled)}.gp`).toBe(-stay);
  await shut(sheet);
});
