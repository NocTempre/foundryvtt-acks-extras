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
 * is ever run or inserted into the page. The band holds nothing of its own beyond
 * the posts in hand this session: the states are the staging store's
 * (`postState`). A held post's Add to server puts its data on the server
 * (`SERVER_DIR`), and the band's Scan the folder takes each post saved there
 * that is not held, or is held from an earlier reading of the post, so another
 * world of the same server reads it with no paste.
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
import { SERVER_DIR, fileName } from "../world-write.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { artistsOf, commonsFileTitle, pictureStem } from "../commons.mjs";
import { monsterIdOf } from "../importing/post-monsters.mjs";
import { ctx } from "../importing/state.mjs";

const TEXT_PREFIX = `${LANG_PREFIX}.posts`;
const loc = makeLoc(TEXT_PREFIX);
const PICTURES_PREFIX = `${LANG_PREFIX}.pictures`;
const picLoc = makeLoc(PICTURES_PREFIX);

/** The world's store, made on first use. */
let store = null;
const worldStore = () => (store ??= worldStagingStore());

/** The posts in hand this session by slug, as pasted or loaded: what Add to server puts on the server without another paste. */
const inHand = new Map();

/** The chip class of each state, the Books tab's own tag styles. `staleSaved` is `stale` for a post whose data is on the server: scanning, not getting, brings it up to date. */
const CHIP = Object.freeze({
  notfetched: "acks-tag--ghost",
  held: "acks-tag--solid",
  stale: "acks-extras-importer-tag-stale",
  staleSaved: "acks-extras-importer-tag-stale",
  partchanged: "acks-extras-importer-tag-stale",
});

/** What each source's posts are read with: the digest its map rows are held under, and its press. */
const SOURCE_PARTS = Object.freeze({
  [ARB_SOURCE]: { digest: mapDigest, press: pressPosts },
  [PD_SOURCE]: { digest: pdMapDigest, press: pressPdPosts },
});

/** A post's rows that name a picture, each with the id its creature is imported under. */
const pictureRows = (rows) => (rows ?? []).filter((r) => r.picture).map((r) => ({ id: monsterIdOf(r), picture: r.picture }));

/**
 * The pictures of the posts' rows already kept on this server, as their stems
 * (`pictureStem`): what each artist line's state counts. Null for a seat that
 * may not list the server's files, whose lines then show no state, since a
 * kept picture would read as not fetched there.
 *
 * @param {function(string): object[]} mapOf a post's map rows by slug
 * @returns {Promise<Set<string>|null>}
 */
export async function keptPictures(mapOf) {
  if (!game.user?.can("FILES_BROWSE") || typeof ctx?.keptPicture !== "function") return null;
  const kept = new Set();
  for (const { posts } of POST_SOURCES) {
    for (const post of posts) {
      for (const { id, picture } of pictureRows(mapOf(post.slug))) {
        const stem = pictureStem(id, picture);
        if (await ctx.keptPicture(stem).catch(() => null)) kept.add(stem);
      }
    }
  }
  return kept;
}

/** The chip of an artist line, by how many of the artist's pictures are kept. */
function pictureState(held, total) {
  if (held === total) return { state: picLoc("state.held"), chip: "acks-tag--solid" };
  if (!held) return { state: picLoc("state.none"), chip: "acks-tag--ghost" };
  return { state: picLoc("state.part", { held, total }), chip: "acks-extras-importer-tag-stale" };
}

/**
 * The picture credits under a post: its title, and a line per artist with the
 * address the artist's credit sends a reader to, what of theirs the post
 * shows, under which licences, and how much of it this server holds. Null
 * for a post whose rows name no picture.
 */
