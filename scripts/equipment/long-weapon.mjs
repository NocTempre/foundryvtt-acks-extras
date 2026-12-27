// @ts-check
/* global Hooks */
/**
 * A long weapon in a melee attack (RR p. 127, p. 296): the line of the system's
 * attack window that says it reaches past an ally, or that the target is out of
 * reach, and the shaft an unmodified 1 breaks. A weapon with a broken shaft
 * strikes as the dagger or the staff that is left of it, at the page's figure,
 * until it is mended on its sheet.
 *
 * The figure and the price of mending are imported, and the two dice are the
 * library's own dagger and staff: without them the weapon keeps its die.
 */
import { automated, automationOn } from "../lib/automations.mjs";
import { MODULE_ID, LANG, ITEM_FLAGS } from "./constants.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { classifyWeapon } from "./profiles.mjs";
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { bodyOf, gridKindOf, nameSeen, standingOn } from "../lib/engagement.mjs";
import { settled } from "../lib/token-centre.mjs";
import { attackSide, isAdjacent } from "../lib/facing.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { POST_ATTACK_HOOK, addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { naturalOf } from "../lib/throws.mjs";
import { el, escape, makeLoc, numOrNull } from "../lib/util.mjs";
import { weaponRow } from "../lib/weapons.mjs";

/** @typedef {TokenDocument.Implementation} Token */

/** @typedef {{label: string, value: number | string}} Row */

/** @typedef {"dagger" | "staff"} Remnant  what a broken weapon strikes as, each a key of the weapon rows */

/** @typedef {{kind: "near" | "second" | "out", past: Token | null}} Reach  next to the target, past the ally in front, or neither */

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {Token | null} token
 * @property {Token | null} target
 * @property {Item.Implementation | null} item
 * @property {string | null} type
 * @property {Remnant} [remnant]
 */

/** The `equipment` table of a broken shaft. */
const SHAFT_TABLE = "brokenShaft";
const ROW_CLASS = "acks-extras-long-weapon";
const SHAFT_PREFIX = `${LANG}.longWeapon`;
const loc = makeLoc(SHAFT_PREFIX);

/** @type {readonly Remnant[]} */
const REMNANTS = Object.freeze(["dagger", "staff"]);

/**
 * The imported figures, each null where it was not read.
 * @returns {{attack: number | null, repairGp: number | null}}
 */
function shaftFigures() {
  const row = /** @type {Record<string, unknown> | null} */ (optTable(RULEDATA_DOC, SHAFT_TABLE) ?? null);
  return { attack: numOrNull(row?.["attack"]), repairGp: numOrNull(row?.["repairGp"]) };
}

/**
 * Whether a weapon is long: the system's own mark, or its row's.
 * @param {Item.Implementation | null} item
 * @returns {boolean}
 */
export function isLongWeapon(item) {
  if (item?.type !== "weapon") return false;
  const { special } = /** @type {{special?: {long?: boolean}}} */ (item.system);
  const profile = /** @type {{special: string[], melee: boolean}} */ (classifyWeapon(item));
  return profile.melee && (special?.long === true || profile.special.includes("long"));
}

/**
 * Whether a weapon's shaft is broken.
 * @param {Item.Implementation | null} item
 * @returns {boolean}
 */
const shaftBroken = (item) => /** @type {Record<string, Record<string, unknown> | undefined> | undefined} */ (item?.flags)?.[MODULE_ID]?.[ITEM_FLAGS.BROKEN_SHAFT] === true;

/**
 * Break a weapon's shaft, or make it whole.
 * @param {Item.Implementation} item
 * @param {boolean} broken
 */
async function setShaftBroken(item, broken) {
  await item.update(/** @type {Item.UpdateData} */ ({ flags: { [MODULE_ID]: { [ITEM_FLAGS.BROKEN_SHAFT]: broken } } }));
}

/**
 * Mend a broken shaft at the page's price, out of its bearer's coin. A weapon
 * nobody bears, and one whose price was not imported, is mended for nothing.
 * @param {Item.Implementation} item
 */
