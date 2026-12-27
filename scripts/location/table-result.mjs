// @ts-check
/**
 * What a RollTable gives for a total, told apart into what the table's players
 * read, what is hidden from them, and the documents it hands out.
 */
import { htmlText, stripSecrets } from "../lib/secrets.mjs";

/** @typedef {{text: string, secret: string, goods: {uuid: string, name: string}[], row?: number}} TableAnswer `row` is the first number of the row met, `secret` is the whole text where some of it is hidden from players */

/**
 * What a table gives for a total, read at the table's nearest end where the total falls outside it.
 * @param {RollTable.Stored | null} table
 * @param {number} total
 * @returns {TableAnswer}
 */
export function resultsAt(table, total) {
  const rows = table?.results.contents ?? [];
  if (!rows.length) return { text: "", secret: "", goods: [] };
  const at = Math.min(Math.max(total, Math.min(...rows.map((r) => r.range[0]))), Math.max(...rows.map((r) => r.range[1])));
  const met = rows.filter((r) => r.range[0] <= at && at <= r.range[1]);
  const goods = met.flatMap((r) => (r.documentUuid ? [{ uuid: r.documentUuid, name: r.name }] : []));
  const html = met.filter((r) => !r.documentUuid).map((r) => r.description || r.name).join(" ");
  const text = htmlText(stripSecrets(html));
  const whole = htmlText(html);
  return { text, secret: whole === text ? "" : whole, goods, ...(met[0] ? { row: met[0].range[0] } : {}) };
}
