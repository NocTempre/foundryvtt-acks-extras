/**
 * Beastman kits: the arms and armour a troop type carries, as a template's
 * Kit axis applies them. Pure, and holds no figure of the page's: each troop
 * type's armour class, move, damage, morale and monthly wage is read from the Judge's own
 * rulebook (RR ch. 9, Beastman Troops), each kind's unarmoured armour class
 * and move from the Judge's AXIOMS (Beastmen by Type), and the die a damage
 * modifier converts to from the same issue's conversion table, all into the
 * `monsters` registry document, and passed in.
 *
 * A kit with no printed figure is worked out at generation (`kitArmourClass`):
 * a leader's armour class is its troop row's (or its kind's natural armour
 * class, unarmoured) plus the leader's armour class less its warrior's.
 */
import { citeOf, getDoc, hasDoc, isMissingRow } from "../lib/tables.mjs";
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";

/** The registry document the kits are read from. */
export const KIT_DOC = "monsters";

/** The tables of `KIT_DOC` the kits are read from, by role; `loadouts` lists every table holding a loadout read from prose, each a recipe of its own. The first table's rows keep their bare keys as kit ids, so a table is added at the end. */
export const KIT_TABLES = Object.freeze({ troops: "beastmanTroops", byType: "beastmenByType", dice: "damageDieConversion", loadouts: Object.freeze(["beastmanLoadouts", "loadoutsPage207", "loadoutsPages217To231", "loadoutsPage244", "loadoutsLeader219", "loadoutsLeader221", "loadoutsGuard221", "loadoutsLeader225", "loadoutsLeader231"]) });

/**
 * The ranks a kit may list that no stack is: the gear a book prints for a unit's leaders and for its
 * guards. A stack's own rank is never one of them, so a kit listing one suits no stack automatically
 * and is given to a stack by hand, or to the officer it dresses. `kit-logic.mjs` re-exports it.
 */
export const KIT_RANKS = Object.freeze(["leader", "guard"]);

/** The Kit axis's key. */
export const KIT_AXIS = "kit";

/** The Kit axis's default: the creature's own stat block. */
export const OWN_KIT = "own";

/** The Kit axis's unarmoured option. */
export const UNARMOURED = "unarmoured";

/**
 * A troop row's damage cell as the creature's own modifier: the weapon marker
 * alone is 0, and a signed number after it is that number. A second figure
 * after a slash (a natural attack beside the weapon) is ignored. Null for a
 * cell naming no weapon.
 */
export function troopDamage(text) {
  const first = String(text ?? "").split("/", 1)[0].replaceAll(/[−–—]/g, "-");
  const m = /^\s*BW\s*(?:([+-])\s*(\d+)\s*)?$/i.exec(first);
  if (!m) return null;
  return m[1] ? (m[1] === "-" ? -1 : 1) * parseInt(m[2], 10) : 0;
}

const finite = (v) => v !== null && v !== "" && Number.isFinite(Number(v));

/** A creature's damage modifier as the field holds it: unprinted is 0, a number is itself, anything else null. */
export function damageModOf(v) {
  if (v === undefined || v === null) return 0;
  return finite(v) ? Number(v) : null;
}

/** The live rows of one table: an object of rows, minus the ones the import marked missing. */
const rowsOf = (table) =>
  Object.entries(table && typeof table === "object" ? table : {}).filter(([, r]) => r && typeof r === "object" && !isMissingRow(r));

/**
 * The kits as the Judge's world holds them: `{troops, byType, dice,
 * troopsCite, byTypeCite, diceCite}`. `troops` is every troop row that reads
 * whole (`{kind, troop, ac, move, hd, damage, morale, wage, note}`, `damage` the
 * modifier, `wage` null where the row prints none), `byType` each kind's `{naturalAc}`, `dice` the conversion
 * table's rows. A table not imported is empty, and its citation null.
 * `loadouts` is every loadout a book prints in prose that reads whole
 * (`{key, label, items, page, book, scope, member, rank}`: the words before and after its
 * anchor clause as printed, its printed page, the book's id, the cookbook id of
 * the family or entry it belongs to and the id of the family member it is for, and the
 * rank it dresses, `leader` or `guard`; each "" where the table names none), none where
 * the tables are not imported. A row of any table but the first has the table's key before its own, so
 * its kit id is its own whichever tables a book is read into.
 */