async function mendShaft(item) {
  await ensure(RULEDATA_DOC, [SHAFT_TABLE]);
  const { repairGp } = shaftFigures();
  // Loaded as it is used: the sheet's model reads this file with no game running.
  const { sinkCoin } = await import("../lib/money.mjs");
  if (item.actor && repairGp && !(await sinkCoin(item.actor, repairGp)).ok) {
    notifyGuidance("warn", loc("short", { name: item.actor.name, gp: repairGp }));
    return;
  }
  await setShaftBroken(item, false);
}

/**
 * What a weapon's sheet shows of its shaft, or null for one that has none to break.
 * @param {unknown} held
 * @returns {{broken: boolean, mend: string} | null}  `mend` the words of the button that mends it
 */
export function shaftFact(held) {
  const item = /** @type {Item.Implementation} */ (held);
  const broken = shaftBroken(item);
  if (!broken && !isLongWeapon(item)) return null;
  const { repairGp } = shaftFigures();
  return { broken, mend: item.actor && repairGp ? loc("mendFor", { gp: repairGp }) : loc("mend") };
}

/**
 * The sheet's presses: mend the shaft at its price, or set it whole or broken by hand.
 * @type {Readonly<Record<"mendShaft" | "markShaft", (this: {item: Item.Implementation}) => Promise<void>>>}
 */
export const SHAFT_ACTIONS = Object.freeze({
  async mendShaft() {
    if (this.item.isOwner) await mendShaft(this.item);
  },
  async markShaft() {
    if (this.item.isOwner) await setShaftBroken(this.item, !shaftBroken(this.item));
  },
});

/**
 * How a melee attacker reaches its target by the map: next to it, or from behind
 * and facing an ally who is. Null where the map cannot say.
 * @param {Token | null} attacker
 * @param {Token | null} target
 * @returns {Reach | null}
 */
function readReach(attacker, target) {
  const scene = target?.parent;
  const kind = scene && gridKindOf(scene.grid.type);
  if (!attacker || !target || !scene || attacker.parent !== scene || !kind || kind === "hex") return null;
  const [mine, theirs] = [bodyOf(attacker, scene.grid), bodyOf(target, scene.grid)];
  if (!mine || !theirs) return null;
  /**
   * Two bodies that share a square are as near as can be, which `isAdjacent` does not say.
   * @type {(a: import("../lib/engagement.mjs").Body, b: import("../lib/engagement.mjs").Body) => boolean}
   */
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  if (overlaps(mine, theirs) || isAdjacent({ attacker: mine, target: theirs })) return { kind: "near", past: null };
  const past = standingOn(scene).find((ally) => {
    const body = ally.disposition === attacker.disposition && ally.id !== attacker.id && ally.id !== target.id ? bodyOf(ally, scene.grid) : null;
    if (!body || !isAdjacent({ attacker: body, target: theirs })) return false;
    return overlaps(mine, body) || (isAdjacent({ attacker: mine, target: body }) && attackSide({ attacker: body, target: mine, rotation: settled(attacker).rotation, grid: kind }) === "front");
  });
  return past ? { kind: "second", past } : { kind: "out", past: null };
}

/**
 * What a broken weapon's attack strikes as, or null for a whole weapon or a throw of it.
 * @param {AttackCtx} ctx
 * @returns {Remnant | null}
 */
const remnantOf = (ctx) => (shaftBroken(ctx.item) ? (ctx.remnant ?? "dagger") : null);

/**
 * The die and the damage type of a remnant's own row, each null where no library weapon gives it.
 * @param {Remnant} remnant
 * @returns {{damage: string | null, type: string | null}}
 */
function remnantRow(remnant) {
  /** @type {unknown} */
  const held = weaponRow(remnant);
  const { damage, type } = /** @type {{damage?: string, type?: string | null}} */ (held ?? {});
  return { damage: damage ?? null, type: type ?? null };
}

/**
 * The attack an actor is making, or null.
 * @param {unknown} actor
 * @returns {AttackCtx | null}
 */
function flightOf(actor) {
  /** @type {unknown} */
  const flight = attackInFlight(actor);
  return /** @type {AttackCtx | null} */ (flight);
}

