/**
 * Reading a post's data as it arrives: the JSON the blog serves for one post,
 * pasted or loaded from a saved file, or a select-all copy of Firefox's JSON
 * viewer, whose JSON tab shows the same data as a tree. What arrives is
 * untrusted data: `readPost` checks its shape and keeps only strings of a
 * bounded size, and nothing here runs or inserts it.
 */
import { postOf } from "./posts.mjs";

/** The longest post body, in characters, that is read; a longer one is refused. */
const MAX_BODY_CHARS = 1_000_000;

/** The longest pasted text or saved file, in characters or bytes, the importer reads. */
export const MAX_POST_BYTES = 8_000_000;

/**
 * The length past which Firefox's JSON tab shows a string it has not opened
 * cut short: about half of this from each end, joined by an ellipsis unless a
 * link meets the cut, so the whole string is not on the page and cannot be
 * copied from it. A shown body no longer than this and the ellipsis is taken
 * as cut whatever it holds: no post's body is that short.
 */
const VIEWER_CROP = 250;

/** One post's data as the blog serves it, taken from the text's first brace to its last. */
function servedPost(text) {
  let json;
  try {
    json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  const post = typeof json?.slug === "string" ? postOf(json.slug) : null;
  if (!post || typeof json.body_html !== "string" || json.body_html.length > MAX_BODY_CHARS) return null;
  return { slug: post.slug, body: json.body_html };
}

/** The character each one-letter escape of the viewer's string form stands for. */
const ESCAPED = Object.freeze({ "\\": "\\", '"': '"', t: "\t", n: "\n", r: "\r" });

/** One escape of the viewer's string form, or a backslash that starts none (group 4 empty). */
const ESCAPE = /\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|([\\"tnr]))?/g;

/**
 * A string as the JSON tab shows it, read back. The viewer quotes a string
 * with `"`, or with `'` or a backtick when the string holds a `"` and not that
 * quote, so only `"` is ever escaped inside; a backslash, tab, line break and
 * every invisible character is escaped, a code point as `\uXXXX` or `\u{X}`.
 *
 * @param {string} shown
 * @returns {string|null} null when `shown` is not such a string
 */
function unquote(shown) {
  const quote = shown[0];
  if (shown.length < 2 || !"\"'`".includes(quote) || shown.at(-1) !== quote) return null;
  const inner = shown.slice(1, -1);
  if (inner.replace(ESCAPE, "").includes(quote)) return null;
  let broken = false;
  const text = inner.replace(ESCAPE, (all, point, unit, letter) => {
    if (letter) return ESCAPED[letter];
    if (unit) return String.fromCharCode(parseInt(unit, 16));
    const code = point ? parseInt(point, 16) : NaN;
    if (code <= 0x10ffff) return String.fromCodePoint(code);
    broken = true;
    return "";
  });
  return broken ? null : text;
}

/**
 * One post from a copy of Firefox's JSON tab. A row copies as its key, a tab
 * and its value, and a nested row's depth is lost, so the post is the one
 * `slug` row naming a registered post and the one `body_html` row. A body cut
 * short by the viewer is answered as `shortened`, never read.
 */
function viewerPost(text) {
  const slugs = new Set();
  const bodies = [];
  for (const line of text.split(/\r\n?|\n/)) {
    const row = /^(slug|body_html)\t(.*)$/.exec(line);
    if (!row) continue;
    const shown = row[2].trimEnd();
    if (row[1] === "body_html") bodies.push(shown);
    else {
      const post = postOf(unquote(shown) ?? "");
      if (post) slugs.add(post.slug);
    }
  }
  if (slugs.size !== 1 || bodies.length !== 1) return null;
  const [slug] = slugs;
  const [shown] = bodies;
  if (shown.length <= VIEWER_CROP + 1) return { slug, shortened: true };
  const body = unquote(shown);
  if (body === null || body.length > MAX_BODY_CHARS) return null;
  return { slug, body };
}

/**
 * One post from its data's text: the JSON the blog serves, with whatever a
 * viewer adds around it, or a copy of Firefox's JSON tab. It is a post when it
 * names a registered slug and holds a body string of a bounded size.
 *
 * @param {string} text
 * @returns {{slug: string, body: string}|{slug: string, shortened: true}|null} `shortened` when the copy holds the post with its body cut short; null when the text is not a registered post's data
 */
export function readPost(text) {
  if (typeof text !== "string" || text.length > MAX_POST_BYTES) return null;
  return servedPost(text) ?? viewerPost(text);
}