export function importedKits() {
  const tables = hasDoc(KIT_DOC) ? getDoc(KIT_DOC)?.tables ?? {} : {};
  const troops = [];
  for (const [, r] of rowsOf(tables[KIT_TABLES.troops])) {
    const damage = troopDamage(r.damage);
    if (!r.kind || !r.troop || !finite(r.ac) || damage == null) continue;
    troops.push({
      kind: String(r.kind),
      troop: String(r.troop),
      ac: Number(r.ac),
      move: finite(r.move) ? Number(r.move) : null,
      hd: String(r.hd ?? ""),
      damage,
      morale: finite(r.morale) ? Number(r.morale) : null,
      wage: finite(r.wage) ? Number(r.wage) : null,
      note: String(r.note ?? ""),
    });
  }
  const byType = {};
  for (const [key, r] of rowsOf(tables[KIT_TABLES.byType])) {
    if (!finite(r.naturalAc)) continue;
    byType[String(r.kind ?? key)] = { naturalAc: Number(r.naturalAc) };
  }
  const dice = Object.fromEntries(rowsOf(tables[KIT_TABLES.dice]));
  const loadouts = KIT_TABLES.loadouts.flatMap((table, n) =>
    rowsOf(tables[table])
      .filter(([, r]) => String(r.label ?? "").trim() && String(r.items ?? "").trim())
      .map(([key, r]) => ({ key: n ? `${table}.${key}` : key, label: String(r.label).trim(), items: String(r.items).trim(), page: finite(r.page) ? Number(r.page) : null, book: r.book ? String(r.book) : "", scope: r.scope ? String(r.scope) : "", member: r.member ? String(r.member) : "", rank: r.rank ? String(r.rank) : "" })),
  );
  const cite = (t) => (hasDoc(KIT_DOC) ? citeOf(KIT_DOC, t) : null);
  return {
    troops,
    byType,
    dice,
    loadouts,
    troopsCite: troops.length ? cite(KIT_TABLES.troops) : null,
    byTypeCite: Object.keys(byType).length ? cite(KIT_TABLES.byType) : null,
    diceCite: Object.keys(dice).length ? cite(KIT_TABLES.dice) : null,
  };
}

/**
 * A kit's armour class where no page prints one, worked out at generation:
 * the troop row's armour class, or the kind's natural armour class for the
 * unarmoured option, plus, for a leader, the leader's armour class less its
 * warrior's. `kit` is the cell's `extras.kit` (`{role, ac | naturalAc,
 * memberAc}`); `resolvedAc` the armour class the role's own cell wrote.
 * `{value, base, step, from}` (`from` "troop" or "natural"), or null when a
 * part is missing, so the armour class the cells wrote stands.
 */
export function kitArmourClass(kit, resolvedAc) {
  if (!kit) return null;
  const from = kit.troop === UNARMOURED ? "natural" : "troop";
  const base = from === "natural" ? kit.naturalAc : kit.ac;
  if (!finite(base)) return null;
  const leader = kit.role && kit.role !== "standard";
  let step = 0;
  if (leader) {
    if (!finite(resolvedAc) || !finite(kit.memberAc)) return null;
    step = Number(resolvedAc) - Number(kit.memberAc);
  }
  return { value: Number(base) + step, base: Number(base), step, from, leaderAc: leader ? Number(resolvedAc) : null };
}

/**
 * A leader's damage modifier in a troop kit: the troop row's plus the leader's
 * less its warrior's, as `{value, base, step, leaderDamage, memberDamage}`.
 * Null for a rank and file, the unarmoured option or no kit; `{missing: true}`
 * where a part is not a number.
 */
