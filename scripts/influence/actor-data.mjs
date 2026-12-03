/* global game */
/**
 * Reads auto-populatable values from the influencing actor and the targeted
 * token's actor, using only public ACKS data paths (no system internals).
 */
import { AGING_PAGE, BEWITCH_PAGE, BRIBE_CRIME_PAGE, CHANGE_KEY_FAMILY, henchmanMonthlyWage, INFLUENCE_DOC, INFLUENCE_MODIFIERS, MODULE_ID, TONE_PAGES } from "./constants.mjs";
import { ageRow, printedFigure, printedQuantity } from "./printed.mjs";
import { meetsQuantity } from "../lib/tables.mjs";
import { inferRace, optionalRuleEnabled, parseKindList } from "./racial.mjs";
// Ability mod and level-or-HD read once from the lib subsystem (the
// henchmen feature reads the same schema).
import { abilityMod, hitDiceOrLevel, inService } from "../lib/actor-read.mjs";
import { abilityRank, answersTo } from "../lib/capabilities.mjs";
import { CAPABILITY_PREFIX, ITEM_TYPE, alignmentKey, slug } from "../lib/vocab.mjs";

const GENERIC_IMG = "icons/svg/mystery-man.svg";

/**
 * Alignment enum: law, chaos, neutral; anything else (blank/unknown) → other.
 */
export const ALIGNMENT = Object.freeze({ LAW: "law", CHAOS: "chaos", NEUTRAL: "neutral", OTHER: "other" });

/** The `ALIGNMENT` value of each lib alignment key. */
const FROM_LIB_KEY = Object.freeze({ lawful: ALIGNMENT.LAW, chaotic: ALIGNMENT.CHAOS, neutral: ALIGNMENT.NEUTRAL });

/** Returns the `ALIGNMENT` value for a free-text alignment; lib's `alignmentKey` reads it. */
export function classifyAlignment(value) {
  return FROM_LIB_KEY[alignmentKey(value)] ?? ALIGNMENT.OTHER;
}

/**
 * This module's alignment tokens → the lib subsystem's (`lawful`/`neutral`/
 * `chaotic`, which the monsters feature and the importer already use). See
 * docs/influence/DECISIONS.md, "Alignment is translated at the boundary, not
 * renamed". Unknown/"other" maps to null, which `scopeApplies` treats as
 * undetermined.
 */
const LIB_ALIGNMENT = Object.freeze({
  [ALIGNMENT.LAW]: "lawful",
  law: "lawful",
  lawful: "lawful",
  [ALIGNMENT.CHAOS]: "chaotic",
  chaos: "chaotic",
  chaotic: "chaotic",
  [ALIGNMENT.NEUTRAL]: "neutral",
  neutral: "neutral",
});

/** Returns the lib subsystem's alignment token for a value, or null when it is not one. */
export const toLibAlignment = (value) => LIB_ALIGNMENT[String(value ?? "").toLowerCase()] ?? null;


/**
 * Diplomacy alignment direction: 1 when the two alignments match (same
 * L/N/C), -1 when they are opposed (Law vs Chaos), 0 otherwise (a Neutral
 * mixed with a non-matching alignment). The row maps it to a rung (`autoRung`)
 * worth the page's figure. Always overridable in the form.
 */
function alignmentModifier(charActor, targetActor) {
  if (!charActor || !targetActor) return 0;
  const c = classifyAlignment(charActor.system?.details?.alignment);
  const t = classifyAlignment(targetActor.system?.details?.alignment);
  // Unknown/undefined alignment can't establish a match or mismatch.
  if (c === ALIGNMENT.OTHER || t === ALIGNMENT.OTHER) return 0;
  if (c === t) return 1;
  if ((c === ALIGNMENT.LAW && t === ALIGNMENT.CHAOS) || (c === ALIGNMENT.CHAOS && t === ALIGNMENT.LAW)) return -1;
  return 0;
}

