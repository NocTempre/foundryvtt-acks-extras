/* global Hooks, game, ui, foundry, CONFIG */
/**
 * ACKS II — Equipment & Fighting Styles: bootstrap.
 *
 * init  — settings, public API, template preload.
 * setup — the encumbrance wrapper, and the attack-roll wrapper where rolls
 *         are automated.
 * ready — system guard, paper-doll wiring (Phase 4), initial
 *         loadout sync, equip-enforcement hooks.
 */
import { isPrimaryGM } from "../lib/util.mjs";
import { effectActor } from "../lib/effect-scan.mjs";
import { automationSettled } from "../lib/automation-client.mjs";
import { assertAcksSystem } from "../namespace.mjs";
import { MODULE_ID, SETTINGS, LOADOUT_EFFECT_FLAG, VARIATION_ITEM_TYPE } from "./constants.mjs";
import { registerSettings } from "./settings.mjs";
import { buildApi } from "./api.mjs";
import VariationData from "./data/variation-data.mjs";
import { registerVariationSheet } from "./variation-sheet.mjs";
import { onPreUpdateEquip, foldOnUnequip, onUpdateItem, refreshLoadout, primaryResponder, managesLoadout, holdLoadout, heldLoadout } from "./enforce.mjs";
import { registerPreparedChanges } from "../lib/patches/prepared-changes.mjs";
import { findLoadoutEffect } from "./effects.mjs";
import { clearStrandedHolds } from "./hands-settle.mjs";
import { declareBundleOnCreate } from "./ammo.mjs";
import { releaseContents } from "./containers.mjs";
import { registerEncumbranceWrap, registerRollWrap } from "./roll-wrap.mjs";
import { registerDamagePrompt } from "./damage-prompt.mjs";
import { installOnHit } from "./on-hit.mjs";
import { installEscape } from "./escape.mjs";
import { installManeuverSave } from "./maneuver-save.mjs";
import { registerSheet } from "./sheet.mjs";
import { registerItemSheet, ITEM_SHEET_TEMPLATES } from "./item-sheet/sheet.mjs";
import { advanceWieldedOnLevelUp, levelsGained } from "./overlays/named.mjs";
import { registerMountedOverlay } from "./overlays/mounted.mjs";
import { isWearable, registerWearInference } from "../lib/item-model.mjs";
import { registerGearConcealment } from "../lib/gear-concealment.mjs";
import { registerItemWorthReader } from "../lib/item-worth.mjs";
import { registerFillSource } from "../lib/stack-fill.mjs";
import { ammoFillSource } from "./ammo-fill.mjs";
import { chargesFillSource } from "./charges-fill.mjs";
import { costSeenBy, recomputeItemFields } from "./properties.mjs";
import { effectsConcealed } from "./item-sheet/snapshot.mjs";
import { gearSlots } from "./profiles.mjs";
import { wearItem } from "./actions.mjs";
import { ITEM_TYPE, ACTOR_TYPE } from "../lib/vocab.mjs";
import { registerManagedEffect } from "../lib/managed-effects.mjs";
import { expectTables, onTablesChanged, onTablesWritten } from "../lib/tables.mjs";
import { LOADOUT_DOC_IDS, LOADOUT_EQUIPMENT_TABLES, loadoutTablesPending } from "./tables.mjs";
import { BUILDER_DOC_ID } from "../classes/builder-logic.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { registerWeaponRows, rowsReady } from "./weapon-rows.mjs";
import { librarySource } from "./weapon-source.mjs";
import { registerWeaponSource } from "../lib/weapons.mjs";
import { registerItemBonusSource } from "../lib/roll-mods.mjs";
import { masterworkBonusParts } from "./printed-layers.mjs";

