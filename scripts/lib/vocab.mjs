// @ts-check
/**
 * Shared ACKS vocabulary — the family's canonical enums + the LevelValue
 * resolver. FOUNDRY-FREE and Node-importable (no `foundry.*`): offline tooling
 * (the importer's cookbook compiler/executor) imports this the same as the
 * Foundry runtime does. DataModel field-builders that consume these live in
 * `fields.mjs` (Foundry-only).
 *
 * The single source for the damage / movement / travel / vision / sense /
 * natural-weapon enums and for alignment; the monsters feature re-exports them
 * from its own `config.mjs` (formation's `travel.mjs` does the same for
 * `TRAVEL_MODES`) and nothing defines a second copy. `NATURAL_WEAPONS` is the
 * superset, carrying the monster sheet's extra entries. The ability-effect
 * enums are the shared target the abilities and monsters effect models build
 * from.
 */

// Pure modules only, so this file stays Node-importable.
import { expectTables, getDoc, hasDoc, inHand, optOrigin } from "./tables.mjs";
import { RuleSet } from "./rules/rule-set.mjs";
import { storedFigure } from "./rules/instance-figure.mjs";
import { cookbookId } from "./library.mjs";
import { foldName } from "./name-match.mjs";
import { CONDITIONS, conditionLabel } from "./conditions.mjs";
import { isRecord } from "./sheet-rows.mjs";

// The magic families live in their own Foundry-free file, re-exported here.
export * from "./magic-vocab.mjs";

/** @typedef {string | number | null | undefined} NameInput A printed name as a caller may hold it. */

/**
 * `{ key: { label, … } }` → `{ key: label }` for DataModel `choices`.
 * @param {Record<string, {label?: string} | null | undefined>} enumObj
 * @returns {Record<string, string>}
 */
export const choicesOf = (enumObj) =>
  Object.fromEntries(Object.entries(enumObj).map(([k, v]) => [k, v?.label ?? k]));

/**
 * Fold a name/key to a lowercase alphanumeric slug for MATCHING: `String(x)`
 * lowercased with every non-alphanumeric removed, so two human-written names
 * compare equal regardless of case, spacing or punctuation. Foundry-free.
 */
export const slug = foldName;

/** The most forms `nameVariants` builds from one name before it stops widening. */
const MAX_NAME_COMBOS = 8;

/**
 * Every way one printed item name can be written; the one reader of the
 * catalogue's name forms, shared by the importer's price-list claim and the
 * official sheet's gear matcher.
 *
 * - **Head first, qualifier after a comma.** The price list writes the head
 *   noun first (RR p. 129); every other page writes the qualifier first.
 * - **A parenthetical unit or note** names the unit, not another item.
 * - **A slash offering either word** is one row naming two things.
 *
 * Combinations are capped so a name with many slashes cannot explode.
 * See docs/lib/DECISIONS.md, "2026-08-24 — the name-form rules live in
 * `lib/vocab.mjs`, once."
 *
 * @param {NameInput} raw
 * @returns {string[]}
 */
export function nameVariants(raw) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} t */
  const add = (t) => {
    const v = t.replaceAll(/\s+/gu, " ").trim();
    if (v && !out.includes(v)) out.push(v);
  };
  /** @type {NameInput[]} */
  const bases = [raw, String(raw).replaceAll(/\([^)]*\)/gu, " ")];
  for (const base of bases) {
    const segments = String(base).split(",").map((x) => x.trim()).filter(Boolean);
    for (const form of segments.length > 1 ? [base, [...segments].reverse().join(" ")] : [base]) {
      /** @type {string[][]} */
      let combos = [[]];
      for (const options of String(form).trim().split(/\s+/u).map((w) => w.split("/"))) {
        combos = combos.flatMap((prefix) => options.map((o) => [...prefix, o]));
        if (combos.length > MAX_NAME_COMBOS) break;
      }
      for (const c of combos) add(c.join(" "));
    }
  }
  return out;
}

/**
 * `nameVariants` as comparable keys: folded, punctuation and spacing gone.
 * @param {NameInput} raw
 * @returns {Set<string>}
 */
export const nameKeys = (raw) => new Set(nameVariants(raw).map(slug).filter(Boolean));

/**
 * `nameKeys` for a name a prose sentence uses for a catalogue row: the forms of
 * the name with its parentheticals and marks dropped, and, for a "Head,
 * qualifier" name, the qualifier alone ("Snake, King Cobra" is also "king
 * cobra"), since a sentence names the kind without its family head. Foundry-free.
 *
 * @param {NameInput} raw
 * @returns {Set<string>}
 */
export function qualifierKeys(raw) {
  const base = String(raw ?? "").replaceAll(/\([^)]*\)/gu, " ").replaceAll(/[*†‡]/gu, " ").replaceAll(/\s+/gu, " ").trim();
  const keys = nameKeys(base);
  const comma = base.indexOf(",");
  if (comma > 0) for (const k of nameKeys(base.slice(comma + 1))) keys.add(k);
  return keys;
}

/**
 * The singular forms an English plural may have stood for, the word itself first.
 * @param {NameInput} word
 * @returns {string[]}
 */
export function singularsOf(word) {
  const w = String(word ?? "");
  /** @type {string[]} */
  const out = [w];
  /** @param {string} s */
  const add = (s) => {
    if (s.length > 1 && !out.includes(s)) out.push(s);
  };
  if (/men$/iu.test(w)) add(w.replace(/men$/iu, "man"));
  if (/ies$/iu.test(w)) add(w.replace(/ies$/iu, "y"));
  if (/ves$/iu.test(w)) {
    add(w.replace(/ves$/iu, "f"));
    add(w.replace(/ves$/iu, "fe"));
  }
  if (/es$/iu.test(w)) add(w.replace(/es$/iu, ""));
  if (/s$/iu.test(w) && !/ss$/iu.test(w)) add(w.replace(/s$/iu, ""));
  return out;
}

/**
 * `nameKeys` for a creature as a page labels it: the label as printed, and
 * every form of it with its last word made singular, so a plural label meets the
 * catalogue's singular name. A form no name holds matches nothing.
 *
 * @param {NameInput} raw
 * @returns {Set<string>}
 */
export function creatureKeys(raw) {
  const base = String(raw ?? "").replaceAll(/\([^)]*\)/gu, " ").replaceAll(/\s+/gu, " ").trim();
  const words = base.split(" ");
  const last = words.pop() ?? "";
  /** @type {Set<string>} */
  const keys = new Set();
  for (const form of singularsOf(last)) for (const k of nameKeys([...words, form].join(" "))) keys.add(k);
  return keys;
}

/** @typedef {{w: string, abbr: boolean}} CreatureWord One word of a creature name; `abbr` when a period follows it. */

/**
 * A creature name's words with its parentheticals dropped.
 * @param {NameInput} raw
 * @returns {CreatureWord[]}
 */
const creatureWords = (raw) =>
  [...String(raw ?? "").replaceAll(/\([^)]*\)/gu, " ").toLowerCase().matchAll(/(?<word>[\p{L}\p{N}]+)(?<stop>\.?)/gu)]
    .map((m) => ({ w: m.groups?.["word"] ?? "", abbr: m.groups?.["stop"] === "." }));

/**
 * Whether a cell's words are the row's first words: each equal, or with `abbreviations` a cut-short word the row's begins with.
 * @param {CreatureWord[]} cell
 * @param {CreatureWord[]} row
 * @param {boolean} abbreviations
 * @returns {boolean}
 */
const wordsStandFor = (cell, row, abbreviations) =>
  cell.length <= row.length
  && cell.every((c, i) => c.w === row[i]?.w || (abbreviations && c.abbr && c.w.length > 1 && Boolean(row[i]?.w.startsWith(c.w))));

/**
 * @typedef {object} CreatureNamePool A catalogue's names with each fold read on first use.
 * @property {string[]} list
 * @property {(i: number) => Set<string>} keys
 * @property {(i: number) => Set<string>} singles
 * @property {(i: number) => CreatureWord[]} words
 */

/**
 * A catalogue's names folded for `looseCreatureName`, each fold read on first
 * use and kept: pass one pool to many lookups against the same names so the
 * names are folded once, not once a lookup. Holds no printed name beyond the
 * list it was given, and the folds are read-only.
 *
 * @param {Iterable<NameInput>} names
 * @returns {CreatureNamePool}
 */
export function foldCreatureNames(names) {
  const list = [...names].map((n) => String(n ?? ""));
  /**
   * @template T
   * @param {(name: string) => T} fold
   * @returns {(i: number) => T}
   */
  const kept = (fold) => {
    /** @type {T[]} */
    const cache = [];
    return (i) => (cache[i] ??= fold(list[i] ?? ""));
  };
  return { list, keys: kept(nameKeys), singles: kept(creatureKeys), words: kept(creatureWords) };
}

/**
 * Two `foldCreatureNames` pools as one, the first's names first, sharing the folds each already holds.
 * @param {CreatureNamePool} a
 * @param {CreatureNamePool} b
 * @returns {CreatureNamePool}
 */
export function joinCreatureNames(a, b) {
  const n = a.list.length;
  return {
    list: [...a.list, ...b.list],
    keys: (i) => (i < n ? a.keys(i) : b.keys(i - n)),
    singles: (i) => (i < n ? a.singles(i) : b.singles(i - n)),
    words: (i) => (i < n ? a.words(i) : b.words(i - n)),
  };
}

/**
 * The closest catalogue name to a creature as a page labels it, when no name
 * holds the label's own keys: an index into `names`, or null. Tried in order,
 * each only after the one before finds nothing:
 *
 * 1. **Family head** — "Head, member" and "Head (member)" name a member of the
 *    family a row of the same name as the head stands for.
 * 2. **Number** — the label and the name differ only in the singular or plural
 *    of the last word (`creatureKeys`).
 * 3. **Abbreviation** — a word cut short with a period stands for the word of a
 *    same-length name it begins.
 * 4. **Truncation** — the label's words are the first words of a longer name,
 *    at least two of them; read word for word first, then with abbreviations.
 *
 * The last two answer only when exactly one distinct name fits, since a cut-off
 * form that fits two names names neither. Never builds a map of printed names,
 * and never returns a name an exact match would have found. `names` is a list
 * of names or a `foldCreatureNames` pool of one.
 *
 * @param {NameInput} raw
 * @param {CreatureNamePool | Iterable<NameInput>} names
 * @returns {number | null}
 */
export function looseCreatureName(raw, names) {
  const pool = isCreaturePool(names) ? names : foldCreatureNames(names);
  const list = pool.list;
  const cell = creatureWords(raw);
  if (!cell.length) return null;
  const headOf = String(raw).replaceAll(/\([^)]*\)/gu, " ").split(",", 1)[0];
  const head = nameKeys(headOf);
  const family = String(raw).includes(",") || String(raw).includes("(");
  if (family) {
    const i = list.findIndex((_, j) => [...pool.keys(j)].some((k) => head.has(k)));
    if (i !== -1) return i;
  }
  const mine = new Set([...nameKeys(String(raw).replaceAll(/\([^)]*\)/gu, " ")), ...creatureKeys(raw)]);
  const number = list.findIndex((_, j) => [...pool.singles(j)].some((k) => mine.has(k)));
  if (number !== -1) return number;
  for (const [whole, abbreviations] of [[true, true], [false, false], [false, true]]) {
    /** @type {number[]} */
    const fits = [];
    list.forEach((_, i) => {
      const row = pool.words(i);
      if (!row.length || (whole ? cell.length !== row.length : cell.length < 2 || cell.length >= row.length)) return;
      if (wordsStandFor(cell, row, Boolean(abbreviations))) fits.push(i);
    });
    if (new Set(fits.map((i) => slug(list[i]))).size === 1) return fits[0] ?? null;
  }
  return null;
}

/**
 * Whether `names` is a `foldCreatureNames` pool rather than a plain list.
 * @param {CreatureNamePool | Iterable<NameInput>} names
 * @returns {names is CreatureNamePool}
 */
function isCreaturePool(names) {
  return typeof names === "object" && "list" in names && Boolean(names.list);
}

