/* global game, ui, Actor */
/**
 * Importing runtime: the creatures of the hosted community posts, from the
 * staging records the press stored (`pd/press.mjs`). `post-monsters.mjs` is the
 * transform; this file is its Foundry side: it binds each creature as a monster
 * import binds a stat block (`bindMonster`, `monsterProseChannels`), files it
 * in its post's folder of the Animals shelf, credits its row's picture under
 * the post's reference, and then pictures every creature of the post that
 * still holds the default picture with its row's picture, retrieved from
 * Wikimedia Commons (`commons.mjs`) and kept in the art directory. The module
 * ships no picture.
 */
import { pausePoint } from "../import-run.mjs";
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { COMMONS_LICENCES, commonsFilePage, commonsFileTitle, pictureStem, pinnedVersions, preparePicture, versionOf } from "../commons.mjs";
import { recipeReadStamp } from "../ecology-recipe.mjs";
import { isGroupRow, isRuleRow, isSkipRow } from "../pd/extract.mjs";
import { PD_POSTS, PD_SOURCE } from "../pd/posts.mjs";
import { creditHtml } from "../prose.mjs";
import { readHeldPosts, tellGonePosts } from "./held-posts.mjs";
import { bindMonster, hasDefaultArtwork, monsterProseChannels, warmCasterReads } from "./monster.mjs";
import { communityMonster } from "./post-monsters.mjs";
import { ctx, lineOfClaim } from "./state.mjs";
import { claimActorImport, createDoc, ensureFolderPath, importedActor } from "./target.mjs";
import { importNotice, notice, said, tallied } from "../notice.mjs";

/** The root of the picture credits' words. */
const PICTURES_PREFIX = `${LANG_PREFIX}.pictures`;

/** The rows of a post that each read one creature. */
const creatureRows = (rows) => rows.filter((r) => !isRuleRow(r) && !isSkipRow(r) && !isGroupRow(r));

/**
 * The credit line of a row's picture, in the module's words: the picture's
 * title, its artist and its licence, each linked to its own page. "" for a row
 * with no picture.
 */
function pictureCredit(picture) {
  if (!picture) return "";
  const words = game.i18n.localize(`${PICTURES_PREFIX}.${picture.flip ? "creditMirrored" : "credit"}`);
  return creditHtml(words, {
    title: { text: commonsFileTitle(picture.file), url: commonsFilePage(picture.file) },
    artist: { text: picture.by, url: picture.page ?? commonsFilePage(picture.file) },
    licence: { text: picture.licence, url: COMMONS_LICENCES[picture.licence] },
  });
}

/** The actor data of one built creature, its picture credited under the post's reference. */
function actorData(built, row, post, folder) {
  const { system, items, flags, prototypeToken } = bindMonster(built.node);
  const { extras, recipe } = monsterProseChannels(built.node, built.id, built.node.cite, { credit: pictureCredit(row.picture) });
  const type = built.node.fields.stats.type?.key ?? null;
  return {
    name: built.name,
    type: "monster",
    folder,
    system,
    ...(prototypeToken ? { prototypeToken } : {}),
    items: items.map((i) => ({ ...i, flags: { ...i.flags, [MODULE_ID]: { ...i.flags?.[MODULE_ID], minted: true } } })),
    flags: {
      ...flags,
      [MODULE_ID]: {
        ...(flags ?? {})[MODULE_ID],
        cookbook: sourceStamp({ id: built.id, book: PD_SOURCE, kind: "kind.monster", cite: built.node.cite, url: post.url, ...(type ? { type } : {}), ...recipeReadStamp(recipe) }),
        extras,
      },
    },
  };
}

/**
 * Whether a creature's stored text credits its row's picture: the credit is
 * written at creation, so a creature made before its row named a picture has
 * none, and is not pictured.
 */
const creditsPicture = (actor, picture) => JSON.stringify(actor.flags?.[MODULE_ID]?.extras?.description ?? {}).includes(commonsFilePage(picture.file));

/**
 * Picture each wanted creature: its row's picture, kept in the art directory
 * (`ctx.keepPicture`), becomes its portrait, and its token where the token
 * shows what the portrait showed. A picture already kept on this server is
 * reused with no request; the versions are asked of Commons once, and only
 * when a picture is not kept. A picture that cannot be had leaves its creature
 * as it is, and is named in the console.
 *
 * @param {{actor: object, id: string, picture: object}[]} wanted
 * @returns {Promise<{set: number, failed: number, noUpload: boolean}>}
 */
