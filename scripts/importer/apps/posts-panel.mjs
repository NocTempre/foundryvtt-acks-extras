/* global game, ui */
/**
 * The posts band of Manage imports → Books: the Arbrethil class variants' seven
 * posts, a line each with its linked title, its Get link and its state. Get
 * opens the post's raw data in a browser tab; the Judge copies it and pastes it
 * into the band's box, or saves it and loads or drops the file. A seat that is
 * not a GM sees the links and the states, no controls.
 *
 * The blog answers no cross-site request, so the Judge's own browser carries
 * each post over. Whatever arrives is untrusted data: `post-data.mjs` validates
 * its shape, and `pressPosts` reads it as inert text, so nothing from the blog
 * is ever run or inserted into the page. The band holds nothing of its own: the
 * states are the staging store's (`postState`).
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { ARB_POSTS, ARB_CREDIT, ARB_ORIGIN, ARB_SUBSCRIBE } from "../arb/posts.mjs";
import { readPost, MAX_POST_BYTES } from "../arb/post-data.mjs";
import { mapDigest } from "../arb/extract.mjs";
import { pressPosts, postState } from "../arb/press.mjs";
import { worldStagingStore } from "../staging.mjs";

const loc = (key, data) => (data ? game.i18n.format(`${LANG_PREFIX}.posts.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.posts.${key}`));

/** The world's store, made on first use. */
let store = null;
const worldStore = () => (store ??= worldStagingStore());

/** The chip class of each state, the Books tab's own tag styles. */
const CHIP = Object.freeze({
  notfetched: "acks-tag--ghost",
  held: "acks-tag--solid",
  stale: "acks-extras-importer-tag-stale",
  partchanged: "acks-extras-importer-tag-stale",
});

/**
 * What the template draws: the source row and a line per post.
 *
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug
 * @param {{entry: function(string): object|null, canWrite: boolean}} [o.posts] the staging store
 * @returns {{label: string, tip: string, thanks: string, blogUrl: string, subscribeUrl: string, canFetch: boolean, rows: object[]}}
 */
export function postsContext({ mapOf = () => [], posts = worldStore() } = {}) {
  return {
    label: loc("label"),
    tip: loc("sourceTip", { credit: ARB_CREDIT }),
    thanks: loc("thanks", { credit: ARB_CREDIT }),
    blogUrl: ARB_ORIGIN,
    subscribeUrl: ARB_SUBSCRIBE,
    canFetch: !!game.user?.isGM,
    rows: ARB_POSTS.map((post) => {
      const state = postState({ entry: posts.entry(post.slug), map: mapDigest(mapOf(post.slug) ?? []) });
      return { slug: post.slug, title: post.title, url: post.url, linkTip: loc("linkTip", { credit: post.credit }), dataUrl: game.user?.isGM ? post.dataUrl : "", dataTip: loc("dataTip", { credit: post.credit }), dataLabel: loc("dataLabel", { post: post.title }), readLabel: loc("readLabel", { post: post.title }), state: loc(`state.${state}`), chip: CHIP[state], tip: loc(`stateTip.${state}`) };
    }),
  };
}

/** A notice's text, led by the module id the way every importer notice is. */
const say = (text) => `${MODULE_ID} | ${text}`;

/** Hold the posts in hand, and say what was held and which parts of a post changed. */
async function holdPosts(posts, mapOf) {
  const result = await pressPosts({ store: worldStore(), posts, mapOf });
  ui.notifications.info(say(loc("noticeHeld", { count: result.held.length })));
  if (result.refused.length) {
    const lines = ARB_POSTS.map((p) => ({ p, rows: result.refused.filter((r) => r.slug === p.slug) })).filter((x) => x.rows.length);
    ui.notifications.warn(say(lines.map(({ p, rows }) => loc("noticeRefused", { post: p.title, rows: rows.map((r) => r.id).join(", ") })).join(" ")));
  }
  return result;
}

/**
 * Hold saved files of posts' raw data. The posts of all the files are held
 * together, a later file's post replacing an earlier one's; a file that is not
 * a post's data is named in one notice and the rest still load.
 *
 * @param {File[]} files
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} `pressPosts`' answer, or null when no file held a post
 */
export async function loadPostFiles(files, { mapOf = () => [] } = {}) {
  const posts = new Map();
  for (const file of files) {
    const post = file.size <= MAX_POST_BYTES ? readPost(await file.text()) : null;
    if (post?.body) posts.set(post.slug, post);
    else ui.notifications.warn(say(loc("noticeBadFile", { name: file.name })));
  }
  return posts.size ? holdPosts([...posts.values()], mapOf) : null;
}

/**
 * Hold a post from its data as pasted text. Text that is not a post's data, or
 * holds the post with its body cut short, is said in one notice and writes
 * nothing.
 *
 * @param {string} text
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} `pressPosts`' answer, or null when the text held no post
 */
export async function holdPastedPost(text, { mapOf = () => [] } = {}) {
  const post = readPost(text);
  if (post?.body) return holdPosts([post], mapOf);
  ui.notifications.warn(say(loc(post?.shortened ? "noticeShortPaste" : "noticeBadPaste")));
  return null;
}
