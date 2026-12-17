/* global foundry */
/**
 * Weapon classifier. Resolves a core `weapon` item into a normalised profile
 * used by the Loadout model and roll wrapper.
 *
 * Source order (reuse → override → lookup → default):
 *   1. core weapon data (`system.melee/missile`, `system.size`, `system.special.*`,
 *      `system.customTags`, `system.damage.base.types`)
 *   2. per-item overrides `flags.acks-extras.{grips,category,style}`
 *   3. the weapon-table row the item is identified as (`weaponIdentity`)
 *   4. default: melee, one-handed; a size, class or damage die nothing above
 *      states is null (the die "")
 *
 * The annotate macro stamps (2) onto existing core `acks-all-equipment` items;
 * without it, (1)+(3) still classify the table's weapons.
 *
 * Step (3), `weaponIdentity`, decides WHICH weapon a document is, and so its
 * proficiency category, size, hand cost, damage type and Weapon Focus group,
 * and reports the answer's provenance.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { SIZE, STYLE, WEAPON_CATEGORY, SYSTEM_WEAPON_CATEGORY, IMPROVISED_THROWN, gearProfileFor, clothingSlotsFor } from "./config.mjs";
import { slotsOf, declaresSlots, isClothing, isShield, isNaturalAttack } from "../lib/item-model.mjs";
import { ownDamageType } from "../lib/damage-type.mjs";
import { SLOT, slug, nameKeys, ITEM_TYPE, retrievalAccess } from "../lib/vocab.mjs";
import { weaponRow, weaponKeys, keyForName, weaponFocusGroup, weaponThrowsAsAnyone } from "../lib/weapons.mjs";
import { splitDamage, joinDamage, damageFormulaOf } from "./properties.mjs";
import { stripSecrets } from "../lib/secrets.mjs";

/* -------------------------------------------- */
/*  Armour classification                        */
/* -------------------------------------------- */

/** Is this armour item a shield? Defined in `lib/item-model.mjs`; re-exported for this module's importers. */
export { isShield };

/**
 * Is this armour item a helmet?
 *
 * A declaration, once present, replaces the heuristic entirely: gear that
 * declares its slots answers by them. The name test is for gear nobody has
 * annotated, and matches the name shape core keys its Mortal Wounds bonus off.
 */
export function isHelmet(item) {
  if (item?.type !== ITEM_TYPE.armor) return false;
  if (item.getFlag?.(MODULE_ID, ITEM_FLAGS.HELMET)) return true;
  if (declaresSlots(item)) return slotsOf(item).includes(SLOT.head);
  return /helm/i.test(item.name ?? "");
}

/**
 * The places a piece of gear is inferred to sit, with nothing else computed: the
 * slots of `inferGear`, and a read that touches no registry. `isSuppressed`
 * asks it for every effect on every preparation, so it must stay that way: the
 * retrieval side `inferGear` adds reads the imported page (`retrievalAccess`).
 *
 * Order: the named gear profiles (carrying devices), then armour's own shape,
 * then the clothing patterns, then nothing.
 * @returns {string[]}
 */
export function gearSlots(item) {
  if (!item) return [];
  const profile = gearProfileFor(item.name ?? "");
  if (profile) return [...(profile.slots ?? [])];

  if (item.type === ITEM_TYPE.armor) {
    // A shield declares both places, hand and slung; the wearer picks.
    if (isShield(item)) return [SLOT.offHand, SLOT.strapped];
    return [isHelmet(item) ? SLOT.head : SLOT.body];
  }

  if (item.type === ITEM_TYPE.weapon) return [SLOT.mainHand, SLOT.offHand, SLOT.bothHands];

  const garment = clothingSlotsFor(item.name);
  if (garment) return [...garment];

  // Clothing the patterns did not name is still worn, in the uncapped `worn`
  // slot. A garment gets no capacity: that is set on the item.
  if (isClothing(item)) return [SLOT.worn];

  return [];
}

/**
 * Infer where a piece of gear sits and what it costs to reach into.
 *
 * A best guess: the annotate step stamps it as the item's declaration and the
 * item sheet offers a slot control to correct it. A slot's one job is that you
 * cannot wear two of the same thing, so a wrong guess mis-scopes exclusivity
 * and nothing more.
 *
 * Order: the named gear profiles (carrying devices), then armour's own shape,
 * then the clothing patterns, then nothing (`gearSlots`). No slots is the
 * common answer: rations, loot, tools and coin are carried, not worn, and
 * declaring nowhere to go switches the wear features off.
 *
 * @returns {{slots: string[], access: string, holds: boolean, relief: number|null, loaded6: number|null}}
 *   `access` is the retrieval side the imported page lists the name under, else blank; `holds` says only that
 *   it takes gear, never how much (the capacity is the item's own, read from
 *   the page by the importer); `relief` is null unless the item is a harness
 *   whose own text states the weight it secures, and `loaded6` unless it is a
 *   bowquiver whose own text states what the loaded assembly counts as.
 */