async function pictureCreatures(wanted) {
  if (!wanted.length) return { set: 0, failed: 0, noUpload: false };
  if (typeof ctx?.keepPicture !== "function" || !game.user.can("FILES_UPLOAD")) return { set: 0, failed: wanted.length, noUpload: true };
  let versions = null;
  let set = 0;
  const failed = [];
  for (const { actor, id, picture } of wanted) {
    await pausePoint();
    const kept = await ctx
      .keepPicture(pictureStem(id, picture), async () => {
        versions ??= await pinnedVersions(wanted.map((w) => w.picture));
        const version = versionOf(versions, picture);
        return version.url ? preparePicture(version.url, picture) : version;
      })
      .catch((error) => ({ reason: error?.message ?? "error" }));
    if (!kept.path) {
      failed.push({ id, file: picture.file, reason: kept.reason });
      continue;
    }
    const token = actor.prototypeToken?.texture?.src;
    await actor.update({ img: kept.path, ...(!token || token === actor.img ? { "prototypeToken.texture.src": kept.path } : {}) });
    set++;
  }
  if (failed.length) console.warn(`${MODULE_ID} | community monsters: pictures not retrieved`, failed);
  return { set, failed: failed.length, noUpload: false };
}

/**
 * The claims of every creature the held posts make.
 * @returns {Promise<string[]>}
 */
export async function postMonsterClaims() {
  /** @typedef {(given: object) => {id: string, name: string}} Build */
  const { held } = /** @type {{held: {post: object, rows: object[], records: object[]}[]}} */ (await readHeldPosts(PD_SOURCE, PD_POSTS));
  return held.flatMap(({ post, rows, records }) => {
    const built = /** @type {(rows: object[]) => object[]} */ (creatureRows)(rows).map((row) => /** @type {Build} */ (communityMonster)({ row, records, post: { ...post, source: PD_SOURCE } }));
    return built.filter(({ name }) => name).map(({ id }) => id);
  });
}

/**
 * GM: build the creatures of the community posts the world holds records of,
 * each once, then picture those of them that hold the default picture. A
 * creature already in the world is stepped over (its id is the one flag it is
 * found by), so a second run makes none and pictures only what the first could
 * not. A creature whose text does not credit its picture is left as it is.
 * What a creature's records left blank is named in the console. Rejects where
 * every post the world holds has lost its file (`tellGonePosts`).
 *
 * @param {object} [opts]
 * @param {boolean} [opts.quiet] say nothing when no post is held (inside the import chain)
 * @returns {Promise<object[]>} the actors made
 */
export async function importCommunityMonsters({ quiet = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmActors"));
  const read = await readHeldPosts(PD_SOURCE, PD_POSTS);
  tellGonePosts(read);
  if (!read.held.length && (quiet || !read.unfetched)) return [];
  const made = [];
  const wanted = [];
  let present = 0;
  let uncredited = 0;
  const blanks = [];
  for (const { post, rows, records } of read.held) {
    await warmCasterReads();
    for (const row of creatureRows(rows)) {
      await pausePoint();
      const built = communityMonster({ row, records, post: { ...post, source: PD_SOURCE } });
      // A creature whose heading was not read has no record to build from.
      if (!built.name) continue;
      if (built.blanks.length) blanks.push({ id: built.id, name: built.name, blank: built.blanks.join(",") });
      let actor = await importedActor(built.id, { copies: false });
      if (actor) present++;
      else {
        actor = await claimActorImport(built.id, async () => {
          const folder = (await ensureFolderPath("Actor", ["Animals", post.folder], lineOfClaim(built.id)))?.id ?? null;
          return createDoc(Actor, actorData(built, row, post, folder));
        });
        if (actor) made.push(actor);
      }
      if (!actor || !row.picture || !hasDefaultArtwork(actor)) continue;
      if (creditsPicture(actor, row.picture)) wanted.push({ actor, id: built.id, picture: row.picture });
      else uncredited++;
    }
  }
  if (blanks.length) console.info(`${MODULE_ID} | community monsters: figures their posts do not print`, blanks);
  const pictures = await pictureCreatures(wanted);
  ui.notifications?.info(
    importNotice("communityMonsters", made.length, present, [
      tallied("postsUnfetched", read.unfetched),
      tallied("picturesSet", pictures.set),
      tallied("picturesOlder", uncredited),
      pictures.noUpload ? said("picturesNoUpload") : tallied("picturesFailed", pictures.failed),
    ]),
  );
  return made;
}
