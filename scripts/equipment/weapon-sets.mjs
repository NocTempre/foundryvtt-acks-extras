/* global game */
/**
 * Weapon sets: a character's two hand-sets, `melee` and `ranged`, and the switch
 * between them.
 *
 * A set is a PLAN, `{main, off, grip}` of item ids in the actor flag
 * `weaponSets`; `system.equipped` and the hand flag stay the only state, and
 * which set is "active" is derived (`activeSet`). A slot whose id names nothing
 * the actor holds reads as empty, and no hook writes the flag. A switch has two
 * gestures, "sheathe and draw" (`sheatheDraw`) and "drop and draw" (`dropDraw`),
 * and `planSwitch` lays out the steps one costs, each with the cost it reads
 * (switch-costs.mjs), whether an ability waives it, and the page that says so.
 * Dropping drops weapons only: a shield leaving the hand is slung, which the
 * model records as unequipped, so it is never marked away.
 *
 * `switchWeaponSet` carries a plan out in two batches, the outgoing items first
 * and the incoming second, so no intermediate state overflows the hands. It
 * does not hold the hands (`holdHands`): `blockingViolations` exempts only a hand
 * overflow, and the plan has already proved the end state legal. The incoming
 * equip of a stack row is diverted and re-issued by `takeOneToEquip` with the
 * same keys, and the outgoing row folds in `foldOnUnequip`, so the plan is what
 * a caller reports.
 */
import { MODULE_ID, ITEM_FLAGS, ACTOR_FLAGS, LANG } from "./constants.mjs";
import { getLoadout, weaponGrip } from "./loadout.mjs";
import { blockingViolations, violationMessage } from "./enforce.mjs";
import { classifyWeapon, handCost, isShield } from "./profiles.mjs";
import { wearLocation } from "./wear.mjs";
import { WEAR } from "./config.mjs";
import { occupiesHand } from "./overlays/shield-variants.mjs";
import { isThrownAway, recoverItem } from "./ammo.mjs";
import { SWITCH_STEPS, switchCost, switchCostSource, switchWaivers, waiverEntitlement } from "./switch-costs.mjs";
import { rowsSettled } from "./weapon-rows.mjs";
import { forbiddenBy, conditionSet } from "../lib/conditions.mjs";
import { containedIn, gearOf, isBodyWeapon, stackCountOf } from "../lib/item-model.mjs";
import { stackSignature } from "../lib/storage-logic.mjs";
import { ACCESS_COSTS, ITEM_TYPE } from "../lib/vocab.mjs";
import { makeLoc, unset } from "../lib/util.mjs";
import { holdOnce } from "../lib/hold-once.mjs";

const loc = makeLoc(LANG);

/** The two sets a character keeps, in the order a read lists them. */
export const SET_KEYS = Object.freeze(["melee", "ranged"]);

/** The two hands a set names, in the order the steps take them. */
export const SET_SLOTS = Object.freeze(["main", "off"]);

/** The two gestures of a switch: "sheathe and draw" and "drop and draw". */
export const GESTURES = Object.freeze({ sheatheDraw: "sheatheDraw", dropDraw: "dropDraw" });

/** The value a dropped weapon's `thrownAway` flag holds: away, but not thrown. */
export const DROPPED = "dropped";

const FLAG = (key) => `flags.${MODULE_ID}.${key}`;

/* -------------------------------------------------------------------------- */
/*  Reading and writing the sets                                              */
/* -------------------------------------------------------------------------- */

const isWeapon = (item) => item?.type === ITEM_TYPE.weapon;
const isShieldItem = (item) => item?.type === ITEM_TYPE.armor && isShield(item);

/**
 * How many hands a weapon takes, and whether it can be held either way:
 * `{min, both, versatile}`. `both` is a weapon that costs two hands however it is
 * held, `versatile` a melee weapon one hand holds and two grip.
 */
