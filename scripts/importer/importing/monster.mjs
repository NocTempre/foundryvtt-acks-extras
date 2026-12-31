/**
 * Importing runtime: the full monster sheet and template binding, monster prose channels, legacy monsters and NPCs.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { noteBlank, noteLost } from "../blank-reads.mjs";
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { namesakeAbility } from "../../lib/namesake-ability.mjs";
import { damageTotal, saveValues, splitWeaponModifier } from "../../monsters/leader-cell.mjs";
import { importedThrowLadder } from "../../monsters/attack-ladder.mjs";
import { ratingText } from "../../monsters/hit-dice.mjs";
import { placedValue, saysNone, valueOf } from "../../lib/placed-values.mjs";
import { bookText, entryText, escapeText, linkedText, nodeParagraphs } from "../prose.mjs";
import { inHeldOrder, keepHeldOptions, saysNoRole } from "../held-variants.mjs";
import { REPAIR, REFILL_STAT_PATHS, actorPolicy, repairWrite, asMinted, stampPlay, writeAsImport } from "../refresh.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { BOOKS, registryBookOf } from "../books.mjs";
import { readAttacks, readFormAttacks, statedModes } from "../transforms/attack-records.mjs";
import { convertName, frequencyOf, frequencyTextOf, stemNw, isPixelMiss } from "../executor.mjs";
import { NOTE_COLUMNS, casterShareOf, castingLevel, dropVaries, optionExtras, treasureLetters } from "../template-options.mjs";
import { addSpeech } from "../template-speech.mjs";
import { addGives } from "../../monsters/template-abilities.mjs";
import { componentItem } from "../../monsters/component-item.mjs";
import { addParts } from "../template-parts.mjs";
import { FORM_AXIS, addWings } from "../template-wings.mjs";
import { slugLabel } from "../table-extract.mjs";
import { bindImpacts, bindStrikes } from "../../monsters/monster-strikes.mjs";
import { magicResistance, reactionFigures } from "../../monsters/monster-figures.mjs";
import { statedYoungRoles } from "../young-roles.mjs";
import { derivedLeaderRoles, entryLeaderTemplate, ladderAttack, leaderTemplateId, monsterThrowForHd, keepHeldRoleDefault, overviewIsLore, procedureBuildsFor, hasLeaderRole, statedLeaderRoles, SOURCE_AXIS } from "../leader-roles.mjs";
import { blockSaves, savesOf } from "../transforms/stat-block-saves.mjs";
import { blockFigures } from "../transforms/stat-block-figures.mjs";
import { diceOfLine, ratingOfLine, statScalars, statExtras, statBlockScalars, templateBaseScalars, templateBaseExtras } from "../transforms/stat-block.mjs";
import * as templateRecords from "../transforms/template-records.mjs";
import * as monsterRecords from "../transforms/monster-records.mjs";
import { pressEntry, pressEntryPicture } from "../entry-press.mjs";
import { TRAVEL_DOC, combatOfRun } from "../../lib/movement-scales.mjs";
import { deriveLeader, importedLeaderProcedure } from "../../monsters/leader-derive.mjs";
import { kitPresets, unionKitAxis } from "../kit-presets.mjs";
import { leadersOf } from "../transforms/leader-figures.mjs";
import { hitDiceSpells } from "../transforms/hit-dice-casters.mjs";
import { attachRecipe, encounterRecipe, groupPartsOf, recipeReadStamp, memberVariant } from "../ecology-recipe.mjs";
import { importedKits } from "../../monsters/kits.mjs";
import { importedOrganisation, ORGANISATION_AXES } from "../../monsters/organisation.mjs";
import { orderAxes, organisationAxes, unionOrganisationAxes } from "../organisation-axes.mjs";
import { sizeSquares } from "../../monsters/sizes.mjs";
import { ensure } from "../../lib/tables.mjs";
import { ALIGN_WORD } from "../character-binding.mjs";
import { weaponPayload } from "../weapon-payload.mjs";
import { routineWeapons, soleWeapon } from "./routine-weapons.mjs";
import { entryOf } from "../creature-forms.mjs";
import { firstFormOf, secondForm } from "../transforms/second-forms.mjs";
import { scanMonsterSpells, castsAsClass, castSourceOf } from "../../magic/spell-names.mjs";
import {
  slotsFromCells, slotsOfClass, coreSlotsPatch, repertoireFor, keepDrawn, spellPayload, spellsByName, classNamed,
} from "../../magic/repertoire.mjs";
import { warmSpellPacks } from "../../classes/grants.mjs";
import { classDocuments } from "../../classes/registry.mjs";
import { TEMPLATE_TYPE } from "../../lib/constants.mjs";
import { data, ctx, cookbookEntry, bookOf, diceOf, capitalize, intFrom, stampForEntry } from "./state.mjs";
import { claimIds, sourceStamp } from "../../lib/source-stamp.mjs";
import { isRewriting, rewriteScope, createDoc, importedActorsOfType, importedIndex, primaryTypeOf, sysObject } from "./target.mjs";
import { owePictures, oweEntry, pictureOwed } from "./read.mjs";
import { mintKitBundles } from "./kit-bundles.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import { loadedAbilityIndex } from "./abilities.mjs";
import { unreadAbility } from "../ability-press.mjs";
import { serves } from "../transforms/ability-effects.mjs";
import { statBlockProf } from "../transforms/stat-block-profs.mjs";
import { notifyFault } from "../../lib/notify.mjs";
import { notice } from "../notice.mjs";

/**
 * A size key's prototype token footprint in grid squares, `{width, height}`,
 * read from the imported frontage table; null where the world holds none for
 * the key, which leaves Foundry's default token size alone. `largeHugeGigantic` names a range and has no cell.
 */
const tokenSize = (key) => {
  const squares = sizeSquares(key);
  return squares ? { width: squares.w, height: squares.h } : null;
};

/**
 * The system paths of `statScalars` laid over those `statBlockScalars` or
 * `templateBaseScalars` built, `details` merged key by key.
 */
const withFigures = (system, figures) => ({
  ...figures,
  ...system,
  details: { ...figures.details, ...system.details },
});

/**
 * `statExtras` laid over the extras `templateBaseExtras` built, `encounter` and
 * `secondary` merged key by key and neither created where both lack it.
 */
const withStatExtras = (extras, figures) => {
  const out = { ...extras, ...figures };
  for (const k of ["encounter", "secondary"]) if (extras[k] && figures[k]) out[k] = { ...extras[k], ...figures[k] };
  return out;
};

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
 * What a stat block's proficiency lines are bound against: the ability items
 * the library already holds, by definition id. Built once per block.
 */
