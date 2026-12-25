// @ts-check
/**
 * What an entry states by position in its own description, read over the page's
 * fields: its defenses, its leaders' figures and the parts of its group.
 */
import { mergeDefenses, statedDefenses } from "./transforms/defense-bands.mjs";
import { statedLeaders } from "./transforms/leader-figures.mjs";
import { statedParts } from "./ecology-recipe.mjs";
import { nodeText } from "./prose.mjs";
import { descriptionText } from "./text-spans.mjs";

/** @typedef {import("./transforms/defense-bands.mjs").Bands} Bands */
/** @typedef {{defenseCells?: import("./transforms/defense-bands.mjs").Statement, leaderCells?: import("./transforms/leader-figures.mjs").LeaderCells, recipeCells?: import("./ecology-recipe.mjs").PartCells[]}} Stated */

/**
 * An executed node with the entry's statements added to its fields, its own defenses before its type's.
 * @param {object} read `executeEntry`'s result
 * @param {unknown} book the cookbook it read from, or a view of one
 * @returns {object}
 */
export function withStated(read, book) {
  const { id, fields } = /** @type {{id: string, fields?: {defenses?: Bands, description?: {text?: string}[]}}} */ (read);
  const entry = /** @type {{entries?: {[id: string]: Stated}}|undefined} */ (book)?.entries?.[id];
  if (!entry || !fields?.description) return read;
  const { defenseCells, leaderCells, recipeCells } = entry;
  const text = descriptionText(fields.description);
  const own = statedDefenses(defenseCells, text, id);
  const defenses = own && fields.defenses ? mergeDefenses(own, fields.defenses) : own ?? fields.defenses;
  const leaders = statedLeaders(leaderCells, text, id);
  const groupParts = statedParts(recipeCells, (section) => String(nodeText(read, section)), id);
  return { ...read, fields: { ...fields, ...(defenses && { defenses }), ...(leaders && { leaders }), ...(groupParts && { groupParts }) } };
}
