/**
 * Which rules tables the equipment feature reads, and the two questions a
 * writer asks of them: are any still unloaded (`loadoutTablesPending`), and
 * load them (`ensureLoadoutTables`, `ensureEquipmentTables`).
 *
 * The loadout (`effects.mjs` `buildLoadoutParts`, `enforce.mjs`) is built from
 * the shield forms, the dual weapon style's and the heavy helm's figures, the
 * class builder's armour limits and the ring capacity. A writer of the loadout
 * effect, or a veto that reads them, never works from one that is `pending`:
 * a table that has not loaded reads blank, and a figure derived from the blank
 * would be stored as if the table were empty (`lib/tables.mjs` `inHand`). A table
 * nothing can supply (`absent`) answers blank by the feature's own rule, so only
 * `pending` stops a writer. Preparation reads none of these.
 */
import { ensure, state } from "../lib/tables.mjs";
import { codecKeysOf } from "../lib/table-codecs.mjs";
import { WEAR_SLOTS_DOC } from "../lib/vocab.mjs";
import { BUILDER_DOC_ID } from "../classes/builder-logic.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";

/** The tables the loadout reads, per document: `{doc, tables}`. */
export const LOADOUT_TABLES = Object.freeze([
  { doc: RULEDATA_DOC, tables: Object.freeze(["shieldVariants", "dualWeaponStyle", "heavyHelm"]) },
  { doc: BUILDER_DOC_ID, tables: Object.freeze(["thiefLimits"]) },
  { doc: WEAR_SLOTS_DOC, tables: Object.freeze(["ringCapacity"]) },
]);

/** The document ids the loadout reads from. */
export const LOADOUT_DOC_IDS = Object.freeze(new Set(LOADOUT_TABLES.map(({ doc }) => doc)));

/**
 * Whether any table the loadout reads can be supplied and has not loaded yet. Synchronous; starts no load. The ring capacity is not waited for: it is read through the stored carry figure (`lib/vocab.mjs` `slotCapacity`), which the figure keeper recomputes the loadout from.
 */
export const loadoutTablesPending = () => LOADOUT_TABLES.some(({ doc, tables }) => doc !== WEAR_SLOTS_DOC && tables.some((id) => state(doc, id) === "pending"));

/** Loads the named tables of one document that are pending, and resolves once they have loaded or failed. */
const ensurePending = (doc, tables) => ensure(doc, tables.filter((id) => state(doc, id) === "pending"));

/**
 * Loads every table the loadout reads that is not loaded, for a writer or a
 * veto. Never rejects.
 * @returns {Promise<void>}
 */
export const ensureLoadoutTables = () => Promise.all(LOADOUT_TABLES.map(({ doc, tables }) => ensurePending(doc, tables))).then(() => undefined);

/**
 * Loads every table of the `equipment` document, for an action or a render of
 * the module's own that reads them afterwards. Never rejects.
 * @returns {Promise<void>}
 */
export const ensureEquipmentTables = () => ensurePending(RULEDATA_DOC, codecKeysOf(RULEDATA_DOC).map((key) => key.slice(RULEDATA_DOC.length + 1)));