export function handsOf(item) {
  const profile = classifyWeapon(item);
  const min = handCost(profile, { twoHanded: false });
  return { min, both: min >= 2, versatile: Boolean(profile.melee) && min === 1 && handCost(profile, { twoHanded: true }) === 2 };
}

/**
 * May this item stand in this slot? The main hand takes a weapon; the off hand a
 * weapon that is held in one hand or a shield carried in the hand (a strapped
 * shield occupies none). A torch stack and the mapper's kit are no weapon rows
 * and are never offered.
 */
export function offered(item, slot) {
  if (isWeapon(item)) return slot === "main" || !handsOf(item).both;
  return slot === "off" && isShieldItem(item) && occupiesHand(item);
}

/** One set as stored, read against what the actor holds: dangling ids empty, an off hand beside a two-handed main hand empty, a grip only where it is offered. */
function readSet(actor, raw) {
  const out = { main: null, off: null, grip: null };
  const held = (id) => (typeof id === "string" && id ? actor?.items?.get?.(id) ?? null : null);
  const main = held(raw?.main);
  if (main && offered(main, "main")) out.main = main.id;
  const off = held(raw?.off);
  if (off && off.id !== out.main && !(main && out.main && handsOf(main).both) && offered(off, "off")) out.off = off.id;
  if (out.main && !out.off && handsOf(main).versatile && (raw?.grip === "1h" || raw?.grip === "2h")) out.grip = raw.grip;
  return out;
}

const storedSets = (actor) => actor?.getFlag?.(MODULE_ID, ACTOR_FLAGS.WEAPON_SETS) ?? actor?.flags?.[MODULE_ID]?.[ACTOR_FLAGS.WEAPON_SETS] ?? {};

/**
 * The character's two sets as ids: `{melee, ranged}`, each `{main, off, grip}`
 * with an id the actor still holds or null, and `grip` `"1h"`, `"2h"` or null.
 * Nothing is written.
 * @param {Actor.Stored} actor
 */
export function weaponSets(actor) {
  const stored = storedSets(actor);
  return Object.fromEntries(SET_KEYS.map((key) => [key, readSet(actor, stored[key])]));
}

/**
 * The set whose every named item is equipped now, or null. A set that names
 * nothing is never active, and where two sets are both met the first in
 * `SET_KEYS` order answers.
 * @param {Actor.Stored} actor
 * @returns {"melee"|"ranged"|null}
 */
export function activeSet(actor) {
  const sets = weaponSets(actor);
  for (const key of SET_KEYS) {
    const ids = SET_SLOTS.map((slot) => sets[key][slot]).filter(Boolean);
    if (ids.length && ids.every((id) => actor.items.get(id)?.system?.equipped)) return key;
  }
  return null;
}

/**
 * What a set's selects offer, by the same tests `setSlot` applies, so a choice
 * listed is a choice accepted: `{main, off, offBoth, gripOffered}`. `main` and
 * `off` are the items the actor holds that the slot takes (each list leaves out
 * the other hand's item, and the off list is empty where the main weapon takes
 * both hands),
 * `offBoth` is true where the main weapon takes both hands, and `gripOffered`
 * where a grip may be chosen (a versatile main weapon with the off hand empty).
 * @param {Actor.Stored} actor
 * @param {"melee"|"ranged"} key
 */
export function slotChoices(actor, key) {
  const set = weaponSets(actor)[key] ?? { main: null, off: null, grip: null };
  const main = set.main ? actor.items.get(set.main) : null;
  const offBoth = Boolean(main) && handsOf(main).both;
  const items = [...(actor?.items ?? [])].filter((i) => !isBodyWeapon(actor, i));
  return {
    main: items.filter((i) => i.id !== set.off && offered(i, "main")),
    off: offBoth ? [] : items.filter((i) => i.id !== set.main && offered(i, "off")),
    offBoth,
    gripOffered: Boolean(main) && !set.off && handsOf(main).versatile,
  };
}

async function writeSet(actor, key, set) {
  await actor.setFlag(MODULE_ID, ACTOR_FLAGS.WEAPON_SETS, { ...storedSets(actor), [key]: set });
}

