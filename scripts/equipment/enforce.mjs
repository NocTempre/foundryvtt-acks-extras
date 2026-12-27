/* global game, ui, Hooks, foundry */
/**
 * Equip-limit enforcement. Core toggles `system.equipped` through `item.update`
 * (the sheet action `#itemToggleEquipped` is private), so `preUpdateItem` /
 * `updateItem` are the correct, non-invasive seam — no core patch.
 *
 * Modes (setting `enforceMode`):
 *   resolve  (default) — allow, then auto-unequip the conflicting item(s) to a
 *                         legal RAW end-state, with a warning.
 *   veto              — cancel the equip in preUpdate with an explanatory notice.
 *   advisory          — never block or change; just flag the illegal loadout.
 *
 * None of the modes acts on a hand overflow of an actor whose hands an import
 * holds (`handsHeld`, hands-settle.mjs): the import settles the hands once
 * instead. Every other violation is enforced as usual meanwhile.
 */
import { MODULE_ID, SETTINGS, ENFORCE, HOOKS, LOADOUT_PARTS_FLAG } from "./constants.mjs";
import { getLoadout, VIOLATION, heldHandsClause } from "./loadout.mjs";
import { syncLoadoutEffect, buildLoadoutParts, changesHash, findLoadoutEffect } from "./effects.mjs";
import { rowsSettled, rowsInHand } from "./weapon-rows.mjs";
import { isEquippable, foldIntoRest } from "../lib/item-model.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { isPrimaryGM } from "../lib/util.mjs";
import { isLeadClient } from "../lib/automation-client.mjs";
import { divertsEquip, takeOneToEquip, holdsWrite, afterTurn, holdWhile } from "./item-sheet/stack.mjs";
import { unstowOnUse } from "./containers.mjs";
import { handsHeld } from "./hands-settle.mjs";
import { gearRulesKnown } from "./gear-rules-figure.mjs";
import { equipmentSets, refuseQuiet } from "./rules.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/**
 * Is this an equip-state change on a wearable item of a character?
 *
 * The type test is the SCHEMA probe, not a list: `system.equipped` reaching
 * `changes` proves only that someone wrote the path, and a write to a type
 * without the field is pruned rather than stored.
 */
function isEquipToggle(item, changes) {
  if (!item?.parent || item.parent.documentName !== "Actor") return false;
  if (!isEquippable(item)) return false;
  return foundry.utils.hasProperty(changes, "system.equipped");
}

function mode() {
  return game.settings.get(MODULE_ID, SETTINGS.ENFORCE_MODE) ?? ENFORCE.RESOLVE;
}

/**
 * Exactly one window performs loadout WRITES (auto-unequip, effect sync) to
 * avoid duplicate effects on actors owned by both a player and the GM: the
 * active GM's elected window if one is online, else an owner's elected window.
 * Several owners can each pass the second, which the fixed effect id absorbs.
 */
export function primaryResponder(actor) {
  if (game.users.activeGM) return isPrimaryGM();
  return Boolean(actor?.isOwner) && isLeadClient();
}

/**
 * Loadout automation is a character-only concern: monsters (and any other
 * actor type) never carry an Equipment Loadout effect (see
 * docs/equipment/DECISIONS.md, "Loadout automation reacted to monster item
 * churn (2026-09-22)"). This is the single gate every write path checks.
 */
export const managesLoadout = (actor) => actor?.type === ACTOR_TYPE.character;

/**
 * Blocking (non-advisory) violations of a loadout. A hand overflow is left out
 * while an import holds the actor's hands: that import settles them once, after
 * its last placement.
 */
export function blockingViolations(loadout, actor = null) {
  const held = handsHeld(actor);
  return loadout.violations.filter((v) => !v.advisory && !(held && v.type === VIOLATION.HAND_OVERFLOW));
}

