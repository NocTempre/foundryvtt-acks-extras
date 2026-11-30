/**
 * Mapping: stat-block labels -> acks core system patch + Full Monster Sheet
 * extras (the monster extras schema) + embedded items (weapons from
 * Attacks/Damage, abilities from Proficiencies).
 *
 * Unknown labels stay raw (stored on the actor by the caller). Enum keys are
 * the monster feature's and lib's vocabularies (`scripts/monsters/config.mjs`,
 * `scripts/lib/vocab.mjs`).
 */
import { savesForLevel, parseHitDice } from "./stats.mjs";
import { hdFormula } from "../lib/actor-read.mjs";
import { parseEncounterLine, appearingFormula } from "../lib/encounter-line.mjs";
import { SIZE_ORDER } from "../monsters/natural-weapons.mjs";
import { weaponBaseDamage } from "../lib/damage-type.mjs";
import { isNaturalMark } from "../lib/vocab.mjs";
import { MODULE_ID, DEFAULT_IMG } from "./constants.mjs";

const TYPE_KEYS = ["animal", "beastman", "construct", "enchanted", "giant", "humanoid", "incarnation", "monstrosity", "ooze", "plant", "undead", "vermin"];
const SIZE_KEYS = SIZE_ORDER;
const SPEED_KEYS = ["land", "burrow", "climb", "fly", "swim", "webcrawl"];
const SAVE_CLASS_BY_ABBR = { F: "fighter", C: "crusader", M: "mage", T: "thief", D: "dwarvenVaultguard", E: "elvenSpellsword" };

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Private-use-area glyphs (damage-type icons, foot/inch marks) — strip for
// clean text; kept out of source as codepoints so the file stays ASCII.
const PUA_RE = /[\uE000-\uF8FF]/g;
const clean = (v) => (v ?? "").replace(PUA_RE, "").replace(/\s+/g, " ").trim();

// Damage-type icon glyph -> the lib DAMAGE_TYPES enum key, decoded from the MM
// Damage-table legend. The legend prints one codepoint for both its Mundane
// and Extraordinary columns, which differ only by colour, so text extraction
// cannot see which; extraordinary is DERIVED from the monster
// (`extraordinaryNatural`).
const DAMAGE_GLYPHS = Object.fromEntries(
  Object.entries({
    e900: "acidic",
    e901: "arcane",
    e902: "bludgeoning",
    e903: "necrotic",
    e904: "cold",
    e905: "electrical",
    e906: "fire",
    e907: "luminous",
    e908: "slashing",
    e90b: "piercing",
    e90c: "poisonous",
    e90d: "seismic",
    e910: "varies",
  }).map(([hex, type]) => [String.fromCodePoint(parseInt(hex, 16)), type]),
);
/**
 * The damage type the first damage-type icon in a run of page text stands
 * for, as the module's `DAMAGE_TYPES` key; null when the text holds none.
 * Every book prints the same icon font, so the decode holds beyond the
 * Monstrous Manual's legend it was read from.
 */
export const damageTypeOf = (segment) => {
  for (const ch of segment ?? "") if (DAMAGE_GLYPHS[ch]) return DAMAGE_GLYPHS[ch];
  return null;
};

/** Every damage type whose icon a run of page text holds, once each, in reading order. */
export function glyphTypes(text) {
  const out = [];
  for (const ch of text ?? "") {
    const type = DAMAGE_GLYPHS[ch];
    if (type && !out.includes(type)) out.push(type);
  }
  return out;
}

// Natural-weapon name -> the lib NATURAL_WEAPONS enum key. Ordered so a more
// specific stem wins. The damage type a key deals is the imported
// `naturalWeaponDamage` table's (`monsters/natural-weapons.mjs`), passed to
// `mapPairs`.
const NATURAL_WEAPON_KEYS = [
  ["bite", /^bit/],
  ["stinger", /^stinger/],
  ["sting", /^sting/],
  ["gore", /^gor/],
  ["horn", /^horn/],
  ["tusk", /^tusk/],
  ["spine", /^spine/],
  ["claw", /^claw/],
  ["talon", /^talon/],
  ["pincer", /^pincer/],
  ["hoof", /^(hoof|hoov|hoove)/],
  ["tail", /^tail/],
  ["tentacle", /^tentacl/],
  ["tongue", /^tongue/],
  ["constriction", /^constrict/],
  ["ram", /^ram/],
  ["feeler", /^feeler/],
  ["envelopment", /^envelop/],
  ["weapon", /^weapon/],
];
/** Resolve an attack name to the lib NATURAL_WEAPONS enum key, or null. */
function naturalWeaponOf(name) {
  const n = (name ?? "").toLowerCase().trim();
  for (const [key, re] of NATURAL_WEAPON_KEYS) if (re.test(n)) return key;
  return null;
}