/** The capability token a proficiency's name spells (`lib/capabilities.mjs`'s default for a name). */
const capabilityOf = (name) => `${CAPABILITY_PREFIX}${slug(name)}`;

/**
 * How each proficiency is recognised on an actor's `ability` items: any of
 * `tokens` (an imported or renamed item that provides the capability) or the
 * `name` pattern (a hand-made item, or core's own). `lib/capabilities.mjs`'s
 * `answersTo` reads both.
 */
const PROFICIENCY_MATCHERS = Object.freeze({
  diplomacy: { tokens: [capabilityOf("Diplomacy")], name: /^diplomacy$/i },
  intimidation: { tokens: [capabilityOf("Intimidation")], name: /^intimidat/i },
  seduction: { tokens: [capabilityOf("Seduction")], name: /^seduction$/i },
  mysticAura: { tokens: [capabilityOf("Mystic Aura")], name: /^mystic\s*aura$/i },
  performanceArt: { tokens: [capabilityOf("Performance"), capabilityOf("Art")], name: /^(performance|art)\b/i },
  // Situational proficiencies (offered only when present).
  beastFriendship: { tokens: [capabilityOf("Beast Friendship")], name: /^beast\s*friendship/i },
  animalHusbandry: { tokens: [capabilityOf("Animal Husbandry")], name: /^animal\s*husbandry/i },
  folkways: { tokens: [capabilityOf("Folkways")], name: /^folkways/i },
});

/**
 * The `ability` items backing each proficiency, as item ids — the one walk of
 * PROFICIENCY_MATCHERS, so the vocabulary is defined and applied once. An item
 * counts by capability or by name, and gear never does.
 * @param {Actor|null} actor
 * @param {Iterable<string>} [keys]  which proficiencies to look for
 * @returns {Record<string, string[]>} proficiency key → matching item ids
 */
export function getProficiencyItems(actor, keys = Object.keys(PROFICIENCY_MATCHERS)) {
  const found = {};
  for (const key of keys) if (PROFICIENCY_MATCHERS[key]) found[key] = [];
  if (!actor?.items) return found;
  for (const item of actor.items) {
    if (item.type !== ITEM_TYPE.ability) continue;
    for (const [key, ids] of Object.entries(found)) {
      const { tokens, name } = PROFICIENCY_MATCHERS[key];
      if (tokens.some((token) => answersTo(item, token, name))) ids.push(item.id);
    }
  }
  return found;
}

/**
 * Detect which reaction-relevant proficiencies the actor possesses. Bribery is
 * read by `lib/capabilities.mjs` like the hiring window's, so a renamed import
 * and core's own proficiency count and gear named like it does not.
 * @returns {Record<string, boolean>}
 */
export function getProficiencies(actor) {
  const found = {};
  for (const [key, ids] of Object.entries(getProficiencyItems(actor))) found[key] = ids.length > 0;
  found.bribery = abilityRank(actor, "Bribery") > 0;
  return found;
}

/**
 * Item ids already spoken for by a static proficiency checkbox in `groups`,
 * so the same item's effect model does not add a second row for it. See
 * docs/influence/DECISIONS.md, "A proficiency row wins over the same item's
 * effects". Read from the rows a page actually renders, never from the
 * matcher list, so a proficiency with no row on this page is left alone
 * rather than claimed with nothing to be claimed for.
 *
 * A power standing in for a proficiency (`actsAs`) fills that same checkbox
 * and is claimed with it; only the core four can be stood in for. See "A
 * stand-in power is claimed by the box it fills, and named once".
 *
 * @param {Actor|null} actor
 * @param {Array} groups  the page's own modifier groups, before effect rows join them
 * @returns {Set<string>}
 */
