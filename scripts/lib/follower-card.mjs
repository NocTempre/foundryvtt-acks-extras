/* global foundry, game, CONFIG, Hooks */
/**
 * The ACKS II "Follower Card" — the printed henchman/follower card, rendered as a
 * compact, theme-styled view of an actor.
 *
 * One template serves two surfaces: the editable FollowerCardSheet, drawn on
 * the lib frame's vocabulary with its band in the window header, and the
 * compact read-only cards an employer's Followers tab shows (the character
 * sheet and the henchmen feature's grid), where the SAME template must emit
 * no `name=` inputs.
 *
 * Which fields a card shows is decided by what the actor's data model
 * DECLARES, never by `actor.type` — see `actorProvides` below and
 * docs/lib/DECISIONS.md, "The Follower Card selects fields by schema, never
 * by actor type". What a FEATURE knows about the actor (a henchman's owed
 * throw, a monster's saves-as class) arrives through `FOLLOWER_CARD_HOOK`,
 * so the lib reads no feature's flag.
 */
import { toNum as num, numOrNull } from "./util.mjs";
import { MODULE_ID } from "./constants.mjs";
import { isNoncombatant, monsterHitDice } from "./actor-read.mjs";
import { isCurrency, canWear, isWorn, stackCountOf } from "./item-model.mjs";
import { offersCount } from "./storage-logic.mjs";
import { divertsEquip } from "../equipment/item-sheet/stack.mjs";
import { characterSpeeds, load6 } from "./capacity.mjs";
import { coinOrderView } from "./coin-order.mjs";
import { attackOptionsFor, damageTypeIcon, damageTypeLabel } from "./damage-type.mjs";
import { profileStrips, isProfileAbility, sizePips } from "./proficiency-strip.mjs";
import { xpValueOf, xpValuePath } from "./monster-xp.mjs";
import { ACTOR_TYPE, ITEM_TYPE, scoreLabel } from "./vocab.mjs";
import { trainingStampOf } from "./animal-training.mjs";
import { attackBonusOf, attackTypeOfRow, contributorsReady } from "./patches/attack-throw.mjs";
import { signed } from "./frame-model.mjs";
import { blankLoyaltyCite, loyaltyBounds, moraleBounds } from "./score-bounds.mjs";
import { enrichFor, stripSecrets } from "./secrets.mjs";
import { SIXTHS_PER_STONE, stoneLabel } from "./figure-text.mjs";
import { shownDamageBonus, hdText, withMod, throwFigure, rankLine, saveTargets, savesLine, appearingSides, oneLine, casterSlots } from "./follower-card-model.mjs";

/** The path of the template both card surfaces render. */
export const FOLLOWER_CARD_TEMPLATE = `modules/${MODULE_ID}/templates/lib/follower-card.hbs`;

/**
 * Fired with `(actor, ctx)` once the lib has built a card's context, before
 * it renders. A feature adds what only it knows: `ctx.pending = {title}` for
 * a throw owed on the follower, `ctx.savesAs` for the class a creature saves
 * as, `ctx.acTip` and `ctx.moraleTip` for the parts behind those figures. The lib reads no feature's flag itself.
 *
 * `ctx.bandChips` starts empty: on the card window's own render (`ctx.interactive`)
 * a handler pushes `{id, icon, label, title, tone, attrs, menu, onPick, onPress}`
 * for a control of its own in the title band. `menu()` returns, or resolves to, the items of the
 * menu the chip opens (`openFrameMenu`'s shape); `onPick(item, event)` runs for
 * the one picked. A chip with `onPress(event)` has no menu: the press runs it
 * (it may be async; a rejection is logged). `attrs` is raw attribute text for
 * the chip's button (`aria-pressed`), already escaped by the handler.
 */
export const FOLLOWER_CARD_HOOK = "acksExtrasFollowerCardContext";

/** Printed-card ability order, each labelled by the system's own short name (`scoreLabel`); Will is stored as `wis`. */
const ABILITY_ROW = ["str", "int", "wis", "dex", "con", "cha"];

/** The character adventuring throws (RR 17), each rolled via actor.rollAdventuring. */
const ADVENTURING = [
  { key: "dungeonbashing", label: "ACKS.adventuring.dungeonbashing", icon: "fas fa-hammer" },
  { key: "climb", label: "ACKS.adventuring.climb", icon: "fas fa-mountain" },
  { key: "listening", label: "ACKS.adventuring.listening", icon: "fas fa-ear-listen" },
  { key: "searching", label: "ACKS.adventuring.searching", icon: "fas fa-magnifying-glass" },
  { key: "trapbreaking", label: "ACKS.adventuring.trapbreaking", icon: "fas fa-hammer acks-extras-gi--wolf-trap" },
];