/** Whether a hit-dice figure exceeds an edge (`{count, bonus}`); null with no edge. */
function exceeds({ count, bonus }, edge) {
  if (!edge) return null;
  const n = count ?? 0;
  return n > edge.count || (n === edge.count && (bonus ?? 0) > edge.bonus);
}

/**
 * Whether a monster's NATURAL attacks deal extraordinary (vs mundane) damage,
 * derived from its types, hit dice and size (the icon's colour is unreadable
 * in text). An incarnation or enchanted creature always does and a humanoid
 * never does; an animal must exceed the animal hit-dice edge and reach the
 * size edge; a construct, giant, monstrosity, undead or vermin must exceed the
 * other hit-dice edge; every other type is mundane. The edges are the Judge's
 * imported figures (`extraordinaryEdges`); a monster whose answer needs one
 * that was not imported, or a size that was not read, answers null (unknown).
 */
function extraordinaryNatural(types = [], hd = {}, size = "", edges = null) {
  const t = new Set(types);
  if (t.has("incarnation") || t.has("enchanted")) return true;
  if (t.has("humanoid")) return false;
  if (t.has("animal")) {
    const above = exceeds(hd, edges?.animalHd);
    const rung = SIZE_ORDER.indexOf(edges?.animalSize);
    if (above === null || rung < 0) return null;
    if (!above) return false;
    const at = SIZE_ORDER.indexOf(size);
    return at < 0 ? null : at >= rung;
  }
  if (["construct", "giant", "monstrosity", "undead", "vermin"].some((k) => t.has(k))) return exceeds(hd, edges?.otherHd);
  return false;
}

const firstInt = (v) => {
  const m = /(-?[\d,]+)/.exec(v ?? "");
  return m ? parseInt(m[1].replace(/,/g, ""), 10) : null;
};

/**
 * The ability item for a stat-block proficiency nothing resolved: the printed
 * name and no more. Its category is written blank, which every reader answers
 * as unknown, so it is never taken for a proficiency, a class power or a skill
 * it was not read as. `mapPairs` mints it when it is given no resolver, and
 * `bindProficiency` (importing/monster.mjs) mints it when the name matches no definition.
 * @param {string} name the name as the stat block prints it
 */
export function namesakeAbility(name) {
  return {
    name,
    type: "ability",
    img: DEFAULT_IMG.ABILITY,
    system: {
      description: "",
      proficiencytype: "general",
      favorite: false,
      pattern: "white",
      requirements: "",
      roll: "",
      rollType: "above",
      rollTarget: 0,
      blindroll: false,
      save: "",
    },
    flags: { [MODULE_ID]: { extras: { category: "" } } },
  };
}

/**
 * Map a stat block's label/value pairs to a core system patch, the monster
 * extras and the embedded items.
 * @param {{label: string, value: string}[]} pairs
 * @param {object} [options]
 * @param {(name: string) => object} [options.proficiency] builds the ability
 *   item for one named proficiency; the default is the unclassified namesake,
 *   the importer passes the one that resolves the name against its definitions
 * @param {Object<string, string>|null} [options.naturalDamage] the imported
 *   damage type of each natural weapon key (`naturalWeaponDamageMap`); a weapon
 *   it does not hold, or all of them with none imported, gets no damage type
 *   beyond the stat block's own icon
 * @param {object|null} [options.extraordinaryEdges] the imported edges of the
 *   extraordinary-damage rule (`extraordinaryEdges`); with none imported the
 *   natural attacks carry no extraordinary mark where the monster's type needs one
 */