export function itemsWithProficiencyRows(actor, groups) {
  const keys = [];
  for (const group of groups ?? []) {
    for (const mod of group.mods ?? []) {
      if (mod.heldFrom) keys.push(mod.heldFrom);
      else if ((mod.type === "check" || mod.type === "held") && mod.auto?.startsWith("prof:")) keys.push(mod.auto.slice(5));
    }
  }
  if (!keys.length) return new Set();
  const claimed = new Set(Object.values(getProficiencyItems(actor, keys)).flat());
  const actsAs = getActsAsPowers(actor);
  for (const key of keys) {
    if (CORE_PROFS.includes(key) && actsAs[key]?.itemId) claimed.add(actsAs[key].itemId);
  }
  return claimed;
}

/**
 * The actor's HD (monsters, as the lib reads a creature's Hit Dice) or class
 * level (characters), used for the bribe fee.
 */
export const getActorHD = hitDiceOrLevel;

/** Henchman monthly wage (gp) for a given HD/level, or null when the printed
 *  ladder has not been imported — the fee is then left for the Judge to name. */
export const monthlyWageForHD = (hd) => henchmanMonthlyWage(hd);

/** The first currently-targeted token's actor, if any. */
export function getTargetActor() {
  const targets = game.user?.targets ? Array.from(game.user.targets) : [];
  return targets[0]?.actor ?? null;
}

/**
 * The target a roller opens with: the one the caller names, else the actor of
 * the first targeted token, and never the influencer themselves (a
 * self-targeted token leaves the two sides distinct). The opener hands this
 * to the modifier hook and the app alike, so a listener and the page agree
 * on who is across the table.
 * @param {Actor|null} actor the influencer
 * @param {Actor|null} [named] the caller's own target
 * @returns {Actor|null}
 */
export function openingTarget(actor, named = null) {
  const target = named ?? getTargetActor();
  return target && target !== actor ? target : null;
}

/**
 * Portraits/names for the influencer and target sides.
 * @param {Actor|null} actor    the influencing actor
 * @param {Actor|null} targetActor  the targeted actor
 */
export function resolveParties(actor, targetActor) {
  const influencer = actor
    ? { name: actor.name, img: actor.img || GENERIC_IMG }
    : { name: "Influencer", img: GENERIC_IMG };
  const target = targetActor
    ? { name: targetActor.name, img: targetActor.img || GENERIC_IMG }
    : { name: "Target", img: GENERIC_IMG };
  return { influencer, target };
}

/**
 * The morale a creature rolls on. A group actor has no single score: it rolls
 * on its command morale (leader and officer), with its troop type's base
 * added when the group is one stack and so has one base to add. A hireling in
 * service rolls on the effective morale the henchmen feature answers (the
 * sheet's score with the record's permanents and the employer's powers), read
 * through the api at call time so this feature never imports that one. Anything
 * else reads the sheet's own score, which core's schema holds to its type's range.
 */
export function moraleRatingOf(actor) {
  const system = actor?.system;
  if (!system) return 0;
  if (typeof system.unitMoraleOf === "function") {
    const stacks = Array.isArray(system.stacks) ? system.stacks : [];
    return Number(stacks.length === 1 ? system.unitMoraleOf(stacks[0]) : system.commandMorale) || 0;
  }
  const effective = globalThis.acksExtras?.henchmen?.effectiveMoraleFor;
  if (typeof effective === "function" && inService(actor)) return Number(effective(actor)) || 0;
  return Number(system.details?.morale ?? 0);
}

/** The four hardcoded core proficiencies a power may stand in for (`actsAs`). */
const CORE_PROFS = ["diplomacy", "intimidation", "seduction", "mysticAura"];

/**
 * Compute the raw context values used to resolve every `auto` modifier source.
 * A power that `actsAs` a core proficiency makes that proficiency count as present.
 */
