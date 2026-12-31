// @ts-check
/** Telling a seat why a hiring press or an edit of a place's lists did nothing. */
import { reasonShown } from "../../lib/greyed.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { writerWords } from "../engine/hiring-press.mjs";
import { writePlaceList } from "../engine/market-lists.mjs";
import { refuseSay, TABLES_UNLOADED } from "../rules.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.board";
const say = makeLoc(LANG_PREFIX);

/** The refusals told already: a missing import by the page's own line, no Judge to ask by the writer. */
const SILENT = new Set(["arrivals-missing", "tables-missing", "no-market-class", "no-writer"]);

/**
 * Say why a press did nothing, or how far it got.
 * @param {import("../engine/hiring-press.mjs").HiringAnswer} answer
 * @returns {boolean} whether it was refused
 */
export function refused({ error, why, passable }) {
  if (!error) return false;
  if (error === "refused") {
    const { why: rule, cap = "" } = /** @type {import("../rules/board-reach.mjs").Refusal} */ (why);
    const text = say(`why.${rule}`, { cap: String(cap) });
    notifyGuidance("warn", passable ? reasonShown(text) : text);
  } else if (error === TABLES_UNLOADED) refuseSay();
  else if (!SILENT.has(error)) notifyGuidance("warn", writerWords(error) ?? say(`error.${error}`));
  return true;
}

/**
 * Change one of a place's lists by hand and tell a refusal.
 * @param {unknown} place
 * @param {string} edit
 * @param {object} [args]
 * @returns {Promise<boolean>} whether it was written
 */
export const editPlaceList = async (place, edit, args) => !refused(await writePlaceList(place, edit, args));
