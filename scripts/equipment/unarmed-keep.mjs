/* global game, ui */
/**
 * Where a die typed into the Unarmed Strike prompt is kept: the world's rules
 * table where the seat may write it (`mayWriteTables`), else the character,
 * with an offer forwarded to the Judge (`unarmed-offer.mjs`).
 */
import { LANG, MODULE_ID, ACTOR_FLAGS } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { PRINTED_FIGURE_TABLES } from "./attack-mods.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { notifyFault } from "../lib/notify.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {object} TableWriter  The `ruledata-import` members this file calls.
 * @property {() => boolean} [mayWriteTables]
 * @property {(docId: string, tableId: string, data: object) => Promise<boolean>} [setTable]
 */

/**
 * The `ruledata-import` provider, or nothing where none is registered.
 * @returns {TableWriter | null | undefined}
 */
const provider = () => /** @type {{services?: {get?: (name: string) => TableWriter | null}} | undefined} */ (globalThis.acksExtras?.lib)?.services?.get?.("ruledata-import");

/** Whether this seat may keep a die for the world: the provider's test of who may write a rules table. */
export const mayKeepUnarmedDie = () => provider()?.mayWriteTables?.() === true;

/**
 * Which keep this seat is offered for a strike by `actor`: `"world"` where it
 * may write the rules table, else `"character"` where Foundry lets it update
 * the actor, else null.
 * @returns {"world"|"character"|null}
 */
export function keepScopeFor(actor) {
  if (mayKeepUnarmedDie()) return "world";
  if (actor?.canUserModify?.(game.user, "update")) return "character";
  return null;
}

/**
 * Keep `die` as the world's unarmed die: the `unarmedStrike` table's damage,
 * written as the Judge's own through the `ruledata-import` contract.
 * Resolves whether it was written; a failure is said on the screen.
 * @param {string} die
 * @returns {Promise<boolean>}
 */
export async function keepUnarmedDie(die) {
  const svc = provider();
  try {
    if (typeof svc?.setTable !== "function") throw new Error("no provider can write a table");
    await svc.setTable(RULEDATA_DOC, PRINTED_FIGURE_TABLES.unarmed, { damage: die });
    return true;
  } catch (error) {
    console.warn(`${MODULE_ID} | the unarmed die was not kept`, error);
    notifyFault("warn", loc("damagePrompt.keepFailed"));
    return false;
  }
}

/**
 * Keep `die` on the character: the flag its Unarmed Strike reads first.
 * Resolves whether it was written; a failure is said on the screen.
 * @param {Actor} actor
 * @param {string} die
 * @returns {Promise<boolean>}
 */
export async function keepCharacterDie(actor, die) {
  try {
    await actor.setFlag(MODULE_ID, ACTOR_FLAGS.UNARMED_DIE, die);
    return true;
  } catch (error) {
    console.warn(`${MODULE_ID} | the character's unarmed die was not kept`, error);
    notifyFault("warn", loc("damagePrompt.keepCharacterFailed", { name: actor?.name ?? "" }));
    return false;
  }
}

/**
 * Clear the die kept on a character, so its strike reads the world's. Resolves
 * whether the flag is gone.
 * @param {Actor} actor
 * @returns {Promise<boolean>}
 */
export async function clearCharacterDie(actor) {
  try {
    await actor.unsetFlag(MODULE_ID, ACTOR_FLAGS.UNARMED_DIE);
    return true;
  } catch (error) {
    console.warn(`${MODULE_ID} | the character's unarmed die was not cleared`, error);
    return false;
  }
}
