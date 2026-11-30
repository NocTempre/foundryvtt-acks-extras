/**
 * Stage 2 transform: the stored Human Troops gear clauses (RR 439-440, 169) to
 * kit specs, one for each stored row. It reads the rules-tables registry only
 * (`henchmen/rules/troops.mjs`): it opens no book, parses no prose and searches
 * no library by name.
 *
 * A row's `note` is the loadout's gear as printed and `commonGear` the gear
 * every mercenary carries (RR 169), each a list of clauses. The module ships
 * two things and no list of what any troop carries. `VOCAB` is one shared
 * vocabulary: the folded-letters hash (`printKey`) of a gear token to what it
 * is, the register ids of the item it names (the first held is given), a
 * mount's creature id, a launcher's kind, or a marker (`judge`, a clause the
 * Judge settles; `within`, a clause the item before it already is; `ammo`).
 * `ROWS` and `COMMON` are positions: for each clause of a stored note, in order,
 * the word range `[from, to)` that holds the gear token and, where the clause
 * prints one, the ordinal of the word that holds the count. The import reads
 * the words at those positions out of the stored clause and looks the token up.
 * A count is the whole digits at its word, or a number word of `COUNT_WORDS`,
 * and one where no word is given. A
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
import { printKey } from "../printed-name.mjs";
import { HUMAN_VARIANT, commonGear, troopCite, troopKitKey, troopKitRef, troopRows } from "../../henchmen/rules/troops.mjs";

/** What a gear token is, by the `printKey` of the token. */
const VOCAB = {
  "2o0ks6": { ammo: true }, // ammo
  "7r3klj": { ids: ["def.weapon.arbalest"], launcher: "crossbow" }, // arbalest
  "ytj6bv": { ids: ["def.equip.backpack"] }, // backpack
  "1ulq87s": { ids: ["def.armor.bandedPlateArmor"] }, // banded
  "qxf0o1": { ids: ["def.equip.blanket"] }, // blanket
  "1r5bxat": { ids: ["def.weapon.bola"] }, // bola
  "18s1fyd": { mount: "mm.camel" }, // camel
  "503ujp": { ids: ["def.armor.chainMailArmor"] }, // chain
  "3sfenn": { ids: ["def.equip.cloak"] }, // cloak
  "u91t3h": { ids: ["def.weapon.club"] }, // club
  "muratc": { ids: ["def.weapon.compositeBow"], launcher: "bow" }, // compositeBow
  "zkxgor": { ids: ["def.weapon.dagger"] }, // dagger
  "w85ndt": { ids: ["def.weapon.dart"] }, // dart
  "1q22nam": { ids: ["def.weapon.greatAxe"] }, // greatAxe
  "f5div0": { ids: ["def.weapon.handAxe"] }, // handAxe
  "qalb64": { ids: ["def.armor.hideAndFurArmor"] }, // hide
  "znsr8l": { ids: ["def.weapon.javelin"] }, // javelin
  "1gfesjs": { judge: true }, // judge
  "u423iq": { judge: true }, // judge
  "1g028xy": { judge: true }, // judge
  "w5k211": { judge: true }, // judge
  "dryunu": { ids: ["def.equip.laborerSTools"] }, // labourTools
  "4knl7q": { ids: ["def.armor.lamellarArmor"] }, // lamellar
  "1qcf7r8": { ids: ["def.weapon.lance"] }, // lance
  "12gh045": { ids: ["def.armor.leatherArmor"] }, // leather
  "14pa49y": { ids: ["def.armor.leatherArmor"] }, // leather
  "cax8w4": { mount: "mm.equineLightHorse" }, // lightHorse
  "rzmsyx": { ids: ["def.weapon.longBow"], launcher: "bow" }, // longBow
  "14x61cp": { mount: "mm.equineMediumHorse" }, // mediumHorse
  "16v6x5r": { ids: ["def.equip.messKit"] }, // messKit
  "afkorc": { ids: ["def.weapon.net"] }, // net
  "15bqixu": { ids: ["def.armor.plateArmor"] }, // plate
  "lm0k9f": { ids: ["def.weapon.polearm"] }, // polearm
  "157mse6": { ids: ["def.equip.saddleTack"] }, // saddle
  "1f2yb1t": { ids: ["def.equip.saddlebag"] }, // saddlebag
  "mkmj5j": { ids: ["def.equip.sandalsShoes"] }, // sandals
  "1mm2oxk": { ids: ["def.armor.scaleArmor"] }, // scale
  "e9zs1c": { ids: ["def.armor.shield"] }, // shield
  "7pmu7v": { ids: ["def.weapon.shortBow"], launcher: "bow" }, // shortBow
  "1l43dd2": { ids: ["def.weapon.shortSword"] }, // shortSword
  "11vcf0f": { ids: ["def.weapon.shortSword"] }, // shortSword
  "wlsk9i": { ids: ["def.weapon.sling"], launcher: "sling" }, // sling
  "16kyezi": { ids: ["def.weapon.spear"] }, // spear
  "awt7di": { ids: ["def.weapon.sword"] }, // sword
  "1kxduv3": { ids: ["def.weapon.sword"] }, // sword
  "s1krgd": { ids: ["def.priced.tent-small", "def.equip.tent"] }, // tent
  "68eoos": { ids: ["def.equip.tunic"] }, // tunic
  "c4s29y": { ids: ["def.weapon.twoHandedSword"] }, // twoHandedSword
  "6897q1": { ids: ["def.equip.waterskinWineskin", "def.priced.waterskin"] }, // waterskin
  "1t51gcj": { within: true }, // within
};