export function inferGear(item) {
  const none = { slots: [], access: "", holds: false, relief: null, loaded6: null };
  if (!item) return none;

  const profile = gearProfileFor(item.name ?? "");
  if (profile) {
    return {
      slots: [...(profile.slots ?? [])],
      // The retrieval side from the import; blank when unlisted or unimported.
      access: retrievalAccess(item.name ?? "", item),
      holds: profile.holds === true,
      // A harness's relief is read off the item's own name or description,
      // never from a profile.
      relief: profile.harness ? reliefStated(item) : null,
      // The same for a bowquiver's loaded count.
      loaded6: profile.bowquiver ? loadedStated(item) : null,
    };
  }

  return { ...none, slots: gearSlots(item) };
}

/**
 * The `gear` flag the Annotate pass writes for an item — where it sits, what
 * reaching into it costs, whether it takes gear — or null when inference has
 * nothing to say (rations, loot, coin), which keeps the item plain goods.
 */
export function inferredGearFlag(item) {
  const gear = inferGear(item);
  if (!gear.slots.length && !gear.access && !gear.holds && gear.relief == null && gear.loaded6 == null) return null;
  return {
    slots: gear.slots,
    access: gear.access,
    ...(gear.holds ? { holds: true } : {}),
    // Only when the item's own text states it; a silent harness keeps the
    // Judge's figure.
    ...(gear.relief != null ? { relief: gear.relief } : {}),
    ...(gear.loaded6 != null ? { loaded6: gear.loaded6 } : {}),
  };
}

/**
 * The places an item may be worn: its declaration where it has one, else the
 * inferred guess (gear never annotated declares nothing). A declaration of
 * nowhere (`[]`) stays nowhere.
 */
export function wearableSlots(item) {
  return declaresSlots(item) ? slotsOf(item) : gearSlots(item);
}

/** "1", "1/2" or "0.5" as a number of stone; null for anything else. */
function stoneNumber(text) {
  const m = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] ? n / Number(m[2]) : n;
}

/**
 * The weight of equipment a harness relieves its wearer of, as the item's own
 * name or description states it — the sentence that says what may be ignored,
 * in stone — or null when the item does not say, which leaves it to the Judge
 * on the item's sheet. The description is read without its unrevealed Secret
 * blocks, here and in the two readers below: a hidden text drives no figure.
 */
function reliefStated(item) {
  const text = `${item?.name ?? ""} ${stripSecrets(item?.system?.description)}`;
  const m = /\bignores?\s+(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)\s*stones?\b/i.exec(text);
  return m ? stoneNumber(m[1]) : null;
}

/**
 * What a loaded bowquiver counts as for encumbrance, in sixths of a stone (the
 * family's weight unit, which an "item" is), as the item's own description
 * states it — the clause that sets the assembly against a count of items — or
 * null when it does not say, which leaves the plain sum standing. An empty
 * one counts as its own weight and needs no figure.
 */
function loadedStated(item) {
  const text = stripSecrets(item?.system?.description).replace(/<[^>]*>/g, " ");
  const m = /\bwith\b[^.]*?\bcounts?\s+as\s+(\d+)\s+items?\b/i.exec(text);
  return m ? Number(m[1]) : null;
}

/**
 * How many of a coin weigh one stone, as the item's own name or description
 * states it — the sentence that sets a count of coins against a weight in
 * stone — or null when the item does not say, which leaves the coin at the
 * system's rate until a Judge types one on its sheet.
 */
export function perStoneStated(item) {
  const text = `${item?.name ?? ""} ${stripSecrets(item?.system?.description)}`;
  // The stone may stand bare ("per stone"), under an article, or under a number.
  const m = /(\d[\d,]*)\s+(?:\w+\s+)?(?:coins?|pieces?)\s+(?:equals?|weighs?|makes?|to|per)\s+(?:(?:(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)|an?|one|the)\s*)?stones?\b/i.exec(text);
  if (!m) return null;
  const count = Number(m[1].replace(/,/g, ""));
  const stones = m[2] ? stoneNumber(m[2]) : 1;
  return count > 0 && stones > 0 ? count / stones : null;
}