/** Hit Dice as the printed card writes it: an integer or the fraction glyph, with the points a die adds or takes. */
function hdLabel(actor) {
  const { count, bonus } = monsterHitDice(actor);
  return withMod(hdText(count), bonus);
}

/** A core string where the system has it, else the fallback. */
const coreLabel = (key, fallback) => (game.i18n?.has?.(key) ? game.i18n.localize(key) : fallback);

/**
 * Does this actor actually carry the field at `path`? True when the actor's
 * data model DECLARES the field, or when a derived pass has put it there.
 * Every branch in the card selects on this instead of on `actor.type`. See
 * docs/lib/DECISIONS.md, "The Follower Card selects fields by schema, never
 * by actor type".
 *
 * @param {Actor} actor
 * @param {string} path dotted, relative to `system` — "details.xp.value"
 */
export function actorProvides(actor, path) {
  if (actor?.system?.schema?.getField?.(path)) return true;
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), actor?.system) !== undefined;
}

/** The number-appearing rolls a body offers, labelled; null when it stores no formula. */
function appearingRolls(appearing) {
  const rows = appearingSides(appearing).map((side) => {
    const where = game.i18n.localize(`ACKS-LIB.followerCard.appearing.${side.check}`);
    return { ...side, where, tip: game.i18n.format("ACKS-LIB.followerCard.appearingRoll", { where, formula: side.formula }) };
  });
  return rows.length ? rows : null;
}

/**
 * The actor's own type name ("Monster", "Animal") — what stands in for a class on
 * a model that declares none. Blank when the type carries no label, so the card
 * shows nothing rather than a raw document type id.
 */
function typeLabel(actor) {
  const key = CONFIG?.Actor?.typeLabels?.[actor?.type] ?? `TYPES.Actor.${actor?.type}`;
  return game.i18n?.has?.(key) ? game.i18n.localize(key) : "";
}

/**
 * The attack bonus the card shows for an attack row: the figure that row's own
 * press rolls (`attackBonusOf`, the weapon's included), the actor's bare one for
 * a row with no weapon. 0 where the attack seam cannot be asked.
 *
 * @param {Actor} actor
 * @param {string} type  the row's side, `melee` or `missile`
 * @param {{item?: Item|null, damageMode?: string|null}} [how]  the row's weapon and the grip its die is shown in
 */
export function shownAttackBonus(actor, type, { item = null, damageMode = null } = {}) {
  return attackBonusOf(actor, attackTypeOfRow(item, type), { item, damageMode })?.total ?? 0;
}

export { shownDamageBonus };

/**
 * The card's Equipment rows: what an actor carries, each with its wear control.
 * `wearTip` is the wear control's tooltip and its accessible name. A resting
 * weapon or armour stack says the press takes one and what the stack keeps:
 * the press is `item.update({"system.equipped": true})`, which the equip write
 * diverts (`divertsEquip`, the equip hook's own test), so the promise is asked
 * of that same test and never of a type.
 * @param {Item[]} items the actor's items
 * @param {{editable: boolean, interactive: boolean}} opts `divisible` needs both
 */
export function equipmentRows(items, { editable = false, interactive = false } = {}) {
  return items
    .filter((i) => i.type === ITEM_TYPE.weapon || i.type === ITEM_TYPE.armor || i.type === ITEM_TYPE.item || (isCurrency(i) && stackCountOf(i) > 0))
    .map((i) => {
      const q = stackCountOf(i) ?? 1;
      const equipped = isWorn(i);
      const rest = divertsEquip(i, { system: { equipped: true } }) ? q - 1 : null;
      const wearTip = equipped
        ? game.i18n.localize("ACKS-LIB.followerCard.worn")
        : rest === null
          ? game.i18n.localize("ACKS-LIB.followerCard.carried")
          : game.i18n.format("ACKS-LIB.followerCard.carriedOne", { rest });
      return {
        id: i.id,
        name: q > 1 || isCurrency(i) ? `${i.name} ×${q}` : i.name,
        // Wearable is the lib's reading — core's `equipped` field OR a slot,
        // declared or read by the registered inference — so a slotted plain
        // item (an imported pair of gloves, a belt nobody annotated) is offered
        // beside the weapons and armour, and read through the same two stores.
        equippable: canWear(i),
        equipped,
        wearTip,
        divisible: editable && interactive && q > 1 && offersCount(i),
      };
    });
}