/** What the missile list's ammunition clause is, by the kind of launcher the row's own gear holds. */
const AMMO = {
  bow: { ids: ["def.weapon.quiver20Arrows"] },
  crossbow: { ids: ["def.weapon.case20Bolts"] },
  sling: { judge: true },
};

/** The English words a count may be printed as. */
const COUNT_WORDS = { pair: 2 };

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
  regularHeavyInfantryA: [[0, 1], [0, 1], [0, 1], [0, 3]],
  regularHeavyInfantryB: [[0, 1], [0, 1], [0, 3]],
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
};

/** The common gear's three lists' clause positions, as `ROWS` gives a row's. */
const COMMON = {
  all: [[1, 2], [0, 1], [2, 3], [0, 1], [0, 2], [0, 4], [0, 2], [0, 2], [2, 3, 0], [1, 2]],
  cavalry: [[1, 2], [0, 1], [1, 2, 0], [0, 2]],
  missile: [[1, 4]],
};

/** The clauses of a stored note: the text between its commas. */
const clausesOf = (text) => String(text ?? "").split(",").map((c) => c.trim()).filter(Boolean);

/**
 * What one stored clause says, read at `at` (`[from, to, countAt?]`): `{dest, count}`, or null where the
 * positions fall outside the clause, the token at them is not in the vocabulary or the count word is not whole digits.
 */
function readClause(clause, at) {
  if (!Array.isArray(at)) return null;
  const [from, to, countAt = null] = at;
  const w = clause.split(/\s+/);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > w.length) return null;
  const dest = VOCAB[printKey(w.slice(from, to).join(" "))];
  if (!dest) return null;
  let count = 1;
  if (countAt !== null) {
    const word = w[countAt] ?? "";
    const read = /^\d+$/.test(word) ? Number(word) : COUNT_WORDS[word.toLowerCase()];
    if (!read) return null;
    count = read;
  }
  return { dest, count };
}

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
    const lists = [["all", true], ["cavalry", row.mounted], ["missile", !!launcher]];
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
 * The kit specs of every stored Human Troops row (`importing/kit-bundles.mjs`
 * mints them as bundles, `kit-presets.mjs` `kitBundleData` shapes them), with
 * the rows that left a clause unmapped and the crewed rows left out. Nothing is
 * returned for a table that is not imported.
 * @returns {{specs: object[], unmatched: Record<string, number>, crewed: string[]}}
 *   `unmatched` counts clauses by the row's key, none of the prose
 */
export function humanKitSpecs() {
  const common = commonGear();
  const out = { specs: [], unmatched: {}, crewed: [] };
  for (const veteran of [false, true]) {
    for (const row of troopRows({ veteran })) {
      if (!row.note) continue;
      if (row.crewed) {
        out.crewed.push(row.key);
        continue;
      }
      const { words, mount, unmatched } = kitOf(row, common);
      if (unmatched) out.unmatched[row.key] = unmatched;
      out.specs.push({
        id: troopKitRef(row.key),
        rowKey: row.key,
        type: row.type,
        veteran,
        loadout: row.loadout,
        variantKey: HUMAN_VARIANT,
        variant: "",
        troop: row.type,
        name: "",
        label: "",
        note: row.note,
        words,
        stat: null,
        suits: { variants: [HUMAN_VARIANT], roles: [], troops: [troopKitKey({ type: row.type, veteran })], tags: [] },
        cite: troopCite(veteran ? "humanTroopsVeteran" : "humanTroops") ?? "",
        // silo-ok: the source the stored records carry, stamped on the bundle they make
        book: "rr",
        kitExtra: { row: row.key, ...(mount ? { mount } : {}) },
      });
    }
  }
  return out;
}
