// @ts-check
/* global game, foundry */
/**
 * The Equipment tab's data: the printed sheet's body map made a list. Places
 * on the left (every wear slot, head to foot then off-body, empty ones as
 * drop targets), loose gear on the right filed by kind, containers carried
 * rather than worn under Stowed, and what is kept at a place under Kept
 * elsewhere. The Load bar is the one place encumbrance is written.
 *
 * Its handlers and drops are `gear-tab-actions.mjs`.
 *
 * Every fact is read through the equipment feature's own model — the loadout
 * for the hands, `wearLocation` for where a thing sits, the container report
 * for what is inside what — so this tab and the item sheet cannot disagree.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { LANG } from "../character-sheet/constants.mjs";
import { loadBar, bridgeHands, slotBadge } from "../lib/frame-model.mjs";
import { countKey, makeLoc } from "../lib/util.mjs";
import { getPath } from "../lib/dotted-path.mjs";
import { companionSlots } from "../abilities/companions.mjs";
import { carriedWeight6, capacity6, creatureLoad, load6, riderBodyTip, seatLacksDerived } from "../lib/capacity.mjs";
import { loadRule, loadRuleCite } from "../lib/load-rule.mjs";
import { mountOf } from "../lib/mount.mjs";
import { canScatter } from "./caltrops-scatter.mjs";
import { getLoadout, heldHandsClause } from "./loadout.mjs";
import { attackTypeOfRow, heldGrip } from "./attack-mods.mjs";
import { heldDieTip } from "./weapon-figures.mjs";
import { weaponTips } from "../character-sheet/attack-tips.mjs";
import { setRows, awayView } from "./weapon-set-view.mjs";
import { wearLocation, wearLabel } from "./wear.mjs";
import { WEAR, WEAR_ICONS } from "./config.mjs";
import { containerReport, containedIn, contentsOf, isContainer, lockBypass } from "./containers.mjs";
import { canPick, canBash } from "./locks.mjs";
import { capacityTip } from "./printed-layers.mjs";
import { strapOf, overlayEnabled as shieldOverlayEnabled } from "./overlays/shield-variants.mjs";
import { lightTypeOf } from "./sheet.mjs";
import { bearerLights } from "../lib/light.mjs";
import { canSplit, divertsEquip } from "./item-sheet/stack.mjs";
import { stoneLabel, gpLabel } from "../lib/figure-text.mjs";
import { isEquippable, isWorn, weight6Of, isGoods, isBodyWeapon, isClothing, isCurrency, stackCountOf, shownName, ownNameOf, madeName, slotUse, STONE } from "../lib/item-model.mjs";
import { offersCount } from "../lib/storage-logic.mjs";
import { countView } from "../lib/stack-count.mjs";
import { blindTo, fillOf } from "../lib/stack-fill.mjs";
import { actorInFight } from "../lib/actor-read.mjs";
import { planConsolidate, identityIndex } from "./consolidate.mjs";
import { wearableSlots } from "./profiles.mjs";
import { coinTotalGC } from "../lib/money-logic.mjs";
import { coinOrderView } from "../lib/coin-order.mjs";
import { WEAR_SLOT_ORDER, WEAR_SLOTS, ACTOR_TYPE, ITEM_TYPE, slotCapacitySource } from "../lib/vocab.mjs";
import { libStorage, toNum as num } from "../lib/util.mjs";
import { depositReach, listsWhenEmpty, pinnedPlaces, reachScan } from "../location/reach.mjs";
import { GROUND_FLAG, isGroundPile } from "../lib/place.mjs";
import { SET_DOWN_FLAG } from "../location/ground.mjs";
import { pileRowFacts } from "../location/ground-logic.mjs";
import { spendPicks } from "../lib/picks.mjs";
import { itemRunRowFor } from "../lib/item-run-row-view.mjs";

const loc = makeLoc(LANG);

/** @typedef {import("./loadout.mjs").Loadout} Loadout */

/** @typedef {{item: Item.Stored, canTwoHand?: boolean, gripBlocked?: boolean, wieldTwoHanded?: boolean, grip: string}} LoadoutWeapon */

/** @typedef {Omit<Loadout, "weapons"> & {weapons: LoadoutWeapon[]}} GearLoadout  The loadout, its weapons as a row reads them. */

/** @typedef {ReturnType<typeof heldGrip>} Held */

/** @typedef {{action: string, icon: string, title: string, cls: string, attrs: string}} Ctl  One control on a row. */

/** @typedef {{action: string, icon: string, label: string, tip: string, itemUuid: string, disabled?: boolean}} RunPress */

/** @typedef {ReturnType<typeof containerReport>[number]} ContainerReport */

/** @typedef {{loadout: GearLoadout, lights: BearerLight[], reports: Map<string, ContainerReport>, wieldedIds: Set<string>, identity: ReturnType<typeof identityIndex>, editing: boolean}} RowContext  What every row of one build reads. */

/** @typedef {ReturnType<typeof groundRowOf> & {open?: boolean, foldLabel?: string}} GroundRow */

/** @typedef {{item: Item.Stored, index: number, companion: Actor.Stored | null}} CompanionRow */

/** @typedef {{id: string, type: string, lit?: boolean, shielded?: boolean}} BearerLight */

/** The partials the tab includes, which a sheet showing it preloads. */
export const GEAR_TAB_TEMPLATES = Object.freeze(["gear-tab", "gear-row", "purse"].map((n) => `modules/${MODULE_ID}/templates/equipment/${n}.hbs`));

/** The suffix of the system's own word (`ACKS.EncumbranceTitle.*`) for each load state the Load note names. */
const SYSTEM_LOAD_WORD = Object.freeze({ unencumbered: "Unencumbered", light: "Low", loaded: "Medium", heavy: "High", overburdened: "Overburdened" });

/**
 * What a row says under its name: damage for a weapon, AC for armour, worth for coin, weight for goods.
 * @param {Item.Stored} item
 * @param {Held | null} held
 * @returns {string}
 */
function lineOf(item, held) {
  const parts = [];
  if (item.type === ITEM_TYPE.weapon) parts.push(held?.formula ?? "");
  if (item.type === ITEM_TYPE.armor) parts.push(`AC ${num(getPath(item, "system.ac.value"))}`);
  if (isCurrency(item)) parts.push(gpLabel(coinTotalGC([item])));
  // `weight6Of` already weighs the whole stack (it reads the bundle size, and
  // a coin's count against how many make a stone).
  const w6 = weight6Of(item);
  if (w6 > 0 && !isClothing(item)) parts.push(`${stoneLabel(w6)} st`);
  return parts.filter(Boolean).join(" · ");
}

