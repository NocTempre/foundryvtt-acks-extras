// @ts-check
/**
 * Importing runtime: what the community posts' steps read of the staging records (`staging.mjs`), each post's file
 * asked for once, and what a Judge is told of a post the world holds whose file is not on the server.
 */
import { MODULE_ID } from "../constants.mjs";
import { notifyFault } from "../../lib/notify.mjs";
import { notice, said } from "../notice.mjs";
import { worldStagingStore } from "../staging.mjs";
import { cookbookPostRows } from "./state.mjs";

/**
 * The records of every post of a source that has a map: `held` those read, in the source's order, `unfetched` how many
 * this world never brought in, `gone` the titles of those it did whose file is missing or is not the one it saved.
 * @template {{slug: string, title: string}} P
 * @param {string} source
 * @param {readonly P[]} posts
 * @returns {Promise<{held: {post: P, rows: object[], records: object[]}[], unfetched: number, gone: string[]}>}
 */
export async function readHeldPosts(source, posts) {
  const store = worldStagingStore();
  /** @type {{post: P, rows: object[], records: object[]}[]} */
  const held = [];
  /** @type {string[]} */
  const gone = [];
  let unfetched = 0;
  for (const post of posts) {
    const rows = /** @type {object[]} */ (cookbookPostRows(source, post.slug));
    if (!rows.length) continue;
    if (!store.entry(post.slug)) {
      unfetched++;
      continue;
    }
    try {
      held.push({ post, rows, records: await store.records(post.slug) });
    } catch (error) {
      console.warn(`${MODULE_ID} | the saved records of ${post.slug} were not read`, error);
      gone.push(post.title);
    }
  }
  return { held, unfetched, gone };
}

/**
 * Names the posts whose file is gone: in a notice where another post was read, else as the error the step ends on, so
 * a step that could read none is no step done.
 * @param {{held: unknown[], gone: string[]}} read `readHeldPosts`' answer
 * @returns {void}
 */
export function tellGonePosts({ held, gone }) {
  if (!gone.length) return;
  const words = { posts: gone.join("; ") };
  if (!held.length) throw new Error(said("postsGone", words));
  notifyFault("warn", notice("postsGone", words));
}