export function proficiencyPools() {
  return { loadedById: loadedAbilityIndex() };
}

/**
 * The ability items of a stat block's proficiency lines. The pools are built once per monster, and
 * only when it prints a proficiency. Each line resolves through its authored `ref`: the world's item
 * for it, else the definition's entry with its unread records (where the ability transform lists its book).
 */
function proficiencyItems(fields, book) {
  /** @type {{text: string, ref?: string}[]} */
  const profs = (fields.stats?.proficiencies ?? []).filter((p) => p.text && !saysNone(p.text));
  const pools = profs.length ? proficiencyPools() : null;
  return profs.map((prof) => {
    const held = prof.ref ? pools.loadedById.get(prof.ref)?.toObject() ?? null : null;
    const shared = !held && prof.ref ? cookbookEntry(prof.ref) : null;
    const records = shared && listed({ label: "ability", serves }, prof.ref) ? unreadAbility(prof.ref) : null;
    return statBlockProf(prof, book, { held, entry: shared?.entry ?? null, records });
  });
}

/** Map one executed node to acks actor data + embedded items. */
export function bindMonster(node) {
  const f = node.fields;
  const s = f.stats ?? {};
  const figures = statScalars(s);
  const { moraleNA } = figures;
  const system = withFigures(templateBaseScalars(node).system, figures.system);
  // The targets of the class the block prints (the fighter line by Hit Dice where it prints none), where the import holds them.
  const { saves } = blockSaves(s);
  if (saves) system.saves = saves;
  // A creature whose only printed speed is no movement mode's moves at it on the ground.
  const { base } = blockFigures(s);
  if (base != null && !system.movement) system.movement = { base };

  // The figures its prose prints that the stat block has no line for, where the locator found them.
  Object.assign(system, reactionFigures(f.values));

  const atk = f.attacks;
  if (atk) {
    if (atk.throw != null) system.attack = { throw: atk.throw };
    if (atk.text) system.attacks = atk.text;
  }

  /** @type {{modes?: {throw: number|null, segments: object[]}[], throw?: number|null}} */
  const routines = atk ?? {};
  const { items, mod } = attackItems(routines.modes ?? [], routines.throw);
  // Melee and missile alike: the page gives the modifier no delivery.
  if (mod) system.damage = damageTotal(mod);
  // The items each part of the block became, which a second form's sheet is cut by.
  const parts = { attacks: [...items], proficiencies: proficiencyItems(f, node.book), effects: [] };
  items.push(...parts.proficiencies);
  const spoils = /** @type {{name: string, cost: number, weight6: number, effects: {text: string}[]}[]} */ (f.spoils ?? []);
  items.push(...spoils.map((part) => componentItem({ ...part, effects: part.effects.map(({ text }) => text) })));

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
    parts.effects.push(item);
  }

  bindImpacts(f.values, parts.attacks);
  const strikes = magicResistance(f.values, node.cite ?? "", bindStrikes(f.values, parts.attacks, node.cite ?? ""));
  items.push(...strikes);
  parts.effects.push(...strikes);

  // What the prose says the creature casts rides as the imported spells themselves.
  const cast = hitDiceSpells(node) ?? bindMonsterSpells(f.description ?? []);
  if (cast.spells) system.spells = cast.spells;
  items.push(...cast.items);

  // An unrecognised or ranged size leaves Foundry's default token alone.
  const token = tokenSize(s.size?.key);

  return {
    system,
    items,
    parts,
    ...(token ? { prototypeToken: token } : {}),
    flags: moraleNA ? { [MODULE_ID]: { moraleNA: true } } : {},
  };
}

/**
 * The two prose channels every imported monster gets: the whole passage for a
 * core `biography`, and the Full Monster Sheet extras (description sections
 * routed onto its fields plus the classification, senses and defenses block).
 * Shared by `importOne` and the family importer. The page reference closes the
 * last field in FIELD_ORDER that received text, so the creature carries it once;
 * `credit` (`creditHtml`), the credit of a picture that comes from no book, is
 * written under it. `recipe` is the parts the prose and encounter lines state, as read: the copy
 * the cookbook stamp keeps (`recipeReadStamp`).
 */
export function monsterProseChannels(node, id, cite, { variant = null, credit = "" } = {}) {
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
  // A creature read from a web post has no page; its reference links the post's address instead.
  const where = { id, book: node.book, page: node.page, url: node.url ?? "", credit };
  for (const [field, lines] of texts) description[field] = bookText(lines, field === last ? cite : "", where);
  // A page that matched but yielded no prose still says where it was read from.
  if (!description[last]) description[last] = bookText([], cite, where);
  const { saveAs } = blockSaves(node.fields.stats ?? {});
  const built = { ...withStatExtras(templateBaseExtras(node), statExtras(node.fields.stats ?? {})), ...blockFigures(node.fields.stats).extras, ...(saveAs ? { saveAs } : {}), description };
  const recipe = recipeOf(node, id, cite, built.encounter, variant);
  return { biography: bookText(nodeParagraphs(node), cite, where), extras: attachRecipe(built, recipe), recipe };
}

/**
 * The encounter recipe a creature's Combat and Ecology prose states
 * (`encounterRecipe`), its Role cells named under `variant`: the key its
 * family template files the variant under, which is the entry's own name where
 * the entry is in no family (the key `mintLeaderTemplate` uses). Never throws;
 * a read that fails is no recipe.
 * @param {{name?: string, fields: object}} node
 * @param {unknown} id
 * @param {unknown} cite
 * @param {unknown} encounter
 * @param {string|null} [variant]
 */
function recipeOf(node, id, cite, encounter, variant = null) {
  try {
    const label = variant == null ? memberVariant(String(id), data.books?.values?.() ?? []) : null;
    const key = variant ?? slugLabel(label ?? node.name ?? "");
    return encounterRecipe({ parts: groupPartsOf(node), encounter: /** @type {import("../ecology-recipe.mjs").Encounter} */ (encounter), variant: key, cite: /** @type {string|undefined} */ (cite) });
  } catch (err) {
    notifyFault("warn", notice("recipeFailed", { id, error: err?.message ?? err }));
    return [];
  }
}

