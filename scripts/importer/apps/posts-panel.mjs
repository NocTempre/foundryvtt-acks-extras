/* global game, ui, window */
/**
 * The posts band of Manage imports → Books: the Arbrethil class variants' seven
 * posts, a line each with its linked title, its Get link and its state. Get
 * opens the post's raw data in a browser tab; the Judge copies it and pastes it
 * into the band's box, or saves it and loads or drops the file. A seat that is
 * not a GM sees the links and the states, no controls.
 *
 * All seven at once is a browser's extra: with a source address set, Fetch
 * requests the posts from it; with none, Fetch opens the blog in a tab and waits
 * for the bookmark pressed there to hand the posts back by `postMessage`. Whatever arrives is untrusted data:
 * `fetch.mjs` validates its shape, and `pressPosts` reads it as inert text, so
 * nothing from the blog is ever run or inserted into the page. The band holds
 * nothing of its own: the states are the staging store's (`postState`); the
 * session facts, that the last press could not reach a post and that a window
 * is awaited, are kept here.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { ARB_POSTS, ARB_CREDIT } from "../arb/posts.mjs";
import { fetchPost, fetchFromSet, bookmarkScript, readPosts, readPostsMessage, POSTS_WINDOW_URL, MAX_FILE_BYTES } from "../arb/fetch.mjs";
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
 * @param {boolean} [o.busy] another job of the window is running
 * @returns {{label: string, tip: string, canFetch: boolean, waiting: boolean, fetchOff: boolean, bookmark: string, bookmarkTip: string, rows: object[]}}
 */
export function postsContext({ mapOf = () => [], posts = worldStore(), busy = false } = {}) {
  return {
    label: loc("label"),
    tip: loc("sourceTip", { credit: ARB_CREDIT }),
    canFetch: !!game.user?.isGM,
    waiting: !!waiting,
    fetchOff: busy || !!waiting,
    bookmark: loc("bookmark"),
    bookmarkTip: loc("bookmarkTip"),
    rows: ARB_POSTS.map((post) => {
      const state = postState({ entry: posts.entry(post.slug), map: mapDigest(mapOf(post.slug) ?? []), failed: failed.has(post.slug) });
      return { slug: post.slug, title: post.title, url: post.url, linkTip: loc("linkTip", { credit: post.credit }), dataUrl: game.user?.isGM ? post.dataUrl : "", dataTip: loc("dataTip", { credit: post.credit }), dataLabel: loc("dataLabel", { post: post.title }), state: loc(`state.${state}`), chip: CHIP[state], tip: loc(`stateTip.${state}`) };
    }),
  };
}

/** A notice's text, led by the module id the way every importer notice is. */
const say = (text) => `${MODULE_ID} | ${text}`;

/** The window Fetch opened and the listeners that await it, or null when none is awaited. */
let waiting = null;

/**
 * Say what a press held, could not reach, or refused, in at most three notices
 * (what is held, what could not be reached, what changed on the page).
 */
function report(result) {
  for (const { slug } of result.unreachable) failed.add(slug);
  if (result.held.length) ui.notifications.info(say(loc("noticeHeld", { count: result.held.length, total: ARB_POSTS.length })));
  if (result.unreachable.length) ui.notifications.warn(say(loc("noticeUnreachable", { count: result.unreachable.length })));
  if (result.refused.length) {
    const lines = ARB_POSTS.map((p) => ({ p, rows: result.refused.filter((r) => r.slug === p.slug) })).filter((x) => x.rows.length);
    ui.notifications.warn(say(lines.map(({ p, rows }) => loc("noticeRefused", { post: p.title, rows: rows.map((r) => r.id).join(", ") })).join(" ")));
  }
}

/**
 * The Fetch press with a source address: request the seven posts, store what
 * they read, and report. With no source set it says that alone and writes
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
  report(result);
  return result;
}

/**
 * Hold the posts of a hand-over or a saved file: the same press, read through
 * the set in hand. A post the set lacks is left as the store has it, so a
 * partial set holds what arrived; from a whole hand-over (`expectAll`) a
 * missing post also shows as not reached, and from a saved file it keeps its
 * state (Not fetched, or what was held before).
 *
 * @param {{posts: Map<string, object>, dropped: number}} arrived
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @param {boolean} [o.expectAll] the set is a whole hand-over, so a post it lacks is reported as not reached
 * @returns {Promise<object>} `pressPosts`' answer
 */
export async function holdPosts(arrived, { mapOf = () => [], expectAll = false } = {}) {
  const slugs = ARB_POSTS.filter((p) => arrived.posts.has(p.slug));
  if (arrived.dropped) ui.notifications.warn(say(loc("noticeDropped", { count: arrived.dropped })));
  if (!slugs.length) {
    ui.notifications.warn(say(loc("noticeNoPosts")));
    return { error: null, held: [], unreachable: [], refused: [] };
  }
  const result = await pressPosts({ store: worldStore(), fetchPost: fetchFromSet(arrived.posts), mapOf, posts: slugs });
  for (const { slug } of slugs) failed.delete(slug);
  if (expectAll) for (const { slug } of ARB_POSTS) if (!arrived.posts.has(slug)) result.unreachable.push({ slug, kind: "absent" });
  report(result);
  return result;
}