/**
 * The one catalogue name a label's words begin: an index into `names`, or null.
 * The label's words are the first words of the name, each equal or a cut-short
 * word (a period after it) the name's word begins, and a label that is the whole
 * name with such a cut-short word fits too. At least two words are needed, since
 * one word that opens a longer name stands for nothing in particular. It answers
 * only when exactly one distinct name fits, so a label that opens two names
 * names neither. It is the fallback after an exact match (`nameKeys`) misses, and
 * builds no map of printed names.
 *
 * @param {NameInput} raw
 * @param {Iterable<NameInput>} names
 * @returns {number | null}
 */
export function leadingNameHit(raw, names) {
  const list = [...names].map((n) => String(n ?? ""));
  const cell = creatureWords(raw);
  if (cell.length < 2) return null;
  /** @type {number[]} */
  const fits = [];
  list.forEach((n, i) => {
    const row = creatureWords(n);
    if (row.length && wordsStandFor(cell, row, true)) fits.push(i);
  });
  return new Set(fits.map((i) => slug(list[i]))).size === 1 ? fits[0] ?? null : null;
}

// `alignmentKey` (Scoping, below) is the one reader of a free-text alignment,
// and influence compares and passes its keys as they are.

/* ---------------------------------------------------------------- */
/*  Shared vocabulary — defined here, re-exported by monsters/config */
/* ---------------------------------------------------------------- */

/**
 * The core system's Item document sub-types, as named constants — write
 * `ITEM_TYPE.weapon`, never a bare `"weapon"`. Mirrors the system's own
 * `ITEM_TYPE` enum, which core does not publish on any API surface. Key equals
 * value (the `SLOT` convention below).
 *
 * DOCUMENT types only: what `Item#type` can be. `system.type` and every other
 * domain `.type` field keep their own vocabulary.
 */
export const ITEM_TYPE = Object.freeze({
  item: "item",
  weapon: "weapon",
  armor: "armor",
  spell: "spell",
  ability: "ability",
  language: "language",
  money: "money",
  bundle: "bundle",
});

/**
 * The document types the system treats as Physical Items: each carries a
 * `system.quantity`, and the system's encumbrance sum and its bundle drop act
 * on exactly these. Money is not one of them. Mirrors the system's
 * `PHYSICAL_ITEM_TYPES`, which it does not publish on any API surface.
 */
export const PHYSICAL_ITEM_TYPES = Object.freeze([ITEM_TYPE.item, ITEM_TYPE.weapon, ITEM_TYPE.armor]);

/**
 * The core system's Actor document sub-types. The module's own sub-types embed
 * `MODULE_ID` and are named by `ANIMAL_TYPE` / `GROUP_TYPE` / `TEMPLATE_TYPE`
 * in lib/module.mjs, which this Foundry-free file does not re-export.
 */
export const ACTOR_TYPE = Object.freeze({
  character: "character",
  monster: "monster",
});

/** Damage types (MM Overview p.12; core system damage set). */
export const DAMAGE_TYPES = {
  acidic: { label: "Acidic" },
  arcane: { label: "Arcane" },
  bludgeoning: { label: "Bludgeoning" },
  cold: { label: "Cold" },
  electrical: { label: "Electrical" },
  fire: { label: "Fire" },
  luminous: { label: "Luminous" },
  necrotic: { label: "Necrotic" },
  piercing: { label: "Piercing" },
  poisonous: { label: "Poisonous" },
  seismic: { label: "Seismic" },
  slashing: { label: "Slashing" },
  varies: { label: "Varies by Weapon" },
};

/**
 * The natural weapons a monster's attack can be, by key and label (MM Overview
 * p. 12). The damage type each deals is the imported `naturalWeaponDamage`
 * table's (`monsters/natural-weapons.mjs`); nothing here states one.
 */
export const NATURAL_WEAPONS = {
  bite: { label: "Bite" },
  claw: { label: "Claw" },
  talon: { label: "Talon" },
  gore: { label: "Gore" },
  horn: { label: "Horn" },
  tusk: { label: "Tusk" },
  stinger: { label: "Stinger" },
  hoof: { label: "Hoof" },
  tail: { label: "Tail" },
  tentacle: { label: "Tentacle" },
  tongue: { label: "Tongue" },
  constriction: { label: "Constriction" },
  ram: { label: "Ram" },
  pincer: { label: "Pincer" },
  spine: { label: "Spine" },
  weapon: { label: "Weapon" },
  // The monster sheet offers these three beyond the list above. `sting` and
  // `stinger` are one concept under two keys, and a stored monster may hold either.
  sting: { label: "Sting" },
  feeler: { label: "Feeler" },
  envelopment: { label: "Envelopment" },
};

/** The `NATURAL_WEAPONS` key of a manufactured weapon a monster wields: an arm that is no natural attack. */
export const WIELDED_WEAPON = "weapon";

/**
 * Whether a `naturalWeapon` mark names a natural attack. A blank mark and the
 * wielded-weapon mark do not.
 * @param {unknown} mark
 * @returns {boolean}
 */
export const isNaturalMark = (mark) => Boolean(mark) && mark !== WIELDED_WEAPON;

/** Vision capabilities (MM Overview pp.12–13). */
export const VISION_TYPES = {
  standard: { label: "Standard" },
  night: { label: "Night Vision" },
  lightless: { label: "Lightless Vision", ranged: true },
  acute: { label: "Acute Vision" },
  blind: { label: "Blind" },
};

/** Other special senses (MM Overview p.13). */
export const SENSE_TYPES = {
  acuteHearing: { label: "Acute Hearing" },
  acuteOlfaction: { label: "Acute Olfaction" },
  acuteVision: { label: "Acute Vision" },
  echolocation: { label: "Echolocation", ranged: true },
  mechAerial: { label: "Aerial Mechanoreception", ranged: true },
  mechAquatic: { label: "Aquatic Mechanoreception", ranged: true },
  mechTerrestrial: { label: "Terrestrial Mechanoreception", ranged: true },
  mechWebbed: { label: "Webbed Mechanoreception", ranged: true },
};

/** Alignment (MM Overview p.15; Creation p.398). */
export const ALIGNMENTS = {
  lawful: { label: "Lawful" },
  neutral: { label: "Neutral" },
  chaotic: { label: "Chaotic" },
};

/**
 * The six ability scores, keyed by the CORE system's own data paths so a
 * consumer can read `actor.system.scores[key].mod` straight from the key.
 *
 * The system stores Will under `wis`; `label` is the system's own short name
 * for the score (`scoreLabel`), so Will reads as the book names it.
 */
export const ATTRIBUTES = Object.fromEntries(
  ["str", "int", "wis", "dex", "con", "cha"].map((key) => [key, { get label() { return scoreLabel(key); } }]),
);

/**
 * A score's short label: the system's own `ACKS.scores.<key>.short` where lang
 * holds it (Will is `wis`, labelled by the system), else the key in capitals.
 * Read at the call, so Node tooling reaches the fallback.
 * @param {string} key  a `system.scores` key
 * @returns {string}
 */
export function scoreLabel(key) {
  const lang = `ACKS.scores.${key}.short`;
  const i18n = i18nNow();
  return i18n?.has?.(lang) ? i18n.localize(lang) : key.toUpperCase();
}

/** @returns {{has?: (key: string) => boolean, localize: (key: string) => string} | undefined} the game's i18n, where the game exists */
function i18nNow() {
  return typeof game === "undefined" ? undefined : game.i18n;
}

/** Movement types; the multi-row Speed table (MM Overview p.11). */
export const MOVEMENT_TYPES = {
  land: { label: "Land" },
  burrow: { label: "Burrow" },
  climb: { label: "Climb" },
  fly: { label: "Fly" },
  swim: { label: "Swim" },
  webcrawl: { label: "Webcrawl" },
};

/**
 * The three things a party can be doing, and the three kinds of map that put
 * them on the table: `delve` ticks dungeon turns, `journey` runs the day
 * board, `settlement` crosses a city. A scene declares which one applies on it
 * (the battlemap's setup tool) and the formation obeys, so the list is shared.
 */
export const TRAVEL_MODES = Object.freeze(["delve", "journey", "settlement"]);

/* ---------------------------------------------------------------- */
/*  Ability effect model — the shared binding target                  */
/* ---------------------------------------------------------------- */

/** Which flavour of `ability` item this is. */
export const ABILITY_CATEGORIES = {
  proficiency: { label: "Proficiency" },
  classPower: { label: "Class Power" },
  monsterAbility: { label: "Monster Ability" },
  skill: { label: "Skill" },
  drawback: { label: "Custom Drawback" }, // JJ: traded for build points
  weaponProficiency: { label: "Weapon Proficiency" },
  armorProficiency: { label: "Armor Proficiency" },
  fightingStyle: { label: "Fighting Style" },
  // A language a character speaks or reads: a category, so it reuses what the
  // ability model does for a proficiency (granting, counting, listing, importing).
  language: { label: "Language" },
};

/**
 * One entry of a vocabulary: its label and the other words that name it.
 * @typedef {object} VocabEntry
 * @property {string} label
 * @property {string[]} [aliases]
 * @property {string} [domain]
 * @property {boolean} [ranged]
 */

/** @typedef {Record<string, VocabEntry | boolean | undefined>} Vocabulary A pick vocabulary: its entries beside the `open` and `exact` marks. */

/** The five fighting styles' labels by key, the one list behind the style category and the ability that picks a style. */
const STYLE_LABELS = Object.freeze({ single: "Single Weapon", dual: "Dual Weapon", twohanded: "Two-Handed Weapon", weaponshield: "Weapon & Shield", missile: "Missile" });

/**
 * A fresh vocabulary entry per fighting style, each with the aliases `aliases` gives its key.
 * @param {Record<string, string[]>} [aliases]
 * @returns {Record<string, VocabEntry>}
 */
const styleEntries = (aliases = {}) => Object.fromEntries(Object.entries(STYLE_LABELS).map(([key, label]) => [key, { label, ...(aliases[key] ? { aliases: aliases[key] } : {}) }]));

/**
 * The canonical picks a proficiency of each category can select — the checkbox
 * vocabulary for an ability's `selections`.
 *
 * `selections` stays free text in the model; this is the shared shortlist for
 * the three categories with a fixed vocabulary (the class-build selections, JJ
 * pp. 290-291). A pick outside it goes in the free-text field instead of a box.
 * Keys match what the profile strips match on, so ticking a box lights the
 * matching pill.
 *
 * A vocabulary may carry META keys beside its entries (`VOCAB_META`): `open`
 * marks a shortlist a world extends, `exact` a family matched by key, alias and
 * label only. Enumerate entries through `selectionOptions()`, never through
 * `Object.entries`, so a meta key is never drawn as a box.
 *
 * WEAPONS carry the grant grammar of `equipment/proficiency.mjs`, and every key
 * is one of its tokens, so a stored pick goes to `classifyGrantToken` /
 * `grantMatches` unchanged. The family is `exact` because a pick may also be one
 * named weapon, which a substring match would widen to its whole group. Groups
 * are written in the plural. See docs/abilities/DECISIONS.md, "A weapon
 * proficiency's boxes are the grant grammar, and a weapon's name is not a group".
 */
export const SELECTION_VOCAB = {
  weaponProficiency: {
    "exact": true,
    "all": { label: "Any weapon", aliases: ["all weapons", "any weapons", "unrestricted"] },
    "missile:all": {
      label: "All missile weapons",
      aliases: ["missile", "missiles", "missile weapon", "missile weapons", "all missile weapons", "any missile weapons", "ranged", "ranged weapons"],
    },
    "melee:tiny": { label: "Tiny melee", aliases: ["tiny", "tiny melee weapon", "tiny melee weapons", "tiny weapons"] },
    "melee:small": { label: "Small melee", aliases: ["small", "small melee weapon", "small melee weapons", "small weapons"] },
    "melee:medium": { label: "Medium melee", aliases: ["medium", "medium melee weapon", "medium melee weapons", "medium weapons"] },
    "melee:large": { label: "Large melee", aliases: ["large", "large melee weapon", "large melee weapons", "large weapons"] },
    "unarmed": { label: "Unarmed" },
    "axe": { label: "Axes" },
    "sworddagger": { label: "Swords & Daggers", aliases: ["swords", "daggers", "swords and daggers"] },
    "flailhammermace": {
      label: "Flails, Hammers & Maces",
      aliases: ["flails", "hammers", "maces", "flails, hammers and maces", "maces, flails and hammers", "maces, flails & hammers"],
    },
    "spearpolearm": { label: "Spears & Polearms", aliases: ["spears", "polearms", "spears and polearms"] },
    "bowcrossbow": { label: "Bows & Crossbows", aliases: ["bows", "crossbows", "bows and crossbows"] },
    "other": { label: "Other weapons", aliases: ["other weapons"] },
  },
  fightingStyle: styleEntries(),
  armorProficiency: {
    unarmored: { label: "Unarmoured" },
    verylight: { label: "Very Light" },
    light: { label: "Light" },
    medium: { label: "Medium" },
    heavy: { label: "Heavy" },
  },
};