/**
 * Resolves once the library's items (`loadedAbilityIndex`), the spells of every open Item compendium, the class documents and the tables of monsters, growth and
 * running are loaded: what a stat block names, its class, its token's size and its young's and winged forms' speeds
 * are read against them synchronously. Each call loads only what a shelf has let go, as after an eviction.
 */
export const warmCasterReads = () => Promise.all([importedIndex(), warmSpellPacks(), classDocuments(), ...["monsters", "creatures", TRAVEL_DOC].map((doc) => ensure(doc))]).catch(() => null);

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

/** A formula that opens on a die or a flat figure of its own. */
const STATES_DIE = /^\d*d?\d/i;

/**
 * Core adds the actor's `damage.mod` to every weapon the creature rolls. A
 * weapon that states a die of its own (a converted equivalent of a by-weapon
 * attack, or a natural attack) would count the creature's by-weapon modifier
 * on top of it, so its own damage bonus takes `mod` back and the roll nets to
 * the die. Any other weapon keeps its bonus: the actor's
 * modifier is what a by-weapon attack adds. The actor keeps the modifier.
 * Changes `items` in place; a zero or absent `mod` changes nothing.
 */
function takeBackWeaponModifier(items, mod) {
  if (!mod) return;
  for (const item of items) {
    const formula = item?.system?.damage?.base?.formula;
    if (!STATES_DIE.test(formula ?? "")) continue;
    item.system.bonus = { ...(item.system.bonus ?? {}), damage: -mod };
  }
}

/**
 * A weapon item for each strike of a creature's routines (`readAttacks`,
 * `readFormAttacks`), and `mod`, the creature's own damage modifier (null where
 * none is printed). Each routine is an alternative: only the first is equipped
 * and the others are tagged; a repeated name within one gets a number, and one
 * that hits on a throw of its own carries the difference from the creature's.
 * A "by weapon ±N" modifier is the creature's, so the first is `mod` and a strike
 * printing another carries the difference; core adds it to every weapon the
 * creature rolls, so each attack that states a die takes it back
 * (`takeBackWeaponModifier`).
 * @param {{throw: number|null, segments: object[]}[]} modes
 * @param {number|null} [creatureThrow] the creature's attack throw
 * @returns {{items: {name: string, flags?: {[scope: string]: {naturalWeapon?: string, attackMode?: number}|undefined}, system: {damage: {base: {formula: string, types?: string[]}}, bonus: {attack: number, damage: number}}}[], mod: number|null}}
 */
export function attackItems(modes, creatureThrow = null) {
  const items = [];
  let mod = null;
  for (const [mi, mode] of modes.entries()) {
    const seen = {};
    for (const strike of mode.segments) {
      const base = strike.name ?? "Attack";
      seen[base] = (seen[base] ?? 0) + 1;
      const lift = splitWeaponModifier(strike.damage);
      if (lift && mod == null) mod = lift.mod;
      const item = weaponPayload(seen[base] > 1 ? `${base} ${seen[base]}` : base, lift?.formula ?? strike.damage, {
        naturalWeapon: strike.naturalWeapon, damageType: strike.damageType?.key ?? null, attackMode: mi, extraordinary: strike.quality === "extraordinary",
      });
      item.system.bonus = {
        attack: Number.isInteger(creatureThrow) && Number.isInteger(mode.throw) ? creatureThrow - mode.throw : 0,
        damage: lift ? lift.mod - mod : 0,
      };
      items.push(item);
    }
  }
  takeBackWeaponModifier(items, mod);
  return { items, mod };
}

/** The token tint of a row whose axis states where its cell names a colour; "" where it states none. */
const tintStated = (/** @type {unknown} */ place, /** @type {unknown} */ text) =>
  /** @type {string|undefined} */ (place && placedValue(/** @type {import("../../lib/placed-values.mjs").Place} */ (place), String(text))) ?? "";

const fmtCell = (v) =>
  Array.isArray(v) ? v.map((x) => x?.key ?? x?.text ?? String(x)).join(", ") : String(v);

/** Build one axis option (engine-ready patches) from a merged grid row. */
export function templateOption(ax, row, cells, { id, cite, sectionText, spellSource = "", ladder = null, base = {}, casterShare = null }) {
  const rating = [row.label, row.key].find((text) => /^\d+\**$/.test(String(text ?? "").trim()));
  const hitDice = cells.hitDice ?? (ax.keyIsHd ? rating : undefined);
  const system = withFigures(
    statBlockScalars({
      morale: typeof cells.morale === "number" ? cells.morale : undefined,
      treasureType: cells.treasureType ? treasureLetters(cells.treasureType)?.type ?? fmtCell(cells.treasureType).toUpperCase() : undefined,
      dungeonEnc: cells.dungeonEnc,
      wildernessEnc: cells.wildernessEnc,
    }).system,
    statScalars({
      armorClass: cells.armorClass,
      hitDice,
      speedLand: cells.speedLand,
      xp: intFrom(cells.xpSpeechless) ?? intFrom(cells.xpSpeaking) ?? intFrom(cells.xp) ?? undefined,
    }).system,
  );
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
  if (cells.damage && cells.attacks) {
    /** @type {{[row: string]: import("../transforms/attack-records.mjs").Mode[]}} */
    const stated = ax.attacks ?? {};
    const read = readAttacks(stated[row.key], { attacks: String(cells.attacks), damage: String(cells.damage) });
    const weapons = attackItems(read.problems.length ? [] : read.modes);
    items.push(...weapons.items);
    if (weapons.mod) system.damage = damageTotal(weapons.mod);
  } else if (cells.damage && !cells.attackRoutine) {
    const lift = splitWeaponModifier(cells.damage);
    if (lift?.mod) system.damage = damageTotal(lift.mod);
    items.push(weaponPayload("Strike", lift?.formula ?? (diceOf(cells.damage) || String(cells.damage)), { naturalWeapon: "strike" }));
  }

  // A row's slot column is the slot block the creature casts from; the prose's
  // class word is kept beside the printed level so the generator can draw a repertoire.
  const slots = slotsFromCells(cells.spells);
  if (slots) Object.assign(system, coreSlotsPatch(slots));
  const casterLevel = intFrom(cells.casterLevel) ?? (slots ? castingLevel(hitDice, casterShare) : null);
  const extras = {
    ...optionExtras(cells, { hitDice, base }),
    ...(spellSource && (slots || casterLevel != null) ? { spellcasting: { class: capitalize(spellSource), level: casterLevel ?? null } } : {}),
    ...(derived ? { derived } : {}),
  };
  const flags = Object.keys(extras).length ? { [MODULE_ID]: { extras } } : {};

  const label = capitalize(String(row.label ?? row.key));
  const secKey = sectionText.has(row.key) ? row.key : sectionText.has(`${row.key}s`) ? `${row.key}s` : null;
  const notes = NOTE_COLUMNS.filter((k) => cells[k] != null && cells[k] !== "").map(
    (k) => `${game.i18n.localize(`${LANG_PREFIX}.optionNote.${k}`)}: ${escapeText(fmtCell(cells[k]))}`
  );
  const html =
    `<p><strong>${label}.</strong>` +
    `${secKey ? ` ${linkedText(String(sectionText.get(secKey)), registryBookOf(String(id)) ?? "")}` : ""}` +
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
    tint: tintStated(ax.tints?.[row.key], cells.hideColor),
    merge: system,
    items,
    html,
    token,
    flags,
  };
}