/**
 * Set the bookmark link's address after the render, so no template step can
 * alter it. The link is for dragging to the bookmarks bar, never for following:
 * `showBookmarkHint` answers a press on it.
 *
 * @param {HTMLAnchorElement|null} link
 */
export function wireBookmark(link) {
  if (!link) return;
  const texts = { wrongPage: loc("script.wrongPage", { page: POSTS_WINDOW_URL }), done: loc("script.done"), saved: loc("script.saved"), failed: loc("script.failed") };
  link.setAttribute("href", bookmarkScript(ARB_POSTS.map((p) => p.slug), texts));
}

/**
 * The answer to a press on the bookmark link inside Foundry: the how-to line and
 * nothing else. The click is stopped before it reaches the document, whose own
 * hyperlink handler would open the link's address in a new tab and so run the
 * script on the wrong page.
 *
 * @param {Event} event
 */
export function showBookmarkHint(event) {
  event.preventDefault();
  event.stopPropagation();
  ui.notifications.info(say(loc("bookmarkHint")));
}

/**
 * Stop awaiting the bookmark: the listener and the timer are removed whatever
 * ended the wait. Does nothing when nothing is awaited.
 *
 * @param {object} [o]
 * @param {boolean} [o.silent] skip the `onEnd` call (the window that awaited is closing)
 */
export function cancelPostsWait({ silent = false } = {}) {
  if (!waiting) return;
  const { onMessage, timer, onEnd } = waiting;
  window.removeEventListener("message", onMessage);
  clearInterval(timer);
  waiting = null;
  if (!silent) onEnd?.();
}

/**
 * The Fetch press with no source address: open the blog in a window and wait
 * for the bookmark pressed there to hand the posts back. It calls
 * `window.open` first of all, so it must run inside the click that pressed
 * Fetch (a blocked tab is said in one line). The wait ends on receipt, on
 * `cancelPostsWait`, or when the window is closed.
 *
 * @param {object} o
 * @param {function(object): void} o.onPosts called with `readPosts`' answer for a valid hand-over
 * @param {function(): void} o.onEnd called when the wait ends, whatever the cause
 * @returns {boolean} whether the window opened
 */
export function waitForPosts({ onPosts, onEnd }) {
  if (waiting) return true;
  // A tab of the browser's own: a window opened with features has no bookmarks bar to press the bookmark on.
  const popup = window.open(POSTS_WINDOW_URL, "acks-extras-posts");
  if (!popup) {
    ui.notifications.warn(say(loc("noticeBlocked")));
    return false;
  }
  const onMessage = (event) => {
    const arrived = readPostsMessage(event, popup);
    if (!arrived) return;
    cancelPostsWait();
    onPosts(arrived);
  };
  window.addEventListener("message", onMessage);
  const timer = setInterval(() => {
    if (popup.closed) cancelPostsWait();
  }, 500);
  waiting = { popup, onMessage, timer, onEnd };
  return true;
}

/**
 * Load saved files of posts: the bookmark's file or a post's raw JSON. Each
 * file is read as text and parsed as data (never run); the posts of all the
 * files are merged, a later file's post replacing an earlier one's, and held
 * together. A file that is too large or is neither shape is named in one
 * notice and the rest still load.
 *
 * @param {File[]} files
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} `pressPosts`' answer, or null when no file held a post
 */
export async function loadPostFiles(files, { mapOf = () => [] } = {}) {
  const merged = { posts: new Map(), dropped: 0 };
  for (const file of files) {
    let read = null;
    if (file.size <= MAX_FILE_BYTES) {
      try {
        read = readPosts(JSON.parse(await file.text()));
      } catch {
        read = null;
      }
    }
    if (!read) {
      ui.notifications.warn(say(loc("noticeBadFile", { name: file.name })));
      continue;
    }
    for (const [slug, post] of read.posts) merged.posts.set(slug, post);
    merged.dropped += read.dropped;
  }
  if (!merged.posts.size && !merged.dropped) return null;
  return holdPosts(merged, { mapOf });
}

/**
 * Hold a post from its raw data as pasted text: the JSON is taken from its
 * first brace to its last, so what a viewer adds around it is left out, and
 * parsed as data (never run). Text that is not a post's data is said in one
 * notice and writes nothing.
 *
 * @param {string} text
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} `pressPosts`' answer, or null when the text held no post
 */
export async function holdPastedPost(text, { mapOf = () => [] } = {}) {
  let read = null;
  if (text.length <= MAX_FILE_BYTES) {
    try {
      read = readPosts(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
    } catch {
      read = null;
    }
  }
  if (read) return holdPosts(read, { mapOf });
  ui.notifications.warn(say(loc("noticeBadPaste")));
  return null;
}