/**
 * The definition slug an ability is known by: the importer's cookbook id where
 * it has one (its last segment, slugged), else its own name with any trailing
 * "(X)" pick suffix removed. The one identity the sheet's vocabulary and the
 * equipment bridge's picks are keyed by.
 *
 * @param {AbilityRef} item
 * @returns {string}
 */
export const abilitySlug = (item) => {
  const id = cookbookId(item);
  if (id) return slug(id.split(".").pop());
  return slug((item?.name ?? "").replace(/\([^)]*\)\s*$/u, ""));
};

/** @typedef {(Parameters<typeof cookbookId>[0] & {name?: string | null}) | null | undefined} AbilityRef An ability document or index row. */

/**
 * The canonical picks for abilities whose selection is per-ABILITY rather than
 * per-category. `SELECTION_VOCAB` below is keyed by category and cannot express
 * these, since they share the one `proficiency` category.
 *
 * `open` marks a family a world extends: a shortlist, not a closed set, and the
 * sheet's free-text line takes anything outside it. `aliases` carry the
 * phrasings a template or an import writes (RR p. 25), so a pick ticks the box
 * the mechanics read. Fighting styles list only the five the mechanics resolve
 * (`equipment/config.mjs` STYLE). See docs/abilities/DECISIONS.md, "An open
 * family's entries are registered; a closed one's are code".
 */
export const SELECTION_VOCAB_BY_ABILITY = {
  // RR p. 121.
  weaponfocus: {
    axes: { label: "Axes" },
    macesflailshammers: { label: "Maces, Flails & Hammers", aliases: ["maces", "flails", "hammers"] },
    swordsdaggers: { label: "Swords & Daggers", aliases: ["swords", "daggers"] },
    bowscrossbows: { label: "Bows & Crossbows", aliases: ["bows", "crossbows"] },
    slingsthrown: { label: "Slings & Thrown", aliases: ["slings", "thrown"] },
    spearspolearms: { label: "Spears & Polearms", aliases: ["spears", "polearms"] },
  },
  // Martial Training (RR ch. 3) has no entry here: `weapons.mjs` registers its
  // picks (`registerSelectionVocab`).
  // RR p. 108 / JJ p. 291.
  fightingstylespecialization: styleEntries({
    single: ["single weapon", "one weapon"],
    dual: ["two weapon", "two weapons", "dual wielding", "twoweapon"],
    twohanded: ["2-handed weapon", "two handed", "2 handed"],
    weaponshield: ["weapon+shield", "weapon and shield", "shield"],
    missile: ["missile weapon", "ranged", "bow"],
  }),
  // RR Combat.
  combattrickery: {
    clamber: { label: "Clamber" },
    disarm: { label: "Disarm" },
    forceback: { label: "Force Back", aliases: ["force back"] },
    incapacitate: { label: "Incapacitate" },
    knockdown: { label: "Knock Down", aliases: ["knock down"] },
    overrun: { label: "Overrun" },
    sunder: { label: "Sunder" },
    wrestle: { label: "Wrestle" },
  },
  elementalism: {
    air: { label: "Air" },
    earth: { label: "Earth" },
    fire: { label: "Fire" },
    water: { label: "Water" },
  },
  // Open families ship no entries: their lists are the book's content, and
  // arrive by registration from the importer (`SELECTION_VOCAB_DOC` below).
  // Until something registers them the free-text line is the whole surface.
  artcraft: { open: true },
  profession: { open: true },
  labor: { open: true },
  performance: { open: true },
};

/**
 * Is this vocabulary a shortlist rather than a closed set?
 * @param {Vocabulary | null | undefined} vocab
 * @returns {boolean}
 */
export const isOpenVocab = (vocab) => vocab?.["open"] === true;

/**
 * The rules document where a world's own entries for the open families arrive:
 * one table per ability slug, each `{key: {label}}`, read from the rules
 * compendium (`rules/catalog/acks.selectionVocab.mjs`). Nothing is required, so
 * it is not declared through `expectTables`.
 */
export const SELECTION_VOCAB_DOC = "acks.selectionVocab";

/** The set an open family's reader awaits: the ability sheet as it opens, and the writers that fold a pick, load it at their entries. */
export const SELECTION_VOCAB_SET = RuleSet.of([SELECTION_VOCAB_DOC], "selectionVocab");

/**
 * A world's registered entries for one open family, or null: also null while
 * the document is not in hand, so a read at rest never reaches a pending table.
 * @param {string} family an `abilitySlug`
 * @returns {Vocabulary | null}
 */
function registeredVocab(family) {
  if (!family || !inHand(SELECTION_VOCAB_DOC) || !hasDoc(SELECTION_VOCAB_DOC)) return null;
  const entries = getDoc(SELECTION_VOCAB_DOC).tables?.[family];
  return entries && typeof entries === "object" ? /** @type {Vocabulary} */ (entries) : null;
}

/**
 * Loads the selection vocabulary document where the ability's family is an open one, so the read that follows sees its entries; a closed family loads nothing.
 * @param {unknown} item the ability, as a sheet holds it: a document or an index row
 * @returns {Promise<void>}
 */
export async function loadOpenVocab(item) {
  if (!isRecord(item)) return;
  if (isOpenVocab(/** @type {Record<string, Vocabulary | undefined>} */ (SELECTION_VOCAB_BY_ABILITY)[abilitySlug(item)])) await SELECTION_VOCAB_SET.load();
}

/** @type {Map<string, () => Vocabulary | null | undefined>} The vocabulary providers, `{ abilitySlug → () => vocabulary }`. */
const PROVIDERS = new Map();

/**
 * Register the function that answers an ability's pick vocabulary at each call,
 * so the entries follow the imported lists and a Judge's override of them. `fn`
 * returns `{ [key]: { label, aliases? } }`, with the meta keys of `VOCAB_META`
 * where the family has them; an empty object where nothing is imported. A
 * provider replaces any entry the ability has in `SELECTION_VOCAB_BY_ABILITY`
 * and wins over the registry. Passing no function withdraws the provider.
 *
 * @param {string} abilitySlugKey the ability's `abilitySlug`
 * @param {(() => Vocabulary | null | undefined) | null} fn
 */
export function registerSelectionVocab(abilitySlugKey, fn) {
  if (typeof fn === "function") PROVIDERS.set(abilitySlugKey, fn);
  else PROVIDERS.delete(abilitySlugKey);
}

/**
 * Does a provider answer this ability's pick vocabulary? Then an empty one means "not imported".
 * @param {AbilityRef} item
 * @returns {boolean}
 */
export const hasSelectionProvider = (item) => PROVIDERS.has(abilitySlug(item));

/**
 * The pick vocabulary for one ability: a registered provider's first, then its
 * own, else its category's. A closed family is returned as it stands; the
 * registry widens only the open ones.
 *
 * @param {AbilityRef} item
 * @param {string | null | undefined} category
 * @returns {Vocabulary | null}
 */
export function selectionVocabFor(item, category) {
  const family = abilitySlug(item);
  const provided = PROVIDERS.get(family);
  if (provided) return provided() ?? {};
  const own = /** @type {Record<string, Vocabulary | undefined>} */ (SELECTION_VOCAB_BY_ABILITY)[family];
  if (own) {
    const { open, ...options } = own;
    if (!open) return options;
    return { ...options, ...registeredVocab(family) };
  }
  return category ? /** @type {Record<string, Vocabulary | undefined>} */ (SELECTION_VOCAB)[category] ?? null : null;
}

/** Keys that describe a vocabulary rather than name a pick in it. */
const VOCAB_META = new Set(["open", "exact"]);

/**
 * The shortest pick, in folded characters, that the loose pass of
 * `matchSelectionKey` reads.
 */
const MIN_LOOSE_PICK = 4;

/**
 * A vocabulary's pick entries as `[key, {label, aliases}]` pairs, meta keys
 * left out — the one way to enumerate a vocabulary for display.
 *
 * @param {Vocabulary | null | undefined} vocab
 * @returns {[string, VocabEntry][]}
 */
export const selectionOptions = (vocab) => Object.entries(vocab ?? {}).filter(isPick);

/**
 * Whether a vocabulary's key and value name a pick rather than set a mark.
 * @param {[string, VocabEntry | boolean | undefined]} entry
 * @returns {entry is [string, VocabEntry]}
 */
const isPick = (entry) => !VOCAB_META.has(entry[0]) && typeof entry[1] === "object";

/**
 * Which vocabulary entry a stored pick means, or null when it names something
 * the shortlist does not.
 *
 * Key and alias matches are tried across the whole vocabulary first, then label
 * matches, and only then anything loose, so a pick that names one entry outright
 * is never claimed by another's substring. A vocabulary marked `exact` stops
 * before the loose pass. Loose matching needs four characters.
 *
 * @param {Vocabulary | null | undefined} vocab
 * @param {NameInput} pick
 * @returns {string | null}
 */
export function matchSelectionKey(vocab, pick) {
  const f = slug(pick);
  if (!f || !vocab) return null;
  const entries = selectionOptions(vocab);
  for (const [key, def] of entries) {
    if (f === slug(key) || (def.aliases ?? []).some((a) => slug(a) === f)) return key;
  }
  for (const [key, def] of entries) {
    if (f === slug(def.label)) return key;
  }
  if (vocab["exact"] === true) return null;
  for (const [key, def] of entries) {
    const label = slug(def.label);
    if (f.length >= MIN_LOOSE_PICK && (label.includes(f) || key.includes(f) || f.includes(key))) return key;
  }
  return null;
}

/**
 * How one pick is written for a reader: its vocabulary label, else itself.
 * @param {Vocabulary | null | undefined} vocab
 * @param {NameInput} pick
 * @returns {string}
 */
export function selectionLabel(vocab, pick) {
  const key = matchSelectionKey(vocab, pick);
  const entry = key && vocab ? vocab[key] : undefined;
  return typeof entry === "object" ? entry.label : String(pick ?? "").trim();
}

/**
 * An ability's name carrying its own picks — "Ability (Pick, Pick)" (JJ p. 451).
 *
 * The "(X)" suffix is derived from the picks: any existing suffix is replaced
 * rather than appended to, and a name with no picks left loses it. It carries
 * labels, not keys, and a pick the shortlist does not name is written as typed.
 *
 * @param {NameInput} baseName
 * @param {ReadonlyArray<NameInput> | null | undefined} picks
 * @param {Vocabulary | null | undefined} vocab
 * @returns {string}
 */
export function nameWithSelections(baseName, picks, vocab) {
  const base = String(baseName ?? "").replace(/\s*\([^)]*\)\s*$/u, "").trim();
  const labels = (picks ?? []).map((p) => selectionLabel(vocab, p)).filter(Boolean);
  return labels.length ? `${base} (${labels.join(", ")})` : base;
}

/**
 * The picks an ability's name carries in its trailing "(X)", for an item that
 * stores none — the display convention `nameWithSelections` writes, read back.
 *
 * A fragment counts only when it names an entry of the ability's own
 * vocabulary outright (key, alias or label, never the loose substring pass), so
 * a parenthetical that merely ends a name is not a pick. An ability with no
 * vocabulary, or one whose list is not imported, has none. A read: the result
 * is never written back to the item.
 *
 * @param {AbilityRef} item the ability
 * @param {string | null | undefined} category its stored category, which picks the vocabulary when it has no own
 * @returns {string[]} the fragments as written, in order
 */
export function namedPicks(item, category) {
  const m = /\((?<picks>[^)]+)\)\s*$/u.exec(item?.name ?? "");
  if (!m) return [];
  const vocab = selectionVocabFor(item, category);
  if (!vocab) return [];
  const closed = { ...vocab, exact: true };
  return (m.groups?.["picks"] ?? "").split(",").map((s) => s.trim()).filter((s) => s && matchSelectionKey(closed, s));
}

/** Domains a `proficiencyGrant` effect covers (RR Combat: Combat Proficiencies). */
export const PROFICIENCY_DOMAINS = {
  weapon: { label: "Weapon" },
  armor: { label: "Armor" },
  fightingStyle: { label: "Fighting Style" },
};