Hooks.once("init", () => {
  registerSettings({ refreshLoadout });
  // The loadout effect is machinery, not a note: a hand must not delete it.
  registerManagedEffect(LOADOUT_EFFECT_FLAG, "ACKS-LIB.managedEffect.ownerLoadout");
  // Between an item write and the effect's own sync, the actor prepares with
  // the loadout the sync is about to store (enforce.mjs `holdLoadout`).
  registerPreparedChanges((actor) => {
    const changes = heldLoadout(actor);
    return changes ? { effect: findLoadoutEffect(actor), changes } : null;
  });
  buildApi();
  // A spell record's buff on a weapon resolves against the masterwork figure
  // core already carries in the weapon's bonus (lib's attack seam).
  registerItemBonusSource(masterworkBonusParts);
  // Mounted combat's save prompts hang off the post-attack and pre-update
  // seams; every handler gates on the overlay's own setting.
  registerMountedOverlay();
  // Lib's surfaces (the follower card) read an unannotated garment's place
  // from its name through this, and wear it as the equipment tab does.
  registerWearInference({ slots: gearSlots, wear: wearItem });
  registerGearConcealment(effectsConcealed);
  registerItemWorthReader(costSeenBy);
  // Lib's stack reader asks the stores that hold a partial stack; ammunition's is the row's count against its bundle,
  // and a plain item's charges are the system's own count.
  registerFillSource(ammoFillSource);
  registerFillSource(chargesFillSource);
  // The non-proficient package's, the dual weapon style's and the heavy
  // helmet's figures are imported; the import names these tables as missing
  // until the Judge's books supply them, and so are the sizes Weapon Finesse
  // takes and the unarmed strike's die, and item loss's figures and its
  // materials per damage type. The ids are `attack-mods.mjs`
  // NON_PROFICIENT_TABLES and PRINTED_FIGURE_TABLES, `effects.mjs`
  // DUAL_STYLE_TABLE, `enclosing-helm.mjs` HELM_TABLE and `item-loss.mjs`
  // ITEM_LOSS_TABLES, written as literals because the producers gate reads this
  // call from source.
  expectTables(RULEDATA_DOC, ["zeroLevelAttackThrow", "nonProficientUse", "dualWeaponStyle", "heavyHelm", "weaponFinesse", "unarmedStrike", "itemLoss", "itemLossMaterials"]);

  // The special maneuvers' figures (`overlays/maneuvers.mjs` MANEUVER_TABLES):
  // each penalty, Combat Trickery's reductions and save modifier, the weapon
  // qualities' bonus and the hooked weapon's, written as literals for the same
  // reason.
  expectTables(RULEDATA_DOC, ["maneuverDisarm", "maneuverPenalties", "combatTrickery", "maneuverQualities", "hookedWeapon"]);

  // The scavenged condition grids and the one figure that bounds stacked
  // penalties (`overlays/scavenged.mjs` RULEDATA_TABLES and CAPS_TABLE), written
  // as literals for the same reason.
  expectTables(RULEDATA_DOC, ["scavengedPiercingSlashing", "scavengedBludgeoning", "scavengedArmorEquipment", "scavengedVesselsVehicles", "scavengedCaps"]);

  // A spell book's three figures (`spellbook.mjs` SPELLBOOK_TABLES): the pages
  // it holds, a blank book's price and one scribed spell level's value, written
  // as literals for the same reason.
  expectTables(RULEDATA_DOC, ["spellBookPages", "spellBookBlank", "spellBookScribing"]);

  // What each step of changing the weapons in hand costs in actions
  // (`switch-costs.mjs` SWITCH_TABLE), written as a literal for the same reason.
  expectTables(RULEDATA_DOC, ["weaponSwitch"]);

  // The shield forms' profiles (`overlays/shield-variants.mjs` VARIANTS_TABLE),
  // written as a literal for the same reason.
  expectTables(RULEDATA_DOC, ["shieldVariants"]);

  // Every weapon reader asks the weapon seam; this is the source behind it, the
  // imported rows placed against the imported lists.
  registerWeaponSource(librarySource);

  // The armour limits on abilities (`armour-limits.mjs`) are read from the
  // class-builder document's `thiefLimits` table (THIEF_LIMITS_TABLE), written
  // as a literal because the producers gate reads this call from source.
  expectTables(BUILDER_DOC_ID, ["thiefLimits"]);

  // The library's minted weapon rows, published as the `weapons` ruledata
  // document once the shelves load and on every change to a library weapon.
  try {
    registerWeaponRows();
  } catch (err) {
    console.error(`${MODULE_ID} | weapon row publication failed to register`, err);
  }

  // The variation Item sub-type. Wrapped because a throw in `init` leaves the
  // rest of the hook dead, and everything above this line has to survive a
  // sub-type registration failing.
  try {
    CONFIG.Item.dataModels[VARIATION_ITEM_TYPE] = VariationData;
    // Its own sheet is not decoration. The system renders an item's details
    // from a partial named after the document type, so a sub-type with no
    // sheet cannot be opened at all — the fallback hunts for
    // `details-acks-extras.variation.hbs` and the application fails to render.
    registerVariationSheet(VARIATION_ITEM_TYPE);
  } catch (err) {
    console.error(`${MODULE_ID} | variation item sub-type failed to register`, err);
  }

  // The item sheet — this module's own window for weapon / armor / item /
  // money documents. A standalone ItemSheetV2, so it registers at init like
  // every other sheet here; the body includes its panels as partials, which
  // is why they are preloaded by path.
  try {
    registerItemSheet();
  } catch (err) {
    console.error(`${MODULE_ID} | item sheet failed to register; core's item sheet stands`, err);
  }

  try {
    foundry.applications.handlebars.loadTemplates([
      `modules/${MODULE_ID}/templates/equipment/loadout-summary.hbs`,
      ...ITEM_SHEET_TEMPLATES,
    ]);
  } catch (err) {
    console.warn(`${MODULE_ID} | template preload skipped`, err);
  }
});

