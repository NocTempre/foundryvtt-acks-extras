/**
 * A beastman template's KIT axis: the troop types its kinds field, as presets
 * of the template engine (`lib/template-logic.mjs`). Pure: the troop rows,
 * the natural armour classes and their citations are the Judge's imported
 * tables (`monsters/kits.mjs` `importedKits`), passed in.
 *
 * A troop row writes stat cells only, never an item: its armour class, damage
 * total, move and morale, for the rank and file of the kind it is printed
 * for, with the kit's own words and the row's citation on `extras.kit`. A row
 * stands for a variant only where the variant is that kind and its Hit Dice
 * are the row's, so a row read under the wrong heading never dresses another
 * kind. A leader in a troop's kit, and any creature with the kit taken off,
 * have no printed armour class: their cells carry `extras.kit.compute` and the
 * monsters feature works it out at generation (`kitArmourClass`).
 *
 * Each troop row is also a kit spec: the same stat side plus the things its
 * note lists, which `importing/kit-bundles.mjs` mints as a bundle of library
 * items. The cells carry only the bundle's id (`extras.kit.ref`).
 *
 * A loadout a book prints in prose (`loadoutSpecs`) is a kit spec of its own, a
 * variant's name and its items read from the page and no stat side; the gear printed for a leader or a guard
 * suits that rank alone (`KIT_RANKS`), which no stack is, so it dresses a group's officer and a stack only by a hand.
 *
 * Rulings: docs/importer/DECISIONS.md, 2026-11-04.
 */
import { MODULE_ID } from "./constants.mjs";
import { BOOKS } from "./books.mjs";
import { creatureKeys } from "../lib/vocab.mjs";
import { damageTotal, hdOf, ratingText, STANDARD_ROLE } from "./leader-roles.mjs";
import { damageModOf, KIT_AXIS, KIT_RANKS, OWN_KIT, UNARMOURED } from "../monsters/kits.mjs";

/** The troop keys, in the order the axis lists them, with their labels. */
const TROOP_LABELS = {
  lightInfantry: "Light Infantry",
  heavyInfantry: "Heavy Infantry",
  slingers: "Slingers",
  bowmen: "Bowmen",
  compositeBowmen: "Composite Bowmen",
  longbowmen: "Longbowmen",
  crossbowmen: "Crossbowmen",
  [UNARMOURED]: "Unarmoured",
};

/** Roles a kit dresses: every rank that fights, never a dependant. */
const DRESSED = new Set(["champion", "subChieftain", "chieftain", "shaman", "witchDoctor"]);

/** The book the troop rows are read from (RR ch. 9), which files a kit's bundle on that book's shelf. */
export const KIT_BOOK = "rr";

/**
 * The cookbook id a troop kit's bundle is minted under, from the variant's key
 * and the troop's: stable across a re-import, so the template's cells name the
 * bundle before it exists and a shelf rebuilt under new ids is found again.
 */
export const kitRef = (variantKey, troop) => `def.kit.${variantKey}.${troop}`;

/**
 * The things a row's bracketed note lists, one per entry: split on commas,
 * semicolons and "and", a leading article or number dropped. Each entry is the
 * page's own words, matched against the library by name and never named here;
 * `count` is 1 where the entry opens with no number.
 * @returns {{word: string, count: number}[]}
 */
export function kitWords(note) {
  return String(note ?? "")
    .split(/[,;]|\band\b/i)
    .map((part) => part.trim().replace(/^(?:an?|the|his|its|their)\s+/i, ""))
    .map((part) => {
      const m = /^(\d+)\s+(.+)$/.exec(part);
      return m ? { word: m[2].trim(), count: Math.max(1, parseInt(m[1], 10)) } : { word: part, count: 1 };
    })
    .filter((entry) => entry.word);
}

/**
 * The things a loadout's sentence lists, one per entry, as `kitWords` reads them, except that a clause
 * (the words between two "and"s or semicolons) offering a choice ("or") is one entry, whole as printed:
 * which of the alternatives a body carries is not the page's to say, so none is taken and the entry stays
 * text.
 * @returns {{word: string, count: number}[]}
 */
export function loadoutWords(text) {
  return String(text ?? "")
    .split(/;|\band\b/i)
    .flatMap((clause) => (/\bor\b/i.test(clause) ? [{ word: clause.replace(/^[\s,]+|[\s,]+$/g, ""), count: 1 }] : kitWords(clause)))
    .filter((entry) => entry.word);
}

