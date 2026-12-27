// @ts-check
/**
 * The spells a starting template names by their reversed form (RR p. 183): found by the reverse's own name, and granted
 * as known in that form alone.
 */
import { classForActor } from "../classes/registry.mjs";
import { libraryDocsWhere } from "../lib/library.mjs";
import { foldName } from "../lib/spell-sources.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { FLAG_SPELL, MODULE_ID } from "./constants.mjs";
import { choosesRepertoire } from "./held-lists.mjs";
import { formLearned } from "./spell-forms.mjs";

/** @typedef {{flags: Record<string, Record<string, {reversedName?: string} | undefined> | undefined>, toObject: () => {_id?: string}}} SpellDoc */
/** @typedef {{system?: {casting?: import("./held-lists.mjs").Row[]}}} Class */

/**
 * Grant the library's spell whose reverse goes by a name, known reversed on every list of the actor's class that chooses
 * its repertoire, and report the name as granted, or as unresolved where no spell's reverse is called so.
 * @param {unknown} doc  the actor
 * @param {unknown} named
 * @param {unknown} report  a template grant's own
 */
export async function grantReversed(doc, named, report) {
  const { granted, unresolved } = /** @type {{granted: string[], unresolved: string[]}} */ (report);
  const actor = /** @type {Actor.Implementation} */ (doc);
  const name = String(named);
  const held = /** @type {Iterable<SpellDoc>} */ (/** @type {unknown} */ (await libraryDocsWhere("Item", (row) => row.type === ITEM_TYPE.spell)));
  const spell = [...held].find((one) => foldName(one.flags[MODULE_ID]?.[FLAG_SPELL]?.reversedName ?? "") === foldName(name));
  if (!spell) {
    unresolved.push(name);
    return;
  }
  const { _id: _, ...data } = spell.toObject();
  const { casting = [] } = /** @type {Class | null} */ (/** @type {unknown} */ (classForActor(actor)))?.system ?? {};
  for (const { key = "" } of casting.filter((list) => choosesRepertoire(list))) {
    for (const [path, form] of Object.entries(formLearned(data, key, "reversed"))) foundry.utils.setProperty(data, path, form);
  }
  await actor.createEmbeddedDocuments("Item", [/** @type {never} */ (data)]);
  granted.push(name);
}
