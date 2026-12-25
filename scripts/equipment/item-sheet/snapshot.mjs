/* global game, CONFIG */
/**
 * Reading an Item document into the plain snapshot the view-model consumes.
 *
 * This is the only file on the sheet that touches a document's fields, flags
 * and owner. Every read goes through the feature's own accessors — the
 * container record, the named-item record, the property layers, the gear
 * model — so the sheet shows what the rest of the module computes and never a
 * second reading of the same flag.
 */
import { MODULE_ID, ITEM_FLAGS, SHEET_FLAGS, LANG, EFFECT_DOMAINS, SETTINGS } from "../constants.mjs";
import { FLAG_GEAR } from "../../lib/constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { finesseTakes, finesseSizesImported } from "../attack-mods.mjs";
import { isDisguised, readiedWeaponData } from "../actions.mjs";
import { trueIdentityOf } from "../disguise-logic.mjs";
import { scavengedOf, itemLossAcOf, pristineOf, layerDeltas, priceInputsOf } from "../properties.mjs";
import { capacityTip } from "../printed-layers.mjs";
import { variationItemsOf, itemBaseType } from "../variation-items.mjs";
import { containerOf, isContainer, isLocked, canSeeInside } from "../containers.mjs";
import { isSpellbook, spellbookSpells, pagesUsed, pagesCapacity, spellbookFigureTip } from "../spellbook.mjs";
import * as named from "../overlays/named.mjs";
import { materialOf, itemLossFact, itemLossCite } from "../overlays/item-loss.mjs";
import { classifyWeapon, inferGear, isShield, isHelmet } from "../profiles.mjs";
import { wearLabel } from "../wear.mjs";
import { hasEffectFlag, stringFlagValue } from "../effects.mjs";
import { getLoadout } from "../loadout.mjs";
import { isWeaponProficient, weaponProficiencyDecided } from "../proficiency.mjs";
import { trainingProvenance, trainingClassItem } from "../../classes/training.mjs";
import { classForActor } from "../../classes/registry.mjs";
import { abilityGrants } from "../../lib/proficiency-strip.mjs";
import { isSilvered, platingOf } from "../silver.mjs";
import { shaftFact } from "../long-weapon.mjs";
import { ITEM_FLAG as MARKETS_FLAG } from "../../markets/constants.mjs";
import {
  isWearable, isWorn, wornSlotOf, sheathedSlotOf, capacityOf, contentsIn, contentsWeight6, siblingsOf, weight6Of, bundleSizeOf, isClothing, isAmmoItem, STONE,
  isCurrency, perStoneOf, systemCoinsPerStone, stackCountOf, gearOf, holdsGear, magicKnowledge, curseKnowledge, apparentValueOf, ownNameOf, madeName,
} from "../../lib/item-model.mjs";
import { coinTotalGC } from "../../lib/money-logic.mjs";
import { isStackable } from "../../lib/storage-logic.mjs";
import { countView } from "../../lib/stack-count.mjs";
import { lightControl, writesMagicLight } from "../../lib/light.mjs";
import { damageGlyphOf } from "../../lib/damage-type.mjs";
import { suppressedByWear, wearIsAsked, isMarkedCarried } from "../../lib/patches/worn-effects.mjs";
import { ITEM_TYPE, ACTOR_TYPE, WEAR_SLOTS } from "../../lib/vocab.mjs";
import { concealment } from "./view-model.mjs";
import { rollGroups } from "./rolls.mjs";
import { chartSnapshot, isChart } from "./chart.mjs";
import { splitFromOf, canSplit } from "./stack.mjs";
import { ACCEPT_KINDS, kindsOf, cleanAccepts } from "./accept-kinds.mjs";
import { priceViews } from "./price-ledger.mjs";
import { provisionView } from "./provision-fields.mjs";
import { poisonView, strikeView } from "./poison-fields.mjs";
import { chargesView } from "./charges-fields.mjs";
import { weatherView } from "./weather-fields.mjs";
import { implementSnapshot } from "./implement-set.mjs";
import { signed } from "./format.mjs";

const loc = makeLoc(LANG);

export { SHEET_FLAGS };

/** The form path of a currency's own rate — how many of it make a stone. */
export const PER_STONE_PATH = `flags.${MODULE_ID}.${FLAG_GEAR}.perStone`;

/** Short slot names for the rail cells. */
const SLOT_SHORT = Object.freeze({
  head: "Head", neck: "Neck", shoulders: "Back", body: "Body", worn: "Worn", belt: "Belt", ring: "Ring", hands: "Hand",
  feet: "Feet", mainHand: "Main", offHand: "Off", bothHands: "2H", back: "Back", strapped: "Slung",
});

/**
 * What the type cell draws. A weapon shows its real damage-type glyph (the
 * Acks Symbols font); everything else an icon Foundry already ships — the
 * core SVGs under `icons/svg/` or a Font Awesome glyph — so no mark on
 * the sheet is invented here.
 * @returns {{kind:"dmg"|"svg"|"fa", value:string}}
 */