/** A loadout's name: the page's words before its anchor clause, less the verb words that lead into it ("is", "are", "be", "will", "also", "usually") and the comma its clause ends on. */
export const loadoutName = (label) => String(label ?? "").replace(/[\s,]+$/, "").replace(/(?:\s+(?:is|are|be|will|also|usually))+$/i, "").trim();

const foldWord = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** One word as another's plural, "-man" and "-men" included. */
const sameWord = (a, b) => {
  if (!a || !b) return false;
  const stem = (w) => w.replace(/men$/, "man");
  return a === b || a === `${b}s` || b === `${a}s` || stem(a) === stem(b);
};

/**
 * The variant option a loadout's own words name: the first run of one to three of its words (in the order
 * the page prints them) that folds to an option's key or label, a plural tolerated. Null where the words
 * name none, so no variant of another family is ever dressed by it.
 */
function optionNamed(text, options) {
  const words = String(text ?? "").split(/[\s,;()]+/).map(foldWord).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    for (let k = 1; k <= 3 && i + k <= words.length; k++) {
      const group = words.slice(i, i + k).join("");
      const hit = (options ?? []).find((o) => [o.key, o.label].some((n) => sameWord(group, foldWord(n))));
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * A loadout label's two clauses where it sets one apart with "while": the words before it, and the name of
 * the loadout, the words after it (as `loadoutName` reads them). Without "while" the name is the whole label.
 * `notUnits` is the kind of unit the words before it hand their own gear to ("as their <unit>"), one word as
 * printed and lowercased, none where there is no such clause.
 * @returns {{name: string, notUnits: string[]}}
 */
export function loadoutClauses(label) {
  const parts = String(label ?? "").split(/\bwhile\b/i);
  if (parts.length < 2) return { name: loadoutName(label), notUnits: [] };
  const handed = /\bas\s+their\s+([\p{L}-]+)/iu.exec(parts.slice(0, -1).join(" "));
  return { name: loadoutName(parts[parts.length - 1]), notUnits: handed ? [handed[1].toLowerCase()] : [] };
}

/**
 * The kit specs of the loadouts a book prints in prose (`importedKits().loadouts`, each `{key, label, items,
 * page, book, scope, member, rank}`, read from the page by `rowsFrom.sentences`), one for each loadout whose
 * words name one of `options`. A row with a `scope` (the cookbook id of the family or entry it was read under) is
 * read only for that `scope`, so a word of its label that is another family's variant dresses none of that
 * family's. A row with a `member` is for the option whose cookbook id is that member's and for no other, whatever
 * its words say, a member a later book reprints being the option that carries the reprint's id (`replacedBy`,
 * which answers the id that replaces a member, null for none); a family that holds no such option mints none. A spec has the shape of a troop row's
 * (`importing/kit-bundles.mjs` mints it the same way), with the page's own words for its name (`name`) and its
 * items (`note`, `words`), the book it was read from (`book`), the variant as what it suits, and no stat side.
 * A row with a `rank` (one of `KIT_RANKS`) suits that rank, and has no `name` of its own, so the bundle is named
 * by the variant and the page's words (`label`); a row's label that sets a clause apart with "while" names the
 * loadout by the words after it, and one of its own clauses that says the others take their unit's gear
 * ("as their <unit>") lists that unit in `suits.notUnits`. A row with no rank names no rank or troop type, since
 * the page names none.
 * @returns {object[]}
 */
export function loadoutSpecs({ options, loadouts, scope = "", replacedBy = null }) {
  const specs = [];
  for (const row of loadouts ?? []) {
    if (row.scope && row.scope !== scope) continue;
    const ids = row.member ? new Set([row.member, replacedBy?.(row.member)].filter(Boolean)) : null;
    const option = ids ? (options ?? []).find((o) => ids.has(o.flags?.[MODULE_ID]?.cookbook?.id)) : optionNamed(row.label, options);
    if (!option) continue;
    const short = BOOKS[row.book]?.short ?? String(row.book ?? "").toUpperCase();
    const rank = KIT_RANKS.includes(row.rank) ? row.rank : "";
    const { name, notUnits } = loadoutClauses(row.label);
    specs.push({
      id: kitRef(option.key, row.key),
      variantKey: option.key,
      variant: option.label,
      troop: null,
      name: rank ? "" : name,
      label: name,
      note: row.items,
      words: loadoutWords(row.items),
      stat: null,
      suits: { variants: [option.key], roles: rank ? [rank] : [], troops: [], tags: [], ...(notUnits.length ? { notUnits } : {}) },
      cite: row.page && short ? `${short} p.${row.page}` : "",
      book: row.book || KIT_BOOK,
    });
  }
  return specs;
}

/**
 * A kit's words as bundle rows. `find(keys)` answers the library document
 * whose name matches one of the folded keys (`creatureKeys`), or null; a word
 * it answers for becomes a row (`itemList` shape) and a word it does not is
 * listed in `unresolved`. Two words that find one document are one row holding
 * both counts.
 * @returns {{rows: object[], unresolved: string[]}}
 */
export function resolveKitWords(words, find) {
  const rows = [];
  const unresolved = [];
  for (const { word, count } of words) {
    const doc = find(creatureKeys(word));
    if (!doc) {
      unresolved.push(word);
      continue;
    }
    const held = rows.find((r) => r.uuid === doc.uuid);
    if (held) held.quantity += count;
    else rows.push({ id: doc.id, uuid: doc.uuid, quantity: count, name: doc.name, img: doc.img, type: doc.type, inCompendium: !!doc.pack });
  }
  return { rows, unresolved };
}

/**
 * The bundle a kit spec is minted as: its resolved rows as the system's
 * `itemList`, the row's own note as the description, and the module's kit flag
 * (`{stat, suits, cite, unresolved}`, and the spec's `kitExtra` beside them) beside the importer's stamp, filed on the spec's
 * `book` (the troop rows' book, `KIT_BOOK`, where it names none). `unresolved` is the words no library item answered, kept
 * so a later import links only those. `name` and `img` are the caller's.
 */
export function kitBundleData(spec, rows, { name, img, escape = (s) => s, unresolved = [] }) {
  return {
    name,
    type: "bundle",
    img,
    system: { itemList: rows, description: spec.note ? `<p>${escape(spec.note)}${spec.cite ? ` (${escape(spec.cite)})` : ""}</p>` : "" },
    flags: { [MODULE_ID]: { cookbook: { id: spec.id, cite: spec.cite, book: spec.book ?? KIT_BOOK }, kit: { stat: spec.stat, suits: spec.suits, cite: spec.cite, unresolved, ...(spec.kitExtra ?? {}) } } },
  };
}

/** The rating a member's option carries, as the page prints it. */
const ratingOf = (option) => ratingText(hdOf(option.flags?.[MODULE_ID]?.extras?.hd));

/** The roles a variant has cells for, from the cells already built. */
function rolesOf(cells, key) {
  const roles = new Set();
  for (const c of cells) {
    const by = c.by ?? [];
    const parts = String(c.key ?? "").split("|");
    if (by[0] !== "variant" || by[1] !== "role" || parts[0] !== key) continue;
    if (DRESSED.has(parts[1])) roles.add(parts[1]);
  }
  return roles;
}

/**
 * Build the Kit axis and its cells: for each variant whose kind has troop
 * rows (and Hit Dice matching them) or a natural armour class, a cell per
 * troop type for the rank and file and one per leader rank it has, plus the
 * unarmoured option. Cells are keyed `variant|role|kit` where the template has
 * a Role axis, else `variant|kit`. The axis's default is the creature's own
 * stat block, so nothing changes unless a kit is picked. `kits` is
 * `importedKits()`. Pushes onto `axes` and `cells`; adds nothing where no
 * variant is dressed.
 *
 * Every troop row's cells carry `extras.kit.ref`, the id of the bundle that row
 * is minted as (`kitRef`), and the row is returned as a spec for
 * `importing/kit-bundles.mjs`: `{id, variantKey, variant, troop, label, note,
 * words, stat, suits, cite}`, `stat` the rank-and-file `extras.kit` payload and
 * `suits` the variant and the ranks it dresses. Its `troops` stay empty: the kit
 * makes a body that troop type, so no troop type is a condition on who may wear
 * it (a list there is the organisation's special-troop keys). The unarmoured option has
 * no row and so no bundle or `ref`. The specs begin with those of the loadouts `kits.loadouts` holds
 * that name one of `options` (`loadoutSpecs`; `scope` is the cookbook id of the family or entry being built,
 * which a row naming one is bound to; `replacedBy` is `loadoutSpecs`'), which add no cell. Returns `[]` where nothing is built.
 * @returns {object[]}
 */
export function kitPresets({ options, axes, cells, kits, scope = "", replacedBy = null }) {
  const specs = loadoutSpecs({ options, loadouts: kits?.loadouts, scope, replacedBy });
  if (!kits) return specs;
  const hasRole = axes.some((a) => a.key === "role");
  const found = new Set();
  const built = [];
  for (const option of options) {
    const kind = String(option.key ?? "").toLowerCase();
    const rating = ratingOf(option);
    const memberAc = Number(option.merge?.ac?.value);
    const memberDamage = damageModOf(option.merge?.damage?.mod?.melee);
    const roles = hasRole ? rolesOf(cells, option.key) : new Set();
    const keyOf = (role, troop) => (hasRole ? `${option.key}|${role}|${troop}` : `${option.key}|${troop}`);
    const by = hasRole ? ["variant", "role", KIT_AXIS] : ["variant", KIT_AXIS];
    const push = (role, troop, merge, kit) => {
      built.push({ by, key: keyOf(role, troop), merge, items: [], flags: { [MODULE_ID]: { extras: { kit } } } });
      found.add(troop);
    };
    const moveAndMorale = (move, morale) => ({
      ...(Number.isFinite(move) ? { movement: { base: move } } : {}),
      ...(Number.isFinite(morale) ? { details: { morale } } : {}),
    });
    for (const row of kits.troops ?? []) {
      if (row.kind !== kind || !TROOP_LABELS[row.troop]) continue;
      if (!rating || ratingText(hdOf(row.hd)) !== rating) continue;
      const stat = { troop: row.troop, label: TROOP_LABELS[row.troop], note: row.note, ac: row.ac, damage: row.damage, move: row.move, morale: row.morale, cite: kits.troopsCite ?? "" };
      const kit = { ...stat, ref: kitRef(option.key, row.troop) };
      specs.push({
        id: kit.ref,
        variantKey: option.key,
        variant: option.label,
        troop: row.troop,
        label: stat.label,
        note: stat.note,
        words: kitWords(stat.note),
        stat: { ...stat, role: STANDARD_ROLE },
        suits: { variants: [option.key], roles: [STANDARD_ROLE, ...roles], troops: [], tags: [] },
        cite: stat.cite,
      });
      push(STANDARD_ROLE, row.troop, { ac: { value: row.ac }, damage: damageTotal(row.damage), ...moveAndMorale(row.move, row.morale) }, { ...kit, role: STANDARD_ROLE });
      // A leader takes the kit's move and morale; its armour class and damage
      // modifier have no page and are worked out at generation.
      for (const role of roles) push(role, row.troop, moveAndMorale(row.move, row.morale), { ...kit, role, memberAc: Number.isFinite(memberAc) ? memberAc : null, memberDamage, compute: true });
    }
    const natural = kits.byType?.[kind];
    if (natural) {
      // Unarmoured changes the armour class alone: the stat block's speed and
      // damage are the kind's own.
      const kit = { troop: UNARMOURED, kind, label: TROOP_LABELS[UNARMOURED], note: "", naturalAc: natural.naturalAc, cite: kits.byTypeCite ?? "", memberAc: Number.isFinite(memberAc) ? memberAc : null, compute: true };
      for (const role of [STANDARD_ROLE, ...roles]) push(role, UNARMOURED, {}, { ...kit, role });
    }
  }
  if (!found.size) return specs;
  cells.push(...built);
  kitAxis(axes, found);
  return specs;
}

/** The Kit axis holding `found` troop types, the creature's own stat block first and the default; widened where the template already has one. */
function kitAxis(axes, found) {
  let axis = axes.find((a) => a.key === KIT_AXIS);
  if (!axis) {
    axis = { key: KIT_AXIS, label: "Kit", roll: "", default: OWN_KIT, derive: { from: "", max: null }, options: [{ key: OWN_KIT, label: "Stat block", nameLabel: "" }] };
    axes.push(axis);
  }
  const have = new Set(axis.options.map((o) => o.key));
  for (const key of Object.keys(TROOP_LABELS)) {
    if (found.has(key) && !have.has(key)) axis.options.push({ key, label: TROOP_LABELS[key], nameLabel: "" });
  }
  const order = [OWN_KIT, ...Object.keys(TROOP_LABELS)];
  axis.options.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return axis;
}

/**
 * Carry a Kit axis from `from` onto `to` where `to` has none or lacks an
 * option, so the cells of merged variants keep an axis to be chosen on.
 */
export function unionKitAxis(to, from) {
  const src = (from ?? []).find((a) => a.key === KIT_AXIS);
  if (!src) return;
  const keys = new Set((src.options ?? []).map((o) => o.key));
  kitAxis(to, keys);
}