/**
 * `{lightId: "x"}` → `data-light-id="x"`: the attributes the sheet's action reads back off `dataset`.
 * @param {Record<string, unknown>} data
 * @returns {string}
 */
const attrsOf = (data) =>
  Object.entries(data)
    .map(([k, v]) => `data-${k.replaceAll(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}="${foundry.utils.escapeHTML(String(v))}"`)
    .join(" ");

/**
 * One control on a row. `data` becomes `data-*` attributes the sheet's action reads.
 * @param {string} action
 * @param {string} icon
 * @param {string} title
 * @param {Record<string, unknown>} [data]
 * @param {string} [cls]
 * @returns {Ctl}
 */
const ctl = (action, icon, title, data = {}, cls = "") => ({ action, icon, title, cls, attrs: attrsOf(data) });

/**
 * One of an item's run presses as a state control: its uuid is the one attribute the sheet's action reads, and a press that is off says so to assistive technology.
 * @param {RunPress} press
 * @returns {Ctl}
 */
const runPressCtl = (press) => {
  const c = ctl(press.action, press.icon, `${press.label}: ${press.tip}`, { itemUuid: press.itemUuid }, press.disabled ? "is-off" : "");
  return press.disabled ? { ...c, attrs: `${c.attrs} aria-disabled="true"` } : c;
};

/**
 * What the stack keeps when this row's equip control is pressed, or null when
 * the press takes none off a stack. It asks the very test the equip write
 * itself is diverted by (`divertsEquip`), so a tooltip never promises a divide
 * the press will not make.
 * @param {Item.Stored} item
 * @returns {number | null}
 */
function stackKeptOnEquip(item) {
  return divertsEquip(item, { system: { equipped: true } }) ? (stackCountOf(item) ?? 0) - 1 : null;
}

/**
 * One state control's tooltip: `plain` where the press takes nothing off a
 * stack, `one` (which names what the stack keeps) where it takes one.
 * @param {Item.Stored} item
 * @param {string} plain
 * @param {string} one
 * @returns {string}
 */
function equipTitle(item, plain, one) {
  const rest = stackKeptOnEquip(item);
  return rest === null ? game.i18n.localize(plain) : game.i18n.format(one, { rest: String(rest) });
}

/**
 * The mode of a weapon's attack row, `melee` or `missile`: the part of its roll id (`atk:<mode>`) after the colon.
 * @param {Item.Stored} item
 * @returns {"melee" | "missile"}
 */
const attackKeyOf = (item) => (getPath(item, "system.melee") || !getPath(item, "system.missile") ? "melee" : "missile");

/**
 * A figure as a tooltip prints it: at most two decimals, no trailing zeros.
 * @param {unknown} n
 * @returns {string}
 */
const shown = (n) => String(Math.round(Number(n) * 100) / 100);

/**
 * Whether this seat's user is the Judge; false while `game.user` is not set.
 * @returns {boolean}
 */
export const seatIsGM = () => Boolean(getPath(game, "user.isGM"));

/**
 * Whether the tab is a creature's rather than a character's: a creature has no
 * Unarmed row, mount, favourite star or grip control.
 * @param {Actor.Stored} actor
 * @returns {boolean}
 */
export const isCreature = (actor) => actor.type !== ACTOR_TYPE.character;

/**
 * Whether the tab lists this item of the actor: goods, and on a creature not
 * its body (its natural attacks) nor its spoils.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @returns {boolean}
 */
export const isListed = (actor, item) => isGoods(item) && !(isCreature(actor) && (isBodyWeapon(actor, item) || Boolean(getPath(item, `flags.${MODULE_ID}.spoil`))));

/**
 * The stack controls of a row, drawn first and apart from the rest: Use… on a
 * row whose stack has something left to use, and Consolidate where the plan would
 * move something (`planConsolidate`). Its tooltip names each place it draws from
 * with all the drawn rows there hold, not only the part a top-up takes. A player's Consolidate in a fight is drawn greyed (`is-off`) and
 * stays pressable, since the press says why it does nothing; the Judge's looks as
 * usual. Nothing is offered a viewer who does not own the actor.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @param {RowContext} ctx
 * @returns {Ctl[]}
 */
function fillControls(actor, item, ctx) {
  /** @type {Ctl[]} */
  const out = [];
  if (!actor.isOwner) return out;
  const fill = fillOf(item);
  // A seat not told the item counts anything at all is offered nothing on it.
  if (!fill || (fill.unseen && !seatIsGM())) return out;
  // A seat not told the count is offered Use… whatever is left: its absence would tell an empty stack.
  if (fill.left > 0 || blindTo(fill)) out.push(ctl("useStack", "fa-solid fa-hand-holding", game.i18n.localize("ACKS-LIB.stack.use")));
  const plan = planConsolidate(actor, item, { identity: ctx.identity });
  if (!plan.draws.length) return out;
  const places = new Map();
  for (const draw of plan.draws) {
    const place = draw.container?.name ?? wearLabel(wearLocation(actor, draw.item, ctx.loadout));
    places.set(place, (places.get(place) ?? 0) + (fillOf(draw.item)?.left ?? draw.take));
  }
  const list = [...places].map(([place, n]) => game.i18n.format("ACKS-EQUIPMENT.consolidate.line", { n: shown(n), place })).join(" · ");
  const waits = !seatIsGM() && actorInFight(actor);
  const press = ctl("consolidateStack", "fa-solid fa-layer-group", game.i18n.format("ACKS-EQUIPMENT.consolidate.tip", { list }), {}, waits ? "is-off" : "");
  out.push(waits ? { ...press, attrs: `${press.attrs} aria-disabled="true"` } : press);
  return out;
}

/**
 * The light controls of a row: the source itself, never a stowed one (the
 * caller leaves those out); a torch STACK readies a torch instead.
 * @param {Item.Stored} item
 * @param {BearerLight[]} lights
 * @returns {Ctl[]}
 */