function buildContext(actor, targetActor) {
  const profs = { ...getProficiencies(actor) };
  const actsAs = getActsAsPowers(actor);
  for (const k of CORE_PROFS) if (actsAs[k]) profs[k] = true;
  return {
    cha: actor ? abilityMod(actor, "cha") : 0,
    targetWill: targetActor ? abilityMod(targetActor, "wis") : 0,
    // Intimidation and the morale pages read the target's morale; the field
    // stays editable as a manual override.
    targetMorale: moraleRatingOf(targetActor),
    alignment: alignmentModifier(actor, targetActor),
    levelGap: levelGapOf(actor, targetActor),
    age: ageModifier(actor, targetActor),
    socialRank: socialRankModifier(actor, targetActor),
    profs,
  };
}

/**
 * Social status for Seduction: how many rungs the character stands ABOVE the
 * target, or 0 when level with or below — the row prices higher status and
 * says nothing about lower. Undefined, and so skipped, when either rank is
 * unknown: the rank is a fact the henchmen feature's chain answers
 * (`facts.getSocialRank`, read through the api at call time so this feature
 * never imports that one), and a status nobody has stated is not zero.
 */
function socialRankModifier(charActor, targetActor) {
  const read = globalThis.acksExtras?.henchmen?.facts?.getSocialRank;
  if (typeof read !== "function" || !charActor || !targetActor) return undefined;
  const mine = read(charActor)?.rank;
  const theirs = read(targetActor)?.rank;
  if (!Number.isFinite(mine) || !Number.isFinite(theirs)) return undefined;
  return Math.max(0, mine - theirs);
}

/**
 * The level/HD difference between the two, character minus target, using class
 * level for characters and HD for monsters; null when either side is missing.
 * Whether it is a gap is the page's threshold, applied in `levelGapDirection`.
 */
function levelGapOf(charActor, targetActor) {
  if (!charActor || !targetActor) return null;
  return getActorHD(charActor) - getActorHD(targetActor);
}

/**
 * The direction a level difference points on a page: 1 when the character is
 * ahead by at least the page's threshold, -1 when behind by it, 0 otherwise.
 * Undefined when the page's threshold is not imported, so the row is left
 * untouched rather than answered from a figure of this file.
 * @param {number|null} diff character level minus target level
 * @param {object|null} thresholdQuantity the page's printed threshold
 */
function levelGapDirection(diff, thresholdQuantity) {
  if (!thresholdQuantity) return undefined;
  if (diff === null) return 0;
  if (meetsQuantity(thresholdQuantity, diff)) return 1;
  if (meetsQuantity(thresholdQuantity, -diff)) return -1;
  return 0;
}

/* -------------------------------------------- */
/*  Age (Character Aging table, RR)             */
/* -------------------------------------------- */

// The five age categories in the order the table prints them. The years each
// race's categories span are the page's (`ageRow`), never this file's.
const AGE_CATEGORIES = Object.freeze(["youth", "adult", "middleAged", "old", "ancient"]);

/** The category an unstated age is taken to be in: Adult. */
const UNSTATED_AGE_CATEGORY = 1;

/**
 * The age-category index (0 = Youth … 4 = Ancient) for an actor, read off the
 * imported Character Aging table: the last category whose first year the
 * actor has reached. A race the table has no row for counts as human. Null
 * when the table is not imported.
 */
export function ageCategoryIndex(actor) {
  const race = inferRace(actor);
  const row = ageRow(AGING_PAGE.table, race, INFLUENCE_DOC) ?? ageRow(AGING_PAGE.table, "human", INFLUENCE_DOC);
  if (!row) return null;
  const age = Number(actor?.system?.details?.age);
  if (!Number.isFinite(age)) return UNSTATED_AGE_CATEGORY;
  const firsts = AGE_CATEGORIES.map((key) => (Array.isArray(row[key]) ? Number(row[key][0]) : NaN));
  if (!firsts.some(Number.isFinite)) return null;
  let idx = 0;
  firsts.forEach((first, i) => {
    if (Number.isFinite(first) && age >= first) idx = i;
  });
  return idx;
}

/**
 * The age categories between the two for Seduction: the count the row's
 * per-category figure is owed for. Defaults to the common case that targets
 * prefer youthful mates, so a younger character counts positive. The GM flips
 * the sign when the target prefers mature mates. Undefined, and so left
 * unfilled, while the aging table is not imported.
 */