/**
 * Save what is in the character's hands now as one of its sets: the item at the
 * main hand, the item at the off hand (a weapon or a shield), and, for a
 * versatile main weapon alone in the hands, the grip it is held in when that is
 * a stated one.
 * @param {Actor.Stored} actor
 * @param {"melee"|"ranged"} key
 * @returns {Promise<{ok: boolean, reason?: string, set?: object}>}
 */
export async function rememberSet(actor, key) {
  if (!actor.isOwner) return { ok: false, reason: "notOwner" };
  if (!SET_KEYS.includes(key)) return { ok: false, reason: "unknownSet" };
  const loadout = getLoadout(actor);
  const raw = { main: null, off: null, grip: null };
  for (const item of [...loadout.weapons.map((w) => w.item), ...loadout.handShields]) {
    const at = wearLocation(actor, item, loadout);
    if ((at === WEAR.mainHand || at === WEAR.bothHands) && !raw.main) raw.main = item.id;
    else if (at === WEAR.offHand && !raw.off) raw.off = item.id;
  }
  const main = raw.main ? actor.items.get(raw.main) : null;
  if (main && isWeapon(main)) {
    const grip = weaponGrip(main);
    raw.grip = grip === "auto" ? null : grip;
  }
  const set = readSet(actor, raw);
  await writeSet(actor, key, set);
  return { ok: true, set };
}

/**
 * Put one item, or nothing, in one slot of a set. `slot` is `"main"`, `"off"` or
 * `"grip"` (the value then `"1h"`, `"2h"` or null). Refused, with the reason,
 * for an item the actor does not hold, a weapon or shield the slot does not
 * offer, an off hand beside a main weapon that takes both, the same item in both
 * hands, and a grip where the main weapon is not versatile or the off hand is
 * full. Naming a main weapon that takes both hands empties the off hand; a new
 * main weapon or an off hand clears a grip that no longer applies.
 * @param {Actor.Stored} actor
 * @param {"melee"|"ranged"} key
 * @param {"main"|"off"|"grip"} slot
 * @param {string|null} value an item id, or a grip for `"grip"`
 * @returns {Promise<{ok: boolean, reason?: string, set?: object}>}
 */
export async function setSlot(actor, key, slot, value) {
  if (!actor.isOwner) return { ok: false, reason: "notOwner" };
  if (!SET_KEYS.includes(key)) return { ok: false, reason: "unknownSet" };
  const now = weaponSets(actor)[key];
  const next = { ...now };
  if (slot === "grip") {
    if (value !== null && value !== "1h" && value !== "2h") return { ok: false, reason: "badGrip" };
    const main = now.main ? actor.items.get(now.main) : null;
    if (value !== null && !(main && !now.off && handsOf(main).versatile)) return { ok: false, reason: "noGrip" };
    next.grip = value;
  } else if (SET_SLOTS.includes(slot)) {
    if (value === null) next[slot] = null;
    else {
      const item = actor.items.get(value);
      if (!item) return { ok: false, reason: "notHeld" };
      if (!offered(item, slot)) return { ok: false, reason: "notOffered" };
      if (SET_SLOTS.some((other) => other !== slot && now[other] === item.id)) return { ok: false, reason: "twice" };
      if (slot === "off") {
        const main = now.main ? actor.items.get(now.main) : null;
        if (main && handsOf(main).both) return { ok: false, reason: "bothHands" };
      }
      next[slot] = item.id;
      if (slot === "main" && handsOf(item).both) next.off = null;
    }
    if (next.off) next.grip = null;
    if (slot === "main") next.grip = null;
  } else {
    return { ok: false, reason: "unknownSlot" };
  }
  const set = readSet(actor, next);
  await writeSet(actor, key, set);
  return { ok: true, set };
}

/* -------------------------------------------------------------------------- */
/*  Planning a switch                                                         */
/* -------------------------------------------------------------------------- */