function lightControls(item, lights) {
  const lightType = lightTypeOf(item);
  if (!lightType) return [];
  if (lightType === "torch" && item.type === ITEM_TYPE.item) return [ctl("readyTorch", "fa-solid fa-fire-flame-simple", game.i18n.localize("ACKS-EQUIPMENT.action.readyHint"))];
  const lit = lights.find((l) => l.type === lightType && l.lit);
  const held = lit || lights.find((l) => l.type === lightType && l.shielded);
  if (!held) return [ctl("lightAction", "fa-solid fa-fire-flame-curved", game.i18n.localize("ACKS-EQUIPMENT.light.light"), { light: "light", lightType })];
  const out = [ctl("lightAction", "fa-solid fa-fire", game.i18n.localize("ACKS-EQUIPMENT.light.douse"), { light: "lightToggle", lightId: held.id })];
  if (lightType === "lantern") out.push(ctl("lightAction", "fa-solid fa-fire-flame-simple acks-extras-gi--old-lantern", game.i18n.localize("ACKS-EQUIPMENT.light.shutter"), { light: "lightShield", lightId: held.id }));
  return out;
}

/**
 * The controls a row offers its owner, in three groups: the roll, the state
 * toggles, and the housekeeping. An item the carrier runs adds its presses
 * (`run`, `itemRunRowFor`) to the state toggles: Raise, Lower and Card for a
 * toggle, Use for a used-up kind, the last off once nothing is left.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @param {RowContext} ctx  `editing` off leaves the housekeeping out
 * @param {{presses?: RunPress[]} | null} [run]
 * @returns {{roll: string | null, state: Ctl[], keep: Ctl[]}}
 */
function rowControls(actor, item, { loadout, lights, editing }, run = null) {
  const roll = item.type === ITEM_TYPE.weapon ? `wpn:${item.id}:atk:${attackKeyOf(item)}` : null;
  /** @type {Ctl[]} */
  const state = [];
  /** @type {Ctl[]} */
  const keep = [];
  if (!actor.isOwner) return { roll, state, keep };

  const stowed = Boolean(containedIn(item));
  if (stowed) state.push(ctl("takeOut", "fa-solid fa-arrow-up-from-bracket", game.i18n.localize("ACKS-EQUIPMENT.container.takeOut")));
  for (const press of run?.presses ?? []) state.push(runPressCtl(press));

  if (item.type === ITEM_TYPE.weapon && !item.getFlag(MODULE_ID, ITEM_FLAGS.THROWN_STATE)) {
    const equipped = Boolean(getPath(item, "system.equipped"));
    const title = equipped ? game.i18n.localize("ACKS-EQUIPMENT.action.sheathe") : equipTitle(item, "ACKS-EQUIPMENT.action.draw", "ACKS-EQUIPMENT.action.drawOne");
    state.push(ctl("toggleEquip", equipped ? "fa-solid fa-box-archive" : "fa-solid fa-hand-fist", title));
    const entry = loadout.weapons.find((w) => w.item.id === item.id);
    if (!isCreature(actor) && entry?.canTwoHand) {
      const gripState = entry.gripBlocked ? "blocked" : entry.wieldTwoHanded ? "twoHand" : "oneHand";
      state.push(
        ctl("cycleGrip", "fa-solid fa-hands", game.i18n.format(entry.gripBlocked ? "ACKS-EQUIPMENT.grip.blocked" : "ACKS-EQUIPMENT.grip.cycle", {
          grip: game.i18n.localize(`ACKS-EQUIPMENT.grip.${entry.grip}`),
        }), {}, `is-${gripState}`),
      );
    }
  } else if (item.type === ITEM_TYPE.armor) {
    const equipped = Boolean(getPath(item, "system.equipped"));
    const title = equipped ? game.i18n.localize("ACKS.items.Unequip") : equipTitle(item, "ACKS.items.Equip", "ACKS-EQUIPMENT.action.equipOne");
    state.push(ctl("toggleEquip", equipped ? "fa-solid fa-shirt" : "fa-regular fa-shirt", title));
    if (getPath(item, "system.type") === "shield" && shieldOverlayEnabled() && !stowed) {
      const strap = strapOf(item);
      state.push(ctl("cycleStrap", strap === "hand" ? "fa-solid fa-hand" : "fa-solid fa-shield-halved", game.i18n.localize("ACKS-EQUIPMENT.strap.cycle"), {}, `is-${strap}`));
    }
  } else if (!isEquippable(item) && wearableSlots(item).length) {
    const worn = isWorn(item);
    const slot = wearableSlots(item)[0];
    state.push(ctl("toggleWear", worn ? "fa-solid fa-circle-minus" : "fa-solid fa-circle-plus", game.i18n.format(`ACKS-EQUIPMENT.action.${worn ? "remove" : "wear"}`, { slot: wearLabel(slot) }), { slot }));
  }

  if (!stowed) state.push(...lightControls(item, lights));

  // A stack with somewhere to be worn splits ONE out to wear it; any other
  // stack divides, a count of the owner's choosing into a row of its own.
  if (canSplit(item)) state.push(ctl("splitStack", "fa-solid fa-scissors", loc("equipment.split")));
  else if (offersCount(item) && (stackCountOf(item) ?? 0) > 1) state.push(ctl("divideStack", "fa-solid fa-scissors", game.i18n.localize("ACKS-LIB.stack.divide")));
  if (canScatter(actor, item)) state.push(ctl("caltropsScatter", "fa-solid fa-arrow-down-to-line", game.i18n.localize("ACKS-EQUIPMENT.caltrops.scatter.tip")));
  if (!isCreature(actor) && "favorite" in item.system) {
    const on = getPath(item, "system.favorite");
    state.push(ctl("itemFavorite", on ? "fa-solid fa-star" : "fa-regular fa-star", game.i18n.localize(on ? "ACKS.items.RemoveFromFavorites" : "ACKS.items.AddToFavorites"), {}, on ? "is-on" : ""));
  }
  if (editing) keep.push(ctl("itemEdit", "fa-solid fa-pen", game.i18n.localize("ACKS.Edit")), ctl("itemDelete", "fa-solid fa-trash", game.i18n.localize("ACKS.Delete")));
  return { roll, state, keep };
}