/**
 * Does this body bring spells to the table? A class caster declares the slot
 * model, but a creature with spell-like powers carries the spells themselves
 * and never sets the flag — asking only the flag hides exactly the monsters
 * whose spells the table needs to see. Either is enough.
 */
export function isSpellcaster(actor) {
  if (actor?.system?.spells?.enabled) return true;
  return (actor?.items?.contents ?? []).some((i) => i.type === ITEM_TYPE.spell);
}

/**
 * Build the Follower Card view model for an actor.
 * @param {Actor} actor
 * @param {{editable?: boolean, interactive?: boolean, controls?: boolean}} [opts]
 *   `interactive` marks the card as the FollowerCardSheet's own render, where this
 *   module's actions are bound. The read-only cards on a character sheet's
 *   hirelings tab sit inside the EMPLOYER's application, which knows nothing of
 *   them, so controls that dispatch an action are drawn only when it is set.
 *   `controls` draws the employer's own controls on a read-only card — the
 *   dismissal and the two throws — for a host whose seat may use them; the
 *   Show control is drawn regardless. `frame` is `{role, badges}` for a host that
 *   draws the portrait in a role frame with upgrade badges on its corners
 *   (the organisation chart): `role` a frame class suffix, each badge
 *   `{corner, label, tip, icon, byHand}`.
 * @returns {Promise<object>} a flat view model consumed by follower-card.hbs
 */