/**
 * Breadth of a weapon/armor proficiency grant (custom-class selection tiers).
 * A class import parameterizes the grant with a tier; `group` holds the
 * specific selection, and `unrestricted` grants all and carries no selection.
 */
export const PROFICIENCY_BREADTH = {
  unrestricted: { label: "Unrestricted" },
  broad: { label: "Broad" },
  narrow: { label: "Narrow" },
  restricted: { label: "Restricted" },
};

/** The typed effect primitives an ability's `effects[]` may hold. */
export const EFFECT_TYPES = {
  modifier: { label: "Modifier" }, // flat/level-scaling bonus OR penalty to a target
  // One score used in place of another on a roll: not a modifier, since its
  // size is the difference between two of the character's own scores.
  // Stored as {attribute, insteadOf, target}.
  attributeSubstitution: { label: "Attribute Substitution" },
  throw: { label: "Proficiency Throw" }, // a target-number roll
  progressionAs: { label: "Progresses As Class" }, // a skill that advances as another class's
  proficiencyGrant: { label: "Proficiency Grant" }, // weapon/armor/fighting-style proficiency
  limitation: { label: "Limitation / Drawback" }, // a restriction or penalty — attaches to ANY ability
  // A consequence keyed to how the throw itself came up (`OUTCOME_TRIGGERS`).
  // The numbers (band edge, fraction) are page values and locate per seat.
  outcome: { label: "Roll Outcome" },
  // --- Relational: abilities that depend on, grant, or alter OTHER abilities ---
  requires: { label: "Requires" }, // prerequisite ability/abilities
  grants: { label: "Grants" }, // confers other abilities (optionally choose N)
  modifies: { label: "Modifies" }, // changes another ability's value/throw
  reroll: { label: "Reroll" }, // roll twice, keep the better/worse (resolvable — see resolveReroll)
  companion: { label: "Companion" }, // a creature the ability confers; links to a monster entry
  immunity: { label: "Immunity" },
  resistance: { label: "Resistance" },
  susceptibility: { label: "Susceptibility" },
  sense: { label: "Sense" },
  movement: { label: "Movement" },
  naturalAttack: { label: "Natural Attack" },
  spellLike: { label: "Spell-Like Ability" },
  spellcastingMod: { label: "Spellcasting Modifier" },
  resource: { label: "Resource" }, // spend/gain fate points, spell slots, etc.
  conditionGrant: { label: "Condition / Immunity" },
  // An ability that lifts a condition already in place; stored as `conditions`
  // + `appliesTo`, the same fields conditionGrant uses.
  conditionRemove: { label: "Removes Condition" },
  economic: { label: "Economic / Rate" },
  capability: { label: "Capability" }, // marker; detail lives in the (lazy) description
  // --- Spell effects: what a cast does to its targets. `domain: "spell"`
  // keeps a kind out of an ability's picker (`effectTypesFor`). A kind the cast
  // engine cannot compute is tracked with a duration and a card line.
  damage: { label: "Damage", domain: "spell" },
  heal: { label: "Healing", domain: "spell" }, // what it restores: HEAL_KINDS
  summon: { label: "Summon", domain: "spell" }, // SUMMON_FORMATS + CONTROL_KINDS
  control: { label: "Control", domain: "spell" }, // dominate, command, enslave
  transform: { label: "Transform", domain: "spell" },
  wall: { label: "Wall", domain: "spell" },
  detect: { label: "Detect", domain: "spell" },
  dispel: { label: "Dispel", domain: "spell" },
  ward: { label: "Ward", domain: "spell" },
  illusion: { label: "Illusion", domain: "spell" },
  light: { label: "Light", domain: "spell" },
  teleport: { label: "Teleport", domain: "spell" },
  createObject: { label: "Create Object", domain: "spell" },
  structural: { label: "Structural Damage", domain: "spell" },
  curse: { label: "Curse", domain: "spell" },
  // Sets things alight: a record and a card line, with no arithmetic. What burns
  // is the Judge's call, so the row's `appliesTo` and `note` carry the rest.
  ignite: { label: "Ignite", domain: "spell" },
  // Takes a target's hit points to zero with no defense stage and marks it dead
  // through a record; the cast's Undo restores both.
  slay: { label: "Slay", domain: "spell" },
  // Destroys one weapon of each holder the row reaches, up to `target.count`,
  // on a failed save: the weapon is marked destroyed, never deleted.
  destroyItem: { label: "Destroy Item", domain: "spell" },
  // Holds back the onset of the effects a row names (`effects`, from EFFECT_KEYS)
  // on its recipient for the row's duration: a record and a card line.
  afflictionDelay: { label: "Affliction Delay", domain: "spell" },
  // Takes a located quantity away at once: a card line, and nothing is written to a target.
  purify: { label: "Purify", domain: "spell" },
  // Closes a way for as long as the row lasts: a card line and the caster's record.
  seal: { label: "Seal", domain: "spell" },
};

/** The editor domain of an item's `itemRun.rows`: it offers what `"ability"` offers, and the cast's kinds stay spell-only. */
export const GEAR_DOMAIN = "gear";

/**
 * The effect types a picker offers for one domain: `"ability"` and
 * `GEAR_DOMAIN` are every kind without a domain marker (a carried item's rows
 * are an ability's kinds, never a cast's), `"spell"` is every kind. A stored
 * row keeps its type whatever a picker shows.
 *
 * @param {string} domain
 * @returns {Record<string, VocabEntry>}
 */
export function effectTypesFor(domain) {
  return forDomain(EFFECT_TYPES, domain);
}

/**
 * The entries of a vocabulary with no `domain` marker or the given one.
 * @param {Record<string, VocabEntry>} table
 * @param {string} domain
 * @returns {Record<string, VocabEntry>}
 */
function forDomain(table, domain) {
  return Object.fromEntries(Object.entries(table).filter(([, v]) => !v.domain || v.domain === domain));
}

/**
 * WHOSE roll an effect modifies, so a penalty an ability imposes on its victims
 * is not stored as one the character suffers. Defaults to `self`.
 */
export const EFFECT_SUBJECTS = {
  self: { label: "The character" },
  opponent: { label: "The opponent" },
  ally: { label: "An ally" },
  // A spell's subjects are relative to the cast: `self` is the caster, and these
  // three name what it is aimed at (RR ch. 5 §V.8). `domain: "spell"` keeps them
  // out of an ability's picker (`effectSubjectsFor`).
  target: { label: "The target", domain: "spell" },
  recipient: { label: "The recipient", domain: "spell" },
  area: { label: "Everything in the area", domain: "spell" },
};

/**
 * The subjects a picker offers for one domain, on the same rule as `effectTypesFor`.
 * @param {string} domain
 * @returns {Record<string, VocabEntry>}
 */
export function effectSubjectsFor(domain) {
  return forDomain(EFFECT_SUBJECTS, domain);
}

/** What a `modifier` effect adjusts. */
export const MODIFIER_TARGETS = {
  attackThrow: { label: "Attack Throw" },
  damage: { label: "Damage" },
  ac: { label: "Armor Class" },
  save: { label: "Saving Throw" },
  reaction: { label: "Reaction Roll" },
  initiative: { label: "Initiative" },
  surprise: { label: "Surprise" },
  morale: { label: "Morale" },
  loyalty: { label: "Loyalty" },
  // Its own d20 roll, not a saving throw, so it is not filed under `save`.
  mortalWounds: { label: "Mortal Wounds Throw" },
  speed: { label: "Speed" },
  proficiencyThrow: { label: "Proficiency Throw" },
  casterLevel: { label: "Caster Level" },
  hp: { label: "Hit Points" },
  research: { label: "Magic Research" },
  cleaves: { label: "Cleaves" },
  // A market's class as one trader deals in it (henchmen `effectiveMarketClass`),
  // and a venture's market impact (markets `engine/network.mjs`).
  marketClass: { label: "Market Class" },
  marketImpact: { label: "Market Impact" },
  // What a character's powers do for the hirelings serving them (henchmen
  // `effects.mjs`): their own targets, never `loyalty` or `morale`, which the
  // influence pages read as roll modifiers.
  retainBonus: { label: "Henchmen Allowed" },
  baseLoyalty: { label: "Henchmen's Base Loyalty" },
  henchmanMorale: { label: "Hirelings' Morale" },
};

/** Non-damage effect keywords (mirror the importer's `defenseEffect` register). */
export const EFFECT_KEYS = {
  enchantment: { label: "Enchantment" },
  charm: { label: "Charm" },
  sleep: { label: "Sleep" },
  hold: { label: "Hold" },
  paralysis: { label: "Paralysis" },
  petrification: { label: "Petrification" },
  death: { label: "Death" },
  poison: { label: "Poison" },
  disease: { label: "Disease" },
  energyDrain: { label: "Energy Drain" },
  fear: { label: "Fear" },
  gaze: { label: "Gaze" },
  illusion: { label: "Illusion" },
  mindAffecting: { label: "Mind-Affecting" },
  bleeding: { label: "Bleeding" },
  criticalHits: { label: "Critical Hits" },
  surprise: { label: "Surprise" },
};

/**
 * Conditions an ability can grant or make one immune to: the condition
 * catalogue, and three keys stored abilities already carry that name an
 * effect and no condition of their own. A catalogue entry's `label` is read
 * when asked (`conditionLabel`): the system's own name for an id it ships,
 * which no one can know when this module loads.
 */
export const CONDITION_KEYS = {
  ...Object.fromEntries(Object.keys(CONDITIONS).map((key) => [key, { get label() { return conditionLabel(key); } }])),
  fear: { label: "Fear" },
  sleep: { label: "Sleep" },
  paralysis: { label: "Paralysis" },
};

/** Class progressions a `progressionAs` effect can borrow (thief skills etc.). */
export const PROGRESSION_CLASSES = {
  fighter: { label: "Fighter" },
  crusader: { label: "Crusader" },
  mage: { label: "Mage" },
  thief: { label: "Thief" },
};

/**
 * The fraction of class level a borrowed table is read at, as a number.
 *
 * Reads the value's own `atLevelNum` / `atLevelDen`; a missing or nonsensical
 * fraction is 1. See docs/abilities/DECISIONS.md, "The level fraction is data,
 * not a member of a shipped list".
 *
 * @param {LevelFractionSpec} spec a LevelValue or a `progressionAs` effect
 * @returns {number}
 */
export function levelFactor(spec) {
  const num = Number(spec?.atLevelNum);
  const den = Number(spec?.atLevelDen);
  if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) return num / den;
  return 1;
}

/** @typedef {{atLevelNum?: unknown, atLevelDen?: unknown, [key: string]: unknown} | null | undefined} LevelFractionSpec */

/**
 * A factor as the `atLevelNum` / `atLevelDen` pair a LevelValue stores: the
 * smallest denominator up to twelve that states it exactly. Null for a factor
 * that is not positive or that no such fraction states: a figure is never rounded.
 *
 * @param {number} factor
 * @returns {{num: number, den: number}|null}
 */
export function levelFraction(factor) {
  if (!Number.isFinite(factor) || factor <= 0) return null;
  for (let den = 1; den <= MAX_LEVEL_DENOMINATOR; den++) {
    const num = Math.round(factor * den);
    if (num > 0 && Math.abs(num / den - factor) < LEVEL_FRACTION_TOLERANCE) return { num, den };
  }
  return null;
}

/** The largest denominator `levelFraction` tries. */
const MAX_LEVEL_DENOMINATOR = 12;

/** How far a candidate fraction may sit from the factor and still state it exactly. */
const LEVEL_FRACTION_TOLERANCE = 1e-6;

/**
 * A fraction as it is written, "2/3"; blank at a whole level or with no fraction.
 * @param {LevelFractionSpec} spec
 * @returns {string}
 */
export function levelFactorLabel(spec) {
  const num = Number(spec?.atLevelNum);
  const den = Number(spec?.atLevelDen);
  return Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0 && num !== den ? `${num}/${den}` : "";
}

/**
 * What a ladder rung says when it is not a target number: reached without a
 * throw (`auto`), or not available yet (`none`). Blank means the rung is a target
 * number. These two structural states are all a machine acts on; what the cell
 * says rides the rung's `text`, from the reader's own book. See
 * docs/abilities/DECISIONS.md, "A rung may say something other than a number".
 */