/**
 * The resting row that is one thing with an away stack row, or null: the row the
 * away one would fold into once it was back. A row in use has no merge identity,
 * so the away row is read as it would be carried.
 */
function restingTwin(actor, away) {
  const plain = away.toObject?.();
  if (!plain) return null;
  const own = { ...plain.flags?.[MODULE_ID] };
  delete own[ITEM_FLAGS.THROWN_STATE];
  const signature = stackSignature({ ...plain, system: { ...plain.system, equipped: false }, flags: { ...plain.flags, [MODULE_ID]: own } }, { byOwner: true });
  if (signature === null) return null;
  return (
    actor.items.find((i) => i.id !== away.id && !i.system?.equipped && (stackCountOf(i) ?? 0) > 0 && stackSignature(i.toObject?.() ?? i, { byOwner: true }) === signature) ?? null
  );
}

/** What drawing this item costs by where it is: the container's `gear.access` when it is stored in one, else nothing read. */
function containerDraw(actor, item) {
  const holderId = containedIn(item);
  const holder = holderId ? actor.items.get?.(holderId) : null;
  if (!holder) return null;
  const access = gearOf(holder).access;
  return { holder, cost: Object.hasOwn(ACCESS_COSTS, access) ? access : null };
}

/**
 * Which steps a waiver kind spares: `weapon` the drawing and sheathing of a
 * weapon, `shield` the readying and slinging of a shield. A draw from a
 * container, a drop (paired with its draw or alone) and a pick-up are outside it.
 */
const WAIVES = Object.freeze({ sheatheDraw: "weapon", sheathe: "weapon", draw: "weapon", readyShield: "shield" });

/**
 * Lay out one step with its cost. The table cost (`switchCost`, or the
 * container's access for a draw from one) is kept apart from the cost in force:
 * a waiver the import read makes a covered step free, a character entitled to a
 * waiver whose row is missing or was not read as waived gets a blank, and
 * anything else reads as its table cost.
 */
function layOut(step, items, { tableCost, kind = WAIVES[step], waivers, entitlement, source, container = null, direction = null }) {
  let cost = tableCost;
  let waivedBy = [];
  let unread = false;
  if (kind && waivers[kind]) {
    waivedBy = waivers.sources[kind];
    cost = "free";
  } else if (kind && entitlement[kind].unread) {
    unread = true;
    cost = null;
  }
  const fromTable = SWITCH_STEPS.includes(step);
  return {
    step,
    items: items.map((item) => ({ id: item.id, name: item.name })),
    cost,
    tableCost,
    waived: waivedBy.length > 0 && tableCost !== "free",
    waivedBy,
    unread,
    cite: unread ? loc("weaponSwitch.waiverCite") : fromTable && !source.judge ? source.cite : null,
    judge: fromTable && Boolean(source.judge),
    container: container ? container.name : null,
    direction,
  };
}

/** The total of a plan's steps: how many cost an action, `"free"` where every step is free, null where any step has no cost. */
function totalOf(steps) {
  if (steps.some((s) => s.cost === null)) return null;
  const actions = steps.filter((s) => s.cost === "action").length;
  return actions ? actions : "free";
}