Hooks.once("setup", () => {
  // A load is weighed the same whatever the roll setting says: the
  // encumbrance wrapper is registered before that setting is read.
  try {
    // The world's actors are prepared before `setup` fires, so every character
    // already in the world was weighed by core alone. Each is derived again
    // now that the encumbrance wrapper is in place, or its load would be one
    // figure at load and another after its first edit.
    if (registerEncumbranceWrap()) {
      for (const actor of game.actors) {
        if (actor.type === ACTOR_TYPE.character) actor.reset();
      }
    }
  } catch (err) {
    console.error(`${MODULE_ID} | failed to register the encumbrance wrapper; core's load stands`, err);
  }
  // A blank damage formula is asked for whatever the roll setting says.
  try {
    registerDamagePrompt();
  } catch (err) {
    console.error(`${MODULE_ID} | failed to register the damage-formula prompt`, err);
  }
  // The writer of the on-hit card's Save press, which runs on the GM's window
  // whatever the roll setting says.
  installOnHit().catch((err) => console.error(`${MODULE_ID} | failed to register the on-hit outcome`, err));
  // The same for the maneuver save card's, which records a verdict and no more.
  installManeuverSave().catch((err) => console.error(`${MODULE_ID} | failed to register the maneuver save outcome`, err));
  // The webs' own Grabbed and a burning web's end follow the webs, whatever the roll setting says.
  try {
    installEscape();
  } catch (err) {
    console.error(`${MODULE_ID} | failed to register the escape hooks`, err);
  }
  if (!game.settings.get(MODULE_ID, SETTINGS.ROLL_AUTOMATION)) return;
  try {
    registerRollWrap();
  } catch (err) {
    console.error(`${MODULE_ID} | failed to register roll wrapper`, err);
  }
});