/**
 * Collect the lowercased tag tokens on a core weapon: its custom tags, the
 * special properties it declares, and its `{title, value}` tags where the item
 * carries them.
 */
function tagTokens(item) {
  const out = new Set();
  const sys = item.system ?? {};
  for (const tag of sys.customTags ?? []) {
    const t = slug(tag);
    if (t) out.add(t);
  }
  for (const [key, on] of Object.entries(sys.special ?? {})) if (on) out.add(slug(key));
  for (const tag of Array.isArray(sys.tags) ? sys.tags : []) {
    for (const field of [tag?.title, tag?.value]) {
      const t = slug(field);
      if (t) out.add(t);
    }
  }
  return out;
}

/** The system's weapon sizes that name a size of the table's; `na` names none. */
export const CORE_SIZES = Object.freeze({ tiny: SIZE.TINY, small: SIZE.SMALL, medium: SIZE.MEDIUM, large: SIZE.LARGE });

/** The system's value for a weapon size nobody has stated; it reads as Auto. */
export const CORE_SIZE_UNSTATED = "na";

/** The size a weapon item states in the system's own `size` field, or null. */
export const statedSizeOf = (item) => CORE_SIZES[item?.system?.size] ?? null;

/** A module flag read off a live document or a plain data object alike. */
function mflag(item, key) {
  return item?.getFlag?.(MODULE_ID, key) ?? item?.flags?.[MODULE_ID]?.[key];
}

/**
 * Exact-or-alias resolution of one written name, or null.
 *
 * Every form `nameKeys` reads a name in is tried, the name as written first,
 * so a head-first catalogue name ("Sword, Two-Handed") resolves to the same
 * weapon as the reordered one.
 */
function namedKey(name) {
  if (!name) return null;
  for (const form of nameKeys(name)) {
    const key = keyForName(form);
    if (key) return key;
  }
  return null;
}

/**
 * The longest catalogue name a written name CONTAINS, or null.
 *
 * Longest first, so a key contained in a longer one does not win by table
 * order ("Silver Dagger, masterwork" is `silverdagger`, not `dagger`).
 */
function containedKey(name) {
  const key = slug(name);
  if (!key) return null;
  const byLength = weaponKeys().sort((a, b) => b.length - a.length);
  return byLength.find((k) => key.includes(k)) ?? null;
}

/** Cookbook id prefix the importer mints a weapon row under. */
const DEF_WEAPON_PREFIX = "def.weapon.";

/** The catalogue key a `def.weapon.<name>` cookbook id names, or null. */
function refKey(ref) {
  const s = String(ref ?? "");
  return s.startsWith(DEF_WEAPON_PREFIX) ? namedKey(s.slice(DEF_WEAPON_PREFIX.length)) : null;
}

/**
 * Which table weapon a document IS, and on whose authority. A declaration
 * outranks an inference, and the name is an inference (a starting template
 * renames its gear to the words its page printed, RR p. 50). See
 * docs/equipment/DECISIONS.md, "What a weapon IS is declared, not read off its name (2026-09-07)".
 *
 * The ladder, most authoritative first:
 *
 * - `flag` — `flags.acks-extras.profileKey`, an explicit answer. The annotate
 *   pass writes what it resolved, and the Repair window writes what a Judge
 *   decided; either way nothing below is consulted again.
 * - `mint` — `flags.acks-extras.cookbook.id`, on a document the importer built
 *   from the reader's own weapon grid. The document *is* the catalogue row.
 * - `name` — the document's own name, exactly or by alias. Precise by
 *   construction, so it outranks the base a skin was copied from: "Silver
 *   Dagger" says more than the Dagger row it was cut from.
 * - `skin` — `flags.acks-extras.skin`, what a printed descriptor was skinned
 *   over. Its `base` cookbook id is asked before its `baseName`: the id is the
 *   catalogue row, the name only a reading of it.
 * - `loose` — the longest catalogue name the document's name contains.
 *
 * `ignoreDeclared` asks what the ladder would say WITHOUT the flag — the reading
 * the sheet's control shows beside "Auto", so a Judge can see what they are
 * overriding before they override it.
 *
 * @returns {{key: string|null, source: "flag"|"mint"|"skin"|"name"|"loose"|""}}
 */
