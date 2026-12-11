/**
 * The press of the community dinosaurs' post: read its mapped rows and put the
 * records in the staging store, as `arb/press.mjs` does for the Arbrethil
 * posts. Everything it touches arrives as an argument (the posts, the store,
 * a post's map rows), so it holds no Foundry and no address.
 */
import { normaliseBody } from "../arb/body.mjs";
import { extractCreatures, pdMapDigest } from "./extract.mjs";

/**
 * Press the posts in hand.
 *
 * @param {object} o
 * @param {{put: function(string, {records: object[], refused: object[], map: string}): Promise<object>}} o.store
 * @param {{slug: string, body: string}[]} o.posts
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug
 * @returns {Promise<{held: string[], refused: {slug: string, id: string, reason: string}[]}>}
 */
export async function pressPdPosts({ store, posts, mapOf = () => [] }) {
  const out = { held: [], refused: [] };
  for (const { slug, body } of posts) {
    const rows = mapOf(slug) ?? [];
    const { records, refused } = extractCreatures(normaliseBody(body), rows, slug);
    await store.put(slug, { records, refused, map: pdMapDigest(rows) });
    out.held.push(slug);
    for (const r of refused) out.refused.push({ slug, ...r });
  }
  return out;
}
