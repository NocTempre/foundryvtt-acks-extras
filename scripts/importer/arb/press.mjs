/**
 * The press: read the mapped rows of each post in hand and put the records in
 * the staging store. Everything it touches arrives as an argument (the posts,
 * the store, a post's map rows), so it holds no Foundry and no address.
 */
import { normaliseBody } from "./body.mjs";
import { extractPost, mapDigest } from "./extract.mjs";

/**
 * Press the posts in hand.
 *
 * @param {object} o
 * @param {{put: function(string, {records: object[], refused: object[], map: string}): Promise<object>}} o.store
 * @param {{slug: string, body: string}[]} o.posts
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug (the shipped map's, `cookbookPostRows`); none by default, so a press that is given none stores no records
 * @returns {Promise<{held: string[], refused: {slug: string, id: string, reason: string}[]}>}
 *   `held` the slugs now in the store; `refused` the rows whose section did not read
 */
export async function pressPosts({ store, posts, mapOf = () => [] }) {
  const out = { held: [], refused: [] };
  for (const { slug, body } of posts) {
    const rows = mapOf(slug) ?? [];
    const { records, refused } = extractPost(normaliseBody(body), rows, slug);
    await store.put(slug, { records, refused, map: mapDigest(rows) });
    out.held.push(slug);
    for (const r of refused) out.refused.push({ slug, ...r });
  }
  return out;
}

/**
 * A post's state for the panel, from what the store holds: nothing is
 * `notfetched`, an entry made from other map rows than this build's is `stale`
 * (get it again), one with refused rows is `partchanged`, and any other is
 * `held`.
 *
 * @param {object} o
 * @param {{map: string, refused?: string[]}|null} o.entry what the store holds for the post
 * @param {string} o.map the digest of the post's map rows in this build
 * @returns {"notfetched"|"held"|"stale"|"partchanged"}
 */
export function postState({ entry, map }) {
  if (!entry) return "notfetched";
  if (entry.map !== map) return "stale";
  return entry.refused?.length ? "partchanged" : "held";
}