function ageModifier(charActor, targetActor) {
  if (!charActor || !targetActor) return 0;
  const mine = ageCategoryIndex(charActor);
  const theirs = ageCategoryIndex(targetActor);
  if (mine === null || theirs === null) return undefined;
  // The table's Ancient category is outside the Youth to Old range the row counts.
  const oldest = AGE_CATEGORIES.indexOf("old");
  return Math.min(oldest, theirs) - Math.min(oldest, mine); // + when the character is the younger category
}

/**
 * The roll total that bewitches the subject of a Mystic Aura, or null when the
 * page's figure is not imported (RR 115).
 */
export function bewitchMark() {
  return printedFigure(BEWITCH_PAGE.table, "at", INFLUENCE_DOC);
}

/**
 * The unmodified roll that marks a proficient briber's offer as chargeable,
 * or null when the page's figure is not imported (RR 287).
 */
export function bribeCrimeMark() {
  return printedFigure(BRIBE_CRIME_PAGE.table, "natural", INFLUENCE_DOC);
}

/**
 * Resolve a single `auto` source string to its value. `levelGap` answers a
 * direction by the page's threshold (`tableId`, the tone's table of the
 * `influence` document, through the row's `autoThreshold`).
 */
function resolveAutoValue(source, ctx, mod = {}, tableId = null) {
  if (source === "cha") return ctx.cha;
  if (source === "targetWill") return ctx.targetWill;
  if (source === "targetMorale") return ctx.targetMorale;
  if (source === "alignment") return ctx.alignment;
  if (source === "levelGap") {
    return levelGapDirection(ctx.levelGap, tableId && mod.autoThreshold ? printedQuantity(tableId, mod.autoThreshold, INFLUENCE_DOC) : null);
  }
  if (source === "age") return ctx.age;
  if (source === "socialRank") return ctx.socialRank;
  if (source.startsWith("prof:")) return Boolean(ctx.profs[source.slice(5)]);
  // Caller-supplied values (external modes): api.open(actor, {mode, ctx}).
  if (source.startsWith("ctx:")) {
    const value = ctx.external?.[source.slice(4)];
    return value === undefined ? 0 : Number(value) || 0;
  }
  return undefined;
}

/**
 * What an auto direction fills a row with: a `select` takes the option of the
 * rung its direction names (`autoRung`), a typed row takes the page's figure
 * for that direction (`autoFigures`), and any other row takes the value as
 * resolved. A direction of 0, or a rung or figure the import did not read,
 * leaves the row at 0.
 */
function autoOutcome(mod, resolved, tableId) {
  if (!mod.autoRung && !mod.autoFigures) return resolved;
  const direction = String(Math.sign(Number(resolved)));
  if (direction === "0") return 0;
  if (mod.autoRung) {
    const at = (mod.options ?? []).findIndex((o) => o.rung === mod.autoRung[direction]);
    return Math.max(0, at);
  }
  return printedFigure(tableId, mod.autoFigures[direction], INFLUENCE_DOC) ?? 0;
}

/**
 * Build the per-tone default modifier values. Auto fields get detected values;
 * effect-granted fields use their declared default; everything else gets its
 * neutral default (false for checks, 0 otherwise).
 * @param {Actor|null} actor
 * @param {Actor|null} targetActor
 * @param {Record<string, Array>} modConfig  per-tone groups (static + effects)
 * @param {Record<string, unknown>|null} [external] the caller's own context bag
 *   (`api.open(actor, {mode, ctx})`), for facts that live on neither actor. An
 *   `auto` source spelled `ctx:<key>` reads it and coerces to a number, so an
 *   absent key scores 0 rather than breaking the tone. No shipped caller passes
 *   one — it is the seam external modes resolve against.
 * @returns {{[tone:string]: {[key:string]: (number|boolean)}}}
 */
