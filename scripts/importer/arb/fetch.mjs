/**
 * How the posts arrive: fetched one at a time from the source the module reads
 * them through, or handed over whole by the bookmark pressed on the blog's page
 * (a `postMessage` to the window Fetch opened, or a saved file), and the
 * address the window opens. The source is the one constant `POST_SOURCE`, an
 * address template with `{slug}`, and nothing else in the module knows it. It
 * answers with the post's JSON (its `slug`, `title` and `body_html`). With no
 * source set the fetch fails at once with its own error and no request is made.
 * Whatever a hand-over holds is untrusted data: `readPosts` checks its shape
 * and keeps only strings of a bounded size, and nothing here runs or inserts it.
 */
import { ARB_ORIGIN, ARB_POSTS, postOf } from "./posts.mjs";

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

/** The window Fetch opens when no source address is set: the blog's archive, a page on its own origin. */
export const POSTS_WINDOW_URL = `${ARB_ORIGIN}/archive`;

/** The `type` of the message and of the saved file the bookmark produces. */
export const POSTS_MESSAGE_TYPE = "acks-extras.posts";

/** The version of the message and file shape; a payload of another version is refused. */
export const POSTS_MESSAGE_VERSION = 1;

/** The name the bookmark gives its saved file. */
export const POSTS_FILE_NAME = "arbrethil-posts.json";

/** The longest post body, in characters, a hand-over may carry; a longer one is left out. */
export const MAX_BODY_CHARS = 1_000_000;

/** The longest saved file, in bytes, the importer reads. */
export const MAX_FILE_BYTES = 8_000_000;

/** The longest title or date string kept. */
const MAX_FIELD_CHARS = 500;

/**
 * The bookmark's script as a `javascript:` address, built from the post slugs.
 * Pressed on a page of the blog it fetches each post from the blog's own
 * address (same origin, so no cross-site request), keeps `slug`, `title`,
 * `body_html`, `post_date`, `updated_at` and `canonical_url`, and hands the
 * posts back: by `postMessage` to the window that opened it, or, with no
 * opener, as one downloaded file of the same object. On any other page it only
 * says which page to open. The content is public, so the message targets any
 * origin: the popup cannot know the Foundry origin. The code is percent-encoded
 * so no character in it can break the address.
 *
 * @param {string[]} slugs
 * @param {{wrongPage: string, done: string, saved: string, failed: string}} say the texts the script shows, already localised
 * @returns {string}
 */
export function bookmarkScript(slugs, say) {
  const config = { o: ARB_ORIGIN, l: slugs, t: POSTS_MESSAGE_TYPE, v: POSTS_MESSAGE_VERSION, f: POSTS_FILE_NAME, s: say };
  const code =
    `(async()=>{const c=${JSON.stringify(config)};` +
    `if(location.origin!==c.o){alert(c.s.wrongPage);return}` +
    `const p=[],b=[];for(const s of c.l){try{` +
    `const r=await fetch("/api/v1/posts/"+encodeURIComponent(s),{headers:{Accept:"application/json"}});` +
    `if(!r.ok)throw 0;const j=await r.json();` +
    `p.push({slug:j.slug,title:j.title,body_html:j.body_html,post_date:j.post_date,updated_at:j.updated_at,canonical_url:j.canonical_url})` +
    `}catch(e){b.push(s)}}` +
    `const d={type:c.t,version:c.v,posts:p};` +
    `if(window.opener&&!window.opener.closed){window.opener.postMessage(d,"*");document.title=c.s.done}` +
    `else{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(d)],{type:"application/json"}));` +
    `a.download=c.f;document.body.appendChild(a);a.click();a.remove();document.title=c.s.saved}` +
    `if(b.length)alert(c.s.failed+" "+b.join(", "))})()`;
  return `javascript:${encodeURIComponent(code)}`;
}

/**
 * Read what a hand-over holds as untrusted data. Accepted are the bookmark's
 * payload (`{type, version, posts: [...]}`) and one post's raw JSON as the blog
 * serves it. A post is kept only with a registered slug and a string
 * `body_html` of at most `MAX_BODY_CHARS`; its title is kept when it is a
 * string, else the registry's stands. Anything else about it is dropped, and a
 * second post of the same slug is dropped.
 *
 * @param {unknown} value
 * @returns {{posts: Map<string, {slug: string, title: string, body: string}>, dropped: number}|null}
 *   null when `value` is neither shape; `dropped` counts the posts left out
 */
export function readPosts(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  let list;
  if (value.type === POSTS_MESSAGE_TYPE) {
    if (value.version !== POSTS_MESSAGE_VERSION) return null;
    if (!Array.isArray(value.posts) || value.posts.length > ARB_POSTS.length) return null;
    list = value.posts;
  } else if (typeof value.slug === "string" && "body_html" in value) {
    list = [value];
  } else {
    return null;
  }
  const posts = new Map();
  let dropped = 0;
  for (const item of list) {
    const post = item && typeof item === "object" ? postOf(item.slug) : null;
    const ok = post && !posts.has(post.slug) && typeof item.body_html === "string" && item.body_html.length <= MAX_BODY_CHARS;
    if (!ok) {
      dropped++;
      continue;
    }
    const title = typeof item.title === "string" && item.title && item.title.length <= MAX_FIELD_CHARS ? item.title : post.title;
    posts.set(post.slug, { slug: post.slug, title, body: item.body_html });
  }
  return { posts, dropped };
}

/**
 * Read a window message as a hand-over from the popup Fetch opened: the sender
 * must be that popup and the blog's origin, and the data must be the bookmark's
 * payload.
 *
 * @param {{origin: string, source: unknown, data: unknown}} event
 * @param {unknown} popup the window Fetch opened
 * @returns {ReturnType<typeof readPosts>} null for any message that is not that hand-over
 */
export function readPostsMessage(event, popup) {
  if (!popup || event?.source !== popup || event.origin !== ARB_ORIGIN) return null;
  if (event.data?.type !== POSTS_MESSAGE_TYPE) return null;
  return readPosts(event.data);
}

/**
 * A press that takes the posts from a set already in hand (a hand-over or a
 * saved file) instead of a source address: the `fetchPost` the press reads
 * through. A slug the set lacks gives `PostFetchError("unreachable")`.
 *
 * @param {Map<string, {slug: string, title: string, body: string}>} posts
 * @returns {typeof fetchPost}
 */
export const fetchFromSet = (posts) => async (slug) => {
  const post = posts.get(slug);
  if (!post) throw new PostFetchError("unreachable", slug, "absent");
  return post;
};