export async function followerCardContext(actor, { editable = false, interactive = false, controls = !editable, frame = null } = {}) {
  await contributorsReady({ actor });
  const sys = actor?.system ?? {};
  const items = actor?.items?.contents ?? [];
  // Ability scores are the card's one structural fork: a model that declares them
  // is a person (mods feed the attack bonus, the grid has something to show), one
  // that does not is a creature fighting with its own routine.
  const hasScores = actorProvides(actor, "scores");
  // Sticky card-only overrides (flags.acks-extras.fcOverrides): the quick sheet reads
  // and rolls with these, the main character sheet ignores them. Reset clears them;
  // Commit bakes them into the real base fields. Shape: { ac, adventuring: {key} }.
  const overrides = actor?.getFlag?.(MODULE_ID, "fcOverrides") ?? {};
  const advOv = overrides.adventuring ?? {};
  const weapons = items.filter((i) => i.type === ITEM_TYPE.weapon);
  // Powers/prof and equipment carry ids so the editable sheet can roll them and
  // toggle equipped state; the read-only grid just reads `.name`. `rollable`
  // gates the roll button; `hasText` gates a Read-aloud button. Computed up
  // front, since strips renders nothing for a non-character actor and a
  // monster's proficiency item must stay in this list.
  const strips = profileStrips(actor);
  const powers = items
    .filter((i) => i.type === ITEM_TYPE.ability && (!isProfileAbility(i) || !strips.any))
    .map((i) => ({
      id: i.id,
      name: i.name,
      rollable: Boolean(i.system?.roll),
      hasText: Boolean(stripSecrets(i.system?.description)),
      line: oneLine(stripSecrets(i.system?.description)),
      // The ability's own favourite, the one the character sheet's Abilities
      // star writes; the employer's compact card lists the favourites.
      starred: Boolean(i.system?.favorite),
    }));
  // Coin is gear like the rest: a purse that holds anything is listed, always
  // with its count; an emptied one is not. A stack divides on the card's own
  // sheet, where the control's action is bound.
  const equipment = equipmentRows(items, { editable, interactive });
  // The coin order and the fold, on the same terms: only where there is a
  // choice to make or a row to fold.
  const purse = editable && interactive && actor ? coinOrderView(actor) : null;

  // Caster strip: one line of per-level slots, no memorize/reset controls
  // (that stays the full sheet's job).
  const spellLevels = casterSlots(sys.spells, items.filter((i) => i.type === ITEM_TYPE.spell));

  // The spells themselves, by level.
  const byLevel = new Map();
  for (const s of items.filter((i) => i.type === ITEM_TYPE.spell)) {
    const lvl = String(num(s.system?.lvl, 1));
    if (!byLevel.has(lvl)) byLevel.set(lvl, []);
    byLevel.get(lvl).push({ id: s.id, name: s.name, hasText: Boolean(stripSecrets(s.system?.description)) });
  }
  const spellRows = [...byLevel.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([lvl, spells]) => ({ lvl, spells }));

  const caster = isSpellcaster(actor)
    ? { slots: spellLevels, empty: !spellLevels.length && !spellRows.length, levels: spellRows }
    : null;

  // A character keeps a dedicated notes field; a creature model carries its prose
  // in the biography instead.
  const hasNotes = actorProvides(actor, "details.notes");
  const notesPath = hasNotes ? "system.details.notes" : "system.details.biography";
  const notes = (hasNotes ? sys.details?.notes : sys.details?.biography) ?? "";

  // CLASS — a model with no class field has its type name in that slot instead
  // ("Monster", "Animal"), and nothing to edit there.
  const hasClass = actorProvides(actor, "details.class");

  const loyalty = numOrNull(sys.retainer?.loyalty);

  const ctx = {
    editable,
    interactive,
    controls,
    frame,
    caster,
    id: actor?.id,
    uuid: actor?.uuid,
    name: actor?.name ?? "",
    img: actor?.img,
    alignment: sys.details?.alignment ?? "",
    klass: hasClass ? (sys.details?.class ?? "") : typeLabel(actor),
    klassPath: hasClass ? "system.details.class" : null,
    ac: overrides.ac != null ? num(overrides.ac) : num(sys.ac?.value),
    acBase: num(sys.ac?.value),
    acOverridden: overrides.ac != null,
    hp: { value: num(sys.hp?.value), max: num(sys.hp?.max) },
    morale: num(sys.details?.morale),
    // The ranges the system's model for this actor's kind holds the two scores to.
    moraleBounds: moraleBounds(actor?.type),
    loyaltyBounds: loyaltyBounds(actor?.type),
    moraleSigned: signed(num(sys.details?.morale)),
    // An empty Loyalty field stays empty and names the page that prints the
    // figure; a blank read as zero would be written back on the next save.
    loyalty,
    loyaltySigned: loyalty === null ? "" : signed(loyalty),
    loyaltyTip: loyalty === null ? blankLoyaltyCite() : "",
    attackThrow: numOrNull(sys.attack?.throw),
    powers,
    starredRows: powers.filter((p) => p.starred),
    equipment,
    worn: equipment.filter((e) => e.equipped || isCurrency(items.find((i) => i.id === e.id))),
    purse: purse?.shown ? purse : null,
    notesPath,
    notes,
    // What only a feature knows, set through FOLLOWER_CARD_HOOK below.
    pending: null,
    savesAs: null,
    acTip: null,
    moraleTip: null,
  };

  // The five save targets, where the body stores any; the readings a compact
  // card prints beside the class it saves as.
  const saveTargetsOf = actorProvides(actor, "saves") ? saveTargets(sys.saves) : null;
  ctx.saves = saveTargetsOf ? { targets: saveTargetsOf, line: savesLine(saveTargetsOf) } : null;

  // Number appearing, where the body stores the formulas: the card's own
  // window rolls them as the full monster sheet's encounter rows do.
  ctx.appearing = editable && interactive && actorProvides(actor, "details.appearing")
    ? appearingRolls(sys.details?.appearing)
    : null;

  // An animal's training and whether it bears a rider — the lib's own
  // sub-type fields, labelled from its own vocabulary.
  if (actorProvides(actor, "animal")) {
    // The label is the one stamped when the role was picked, so no table is read here.
    const stamp = trainingStampOf(actor);
    const field = game.i18n.localize("ACKS-LIB.followerCard.trained");
    ctx.animal = {
      trainingLabel: stamp?.label ?? "",
      trainingTip: !stamp ? game.i18n.localize("ACKS-LIB.animal.trainingPage")
        : game.i18n.format(stamp.cite ? "ACKS-LIB.animal.trainingRead" : "ACKS-LIB.animal.trainingJudge", { label: field, cite: stamp.cite ?? "" }),
      mount: Boolean(sys.animal?.mountable),
    };
  } else {
    ctx.animal = null;
  }

  // Enriched for display only; the raw text is what the editor edits (its
  // `value`). Both branches render HTML that core stored as HTML.
  ctx.notesHTML = await enrichFor(actor, notes);

  // LEVEL / HD — class level where declared, else Hit Dice. `levelPath` null
  // means no editable home here (HD is edited on the full sheet); an empty
  // `level` means no rating at all, never a zero it never had.
  if (actorProvides(actor, "details.level")) {
    ctx.levelLabel = "ACKS.details.level";
    ctx.level = num(sys.details?.level, 1);
    ctx.levelPath = "system.details.level";
  } else if (actorProvides(actor, "hp.hd")) {
    ctx.levelLabel = "ACKS.HitDiceShort";
    ctx.level = hdLabel(actor);
    ctx.levelPath = null;
  } else {
    ctx.levelLabel = "ACKS.details.level";
    ctx.level = "";
    ctx.levelPath = null;
  }
  // The line under the name: class and level, or Hit Dice and the type's name.
  ctx.rank = rankLine({
    klass: hasClass ? ctx.klass : "",
    level: actorProvides(actor, "details.level") ? ctx.level : "",
    hd: actorProvides(actor, "hp.hd") && !actorProvides(actor, "details.level") ? ctx.level : "",
    hdWord: coreLabel("ACKS.HitDiceShort", "HD"),
    typeLabel: typeLabel(actor),
  });

  // XP — nested (`{value, next, …}`) on a character, flat on a creature; bind
  // to whichever the model declares, or the edit writes an object over a number.
  // A creature shows what it is worth, wherever the system keeps that.
  if (actor.type === ACTOR_TYPE.monster) {
    ctx.xp = num(xpValueOf(actor));
    ctx.xpPath = xpValuePath(actor);
  } else if (actorProvides(actor, "details.xp.value")) {
    ctx.xp = num(sys.details?.xp?.value);
    ctx.xpNext = num(sys.details?.xp?.next);
    ctx.xpPath = "system.details.xp.value";
  } else if (actorProvides(actor, "details.xp")) {
    ctx.xp = num(sys.details?.xp);
    ctx.xpPath = "system.details.xp";
  } else {
    ctx.xp = "";
    ctx.xpPath = null;
  }

  // Abilities — only where the model declares scores; core computes the mods for
  // no other type, so there is nothing to show for a creature.
  ctx.hasAbilities = hasScores;
  ctx.abilities = hasScores
    ? ABILITY_ROW.map((key) => ({
        key,
        label: scoreLabel(key),
        value: num(sys.scores?.[key]?.value),
        mod: signed(num(sys.scores?.[key]?.mod)),
      }))
    : [];

  // Speed: the ACKS II block (combat/exploration) where declared, else the
  // creature's base rate and printed movement string. The primary rate takes
  // an override like AC does; the secondary stays derived.
  if (actorProvides(actor, "movementacks.combat")) {
    const speeds = characterSpeeds(actor);
    ctx.speed = { primary: num(speeds.combat), secondary: num(speeds.exploration) };
  } else if (actorProvides(actor, "movement.base")) {
    ctx.speed = { primary: num(sys.movement?.base), secondary: sys.movement?.value ?? "" };
  } else {
    ctx.speed = null;
  }
  if (ctx.speed && overrides.speed != null) {
    ctx.speed.primary = num(overrides.speed);
    ctx.speed.overridden = true;
  }

  // Encumbrance — only for a model with a carrying limit. The load is lib's
  // `load6`, which answers on every seat (core derives `value6` for an
  // owner/GM viewer only). `max` reads the declared limit, not the ephemeral
  // `max6`.
  // `value` is the label the card reads; the number field takes `stone`, which a dash or a sixth glyph cannot fill.
  const encSet = overrides.enc == null ? null : num(overrides.enc);
  ctx.enc = actorProvides(actor, "encumbrance.max")
    ? {
        value: encSet ?? stoneLabel(load6(actor)),
        stone: encSet ?? Math.round((load6(actor) / SIXTHS_PER_STONE) * 100) / 100,
        max: stoneLabel(num(sys.encumbrance?.max, 20) * 6),
        overridden: encSet != null,
      }
    : null;

  // ATTACKS — one row per option the body has. Target vs bonus stays
  // distinct, as the system's attack throw states them: the throw is the
  // number to meet, the modifiers are what the die carries. A throw the actor
  // holds no number for is null, and a target built on it reads blank.
  const throwTarget = numOrNull(sys.attack?.throw);
  const bonusFor = (type, how) => shownAttackBonus(actor, type, how);
  const dmgModFor = (type, item) => shownDamageBonus(actor, type, item);

  const equippedWeapons = weapons.filter((w) => w.system?.equipped);
  // A body without scores fights by its routine: one throw for every attack.
  ctx.byRoutine = !hasScores;
  const idle = !hasScores && !weapons.length && isNoncombatant(actor);
  ctx.routine = hasScores || idle ? null : throwTarget;
  ctx.routineKnown = ctx.routine != null;
  if (idle) ctx.attacks = [];
  else if (!hasScores && !equippedWeapons.length) {
    // A creature with no gear fights with its own routine, not "unarmed" — the
    // unarmed / improvised repertoire belongs to a body that has hands and scores.
    ctx.attacks = [
      {
        key: "natural",
        label: coreLabel("ACKS-LIB.followerCard.attack", "Attack"),
        type: "attack",
        itemId: null,
        icon: damageTypeIcon("varies"),
        damageTypeLabel: "",
        target: throwTarget,
        targetText: throwFigure(throwTarget),
        bonus: signed(0),
        at: 1,
        dmg: "",
      },
    ];
  } else {
    const atkOv = overrides.attacks ?? {};
    ctx.attacks = attackOptionsFor(actor).map((o) => {
      const item = o.itemId ? actor.items.get(o.itemId) : null;
      const ov = atkOv[o.key] ?? {};
      const baseBonus = bonusFor(o.type, { item, damageMode: o.type === "melee" ? (o.damageMode ?? null) : null });
      const baseDmgMod = dmgModFor(o.type === "missile" ? "missile" : "melee", item);
      // The die shown is the one the roll deals: a hand-set die, else the grip's.
      // The edit row keeps the item's own base die, the field an edit writes.
      const dmgDie = ov.damage ?? o.damage;
      const shownDie = ov.damage ?? (o.heldDamage || o.damage);
      const dmgBonus = ov.damageBonus != null ? num(ov.damageBonus) : baseDmgMod;
      const target = ov.target != null ? num(ov.target) : throwTarget;
      return {
        ...o,
        label: ov.label || o.label,
        damageTypeLabel: damageTypeLabel(o.damageType),
        size: item ? sizePips(item) : { count: 0, label: "", pips: [] },
        target,
        targetText: throwFigure(target),
        bonus: signed(ov.bonus != null ? num(ov.bonus) : baseBonus),
        dmg: shownDie ? withMod(shownDie, dmgBonus) : "",
        dmgTip: ov.damage != null ? game.i18n.localize("ACKS-LIB.followerCard.dieSetByHand") : (o.dmgTip ?? ""),
        // raw values for the edit row + the roll
        edit: {
          label: ov.label ?? o.label,
          target,
          bonus: ov.bonus != null ? num(ov.bonus) : baseBonus,
          damage: dmgDie ?? "",
          damageBonus: dmgBonus,
        },
        overridden: Object.keys(ov).length > 0,
      };
    });
  }

  // Adventuring throws get their own rollable row — only where the model declares
  // the throws, and only for a hireling actually trained in Adventuring (matched
  // on the proficiency name). No throws, no panel: an empty panel reads as a bug.
  ctx.adventuring = actorProvides(actor, "adventuring")
    ? ADVENTURING.map(({ key, label, icon }) => ({
        key,
        label,
        icon,
        value: advOv[key] != null ? num(advOv[key]) : num(sys.adventuring?.[key]),
        overridden: advOv[key] != null,
      }))
    : [];
  ctx.hasAdventuring
    = Boolean(ctx.adventuring.length) && items.some((i) => i.type === ITEM_TYPE.ability && /adventuring/i.test(i.name ?? ""));

  ctx.strips = strips;
  ctx.hasOverrides
    = overrides.ac != null
      || overrides.speed != null
      || overrides.enc != null
      || Object.keys(advOv).length > 0
      || Object.keys(overrides.attacks ?? {}).length > 0;
  ctx.bandChips = [];
  if (actor) Hooks.callAll?.(FOLLOWER_CARD_HOOK, actor, ctx);
  return ctx;
}

/**
 * Render the Follower Card to an HTML string.
 * @param {Actor} actor
 * @param {{editable?: boolean, interactive?: boolean, controls?: boolean}} [opts] as `followerCardContext`
 * @returns {Promise<string>}
 */
export async function renderFollowerCard(actor, { editable = false, interactive = false, controls = !editable, frame = null } = {}) {
  const ctx = await followerCardContext(actor, { editable, interactive, controls, frame });
  return foundry.applications.handlebars.renderTemplate(FOLLOWER_CARD_TEMPLATE, ctx);
}