/** The sentence a violation is told as, naming the items it implicates. */
export function violationMessage(v) {
  const key = `ACKS-EQUIPMENT.violation.${v.type}`;
  const names = (v.named ?? v.items ?? []).map((i) => i.name).join(", ");
  // A hand overflow quotes a total the listed items cannot add up to whenever
  // the party sheet is holding a hand, so it states that alongside the count
  // rather than after the sentence — a separate key, because the ordinary
  // overflow has no held hands and must not grow an empty clause.
  const held = v.type === VIOLATION.HAND_OVERFLOW ? heldHandsClause(v.detail) : "";
  const useKey = held && game.i18n.has(`${key}Held`) ? `${key}Held` : key;
  // A type with no key of its own reads as its key, which names the violation.
  return game.i18n.format(useKey, { items: names, held, ...v.detail });
}

/** Items whose cancelled equip write waits on the loadout's tables: a press meanwhile is cancelled too, and schedules no second re-issue. */
const loading = new WeakSet();

/** Items whose equip write is being issued again once the tables are in hand: that write is never cancelled for them again. */
const reissuing = new WeakSet();

/**
 * Cancel an equip write whose verdict reads a table or the weapon rows that have not
 * loaded, load them, and issue the write again once, as a plain update after the
 * actor's queued divides and folds (`afterTurn`). A verdict from a blank table
 * would be a verdict on an empty rules table, so every press meanwhile is
 * cancelled and the one write waits for the real one; the re-issue meets the
 * veto with the tables in hand (or, where a load failed, with them absent,
 * which answers by the feature's own rule). An actor the keeper has not yet
 * stamped reads its gear rules as not imported at the re-issue: the load makes
 * the tables known and does not stamp the actor, so the veto meets blank rules
 * until the keeper's gear pass stamps it (which recomputes the actor's loadout).
 */
function reissueAfterTables(item, changes) {
  loading.add(item);
  Promise.all([equipmentSets.loadout.load(), rowsSettled()])
    .then(() => {
      loading.delete(item);
      reissuing.add(item);
      return afterTurn(item, changes);
    })
    .catch((error) => console.error(`${MODULE_ID} | re-issuing an equip write held for the loadout tables failed`, error))
    .finally(() => {
      loading.delete(item);
      reissuing.delete(item);
    });
}

/**
 * preUpdate: in veto mode, cancel an equip that would create a blocking
 * violation. Returns false to abort the update.
 */
export function onPreUpdateItem(item, changes) {
  if (mode() !== ENFORCE.VETO) return true;
  if (!isEquipToggle(item, changes)) return true;
  const newEquipped = foundry.utils.getProperty(changes, "system.equipped");
  if (!newEquipped) return true; // unequipping never violates
  if (!reissuing.has(item) && !(gearRulesKnown(item) && rowsInHand())) {
    if (!loading.has(item)) reissueAfterTables(item, changes);
    return false;
  }

  const overrides = new Map([[item.id, true]]);
  const loadout = getLoadout(item.parent, { overrides });
  const blocking = blockingViolations(loadout, item.parent);
  if (!blocking.length) return true;

  const reason = blocking.map(violationMessage).join(" ");
  notifyGuidance("warn", `${item.name}: ${reason}`);
  Hooks.callAll(HOOKS.EQUIP_BLOCKED, item.parent, item, { reason, resolution: "veto" });
  return false;
}

/**
 * The whole preUpdate for an item, in its order. A write the row's own divide
 * or fold in flight would make wrong is held first, and re-issued when that
 * work is done (`holdsWrite`, `afterTurn`); the re-issue is a plain update, so
 * the held write's options are not carried over. Then the veto, so an equip the
 * limits refuse takes nothing off its stack and moves nothing out of its
 * container. Then an equip of a stack takes one: the write is cancelled and one
 * write on this row, with the count at one, replaces it once the rest are made
 * (`takeOneToEquip`). Last, gear entering use leaves the container holding it
 * in this same write (`unstowOnUse`).
 * @returns {boolean} false to cancel the update
 */