function postPictures(post, rows, kept) {
  // A seat that may not list the server's files has no count (`keptPictures`).
  const counted = kept instanceof Set;
  const named = pictureRows(rows);
  if (!named.length) return null;
  const stems = new Map(named.map(({ id, picture }) => [picture, pictureStem(id, picture)]));
  return {
    label: picLoc("group", { post: post.title }),
    thanks: picLoc("thanks"),
    artists: artistsOf(named.map((n) => n.picture)).map((a) => {
      const held = counted ? a.pictures.filter((p) => kept.has(stems.get(p))).length : 0;
      return {
        name: a.by,
        url: a.url,
        link: picLoc(a.artistPage ? "artistPage" : "picturePage"),
        linkTip: picLoc(a.artistPage ? "artistPageTip" : "picturePageTip", { artist: a.by }),
        what: a.pictures.length === 1 ? commonsFileTitle(a.pictures[0].file) : picLoc("count", { count: a.pictures.length }),
        licences: a.licences.join(", "),
        tip: picLoc("stateTip"),
        ...(counted ? pictureState(held, a.pictures.length) : {}),
      };
    }),
  };
}

/**
 * What the template draws: a group per source, headed by the blog's name and
 * its author, a line per post, and the credits of the pictures each post's
 * creatures are pictured with.
 *
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf] a post's map rows by slug
 * @param {{entry: function(string): object|null, canWrite: boolean, unseen: boolean}} [o.posts] the staging store
 * @param {Set<string>|null} [o.kept] the pictures this server keeps (`keptPictures`); null shows no state
 * @returns {{canFetch: boolean, scanTip: string, groups: {source: string, label: string, tip: string, thanks: string, blogUrl: string, subscribeUrl: string, rows: object[], pictures: object[]}[]}}
 */
export function postsContext({ mapOf = () => [], posts = worldStore(), kept = new Set() } = {}) {
  return {
    canFetch: Boolean(game.user?.isGM),
    scanTip: loc("scanTip", { dir: SERVER_DIR }),
    groups: POST_SOURCES.map(({ source, blog, credit, origin, subscribe, posts: list }) => ({
      source,
      label: loc("group", { blog, credit }),
      tip: loc("sourceTip", { credit }),
      thanks: loc("thanks", { credit }),
      blogUrl: origin,
      subscribeUrl: subscribe,
      rows: list.map((post) => {
        const entry = posts.entry(post.slug);
        const found = posts.unseen ? null : postState({ entry, map: SOURCE_PARTS[source].digest(mapOf(post.slug) ?? []) });
        const state = found === "stale" && entry?.post ? "staleSaved" : found;
        return {
          onServer: Boolean(entry?.post),
          serverTip: entry?.post ? loc("serverTip", { path: entry.post }) : "",
          canSave: Boolean(game.user?.isGM) && Boolean(entry) && !entry.post,
          saveTip: loc("stageTip"),
          saveLabel: loc("stageLabel", { post: post.title }), slug: post.slug, title: post.title, url: post.url, linkTip: loc("linkTip", { credit: post.credit }), dataUrl: game.user?.isGM ? post.dataUrl : "", dataTip: loc("dataTip", { credit: post.credit }), dataLabel: loc("dataLabel", { post: post.title }), readLabel: loc("readLabel", { post: post.title }), state: state && loc(`state.${state}`), chip: state && CHIP[state], tip: state && loc(`stateTip.${state}`) };
      }),
      pictures: list.map((post) => postPictures(post, mapOf(post.slug), kept)).filter(Boolean),
    })),
  };
}

/** A notice's text, led by the module id the way every importer notice is. */
const say = (text) => `${MODULE_ID} | ${text}`;

/** Whether this account may put files on the server, which every hold of a post does (its records are a file), saying so in one notice when it may not. */
function mayUpload() {
  if (game.user?.can("FILES_UPLOAD")) return true;
  notifyGuidance("warn", say(loc("noticeNoUpload")));
  return false;
}

/**
 * Hold the posts in hand, each through its source's press, and say what was held and which parts of a post changed.
 *
 * @param {{slug: string, body: string}[]} posts
 * @param {function(string): object[]} mapOf
 * @param {object} [o]
 * @param {Map<string, string>} [o.saved] the path of the saved copy each post is read from, by slug; a post with none is held with no saved copy, so a fresh paste of a saved post drops its copy
 * @param {function(object): void} [o.done] says what happened in place of the one-line count
 */
