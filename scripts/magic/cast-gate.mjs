/* global game, ui, Roll, ChatMessage */
/**
 * The cast gate: a second claimant on the cast seam (`lib/patches/spell-use.mjs`),
 * registered after the cast window's, so it is offered only the casts that one
 * declined. It takes the cast of a spell on an actor this seat owns whose bound
 * class casts from at least one list (`listTraditions`): the spell a hand made,
 * with no effect rows, which core would cast with no regard for the list. It
 * leaves to core a spell on an actor with no class bound, a class that casts from
 * no list, and a monster.
 *
 * The gate reads the cast's standing as the cast window does (`castReading`) and
 * judges it as the Magic tab's row does (`listGate`): the spell is on none of the
 * class's lists, it is kept in the spell book outside the list's repertoire, or
 * the list's own slots at its level are all used. A spell that
 * names no list is read against no list and is never refused on that count. Gear the class can't use is only a warning (`castGear`). The caster's conditions are judged first, where the spell has no
 * rows too: ones that rule casting out (`forbidden`) block a Player and warn a Judge as the list does. A Player is blocked, with a notification, before core's cast
 * runs: nothing is spent and nothing is written. A Judge is warned and the cast
 * goes on. The cast itself stays core's (`spend()`: the count and the card); where
 * it ran and the list has a slot row, the list's used count rises by one, the same
 * write the cast window makes. After the spend a caster's condition or a formula gone makes its failure throw as in the cast window, on a card of its own beside the system's. No window or prompt opens, and where the world holds
 * no slot maximum the capacity is unknown and nothing blocks.
 */
import { MODULE_ID, SPELL_TYPE } from "./constants.mjs";
import { listTraditions, spendsFromPool, spentBy } from "./cast-capacity.mjs";
import { VERDICT, castVerdicts, listGate } from "./cast-plan.mjs";
import { castGear } from "./cast-gear.mjs";
import { castReading, failThrowOf, goneOf } from "./cast-spell.mjs";
import { postCastCard } from "./cast-card.mjs";
import { CAST_MODES } from "./cast-rows.mjs";
import { newCastId } from "./spell-effect.mjs";
import { subjectOf } from "../lib/conditions.mjs";
import { addSpellUseClaimant, refusesBoard, removeSpellUseClaimant } from "../lib/patches/spell-use.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The claimant's key on the cast seam. */
export const CAST_GATE_KEY = `${MODULE_ID}.magic.castGate`;

/** @typedef {{gone?: typeof goneOf, rollDie?: (formula: string) => Promise<{total: number}>, post: (card: object, rolls: Roll[], actor: Actor) => Promise<unknown>}} ThrowDeps */

/** @type {ThrowDeps} What the failure throw of a spent cast reads and writes. */
const throwDeps = {
  gone: goneOf,
  rollDie: (formula) => /** @type {Promise<{total: number}>} */ (/** @type {unknown} */ (new Roll(formula).evaluate())),
  post: (card, rolls, actor) => postCastCard(card, { rolls, mode: game.settings.get("core", "messageMode"), speaker: ChatMessage.getSpeaker({ actor }) }),
};

/**
 * The world readers a gate run uses, as the live world gives them; a test
 * supplies its own. `classFor` is absent here: the claimant is given the classes
 * feature's lookup. `pools` and `adjustPool` may answer a promise.
 */
const liveDeps = () => ({
  pools: async (actor) => (await import("../classes/casting.mjs")).poolState(actor),
  adjustPool: async (actor, tradition, slotKey, amount) => (await import("../classes/casting.mjs")).adjustPool(actor, tradition, slotKey, amount),
  isGM: () => game.user.isGM,
  gear: castGear,
  notifyText: notifyGuidance,
  ...throwDeps,
  notify: (level, key) => notifyGuidance(level, game.i18n.localize(`ACKS-MAGIC.cast.notice.${key}`)),
});

/**
 * Does the gate take this cast? A spell item on an actor this seat owns whose
 * bound class casts from at least one list. Everything else stays the system's.
 * @param {Item} item
 * @param {((actor: object) => object|null)|null} classFor  the classes feature's `classForActor`; without it nothing is taken
 */
export function castGateClaims(item, classFor) {
  if (item?.type !== SPELL_TYPE || item.parent?.isOwner !== true || typeof classFor !== "function") return false;
  return listTraditions(classFor(item.parent)?.system?.casting).length > 0;
}