export function weaponIdentity(item, { ignoreDeclared = false } = {}) {
  if (!item) return { key: null, source: "" };

  const declared = ignoreDeclared ? null : namedKey(mflag(item, ITEM_FLAGS.PROFILE_KEY));
  if (declared) return { key: declared, source: "flag" };

  const minted = refKey(mflag(item, "cookbook")?.id);
  if (minted) return { key: minted, source: "mint" };

  const named = namedKey(item.name);
  if (named) return { key: named, source: "name" };

  const skin = mflag(item, "skin");
  if (skin) {
    const base = refKey(skin.base) ?? namedKey(skin.baseName) ?? containedKey(skin.baseName);
    if (base) return { key: base, source: "skin" };
  }

  const loose = containedKey(item.name);
  return loose ? { key: loose, source: "loose" } : { key: null, source: "" };
}

/** Resolve the canonical weapon-table key for an item, or null. */
export function weaponKey(item) {
  return weaponIdentity(item).key;
}

/**
 * A weapon document the module cannot place among the imported weapon rows.
 *
 * Its size, damage type, Weapon Focus group and proficiency CATEGORY are
 * whatever the item itself declares and otherwise unstated (blank), so
 * no grant can decide the weapon and it is never refused; a Judge names its
 * Weapon type on the sheet's Construction panel.
 */
export function isUnidentifiedWeapon(item) {
  return item?.type === ITEM_TYPE.weapon && !weaponIdentity(item).key;
}

/**
 * Exact-or-alias key resolution of the name exactly as written — no reordered
 * form, no substring match (see equipmentClass). Narrower than `namedKey`:
 * this decides which core type the importer mints a gear row as, and a
 * reordered form would re-type price-list rows minted as plain inventory.
 */
function strictWeaponKey(name) {
  return keyForName(name);
}

/**
 * Given only a NAME, which core item type a piece of gear should become and
 * the stats that type needs: a torch (a light-weapon) and a thrown splash
 * flask import as WEAPONS, while a lantern or candle stays a plain
 * light-bearing item. The importer consumes this; the weapon table
 * (`lib/weapons.mjs`) is the single source. Matching is strict (exact or
 * alias), so ordinary gear is never reclassified by a loose substring hit.
 * @returns {{type:string, damage?:string, melee?:boolean, missile?:boolean,
 *   thrown?:boolean, handy?:boolean, light?:boolean, splash?:boolean,
 *   consumable?:boolean, damageType?:string}|null} null if unrecognised.
 */
export function equipmentClass(name) {
  const key = strictWeaponKey(name);
  if (key) {
    const w = weaponRow(key);
    const special = w.special ?? [];
    // A THROWN melee weapon imports with BOTH melee and missile set (RR
    // p. 296), and the system offers each as its own kind of attack.
    const missile = !!(w.missile || w.thrown);
    const base = {
      damage: w.damage || "",
      melee: !!w.melee,
      missile,
      thrown: !!w.thrown,
      handy: !!w.handy,
      damageType: w.type || "",
      light: special.includes("light"),
      splash: special.includes("splash"),
      consumable: special.includes("consumable"),
    };
    // A torch is a STACK that becomes a light-WEAPON only when one is readied
    // (`prepareTorch` in actions.mjs), so it imports as a light ITEM carrying
    // the weapon stats under `prepareAs`. It is the only weapon-table entry
    // tagged `light`.
    if (base.light) return { type: "item", prepareAs: "weapon", ...base };
    return { type: "weapon", ...base };
  }
  // A lantern or candle stays a plain item flagged a light source.
  if (/\b(lantern|candle)\b/i.test(name)) return { type: "item", light: true };
  return null;
}

/**
 * The grips a weapon may be held in, as a Judge declares them (RR p. 127
 * derives them from size). A declared grip set answers ahead of size, for a
 * weapon whose size is unresolved or that has no printed row.
 */
export const GRIPS = Object.freeze(new Set(["1h", "versatile", "2h"]));

/** The proficiency classes a weapon may be declared to belong to. */
export const WEAPON_CATEGORY_VALUES = Object.freeze(new Set(Object.values(WEAPON_CATEGORY)));

/**
 * The damage a weapon deals in a two-handed grip, given the damage it deals in
 * one. The row prints both for its own die; a flat modifier the item carries on
 * that die (a masterwork tier, a dent, a Judge's +1) carries onto the larger
 * one. An item whose die is not the row's is a weapon the row no longer
 * describes, and has no two-handed figure: its grip deals its own damage.
 */