/**
 * Plan the switch to one set, writing nothing. What is in the hands now is the
 * outgoing side: every drawn weapon and carried shield the set does not name. The
 * incoming side is what the set names that is not in the hands yet, an away item
 * (dropped or thrown) coming by a pick-up, or by its resting twin where a stack
 * row of it rests. Each outgoing weapon is paired with an incoming weapon drawn
 * from the sheath side (not from a container, not an away one), and the pair is
 * one step: `sheatheDraw` under the `sheatheDraw` gesture, `drop` under `dropDraw`
 * (the drop carries the draw, one table entry pricing both). The steps are, in
 * order, those pairs, a lone `sheathe` (`sheatheDraw` gesture) or a lone `drop`
 * (`dropDraw`) for an outgoing weapon with no partner, `readyShield` for each
 * shield out, `draw`, `pickUp`, and `readyShield` for each shield in. A lone
 * `draw` outside a container has no cost read. A draw from a container costs that
 * container's `gear.access` and is never waived, and a `drop` is never waived.
 *
 * The end state is proved with the loadout (`loadoutOf`, as `settleHands` takes
 * it): `violations` is every blocking violation the planned hands would carry.
 * @param {Actor.Stored} actor
 * @param {"melee"|"ranged"} key
 * @param {"sheatheDraw"|"dropDraw"} gesture
 * @param {object} [options]
 * @param {(actor: Actor.Stored, opts?: object) => object} [options.loadoutOf] stand-in for `getLoadout`, for the unit suite
 * @param {(actor: Actor.Stored, away: Item.Stored) => Item.Stored|null} [options.twinOf] stand-in for the resting-twin lookup
 * @returns {{key: string, gesture: string, valid: boolean, empty: boolean, outgoing: {item: Item, how: "sheathe"|"drop"|"sling"}[],
 *   incoming: {item: Item, slot: string, away: boolean, hand: string|null, grip: string|null|undefined}[],
 *   stays: object[], rebinds: {slot: string, from: string, to: string}[], steps: object[], total: number|"free"|null,
 *   violations: object[]}} `valid` is false for a set or gesture that is none; `empty` where the set names nothing the actor holds; each
 *   step is `{step, items, cost, tableCost, waived, waivedBy, unread, cite, judge, container, direction}`, `cost` null where nothing printed says it;
 *   `direction` is `"out"` for a shield leaving the hand (slung), `"in"` for one coming to hand (readied), null for every other step
 */
export function planSwitch(actor, key, gesture, { loadoutOf = getLoadout, twinOf = restingTwin } = {}) {
  const plan = { key, gesture, valid: false, empty: false, outgoing: [], incoming: [], stays: [], rebinds: [], steps: [], total: "free", violations: [] };
  if (!SET_KEYS.includes(key) || !Object.hasOwn(GESTURES, gesture)) return plan;
  plan.valid = true;
  const set = weaponSets(actor)[key];

  const wanted = [];
  for (const slot of SET_SLOTS) {
    let item = set[slot] ? actor.items.get(set[slot]) : null;
    if (!item) continue;
    let away = isThrownAway(item);
    if (away) {
      const twin = twinOf(actor, item);
      if (twin) {
        plan.rebinds.push({ slot, from: item.id, to: twin.id });
        item = twin;
        away = false;
      }
    }
    // Only a versatile main weapon alone in the hands takes a grip; a null grip clears the item's own.
    const lone = slot === "main" && !set.off && isWeapon(item) && handsOf(item).versatile;
    wanted.push({ item, slot, away, hand: isWeapon(item) && !handsOf(item).both ? slot : null, grip: lone ? set.grip : undefined });
  }
  if (!wanted.length) {
    plan.empty = true;
    return plan;
  }

  const loadout = loadoutOf(actor);
  const held = [...loadout.weapons.map((w) => w.item), ...loadout.handShields];
  const wantedIds = new Set(wanted.map((w) => w.item.id));
  const heldIds = new Set(held.map((i) => i.id));
  const dropping = gesture === GESTURES.dropDraw;
  plan.outgoing = held.filter((i) => !wantedIds.has(i.id)).map((item) => ({ item, how: isWeapon(item) ? (dropping ? "drop" : "sheathe") : "sling" }));
  plan.incoming = wanted.filter((w) => !heldIds.has(w.item.id));
  plan.stays = wanted.filter((w) => heldIds.has(w.item.id));

  const ctx = { waivers: switchWaivers(actor), entitlement: waiverEntitlement(actor), source: switchCostSource(actor) };
  const steps = [];
  const outWeapons = plan.outgoing.filter((o) => isWeapon(o.item)).map((o) => o.item);
  const outShields = plan.outgoing.filter((o) => !isWeapon(o.item)).map((o) => o.item);
  const inWeapons = plan.incoming.filter((w) => isWeapon(w.item));
  const inShields = plan.incoming.filter((w) => !isWeapon(w.item));
  const fromSheath = (w) => !w.away && !containedIn(w.item);

  // Each outgoing weapon takes one incoming weapon from the sheath side into one step: the sheathe-and-draw pair, or the drop that carries its draw.
  const pairStep = dropping ? "drop" : "sheatheDraw";
  const partners = inWeapons.filter(fromSheath).slice(0, outWeapons.length);
  const paired = new Set(partners.map((w) => w.item.id));
  partners.forEach((w, i) => steps.push(layOut(pairStep, [outWeapons[i], w.item], { ...ctx, tableCost: switchCost(pairStep, actor) })));
  for (const item of outWeapons.slice(partners.length)) {
    steps.push(layOut(dropping ? "drop" : "sheathe", [item], { ...ctx, tableCost: switchCost(dropping ? "drop" : "sheathe", actor) }));
  }
  for (const item of outShields) steps.push(layOut("readyShield", [item], { ...ctx, tableCost: switchCost("readyShield", actor), direction: "out" }));
  for (const w of inWeapons) {
    if (paired.has(w.item.id)) continue;
    if (w.away) {
      steps.push(layOut("pickUp", [w.item], { ...ctx, tableCost: switchCost("pickUp", actor), kind: null }));
      continue;
    }
    const stored = containerDraw(actor, w.item);
    steps.push(layOut("draw", [w.item], stored ? { ...ctx, tableCost: stored.cost, kind: null, container: stored.holder } : { ...ctx, tableCost: null }));
  }
  for (const w of inShields) steps.push(layOut("readyShield", [w.item], { ...ctx, tableCost: switchCost("readyShield", actor), direction: "in" }));
  plan.steps = steps;
  plan.total = totalOf(steps);

  const overrides = new Map();
  for (const { item } of plan.outgoing) overrides.set(item.id, false);
  for (const { item } of plan.incoming) overrides.set(item.id, true);
  plan.violations = blockingViolations(loadoutOf(actor, { overrides }), actor);
  return plan;
}

