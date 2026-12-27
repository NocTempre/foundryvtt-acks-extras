// @ts-check
/** Which fight a combat belongs to, read off the combat alone: the foes, the marks and the tracker all ask it. */

/** @typedef {import("./fight.mjs").FightItem} FightItem */

/** The fight a combat was begun for, null for any other. */
export function fightOf(/** @type {unknown} */ combat) {
  const { flags } = /** @type {{flags?: Record<string, {skirmish?: {fight?: string}}>}} */ (combat ?? {});
  const id = flags?.["acks-extras"]?.skirmish?.fight;
  return id ? /** @type {FightItem | null} */ (/** @type {unknown} */ (game.items.get(id) ?? null)) : null;
}