/**
 * May the viewer set this container down on the ground? Its owner may, on a
 * character's own actor (an unlinked token's actor is refused for every seat,
 * `location/ground-logic.mjs`), and only a container carried at the top level:
 * one inside another goes down with the container it is in.
 * @param {Actor.Stored | null | undefined} actor
 * @param {Item.Stored} item
 * @returns {boolean}
 */
export const canSetDown = (actor, item) => Boolean(actor?.isOwner) && !actor?.isToken && !containedIn(item);

/**
 * The container header's own controls: fold, the lock, pick and bash, empty, set down.
 * @param {Actor.Stored} actor
 * @param {ContainerReport} report
 * @returns {Ctl[]}
 */
export function containerControls(actor, report) {
  /** @type {Ctl[]} */
  const out = [];
  // Unlock and Empty open a locked container in one click: the key's holder
  // has them, and a Judge has them with a warning on press (`passLock`).
  const mayBypass = lockBypass(actor, report.item).allowed;
  // Folding a container writes its record, so it is the owner's like the rest.
  if (!actor.isOwner) return out;
  if (report.visible) {
    out.push(ctl("containerToggle", report.concealed ? "fa-solid fa-chevron-right" : "fa-solid fa-chevron-down", game.i18n.localize(report.concealed ? "ACKS-EQUIPMENT.container.expand" : "ACKS-EQUIPMENT.container.collapse")));
  }
  if (mayBypass) out.push(ctl("containerLock", report.locked ? "fa-solid fa-unlock" : "fa-solid fa-lock", game.i18n.localize(report.locked ? "ACKS-EQUIPMENT.container.unlock" : "ACKS-EQUIPMENT.container.lock")));
  if (report.locked) {
    if (canPick(actor)) out.push(ctl("containerPick", "fa-solid fa-key", game.i18n.localize("ACKS-EQUIPMENT.container.pick")));
    if (canBash(actor)) out.push(ctl("containerBash", "fa-solid fa-hammer", `${game.i18n.localize("ACKS-EQUIPMENT.container.bash")}. ${game.i18n.localize("ACKS-LIB.throwDialog.boardTip")}`));
  }
  if (mayBypass) out.push(ctl("containerEmpty", "fa-solid fa-box-open", game.i18n.localize("ACKS-EQUIPMENT.container.empty")));
  // A locked container goes down whole, its lock in its flags: storage never refuses a shut one.
  if (canSetDown(actor, report.item)) out.push(ctl("containerSetDown", "fa-solid fa-arrow-down-to-line", game.i18n.localize("ACKS-EQUIPMENT.container.setDown")));
  return out;
}

/**
 * What the attack button of a weapon row sends the system, as `rollById` does:
 * the kind of attack and, on a melee attack, the grip the weapon is held in.
 * @param {Item.Stored} item
 * @param {Held} held
 * @returns {{attackType: string, damageMode: string | null}}
 */
function tipHow(item, held) {
  const key = attackKeyOf(item);
  return { attackType: attackTypeOfRow(item, key), damageMode: key === "melee" ? held.mode : null };
}

/**
 * One gear row. A container row carries its contents and its capacity bar.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @param {RowContext} ctx
 * @param {number} [depth]
 * @returns {Record<string, unknown>}
 */
function rowOf(actor, item, ctx, depth = 0) {
  const { loadout, reports, wieldedIds } = ctx;
  // The mapper's quill and parchment are listed at the hands while the role is
  // held; the row says why a plain item sits there.
  const kit = loadout.mappingKit.some((k) => k.id === item.id);
  // A weapon's die is the one its row rolls: the grip it is held in.
  const held = item.type === ITEM_TYPE.weapon ? heldGrip(actor, item) : null;
  const { qty, stack, countTip, face } = countView(item, { fill: true });
  const fill = fillOf(item);
  const run = itemRunRowFor(item);
  // A weapon dropped or thrown is away: it carries its tag and its Pick up.
  const away = item.type === ITEM_TYPE.weapon ? awayView(item) : null;
  // A wielded weapon's attack button and damage line name the parts the roll
  // would carry for a front attack. Only wielded rows ask: each read asks the
  // seam's questions, and the loadout under them is rebuilt per question.
  const tips = held && wieldedIds.has(item.id) ? weaponTips(actor, item, tipHow(item, held)) : null;
  const row = /** @type {Record<string, unknown> & {container: object | null}} */ ({
    id: item.id,
    ...shownName(item),
    nameTip: ownNameOf(item) ? madeName(item) : "",
    img: item.img,
    line: [lineOf(item, held), kit ? loc("equipment.kitInHand") : "", away?.note ?? ""].filter(Boolean).join(" · "),
    away: away ? { ...away, canPick: actor.isOwner } : null,
    lineTip: held ? [heldDieTip(held), tips?.damage].filter(Boolean).join(" ") : "",
    attackTip: tips?.attack ?? "",
    qty,
    stack,
    countTip,
    face,
    filled: Boolean(fill) && !blindTo(fill),
    wielded: wieldedIds.has(item.id),
    run,
    controls: { ...rowControls(actor, item, ctx, run), fill: fillControls(actor, item, ctx) },
    isMoney: isCurrency(item),
    container: null,
  });
  const report = reports.get(item.id);
  if (report && depth < 3) {
    const stated = report.capacityStone !== null;
    const cap6 = stated ? report.capacityStone * STONE : 0;
    const rows = report.visible && !report.concealed ? report.contents.map((/** @type {Item.Stored} */ c) => rowOf(actor, c, ctx, depth + 1)) : [];
    row.container = {
      pct: cap6 > 0 ? Math.min(100, Math.round((report.load6 / cap6) * 100)) : report.over ? 100 : 0,
      ticks: cap6 > 0 ? [25, 50, 75] : [],
      // A container that declares it holds gear and states no size: no limit is
      // counted, the row shows the load alone, and its tooltip is the page the
      // size prints on.
      load: `${stoneLabel(report.load6)}${stated ? ` / ${report.capacityStone}` : ""} st`,
      capacityTip: stated ? "" : capacityTip(item),
      over: report.over,
      locked: report.locked,
      concealed: report.concealed,
      visible: report.visible,
      rows,
      count: report.contents.length,
      hint: !report.visible ? game.i18n.localize("ACKS-EQUIPMENT.container.lockedHint") : !report.concealed && !rows.length ? game.i18n.localize("ACKS-EQUIPMENT.container.emptyHint") : "",
      controls: containerControls(actor, report),
    };
  }
  return row;
}