function typeIconOf(item, baseType) {
  const svg = (name) => ({ kind: "svg", value: `icons/svg/${name}.svg` });
  const fa = (name) => ({ kind: "fa", value: `fa-solid ${name}` });
  if (item.type === ITEM_TYPE.weapon) {
    const glyph = damageGlyphOf(item);
    return glyph ? { kind: "dmg", value: glyph } : svg("sword");
  }
  if (item.type === ITEM_TYPE.armor) return isShield(item) ? svg("shield") : isHelmet(item) ? fa("fa-helmet-battle acks-extras-gi--crested-helmet") : fa("fa-vest acks-extras-gi--breastplate");
  if (item.type === ITEM_TYPE.money) return svg("coins");
  if (isSpellbook(item)) return svg("book");
  if (isChart(item)) return fa("fa-map");
  if (isContainer(item)) return svg("chest");
  if (/\bring\b/i.test(item.name ?? "")) return fa("fa-ring");
  switch (baseType) {
    case "clothing":
      return fa("fa-shirt");
    case "gem":
      return fa("fa-gem");
    case "food":
      return fa("fa-drumstick-bite");
    case "tradeGood":
      return fa("fa-boxes-stacked");
    case "coin":
      return svg("coins");
    default:
      return svg("item-bag");
  }
}

/** The type cell's two-to-four letter sub-label. */
function typeShortOf(item, baseType) {
  if (item.type === ITEM_TYPE.weapon) return "WPN";
  if (item.type === ITEM_TYPE.armor) return isShield(item) ? "SHD" : isHelmet(item) ? "HLM" : "ARM";
  if (item.type === ITEM_TYPE.money) return "MON";
  if (isSpellbook(item)) return "BOK";
  if (isChart(item)) return "MAP";
  if (isContainer(item)) return "BOX";
  return (baseType ?? "gear").slice(0, 3).toUpperCase();
}

/** Human-readable tags: the variations, the qualities, the base type. */
function tagsOf(item, { gm }) {
  const out = [];
  for (const [key, on] of Object.entries(item.system?.special ?? {})) if (on) out.push(game.i18n.localize(`ACKS.weapon.label.${key}`));
  for (const t of item.system?.customTags ?? []) if (String(t ?? "").trim()) out.push(String(t).trim());
  // Every variation's chip: the view-model takes a concealed one out for a seat that is not the Judge's,
  // one tag per name, so a quality tag of the same name stays. Taking it out here as well would take that tag.
  for (const v of variationItemsOf(item)) out.push(v.name);
  // A weapon's silver is a system special, tagged by the loop above; a plating is a variation, named by the one before it.
  if (item.type !== ITEM_TYPE.weapon && isSilvered(item) && !platingOf(item)) out.push(game.i18n.localize("ACKS-EQUIPMENT.props.silverYes"));
  if (named.isNamed(item) && gm) out.push(loc("itemSheet.tag.named"));
  return out;
}

/**
 * The tooltip of the Weapon Finesse Dexterity row: the pages of the figures the
 * finesse gate took as no refusal because it could not decide them, each page
 * once, joined with " · ". The list of sizes Weapon Finesse takes, when it is
 * not imported, cites its own page; a weapon whose size is unknown, or whose
 * trained-with state the grants cannot decide, cites the weapon grid's. Empty
 * where every figure was decided.
 * @param {Actor} actor the bearer
 * @param {object} profile the weapon's `classifyWeapon` profile
 * @param {object|null} loadout the bearer's loadout, null where it could not be computed
 */
function finesseUndecidedTip(actor, profile, loadout) {
  const pages = [];
  if (!finesseSizesImported(actor)) pages.push(loc("itemSheet.grant.finessePage"));
  if (profile.size == null || (Boolean(loadout) && !weaponProficiencyDecided(actor, profile))) pages.push(game.i18n.localize("ACKS-EQUIPMENT.props.weaponGridPage"));
  return pages.join(" · ");
}