export function onPreUpdateEquip(item, changes) {
  if (holdsWrite(item, changes)) {
    afterTurn(item, changes).catch((error) => console.error(`${MODULE_ID} | re-issuing a held equip write failed`, error));
    return false;
  }
  if (onPreUpdateItem(item, changes) === false) return false;
  if (divertsEquip(item, changes)) {
    takeOneToEquip(item, changes).catch((error) => console.error(`${MODULE_ID} | taking one off a stack failed`, error));
    return false;
  }
  unstowOnUse(item, changes);
  return true;
}

/**
 * updateItem: a row taken out of use folds back into the stack it was drawn
 * from. Acts on the client that wrote the change only, since the fold writes
 * (the count, then a delete) are the writer's to make, once; none of them sets
 * `equipped`, so the fold never triggers itself. The fold is counted as in
 * flight on the row until it settles, so an equip issued meanwhile is held
 * (`holdsWrite`).
 * @returns {Promise<Item|null>|null} the fold's outcome, or null where nothing was asked
 */
export function foldOnUnequip(item, changes, userId) {
  if (userId !== game.user?.id || foundry.utils.getProperty(changes, "system.equipped") !== false) return null;
  return holdWhile(item, "fold", foldIntoRest(item));
}

/**
 * updateItem: after an equip change lands, resolve/advise and (always) rebuild
 * the loadout Active Effect. Runs on clients that own the actor.
 */
export async function onUpdateItem(item, changes) {
  if (!item?.parent || item.parent.documentName !== "Actor") return;
  // Only react to equip toggles (and never to our own AE writes elsewhere).
  if (!isEquipToggle(item, changes)) return;
  const actor = item.parent;
  if (!managesLoadout(actor) || !primaryResponder(actor)) return;

  // Serialised with every other sync on this actor — see queueSync. The loadout
  // is READ INSIDE the queued step, not before it: a loadout computed while an
  // earlier sync was still settling describes a state that has already moved on.
  // The weapon rows are awaited first, so a draw in the first seconds after load
  // is weighed from the sizes the rows state.
  return queueSync(actor, equipmentSets.loadout.command(async () => {
    await rowsSettled();
    const loadout = getLoadout(actor);
    // The hold is read on the responder's own copy of the actor: the flag is
    // stored, so it arrives here ahead of the placements it holds.
    const blocking = blockingViolations(loadout, actor);

    if (blocking.length && mode() === ENFORCE.RESOLVE) {
      await autoResolve(actor, loadout, blocking);
      return; // autoResolve triggers a fresh updateItem which rebuilds the effect
    }
    if (blocking.length && mode() === ENFORCE.ADVISORY) {
      ui.notifications.info(`${actor.name}: ${blocking.map(violationMessage).join(" ")}`);
    }

    await syncLoadoutEffect(actor, loadout);
    Hooks.callAll(HOOKS.LOADOUT_CHANGED, actor, loadout);
  }, { refuse: refuseQuiet }));
}

/**
 * Auto-unequip the minimum set of items to reach a legal loadout, newest-first.
 */