/**
 * What the character's movement conditions do to a plan: `{refused, warning}`.
 * A condition that takes movement away blocks a player only where a step's cost
 * reads `action`; a Judge is let through with the warning. A step with no cost
 * read blocks nobody, since nothing says it takes an action.
 * @param {{steps: {cost: string|null}[]}} plan
 * @param {string[]} conditions the condition ids that forbid movement (`forbiddenBy`)
 * @param {{isGM: boolean}} who
 * @returns {{refused: boolean, warning: {kind: "condition", conditions: string[]}|null}}
 */
export function movementGate(plan, conditions, { isGM }) {
  if (!conditions.length || plan.steps.every((s) => !(s.cost === "action"))) return { refused: false, warning: null };
  return isGM ? { refused: false, warning: { kind: "condition", conditions } } : { refused: true, warning: { kind: "condition", conditions } };
}

/* -------------------------------------------------------------------------- */
/*  Carrying a switch out                                                     */
/* -------------------------------------------------------------------------- */

/** The actors with a switch under way, so a second gesture on one waits for none. */
const inFlight = new Set();

/**
 * Carry out the switch to one set and return what happened:
 * `{done, refusal, warnings, plan}`. Refused (nothing written, `refusal.kind`)
 * for a seat that does not own the actor (`notOwner`), a switch already under way
 * on it (`busy`), a set or gesture that is none (`unknown`), a set that names
 * nothing the actor holds (`empty`), a blocking violation in the planned hands
 * (`violation`, with its `messages`), and a movement condition for a player where
 * a step costs an action (`condition`). A Judge under such a condition is
 * let through, and the warning is in `warnings`. Where nothing changes, nothing
 * is written. The report to the table (a card in combat, else a notice) is the
 * caller's.
 * @param {Actor.Stored} actor
 * @param {"melee"|"ranged"} key
 * @param {"sheatheDraw"|"dropDraw"} gesture
 */