/** The bearer's grants that touch this item: attributes, and the fighting style. */
function inheritedGrants(item, actor) {
  if (!actor || actor.type !== ACTOR_TYPE.character) return [];
  const out = [];
  const melee = item.type === ITEM_TYPE.weapon && (item.system?.melee ?? true);
  const missile = item.type === ITEM_TYPE.weapon && Boolean(item.system?.missile);
  const scores = actor.system?.scores ?? {};
  const str = Number(scores.str?.mod ?? 0);
  const dex = Number(scores.dex?.mod ?? 0);
  // One loadout read serves every row below that depends on the actor's
  // current equip state: which style is active, whether non-proficient use
  // has cancelled attribute bonuses, and (for melee) whether this weapon is
  // the proficient one the finesse gate requires.
  let loadout = null;
  if (item.type === ITEM_TYPE.weapon || item.type === ITEM_TYPE.armor) {
    try {
      loadout = getLoadout(actor);
    } catch {
      /* a loadout that cannot be computed grants nothing conditioned on it */
    }
  }
  if (melee) {
    const profile = classifyWeapon(item);
    const entry = loadout?.weapons?.find((w) => w.item?.id === item.id) ?? null;
    const usingNonProfWeapon = Boolean(loadout) && (entry ? !entry.proficient : !isWeaponProficient(actor, profile));
    // Mirrors roll-wrap.mjs's Weapon Finesse gate exactly: only while roll
    // automation is on to actually apply it, the weapon is proficiently and
    // properly equipped, its size is finesse-eligible, and an effect grants
    // the substitution — otherwise the attack throw is still keyed on STR.
    // `dex > str` is part of the gate, not a display nicety: the swap is the
    // character's election, so the roll only takes it when Dexterity is the
    // better of the two, and a ledger that named DEX any earlier would be
    // describing a throw the roll does not make.
    const finesse = Boolean(loadout) && game.settings.get(MODULE_ID, SETTINGS.ROLL_AUTOMATION)
      && !loadout.nonProficientUse && !usingNonProfWeapon && dex > str
      && finesseTakes(profile.size, actor) !== false && hasEffectFlag(actor, EFFECT_DOMAINS.FINESSE);
    // A figure the gate could not decide is taken as no refusal, and the row's
    // tooltip names the page each such figure is printed on.
    if (finesse && dex) out.push({ label: loc("itemSheet.grant.dexterity", { n: scores.dex?.value ?? "" }), detail: `${signed(dex)} ${loc("itemSheet.grant.attackMelee")}`, src: loc("itemSheet.src.attribute"), tip: finesseUndecidedTip(actor, profile, loadout) });
    else if (str) out.push({ label: loc("itemSheet.grant.strength", { n: scores.str?.value ?? "" }), detail: `${signed(str)} ${loc("itemSheet.grant.attackMelee")}`, src: loc("itemSheet.src.attribute") });

    // Mirrors roll-wrap.mjs's damage-attribute substitution: a domain-named
    // score stands in for Strength on the damage term when the actor
    // actually carries it and the weapon takes a damage bonus at all.
    let damageAttr = "str";
    if (!profile.special?.includes("noDamageBonus")) {
      const subAttr = stringFlagValue(actor, EFFECT_DOMAINS.DAMAGE_ATTRIBUTE);
      if (subAttr && scores[subAttr]?.mod != null) damageAttr = subAttr;
    }
    const damageMod = Number(scores[damageAttr]?.mod ?? 0);
    if (damageMod) {
      const label = damageAttr === "str" ? loc("itemSheet.grant.strength", { n: scores.str?.value ?? "" })
        : damageAttr === "dex" ? loc("itemSheet.grant.dexterity", { n: scores.dex?.value ?? "" })
          : loc("itemSheet.grant.attribute", { attr: game.i18n.localize(CONFIG.ACKS?.scores?.[damageAttr] ?? ""), n: scores[damageAttr]?.value ?? "" });
      out.push({ label, detail: `${signed(damageMod)} ${loc("itemSheet.grant.damageMelee")}`, src: loc("itemSheet.src.attribute") });
    }
  }
  if (missile && dex) out.push({ label: loc("itemSheet.grant.dexterity", { n: scores.dex?.value ?? "" }), detail: `${signed(dex)} ${loc("itemSheet.grant.attackMissile")}`, src: loc("itemSheet.src.attribute") });
  // effects.mjs's loadout AE subtracts this same DEX bonus back out under
  // nonProficientUse (RR p. 15: no attribute bonus to AC while so equipped),
  // so the ledger stops claiming a bonus that never reaches the actor's AC.
  if (item.type === ITEM_TYPE.armor && dex && !loadout?.nonProficientUse) out.push({ label: loc("itemSheet.grant.dexterity", { n: scores.dex?.value ?? "" }), detail: `${signed(dex)} ${loc("itemSheet.grant.ac")}`, src: loc("itemSheet.src.attribute") });
  if (item.type === ITEM_TYPE.weapon && loadout) {
    const entry = loadout.weapons?.find((w) => w.item?.id === item.id);
    if (entry && loadout.activeStyle) out.push(styleGrant(actor, loadout));
  }
  return out;
}

/** A style token folded to its comparison key: lowercase, letters only (the fold `loadout.mjs` trains by). */
const styleFold = (s) => String(s ?? "").toLowerCase().replaceAll(/[^a-z]/g, "");

/**
 * The Inherited row for the actor's active fighting style: the style's label,
 * whether it is trained, and what grants it. A class's training effect names
 * the class; an ability or any other effect or flag that trains the style takes
 * the Ability or Proficiency tag; an untrained style says no class grants it. A
 * trained style no effect names (the mandatory ones, or enforcement off) and a
 * class that cannot be named keep the plain "Class" tag.
 * @param {Actor} actor
 * @param {{activeStyle: string, styleProficient: boolean}} loadout the actor's `getLoadout`
 * @returns {{label: string, detail: string, src: string}}
 */