/** The monster entries' spec for `listed` and `pressedNode`: the transform's list of books and its fold of a press. */
export const MONSTER_SPEC = Object.freeze({
  label: "monsters",
  noun: "monster",
  serves: monsterRecords.serves,
  node: monsterRecords.nodeOf,
});

/**
 * A member's whole XP cell, read again as text beside the first figure the
 * stat block keeps: a cell printing one figure per role is what the Role axis's
 * cells take their XP from (`statedLeaderRoles`). The entry's own instruction at
 * the `raw` pattern, pressed as the one entry of its book's view; "" where the
 * entry has none, its book is not listed or the page did not answer.
 */
async function wholeXpCell(id, entry) {
  const instr = entry?.fields?.["stats.xp"];
  if (!instr) return "";
  if (!listed(MONSTER_SPEC, id)) return "";
  const press = await pressEntry(id, { entry: { ...entry, fields: { "stats._raw.xp": { ...instr, pattern: "raw" } } } }).catch(() => null);
  return monsterRecords.xpCellOf(press, id);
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
        cookbook: sourceStamp({ id, cite, ...recipeReadStamp(recipe) }, { run: false, require: ["id", "cite"] }),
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
 * @param {{id: string, found: object, node: object, bound: object, extras: object, recipe?: object[], folder: string|null, img?: string, repair?: object|null}} args
 *   `bound` is `bindMonster`'s output for the entry,
 *   `recipe` the parts the read yielded (`monsterProseChannels`), `repair` the tally a
 *   held template is written under (`repairWrite`; none writes unforced)
 */
export async function mintLeaderTemplate({ id, found, node, bound, extras, recipe, folder, img = "", repair = null }) {
  try {
    if (familyMember(id)) return null;
    const roles = leadersOf(node);
    const types = node.fields?.stats?.type?.keys ?? (node.fields?.stats?.type?.key ? [node.fields.stats.type.key] : []);
    const proc = procedureBuildsFor(types) ? importedLeaderProcedure() : null;
    // A creature naming no leader costs no second read of the XP cell.
    if (!proc && !Object.keys(roles).length) return null;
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
      roles,
      xp: await wholeXpCell(found.id, found.entry),
      proc,
      deriveLeader,
      procedure: !!proc,
      ladder: ladder.rows, ladderCite: ladder.cite,
      young: statedYoungRoles,
    });
    if (!built) return null;
    // Kits its kind fields where the Judge's tables hold them; a kit alone mints no template.
    await mintKitBundles(kitPresets({ options: [option], axes: built.axes, cells: built.cells, kits: importedKits(), scope: id, replacedBy: deferTarget }), { rewrite: !!repair });
    mintOrganisation({ options: [option], axes: built.axes, cells: built.cells, out: built.out });
    const templateId = leaderTemplateId(id);
    const label = game.i18n.format(`${LANG_PREFIX}.leaderTemplate.${hasLeaderRole(built.axes) ? "name" : "young"}`, { name });
    const system = { output: { actorType: "monster", nameFormat: built.out.nameFormat }, axes: built.axes, cells: built.cells };
    const held = (await importedActorsOfType(TEMPLATE_TYPE)).find((a) => a.getFlag(MODULE_ID, "cookbook")?.id === templateId);
    if (held) {
      // The build's axes are written whole, each option's recipe merged by origin first.
      const build = { type: TEMPLATE_TYPE, name: label, system, flags: { [MODULE_ID]: { cookbook: sourceStamp({ id: templateId, cite: found.entry.cite, leadersOf: id }, { run: false, require: ["id", "cite"] }) } } };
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
      flags: { [MODULE_ID]: { cookbook: sourceStamp({ id: templateId, cite: found.entry.cite, leadersOf: id }, { run: false, require: ["id", "cite"] }) } },
    }, { unfinished: true });
    await stampPlay(made);
    return made;
  } catch (err) {
    notifyFault("warn", notice("leaderFailed", { id, error: err?.message ?? err }));
    return null;
  }
}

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
    notifyFault("warn", notice("axesFailed", { error: err?.message ?? err }));
  }
}

/**
 * The picture an entry's art instruction names, pressed off its book
 * (`pressEntryPicture`), and its path; "" when the book session cannot upload,
 * the page holds no picture, the extraction fails or it takes longer than 30 s:
 * one undecodable image costs its owner a picture, never the import. `field`
 * names the art instruction read, `art` or the family's `plate`; a file is
 * reused by its id, so a second picture of one entry is stored under a `file` of
 * its own. A read that failed for want of the PDF (`isPixelMiss`) is counted
 * against `bookId` as owed; any other failure is a fault.
 */
export async function entryPicture(id, entry, node, bookId, { field = "art", file = id } = {}) {
  const artInstr = entry.fields?.[field] ?? {};
  const timedOut = Symbol("timeout");
  let timer;
  const pic = await Promise.race([
    pressEntryPicture(id, {
      field,
      file,
      page: artInstr.page ?? entry.pages[0],
      name: artInstr.name ?? node.fields[field]?.name ?? null,
      box: artInstr.box ?? null,
    }).catch((err) => {
      if (isPixelMiss(err)) owePictures(bookId, 1, { id, field });
      else notifyFault("warn", notice("pictureFailed", { name: entry.name, field, error: err?.message ?? err }));
      return null;
    }),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(timedOut), 30000);
    }),
  ]);
  clearTimeout(timer);
  if (pic === timedOut) {
    notifyFault("warn", notice("pictureSlow", { name: entry.name, field }));
    return "";
  }
  if (!pic) console.debug(`${MODULE_ID} | ${entry.name}: no ${field} picture on its page.`);
  return pic?.value ?? "";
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
 * member can still be imported directly from the dialog. Each member's records
 * come through the press and the monster transform (`pressedNode`), its pictures
 * through `entryPicture`. A member that throws costs its variant and is a fault,
 * never the family.
 */
