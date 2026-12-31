/**
 * Stage 2 transform: the stored gear clauses of the human, dwarven and elven troops (RR 439-440, 169) to
 * kit specs, one for each stored row. It reads the rules-tables registry only
 * (`henchmen/rules/troops.mjs`): it opens no book, parses no prose and searches
 * no library by name.
 *
 * A row's `note` is the loadout's gear as printed and `commonGear` the gear
 * every mercenary carries (RR 169), each a list of clauses. The module ships
 * two things and no list of what any troop carries. `VOCAB` (`gear-terms.mjs`)
 * is the shared vocabulary, the hash of a gear token to what it is.
 * `ROWS` and `COMMON` are positions: for each clause of a stored note, in order,
 * the word range `[from, to)` that holds the gear token and, where the clause
 * prints one, the ordinal of the word that holds the count. The import reads
 * the words at those positions out of the stored clause and looks the token up
 * (`readClause`). A count is the whole digits at its word, or a number word of
 * `COUNT_WORDS`, and one where no word is given. A
 * clause whose positions fall outside it, whose token is not in `VOCAB` or whose
 * count word is neither is left out of its kit and counted against the row's
 * key in `unmatched`; the row's other clauses still stand.
 *
 * Whether a piece is worn or wielded is the item's own type, read when the kit
 * is given (`monsters/kit-give.mjs`), never a column here. A mount is resolved
 * at the hire. A crewed row (a mount carrying several riders) has no single body
 * to dress and no spec. A veteran row whose positions are its regular twin's is
 * that twin's (`ALIASES`); its own stored clauses are still what is read.
 *
 * Page references: RR 439-440 (the rows), RR 169 (the common gear).
 */
import { readClause } from "./gear-terms.mjs";
import { HUMAN } from "../../lib/peoples.mjs";
import { commonGear, troopCite, troopKitKey, troopKitRef, troopRows } from "../../henchmen/rules/troops.mjs";

/** What the missile list's ammunition clause is, by the kind of launcher the row's own gear holds. */
const AMMO = {
  bow: { ids: ["def.weapon.quiver20Arrows"] },
  crossbow: { ids: ["def.weapon.case20Bolts"] },
  sling: { judge: true },
};

/** A clause that is three words from its first, as an armor of two kinds is. */
const THREE_WORDS = [0, 3];
/** Where the second of two weapons a row offers stands, after a two-word one and its "or". */
const CHOICE_FROM = 3;
const CHOICE_TO = 5;

