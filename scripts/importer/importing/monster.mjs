/**
 * Importing runtime: the full monster sheet and template binding, monster prose channels, legacy monsters and NPCs.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, LANG_PREFIX, DEFAULT_IMG } from "../constants.mjs";
import { bookText, entryText, escapeText, nodeParagraphs } from "../prose.mjs";
import { REPAIR, REFILL_STAT_PATHS, actorPolicy, repairWrite, asMinted, stampPlay } from "../refresh.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { BOOKS } from "../books.mjs";
import { executeEntry, attackModel, convertName, frequencyOf, frequencyTextOf, stemNw, isPixelMiss } from "../executor.mjs";
import { slugLabel } from "../table-extract.mjs";
import { parseHitDice } from "../stats.mjs";
import { namesakeAbility } from "../stats-map.mjs";
import {
  damageTotal, derivedLeaderRoles, entryLeaderTemplate, importedThrowLadder, leaderTemplateId, monsterThrowForHd,
  keepHeldRoleDefault, overviewIsLore, saveValues, procedureBuildsFor, proseLeaderRoles, ratingText, readRoleSentences, SOURCE_AXIS, splitWeaponModifier,
} from "../leader-roles.mjs";
import { blockSaves, savesOf } from "../transforms/stat-block-saves.mjs";
import { deriveLeader, importedLeaderProcedure } from "../../monsters/leader-derive.mjs";
import { kitPresets, unionKitAxis } from "../kit-presets.mjs";
import { readEcologyRecipe, attachRecipe, recipeReadStamp, memberVariant } from "../ecology-recipe.mjs";
import { importedKits } from "../../monsters/kits.mjs";
import { importedOrganisation, ORGANISATION_AXES } from "../../monsters/organisation.mjs";
import { orderAxes, organisationAxes, unionOrganisationAxes } from "../organisation-axes.mjs";
import { sizeSquares } from "../../monsters/sizes.mjs";
import { hdFormula } from "../../lib/actor-read.mjs";
import { parseEncounterLine, appearingFormula } from "../../lib/encounter-line.mjs";
import { ALIGN_WORD } from "../character-binding.mjs";
import { weaponBaseDamage } from "../../lib/damage-type.mjs";
import { scanMonsterSpells, castsAsClass, castSourceOf } from "../../magic/spell-names.mjs";
import {
  slotsFromCells, slotsOfClass, coreSlotsPatch, repertoireFor, spellPayload, spellsByName, classNamed,
} from "../../magic/repertoire.mjs";
import { warmSpellPacks } from "../../classes/grants.mjs";
import { classDocuments } from "../../classes/registry.mjs";
import { TEMPLATE_TYPE } from "../../lib/constants.mjs";
import { data, ctx, cookbookEntry, bookOf, firstInt, diceOf, capitalize, intFrom } from "./state.mjs";
import { verifyDoc } from "../book-handle.mjs";
import { isRewriting, rewriteScope, createDoc, importedIndex, importedActorsOfType, primaryTypeOf, sysObject } from "./target.mjs";
import { owePictures, oweEntry, pictureOwed } from "./read.mjs";
import { mintKitBundles } from "./kit-bundles.mjs";
import { bindAbility, refForPrintedName, idForName, abilityNameIndex, loadedAbilityIndex, reportGuess } from "./abilities.mjs";

/* -------------------------------------------- */
/*  Full Monster Sheet extras                   */
/* -------------------------------------------- */

const AGE_KEYS = ["baby", "juvenile", "adolescent", "adult", "middleAged", "old", "ancient", "maximum"];
const TRAINED_ROLE_MAP = {
  "war mount": "warMount", "work beast": "workbeast", workbeast: "workbeast", guard: "guard",
  mount: "mount", hunter: "hunter", herald: "herald",
};

/**
 * One executor defense band as the extras schema stores it: `damage`, `effects`
 * and `conditions` as sets (arrays), the two quality flags, `silverFlaw` and a
 * `note`. A susceptibility also carries its own `factor` and `save`, and only
 * when the scan read them: an unread figure stays absent, which the schema
 * stores as blank.
 */
export function packDefenseBand(b, susceptible = false) {
  if (!b) return undefined;
  const figure = (v) => (Number.isFinite(v) ? v : undefined);
  return {
    damage: [...(b.damage ?? [])],
    effects: [...(b.effects ?? [])],
    conditions: [...(b.conditions ?? [])],
    mundane: !!b.mundane,
    extraordinary: !!b.extraordinary,
    silverFlaw: !!b.silverFlaw,
    ...(b.note ? { note: String(b.note) } : {}),
    ...(susceptible && figure(b.factor) !== undefined ? { factor: b.factor } : {}),
    ...(susceptible && figure(b.save) !== undefined ? { save: b.save } : {}),
  };
}

/**
 * Map executor output onto the Full Monster Sheet's extras schema
 * (Classification / Rating & Saves / Vision / Movement / Ecology / Defenses).
 * Pure data mapping — exported so the dev harness can test it without Foundry.
 */
