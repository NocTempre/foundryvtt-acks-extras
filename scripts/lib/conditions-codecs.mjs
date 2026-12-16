// @ts-check
/**
 * The codecs of the `conditions` document's two engine tables as RollTables of
 * the rules compendium (`table-codecs.mjs`), registered when this file is
 * imported, before `init`. Pure: no Foundry import. The page reads the
 * `modifiers` table is assembled from (`disfavoredProse` and the other raw prose
 * tables) are not engine tables, have no codec and stay in the setting.
 *
 * `modifiers`: one row per condition, `part` the condition's id, one column per
 * slot the catalogue reads (`CONDITION_SLOTS`): a signed delta, a share of speed
 * or damage, the size of a die or the top of a band of results. A slot the page
 * did not yield is a blank cell and reads absent, never zero.
 *
 * `escape` (`lib/escape.mjs`): the figures of escaping a condition, stored by
 * block. One row per block, `part` the block's id (`free`, `web`), one column
 * per figure the block reads; a figure the page did not yield is a blank cell
 * and reads absent.
 *
 * Where the figures of `modifiers` are stored for a roll to read, and why, is
 * `docs/lib/DECISIONS.md`, "Every figure of a condition's row is stored on its
 * effect".
 */
import { CONDITIONS_DOC, CONDITIONS_TABLE, CONDITION_SLOTS } from "./conditions.mjs";
import { ESCAPE_TABLE, WEB_BONUS_SIZES } from "./escape.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, recordsCodec } from "./table-shapes.mjs";

/** The slots that hold a whole number: the size of a die and the top of a band of results. */
const WHOLE_SLOTS = /** @type {readonly string[]} */ (Object.freeze(["failDie", "failEdge"]));

/** Every slot any condition's row can hold, in the order the catalogue first asks for it. */
export const CONDITION_COLUMNS = Object.freeze([...new Set(Object.values(CONDITION_SLOTS).flat())]);

registerCodec(
  `${CONDITIONS_DOC}.${CONDITIONS_TABLE}`,
  recordsCodec(CONDITIONS_TABLE, { columns: CONDITION_COLUMNS.map((slot) => col(slot, WHOLE_SLOTS.includes(slot) ? "integer" : "number")) }),
);

/** The escape figures that are not whole numbers: the burning web's damage formula. */
const ESCAPE_TEXT = /** @type {readonly string[]} */ (Object.freeze(["burnDamage"]));

/** Every figure an escape block can hold, `free`'s and `web`'s, in the order the extraction reads them. */
export const ESCAPE_COLUMNS = Object.freeze([
  "contortionism",
  "breakPenalty",
  ...WEB_BONUS_SIZES.map((size) => `sizeBonus${size.charAt(0).toUpperCase()}${size.slice(1)}`),
  "grabbedAt",
  "cutAc",
  "burnAc",
  "burnDamage",
  "burnRounds",
]);

registerCodec(
  `${CONDITIONS_DOC}.${ESCAPE_TABLE}`,
  recordsCodec(ESCAPE_TABLE, { columns: ESCAPE_COLUMNS.map((key) => col(key, ESCAPE_TEXT.includes(key) ? "string" : "integer")) }),
);