export const RUNG_OUTCOMES = {
  auto: { label: "Automatic — no throw" },
  none: { label: "Not available yet" },
};

/** Resources an ability spends or grants. */
export const RESOURCE_KINDS = {
  fatePoint: { label: "Fate Point" },
  spellSlot: { label: "Spell Slot" },
  stigma: { label: "Stigma" },
  hp: { label: "Hit Points" },
};

/**
 * How an effect combines with what it targets: added to it, replacing it,
 * setting it, or (on a throw) making it automatic, a success with no roll.
 * `auto` reads as the `auto` rung outcome (`RUNG_OUTCOMES`) of the throw it
 * names, and a throw part that carries it has no figure.
 */
export const EFFECT_MODES = {
  add: { label: "Add" },
  replace: { label: "Replace" },
  set: { label: "Set" },
  auto: { label: "Automatic" },
};

/**
 * How a converted / retired thing is surfaced. All three are marked: content the
 * books removed deliberately is a caution; content merely omitted from ACKS II
 * is info. `tip` is a template: `{name}` interpolates the source name via
 * `conversionTip()`. Consumers read icon/severity/tip from here.
 */
export const CONVERSION_STATUS = {
  renamed: {
    label: "Renamed",
    severity: "note",
    icon: "fa-solid fa-tag",
    tip: "{name} has been renamed for ACKS II.",
  },
  deleted: {
    label: "Deleted",
    severity: "caution",
    icon: "fa-solid fa-triangle-exclamation",
    tip: "This content is not advised for a typical ACKS II campaign.",
  },
  absent: {
    label: "Absent",
    severity: "info",
    icon: "fa-solid fa-circle-info",
    tip: "This content has not been designed for ACKS II, use with care.",
  },
};

/**
 * The tooltip for a conversion status, with `{name}` filled in. `name` is the
 * pre-conversion name, as the older source called it. Returns "" for an unknown
 * status.
 *
 * @param {string} status a `CONVERSION_STATUS` key
 * @param {string} [name]
 * @returns {string}
 */
export function conversionTip(status, name = "") {
  const tip = /** @type {Record<string, {tip: string} | undefined>} */ (CONVERSION_STATUS)[status]?.tip;
  if (!tip) return "";
  return tip.replaceAll("{name}", name || "This content");
}

/** Roll comparison (mirror core `CONFIG.ACKS.roll_type`). */
export const ROLL_TYPES = {
  result: { label: "=" },
  above: { label: "≥" },
  below: { label: "≤" },
};

/**
 * How an ability's throw is read: the three comparisons plus `measure`, a throw
 * with nothing to beat, where the dice are the answer. Separate from
 * `ROLL_TYPES` because core's own field would reject a fourth value; `measure`
 * lives only on this module's own throws, never in core's `system.rollType`.
 * See docs/abilities/DECISIONS.md, "A throw may have no target at all".
 */
export const THROW_TYPES = {
  ...ROLL_TYPES,
  measure: { label: "no target" },
};

/**
 * A throw whose result stands on its own, with nothing to score it against.
 * @param {unknown} rollType
 * @returns {boolean}
 */
export const isMeasure = (rollType) => rollType === "measure";

/**
 * Who reads a throw's result: everyone at the table, or the Judges alone. A
 * throw that states neither follows its ability's Blind roll; `open` opens one
 * throw of an ability that is blind otherwise.
 */
export const ROLL_SECRECY = {
  open: { label: "Everyone" },
  secret: { label: "The Judges" },
};

/**
 * The circumstance words a throw can be made under: what a record part's
 * `when` waits on, and what the roll window offers as an unticked box. Key
 * equals value; the lang key `ACKS-ABILITIES.roll.circumstance.<word>` labels
 * each.
 */
export const CIRCUMSTANCE = Object.freeze({
  impersonation: "impersonation",
  persona: "persona",
  otherSex: "otherSex",
  otherRace: "otherRace",
  otherAge: "otherAge",
});

/* ---------------------------------------------------------------- */
/*  Capabilities — the gate pattern                                  */
/* ---------------------------------------------------------------- */

/**
 * The prefix of a capability token. A capability is what an ability lets you
 * do, named independently of which ability grants it: abilities declare what
 * they `provide`, and prerequisites, gates and stacking rules are written
 * against the capability. Tokens: `def.<class>.<slug>` names one exact ability;
 * `kw:<slug>` names a capability. Anywhere a ref is accepted (`requires`,
 * `ifHas`, `stacksWith`, `notStacksWith`), either form works. See
 * docs/lib/DECISIONS.md, "A gate names a capability, and two providers of one do
 * not stack".
 */
export const CAPABILITY_PREFIX = "kw:";

/** @typedef {{id?: string | null, provides?: ReadonlyArray<unknown> | null}} CapabilityHolder An ability as the gate pattern reads it. */

/**
 * Whether `token` is a `kw:` capability token rather than a definition id.
 * @param {NameInput} token
 * @returns {boolean}
 */
export const isCapabilityToken = (token) => String(token ?? "").startsWith(CAPABILITY_PREFIX);

/**
 * "def.prof.someName" → "kw:somename". Case- and separator-folded.
 * @param {NameInput} id
 * @returns {string}
 */
export const capabilityForId = (id) =>
  CAPABILITY_PREFIX + slug(String(id ?? "").split(".").slice(2).join(""));

/**
 * Does a character holding `abilities` satisfy `token`?
 *
 * `abilities` is a list of `{ id, provides }`. A definition-id token needs that
 * exact ability; a `kw:` token is satisfied by any ability providing it, and an
 * ability always implicitly provides its own id's capability.
 *
 * @param {ReadonlyArray<CapabilityHolder | null | undefined> | null | undefined} abilities
 * @param {string | null | undefined} token a definition id or a `kw:` token
 * @returns {boolean}
 */
export function satisfies(abilities, token) {
  if (!token) return true;
  const list = abilities ?? [];
  if (!isCapabilityToken(token)) return list.some((a) => a?.id === token);
  const want = token.toLowerCase();
  return list.some(
    (a) => capabilityForId(a?.id) === want || (a?.provides ?? []).some((p) => String(p).toLowerCase() === want),
  );
}

/**
 * Every token in `tokens` satisfied (an ability's `requires` / `ifHas`).
 * @param {ReadonlyArray<CapabilityHolder | null | undefined> | null | undefined} abilities
 * @param {ReadonlyArray<string> | null | undefined} tokens
 * @returns {boolean}
 */
export const satisfiesAll = (abilities, tokens) => (tokens ?? []).every((t) => satisfies(abilities, t));

/**
 * Group abilities that provide the same capability. Returned as
 * `capability -> [ability ids]`, only for capabilities held more than once.
 *
 * @param {ReadonlyArray<CapabilityHolder | null | undefined> | null | undefined} abilities
 * @returns {Record<string, (string | null | undefined)[]>}
 */
export function nonStackingGroups(abilities) {
  /** @type {Map<string, (string | null | undefined)[]>} */
  const by = new Map();
  for (const a of abilities ?? []) {
    if (!a) continue;
    const caps = new Set([capabilityForId(a.id), ...(a.provides ?? []).map((p) => String(p).toLowerCase())]);
    for (const c of caps) {
      if (!c || c === CAPABILITY_PREFIX) continue;
      const held = by.get(c) ?? [];
      held.push(a.id);
      by.set(c, held);
    }
  }
  return Object.fromEntries([...by].filter(([, ids]) => ids.length > 1));
}

/* ---------------------------------------------------------------- */
/*  Scoping — WHEN a modifier applies to a particular roll           */
/* ---------------------------------------------------------------- */

/** The three encounter tones (RR 84-87), shared by any consumer resolving a reaction roll. */
export const INFLUENCE_TONES = {
  diplomacy: { label: "Diplomacy" },
  intimidation: { label: "Intimidation" },
  seduction: { label: "Seduction" },
};

/**
 * How a target-alignment scope behaves: a `gate` applies only versus the named
 * alignment; a `sign` flips to a penalty versus everyone else; `except` applies
 * versus every alignment but the reference one. See docs/lib/DECISIONS.md, "A
 * target-alignment scope is a gate or a sign flip, and they are different
 * rules" and "A scope can be relative to the source, an enemy test and a
 * disjunction".
 */
export const SCOPE_ALIGNMENT_MODES = {
  gate: { label: "Only Versus This Alignment" },
  sign: { label: "Bonus Versus, Penalty Otherwise" },
  except: { label: "Versus Every Alignment But This" },
};

/**
 * What an alignment scope's reference alignment may be besides a fixed
 * `vsAlignment`: `source` reads `ctx.sourceAlignment`, the alignment of
 * whoever the effect comes from.
 */
export const SCOPE_ALIGNMENT_REFERENCES = {
  source: { label: "The Source's Alignment" },
};

/** @type {Readonly<Record<string, string>>} The alignment a free-text alignment names, by the words an actor sheet or a page writes. */
const ALIGNMENT_WORDS = Object.freeze({
  l: "lawful",
  law: "lawful",
  lawful: "lawful",
  n: "neutral",
  neutral: "neutral",
  c: "chaotic",
  chaos: "chaotic",
  chaotic: "chaotic",
});

/**
 * The `ALIGNMENTS` key a free-text alignment names, or null when it names none.
 * Reads the first word, case and punctuation folded, so "L", "Lawful", "law"
 * and "Lawful Good" are one key; "None", blank and anything else is null,
 * which `scopeApplies` reads as undetermined. Pure.
 *
 * @param {NameInput} text
 * @returns {string | null}
 */
export function alignmentKey(text) {
  const word = /[a-z]+/u.exec(String(text ?? "").toLowerCase())?.[0];
  return word === undefined ? null : ALIGNMENT_WORDS[word] ?? null;
}

/** The target-side scope fields of one effect, which are the keys an `anyOf` branch may hold. */
export const SCOPE_BRANCH_FIELDS = Object.freeze(["vsKinds", "vsAlignment", "vsAlignmentOf", "vsAlignmentMode", "vsEnemy"]);

/**
 * The target-side clauses of one scope: an effect's own, or one `anyOf` branch's.
 * @typedef {object} ScopeBranch
 * @property {ReadonlyArray<unknown> | null} [vsKinds]
 * @property {string | null} [vsAlignment]
 * @property {string | null} [vsAlignmentOf]
 * @property {string | null} [vsAlignmentMode]
 * @property {boolean | null} [vsEnemy]
 */

/**
 * An effect's scope: its own clauses, an `anyOf` of branches, and the roll-side fields.
 * @typedef {ScopeBranch & Record<string, unknown> & {anyOf?: ReadonlyArray<ScopeBranch> | null, tones?: ReadonlyArray<string> | null, optionalRule?: string | null}} ScopeEffect
 */

/**
 * What `scopeApplies` is told about the roll.
 * @typedef {object} ScopeContext
 * @property {Iterable<unknown> | null} [kinds]
 * @property {string | null} [alignment]
 * @property {string | null} [sourceAlignment]
 * @property {boolean | null} [enemy]
 * @property {string | null} [tone]
 * @property {Record<string, boolean> | null} [optionalRules]
 */

/** @typedef {"pass" | "fail" | "undetermined"} Verdict */

/**
 * Whether a branch or effect declares a target-side clause at all.
 * @param {ScopeBranch | null | undefined} scope
 * @returns {boolean}
 */
const declaresClause = (scope) =>
  (scope?.vsKinds?.length ?? 0) > 0 || Boolean(scope?.vsAlignment) || scope?.vsAlignmentOf === "source" || scope?.vsEnemy === true;

/**
 * Whether an effect declares a scope that is decided against its target: kinds,
 * an alignment (fixed or the source's), an enemy test or an `anyOf`. Tones and
 * optional rules are the roll's, not the target's, and do not count.
 *
 * @param {ScopeEffect | null | undefined} effect
 * @returns {boolean}
 */
export function hasScope(effect) {
  return declaresClause(effect) || (effect?.anyOf?.length ?? 0) > 0;
}

/**
 * The verdict of a scope's kind clause against the target's kinds.
 * @param {ScopeBranch} scope
 * @param {ScopeContext} ctx
 * @returns {Verdict}
 */
function kindsVerdict(scope, ctx) {
  const kinds = scope.vsKinds ?? [];
  if (!kinds.length) return "pass";
  const have = ctx.kinds instanceof Set ? ctx.kinds : new Set(ctx.kinds);
  if (!have.size) return "undetermined";
  return kinds.every((k) => !have.has(String(k).toLowerCase())) ? "fail" : "pass";
}