async function autoResolve(actor, loadout, blocking) {
  const toUnequip = new Map(); // itemId → item
  for (const v of blocking) {
    if (v.type === VIOLATION.MULTIPLE_ARMOR || v.type === VIOLATION.TOO_MANY_SHIELDS) {
      for (const it of v.items) toUnequip.set(it.id, it);
    } else if (v.type === VIOLATION.HAND_OVERFLOW) {
      // Drop candidates (shields first, then extra weapons) until hands fit.
      let over = loadout.handsUsed - loadout.handBudget;
      for (const it of v.items) {
        if (over <= 0) break;
        toUnequip.set(it.id, it);
        over -= 1; // each freed 1-hand item; approximation, re-checked below
      }
    }
  }
  if (!toUnequip.size) return;

  const updates = [...toUnequip.values()].map((it) => ({ "_id": it.id, "system.equipped": false }));
  await actor.updateEmbeddedDocuments("Item", updates);
  const names = [...toUnequip.values()].map((i) => i.name).join(", ");
  // SAY WHY, not just what. Naming only the item removed describes a sheet
  // refusing an equip for no stated reason; the violation that forced it is
  // already in hand, and it is the half the player can act on.
  const reason = blocking.map(violationMessage).join(" ");
  notifyGuidance("warn",
    `${reason} ${
      game.i18n.format("ACKS-EQUIPMENT.notify.autoUnequipped", { items: names })
    }`,
  );
  for (const v of blocking) Hooks.callAll(HOOKS.EQUIP_BLOCKED, actor, v.items?.[0], { reason: violationMessage(v), resolution: "resolve" });
}

/**
 * ONE SYNC AT A TIME PER ACTOR.
 *
 * `syncLoadoutEffect` is read-modify-write, and a single user action can fire
 * several routes into it at once (see docs/equipment/DECISIONS.md,
 * "Concurrent syncs could create duplicate loadout effects (2026-09-22)").
 * `primaryResponder` does not help: it settles WHICH CLIENT writes, not how
 * many writes that client has in flight.
 *
 * Queueing behind the actor's own pending sync serialises them without
 * blocking anything else, and the queue is dropped once it drains. A failed
 * sync does not hold the next one; its error is reported by the caller.
 */
const syncQueue = keyedLanes();

function queueSync(actor, run) {
  return syncQueue(actor.uuid ?? actor.id, run);
}

/** @type {WeakMap<Actor, Promise<unknown>>} the rebuild each actor has queued and not begun */
const queuedRebuilds = new WeakMap();

/**
 * Rebuild the loadout effect without an equip toggle (e.g. style/prof change).
 * One still waiting its turn reads the actor when that comes, so it answers for
 * every plain ask made meanwhile: a delivery of twenty items asks twenty times.
 * Writes only from the tables it read: the loadout's tables are loaded first.
 * `anySeat` lifts the responder test for the seat that wrote a table, whichever
 * Judge's window that is, since the figure stored is the writer's to refresh.
 * @param {Actor} actor
 * @param {{anySeat?: boolean, last?: boolean}} [options] `last` as `syncLoadoutEffect` reads it
 */
export async function refreshLoadout(actor, { anySeat = false, last = false } = {}) {
  if (!managesLoadout(actor) || !(anySeat || primaryResponder(actor))) return;
  const plain = !(anySeat || last);
  const waiting = plain ? queuedRebuilds.get(actor) : undefined;
  if (waiting) {
    await waiting;
    return;
  }
  const run = queueSync(actor, equipmentSets.loadout.command(async () => {
    await rowsSettled();
    if (plain) queuedRebuilds.delete(actor);
    const loadout = getLoadout(actor);
    await syncLoadoutEffect(actor, loadout, { last });
    Hooks.callAll(HOOKS.LOADOUT_CHANGED, actor, loadout);
  }, { refuse: refuseQuiet }));
  if (plain) queuedRebuilds.set(actor, run);
  try {
    await run;
  } finally {
    if (queuedRebuilds.get(actor) === run) queuedRebuilds.delete(actor);
  }
}

/* -------------------------------------------- */
/*  The hold: the loadout, current at the write  */
/* -------------------------------------------- */

/**
 * The longest a hold stands without the responder's effect write arriving, in
 * milliseconds: a timing choice, not a rule. Past it the actor prepares from
 * the stored effect alone.
 */
export const LOADOUT_HOLD_MS = 3000;

/**
 * The loadout changes held per actor until the effect's own sync lands:
 * `{changes, from, timer}`, where `from` is the hash of the stored effect the
 * changes were computed against. Keyed by the actor instance the item hook ran
 * on, so a hold dies with it.
 */