/** Each stored row's clause positions: `[from, to, countAt?]` for each clause in order. */
const ROWS = {
  conscript: [[0, 1], [0, 1]],
  regularLightInfantryA: [[1, 2, 0], [0, 2], [0, 1], [0, 2]],
  regularLightInfantryB: [[0, 1], [0, 4], [0, 1], [0, 2]],
  regularLightInfantryC: [[0, 2], [0, 2]],
  regularLightInfantryD: [[2, 3, 0], [0, 1], [0, 2]],
  regularLightInfantryE: [[0, 1], [0, 2], [0, 1], [0, 2]],
  regularLightInfantryF: [[0, 1], [0, 1], [1, 2, 0], [0, 2], [0, 1]],
  regularLightInfantryG: [[0, 1], [0, 1], [0, 1], [0, 2]],
  regularLightInfantryH: [[0, 1], [0, 2], [1, 2, 0], [0, 2]],
  regularHeavyInfantryA: [[0, 1], [0, 1], [0, 1], THREE_WORDS],
  regularHeavyInfantryB: [[0, 1], [0, 1], THREE_WORDS],
  regularHeavyInfantryC: [[0, 1], [0, 1], [0, 1], [0, 2]],
  regularHeavyInfantryD: [[0, 2], [0, 2]],
  regularSlinger: [[0, 1], [0, 2], [0, 1]],
  regularBowman: [[0, 2], [0, 5], [0, 2]],
  regularCompositeBowman: [[0, 2], [0, 1], [0, 2]],
  regularCrossbowman: [[0, 1], [0, 2], [0, 1], [0, 2]],
  regularLongbowman: [[0, 2], [0, 1], [0, 2]],
  regularLightCavalry: [[1, 2, 0], [0, 1], [0, 1], [0, 2], [0, 2]],
  regularHorseArcher: [[0, 2], [0, 1], [0, 1], [0, 2]],
  regularMediumCavalry: [[0, 1], [0, 1], [0, 1], [0, 2], [1, 3]],
  regularHeavyCavalry: [[0, 1], [0, 1], [0, 1], [0, 2], [1, 3]],
  regularCataphractCavalry: [[0, 2], [0, 1], [0, 1], [0, 2], [1, 3]],
  regularCamelArcher: [[0, 2], [0, 1], [0, 1], [0, 1]],
  regularCamelLancer: [[0, 2], [0, 1], [0, 1], [0, 2], [0, 1]],
  veteranLightInfantryF: [[0, 1], [0, 1], [1, 2, 0], [0, 2], [0, 2]],
  veteranLightInfantryG: [[0, 1], [0, 1], [0, 1], [0, 1]],
  veteranLightInfantryH: [[0, 1], [0, 2], [1, 2, 0], [0, 1]],
  veteranSlinger: [[0, 1], [0, 2], [0, 1], [0, 2]],
  veteranCamelLancer: [[0, 1], [0, 1], [0, 1], [0, 2], [0, 1]],
  dwarfMilitia: [[CHOICE_FROM, CHOICE_TO], [0, 1], [0, 2]],
  dwarfHeavyInfantryA: [[0, 1], [0, 2], [0, 1], [0, 2]],
  dwarfHeavyInfantryB: [[0, 2], [0, 2], [0, 2]],
  dwarfHeavyInfantryD: [[0, 2], [0, 1], THREE_WORDS],
  dwarfCrossbowman: [[0, 1], [0, 2], [0, 1], [0, 2]],
  dwarfMountedCrossbowman: [[0, 1], [0, 2], [0, 1], [0, 2]],
  elfMilitia: [[0, 1], [0, 2], [0, 1], [0, 2]],
  elfLightCavalry: [[1, 2, 0], [0, 1], [0, 1], [0, 2], [0, 2]],
  elfBowman: [[0, 2], [0, 2], [0, 2]],
  elfHorseArcher: [[0, 2], [0, 1], [0, 1], [0, 2]],
};

/** A row whose clause positions are another row's. */
const ALIASES = {
  veteranLightInfantryA: "regularLightInfantryA",
  veteranLightInfantryB: "regularLightInfantryB",
  veteranLightInfantryC: "regularLightInfantryC",
  veteranLightInfantryD: "regularLightInfantryD",
  veteranLightInfantryE: "regularLightInfantryE",
  veteranHeavyInfantryA: "regularHeavyInfantryA",
  veteranHeavyInfantryB: "regularHeavyInfantryB",
  veteranHeavyInfantryC: "regularHeavyInfantryC",
  veteranHeavyInfantryD: "regularHeavyInfantryD",
  veteranBowman: "regularBowman",
  veteranCompositeBowman: "regularCompositeBowman",
  veteranCrossbowman: "regularCrossbowman",
  veteranLongbowman: "regularLongbowman",
  veteranLightCavalry: "regularLightCavalry",
  veteranHorseArcher: "regularHorseArcher",
  veteranMediumCavalry: "regularMediumCavalry",
  veteranHeavyCavalry: "regularHeavyCavalry",
  veteranCataphractCavalry: "regularCataphractCavalry",
  veteranCamelArcher: "regularCamelArcher",
  elfLightInfantry: "elfMilitia",
  elfHeavyInfantryA: "elfMilitia",
  elfHeavyInfantryB: "elfMilitia",
  elfLongbowman: "elfBowman",
  elfCataphractCavalry: "regularCataphractCavalry",
  dwarfHeavyInfantryC: "regularHeavyInfantryB",
};

