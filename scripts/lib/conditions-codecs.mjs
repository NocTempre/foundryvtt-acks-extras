/**
 * The codec of the `conditions` document's `modifiers` table (its other engine table, `escape`, has no codec yet and stays in the setting) as a
 * RollTable of the rules compendium (`table-codecs.mjs`), registered when this
 * file is imported, before `init`. Pure: no Foundry import. The page reads the
 * table is assembled from (`disfavoredProse` and the other raw prose tables)
 * are not engine tables, have no codec and stay in the setting.
 *
 * One row per condition, `part` the condition's id, one column per slot the
 * catalogue reads (`CONDITION_SLOTS`): a signed delta, a share of speed or
 * damage, the size of a die or the top of a band of results. A slot the page
 * did not yield is a blank cell and reads absent, never zero. Where this is
 * stored and why is `docs/lib/DECISIONS.md`, "A condition's speed figure is
 * stored on its effect".
 */
import { CONDITIONS_DOC, CONDITIONS_TABLE, CONDITION_SLOTS } from "./conditions.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, recordsCodec } from "./table-shapes.mjs";

/** The slots that hold a whole number: the size of a die and the top of a band of results. */
const WHOLE_SLOTS = Object.freeze(["failDie", "failEdge"]);

/** Every slot any condition's row can hold, in the order the catalogue first asks for it. */
export const CONDITION_COLUMNS = Object.freeze([...new Set(Object.values(CONDITION_SLOTS).flat())]);

registerCodec(
  `${CONDITIONS_DOC}.${CONDITIONS_TABLE}`,
  recordsCodec(CONDITIONS_TABLE, { columns: CONDITION_COLUMNS.map((slot) => col(slot, WHOLE_SLOTS.includes(slot) ? "integer" : "number")) }),
);
