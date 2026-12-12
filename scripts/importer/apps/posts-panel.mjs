/* global game, ui */
/**
 * The posts band of Manage imports → Books: a group for each web source
 * (`post-sources.mjs`), the Arbrethil class variants' posts and the Pedantic
 * Demography dinosaurs' post, each post a line with its linked title, its Get
 * link and its state (none where the seat may not read the pointers' journal,
 * since a held post would read as not held). Get opens the post's raw data in a browser tab; the Judge
 * copies it and pastes it into the band's one box, or saves it and loads or
 * drops the file, and the post's slug says which source it is. A seat that is
 * not a GM sees the links and the states, no controls.
 *
 * The blog answers no cross-site request, so the Judge's own browser carries
 * each post over. Whatever arrives is untrusted data: `post-data.mjs` validates
 * its shape, and each source's press reads it as inert text, so nothing from a blog
 * is ever run or inserted into the page. The band holds nothing of its own: the
 * states are the staging store's (`postState`).
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { ARB_SOURCE } from "../arb/posts.mjs";
import { PD_SOURCE } from "../pd/posts.mjs";
import { POST_SOURCES, sourceOfPost } from "../post-sources.mjs";
import { readPost, MAX_POST_BYTES } from "../arb/post-data.mjs";
import { mapDigest } from "../arb/extract.mjs";
import { pressPosts, postState } from "../arb/press.mjs";
import { pdMapDigest } from "../pd/extract.mjs";
import { pressPdPosts } from "../pd/press.mjs";
import { worldStagingStore } from "../staging.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const TEXT_PREFIX = `${LANG_PREFIX}.posts`;
const loc = makeLoc(TEXT_PREFIX);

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

/** What each source's posts are read with: the digest its map rows are held under, and its press. */
const SOURCE_PARTS = Object.freeze({
  [ARB_SOURCE]: { digest: mapDigest, press: pressPosts },
  [PD_SOURCE]: { digest: pdMapDigest, press: pressPdPosts },
});

/**
 * What the template draws: a group per source, headed by the blog's name and
 * its author, and a line per post.
 *
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug
 * @param {{entry: function(string): object|null, canWrite: boolean, unseen: boolean}} [o.posts] the staging store
 * @returns {{canFetch: boolean, groups: {source: string, label: string, tip: string, thanks: string, blogUrl: string, subscribeUrl: string, rows: object[]}[]}}
 */
export function postsContext({ mapOf = () => [], posts = worldStore() } = {}) {
  return {
    canFetch: !!game.user?.isGM,
    groups: POST_SOURCES.map(({ source, blog, credit, origin, subscribe, posts: list }) => ({
      source,
      label: loc("group", { blog, credit }),
      tip: loc("sourceTip", { credit }),
      thanks: loc("thanks", { credit }),
      blogUrl: origin,
      subscribeUrl: subscribe,
      rows: list.map((post) => {
        const state = posts.unseen ? null : postState({ entry: posts.entry(post.slug), map: SOURCE_PARTS[source].digest(mapOf(post.slug) ?? []) });
        return { slug: post.slug, title: post.title, url: post.url, linkTip: loc("linkTip", { credit: post.credit }), dataUrl: game.user?.isGM ? post.dataUrl : "", dataTip: loc("dataTip", { credit: post.credit }), dataLabel: loc("dataLabel", { post: post.title }), readLabel: loc("readLabel", { post: post.title }), state: state && loc(`state.${state}`), chip: state && CHIP[state], tip: state && loc(`stateTip.${state}`) };
      }),
    })),
  };
}

/** A notice's text, led by the module id the way every importer notice is. */
const say = (text) => `${MODULE_ID} | ${text}`;

/** Hold the posts in hand, each through its source's press, and say what was held and which parts of a post changed. */
async function holdPosts(posts, mapOf) {
  const result = { held: [], refused: [] };
  for (const { source } of POST_SOURCES) {
    const mine = posts.filter((p) => sourceOfPost(p.slug) === source);
    if (!mine.length) continue;
    const pressed = await SOURCE_PARTS[source].press({ store: worldStore(), posts: mine, mapOf });
    result.held.push(...pressed.held);
    result.refused.push(...pressed.refused);
  }
  ui.notifications.info(say(loc("noticeHeld", { count: result.held.length })));
  if (result.refused.length) {
    const lines = POST_SOURCES.flatMap((s) => s.posts).map((p) => ({ p, rows: result.refused.filter((r) => r.slug === p.slug) })).filter((x) => x.rows.length);
    notifyGuidance("warn", say(lines.map(({ p, rows }) => loc("noticeRefused", { post: p.title, rows: rows.map((r) => r.id).join(", ") })).join(" ")));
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
 * @returns {Promise<object|null>} the presses' answer, or null when no file held a post
 */
export async function loadPostFiles(files, { mapOf = () => [] } = {}) {
  const posts = new Map();
  for (const file of files) {
    const post = file.size <= MAX_POST_BYTES ? readPost(await file.text()) : null;
    if (post) posts.set(post.slug, post);
    else notifyGuidance("warn", say(loc("noticeBadFile", { name: file.name })));
  }
  return posts.size ? holdPosts([...posts.values()], mapOf) : null;
}

/**
 * Hold a post from its data as pasted text. Text that is not a post's data is
 * said in one notice and writes nothing.
 *
 * @param {string} text
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} the press's answer, or null when the text held no post
 */
export async function holdPastedPost(text, { mapOf = () => [] } = {}) {
  const post = readPost(text);
  if (post) return holdPosts([post], mapOf);
  notifyGuidance("warn", say(loc("noticeBadPaste")));
  return null;
}
