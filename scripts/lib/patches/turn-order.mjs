// @ts-check
/* global CONFIG, CONST, game, ui */
/**
 * Core patch: combatants tied on initiative sort into one order on every seat.
 *
 * `AcksCombat#setupTurns` sorts with the system's `sortCombatantsACKS`, and
 * `combat.turn` indexes that order. The system's comparator answers the same
 * sign in both directions for two combatants of the same side, so such a pair
 * is ordered by the engine's sort and its input order, which differ between
 * clients.
 *
 * This wrapper leaves a pair with different initiative to the system. On a tie:
 * a combatant on the outnumbering side sorts after one that is not; else a
 * hostile one sorts first; else the lower combatant id sorts first. The id is
 * the one key identical on every client.
 *
 * `setupTurns` passes the comparator unbound, so nothing here reads `this`.
 *
 * See docs/lib/DECISIONS.md, "Tied initiative sorts the same on every seat".
 */
import { MODULE_ID } from "../constants.mjs";

/** The wrapped method's path, as libWrapper takes it. */
const TARGET = "CONFIG.Combat.documentClass.prototype.sortCombatantsACKS";

/** @typedef {{register: (owner: string, path: string, wrapper: (...args: never[]) => unknown, kind: "MIXED" | "WRAPPER") => unknown}} LibWrapper */
/** @typedef {{id?: string | null, initiative?: number | null, flags?: {acks?: {outnumbering?: unknown}}, token?: {disposition?: number} | null}} TiedCombatant */
/** @typedef {(a: TiedCombatant | null | undefined, b: TiedCombatant | null | undefined, ...rest: unknown[]) => number} SortCombatants */
/** @typedef {{sortCombatantsACKS?: SortCombatants}} CombatProto */

/**
 * The libWrapper API, or undefined where the module is not active.
 * @returns {LibWrapper | undefined}
 */
function libWrapperApi() {
  return /** @type {{libWrapper?: LibWrapper}} */ (globalThis).libWrapper;
}

/**
 * Core's config, read for the Combat document class, which is absent before the system sets it.
 * @returns {{Combat?: {documentClass?: {prototype?: Combat}}}}
 */
function combatConfig() {
  return CONFIG;
}

/**
 * The world's combats, or undefined before the game holds them.
 * @returns {Iterable<Combat> | undefined}
 */
function loadedCombats() {
  return typeof game === "undefined" ? undefined : game.combats;
}

/**
 * The combat tracker, or null before it is drawn.
 * @returns {{render?: () => unknown} | null | undefined}
 */
function combatTracker() {
  return typeof ui === "undefined" ? undefined : ui.combat;
}

/**
 * The token disposition constants, or undefined before core defines them.
 * @returns {{TOKEN_DISPOSITIONS?: {HOSTILE?: number}} | undefined}
 */
function coreConstants() {
  return typeof CONST === "undefined" ? undefined : CONST;
}

/**
 * Whether the combatant sits on the side the system flagged as outnumbering.
 * @param {TiedCombatant | null | undefined} combatant
 * @returns {boolean}
 */
function isOutnumbering(combatant) {
  return Boolean(combatant?.flags?.acks?.outnumbering);
}

/**
 * Whether the combatant's token is hostile.
 * @param {TiedCombatant | null | undefined} combatant
 * @returns {boolean}
 */
function isHostile(combatant) {
  const hostile = coreConstants()?.TOKEN_DISPOSITIONS?.HOSTILE ?? -1;
  return combatant?.token?.disposition === hostile;
}

/**
 * The tied-initiative order: negative when `a` sorts first, positive when `b`
 * does, zero only for the same combatant. A total order on the combatants of
 * one combat: it compares the tuple (outnumbering, not hostile, id).
 * @param {TiedCombatant | null | undefined} a
 * @param {TiedCombatant | null | undefined} b
 * @returns {number}
 */
export function compareTied(a, b) {
  const out = Number(isOutnumbering(a)) - Number(isOutnumbering(b));
  if (out) return out;
  const hostile = Number(isHostile(b)) - Number(isHostile(a));
  if (hostile) return hostile;
  const idA = a?.id ?? "";
  const idB = b?.id ?? "";
  if (idA === idB) return 0;
  return idA < idB ? -1 : 1;
}

/**
 * MIXED form: the system's comparator answers a pair with different
 * initiative, and this answers a tie without calling it.
 * @param {SortCombatants} wrapped
 * @param {TiedCombatant | null | undefined} a
 * @param {TiedCombatant | null | undefined} b
 * @param {...unknown} rest
 * @returns {number}
 */
function onSort(wrapped, a, b, ...rest) {
  if ((a?.initiative ?? null) !== (b?.initiative ?? null)) return wrapped(a, b, ...rest);
  return compareTied(a, b);
}

/**
 * Sort each loaded combat's turns again, in memory and with no write, and
 * redraw the tracker; a combat set up before the wrapper exists holds the
 * engine's order for ties. A combat whose turns are locked is left as
 * `setupTurns` leaves it.
 */
export function resortCombats() {
  for (const combat of loadedCombats() ?? []) {
    try {
      combat.setupTurns();
    } catch (error) {
      console.warn(`${MODULE_ID} | combat ${combat.id}: sorting its turns again failed`, error);
    }
  }
  void combatTracker()?.render?.();
}

/**
 * Install at `ready`, when the combat class is final, and re-sort the combats
 * the world loaded. Unconditional and settingless. The only owner of the
 * wrapped method.
 */
export function installTurnOrderPatch() {
  const proto = /** @type {CombatProto | undefined} */ (combatConfig().Combat?.documentClass?.prototype);
  if (typeof proto?.sortCombatantsACKS !== "function") {
    console.warn(`${MODULE_ID} | no Combat#sortCombatantsACKS to wrap; combatants tied on initiative may order differently on each seat.`);
    return;
  }
  const lib = libWrapperApi();
  if (lib?.register) {
    lib.register(MODULE_ID, TARGET, onSort, "MIXED");
  } else {
    const original = proto.sortCombatantsACKS;
    /**
     * @this {CombatProto}
     * @param {Parameters<SortCombatants>} args
     * @returns {number}
     */
    proto.sortCombatantsACKS = function sortCombatantsACKS(...args) {
      return onSort.call(this, (...a) => original.apply(this, a), ...args);
    };
  }
  resortCombats();
}
