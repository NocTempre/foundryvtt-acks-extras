/**
 * Fetching one post's body from the source the module reads the posts through.
 * The source is the one constant `POST_SOURCE`, an address template with
 * `{slug}`, and nothing else in the module knows it. It answers with the post's
 * JSON (its `slug`, `title` and `body_html`). With no source set the fetch fails
 * at once with its own error and no request is made, so a press says one plain
 * line and writes nothing.
 */
import { postOf } from "./posts.mjs";

/**
 * The address template the posts are fetched from, `{slug}` standing for a
 * post's slug. Empty until the source is chosen.
 */
export const POST_SOURCE = "";

/** How long one request may take, in milliseconds. */
export const FETCH_TIMEOUT_MS = 20000;

/**
 * A fetch that did not give a post. `kind` is `nosource` (no source is set),
 * `unknown` (the slug is no registered post), `unreachable` (no answer, a bad
 * status or too slow), `notjson` (the answer is not a post's JSON) or
 * `wrongpost` (the answer names another post).
 */
export class PostFetchError extends Error {
  constructor(kind, slug, detail = "") {
    super(`${slug}: ${kind}${detail ? ` (${detail})` : ""}`);
    this.name = "PostFetchError";
    this.kind = kind;
    this.slug = slug;
  }
}

/**
 * Fetch one registered post.
 *
 * @param {string} slug
 * @param {object} [o]
 * @param {string} [o.source] the address template, `POST_SOURCE` by default
 * @param {typeof fetch} [o.fetchImpl]
 * @param {number} [o.timeoutMs]
 * @returns {Promise<{slug: string, title: string, body: string}>} the post's title and its `body_html`
 * @throws {PostFetchError}
 */
export async function fetchPost(slug, { source = POST_SOURCE, fetchImpl = (...args) => globalThis.fetch(...args), timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const post = postOf(slug);
  if (!post) throw new PostFetchError("unknown", slug);
  if (typeof source !== "string" || !source.trim()) throw new PostFetchError("nosource", slug);
  const url = source.replaceAll("{slug}", encodeURIComponent(slug));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let json;
  try {
    const resp = await fetchImpl(url, { signal: abort.signal, headers: { Accept: "application/json" } });
    if (!resp?.ok) throw new PostFetchError("unreachable", slug, String(resp?.status ?? "no answer"));
    try {
      json = await resp.json();
    } catch {
      throw new PostFetchError("notjson", slug);
    }
  } catch (error) {
    if (error instanceof PostFetchError) throw error;
    throw new PostFetchError("unreachable", slug, error?.name === "AbortError" ? "timeout" : "");
  } finally {
    clearTimeout(timer);
  }
  if (!json || typeof json !== "object" || typeof json.body_html !== "string") throw new PostFetchError("notjson", slug);
  if (json.slug !== slug) throw new PostFetchError("wrongpost", slug);
  return { slug, title: typeof json.title === "string" && json.title ? json.title : post.title, body: json.body_html };
}