/**
 * Gate and spend one cast of a spell the cast window did not take. Reads the
 * cast's standing, refuses a Player a spell its caster's conditions rule out, off the class's lists, kept in the
 * spell book only, or with no slot left (`spend` is never called and nothing is
 * written), warns a Judge and goes
 * on, calls `spend()` and raises the list's used count where the cast spends from
 * a list's slots, then makes the failure throw the cast owes.
 *
 * @param {Item} item
 * @param {{tradition?: string, event?: Event}} [options]  the cast's options from the seam; `tradition` is the key of the list the cast was pressed under
 * @param {() => Promise<boolean>} spend  the seam's once-only door to the system's cast
 * @param {{classFor: (actor: object) => object|null, pools: (actor: object) => object[]|Promise<object[]>, adjustPool: (actor: object, tradition: string, slotKey: string, amount: number) => Promise<void>, isGM: () => boolean, notify: (level: string, key: string) => void, notifyText?: (level: string, text: string) => void, gear?: typeof castGear} & Partial<ThrowDeps>} [deps]  the world readers, `blocked.<key>` and `verdict.<key>` being the cast notices' keys
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function castGateRun(item, options, spend, deps = liveDeps()) {
  if (refusesBoard(options)) return { ok: false, reason: "noBoard" };
  const actor = item.parent;
  const classItem = deps.classFor(actor);
  const pools = await deps.pools(actor);
  const { found: standing, offList, bookOnly, capacity } = castReading(actor, item, { classItem, pools, tradition: typeof options?.tradition === "string" ? options.tradition : null });
  const isGM = deps.isGM() === true;
  // A caster's conditions that rule casting out are judged before the list, for a spell with no rows too.
  const barred = castVerdicts({ statuses: [...(subjectOf(actor)?.statuses ?? [])], isGM }).find((v) => v.key === VERDICT.forbidden);
  const found = [barred, listGate({ capacity, offList, bookOnly, isGM })].filter(Boolean);
  const stop = found.find((v) => v.severity === "block");
  if (stop) {
    deps.notify("warn", `blocked.${stop.key}`);
    return { ok: false, reason: stop.key };
  }
  for (const v of found) deps.notify("warn", `verdict.${v.key}`);
  const gear = standing && deps.gear ? deps.gear(actor) : null;
  if (gear) deps.notifyText?.("warn", gear.notice);
  const spent = await spend();
  if (spent === true && spendsFromPool(capacity)) await deps.adjustPool(actor, capacity.tradition, capacity.slotKey, spentBy(capacity));
  if (spent !== true) return { ok: false, reason: "notSpent" };
  await postFailThrow(item, standing?.tradition ?? null, deps);
  return { ok: true };
}

/**
 * Make the failure throw a spent cast owes, if any, and post it on a cast card with no rows.
 * @param {Item & {parent: Actor}} item
 * @param {import("./spell-known-live.mjs").CastingList | null} tradition
 * @param {ThrowDeps} deps
 */
async function postFailThrow(item, tradition, deps) {
  const actor = item.parent;
  const made = await failThrowOf(item, actor, { statuses: actor.statuses, tradition, rollDie: deps.rollDie, formula: await deps.gone?.(item, tradition, null) });
  if (!made) return;
  const card = { castId: newCastId(), spellUuid: item.uuid, spellName: item.name, casterUuid: actor.uuid, casterName: actor.name, mode: CAST_MODES.normal, order: [], rows: {}, targets: {}, entries: {}, castFail: made.record };
  await deps.post(card, made.roll ? [made.roll] : [], actor);
}

/**
 * The claimant for the cast seam. `claims` is synchronous.
 * @param {object} [deps]  see `castGateRun`; `classFor` here is the lookup `claims` and the run use where `claim` gives none
 * @param {{classFor?: ((actor: object) => object|null)|null, classForAsync?: ((actor: object) => Promise<object|null>)|null}} [claim]  the classes feature's `classForActor` and `classForActorAsync`; the claimant's `ready` awaits the second so the bound class is held when `claims` asks the first
 */
export function castGateClaimant(deps = liveDeps(), { classFor = null, classForAsync = null } = {}) {
  const lookup = classFor ?? deps.classFor ?? null;
  const wait = classForAsync ?? deps.classForAsync ?? null;
  return {
    key: CAST_GATE_KEY,
    ready: async (item) => {
      if (item?.type !== SPELL_TYPE || item.parent?.isOwner !== true || typeof wait !== "function") return;
      await wait(item.parent);
    },
    claims: (item) => castGateClaims(item, lookup),
    cast: (item, options, spend) => castGateRun(item, options, spend, { ...deps, classFor: lookup }),
  };
}

let unregister = null;

/**
 * Register the claimant after the cast window's. Once, at `init`; a second call
 * replaces the first.
 * @param {{classFor?: ((actor: object) => object|null)|null, classForAsync?: ((actor: object) => Promise<object|null>)|null}} [claim]  the classes feature's `classForActor`, without which the gate takes nothing, and `classForActorAsync`
 * @returns {() => void}
 */
export function registerCastGate(claim = {}) {
  unregister?.();
  addSpellUseClaimant(castGateClaimant(undefined, claim));
  let done = false;
  const off = () => {
    if (done) return;
    done = true;
    removeSpellUseClaimant(CAST_GATE_KEY);
    if (unregister === off) unregister = null;
  };
  unregister = off;
  return off;
}