const contributor = Object.freeze({
  ready: () => ensure(RULEDATA_DOC, [SHAFT_TABLE]),
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  attack(ctx, _type, rows) {
    const attack = remnantOf(ctx) ? shaftFigures().attack : null;
    return attack ? [...rows, { label: loc("row"), value: attack }] : rows;
  },
  /**
   * @param {Item.Implementation} item
   * @param {string} _mode
   * @param {string} formula
   * @returns {string}
   */
  damageFormula(item, _mode, formula) {
    if (!shaftBroken(item)) return formula;
    return remnantRow(flightOf(item.parent)?.remnant ?? "dagger").damage ?? formula;
  },
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {[string, unknown][]} marks
   * @returns {[string, unknown][]}
   */
  hitMarks(ctx, _type, marks) {
    const remnant = remnantOf(ctx);
    const type = remnant && remnantRow(remnant).type;
    return type ? [...marks, ["types", [type]]] : marks;
  },
});

/**
 * The line of how the attack reaches, or "" where there is nothing to say. Out
 * of reach is said of a character's own weapon alone: a monster's reach is its own.
 * @param {AttackCtx} ctx
 * @returns {string}
 */
function reachLine(ctx) {
  const reach = readReach(ctx.token, ctx.target);
  if (!reach || reach.kind === "near") return "";
  const long = isLongWeapon(ctx.item) && !shaftBroken(ctx.item);
  if (reach.kind === "second" && long) return loc("second", { ally: (reach.past && nameSeen(reach.past)) ?? loc("ally") });
  return ctx.item && !isMonsterChassis(ctx.actor) ? loc("out") : "";
}

/**
 * Write what a melee attack's window says of its reach, and the choice a broken shaft leaves.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRows(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction || ctx.type !== "melee") return;
  const line = reachLine(ctx);
  if (line) direction.before(el("p", ROW_CLASS, line));
  if (!shaftBroken(ctx.item)) return;
  const strike = segmentedRow({
    name: "acksExtrasRemnant",
    label: loc("with.label"),
    tip: loc("with.tip"),
    options: REMNANTS.map((value) => ({ value, label: loc(`with.${value}`), off: !remnantRow(value).damage })),
    value: ctx.remnant ?? "dagger",
  });
  strike.row.classList.add(ROW_CLASS);
  strike.row.addEventListener("change", () => {
    ctx.remnant = strike.picked() === "staff" ? "staff" : "dagger";
  });
  direction.before(strike.row);
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  try {
    const ctx = flightOf(context.actor);
    if (ctx) writeRows(element, ctx);
  } catch (error) {
    console.error(`${MODULE_ID} | the attack window's line for a long weapon could not be written`, error);
  }
}

/**
 * Break the shaft of a long weapon whose attack rolled an unmodified 1, and say so.
 * @param {Actor.Implementation} actor
 * @param {AttackCtx} ctx
 * @param {{attackRoll?: unknown}} outcome
 */
async function onAttack(actor, { item, type }, outcome) {
  if (!item?.id || type === "missile" || shaftBroken(item) || !isLongWeapon(item)) return;
  if (naturalOf(/** @type {Parameters<typeof naturalOf>[0]} */ (outcome.attackRoll ?? null)) !== 1) return;
  await setShaftBroken(item, true);
  await postInChatMode(/** @type {ChatMessage.CreateData} */ ({ content: `<p>${loc("breaks", { name: escape(actor.name), weapon: escape(item.name) })}</p>`, speaker: { alias: actor.name } }));
}

/** Take the long weapon's seat at the attack throw and in its window. */
export function installLongWeapon() {
  addAttackContributor(contributor, "automateLongWeapons");
  Hooks.on("renderApplicationV2", automated("automateLongWeapons", onRenderDialog));
  Hooks.on(/** @type {Hooks.HookName} */ (POST_ATTACK_HOOK), /** @type {(...args: never[]) => void} */ ((/** @type {Actor.Implementation} */ actor, /** @type {AttackCtx} */ ctx, /** @type {{attackRoll?: unknown}} */ outcome) => {
    if (!actor.isOwner || !automationOn("automateLongWeapons")) return;
    onAttack(actor, ctx, outcome).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a long weapon's shaft could not be broken`, error);
    });
  }));
}
