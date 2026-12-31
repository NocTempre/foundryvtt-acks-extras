/**
 * Stage 2 transform: the save class, level and targets a creature's staged
 * figures stand for, from the stat block's Save and Hit Dice cells. It reads
 * staged records only (a block's `stats`, a template row's cells, a statline's
 * `save` and `hd`) and the progressions the world imported: it opens no book,
 * matches no word and names no book. The letter and digit split of a printed
 * save is `parseSaveAs`; which class an abbreviation names is
 * `monsters/save-progressions.mjs`; a block printing no save takes the fighter
 * line at its Hit Dice's save level.
 */
import { parseSaveAs } from "../stats.mjs";
import { saveLevelMax } from "../stat-ranges.mjs";
import { saveLevelOf, saveValues } from "../../monsters/leader-cell.mjs";
import { NORMAL_HUMAN, monsterSaveRow, saveClassOfAbbr } from "../../monsters/save-progressions.mjs";
import { SAVE_CLASSES } from "../../monsters/config.mjs";

/**
 * The save class, level and targets a creature's figures stand for, as
 * `{saveAs, saves, unmapped}` (`saves` is the row in core's keys, null where
 * nothing is imported for the class and level). A printed abbreviation names
 * its class at its level (`unmapped` where no class owns it: no class, no
 * targets); no save printed but a class printed takes that class at its level
 * (`saveAs` only where the class is one `SAVE_CLASSES` lists); neither saves on
 * the fighter line at the Hit Dice's save level (`saveLevelOf`), and with no
 * rating nothing at all.
 *
 * @param {{abbr?: string, level?: number|null, className?: string, hd?: *}} printed
 */
export function savesOf({ abbr = "", level = null, className = "", hd = null } = {}) {
  const none = { saveAs: null, saves: null, unmapped: false };
  if (String(abbr).trim()) {
    const cls = saveClassOfAbbr(abbr);
    if (!cls) return { ...none, unmapped: true };
    const at = NORMAL_HUMAN.has(String(abbr).trim().toUpperCase()) ? 0 : Number.isFinite(level) ? level : 0;
    return { saveAs: { class: cls, level: at }, saves: monsterSaveRow({ class: cls, level: at }), unmapped: false };
  }
  const named = String(className).toLowerCase().replaceAll(/[^a-z]/g, "");
  if (named) {
    const at = Number.isFinite(level) ? level : 0;
    const key = Object.keys(SAVE_CLASSES).find((k) => k.toLowerCase() === named);
    return { saveAs: key ? { class: key, level: at } : null, saves: monsterSaveRow({ class: key ?? named, level: at }), unmapped: false };
  }
  const at = saveLevelOf(hd);
  if (at == null) return none;
  return { saveAs: { class: "fighter", level: at }, saves: monsterSaveRow({ class: "fighter", level: at }), unmapped: false };
}

/**
 * The saves of one stat block's staged cells: `{saveAs, saves, unmapped}` as
 * `savesOf` gives them, with `saves` already in `system.saves`' shape
 * (`{<save>: {value}}`), null where no targets are imported.
 *
 * @param {{save?: *, hitDice?: *}} stats the block's Save and Hit Dice cells
 * @returns {{saveAs: {class: string, level: number, levelMax?: number}|null, saves: object|null, unmapped: boolean}}
 */
export function blockSaves(stats) {
  const printed = parseSaveAs(stats?.save);
  const { saveAs, saves, unmapped } = savesOf({ abbr: printed?.abbr, level: printed?.level, hd: stats?.hitDice });
  const levelMax = saveLevelMax(stats.save);
  return { saveAs: saveAs && levelMax !== null ? { ...saveAs, levelMax } : saveAs, saves: saves ? saveValues(saves) : null, unmapped };
}
