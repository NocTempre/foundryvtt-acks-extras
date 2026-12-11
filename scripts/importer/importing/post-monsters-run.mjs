/* global game, ui, Actor */
/**
 * Importing runtime: the creatures of the hosted community posts, from the
 * staging records the press stored (`pd/press.mjs`). `post-monsters.mjs` is the
 * transform; this file is its Foundry side: it binds each creature as a monster
 * import binds a stat block (`bindMonster`, `monsterProseChannels`), files it
 * in its post's folder of the Animals shelf, and pictures it and its token with
 * its row's icon where the icon module is active.
 */
import { MODULE_ID } from "../constants.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { recipeReadStamp } from "../ecology-recipe.mjs";
import { isGroupRow, isRuleRow, isSkipRow } from "../pd/extract.mjs";
import { PD_ICON_MODULE, PD_POSTS, PD_SOURCE, pdIconPath } from "../pd/posts.mjs";
import { worldStagingStore } from "../staging.mjs";
import { bindMonster, monsterProseChannels, warmCasterReads } from "./monster.mjs";
import { communityMonster } from "./post-monsters.mjs";
import { cookbookPostRows, lineOfClaim } from "./state.mjs";
import { claimActorImport, createDoc, ensureFolderPath, importedActor } from "./target.mjs";

/** The rows of a post that each read one creature. */
const creatureRows = (rows) => rows.filter((r) => !isRuleRow(r) && !isSkipRow(r) && !isGroupRow(r));

/** The actor data of one built creature, its icon on the actor and its token where the icon module is active. */
function actorData(built, row, post, folder) {
  const { system, items, flags, prototypeToken } = bindMonster(built.node);
  const { extras, recipe } = monsterProseChannels(built.node, built.id, built.node.cite);
  const img = game.modules?.get(PD_ICON_MODULE)?.active ? pdIconPath(row.icon) : null;
  const type = built.node.fields.stats.type?.key ?? null;
  return {
    name: built.name,
    type: "monster",
    folder,
    system,
    ...(img ? { img } : {}),
    prototypeToken: { ...(prototypeToken ?? {}), ...(img ? { texture: { ...(prototypeToken?.texture ?? {}), src: img } } : {}) },
    items: items.map((i) => ({ ...i, flags: { ...(i.flags ?? {}), [MODULE_ID]: { ...(i.flags?.[MODULE_ID] ?? {}), minted: true } } })),
    flags: {
      ...(flags ?? {}),
      [MODULE_ID]: {
        ...((flags ?? {})[MODULE_ID] ?? {}),
        cookbook: sourceStamp({ id: built.id, book: PD_SOURCE, kind: "kind.monster", cite: built.node.cite, url: post.url, ...(type ? { type } : {}), ...recipeReadStamp(recipe) }, { run: false }),
        extras,
      },
    },
  };
}

/**
 * GM: build the creatures of the community posts the world holds records of,
 * each once. A creature already in the world is stepped over (its id is the
 * one flag it is found by), so a second run makes none. What a creature's
 * records left blank is named in the console.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.quiet] say nothing when no post is held (inside the import chain)
 * @returns {Promise<object[]>} the actors made
 */
export async function importCommunityMonsters({ quiet = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", `${MODULE_ID} | GM only (creates actors).`);
  const store = worldStagingStore();
  const made = [];
  let present = 0;
  let unheld = 0;
  let mapped = 0;
  const blanks = [];
  for (const post of PD_POSTS) {
    const rows = cookbookPostRows(PD_SOURCE, post.slug);
    if (!rows.length) continue;
    mapped++;
    let records;
    try {
      records = await store.records(post.slug);
    } catch {
      unheld++;
      continue;
    }
    await warmCasterReads();
    for (const row of creatureRows(rows)) {
      const built = communityMonster({ row, records, post: { ...post, source: PD_SOURCE } });
      // A creature whose heading was not read has no record to build from.
      if (!built.name) continue;
      if (built.blanks.length) blanks.push({ id: built.id, name: built.name, blank: built.blanks.join(",") });
      if (await importedActor(built.id, { copies: false })) {
        present++;
        continue;
      }
      const actor = await claimActorImport(built.id, async () => {
        const folder = (await ensureFolderPath("Actor", ["Animals", post.folder], lineOfClaim(built.id)))?.id ?? null;
        return createDoc(Actor, actorData(built, row, post, folder));
      });
      if (actor) made.push(actor);
    }
  }
  if (!mapped || (unheld === mapped && quiet)) return [];
  if (blanks.length) console.info(`${MODULE_ID} | community monsters: figures their posts do not print`, blanks);
  ui.notifications?.info(
    `${MODULE_ID} | community monsters: ${made.length} imported, ${present} already present` +
      (unheld ? `; ${unheld} post(s) not fetched` : "") +
      (game.modules?.get(PD_ICON_MODULE)?.active ? "" : `; their pictures need the ${PD_ICON_MODULE} module`) +
      ".",
  );
  return made;
}
