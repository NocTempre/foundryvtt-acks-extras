/* global game, ui */
/**
 * The posts band of Manage imports → Books: one source row for the Arbrethil
 * class variants, one Fetch button that presses all seven posts, and a line per
 * post with its linked title and its state. A seat that is not a GM sees the
 * links and the states, no button. The band holds nothing of its own: the
 * states are the staging store's (`postState`), and the one session fact, that
 * the last press could not reach a post, is kept here until the next press.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { ARB_POSTS, ARB_CREDIT } from "../arb/posts.mjs";
import { fetchPost } from "../arb/fetch.mjs";
import { mapDigest } from "../arb/extract.mjs";
import { pressPosts, postState } from "../arb/press.mjs";
import { worldStagingStore } from "../staging.mjs";

const loc = (key, data) => (data ? game.i18n.format(`${LANG_PREFIX}.posts.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.posts.${key}`));

/** The posts the last press could not reach, by slug. */
const failed = new Set();

/** The world's store, made on first use. */
let store = null;
const worldStore = () => (store ??= worldStagingStore());

/** The chip class of each state, the Books tab's own tag styles. */
const CHIP = Object.freeze({
  notfetched: "acks-tag--ghost",
  held: "acks-tag--solid",
  stale: "acks-extras-importer-tag-stale",
  partchanged: "acks-extras-importer-tag-stale",
  unreachable: "acks-tag--danger",
});

/**
 * What the template draws: the source row and a line per post.
 *
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug
 * @param {{entry: function(string): object|null, canWrite: boolean}} [o.posts] the staging store
 * @returns {{label: string, tip: string, canFetch: boolean, rows: object[]}}
 */
export function postsContext({ mapOf = () => [], posts = worldStore() } = {}) {
  return {
    label: loc("label"),
    tip: loc("sourceTip", { credit: ARB_CREDIT }),
    canFetch: !!game.user?.isGM,
    rows: ARB_POSTS.map((post) => {
      const state = postState({ entry: posts.entry(post.slug), map: mapDigest(mapOf(post.slug) ?? []), failed: failed.has(post.slug) });
      return { slug: post.slug, title: post.title, url: post.url, linkTip: loc("linkTip", { credit: post.credit }), state: loc(`state.${state}`), chip: CHIP[state], tip: loc(`stateTip.${state}`) };
    }),
  };
}

/** A notice's text, led by the module id the way every importer notice is. */
const say = (text) => `${MODULE_ID} | ${text}`;

/**
 * The Fetch press: fetch the seven posts, store what they read, and say what
 * happened in at most three notices (what is held, what could not be reached,
 * what changed on the page). With no source set it says that alone and writes
 * nothing.
 *
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @param {typeof fetchPost} [o.fetch]
 * @returns {Promise<object>} `pressPosts`' answer
 */
export async function fetchPosts({ mapOf = () => [], fetch: fetchOne = fetchPost } = {}) {
  const result = await pressPosts({ store: worldStore(), fetchPost: fetchOne, mapOf });
  failed.clear();
  if (result.error === "nosource") {
    ui.notifications.warn(say(loc("noticeNoSource")));
    return result;
  }
  for (const { slug } of result.unreachable) failed.add(slug);
  if (result.held.length) ui.notifications.info(say(loc("noticeHeld", { count: result.held.length, total: ARB_POSTS.length })));
  if (result.unreachable.length) ui.notifications.warn(say(loc("noticeUnreachable", { count: result.unreachable.length })));
  if (result.refused.length) {
    const lines = ARB_POSTS.map((p) => ({ p, rows: result.refused.filter((r) => r.slug === p.slug) })).filter((x) => x.rows.length);
    ui.notifications.warn(say(lines.map(({ p, rows }) => loc("noticeRefused", { post: p.title, rows: rows.map((r) => r.id).join(", ") })).join(" ")));
  }
  return result;
}
