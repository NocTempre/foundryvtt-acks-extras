// @ts-check
/* global foundry, game, Roll */
/**
 * The delve's own wandering monsters, for a zone that names a dungeon level and
 * no table (JJ pp. 36-37): a throw on the dungeon level's row of `monsterLevels`
 * names a monster level, and that level's table of `wandering`, a RollTable of
 * the rules compendium, is the one drawn from. A Judge's edit of either is used.
 */
import { rulesPack } from "../lib/library.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { tableDocId, tableStampId } from "../lib/table-codecs.mjs";
import { bandDie, bracketRow, citeOf, optTable } from "../lib/tables.mjs";
import { DELVE_ENCOUNTER_DOC } from "./constants.mjs";

/**
 * Throws for the monster level on a dungeon level and answers its table's
 * uuid, or null where no row or band stands for it. The throw goes to the Judges.
 * @param {number} dungeonLevel
 * @param {string} alias whose name the card carries
 * @returns {Promise<{uuid: string, level: number} | null>}
 */
export async function wanderingTable(dungeonLevel, alias) {
  const rows = /** @type {Record<string, {min?: number, max?: number, level?: number}[]> | null} */ (optTable(DELVE_ENCOUNTER_DOC, "monsterLevels"))?.[String(dungeonLevel)];
  const die = bandDie(rows);
  if (!die) return null;
  const roll = await new Roll(die).evaluate();
  const level = Number(bracketRow(rows, roll.total)?.["level"]);
  if (!level) return null;
  const cite = foundry.utils.escapeHTML(citeOf(DELVE_ENCOUNTER_DOC, "monsterLevels") ?? "");
  await postToJudges({
    speaker: { alias },
    rolls: [roll],
    flavor: `<div class="acks-formation-card"><span data-tooltip-text="${cite}">${game.i18n.format("ACKS-FORMATION.chat.wanderingLevel", { dungeon: String(dungeonLevel), monster: String(level) })}</span></div>`,
  });
  const pack = /** @type {{getUuid: (id: string) => string} | null} */ (/** @type {unknown} */ (rulesPack()));
  return pack ? { uuid: pack.getUuid(tableDocId(tableStampId(DELVE_ENCOUNTER_DOC, "wandering", String(level)))), level } : null;
}