export async function importFamily(bookId, famId, folderId) {
  if (!listed(MONSTER_SPEC, famId)) return null;
  const found = cookbookEntry(famId);
  const fam = found?.entry?.family;
  if (!fam) return null;
  const cb = found.cb;

  const options = [];
  const loreIds = new Set();
  const memberText = new Map();
  const memberRoles = /** @type {Map<string, {[role: string]: import("../young-roles.mjs").Printed}>} */ (new Map());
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
  // Whether a member was owed for want of the PDF, and whether one failed otherwise.
  let owed = false;
  let faulted = false;
  for (const member of fam.members) {
    try {
    let entry = cb.entries[member.id];
    if (!entry) continue;
    // An overview that reads another member's stat block is the family's
    // description, not a variant: its prose becomes the template's own.
    if (overviewIsLore(member, fam.members, fam.name, (id) => cb.entries[id])) {
      loreIds.add(member.id);
      const { node, reason } = await pressedNode(member.id, MONSTER_SPEC);
      if (node) {
        lore = entryText(node, member.id, entry.cite);
        if (node.fields.art && !familyImg) {
          familyImg = await entryPicture(member.id, entry, node, bookId);
          pictureUnread = !familyImg;
        }
        // The family's plate, an assist on this row: its own file beside the
        // strip's, and no read leaves the flag out so a held plate stays.
        if (node.fields.plate && !familyPlate) {
          familyPlate = await entryPicture(member.id, entry, node, bookId, { field: "plate", file: `${member.id}.plate` });
        }
      } else {
        if (entry.fields?.art) pictureUnread = true;
        if (reason === "needs-pdf") {
          owed = true;
          oweEntry(bookId, member.id);
        }
      }
      continue;
    }
    // A member reprinted in another open book binds the newer printing (the
    // per-entry defer rule): the option keeps this family's variant label but
    // takes its stats, text and cookbook id from the revising book.
    const rev = deferTarget(member.id);
    const bindId = rev ?? member.id;
    if (rev) entry = cookbookEntry(rev).entry;
    const bindBook = rev ? bookOf(cookbookEntry(rev)) : bookId;
    const { node, reason } = await pressedNode(bindId, MONSTER_SPEC);
    if (!node) {
      if (reason === "needs-pdf") {
        owed = true;
        oweEntry(bindBook, bindId);
      } else {
        faulted = true;
        notifyFault("warn", notice("variantMismatch", { name: entry.name }));
      }
      continue;
    }
    // Per-member kind dispatch: stat-block monsters bind rich; legacy blocks bind
    // through their own translator and carry biography only, as in the direct importers.
    const legacy = entry.kind === "kind.monsterLegacy";
    await warmCasterReads();
    const { system, items, flags, prototypeToken } = legacy ? bindLegacyMonster(node, /** @type {import("../transforms/attack-records.mjs").Stated} */ (entry).attackCells) : bindMonster(node);
      memberText.set(slugLabel(member.variant), (node.fields.description ?? []).map((p) => p.text).join(" "));
    memberRoles.set(slugLabel(member.variant), leadersOf(node));
    if (!legacy) memberXp.set(slugLabel(member.variant), await wholeXpCell(bindId, entry));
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

    const art = node.fields.art ? await entryPicture(bindId, entry, node, bindBook) : "";
    if (node.fields.art && !art) unpictured.add(slugLabel(member.variant));

    options.push(
      creatureOption({ key: slugLabel(member.variant), label: member.variant, name: entry.name, art, system, items, flags, extras, recipe, prototypeToken, id: bindId, cite: entry.cite }),
    );
    } catch (err) {
      // One unreadable member costs one variant, never the family; a throw is a fault, its stack kept on the console.
      faulted = true;
      notifyFault("warn", notice("memberFailed", { id: famId, member: member.id, error: err?.message ?? err }));
      noteLost(member.id);
      console.error(`${MODULE_ID} | ${famId}: member ${member.id} failed`, err);
    }
  }
  if (!options.length) {
    // A family whose every member was owed for want of the PDF is the book's gap, already owed, and not a fault.
    if (faulted || !owed) notifyFault("warn", notice("familyUnread", { name: fam.name }));
    return null;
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
  if (existing && isRewriting(famId)) {
    for (const option of options) {
      if (unpictured.has(option.key) && !option.art) option.art = heldOptionArt(existing, "variant", option);
    }
    keepHeldOptions(options, sysObject(existing), [memberText, memberRoles, memberXp]);
  }

  const axes = [{ key: "variant", label: "Variant", roll: "", derive: { from: "", max: null }, options }];
  const cells = [];
  const out = { nameFormat: fam.nameFormat ?? "{variant}" };
  // General prose-leader pass first, then any one-off; a failure costs only its enrichment.
  try {
    const ladder = importedThrowLadder();
    statedLeaderRoles({ options, memberRoles, memberXp, axes, cells, out, ladder: ladder.rows, ladderCite: ladder.cite });
    statedYoungRoles({ options, memberRoles, axes, cells, out });
    // The leader procedure, where the Judge's copy is imported: a second source
    // beside the printed leaders, and the only one where none is printed.
    derivedLeaderRoles({
      options, axes, cells, out, memberXp,
      proc: importedLeaderProcedure(), deriveLeader,
      ladder: ladder.rows, ladderCite: ladder.cite,
    });
  } catch (err) {
    notifyFault("warn", notice("rolesFailed", { id: famId, error: err?.message ?? err }));
    console.error(`${MODULE_ID} | ${famId}: prose-role pass failed`, err);
  }
  // Kits run after the roles so a leader's kit cells know which ranks the variant has.
  try {
    await mintKitBundles(kitPresets({ options, axes, cells, kits: importedKits(), scope: famId, replacedBy: deferTarget }), { rewrite: isRewriting(famId) });
  } catch (err) {
    notifyFault("warn", notice("kitsFailed", { id: famId, error: err?.message ?? err }));
    console.error(`${MODULE_ID} | ${famId}: kit pass failed`, err);
  }
  // The organisation axes follow the kit: the troop is chosen before it and the trait and gear after.
  mintOrganisation({ options, axes, cells, out });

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
      // The core printing owns the name: an adventure-created template a core family merges into takes its name and id,
      // and answers for the id it was made under still (`isOwnImport`).
      const CORE_BOOKS = new Set(["mm", "rr", "jj"]);
      const exFam = String(existing.getFlag(MODULE_ID, "cookbook")?.id ?? "");
      const rename =
        CORE_BOOKS.has(bookId) && !CORE_BOOKS.has(exFam.split(".")[0] ?? "")
          ? { name: fam.name, [`flags.${MODULE_ID}.cookbook`]: sourceStamp({ id: famId, cite: fam.cite, merged: claimIds(existing.getFlag(MODULE_ID, "cookbook")) }, { require: ["id", "cite"] }) }
          : {};
      if (added.length || Object.keys(rename).length) {
        vAxis.options.push(...added);
        const exCells = sysObject(existing).cells ?? [];
        /** @type {foundry.abstract.Document} */
        const template = existing;
        await writeAsImport(template, () => template.update({
          "system.axes": exAxes,
          "system.cells": [...exCells, ...addedCells],
          ...(saysNoRole(existing, exAxes) ? { "system.output.nameFormat": "{variant} {role}" } : {}),
          ...rename,
        }));
      }
      if (added.length) {
        ui.notifications.info(
          notice("variantsAdded", { name: fam.name, n: added.length, book: BOOKS[bookId]?.label ?? bookId })
        );
      } else {
        ui.notifications.info(notice("variantsCovered", { name: fam.name }));
      }
      return existing;
    }
  }
  // A repair in place writes this build over the held template whole (`createDoc`
  // under `withRewrite`); variants another book merged into it are carried over.
  if (existing && isRewriting(famId)) {
    carryMergedVariants(existing, axes, cells, loreIds);
    inHeldOrder({ axes, cells }, sysObject(existing));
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
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id: famId, cite: fam.cite }, { run: false, require: ["id", "cite"] }), ...(familyPlate ? { plate: familyPlate } : {}) } },
  }, { unfinished: true });
  if (!actor) {
    notifyFault("warn", notice("familyRejected", { name: fam.name }));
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
 * The generation roll a menu row's own prose lists, from the places its `roll`
 * states: the die, `twice` where it is rolled so, and each outcome's band and
 * words (its pieces joined). Null where a place does not read.
 * @param {unknown} stated
 * @param {string} [text]
 * @returns {{die: string, twice?: true, outcomes: {min: number, max: number, text: string}[]}|null}
 */
function rollStated(stated, text = "") {
  const read = stated ? /** @type {{die: string, times?: number, outcomes: {min: number, max: number, text: string[]}[]}|undefined} */ (valueOf(/** @type {import("../../lib/placed-values.mjs").Tree} */ (stated), text, String)) : null;
  if (!read) return null;
  return {
    die: read.die,
    ...(read.times ? { twice: true } : {}),
    outcomes: read.outcomes.map((outcome) => ({ ...outcome, text: outcome.text.join(" ") })),
  };
}

/** @typedef {import("../../lib/placed-values.mjs").Place} Place */

/**
 * The menu rows a template states by place, each read from its own section: a place that does not read leaves its figure blank.
 * A cost is a fraction, or a run of the marks whose worth `marks` finds on the page.
 * @param {{menu?: {rows?: {section: string, roll?: unknown, min?: Place, max?: Place, label?: Place, cost?: Place}[], marks?: {section: string, worth: [Place, Place][]}}, sectionText: Map<string, string>, cite: string, book: string}} stated
 */
function menuRowsStated({ menu, sectionText, cite, book }) {
  const legend = sectionText.get(menu?.marks?.section ?? "") ?? "";
  const worth = new Map((menu?.marks?.worth ?? []).map(([mark, value]) => [placedValue(mark, legend), Number(placedValue(value, legend))]));
  return (menu?.rows ?? []).map((row) => {
    const text = sectionText.get(row.section) ?? "";
    const read = (/** @type {Place|undefined} */ place) => /** @type {string|number|null} */ ((place && placedValue(place, text)) ?? null);
    const label = String(read(row.label) ?? "");
    const printed = read(row.cost);
    const cost = typeof printed === "string" ? Array.from(printed).reduce((sum, mark) => sum + (worth.get(mark) ?? Number.NaN), 0) : printed;
    const sub = rollStated(row.roll, text);
    return {
      min: read(row.min), max: read(row.max), label, cost: Number.isFinite(cost) ? cost : null,
      html: `<p><strong>${escapeText(label)}.</strong> ${linkedText(text, book)}</p><p class="acks-extras-importer-cite">${escapeText(cite)}</p>`,
      ...(sub ? { sub } : {}),
    };
  });
}

/** The template entries' spec for `listed` and `pressedNode`: the transform's list of books and its fold of a press. */
const TEMPLATE_SPEC = Object.freeze({
  label: "templates",
  noun: "monster template",
  serves: templateRecords.serves,
  node: templateRecords.nodeOf,
});

/**
 * kind.monsterTemplate -> an `acks-extras.template` generator actor. The
 * entry's records come through the press and the template transform
 * (`pressedNode`) and its pictures through `pressEntryPicture`; what is parsed
 * here, once, at import is the grid rows through the scalar binder and the form
 * routines through `readFormAttacks`, and the template actor stores only
 * engine-ready patches.
 */
export async function importTemplate(bookId, id, folderId) {
  if (!listed(TEMPLATE_SPEC, id)) return null;
  const found = cookbookEntry(id);
  const { node, reason } = await pressedNode(id, TEMPLATE_SPEC);
  if (!node) {
    if (reason === "needs-pdf") return void oweEntry(bookId, id);
    notifyFault("warn", notice("pageMismatch", { name: found.entry.name }));
    return null;
  }
  await warmCasterReads();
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
  /** @type {string} */
  const prose = paras.map((p) => p.text).join(" ");
  const spellSource = castSourceOf(prose);
  const casterShare = casterShareOf(spec.casterShare, prose);
  const baseSystem = templateBaseScalars(node).system;
  const baseExtras = templateBaseExtras(node);
  dropVaries(baseSystem, baseExtras);
  // A row with no printed throw takes its rating's row of the Judge's ladder.
  const ladder = importedThrowLadder();

  const axes = [];
  const rowCells = new Map();
  const statedAxes = /** @type {{key: string, label?: string, grids?: string[], art?: object}[]} */ (spec.axes ?? []);
  for (const ax of statedAxes) {
    const [firstGrid, ...restGrids] = ax.grids ?? [];
    const rows = gridRows(firstGrid);
    const restByKey = restGrids.map((g) => new Map(gridRows(g).map((r) => [r.key, r.cells])));
    const held = new Map();
    rowCells.set(ax.key, held);
    const options = rows.map((row) => {
      const cells = { ...row.cells };
      for (const m of restByKey) Object.assign(cells, m.get(row.key) ?? {});
      held.set(row.key, cells);
      return templateOption(ax, row, cells, { id, cite, sectionText, spellSource, ladder, base: baseExtras, casterShare });
    });
    if (!options.length) console.debug(`${MODULE_ID} | ${id}: axis "${ax.key}" materialized no options.`);
    // Authored per-option art, associated by XObject name; uploaded once, timeout-bounded. A
    // picture that did not arrive leaves the held option's as it is under a repair in place.
    for (const [optKey, spec2] of Object.entries(ax.art ?? {})) {
      const option = options.find((o) => o.key === optKey);
      if (!option || !ctx.uploadPageArt) continue;
      const pic = await Promise.race([
        pressEntryPicture(id, { field: `art.${optKey}`, file: `${id}-${optKey}`, page: spec2.page, name: spec2.name ?? null, box: spec2.box ?? null }).catch((err) => {
          if (isPixelMiss(err)) owePictures(bookId, 1, { id, field: `art.${optKey}` });
          return null;
        }),
        new Promise((r) => setTimeout(() => r(null), 30000)),
      ]);
      if (pic?.value) option.art = pic.value;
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
    const bSpec = statedAxes.find((x) => x.key === bKey);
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
        /** @type {{[form: string]: import("../transforms/attack-records.mjs").FormMode[]}} */
        const stated = c.attacks ?? {};
        /** @type {{key?: string}[]} */
        const types = info.types ?? [];
        const weapons = attackItems(readFormAttacks(stated[formKey], String(info.routine ?? ""), String(dmg), types));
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

  for (const by of [...axes]) addSpeech({ axes, cells }, by, rowCells.get(by.key), (key) => game.i18n.localize(`${LANG_PREFIX}.speech.${key}`));
  addWings({ axes, cells, prose, formCells: rowCells.get(FORM_AXIS) ?? new Map(), wings: spec.wings, combatOf: combatOfRun }, (key) => game.i18n.localize(`${LANG_PREFIX}.wings.${key}`));

  const menu = {
    die: spec.menu?.die ?? "",
    budgetAxis: spec.menu?.budgetAxis ?? "",
    rows: menuRowsStated({ menu: spec.menu, sectionText, cite, book: String(bookId) }),
  };
  addGives({ axes, rows: /** @type {object[]} */ (menu.rows), cells: rowCells, located: /** @type {object} */ (node.fields) }, statedAxes);
  const { grids } = /** @type {{grids?: import("../template-parts.mjs").Grids}} */ (node.fields);
  addParts(/** @type {import("../template-parts.mjs").Stated} */ (spec), { axes, cells, rows: menu.rows, sectionText, grids });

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
        merge: baseSystem,
        flags: { [MODULE_ID]: { extras: baseExtras } },
      },
      axes,
      cells,
      menu,
      details: { biography: entryText(node, id, cite) },
    },
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, cite }, { run: false, require: ["id", "cite"] }) } },
  }, { unfinished: true });
  if (!actor) {
    notifyFault("warn", notice("templateRejected", { name: found.entry.name }));
    return null;
  }
  if (node.fields.art && ctx.uploadPageArt && artWanted(actor, id) && !(await pictureOwed(bookId, node, id))) {
    const img = await entryPicture(id, found.entry, node, bookId);
    if (img) await actor.update({ img, "prototypeToken.texture.src": img });
  }
  await stampPlay(actor);
  return actor;
}