/**
 * The verdict of a scope's alignment clause, with the sign a `sign` mode asks for.
 * @param {ScopeBranch} scope
 * @param {ScopeContext} ctx
 * @param {boolean} allowSign whether the clause may flip to a penalty
 * @returns {{verdict: Verdict, sign: 1 | -1}}
 */
function alignmentVerdict(scope, ctx, allowSign) {
  const ofSource = scope.vsAlignmentOf === "source";
  if (!scope.vsAlignment && !ofSource) return { verdict: "pass", sign: 1 };
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a stored blank string means "gate", which `??` would keep
  const mode = scope.vsAlignmentMode || "gate";
  const reference = ofSource ? ctx.sourceAlignment : scope.vsAlignment;
  if (!ctx.alignment || !reference) return { verdict: "undetermined", sign: 1 };
  const same = ctx.alignment === reference;
  if (mode === "except") return { verdict: same ? "fail" : "pass", sign: 1 };
  if (same) return { verdict: "pass", sign: 1 };
  return mode === "sign" && allowSign ? { verdict: "pass", sign: -1 } : { verdict: "fail", sign: 1 };
}

/**
 * The verdict of a scope's enemy clause.
 * @param {ScopeBranch} scope
 * @param {ScopeContext} ctx
 * @returns {Verdict}
 */
function enemyVerdict(scope, ctx) {
  if (scope.vsEnemy !== true) return "pass";
  if (ctx.enemy === false) return "fail";
  return ctx.enemy === true ? "pass" : "undetermined";
}

/**
 * Settle one scope's target-side clauses against `ctx`: `pass`, `fail` or
 * `undetermined`, with the sign an alignment `sign` mode asks for. A clause
 * that fails decides the scope whatever another leaves undetermined.
 *
 * @param {ScopeBranch} scope
 * @param {ScopeContext} ctx
 * @param {{allowSign: boolean}} options
 * @returns {{verdict: Verdict, sign: 1 | -1}}
 */
function clauseVerdict(scope, ctx, { allowSign }) {
  const kinds = kindsVerdict(scope, ctx);
  if (kinds === "fail") return { verdict: "fail", sign: 1 };
  const alignment = alignmentVerdict(scope, ctx, allowSign);
  if (alignment.verdict === "fail") return { verdict: "fail", sign: 1 };
  const enemy = enemyVerdict(scope, ctx);
  if (enemy === "fail") return { verdict: "fail", sign: alignment.sign };
  const undetermined = [kinds, alignment.verdict, enemy].includes("undetermined");
  return { verdict: undetermined ? "undetermined" : "pass", sign: alignment.sign };
}

/**
 * Does a scoped effect apply to this roll, and with which sign?
 *
 * The machine-decidable part of an effect's scope: which targets, which tone,
 * which optional rule (an effect's `condition` is free text for a human). Pure
 * and Foundry-free.
 *
 * `ctx` supplies what is known about the roll:
 *   kinds             Set|Array of the target's kind tokens (the consumer's own
 *                     vocabulary)
 *   alignment         the target's alignment (an ALIGNMENTS key)
 *   sourceAlignment   the alignment of whoever the effect comes from (a spell
 *                     record's caster, an ability's holder); read where an
 *                     effect scopes by `vsAlignmentOf: "source"`
 *   enemy             true / false / null: whether the roll's other party and the
 *                     effect's bearer stand on opposing sides (`areEnemies`);
 *                     null is unknown
 *   tone              the active INFLUENCE_TONES key, when it is an influence roll
 *   optionalRules     { [ruleName]: boolean } — absent means enabled
 *
 * On a defensive row (a bonus the recipient gains against an attacker) `ctx`
 * describes the ATTACKER: `kinds`, `alignment` and `enemy` are the attacker's.
 *
 * An effect's `anyOf` is a disjunction of branches, each holding `vsKinds`,
 * `vsAlignment`, `vsAlignmentOf`, `vsAlignmentMode` and `vsEnemy`; the effect's
 * own clauses AND it. It applies when a branch applies, is undetermined when no
 * branch applies and one is undetermined, and fails otherwise. A branch never
 * takes `sign`, and a branch that declares no clause is undetermined.
 *
 * Returns `{ applies, sign, undetermined }`. `undetermined` means a scope was
 * declared but `ctx` could not settle it, which is not a scope that failed:
 * callers offer an undetermined modifier as a manual toggle rather than
 * dropping or auto-applying it.
 *
 * @param {ScopeEffect} [effect]
 * @param {ScopeContext} [ctx]
 * @returns {{applies: boolean, sign: 1 | -1, undetermined: boolean}}
 */
export function scopeApplies(effect = {}, ctx = {}) {
  const own = clauseVerdict(effect, ctx, { allowSign: true });
  const sign = own.sign;
  if (own.verdict === "fail") return { applies: false, sign, undetermined: false };
  let undetermined = own.verdict === "undetermined";

  const branches = effect.anyOf ?? [];
  if (branches.length) {
    const verdicts = new Set(branches.map((branch) => (declaresClause(branch) ? clauseVerdict(branch, ctx, { allowSign: false }).verdict : "undetermined")));
    if (!verdicts.has("pass")) {
      if (verdicts.has("undetermined")) undetermined = true;
      else return { applies: false, sign, undetermined: false };
    }
  }

  const tones = effect.tones ?? [];
  if (tones.length) {
    if (!ctx.tone) undetermined = true;
    else if (!tones.includes(ctx.tone)) return { applies: false, sign, undetermined: false };
  }

  // An optional rule never registered is ON; only an explicit false switches it off.
  if (effect.optionalRule && ctx.optionalRules?.[effect.optionalRule] === false) {
    return { applies: false, sign, undetermined: false };
  }

  return { applies: !undetermined, sign, undetermined };
}

/**
 * What fires a Roll Outcome — the machine-decidable part of "on a roll of X".
 *
 * `naturalBand`   the unmodified die in 1..naturalMax; the band edge locates
 *                 per seat into `naturalMax`.
 * `belowFraction` the result below `belowFraction` × target; the fraction
 *                 locates per seat.
 * `failure`       the throw simply failed. No number: the target decides.
 *
 * One trigger per effect; a rule with two triggers is two outcome effects.
 */
export const OUTCOME_TRIGGERS = {
  naturalBand: { label: "Natural Roll In Band" },
  belowFraction: { label: "Result Below Fraction of Target" },
  failure: { label: "On Failure" },
};

/**
 * Does this outcome fire for the given roll? `null` when the effect is not an
 * outcome, when its trigger needs a number it does not carry, or when the caller
 * cannot supply what the trigger reads. A null is "cannot decide", never "no":
 * the consumer surfaces it rather than dropping the rule.
 *
 * @param {{type?: string, trigger?: string, naturalMax?: unknown, belowFraction?: unknown, [key: string]: unknown} | null | undefined} effect
 * @param {{natural?: number | null, total?: number | null, target?: number | null, success?: boolean | null}} [roll]
 * @returns {boolean | null}
 */
export function outcomeFires(effect, { natural = null, total = null, target = null, success = null } = {}) {
  if (effect?.type !== "outcome") return null;
  switch (effect.trigger) {
    case "naturalBand":
      if (!isFigure(effect.naturalMax) || !isFigure(natural)) return null;
      return natural >= 1 && natural <= effect.naturalMax;
    case "belowFraction":
      if (!isFigure(effect.belowFraction) || !isFigure(total) || !isFigure(target)) return null;
      return total < target * effect.belowFraction;
    case "failure":
      return typeof success === "boolean" ? !success : null;
    default:
      return null;
  }
}

/**
 * Whether a value is a finite number.
 * @param {unknown} n
 * @returns {n is number}
 */
const isFigure = (n) => typeof n === "number" && Number.isFinite(n);

/** Which of a reroll's results is kept. */
export const REROLL_KEEP = {
  better: { label: "Keep the Better" },
  worse: { label: "Keep the Worse" },
  latest: { label: "Keep the New Roll" }, // no choice — the reroll simply stands
};

/**
 * Whether a reroll result is a number, NaN apart.
 * @param {unknown} n
 * @returns {n is number}
 */
const isRolled = (n) => typeof n === "number" && !Number.isNaN(n);

/**
 * Resolve a reroll: given every result rolled, return the one that stands.
 *
 * "Better" follows the roll's direction: roll-high (`above`) keeps the maximum,
 * roll-low (`below`) the minimum, so pass the effect's own `rollType`.
 * Returns null on an empty result set. Pure and Foundry-free.
 *
 * @param {ReadonlyArray<unknown> | null | undefined} results
 * @param {string} [keep] a `REROLL_KEEP` key
 * @param {string} [rollType] a `ROLL_TYPES` key
 * @returns {number | null}
 */
export function resolveReroll(results, keep = "better", rollType = "above") {
  const vals = (results ?? []).filter(isRolled);
  if (!vals.length) return null;
  if (keep === "latest") return vals.at(-1) ?? null;
  const rollHigh = rollType !== "below";
  const wantMax = keep === "worse" ? !rollHigh : rollHigh;
  return wantMax ? Math.max(...vals) : Math.min(...vals);
}

/**
 * How many results a reroll effect produces in total (the original plus its
 * rerolls). `times` is the number of extra rolls and defaults to 1.
 *
 * @param {{times?: number | null} | null | undefined} effect
 * @returns {number}
 */
export const rerollTotal = (effect) => 1 + Math.max(0, Math.trunc(effect?.times ?? 1));

/**
 * Scales a `conditional` value can key on, besides class level.
 *
 * `arcaneValue` / `divineValue` let a custom-class power state a cost that varies
 * by the class's spellcasting value. Nothing consumes them yet. See
 * docs/ROADMAP.md, "Spellcasting value as a conditional scale".
 */
export const VALUE_SCALES = {
  level: { label: "Class Level" },
  // How many times the proficiency has been taken, for those rated by rank
  // rather than by level.
  rank: { label: "Rank (times taken)" },
  arcaneValue: { label: "Arcane Value" },
  divineValue: { label: "Divine Value" },
  hitDice: { label: "Hit Dice" },
  // The level a caster invokes a spell at, chosen at the cast. `domain: "spell"`
  // keeps it out of an ability roll's picker (`valueScalesFor`): only a cast
  // supplies it, as `scales.invocationLevel`, so a roll has nothing to key on.
  invocationLevel: { label: "Invocation Level", domain: "spell" },
};

/**
 * The scales a picker offers for one domain, on the same rule as
 * `effectTypesFor`: `"ability"` and `GEAR_DOMAIN` are every scale without a
 * domain marker, `"spell"` is every scale. A stored scale keeps resolving whatever a picker
 * shows.
 *
 * @param {string} domain
 * @returns {Record<string, VocabEntry>}
 */
export function valueScalesFor(domain) {
  return forDomain(VALUE_SCALES, domain);
}

/**
 * Whether an effect row stands at an invocation level. `invocationFrom` and
 * `invocationTo` bound the levels the row applies at, both inclusive, and a
 * blank side is open. A side is set only when it is an integer, never by
 * coercion, so a stored null or "" is open rather than 0. A row with neither
 * bound is in at every level, a level set or not; a bounded row with no level
 * set is out, since nothing says which level it is read at. Pure and
 * Foundry-free.
 *
 * @param {{invocationFrom?: unknown, invocationTo?: unknown} | null | undefined} row an effect row
 * @param {number|null} [level] the chosen invocation level, null or absent when none is set
 * @returns {boolean}
 */
export function rowInInvocationRange(row, level) {
  const from = isWhole(row?.invocationFrom) ? row.invocationFrom : null;
  const to = isWhole(row?.invocationTo) ? row.invocationTo : null;
  if (from === null && to === null) return true;
  if (!isWhole(level)) return false;
  return (from === null || level >= from) && (to === null || level <= to);
}

/**
 * Whether a value is an integer.
 * @param {unknown} n
 * @returns {n is number}
 */
const isWhole = (n) => typeof n === "number" && Number.isInteger(n);

/**
 * The shapes a LevelValue can take — the discriminator every `levelValueField`
 * carries. `resolveLevelValue` (below) defines what each computes; the
 * field-builder and any editor offer this one list.
 */