const holds = new WeakMap();

/** Actors with a hold computation already queued for this tick. */
const queuedHolds = new WeakSet();

/** Whether a change model carries a phase (v14 and later), which core's loop filters on. */
const changesCarryPhase = () => Boolean(foundry.documents?.ActiveEffect?.implementation?.CHANGE_PHASES);

/** The hash of the loadout effect as stored; a missing effect hashes as no changes. */
function storedHash(actor) {
  const effect = findLoadoutEffect(actor);
  return changesHash(effect?.changes ?? [], effect?.flags?.[MODULE_ID]?.[LOADOUT_PARTS_FLAG] ?? []);
}

/** Forget an actor's hold and its timer, without touching the actor. */
function forgetHold(actor) {
  const hold = holds.get(actor);
  if (!hold) return false;
  clearTimeout(hold.timer);
  holds.delete(actor);
  return true;
}

/**
 * Compute the loadout the actor would have once the sync lands and, when it
 * differs from the stored effect, hold it and prepare the actor again; when it
 * is the same, release any hold. Reads the loadout once, whatever number of
 * item events asked.
 */
function settleHold(actor) {
  // A figure computed from a table that has not loaded would be held as if the table were empty: the sync writes it once they are in hand.
  if (!rowsInHand() || !gearRulesKnown(actor)) return;
  const { changes, parts } = buildLoadoutParts(actor, getLoadout(actor));
  const from = storedHash(actor);
  if (changesHash(changes, parts) === from) {
    if (forgetHold(actor)) actor.reset();
    return;
  }
  forgetHold(actor);
  const phased = changesCarryPhase() ? changes.map((c) => ({ ...c, phase: "initial" })) : changes.map((c) => ({ ...c }));
  const hold = {
    changes: phased,
    from,
    timer: setTimeout(() => {
      if (holds.get(actor) !== hold) return;
      holds.delete(actor);
      try {
        actor.reset();
      } catch (error) {
        console.warn(`${MODULE_ID} | could not prepare ${actor.name} again once its loadout hold ran out`, error);
      }
    }, LOADOUT_HOLD_MS),
  };
  holds.set(actor, hold);
  actor.reset();
}

/**
 * Make an equip write resolve with the loadout current. Called synchronously
 * from the create, update and delete hooks of an item that moves the loadout:
 * Foundry prepares the actor before those hooks and resolves the caller only
 * after them, so a hold in place by the end of the tick is what the caller's
 * next read sees, where the effect sync is one round trip later. One
 * computation runs per actor and tick however many items the operation
 * touched, on a microtask, which runs before any continuation the operation's
 * own promises hand the caller. Acts on a seat owning the actor, whether or not
 * it is the one that writes the effect, and only while the weapon rows are in
 * hand (`rowsInHand`): a loadout read from a stale row table is left to the
 * sync.
 * @param {Actor} actor
 */
export function holdLoadout(actor) {
  if (!managesLoadout(actor) || !actor.isOwner || queuedHolds.has(actor)) return;
  queuedHolds.add(actor);
  queueMicrotask(() => {
    queuedHolds.delete(actor);
    try {
      settleHold(actor);
    } catch (error) {
      console.error(`${MODULE_ID} | holding the loadout failed; the sync writes it`, error);
    }
  });
}

/**
 * The provider `lib/patches/prepared-changes.mjs` reads: the changes held for
 * an actor, or null where none stand. A hold ends here, without a prepare of
 * its own, once the stored effect differs from the one it was computed against,
 * since the effect write has landed and the actor prepares from it.
 * @param {object} actor
 * @returns {object[]|null}
 */
export function heldLoadout(actor) {
  const hold = holds.get(actor);
  if (!hold) return null;
  if (storedHash(actor) !== hold.from) {
    forgetHold(actor);
    return null;
  }
  return hold.changes;
}