export function twoHandedDamage(damage, row) {
  if (!row?.damage2h) return null;
  const die = (s) => String(s).replace(/\s+/g, "").toLowerCase();
  const own = splitDamage(damage);
  const printed = splitDamage(row.damage);
  if (die(own.die) !== die(printed.die)) return null;
  const larger = splitDamage(row.damage2h);
  return joinDamage(larger.die, larger.flat + own.flat - printed.flat);
}

/**
 * The die the system's weapon schema fills an unstated alternate with, read
 * off the schema; null where no schema is registered.
 */
const coreAlternateFill = () => globalThis.CONFIG?.Item?.dataModels?.weapon?.schema?.getField?.("damage.alternate.formula")?.initial || null;

/**
 * The two-handed die a weapon item itself states, or null.
 *
 * The system fills an alternate nobody entered with a die of its own, and
 * offers an alternate only on a medium melee weapon (RR p. 127). A stored
 * alternate equal to that fill counts where the system offers it, or where the
 * Judge declared the weapon versatile, and gives way to `row2h`, the
 * two-handed figure of the weapon's imported row. Any other die was entered
 * and stands at every size.
 */
function statedAlternate(item, { melee, grips, row2h }) {
  const alternate = item.system?.damage?.alternate?.formula?.trim?.() || null;
  if (!alternate || alternate !== coreAlternateFill()) return alternate;
  const offered = melee && (item.system?.size === SIZE.MEDIUM || grips === "versatile");
  return offered && !row2h ? alternate : null;
}

/**
 * Build the resolved profile for a weapon item. `size`, `cat` and `damage` are
 * null, null and "" where nothing imported states them (the item itself, or a
 * row that carries the field): such a weapon is undecided to proficiency
 * (`isWeaponProficient`) and costs one hand. `stated2h` is the two-handed die
 * the item states itself, `damage2h` that one or its row's.
 * @returns {{key,size,melee,missile,thrown,handy,hooked,twoHandedForced,damage,damage2h,stated2h,type,cat,special,grips}}
 */
export function classifyWeapon(item) {
  // `mflag`, not `getFlag`: the classifier is also asked about payload OBJECTS
  // (a template's build data, checked before it is created), which a
  // `getFlag`-only read answers as "no overrides declared".
  const flag = (k) => mflag(item, k);
  const key = weaponKey(item);
  const base = key ? weaponRow(key) : null;
  const tags = tagTokens(item);

  // (1) core booleans/tags, (3) lookup, (4) default
  const melee = item.system?.melee ?? base?.melee ?? !item.system?.missile ?? true;
  const missile = item.system?.missile ?? base?.missile ?? false;
  const twoHandedTag = tags.has("twohanded") || tags.has("twohand") || tags.has("twohands");
  const handyTag = tags.has("handy");
  const thrownTag = tags.has("thrown") || tags.has("throw");

  // (2) overrides win; the item's own stated size and special properties
  // come before the table's row, and a property the item leaves off is no
  // declaration.
  const size = statedSizeOf(item) ?? base?.size ?? null;
  // The item's own die, else the row's: a weapon neither states has none.
  const damage = damageFormulaOf(item) || base?.damage || "";
  const row2h = twoHandedDamage(damage, base);
  const stated2h = statedAlternate(item, { melee, grips: flag(ITEM_FLAGS.GRIPS), row2h });

  const profile = {
    key,
    size,
    melee,
    missile,
    thrown: (item.system?.special?.thrown || undefined) ?? base?.thrown ?? thrownTag ?? false,
    handy: (item.system?.special?.handy || undefined) ?? base?.handy ?? handyTag ?? false,
    // The row's statement that the weapon needs both hands, or the core tag
    // the item carries: either forces them, whatever the size.
    twoHandedForced: base?.twoHandedForced === true || twoHandedTag,
    damage,
    damage2h: stated2h ?? row2h,
    stated2h,
    // The item's own base type outranks the row's, which stays the answer for a
    // weapon that states none (it picks the condition table the weapon rolls on).
    type: ownDamageType(item) ?? base?.type ?? "",
    // The declared class (the module's override, then the system's own
    // category where it is not `other`) outranks the row's; an unknown value
    // is no declaration.
    cat: (WEAPON_CATEGORY_VALUES.has(flag(ITEM_FLAGS.CATEGORY)) ? flag(ITEM_FLAGS.CATEGORY) : null)
      ?? SYSTEM_WEAPON_CATEGORY[item.system?.category] ?? base?.cat ?? null,
    special: base?.special ?? [],
    anyoneThrows: false,
    // A natural attack (claw, bite) has no weapon type a proficiency names.
    natural: isNaturalAttack(item),
    grips: GRIPS.has(flag(ITEM_FLAGS.GRIPS)) ? flag(ITEM_FLAGS.GRIPS) : null,
    styleHint: flag(ITEM_FLAGS.STYLE) ?? null,
    // A hooked weapon: the module flag, or core's own `hooked` tag.
    hooked: flag(ITEM_FLAGS.HOOKED) === true || tags.has("hooked"),
  };
  profile.anyoneThrows = throwsAsAnyone(item, profile, tags);
  return profile;
}