export const VALUE_KINDS = {
  flat: { label: "Flat" },
  perLevel: { label: "Per Level" },
  breakpoints: { label: "Breakpoints" },
  progression: { label: "Progression" },
  conditional: { label: "Conditional on a Scale" },
};

/**
 * How a fractional level-scaled value is rounded. Absent means no rounding.
 */
export const VALUE_ROUNDING = {
  up: { label: "Round Up" },
  down: { label: "Round Down" },
};

/* ---------------------------------------------------------------- */
/*  Wear slots — where a piece of gear sits                          */
/* ---------------------------------------------------------------- */

/** The registered document the ring place's printed capacity arrives in (JJ p. 144; Treasure Tome p. 74). */
export const WEAR_SLOTS_DOC = "wearSlots";
/** Its table holding how many magic rings one wearer benefits from: `{capacity}`. */
export const RING_CAPACITY_TABLE = "ringCapacity";

/** The id of the figure each actor stores the carry figures by, and the key of its flag: the man-sized body's weight (`capacity.mjs`), the ring capacity and the retrieval words (`carry-figure.mjs`). */
export const CARRY_FIGURE = "carryRules";

/** @typedef {{state: "override"|"imported"|"missing", cite: string|null}} FigureOrigin where a figure came from (`optOrigin`'s answer) */

/**
 * The actor whose stored carry figure a holder reads: the actor itself, an item's owner, or null for an unowned item or no holder (its reader reads the tables in hand).
 * @param {unknown} holder an actor, an item or nothing
 * @returns {unknown}
 */
export function carryOwner(holder) {
  if (!isRecord(holder)) return null;
  return holder["documentName"] === "Item" ? (holder["parent"] ?? null) : holder;
}

/**
 * One table's members of the carry figure an actor stores, or null where it stores none.
 * @param {unknown} actor
 * @param {string} table
 * @returns {Record<string, unknown> | null}
 */
export function storedCarry(actor, table) {
  const members = storedFigure(actor, CARRY_FIGURE)?.[table];
  return isRecord(members) ? members : null;
}

/**
 * A stored origin as `optOrigin` answers it, missing where it is not one.
 * @param {unknown} value
 * @returns {FigureOrigin}
 */
export function originOf(value) {
  if (!isRecord(value)) return { state: "missing", cite: null };
  const { state, cite } = value;
  const known = state === "override" || state === "imported" ? state : "missing";
  return { state: known, cite: known === "imported" && typeof cite === "string" ? cite : null };
}

/**
 * Declare the wear-slot tables, so an import names them as missing until they
 * land. The id is a literal because the validate gates read this call from source.
 */
export function declareWearSlotTables() {
  expectTables(WEAR_SLOTS_DOC, ["ringCapacity"]);
}

/**
 * WEAR SLOTS — the canonical set of places a piece of gear can be worn or
 * wielded, and the family's single source for them (the equipment feature's
 * `WEAR` re-exports this).
 *
 * A slot is an exclusion: `capacity` is how many magic items the place takes,
 * which `item-model.mjs` `slotUse` counts against; what the body can physically
 * carry twice is a second count there. `capacity: null` means unlimited. A slot
 * with `imported` in place of `capacity` takes its figure from the named table
 * of the `WEAR_SLOTS_DOC` document, and `slotCapacity` answers null for it
 * until that is imported. See docs/lib/DECISIONS.md, "A wear slot is an
 * exclusion counted against magic items".
 *
 * Keys are in display order, head to foot then off-body. Foundry-free: `icon`
 * is a Font Awesome class the sheet layers consume, and `label` is the English
 * fallback `choicesOf` feeds to DataModel `choices`. The displayed label is
 * localised from the key (`ACKS-EQUIPMENT.wear.<key>`, via `wearLabel`).
 *
 * One magic item per form of slot: Treasure Tome p. 305 (Appendices,
 * Miscellaneous Magic Items).
 *
 * @typedef {{label: string, icon: string} & ({capacity: number | null, imported?: undefined} | {imported: {table: string, key: string}, capacity?: undefined})} WearSlot
 */
export const WEAR_SLOTS = {
  head: { label: "Head", capacity: 1, icon: "fa-hat-wizard" }, // helmet, hat, crown
  neck: { label: "Neck", capacity: 1, icon: "fa-gem" }, // amulet, torc
  shoulders: { label: "Shoulders", capacity: 1, icon: "fa-user-tie" }, // cloak, cape, mantle
  body: { label: "Body", capacity: 1, icon: "fa-shirt" }, // the worn suit of armour
  worn: { label: "Worn", capacity: null, icon: "fa-mitten" }, // clothing and other worn-not-armour gear
  // Uncapped: several different forms hang from the belt, and from the back.
  belt: { label: "Belt", capacity: null, icon: "fa-grip-lines" }, // belt, girdle, sash — and the pouches on it
  ring: { label: "Ring", imported: { table: RING_CAPACITY_TABLE, key: "capacity" }, icon: "fa-ring" }, // JJ p. 144
  hands: { label: "Hands", capacity: 1, icon: "fa-hand-sparkles" }, // gloves, gauntlets, bracers
  feet: { label: "Feet", capacity: 1, icon: "fa-shoe-prints" }, // boots, sandals
  mainHand: { label: "Main Hand", capacity: 1, icon: "fa-hand-fist" },
  offHand: { label: "Off Hand", capacity: 1, icon: "fa-hand" },
  bothHands: { label: "Both Hands", capacity: 1, icon: "fa-hands" }, // one weapon wielded two-handed
  back: { label: "Back", capacity: null, icon: "fa-boxes-packing" }, // pack, rucksack, bowcase
  strapped: { label: "Strapped", capacity: 1, icon: "fa-shield-halved" }, // shield slung front or back
};

/** Display order for the worn slots, head to foot then off-body. */
export const WEAR_SLOT_ORDER = Object.freeze(Object.keys(WEAR_SLOTS));

/** The slot keys as named constants — `SLOT["mainHand"]` rather than "mainHand". */
export const SLOT = Object.freeze(Object.fromEntries(WEAR_SLOT_ORDER.map((k) => [k, k])));

/** The places a thing is HELD at: a weapon there is drawn, anywhere else on the body it hangs sheathed. */
export const HAND_SLOTS = Object.freeze([SLOT["mainHand"], SLOT["offHand"], SLOT["bothHands"]]);

/**
 * The slot a key names, or undefined.
 * @param {string | null | undefined} key
 * @returns {WearSlot | undefined}
 */
const slotSpec = (key) => (key ? /** @type {Record<string, WearSlot | undefined>} */ (WEAR_SLOTS)[key] : undefined);

/**
 * Is this a slot key we know?
 * @param {string | null | undefined} key
 * @returns {boolean}
 */
export const isWearSlot = (key) => Boolean(slotSpec(key));

/**
 * A whole number above zero, or null for anything not read.
 * @param {unknown} raw
 * @returns {number | null}
 */