/** @typedef {{node: object|null, reason: string|null, refusal: string|null, bound?: object, extras?: object, recipe?: object[], source: string}} MonsterBuild `source` the entry whose page was read: the first form's for a second form */

/** @type {(id: string, opts: object) => Promise<MonsterBuild>} */
async function readMonster(id, opts) {
  const { kind, cite, attackCells } = entryOf(cookbookEntry(id));
  const { node, reason, refusal } = await pressedNode(id, MONSTER_SPEC, { opts });
  if (!node) return { node, reason, refusal, source: id };
  await warmCasterReads();
  // A legacy block binds as importing it binds (`bindLegacyMonster`).
  const bound = kind === "kind.monsterLegacy" ? bindLegacyMonster(node, attackCells) : bindMonster(node);
  return { node, reason, refusal, bound, ...monsterProseChannels(node, id, cite), source: id };
}

/**
 * What a creature's entry reads and binds to: the page's node, the actor data,
 * the sheet's extras and the encounter recipe; `node` is null, with the
 * `reason`, where the page was not read. A second form is made from its first
 * form's build (`second-forms.mjs`).
 * @param {unknown} id the entry's cookbook id
 * @param {{opts?: object, held?: Map<string, Promise<MonsterBuild>>}} [options] `held` keeps each page's build, so the two forms of one import share it
 * @returns {Promise<MonsterBuild>}
 */