export function styleGrant(actor, loadout) {
  const label = loc("itemSheet.grant.style", { style: wearLabel(`style.${loadout.activeStyle}`) });
  if (!loadout.styleProficient) {
    return { label, detail: loc("itemSheet.grant.styleUntrained"), src: loc("itemSheet.src.noClass") };
  }
  const key = styleFold(loadout.activeStyle);
  // A token with a kind (`dual:specialized`) is a specialization, not the training.
  const granting = trainingProvenance(actor).styles.filter((c) => c.tokens.some((t) => !String(t).includes(":") && styleFold(t) === key));
  const by = (source) => granting.some((c) => c.source === source);
  let src;
  if (by("class")) src = trainingClassItem(actor)?.name || actor?.system?.details?.class || loc("itemSheet.src.class");
  // The gate's own reading of proficiency items, which also takes their synonyms.
  else if (by("ability") || abilityGrants(actor).styles.has(key)) src = loc("itemSheet.src.ability");
  else if (granting.length) src = loc("itemSheet.src.proficiency");
  else src = loc("itemSheet.src.class");
  return { label, detail: loc("itemSheet.grant.styleTrained"), src };
}

/**
 * The item's own Active Effects as ledger rows. A magic light's row also
 * carries `light`, the state tag and shutter control `lightControl` builds
 * (named for the item, never the effect), which the row's tag shows in place
 * of its "when". A transferred effect the wear rule holds back says "Not worn"
 * (`suppressedByWear`), and one marked as applying whatever the wear says
 * "While carried". `carriedOffered` is whether the wear rule would read the
 * effect, so the row offers the mark (`carried`) that exempts it; an item no
 * actor holds is asked as well. An effect that is disabled, or does not
 * transfer to the bearer, sheds nothing and has none; nor has an item no actor
 * carries, whose light is no one's to shine or shutter.
 */
function ownEffects(item) {
  const carried = item.parent?.documentName === "Actor";
  return [...(item.effects ?? [])].map((e) => ({
    id: e.id,
    label: e.name,
    detail: (e.changes ?? []).map((c) => `${c.key.replace(/^system\./, "")} ${c.value}`).join(" · ") || loc("itemSheet.effects.noChanges"),
    when: loc(
      e.disabled
        ? "itemSheet.effects.disabled"
        : e.transfer && isMarkedCarried(e)
          ? "itemSheet.effects.whileCarried"
          : suppressedByWear(e)
            ? "itemSheet.effects.notWorn"
            : e.transfer
              ? "itemSheet.effects.whileEquipped"
              : "itemSheet.effects.onItem",
    ),
    carriedOffered: wearIsAsked(e, { holderless: true }),
    carried: isMarkedCarried(e),
    light: carried && !e.disabled && e.transfer && writesMagicLight(e) ? lightControl(e, { name: item.name, bearer: item.parent?.name ?? "" }) : null,
  }));
}