Hooks.once("ready", async () => {
  if (!assertAcksSystem("equipment automation is inert.")) return;

  // Wear-location buckets on the core character sheet. Independent of the Paper
  // Doll — the doll is an optional input device, the sheet is where every table
  // already reads its gear.
  try {
    registerSheet();
  } catch (err) {
    console.error(`${MODULE_ID} | sheet integration failed`, err);
  }

  // The party sheet fills hands: a held light, and the mapper's quill and
  // parchment. When the formation feature lights/douses/burns out a source, or a
  // member takes up or sets down a role, recompute that character's loadout so
  // hands-used reflects it. The read half is loadout.formationHands; these keep
  // it live.
  for (const hook of ["acksExtras.lightChanged", "acksExtras.roleChanged"]) {
    Hooks.on(hook, (actor) => {
      if (actor?.type === ACTOR_TYPE.character && actor.isOwner) {
        refreshLoadout(actor).catch((err) => console.error(`${MODULE_ID} | ${hook} loadout sync failed`, err));
      }
    });
  }

  // Rebuild loadout effects for owned characters (repairs after config
  // changes, an update that changed what the effect writes, or a session where
  // enforcement was off), once the tables the loadout reads are in hand. A
  // table that is still in the rules compendium is not loaded for this: the
  // sweep runs on the first landing of them (`onTablesChanged`), which a user's
  // first read of one brings.
  onTablesChanged((docId) => {
    if (LOADOUT_DOC_IDS.has(docId)) sweepLoadouts().catch((err) => console.error(`${MODULE_ID} | loadout sweep failed`, err));
  });
  // A write to a table the stored loadout is computed from refreshes every character, from the Judge's seat that wrote it.
  onTablesWritten(({ docId, tableIds, userId }) => {
    if (docId !== RULEDATA_DOC || userId !== game.user?.id || !game.user?.isGM) return;
    if (!tableIds.some((id) => LOADOUT_EQUIPMENT_TABLES.includes(id))) return;
    for (const actor of game.actors) {
      if (actor.type === ACTOR_TYPE.character) refreshLoadout(actor, { anySeat: true }).catch((err) => console.error(`${MODULE_ID} | loadout refresh after a table write failed for ${actor.name}`, err));
    }
  });
  await sweepLoadouts();

  // A hand hold an import left standing when its window closed (hands-settle.mjs).
  // Clearing one rebuilds that actor's loadout through the actor-flag hook.
  if (isPrimaryGM()) {
    clearStrandedHolds().catch((err) => console.warn(`${MODULE_ID} | could not clear stranded hand holds`, err));
  }
});

/** Whether the loadout sweep has run: it runs once per session. */
let swept = false;

/**
 * Rebuild the loadout effect of every owned character, once, when none of the
 * tables the loadout reads is waiting to load. The sweep and the writes it makes
 * wait for the election to settle (`primaryResponder` is false for a window
 * still joining it) and for the weapon rows, which the loadout classifies from.
 * @returns {Promise<void>}
 */
async function sweepLoadouts() {
  if (swept || loadoutTablesPending()) return;
  swept = true;
  await automationSettled();
  await rowsReady();
  const owned = game.actors.filter((a) => a.type === ACTOR_TYPE.character && a.isOwner);
  for (const actor of owned) {
    refreshLoadout(actor).catch((err) => console.error(`${MODULE_ID} | initial loadout sync failed for ${actor.name}`, err));
  }
}

/* -------------------------------------------- */
/*  Equip-limit enforcement                      */
/* -------------------------------------------- */

Hooks.on("preUpdateItem", (item, changes) => {
  try {
    return onPreUpdateEquip(item, changes);
  } catch (err) {
    console.error(`${MODULE_ID} | preUpdateItem enforcement failed`, err);
    return true;
  }
});

Hooks.on("updateItem", (item, changes, _options, userId) => {
  holdLoadoutFor(item);
  onUpdateItem(item, changes).catch((err) => console.error(`${MODULE_ID} | updateItem enforcement failed`, err));
  foldOnUnequip(item, changes, userId)?.catch((err) => console.error(`${MODULE_ID} | folding a row back into its stack failed`, err));
  // An equip toggle rebuilds inside onUpdateItem. Any other edit to a wearable
  // or a proficiency can change what the loadout reads — a Specialization's
  // style pick, a shield's strap, a declared weapon type or grip — so it
  // rebuilds too; a loadout that comes out the same writes nothing.
  if (!foundry.utils.hasProperty(changes, "system.equipped")) onLoadoutItemChange(item);
});

/* Items that affect the loadout: anything WEARABLE — which is core's
 * weapon/armor plus whatever declares a slot, so annotated clothing and rigging
 * refresh it too — and proficiencies (ability items carrying
 * flags.acks-extras.* markers). */
function affectsLoadout(item) {
  return isWearable(item) || item?.type === ITEM_TYPE.ability;
}
/* The write's caller reads the loadout's figures the moment it resolves, so the
 * hold (enforce.mjs) starts in the same tick as the hook, on any seat that owns
 * the actor, before the responder's own sync. */