/**
 * Does every character throw this proficiently, whatever their class (RR ch.
 * 1, Weapon Proficiency)?
 *
 * A weapon row says so (`weaponThrowsAsAnyone`). Two readings reach what the
 * rows do not mark: anything that bursts where it lands (`splash`, the row's
 * or a custom tag the item carries), and a thrown weapon the table cannot
 * place, read by its name. A table-placed weapon is never read by name.
 */
function throwsAsAnyone(item, profile, tags) {
  const special = profile.special ?? [];
  if (weaponThrowsAsAnyone(profile.key) || special.includes("splash")) return true;
  if (tags.has("splash")) return true;
  if (profile.key) return false;
  return !!(profile.thrown || profile.missile) && IMPROVISED_THROWN.test(item?.name ?? "");
}

/**
 * Hand cost of a weapon given whether it is being wielded two-handed.
 *
 * Hands follow weapon size, missile use, the Handy and Thrown properties and a
 * forced two-handed row (RR p. 127). A declared grip set answers ahead of all
 * of it.
 */
export function handCost(profile, { twoHanded = false } = {}) {
  if (profile.grips === "1h") return 1;
  if (profile.grips === "2h") return 2;
  if (profile.grips === "versatile") return twoHanded ? 2 : 1;
  if (profile.twoHandedForced) return 2;
  if (profile.missile && !profile.melee) return profile.handy || profile.thrown ? 1 : 2;
  // An unstated size is one hand.
  if (profile.size == null) return 1;
  switch (profile.size) {
    case SIZE.TINY:
    case SIZE.SMALL:
      return 1;
    case SIZE.LARGE:
      return 2;
    case SIZE.MEDIUM:
    default:
      return twoHanded ? 2 : 1;
  }
}

/** True if this weapon can only ever be used two-handed. */
export function isTwoHandedOnly(profile) {
  if (profile.grips) return profile.grips === "2h";
  return profile.twoHandedForced || profile.size === SIZE.LARGE || (profile.missile && !profile.melee && !profile.handy && !profile.thrown);
}

/** True if a melee weapon may be wielded in one hand (for dual/shield styles). */
export function canOneHand(profile) {
  if (profile.grips) return profile.grips !== "2h";
  if (profile.twoHandedForced) return false;
  if (profile.size == null) return true;
  return [SIZE.TINY, SIZE.SMALL, SIZE.MEDIUM].includes(profile.size);
}

/**
 * The grip set a weapon offers with nothing declared — what the control shows
 * as its "Auto" reading, and the starting point when a Judge overrides it.
 */
export function inferredGrips(profile) {
  if (isTwoHandedOnly({ ...profile, grips: null })) return "2h";
  return handCost({ ...profile, grips: null }, { twoHanded: true }) === 2 ? "versatile" : "1h";
}

/** The Weapon Focus group key covering this weapon, or null. */
export function focusGroup(profile) {
  if (!profile.key) return null;
  return weaponFocusGroup(profile.key);
}

/**
 * Infer the fighting style in use from the equipped weapons and shield.
 * @param {object[]} weapons resolved profiles with `{handsUsed, wieldTwoHanded}`
 * @param {boolean} hasShield
 * @returns {string} STYLE.*
 */
export function inferStyle(weapons, hasShield) {
  const melee = weapons.filter((w) => w.melee);
  const missileOnly = weapons.filter((w) => w.missile && !w.melee);
  if (hasShield && (weapons.length === 1 || (weapons.length === 0 && hasShield))) return STYLE.WEAPON_SHIELD;
  if (hasShield && weapons.length >= 1) return STYLE.WEAPON_SHIELD;
  if (melee.length >= 2) return STYLE.DUAL;
  if (melee.length === 1 && melee[0].wieldTwoHanded) return STYLE.TWO_HANDED;
  if (melee.length === 1) return STYLE.SINGLE;
  if (missileOnly.length >= 1) return STYLE.MISSILE;
  return STYLE.SINGLE;
}
