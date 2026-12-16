/* global game, Hooks */
/**
 * The experience adjustment a character's key attributes earn, stored on the
 * character so the Class tab's note and the synchronous `xpBonusFor` read the
 * actor and no table: `flags["acks-extras"].xpBonus`, `{attr, score, bonus}`.
 * `attr` is the governing (lowest) key attribute, `score` its value when the
 * figure was computed, and `bonus` the percentage its band gives. A reader
 * counts the figure only while `score` is still the character's (`xp-bonus.mjs`
 * `storedXpBonus`).
 *
 * It is computed from the class and the `experience` bands by:
 * `settleXpFigure`, which the seat that wrote a score or the class runs through
 * the hook below; and the figure keeper, on a write of the bands. A character
 * whose class names no key attribute, or a world with no bands imported,
 * stores none (absent policy `strip`: a removed import removes the figure, and
 * `unread` is what `xpBonusForAsync` reports). A character stored before the
 * figure holds none and draws no key-attribute note until the first GM `ready`
 * after the update writes it (version 2); the system's own adjustment field
 * outranks it either way.
 */
import { MODULE_ID, FLAG_CLASSES } from "./constants.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { ATTRIBUTES } from "../lib/vocab.mjs";
import { replaced, unset } from "../lib/util.mjs";
import { classForActorAsync } from "./registry.mjs";
import { XP_BONUS_FLAG, XP_BONUS_TYPES, EXPERIENCE_DOC, computeXpBonus } from "./xp-bonus.mjs";
import { classesSets, refuseFalse } from "./rules.mjs";

const FLAG_PATH = `flags.${MODULE_ID}.${XP_BONUS_FLAG}`;

/** Whether two stored figures say the same thing. */
const sameFigure = (a, b) => !!a && !!b && a.attr === b.attr && a.score === b.score && a.bonus === b.bonus;

/** The experience adjustment figure; see the file header. */
class XpBonusFigure extends StoredFigure {
  id = "xpBonus";

  /** Raised from 1 so the first `ready` of a world updated to this figure stores it on the characters it holds. */
  version = 2;

  tables = { [EXPERIENCE_DOC]: ["keyAttributeXp"] };

  /** Strip: with no bands there is no adjustment, so a removed import removes the figure. */
  absent = ABSENT.STRIP;

  /** The `experience` set: the document `compute` reads. */
  get set() {
    return classesSets.experience;
  }

  /** Every character and monster. */
  targets() {
    return (game.actors ?? []).filter((actor) => XP_BONUS_TYPES.includes(actor.type));
  }

  /** The bound classes of the targets load first, so `compute` reads them as loaded and not as unbound. */
  async prepare() {
    await Promise.all(this.targets().map((actor) => classForActorAsync(actor)));
  }

  /**
   * The figure for `actor`, null where the class names no key attribute or no
   * band reads (the stored figure goes), and undefined where there is none to
   * remove.
   */
  compute(actor) {
    const { attr, score, bonus } = computeXpBonus(actor);
    if (!attr || bonus == null) return this.read(actor) === undefined ? undefined : null;
    return { attr, score, bonus };
  }

  /** The stored figure, or undefined where the actor holds none. */
  read(actor) {
    const stored = actor?.flags?.[MODULE_ID]?.[XP_BONUS_FLAG];
    return stored && typeof stored === "object" ? stored : undefined;
  }

  differs(actor, value) {
    return this.update(actor, value) !== null;
  }

  /** The write that stores `value` (null or undefined: removes the figure), or null where the actor already stores it. */
  update(actor, value) {
    const stored = this.read(actor);
    if (value === null || value === undefined) return stored === undefined ? null : { [FLAG_PATH]: unset() };
    return sameFigure(stored, value) ? null : { [FLAG_PATH]: replaced(value) };
  }
}

/** The adjustment figure, registered with the keeper. */
export const xpBonusFigure = figureKeeper.register(new XpBonusFigure());

/**
 * Store an actor's adjustment where it differs from what the actor holds. An
 * entry of the `experience` set: the bands and the actor's class load first,
 * and where the bands did not load nothing is written and nothing is said.
 * Resolves to whether it wrote.
 * @param {Actor} actor
 * @returns {Promise<boolean>}
 */
export const settleXpFigure = classesSets.experience.command(async function settleXpFigure(actor) {
  await classForActorAsync(actor);
  const data = xpBonusFigure.update(actor, xpBonusFigure.compute(actor));
  if (!data) return false;
  await actor.update(data);
  return true;
}, { refuse: refuseFalse });

/** Whether an update writes a score's value or replaces the scores whole. */
const touchesScores = (changes) => {
  const scores = changes?.system?.scores;
  if (scores === undefined) return false;
  if (scores === null || typeof scores !== "object") return true;
  return Object.keys(ATTRIBUTES).some((key) => scores[key] !== undefined && (scores[key]?.value !== undefined || typeof scores[key] !== "object"));
};

/** Whether an update names the class: the typed name, or the binding's uuid or key (its other keys are the level-up's records). */
const touchesClass = (changes) => {
  if (changes?.system?.details?.class !== undefined) return true;
  const flags = changes?.flags?.[MODULE_ID];
  if (!flags) return false;
  if (`-=${FLAG_CLASSES}` in flags) return true;
  const binding = flags[FLAG_CLASSES];
  if (binding === undefined) return false;
  return binding === null || typeof binding !== "object" || binding.uuid !== undefined || binding.key !== undefined;
};

/**
 * Hook an actor's creation and its update to the figure: the seat that wrote a
 * score or the class stores the figure for it, where it owns the actor.
 * Registered once, at `init`.
 */
export function registerXpFigure() {
  const settle = (actor) => {
    if (!actor.isOwner || !XP_BONUS_TYPES.includes(actor.type)) return;
    settleXpFigure(actor).catch((err) => console.error(`${MODULE_ID} | an experience adjustment could not be stored`, err));
  };
  Hooks.on("createActor", (actor, _options, userId) => {
    if (userId === game.userId && (actor.system?.details?.class || actor.flags?.[MODULE_ID]?.[FLAG_CLASSES])) settle(actor);
  });
  Hooks.on("updateActor", (actor, changes, _options, userId) => {
    if (userId === game.userId && (touchesScores(changes) || touchesClass(changes))) settle(actor);
  });
}
