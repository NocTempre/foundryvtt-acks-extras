/**
 * The printed figures behind a monster's natural attacks, read from the Judge's
 * own Monstrous Manual (MM Overview p. 12, Damage) out of the `monsters` registry
 * document's `naturalWeaponDamage` table; nothing in source states one, and a
 * figure not imported reads as null. Which weapon is which is procedure: the
 * import stems a printed attack name to its key (`stemNw`, `importer/executor.mjs`)
 * and asks `naturalTypeOf`; the roll-time lookup (`equipment/actions.mjs`) asks
 * it with a row's own key. Foundry-free.
 */
import { expectTables, getDoc, hasDoc, isMissingRow } from "../lib/tables.mjs";
import { DAMAGE_TYPES } from "../lib/vocab.mjs";
import { foldName } from "../lib/name-match.mjs";

/** The registry document the figures sit on. */
export const NATURAL_DOC = "monsters";

// Literals, because the producers gate reads this call from source.
expectTables(NATURAL_DOC, ["naturalWeaponDamage"]);

/** One stored table of the document, or null where it is absent or unread. */
function tableOf(id) {
  if (!hasDoc(NATURAL_DOC)) return null;
  const table = getDoc(NATURAL_DOC)?.tables?.[id];
  return table && typeof table === "object" && !isMissingRow(table) ? table : null;
}

/** A weapon word as a key: lowercase, letters and digits only. */
const fold = foldName;

/**
 * The damage type each natural weapon is listed against, folded weapon word to
 * `DAMAGE_TYPES` key; null where the table was not imported or holds no usable row.
 * @returns {Object<string, string>|null}
 */
export function naturalWeaponDamageMap() {
  const table = tableOf("naturalWeaponDamage");
  if (!table) return null;
  const out = {};
  for (const [type, row] of Object.entries(table)) {
    if (!Object.hasOwn(DAMAGE_TYPES, type) || !Array.isArray(row?.weapons)) continue;
    for (const word of row.weapons) out[fold(word)] ??= type;
  }
  return Object.keys(out).length ? out : null;
}

// `sting` and `stinger` are one concept under two keys (`NATURAL_WEAPONS`), so a
// word of either is looked up under the other when the table lists only that.
const SAME_WEAPON = Object.freeze({ sting: "stinger", stinger: "sting" });

/**
 * The imported damage type of one natural weapon word (`bite`, `Claws`' stem,
 * a `NATURAL_WEAPONS` key), or null where the word is blank, the table was not
 * imported or it does not list the weapon.
 * @param {string|null|undefined} word
 * @returns {string|null}
 */
export function naturalTypeOf(word) {
  const key = fold(word);
  if (!key) return null;
  const map = naturalWeaponDamageMap();
  return map?.[key] ?? map?.[SAME_WEAPON[key]] ?? null;
}