function holdLoadoutFor(item) {
  const actor = item?.parent;
  if (actor?.documentName === "Actor" && affectsLoadout(item)) holdLoadout(actor);
}
function onLoadoutItemChange(item) {
  const actor = item?.parent;
  if (
    actor?.documentName === "Actor" &&
    managesLoadout(actor) &&
    primaryResponder(actor) &&
    affectsLoadout(item)
  ) {
    refreshLoadout(actor).catch((err) => console.error(`${MODULE_ID} | item loadout sync failed`, err));
  }
}
/* A quiver or bolt case made from a name that states its count arrives holding
 * that many (ammo.mjs `declareBundleOnCreate`). */
Hooks.on("preCreateItem", (item) => {
  try {
    declareBundleOnCreate(item);
  } catch (err) {
    console.error(`${MODULE_ID} | declaring a bundle at creation failed`, err);
  }
});
Hooks.on("createItem", holdLoadoutFor);
Hooks.on("deleteItem", holdLoadoutFor);
Hooks.on("createItem", onLoadoutItemChange);
Hooks.on("deleteItem", onLoadoutItemChange);

/* A deleted container hands its contents to its own holder; only the deleting
 * client writes. */
Hooks.on("deleteItem", (item, _options, userId) => {
  if (userId !== game.user?.id) return;
  releaseContents(item).catch((err) => console.error(`${MODULE_ID} | releasing container contents failed`, err));
});

/* A level change carries the level it left, as an operation option, for the
 * named-item advancement: the earlier value exists only before the update, and
 * only on the client making it. */
const LEVEL_FROM = "namedLevelFrom";
Hooks.on("preUpdateActor", (actor, changes, options) => {
  const next = foundry.utils.getProperty(changes, "system.details.level");
  const prior = actor?.system?.details?.level;
  if (next === undefined || prior === undefined) return;
  options[MODULE_ID] = { ...options[MODULE_ID], [LEVEL_FROM]: Number(prior) };
});

/* Proficiency/style config lives in actor flags — rebuild when it changes.
 * A level-up also advances any named item the actor is wielding: RAW counts
 * levels of experience EARNED while wielding, so it keys off the levels the
 * change itself gained rather than the actor's absolute level. */
Hooks.on("updateActor", (actor, changes, options) => {
  if (!primaryResponder(actor)) return;
  // A level change moves every level-scaled typed modifier the loadout writes.
  const levelled = foundry.utils.hasProperty(changes, "system.details.level");
  if (levelled || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) {
    refreshLoadout(actor).catch((err) => console.error(`${MODULE_ID} | actor loadout sync failed`, err));
  }
  if (levelled) {
    const gained = levelsGained(options?.[MODULE_ID]?.[LEVEL_FROM], foundry.utils.getProperty(changes, "system.details.level"));
    if (gained > 0) {
      advanceNamedOnLevelUp(actor, gained).catch((err) => console.error(`${MODULE_ID} | named-item advancement failed`, err));
    }
  }
});

/** Unlock one further rung per level gained on each wielded named item (JJ p. 399). */
async function advanceNamedOnLevelUp(actor, levels) {
  if (!game.settings.get(MODULE_ID, SETTINGS.OVERLAY_NAMED)) return;
  const advances = advanceWieldedOnLevelUp(actor, levels);
  for (const { item, updates } of advances) {
    await item.update(updates);
    await recomputeItemFields(item);
    ui.notifications?.info(
      game.i18n.has("ACKS-EQUIPMENT.notify.namedAdvanced")
        ? game.i18n.format("ACKS-EQUIPMENT.notify.namedAdvanced", { item: item.name, name: actor.name })
        : `${item.name} reveals more of its power to ${actor.name}.`,
    );
  }
}

/* Toggling/editing a proficiency's Active Effect changes the loadout too.
 * Skip our OWN managed loadout effect to avoid a rebuild loop. */
for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
  Hooks.on(hook, (effect) => {
    if (effect?.getFlag?.(MODULE_ID, LOADOUT_EFFECT_FLAG)) return; // our managed effect
    const actor = effectActor(effect, { viaItem: true });
    if (actor && primaryResponder(actor)) {
      refreshLoadout(actor).catch((err) => console.error(`${MODULE_ID} | effect loadout sync failed`, err));
    }
  });
}

export { isPrimaryGM };