/** The rate a coin declares for itself, or null when it leaves the weighing to the system. */
function declaredPerStone(item) {
  const rate = Number(gearOf(item).perStone);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/**
 * The price ledger's inputs, read from the layers. `seen` is the same ledger
 * over the variations that are not concealed, which is all a player's seat may
 * be shown; its "Set by hand" line stands only where the document's price
 * disagrees with the full ledger, so a price the concealed variation explains
 * never reads as a hand edit.
 */
function priceOf(item) {
  // Currency has no listed price to build on: it is worth its count at its
  // rate, and the ledger is that one line.
  if (isCurrency(item)) {
    const worth = coinTotalGC([item]);
    return { base: worth, lines: [{ key: "coin", label: loc("itemSheet.ledger.coin"), op: null, amount: worth, running: worth }], final: worth, apparent: null };
  }
  const inputs = priceInputsOf(item);
  const base = inputs.base;
  if (inputs.condition) inputs.condition.label ||= loc("itemSheet.ledger.condition");
  // The document's own price is the truth the ledger explains; when the two
  // disagree (a hand-edited cost with no layers) the document wins and the
  // ledger says so with a correction line.
  const { ledger, seenLedger, current, disagrees, seenFinal } = priceViews({ ...inputs, current: item.system?.cost == null ? null : Number(item.system.cost) });
  const linesOf = (l) => l.lines.map((line) => ({
    ...line,
    label: line.key === "listed" ? loc("itemSheet.ledger.listed") : line.label,
  }));
  const lines = linesOf(ledger);
  const seenLines = linesOf(seenLedger);
  if (disagrees) {
    const set = { key: "set", label: loc("itemSheet.ledger.set"), op: "set", amount: current, running: current };
    lines.push(set);
    seenLines.push({ ...set });
  }
  return {
    base,
    lines,
    final: current,
    // The ledger a seat that may not see the concealed variations reads: no line and no effect of one.
    seen: { lines: seenLines, final: seenFinal },
    apparent: apparentValueOf(item),
  };
}

/**
 * The Record list's Quantity field, the same entry for a weapon, a suit of
 * armour and gear. It edits the system's own `system.quantity`, whole numbers
 * from zero, and carries the band's tooltip, so Details and the title band
 * (`acksBandQty`, which the sheet writes only when it fired) show one value.
 */
const quantityField = (item) => ({
  name: "system.quantity", label: loc("itemSheet.field.quantity"), hint: loc("itemSheet.band.quantity"), type: "number", whole: true, value: stackCountOf(item) ?? 1, width: "xs",
});

/**
 * The core fields the sheet edits directly — what the type IS. Each descriptor
 * is `{name, label, type, value}` with an optional `width`, `hint` (the label's
 * tooltip), `placeholder`, `choices` (a select's), and `whole` (a number is a
 * count: `min="0" step="1"`, not any figure).
 */
export function recordOf(item) {
  const sys = item.system ?? {};
  const opt = (choices) => Object.entries(choices ?? {}).map(([value, label]) => ({ value, label: game.i18n.localize(label) }));
  switch (item.type) {
    case ITEM_TYPE.weapon:
      // Melee, missile and slow are not here: they are core's registered
      // qualities, and the Construction panel's Qualities strip writes the
      // field and the tag together (`construction-model.mjs` TAG_FIELDS).
      return [
        quantityField(item),
        { name: "system.damage.base.formula", label: loc("itemSheet.field.damage"), type: "text", value: sys.damage?.base?.formula ?? "", width: "sm" },
        { name: "system.damage.alternate.formula", label: loc("itemSheet.field.damageAlternate"), type: "text", value: sys.damage?.alternate?.formula ?? "", width: "sm" },
        { name: "system.bonus.attack", label: loc("itemSheet.field.bonus"), type: "number", value: sys.bonus?.attack ?? 0, width: "xs" },
        { name: "system.bonus.damage", label: loc("itemSheet.field.damageBonus"), type: "number", value: sys.bonus?.damage ?? 0, width: "xs" },
        { name: "system.range.short", label: loc("itemSheet.field.rangeShort"), type: "number", value: sys.range?.short ?? 0, width: "xs" },
        { name: "system.range.medium", label: loc("itemSheet.field.rangeMedium"), type: "number", value: sys.range?.medium ?? 0, width: "xs" },
        { name: "system.range.long", label: loc("itemSheet.field.rangeLong"), type: "number", value: sys.range?.long ?? 0, width: "xs" },
        { name: "system.save", label: loc("itemSheet.field.save"), type: "select", value: sys.save ?? "", choices: [{ value: "", label: "—" }, ...opt(CONFIG.ACKS?.saves_short)] },
      ];
    case ITEM_TYPE.armor:
      return [
        quantityField(item),
        { name: "system.ac.value", label: loc("itemSheet.field.ac"), type: "number", value: sys.ac?.value ?? 0, width: "xs" },
        { name: "system.type", label: loc("itemSheet.field.armorType"), type: "select", value: sys.type ?? "", choices: opt(CONFIG.ACKS?.armor) },
      ];
    case ITEM_TYPE.item:
      return [
        quantityField(item),
        // Silent at 1 on a single item — the ordinary case, and asking every
        // crowbar how big its bundle is would be noise. It appears wherever a
        // bundle can mean something: on a STACK, or on anything that already
        // declares one. A field a Judge cannot reach is a field nobody can
        // populate, so "hidden until set" is not an option on its own.
        ...(bundleSizeOf(item) > 1 || (stackCountOf(item) ?? 1) > 1
          ? [{ name: `flags.${MODULE_ID}.${FLAG_GEAR}.per`, label: loc("itemSheet.field.per"), hint: loc("itemSheet.field.perHint"), type: "number", value: bundleSizeOf(item), width: "xs" }]
          : []),
      ];
    case ITEM_TYPE.money:
      return [
        { name: "system.coppervalue", label: loc("itemSheet.field.copperValue"), type: "number", value: sys.coppervalue ?? 1, width: "xs" },
        { name: "system.quantity", label: loc("itemSheet.field.quantity"), type: "number", value: stackCountOf(item) ?? 0, width: "xs" },
        // Blank leaves the weighing to the system, whose own rate the
        // placeholder shows; a typed figure is this coin's alone.
        {
          name: PER_STONE_PATH, label: loc("itemSheet.field.perStone"), hint: loc("itemSheet.field.perStoneHint"), type: "number",
          value: declaredPerStone(item) ?? "", placeholder: systemCoinsPerStone() ?? "", width: "xs",
        },
      ];
    default:
      return [];
  }
}

/**
 * What stands behind the armour class line: the full figure, then each part
 * that lowers it, named. The scavenged condition and item loss are separate
 * layers, so each is a clause of its own; item loss carries the page its
 * armour class per stone was read from, or says it is set by hand.
 */
function acTipOf({ full, scavenged, lost }) {
  const parts = [loc("itemSheet.condition.acFull", { n: full })];
  if (scavenged) parts.push(loc("itemSheet.condition.acScavenged", { n: scavenged }));
  if (lost) parts.push(loc("itemSheet.condition.acItemLoss", { n: lost, cite: itemLossCite() ?? loc("itemLoss.byHand") }));
  return parts.join(" · ");
}

/** Condition, armour class now-of-full, material: the Durability tab's facts. */
export function conditionOf(item, container) {
  const physical = item.type === ITEM_TYPE.weapon || item.type === ITEM_TYPE.armor;
  const sc = scavengedOf(item);
  const material = item.getFlag(MODULE_ID, ITEM_FLAGS.MATERIAL) ?? null;
  const destroyed = Boolean(item.getFlag(MODULE_ID, SHEET_FLAGS.DESTROYED));
  const lockish = Boolean(container?.holds || container?.locked || container?.lockMod);
  if (!physical && !sc && !material && !destroyed && !lockish) return null;
  const lost = itemLossAcOf(item);
  const deltas = layerDeltas(item, { scavenged: null, itemLossAc: 0 });
  const base = pristineOf(item);
  const acNow = item.type === ITEM_TYPE.armor ? Number(item.system?.ac?.value ?? 0) : null;
  const acFull = item.type === ITEM_TYPE.armor ? Math.max(0, Number(base.ac ?? 0) + deltas.ac) : null;
  return {
    labels: sc?.labels ?? [],
    damaged: lost > 0 || (Boolean(sc) && ((sc.damage ?? 0) < 0 || (sc.attack ?? 0) < 0 || (sc.ac ?? 0) < 0 || (sc.encumbrance ?? 0) > 0 || Boolean(sc.breaks))),
    destroyed,
    material: materialOf(item),
    materialDeclared: Boolean(material),
    acNow,
    acFull,
    acTip: acNow === null ? null : acTipOf({ full: acFull, scavenged: Number(sc?.ac ?? 0), lost }),
    itemLossAc: lost,
    breaks: Boolean(sc?.breaks),
    shaft: shaftFact(item),
    notes: [...(sc?.notes ?? []), ...(sc?.cannotSneak ? [loc("itemSheet.condition.cannotSneak")] : [])],
    // Present only while the item-loss overlay is on, the way the spells tab is
    // present only on a caster.
    itemLoss: itemLossFact(item),
  };
}

/**
 * One row of a container's Contents list, its count drawn by the list rule
 * (`countView`): `stack` says whether the count shows, `face` is what it
 * reads (`×qty`, or `left/of` for a row a fill source counts) and `qtyTip`
 * names its source. `isGM` is the seat the row is drawn for, the current
 * user's by default: a fill hidden from a player's seat (`blindTo`) is drawn
 * as `×qty`, so a Judge previewing as a player passes false.
 * @param {Item|object} c the contained item
 * @param {{isGM?: boolean}} [seat]
 */
export function contentRowOf(c, { isGM = Boolean(game.user?.isGM) } = {}) {
  const { qty, stack, countTip, face } = countView(c, { fill: true, isGM });
  return {
    id: c.id,
    name: c.name,
    img: c.img,
    qty,
    stack,
    face,
    qtyTip: countTip,
    weight6: weight6Of(c),
  };
}

/** The container record as the sheet shows it, or null; `isGM` is the seat its Contents rows are drawn for. */
function containerSnapshot(item, { isGM }) {
  const rec = containerOf(item);
  const holds = isContainer(item);
  if (!holds && !rec) return null;
  const cap = capacityOf(item);
  const contents = contentsIn(item).filter((i) => !variationItemsOf(item).includes(i));
  // The same load `containerReport` shows: a container inside this one counts
  // with what it holds.
  const load6 = item.id ? contentsWeight6(siblingsOf(item), item.id) : 0;
  return {
    holds,
    // The gear flag's own declaration, which is all the Holds toggle writes;
    // a container record (a lock, a key) can make `holds` true without it.
    declared: holdsGear(item),
    capacityStone: cap,
    capacityStated: cap != null,
    capacityTip: capacityTip(item),
    cap6: cap === null ? null : cap * STONE,
    load6,
    locked: isLocked(item),
    lockOn: Boolean(rec?.locked),
    lockMod: Number(rec?.lockMod ?? 0) || 0,
    quality: rec?.quality ?? "",
    keys: Array.isArray(rec?.keys) ? rec.keys : [],
    fragile: Boolean(rec?.fragile),
    jammed: Boolean(rec?.jammed),
    accepts: cleanAccepts(rec?.accepts),
    refusal: rec?.refusal ?? "",
    canSee: canSeeInside(item),
    contents: canSeeInside(item)
      ? contents.map((c) => contentRowOf(c, { isGM }))
      : [],
  };
}

/** The spell book half of Contents, or null. */
function spellbookSnapshot(item) {
  if (!isSpellbook(item)) return null;
  const spells = spellbookSpells(item);
  return {
    count: spells.length,
    pagesUsed: pagesUsed(item),
    pagesCap: pagesCapacity(item),
    capTip: spellbookFigureTip("pages"),
    usedTip: game.i18n.localize("ACKS-EQUIPMENT.spellbook.tip.used"),
    spells,
  };
}

/** The named-item record as the Effects tab's "The Name" section wants it. */
function namedSnapshot(item, gm) {
  const rec = named.namedOf(item);
  if (!rec) return null;
  const bonuses = named.unlockedBonuses(item);
  const total = named.maxOf(item);
  const ladder = named.ladderOf(item);
  const full = { hit: 0, damage: 0, ac: 0, encumbrance: 0, power: 0 };
  for (const k of ladder) if (k in full) full[k] += 1;
  const cats = Object.entries(named.NAMED_CATEGORIES)
    .filter(([k]) => full[k] || bonuses[k])
    .map(([k, def]) => ({ key: k, label: game.i18n.localize(def.label), now: bonuses[k], full: full[k] }));
  return {
    given: rec.givenName ?? item.name,
    trueName: gm ? rec.trueName ?? "" : null,
    revealed: Boolean(rec.revealed),
    unlocked: named.unlockedCount(item),
    unlockedRaw: Number(rec.unlocked ?? 0),
    ladderText: ladder.join(","),
    total,
    cats,
    ladderSet: ladder.length > 0,
    automationOn: named.overlayEnabled(),
  };
}

/**
 * The snapshot's `magic` block. `known` is what a PLAYER may be told of the
 * item's magic, whoever is looking: a Judge previewing as a player reads the
 * same figure, and the view-model ignores it for a Judge. `detected` is the
 * Judge's mark itself, true when absent, for the Appearance tab's control.
 * `cursed` and `curseKnown` are the curse marks themselves, for the Judge's
 * controls and view; `curseShown` is what a PLAYER may be shown (`curseKnowledge`).
 * @param {Item} item
 * @param {object} markets the item's markets flag
 */
export function magicSnapshotOf(item, markets) {
  const curse = curseKnowledge(item, { isGM: false });
  const knowledge = magicKnowledge(item, { isGM: false });
  return {
    is: knowledge.magical,
    aura: markets.aura ?? null,
    identified: markets.identified ?? "none",
    known: knowledge.known,
    detected: knowledge.detected,
    cursed: curse.cursed,
    curseKnown: curse.curseKnown,
    curseShown: curse.showCurse,
  };
}

/**
 * Whether the item sheet would hide this item's own Active Effects from the
 * viewer (`concealment`, the one rule the sheet's view-model applies too), so
 * a list of items' effects elsewhere shows no row the sheet would not.
 * @param {Item} item
 * @param {{gm: boolean}} viewer
 */
export function effectsConcealed(item, { gm }) {
  const markets = item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
  return concealment({ gm, magic: magicSnapshotOf(item, markets), disguise: { active: isDisguised(item) } }).concealed;
}

/**
 * Read the item.
 * @param {Item} item
 * @param {{gm:boolean, previewAsPlayer?:boolean, descriptionHTML?:string, apparentDescriptionHTML?:string, redraw?: object, examine?: {held: boolean, options: object[]}}} opts
 *   `previewAsPlayer` is a Judge looking through a player's eyes: the tags and the Contents rows are drawn for a player's seat
 *   `descriptionHTML` is what this seat reads of the description (a Judge's with its Secret blocks);
 *   `apparentDescriptionHTML` is what a player reads of it, the disguise's mask box
 *   `redraw` is the window re-rendered when what the snapshot reads loads
 *   `examine` is `examineSnapshot`'s answer, which the sheet awaits first (it loads the abilities roller)
 */
export function snapshotItem(item, { gm = false, previewAsPlayer = false, descriptionHTML = "", apparentDescriptionHTML = "", redraw = null, examine = null } = {}) {
  const actor = item.parent ?? null;
  const baseType = itemBaseType(item);
  const gear = inferGear(item);
  const wornSlot = wornSlotOf(item);
  const declared = isWearable(item);
  const slotGuess = gear.slots[0] ?? null;
  const sheathedSlot = sheathedSlotOf(item);
  const slotKey = wornSlot ?? sheathedSlot ?? slotGuess;
  const seatGM = gm && !previewAsPlayer;
  const container = containerSnapshot(item, { isGM: seatGM });
  const markets = item.getFlag(MODULE_ID, MARKETS_FLAG) ?? {};
  const disguise = item.getFlag(MODULE_ID, ITEM_FLAGS.DISGUISE) ?? null;
  const weaponProfile = item.type === ITEM_TYPE.weapon ? classifyWeapon(item) : null;
  const stackable = isStackable(item);
  const qty = stackCountOf(item);

  return {
    id: item.id,
    uuid: item.uuid,
    embedded: Boolean(actor),
    name: item.name,
    img: item.img,
    type: item.type,
    baseType,
    description: descriptionHTML,
    descriptionSource: item.system?.description ?? "",
    tags: tagsOf(item, { gm: seatGM }),
    qty: Number.isFinite(qty) ? qty : null,
    stackable,
    weight6: Number(item.system?.weight6 ?? 0),
    hasWeight: "weight6" in (item.system ?? {}),
    // How many units the stated weight covers, and what the stack therefore
    // weighs. `carried6` is what encumbrance counts; `weight6` above is what
    // one bundle is rated at, and the two differ for goods sold in bundles.
    per: bundleSizeOf(item),
    carried6: weight6Of(item),
    // Currency states its weight the other way round — how many make a stone:
    // the rate in force, the one the coin declares, and the system's own.
    currency: isCurrency(item) ? { perStone: perStoneOf(item), declared: declaredPerStone(item), system: systemCoinsPerStone() } : null,
    cost: Number(item.system?.cost ?? 0),
    valueMode: item.getFlag(MODULE_ID, SHEET_FLAGS.VALUE_MODE) ?? "priced",
    wearable: declared || gear.slots.length > 0 || item.type === ITEM_TYPE.weapon || item.type === ITEM_TYPE.armor,
    // A stack that readies into a held weapon (a torch bundle): never worn
    // itself, so the sheet offers readying where it would offer wear.
    readiable: Boolean(readiedWeaponData(item)),
    worn: isWorn(item),
    wornSlot,
    slotGuess,
    slotShort: slotKey ? SLOT_SHORT[slotKey] ?? wearLabel(slotKey) : null,
    slotTitle: slotKey ? loc(isWorn(item) || sheathedSlot ? "itemSheet.slot.wornAt" : "itemSheet.slot.wouldWear", { slot: wearLabel(slotKey) }) : loc("itemSheet.slot.carried"),
    favorite: "favorite" in (item.system ?? {}) ? Boolean(item.system.favorite) : null,
    split: Boolean(splitFromOf(item)),
    // The checker the split press itself answers to, so the rail offers a split
    // exactly where one can act; an equippable stack is divided by its equip.
    canSplit: canSplit(item),
    typeIcon: typeIconOf(item, baseType),
    slotIcon: slotKey ? `fa-solid ${WEAR_SLOTS[slotKey]?.icon ?? "fa-circle"}` : "fa-solid fa-hand-holding",
    typeShort: typeShortOf(item, baseType),
    typeTitle: loc("itemSheet.type.title", { type: game.i18n.localize(`TYPES.Item.${item.type}`), base: baseType ? game.i18n.localize(`ACKS-EQUIPMENT.baseType.${baseType}`) : DASH_LABEL(weaponProfile) }),
    magic: magicSnapshotOf(item, markets),
    luck: item.getFlag(MODULE_ID, SHEET_FLAGS.LUCK) === true,
    disguise: {
      enabled: Boolean(item.getFlag(MODULE_ID, SHEET_FLAGS.DISGUISABLE)),
      active: isDisguised(item),
      trueName: disguise?.true?.name ?? item.name,
      trueCost: disguise?.true?.cost ?? null,
      apparentName: item.name,
      apparentDescription: apparentDescriptionHTML,
      apparentImg: item.img,
      // The typed fields' stored values (blank where the mask leaves a field
      // alone) and the true figures a blank one shows.
      typed: {
        name: disguise?.apparent?.name ?? "",
        cost: disguise?.apparent?.cost ?? "",
        damage: disguise?.apparent?.damage ?? "",
        ac: disguise?.apparent?.ac ?? "",
      },
      truth: disguise?.true ?? trueIdentityOf(item),
    },
    named: namedSnapshot(item, gm),
    namedOffered: named.trackerVisible({ isNamed: false, disguised: isDisguised(item), isGM: gm, overlayOn: named.overlayEnabled() })
      && (item.type === ITEM_TYPE.weapon || item.type === ITEM_TYPE.armor),
    container,
    provision: provisionView(item, loc),
    poison: poisonView(item, loc, game.time.worldTime),
    strike: strikeView(item),
    charges: chargesView(item, loc),
    weather: weatherView(item, loc),
    spellbook: spellbookSnapshot(item),
    chart: chartSnapshot(item),
    condition: conditionOf(item, container),
    // The implement set a ceremonial class carries on its gear; null on every other item.
    implement: implementSnapshot(item, { holderClass: actor?.type === ACTOR_TYPE.character ? classForActor(actor, redraw) : null }),
    rolls: rollGroups(item),
    effects: { own: ownEffects(item), inherited: inheritedGrants(item, actor) },
    price: priceOf(item),
    displayName: { own: ownNameOf(item), made: madeName(item) },
    variations: variationItemsOf(item).map((v) => ({ id: v.id, name: v.name, key: v.system?.key ?? "", hidden: Boolean(v.system?.hidden) })),
    examine: examine ?? { held: false, options: [] },
    acceptKinds: [...ACCEPT_KINDS],
    kinds: [...kindsOf({ type: item.type, name: item.name, baseType, clothing: isClothing(item), ammo: isAmmoItem(item), chart: isChart(item) })],
    pins: item.getFlag(MODULE_ID, SHEET_FLAGS.PINS) ?? [],
    record: recordOf(item),
  };
}

/** A weapon's profile key stands in for a base type it has no flag for. */
const DASH_LABEL = (profile) => (profile?.key ? profile.key : "—");