/** The common gear's three lists' clause positions, as `ROWS` gives a row's. */
const COMMON = {
  all: [[1, 2], [0, 1], [2, 3], [0, 1], [0, 2], [0, 4], [0, 2], [0, 2], [2, 3, 0], [1, 2]],
  cavalry: [[1, 2], [0, 1], [1, 2, 0], [0, 2]],
  missile: [[1, 4]],
};

/** The grids the kits are read from: the regular and the veteran humans, the dwarves and the elves. */
const GRIDS = [{ people: HUMAN, veteran: false }, { people: HUMAN, veteran: true }, { people: "dwarf", veteran: false }, { people: "elf", veteran: false }];

/** The clauses of a stored note: the text between its commas. */
const clausesOf = (text) => String(text ?? "").split(",").map((c) => c.trim()).filter(Boolean);

/**
 * One row's kit: the words to resolve (`{word, count, ids}`, the clause as stored and the ids its item is looked up
 * by, none for a clause the Judge settles), the mount's creature id and how many clauses were left unmapped.
 * @param {object} row a stored row as `troopRow` reads it
 * @param {{all: string[]|null, cavalry: string[]|null, missile: string[]|null}|null} common
 */
function kitOf(row, common) {
  const words = [];
  let mount = null;
  let launcher = null;
  let unmatched = 0;
  const take = ({ dest, count }, clause) => {
    if (dest.within) return;
    if (dest.mount) mount ??= dest.mount;
    else if (dest.ids) {
      words.push({ word: clause, count, ids: dest.ids });
      launcher ??= dest.launcher ?? null;
    } else words.push({ word: clause, count: 1, ids: [] });
  };
  const own = ROWS[row.key] ?? ROWS[ALIASES[row.key]] ?? [];
  clausesOf(row.note).forEach((clause, i) => {
    const read = readClause(clause, own[i]);
    if (read) take(read, clause);
    else unmatched++;
  });
  if (row.type !== "conscript") {
    const lists = [["all", true], ["cavalry", row.mounted], ["missile", Boolean(launcher)]];
    for (const [list, applies] of lists) {
      (applies ? (common?.[list] ?? []) : []).forEach((clause, i) => {
        const read = readClause(clause, COMMON[list]?.[i]);
        if (!read) unmatched++;
        else take(read.dest.ammo ? { ...read, dest: AMMO[launcher] } : read, clause);
      });
    }
  }
  return { words, mount, unmatched };
}

/**
 * The kit specs of every stored troop row (`importing/kit-bundles.mjs`
 * mints them as bundles, `kit-presets.mjs` `kitBundleData` shapes them), with
 * the rows that left a clause unmapped and the crewed rows left out. Nothing is
 * returned for a table that is not imported.
 * @returns {{specs: object[], unmatched: Record<string, number>, crewed: string[]}}
 *   `unmatched` counts clauses by the row's key, none of the prose
 */
export function humanKitSpecs() {
  const common = commonGear();
  const out = { specs: [], unmatched: {}, crewed: [] };
  for (const { people, veteran } of GRIDS) {
    for (const row of troopRows({ veteran, people })) {
      if (!row.note) continue;
      if (row.crewed) {
        out.crewed.push(row.key);
        continue;
      }
      const { words, mount, unmatched } = kitOf(row, common);
      if (unmatched) out.unmatched[row.key] = unmatched;
      out.specs.push({
        id: troopKitRef(row.key, people),
        rowKey: row.key,
        type: row.type,
        veteran,
        loadout: row.loadout,
        variantKey: people,
        variant: "",
        troop: row.type,
        name: "",
        label: "",
        note: row.note,
        words,
        stat: null,
        suits: { variants: [people], roles: [], troops: [troopKitKey({ type: row.type, veteran })], tags: [] },
        cite: troopCite({ dwarf: "demiHumanTroops", elf: "demiHumanTroops" }[people] ?? (veteran ? "humanTroopsVeteran" : "humanTroops")) ?? "",
        // The source the stored records carry, stamped on the bundle they make
        book: "rr",
        kitExtra: { row: row.key, ...(mount ? { mount } : {}) },
      });
    }
  }
  return out;
}
