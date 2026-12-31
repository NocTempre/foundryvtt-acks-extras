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
 *   • Disguised people (an actor's apparent name and face, `lib/actor-disguise.mjs`)
 *     — ALWAYS revealed first, for the same reason: the mask writes the fake
 *     into core's own name and art fields.
 *   • Masterwork / scavenged / item-loss stat layers — OPTIONALLY reverted to
 *     the pristine snapshot (`revertLayers`, off by default). Named-item rungs
 *     already unlocked stay in core fields either way: the revert recomputes
 *     with the rungs alone, and the snapshot then goes or takes their share in.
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
 *     `scavenged` (markets prices read it) with the layer bookkeeping that
 *     keeps a recompute exact (`pristine`, `itemLossAc`: they go only through
 *     `revertLayers`, which also takes off the masterwork and silver-plating
 *     variations an item holds), `destroyed`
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
import { PRISTINE, recomputeItemFields, namedDeltaOf } from "./properties.mjs";
import { unlockedBonuses } from "./overlays/named.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { removeVariation } from "./variation-items.mjs";
import { variationItemsOf } from "../lib/variation-read.mjs";
import { familyOf } from "./variations.mjs";
import { CHART_FLAG } from "./item-sheet/chart.mjs";
import { BASE_TYPE_FLAG } from "./base-types.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { unset } from "../lib/util.mjs";
import { worldActors } from "../lib/record-holders.mjs";
import { revealAllDisguises } from "../lib/actor-disguise.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The item flag keys only the equipment feature reads or writes; a strip unsets each. */
const OWN_ITEM_FLAGS = Object.freeze([
  ITEM_FLAGS.PROFILE_KEY,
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
  ITEM_FLAGS.POISON,
  ITEM_FLAGS.STRIKE,
  CHART_FLAG,
  BASE_TYPE_FLAG,
  SHEET_FLAGS.PINS,
  SHEET_FLAGS.VALUE_MODE,
  SHEET_FLAGS.DISGUISABLE,
  SHEET_FLAGS.LUCK,
  "rounds", // an ammunition stack's count where the item carries no quantity of its own (ammo.mjs)
]);

/** The variation families a revert takes off an item: the tiers and platings the Construction tab puts on. */
const REVERTED_FAMILIES = Object.freeze(["masterwork", "material"]);

/** The actor flag keys only the equipment feature reads or writes; a strip unsets each. */
const OWN_ACTOR_FLAGS = Object.freeze([
  ACTOR_FLAGS.ACTIVE_STYLE,
  ACTOR_FLAGS.UNARMED_DIE,
  ACTOR_FLAGS.HANDS_SETTLING,
  ACTOR_FLAGS.WEAPON_SETS,
  ACTOR_FLAGS.MOUNT_ATTACK,
  ACTOR_FLAGS.MOUNT_MOVE,
]);

/** The update that unsets whichever of `keys` the document holds under this module's scope, or null when it holds none. */
function stripUpdate(doc, keys) {
  const flags = doc.flags?.[MODULE_ID];
  const update = {};
  for (const key of keys) if (flags?.[key] !== undefined) update[`flags.${MODULE_ID}.${key}`] = unset();
  return Object.keys(update).length ? update : null;
}

/** The update that adds a named item's unlocked share to the stored baseline, field by field for the item's type. */
function namedShareInBaseline(item) {
  const base = item.getFlag?.(MODULE_ID, PRISTINE);
  const share = namedDeltaOf(unlockedBonuses(item));
  const at = (key) => `flags.${MODULE_ID}.${PRISTINE}.${key}`;
  const update = { [at("weight6")]: Number(base?.weight6 ?? 0) + share.weight6 };
  if (item.type === ITEM_TYPE.weapon) {
    update[at("bonus")] = Number(base?.bonus ?? 0) + share.bonus;
    update[at("damageBonus")] = Number(base?.damageBonus ?? 0) + share.damage;
  }
  if (item.type === ITEM_TYPE.armor) update[at("ac")] = Number(base?.ac ?? 0) + share.ac;
  return update;
}

async function cleanItems(parent, items, counts, { revertLayers }) {
  const strips = [];
  // The variations a revert deletes are in the list being walked; they are
  // skipped once gone, and the list is a copy so the deletes do not shorten it.
  const gone = new Set();
  for (const item of Array.from(items)) {
    if (gone.has(item.id)) continue;
    const flags = item.flags?.[MODULE_ID] ?? {};
    if (flags[ITEM_FLAGS.DISGUISE]) {
      await revealItem(item);
      counts.revealed++;
    }
    // The named rungs are earned state and stay in the fields as plain values:
    // the baseline either goes (a revert leaves nothing but them) or takes
    // their share in, because the record that held them goes with this strip.
    const baseline = {};
    if (revertLayers) {
      const stamped = variationItemsOf(item).filter((v) => REVERTED_FAMILIES.includes(familyOf(v.system?.key)));
      if (stamped.length || flags.scavenged || flags[ITEM_FLAGS.ITEM_LOSS_AC] || flags.pristine) {
        for (const v of stamped) {
          gone.add(v.id);
          await removeVariation(v);
        }
        await recomputeItemFields(item, { scavenged: null, itemLossAc: 0 });
        counts.reverted++;
        if (item.flags?.[MODULE_ID]?.[PRISTINE]) baseline[`flags.${MODULE_ID}.${PRISTINE}`] = unset();
      }
    } else if (flags[PRISTINE] && flags[ITEM_FLAGS.NAMED]) {
      Object.assign(baseline, namedShareInBaseline(item));
    }
    const update = { ...baseline, ...stripUpdate(item, OWN_ITEM_FLAGS) };
    if (Object.keys(update).length) strips.push({ _id: item.id, ...update });
  }
  const live = strips.filter((u) => !gone.has(u._id));
  if (!live.length) return;
  if (parent) await parent.updateEmbeddedDocuments("Item", live);
  else for (const { _id, ...update } of live) await game.items.get(_id)?.update(update);
  counts.items += live.length;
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
    notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.localize("ACKS-LIB.notify.gmStrips")}`);
    return null;
  }
  const counts = { actors: 0, items: 0, effects: 0, revealed: 0, reverted: 0 };
  counts.revealed += await revealAllDisguises();
  for (const actor of worldActors()) {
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