async function holdPosts(posts, mapOf, { saved = new Map(), done = null } = {}) {
  const result = { held: [], refused: [] };
  if (!mayUpload()) return result;
  const store = { put: (slug, put) => worldStore().put(slug, { ...put, post: saved.get(slug) ?? null }) };
  for (const post of posts) inHand.set(post.slug, post);
  for (const { source } of POST_SOURCES) {
    const mine = posts.filter((p) => sourceOfPost(p.slug) === source);
    if (!mine.length) continue;
    const pressed = await SOURCE_PARTS[source].press({ store, posts: mine, mapOf });
    result.held.push(...pressed.held);
    result.refused.push(...pressed.refused);
  }
  if (done) done(result);
  else ui.notifications.info(say(loc("noticeHeld", { count: result.held.length })));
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

/**
 * Add to server on a held post: its data goes to the server and the pointer
 * names the file. A post whose data is in hand this session is uploaded; one
 * that is not (the page was reloaded) is taken from the copy already in the
 * folder, if there is one, and a post with neither is told to be pasted again.
 * Either way the post's records are read again from that data, so the pointer
 * names the file they came from.
 *
 * @param {string} slug
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} the press's answer, or null where nothing was kept
 */
export async function savePost(slug, { mapOf = () => [] } = {}) {
  const post = POST_SOURCES.flatMap((s) => s.posts).find((p) => p.slug === slug);
  if (!post || !mayUpload()) return null;
  const store = worldStore();
  let data = inHand.get(slug) ?? null;
  let path = null;
  if (data) path = await store.save(data);
  else {
    const found = (await store.saved())?.posts.get(slug) ?? null;
    if (!found) {
      notifyGuidance("warn", say(loc("noticeNoData", { post: post.title })));
      return null;
    }
    data = { slug, body: found.body };
    path = found.path;
  }
  return holdPosts([{ slug, body: data.body }], mapOf, { saved: new Map([[slug, path]]), done: () => ui.notifications.info(say(loc("noticeSaved", { post: post.title }))) });
}

/**
 * Scan the folder for posts: a saved copy whose file the folder no longer
 * lists is forgotten and said so, and each post the folder holds that is not
 * held, or is held from an earlier reading of the post's map rows, is read from
 * its newest saved copy. A post held and current is left alone. One notice
 * counts the posts taken, those already held and the `.json` files that are no
 * registered post's.
 *
 * @param {object} [o]
 * @param {function(string): object[]} [o.mapOf]
 * @returns {Promise<object|null>} the presses' answer, or null where the folder is not there or nothing was taken
 */
export async function scanPosts({ mapOf = () => [] } = {}) {
  if (!mayUpload()) return null;
  const store = worldStore();
  const found = await store.saved();
  if (!found) {
    notifyGuidance("warn", say(loc("noticeNoDir", { dir: SERVER_DIR })));
    return null;
  }
  for (const { slug, title } of POST_SOURCES.flatMap((s) => s.posts)) {
    const entry = store.entry(slug);
    if (!entry?.post || found.files.includes(fileName(entry.post))) continue;
    await store.forgetPost(slug);
    notifyGuidance("warn", say(loc("noticeGone", { post: title })));
  }
  const take = [];
  const saved = new Map();
  let held = 0;
  for (const [slug, post] of found.posts) {
    const entry = store.entry(slug);
    const state = entry ? postState({ entry, map: SOURCE_PARTS[sourceOfPost(slug)].digest(mapOf(slug) ?? []) }) : "notfetched";
    if (state === "notfetched" || state === "stale") {
      take.push({ slug, body: post.body });
      saved.set(slug, post.path);
    } else held += 1;
  }
  const pressed = take.length ? await holdPosts(take, mapOf, { saved, done: () => {} }) : null;
  ui.notifications.info(say(loc("noticeScanned", { count: take.length, held, skipped: found.skipped })));
  return pressed;
}
