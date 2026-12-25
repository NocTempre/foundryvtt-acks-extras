// @ts-check
/**
 * A creature larger than a man hits less often and pierces armor (JJ 391), where
 * the campaign turns the rule on. The attack throw takes two rows of its own: the
 * penalty of the attacker's size, and as much of its armor penetration as the
 * target has armor to pierce. Both are in the attack window's figures, where a
 * hand changes them.
 */
import { LANG, SETTINGS } from "./constants.mjs";
import { acReadings } from "./loadout.mjs";
import { setting } from "./settings.mjs";
import { rankOfSize, sizeRank } from "../lib/actor-read.mjs";
import { addAttackContributor } from "../lib/patches/attack-throw.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";

/** @typedef {{label: string, value: number | string}} Row */
/** @typedef {{actor: Actor.Implementation, targetActor: Actor.Implementation | null}} AttackCtx */

/** The imported document of the Judges Journal's optional rules, and its table of large attackers. */
export const OPTIONAL_DOC = "optionalRules";
const LARGE_TABLE = "largeAttackers";
const LARGE_PREFIX = `${LANG}.largeAttacker`;
const loc = makeLoc(LARGE_PREFIX);

/**
 * The printed figures of a size: the table's rows run from man-sized up, one to a size.
 * @param {number | null} rank
 * @returns {{penalty: number, pierces: number} | null} null for a creature no larger than a man, and with nothing imported
 */
export function largeFigures(rank) {
  const man = rankOfSize("man");
  if (rank === null || man === null || rank <= man) return null;
  const table = /** @type {Record<string, {attackThrowPenalty?: unknown, armorPenetration?: unknown}> | null} */ (optTable(OPTIONAL_DOC, LARGE_TABLE) ?? null);
  const row = Object.values(table ?? {})[rank - man];
  const penalty = numOrNull(row?.attackThrowPenalty);
  const pierces = numOrNull(row?.armorPenetration);
  return penalty === null || pierces === null ? null : { penalty: -Math.abs(penalty), pierces: Math.abs(pierces) };
}

/**
 * How much of a target's Armor Class is armor and shield; a creature that wears none has none to pierce.
 * @param {Actor.Implementation | null} target
 * @returns {number}
 */
function armorOf(target) {
  if (target?.type !== ACTOR_TYPE.character) return 0;
  const { ac } = /** @type {{ac?: {value?: unknown}}} */ (target.system);
  return Math.max(0, (numOrNull(ac?.value) ?? 0) - acReadings(/** @type {Actor.Stored} */ (target)).unarmoured);
}

const contributor = Object.freeze({
  /** @returns {Promise<unknown> | undefined} */
  ready: () => (setting(SETTINGS.LARGE_ATTACKERS) ? ensure(OPTIONAL_DOC, [LARGE_TABLE]) : undefined),
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  attack(ctx, _type, rows) {
    const figures = setting(SETTINGS.LARGE_ATTACKERS) ? largeFigures(sizeRank(ctx.actor)) : null;
    if (!figures) return rows;
    const pierced = Math.min(figures.pierces, armorOf(ctx.targetActor));
    return [...rows, { label: loc("size"), value: figures.penalty }, ...(pierced ? [{ label: loc("pierces"), value: pierced }] : [])];
  },
});

/** Take the rule's seat at the attack throw. */
export function installLargeAttacker() {
  addAttackContributor(contributor, "largeAttackers");
}