export function mapPairs(pairs, { proficiency = namesakeAbility, naturalDamage = null, extraordinaryEdges = null } = {}) {
  const system = {};
  const extras = {};
  const items = [];
  const applied = [];
  const unmappedLabels = new Set(pairs.map((p) => p.label));
  const take = (label, { raw = false } = {}) => {
    const found = pairs.find((p) => p.label.toLowerCase() === label.toLowerCase());
    if (!found) return null;
    applied.push(found.label);
    unmappedLabels.delete(found.label);
    return raw ? found.value : clean(found.value);
  };

  /* --- core system --- */

  const ac = take("Armor Class");
  if (ac && /^\d+/.test(ac)) system.ac = { value: parseInt(ac, 10) };

  const hd = take("Hit Dice");
  if (hd) {
    const parsed = parseHitDice(hd);
    if (parsed) {
      const bonus = parsed.bonus ?? 0;
      const avg = Math.max(1, Math.floor(parsed.count * 4.5 + bonus));
      system.hp = { hd: hdFormula({ count: parsed.count, dieType: 8, bonus }), value: avg, max: avg };
      extras.hd = { ...parsed, dieType: 8 };
    }
  }

  const save = take("Save");
  if (save) {
    const m = /^([A-Z]+)\s*(\d+)?/.exec(save.trim());
    const abbr = m?.[1] ?? "F";
    const level = abbr === "NH" ? 0 : parseInt(m?.[2] ?? "0", 10) || 0;
    const row = savesForLevel(level);
    system.saves = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, { value: v }]));
    extras.saveAs = { class: SAVE_CLASS_BY_ABBR[abbr] ?? "fighter", level };
  }

  const morale = take("Morale");
  const xp = take("XP");
  const alignment = take("Alignment");
  const treasure = take("Treasure Type");
  system.details = {
    ...(morale ? { morale: parseInt(morale.replace(/[^\d-]/g, ""), 10) || 0 } : {}),
    ...(xp !== null ? { xp: firstInt(xp) ?? 0 } : {}),
    ...(alignment ? { alignment: capitalize(alignment.split(/[ (]/)[0].toLowerCase()) } : {}),
    ...(treasure ? { treasure: { type: /^none/i.test(treasure) ? "None" : treasure.trim() } } : {}),
  };

  const dungeonEnc = take("Dungeon Enc");
  const wildernessEnc = take("Wilderness Enc");
  if (dungeonEnc || wildernessEnc) {
    const d = parseEncounterLine(dungeonEnc);
    const w = parseEncounterLine(wildernessEnc);
    system.details.appearing = { d: appearingFormula(d), w: appearingFormula(w) };
    if (d || w) extras.encounter = { ...(d ? { dungeon: d } : {}), ...(w ? { wilderness: w } : {}) };
  }
  const lair = take("Lair");
  if (lair) (extras.encounter ??= {}).lairChance = firstInt(lair);

  /* --- speeds (all rows) + core base movement --- */

  const speedRows = pairs.filter((p) => /^speed(\s*\(|$)/i.test(p.label));
  if (speedRows.length) {
    extras.speeds = [];
    for (const row of speedRows) {
      applied.push(row.label);
      unmappedLabels.delete(row.label);
      const typeKey = SPEED_KEYS.find((k) => row.label.toLowerCase().includes(k)) ?? "land";
      const nums = [...row.value.matchAll(/(\d+)/g)].map((n) => parseInt(n[1], 10));
      extras.speeds.push({ type: typeKey, combat: nums[0] ?? null, run: nums[1] ?? nums[0] ?? null, hover: false });
      if (typeKey === "land" && nums.length) system.movement = { base: nums[nums.length - 1] };
    }
    if (!system.movement && extras.speeds[0]?.run) system.movement = { base: extras.speeds[0].run };
  }

  /* --- classification --- */

  const type = take("Type");
  if (type) {
    const lower = type.toLowerCase();
    extras.types = TYPE_KEYS.filter((k) => lower.includes(k));
    const sub = /\(([^)]+)\)/.exec(type);
    if (sub) extras.subtype = sub[1].trim();
  }

  const size = take("Size");
  if (size) {
    const lower = size.toLowerCase();
    extras.size = lower.startsWith("man") ? "man" : (SIZE_KEYS.find((k) => lower.startsWith(k)) ?? "");
    const stone = /([\d,]+)\s*st/.exec(size);
    if (stone) {
      const st = parseInt(stone[1].replace(/,/g, ""), 10);
      extras.mass = { stone: st, lbs: st * 10 };
    }
  }

  /* --- senses --- */

  const vision = take("Vision");
  if (vision) {
    const lower = vision.toLowerCase();
    extras.vision = ["standard", "night", "lightless", "acute", "blind"].filter((k) => lower.includes(k));
    const range = /lightless[^(]*\((\d+)/i.exec(vision);
    if (range) extras.lightlessRange = parseInt(range[1], 10);
  }
  take("Other Senses"); // acknowledged, not mapped

  /* --- carrying --- */

  const load = take("Normal Load");
  if (load) extras.load = { normal: firstInt(load) };
  const maxLoad = take("Max Load");
  if (maxLoad) (extras.load ??= {}).capacity = firstInt(maxLoad);

  /* --- attacks -> weapon items; the throw rides in the Attacks parenthetical --- */

  const attacks = take("Attacks");
  const damageRaw = take("Damage", { raw: true });
  const damage = clean(damageRaw);
  if (attacks) {
    const throwMatch = /(\d+)\+/.exec(attacks);
    if (throwMatch) system.attack = { throw: parseInt(throwMatch[1], 10) };
    system.attacks = [attacks, damage].filter(Boolean).join(" — ");
    // Split RAW segments so each keeps its damage-type icon glyph.
    const segments = (damageRaw ?? "").split("/").map((s) => s.trim()).filter((s) => /\d*d\d+/.test(s));
    // Names from the parenthetical: a counted name repeats per count, so "2 x, y 4+" -> [x, x, y] (MM pp. 169, 176)
    const inner = /\(([^)]*)\)/.exec(attacks)?.[1] ?? "";
    const names = [];
    for (let token of inner.replace(/\d+\+\s*$/, "").split(",")) {
      token = token.trim().replace(/\d+\+\s*$/, "").trim();
      const counted = /^(\d+)\s+(.+)$/.exec(token);
      if (counted) {
        for (let i = 0; i < Math.min(parseInt(counted[1], 10), 8); i++) names.push(counted[2]);
      } else if (token) {
        names.push(token);
      }
    }
    // Extraordinary applies to natural attacks only, derived from the monster.
    const extraNatural = extraordinaryNatural(extras.types, extras.hd, extras.size, extraordinaryEdges);
    segments.forEach((dmgSeg, i) => {
      const dmg = /\d*d\d+(?:[+-]\d+)?/.exec(clean(dmgSeg))?.[0] ?? clean(dmgSeg);
      const rawName = (names[i] ?? names[names.length - 1] ?? `attack ${i + 1}`).trim();
      const nw = naturalWeaponOf(rawName);
      // Damage type: the printed icon glyph, else the imported type of the natural weapon; none otherwise.
      const damageType = damageTypeOf(dmgSeg) ?? (nw ? (naturalDamage?.[nw] ?? null) : null);
      const name = capitalize(rawName);
      items.push({
        name,
        type: "weapon",
        img: DEFAULT_IMG.ATTACK,
        flags: { [MODULE_ID]: { ...(nw ? { naturalWeapon: nw } : {}) } },
        system: {
          description: "",
          // The type and the mark ride on the system's own fields; an unread mark (null) writes nothing.
          damage: weaponBaseDamage(dmg, damageType, isNaturalMark(nw) ? extraNatural === true : false),
          bonus: 0,
          melee: true,
          missile: false,
          equipped: true,
          pattern: "transparent",
          tags: [],
          counter: { value: 1, max: 1 },
          cost: 0,
          weight: 0,
          weight6: 0,
        },
      });
    });
  }

  /* --- proficiencies -> ability items --- */

  const profs = take("Proficiencies");
  if (profs && !/^none/i.test(profs)) {
    for (const name of profs.split(",").map((s) => s.trim()).filter(Boolean)) items.push(proficiency(name));
  }

  return { system, extras, items, applied, unmapped: [...unmappedLabels] };
}