export async function switchWeaponSet(actor, key, gesture) {
  const refuse = (kind, extra = {}, plan = null) => ({ done: false, refusal: { kind, ...extra }, warnings: [], plan });
  if (!actor.isOwner) return refuse("notOwner");
  const guard = actor.uuid ?? actor.id;
  return holdOnce(inFlight, guard, refuse("busy"), async () => {
    await rowsSettled();
    const plan = planSwitch(actor, key, gesture);
    if (!plan.valid) return refuse("unknown", {}, plan);
    if (plan.empty) return refuse("empty", {}, plan);
    if (plan.violations.length) return refuse("violation", { violations: plan.violations, messages: plan.violations.map(violationMessage) }, plan);
    const gate = movementGate(plan, forbiddenBy(conditionSet(actor.statuses ?? []), "move"), { isGM: Boolean(game.user?.isGM) });
    if (gate.refused) return refuse("condition", { conditions: gate.warning.conditions }, plan);
    await carryOut(actor, plan);
    return { done: true, refusal: null, warnings: gate.warning ? [gate.warning] : [], plan };
  });
}

/** The two batches of a plan, then the slot rebinding. */
async function carryOut(actor, plan) {
  const out = plan.outgoing.map(({ item, how }) => ({
    "_id": item.id,
    "system.equipped": false,
    ...(isWeapon(item) ? { [FLAG(ITEM_FLAGS.WORN_HAND)]: unset() } : {}),
    ...(how === "drop" ? { [FLAG(ITEM_FLAGS.THROWN_STATE)]: DROPPED } : {}),
  }));
  if (out.length) await actor.updateEmbeddedDocuments("Item", out);

  const rows = plan.incoming.map((w) => ({ "_id": w.item.id, "system.equipped": true, ...handRows(w), ...(w.away ? { [FLAG(ITEM_FLAGS.THROWN_STATE)]: unset() } : {}) }));
  for (const w of plan.stays) if (restates(w)) rows.push({ _id: w.item.id, ...handRows(w) });
  if (rows.length) await actor.updateEmbeddedDocuments("Item", rows);

  if (plan.rebinds.length) {
    const sets = storedSets(actor);
    const set = { ...sets[plan.key] };
    for (const { slot, to } of plan.rebinds) set[slot] = to;
    await writeSet(actor, plan.key, set);
  }
}

/**
 * Does a weapon already in the hands need its hand or grip written? An unnamed
 * hand is the main hand, so only a named hand that differs, or a stated grip
 * that differs, is a change.
 */
function restates(w) {
  if (!isWeapon(w.item)) return false;
  const now = w.item.getFlag?.(MODULE_ID, ITEM_FLAGS.WORN_HAND) ?? null;
  const handDiffers = now !== w.hand && !(now === null && w.hand === "main");
  const gripDiffers = w.grip !== undefined && (w.grip ?? "auto") !== weaponGrip(w.item);
  return handDiffers || gripDiffers;
}

/** The hand and grip keys one incoming or staying weapon is written with. */
function handRows(w) {
  const rows = {};
  if (isWeapon(w.item)) rows[FLAG(ITEM_FLAGS.WORN_HAND)] = w.hand ?? unset();
  if (w.grip !== undefined) rows[FLAG(ITEM_FLAGS.GRIP)] = w.grip ?? unset();
  return rows;
}

/**
 * Pick an away item (a weapon dropped or thrown) up: the mark is cleared and the
 * item is carried again, folding back into the stack it was drawn from. The
 * path "Recover Thrown Weapons" takes for every away item at once.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item a row `actor` holds
 * @returns {Promise<boolean>} false where the seat does not own the actor or the item is not away
 */
export async function pickUp(actor, item) {
  if (!actor.isOwner || !item || item.parent?.id !== actor.id || !isThrownAway(item)) return false;
  await rowsSettled();
  await recoverItem(item);
  return true;
}