export function computeDefaults(actor, targetActor, modConfig = INFLUENCE_MODIFIERS, external = null) {
  const ctx = buildContext(actor, targetActor);
  ctx.external = external ?? {};
  const defaults = {};
  for (const [tone, groups] of Object.entries(modConfig)) {
    defaults[tone] = {};
    const tableId = TONE_PAGES[tone]?.table ?? null;
    // Exclusive sets: the FIRST auto-detected member wins, the rest stay off.
    // Without this a character holding all three tone proficiencies would
    // auto-populate every one of them on a page that shows them together.
    const claimed = new Set();
    for (const group of groups) {
      for (const mod of group.mods) {
        let value = mod.type === "check" ? false : 0;
        if (mod.disabled) {
          // A figure not imported: nothing to pre-fill, nothing to count.
        } else if (mod.auto) {
          const resolved = resolveAutoValue(mod.auto, ctx, mod, tableId);
          if (resolved !== undefined) value = autoOutcome(mod, resolved, tableId);
        } else if (Object.hasOwn(mod, "default")) {
          value = mod.default;
        }
        if (mod.exclusive && value) {
          if (claimed.has(mod.exclusive)) value = false;
          else claimed.add(mod.exclusive);
        }
        defaults[tone][mod.key] = value;
      }
    }
  }
  return defaults;
}

/**
 * The other members of `key`'s exclusive set, so ticking one can clear them.
 * @param {Array} groups  the rendered groups for the active tone/page
 * @param {string} key    the modifier key just switched on
 * @returns {string[]}
 */
export function exclusivePeers(groups, key) {
  const all = (groups ?? []).flatMap((g) => g.mods ?? []);
  const set = all.find((m) => m.key === key)?.exclusive;
  if (!set) return [];
  return all.filter((m) => m.exclusive === set && m.key !== key).map((m) => m.key);
}

/**
 * Scan an actor's active effects for social-roll modifiers (see
 * CHANGE_KEY_FAMILY). Returns a flat list carrying each change's roll family;
 * the app groups them per tone and filters them per page.
 * @returns {Array<{id:string,itemId:string|null,label:string,value:number,family:string,situational:boolean,tones:string[]}>}
 */
export function getEffectReactionMods(actor) {
  if (!actor) return [];
  const out = [];
  const effects = actor.appliedEffects ?? actor.effects ?? [];
  let idx = 0;
  for (const effect of effects) {
    if (effect.disabled) continue;
    const f = effect.flags?.[MODULE_ID] ?? {};
    // Effects tied to an optional rule (e.g. BTA dwarven caste) obey its setting.
    if (f.optionalRule && !optionalRuleEnabled(f.optionalRule)) {
      idx++;
      continue;
    }
    // The item this effect rides, which is the unit a claim is made against
    // (see itemsWithProficiencyRows). An effect written straight onto the actor
    // has no item and so is nobody's second voice.
    const itemId = effect.parent?.documentName === "Item" ? effect.parent.id : null;
    let ci = 0;
    for (const change of effect.changes ?? []) {
      // Which family of 2d6 social roll this change feeds (reaction/loyalty/
      // morale). One effect may carry several — that is how Inhumanity spans
      // all three without becoming three items to keep in sync.
      const family = CHANGE_KEY_FAMILY[change.key];
      // Effects that stand in for a core proficiency are handled by getActsAsPowers.
      if (family && !f.actsAs) {
        const value = Number(change.value) || 0;
        if (value) {
          // `tone` may be "all", a single tone, an array, or a comma-separated list.
          const raw = f.tone ?? "all";
          const tones = (Array.isArray(raw) ? raw : String(raw).split(","))
            .map((t) => String(t).trim().toLowerCase())
            .filter(Boolean);
          // Translates this module's own flag vocabulary into the lib
          // subsystem's, so both effect sources reach scopeApplies() in one
          // shape. `alignmentSign` and `alignmentOnly` are the same axis with
          // different modes.
          const vs = f.vs ? parseKindList(f.vs) : null;
          const signed = f.alignmentSign ? String(f.alignmentSign).toLowerCase() : null;
          const gated = f.alignmentOnly ? String(f.alignmentOnly).toLowerCase() : null;
          out.push({
            id: `eff:${effect.id ?? idx}:${ci}`,
            itemId,
            label: f.label || effect.name || "Effect",
            value,
            family,
            appliesTo: "self",
            situational: f.situational !== false,
            vsKinds: vs?.length ? vs : [],
            vsAlignment: toLibAlignment(signed ?? gated),
            vsAlignmentMode: signed ? "sign" : "gate",
            // "all" is the absence of a tone restriction, which lib spells as
            // an empty list rather than a magic token.
            tones: tones.length && !tones.includes("all") ? tones : [],
            optionalRule: f.optionalRule ? String(f.optionalRule) : null,
            // A bewitching source: the total that bewitches is the Mystic Aura
            // page's (`bewitchMark`), not a figure of the effect.
            bewitching: f.bewitched === true,
            kickerAt: null,
            kickerNote: "",
            unaudited: false,
            source: "activeEffect",
          });
        }
      }
      ci++;
    }
    idx++;
  }
  return out;
}