/**
 * The staging-pick key of one line on a pile. It carries the pile's id and the
 * item's, so two piles listing like-named rows never share a typed amount
 * across a redraw (`lib/picks.mjs`).
 * @param {{id: string | null} | null | undefined} pile
 * @param {string | null} itemId
 * @returns {string}
 */
export const pileTakePick = (pile, itemId) => `take-${pile?.id}-${itemId}`;

/**
 * One line per row the pile holds, as its Take control reads it. A line is
 * takeable by the viewer's own seat (the sheet is editable) and either stamped
 * to the viewer, who takes their own goods from anywhere, or the viewer
 * reaches the pile, where anyone standing at it takes any row.
 * A row inside a container names it.
 * @param {Actor.Stored} actor the viewer's character
 * @param {Actor.Stored} pile the pile
 * @param {Item.Stored[]} stored the goods on the pile, as `storedItems` lists them
 * @param {boolean} reaches whether the viewer reaches the pile
 */
function pileLines(actor, pile, stored, reaches) {
  const api = libStorage();
  const names = new Map(stored.map((i) => [i.id, i.name]));
  return stored.map((i) => {
    const qty = stackCountOf(i) ?? 1;
    const boxId = containedIn(i);
    return {
      id: i.id,
      name: i.name,
      qty,
      stack: qty > 1,
      inName: boxId && names.has(boxId) ? names.get(boxId) : "",
      pick: pileTakePick(pile, i.id),
      canTake: actor.isOwner && (api?.ownerOf(i)?.uuid === actor.uuid || reaches),
    };
  });
}

/**
 * The words of a ground pile's row, from the facts `pileRowFacts` reads off the
 * pile: its label (the container's name now, else the one it had when set
 * down), whether it is at risk, the goods as "name ×qty" for the line's
 * tooltip, where Pick up puts the container back, and the lines the row
 * unfolds to.
 *
 * The owner's row (`bystander` false) speaks of the viewer's goods; a
 * bystander's row, a pile at which the viewer stands holding none of theirs,
 * names whose pack it is and speaks of everything on it.
 * @param {Actor.Stored} actor the viewer's character
 * @param {Actor.Stored} provider the pile
 * @param {Item.Stored[]} items what the pile holds of the viewer's, as `providersFor` lists it; empty for a bystander
 * @param {object} [opts]
 * @param {Item.Stored[]} [opts.stored] every good on the pile, for the lines
 * @param {boolean} [opts.bystander] the row is a pile of someone else's
 * @param {boolean} [opts.reaches] the viewer reaches the pile
 */
export function groundRowOf(actor, provider, items, { stored = [], bystander = false, reaches = false } = {}) {
  const api = libStorage();
  const flag = /** @type {{ownerUuid: string, ownerName?: string, containerName: string} | null} */ (provider.getFlag(MODULE_ID, GROUND_FLAG) ?? null);
  /**
   * @param {Item.Stored[]} list
   * @param {string | null} viewerUuid
   */
  const factsOf = (list, viewerUuid) =>
    pileRowFacts({
      flag: /** @type {{ownerUuid: string, containerName: string}} */ (flag),
      items: list.map((i) => ({
        name: i.name,
        quantity: stackCountOf(i) ?? 1,
        ownerUuid: api?.ownerOf(i)?.uuid ?? null,
        setDown: i.getFlag(MODULE_ID, SET_DOWN_FLAG) ?? null,
      })),
      viewerUuid: /** @type {string} */ (viewerUuid),
    });
  const lines = pileLines(actor, provider, stored, reaches);
  const listed = lines.map((l) => `${l.name} ×${l.qty}`).join(" · ");
  const base = { lines, canTake: lines.some((l) => l.canTake), bystander };

  if (bystander) {
    // The container is read as the owner's view of the pile reads it.
    const facts = factsOf(stored, flag?.ownerUuid ?? null);
    const owner = api?.resolveActorSync(flag?.ownerUuid)?.name || flag?.ownerName || "";
    return {
      ...base,
      label: owner
        ? loc("equipment.groundOf", { owner, container: facts.container })
        : game.i18n.format("ACKS-LOCATION.ground.name", { name: facts.container }),
      container: facts.container,
      count: lines.length,
      atRisk: true,
      atRiskTip: loc("equipment.atRiskTipOther"),
      lineTip: listed,
      pickUpTip: "",
    };
  }

  const facts = factsOf(items, actor.uuid);
  return {
    ...base,
    label: game.i18n.format("ACKS-LOCATION.ground.name", { name: facts.container }),
    container: facts.container,
    count: facts.count,
    atRisk: facts.atRisk,
    atRiskTip: facts.atRisk ? loc("equipment.atRiskTip") : "",
    lineTip: facts.lines.map((l) => `${l.name} ×${l.quantity}`).join(" · "),
    pickUpTip: facts.worn && facts.slot ? loc("equipment.pickUp", { slot: wearLabel(facts.slot) }) : loc("equipment.pickUpCarried"),
  };
}

/**
 * A place kept off-person, as the Kept elsewhere rule lists it. A ground pile
 * carries a `ground` block of its own words, takes no deposit from anyone (a
 * Judge included) and is never pinned: a pin would give reach to it from
 * anywhere. Its Open needs OBSERVER on the pile, and its own sheet's Storage tab
 * then lists its goods. `items` is what the place holds of the viewer's; a
 * pile row with none (`bystander`) is one the viewer stands at.
 * @param {Actor.Stored} actor
 * @param {Actor.Stored} provider
 * @param {Item.Stored[]} items
 * @param {number} coinGC
 * @param {boolean} pinned
 * @param {ReturnType<typeof reachScan>} scan
 * @param {{bystander?: boolean}} [opts]
 */
