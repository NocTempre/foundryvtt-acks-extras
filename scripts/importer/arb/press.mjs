/**
 * The press: fetch each post, read its mapped rows, and put the records in the
 * staging store. Everything it touches arrives as an argument (the fetch, the
 * store, a post's map rows), so it holds no Foundry and no address. A post that
 * cannot be fetched writes nothing and leaves what the store holds for it; a
 * missing source stops the press before any request.
 */
import { ARB_POSTS } from "./posts.mjs";
import { normaliseBody } from "./body.mjs";
import { extractPost, mapDigest } from "./extract.mjs";

/**
 * Press the posts.
 *
 * @param {object} o
 * @param {{put: function(string, {records: object[], refused: object[], map: string}): Promise<object>}} o.store
 * @param {function(string): Promise<{body: string}>} o.fetchPost
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug (the shipped map's, `cookbookPostRows`); none by default, so a press that is given none stores no records
 * @param {{slug: string}[]} [o.posts]
 * @returns {Promise<{error: string|null, held: string[], unreachable: {slug: string, kind: string}[], refused: {slug: string, id: string, reason: string}[]}>}
 *   `error` is `nosource` when no source is set (nothing was requested or
 *   written); `held` the slugs now in the store; `unreachable` the posts that
 *   gave no usable body; `refused` the rows whose section did not read
 */
export async function pressPosts({ store, fetchPost, mapOf = () => [], posts = ARB_POSTS }) {
  const out = { error: null, held: [], unreachable: [], refused: [] };
  for (const { slug } of posts) {
    let fetched;
    try {
      fetched = await fetchPost(slug);
    } catch (error) {
      if (error?.kind === "nosource") return { ...out, error: "nosource" };
      out.unreachable.push({ slug, kind: error?.kind ?? "unreachable" });
      continue;
    }
    const rows = mapOf(slug) ?? [];
    const { records, refused } = extractPost(normaliseBody(fetched.body), rows, slug);
    await store.put(slug, { records, refused, map: mapDigest(rows) });
    out.held.push(slug);
    for (const r of refused) out.refused.push({ slug, ...r });
  }
  return out;
}

/**
 * A post's state for the panel. A failed press shows `unreachable` until the
 * next press; otherwise the stored entry decides: none is `notfetched`, one
 * made from other map rows than this build's is `stale` (fetch again), one with
 * refused rows is `partchanged`, and any other is `held`.
 *
 * @param {object} o
 * @param {{map: string, refused?: string[]}|null} o.entry what the store holds for the post
 * @param {string} o.map the digest of the post's map rows in this build
 * @param {boolean} [o.failed] the last press could not reach the post
 * @returns {"notfetched"|"held"|"stale"|"partchanged"|"unreachable"}
 */
export function postState({ entry, map, failed = false }) {
  if (failed) return "unreachable";
  if (!entry) return "notfetched";
  if (entry.map !== map) return "stale";
  return entry.refused?.length ? "partchanged" : "held";
}