/**
 * The effect-sourced rows one page offers, from the whole set an actor
 * supplies: matching roll family, applying to self, not already claimed by a
 * static proficiency row (`itemsWithProficiencyRows`), and matching the
 * page's tone when it has one. See docs/influence/DECISIONS.md, "A tone
 * mismatch is filtered at the page, not in scopeApplies".
 *
 * @param {Array} mods  rows in the shared modifier shape
 * @param {{family:string, tone?:string|null, claimed?:Set<string>}} page
 * @returns {Array}
 */
export function effectRowsForPage(mods, { family, tone = null, claimed = new Set() }) {
  return mods.filter(
    (m) =>
      m.family === family &&
      m.appliesTo === "self" &&
      !claimed.has(m.itemId) &&
      (!tone || !m.tones.length || m.tones.includes(tone)),
  );
}

/**
 * A page's `held` rows as the rows the roller runs. Each is the box of one
 * proficiency, filled by the roller's own item for it or by a power standing
 * in for it (`actsAs`), and is worth that item's figure for the page's roll
 * family: its Active Effect's where one speaks, else what the importer located
 * on its page. No figure is this repo's:
 *
 *  - nothing fills the box: the row is not drawn, since only a roller who
 *    holds the proficiency brings it to the throw;
 *  - the filling item carries no figure: a `signed` field flagged `unvalued`,
 *    which the Judge types;
 *  - an unaudited figure, or one its source marks situational: a check that
 *    is offered and never pre-ticked.
 *
 * Every other row passes through. A resolved row names its proficiency in
 * `heldFrom`, so `itemsWithProficiencyRows` claims its item.
 * @param {Array<{group: string, mods: object[]}>} groups the page's rows, after `modeRows`
 * @param {Actor|null} actor the roller, whose items fill the boxes
 * @param {Array} rollerMods the roller's effect rows in the shared shape
 * @param {string} family the page's roll family
 * @returns {{groups: Array<{group: string, mods: object[]}>, claimed: Set<string>}}
 *   `claimed`: every item a drawn row speaks for
 */