export async function monsterBuild(id, { opts = {}, held = new Map() } = {}) {
  const source = firstFormOf(id) ?? String(id);
  const reading = held.get(source) ?? readMonster(source, opts);
  held.set(source, reading);
  const first = await reading;
  return first.node && source !== id ? { ...first, ...secondForm(first, entryOf(cookbookEntry(source))) } : first;
}

/**
 * The page's own picture for a creature, uploaded; null where its entry has
 * none, this seat cannot read it or it is owed.
 * @param {MonsterBuild} build
 * @param {string} bookId
 * @returns {Promise<string|null>}
 */
export async function buildPicture({ node, source }, bookId) {
  const entry = entryOf(cookbookEntry(source));
  if (!(entry.fields?.art || node.fields.art) || !ctx.uploadPageArt || (await pictureOwed(bookId, node, source))) return null;
  /** @type {string|null} */
  const picture = await entryPicture(source, entry, node, bookId);
  return picture;
}

/**
 * Re-read an already-imported monster from this seat's book: the extraction and
 * binding of `importOne`, but it updates rather than creates. Returns null
 * when the actor is not ours or its entry's book is not one the monster
 * transform lists (`listed`); otherwise `{ ok }` with a `reason`:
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
  const stamp = /** @type {{id?: string, read?: object}|undefined} */ (actor?.getFlag(MODULE_ID, "cookbook"));
  const id = stamp?.id;
  if (!id) return null;
  const found = cookbookEntry(id);
  if (!found) return null;
  if (!listed(MONSTER_SPEC, id)) return null;
  const bookId = bookOf(found);
  const build = await monsterBuild(id);
  const { node, reason, bound, extras, recipe, source } = build;
  if (!node) {
    if (reason === "needs-pdf") oweEntry(bookId, id);
    return { ok: false, reason: reason === "book-closed" || reason === "needs-pdf" ? reason : "no-match", book: bookId, name: found.entry.name };
  }
  // An entry with no `stats.*` fields retracts nothing (see the DECISIONS entry above).
  if (!node.fields.stats || !Object.keys(node.fields.stats).length) {
    return { ok: false, reason: "no-stats", book: bookId, name: found.entry.name };
  }
  const { system, items, flags, prototypeToken } = bound;
  if (whole) {
    // The recipe merges by origin (`REPAIR.monster`): a part the page no longer yields goes, a part a hand changed stays.
    const typed = primaryTypeOf(node);
    // One tally for the creature and its leader template.
    const tally = repair && "decision" in repair ? repair : { force };
    const marks = /** @type {{moraleNA?: boolean}|undefined} */ (flags?.[MODULE_ID]);
    // The picture is the cached art file where one is on disk; with none found the actor's own stands.
    const art = await ctx.cachedArt?.(source).catch(() => null);
    const carried = keepDrawn(items, actor.items, node.fields.description);
    const plan = await repairWrite(
      actor,
      {
        type: actor.type,
        name: printedNameOf(node, found.entry.name),
        ...(art ? { img: art } : {}),
        system,
        ...(prototypeToken ? { prototypeToken } : {}),
        items: carried,
        flags: {
          [MODULE_ID]: {
            // The recipe as read is stored whole; where the page yields none, an empty copy goes over one an earlier read left.
            cookbook: stampForEntry(found, { id, cite: found.entry.cite, ...(typed ? { type: typed } : {}), ...recipeReadStamp(recipe, { replace: Boolean(stamp.read) }) }),
            // Written over a held one either way, so a stale "no morale" does not outlive a corrected read.
            ...(actor.getFlag(MODULE_ID, "moraleNA") === undefined ? marks : { moraleNA: !!marks?.moraleNA }),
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
    const img = hasDefaultArtwork(written) ? await buildPicture(build, bookId) : null;
    if (img) await written.update({ img, "prototypeToken.texture.src": img });
    // Leaders are rebuilt from the same read, and minted where the world holds the creature without them.
    if (source === id) {
      await mintLeaderTemplate({
        id, found, node, bound: { ...bound, items: carried }, extras, recipe,
        folder: actor.folder?.id ?? null, img: actor.img ?? "", repair: tally,
      });
    }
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

/**
 * Legacy (ACKS I label-column) stats, translated onto the bindMonster surface.
 * @param {object} node the executed entry
 * @param {import("../transforms/attack-records.mjs").Mode[]} [stated] its attacks by position, where the block prints several
 */
export function bindLegacyMonster(node, stated) {
  const s = node.fields.stats ?? {};
  const morale =
    typeof s.morale === "string" && /^[+-]?\d+$/.test(s.morale.trim()) ? parseInt(s.morale, 10) : s.morale;
  const bound = bindMonster({
    ...node,
    fields: { ...node.fields, attacks: null, stats: { ...s, morale, speedLand: s.movement } },
  });
  const atkText = [s.attacks, s.damage].filter(Boolean).join(" — ");
  if (atkText) bound.system.attacks = atkText;
  const modes = statedModes(stated, node);
  if (modes) {
    const { items, mod } = attackItems(modes);
    return { ...bound, system: { ...bound.system, ...(mod ? { damage: damageTotal(mod) } : {}) }, items: [...bound.items, ...items] };
  }
  if (String(s.damage ?? "").includes("/")) noteBlank(String(node.name), "the block lists several attacks and states none by position, only the first is made");
  // One weapon item when the attack and dice damage parse; a "by weapon ±N"
  // damage is the creature's modifier (`damage.mod`, as in `bindMonster`).
  const m = /^\s*\d*\s*\(?\s*([A-Za-z][A-Za-z' -]*)\)?/.exec(String(s.attacks ?? ""));
  const lift = splitWeaponModifier(s.damage);
  if (lift?.mod) bound.system.damage = damageTotal(lift.mod);
  const dmg = lift?.formula ?? diceOf(s.damage);
  if (m && dmg) {
    bound.items = [
      ...(bound.items ?? []),
      weaponPayload(capitalize(m[1].trim()), dmg, { naturalWeapon: stemNw(m[1]) }),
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
  if (Number.isInteger(sl.hp)) system.hp = { value: sl.hp, max: sl.hp, hd: diceOfLine(sl) };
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
  // Hit dice with no hit points printed give the average of the dice, by `statScalars`' rule.
  if (!system.hp && sl.hd && !gone("hp") && !gone("hd")) {
    const fromHd = statScalars({ hitDice: sl.hd }).system.hp;
    if (fromHd) system.hp = fromHd;
  }
  // Read hit dice beside unread hit points still give the dice, and no hit points.
  if (!system.hp && sl.hd && gone("hp") && !gone("hd")) {
    const hd = statScalars({ hitDice: sl.hd }).system.hp?.hd;
    if (hd) system.hp = { hd };
  }
  // A line that prints no throw takes the row its Hit Dice stand on in the imported ladder.
  if (sl.atk?.throw != null) system.attack = { throw: sl.atk.throw };
  else if (!gone("hd")) Object.assign(system, ladderAttack(ratingOfLine(sl)));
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
  if (sl.atks?.length) {
    items.push(...routineWeapons(sl, gone("atk"), lift));
    // A creature modifier lifted from the line's own damage clause is core's addition to each routine's die.
    takeBackWeaponModifier(items, lift?.mod);
  } else items.push(...soleWeapon(sl, lift));
  // Targets the import holds nothing for (an abbreviation no class owns, a class not imported) are left unwritten and listed unread.
  const statline = system.saves || gone("save") ? sl : { ...sl, unread: [...unread, "save"] };
  // The items are the import's own, stamped so a repair replaces them and keeps any a Judge added.
  const extras = {
    ...(gone("hd") ? {} : statExtras({ hitDice: ratingOfLine(sl) })),
    ...(savedAs.saveAs && !gone("save") ? { saveAs: savedAs.saveAs } : {}),
  };
  return { system, items: items.map(asMinted), statline, extras };
}
