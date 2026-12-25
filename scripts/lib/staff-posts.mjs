// @ts-check
/**
 * Posts a body has to fill, each an inventory socket of the people who hold it,
 * with how many it has against how many it needs.
 */
import { socketListView } from "./document-socket.mjs";

/** @typedef {{id: string, name: string, need: number | null}} Post `need` is null where any number will do */
/** @typedef {import("./document-socket.mjs").LinkRow & {quantity: number}} Holder */

/** The heads in a list of holders. */
const headsIn = (/** @type {{quantity: number}[]} */ holders) => holders.reduce((n, { quantity }) => n + quantity, 0);

/**
 * One post as `templates/lib/bucket.hbs` draws it.
 * @param {Post} post
 * @param {Holder[]} holders
 * @param {{editable: boolean, hint: string, icon: string, headText: (have: number, need: number | null) => string}} how
 */
export function postView(post, holders, { editable, hint, icon, headText }) {
  const rows = holders.map(({ quantity, ...row }) => ({ ...row, qtyText: quantity === 1 ? "" : `×${quantity}` }));
  return { ...socketListView({ key: post.id, legend: post.name, icon, hint, editable, listed: true, rows }), head: { status: "count", text: headText(headsIn(holders), post.need), tip: "" } };
}
