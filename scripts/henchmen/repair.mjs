/* global game, ui, Hooks */
/**
 * Dangling-reference repair: ids in `system.henchmenList`, the monster list
 * and `retainer.managerid` that name an actor no longer in the world, and ids
 * listed twice.
 *
 * Entry points: `registerDeletionCleanup` (prune on delete), `sweepAtReady`
 * (one-time world sweep), `repairWorld` / `repairActor` (the tool).
 */
import { MODULE_ID, FLAG_MONSTER_LIST } from "./constants.mjs";
import { isPrimaryGM, primaryGMSettled } from "../lib/util.mjs";

const isMissing = (id) => !!id && !game.actors.get(id);

/**
 * Dangling references held by one actor.
 * @returns {{henchmen: string[], monsters: string[], manager: string|null, duplicates: string[]}}
 */
export function scanActor(actor) {
  const henchmenList = Array.isArray(actor?.system?.henchmenList) ? actor.system.henchmenList : [];
  const monsterList = actor?.getFlag?.(MODULE_ID, FLAG_MONSTER_LIST) ?? [];
  const managerid = actor?.system?.retainer?.managerid ?? "";

  const seen = new Set();
  const duplicates = [];
  for (const id of henchmenList) {
    if (seen.has(id)) duplicates.push(id);
    else seen.add(id);
  }

  return {
    henchmen: henchmenList.filter(isMissing),
    monsters: (Array.isArray(monsterList) ? monsterList : []).filter(isMissing),
    manager: isMissing(managerid) ? managerid : null,
    duplicates,
  };
}

/** True when `scanActor` found nothing to do. */
export function isClean(found) {
  return !found.henchmen.length && !found.monsters.length && !found.manager && !found.duplicates.length;
}

/**
 * Repair one actor's dangling references (GM-only write).
 * @returns {Promise<object|null>} what was fixed, or null when already clean
 */
export async function repairActor(actor, { dryRun = false } = {}) {
  const found = scanActor(actor);
  if (isClean(found)) return null;

  const update = {};
  if (found.henchmen.length || found.duplicates.length) {
    const seen = new Set();
    update["system.henchmenList"] = actor.system.henchmenList.filter((id) => {
      if (isMissing(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  if (found.monsters.length) {
    const list = actor.getFlag(MODULE_ID, FLAG_MONSTER_LIST) ?? [];
    update[`flags.${MODULE_ID}.${FLAG_MONSTER_LIST}`] = list.filter((id) => !isMissing(id));
  }
  // An orphaned manager pointer leaves a hireling "retained" by nobody: clear
  // the pointer but keep `enabled`, so the GM can see it needs a new employer.
  if (found.manager) update["system.retainer.managerid"] = "";

  if (!dryRun) await actor.update(update);
  return { actor, ...found };
}

/**
 * Sweep every actor in the world.
 * @returns {Promise<{repaired: object[], scanned: number}>}
 */
export async function repairWorld({ dryRun = false, actors = null } = {}) {
  const pool = actors ?? game.actors.contents;
  const repaired = [];
  for (const actor of pool) {
    try {
      const result = await repairActor(actor, { dryRun });
      if (result) repaired.push(result);
    } catch (err) {
      console.error(`${MODULE_ID} | repair failed for ${actor?.name}`, err);
    }
  }
  return { repaired, scanned: pool.length };
}

/** One-line-per-actor summary for chat/console/dialog output. */
export function describeRepair(result) {
  const bits = [];
  if (result.henchmen.length) bits.push(`${result.henchmen.length} henchman`);
  if (result.monsters.length) bits.push(`${result.monsters.length} monster`);
  if (result.duplicates.length) bits.push(`${result.duplicates.length} duplicate`);
  if (result.manager) bits.push("manager pointer");
  return `${result.actor.name}: ${bits.join(", ")}`;
}

/**
 * Prune every reference to an actor as it is deleted (GM only). An actor that
 * is gone, or goes while an earlier write is awaited, is never updated: the
 * delete operation's own ids (`options.ids`) are skipped, and the collection
 * is asked again before each write.
 */
export function registerDeletionCleanup() {
  Hooks.on("deleteActor", async (actor, options) => {
    if (!isPrimaryGM()) return;
    const id = actor.id;
    const goneWith = new Set(options?.ids ?? []);
    for (const other of game.actors.contents) {
      if (goneWith.has(other.id) || !game.actors.has(other.id)) continue;
      const inList = Array.isArray(other.system?.henchmenList) && other.system.henchmenList.includes(id);
      const monsters = other.getFlag?.(MODULE_ID, FLAG_MONSTER_LIST) ?? [];
      const inMonsters = Array.isArray(monsters) && monsters.includes(id);
      const isManager = other.system?.retainer?.managerid === id;
      if (!inList && !inMonsters && !isManager) continue;

      const update = {};
      if (inList) update["system.henchmenList"] = other.system.henchmenList.filter((x) => x !== id);
      if (inMonsters) update[`flags.${MODULE_ID}.${FLAG_MONSTER_LIST}`] = monsters.filter((x) => x !== id);
      if (isManager) update["system.retainer.managerid"] = "";
      try {
        await other.update(update);
      } catch (err) {
        if (!game.actors.has(other.id)) continue; // deleted while the write was in flight: nothing left to detach
        console.error(`${MODULE_ID} | could not detach "${actor.name}" from "${other.name}"`, err);
      }
    }
  });
}

/** One-time world sweep at ready (GM only, opt-out via setting). */
export async function sweepAtReady() {
  if (!(await primaryGMSettled())) return;
  const { repaired } = await repairWorld();
  if (!repaired.length) return;
  console.warn(`${MODULE_ID} | repaired dangling references on ${repaired.length} actor(s)`, repaired.map(describeRepair));
  ui.notifications.info(game.i18n.format("ACKS-HENCHMEN.repair.swept", { count: repaired.length }));
}