export function resolveHeldRows(groups, actor, rollerMods, family) {
  const claimed = new Set();
  const profOf = (mod) => (mod.type === "held" && mod.auto?.startsWith("prof:") ? mod.auto.slice(5) : null);
  const keys = (groups ?? []).flatMap((g) => g.mods ?? []).map(profOf).filter(Boolean);
  if (!keys.length) return { groups, claimed };
  const items = getProficiencyItems(actor, keys);
  const actsAs = getActsAsPowers(actor);
  // The item's own Active Effect speaks first, as everywhere on this page.
  const figureOf = (itemId) => {
    const rows = (rollerMods ?? []).filter((m) => m.itemId === itemId && m.family === family && m.appliesTo === "self");
    return rows.find((m) => m.source !== "ability") ?? rows[0] ?? null;
  };
  const resolve = (mod) => {
    const prof = profOf(mod);
    if (!prof) return mod;
    const standIn = CORE_PROFS.includes(prof) ? actsAs[prof] : null;
    const itemId = items[prof]?.[0] ?? standIn?.itemId ?? null;
    if (!itemId && !standIn) return null;
    if (itemId) claimed.add(itemId);
    const source = itemId ? figureOf(itemId) : null;
    const row = { key: mod.key, label: mod.label, heldFrom: prof, ...(mod.actsAs ? { actsAs: true } : {}) };
    if (!source) return { ...row, type: "signed", unvalued: true };
    return {
      ...row,
      type: "check",
      value: source.value,
      showFigure: true,
      ...(mod.exclusive ? { exclusive: mod.exclusive } : {}),
      ...(source.unaudited ? { unaudited: true } : {}),
      ...(source.unaudited || source.situational ? { default: false } : { auto: mod.auto }),
    };
  };
  return { groups: groups.map((g) => ({ ...g, mods: (g.mods ?? []).map(resolve).filter(Boolean) })), claimed };
}

/**
 * The effect rows an opener hands a page in `ctx.offeredModifiers`, for
 * effects this feature's change keys do not carry, in the shared modifier
 * shape. They are ticked as the page's own are: pre-ticked only when neither
 * situational nor unaudited. A row naming an `itemId` is that item's Active
 * Effect, so the item's own page value stands aside for it. A row worth 0 is
 * dropped.
 * @param {Array<{id?: string, label?: string, value?: number, situational?: boolean, unaudited?: boolean, itemId?: string}>} rows
 * @param {string} family the page's roll family
 * @returns {Array}
 */
export function offeredEffectRows(rows, family) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  rows.forEach((row, i) => {
    const value = Number(row?.value) || 0;
    if (!value) return;
    out.push({
      id: `offer:${row.id ?? i}`,
      itemId: row.itemId ?? null,
      label: String(row.label ?? "external"),
      value,
      family,
      appliesTo: "self",
      situational: Boolean(row.situational),
      vsKinds: [],
      vsAlignment: null,
      vsAlignmentMode: "gate",
      tones: [],
      optionalRule: null,
      kickerAt: null,
      kickerNote: "",
      unaudited: Boolean(row.unaudited),
      source: "offered",
    });
  });
  return out;
}

/**
 * Powers whose effect declares `flags.acks-extras.actsAs: <coreProf>` — a
 * proficiency granted as a class power (non-stacking). Returns a map of core
 * proficiency key → the power that grants it: its `label` fills in / relabels
 * that prof's box, and its `itemId` is what claims the power for the box it
 * fills (see itemsWithProficiencyRows), so the power cannot also be counted as
 * a modifier of its own.
 * @returns {Record<string, {label: string, itemId: string|null}>}
 */
export function getActsAsPowers(actor) {
  const map = {};
  if (!actor) return map;
  const effects = actor.appliedEffects ?? actor.effects ?? [];
  for (const effect of effects) {
    if (effect.disabled) continue;
    const f = effect.flags?.[MODULE_ID];
    if (!f?.actsAs) continue;
    const key = String(f.actsAs);
    if (map[key]) continue;
    map[key] = {
      label: f.label || effect.name || key,
      itemId: effect.parent?.documentName === "Item" ? effect.parent.id : null,
    };
  }
  return map;
}

/** The set of modifier keys (per tone) that are auto-populated, for UI badges. */
export function autoKeysByTone() {
  const map = {};
  for (const [tone, groups] of Object.entries(INFLUENCE_MODIFIERS)) {
    map[tone] = new Set();
    for (const group of groups) {
      for (const mod of group.mods) {
        if (mod.auto) map[tone].add(mod.key);
      }
    }
  }
  return map;
}
