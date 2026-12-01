/* global game, ui */
/**
 * Leave-no-trace cleanup: strip what the equipment feature wrote from the
 * world so it can be disabled or uninstalled without leftovers.
 *
 * What the feature persists, and what happens to each here:
 *
 *   • The managed "Equipment Loadout" Active Effect on characters — DELETED.
 *   • Disguised items (the GM apparent-value mask) — ALWAYS revealed, since the
 *     mask writes fake name/cost/damage/AC into core fields with the truth kept
 *     only in our flag; the reveal also drops the mask flag.
 *   • Masterwork / scavenged / item-loss stat layers — OPTIONALLY reverted to
 *     the pristine snapshot (`revertLayers`, off by default). Named-item rungs
 *     already unlocked stay in core fields either way.
 *   • The flags only equipment reads or writes (`OWN_ITEM_FLAGS`,
 *     `OWN_ACTOR_FLAGS`) — REMOVED, each by its own key.
 *
 * Flags another feature also reads or writes are NOT touched, and neither is
 * any key of the `flags.acks-extras` scope this file does not name — the scope
 * is shared by every feature of the module (monster extras, class and ability
 * data, the importer's provenance stamp, storage, markets, formation):
 *
 *   • item: `container`, `containedIn`, `gear` and `thrownAway` (lib's storage
 *     and capacity model), `splitFrom` (storage), `hand`, `grip` and `strap`
 *     (lib's stack merge reads them as wear leftovers), `drink` (lib's swig),
 *     `disguise` (markets and treasure read it; only the reveal drops it),
 *     `masterwork` and `scavenged` (markets prices read both) with the layer
 *     bookkeeping that keeps a recompute exact (`pristine`, `silvered`,
 *     `itemLossAc`: they go only through `revertLayers`), `destroyed`
 *     (magic's casting reads it), `naturalWeapon` (monsters), `hooked`,
 *     `onHit`, `nocked` and `shieldVariant` (the monster generator and the
 *     importer's refresh write them), `provision` and `shelter` (formation),
 *     the `markets` record.
 *   • actor: `styles`, `weaponProficiency` and `armorMax` (written by class
 *     training and read by lib's proficiency strip).
 *
 * Scope: world actors (with their items), world items, and the synthetic
 * actors of unlinked scene tokens. World compendiums are not touched.
 *
 * Order matters per item: reveal/revert first (those functions read and write
 * our flags), THEN strip the keys in one batched update per actor.
 */
import { MODULE_ID, LOADOUT_EFFECT_FLAG, ITEM_FLAGS, ACTOR_FLAGS, SHEET_FLAGS } from "./constants.mjs";
import { revealItem } from "./actions.mjs";
import { recomputeItemFields } from "./properties.mjs";
import { CHART_FLAG } from "./item-sheet/chart.mjs";
import { BASE_TYPE_FLAG } from "./base-types.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { unset } from "../lib/util.mjs";

/** The item flag keys only the equipment feature reads or writes; a strip unsets each. */
const OWN_ITEM_FLAGS = Object.freeze([
  ITEM_FLAGS.PROFILE_KEY,
  ITEM_FLAGS.SIZE,
  ITEM_FLAGS.GRIPS,
  ITEM_FLAGS.CATEGORY,
  ITEM_FLAGS.STYLE,
  ITEM_FLAGS.HELMET,
  ITEM_FLAGS.MATERIAL,
  ITEM_FLAGS.LOSS_CATEGORY,
  ITEM_FLAGS.LAYER,
  ITEM_FLAGS.HARNESS,
  ITEM_FLAGS.BOWQUIVER,
  ITEM_FLAGS.NAMED,
  ITEM_FLAGS.SPELLBOOK,
  CHART_FLAG,
  BASE_TYPE_FLAG,
  SHEET_FLAGS.PINS,
  SHEET_FLAGS.VALUE_MODE,
  SHEET_FLAGS.DISGUISABLE,
  "rounds", // an ammunition stack's count where the item carries no quantity of its own (ammo.mjs)
]);

/** The actor flag keys only the equipment feature reads or writes; a strip unsets each. */
const OWN_ACTOR_FLAGS = Object.freeze([
  ACTOR_FLAGS.ACTIVE_STYLE,
  ACTOR_FLAGS.UNARMED_DIE,
  ACTOR_FLAGS.HANDS_SETTLING,
  ACTOR_FLAGS.WEAPON_SETS,
]);

/** The update that unsets whichever of `keys` the document holds under this module's scope, or null when it holds none. */
function stripUpdate(doc, keys) {
  const flags = doc.flags?.[MODULE_ID];
  const update = {};
  for (const key of keys) if (flags?.[key] !== undefined) update[`flags.${MODULE_ID}.${key}`] = unset();
  return Object.keys(update).length ? update : null;
}

/** All actors the cleanup must visit: world actors + unlinked token actors. */
function* allActors() {
  for (const actor of game.actors) yield actor;
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      if (!token.actorLink && token.actor) yield token.actor;
    }
  }
}

async function cleanItems(parent, items, counts, { revertLayers }) {
  const strips = [];
  for (const item of items) {
    const flags = item.flags?.[MODULE_ID];
    if (!flags) continue;
    if (flags[ITEM_FLAGS.DISGUISE]) {
      await revealItem(item);
      counts.revealed++;
    }
    if (revertLayers && (flags[ITEM_FLAGS.MASTERWORK] || flags.scavenged || flags[ITEM_FLAGS.ITEM_LOSS_AC] || flags.pristine)) {
      await recomputeItemFields(item, { masterwork: null, scavenged: null, itemLossAc: 0 });
      counts.reverted++;
    }
    const update = stripUpdate(item, OWN_ITEM_FLAGS);
    if (update) strips.push({ _id: item.id, ...update });
  }
  if (!strips.length) return;
  if (parent) await parent.updateEmbeddedDocuments("Item", strips);
  else for (const { _id, ...update } of strips) await game.items.get(_id)?.update(update);
  counts.items += strips.length;
}

/**
 * Strip the equipment feature's own data from the world. GM only.
 * @param {object} [options]
 * @param {boolean} [options.revertLayers=false] also restore masterwork/scavenged
 *   items to their pristine stats (named-item rungs and hand edits stay).
 * @returns {Promise<object>} counts of what was removed, for the caller to report
 */
export async function stripModuleData({ revertLayers = false } = {}) {
  if (!game.user?.isGM) {
    ui.notifications?.warn(`${MODULE_ID} | only a GM can strip module data.`);
    return null;
  }
  const counts = { actors: 0, items: 0, effects: 0, revealed: 0, reverted: 0 };
  for (const actor of allActors()) {
    const loadouts = actor.effects
      .filter((e) => e.getFlag?.(MODULE_ID, LOADOUT_EFFECT_FLAG) === true)
      .map((e) => e.id);
    if (loadouts.length) {
      await actor.deleteEmbeddedDocuments("ActiveEffect", loadouts, managedDelete());
      counts.effects += loadouts.length;
    }
    await cleanItems(actor, actor.items, counts, { revertLayers });
    const update = stripUpdate(actor, OWN_ACTOR_FLAGS);
    if (update) {
      await actor.update(update);
      counts.actors++;
    }
  }
  await cleanItems(null, game.items, counts, { revertLayers });
  console.log(`${MODULE_ID} | strip complete`, counts);
  return counts;
}
