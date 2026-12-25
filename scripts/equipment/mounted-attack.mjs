// @ts-check
/* global Hooks */
/**
 * An attack made from a mount or by one (RR p. 308): the row of the system's
 * attack window that says what the mount did this turn, the bar on an attack
 * the others on it have used up, and the window's subjacent box ticked where
 * the mount stands taller than the target.
 *
 * What the mount did is what the row says, else what the map shows
 * (`mountState`). An attack out of turn is still made: the window and the card
 * say so. Each attack leaves its round on its maker, which is how the next one
 * is known to be the second. A window skipped with the system's skip key ticks
 * no box, as for the side of the target.
 */
import { automated } from "../lib/automations.mjs";
import { ACTOR_FLAGS, MODULE_ID, LANG } from "./constants.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { mountState, roundOf } from "./mounted-seat.mjs";
import { looksWarTrained, whoMayAct } from "./overlays/mounted.mjs";
import { overlayEnabled } from "./overlays/mounted-setting.mjs";
import { sizeRank } from "../lib/actor-read.mjs";
import { mountOf, riderOf, riderWaivers, seatOf, seatedOn } from "../lib/mount.mjs";
import { POST_ATTACK_HOOK, addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { el, makeLoc } from "../lib/util.mjs";

/** @typedef {import("./mounted-seat.mjs").MountState} MountState */

/** @typedef {"rider" | "passenger" | "mount"} Part */

/** @typedef {{mount: Actor.Implementation, part: Part, others: {actor: Actor.Implementation, part: Part}[]}} Saddle  who is on one mount: the attacker's part, and the rest */

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {Actor.Implementation | null} targetActor
 * @property {string | null} targetName
 * @property {string | null} type
 * @property {{skipDialog?: boolean}} options
 * @property {MountState} [mountDid]  the window's choice
 */

const ROW_CLASS = "acks-extras-mounted";
const ATTACK_PREFIX = `${LANG}.mounted`;
const loc = makeLoc(ATTACK_PREFIX);

/** @type {readonly MountState[]} */
const STATES = Object.freeze(["stationary", "moved", "charged"]);

/**
 * Who shares the attacker's mount, or null for an attacker neither seated nor ridden.
 * @param {Actor.Implementation} actor
 * @returns {Saddle | null}
 */
function saddleOf(actor) {
  const mount = seatOf(actor) ?? (riderOf(actor) ? actor : null);
  if (!mount) return null;
  /** @type {(one: Actor.Implementation) => Part} */
  const partOf = (one) => {
    if (one.uuid === mount.uuid) return "mount";
    return mountOf(one) ? "rider" : "passenger";
  };
  const others = [mount, ...seatedOn(mount)].filter((one) => one.uuid !== actor.uuid).map((one) => ({ actor: one, part: partOf(one) }));
  return { mount, part: partOf(actor), others };
}

/**
 * The others on the mount whose attack this round leaves the attacker none, or
 * the mount itself where it charged and is not trained to.
 * @param {Saddle} saddle
 * @param {MountState} state
 * @param {{combatId: string | null, round: number} | null} now
 * @returns {{by: string} | {untrained: true} | null}
 */
function spentBy({ mount, part, others }, state, now) {
  const { kind, mount: mountJoins } = whoMayAct(state, { warTrained: looksWarTrained(/** @type {Parameters<typeof looksWarTrained>[0]} */ (/** @type {unknown} */ (mount))) });
  if (part === "mount" && !mountJoins) return { untrained: true };
  if (!now) return null;
  /** @type {(one: Part) => boolean} */
  const excludes = (one) => {
    if (one === part) return false;
    const withMount = [one, part].includes("mount");
    if (kind === "mountOr") return withMount;
    return kind === "charge" ? !withMount : true;
  };
  const other = others.find(({ actor, part: theirs }) => {
    const acted = /** @type {{combatId?: string | null, round?: number} | undefined} */ (/** @type {unknown} */ (actor.getFlag(MODULE_ID, ACTOR_FLAGS.MOUNT_ATTACK)));
    return acted?.round === now.round && acted.combatId === now.combatId && excludes(theirs);
  });
  return other ? { by: other.actor.name } : null;
}

/**
 * What the mount did: the window's choice, else the map's reading.
 * @param {AttackCtx} ctx
 * @param {Saddle} saddle
 * @returns {MountState}
 */
const didOf = (ctx, { mount }) => ctx.mountDid ?? mountState(riderOf(mount), mount);

/**
 * The line that says an attack is out of turn, blank where it is not.
 * @param {AttackCtx} ctx
 * @param {Saddle} saddle
 * @returns {string}
 */
function spentLine(ctx, saddle) {
  const spent = spentBy(saddle, didOf(ctx, saddle), roundOf(ctx.actor));
  if (!spent) return "";
  return "by" in spent ? loc("attack.spent", { other: spent.by }) : loc("attack.untrained", { mount: saddle.mount.name });
}

/**
 * Whether the attacker's mount stands taller than the target, or than what the
 * target rides, under a rider with either proficiency. False where a size is not known.
 * @param {AttackCtx} ctx
 * @returns {boolean}
 */
function looksDown(ctx) {
  const mount = mountOf(ctx.actor);
  if (!mount || !ctx.targetActor || !riderWaivers(ctx.actor).either) return false;
  const [mine, theirs] = [sizeRank(mount), sizeRank(seatOf(ctx.targetActor) ?? ctx.targetActor)];
  return mine !== null && theirs !== null && mine > theirs;
}

const contributor = Object.freeze({
  /**
   * @param {AttackCtx} ctx
   * @param {string | null} _type
   * @param {object[]} lines
   * @returns {object[]}
   */
  cardBars(ctx, _type, lines) {
    const saddle = overlayEnabled() ? saddleOf(ctx.actor) : null;
    const spent = saddle && spentBy(saddle, didOf(ctx, saddle), roundOf(ctx.actor));
    if (!spent) return lines;
    return [...lines, { key: "mounted", conditions: ["by" in spent ? "spent" : "untrained"], target: "by" in spent ? spent.by : saddle.mount.name }];
  },
});

/**
 * Write the row above the direction in the window's options.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRow(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  const saddle = saddleOf(ctx.actor);
  if (!direction || !saddle) return;
  const block = el("div", ROW_CLASS);
  const { row, picked } = segmentedRow({
    name: "acksExtrasMount",
    label: loc("state.header"),
    tip: loc("attack.tip"),
    options: STATES.map((state) => ({ value: state, label: loc(`state.${state}`) })),
    value: didOf(ctx, saddle),
  });
  const facts = el("p", `${ROW_CLASS}__facts`);
  const tell = () => {
    facts.replaceChildren([looksDown(ctx) ? loc("attack.height", { mount: saddle.mount.name, target: ctx.targetName ?? "" }) : "", spentLine(ctx, saddle)].filter(Boolean).join(" "));
  };
  tell();
  block.append(row, facts);
  // Heard here before the window's own change handler, which then builds the throw again from the attack's context.
  block.addEventListener("change", () => {
    ctx.mountDid = STATES.find((state) => state === picked()) ?? "stationary";
    tell();
  });
  direction.before(block);
}

/** The windows whose box was ticked once: a hand's untick stands. */
const ticked = new WeakSet();

/**
 * Tick the window's own subjacent box, once, and let the window hear it.
 * @param {object} app
 * @param {HTMLElement} element
 */
function tickHeight(app, element) {
  if (ticked.has(app)) return;
  ticked.add(app);
  const box = /** @type {HTMLInputElement | null} */ (element.querySelector('input[name="subjacent"]'));
  if (!box || box.checked) return;
  box.checked = true;
  box.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!overlayEnabled() || !app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  /** @type {unknown} */
  const flight = attackInFlight(context.actor);
  const ctx = /** @type {AttackCtx | null} */ (flight);
  if (!ctx) return;
  writeRow(element, ctx);
  if (looksDown(ctx)) tickHeight(app, element);
}

/**
 * Leave the round on an attacker who shares a mount.
 * @param {Actor.Implementation} actor
 */
function noteAttack(actor) {
  const now = overlayEnabled() && saddleOf(actor) ? roundOf(actor) : null;
  if (!now) return;
  const flags = /** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ [`flags.${MODULE_ID}.${ACTOR_FLAGS.MOUNT_ATTACK}`]: now }));
  actor.update(flags).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | ${actor.name}'s attack from a mount could not be noted`, error);
  });
}

/** Take the mounted attack's seat at the attack throw and in its window. */
export function installMountedAttack() {
  addAttackContributor(contributor, "overlayMounted");
  Hooks.on("renderApplicationV2", onRenderDialog);
  Hooks.on(/** @type {Hooks.HookName} */ (POST_ATTACK_HOOK), /** @type {(...args: never[]) => void} */ (automated("overlayMounted", noteAttack)));
}