function placeRow(actor, provider, items, coinGC, pinned, scan, { bystander = false } = {}) {
  const api = /** @type {NonNullable<ReturnType<typeof libStorage>>} */ (libStorage());
  const reach = depositReach(actor, provider, { scan });
  /** @type {GroundRow | null} */
  const ground = isGroundPile(provider)
    ? groundRowOf(actor, provider, items, { stored: api.storedItems(provider).filter(isGoods), bystander, reaches: reach.can })
    : null;
  const count = ground && bystander ? ground.count : items.length;
  return {
    uuid: provider.uuid,
    name: provider.name,
    img: provider.img,
    isVault: Boolean(api.vaultOwnerUuid(provider)),
    line: game.i18n.format(bystander && ground ? countKey(`${LANG}.equipment.groundLine`, count) : countKey(`${LANG}.equipment.placeLine`, count), { n: String(count), gp: String(coinGC) }),
    coinGC,
    canReach: reach.can,
    // Storage refuses to stamp a token's own actor as an owner.
    canDeposit: !ground && !actor.isToken && (reach.can || seatIsGM()),
    reachReason: reach.can || ground ? "" : game.i18n.format(`ACKS-LOCATION.storage.reach.${reach.reason}`, { scene: String(/** @type {string | null | undefined} */ (getPath(reach.scene, "name")) ?? "") }),
    pinned,
    canPin: !ground,
    canOpen: !ground || provider.testUserPermission(game.user, "OBSERVER"),
    ground,
    // Pick up is the owner's, from anywhere: it moves what is stamped to the
    // viewer, so a row with none of the viewer's goods has nothing to pick up.
    canRetrieve: items.length > 0,
  };
}

/**
 * Take one line off a pile onto the character. A stack takes the amount typed
 * in its staging pick, the whole stack when the box is blank; the pick is
 * spent before the move so the redraw shows what the pile holds now. The move
 * is storage's own `retrieve`, which relays to the Judge's seat where this seat
 * does not own the pile, and lands what it takes loose (what a container held
 * goes with it, whole).
 * @param {Actor.Stored} actor the character taking
 * @param {Actor} pile the pile
 * @param {string} itemId the line's row on the pile
 * @param {ParentNode|null} row the element holding the line's pick
 * @returns {Promise<object|null>} what `retrieve` answered, or null when nothing was asked
 */
export async function takeFromPile(actor, pile, itemId, row = null) {
  const api = libStorage();
  if (!api || !pile || !itemId) return null;
  const pick = pileTakePick(pile, itemId);
  const raw = /** @type {HTMLInputElement | null | undefined} */ (row?.querySelector(`input[data-pick="${pick}"]`))?.value ?? "";
  const quantity = raw === "" || !Number.isFinite(Number(raw)) ? null : Number(raw);
  spendPicks(row ?? undefined, [pick]);
  return api.retrieve(pile, actor, [{ id: itemId, quantity }]);
}

/** The token fields a move changes: where it stands. */
const MOVE_KEYS = Object.freeze(["x", "y", "elevation"]);

/**
 * Is this token the actor's or a pile's? Only such a token can change which
 * piles the actor stands at; every other token is answered with nothing, so a
 * live scene's steps cost an open sheet one comparison each.
 * @param {Actor.Stored} actor the sheet's actor
 * @param {TokenDocument} token
 */
export function isOursOrPile(actor, token) {
  const ours = actor?.isToken ? token?.uuid === actor.token?.uuid : Boolean(token?.actorId) && token.actorId === actor?.id;
  return ours || isGroundPile(token?.actor);
}

/**
 * Does this token update move the actor or a pile?
 * @param {Actor.Stored} actor the sheet's actor
 * @param {TokenDocument} token the token updated
 * @param {object} changes the update's changes
 */
export function movesForPiles(actor, token, changes) {
  if (MOVE_KEYS.every((k) => !(k in (changes ?? {})))) return false;
  return isOursOrPile(actor, token);
}

/**
 * The piles the character reaches that hold anything, as one string the sheet
 * compares across a move: the bystander rows the tab lists and the lines Take
 * is offered on both follow it, so a move that leaves it unchanged changes
 * nothing the tab draws.
 * @param {Actor.Stored} actor
 * @param {ReturnType<typeof reachScan> | null} [scan] a `reachScan` already taken
 */
export function pileReachKey(actor, scan = null) {
  const storage = libStorage();
  const piles = (storage?.providers() ?? []).filter(isGroundPile);
  if (!piles.length) return "";
  const pass = scan ?? reachScan(actor);
  return piles
    .filter((p) => depositReach(actor, p, { scan: pass }).can && (storage?.storedItems(p) ?? []).some(isGoods))
    .map((p) => p.uuid)
    .sort()
    .join("|");
}

/**
 * The creature the character rides, as the Mount rule lists it, or null on
 * foot or where the tab is a creature's. Its line is what it bears, the rider and their kit included, against
 * what it can where that is stated. The load is blank where the rider's body
 * weight is not known; the line's tooltip names where that weight is read from.
 * @param {Actor.Stored} actor
 */
function mountRow(actor) {
  if (isCreature(actor)) return null;
  const mount = mountOf(actor);
  if (!mount) return null;
  const cap6 = capacity6(mount);
  const load = load6(mount);
  const figures = { load: load === null ? "" : stoneLabel(load), max: cap6 === null ? "" : stoneLabel(cap6) };
  const line = load === null
    ? loc("equipment.mountLoadBlank")
    : loc(cap6 === null ? "equipment.mountLoad" : "equipment.mountLoadOf", figures);
  return {
    uuid: mount.uuid,
    name: mount.name,
    img: mount.img,
    line,
    lineTip: riderBodyTip(actor),
  };
}

/**
 * The companion slots the character's abilities confer, as rows: the creature
 * in the slot or the empty slot, and the ability that confers it. The slot and
 * its pointer are the abilities feature's (`abilities/companions.mjs`).
 * @param {Actor.Stored} actor
 */
function companionRows(actor) {
  if (isCreature(actor)) return [];
  return /** @type {CompanionRow[]} */ (companionSlots(actor)).map((s) => ({
    abilityId: s.item.id,
    index: s.index,
    empty: !s.companion,
    name: s.companion?.name ?? "",
    img: s.companion?.img ?? s.item.img,
    via: game.i18n.format("ACKS-EQUIPMENT.companion.via", { ability: s.item.name }),
  }));
}

/**
 * What the actor keeps off-person: the places the tab lists under Kept
 * elsewhere and the purse the coin order draws over them.
 * @param {Actor.Stored} actor
 * @param {Set<string>} openPiles the uuids of the piles the sheet has unfolded
 */
