/**
 * Reading a post's data as it arrives: the JSON the blog serves for one post,
 * pasted or loaded from a saved file. What arrives is untrusted data:
 * `readPost` checks its shape and keeps only strings of a bounded size, and
 * nothing here runs or inserts it.
 */
import { postOf } from "./posts.mjs";

/** The longest post body, in characters, that is read; a longer one is refused. */
const MAX_BODY_CHARS = 1_000_000;

/** The longest pasted text or saved file, in characters or bytes, the importer reads. */
export const MAX_POST_BYTES = 8_000_000;

/**
 * One post from its raw data's text. The JSON is taken from the text's first
 * brace to its last, so what a viewer adds around it is left out, and parsed as
 * data. It is a post when it names a registered slug and holds a string
 * `body_html` of a bounded size.
 *
 * @param {string} text
 * @returns {{slug: string, body: string}|null} null when the text is not a registered post's data
 */
export function readPost(text) {
  if (text.length > MAX_POST_BYTES) return null;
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
