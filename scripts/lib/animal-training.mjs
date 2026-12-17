// @ts-check
/* global Hooks, foundry */
/**
 * The training roles a monster can be taught (MM pp. 355-356), read from the
 * Judge's own Monstrous Manual into the `monsters` registry document's
 * `trainingRoles` table: one `{label}` row per role, keyed `role1`, `role2`...
 * in print order. Nothing in source names a role.
 *
 * An animal stores a row id in `system.animal.training`. The sheet's select is
 * built from the rows (`trainingView`); the Follower Card reads the label a
 * `preUpdateActor` write stamped beside the id (`trainingStampOf`), so a seat
 * needs no table read to show it. The view and the stamp read are Foundry-free;
 * only `registerTrainingStamp` touches Foundry.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { RuleSet } from "./rules/rule-set.mjs";
import { expectTables, getDoc, hasDoc, isMissingRow, optOrigin, state } from "./tables.mjs";
import { unset } from "./util.mjs";

/** The lang root of the animal strings. */
export const ANIMAL_LANG_PREFIX = `${LANG_PREFIX}.animal`;

/** The registered document the roles arrive in. */
const TRAINING_DOC = "monsters";

/** Its table of roles (MM p. 355), rows `{label}`. */
const TRAINING_TABLE = "trainingRoles";

/** The actor flag holding the stamp: the row's `{id, label, cite}` as it stood when the role was picked. */
const FLAG_TRAINING_LABEL = "trainingLabel";

// Declared where it is named, so an import lists the table as outstanding. The ids are
// literals because the producers gate reads this call from source.
expectTables("monsters", ["trainingRoles"]);

/** The set a sheet awaits before it reads the roles. */
export const trainingSet = RuleSet.of([TRAINING_DOC], "animalTraining");

/**
 * What a picked role leaves on the actor.
 * @typedef {{id: string, label: string, cite: string | null}} TrainingStamp
 */

/**
 * @typedef {{key: string, label: string}} TrainingRow
 */

/** The prefix of a role's row id: `<prefix><n>`, n its place in the printed list (`table-extractions.mjs`, `keyPrefix`). */
const ROLE_PREFIX = "role";

/**
 * @param {number} n a role's place in the printed list, from 1
 * @returns {string} the row id the import gives that role
 */
export const roleKey = (n) => `${ROLE_PREFIX}${n}`;

/**
 * @param {string} key
 * @returns {number} the print order a `role<n>` key carries, or NaN for any other key
 */
const roleOrdinal = (key) => {
  const match = new RegExp(`^${ROLE_PREFIX}(\\d+)$`, "u").exec(key);
  return match?.[1] ? Number(match[1]) : NaN;
};

/**
 * @param {unknown} row a table row
 * @returns {string} its trimmed label, or "" for a missing-row placeholder or a row with none
 */
const labelOf = (row) => {
  if (!row || typeof row !== "object" || isMissingRow(row)) return "";
  const label = /** @type {unknown} */ (Reflect.get(row, "label"));
  return typeof label === "string" ? label.trim() : "";
};

/**
 * The imported roles in print order (`role<n>` by n), then any other row in
 * the table's order; a missing-row placeholder and a row with no label are
 * skipped. Empty where nothing is imported.
 * @returns {TrainingRow[]}
 */
function trainingRows() {
  if (!hasDoc(TRAINING_DOC)) return [];
  const table = getDoc(TRAINING_DOC).tables?.[TRAINING_TABLE];
  if (!table || typeof table !== "object" || Array.isArray(table)) return [];
  /** @type {TrainingRow[]} */
  const rows = [];
  for (const [key, row] of Object.entries(/** @type {Record<string, unknown>} */ (table))) {
    const label = labelOf(row);
    if (label) rows.push({ key, label });
  }
  const numbered = rows.filter((row) => !Number.isNaN(roleOrdinal(row.key))).sort((a, b) => roleOrdinal(a.key) - roleOrdinal(b.key));
  return [...numbered, ...rows.filter((row) => Number.isNaN(roleOrdinal(row.key)))];
}

/**
 * What the Trained-for control shows for a stored id: `imported` (the select is
 * disabled when false), `options` (id to label; a stored id the table lacks
 * keeps an option of its own, so a submit cannot erase it), `label` (the row's
 * label or ""), `tip` (the field with its page, or the page reference alone).
 * @param {string | null | undefined} stored the animal's stored `training` id
 * @param {(key: string, data?: Record<string, unknown>) => string} loc the localizer of `ANIMAL_LANG_PREFIX`
 * @param {string} field the control's own name, for the tooltip
 * @returns {{imported: boolean, options: Record<string, string>, label: string, tip: string}}
 */
export function trainingView(stored, loc, field) {
  const key = stored ?? "";
  const rows = trainingRows();
  const { state: origin, cite } = optOrigin(TRAINING_DOC, TRAINING_TABLE, rows.length > 0);
  /** @type {Record<string, string>} */
  const options = {};
  for (const row of rows) options[row.key] = row.label;
  if (rows.length && key && !Object.hasOwn(options, key)) options[key] = key;
  let tip = field;
  if (origin === "missing") tip = loc("trainingPage");
  else if (origin === "override") tip = loc("trainingJudge", { label: field });
  else if (cite) tip = loc("trainingRead", { label: field, cite });
  return { imported: rows.length > 0, options, label: rows.find((row) => row.key === key)?.label ?? "", tip };
}

/**
 * What an actor's stamp holds while it still answers for the role stored now.
 * @param {object | null | undefined} actor an actor document
 * @returns {TrainingStamp | null} null where no role is picked, none was stamped, or the stamp is for another id
 */
export function trainingStampOf(actor) {
  const id = foundry.utils.getProperty(actor ?? {}, "system.animal.training");
  const stamp = foundry.utils.getProperty(actor ?? {}, `flags.${MODULE_ID}.${FLAG_TRAINING_LABEL}`);
  if (typeof id !== "string" || !id || !stamp || typeof stamp !== "object") return null;
  const held = /** @type {{id?: unknown, label?: unknown, cite?: unknown}} */ (stamp);
  if (held.id !== id || typeof held.label !== "string" || !held.label) return null;
  return { id, label: held.label, cite: typeof held.cite === "string" ? held.cite : null };
}

/**
 * Folds the stamp into an update that changes `system.animal.training`: the
 * picked row's `{id, label, cite}` where the table is held and holds the id,
 * else the stamp's deletion. Writes nothing to another actor and starts no load.
 * @param {object} actor an actor document
 * @param {Record<string, unknown>} changes the update, extended in place
 */
function stampTraining(actor, changes) {
  if (!foundry.utils.getProperty(actor, "system.animal")) return;
  const picked = foundry.utils.getProperty(changes, "system.animal.training");
  if (picked === undefined) return;
  const id = typeof picked === "string" ? picked : "";
  const row = id && state(TRAINING_DOC, TRAINING_TABLE) === "held" ? trainingRows().find((r) => r.key === id) : undefined;
  const path = `flags.${MODULE_ID}.${FLAG_TRAINING_LABEL}`;
  if (!row) {
    foundry.utils.setProperty(changes, path, unset());
    return;
  }
  const { cite } = optOrigin(TRAINING_DOC, TRAINING_TABLE);
  foundry.utils.setProperty(changes, path, { id, label: row.label, cite });
}

/** Registers the stamp's `preUpdateActor` write; called once from the lib's init. */
export function registerTrainingStamp() {
  Hooks.on("preUpdateActor", (actor, changes) => {
    stampTraining(actor, changes);
  });
}