function keptElsewhere(actor, openPiles) {
  const storage = libStorage();
  const held = storage?.providersFor(actor) ?? [];
  const pinned = pinnedPlaces(actor);
  // One token pass for every place on the tab (reach.mjs `reachScan`).
  const scan = reachScan(actor);
  const elsewhere = held.map(({ provider, items, coinGC }) => placeRow(actor, provider, items, coinGC, pinned.has(provider.uuid), scan));
  // A place with nothing of this character's at it is listed on the narrow
  // rule (`reach.mjs` `listsWhenEmpty`): their vault, their pins, and where
  // they are standing. Anything wider puts a whole imported city on the tab.
  for (const p of storage?.providers() ?? []) {
    if (elsewhere.some((e) => e.uuid === p.uuid)) continue;
    // A pile is never pinned and never listed on the narrow rule: it is listed
    // for the character whose goods are in it (above) and for one that reaches
    // it while it holds anything, as a bystander's row, where Take is offered
    // on every line.
    if (isGroundPile(p)) {
      if (depositReach(actor, p, { scan }).can && (storage?.storedItems(p) ?? []).some(isGoods)) {
        elsewhere.push(placeRow(actor, p, [], 0, false, scan, { bystander: true }));
      }
      continue;
    }
    if (listsWhenEmpty(actor, p, { scan, pinned })) {
      elsewhere.push(placeRow(actor, p, [], 0, pinned.has(p.uuid), scan));
    }
  }
  // A pile's list is folded until the sheet opens it (`openPiles`, the sheet's
  // own state), so a redraw keeps what the viewer unfolded.
  for (const e of elsewhere) {
    if (!e.ground) continue;
    e.ground.open = e.ground.lines.length > 0 && openPiles.has(e.uuid);
    e.ground.foldLabel = loc(e.ground.open ? "equipment.pileHide" : "equipment.pileShow");
  }
  // The coin order is offered every store the tab lists: loose, the
  // containers, and each place under Kept elsewhere, a ground pile excepted:
  // arriving coin is never sent to the ground.
  const order = coinOrderView(actor, { places: elsewhere.filter((e) => !e.ground) });
  const purse = order.shown
    ? { ...order, note: loc("equipment.purseNote", { hand: gpLabel(order.onHandGp), kept: gpLabel(order.keptGp) }) }
    : null;
  return { elsewhere, purse };
}

/**
 * The character's Load bar: the burden against the maximum, the system's bands
 * and the set-down packs the figure leaves out.
 * @param {Actor.Stored} actor
 * @param {{ground?: {count?: number, bystander?: boolean, container?: string} | null}[]} elsewhere the places the tab lists
 */
function characterLoad(actor, elsewhere) {
  // The Load figure leaves out the character's own set-down packs; a pile of
  // someone else's they stand at was never counted in it.
  const setDownNames = elsewhere.flatMap((e) => (e.ground?.count && !e.ground.bystander ? [e.ground.container] : []));
  const enc = /** @type {{pct?: unknown, max6?: unknown, breakpoints?: {low?: unknown, mid?: unknown, high?: unknown}, encumbered?: boolean}} */ (getPath(actor, "system.encumbrance") ?? {});
  const pct = num(enc.pct);
  const bp = enc.breakpoints ?? {};
  // The burden is the one reader's (`load6`), so a seat core derived nothing
  // for reads what the owner does; the maximum is the stored one (`capacity6`)
  // where core's derived `max6` is absent.
  const value6 = load6(actor) ?? 0;
  const max6 = Number.isFinite(Number(enc.max6)) ? Number(enc.max6) : (capacity6(actor) ?? 0);
  // The system's own bands: past the maximum is overburdened; each breakpoint
  // below it slows the character a step further. Core derives the bands for the
  // owner and a Judge only, so another seat is told overburdened or nothing.
  const overburdened = enc.encumbered ?? (max6 > 0 && value6 > max6);
  const banded = !seatLacksDerived(actor);
  const state = overburdened
    ? "overburdened"
    : !banded ? null : pct > num(bp.high, 100) ? "heavy" : pct > num(bp.mid, 100) ? "loaded" : pct > num(bp.low, 0) ? "light" : "unencumbered";
  // The burden is core's figure after the carrying rules; the mass is summed
  // here, and the bar draws the difference as its phantom.
  const true6 = carriedWeight6(actor);
  const bar = loadBar({ value6, true6, max6, pct, breakpoints: bp });
  const figures = { load: stoneLabel(value6), max: stoneLabel(max6), carried: stoneLabel(true6) };
  return {
    pct: bar.pct,
    phantom: bar.phantom,
    ticks: bar.ticks,
    label: loc(bar.eased6 > 0 ? "equipment.loadLabelEased" : "equipment.loadLabel", figures),
    hint: bar.eased6 > 0 ? loc("equipment.loadEased", { eased: stoneLabel(bar.eased6) }) : "",
    // What is set down on the ground is not in the figure; the tooltip names it.
    tip: setDownNames.length ? loc("equipment.loadGround", { names: setDownNames.join(" · ") }) : "",
    state: state ? game.i18n.localize(`ACKS.EncumbranceTitle.${SYSTEM_LOAD_WORD[state]}`) : "",
    tone: state === "overburdened" || state === "heavy" ? "bad" : !state || state === "unencumbered" ? null : "warn",
  };
}

/** @type {Record<string, "bad" | "warn" | undefined>} The bar's tone for each standing of a creature's load. */
const CREATURE_TONE = { overloaded: "bad", encumbered: "warn" };

/**
 * A creature's Load bar, read as its Statblock reads it: the load against its
 * own maximum with a tick at its normal load, the words of
 * `ACKS-MONSTERS.enc.*`. The maximum and the speed share are the imported
 * load rule's; with none imported neither is drawn and the note's tooltip
 * names where the rule is printed. A rider of unknown weight leaves the load
 * blank.
 * @param {Actor.Stored} actor
 */
