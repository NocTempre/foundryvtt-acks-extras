/* global game, ui */
/**
 * Leave-no-trace cleanup for the magic feature, so the module can be disabled
 * or uninstalled with no magic state left acting:
 *
 *   - the spell primitive (`flags.acks-extras.spell`) is stripped from every
 *     spell item;
 *   - every cast record (an Active Effect carrying `flags.acks-extras.spellEffect`)
 *     is deleted. A record's duration lives in that flag, which core never
 *     expires, so with the module off its statuses and changes would apply for
 *     good.
 *
 * Only these two go. Core's own fields — name, description, `lvl`, `class`,
 * `range`, `duration`, `save`, the cast counter — are the system's and were
 * written as strings a plain spell sheet reads, so a spell keeps its stat line
 * after the strip. The power ledger, research and stored records are inert
 * data a Judge may want kept; the importer's provenance stamp
 * (`flags.acks-extras.cookbook`) is the importer's to strip.
 *
 * The strip runs with the module on, so deleting a record fires the module's
 * own end handlers: a sealed door is reopened as the seal found it, a held
 * cast posts its end card and applies what its spell's row says becomes of the
 * creatures it held, and a declaration is marked lost. Nothing is stranded; a
 * world with live held casts gets one card each.
 *
 * Scope: world items, world actors' items and effects, and the synthetic actors
 * of unlinked scene tokens. World compendiums are not touched.
 */
import { MODULE_ID, FLAG_SPELL, FLAG_SPELL_EFFECT, SPELL_TYPE } from "./constants.mjs";
import { unset } from "../lib/util.mjs";

/** All actors the cleanup must visit: world actors + unlinked token actors. */
function* allActors() {
  for (const actor of game.actors) yield actor;
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      if (!token.actorLink && token.actor) yield token.actor;
    }
  }
}

const FLAG_PATH = `flags.${MODULE_ID}.${FLAG_SPELL}`;

const carries = (item) => item.type === SPELL_TYPE && item.flags?.[MODULE_ID]?.[FLAG_SPELL] !== undefined;

async function stripItems(parent, items, counts) {
  const strips = [...items].filter(carries).map((item) => ({ _id: item.id, [FLAG_PATH]: unset() }));
  if (!strips.length) return;
  if (parent) await parent.updateEmbeddedDocuments("Item", strips);
  else for (const strip of strips) await game.items.get(strip._id)?.update({ [FLAG_PATH]: unset() });
  counts.items += strips.length;
  if (parent) counts.actors++;
}

/** A cast record, by the raw mark: it holds whatever state the effect is in, even a mark `spellEffectOf` reads as incomplete. */
const isCastRecord = (effect) => effect.flags?.[MODULE_ID]?.[FLAG_SPELL_EFFECT] !== undefined;

/**
 * Delete an actor's cast records, read at the moment of the call: a held cast's
 * end deletes its recipients' records on other actors while the strip walks on,
 * so a delete that finds a record already gone is logged and counted, and the
 * walk continues.
 */
async function stripCasts(actor, counts) {
  const ids = [...actor.effects].filter(isCastRecord).map((effect) => effect.id);
  if (!ids.length) return;
  try {
    await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
    counts.effects += ids.length;
  } catch (err) {
    counts.failed += ids.length;
    console.error(`${MODULE_ID} | a cast record could not be deleted from ${actor.name}`, err);
  }
}

/**
 * Strip the spell primitive from the world's spell items and delete every cast
 * record from its actors. GM only.
 * @returns {Promise<{actors: number, items: number, effects: number, failed: number}|null>} what was stripped (`actors` counts those whose spells were stripped; `failed` the cast records whose delete errored, which a second run clears), for the caller to report
 */
export async function stripModuleData() {
  if (!game.user?.isGM) {
    ui.notifications?.warn(`${MODULE_ID} | only a GM can strip module data.`);
    return null;
  }
  const counts = { actors: 0, items: 0, effects: 0, failed: 0 };
  // Records first: a held cast's end card reads its spell's primitive (page reference, what becomes of its creatures), so the primitive outlives the records.
  for (const actor of allActors()) await stripCasts(actor, counts);
  for (const actor of allActors()) await stripItems(actor, actor.items, counts);
  await stripItems(null, game.items, counts);
  console.log(`${MODULE_ID} | magic strip complete`, counts);
  return counts;
}