function positiveWhole(raw) {
  const n = Number(raw);
  return raw != null && raw !== "" && Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * One slot figure read from its table, or null where it is not imported. Reads a table, so it is for a caller with it in hand.
 * @param {{table: string, key: string}} spec
 * @returns {number | null}
 */
function tableCapacity({ table, key }) {
  if (!hasDoc(WEAR_SLOTS_DOC)) return null;
  const rows = getDoc(WEAR_SLOTS_DOC).tables?.[table];
  return positiveWhole(isRecord(rows) ? rows[key] : undefined);
}

/**
 * The ring capacity read from its table, with where it came from: what the figure keeper stores. Reads the table, so it is for a caller with it in hand.
 * @returns {{capacity: number | null, origin: FigureOrigin}}
 */
export function ringCapacityTableFigure() {
  const capacity = tableCapacity({ table: RING_CAPACITY_TABLE, key: "capacity" });
  return { capacity, origin: optOrigin(WEAR_SLOTS_DOC, RING_CAPACITY_TABLE, capacity !== null) };
}

/**
 * One imported slot figure as a whole number above zero, or null for anything not read: the figure the holder's actor stores, or for an unowned item or no holder the table where it is in hand.
 * @param {{table: string, key: string}} spec
 * @param {unknown} holder an actor, an item or nothing
 * @returns {number | null}
 */
function importedCapacity(spec, holder) {
  const owner = carryOwner(holder);
  if (owner) return positiveWhole(storedCarry(owner, spec.table)?.[spec.key]);
  return inHand(WEAR_SLOTS_DOC, [spec.table]) ? tableCapacity(spec) : null;
}

/**
 * How many items the slot holds. An unknown slot answers 1, neither 0 nor
 * Infinity. A slot whose figure is imported answers null until it is: a caller
 * treats that as no cap known, never as a full place.
 * @param {string | null | undefined} key
 * @param {unknown} [holder] the actor (or its item) whose stored figure an imported slot reads
 * @returns {number|null}
 */
export const slotCapacity = (key, holder = null) => {
  const spec = slotSpec(key);
  if (!spec) return 1;
  if (spec.imported) return importedCapacity(spec.imported, holder);
  return spec.capacity ?? Infinity;
};

/**
 * Where an imported slot figure came from, at render (`optOrigin`'s answer:
 * the Judge's override, the imported page, or missing). Null for a slot that
 * has no imported figure at all.
 * @param {string} key a wear-slot key
 * @param {unknown} [holder] the actor (or its item) whose stored figure it reads
 * @returns {{state: "override"|"imported"|"missing", cite: string|null}|null}
 */
export function slotCapacitySource(key, holder = null) {
  const spec = slotSpec(key)?.imported;
  if (!spec) return null;
  const owner = carryOwner(holder);
  if (owner) return originOf(storedCarry(owner, spec.table)?.["origin"]);
  return inHand(WEAR_SLOTS_DOC, [spec.table]) ? optOrigin(WEAR_SLOTS_DOC, spec.table, importedCapacity(spec, null) !== null) : originOf(null);
}

/** The two kinds of retrieval from a container, per container (RR p. 294); labels are `ACKS-EQUIPMENT.access.<kind>`. */
export const ACCESS_COSTS = {
  free: {},
  action: {},
};

/** The registered document the carriers of each retrieval kind arrive in (RR p. 294). */
export const GEAR_ACCESS_DOC = "gearAccess";
/** Its table: `{action, free}`, each a list of the carrier words the page names for that side. */
export const RETRIEVAL_TABLE = "retrieval";

/** Declare the retrieval table, so an import names it as missing until it lands. */
export function declareGearAccessTables() {
  expectTables("gearAccess", ["retrieval"]);
}

/**
 * One retrieval side's listed carrier words read from the table, unfolded; empty where not read. Reads the table, so it is for a caller with it in hand.
 * @param {"free" | "action"} kind
 * @returns {unknown[]}
 */
function tableSide(kind) {
  if (!hasDoc(GEAR_ACCESS_DOC)) return [];
  const sides = getDoc(GEAR_ACCESS_DOC).tables?.[RETRIEVAL_TABLE];
  const list = isRecord(sides) ? sides[kind] : undefined;
  return Array.isArray(list) ? list : [];
}

/**
 * The carrier words of each retrieval side as the table lists them, with where they came from: what the figure keeper stores. Reads the table, so it is for a caller with it in hand.
 * @returns {{free: unknown[], action: unknown[], origin: FigureOrigin}}
 */
export function retrievalTableFigure() {
  const [free, action] = [tableSide("free"), tableSide("action")];
  return { free, action, origin: optOrigin(GEAR_ACCESS_DOC, RETRIEVAL_TABLE, free.length > 0 || action.length > 0) };
}

/**
 * The imported carrier words of one retrieval side, folded for matching; empty where not read. The holder's actor's stored figure, or for an unowned item or no holder the table where it is in hand.
 * @param {"free" | "action"} kind
 * @param {unknown} holder an actor, an item or nothing
 * @returns {string[]}
 */
function retrievalWords(kind, holder) {
  const owner = carryOwner(holder);
  const inTable = inHand(GEAR_ACCESS_DOC, [RETRIEVAL_TABLE]) ? tableSide(kind) : [];
  const list = owner ? storedCarry(owner, RETRIEVAL_TABLE)?.[kind] : inTable;
  return Array.isArray(list) ? list.map((w) => slug(typeof w === "string" || typeof w === "number" ? w : null)).filter(Boolean) : [];
}

/**
 * The retrieval kind the imported page lists a carrier under, by the longest listed word its name contains.
 * @param {NameInput} name
 * @param {unknown} [holder] the actor, or the item, whose stored figure lists the carriers
 * @returns {"free"|"action"|""} blank on no match, a tie, or nothing imported
 */
export function retrievalAccess(name, holder = null) {
  const key = slug(name);
  if (!key) return "";
  /** @param {"free" | "action"} kind */
  const longest = (kind) => retrievalWords(kind, holder).reduce((best, w) => (key.includes(w) && w.length > best ? w.length : best), 0);
  const [free, action] = [longest("free"), longest("action")];
  if (free === action) return "";
  return free > action ? "free" : "action";
}

/**
 * Where the retrieval membership came from: the Judge's edit, the imported page, or nothing.
 * @param {unknown} [holder] the actor, or the item, whose stored figure it reads
 * @returns {{state: "override"|"imported"|"missing", cite: string|null}}
 */
export function retrievalAccessSource(holder = null) {
  const owner = carryOwner(holder);
  if (owner) return originOf(storedCarry(owner, RETRIEVAL_TABLE)?.["origin"]);
  if (!inHand(GEAR_ACCESS_DOC, [RETRIEVAL_TABLE])) return originOf(null);
  return optOrigin(GEAR_ACCESS_DOC, RETRIEVAL_TABLE, retrievalWords("free", null).length > 0 || retrievalWords("action", null).length > 0);
}

/* ---------------------------------------------------------------- */
/*  LevelValue — the level-scaling spine                             */
/* ---------------------------------------------------------------- */

/**
 * A value that may be flat or a function of class level. Shapes:
 *   5                                  flat
 *   { kind:"perLevel", base, per }     base + per·(level-1)
 *   { kind:"breakpoints", breakpoints:[{atLevel,value}] }
 *   { kind:"progression", as, atLevel }   external class table
 *   { kind:"conditional", on, breakpoints:[{atLevel,value}] } keyed on a
 *                                      VALUE_SCALES scale instead of level
 *
 * A `conditional` reuses the breakpoint ladder verbatim, fed `scales[on]` in
 * place of class level, so `atLevel` reads "at this value of `on`".
 *
 * `round` ("up" | "down") applies to whatever the shape produces.
 *
 * `resolveLevelValue` returns the numeric value at `level`, or `null` when it
 * needs something the caller must supply — an external progression table (kind
 * "progression") or a scale absent from `scales` (kind "conditional"). Pure and
 * Foundry-free.
 *
 * @param {unknown} lv a stored value, of any shape: anything but a number or a LevelValue is null
 * @param {number} [level]
 * @param {LevelScales | null} [scales] the values a `conditional` keys on, by `VALUE_SCALES` key
 * @returns {number | null}
 */
export function resolveLevelValue(lv, level = 1, scales = {}) {
  if (lv == null) return null;
  if (typeof lv === "number") return lv;
  if (typeof lv !== "object") return null;
  const value = /** @type {LevelValue} */ (lv);
  const kind = value.kind ?? inferLevelKind(value);
  return applyRounding(rawLevelValue(value, kind, level, scales), value.round);
}

/**
 * One rung of a breakpoint ladder.
 * @typedef {object} Breakpoint
 * @property {number} atLevel
 * @property {number | null} value
 * @property {string} [outcome] a `RUNG_OUTCOMES` key
 * @property {string | number | null} [text] the cell as printed
 */

/**
 * A LevelValue in any of its shapes (see `resolveLevelValue`).
 * @typedef {object} LevelValue
 * @property {string} [kind]
 * @property {number | null} [flat]
 * @property {number | null} [base]
 * @property {number | null} [per]
 * @property {Breakpoint[] | null} [breakpoints]
 * @property {string} [on] the `VALUE_SCALES` key a `conditional` reads
 * @property {unknown} [as]
 * @property {unknown} [progressionAs]
 * @property {string | null} [round] a `VALUE_ROUNDING` key
 */

/** @typedef {Record<string, unknown>} LevelScales */

/**
 * The scale a `conditional` LevelValue reads: the level itself, or the caller's value of the scale it names.
 * @param {LevelValue} lv
 * @param {number} level
 * @param {LevelScales | null} scales
 * @returns {unknown}
 */
function conditionalAt(lv, level, scales) {
  if (lv.on === "level") return level;
  return lv.on === undefined ? undefined : scales?.[lv.on];
}

/**
 * The number a LevelValue of one kind comes to at `level`, before rounding.
 * @param {LevelValue} lv
 * @param {string} kind
 * @param {number} level
 * @param {LevelScales | null} scales
 * @returns {number | null}
 */
function rawLevelValue(lv, kind, level, scales) {
  switch (kind) {
    case "flat":
      return lv.flat ?? null;
    case "perLevel":
      return lv.base == null ? null : lv.base + (lv.per ?? 0) * (Math.max(1, level) - 1);
    case "breakpoints":
      return atBreakpoint(lv.breakpoints, level);
    case "conditional": {
      const at = conditionalAt(lv, level, scales);
      return typeof at === "number" ? atBreakpoint(lv.breakpoints, at) : null;
    }
    case "progression":
      return null; // caller resolves via the referenced class table
    default:
      return null;
  }
}

/**
 * Round as the page prints it. No `round` means the value is already exact.
 * @param {number | null} value
 * @param {string | null | undefined} round
 * @returns {number | null}
 */
function applyRounding(value, round) {
  if (value == null || !Number.isFinite(value)) return value;
  if (round === "up") return Math.ceil(value);
  if (round === "down") return Math.floor(value);
  return value;
}

/**
 * The last breakpoint value `at` reaches, or null below the first one.
 * @param {Breakpoint[] | null | undefined} breakpoints
 * @param {number} at
 * @returns {number | null}
 */
function atBreakpoint(breakpoints, at) {
  const rung = rungAt(breakpoints, at);
  return rung ? rung.value : null;
}

/**
 * The last RUNG `at` reaches, whole — null below the first one.
 * @param {Breakpoint[] | null | undefined} breakpoints
 * @param {number} at
 * @returns {Breakpoint | null}
 */
function rungAt(breakpoints, at) {
  /** @type {Breakpoint | null} */
  let found = null;
  for (const bp of [...(breakpoints ?? [])].sort((a, b) => a.atLevel - b.atLevel)) {
    if (at >= bp.atLevel) found = bp;
  }
  return found;
}

/**
 * What a LevelValue comes to, as the whole answer rather than a number: the
 * rung's own verdict beside the target, where `resolveLevelValue`'s null cannot
 * tell no rung, an incomplete shape and a non-numeric rung apart.
 *
 * `outcome` is `"throw"` (roll against `target`), `"auto"` (it happens, no roll)
 * or `"none"` (not available at this rung). `text` is the cell as printed,
 * carried through for display. The numeric path still goes through
 * `resolveLevelValue`, so the two never disagree about a target. Pure and
 * Foundry-free; the classes registry completes the `progression` kind.
 *
 * @typedef {{outcome: string, target: number | null, text: string}} LevelOutcome
 *
 * @param {unknown} lv a stored value, of any shape
 * @param {number} [level]
 * @param {LevelScales | null} [scales]
 * @returns {LevelOutcome}
 */
export function resolveLevelOutcome(lv, level = 1, scales = {}) {
  /**
   * @param {number | null} target
   * @returns {LevelOutcome}
   */
  const plain = (target) => ({ outcome: "throw", target, text: "" });
  if (lv == null || typeof lv !== "object") return plain(resolveLevelValue(lv, level, scales));
  const value = /** @type {LevelValue} */ (lv);
  const kind = value.kind ?? inferLevelKind(value);
  if (kind !== "breakpoints" && kind !== "conditional") return plain(resolveLevelValue(lv, level, scales));

  const at = kind === "conditional" ? conditionalAt(value, level, scales) : level;
  if (typeof at !== "number") return plain(null);
  const rung = rungAt(value.breakpoints, at);
  // Below the first rung there is no cell, unlike a rung that says "not available".
  if (!rung) return plain(null);
  return rungOutcome(rung, applyRounding(rung.value, value.round));
}

/**
 * One rung's verdict, with its own value already rounded. An outcome is
 * declared, never inferred from the cell's text; a rung that declares nothing is
 * a throw. See docs/abilities/DECISIONS.md, "A rung may say something other than
 * a number".
 *
 * @param {Breakpoint | null | undefined} rung
 * @param {number | null | undefined} value
 * @returns {LevelOutcome}
 */
function rungOutcome(rung, value) {
  const declared = rung?.outcome;
  const outcome = declared !== undefined && declared in RUNG_OUTCOMES ? declared : "throw";
  return { outcome, target: outcome === "throw" ? (value ?? null) : null, text: String(rung?.text ?? "") };
}

/**
 * A rung as a verdict, in the shape `resolveLevelOutcome` returns, for
 * consumers that find their own rung (the classes registry's published ladders).
 * @param {Breakpoint | null | undefined} rung
 * @returns {LevelOutcome}
 */
export const outcomeOfRung = (rung) => rungOutcome(rung, rung?.value ?? null);

/**
 * The shape a LevelValue's own fields name when it states no `kind`.
 * @param {LevelValue} lv
 * @returns {string}
 */
function inferLevelKind(lv) {
  if (lv.on) return "conditional";
  if (lv.flat != null) return "flat";
  if (lv.base != null) return "perLevel";
  if (Array.isArray(lv.breakpoints)) return "breakpoints";
  if (lv.as || lv.progressionAs) return "progression";
  return "flat";
}

/* -------------------------------------------- */
/*  Reaches and the item runner                  */
/* -------------------------------------------- */

/**
 * When a reach acts on a subject (`effectField.reach.pulse`): `action` once, at
 * the press; `turnStart+moveIn` when a subject starts its turn inside or moves
 * in; `turnStart+enter` when a subject starts its turn inside, or enters while
 * it is the combatant whose turn it is; `standing` for as long as a subject is
 * inside; `burst` once, at a detonation.
 */
export const REACH_PULSES = Object.freeze({
  "action": { label: "Once, at the press" },
  "turnStart+moveIn": { label: "At a turn start, and on moving in" },
  "turnStart+enter": { label: "At a turn start, and on entering during one's own turn" },
  "standing": { label: "While inside" },
  "burst": { label: "Once, at a burst" },
});

/**
 * The rolls a part is read on (`rollMods` parts: `roll-mods.mjs`). The attack and
 * the saving throw read the first five; `throw` (a proficiency's throw),
 * `reaction`, `grant` (a proficiency the bearer counts as holding) and `immune`
 * (what the bearer cannot be affected by) are read by `recordParts` and its
 * siblings.
 */
export const ROLL_MODS_ON = Object.freeze(["attack", "damage", "ac", "save", "ward", "throw", "reaction", "grant", "immune"]);

/**
 * The rolls a reach's modifier may name (`reach.on`): the `ROLL_MODS_ON` keys and
 * `morale`, which `reachParts` writes as a reaction part naming the morale roll.
 * A word outside this list names no roll and is dropped when a reach is read.
 */
export const REACH_ON = Object.freeze([...ROLL_MODS_ON, "morale"]);

/** Which side of the bearer a reach's subjects stand on (`reach.filter.side`), read from token dispositions. */
export const REACH_SIDES = Object.freeze({
  any: { label: "Either side" },
  own: { label: "The bearer's own side" },
  opposing: { label: "The opposing side" },
});

/** Which unit of the bearer a reach's subjects belong to (`reach.filter.unit`). */
export const REACH_UNITS = Object.freeze({
  any: { label: "Any unit" },
  own: { label: "The bearer's own unit" },
  under: { label: "The bearer's unit or one it leads" },
});

/**
 * Whether a reach's bearer is one of its own subjects (`reach.filter.self`): `no`
 * is the default and what every import writes; `count` makes the bearer a
 * subject, read at its own turn start (a Judge's tick, or its owner's).
 */
export const REACH_SELF = Object.freeze({
  no: { label: "The bearer is not a subject" },
  count: { label: "The bearer is a subject" },
});

/**
 * How an item the carrier runs is activated (`itemRun.activation.kind`): `once`
 * on a press, `toggle` raised and lowered, `fuse` lit and set to burst, and
 * `consume` spent as it is used.
 */
export const ITEM_RUN_ACTIVATIONS = Object.freeze({
  once: { label: "Once, on a press" },
  toggle: { label: "Raised and lowered" },
  fuse: { label: "Lit, then bursts" },
  consume: { label: "Spent on use" },
});