function creatureLoadView(actor) {
  const c = creatureLoad(actor);
  const ruled = loadRule(actor);
  const word = (/** @type {string} */ key, /** @type {Record<string, string>} */ data = {}) => game.i18n.format(`ACKS-MONSTERS.enc.${key}`, data);
  const parts = [];
  parts.push(c.stone === null ? word("loadUnknown") : word("loadCarried", { stone: stoneLabel(c.stone * STONE) }));
  if (c.normal === null) parts.push(word("setLoad"));
  else {
    parts.push(word("loadNormal", { n: String(c.normal) }));
    if (c.max !== null) parts.push(word("loadMax", { n: String(c.max) }));
    if (ruled.speedShare !== null && c.speedFactor !== null) parts.push(`${word("speed")} ×${c.speedFactor}`);
  }
  const noRule = c.normal !== null && (c.max === null || ruled.speedShare === null);
  const rider = c.rider ? { line: c.rider.stone === null ? word("riderBlank", { name: c.rider.name }) : word("rider", { name: c.rider.name, stone: String(c.rider.stone) }), tip: c.rider.tip } : null;
  return {
    pct: c.pct ?? 0,
    phantom: 0,
    ticks: c.normalPct === null ? [] : [c.normalPct],
    label: parts.join(" · "),
    hint: word("barTip"),
    tip: noRule ? word("noRule", { cite: loadRuleCite(actor) ?? word("ruleCite") }) : "",
    state: c.stone === null || c.state === "unknown" ? "" : word(c.state),
    tone: CREATURE_TONE[c.state] ?? null,
    rider,
  };
}

/**
 * Build the tab's data.
 * @param {Actor.Stored} actor
 * @param {object} [opts]
 * @param {Set<string>} [opts.openPiles] the uuids of the piles whose list the sheet has unfolded
 * @param {Loadout} [opts.loadout] the actor's loadout, when the caller holds one for this read
 * @param {boolean} [opts.editing] whether the tab offers what sets the gear up; a sheet with no edit mode always does
 */
export function buildEquipmentTab(actor, { openPiles = new Set(), loadout: readLoadout, editing = true } = {}) {
  const creature = isCreature(actor);
  const companions = companionRows(actor);
  const loadout = /** @type {GearLoadout} */ (readLoadout ?? getLoadout(actor));
  const lights = bearerLights(actor);
  const reports = new Map(containerReport(actor).map((/** @type {ContainerReport} */ r) => [r.item.id, r]));
  const wieldedIds = new Set(loadout.weapons.map((w) => w.item.id));
  const ctx = { loadout, lights, reports, wieldedIds, identity: identityIndex(), editing };

  // Where everything sits, decided once by the feature's own resolver.
  const where = new Map();
  for (const item of actor.items) {
    if (!isListed(actor, item)) continue;
    where.set(item.id, wearLocation(actor, item, loadout));
  }

  // Every slot in the lib's order; a weapon in both hands then folds the two
  // hand places into one row rather than taking a place of its own.
  const places = bridgeHands(WEAR_SLOT_ORDER.map((key) => {
    const items = actor.items.filter((i) => where.get(i.id) === key);
    // Two counts against two rules — magic by form, armour and weapons by
    // the body — and clothing against neither; the badge shows the larger. A
    // piece of the mapper's kit takes the hand it is listed at like a weapon.
    // The counts shown are the viewer's: magic not yet detected is not counted
    // for a player, and `use.full` is read against the same count, so a place
    // never reads full beside a badge under its cap.
    const use = slotUse(key, items, { viewer: { isGM: seatIsGM() }, actor });
    const kit = items.filter((i) => loadout.mappingKit.some((k) => k.id === i.id)).length;
    if (kit) {
      use.equip += kit;
      use.used = Math.max(use.equip, use.magic);
      use.full = use.full || (use.cap !== null && use.cap !== Infinity && use.equip > 1);
    }
    return {
      key,
      label: wearLabel(key),
      icon: `fa-solid ${/** @type {Record<string, string | undefined>} */ (WEAR_ICONS)[key] ?? /** @type {Record<string, {icon?: string} | undefined>} */ (WEAR_SLOTS)[key]?.icon ?? "fa-circle"}`,
      rows: items.map((i) => rowOf(actor, i, ctx)),
      empty: !items.length,
      hint: loc(`equipment.slotHint.${key}`),
      ...slotBadge(key, use, slotCapacitySource(key, actor), loc),
      full: use.full,
      equip: use.equip,
      magic: use.magic,
    };
  }));

  const loose = actor.items.filter((i) => where.get(i.id) === WEAR.carried);
  const stowedContainers = loose.filter(isContainer);
  const carriedItems = loose.filter((i) => !isContainer(i));
  /** @type {{key: string, label: string, test: (i: Item.Stored) => boolean}[]} */
  const kinds = [
    { key: "weapons", label: game.i18n.localize("ACKS.items.Weapons"), test: (i) => i.type === ITEM_TYPE.weapon },
    { key: "armour", label: game.i18n.localize("ACKS.items.Armors"), test: (i) => i.type === ITEM_TYPE.armor },
    { key: "coin", label: loc("equipment.coin"), test: (i) => isCurrency(i) || Boolean(getPath(i, "system.treasure")) },
    { key: "gear", label: loc("equipment.gear"), test: () => true },
  ];
  const carried = [];
  const taken = new Set();
  for (const kind of kinds) {
    const rows = carriedItems.filter((i) => !taken.has(i.id) && kind.test(i)).map((i) => {
      taken.add(i.id);
      return rowOf(actor, i, ctx);
    });
    if (rows.length) carried.push({ key: kind.key, label: kind.label, rows, note: kind.key === "coin" ? loc("equipment.coinNote") : "" });
  }

  const { elsewhere, purse } = keptElsewhere(actor, openPiles);
  const load = creature ? creatureLoadView(actor) : characterLoad(actor, elsewhere);
  return {
    load,
    hands: {
      used: loadout.handsUsed,
      budget: loadout.handBudget,
      style: wearLabel(`style.${loadout.activeStyle}`),
      clause: heldHandsClause(loadout),
      untrained: !creature && !loadout.styleProficient,
    },
    weaponSets: setRows(actor),
    places,
    carried,
    carriedCount: carriedItems.length,
    count: where.size,
    stowed: stowedContainers.map((i) => rowOf(actor, i, ctx)),
    elsewhere,
    purse: purse && !editing ? { ...purse, choice: false } : purse,
    mount: mountRow(actor),
    companions,
    companionsNote: companions.length
      ? game.i18n.format("ACKS-EQUIPMENT.companion.count", { n: String(companions.filter((c) => !c.empty).length), of: String(companions.length) })
      : "",
    hasContainers: reports.size > 0,
    unarmed: !creature && !loadout.weapons.length,
    creature,
    editable: actor.isOwner,
    editing: actor.isOwner && editing,
  };
}

export { contentsOf };
