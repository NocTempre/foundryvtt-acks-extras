// @ts-check
/* global Item, game, ui */
/**
 * Importing runtime: the pieces a custom spell is built from. One
 * `acks-extras.spellPiece` Item per priced row of the imported charts (JJ pp.
 * 339-363) and per choice a row offers, as the world's charts read, so a chart a
 * Judge edited gives its own figures. One the world holds is passed over.
 */
import { pausePoint } from "../import-run.mjs";
import { MODULE_ID } from "../constants.mjs";
import { LANG_PREFIX as MAGIC } from "../../magic/constants.mjs";
import { BUILD_PARTS } from "../../magic/spell-cost.mjs";
import { PARTS, SPELL_CHARTS, chart, chartOptions, creaturesOf, pieceData } from "../../magic/piece-library.mjs";
import { creatureByCookbookId } from "../../lib/library.mjs";
import { vocabChoices } from "../../lib/magic-vocab.mjs";
import { citeOf, ensure } from "../../lib/tables.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { lineOfClaim } from "./state.mjs";
import { createDocs, ensureFolderPath, importedItem } from "./target.mjs";
import { importNotice, notice, tablesFirst } from "../notice.mjs";

const BOOK = "jj";
const loc = makeLoc(MAGIC);

/**
 * The pieces of one chart this world does not hold, as creation data, and how many it holds.
 * @param {string} school
 * @param {import("../../magic/spell-cost.mjs").BuildPart} part
 */
async function lacking(school, part) {
  const table = `${school}${BUILD_PARTS[part]}`;
  const cite = citeOf(SPELL_CHARTS, table) ?? "";
  // The names a row's choices wear are the creatures' own, read once each is in hand.
  for (const row of Object.values(chart(table))) for (const id of creaturesOf(row)) await creatureByCookbookId(id);
  const fresh = [];
  let present = 0;
  for (const option of chartOptions(school, part)) {
    const id = `spellPiece.${table}.${option.id}`;
    if (await importedItem(id)) present++;
    else fresh.push({ ...await pieceData(school, part, option), flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, book: BOOK, kind: "kind.spellPiece", cite }, { run: false }) } } });
  }
  return { fresh, present };
}

/**
 * GM: make the spell pieces this world does not hold yet.
 * @param {{quiet?: boolean}} [options] `quiet` inside the import chain
 * @returns {Promise<unknown[]>} the Items made
 */
export async function importSpellPieces({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmItems"));
    return [];
  }
  await ensure(SPELL_CHARTS);
  const made = /** @type {unknown[]} */ ([]);
  let held = 0;
  for (const [school, label] of Object.entries(vocabChoices("spellType"))) {
    for (const part of PARTS) {
      await pausePoint();
      const { fresh, present } = await lacking(school, part);
      held += present;
      if (fresh.length === 0) continue;
      const place = await ensureFolderPath("Item", [loc("piece.folder"), label], lineOfClaim("spellPiece", /** @type {never} */ (BOOK)));
      const stored = /** @type {unknown[]} */ (await createDocs(Item, fresh.map((data) => ({ ...data, folder: place?.id ?? null }))));
      made.push(...stored.filter(Boolean));
    }
  }
  if (!quiet) ui.notifications.info(importNotice("spellPieces", made.length, held, [tablesFirst(made.length + held, BOOK)]));
  return made;
}