export function buildExtras(node) {
  const s = node.fields.stats ?? {};
  const raw = (k) => s[`_raw.${k}`];
  const extras = {};

  /* --- classification --- */
  if (s.type) extras.types = s.type.keys ?? (s.type.key ? [s.type.key] : []);
  const sub = s.type?.paren?.[0];
  if (sub) extras.subtype = sub.key ?? sub.text;
  if (s.size?.key) extras.size = s.size.key;
  const massText = s.size?.paren?.map((p) => p.text).join(",") ?? "";
  const stone = firstInt(massText);
  if (stone != null && /st/.test(massText)) extras.mass = { stone, lbs: stone * 10 };

  /* --- rating --- */
  const hd = parseHitDice(s.hitDice);
  if (hd) extras.hd = { ...hd, dieType: 8 };
  if (s.normalLoad != null || s.maxLoad != null) {
    extras.load = { ...(s.normalLoad != null ? { normal: s.normalLoad } : {}), ...(s.maxLoad != null ? { capacity: s.maxLoad } : {}) };
  }

  /* --- vision & senses --- */
  const vis = String(s.vision ?? "").toLowerCase();
  if (vis) {
    extras.vision = ["standard", "night", "lightless", "acute", "blind"].filter((k) => vis.includes(k));
    const range = /lightless[^(]*\((\d+)/.exec(vis);
    if (range) extras.lightlessRange = parseInt(range[1], 10);
  }
  if (s.otherSenses && !/^standard$/i.test(s.otherSenses)) extras.otherSenses = s.otherSenses;

  /* --- movement --- */
  const speeds = [];
  for (const [k, v] of Object.entries(s)) {
    const m = /^speed([A-Z][a-z]+)$/.exec(k);
    if (!m || !v) continue;
    const nums = [...String(v).matchAll(/(\d+)/g)].map((n) => parseInt(n[1], 10));
    if (!nums.length) continue;
    speeds.push({ type: m[1].toLowerCase(), combat: nums[0] ?? null, run: nums[1] ?? nums[0] ?? null, hover: false });
  }
  if (speeds.length) extras.speeds = speeds;

  /* --- encounter --- */
  const d = parseEncounterLine(s.dungeonEnc);
  const w = parseEncounterLine(s.wildernessEnc);
  const lairChance = firstInt(s.lairChance);
  if (d || w || lairChance != null) {
    extras.encounter = {
      ...(d ? { dungeon: d } : {}),
      ...(w ? { wilderness: w } : {}),
      ...(lairChance != null ? { lairChance } : {}),
    };
  }

  /* --- ecology (secondary) --- */
  const secondary = {};
  const exp = firstInt(raw("expeditionSpeed"));
  if (exp != null) secondary.expeditionSpeed = exp;
  const supply = raw("supplyCost");
  if (supply && !/^none/i.test(supply)) secondary.supplyCost = firstInt(supply) ?? supply;
  const tp = raw("trainingPeriod");
  if (tp && !/untrainable/i.test(tp)) secondary.trainingMonths = firstInt(tp);
  const tm = raw("trainingModifier");
  if (tm && !/untrainable/i.test(tm)) secondary.trainingModifier = firstInt(tm);
  const br = raw("battleRating");
  if (br) {
    const ind = /([\d.]+)\s*\(individual\)/i.exec(br);
    const unit = /([\d.]+)\s*\(unit\)/i.exec(br);
    const single = /^([\d.]+)\s*$/.exec(String(br).trim());
    if (ind || unit || single) {
      secondary.battleRating = {
        ...(ind || single ? { individual: parseFloat((ind ?? single)[1]) } : {}),
        ...(unit ? { unit: parseFloat(unit[1]) } : {}),
      };
    }
  }
  const life = raw("lifespan");
  if (life && /\d+\s*\/\s*\d+/.test(life)) {
    const vals = life.split("/").map((v) => firstInt(v));
    const lifespan = {};
    AGE_KEYS.forEach((k, i) => {
      if (vals[i] != null) lifespan[k] = vals[i];
    });
    secondary.lifespan = lifespan;
  }
  const rep = raw("reproduction");
  if (rep && !/^none/i.test(rep)) {
    const count = diceOf(rep) || (firstInt(rep) != null ? String(firstInt(rep)) : "");
    let yt = "";
    if (/egg|hatchling|clutch/i.test(rep)) {
      yt = "egg";
      secondary.oviparous = true;
    } else if (/litter/i.test(rep)) yt = "litter";
    else if (/spawn/i.test(rep)) yt = "spawn";
    else if (/foal|calf|pup|kit|cub|whelp|infant|joey|kid|lamb|piglet|fawn|live/i.test(rep)) yt = "live";
    else if (/juvenile/i.test(rep)) yt = "juvenile";
    secondary.reproduction = { ...(count ? { count } : {}), ...(yt ? { youngType: yt } : {}) };
    const iv = /every\s+(\d+)?\s*(year|month|week|day)/i.exec(rep);
    if (iv) {
      secondary.reproduction.interval = iv[1] ? parseInt(iv[1], 10) : 1;
      secondary.reproduction.intervalUnit = iv[2].toLowerCase();
    }
  }
  const uv = raw("untrainedValue");
  if (uv && !/^none/i.test(uv)) {
    // Schema: adult/juvenile/baby are NUMBERS (gp), keyed by the (A)/(J)/(B|e) marker.
    const bucketNum = (marker) => {
      const m = new RegExp(`([\\d,]+)\\s*gp\\s*\\((?:${marker})\\)`, "i").exec(uv);
      return m ? parseInt(m[1].replace(/,/g, ""), 10) : undefined;
    };
    const adult = bucketNum("A");
    const juvenile = bucketNum("J");
    const baby = bucketNum("B|e|egg");
    if (adult != null || juvenile != null || baby != null) {
      secondary.untrainedValue = {
        ...(adult != null ? { adult } : {}),
        ...(juvenile != null ? { juvenile } : {}),
        ...(baby != null ? { baby } : {}),
      };
    }
  }
  const tv = raw("trainedValue");
  if (tv && !/^none/i.test(tv)) {
    // Schema: array of { role (enum), value (gp num), note }; an unknown role becomes `other` with a note.
    const list = [];
    for (const m of tv.matchAll(/([\d,]+)\s*gp\s*(?:\(([^)]+)\))?/g)) {
      const label = (m[2] ?? "").trim();
      const role = TRAINED_ROLE_MAP[label.toLowerCase()] ?? "other";
      list.push({ role, value: parseInt(m[1].replace(/,/g, ""), 10), ...(role === "other" && label ? { note: label } : {}) });
    }
    if (list.length) secondary.trainedValue = list;
  }
  if (Object.keys(secondary).length) extras.secondary = secondary;

  /* --- defenses (materialized by the executor from this seat's prose) --- */
  if (node.fields.defenses) {
    const def = {};
    for (const side of ["immunities", "resistances", "susceptibilities"]) {
      const p = packDefenseBand(node.fields.defenses[side], side === "susceptibilities");
      if (p) def[side] = p;
    }
    if (Object.keys(def).length) extras.defenses = def;
  }

  /* --- spellcasting (formulaic prose) --- */
  const paras = node.fields.description ?? [];
  const cast = castsAsClass(paras.map((p) => p.text).join(" "));
  // The class document's own name where one answers the printed word (a plural, a lower case), the word itself otherwise.
  if (cast) extras.spellcasting = { class: classNamed(cast.className)?.name ?? capitalize(cast.className), level: cast.level };

  return extras;
}

/**
 * A size key's prototype token footprint in grid squares, `{width, height}`,
 * read from the imported frontage table; null where the world holds none for
 * the key, which leaves Foundry's default token size alone. `largeHugeGigantic`
 * names a range and has no cell.
 */
const tokenSize = (key) => {
  const squares = sizeSquares(key);
  return squares ? { width: squares.w, height: squares.h } : null;
};

/**
 * Map the scalar stat fields to system paths: the shared half of the binding,
 * used whole-block by `bindMonster` and per grid row by the template importer.
 */
export function bindStatsScalars(s) {
  const system = {};

  if (Number.isInteger(s.armorClass)) system.ac = { value: s.armorClass };

  const hd = parseHitDice(s.hitDice);
  if (hd) {
    const bonus = hd.bonus ?? 0;
    const avg = Math.max(1, Math.floor(hd.count * 4.5 + bonus));
    system.hp = { hd: hdFormula({ count: hd.count, dieType: 8, bonus }), value: avg, max: avg };
  }

  // "N/A" morale is not 0: it is left unset and flagged.
  const moraleNA = s.morale === "N/A";
  system.details = {
    ...(typeof s.morale === "number" ? { morale: s.morale } : {}),
    ...(s.xp != null && s.xp !== "N/A" ? { xp: s.xp } : {}),
    ...(s.alignment ? { alignment: capitalize(s.alignment.key ?? s.alignment.text ?? "") } : {}),
    ...(s.treasureType ? { treasure: { type: /^none/i.test(s.treasureType) ? "None" : s.treasureType } } : {}),
  };
  if (s.dungeonEnc || s.wildernessEnc) {
    system.details.appearing = {
      d: appearingFormula(parseEncounterLine(s.dungeonEnc)),
      w: appearingFormula(parseEncounterLine(s.wildernessEnc)),
    };
  }

  const speed = String(s.speedLand ?? "");
  const nums = [...speed.matchAll(/(\d+)/g)].map((m) => parseInt(m[1], 10));
  if (nums.length) system.movement = { base: nums[nums.length - 1] };

  return { system, moraleNA };
}

/**
 * The spells a stat block's prose gives a creature — embedded copies of the
 * imported documents — and the slot block it casts from.
 *
 * Three readings of the prose (`scanMonsterSpells`). A spell named outright
 * becomes a copy whose usage is the frequency printed beside it. A "casts as a
 * level-N class" sentence sets the slot block from that class's grid and, with
 * no printed repertoire, draws one to the slots from the class's own list. A
 * printed repertoire is copied as printed, and its counts are the slots when
 * no class grid says otherwise. A name no document answers stays in the prose.
 * A creature that only names spells draws nothing: those are its abilities.
 * See docs/monsters/DECISIONS.md, "A spellcasting monster carries the imported spells".
 */
function bindMonsterSpells(paras) {
  const prose = (paras ?? []).map((p) => p?.text ?? "").join(" ");
  const out = { items: [], spells: null };
  if (!/\bspell/i.test(prose)) return out;
  const world = spellsByName();
  const scan = scanMonsterSpells(prose, { known: world.has, freqOf: frequencyOf, phraseOf: frequencyTextOf });
  const carried = new Set();
  const carry = (doc, usage = "", usageText = "") => {
    if (!doc || carried.has(doc.uuid)) return;
    carried.add(doc.uuid);
    const payload = spellPayload(doc);
    if (usage) {
      const flags = ((payload.flags ??= {})[MODULE_ID] ??= {});
      flags.usage = usage;
      if (usageText) flags.usageText = usageText;
    }
    out.items.push(payload);
  };
  for (const { name, frequency, frequencyText } of scan.named) carry(world.resolve(name), frequency, frequencyText);
  const cast = castsAsClass(prose);
  const cls = cast ? classNamed(cast.className) : null;
  let slots = cls ? slotsOfClass(cls, cast.level) : null;
  if (scan.repertoire.length) {
    for (const { names } of scan.repertoire) for (const name of names) carry(world.resolve(name));
    slots ??= Object.fromEntries(scan.repertoire.map((r) => [r.level, r.names.length]));
  } else if (cls && slots) {
    for (const doc of repertoireFor(cls, slots, { level: cast.level })) carry(doc);
  }
  // The spell tab is on for any creature carrying a spell; slots stay zero unless a grid or repertoire fills them.
  if (slots) out.spells = coreSlotsPatch(slots).spells;
  else if (out.items.length) out.spells = { enabled: true };
  return out;
}

/**
 * What a stat block's proficiency names resolve against: every definition id
 * by name, and the ability items the library already holds by definition id.
 * Built once per block.
 */
export function proficiencyPools() {
  return { nameIndex: abilityNameIndex(), loadedById: loadedAbilityIndex() };
}

/**
 * A resolver for callers that hold names and no node: it warms the library
 * index, builds the pools once and answers `bindProficiency` per name.
 * @returns {Promise<(name: string) => object>} name to the ability item for it
 */
export async function proficiencyResolver() {
  await importedIndex();
  const pools = proficiencyPools();
  return (name) => bindProficiency({ text: name }, pools);
}

/**
 * The ability item for one stat-block proficiency, resolved in three tiers:
 * the item the library already holds, else the definition the cookbook carries
 * built as `bindAbility` builds it, else the unclassified namesake. The first
 * two carry the definition's own extras, category included; the namesake
 * carries a blank category, which every reader answers as unknown. A name is
 * matched as printed, then as a power's printed name the register maps to a
 * definition.
 * @param {{text: string, ref?: string, target?: number, convertedFrom?: string}} prof
 *   `ref` is an authored definition id and wins outright; `target` is the
 *   creature's own throw, split off the name; `convertedFrom` the older name
 * @param {{nameIndex: Map, loadedById: Map}} [pools] from `proficiencyPools`
 */
export function bindProficiency(prof, pools = proficiencyPools()) {
  const { nameIndex, loadedById } = pools;
  const present = new Set(loadedById.keys());
  // The embedded copy records a rename, never the shared world item.
  const renamed = prof.convertedFrom ? { conversionStatus: "renamed", conversionFrom: prof.convertedFrom } : {};

  // An authored `ref` wins outright; otherwise the name resolves against the ids this world holds.
  const guess = prof.ref ? null : idForName(nameIndex, prof.text, present);
  const id = prof.ref ?? guess?.id ?? refForPrintedName(prof.text);
  // Reported once per distinct resolution.
  reportGuess(prof.text, guess);

  // The creature's own throw target (split off by stripRoll) outranks the
  // definition's generic ladder, which `bindAbility` resolves only at 1st level.
  const withTarget = (item) =>
    prof.target == null
      ? item
      : {
          ...item,
          system: {
            ...item.system,
            roll: item.system?.roll || "1d20",
            rollType: item.system?.rollType || "above",
            rollTarget: prof.target,
          },
        };

  // 1. Already loaded: copy the world item, which carries its throws, effects and the GM's tuning.
  const loaded = id ? loadedById.get(id) : null;
  if (loaded) {
    const src = loaded.toObject();
    // Identity and filing belong to the world item.
    delete src._id;
    delete src.folder;
    delete src.sort;
    if (prof.convertedFrom) {
      const abil = ((src.flags ??= {})[MODULE_ID] ??= {});
      abil.extras = { ...(abil.extras ?? {}), ...renamed };
    }
    return withTarget(src);
  }

  // 2. The cookbook carries the definition: embed that ability, not a bare namesake.
  const shared = id ? cookbookEntry(id) : null;
  if (shared) return withTarget(bindAbility(shared.entry, null, id, renamed));

  // 3. Nothing to point at: a named ability of unknown category.
  return withTarget(namesakeAbility(prof.text));
}

/** Map one executed node to acks actor data + embedded items. */
export function bindMonster(node) {
  const f = node.fields;
  const s = f.stats ?? {};
  const { system, moraleNA } = bindStatsScalars(s);
  // The targets of the class the block prints (the fighter line by Hit Dice where it prints none), where the import holds them.
  const { saves } = blockSaves(s);
  if (saves) system.saves = saves;

  // The figure a creature's description prints that its stat block has no line for: the penalty
  // its presence puts on the surprise rolls of those it meets, the field the sheet's Surprise
  // Others row shows and the Surprise Matrix reads. Written only where the locator found it.
  const surpriseOthers = Number((f.values ?? []).find((v) => v?.field === "surpriseOthers")?.amount);
  if (Number.isFinite(surpriseOthers)) system.surprise = { surpriseothers: surpriseOthers };

  const atk = f.attacks;
  if (atk) {
    if (atk.throw != null) system.attack = { throw: atk.throw };
    if (atk.text) system.attacks = atk.text;
  }

  // Each attack mode is an alternative: a weapon item per segment, only mode 0
  // equipped, later modes tagged. A repeated name within a mode gets a number.
  // A "by weapon ±N" modifier is the creature's, so it moves to `system.damage.mod`;
  // the first such modifier wins and a segment printing another keeps it in its text.
  // Core adds that modifier to every weapon the creature rolls, so each attack that
  // states a die of its own takes it back (`takeBackWeaponModifier`).
  const items = [];
  let weaponMod = null;
  for (const [mi, mode] of (atk?.modes ?? []).entries()) {
    const seen = {};
    for (const seg of mode.segments) {
      const base = seg.name ?? "Attack";
      seen[base] = (seen[base] ?? 0) + 1;
      const lift = splitWeaponModifier(seg.damage);
      if (lift && weaponMod == null) weaponMod = lift.mod;
      const formula = lift && lift.mod === weaponMod ? lift.formula : seg.damage;
      items.push({
        name: seen[base] > 1 ? `${base} ${seen[base]}` : base,
        type: "weapon",
        img: DEFAULT_IMG.ATTACK,
        flags: {
          [MODULE_ID]: {
            ...(seg.naturalWeapon ? { naturalWeapon: seg.naturalWeapon } : {}),
            ...(mi > 0 ? { attackMode: mi } : {}),
          },
        },
        system: {
          description: "",
          damage: weaponBaseDamage(formula, seg.damageType?.key, seg.quality === "extraordinary"),
          bonus: { attack: 0, damage: 0 }, melee: true, missile: false, equipped: mi === 0,
          pattern: "transparent", counter: { value: 1, max: 1 }, cost: 0, weight: 0, weight6: 0,
        },
      });
    }
  }
  // Melee and missile alike: the page gives the modifier no delivery.
  if (weaponMod) system.damage = { mod: { melee: weaponMod, missile: weaponMod } };
  takeBackWeaponModifier(items, weaponMod);
  // The pools are built once per monster, and only when it prints a proficiency.
  const profs = (f.stats?.proficiencies ?? []).filter((p) => p.text && !/^none/i.test(p.text));
  const pools = profs.length ? proficiencyPools() : null;
  for (const prof of profs) items.push(bindProficiency(prof, pools));
  for (const sp of f.spoils ?? []) {
    items.push({
      name: capitalize(sp.name),
      type: "item",
      img: DEFAULT_IMG.ITEM,
      system: { description: "", subtype: "item", quantity: 1, cost: sp.cost, weight: 0, weight6: sp.weight6 },
      flags: { [MODULE_ID]: { spoil: true, component: true, researchEffects: sp.effects.map((e) => e.text) } },
    });
  }

  // The modifiers the entry's register extraction read off the page ride on one
  // embedded ability, named from a lang key and carrying the entry's page
  // reference. The vocabulary scan's guesses never reach a creature.
  if (node.effectsFrom === "recipe" && f.effects?.length) {
    const item = namesakeAbility(game.i18n.localize(`${LANG_PREFIX}.monster.extractionAbility`));
    const flags = item.flags[MODULE_ID];
    flags.cookbook = { cite: node.cite ?? "" };
    flags.minted = true;
    flags.extras = { ...flags.extras, effectsFrom: "recipe", effects: f.effects };
    items.push(item);
  }

  // What the prose says the creature casts rides as the imported spells themselves.
  const cast = bindMonsterSpells(f.description ?? []);
  if (cast.spells) system.spells = cast.spells;
  items.push(...cast.items);

  // An unrecognised or ranged size leaves Foundry's default token alone.
  const token = tokenSize(s.size?.key);

  return {
    system,
    items,
    ...(token ? { prototypeToken: token } : {}),
    flags: moraleNA ? { [MODULE_ID]: { moraleNA: true } } : {},
  };
}

/**
 * The two prose channels every imported monster gets: the whole passage for a
 * core `biography`, and the Full Monster Sheet extras (description sections
 * routed onto its fields plus the classification, senses and defenses block).
 * Shared by `importOne` and the family importer. The page reference closes the
 * last field in FIELD_ORDER that received text, so the creature carries it once.
 * `recipe` is the parts the prose and encounter lines state, as read: the copy
 * the cookbook stamp keeps (`recipeReadStamp`).
 */
export function monsterProseChannels(node, id, cite, { variant = null } = {}) {
  const paras = node.fields.description ?? [];
  const ROUTE = {
    appearance: "appearance", combat: "combat", ecology: "ecology",
    encounter: "encounterText", lair: "encounterText",
    lore: "lore", specialRules: "notes", behavior: "notes",
  };
  const FIELD_ORDER = ["appearance", "combat", "ecology", "encounterText", "lore", "notes"];
  const texts = new Map();
  for (const sec of [...new Set(paras.map((p) => p.section ?? "appearance"))]) {
    const field = ROUTE[sec] ?? "notes";
    texts.set(field, [...(texts.get(field) ?? []), ...nodeParagraphs(node, sec)]);
  }
  const last = FIELD_ORDER.filter((f) => texts.get(f)?.length).pop() ?? "appearance";
  const description = {};
  const where = { id, book: node.book, page: node.page };
  for (const [field, lines] of texts) description[field] = bookText(lines, field === last ? cite : "", where);
  // A page that matched but yielded no prose still says where it was read from.
  if (!description[last]) description[last] = bookText([], cite, where);
  const { saveAs } = blockSaves(node.fields.stats ?? {});
  const built = { ...buildExtras(node), ...(saveAs ? { saveAs } : {}), description };
  const recipe = recipeOf(node, id, cite, built.encounter, variant);
  return { biography: bookText(nodeParagraphs(node), cite, where), extras: attachRecipe(built, recipe), recipe };
}

/**
 * The encounter recipe a creature's Combat and Ecology prose states
 * (`readEcologyRecipe`), its Role cells named under `variant`: the key its
 * family template files the variant under, which is the entry's own name where
 * the entry is in no family (the key `mintLeaderTemplate` uses). Never throws;
 * a read that fails is no recipe.
 */
function recipeOf(node, id, cite, encounter, variant = null) {
  try {
    const label = variant == null ? memberVariant(id, data.books?.values?.() ?? []) : null;
    const key = variant ?? slugLabel(label ?? node.name ?? "");
    return readEcologyRecipe({ combat: nodeParagraphs(node, "combat"), ecology: nodeParagraphs(node, "ecology"), encounter, variant: key, cite });
  } catch (err) {
    console.warn(`${MODULE_ID} | ${id}: the encounter recipe could not be read.`, err);
    return [];
  }
}

/**
 * Resolves once the spells of every open Item compendium and the class
 * documents are loaded: what a stat block names, and the class it casts as, are
 * resolved against them synchronously. Each call loads only what a shelf has
 * let go, so a long import reads them again after an eviction.
 */
export const warmCasterReads = () => Promise.all([warmSpellPacks(), classDocuments()]).catch(() => null);

/* -------------------------------------------- */
/*  Template binding (kind.monsterTemplate)     */
/*  grids -> acks-extras.template generator actor  */

/* -------------------------------------------- */

/** A label with its parenthesised range suffix dropped (MM p. 106) and small caps healed to title case, for generated names. */
const nameLabelOf = (label) =>
  String(label ?? "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** One weapon-item payload, the same shape bindMonster embeds. */
const weaponPayload = (name, damage, { naturalWeapon = null, damageType = null, attackMode = 0 } = {}) => ({
  name,
  type: "weapon",
  img: DEFAULT_IMG.ATTACK,
  flags: {
    [MODULE_ID]: {
      ...(naturalWeapon ? { naturalWeapon } : {}),
      ...(attackMode > 0 ? { attackMode } : {}),
    },
  },
  system: {
    description: "", damage: weaponBaseDamage(damage, damageType), bonus: { attack: 0, damage: 0 }, melee: true, missile: false, equipped: attackMode === 0,
    pattern: "transparent", counter: { value: 1, max: 1 }, cost: 0, weight: 0, weight6: 0,
  },
});

/**
 * Core adds the actor's `damage.mod` to every weapon the creature rolls. A
 * weapon that states a die of its own (a converted equivalent of a by-weapon
 * attack, or a natural attack) would count the creature's by-weapon modifier
 * on top of it, so its own damage bonus takes `mod` back and the roll nets to
 * the die. A weapon whose formula still says "by weapon", whatever modifier
 * its text prints, and one with no formula keep their bonus: the actor's
 * modifier is what a by-weapon attack adds. The actor keeps the modifier.
 * Changes `items` in place; a zero or absent `mod` changes nothing.
 */
function takeBackWeaponModifier(items, mod) {
  if (!mod) return;
  for (const item of items) {
    const formula = item?.system?.damage?.base?.formula;
    if (!formula || /by weapon/i.test(formula)) continue;
    item.system.bonus = { ...(item.system.bonus ?? {}), damage: -mod };
  }
}

/**
 * Weapon items from a form's attack routine and one damage cell, via the
 * shared `attackModel`. Form tables separate attack names with "/" where stat
 * lines use ","; only the parenthetical is normalized. `types` is the form's
 * damage-type list in segment order. The first "by weapon ±N" modifier is the
 * creature's, as in `bindMonster`, and each attack that states a die takes it
 * back (`takeBackWeaponModifier`). Returns `{items, mod}`, `mod` null where no
 * segment prints one.
 */
export function weaponsFromRoutine(routine, damageText, types) {
  if (!routine || !damageText) return { items: [], mod: null };
  const normalized = String(routine).replace(/\(([^)]*)\)/g, (_, inner) => `(${inner.replace(/\s*\/\s*/g, ", ")})`);
  const { modes } = attackModel(normalized, String(damageText));
  const items = [];
  let mod = null;
  let gi = 0;
  for (const [mi, mode] of modes.entries()) {
    const seen = {};
    for (const [j, seg] of (mode.dmgSegs ?? []).entries()) {
      const ne = mode.names?.[j] ?? mode.names?.[mode.names.length - 1] ?? null;
      const base = capitalize(ne?.name ?? "Attack");
      seen[base] = (seen[base] ?? 0) + 1;
      const lift = splitWeaponModifier(seg);
      if (lift && mod == null) mod = lift.mod;
      const formula = lift && lift.mod === mod ? lift.formula : diceOf(seg) || seg;
      items.push(
        weaponPayload(seen[base] > 1 ? `${base} ${seen[base]}` : base, formula, {
          naturalWeapon: ne?.nw ?? null,
          damageType: types?.[gi]?.key ?? null,
          attackMode: mi,
        })
      );
      gi++;
    }
  }
  takeBackWeaponModifier(items, mod);
  return { items, mod };
}

/**
 * Generic color-word to hex vocabulary for token tints. The words come from the
 * seat's own extracted hideColor text; the first recognized one wins.
 */
const COLOR_HEX = {
  black: "#3a3a3a", charcoal: "#464646", grey: "#8c8c8c", gray: "#8c8c8c", slate: "#708090",
  white: "#f2f2f2", ivory: "#f5f0dc", pearl: "#eae0c8", snow: "#f7f7f7", cloud: "#e8e8ee",
  red: "#b22222", flaming: "#c43419", crimson: "#a51c1c", orange: "#d2691e", burnt: "#b35a1f",
  copper: "#b87333", sandy: "#c9a86a", brown: "#8b5a2b", taupe: "#7a6a58", liver: "#674c47",
  purple: "#6a4a7a", green: "#3f7a3f", moss: "#5d7d46", olive: "#6b6b3a", forest: "#2e5d34",
  blue: "#3a5f9e", sky: "#6fa8dc", cerulean: "#2a7fbf", teal: "#2f7f7a", sea: "#3f8f80",
  bronze: "#cd7f32", silver: "#c0c0c0", electrum: "#d8d4b8", gold: "#d4af37", yellow: "#d4b23a",
};
const tintFromColorText = (text) => {
  for (const word of String(text ?? "").toLowerCase().split(/[^a-z]+/)) {
    if (COLOR_HEX[word]) return COLOR_HEX[word];
  }
  return "";
};

/** Cell keys shown as note lines on an option (materialized world data). */
const OPTION_NOTE_KEYS = [
  "size", "habitat", "hideColor", "breathWeapon", "chanceSpeech", "casterLevel", "spells",
  "rebukedAs", "abilitiesGained", "speedFly", "speedSwim", "speedClimb", "speedBurrow",
  "bme", "ccf", "lairChance", "caughtAsleep", "normalLoad", "immunity", "vision",
  "otherSenses", "xpSpeechless", "xpSpeaking", "attackRoutine",
];

const fmtCell = (v) =>
  Array.isArray(v) ? v.map((x) => x?.key ?? x?.text ?? String(x)).join(", ") : String(v);

/** Build one axis option (engine-ready patches) from a merged grid row. */
export function templateOption(ax, row, cells, { id, cite, sectionText, spellSource = "", ladder = null }) {
  const hitDice = cells.hitDice ?? (ax.keyIsHd && /^\d+$/.test(row.key) ? row.key : undefined);
  const { system } = bindStatsScalars({
    armorClass: cells.armorClass,
    hitDice,
    morale: typeof cells.morale === "number" ? cells.morale : undefined,
    treasureType: cells.treasureType ? String(cells.treasureType).toUpperCase() : undefined,
    dungeonEnc: cells.dungeonEnc,
    wildernessEnc: cells.wildernessEnc,
    speedLand: cells.speedLand,
    xp: intFrom(cells.xpSpeechless) ?? intFrom(cells.xpSpeaking) ?? intFrom(cells.xp) ?? undefined,
  });
  const { saves } = blockSaves({ save: cells.save, hitDice });
  if (saves) system.saves = saves;

  // Attack throw: printed on the row outranks the Judge's imported ladder row
  // for its rating; with neither, the generated actor keeps defaults and its
  // sheet says the ladder is not imported.
  const printedThrow = /(-?\d+)\s*\+/.exec(String(cells.attacks ?? ""))?.[1];
  const ladderThrow = printedThrow == null ? monsterThrowForHd(hitDice, ladder?.rows) : null;
  let derived = null;
  if (printedThrow != null) system.attack = { throw: parseInt(printedThrow, 10) };
  else if (ladderThrow != null) {
    system.attack = { throw: ladderThrow };
    derived = { throw: { value: ladderThrow, base: null, baseHd: "", hd: ratingText(hitDice), rows: null, cite: ladder?.cite ?? "" } };
  } else if (hitDice != null) derived = { throw: { missing: true } };

  if (cells.attacks) system.attacks = [cells.attacks, cells.damage].filter(Boolean).join(" — ");

  // A single-axis damage die with no routine gets one generic natural attack;
  // forms with routines get their weapons in `cells`.
  const items = [];
  if (cells.damage && !cells.attackRoutine && !cells.attacks) {
    const lift = splitWeaponModifier(cells.damage);
    if (lift?.mod) system.damage = damageTotal(lift.mod);
    items.push(weaponPayload("Strike", lift?.formula ?? (diceOf(cells.damage) || String(cells.damage)), { naturalWeapon: "strike" }));
  }

  // A row's slot column is the slot block the creature casts from; the prose's
  // class word is kept beside the printed level so the generator can draw a repertoire.
  const slots = slotsFromCells(cells.spells);
  if (slots) Object.assign(system, coreSlotsPatch(slots));
  const casterLevel = intFrom(cells.casterLevel);
  const extras = {
    ...(spellSource && (slots || casterLevel != null) ? { spellcasting: { class: capitalize(spellSource), level: casterLevel ?? null } } : {}),
    ...(derived ? { derived } : {}),
  };
  const flags = Object.keys(extras).length ? { [MODULE_ID]: { extras } } : {};

  const label = capitalize(String(row.label ?? row.key));
  const secKey = sectionText.has(row.key) ? row.key : sectionText.has(`${row.key}s`) ? `${row.key}s` : null;
  const notes = OPTION_NOTE_KEYS.filter((k) => cells[k] != null && cells[k] !== "").map(
    (k) => `${k}: ${fmtCell(cells[k])}`
  );
  const html =
    `<p><strong>${label}.</strong>` +
    `${secKey ? ` ${escapeText(sectionText.get(secKey))}` : ""}` +
    `${notes.length ? ` <em>${notes.join("; ")}</em>` : ""}</p>`;

  // An age row's size scales the token; a type row's hide color tints it.
  const sizeWord = (/^\s*([A-Za-z-]+)/.exec(String(cells.size ?? ""))?.[1] ?? "").toLowerCase().split("-")[0];
  const token = tokenSize(sizeWord) ?? {};

  return {
    key: row.key,
    label,
    nameLabel: nameLabelOf(row.label ?? row.key),
    rollMin: null,
    rollMax: null,
    menuBudget: ax.budgetCol ? intFrom(cells[ax.budgetCol]) : null,
    art: "",
    tint: tintFromColorText(cells.hideColor),
    merge: system,
    items,
    html,
    token,
    flags,
  };
}

/**
 * A member's whole XP cell, read again as text beside the first figure the
 * stat block keeps: a cell printing one figure per role is what the Role axis's
 * cells take their XP from (`proseLeaderRoles`). The entry's own instruction at
 * the `raw` pattern; "" where the entry has none or the page did not answer.
 */
async function wholeXpCell(doc, cb, id, entry) {
  const instr = entry?.fields?.["stats.xp"];
  if (!instr) return "";
  const once = { ...cb, entries: { [id]: { ...entry, fields: { "stats._raw.xp": { ...instr, pattern: "raw" } } } } };
  const node = await executeEntry(doc, once, data.registers, id).catch(() => null);
  return String(node?.fields?.stats?.["_raw.xp"] ?? "");
}

/**
 * A bound creature as a template's variant option: a complete preset with the
 * system, minted items, extras and token size a direct import writes, named as
 * a direct import is, and stamped with the cookbook id it was read from.
 * `recipe` is the encounter recipe as read, kept whole in the stamp
 * (`recipeReadStamp`) beside the parts a hand may change in `extras`.
 */
function creatureOption({ key, label, name, art = "", system, items, flags, extras, recipe, prototypeToken, id, cite }) {
  return {
    key,
    label,
    nameLabel: name,
    art,
    merge: system,
    items: items.map((i) => ({
      ...i,
      flags: { ...(i.flags ?? {}), [MODULE_ID]: { ...(i.flags?.[MODULE_ID] ?? {}), minted: true } },
    })),
    html: "",
    flags: {
      ...(flags ?? {}),
      [MODULE_ID]: {
        ...((flags ?? {})[MODULE_ID] ?? {}),
        cookbook: { id, cite, ...recipeReadStamp(recipe) },
        ...(extras ? { extras } : {}),
      },
    },
    token: prototypeToken ?? {},
  };
}

/** Is this entry a member of a family some loaded cookbook declares? Its leaders are that family template's. */
const familyMember = (id) =>
  [...data.books.values()].some((cb) => Object.values(cb.families ?? {}).some((fam) => (fam.members ?? []).some((m) => m.id === id)));

/**
 * Leaders for an entry outside a family: a template beside the creature, its
 * variant axis the creature alone and its Role axis the leaders, casters and
 * dependants its own prose prints, plus the leader procedure's where the
 * Judge's copy is imported and the creature is of a type it builds for
 * (`entryLeaderTemplate`). Nothing is minted for an entry whose page names no
 * leader, or one a family template already holds. A template held under the
 * same id is written over in place. Never throws: a failed build costs the
 * template, not the creature.
 *
 * A template already held is written through `repairWrite`: its variant option's
 * recipe parts merge by origin (`actorPolicy`) where the axes are otherwise
 * written whole.
 *
 * @param {{id: string, found: object, node: object, bound: object, extras: object, recipe?: object[], folder: string|null, bindDoc: object, img?: string, repair?: object|null}} args
 *   `bound` is `bindMonster`'s output for the entry, `bindDoc` the open book it was read from,
 *   `recipe` the parts the read yielded (`monsterProseChannels`), `repair` the tally a
 *   held template is written under (`repairWrite`; none writes unforced)
 */
export async function mintLeaderTemplate({ id, found, node, bound, extras, recipe, folder, bindDoc, img = "", repair = null }) {
  try {
    if (familyMember(id)) return null;
    const text = (node.fields.description ?? []).map((p) => p.text).join(" ");
    const types = node.fields?.stats?.type?.keys ?? (node.fields?.stats?.type?.key ? [node.fields.stats.type.key] : []);
    const proc = procedureBuildsFor(types) ? importedLeaderProcedure() : null;
    // A creature naming no leader costs no second read of the XP cell.
    if (!proc && !Object.keys(readRoleSentences(text)).length) return null;
    const name = printedNameOf(node, found.entry.name);
    const option = creatureOption({
      key: slugLabel(found.entry.name),
      label: name,
      name,
      art: img,
      system: foundry.utils.deepClone(bound.system),
      items: bound.items,
      flags: bound.flags,
      extras,
      recipe,
      prototypeToken: bound.prototypeToken,
      id,
      cite: found.entry.cite,
    });
    const ladder = importedThrowLadder();
    const built = entryLeaderTemplate({
      option,
      text,
      xp: await wholeXpCell(bindDoc, found.cb, found.id, found.entry),
      proc,
      deriveLeader,
      procedure: !!proc,
      ladder: ladder.rows,
      ladderCite: ladder.cite,
    });
    if (!built) return null;
    // Kits its kind fields where the Judge's tables hold them; a kit alone mints no template.
    await mintKitBundles(kitPresets({ options: [option], axes: built.axes, cells: built.cells, kits: importedKits(), scope: id, replacedBy: deferTarget }), { rewrite: !!repair });
    mintOrganisation({ options: [option], axes: built.axes, cells: built.cells, out: built.out });
    const templateId = leaderTemplateId(id);
    const label = game.i18n.format(`${LANG_PREFIX}.leaderTemplate.name`, { name });
    const system = { output: { actorType: "monster", nameFormat: built.out.nameFormat }, axes: built.axes, cells: built.cells };
    const held = (await importedActorsOfType(TEMPLATE_TYPE)).find((a) => a.getFlag(MODULE_ID, "cookbook")?.id === templateId);
    if (held) {
      // The build's axes are written whole, each option's recipe merged by origin first.
      const build = { type: TEMPLATE_TYPE, name: label, system, flags: { [MODULE_ID]: { cookbook: { id: templateId, cite: found.entry.cite, leadersOf: id } } } };
      const plan = await repairWrite(held, build, { ...actorPolicy(build), name: true }, repair);
      if (plan?.refused) throw new Error(`the held template refused the write (${plan.refused})`);
      if (!plan?.deferred) await stampPlay(held);
      return held;
    }
    const made = await createDoc(Actor, {
      name: label,
      type: TEMPLATE_TYPE,
      folder,
      ...(img ? { img } : {}),
      system,
      flags: { [MODULE_ID]: { cookbook: { id: templateId, cite: found.entry.cite, leadersOf: id } } },
    });
    await stampPlay(made);
    return made;
  } catch (err) {
    console.warn(`${MODULE_ID} | ${id}: leader template not built.`, err);
    return null;
  }
}

/**
 * One-off family enrichments, layered after the general prose-leader pass.
 * Each runs inside the same try/catch: a failing enrichment costs its extras,
 * never the family.
 */
const FAMILY_ONE_OFFS = {};

/**
 * Carry the variants another book merged into a held family template onto a
 * fresh build of it: each variant option the build lacks (by cookbook id and
 * by key), its cells, and the role options those cells name. A held option
 * whose cookbook id is in `lore` is this family's own description, which the
 * build reads as prose, and is never carried. Mutates `axes` and `cells`.
 */
function carryMergedVariants(held, axes, cells, lore = new Set()) {
  const heldAxes = sysObject(held).axes ?? [];
  const heldCells = sysObject(held).cells ?? [];
  const vIn = axes.find((a) => a.key === "variant");
  const vHeld = heldAxes.find((a) => a.key === "variant");
  if (!vIn || !vHeld) return;
  const idOf = (o) => o.flags?.[MODULE_ID]?.cookbook?.id ?? null;
  const ids = new Set(vIn.options.map(idOf).filter(Boolean));
  const keys = new Set(vIn.options.map((o) => o.key));
  const kept = vHeld.options.filter((o) => !ids.has(idOf(o)) && !keys.has(o.key) && !lore.has(idOf(o)));
  if (!kept.length) return;
  vIn.options.push(...kept);
  const keptKeys = new Set(kept.map((o) => o.key));
  const keptCells = heldCells.filter((c) => keptKeys.has(String(c.key).split("|")[0]));
  cells.push(...keptCells);
  const roleHeld = heldAxes.find((a) => a.key === "role");
  if (roleHeld) {
    let roleIn = axes.find((a) => a.key === "role");
    if (!roleIn) axes.push((roleIn = { ...structuredClone(roleHeld), options: [] }));
    const have = new Set(roleIn.options.map((o) => o.key));
    const named = new Set(keptCells.map((c) => String(c.key).split("|")[1]));
    roleIn.options.push(...roleHeld.options.filter((o) => !have.has(o.key) && (named.has(o.key) || o.key === roleHeld.default)));
  }
  // A kept variant's cells keep the axes they are keyed by, and the axes return to their canonical order.
  const named = new Set(keptCells.flatMap((c) => c.by ?? []));
  if (named.has("kit")) unionKitAxis(axes, heldAxes);
  unionOrganisationAxes(axes, heldAxes, { keys: [SOURCE_AXIS, ...ORGANISATION_AXES].filter((k) => named.has(k)) });
  orderAxes(axes);
}

/** The labels the organisation axes are minted with, from the importer's lang; the leader table's option names its page. */
function organisationLabels(org) {
  const loc = (k) => game.i18n.localize(`${LANG_PREFIX}.organisation.${k}`);
  const cite = org?.leaders?.cite;
  return {
    troopAxis: loc("troopAxis"),
    noTroop: loc("noTroop"),
    traitAxis: loc("traitAxis"),
    noTrait: loc("noTrait"),
    gearAxis: loc("gearAxis"),
    sourceAxis: loc("sourceAxis"),
    sourcePrinted: loc("sourcePrinted"),
    sourceTable: cite ? game.i18n.format(`${LANG_PREFIX}.organisation.sourceTable`, { cite }) : loc("sourceTableUncited"),
  };
}

/** The organisation axes onto a built template; a failure costs them and nothing else. */
function mintOrganisation(args) {
  try {
    const org = importedOrganisation();
    organisationAxes({ ...args, org, labels: organisationLabels(org) });
  } catch (err) {
    console.warn(`${MODULE_ID} | organisation axes not built.`, err);
  }
}

/**
 * Uploads the picture a cookbook entry's art instruction names and returns its
 * path, or "" when the book session cannot upload, the extraction fails or it
 * takes longer than 30 s: one undecodable image costs its owner (`what` names
 * it in the warning) a picture, never the import. `field` names the art
 * instruction read, `art` or the family's `plate`; a file is reused by its id,
 * so a second picture of one entry is uploaded under an id of its own. A read that
 * failed for want of the PDF (`isPixelMiss`) is counted against `bookId` as owed.
 */
async function uploadEntryArt(bindDoc, id, entry, node, what, bookId, field = "art") {
  if (!ctx.uploadPageArt) return "";
  const artInstr = entry.fields?.[field] ?? {};
  const up = await Promise.race([
    ctx
      .uploadPageArt(bindDoc, {
        id,
        page: artInstr.page ?? entry.pages[0],
        name: artInstr.name ?? node.fields[field]?.name ?? null,
        box: artInstr.box ?? null,
      })
      .catch((err) => {
        if (isPixelMiss(err)) owePictures(bookId);
        return null;
      }),
    new Promise((r) => setTimeout(() => r(null), 30000)),
  ]);
  if (!up) console.warn(`${MODULE_ID} | ${entry.name}: ${what} art skipped (timeout or extraction failure).`);
  return up?.path ?? "";
}

/**
 * Whether a document holds its type's default artwork, so a picture may still be put
 * on it: what a repair in place fills, and the only thing it writes of a picture.
 */
export function hasDefaultArtwork(actor) {
  const standard = actor?.constructor?.getDefaultArtwork?.(actor.toObject())?.img;
  return !!standard && actor.img === standard;
}

/**
 * Whether an importer may write art onto `actor`, the document an entry `id` made or
 * wrote over: a fresh import always, a repair in place only while the actor holds default
 * artwork (a held picture stands).
 */
export const artWanted = (actor, id) => !isRewriting(id) || hasDefaultArtwork(actor);

/**
 * The art a held template's option carries, by cookbook id and else by key, or "": what
 * a repair in place keeps where this seat could not read the option's picture.
 * `axisKey` names the axis the option is on.
 */
function heldOptionArt(held, axisKey, option) {
  const idOf = (o) => o.flags?.[MODULE_ID]?.cookbook?.id ?? null;
  const options = (sysObject(held).axes ?? []).find((a) => a.key === axisKey)?.options ?? [];
  const same = options.find((o) => idOf(o) && idOf(o) === idOf(option)) ?? options.find((o) => o.key === option.key);
  return same?.art ?? "";
}

/**
 * kind.monsterFamily -> one `acks-extras.template` generator whose variant axis
 * options are the family's member creatures, each a complete preset: the same
 * `bindMonster` output a direct import produces (system, weapons, abilities,
 * extras, token size, per-variant art), packed as engine-ready patches. A
 * member can still be imported directly from the dialog. Families with
 * description-variant prose get one-off role axes (`FAMILY_ONE_OFFS`).
 */
export async function importFamily(bookId, famId, folderId) {
  const found = cookbookEntry(famId);
  const fam = found?.entry?.family;
  if (!fam) return null;
  const session = ctx.sessionDocs.get(bookId);
  const cb = found.cb;

  const options = [];
  const loreIds = new Set();
  const memberText = new Map();
  const memberXp = new Map();
  let lore = "";
  // The template's picture is the family's own, read by its overview member,
  // or none: a variant's portrait is one option's. `pictureUnread` marks a
  // read that failed, which leaves a held picture as it is.
  let familyImg = "";
  let pictureUnread = false;
  // The variants whose book prints a picture that did not arrive: a repair in place keeps the held option's.
  const unpictured = new Set();
  // The plate the organisation chart draws, read by the overview as well; "" when none arrived.
  let familyPlate = "";
  for (const member of fam.members) {
    try {
    let entry = cb.entries[member.id];
    if (!entry) continue;
    // An overview that reads another member's stat block is the family's
    // description, not a variant: its prose becomes the template's own.
    if (overviewIsLore(member, fam.members, fam.name, (id) => cb.entries[id])) {
      loreIds.add(member.id);
      const node = await executeEntry(session.doc, cb, data.registers, member.id);
      if (node.ok) {
        lore = entryText(node, member.id, entry.cite);
        if (node.fields.art && !familyImg) {
          familyImg = await uploadEntryArt(session.doc, member.id, entry, node, "family", bookId);
          pictureUnread = !familyImg;
        }
        // The family's plate, an assist on this row: its own file beside the
        // strip's, and no read leaves the flag out so a held plate stays.
        if (node.fields.plate && !familyPlate) {
          familyPlate = await uploadEntryArt(session.doc, `${member.id}.plate`, entry, node, "family plate", bookId, "plate");
        }
      } else {
        if (entry.fields?.art) pictureUnread = true;
        if (node.reason === "needs-pdf") oweEntry(bookId);
      }
      continue;
    }
    // A member reprinted in another open book binds the newer printing (the
    // per-entry defer rule): the option keeps this family's variant label but
    // takes its stats, text and cookbook id from the revising book.
    let bindId = member.id;
    let bindCb = cb;
    let bindDoc = session.doc;
    const rev = deferTarget(member.id);
    if (rev) {
      const revFound = cookbookEntry(rev);
      const revDoc = ctx.sessionDocs.get(rev.split(".")[0])?.doc;
      if (revFound && revDoc) {
        bindId = rev;
        entry = revFound.entry;
        bindCb = revFound.cb;
        bindDoc = revDoc;
      }
    }
    const node = await executeEntry(bindDoc, bindCb, data.registers, bindId);
    if (!node.ok) {
      if (node.reason === "needs-pdf") oweEntry(bindId === member.id ? bookId : bindId.split(".")[0]);
      else ui.notifications.warn(`${MODULE_ID} | ${entry.name}: page did not match the cookbook — variant skipped.`);
      continue;
    }
    // Per-member kind dispatch: stat-block monsters bind rich; legacy blocks bind
    // through their own translator and carry biography only, as in the direct importers.
    const legacy = entry.kind === "kind.monsterLegacy";
    await warmCasterReads();
    const { system, items, flags, prototypeToken } = legacy ? bindLegacyMonster(node) : bindMonster(node);
    memberText.set(slugLabel(member.variant), (node.fields.description ?? []).map((p) => p.text).join(" "));
    if (!legacy) memberXp.set(slugLabel(member.variant), await wholeXpCell(bindDoc, bindCb, bindId, entry));
    let extras;
    let recipe;
    if (legacy) {
      system.details = { ...(system.details ?? {}), biography: entryText(node, bindId, entry.cite) };
    } else {
      const channels = monsterProseChannels(node, bindId, entry.cite, { variant: slugLabel(member.variant) });
      extras = channels.extras;
      recipe = channels.recipe;
      // Both prose channels ship on the option; the sheet active at generate time uses its own.
      system.details = { ...(system.details ?? {}), biography: channels.biography };
    }

    const art = node.fields.art ? await uploadEntryArt(bindDoc, bindId, entry, node, "variant", bindId === member.id ? bookId : bindId.split(".")[0]) : "";
    if (node.fields.art && !art) unpictured.add(slugLabel(member.variant));

    options.push(
      creatureOption({ key: slugLabel(member.variant), label: member.variant, name: entry.name, art, system, items, flags, extras, recipe, prototypeToken, id: bindId, cite: entry.cite }),
    );
    } catch (err) {
      // One unreadable member costs one variant, never the family.
      console.warn(`${MODULE_ID} | ${famId}: member ${member.id} failed — variant skipped.`, err);
    }
  }
  if (!options.length) {
    ui.notifications.warn(`${MODULE_ID} | ${fam.name}: no family member could be read — skipped.`);
    return null;
  }

  const axes = [{ key: "variant", label: "Variant", roll: "", derive: { from: "", max: null }, options }];
  const cells = [];
  const out = { nameFormat: fam.nameFormat ?? "{variant}" };
  // General prose-leader pass first, then any one-off; a failure costs only its enrichment.
  try {
    const ladder = importedThrowLadder();
    proseLeaderRoles({ options, memberText, memberXp, axes, cells, out, ladder: ladder.rows, ladderCite: ladder.cite });
    // The leader procedure, where the Judge's copy is imported: a second source
    // beside the printed leaders, and the only one where none is printed.
    derivedLeaderRoles({
      options, axes, cells, out, memberXp,
      proc: importedLeaderProcedure(), deriveLeader,
      ladder: ladder.rows, ladderCite: ladder.cite,
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | ${famId}: prose-role pass failed — importing without roles.`, err);
  }
  // Kits run after the roles so a leader's kit cells know which ranks the variant has.
  try {
    await mintKitBundles(kitPresets({ options, axes, cells, kits: importedKits(), scope: famId, replacedBy: deferTarget }), { rewrite: isRewriting(famId) });
  } catch (err) {
    console.warn(`${MODULE_ID} | ${famId}: kit pass failed — importing without kits.`, err);
  }
  // The organisation axes follow the kit: the troop is chosen before it and the trait and gear after.
  mintOrganisation({ options, axes, cells, out });
  try {
    FAMILY_ONE_OFFS[famId]?.({ fam, options, memberText, axes, cells, out });
  } catch (err) {
    console.warn(`${MODULE_ID} | ${famId}: one-off enrichment failed — importing without its extras.`, err);
  }

  // Cross-book merge: a family already imported gains this book's new variants
  // instead of a twin, matched by a shared member id or a shared family suffix.
  const optionIdOf = (o) => o.flags?.[MODULE_ID]?.cookbook?.id ?? null;
  const famSuffix = famId.split(".")[1] ?? famId;
  const incomingIds = new Set(options.map(optionIdOf).filter(Boolean));
  // ACKS II names win: a legacy family name the conversion guide renames matches its ACKS II family.
  const canonicalName = (n) => {
    const conv = convertName(data.registers, String(n ?? ""));
    return (conv?.status === "renamed" && conv.to ? conv.to : String(n ?? "")).toLowerCase();
  };
  const existing = (await importedActorsOfType(TEMPLATE_TYPE)).find((a) => {
    // One entry's leader template is that entry's, never a family's to adopt.
    if (a.getFlag(MODULE_ID, "cookbook")?.leadersOf) return false;
    const aFam = a.getFlag(MODULE_ID, "cookbook")?.id ?? "";
    if (aFam === famId || (aFam.split(".")[1] ?? aFam) === famSuffix) return true;
    if (aFam && canonicalName(a.name) === canonicalName(fam.name)) return true;
    return (a.system.axes ?? []).some(
      (ax) => ax.key === "variant" && (ax.options ?? []).some((o) => incomingIds.has(optionIdOf(o)))
    );
  });
  if (existing && !isRewriting(famId)) {
    const exAxes = sysObject(existing).axes;
    const vAxis = exAxes.find((a) => a.key === "variant");
    if (vAxis) {
      const haveIds = new Set(vAxis.options.map(optionIdOf).filter(Boolean));
      const haveKeys = new Set(vAxis.options.map((o) => o.key));
      const added = options.filter((o) => !haveIds.has(optionIdOf(o)) && !haveKeys.has(o.key));
      const addedKeys = new Set(added.map((o) => o.key));
      // Their role cells ride along; the incoming role axis unions by key.
      const addedCells = cells.filter((c) => addedKeys.has(String(c.key).split("|")[0]));
      const inRole = axes.find((a) => a.key === "role");
      const exRole = exAxes.find((a) => a.key === "role");
      if (inRole && exRole) {
        const roleKeys = new Set(exRole.options.map((o) => o.key));
        exRole.options.push(...inRole.options.filter((o) => !roleKeys.has(o.key)));
        exRole.default ||= inRole.default ?? "";
      } else if (inRole && added.length) {
        exAxes.push(inRole);
      }
      // The leader-source axis is chosen before the role, wherever it lands.
      const inSource = axes.find((a) => a.key === SOURCE_AXIS);
      if (inSource && added.length && !exAxes.some((a) => a.key === SOURCE_AXIS)) {
        const at = exAxes.findIndex((a) => a.key === "role");
        exAxes.splice(at < 0 ? exAxes.length : at, 0, inSource);
      }
      // The kit and organisation axes follow the role their cells are keyed by, in the canonical order.
      if (addedCells.some((c) => (c.by ?? []).includes("kit"))) unionKitAxis(exAxes, axes);
      unionOrganisationAxes(exAxes, axes, { keys: [SOURCE_AXIS, ...ORGANISATION_AXES].filter((k) => axes.some((a) => a.key === k)), widen: true });
      // The core printing owns the name: an adventure-created template a core family merges into takes its name and id.
      const CORE_BOOKS = new Set(["mm", "rr", "jj"]);
      const exFam = existing.getFlag(MODULE_ID, "cookbook")?.id ?? "";
      const rename =
        CORE_BOOKS.has(bookId) && !CORE_BOOKS.has(exFam.split(".")[0] ?? "")
          ? { name: fam.name, [`flags.${MODULE_ID}.cookbook`]: { id: famId, cite: fam.cite } }
          : {};
      if (added.length || Object.keys(rename).length) {
        vAxis.options.push(...added);
        const exCells = sysObject(existing).cells ?? [];
        await existing.update({
          "system.axes": exAxes,
          "system.cells": [...exCells, ...addedCells],
          ...rename,
        });
      }
      if (added.length) {
        ui.notifications.info(
          `${MODULE_ID} | ${fam.name}: ${added.length} variant(s) from ${BOOKS[bookId]?.label ?? bookId} added to the existing template.`
        );
      } else {
        ui.notifications.info(`${MODULE_ID} | ${fam.name}: the existing template already covers this book's variants.`);
      }
      return existing;
    }
  }
  // A repair in place writes this build over the held template whole (`createDoc`
  // under `withRewrite`); variants another book merged into it are carried over.
  if (existing && isRewriting(famId)) {
    for (const option of options) {
      if (unpictured.has(option.key) && !option.art) option.art = heldOptionArt(existing, "variant", option);
    }
    carryMergedVariants(existing, axes, cells, loreIds);
    keepHeldRoleDefault(axes, sysObject(existing).axes);
    if (axes.some((a) => a.key === "role")) out.nameFormat = "{variant} {role}";
  }

  const actor = await createDoc(Actor, {
    name: fam.name,
    type: TEMPLATE_TYPE,
    folder: folderId,
    ...(familyImg ? { img: familyImg } : {}),
    system: {
      output: { actorType: "monster", nameFormat: out.nameFormat },
      axes,
      cells,
      ...(lore ? { details: { biography: lore } } : {}),
    },
    flags: { [MODULE_ID]: { cookbook: { id: famId, cite: fam.cite }, ...(familyPlate ? { plate: familyPlate } : {}) } },
  });
  if (!actor) {
    ui.notifications.warn(`${MODULE_ID} | ${fam.name}: the system rejected the family template — skipped (see console).`);
    return null;
  }
  // A repair in place keeps a held picture, so the template's is written here:
  // the family's own, or the type's default where the family prints none. The
  // library's copy always takes it; a template held outside the library gives
  // way only where it holds a variant's portrait.
  if (existing && !pictureUnread) {
    const want = familyImg || actor.constructor.getDefaultArtwork(actor.toObject()).img;
    const file = (path) => String(path ?? "").split("/").pop();
    const portraits = new Set(options.map((o) => file(o.art)).filter(Boolean));
    if (actor.img !== want && (actor.pack || portraits.has(file(actor.img)))) await actor.update({ img: want });
  }
  await stampPlay(actor);
  return actor;
}

/**
 * A generation sub-roll enumerated by an ability's own prose, parsed from this
 * seat's extracted text. A play-time roll is not matched: the phrase must
 * close with a colon right after the die, "twice" or a short "for" qualifier.
 * Returns `{die, twice?, outcomes: [{min, max,
 * text}]}` or null; an enumeration stops at the first non-numbered segment.
 * Nested rolls inside an outcome stay text for the Judge.
 */
function subRollFromProse(text) {
  const m = /\broll (\d*d\d+(?:[+-]\d+)?)( twice)?(?: for [^:]{0,50})?:\s*/i.exec(text ?? "");
  if (!m) return null;
  const rest = text.slice(m.index + m[0].length);
  const outcomes = [];
  for (const seg of rest.split(";")) {
    const o = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?[,.]?\s+(.+?)\s*$/.exec(seg);
    if (!o) break;
    outcomes.push({ min: parseInt(o[1], 10), max: parseInt(o[2] ?? o[1], 10), text: o[3].replace(/\s+/g, " ") });
  }
  if (outcomes.length < 2) return null; // a real enumeration, not a stray match
  return { die: m[1].toLowerCase(), ...(m[2] ? { twice: true } : {}), outcomes };
}

/**
 * kind.monsterTemplate -> an `acks-extras.template` generator actor. All
 * book-parsing happens here, once, at import: grid rows map through the scalar
 * binder, form routines through `attackModel`, and the template actor stores
 * only engine-ready patches.
 */
export async function importTemplate(bookId, id, folderId) {
  const found = cookbookEntry(id);
  const session = ctx.sessionDocs.get(bookId);
  const node = await executeEntry(session.doc, found.cb, data.registers, id);
  if (!node.ok) {
    if (node.reason === "needs-pdf") return void oweEntry(bookId);
    ui.notifications.warn(`${MODULE_ID} | ${found.entry.name}: page did not match the cookbook (different printing?) — skipped.`);
    return null;
  }
  const spec = found.entry.template ?? {};
  const cite = found.entry.cite;
  const gridRows = (name) => node.fields.grids?.[name]?.rows ?? [];

  const paras = node.fields.description ?? [];
  // Section-joined prose: what an option row prints under its own heading and
  // what the sub-roll enumerations are read from. Built before the axes.
  const sectionText = new Map();
  for (const p of paras) {
    if (!p.section) continue;
    sectionText.set(p.section, `${sectionText.get(p.section) ?? ""} ${p.text}`.trim());
  }

  // What the family casts as is said once in the prose and holds for every row with a slot column.
  const spellSource = castSourceOf(paras.map((p) => p.text).join(" "));
  // A row with no printed throw takes its rating's row of the Judge's ladder.
  const ladder = importedThrowLadder();

  const axes = [];
  for (const ax of spec.axes ?? []) {
    const [firstGrid, ...restGrids] = ax.grids ?? [];
    const rows = gridRows(firstGrid);
    const restByKey = restGrids.map((g) => new Map(gridRows(g).map((r) => [r.key, r.cells])));
    const options = rows.map((row) => {
      const cells = { ...row.cells };
      for (const m of restByKey) Object.assign(cells, m.get(row.key) ?? {});
      return templateOption(ax, row, cells, { id, cite, sectionText, spellSource, ladder });
    });
    if (!options.length) console.warn(`${MODULE_ID} | ${id}: axis "${ax.key}" materialized no options.`);
    // Authored per-option art, associated by XObject name; uploaded once, timeout-bounded. A
    // picture that did not arrive leaves the held option's as it is under a repair in place.
    for (const [optKey, spec2] of Object.entries(ax.art ?? {})) {
      const option = options.find((o) => o.key === optKey);
      if (!option || !ctx.uploadPageArt) continue;
      const up = await Promise.race([
        ctx
          .uploadPageArt(session.doc, { id: `${id}-${optKey}`, page: spec2.page, name: spec2.name ?? null, box: spec2.box ?? null })
          .catch((err) => {
            if (isPixelMiss(err)) owePictures(bookId);
            return null;
          }),
        new Promise((r) => setTimeout(() => r(null), 30000)),
      ]);
      if (up?.path) option.art = up.path;
      else if (rewriteScope?.held.has(id)) option.art = heldOptionArt(rewriteScope.held.get(id), ax.key, option) || option.art;
    }
    axes.push({
      key: ax.key,
      label: ax.label ?? ax.key,
      roll: ax.roll ?? "",
      derive: { from: ax.derive?.from ?? "", max: ax.derive?.max ?? null },
      options,
    });
  }

  // Each two-axis damage cell becomes typed weapon items via the form axis's routine and damage types.
  const cells = [];
  for (const c of spec.cells ?? []) {
    const [aKey, bKey] = c.by ?? [];
    const bSpec = (spec.axes ?? []).find((x) => x.key === bKey);
    const formInfo = new Map();
    for (const g of bSpec?.grids ?? []) {
      for (const r of gridRows(g)) {
        const prev = formInfo.get(r.key) ?? {};
        formInfo.set(r.key, {
          routine: r.cells.attackRoutine ?? prev.routine,
          types: r.cells.damageType ?? prev.types,
        });
      }
    }
    for (const row of gridRows(c.grid)) {
      for (const [formKey, dmg] of Object.entries(row.cells)) {
        const info = formInfo.get(formKey) ?? {};
        const weapons = weaponsFromRoutine(info.routine, dmg, info.types);
        cells.push({
          by: [aKey, bKey],
          key: `${row.key}|${formKey}`,
          merge: {
            attacks: [info.routine, String(dmg)].filter(Boolean).join(" — "),
            ...(weapons.mod ? { damage: damageTotal(weapons.mod) } : {}),
          },
          items: weapons.items,
        });
      }
    }
  }

  const menu = {
    die: spec.menu?.die ?? "",
    budgetAxis: spec.menu?.budgetAxis ?? "",
    rows: (spec.menu?.rows ?? []).map((r) => {
      const sub = r.section ? subRollFromProse(sectionText.get(r.section)) : null;
      return {
        min: r.min ?? null,
        max: r.max ?? null,
        label: r.label ?? "",
        cost: r.cost ?? null,
        html:
          r.section && sectionText.has(r.section)
            ? `<p><strong>${r.label}.</strong> ${escapeText(sectionText.get(r.section))}</p><p class="acks-extras-importer-cite">${escapeText(cite)}</p>`
            : `<p><strong>${r.label}</strong> (${escapeText(cite)})</p>`,
        ...(sub ? { sub } : {}),
      };
    }),
  };

  const actor = await createDoc(Actor, {
    name: found.entry.name,
    type: TEMPLATE_TYPE,
    folder: folderId,
    system: {
      output: { actorType: "monster", nameFormat: spec.nameFormat ?? "" },
      // The fixed foundation: rows printed as plain values bind through the same
      // scalar binder and extras mapping as any monster; "varies" rows fail their
      // patterns and contribute nothing.
      base: {
        merge: bindStatsScalars(node.fields.stats ?? {}).system,
        flags: { [MODULE_ID]: { extras: buildExtras(node) } },
      },
      axes,
      cells,
      menu,
      details: { biography: entryText(node, id, cite) },
    },
    flags: { [MODULE_ID]: { cookbook: { id, cite } } },
  });
  if (!actor) {
    ui.notifications.warn(`${MODULE_ID} | ${found.entry.name}: the system rejected the template — skipped (see console).`);
    return null;
  }
  if (node.fields.art && ctx.importArtForPage && artWanted(actor, id) && !(await pictureOwed(bookId, node, id))) {
    const artInstr = found.entry.fields?.art ?? {};
    await ctx.importArtForPage(actor, session.doc, {
      id,
      page: artInstr.page ?? found.entry.pages[0],
      name: artInstr.name ?? node.fields.art.name ?? null,
      box: artInstr.box ?? null,
    });
  }
  await stampPlay(actor);
  return actor;
}

/**
 * Re-read an already-imported monster from this seat's book: the extraction and
 * binding of `importOne`, but it updates rather than creates. Returns null
 * when the actor is not ours; otherwise `{ ok }` with a `reason`:
 * `book-closed`, `no-match`, `needs-pdf` (its text is read from a picture and no PDF is here),
 * or `no-stats` for an entry with no stat block.
 * See docs/importer/DECISIONS.md, "A refill retracts only what its entry
 * claimed to fill". By default only the stats are written and embedded items are left alone.
 * `whole` repairs the monster in place (`REPAIR.monster`): its minted
 * attacks are replaced and its prose is rewritten field by field, except a
 * field a Judge wrote in; `keptProse` names those. With `force` that field is
 * rewritten too; a `repair` tally carrying a `decision` writes it only where
 * the decision takes it and lists it in the tally's `edits` (`repairWrite`).
 */
export async function refillMonster(actor, { whole = false, force = false, repair = null } = {}) {
  const id = actor?.getFlag(MODULE_ID, "cookbook")?.id;
  if (!id) return null;
  const found = cookbookEntry(id);
  if (!found) return null;
  const bookId = bookOf(found);
  const session = ctx.sessionDocs.get(bookId);
  if (!session || !(await verifyDoc(session.doc))) return { ok: false, reason: "book-closed", book: bookId, name: found.entry.name };
  const node = await executeEntry(session.doc, found.cb, data.registers, found.id);
  if (!node.ok) {
    if (node.reason === "needs-pdf") oweEntry(bookId);
    return { ok: false, reason: node.reason === "needs-pdf" ? "needs-pdf" : "no-match", book: bookId, name: found.entry.name };
  }
  // An entry with no `stats.*` fields retracts nothing (see the DECISIONS entry above).
  if (!node.fields.stats || !Object.keys(node.fields.stats).length) {
    return { ok: false, reason: "no-stats", book: bookId, name: found.entry.name };
  }
  await warmCasterReads();
  const { system, items, flags, prototypeToken } = bindMonster(node);
  if (whole) {
    // The recipe merges by origin (`REPAIR.monster`): a part the page no longer yields goes, a part a hand changed stays.
    const { extras, recipe } = monsterProseChannels(node, id, found.entry.cite);
    const typed = primaryTypeOf(node);
    // One tally for the creature and its leader template.
    const tally = repair && "decision" in repair ? repair : { force };
    // The picture is the cached art file where one is on disk; with none found the actor's own stands.
    const art = await ctx.cachedArt?.(id).catch(() => null);
    const plan = await repairWrite(
      actor,
      {
        type: actor.type,
        name: printedNameOf(node, found.entry.name),
        ...(art ? { img: art } : {}),
        system,
        ...(prototypeToken ? { prototypeToken } : {}),
        items,
        flags: {
          [MODULE_ID]: {
            // The recipe as read is stored whole, an empty copy where the page yields none, so a copy an earlier read left does not stand.
            cookbook: { id, cite: found.entry.cite, ...(typed ? { type: typed } : {}), ...recipeReadStamp(recipe, { replace: true }) },
            // Written either way, so a stale "no morale" does not outlive a corrected read.
            moraleNA: !!flags?.[MODULE_ID]?.moraleNA,
            extras,
          },
        },
      },
      REPAIR.monster,
      tally,
    );
    if (plan.refused) return { ok: false, reason: plan.refused, book: bookId, name: found.entry.name };
    // A creature the repair holds back for the Judge's answer is written nowhere, its leaders included.
    if (plan.deferred) return { ok: true, deferred: true, book: bookId, name: found.entry.name, keptProse: [] };
    // A creature imported before its picture could be read still holds default artwork, and takes it
    // here where this seat can read the page; a picture that stands is never written over.
    const written = plan.recreated ?? actor;
    const artInstr = found.entry.fields?.art ?? null;
    if ((artInstr || node.fields.art) && ctx.importArtForPage && hasDefaultArtwork(written) && !(await pictureOwed(bookId, node, id))) {
      await ctx.importArtForPage(written, session.doc, {
        id,
        page: artInstr?.page ?? found.entry.pages[0],
        name: artInstr?.name ?? node.fields.art?.name ?? null,
        box: artInstr?.box ?? null,
      });
    }
    // Leaders are rebuilt from the same read, and minted where the world holds the creature without them.
    await mintLeaderTemplate({
      id, found, node, bound: { system, items, flags, prototypeToken }, extras, recipe,
      folder: actor.folder?.id ?? null, bindDoc: session.doc, img: actor.img ?? "", repair: tally,
    });
    await stampPlay(plan.recreated ?? actor);
    return { ok: true, book: bookId, name: found.entry.name, keptProse: plan.keptProse };
  }
  for (const path of REFILL_STAT_PATHS) {
    if (foundry.utils.getProperty(system, path) !== undefined) continue;
    const field = actor.system?.schema?.getField?.(path);
    if (field) foundry.utils.setProperty(system, path, field.getInitialValue());
  }
  await actor.update({ system, ...(prototypeToken ? { prototypeToken } : {}) });
  // The stats written here are the import's: a stamp already recorded moves with them.
  if (actor.getFlag(MODULE_ID, "playStamp")) await stampPlay(actor);
  return { ok: true, book: bookId, name: found.entry.name };
}

/**
 * Defer-to-newest: an adventure entry reprinted in a book this seat has open
 * (`meta.revisedBy`) imports from there instead; the ACKS II printing outranks
 * the adventure's ACKS I block.
 */
export function deferTarget(id) {
  const rev = cookbookEntry(id)?.entry?.meta?.revisedBy;
  if (!rev) return null;
  const revBook = rev.split(".")[0];
  return ctx.sessionDocs.has(revBook) && cookbookEntry(rev) ? rev : null;
}

/** Legacy (ACKS I label-column) stats, translated onto the bindMonster surface. */
export function bindLegacyMonster(node) {
  const s = node.fields.stats ?? {};
  const morale =
    typeof s.morale === "string" && /^[+-]?\d+$/.test(s.morale.trim()) ? parseInt(s.morale, 10) : s.morale;
  const bound = bindMonster({
    ...node,
    fields: { ...node.fields, attacks: null, stats: { ...s, morale, speedLand: s.movement } },
  });
  const atkText = [s.attacks, s.damage].filter(Boolean).join(" — ");
  if (atkText) bound.system.attacks = atkText;
  // One weapon item when the attack and dice damage parse; a "by weapon ±N"
  // damage is the creature's modifier (`damage.mod`, as in `bindMonster`).
  const m = /^\s*\d*\s*\(?\s*([A-Za-z][A-Za-z' -]*)\)?/.exec(String(s.attacks ?? ""));
  const lift = splitWeaponModifier(s.damage);
  if (lift?.mod) bound.system.damage = damageTotal(lift.mod);
  const dmg = lift?.formula ?? diceOf(s.damage);
  if (m && dmg) {
    bound.items = [
      ...(bound.items ?? []),
      {
        name: capitalize(m[1].trim()),
        type: "weapon",
        img: DEFAULT_IMG.ATTACK,
        system: {
          description: "", damage: weaponBaseDamage(dmg), bonus: { attack: 0, damage: 0 }, melee: true, missile: false, equipped: true,
          pattern: "transparent", counter: { value: 1, max: 1 }, cost: 0, weight: 0, weight6: 0,
        },
      },
    ];
  }
  return bound;
}

/**
 * A parsed quick-stat block (the `statline` pattern) onto a monster-type
 * actor. Ability scores and gear notes go to flags, since the monster schema
 * has no score fields, and the entry's own text is written into the biography.
 * The items it builds carry the `minted` stamp.
 */
export function bindNpc(node) {
  const sl = node.fields.statline ?? {};
  const system = {};
  if (Number.isInteger(sl.ac)) system.ac = { value: sl.ac };
  if (Number.isInteger(sl.hp)) {
    const hdCount = parseInt(String(sl.hd ?? sl.class?.level ?? 1), 10) || 1;
    system.hp = { value: sl.hp, max: sl.hp, hd: `${hdCount}d8` };
  }
  // The targets of the printed save, else of the printed class at its level, else of the Hit Dice on the fighter line, else of a normal human (the fighter at level 0).
  const printedSave = sl.save?.class
    ? { abbr: sl.save.class, level: sl.save.level }
    : sl.class?.name ? { className: sl.class.name, level: sl.class.level } : sl.hd != null ? { hd: sl.hd } : { className: "fighter", level: 0 };
  const savedAs = savesOf(printedSave);
  if (savedAs.saves) system.saves = saveValues(savedAs.saves);
  system.details = {
    ...(typeof sl.ml === "number" ? { morale: Math.max(-6, Math.min(4, sl.ml)) } : {}),
    ...(sl.xp != null ? { xp: sl.xp } : {}),
    ...(sl.al ? { alignment: ALIGN_WORD[sl.al] ?? sl.al } : {}),
  };
  const mv = /(\d+)/.exec(String(sl.mv ?? ""));
  if (mv) system.movement = { base: parseInt(mv[1], 10) };
  // A figure the read left unread (`sl.unread`, paths into the parse) is gone
  // from the line, and nothing is worked out from it in its place: no save
  // row from a class level, no hit dice from a level, no hit points from dice.
  const unread = sl.unread ?? [];
  const gone = (p) => unread.some((u) => u === p || u.startsWith(`${p}.`) || p.startsWith(`${u}.`));
  if (gone("save")) delete system.saves;
  if (gone("hd") && system.hp) delete system.hp.hd;
  // Hit dice with no hit points printed give the average of the dice, by `bindStatsScalars`' rule.
  if (!system.hp && sl.hd && !gone("hp") && !gone("hd")) {
    const fromHd = bindStatsScalars({ hitDice: sl.hd }).system.hp;
    if (fromHd) system.hp = fromHd;
  }
  // Read hit dice beside unread hit points still give the dice, and no hit points.
  if (!system.hp && sl.hd && gone("hp") && !gone("hd")) {
    const hd = bindStatsScalars({ hitDice: sl.hd }).system.hp?.hd;
    if (hd) system.hp = { hd };
  }
  if (sl.atk?.throw != null) system.attack = { throw: sl.atk.throw };
  if (sl.atk) system.attacks = [sl.atk.count, sl.atk.text ? `(${sl.atk.text})` : "", sl.dmg ? `— ${sl.dmg}` : ""].filter(Boolean).join(" ");
  // A "by weapon ±N" damage is the creature's modifier, as `bindMonster` takes it.
  const lift = splitWeaponModifier(sl.dmg);
  if (lift?.mod) system.damage = damageTotal(lift.mod);
  const items = [];
  // An unread attack throw binds no throw, and the attack's text, which prints it, goes with it.
  if (gone("atk")) {
    delete system.attack;
    delete system.attacks;
  }
  // A line read routine by routine mints one weapon a routine, typed by its own damage word.
  // A routine whose throw differs from the first's carries the difference as its attack
  // bonus, which core adds to the roll against the creature's one throw.
  if (sl.atks?.length) {
    for (const r of sl.atks) {
      const weapon = weaponPayload(capitalize(r.text || "Attack"), r.dmg ?? "", { naturalWeapon: stemNw(r.text), damageType: r.dmgType ?? null });
      if (!gone("atk") && Number.isInteger(sl.atk?.throw) && Number.isInteger(r.throw)) weapon.system.bonus.attack = sl.atk.throw - r.throw;
      items.push(weapon);
    }
    // A creature modifier lifted from the line's own damage clause is core's addition to each routine's die.
    takeBackWeaponModifier(items, lift?.mod);
  } else if (sl.atk?.text) {
    items.push({
      name: capitalize(sl.atk.text),
      type: "weapon",
      img: DEFAULT_IMG.ATTACK,
      system: {
        description: "", damage: weaponBaseDamage(lift?.formula ?? (diceOf(sl.dmg) || "")), bonus: { attack: 0, damage: 0 }, melee: true, missile: false, equipped: true,
        pattern: "transparent", counter: { value: 1, max: 1 }, cost: 0, weight: 0, weight6: 0,
      },
    });
  }
  // Targets the import holds nothing for (an abbreviation no class owns, a class not imported) are left unwritten and listed unread.
  const statline = system.saves || gone("save") ? sl : { ...sl, unread: [...unread, "save"] };
  // The items are the import's own, stamped so a repair replaces them and keeps any a Judge added.
  return { system, items: items.map(asMinted), statline };
}
