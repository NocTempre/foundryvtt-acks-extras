/**
 * The web sources the importer reads posts from, one row per blog: its source
 * id, its own name, credit, origin, subscribe address and posts (`arb/posts.mjs`,
 * `pd/posts.mjs`). A post's slug names it across every source, so a pasted or
 * saved post is placed by its slug alone; `postOf` answers with the source it
 * belongs to. Nothing here reads a post.
 */
import { ARB_CREDIT, ARB_ORIGIN, ARB_POSTS, ARB_PUBLICATION, ARB_SOURCE, ARB_SUBSCRIBE } from "./arb/posts.mjs";
import { PD_CREDIT, PD_ORIGIN, PD_POSTS, PD_PUBLICATION, PD_SOURCE, PD_SUBSCRIBE } from "./pd/posts.mjs";

/** Each source, in the order the panel lists them: `{source, blog, credit, origin, subscribe, posts}`. */
export const POST_SOURCES = Object.freeze([
  Object.freeze({ source: ARB_SOURCE, blog: ARB_PUBLICATION, credit: ARB_CREDIT, origin: ARB_ORIGIN, subscribe: ARB_SUBSCRIBE, posts: ARB_POSTS }),
  Object.freeze({ source: PD_SOURCE, blog: PD_PUBLICATION, credit: PD_CREDIT, origin: PD_ORIGIN, subscribe: PD_SUBSCRIBE, posts: PD_POSTS }),
]);

/** The source ids, in the panel's order. */
export const POST_SOURCE_IDS = Object.freeze(POST_SOURCES.map((s) => s.source));

/**
 * The post a slug names, with the id of its source, or null.
 * @param {string} slug
 * @returns {{slug: string, title: string, url: string, dataUrl: string, credit: string, folder: string, source: string}|null}
 */
export function postOf(slug) {
  for (const { source, posts } of POST_SOURCES) {
    const post = posts.find((p) => p.slug === slug);
    if (post) return { ...post, source };
  }
  return null;
}

/** The source id of the post a slug names, or null. */
export const sourceOfPost = (slug) => postOf(slug)?.source ?? null;