export function kitDamage(kit, resolvedDamage) {
  if (!kit || kit.troop === UNARMOURED) return null;
  if (!kit.role || kit.role === "standard") return null;
  const leaderDamage = damageModOf(resolvedDamage);
  const memberDamage = finite(kit.memberDamage) ? Number(kit.memberDamage) : null;
  if (!finite(kit.damage) || leaderDamage === null || memberDamage === null) return { missing: true };
  const step = leaderDamage - memberDamage;
  return { value: Number(kit.damage) + step, base: Number(kit.damage), step, leaderDamage, memberDamage };
}

/**
 * A generated creature's kit, applied to its resolved payload before it is
 * written (the template engine's resolved hook): a kit with no printed armour
 * class gets the one `kitArmourClass` works out, with its parts on
 * `extras.derived.kit`; a leader's damage modifier likewise (`kitDamage`); and
 * the kit's own words are added to both prose
 * channels, the system biography and the Full Monster Sheet's notes, as the
 * line `noteLine(kit)` returns. A creature with no kit is left as it is.
 * `kits` is the world's tables as `importedKits` reads them; given, an
 * unarmoured kit naming its kind takes that kind's natural armour class from
 * them, and a kind the table no longer holds leaves the stat block's.
 * Returns the derivation written, or null.
 */
export function applyGeneratedKit(resolved, { noteLine = () => "", kits = null } = {}) {
  const extras = resolved?.flags?.[MODULE_ID]?.[FLAG_EXTRAS];
  let kit = extras?.kit;
  if (!kit) return null;
  if (kits && kit.troop === UNARMOURED && kit.kind) {
    kit = { ...kit, naturalAc: kits.byType?.[kit.kind]?.naturalAc ?? null, cite: kits.byTypeCite ?? kit.cite };
  }
  let derived = null;
  if (kit.compute) {
    const system = (resolved.system ??= {});
    const named = { troop: kit.troop, label: kit.label, cite: kit.cite ?? "" };
    derived = kitArmourClass(kit, system.ac?.value);
    if (derived) {
      system.ac = { ...system.ac, value: derived.value };
      extras.derived = { ...extras.derived, kit: { ...derived, ...named, memberAc: kit.memberAc ?? null } };
    }
    const damage = kitDamage(kit, system.damage?.mod?.melee);
    if (damage) {
      // A part that is not a number leaves the field blank (null), never 0.
      const written = damage.missing ? null : damage.value;
      system.damage = { ...system.damage, mod: { ...system.damage?.mod, melee: written, missile: written } };
      extras.derived = { ...extras.derived, kit: { ...(extras.derived?.kit ?? named), damage } };
    }
  }
  const line = noteLine(kit);
  if (line) {
    const system = (resolved.system ??= {});
    system.details = { ...system.details, biography: `${system.details?.biography ?? ""}${line}` };
    extras.description = { ...extras.description, notes: `${extras.description?.notes ?? ""}${line}` };
  }
  return derived;
}

/**
 * The die a weapon's die and a damage modifier convert to, as the imported
 * conversion table prints it, or null where the table is not imported or
 * prints no cell for the pair. The header row says which modifier each column
 * stands for.
 */
export function convertedDie(dice, formula, mod) {
  if (!dice || !formula || !Number.isInteger(mod)) return null;
  const header = dice.header;
  if (!header) return null;
  const die = String(formula).replaceAll(/\s+/g, "").toLowerCase();
  const row = Object.values(dice).find((r) => r && r !== header && String(r.die ?? "").toLowerCase() === die);
  if (!row) return null;
  const col = Object.keys(header).find((k) => /^col\d+$/.test(k) && Number(String(header[k]).replaceAll(/[−–—]/g, "-")) === mod);
  const cell = col ? String(row[col] ?? "").trim() : "";
  return cell || null;
}

/** The troop keys, in the order the axis lists them, with their labels. */
export const TROOP_LABELS = {
  lightInfantry: "Light Infantry",
  heavyInfantry: "Heavy Infantry",
  slingers: "Slingers",
  bowmen: "Bowmen",
  compositeBowmen: "Composite Bowmen",
  longbowmen: "Longbowmen",
  crossbowmen: "Crossbowmen",
  [UNARMOURED]: "Unarmoured",
};
